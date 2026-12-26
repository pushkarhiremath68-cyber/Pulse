/**
 * Pulse Music - YouTube Music & Piped Pure Audio Stream Extractor
 * Resolves direct ad-free Opus (~160kbps) and M4A/AAC (~128kbps/256kbps) audio streams
 * with 0 video frames and zero visual container dependencies.
 * 
 * NOTE: Piped/Invidious are secondary enrichment sources.
 * YouTube IFrame API is the PRIMARY guaranteed playback engine.
 */

// Active Verified High-Performance Piped & Invidious Instances (2026 Resilient Fleet — Refreshed)
export const PIPED_INSTANCES = [
  'https://pipedapi.ducks.party',
  'https://piped.mha.fi',
  'https://pipedapi.kavin.rocks',
  'https://api.piped.projectsegfau.lt'
];

export const INVIDIOUS_INSTANCES = [
  'https://invidious.f5.si',
  'https://invidious.flokinet.to',
  'https://invidious.private.coffee',
  'https://inv.nadeko.net'
];

// Dynamic Invidious health cache
let dynamicInstancesCache = null;
let dynamicInstancesTime = 0;

export async function getHealthyInvidiousInstances() {
  if (dynamicInstancesCache !== null && (Date.now() - dynamicInstancesTime < 15 * 60 * 1000)) {
    return dynamicInstancesCache;
  }
  try {
    const res = await fetch('https://api.invidious.io/instances.json?sort_by=health', { signal: AbortSignal.timeout(2500) });
    if (res.ok) {
      const list = await res.json();
      const corsHealthy = list
        .filter(i => i[1]?.type === 'https' && i[1]?.cors === true && i[1]?.api === true)
        .map(i => i[1]?.uri)
        .filter(Boolean);
      dynamicInstancesCache = corsHealthy;
      dynamicInstancesTime = Date.now();
      return corsHealthy;
    }
  } catch (e) {}
  // Negative-cache for 5 minutes so dead/unreachable discovery doesn't stall every track click
  dynamicInstancesCache = [];
  dynamicInstancesTime = Date.now() - (10 * 60 * 1000);
  return [];
}

// YouTube Video ID Resolution Cache & In-Flight Deduplication
const YT_ID_CACHE = new Map();
const YT_ID_NEG_CACHE = new Map();
const YT_ID_NEG_TTL_MS = 60 * 1000;
const IN_FLIGHT_YT_ID = new Map();

function isLocalBackendEnv() {
  return typeof window !== 'undefined' && (
    window.location?.hostname === 'localhost' ||
    window.location?.hostname === '127.0.0.1' ||
    window.location?.port === '3000' ||
    window.location?.port === '5173' ||
    window.location?.port === '8000'
  );
}

let pipedIdx = 0;
let invidiousIdx = 0;

// Instance Health Tracker — skips dead/slow nodes automatically
const deadInstances = new Set();
const DEAD_INSTANCE_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes before retrying dead instance
const deadInstanceTimers = new Map();

function markInstanceDead(url) {
  try {
    const origin = new URL(url).origin;
    deadInstances.add(origin);
    // Auto-revive after cooldown
    if (deadInstanceTimers.has(origin)) clearTimeout(deadInstanceTimers.get(origin));
    deadInstanceTimers.set(origin, setTimeout(() => deadInstances.delete(origin), DEAD_INSTANCE_COOLDOWN_MS));
  } catch (e) {}
}

function isInstanceAlive(baseUrl) {
  try {
    return !deadInstances.has(new URL(baseUrl).origin);
  } catch {
    return true;
  }
}

export function getActivePipedNode() {
  return PIPED_INSTANCES[pipedIdx % PIPED_INSTANCES.length];
}

export function rotatePipedNode() {
  pipedIdx = (pipedIdx + 1) % PIPED_INSTANCES.length;
  return getActivePipedNode();
}

export function getActiveInvidiousNode() {
  return INVIDIOUS_INSTANCES[invidiousIdx % INVIDIOUS_INSTANCES.length];
}

export function rotateInvidiousNode() {
  invidiousIdx = (invidiousIdx + 1) % INVIDIOUS_INSTANCES.length;
  return getActiveInvidiousNode();
}

// In-Memory Stream Cache (VideoId / Query -> Direct Stream Object)
const STREAM_RESOLVER_CACHE = new Map();
const SEARCH_CACHE = new Map();

/**
 * Resolves ad-free direct audio streams for a specific YouTube Video ID
 * Returns { streamUrl, codec, bitrate, duration, title, artist, thumbnail }
 */
export async function resolvePipedAudioStream(videoId) {
  if (!videoId || typeof videoId !== 'string' || videoId.length < 5) return null;

  const cleanId = videoId.replace('ytm-', '').replace('yt-', '').trim();
  if (STREAM_RESOLVER_CACHE.has(cleanId)) {
    const cached = STREAM_RESOLVER_CACHE.get(cleanId);
    if (Date.now() < cached.expiresAt) {
      return cached.data;
    }
  }

  // 1. Primary: Local / Vite / Python backend stream resolver (only when local backend exists)
  if (isLocalBackendEnv()) {
    try {
      const localUrl = `/api/ytm/stream?id=${cleanId}`;
      const res = await fetch(localUrl, { signal: AbortSignal.timeout(2000) });
      if (res.ok) {
        const json = await res.json();
        if (json.streamUrl) {
          const resolved = {
            streamUrl: json.streamUrl,
            codec: json.codec || 'mp4/aac',
            bitrate: json.bitrate || '320kbps',
            duration: json.duration || 220,
            title: json.title || '',
            artist: json.artist || '',
            thumbnail: json.thumbnail || `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,
            source: 'Studio Master Audio (YouTube)'
          };
          STREAM_RESOLVER_CACHE.set(cleanId, {
            data: resolved,
            expiresAt: Date.now() + 30 * 60 * 1000
          });
          return resolved;
        }
      }
    } catch (e) {}
  }

  // 2. FAST CONCURRENT RACING across alive nodes (short timeout — YouTube IFrame is primary fallback)
  const alivePiped = PIPED_INSTANCES.filter(isInstanceAlive).slice(0, 3);
  const aliveInvidious = INVIDIOUS_INSTANCES.filter(isInstanceAlive).slice(0, 2);
  const nodesToRace = [
    ...alivePiped.map(n => ({ type: 'piped', url: `${n}/streams/${cleanId}` })),
    ...aliveInvidious.map(n => ({ type: 'invidious', url: `${n}/api/v1/videos/${cleanId}?fields=title,author,lengthSeconds,formatStreams,adaptiveFormats` }))
  ];

  // If all instances are dead, skip the race entirely — YouTube IFrame will handle it
  if (nodesToRace.length === 0) return null;

  try {
    const fastestResolved = await Promise.any(
      nodesToRace.map(async (node) => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 1500);
        try {
          const res = await fetch(node.url, { signal: controller.signal });
          clearTimeout(timeoutId);
          if (!res.ok) throw new Error('Not ok');
          const data = await res.json();
          
          if (node.type === 'piped') {
            const audioStreams = data.audioStreams || [];
            if (audioStreams.length > 0) {
              audioStreams.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
              const bestStream = audioStreams.find(s => s.codec === 'opus') || audioStreams[0];
              if (bestStream && bestStream.url) {
                return {
                  streamUrl: bestStream.url,
                  codec: bestStream.codec || 'opus',
                  bitrate: bestStream.bitrate ? `${Math.round(bestStream.bitrate / 1000)}kbps` : '160kbps',
                  mimeType: bestStream.mimeType || 'audio/webm',
                  duration: data.duration || 220,
                  title: data.title || '',
                  artist: data.uploader || '',
                  thumbnail: data.thumbnailUrl || (data.thumbnails && data.thumbnails[0]?.url) || `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,
                  source: 'Studio Master Audio (YouTube)'
                };
              }
            }
          } else if (node.type === 'invidious') {
            const formats = (data.adaptiveFormats || []).filter(f => f.type && f.type.startsWith('audio/'));
            if (formats.length > 0) {
              formats.sort((a, b) => (parseInt(b.bitrate, 10) || 0) - (parseInt(a.bitrate, 10) || 0));
              const best = formats[0];
              if (best && best.url) {
                return {
                  streamUrl: best.url,
                  codec: best.container || 'webm/opus',
                  bitrate: best.bitrate ? `${Math.round(parseInt(best.bitrate, 10) / 1000)}kbps` : '160kbps',
                  mimeType: best.type || 'audio/webm',
                  duration: parseInt(data.lengthSeconds, 10) || 220,
                  title: data.title || '',
                  artist: data.author || '',
                  thumbnail: `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,
                  source: 'Studio Master Audio (YouTube)'
                };
              }
            }
          }
          throw new Error('No valid streams');
        } catch (e) {
          clearTimeout(timeoutId);
          markInstanceDead(node.url);
          throw e;
        }
      })
    );

    STREAM_RESOLVER_CACHE.set(cleanId, {
      data: fastestResolved,
      expiresAt: Date.now() + 30 * 60 * 1000
    });
    return fastestResolved;
  } catch (aggregateError) {
    // All raced instances failed — caller should fall through to YouTube IFrame
  }

  return null;
}

/**
 * Searches YouTube Music & YouTube for Songs, Artists, and Audio Tracks
 */
export async function searchYouTubeMusic(query, limit = 30) {
  if (!query || typeof query !== 'string' || query.trim().length === 0) return [];
  const cleanQ = query.trim();

  if (SEARCH_CACHE.has(cleanQ)) {
    return SEARCH_CACHE.get(cleanQ);
  }

  // Result aggregation arrays (CRITICAL: these must be declared before use)
  const results = [];
  const seenIds = new Set();

  // 1. Primary: Local / Vite backend direct YouTube search endpoint (only on localhost)
  try {
    if (isLocalBackendEnv()) {
      const localBase = window.location.origin || 'http://localhost:5173';
      const res = await fetch(`${localBase}/api/yt/search?q=${encodeURIComponent(cleanQ)}`, { signal: AbortSignal.timeout(1500) });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.results) && data.results.length > 0) {
          SEARCH_CACHE.set(cleanQ, data.results.slice(0, limit));
          return data.results.slice(0, limit);
        }
      }
    }
  } catch (e) {}

  // 2. Secondary: Fallback to active (alive) Invidious & Piped nodes
  const nodesToRace = [
    ...INVIDIOUS_INSTANCES.slice(0, 2).filter(isInstanceAlive).map(n => ({ type: 'invidious', url: `${n}/api/v1/search?q=${encodeURIComponent(cleanQ)}&type=video` })),
    ...PIPED_INSTANCES.slice(0, 2).filter(isInstanceAlive).map(n => ({ type: 'piped', url: `${n}/search?q=${encodeURIComponent(cleanQ)}&filter=music_songs` }))
  ];

  if (nodesToRace.length > 0) {
    try {
      const responses = await Promise.allSettled(
        nodesToRace.map(async (node) => {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 2000);
          try {
            const res = await fetch(node.url, { signal: controller.signal });
            clearTimeout(timeoutId);
            if (!res.ok) {
              markInstanceDead(node.url);
              throw new Error('Not ok');
            }
            const json = await res.json();
            const items = Array.isArray(json) ? json : (json.items || []);
            if (items.length === 0) throw new Error('Empty');
            return items;
          } catch (e) {
            clearTimeout(timeoutId);
            if (e && e.message !== 'Empty') markInstanceDead(node.url);
            throw e;
          }
        })
      );

      for (const r of responses) {
        if (r.status === 'fulfilled' && Array.isArray(r.value)) {
          for (const item of r.value) {
            let videoId = (item.videoId || item.url || '').replace('/watch?v=', '').replace('/streams/', '').split('&')[0].split('?')[0].trim();

            if (videoId && !seenIds.has(videoId) && videoId.length >= 8 && videoId.length <= 15) {
              seenIds.add(videoId);
              results.push({
                id: `ytm-${videoId}`,
                ytId: videoId,
                title: item.title || 'Untitled Track',
                artist: item.uploaderName || item.author || item.artist || 'YouTube Artist',
                album: item.album || 'YouTube Release',
                coverUrl: item.thumbnail || (item.thumbnails && item.thumbnails[0]?.url) || (item.videoThumbnails && item.videoThumbnails[0]?.url) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
                duration: typeof item.duration === 'number' ? item.duration : (parseInt(item.lengthSeconds, 10) || 220),
                streamUrl: '',
                source: 'Studio Master Audio (YouTube)'
              });
            }
            if (results.length >= limit) break;
          }
        }
      }
    } catch (e) {}
  }

  // 3. Tertiary: If static nodes returned 0 results, discover healthy Invidious instance dynamically
  if (results.length === 0) {
    try {
      const dynamicInstances = (await getHealthyInvidiousInstances()).filter(isInstanceAlive).slice(0, 2);
      if (dynamicInstances.length > 0) {
        const dynRes = await Promise.allSettled(
          dynamicInstances.map(async (instance) => {
            const url = `${instance}/api/v1/search?q=${encodeURIComponent(cleanQ)}&type=video`;
            try {
              const dRes = await fetch(url, { signal: AbortSignal.timeout(2000) });
              if (!dRes.ok) {
                markInstanceDead(url);
                throw new Error('Not ok');
              }
              return await dRes.json();
            } catch (e) {
              markInstanceDead(url);
              throw e;
            }
          })
        );
        for (const r of dynRes) {
          if (r.status === 'fulfilled' && Array.isArray(r.value)) {
            for (const item of r.value) {
              const videoId = (item.videoId || item.url || '').replace('/watch?v=', '').replace('/streams/', '').split('&')[0].split('?')[0].trim();
              if (videoId && !seenIds.has(videoId) && videoId.length >= 8 && videoId.length <= 15) {
                seenIds.add(videoId);
                results.push({
                  id: `ytm-${videoId}`,
                  ytId: videoId,
                  title: item.title || 'Untitled Track',
                  artist: item.author || item.artist || 'YouTube Artist',
                  album: 'YouTube Release',
                  coverUrl: item.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
                  duration: parseInt(item.lengthSeconds, 10) || 220,
                  streamUrl: '',
                  source: 'Studio Master Audio (YouTube)'
                });
              }
              if (results.length >= limit) break;
            }
          }
          if (results.length >= limit) break;
        }
      }
    } catch (e) {}
  }

  if (results.length > 0) {
    SEARCH_CACHE.set(cleanQ, results.slice(0, limit));
  }

  return results.slice(0, limit);
}

/**
 * Fetches YouTube Music Top Charts & Trending Songs
 */
export async function fetchYouTubeMusicCharts(country = 'GLOBAL', limit = 30) {
  const cacheKey = `charts_${country}`;
  if (SEARCH_CACHE.has(cacheKey)) {
    return SEARCH_CACHE.get(cacheKey);
  }

  const results = [];
  
  let attempts = 0;
  while (attempts < 3 && results.length === 0) {
    const node = getActivePipedNode();
    try {
      const res = await fetch(`${node}/trending?region=US`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const items = await res.json();
        if (Array.isArray(items)) {
          for (const item of items) {
            const videoId = (item.url || '').replace('/watch?v=', '').trim();
            if (videoId && (item.duration || 0) > 45) {
              results.push({
                id: `ytm-${videoId}`,
                ytId: videoId,
                title: item.title || 'Trending Track',
                artist: item.uploaderName || 'Trending Artist',
                album: 'Global Trending Release',
                coverUrl: item.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
                duration: item.duration || 220,
                streamUrl: '',
                source: 'Studio Master Audio (YouTube)'
              });
            }
          }
        }
      } else {
        throw new Error('Not ok');
      }
    } catch (e) {
      rotatePipedNode();
    }
    attempts++;
  }

  if (results.length > 0) {
    SEARCH_CACHE.set(cacheKey, results.slice(0, limit));
  }

  return results.slice(0, limit);
}

/**
 * Resolves a YouTube Video ID for ANY track given its title and artist.
 * Races alive Invidious/Piped nodes concurrently and checks local backend first on localhost.
 * Returns a YouTube Video ID string or null.
 */
function extractFirstVideoId(items) {
  if (!Array.isArray(items)) return null;
  for (const item of items) {
    const videoId = (item.videoId || item.url || '').replace('/watch?v=', '').replace('/streams/', '').split('&')[0].split('?')[0].trim();
    if (videoId && videoId.length >= 8 && videoId.length <= 15) {
      return videoId;
    }
  }
  return null;
}

export async function resolveYouTubeVideoId(title, artist) {
  if (!title) return null;
  const cleanTitle = (title || '').replace(/\(.*?\)|\[.*?\]|ft\..*|feat\..*|Official.*|Video.*/gi, '').trim();
  const cleanArtist = (artist || '').split(',')[0].split('&')[0].split('ft.')[0].trim();
  const query = `${cleanTitle} ${cleanArtist}`.trim();
  if (!query || query.length < 2) return null;

  // Check positive cache first
  const cacheKey = query.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (YT_ID_CACHE.has(cacheKey)) {
    return YT_ID_CACHE.get(cacheKey);
  }

  // Check brief negative cache so rapid clicks don't stall on known-unreachable lookups
  const negExp = YT_ID_NEG_CACHE.get(cacheKey);
  if (negExp && Date.now() < negExp) {
    return null;
  }

  // Deduplicate concurrent lookups for the same song
  if (IN_FLIGHT_YT_ID.has(cacheKey)) {
    return IN_FLIGHT_YT_ID.get(cacheKey);
  }

  const lookupPromise = (async () => {
    // Strategy 1: Local backend search endpoint (ONLY when running against local dev/Python server)
    if (isLocalBackendEnv()) {
      try {
        const localBase = window.location.origin || 'http://localhost:5173';
        const res = await fetch(`${localBase}/api/yt/search?q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(2500) });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.results) && data.results.length > 0 && data.results[0].ytId) {
            YT_ID_CACHE.set(cacheKey, data.results[0].ytId);
            return data.results[0].ytId;
          }
        }
      } catch (e) {}
    }

    // Strategy 2: Race ALL alive Invidious & Piped nodes concurrently (short 2s timeout)
    const raceNodes = [
      ...INVIDIOUS_INSTANCES.filter(isInstanceAlive).map(n => ({ type: 'invidious', url: `${n}/api/v1/search?q=${encodeURIComponent(query)}&type=video` })),
      ...PIPED_INSTANCES.filter(isInstanceAlive).map(n => ({ type: 'piped', url: `${n}/search?q=${encodeURIComponent(query)}&filter=music_songs` }))
    ];

    if (raceNodes.length > 0) {
      try {
        const winner = await Promise.any(
          raceNodes.map(async (node) => {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 2000);
            try {
              const res = await fetch(node.url, { signal: controller.signal });
              clearTimeout(timeoutId);
              if (!res.ok) {
                markInstanceDead(node.url);
                throw new Error('Not ok');
              }
              const json = await res.json();
              const items = node.type === 'invidious' ? json : (Array.isArray(json) ? json : (json.items || []));
              const vid = extractFirstVideoId(items);
              if (vid) return vid;
              throw new Error('No match');
            } catch (e) {
              clearTimeout(timeoutId);
              if (e && e.message !== 'No match') markInstanceDead(node.url);
              throw e;
            }
          })
        );
        if (winner) {
          YT_ID_CACHE.set(cacheKey, winner);
          return winner;
        }
      } catch (e) {}
    }

    // Strategy 3: Dynamic Invidious auto-discovery (raced concurrently, negative-cached)
    try {
      const dynamicInstances = (await getHealthyInvidiousInstances()).filter(isInstanceAlive).slice(0, 2);
      if (dynamicInstances.length > 0) {
        const dynWinner = await Promise.any(
          dynamicInstances.map(async (node) => {
            const url = `${node}/api/v1/search?q=${encodeURIComponent(query)}&type=video`;
            try {
              const res = await fetch(url, { signal: AbortSignal.timeout(1800) });
              if (!res.ok) {
                markInstanceDead(url);
                throw new Error('Not ok');
              }
              const items = await res.json();
              const vid = extractFirstVideoId(items);
              if (vid) return vid;
              throw new Error('No match');
            } catch (e) {
              if (e && e.message !== 'No match') markInstanceDead(url);
              throw e;
            }
          })
        );
        if (dynWinner) {
          YT_ID_CACHE.set(cacheKey, dynWinner);
          return dynWinner;
        }
      }
    } catch (e) {}

    YT_ID_NEG_CACHE.set(cacheKey, Date.now() + YT_ID_NEG_TTL_MS);
    return null;
  })();

  IN_FLIGHT_YT_ID.set(cacheKey, lookupPromise);
  try {
    return await lookupPromise;
  } finally {
    IN_FLIGHT_YT_ID.delete(cacheKey);
  }
}

/**
 * Batch-enriches an array of tracks with YouTube Video IDs.
 * Only enriches tracks that are missing a ytId.
 * Processes in parallel with concurrency limit for performance.
 */
export async function enrichTracksWithYouTubeIds(tracks, concurrency = 4) {
  if (!Array.isArray(tracks) || tracks.length === 0) return tracks;

  const needsEnrichment = tracks.filter(t => !t.ytId && !(t.id && t.id.startsWith('ytm-')));
  if (needsEnrichment.length === 0) return tracks;

  // Process in batches for controlled concurrency
  for (let i = 0; i < needsEnrichment.length; i += concurrency) {
    const batch = needsEnrichment.slice(i, i + concurrency);
    const results = await Promise.allSettled(
      batch.map(async (track) => {
        const ytId = await resolveYouTubeVideoId(track.title, track.artist);
        if (ytId) {
          track.ytId = ytId;
          if (!track.id || (!track.id.startsWith('ytm-') && !track.id.startsWith('saavn-'))) {
            track.id = `ytm-${ytId}`;
          }
        }
      })
    );
  }

  return tracks;
}

const extractorService = {
  resolvePipedAudioStream,
  searchYouTubeMusic,
  fetchYouTubeMusicCharts,
  resolveYouTubeVideoId,
  enrichTracksWithYouTubeIds,
  getActivePipedNode,
  rotatePipedNode,
  getActiveInvidiousNode,
  rotateInvidiousNode
};

if (typeof window !== 'undefined') {
  window.extractorService = extractorService;
  window.PulseExtractor = extractorService;
}

export default extractorService;
