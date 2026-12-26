/**
 * Pulse Music - Pure Audio Playbar & Media Session Controller
 * 100% Ad-Free Pure Audio Playback (Zero Video Containers / Zero Visual Frames)
 * Features lock screen media controls (navigator.mediaSession), Firestore history & favorites sync,
 * Web Audio spectrum analysis, synchronized LRCLIB lyrics, and smooth Maximize/Minimize states.
 */

import { addToHistory, isFavorite, addFavorite, removeFavorite, onFavoritesChanged } from './firestoreService.js';
import { resolvePipedAudioStream, searchYouTubeMusic, resolveYouTubeVideoId } from './extractorService.js';
import { resolveFullAudioStream, getInstantStreamSync, invalidateCachedStream } from './musicService.js';
import { downloadCurrentTrack } from './downloadService.js';
import { getSimilarTracks, getNextSuggestedTrack, generateSimilarRadioQueue } from './recommendationService.js';
import { escapeHtml } from './security.js';

if (typeof window !== 'undefined') {
  window.PulsePlaybar = window.PulsePlaybar || {};
  window.downloadCurrentTrack = downloadCurrentTrack;
}

let audio = null;
let currentTrack = null;
let isPlaying = false;
let isMuted = false;
let currentVolume = 0.8;
let previousVolume = 0.8;
let duration = 220;
let currentTime = 0;
let isSeeking = false;
let playQueue = [];
let queueIndex = 0;
let isShuffle = false;
let isRepeat = false;
let isMaximized = false;
let activePlaySessionId = 0;

// Smart Similar Songs & Autoplay State
let currentSimilarTracks = [];
let isAutoplaySimilar = typeof localStorage !== 'undefined' ? localStorage.getItem('pulse_autoplay_similar') !== 'false' : true;
let playedHistory = [];

// Hybrid Engine State
let activeEngine = 'native'; // 'native' | 'youtube'
let ytPlayer = null;
let ytPlayerReady = false;
let ytInitializing = false;
let ytPollInterval = null;
let pendingYtRequest = null; // { sessionId, videoId, track, resolve }
let ytTimeInterval = null;
let lastYtLoadTime = 0;

function cancelPendingYtRequest() {
  if (pendingYtRequest) {
    const prev = pendingYtRequest;
    pendingYtRequest = null;
    if (typeof prev.resolve === 'function') prev.resolve(false);
  }
}

function stopNativeAudioNow(a, clearSource = false) {
  if (!a) return;
  try {
    a._pulseManagedLoadSessionId = null;
    a.pause();
    if (clearSource && a.getAttribute('src')) {
      a.removeAttribute('src');
      a.load(); // Immediately aborts in-flight HTTP stream fetch to free bandwidth
    }
  } catch (e) {}
}

function stopYouTubeNow() {
  if (ytTimeInterval) {
    clearInterval(ytTimeInterval);
    ytTimeInterval = null;
  }
  if (ytPlayer) {
    try {
      if (typeof ytPlayer.stopVideo === 'function') {
        ytPlayer.stopVideo();
      } else if (typeof ytPlayer.pauseVideo === 'function') {
        ytPlayer.pauseVideo();
      }
    } catch (e) {
      try { if (typeof ytPlayer.pauseVideo === 'function') ytPlayer.pauseVideo(); } catch (e2) {}
    }
  }
}

// Initialize Native HTML5 Pure Audio Element
function getAudio() {
  if (!audio) {
    audio = document.getElementById('fallback-audio-player') || new Audio();
    audio.id = 'fallback-audio-player';
    audio.volume = currentVolume > 0 ? currentVolume : 0.8;
    audio.muted = false;
    audio.preload = 'auto';

    audio.addEventListener('play', () => {
      if (activeEngine !== 'native') return;
      isPlaying = true;
      if (window.pulseState) window.pulseState.isPlaying = true;
      updatePlayPauseUI();
      updateMediaSessionPlaybackState('playing');
    });

    audio.addEventListener('pause', () => {
      if (activeEngine !== 'native') return;
      if (audio._pulseSwitching) return;
      isPlaying = false;
      if (window.pulseState) window.pulseState.isPlaying = false;
      updatePlayPauseUI();
      updateMediaSessionPlaybackState('paused');
    });

    audio.addEventListener('loadedmetadata', () => {
      if (activeEngine !== 'native') return;
      if (audio.duration && !isNaN(audio.duration) && audio.duration > 10) {
        duration = audio.duration;
        if (currentTrack) currentTrack.duration = duration;
        updateTimeUI();
        updateMediaSessionPositionState();
      }
    });

    audio.addEventListener('timeupdate', () => {
      if (activeEngine !== 'native') return;
      if (!isSeeking) {
        currentTime = audio.currentTime;
        if (audio.duration && !isNaN(audio.duration) && audio.duration > 10) {
          duration = audio.duration;
        }
        updateTimeUI();
        updateMediaSessionPositionState();
        if (typeof window.syncLiveLyrics === 'function') {
          window.syncLiveLyrics(currentTime);
        }
      }
    });

    audio.addEventListener('ended', () => {
      if (activeEngine !== 'native') return;
      if (isRepeat) {
        audio.currentTime = 0;
        audio.play().catch(() => { });
      } else {
        playNext();
      }
    });

    audio.addEventListener('error', (e) => {
      // Ignore aborts (code 1), empty-src resets, and inactive-engine errors during fast track switches
      const errCode = audio.error ? audio.error.code : 0;
      if (errCode === 1 || !audio.getAttribute('src') || activeEngine !== 'native') {
        return;
      }
      // If playOnNativeAudio is actively managing this load, let playTrack run the single coordinated failover
      if (audio._pulseManagedLoadSessionId === activePlaySessionId) {
        return;
      }
      if (e) e._pulseHandledByPlaybar = true;

      console.warn('[Pulse Audio Player] Native Audio stream error event:', e);
      if (currentTrack) {
        const errSessionId = activePlaySessionId;
        const errTrack = currentTrack;
        const ytId = errTrack.ytId || (errTrack.id && errTrack.id.startsWith('ytm-') ? errTrack.id.replace('ytm-', '') : null);
        if (ytId) {
          console.log('[Pulse Audio Player] Auto-recovering via YouTube stream fallback for:', ytId);
          playOnYouTubeIframe(ytId, errTrack, errSessionId);
        } else {
          const searchQuery = `${errTrack.title} ${errTrack.artist}`.trim();
          playOnYouTubeSearch(searchQuery, errTrack, errSessionId);
        }
      }
    });

    // Attach Pulse AI Guardian watchdog to monitor stream decode & stalls
    if (typeof window !== 'undefined' && window.PulseAIHealer && typeof window.PulseAIHealer.attachAudioWatchdog === 'function') {
      window.PulseAIHealer.attachAudioWatchdog(audio);
    }
  }
  return audio;
}

// -----------------------------------------------------------------------------
// LOCK SCREEN & BACKGROUND MEDIA CONTROLS (MediaSession API)
// -----------------------------------------------------------------------------

function updateMediaSession(track) {
  if (!('mediaSession' in navigator) || !track) return;

  const artworkUrl = track.coverUrl || track.cover || (track.ytId ? `https://i.ytimg.com/vi/${track.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80');
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title || 'Untitled Track',
    artist: track.artist || 'Pulse Artist',
    album: track.album || 'Pulse Ad-Free Music',
    artwork: [
      { src: artworkUrl, sizes: '96x96', type: 'image/png' },
      { src: artworkUrl, sizes: '128x128', type: 'image/png' },
      { src: artworkUrl, sizes: '192x192', type: 'image/png' },
      { src: artworkUrl, sizes: '256x256', type: 'image/png' },
      { src: artworkUrl, sizes: '384x384', type: 'image/png' },
      { src: artworkUrl, sizes: '512x512', type: 'image/png' }
    ]
  });

  try {
    navigator.mediaSession.setActionHandler('play', () => resume());
    navigator.mediaSession.setActionHandler('pause', () => pause());
    navigator.mediaSession.setActionHandler('previoustrack', () => playPrevious());
    navigator.mediaSession.setActionHandler('nexttrack', () => playNext());
    navigator.mediaSession.setActionHandler('seekbackward', (details) => {
      const skipTime = details.seekOffset || 5;
      seekTo(Math.max(currentTime - skipTime, 0));
    });
    navigator.mediaSession.setActionHandler('seekforward', (details) => {
      const skipTime = details.seekOffset || 5;
      seekTo(Math.min(currentTime + skipTime, duration));
    });
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (details.seekTime !== null && details.seekTime !== undefined) {
        seekTo(details.seekTime);
      }
    });
    navigator.mediaSession.setActionHandler('stop', () => {
      pause();
      seekTo(0);
    });
  } catch (e) { }
}

function updateMediaSessionPlaybackState(state) {
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.playbackState = state;
    } catch (e) { }
  }
}

function updateMediaSessionPositionState() {
  if ('mediaSession' in navigator && 'setPositionState' in navigator.mediaSession) {
    try {
      if (duration && !isNaN(duration) && duration > 0 && currentTime <= duration) {
        navigator.mediaSession.setPositionState({
          duration: duration,
          playbackRate: 1.0,
          position: currentTime
        });
      }
    } catch (e) { }
  }
}

/**
 * Dynamic High-Resolution Official Album Artwork Resolver
 * Upgrades YouTube video frames / low-res images to crystal-clear 1000x1000 studio covers
 */
export async function ensureOriginalAlbumCover(track) {
  if (!track || !track.title) return;
  const currentCover = track.coverUrl || track.cover || '';
  if (currentCover.includes('mzstatic.com') || currentCover.includes('1000x1000') || currentCover.includes('600x600')) {
    return;
  }

  // 1. Check Pulse AI Healer True Artwork Resolver
  if (typeof window !== 'undefined' && window.PulseAIHealer && typeof window.PulseAIHealer.resolveTrueArtwork === 'function') {
    try {
      const hdCover = await window.PulseAIHealer.resolveTrueArtwork(track.title, track.artist, track.ytId);
      if (hdCover && !hdCover.startsWith('data:image/svg') && !hdCover.includes('photo-1511671782779-c97d3d27a1d4')) {
        track.coverUrl = hdCover;
        track.cover = hdCover;
        if (currentTrack && (currentTrack.id === track.id || currentTrack.title === track.title)) {
          updateTrackInfoUI(track);
          updateMediaSession(track);
        }
        return;
      }
    } catch (e) { }
  }

  try {
    const cleanTitle = (track.title || '').replace(/\(.*?\)|\[.*?\]|ft\..*|feat\..*|Official.*|Video.*/gi, '').trim();
    const cleanArtist = (track.artist || '').split(',')[0].split('&')[0].split('ft.')[0].trim();
    const query = `${cleanTitle} ${cleanArtist}`.trim();
    const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&limit=1`, { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const data = await res.json();
      if (data.results && data.results.length > 0 && data.results[0].artworkUrl100) {
        const hdCover = data.results[0].artworkUrl100.replace('100x100bb', '1000x1000bb');
        track.coverUrl = hdCover;
        track.cover = hdCover;
        if (currentTrack && (currentTrack.id === track.id || currentTrack.title === track.title)) {
          updateTrackInfoUI(track);
          updateMediaSession(track);
        }
      }
    }
  } catch (e) { }
}

function scheduleTrackSideEffects(track, sessionId) {
  setTimeout(() => {
    if (sessionId !== activePlaySessionId) return;
    // Smart Similar Songs Computation & Auto-Queue
    fetchAndRenderSimilarTracks(track);
    // Firestore: Record to Listening History
    addToHistory(track);
    // Fetch LRCLIB Synchronized Lyrics
    if (typeof window.loadTrackLyrics === 'function') {
      window.loadTrackLyrics(track);
    }
    // Dynamic High-Resolution Official Album Cover Enhancer
    ensureOriginalAlbumCover(track);
  }, 0);
}

export async function playTrack(track, queue = null) {
  if (!track) return;
  const sessionId = ++activePlaySessionId;
  const a = getAudio();

  // Immediately cancel any stale queued YouTube load from an earlier click
  cancelPendingYtRequest();

  const failedStreamUrls = new Set();
  const prevTrack = currentTrack;
  const isSameTrack = prevTrack && ((prevTrack.id && track.id && prevTrack.id === track.id) || (prevTrack.title === track.title && prevTrack.artist === track.artist));

  // Check instant 0ms direct native stream (memory cache, track.streamUrl, PERMANENT_STREAM_MAP, localStorage)
  const fastDirect = getInstantStreamSync(track, failedStreamUrls);
  const willKeepSameAudioUrl = Boolean(fastDirect && a.getAttribute('src') && a.src === fastDirect.streamUrl);

  // Immediately silence previous playback so switching feels instant (0ms)
  stopYouTubeNow();
  if (!willKeepSameAudioUrl) {
    a._pulseSwitching = true;
    stopNativeAudioNow(a, !fastDirect);
    a._pulseSwitching = false;
  }

  currentTrack = track;
  currentTime = 0;
  duration = track.duration || (fastDirect && fastDirect.duration) || 220;
  isPlaying = true;
  if (window.pulseState) {
    window.pulseState.currentTrack = track;
    window.pulseState.isPlaying = true;
  }

  // Set Queue
  if (queue && Array.isArray(queue) && queue.length > 0) {
    playQueue = [...queue];
    queueIndex = playQueue.findIndex(t => t.id === track.id || t.title === track.title);
    if (queueIndex === -1) queueIndex = 0;
  } else if (!playQueue.some(t => t.id === track.id)) {
    playQueue.push(track);
    queueIndex = playQueue.length - 1;
  }

  // Local Listening History Tracking for Smart Recommendations
  if (!playedHistory.some(t => t.id === track.id || t.title === track.title)) {
    playedHistory.push(track);
    if (playedHistory.length > 50) playedHistory.shift();
  }

  // =========================================================================
  // BULLETPROOF STUDIO MASTER PLAYBACK ENGINE (AUDIO STARTS FIRST!)
  // =========================================================================

  // 0. OFFLINE INDEXEDDB FAST PATH: Instant playback with 100% offline access
  const isOffline = typeof window !== 'undefined' &&
    window.PulseOffline &&
    typeof window.PulseOffline.isTrackOffline === 'function' &&
    window.PulseOffline.isTrackOffline(track.id);

  let uiStarted = false;
  const finishUIAndSideEffects = () => {
    if (uiStarted || sessionId !== activePlaySessionId) return;
    uiStarted = true;
    updateTrackInfoUI(track);
    updatePlayPauseUI();
    updateTimeUI();
    updateMediaSession(track);
    renderQueueAndSuggestionsUI();
    scheduleTrackSideEffects(track, sessionId);
  };

  if (isOffline) {
    finishUIAndSideEffects();
    try {
      const offlineBlobUrl = await window.PulseOffline.getOfflineAudioUrl(track.id);
      if (sessionId !== activePlaySessionId) return;
      if (offlineBlobUrl) {
        console.log('[Pulse Studio Master] Playing 100% offline downloaded audio:', track.title);
        activeEngine = 'native';
        track.source = 'Offline Lossless Master (0 Internet)';
        a._pulseManagedLoadSessionId = sessionId;
        if (a.src !== offlineBlobUrl) {
          a.src = offlineBlobUrl;
        }
        a.currentTime = 0;
        await a.play();
        if (sessionId !== activePlaySessionId) return;
        a._pulseManagedLoadSessionId = null;
        isPlaying = true;
        updatePlayPauseUI();
        updateTrackInfoUI(track);
        updateMediaSession(track);
        return;
      }
    } catch (e) {
      if (a._pulseManagedLoadSessionId === sessionId) a._pulseManagedLoadSessionId = null;
      if (sessionId !== activePlaySessionId) return;
      console.warn('[Pulse Studio Master] Offline playback notice:', e);
    }
  }

  // 1. INSTANT SYNC FAST PATH: Start native MP4 immediately inside the click gesture (0ms wait!)
  if (fastDirect && fastDirect.streamUrl) {
    const fastUrl = fastDirect.streamUrl;
    track.streamUrl = fastUrl;
    track.source = fastDirect.source || track.source || 'Studio Master Audio (320kbps Lossless)';
    if (fastDirect.duration) track.duration = fastDirect.duration;

    // Start audio fetch & play BEFORE non-essential DOM work / side effects
    const nativePromise = playOnNativeAudio(track, sessionId);
    finishUIAndSideEffects();
    ensureYouTubeReady();

    const nativeSuccess = await nativePromise;
    if (sessionId !== activePlaySessionId) return;
    if (nativeSuccess) {
      console.log('[Pulse Studio Master] Playing via pre-verified native stream:', track.source || 'Direct');
      return;
    }
    // Evict broken/404 URL so it is never retried or stuck in localStorage
    failedStreamUrls.add(fastUrl);
    invalidateCachedStream(track, fastUrl);
    if (isSameTrack) {
      stopNativeAudioNow(a, true);
    }
  } else {
    // 2. FAST KNOWN YOUTUBE ID PATH: Kick off YouTube load immediately (0ms wait!)
    const knownYtIdImmediate = track.ytId || (track.id && String(track.id).startsWith('ytm-') ? String(track.id).replace('ytm-', '') : null);
    if (knownYtIdImmediate && knownYtIdImmediate.length >= 8) {
      ensureYouTubeReady();
      const ytPromise = playOnYouTubeIframe(knownYtIdImmediate, track, sessionId);
      finishUIAndSideEffects();
      const ytOk = await ytPromise;
      if (sessionId !== activePlaySessionId) return;
      if (ytOk) return;
    } else {
      ensureYouTubeReady();
      finishUIAndSideEffects();
    }
  }

  if (sessionId !== activePlaySessionId) return;

  // 3. ASYNC RESOLUTION TIER (only runs when no instant native URL or known ytId worked)
  try {
    const resolved = await resolveFullAudioStream(track, failedStreamUrls);
    if (sessionId !== activePlaySessionId) return;

    if (resolved && resolved.streamUrl) {
      // 3A. Direct native audio stream
      if (resolved.streamUrl.startsWith('http') && !resolved.streamUrl.includes('preview') && resolved.streamUrl !== 'yt-iframe' && !failedStreamUrls.has(resolved.streamUrl)) {
        track.streamUrl = resolved.streamUrl;
        track.source = resolved.source || 'Studio Master Audio (320kbps Lossless)';
        if (resolved.duration) track.duration = resolved.duration;
        const played = await playOnNativeAudio(track, sessionId);
        if (sessionId !== activePlaySessionId) return;
        if (played) {
          console.log('[Pulse Studio Master] Successfully playing native master stream:', resolved.source);
          return;
        }
        failedStreamUrls.add(resolved.streamUrl);
        invalidateCachedStream(track, resolved.streamUrl);
      }

      // 3B. resolveFullAudioStream resolved to yt-iframe
      if (resolved.streamUrl === 'yt-iframe' && resolved.ytId) {
        track.ytId = resolved.ytId;
        track.source = 'Studio Master Audio (Hi-Res HD)';
        console.log('[Pulse Studio Master] Playing via YouTube IFrame (resolved):', resolved.ytId);
        const ytSuccess = await playOnYouTubeIframe(resolved.ytId, track, sessionId);
        if (sessionId !== activePlaySessionId) return;
        if (ytSuccess) return;
      }
    }
  } catch (e) {
    console.warn('[Pulse Studio Master] Stream resolution notice:', e);
  }

  if (sessionId !== activePlaySessionId) return;

  // 4. FALLBACK TIER: If we already have a ytId and haven't given up on it, try YouTube IFrame
  const knownYtId = track.ytId || (track.id && String(track.id).startsWith('ytm-') ? String(track.id).replace('ytm-', '') : null);
  if (knownYtId && knownYtId.length >= 8) {
    console.log('[Pulse Studio Master] Fallback YouTube IFrame playback for:', knownYtId);
    const ytSuccess = await playOnYouTubeIframe(knownYtId, track, sessionId);
    if (sessionId !== activePlaySessionId) return;
    if (ytSuccess) return;
  }

  // 5. If absolutely everything failed, notify user and auto-skip to next (only if still active)
  if (sessionId === activePlaySessionId && typeof window.showToast === 'function') {
    isPlaying = false;
    updatePlayPauseUI();
    window.showToast(`Unable to stream "${track.title}" right now. Trying next...`, 'warning', 2500);
    setTimeout(() => {
      if (sessionId === activePlaySessionId && playQueue.length > 1) playNext();
    }, 1500);
  }
}

let lastToggleTime = 0;

export function togglePlay() {
  const now = Date.now();
  if (now - lastToggleTime < 250) {
    return; // Prevent rapid double-clicks from duplicate event handlers
  }
  lastToggleTime = now;

  if (isPlaying) {
    pause();
  } else {
    resume();
  }
}

export function pause() {
  // Cancel any pending YouTube load waiting for onReady so it won't auto-play after pause
  cancelPendingYtRequest();

  // 1. Guaranteed pause on Native Audio
  if (audio) {
    try { audio.pause(); } catch (e) { }
  }

  // 2. Guaranteed pause on YouTube IFrame API
  if (ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
    try { ytPlayer.pauseVideo(); } catch (e) { }
  }

  isPlaying = false;
  if (window.pulseState) window.pulseState.isPlaying = false;
  updatePlayPauseUI();
  updateMediaSessionPlaybackState('paused');
}

export function resume() {
  if (!currentTrack) {
    if (typeof window.showToast === 'function') {
      window.showToast('🎵 Choose any song from discovery or search to start playing!', 'info', 2500);
    }
    return;
  }

  if (activeEngine === 'youtube') {
    if (ytPlayer && ytPlayerReady && typeof ytPlayer.playVideo === 'function') {
      try { ytPlayer.playVideo(); } catch (e) { }
    } else {
      playTrack(currentTrack);
      return;
    }
  } else {
    const a = getAudio();
    const rawSrc = a ? a.getAttribute('src') : '';
    if (a && rawSrc && !rawSrc.includes('about:blank')) {
      a.play().catch(() => { });
    } else if (currentTrack.ytId || currentTrack.id) {
      playTrack(currentTrack);
      return;
    }
  }

  isPlaying = true;
  if (window.pulseState) window.pulseState.isPlaying = true;
  updatePlayPauseUI();
  updateMediaSessionPlaybackState('playing');
}

export async function playNext() {
  if (playQueue.length === 0 && !currentTrack) return;

  // 1. Shuffle Mode
  if (isShuffle && playQueue.length > 1) {
    queueIndex = Math.floor(Math.random() * playQueue.length);
    playTrack(playQueue[queueIndex], playQueue);
    return;
  }

  // 2. Explicit Queue Remaining
  if (queueIndex < playQueue.length - 1) {
    queueIndex = queueIndex + 1;
    playTrack(playQueue[queueIndex], playQueue);
    return;
  }

  // 3. End of Queue or Single Track: Autoplay Similar Songs
  if (isAutoplaySimilar && currentTrack) {
    const sessionBefore = activePlaySessionId;
    try {
      const nextSimilar = await getNextSuggestedTrack(currentTrack, playQueue, playedHistory);
      if (sessionBefore !== activePlaySessionId) return;
      if (nextSimilar) {
        playQueue.push(nextSimilar);
        queueIndex = playQueue.length - 1;
        if (typeof window.showToast === 'function') {
          window.showToast(`✨ Autoplaying similar song: "${nextSimilar.title}"`, 'info', 3000);
        }
        playTrack(nextSimilar, playQueue);
        return;
      }
    } catch (e) {
      console.warn('[Pulse Autoplay] Error fetching similar next track:', e);
    }
    if (sessionBefore !== activePlaySessionId) return;
  }

  // 4. Default Loop Fallback
  if (playQueue.length > 0) {
    queueIndex = (queueIndex + 1) % playQueue.length;
    playTrack(playQueue[queueIndex], playQueue);
  }
}

export function playPrevious() {
  if (playQueue.length === 0) return;
  if (currentTime > 3) {
    seekTo(0);
    return;
  }
  queueIndex = (queueIndex - 1 + playQueue.length) % playQueue.length;
  playTrack(playQueue[queueIndex], playQueue);
}

export function seekTo(seconds) {
  currentTime = seconds;
  if (activeEngine === 'native') {
    getAudio().currentTime = seconds;
  } else if (activeEngine === 'youtube' && ytPlayer && ytPlayer.seekTo) {
    ytPlayer.seekTo(seconds, true);
  }
  updateTimeUI();
  updateMediaSessionPositionState();
}

export function seekForward5() {
  const a = getAudio();
  if (!a || !a.duration) return;
  seekTo(Math.min(a.duration, a.currentTime + 5));
}

export function seekBackward5() {
  const a = getAudio();
  if (!a) return;
  seekTo(Math.max(0, a.currentTime - 5));
}

export function setVolume(vol) {
  currentVolume = Math.max(0, Math.min(1, vol));

  // Native
  getAudio().volume = currentVolume;

  // Youtube
  if (ytPlayer && ytPlayer.setVolume) {
    ytPlayer.setVolume(currentVolume * 100);
  }

  if (currentVolume > 0) isMuted = false;
  updateVolumeUI();
}

export function toggleMute() {
  if (isMuted) {
    setVolume(previousVolume || 0.8);
    isMuted = false;
  } else {
    previousVolume = currentVolume;
    setVolume(0);
    isMuted = true;
  }
  updateVolumeUI();
}

export function toggleShuffle() {
  isShuffle = !isShuffle;
  const btns = document.querySelectorAll('#btn-shuffle, #fs-btn-shuffle');
  btns.forEach(b => b.classList.toggle('active-ctrl', isShuffle));
  if (typeof window.showToast === 'function') {
    window.showToast(`Shuffle is ${isShuffle ? 'ON' : 'OFF'}`, 'info', 1500);
  }
}

export function toggleRepeat() {
  isRepeat = !isRepeat;
  const btns = document.querySelectorAll('#btn-repeat, #fs-btn-repeat');
  btns.forEach(b => b.classList.toggle('active-ctrl', isRepeat));
  if (typeof window.showToast === 'function') {
    window.showToast(`Repeat is ${isRepeat ? 'ON' : 'OFF'}`, 'info', 1500);
  }
}

// -----------------------------------------------------------------------------
// MAXIMIZE & MINIMIZE CONTROLS
// -----------------------------------------------------------------------------

export function maximizePlayer() {
  toggleFullscreen(true);
}

export function minimizePlayer() {
  toggleFullscreen(false);
}

export function toggleFullscreen(forceState) {
  const fsModal = document.getElementById('fullscreen-player');
  if (!fsModal) return;

  const shouldOpen = typeof forceState === 'boolean' ? forceState : !fsModal.classList.contains('active');
  isMaximized = shouldOpen;

  if (shouldOpen) {
    fsModal.classList.add('active');
    document.body.style.overflow = 'hidden';

    // Start Visualizer Canvas if present
    if (window.pulseVisualizerInstance) {
      window.pulseVisualizerInstance.start();
    }

    if (currentTrack) {
      updateTrackInfoUI(currentTrack);
      if (typeof window.loadTrackLyrics === 'function') {
        window.loadTrackLyrics(currentTrack);
      }
    }
  } else {
    fsModal.classList.remove('active');
    document.body.style.overflow = '';
  }
}

// -----------------------------------------------------------------------------
// UI SYNCHRONIZATION HELPERS
// -----------------------------------------------------------------------------

function formatTime(secs) {
  if (isNaN(secs) || secs < 0) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function updateTimeUI() {
  const formattedCur = formatTime(currentTime);
  const formattedDur = formatTime(duration);

  const curTimeEls = document.querySelectorAll('#player-time-current, #playbar-current-time, #fs-time-current');
  const durTimeEls = document.querySelectorAll('#player-time-total, #playbar-duration, #fs-time-total');
  const progressBars = document.querySelectorAll('#player-progress-fill, #playbar-progress-fill, #mini-top-progress-fill, #fs-progress-fill');
  const seekers = document.querySelectorAll('#player-seek-slider, #playbar-seeker, #fs-seek-slider');

  curTimeEls.forEach(el => el.textContent = formattedCur);
  durTimeEls.forEach(el => el.textContent = formattedDur);

  const pct = duration > 0 ? (currentTime / duration) * 100 : 0;
  progressBars.forEach(el => { el.style.width = `${pct}%`; });
  if (!isSeeking) {
    seekers.forEach(el => {
      el.value = pct;
      el.style.background = `linear-gradient(to right, #38bdf8 0%, #a855f7 ${pct}%, rgba(255,255,255,0.15) ${pct}%, rgba(255,255,255,0.15) 100%)`;
    });
  }
}

function updatePlayPauseUI() {
  const playIcons = document.querySelectorAll('.playbar-play-icon, #btn-play-pause i, #playbar-play-btn i, #mobile-play-btn i, #fullscreen-play-btn i, #fs-play-pause-btn i');
  playIcons.forEach(icon => {
    if (isPlaying) {
      icon.className = 'fa-solid fa-pause';
    } else {
      icon.className = 'fa-solid fa-play';
    }
  });

  const playerBar = document.getElementById('player-bar');
  if (playerBar) {
    playerBar.classList.toggle('is-playing', isPlaying);
  }

  const eqWaves = document.querySelectorAll('#playbar-eq-wave, .playbar-eq-wave');
  eqWaves.forEach(wave => {
    if (isPlaying) wave.classList.remove('hidden');
    else wave.classList.add('hidden');
  });

  const fsPlayer = document.getElementById('fullscreen-player');
  if (fsPlayer) {
    fsPlayer.classList.toggle('playing', isPlaying);
  }

  const disks = document.querySelectorAll('#fullscreen-album-art, #fs-album-art');
  disks.forEach(disk => {
    disk.classList.remove('playing-spin');
  });

  if (typeof window !== 'undefined' && typeof window.updateActiveCardStates === 'function') {
    window.updateActiveCardStates(currentTrack, isPlaying);
  }
}

function updateVolumeUI() {
  const volBars = document.querySelectorAll('#volume-progress-fill, #player-volume-fill, #fs-volume-fill');
  const volSliders = document.querySelectorAll('#volume-slider, #player-volume-slider, #fs-volume-slider');
  const volIcons = document.querySelectorAll('#volume-icon, #player-volume-icon, #fs-volume-icon');

  volSliders.forEach(s => { s.value = currentVolume * 100; });
  volBars.forEach(b => { b.style.width = `${currentVolume * 100}%`; });

  volIcons.forEach(icon => {
    if (currentVolume === 0 || isMuted) {
      icon.className = 'fa-solid fa-volume-xmark';
    } else if (currentVolume < 0.5) {
      icon.className = 'fa-solid fa-volume-low';
    } else {
      icon.className = 'fa-solid fa-volume-high';
    }
  });
}

export function resetPlaybarToEmpty() {
  currentTrack = null;
  isPlaying = false;
  currentTime = 0;
  duration = 0;

  const playerBar = document.getElementById('player-bar');
  if (playerBar) playerBar.classList.add('player-bar-idle');

  const titleEls = document.querySelectorAll('#player-title, #playbar-title, #fullscreen-track-title, #fs-track-title, #drawer-np-title');
  titleEls.forEach(el => {
    el.textContent = 'Select a song to play';
    el.classList.add('player-title-empty');
  });

  const artistEls = document.querySelectorAll('#player-artist, #playbar-artist, #fullscreen-track-artist, #fs-track-artist, #drawer-np-artist');
  artistEls.forEach(el => {
    el.textContent = 'Pulse Lossless Studio';
    el.classList.add('player-artist-empty');
  });

  const coverEls = document.querySelectorAll('#player-thumb, #playbar-cover, #fullscreen-cover-img, #drawer-np-thumb');
  coverEls.forEach(el => {
    if (el.tagName === 'IMG') {
      el.src = '/pulse-logo.png';
      el.classList.add('player-thumb-idle');
    }
  });

  const fsArt = document.getElementById('fs-album-art');
  if (fsArt) fsArt.style.backgroundImage = 'none';

  document.querySelectorAll('#player-time-current, #playbar-current-time, #fs-time-current').forEach(el => { el.textContent = '0:00'; });
  document.querySelectorAll('#player-time-total, #playbar-duration, #fs-time-total').forEach(el => { el.textContent = '0:00'; });
  document.querySelectorAll('#player-progress-fill, #playbar-progress-fill, #mini-top-progress-fill, #fs-progress-fill').forEach(el => { el.style.width = '0%'; });
  document.querySelectorAll('#player-seek-slider, #playbar-seeker, #fs-seek-slider').forEach(el => { el.value = 0; });

  const eqWave = document.getElementById('playbar-eq-wave');
  if (eqWave) eqWave.classList.add('hidden');

  const qualityBadge = document.getElementById('playbar-quality-badge');
  if (qualityBadge) qualityBadge.style.display = 'none';

  const fsQualityBadge = document.getElementById('fs-quality-badge');
  if (fsQualityBadge) fsQualityBadge.innerHTML = `<i class="fa-solid fa-crown" style="color: #fbbf24; font-size: 9px;"></i> 320kbps ULTRA HD`;

  updatePlayPauseUI();
}

function updateTrackInfoUI(track) {
  if (!track) {
    resetPlaybarToEmpty();
    return;
  }
  const playerBar = document.getElementById('player-bar');
  if (playerBar) playerBar.classList.remove('player-bar-idle');

  const is320k = (track.source && track.source.includes('320')) || (track.streamUrl && track.streamUrl.includes('320'));
  const isYt = activeEngine === 'youtube' || track.streamUrl === 'yt-iframe';
  const badgeLabel = is320k ? '320kbps ULTRA HD' : (isYt ? 'Hi-Res HD' : 'STUDIO MASTER');

  const qualityBadge = document.getElementById('playbar-quality-badge');
  if (qualityBadge) {
    qualityBadge.style.display = 'inline-flex';
    qualityBadge.innerHTML = `<i class="fa-solid fa-crown" style="color: #fbbf24; font-size: 8px;"></i> <span id="playbar-quality-badge-text">${badgeLabel}</span>`;
    qualityBadge.title = `Sound Quality: ${badgeLabel} (Click to open audio settings)`;
  }

  const qualityBtnLabel = document.getElementById('playbar-quality-btn-label');
  if (qualityBtnLabel) {
    qualityBtnLabel.textContent = is320k ? '320k HD' : 'Hi-Res';
  }

  const fsQualityBadge = document.getElementById('fs-quality-badge');
  if (fsQualityBadge) {
    fsQualityBadge.innerHTML = `<i class="fa-solid fa-crown" style="color: #fbbf24; font-size: 9px;"></i> ${badgeLabel}`;
  }

  const titleEls = document.querySelectorAll('#player-title, #playbar-title, #fullscreen-track-title, #fs-track-title, #drawer-np-title');
  const artistEls = document.querySelectorAll('#player-artist, #playbar-artist, #fullscreen-track-artist, #fs-track-artist, #drawer-np-artist');
  const coverEls = document.querySelectorAll('#player-thumb, #playbar-cover, #fullscreen-cover-img, #fullscreen-album-art, #fs-album-art, #drawer-np-thumb');
  const badgeEls = document.querySelectorAll('#player-source-badge, #playbar-source-badge, #fs-source-badge');

  titleEls.forEach(el => { el.classList.remove('player-title-empty'); });
  artistEls.forEach(el => { el.classList.remove('player-artist-empty'); });
  coverEls.forEach(el => { if (el.tagName === 'IMG') el.classList.remove('player-thumb-idle'); });

  let coverUrl = track.coverUrl || track.cover;
  if (!coverUrl || coverUrl.includes('photo-1511671782779-c97d3d27a1d4') || coverUrl.includes('music-cover.svg')) {
    if (track.ytId) {
      coverUrl = `https://i.ytimg.com/vi/${track.ytId}/hqdefault.jpg`;
    } else if (typeof window !== 'undefined' && window.PulseAIHealer && typeof window.PulseAIHealer.generateHarmonicCoverSvg === 'function') {
      coverUrl = window.PulseAIHealer.generateHarmonicCoverSvg(track.title, track.artist);
    } else {
      coverUrl = '/pulse-logo.png';
    }
  }

  titleEls.forEach(el => { el.textContent = track.title || 'Untitled Track'; });
  artistEls.forEach(el => { el.textContent = track.artist || 'Pulse Artist'; });
  coverEls.forEach(el => {
    if (el.tagName === 'IMG') {
      el.src = coverUrl;
      el.dataset.title = track.title || '';
      el.dataset.artist = track.artist || '';
      el.dataset.ytid = track.ytId || '';
      el.onerror = function () {
        this.onerror = null;
        if (typeof window !== 'undefined' && window.PulseAIHealer && typeof window.PulseAIHealer.generateHarmonicCoverSvg === 'function') {
          this.src = window.PulseAIHealer.generateHarmonicCoverSvg(track.title, track.artist);
        }
      };
    } else {
      el.style.backgroundImage = `url('${coverUrl}')`;
    }
  });

  const bgBlur = document.getElementById('fs-bg-blur');
  if (bgBlur) {
    bgBlur.style.backgroundImage = `url('${coverUrl}')`;
  }

  const appWallpaper = document.getElementById('app-dynamic-wallpaper');
  if (appWallpaper) {
    appWallpaper.style.backgroundImage = `url('${coverUrl}')`;
    appWallpaper.classList.add('active-wallpaper');
  }

  badgeEls.forEach(el => {
    el.textContent = track.source || 'Ad-Free Opus Pure Audio';
  });

  updateFavoriteButtonUI(track.id);
  if (typeof window !== 'undefined' && typeof window.updateOfflineButtonUI === 'function') {
    window.updateOfflineButtonUI(track.id);
  }

  if (typeof window !== 'undefined' && typeof window.updateActiveCardStates === 'function') {
    window.updateActiveCardStates(track, isPlaying);
  }
}

export function downloadCurrentTrackWallpaper() {
  if (typeof window !== 'undefined' && typeof window.downloadTrackWallpaper === 'function') {
    window.downloadTrackWallpaper(currentTrack);
  }
}

export function updateFavoriteButtonUI(trackId) {
  const favBtns = document.querySelectorAll('#btn-player-like, #playbar-fav-btn, #fullscreen-fav-btn, #fs-btn-like');
  const isFav = isFavorite(trackId);
  favBtns.forEach(btn => {
    const icon = btn.querySelector('i') || btn;
    if (icon) {
      if (isFav) {
        icon.className = 'fa-solid fa-heart';
        btn.style.color = '#ff007a';
      } else {
        icon.className = 'fa-regular fa-heart';
        btn.style.color = 'var(--text-muted)';
      }
    }
  });
}

export function addCurrentToPlaylist() {
  if (!currentTrack) return;
  if (typeof window !== 'undefined' && window.openAddToPlaylistModal) {
    window.openAddToPlaylistModal(currentTrack);
  }
}

export async function toggleCurrentTrackFavorite() {
  if (!currentTrack) return;
  const trackId = currentTrack.id;
  if (isFavorite(trackId)) {
    await removeFavorite(trackId);
    if (typeof window.showToast === 'function') {
      window.showToast(`Removed "${currentTrack.title}" from Liked Songs`, 'info', 2000);
    }
  } else {
    await addFavorite(currentTrack);
    if (typeof window.showToast === 'function') {
      window.showToast(`Added "${currentTrack.title}" to Liked Songs ❤️`, 'success', 2000);
    }
  }
  updateFavoriteButtonUI(trackId);
}

export async function fetchAndRenderSimilarTracks(track) {
  if (!track) return;
  try {
    const similar = await getSimilarTracks(track, 15);
    currentSimilarTracks = similar || [];
    renderQueueAndSuggestionsUI();
  } catch (err) {
    console.warn('[Pulse Recommendations] Failed to fetch similar songs:', err);
  }
}

export function toggleAutoplaySimilar(forceVal) {
  isAutoplaySimilar = typeof forceVal === 'boolean' ? forceVal : !isAutoplaySimilar;
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('pulse_autoplay_similar', isAutoplaySimilar.toString());
  }
  updateAutoplaySwitchUI();
  if (typeof window.showToast === 'function') {
    window.showToast(`Autoplay Similar Songs is ${isAutoplaySimilar ? 'ON ✨' : 'OFF'}`, 'info', 2000);
  }
}

function updateAutoplaySwitchUI() {
  const switches = document.querySelectorAll('.autoplay-similar-switch-checkbox, #autoplay-toggle-checkbox, #fs-autoplay-checkbox');
  switches.forEach(s => {
    s.checked = isAutoplaySimilar;
  });
}

export function renderQueueAndSuggestionsUI() {
  renderQueueUI();
  renderSimilarTracksUI();
  updateAutoplaySwitchUI();
}

function renderQueueUI() {
  const container = document.getElementById('playbar-queue-list') || document.getElementById('fs-queue-list') || document.getElementById('drawer-queue-list');
  if (!container) return;

  if (playQueue.length === 0) {
    container.innerHTML = '<div style="padding: 1.5rem; text-align: center; color: var(--text-muted); font-size: 0.88rem;">Queue is empty</div>';
    return;
  }

  container.innerHTML = playQueue.map((t, idx) => `
    <div class="queue-item ${idx === queueIndex ? 'active-queue-item' : ''}" onclick="window.PulsePlaybar.playTrackAtQueueIndex(${idx})" style="display: flex; align-items: center; gap: 0.85rem; padding: 0.6rem 0.85rem; border-radius: 12px; margin-bottom: 0.4rem; cursor: pointer; transition: all 0.2s ease; background: ${idx === queueIndex ? 'rgba(168,85,247,0.15)' : 'rgba(255,255,255,0.03)'}; border: 1px solid ${idx === queueIndex ? 'rgba(168,85,247,0.4)' : 'rgba(255,255,255,0.06)'};">
      <span style="font-size: 0.8rem; font-weight: 700; color: ${idx === queueIndex ? 'var(--accent-purple)' : 'var(--text-muted)'}; width: 22px; text-align: center;">${idx === queueIndex ? '<i class="fa-solid fa-volume-high"></i>' : idx + 1}</span>
      <img src="${t.coverUrl || (t.ytId ? `https://i.ytimg.com/vi/${t.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80')}" alt="cover" class="queue-item-thumb" style="width: 40px; height: 40px; border-radius: 8px; object-fit: cover;" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80';">
      <div class="queue-item-details" style="flex: 1; min-width: 0; overflow: hidden;">
        <div class="queue-item-title" style="font-size: 0.9rem; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(t.title)}</div>
        <div class="queue-item-artist" style="font-size: 0.78rem; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(t.artist)}</div>
      </div>
      <div class="queue-item-actions" onclick="event.stopPropagation()" style="display: flex; gap: 0.4rem;">
        ${idx !== queueIndex ? `
          <button class="btn-icon-micro" onclick="window.PulsePlaybar.removeTrackFromQueue(${idx})" title="Remove from queue" style="background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 4px;">
            <i class="fa-solid fa-xmark"></i>
          </button>
        ` : ''}
      </div>
    </div>
  `).join('');
}

function renderSimilarTracksUI() {
  const drawerSimilarContainer = document.getElementById('drawer-similar-tracks-list');
  const fsSimilarContainer = document.getElementById('fs-similar-tracks-list') || document.getElementById('fs-similar-panel-content');
  const homeSimilarContainer = document.getElementById('home-similar-shelf-tracks');
  const homeShelfSection = document.getElementById('home-recommended-shelf');

  if (homeShelfSection) {
    if (currentTrack && currentSimilarTracks.length > 0) {
      homeShelfSection.style.display = 'block';
      const seedTitleEl = document.getElementById('home-similar-seed-title');
      if (seedTitleEl) seedTitleEl.textContent = `Similar to "${currentTrack.title}" by ${currentTrack.artist.split(',')[0]}`;
    } else {
      homeShelfSection.style.display = 'none';
    }
  }

  const itemsHtml = currentSimilarTracks.length === 0 ? `
    <div style="padding: 2rem; text-align: center; color: var(--text-muted); font-size: 0.85rem;">
      <i class="fa-solid fa-wand-magic-sparkles" style="font-size: 1.5rem; color: var(--accent-purple); opacity: 0.5; margin-bottom: 0.5rem;"></i>
      <p>Analyzing sound style & curating next similar tracks...</p>
    </div>
  ` : currentSimilarTracks.map((t, idx) => `
    <div class="similar-track-item hover-glow" onclick="window.PulsePlaybar.playSimilarTrackAtIndex(${idx})" style="display: flex; align-items: center; justify-content: space-between; padding: 0.65rem 0.85rem; border-radius: 12px; background: rgba(255,255,255,0.035); border: 1px solid var(--border-glass); margin-bottom: 0.45rem; cursor: pointer; transition: all 0.25s ease;">
      <div style="display: flex; align-items: center; gap: 0.85rem; flex: 1; min-width: 0;">
        <div style="position: relative; width: 44px; height: 44px; border-radius: 8px; overflow: hidden; flex-shrink: 0;">
          <img src="${t.coverUrl || (t.ytId ? `https://i.ytimg.com/vi/${t.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80')}" alt="${escapeHtml(t.title)}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80';">
          <div class="similar-play-hover" style="position: absolute; inset: 0; background: rgba(0,0,0,0.4); display: flex; align-items: center; justify-content: center; opacity: 0; transition: opacity 0.2s;">
            <i class="fa-solid fa-play" style="color: #fff; font-size: 0.85rem;"></i>
          </div>
        </div>
        <div style="flex: 1; min-width: 0; overflow: hidden;">
          <div style="font-size: 0.9rem; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(t.title)}</div>
          <div style="font-size: 0.78rem; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px;">${escapeHtml(t.artist)}</div>
          <div style="margin-top: 3px; display: flex; align-items: center; gap: 0.35rem;">
            <span class="similar-badge" style="font-size: 0.68rem; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: rgba(168,85,247,0.18); color: ${t.matchColor || '#c084fc'}; border: 1px solid rgba(168,85,247,0.3); display: inline-flex; align-items: center; gap: 3px;">
              <i class="fa-solid ${t.matchIcon || 'fa-sparkles'}" style="font-size: 0.6rem;"></i> ${escapeHtml(t.matchBadge || 'Similar Vibe')}
            </span>
            <span style="font-size: 0.68rem; color: var(--text-muted);">${escapeHtml(t.recommendationReason || '')}</span>
          </div>
        </div>
      </div>
      <div class="similar-track-actions" onclick="event.stopPropagation()" style="display: flex; align-items: center; gap: 0.4rem; margin-left: 0.75rem;">
        <button class="btn-player-icon" onclick="window.PulsePlaybar.queueTrackNext(window.PulsePlaybar.getSimilarTracks()[${idx}])" title="Play Next ⏭️" style="width: 32px; height: 32px; border-radius: 50%; background: rgba(255,255,255,0.06); border: 1px solid var(--border-glass); color: #fff; font-size: 0.75rem;">
          <i class="fa-solid fa-arrow-turn-down-right"></i>
        </button>
        <button class="btn-player-icon" onclick="window.PulsePlaybar.addTrackToQueueEnd(window.PulsePlaybar.getSimilarTracks()[${idx}])" title="Add to queue (+)" style="width: 32px; height: 32px; border-radius: 50%; background: rgba(255,255,255,0.06); border: 1px solid var(--border-glass); color: #fff; font-size: 0.75rem;">
          <i class="fa-solid fa-plus"></i>
        </button>
      </div>
    </div>
  `).join('');

  if (drawerSimilarContainer) drawerSimilarContainer.innerHTML = itemsHtml;
  if (fsSimilarContainer) fsSimilarContainer.innerHTML = itemsHtml;

  if (homeSimilarContainer && currentSimilarTracks.length > 0) {
    homeSimilarContainer.innerHTML = currentSimilarTracks.slice(0, 8).map((t, idx) => `
      <div class="music-card hover-glow" onclick="window.PulsePlaybar.playSimilarTrackAtIndex(${idx})" style="min-width: 160px; width: 160px; flex-shrink: 0; background: rgba(255,255,255,0.03); border: 1px solid var(--border-glass); padding: 0.75rem; border-radius: 12px; cursor: pointer; transition: all 0.25s ease;">
        <div class="card-image-wrapper" style="position: relative; width: 100%; aspect-ratio: 1; border-radius: 8px; overflow: hidden; margin-bottom: 0.6rem;">
          <img src="${t.coverUrl || (t.ytId ? `https://i.ytimg.com/vi/${t.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80')}" alt="${escapeHtml(t.title)}" style="width: 100%; height: 100%; object-fit: cover;" loading="lazy" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80';">
          <div class="card-play-overlay" style="position: absolute; inset: 0; background: rgba(0,0,0,0.4); display: flex; align-items: center; justify-content: center; opacity: 0; transition: opacity 0.2s;">
            <button class="btn-card-play" style="width: 40px; height: 40px; border-radius: 50%; background: var(--accent-primary); border: none; color: #fff; cursor: pointer; display: flex; align-items: center; justify-content: center;"><i class="fa-solid fa-play"></i></button>
          </div>
          <span style="position: absolute; top: 6px; right: 6px; font-size: 0.65rem; font-weight: 700; background: rgba(0,0,0,0.85); color: ${t.matchColor || '#c084fc'}; padding: 2px 6px; border-radius: 6px;">${escapeHtml(t.matchBadge || 'Similar')}</span>
        </div>
        <div class="card-meta">
          <div style="font-size: 0.9rem; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(t.title)}</div>
          <div style="font-size: 0.75rem; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px;">${escapeHtml(t.artist)}</div>
        </div>
      </div>
    `).join('');
  }
}

export function playSimilarTrackAtIndex(index) {
  if (index >= 0 && index < currentSimilarTracks.length) {
    const track = currentSimilarTracks[index];
    playTrack(track, [track, ...currentSimilarTracks]);
  }
}

export function queueTrackNext(track) {
  if (!track) return;
  const insertIdx = queueIndex + 1;
  playQueue.splice(insertIdx, 0, track);
  renderQueueAndSuggestionsUI();
  if (typeof window.showToast === 'function') {
    window.showToast(`Queued next: "${track.title}" ⏭️`, 'success', 2000);
  }
}

export function addTrackToQueueEnd(track) {
  if (!track) return;
  playQueue.push(track);
  renderQueueAndSuggestionsUI();
  if (typeof window.showToast === 'function') {
    window.showToast(`Added to queue: "${track.title}" ➕`, 'success', 2000);
  }
}

export function removeTrackFromQueue(index) {
  if (index >= 0 && index < playQueue.length && index !== queueIndex) {
    const removed = playQueue.splice(index, 1)[0];
    if (index < queueIndex) queueIndex--;
    renderQueueAndSuggestionsUI();
    if (typeof window.showToast === 'function') {
      window.showToast(`Removed "${removed.title}" from queue`, 'info', 1500);
    }
  }
}

export async function startRadioForCurrentTrack() {
  if (!currentTrack) return;
  try {
    const radioQueue = await generateSimilarRadioQueue(currentTrack, 25);
    playTrack(currentTrack, radioQueue);
    if (typeof window.showToast === 'function') {
      window.showToast(`📻 Started Similar Radio based on "${currentTrack.title}"`, 'success', 3000);
    }
  } catch (e) { }
}

export function playTrackAtQueueIndex(index) {
  if (index >= 0 && index < playQueue.length) {
    queueIndex = index;
    playTrack(playQueue[queueIndex], playQueue);
  }
}



// -----------------------------------------------------------------------------
// EVENT LISTENERS BINDING
// -----------------------------------------------------------------------------

function initPlaybarController() {
  getAudio();

  // Maximize / Minimize Click Bindings
  document.querySelectorAll('.player-left, #player-thumb, #player-info, #playbar-maximize-btn, .btn-mobile-expand').forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('.player-track-actions') || (e.target.closest('button') && !e.target.closest('#playbar-maximize-btn, .btn-mobile-expand'))) {
        return;
      }
      maximizePlayer();
    });
  });

  const minBtn = document.getElementById('btn-fs-minimize');
  if (minBtn) {
    minBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      minimizePlayer();
    });
  }

  // Direct click-to-seek on progress-bar-wrapper
  document.querySelectorAll('.progress-bar-wrapper').forEach(wrapper => {
    wrapper.addEventListener('click', (e) => {
      if (e.target.tagName === 'INPUT') return;
      const rect = wrapper.getBoundingClientRect();
      const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      if (duration > 0) {
        seekTo(pos * duration);
      }
    });
  });

  // Direct click on player-bar top edge to seek on mobile & desktop
  const playerBarEl = document.getElementById('player-bar');
  if (playerBarEl) {
    playerBarEl.addEventListener('click', (e) => {
      const rect = playerBarEl.getBoundingClientRect();
      if (e.clientY - rect.top <= 10 && duration > 0 && !e.target.closest('button')) {
        const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        seekTo(pos * duration);
      }
    });
  }

  // High-precision Playbar Wrapper Click Seeking & Tooltips
  const progressWrappers = document.querySelectorAll('.progress-bar-wrapper, #playbar-progress-wrapper, #fs-progress-wrapper');
  progressWrappers.forEach(wrap => {
    wrap.addEventListener('click', (e) => {
      if (e.target.tagName && e.target.tagName.toLowerCase() === 'input') return;
      const rect = wrap.getBoundingClientRect();
      if (rect.width > 0 && duration > 0) {
        const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        seekTo(pos * duration);
        const pct = pos * 100;
        document.querySelectorAll('#player-progress-fill, #playbar-progress-fill, #mini-top-progress-fill, #fs-progress-fill').forEach(el => {
          el.style.width = `${pct}%`;
        });
      }
    });

    const tooltip = wrap.querySelector('.seek-hover-tooltip');
    if (tooltip) {
      wrap.addEventListener('mousemove', (e) => {
        const rect = wrap.getBoundingClientRect();
        if (rect.width > 0 && duration > 0) {
          const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          tooltip.textContent = formatTime(pos * duration);
          tooltip.style.left = `${pos * 100}%`;
          tooltip.style.opacity = '1';
        }
      });
      wrap.addEventListener('mouseleave', () => {
        tooltip.style.opacity = '0';
      });
    }
  });

  const seekers = document.querySelectorAll('#player-seek-slider, #playbar-seeker, #fs-seek-slider');
  seekers.forEach(seeker => {
    seeker.addEventListener('input', (e) => {
      isSeeking = true;
      const pct = parseFloat(e.target.value);
      currentTime = (pct / 100) * duration;
      const formattedCur = formatTime(currentTime);
      document.querySelectorAll('#player-time-current, #playbar-current-time, #fs-time-current').forEach(el => {
        el.textContent = formattedCur;
      });
      document.querySelectorAll('#player-progress-fill, #playbar-progress-fill, #mini-top-progress-fill, #fs-progress-fill').forEach(el => {
        el.style.width = `${pct}%`;
      });
      // Synchronous real-time track line gradient fill while dragging
      seekers.forEach(s => {
        s.value = pct;
        s.style.background = `linear-gradient(to right, #38bdf8 0%, #a855f7 ${pct}%, rgba(255,255,255,0.15) ${pct}%, rgba(255,255,255,0.15) 100%)`;
      });
      if (typeof window.syncLiveLyrics === 'function') {
        window.syncLiveLyrics(currentTime);
      }
    });

    seeker.addEventListener('change', (e) => {
      isSeeking = false;
      const pct = parseFloat(e.target.value);
      seekTo((pct / 100) * duration);
    });
  });

  const volSliders = document.querySelectorAll('#volume-slider, #player-volume-slider, #fs-volume-slider');
  volSliders.forEach(slider => {
    slider.addEventListener('input', (e) => {
      setVolume(parseFloat(e.target.value) / 100);
    });
  });

  // Keyboard Shortcuts: Space, Arrows, Escape, M, L, Q, Ctrl+K, /
  window.addEventListener('keydown', (e) => {
    // Global Ctrl+K / Cmd+K works from anywhere
    if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const sInput = document.getElementById('global-search-input');
      if (sInput) {
        if (typeof window.switchView === 'function') window.switchView('search-view');
        sInput.focus();
        sInput.select();
      }
      return;
    }

    if (['input', 'textarea'].includes(e.target.tagName.toLowerCase())) return;

    if (e.key === '/') {
      e.preventDefault();
      const sInput = document.getElementById('global-search-input');
      if (sInput) {
        if (typeof window.switchView === 'function') window.switchView('search-view');
        sInput.focus();
      }
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.code === 'Escape') {
      if (isMaximized) {
        minimizePlayer();
      }
    } else if (e.code === 'ArrowRight') {
      seekForward5();
    } else if (e.code === 'ArrowLeft') {
      seekBackward5();
    } else if (e.code === 'ArrowUp') {
      e.preventDefault();
      setVolume(Math.min(1, currentVolume + 0.05));
    } else if (e.code === 'ArrowDown') {
      e.preventDefault();
      setVolume(Math.max(0, currentVolume - 0.05));
    } else if (e.key === 'm' || e.key === 'M') {
      toggleMute();
    } else if (e.key === 'l' || e.key === 'L') {
      if (typeof window.switchFullscreenView === 'function') {
        window.switchFullscreenView('lyrics');
      }
    } else if (e.key === 'q' || e.key === 'Q') {
      if (isMaximized && typeof window.switchFullscreenView === 'function') {
        window.switchFullscreenView('similar');
      } else if (typeof window.toggleQueueDrawer === 'function') {
        window.toggleQueueDrawer();
      }
    }
  });

  // Swipe down to minimize fullscreen player on mobile
  let fsStartY = 0;
  const fsPlayer = document.getElementById('fullscreen-player');
  if (fsPlayer) {
    fsPlayer.addEventListener('touchstart', (e) => {
      fsStartY = e.touches[0].clientY;
    }, { passive: true });

    fsPlayer.addEventListener('touchend', (e) => {
      const deltaY = e.changedTouches[0].clientY - fsStartY;
      if (deltaY > 80) {
        minimizePlayer();
      }
    });
  }

  // Listen to Firestore Favorites
  if (typeof onFavoritesChanged === 'function') {
    onFavoritesChanged(() => {
      if (currentTrack) updateFavoriteButtonUI(currentTrack.id);
    });
  }

  // Ensure playbar begins in a clean empty/idle state on fresh site entry
  resetPlaybarToEmpty();

  // Eagerly pre-initialize YouTube IFrame API for instant playback
  ensureYouTubeReady();
}

// -----------------------------------------------------------------------------
// NATIVE STUDIO AUDIO STREAM PLAYER
// -----------------------------------------------------------------------------
export async function playOnNativeAudio(track, sessionId = activePlaySessionId) {
  const stream = track?.streamUrl || '';
  if (!stream || !stream.startsWith('http') || stream.includes('preview') || stream.includes('audio-ssl.itunes.apple.com') || stream.includes('mzstatic')) {
    return false;
  }
  if (sessionId !== activePlaySessionId) return false;

  const a = getAudio();
  cancelPendingYtRequest();
  stopYouTubeNow();

  try {
    activeEngine = 'native';
    a._pulseManagedLoadSessionId = sessionId;
    a._pulseSwitching = true;
    if (a.src !== stream) {
      a.pause();
      a.muted = false;
      a.volume = currentVolume > 0 ? currentVolume : 0.8;
      a.src = stream;
    } else {
      a.muted = false;
      a.volume = currentVolume > 0 ? currentVolume : 0.8;
      a.currentTime = 0;
    }
    a._pulseSwitching = false;

    await a.play();
    if (sessionId !== activePlaySessionId) return false;

    isPlaying = true;
    if (window.pulseState) window.pulseState.isPlaying = true;
    track.source = track.source || 'Studio Audio Stream';
    updateTrackInfoUI(track);
    updatePlayPauseUI();
    updateMediaSessionPlaybackState('playing');
    return true;
  } catch (err) {
    a._pulseSwitching = false;
    // Superseded by a newer track switch or aborted intentionally — do not retry or fall back
    if (sessionId !== activePlaySessionId || (err && err.name === 'AbortError')) {
      return false;
    }
    console.warn('[Pulse Engine] Native Audio play notice:', err.message);
    // Only retry once on transient autoplay gesture denial (NotAllowedError); fail fast on broken/404 streams
    if (err && err.name === 'NotAllowedError') {
      try {
        a.muted = false;
        await a.play();
        if (sessionId !== activePlaySessionId) return false;
        isPlaying = true;
        if (window.pulseState) window.pulseState.isPlaying = true;
        updatePlayPauseUI();
        return true;
      } catch (retryErr) {
        return false;
      }
    }
    return false;
  } finally {
    if (a._pulseManagedLoadSessionId === sessionId) {
      a._pulseManagedLoadSessionId = null;
    }
  }
}

// -----------------------------------------------------------------------------
// INITIALIZE YOUTUBE IFRAME API & HYBRID PLAYBACK RESOLVER
// -----------------------------------------------------------------------------
function initYouTubePlayer(initialVideoId = '', retryCount = 0) {
  if (ytPlayerReady || ytInitializing || ytPlayer) return;
  ytInitializing = true;

  let container = document.getElementById('yt-player-container');
  if (!container) {
    let host = document.getElementById('global-yt-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'global-yt-host';
      host.className = 'global-yt-dock';
      host.style.cssText = 'position: fixed; bottom: 0; right: 0; width: 240px; height: 135px; z-index: -1; opacity: 0.01; pointer-events: none; overflow: hidden;';
      document.body.appendChild(host);
    }
    container = document.createElement('div');
    container.id = 'yt-player-container';
    host.appendChild(container);
  }

  if (typeof window.YT !== 'undefined' && window.YT.Player) {
    try {
      const playerOpts = {
        height: '100%',
        width: '100%',
        playerVars: {
          'autoplay': 0,
          'controls': 1,
          'playsinline': 1,
          'enablejsapi': 1,
          'rel': 0,
          'vq': 'small'
        },
        events: {
          'onReady': (event) => {
            ytPlayerReady = true;
            ytInitializing = false;
            try {
              ytPlayer.setVolume(currentVolume * 100);
            } catch (e) { }
            console.log('[Pulse Studio Master] YouTube IFrame API Ready — Primary engine online.');
            // Execute ONLY the latest pending play request if it matches the active session
            if (pendingYtRequest) {
              const req = pendingYtRequest;
              pendingYtRequest = null;
              if (req.sessionId === activePlaySessionId && req.videoId && req.track) {
                playOnYouTubeIframe(req.videoId, req.track, req.sessionId).then(res => {
                  if (typeof req.resolve === 'function') req.resolve(res);
                });
              } else if (typeof req.resolve === 'function') {
                req.resolve(false);
              }
            }
          },
          'onStateChange': (event) => {
            // Stop ghost YouTube audio immediately if user already switched to a native stream
            if (activeEngine !== 'youtube') {
              if (event.data === window.YT.PlayerState.PLAYING || event.data === window.YT.PlayerState.BUFFERING) {
                try { ytPlayer.stopVideo(); } catch (e) {}
              }
              return;
            }
            if (event.data === window.YT.PlayerState.PLAYING) {
              isPlaying = true;
              updatePlayPauseUI();
              updateMediaSessionPlaybackState('playing');
            } else if (event.data === window.YT.PlayerState.PAUSED) {
              // Ignore transient PAUSED event emitted while switching tracks before playback begins
              let pos = 0;
              try { pos = ytPlayer.getCurrentTime ? ytPlayer.getCurrentTime() : 0; } catch (e) {}
              if (pos < 0.2 && Date.now() - lastYtLoadTime < 700) return;
              isPlaying = false;
              updatePlayPauseUI();
              updateMediaSessionPlaybackState('paused');
            } else if (event.data === window.YT.PlayerState.ENDED) {
              if (isRepeat) {
                ytPlayer.seekTo(0, true);
                ytPlayer.playVideo();
              } else {
                playNext();
              }
            }
          },
          'onError': async (e) => {
            const errorCode = e?.data;
            const errSessionId = activePlaySessionId;
            const errTrack = currentTrack;
            console.warn('[Pulse Studio Master] YouTube IFrame error code:', errorCode);
            if (activeEngine === 'youtube' && isPlaying && errTrack) {
              // Delegate to Pulse AI Guardian for autonomous disambiguation and stream recovery
              if (typeof window !== 'undefined' && window.PulseAIHealer && typeof window.PulseAIHealer.handleYouTubeEmbedError === 'function') {
                await window.PulseAIHealer.handleYouTubeEmbedError(errorCode, ytPlayer, errTrack, errSessionId);
                return;
              }

              // Error 100 = video not found, 101/150 = embedding restricted by label
              if ((errorCode === 101 || errorCode === 150 || errorCode === 100) && !errTrack._hasRetriedAlternative) {
                errTrack._hasRetriedAlternative = true;
                console.log('[Pulse Studio Master] Attempting alternative video embed for:', errTrack.title);
                const altQuery = `${errTrack.title} ${errTrack.artist} audio lyrics`.trim();
                const altSuccess = await playOnYouTubeSearch(altQuery, errTrack, errSessionId);
                if (altSuccess || errSessionId !== activePlaySessionId) return;
              }
              const skipDelay = (errorCode === 100 || errorCode === 101 || errorCode === 150) ? 400 : 1000;
              setTimeout(() => {
                if (activeEngine === 'youtube' && errSessionId === activePlaySessionId) playNext();
              }, skipDelay);
            }
          }
        }
      };
      if (initialVideoId) {
        playerOpts.videoId = initialVideoId;
      }
      ytPlayer = new window.YT.Player('yt-player-container', playerOpts);
    } catch (e) {
      ytInitializing = false;
      console.warn('[Pulse Studio Master] Error instantiating YT Player:', e);
      // Retry up to 3 times with increasing delay
      if (retryCount < 3) {
        setTimeout(() => {
          // Re-create container for fresh attempt
          const oldContainer = document.getElementById('yt-player-container');
          if (oldContainer) {
            const parent = oldContainer.parentNode;
            oldContainer.remove();
            const newContainer = document.createElement('div');
            newContainer.id = 'yt-player-container';
            parent.appendChild(newContainer);
          }
          ytPlayer = null;
          ytPlayerReady = false;
          initYouTubePlayer(initialVideoId, retryCount + 1);
        }, 1000 * (retryCount + 1));
      }
    }
  } else {
    ytInitializing = false;
  }
}

/**
 * Ensures the YouTube IFrame API script is loaded and player is ready.
 * Handles the race condition where the API script may load before or after our module.
 */
function ensureYouTubeReady() {
  // If YT API is already loaded, init immediately
  if (typeof window.YT !== 'undefined' && window.YT.Player) {
    initYouTubePlayer();
    return;
  }

  // If the script tag doesn't exist yet, inject it
  if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    const firstScriptTag = document.getElementsByTagName('script')[0];
    if (firstScriptTag && firstScriptTag.parentNode) {
      firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
    } else {
      document.head.appendChild(tag);
    }
  }

  // Single deduplicated poller for API readiness
  if (ytPollInterval) return;
  let ytPollAttempts = 0;
  ytPollInterval = setInterval(() => {
    ytPollAttempts++;
    if (typeof window.YT !== 'undefined' && window.YT.Player) {
      clearInterval(ytPollInterval);
      ytPollInterval = null;
      initYouTubePlayer();
    } else if (ytPollAttempts > 100) {
      clearInterval(ytPollInterval);
      ytPollInterval = null;
      console.warn('[Pulse] YouTube IFrame API did not load after 10s');
    }
  }, 100);
}

export async function playOnYouTubeIframe(videoId, track, sessionId = activePlaySessionId) {
  if (!videoId || sessionId !== activePlaySessionId) return false;
  const cleanId = videoId.replace('ytm-', '').replace('yt-', '').trim();
  const a = getAudio();

  return new Promise((resolve) => {
    function executePlay() {
      if (sessionId !== activePlaySessionId) {
        resolve(false);
        return;
      }
      try {
        a._pulseSwitching = true;
        stopNativeAudioNow(a, true);
        a._pulseSwitching = false;
        activeEngine = 'youtube';
        lastYtLoadTime = Date.now();
        ytPlayer.loadVideoById({ videoId: cleanId });
        ytPlayer.playVideo();
        isPlaying = true;
        if (window.pulseState) window.pulseState.isPlaying = true;
        track.streamUrl = 'yt-iframe';
        track.source = 'Studio Master Audio (Hi-Res HD)';
        updateTrackInfoUI(track);
        updatePlayPauseUI();
        updateMediaSessionPlaybackState('playing');

        const host = document.getElementById('global-yt-host');
        if (host) host.classList.add('active-yt-video');

        if (ytTimeInterval) clearInterval(ytTimeInterval);
        ytTimeInterval = setInterval(() => {
          if (activeEngine === 'youtube' && isPlaying && ytPlayer && ytPlayer.getCurrentTime) {
            try {
              currentTime = ytPlayer.getCurrentTime() || 0;
              if (ytPlayer.getDuration) duration = ytPlayer.getDuration() || 220;
              if (currentTrack) currentTrack.duration = duration;
              updateTimeUI();
              updateMediaSessionPositionState();
              if (typeof window.syncLiveLyrics === 'function') {
                window.syncLiveLyrics(currentTime);
              }
            } catch (e) { }
          }
        }, 500);
        resolve(true);
      } catch (err) {
        a._pulseSwitching = false;
        console.warn('[Pulse Studio Master] YT Play error:', err);
        resolve(false);
      }
    }

    if (ytPlayer && (ytPlayerReady || typeof ytPlayer.loadVideoById === 'function')) {
      executePlay();
    } else {
      cancelPendingYtRequest();
      pendingYtRequest = { sessionId, videoId: cleanId, track, resolve };
      ensureYouTubeReady();
      let attempts = 0;
      const interval = setInterval(() => {
        attempts++;
        if (sessionId !== activePlaySessionId || !pendingYtRequest || pendingYtRequest.sessionId !== sessionId) {
          clearInterval(interval);
          resolve(false);
          return;
        }
        if (ytPlayer && (ytPlayerReady || typeof ytPlayer.loadVideoById === 'function')) {
          clearInterval(interval);
          if (pendingYtRequest && pendingYtRequest.sessionId === sessionId) {
            pendingYtRequest = null;
            executePlay();
          } else {
            resolve(false);
          }
        } else if (attempts > 100) {
          clearInterval(interval);
          if (pendingYtRequest && pendingYtRequest.sessionId === sessionId) {
            pendingYtRequest = null;
          }
          console.warn('[Pulse Studio Master] YouTube IFrame failed to become ready after 10s');
          resolve(false);
        }
      }, 100);
    }
  });
}

export async function playOnYouTubeSearch(query, track, sessionId = activePlaySessionId) {
  if (!query || sessionId !== activePlaySessionId) return false;
  try {
    const hits = await searchYouTubeMusic(query, 2);
    if (sessionId !== activePlaySessionId) return false;
    if (hits && hits.length > 0 && hits[0].ytId) {
      track.ytId = hits[0].ytId;
      return await playOnYouTubeIframe(hits[0].ytId, track, sessionId);
    }
  } catch (e) { }
  return false;
}

// Global hook for YouTube Iframe API callback
if (typeof window !== 'undefined') {
  window.onYouTubeIframeAPIReady = function () {
    initYouTubePlayer();
  };

  // Also check immediately in case API script already loaded
  if (typeof window.YT !== 'undefined' && window.YT.Player) {
    initYouTubePlayer();
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      initPlaybarController();
      ensureYouTubeReady();
    });
  } else {
    initPlaybarController();
    ensureYouTubeReady();
  }
}

const playbarController = {
  playTrack,
  togglePlay,
  togglePlayPause: togglePlay,
  pause,
  resume,
  playNext,
  playPrevious,
  playPrev: playPrevious,
  seekTo,
  seekBackward5,
  seekForward5,
  maximize: maximizePlayer,
  minimize: minimizePlayer,
  maximizePlayer,
  minimizePlayer,
  toggleFullscreen,
  setVolume,
  toggleMute,
  toggleShuffle,
  toggleRepeat,
  toggleCurrentTrackFavorite,
  addCurrentToPlaylist,
  downloadCurrentTrack,
  downloadTrack: downloadCurrentTrack,
  downloadCurrentTrackWallpaper,
  playTrackAtQueueIndex,
  getAudio,
  getActiveEngine: () => activeEngine,
  setActiveEngine: (eng) => { activeEngine = eng; },
  getActiveSessionId: () => activePlaySessionId,
  getYtPlayer: () => ytPlayer,
  playOnYouTubeIframe,
  playOnYouTubeSearch,
  playOnNativeAudio,
  getCurrentTrack: () => currentTrack,
  getIsPlaying: () => isPlaying,
  getPlayQueue: () => playQueue,
  getIsMaximized: () => isMaximized,
  getSimilarTracks: () => currentSimilarTracks,
  getAutoplaySimilar: () => isAutoplaySimilar,
  toggleAutoplaySimilar,
  queueTrackNext,
  addTrackToQueueEnd,
  removeTrackFromQueue,
  playSimilarTrackAtIndex,
  startRadioForCurrentTrack,
  renderQueueAndSuggestionsUI,
  resetPlaybarToEmpty
};

if (typeof window !== 'undefined') {
  Object.assign(window.PulsePlaybar, playbarController);
}

export default playbarController;

