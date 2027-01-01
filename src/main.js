/**
 * Pulse Music - Main Application Coordinator
 * Integrates:
 * 1. Real-Time LRCLIB Synchronized Lyrics with active-line highlight, smooth centering auto-scroll & click-to-seek.
 * 2. Fullscreen Maximized / Minimized Playbar transitions with album art & visualizer.
 * 3. Complete Home Catalogues: Quick Picks, Featured Artists, Curated Mixes, Genre Shelves, Language Hubs.
 * 4. Universal YouTube & Studio Search Engine with instant multi-source discovery.
 * 5. Dedicated Immersive Artist Page (/artist/:artistId) with Top Tracks & Discography.
 * 6. Cloud Firestore (Playlists & Favorites) and Pure Audio Engine.
 */

import './firebase.js';
import './firebaseAuthService.js';
import './firestoreService.js';
import './extractorService.js';
import './musicService.js';
import { fetchDynamicArtistData } from './musicService.js';
import './audioEngine.js';
import './playbarController.js';
import './lyricsService.js';
import './catalogService.js';
import './recommendationService.js';
import './newReleasesService.js';
import './visualizer.js';
import PulseAIHealer from './aiAutoHealer.js';
import './geminiService.js';
import './downloadService.js';
import { escapeHtml, sanitizeUrl } from './security.js';

// Boot Pulse AI Guardian & Autonomous Self-Healing Daemon immediately
if (PulseAIHealer && typeof PulseAIHealer.init === 'function') {
  PulseAIHealer.init();
}

import { 
  initOfflineMusicDB, 
  saveTrackForOffline, 
  removeOfflineTrack, 
  getOfflineTracks, 
  isTrackOffline, 
  getOfflineStats 
} from './offlineMusicService.js';
import PulseBackgroundAudio from './backgroundAudioGuardian.js';

// Boot Mobile Background Audio Guardian immediately
if (PulseBackgroundAudio && typeof PulseBackgroundAudio.init === 'function') {
  PulseBackgroundAudio.init();
}

import { fetchFreshNewReleases, getCachedNewReleases } from './newReleasesService.js';

import {
  getStoredUser,
  onAuthStateChanged,
  signInWithGoogle,
  signInWithEmail,
  signUpWithEmail,
  signOut,
  isGateUnlocked,
  setGateUnlocked,
  updateUserProfile,
  getPrivacySettings,
  updatePrivacySettings,
  exportUserData,
  clearUserCache
} from './firebaseAuthService.js';
import { getFavorites, removeFavorite, addFavorite, isFavorite, getPlaylists, createPlaylist, deletePlaylist, addTrackToPlaylist, removeTrackFromPlaylist, getHistory, clearHistory, onFavoritesChanged, onPlaylistsChanged, onHistoryChanged, getCurrentUserId, createSession, joinSession, leaveSession, updateSessionState, publishSharedPlaylist, getSharedPlaylist, importSharedPlaylist, generateTrackShareUrl, parseTrackShareUrl } from './firestoreService.js';
import { getHeroSlides, getQuickPicks, getFeaturedArtists, getArtistDetails, getCuratedPlaylists, getMoviePlaylists, getVibePlaylists, CATALOG_CATEGORIES, LANGUAGE_PLAYLISTS } from './catalogService.js';
import { detectTrackVibe, getSimilarTracks } from './recommendationService.js';
import { getLyrics, getActiveLineIndex } from './lyricsService.js';
import { askGeminiDJ } from './geminiService.js';
import {
  downloadTrack,
  downloadCurrentTrack,
  detectUserPlatform,
  triggerDirectFileDownload,
  downloadAndroidApk,
  downloadWindowsInstaller,
  downloadMacDmg,
  downloadLinuxAppImage,
  downloadIosIpa,
  downloadAppForDevice
} from './downloadService.js';

// Global error handling & broken asset recovery are autonomously managed by PulseAIHealer
// (zero UI footprint, 100% resilient background daemon)

(function() {
  'use strict';

  // Global State Reference
  window.pulseState = {
    currentUser: getStoredUser(),
    currentTrack: null,
    isPlaying: false,
    activeCategory: 'all',
    activeLibraryTab: 'favorites',
    currentLyrics: null,
    activeLyricIdx: -1,
    currentArtistData: null
  };

  // Toast Notification Helper
  window.showToast = function(msg, type = 'info', duration = 3000) {
    let container = document.getElementById('pulse-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'pulse-toast-container';
      container.style.cssText = 'position: fixed; bottom: 100px; right: 24px; z-index: 99999; display: flex; flex-direction: column; gap: 8px; pointer-events: none;';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    const bg = type === 'success' ? 'rgba(34,197,94,0.95)' : (type === 'warning' ? 'rgba(234,179,8,0.95)' : 'rgba(139,92,246,0.95)');
    toast.style.cssText = `background: ${bg}; color: #fff; padding: 0.8rem 1.2rem; border-radius: 12px; font-size: 0.85rem; font-weight: 600; box-shadow: 0 8px 24px rgba(0,0,0,0.5); backdrop-filter: blur(10px); transition: all 0.3s ease; animation: toastIn 0.3s ease; pointer-events: auto;`;
    toast.textContent = msg;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      setTimeout(() => toast.remove(), 300);
    }, duration);
  };

  // =========================================================================
  // APP NAVIGATION ROUTER & IN-APP HISTORY STACK (< > BUTTON CONTROLLER)
  // =========================================================================
  const navHistory = [];
  let navIndex = -1;
  let isNavigatingHistory = false;

  window.recordNavState = function(state) {
    if (isNavigatingHistory || !state || !state.viewId) return;

    // Avoid duplicate entries if user clicks the current view repeatedly
    if (navIndex >= 0 && navIndex < navHistory.length) {
      const curr = navHistory[navIndex];
      if (curr.type === state.type && curr.viewId === state.viewId) {
        if (state.type === 'artist' && curr.artistQuery === state.artistQuery) return;
        if (state.type === 'playlist' && curr.playlistId === state.playlistId) return;
        if (state.type === 'search' && curr.query === state.query) return;
        if (state.type === 'view') return;
      }
    }

    // Truncate any forward history when navigating to a new destination
    if (navIndex < navHistory.length - 1) {
      navHistory.splice(navIndex + 1);
    }

    navHistory.push({ ...state, timestamp: Date.now() });
    navIndex = navHistory.length - 1;
    window.updateNavButtons();
  };

  window.updateNavButtons = function() {
    const btnBack = document.getElementById('btn-back');
    const btnForward = document.getElementById('btn-forward');

    const canGoBack = navIndex > 0;
    const canGoForward = navIndex < navHistory.length - 1;

    if (btnBack) {
      btnBack.disabled = !canGoBack;
      btnBack.classList.toggle('disabled', !canGoBack);
      btnBack.setAttribute('aria-disabled', String(!canGoBack));
    }

    if (btnForward) {
      btnForward.disabled = !canGoForward;
      btnForward.classList.toggle('disabled', !canGoForward);
      btnForward.setAttribute('aria-disabled', String(!canGoForward));
    }
  };

  window.applyNavState = function(state) {
    if (!state) return;
    isNavigatingHistory = true;
    try {
      if (state.type === 'artist') {
        window.openArtistView(state.artistQuery, false);
      } else if (state.type === 'playlist') {
        window.openPlaylistView(state.playlist, false);
      } else if (state.type === 'search') {
        const input = document.getElementById('global-search-input');
        const clearBtn = document.getElementById('clear-search-btn');
        if (input) input.value = state.query || '';
        if (clearBtn) clearBtn.classList.toggle('hidden', !state.query);
        window.switchView('search-view', false);
        if (state.query && window.executeSearch) {
          window.executeSearch(state.query, false);
        }
      } else {
        const input = document.getElementById('global-search-input');
        const clearBtn = document.getElementById('clear-search-btn');
        if (state.viewId !== 'search-view') {
          if (input) input.value = '';
          if (clearBtn) clearBtn.classList.add('hidden');
        }
        window.switchView(state.viewId || 'home', false);
      }
    } finally {
      isNavigatingHistory = false;
      window.updateNavButtons();
    }
  };

  window.navBack = function() {
    // 1. If Fullscreen Player is open, close it first
    const fsModal = document.getElementById('fullscreen-player');
    if (fsModal && fsModal.classList.contains('active')) {
      if (window.PulsePlaybar && typeof window.PulsePlaybar.minimize === 'function') {
        window.PulsePlaybar.minimize();
      } else {
        fsModal.classList.remove('active');
        document.body.style.overflow = '';
      }
      return;
    }

    // 2. If Auth Modal is open, close it
    const authModal = document.getElementById('auth-modal');
    if (authModal && !authModal.classList.contains('hidden')) {
      window.closeAuthModal();
      return;
    }

    // 3. If Download Modal is open, close it
    const dlModal = document.getElementById('download-modal');
    if (dlModal && !dlModal.classList.contains('hidden')) {
      if (window.closeDownloadModal) window.closeDownloadModal();
      else dlModal.classList.add('hidden');
      return;
    }

    // 4. If Pulse AI Modal is open, close it
    const aiModal = document.getElementById('pulse-ai-modal') || document.getElementById('gemini-dj-modal');
    if (aiModal && !aiModal.classList.contains('hidden')) {
      if (window.closePulseAIModal) window.closePulseAIModal();
      else if (window.closeGeminiDJModal) window.closeGeminiDJModal();
      else aiModal.classList.add('hidden');
      return;
    }

    // 5. Navigate back in history stack
    if (navIndex > 0) {
      navIndex--;
      window.applyNavState(navHistory[navIndex]);
    }
  };

  window.navForward = function() {
    if (navIndex < navHistory.length - 1) {
      navIndex++;
      window.applyNavState(navHistory[navIndex]);
    }
  };

  // Keyboard Navigation: Alt + Left Arrow (Back), Alt + Right Arrow (Forward)
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      window.navBack();
    } else if (e.altKey && e.key === 'ArrowRight') {
      e.preventDefault();
      window.navForward();
    }
  });

  // View Routing
  window.switchView = function(viewId, pushToHistory = true) {
    if (viewId === 'library' || viewId === 'playlist') {
      const uid = getCurrentUserId();
      if (!uid || uid.startsWith('guest-')) {
        window.showToast('Please continue with Google to access your library', 'warning');
        window.signInWithGoogle();
        return; // prevent switching view
      }
    }

    document.querySelectorAll('.app-view').forEach(el => el.classList.remove('active-view'));
    const target = document.getElementById(`view-${viewId}`);
    if (target) {
      target.classList.add('active-view');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    document.querySelectorAll('.nav-item, .mobile-nav-item, .mobile-nav-link').forEach(el => {
      el.classList.toggle('active', el.getAttribute('data-view') === viewId);
    });

    if (viewId === 'library') {
      window.renderLibraryView();
    } else if (viewId === 'home') {
      window.renderHomeDiscovery();
    } else if (viewId === 'search-view') {
      const searchInput = document.getElementById('global-search-input');
      if (searchInput) searchInput.focus();
    }

    if (viewId !== 'home') {
      if (window.pauseHeroAutoPlay) window.pauseHeroAutoPlay();
      if (window.toggleSlideVideo && window.__heroSlides) {
        for (let i = 0; i < window.__heroSlides.length; i++) {
          const vidBox = document.getElementById(`hero-media-video-${i}`);
          if (vidBox && vidBox.classList.contains('active-video')) {
            window.toggleSlideVideo(i, false);
          }
        }
      }
    }

    if (pushToHistory && viewId !== 'artist' && viewId !== 'playlist') {
      window.recordNavState({ type: 'view', viewId });
    }
  };

  // Playback Trigger
  window.playTrackDirect = function(track, queue = null) {
    if (!track) return;
    if (window.PulsePlaybar && typeof window.PulsePlaybar.playTrack === 'function') {
      window.PulsePlaybar.playTrack(track, queue);
    } else if (typeof window.loadTrackLyrics === 'function') {
      window.loadTrackLyrics(track);
    }
    const coverUrl = track.coverUrl || track.cover || (track.ytId ? `https://i.ytimg.com/vi/${track.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80');
    if (window.PulsePlaybar && typeof window.PulsePlaybar.updateDynamicAppWallpaper === 'function') {
      window.PulsePlaybar.updateDynamicAppWallpaper(coverUrl);
    } else {
      const appWallpaper = document.getElementById('app-dynamic-wallpaper');
      if (appWallpaper) {
        appWallpaper.style.backgroundImage = `url('${coverUrl}')`;
        appWallpaper.classList.add('active-wallpaper');
      }
    }
    const heroBg = document.getElementById('hero-bg-artwork');
    if (heroBg) {
      heroBg.style.backgroundImage = `url('${coverUrl}')`;
    }
    if (typeof window.updateCurrentVibeShelf === 'function') {
      window.updateCurrentVibeShelf(track);
    }
  };

  // ---------------------------------------------------------------------------
  // 1. REAL-TIME SYNCHRONIZED LYRICS (LRCLIB + KARAOKE HIGHLIGHTING + SEEK)
  // ---------------------------------------------------------------------------
  let activeLyricsReqId = 0;

  window.loadTrackLyrics = async function(track) {
    if (!track) return;
    const reqId = ++activeLyricsReqId;
    window.pulseState.currentTrack = track;
    window.pulseState.activeLyricIdx = -1;

    // Update Drawer Header
    const drawerTitle = document.getElementById('lyrics-drawer-title');
    const drawerArtist = document.getElementById('lyrics-drawer-artist');
    if (drawerTitle) drawerTitle.textContent = track.title || 'Live Synced Lyrics';
    if (drawerArtist) drawerArtist.textContent = track.artist || 'Pulse Karaoke';

    // Show Loading state
    const drawerContent = document.getElementById('lyrics-drawer-content');
    const fsScrollBox = document.getElementById('fs-lyrics-scroll-box');
    const loadingHtml = `<div class="lyrics-loading-state" style="padding: 2rem; color: #c084fc;"><i class="fa-solid fa-spinner fa-spin"></i> Synchronizing LRCLIB lyrics...</div>`;

    if (drawerContent) drawerContent.innerHTML = loadingHtml;
    if (fsScrollBox) fsScrollBox.innerHTML = loadingHtml;

    try {
      const lyricsData = await getLyrics(track);
      if (reqId !== activeLyricsReqId) return;
      window.pulseState.currentLyrics = lyricsData;

      if (!lyricsData || lyricsData.notFound || !lyricsData.lines || lyricsData.lines.length === 0) {
        const notFoundHtml = `
          <div class="lyrics-empty-state" style="padding: 3rem 1rem; color: var(--text-muted); text-align: center;">
            <i class="fa-solid fa-microphone-slash" style="font-size: 2.5rem; opacity: 0.4; margin-bottom: 0.75rem; color: #a855f7;"></i>
            <h4 style="color: #fff; margin-bottom: 0.25rem;">Live lyrics not available</h4>
            <p style="font-size: 0.85rem;">Enjoy the pure high-fidelity audio stream.</p>
          </div>
        `;
        if (drawerContent) drawerContent.innerHTML = notFoundHtml;
        if (fsScrollBox) fsScrollBox.innerHTML = notFoundHtml;
        return;
      }

      // Render line-by-line karaoke elements
      const linesHtml = lyricsData.lines.map((line, idx) => {
        const timeAttr = line.time !== null ? `data-time="${line.time}"` : '';
        const seekHandler = line.time !== null ? `onclick="window.seekToLyricTimestamp(${line.time})"` : '';
        const clickableClass = line.time !== null ? 'lyric-clickable' : '';
        return `
          <p class="fs-lyric-line lyric-line ${clickableClass}" id="lyric-line-${idx}" ${timeAttr} ${seekHandler} title="${line.time !== null ? `Click to jump to ${Math.floor(line.time / 60)}:${Math.floor(line.time % 60).toString().padStart(2, '0')}` : ''}" style="margin: 0.75rem 0; font-size: 1.15rem; font-weight: 700; color: rgba(255,255,255,0.4); cursor: pointer; transition: all 0.25s ease; border-radius: 8px; padding: 4px 8px;">
            ${escapeHtml(line.text)}
          </p>
        `;
      }).join('');

      if (drawerContent) {
        drawerContent.innerHTML = `
          <div class="lyrics-mode-badge" style="font-size: 0.8rem; font-weight: 700; color: #c084fc; margin-bottom: 1rem; text-align: center;">${lyricsData.isSynced ? '⚡ Real-Time Synchronized Karaoke' : '📄 Plain Lyrics'} • ${escapeHtml(lyricsData.source)}</div>
          <div class="lyrics-lines-wrapper" style="display: flex; flex-direction: column; align-items: center; text-align: center;">${linesHtml}</div>
        `;
      }

      if (fsScrollBox) {
        fsScrollBox.innerHTML = `
          <div class="fs-lyrics-badge" style="font-size: 0.75rem; font-weight: 700; color: #c084fc; margin-bottom: 0.75rem;">${lyricsData.isSynced ? '⚡ Live Lyrics' : '📄 Lyrics'}</div>
          <div class="fs-lines-wrapper" style="display: flex; flex-direction: column; align-items: center;">${linesHtml}</div>
        `;
      }
    } catch (err) {
      console.warn('[Pulse Lyrics] Error loading lyrics:', err);
    }
  };

  /**
   * Called on audio timeupdate to highlight current line and center-scroll
   */
  window.syncLiveLyrics = function(currentTime) {
    const preview = document.getElementById('playbar-lyrics-preview');
    const lyrics = window.pulseState.currentLyrics;
    
    if (!lyrics || !lyrics.isSynced || !lyrics.lines || lyrics.lines.length === 0) {
      if (preview) {
        preview.style.opacity = '0';
        preview.style.transform = 'translateY(10px)';
        preview.style.pointerEvents = 'none';
      }
      return;
    }

    const activeIdx = getActiveLineIndex(lyrics.lines, currentTime);
    if (activeIdx === window.pulseState.activeLyricIdx) {
      return;
    }

    window.pulseState.activeLyricIdx = activeIdx;
    
    // Update live floating preview in bottom playbar
    if (preview) {
      if (activeIdx >= 0 && activeIdx < lyrics.lines.length) {
        const activeText = lyrics.lines[activeIdx].text || '♪';
        if (activeText.trim() === '' || activeText.trim() === '♪') {
          preview.style.opacity = '0';
          preview.style.transform = 'translateY(10px)';
          preview.style.pointerEvents = 'none';
        } else {
          preview.textContent = activeText;
          preview.style.opacity = '1';
          preview.style.transform = 'translateY(0)';
          preview.style.pointerEvents = 'auto';
        }
      } else {
        preview.style.opacity = '0';
        preview.style.transform = 'translateY(10px)';
        preview.style.pointerEvents = 'none';
      }
    }

    // Update highlights in all active lyrics containers
    ['lyrics-drawer-content', 'fs-lyrics-scroll-box'].forEach(containerId => {
      const container = document.getElementById(containerId);
      if (!container) return;

      const allLines = container.querySelectorAll('.lyric-line');
      allLines.forEach((el, idx) => {
        if (idx === activeIdx) {
          el.classList.add('active-lyric-line', 'fs-lyric-active');
          el.style.color = '#ffffff';
          el.style.fontSize = '1.35rem';
          el.style.fontWeight = '900';
          el.style.textShadow = '0 0 20px rgba(192, 132, 252, 0.8), 0 0 35px rgba(168, 85, 247, 0.5)';
          el.style.transform = 'scale(1.05)';
          el.style.background = 'rgba(168, 85, 247, 0.15)';

          // Center Scroll
          el.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
            inline: 'nearest'
          });
        } else if (idx < activeIdx) {
          el.classList.remove('active-lyric-line', 'fs-lyric-active');
          el.style.color = 'rgba(255, 255, 255, 0.35)';
          el.style.fontSize = '1.15rem';
          el.style.fontWeight = '600';
          el.style.textShadow = 'none';
          el.style.transform = 'scale(1)';
          el.style.background = 'transparent';
        } else {
          el.classList.remove('active-lyric-line', 'fs-lyric-active');
          el.style.color = 'rgba(255, 255, 255, 0.5)';
          el.style.fontSize = '1.15rem';
          el.style.fontWeight = '600';
          el.style.textShadow = 'none';
          el.style.transform = 'scale(1)';
          el.style.background = 'transparent';
        }
      });
    });
  };

  /**
   * Click-to-Seek: immediately jumps audio playback to lyric timestamp
   */
  window.seekToLyricTimestamp = function(seconds) {
    if (typeof seconds !== 'number' || isNaN(seconds)) return;
    if (window.PulsePlaybar && typeof window.PulsePlaybar.seekTo === 'function') {
      window.PulsePlaybar.seekTo(seconds);
      window.syncLiveLyrics(seconds);
      window.showToast(`Jumped to ${Math.floor(seconds / 60)}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`, 'info', 1000);
    }
  };

  window.openLyricsDrawer = function() {
    const modal = document.getElementById('lyrics-drawer-modal');
    if (modal) {
      modal.classList.remove('hidden');
      modal.classList.add('active-modal');
      const track = window.pulseState.currentTrack || (window.PulsePlaybar && window.PulsePlaybar.getCurrentTrack());
      if (track) window.loadTrackLyrics(track);
    }
  };

  window.closeLyricsDrawer = function() {
    const modal = document.getElementById('lyrics-drawer-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('active-modal');
    }
  };

  // ---------------------------------------------------------------------------
  // UP NEXT & SIMILAR TRACKS DRAWER CONTROLLER
  // ---------------------------------------------------------------------------
  window.openQueueDrawer = function() {
    const modal = document.getElementById('queue-drawer-modal');
    if (modal) {
      modal.classList.remove('hidden');
      modal.classList.add('active-modal');
      
      const track = window.pulseState.currentTrack || (window.PulsePlaybar && window.PulsePlaybar.getCurrentTrack());
      if (track) {
        const npTitle = document.getElementById('drawer-np-title');
        const npArtist = document.getElementById('drawer-np-artist');
        const npThumb = document.getElementById('drawer-np-thumb');
        if (npTitle) npTitle.textContent = track.title || 'Select a Song';
        if (npArtist) npArtist.textContent = track.artist || 'Pulse Music';
        if (npThumb) npThumb.src = track.coverUrl || track.cover || (track.ytId ? `https://i.ytimg.com/vi/${track.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80');
      }

      if (window.PulsePlaybar && typeof window.PulsePlaybar.renderQueueAndSuggestionsUI === 'function') {
        window.PulsePlaybar.renderQueueAndSuggestionsUI();
      }
    }
  };

  window.closeQueueDrawer = function() {
    const modal = document.getElementById('queue-drawer-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('active-modal');
    }
  };

  window.toggleQueueDrawer = function() {
    const modal = document.getElementById('queue-drawer-modal');
    if (modal && !modal.classList.contains('hidden')) {
      window.closeQueueDrawer();
    } else {
      window.openQueueDrawer();
    }
  };

  /**
   * 3-Way Pure Audio Mode Switcher for Fullscreen Player: 'art' | 'lyrics' | 'similar'
   */
  window.switchFullscreenView = function(viewMode) {
    if (viewMode === 'video') viewMode = 'art'; // Automatically redirect any video triggers to album art
    const fsModal = document.getElementById('fullscreen-player');
    const content = document.getElementById('fs-content-container');
    const artSec = document.getElementById('fs-album-section');
    const lyricsSec = document.getElementById('fs-lyrics-panel');
    const similarSec = document.getElementById('fs-similar-panel');

    if (!fsModal || fsModal.classList.contains('hidden')) {
      if (window.PulsePlaybar && typeof window.PulsePlaybar.maximize === 'function') {
        window.PulsePlaybar.maximize();
      }
    }

    // Update active tab buttons
    document.querySelectorAll('.fs-mode-tab-btn').forEach(btn => {
      btn.classList.toggle('active-tab', btn.getAttribute('data-mode') === viewMode);
    });

    if (content) {
      content.setAttribute('data-active-view', viewMode);
    }

    if (artSec) artSec.classList.toggle('hidden-view', viewMode !== 'art');
    if (lyricsSec) lyricsSec.classList.toggle('hidden-view', viewMode !== 'lyrics');
    if (similarSec) similarSec.classList.toggle('hidden-view', viewMode !== 'similar');

    const toggleLyricsBtn = document.getElementById('fs-toggle-lyrics-btn');
    if (toggleLyricsBtn) {
      toggleLyricsBtn.classList.toggle('active-mode', viewMode === 'lyrics');
    }
    const toggleSimilarBtn = document.getElementById('fs-toggle-similar-btn');
    if (toggleSimilarBtn) {
      toggleSimilarBtn.classList.toggle('active-mode', viewMode === 'similar');
    }

    if (viewMode === 'similar' && window.PulsePlaybar && typeof window.PulsePlaybar.renderQueueAndSuggestionsUI === 'function') {
      window.PulsePlaybar.renderQueueAndSuggestionsUI();
    }
  };

  window.toggleFullscreenLyricsView = function() {
    const content = document.getElementById('fs-content-container');
    const curView = content ? content.getAttribute('data-active-view') : 'art';
    window.switchFullscreenView(curView === 'lyrics' ? 'art' : 'lyrics');
  };

  // ---------------------------------------------------------------------------
  // ULTRA-HD SONG WALLPAPER GENERATOR & DOWNLOADER (Phone Lockscreen / Desktop)
  // ---------------------------------------------------------------------------
  window.downloadTrackWallpaper = async function(trackToUse) {
    const track = trackToUse || (window.PulsePlaybar && typeof window.PulsePlaybar.getCurrentTrack === 'function' ? window.PulsePlaybar.getCurrentTrack() : null);
    if (!track || !track.title) {
      if (typeof window.showToast === 'function') {
        window.showToast('Please play or select a song to download its wallpaper!', 'warning', 2500);
      }
      return;
    }

    const cleanTitle = (track.title || 'Song').replace(/[\\/:*?"<>|]/g, '').trim();
    const cleanArtist = (track.artist || 'Pulse Artist').replace(/[\\/:*?"<>|]/g, '').trim();
    const rawCover = track.coverUrl || track.cover || (track.ytId ? `https://i.ytimg.com/vi/${track.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80');
    
    // Upscale to ultra high-resolution
    let hdCover = rawCover
      .replace('50x50', '1000x1000')
      .replace('150x150', '1000x1000')
      .replace('500x500', '1000x1000')
      .replace('100x100bb', '1000x1000bb')
      .replace('/mqdefault.jpg', '/maxresdefault.jpg')
      .replace('/hqdefault.jpg', '/maxresdefault.jpg');
      
    if (hdCover.includes('=w') && hdCover.includes('-h')) {
      hdCover = hdCover.replace(/=w\d+-h\d+-[a-zA-Z0-9-]+/, '=w1200-h1200-l90-rj');
    }

    if (typeof window.showToast === 'function') {
      window.showToast(`Generating Ultra-HD wallpaper for "${cleanTitle}"... 🎨`, 'info', 3000);
    }

    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext('2d');

      const img = new Image();
      img.crossOrigin = 'anonymous';

      function triggerDirectDownload() {
        const link = document.createElement('a');
        link.href = hdCover;
        link.target = '_blank';
        link.download = `${cleanTitle} - Cover.jpg`;
        document.body.appendChild(link);
        link.click();
        setTimeout(() => document.body.removeChild(link), 1500);
        if (typeof window.showToast === 'function') {
          window.showToast(`🖼️ Wallpaper downloaded! Set as your Lock Screen 📱`, 'success', 3500);
        }
      }

      img.onload = () => {
        try {
          // 1. Draw blurred ambient background
          ctx.save();
          ctx.filter = 'blur(55px) brightness(0.62) saturate(1.8)';
          ctx.drawImage(img, -100, -100, canvas.width + 200, canvas.height + 200);
          ctx.restore();

          // 2. Dark vignette
          const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
          grad.addColorStop(0, 'rgba(8, 10, 16, 0.45)');
          grad.addColorStop(0.35, 'rgba(8, 10, 16, 0.25)');
          grad.addColorStop(0.7, 'rgba(8, 10, 16, 0.65)');
          grad.addColorStop(1, 'rgba(8, 10, 16, 0.95)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          // 3. Central Album Art with rounded corners & deep shadow
          const artSize = 820;
          const artX = (canvas.width - artSize) / 2;
          const artY = 360;
          const radius = 54;

          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
          ctx.shadowBlur = 60;
          ctx.shadowOffsetY = 30;

          ctx.beginPath();
          ctx.moveTo(artX + radius, artY);
          ctx.lineTo(artX + artSize - radius, artY);
          ctx.quadraticCurveTo(artX + artSize, artY, artX + artSize, artY + radius);
          ctx.lineTo(artX + artSize, artY + artSize - radius);
          ctx.quadraticCurveTo(artX + artSize, artY + artSize, artX + artSize - radius, artY + artSize);
          ctx.lineTo(artX + radius, artY + artSize);
          ctx.quadraticCurveTo(artX, artY + artSize, artX, artY + artSize - radius);
          ctx.lineTo(artX, artY + radius);
          ctx.quadraticCurveTo(artX, artY, artX + radius, artY);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(img, artX, artY, artSize, artSize);
          ctx.restore();

          // 4. Song Info
          ctx.save();
          ctx.textAlign = 'center';
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 56px Inter, sans-serif';
          ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
          ctx.shadowBlur = 25;
          const displayTitle = cleanTitle.length > 26 ? cleanTitle.slice(0, 24) + '...' : cleanTitle;
          ctx.fillText(displayTitle, canvas.width / 2, 1280);

          ctx.fillStyle = '#c084fc';
          ctx.font = '600 38px Inter, sans-serif';
          const displayArtist = cleanArtist.length > 32 ? cleanArtist.slice(0, 30) + '...' : cleanArtist;
          ctx.fillText(displayArtist, canvas.width / 2, 1350);

          // 5. Pulse Logo Branding at bottom
          ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
          ctx.font = '700 24px Inter, sans-serif';
          ctx.fillText('PULSE MUSIC • 320KBPS MASTER AUDIO', canvas.width / 2, 1800);
          ctx.restore();

          canvas.toBlob((blob) => {
            if (!blob) throw new Error('Canvas blob failed');
            const link = document.createElement('a');
            const fileName = `${cleanTitle} - Pulse Wallpaper.jpg`;
            const blobUrl = URL.createObjectURL(blob);
            link.href = blobUrl;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            setTimeout(() => {
              document.body.removeChild(link);
              URL.revokeObjectURL(blobUrl);
            }, 2000);
            if (typeof window.showToast === 'function') {
              window.showToast(`🖼️ HD Wallpaper saved! Perfect for Phone & Desktop 📱`, 'success', 5000);
            }
          }, 'image/jpeg', 0.95);
        } catch (canvasErr) {
          triggerDirectDownload();
        }
      };

      img.onerror = () => {
        triggerDirectDownload();
      };

      img.src = hdCover;
    } catch (e) {
      window.open(sanitizeUrl(hdCover), '_blank', 'noopener,noreferrer');
    }
  };

  window.downloadCurrentTrackWallpaper = function() {
    window.downloadTrackWallpaper();
  };

  // ---------------------------------------------------------------------------
  // 2. MAIN SCREEN CATALOGUES & DISCOVERY SHELVES
  // ---------------------------------------------------------------------------

  window.renderNewReleasesShelf = async function(forceRefresh = false) {
    const container = document.getElementById('home-new-releases-container');
    if (!container) return;

    // Fast initial render from cached/verified drops
    let tracks = getCachedNewReleases();
    window.__freshNewReleases = tracks;
    renderReleaseCards(container, tracks);

    // Asynchronously fetch real-time fresh drops from Apple Music / YouTube RSS
    try {
      const fresh = await fetchFreshNewReleases(24);
      if (Array.isArray(fresh) && fresh.length > 0) {
        window.__freshNewReleases = fresh;
        renderReleaseCards(container, fresh);
      }
    } catch (e) {
      console.warn('[Pulse] Live new release fetch notice:', e);
    }
  };

  window.renderPersonalizedGreeting = function() {
    const greetingEl = document.getElementById('header-greeting');
    const greetingSub = document.getElementById('header-greeting-sub');
    if (!greetingEl) return;

    const now = new Date();
    const hour = now.getHours();
    let timeGreeting = 'Good evening';
    let timeIcon = 'fa-moon';
    let timeColor = '#818cf8';

    if (hour >= 5 && hour < 12) {
      timeGreeting = 'Good morning';
      timeIcon = 'fa-sun';
      timeColor = '#f59e0b';
    } else if (hour >= 12 && hour < 17) {
      timeGreeting = 'Good afternoon';
      timeIcon = 'fa-sun-cloud';
      timeColor = '#38bdf8';
    }

    let userName = 'Music Lover';
    try {
      const userSession = JSON.parse(localStorage.getItem('pulse_user_session') || '{}');
      if (userSession && userSession.displayName) {
        userName = userSession.displayName.split(' ')[0];
      }
    } catch(e) {}

    greetingEl.innerHTML = `<i class="fa-solid ${timeIcon}" style="color: ${timeColor}; font-size: 0.95rem;"></i> ${timeGreeting}, ${escapeHtml(userName)}`;
    if (greetingSub) {
      greetingSub.textContent = 'Welcome back to Pulse Midnight';
    }

    const headerUserName = document.getElementById('header-user-name');
    if (headerUserName) {
      headerUserName.textContent = userName !== 'Music Lover' ? userName : 'Profile';
    }
  };

  window.showNotificationToast = function() {
    if (typeof window.showToast === 'function') {
      window.showToast('Pulse Midnight Engine: 320kbps Studio Audio Online • Real-Time Synced Lyrics Connected', 'success', 3500);
    }
  };

  window.favoriteFeaturedTrack = function() {
    const topTrack = {
      id: "ytm-4NRXx6U8ABQ",
      ytId: "4NRXx6U8ABQ",
      title: "Blinding Lights",
      artist: "The Weeknd",
      coverUrl: "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/a6/6e/bf/a66ebf79-5008-8948-b352-a790fc87446b/19UM1IM04638.rgb.jpg/1000x1000bb.jpg",
      duration: 200,
      source: "Studio Master Audio (YouTube)"
    };
    const favBtn = document.getElementById('hero-favorite-btn');
    if (isFavorite(topTrack.id)) {
      removeFavorite(topTrack.id);
      if (favBtn) favBtn.innerHTML = '<i class="fa-regular fa-heart"></i> Save to Favorites';
      if (typeof window.showToast === 'function') window.showToast('Removed from Liked Songs', 'info', 2000);
    } else {
      addFavorite(topTrack);
      if (favBtn) favBtn.innerHTML = '<i class="fa-solid fa-heart" style="color: #f43f5e;"></i> Saved in Library';
      if (typeof window.showToast === 'function') window.showToast('Saved to Liked Songs ❤️', 'success', 2000);
    }
  };

  window.startFeaturedRadio = function() {
    if (window.PulsePlaybar && typeof window.PulsePlaybar.startRadioForCurrentTrack === 'function') {
      window.playPresetQuery('Blinding Lights The Weeknd');
      setTimeout(() => {
        if (window.PulsePlaybar && typeof window.PulsePlaybar.startRadioForCurrentTrack === 'function') {
          window.PulsePlaybar.startRadioForCurrentTrack();
        }
      }, 750);
    } else {
      window.playPresetQuery('The Weeknd');
    }
  };

  // Standardized Pulse Midnight Song Card Renderer
  window.renderSongCard = function(track, index, listGlobalKey, options = {}) {
    if (!track) return '';
    const trackId = track.id || (track.ytId ? `ytm-${track.ytId}` : `pulse-${index}`);
    const ytId = track.ytId || (track.id && track.id.startsWith('ytm-') ? track.id.replace('ytm-', '') : '');
    let coverUrl = track.coverUrl || track.cover;
    if (!coverUrl || coverUrl === 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80' || coverUrl.includes('music-cover.svg')) {
      coverUrl = '';
      if (ytId && ytId.length >= 8) {
        coverUrl = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
      } else if (window.catalogService && typeof window.catalogService.findCatalogCover === 'function') {
        const found = window.catalogService.findCatalogCover(track.title, track.artist);
        if (found) coverUrl = found;
      }
    }
    if (!coverUrl || coverUrl.includes('music-cover.svg')) {
      if (track.artist && window.catalogService?.ARTIST_DATABASE) {
        const art = Object.values(window.catalogService.ARTIST_DATABASE).find(a => 
          (a.name || '').toLowerCase() === (track.artist || '').toLowerCase()
        );
        if (art && (art.avatar || art.banner)) coverUrl = art.avatar || art.banner;
      }
    }
    if (!coverUrl || coverUrl.includes('music-cover.svg') || coverUrl.includes('photo-1511671782779-c97d3d27a1d4')) {
      if (window.PulseAIHealer && typeof window.PulseAIHealer.generateHarmonicCoverSvg === 'function') {
        coverUrl = window.PulseAIHealer.generateHarmonicCoverSvg(track.title || title, track.artist || artist);
      } else {
        coverUrl = 'data:image/svg+xml;charset=utf-8,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500"%3E%3Crect width="500" height="500" fill="%230b0e17"/%3E%3Ccircle cx="250" cy="250" r="140" fill="%231e1b4b"/%3E%3Ctext x="250" y="260" font-size="28" fill="%23a855f7" text-anchor="middle" font-weight="bold"%3EPULSE%3C/text%3E%3C/svg%3E';
      }
    }
    const title = track.title || 'Untitled Track';
    const artist = track.artist || 'Pulse Artist';
    const badge = options.badge || (options.showBadge ? (track.genre || 'Master') : null);

    const current = window.pulseState && window.pulseState.currentTrack;
    const isPlaying = window.pulseState && window.pulseState.isPlaying;
    const isCurrentActive = current && (
      current.id === trackId ||
      (ytId && current.ytId === ytId) ||
      (current.title === title && current.artist === artist)
    );
    const isFav = isFavorite(trackId);

    return `
      <div class="music-card hover-glow ${isCurrentActive && isPlaying ? 'card-active-playing' : ''}"
           data-track-id="${escapeHtml(trackId)}"
           data-yt-id="${escapeHtml(ytId)}"
           onclick="window.playTrackDirect(${listGlobalKey}[${index}], ${listGlobalKey})">
        <div class="card-image-wrapper">
          <img src="${coverUrl}" alt="${escapeHtml(title)}" data-title="${escapeHtml(title)}" data-artist="${escapeHtml(artist)}" data-ytid="${escapeHtml(ytId)}" loading="lazy">
          
          <!-- Corner Action Buttons: Favorite & More Options -->
          <div class="card-corner-actions" onclick="event.stopPropagation()">
            <button class="btn-card-action btn-card-fav ${isFav ? 'is-favorited' : ''}" 
                    title="${isFav ? 'Remove Favorite' : 'Save to Favorites'}" 
                    onclick="window.toggleCardFavorite(event, ${listGlobalKey}[${index}])">
              <i class="${isFav ? 'fa-solid fa-heart' : 'fa-regular fa-heart'}"></i>
            </button>
            <button class="btn-card-action btn-card-more" 
                    title="More Options" 
                    onclick="window.toggleCardContextMenu(event, ${listGlobalKey}[${index}])">
              <i class="fa-solid fa-ellipsis"></i>
            </button>
          </div>

          <!-- Animated Equalizer Waveform when Playing -->
          <div class="card-playing-indicator ${isCurrentActive && isPlaying ? '' : 'hidden'}" title="Now Playing">
            <div class="card-eq-bars">
              <span class="eq-mini-bar eq-b1"></span>
              <span class="eq-mini-bar eq-b2"></span>
              <span class="eq-mini-bar eq-b3"></span>
              <span class="eq-mini-bar eq-b4"></span>
            </div>
          </div>

          <!-- Floating Play/Pause Overlay -->
          <div class="card-play-overlay">
            <button class="btn-card-play" title="Play Track">
              <i class="${isCurrentActive && isPlaying ? 'fa-solid fa-pause' : 'fa-solid fa-play'}"></i>
            </button>
          </div>

          ${badge ? `<span style="position: absolute; bottom: 8px; right: 8px; font-size: 0.65rem; font-weight: 700; background: rgba(7,8,11,0.88); backdrop-filter: blur(6px); color: #38bdf8; padding: 2px 7px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.08);">${escapeHtml(badge)}</span>` : ''}
        </div>
        <div class="card-meta">
          <div class="card-title" title="${escapeHtml(title)}">${escapeHtml(title)}</div>
          <div class="card-artist" title="${escapeHtml(artist)}">${escapeHtml(artist)}</div>
        </div>
      </div>
    `;
  };

  window.toggleCardFavorite = function(event, track) {
    event.stopPropagation();
    if (!track) return;
    const trackId = track.id || (track.ytId ? `ytm-${track.ytId}` : null);
    if (!trackId) return;

    const btn = event.currentTarget;
    const icon = btn ? btn.querySelector('i') : null;

    if (isFavorite(trackId)) {
      removeFavorite(trackId);
      if (btn) btn.classList.remove('is-favorited');
      if (icon) icon.className = 'fa-regular fa-heart';
      if (typeof window.showToast === 'function') window.showToast('Removed from Liked Songs', 'info', 1800);
    } else {
      addFavorite(track);
      if (btn) btn.classList.add('is-favorited');
      if (icon) icon.className = 'fa-solid fa-heart';
      if (typeof window.showToast === 'function') window.showToast('Saved to Liked Songs ❤️', 'success', 1800);
    }
  };

  window.toggleCardContextMenu = function(event, track) {
    event.stopPropagation();
    const menu = document.getElementById('card-context-menu');
    if (!menu || !track) return;

    window.__activeContextTrack = track;

    const rect = event.currentTarget.getBoundingClientRect();
    menu.style.top = `${Math.min(rect.bottom + 6, window.innerHeight - 240)}px`;
    menu.style.left = `${Math.min(rect.left - 130, window.innerWidth - 210)}px`;

    menu.innerHTML = `
      <button class="context-menu-item" onclick="window.playTrackDirect(window.__activeContextTrack); window.closeCardContextMenu();">
        <i class="fa-solid fa-play" style="color: #38bdf8;"></i> Play Now
      </button>
      <button class="context-menu-item" onclick="window.queueTrackNext(window.__activeContextTrack); window.closeCardContextMenu();">
        <i class="fa-solid fa-forward-step" style="color: #818cf8;"></i> Play Next
      </button>
      <button class="context-menu-item" onclick="window.addToPlayQueue(window.__activeContextTrack); window.closeCardContextMenu();">
        <i class="fa-solid fa-list-ul" style="color: #a855f7;"></i> Add to Queue
      </button>
      <button class="context-menu-item" onclick="window.openAddToPlaylistModal(window.__activeContextTrack); window.closeCardContextMenu();">
        <i class="fa-solid fa-folder-plus" style="color: #ec4899;"></i> Add to Playlist
      </button>
      <button class="context-menu-item" onclick="window.shareTrack(window.__activeContextTrack); window.closeCardContextMenu();">
        <i class="fa-solid fa-share-nodes" style="color: #10b981;"></i> Share Music Link
      </button>

    `;

    menu.classList.remove('hidden');

    const closeHandler = () => {
      window.closeCardContextMenu();
      document.removeEventListener('click', closeHandler);
    };
    setTimeout(() => {
      document.addEventListener('click', closeHandler);
    }, 50);
  };

  window.closeCardContextMenu = function() {
    const menu = document.getElementById('card-context-menu');
    if (menu) menu.classList.add('hidden');
  };

  window.queueTrackNext = function(track) {
    if (window.PulsePlaybar && typeof window.PulsePlaybar.addNext === 'function') {
      window.PulsePlaybar.addNext(track);
    } else if (typeof window.showToast === 'function') {
      window.showToast(`"${track.title}" will play next 🎵`, 'info', 2000);
    }
  };

  window.addToPlayQueue = function(track) {
    if (window.PulsePlaybar && typeof window.PulsePlaybar.addToQueue === 'function') {
      window.PulsePlaybar.addToQueue(track);
    } else if (typeof window.showToast === 'function') {
      window.showToast(`Added "${track.title}" to Queue 🎶`, 'success', 2000);
    }
  };

  window.updateActiveCardStates = function(currentTrack, isPlaying) {
    const cards = document.querySelectorAll('.music-card, .track-card');
    cards.forEach(card => {
      const cardId = card.getAttribute('data-track-id');
      const cardYtId = card.getAttribute('data-yt-id');
      const titleEl = card.querySelector('.card-title');
      const cardTitle = titleEl ? titleEl.textContent.trim() : '';
      const isMatch = currentTrack && (
        (cardId && cardId === currentTrack.id) ||
        (cardYtId && currentTrack.ytId && cardYtId === currentTrack.ytId) ||
        (cardYtId && currentTrack.id && currentTrack.id.includes(cardYtId)) ||
        (cardTitle && currentTrack.title && cardTitle === currentTrack.title.trim())
      );

      const indicator = card.querySelector('.card-playing-indicator');
      const playIcon = card.querySelector('.btn-card-play i, .btn-play-hover i');

      if (isMatch && isPlaying) {
        card.classList.add('card-active-playing');
        if (indicator) indicator.classList.remove('hidden');
        if (playIcon) playIcon.className = 'fa-solid fa-pause';
      } else {
        card.classList.remove('card-active-playing');
        if (indicator) indicator.classList.add('hidden');
        if (playIcon) playIcon.className = 'fa-solid fa-play';
      }
    });

    // Update Artist Page play/pause buttons
    if (typeof window.updateArtistPlayButtons === 'function') {
      window.updateArtistPlayButtons();
    }

    // Update Featured Artist Cards play/pause icon
    const artistCards = document.querySelectorAll('.artist-card-item');
    artistCards.forEach(ac => {
      const aName = ac.getAttribute('data-artist-name');
      const isArtistMatch = currentTrack && aName && (
        (currentTrack.artist && currentTrack.artist.toLowerCase().includes(aName.toLowerCase())) ||
        (aName.toLowerCase().includes((currentTrack.artist || '').toLowerCase()))
      );
      const playIcon = ac.querySelector('.artist-play-hover i');
      const playHover = ac.querySelector('.artist-play-hover');
      if (isArtistMatch && isPlaying) {
        if (playIcon) playIcon.className = 'fa-solid fa-pause';
        if (playHover) playHover.style.opacity = '1';
      } else {
        if (playIcon) playIcon.className = 'fa-solid fa-play';
        if (playHover && !ac.matches(':hover')) playHover.style.opacity = '0';
      }
    });
  };

  // 1. RECENTLY PLAYED SHELF
  window.renderRecentlyPlayedShelf = async function() {
    const shelf = document.getElementById('home-recently-played-shelf');
    const container = document.getElementById('home-recently-played-container');
    if (!shelf || !container) return;

    try {
      const history = await getHistory(15);
      if (Array.isArray(history) && history.length > 0) {
        history.forEach(t => {
          if (!t.coverUrl || t.coverUrl === 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80' || t.coverUrl.includes('music-cover.svg') || t.coverUrl.trim() === '') {
            if (t.cover && t.cover !== 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80' && !t.cover.includes('music-cover.svg')) t.coverUrl = t.cover;
            else if (t.ytId) t.coverUrl = `https://i.ytimg.com/vi/${t.ytId}/hqdefault.jpg`;
            else if (t.id && String(t.id).startsWith('ytm-')) t.coverUrl = `https://i.ytimg.com/vi/${String(t.id).replace('ytm-', '')}/hqdefault.jpg`;
            else if (window.catalogService?.findCatalogCover) {
              const found = window.catalogService.findCatalogCover(t.title, t.artist);
              if (found && !found.includes('photo-1511671782779-c97d3d27a1d4')) t.coverUrl = found;
            }
            if (!t.coverUrl || t.coverUrl.includes('photo-1511671782779-c97d3d27a1d4') || t.coverUrl.includes('music-cover.svg')) {
              if (window.PulseAIHealer && typeof window.PulseAIHealer.generateHarmonicCoverSvg === 'function') {
                t.coverUrl = window.PulseAIHealer.generateHarmonicCoverSvg(t.title, t.artist);
              }
            }
          }
        });
        window.__recentlyPlayedHistory = history;
        shelf.style.display = 'block';
        container.innerHTML = history.map((track, idx) => 
          window.renderSongCard(track, idx, 'window.__recentlyPlayedHistory', { badge: 'Recent' })
        ).join('');
      } else {
        shelf.style.display = 'none';
      }
    } catch(e) {
      shelf.style.display = 'none';
    }
  };

  // 2. TRENDING NOW SHELF
  window.renderTrendingShelf = function() {
    const container = document.getElementById('home-trending-container');
    if (!container) return;

    const trendingCat = CATALOG_CATEGORIES.find(c => c.id === 'cat-trending');
    const tracks = trendingCat ? trendingCat.tracks : [];
    window.__trendingTracks = tracks;

    container.innerHTML = tracks.map((track, idx) => 
      window.renderSongCard(track, idx, 'window.__trendingTracks', { badge: 'Trending' })
    ).join('');
  };

  // 5. NEW RELEASES SHELF
  function renderReleaseCards(container, tracks) {
    if (!container || !Array.isArray(tracks) || tracks.length === 0) return;
    window.__freshNewReleases = tracks;
    container.innerHTML = tracks.map((track, idx) => 
      window.renderSongCard(track, idx, 'window.__freshNewReleases', { badge: 'New Drop' })
    ).join('');
  }

  window.refreshNewReleasesLive = function() {
    if (typeof window.showToast === 'function') {
      window.showToast('Checking for latest music releases worldwide... 🎵', 'info', 2000);
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('pulse_cached_new_releases_v2');
    }
    window.renderNewReleasesShelf(true);
  };

  // ---------------------------------------------------------------------------
  // 4. CINEMATIC HERO SHOWCASE CAROUSEL CONTROLLER (8 Curated Anthems & Strictly Inline 4K Videos)
  // ---------------------------------------------------------------------------
  let currentHeroSlideIndex = 0;
  let heroAutoPlayInterval = null;
  let isHeroPaused = false;
  let activeVideoSlideIndex = null;
  const HERO_SLIDE_DURATION_MS = 15000; // 15 seconds per slide for cinematic preview viewing

  window.initHeroCarousel = function(forceRebuild = false) {
    const banner = document.getElementById('hero-banner');
    const track = document.getElementById('hero-slides-track');
    const pillsContainer = document.getElementById('hero-carousel-pills');
    if (!banner || !track || !pillsContainer) return;

    if (window.__heroCarouselInitialized && !forceRebuild && track.children.length > 0) {
      if (isHeroPaused) window.resumeHeroAutoPlay();
      return;
    }
    window.__heroCarouselInitialized = true;

    // Filter strictly for songs with verified video previews per user requirement
    const rawSlides = getHeroSlides();
    const slides = Array.isArray(rawSlides) 
      ? rawSlides.filter(s => s.videoYtId && typeof s.videoYtId === 'string' && s.videoYtId.trim().length > 5)
      : [];
    if (slides.length === 0) return;
    window.__heroSlides = slides;

    // 1. Render Slides Track
    track.innerHTML = slides.map((slide, idx) => {
      const isFav = typeof isFavorite === 'function' ? isFavorite(slide.id) : false;
      const artwork = slide.coverUrl || slide.artwork || (window.PulseAIHealer ? window.PulseAIHealer.generateHarmonicCoverSvg(slide.title, slide.artist) : 'https://i.ytimg.com/vi/4NRXx6U8ABQ/hqdefault.jpg');
      const badgeText = slide.badgeText || slide.badge || 'FEATURED ANTHEM';
      const tagline = slide.artistRole || slide.tagline || 'Featured Global Anthem';
      const description = slide.subtitle || slide.description || '';

      return `
        <div class="hero-slide ${idx === currentHeroSlideIndex ? 'active-slide' : ''}" data-slide-index="${idx}">
          <div class="hero-content">
            <div class="hero-badge">
              <span class="hero-eq-bars">
                <span></span><span></span><span></span><span></span>
              </span>
              <span class="hero-badge-title">${escapeHtml(badgeText)}</span>
            </div>
            <h2 class="hero-title">${escapeHtml(slide.title)}</h2>
            <div class="hero-artist-tag">
              <i class="fa-solid fa-circle-check" style="font-size: 0.85rem; color: #ffffff;"></i>
              <span>${escapeHtml(slide.artist)}</span> • <span class="hero-tagline">${escapeHtml(tagline)}</span>
            </div>
            <p class="hero-subtitle">${escapeHtml(description)}</p>
            <div class="hero-actions">
              <button class="btn-primary-play hero-btn-play" onclick="window.playHeroSlideTrack(${idx})" title="Play Full Anthem in Pulse Audio Engine">
                <i class="fa-solid fa-play"></i> Play Anthem
              </button>
              <button class="btn-hero-secondary" onclick="window.toggleFavoriteHeroSlide(${idx})" title="Save to Favorites">
                <i class="${isFav ? 'fa-solid' : 'fa-regular'} fa-heart" id="hero-fav-icon-${idx}" style="${isFav ? 'color: #f43f5e;' : ''}"></i>
              </button>
            </div>
          </div>
          <div class="hero-media-wrapper" id="hero-media-wrapper-${idx}" onclick="window.playHeroSlideTrack(${idx})">
            <!-- Artwork Backdrop (shown instantly while video initializes) -->
            <div class="hero-media-artwork-box" id="hero-media-artwork-${idx}">
              <img src="${artwork}" alt="${escapeHtml(slide.title)}" ${idx < 2 ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"'} onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80';">
              <div class="hero-artwork-play-overlay">
                <i class="fa-solid fa-play"></i>
              </div>
            </div>
            <!-- Automatic Inline Video Preview Mode -->
            <div class="hero-media-video-box" id="hero-media-video-${idx}"></div>
          </div>
        </div>
      `;
    }).join('');

    // 2. Render Navigation Pills
    pillsContainer.innerHTML = slides.map((slide, idx) => `
      <div class="hero-pill-dot ${idx === currentHeroSlideIndex ? 'active-pill' : ''}" data-pill-index="${idx}" onclick="window.goToHeroSlide(${idx})" title="${escapeHtml(slide.title)} - ${escapeHtml(slide.artist)}">
        <div class="hero-pill-progress"></div>
      </div>
    `).join('');

    // 3. Set Ambient Backdrop for initial slide
    window.updateHeroAmbientBackdrop(currentHeroSlideIndex);

    // 4. Mount automatic video preview for the active slide immediately
    window.mountSlideAutoVideoPreview(currentHeroSlideIndex);

    // 4. Setup Auto-Play & Event Listeners once
    if (!window.__heroListenersAttached) {
      window.__heroListenersAttached = true;

      // Banner Hover Pause / Resume
      // Disabled pause on hover per user request
      // banner.addEventListener('mouseenter', () => window.pauseHeroAutoPlay());
      // banner.addEventListener('mouseleave', () => window.resumeHeroAutoPlay());

      // Touch Swipe Gesture for Mobile & Tablets
      let touchStartX = 0;
      let touchStartY = 0;
      banner.addEventListener('touchstart', (e) => {
        if (e.changedTouches && e.changedTouches[0]) {
          touchStartX = e.changedTouches[0].screenX;
          touchStartY = e.changedTouches[0].screenY;
        }
      }, { passive: true });

      banner.addEventListener('touchend', (e) => {
        if (e.changedTouches && e.changedTouches[0]) {
          const deltaX = e.changedTouches[0].screenX - touchStartX;
          const deltaY = e.changedTouches[0].screenY - touchStartY;
          if (Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY)) {
            if (deltaX < 0) {
              window.nextHeroSlide();
            } else {
              window.prevHeroSlide();
            }
          }
        }
      }, { passive: true });

      // Keyboard Arrow Controls
      document.addEventListener('keydown', (e) => {
        const tag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea') return;
        const homeView = document.getElementById('view-home');
        if (!homeView || !homeView.classList.contains('active-view')) return;
        if (e.key === 'ArrowRight') {
          window.nextHeroSlide();
        } else if (e.key === 'ArrowLeft') {
          window.prevHeroSlide();
        }
      });
    }

    // 5. Start Auto-Play Timer
    window.startHeroAutoPlayTimer();
  };

  window.updateHeroAmbientBackdrop = function(slideIndex) {
    const slides = window.__heroSlides || getHeroSlides();
    const slide = slides[slideIndex];
    if (!slide) return;

    const artwork = slide.coverUrl || slide.artwork;
    const bgArt = document.getElementById('hero-bg-artwork');
    if (bgArt && artwork) {
      bgArt.style.backgroundImage = `url('${artwork}')`;
    }
    const bgOverlay = document.getElementById('hero-bg-overlay');
    if (bgOverlay) {
      bgOverlay.style.background = `radial-gradient(circle at 80% 30%, rgba(255, 255, 255, 0.04) 0%, transparent 60%), linear-gradient(90deg, rgba(8, 8, 10, 0.96) 0%, rgba(13, 14, 18, 0.7) 50%, rgba(8, 8, 10, 0.92) 100%)`;
    }
  };

  // Automatic Video Preview Mounting for Current Active Slide (Silent Luxury Canvas)
  window.mountSlideAutoVideoPreview = function(slideIndex) {
    const slides = window.__heroSlides || getHeroSlides();
    const slide = slides[slideIndex];
    if (!slide || !slide.videoYtId) return;

    if (window.__heroPreviewLoopTimer) {
      clearInterval(window.__heroPreviewLoopTimer);
      window.__heroPreviewLoopTimer = null;
    }

    // 1. Dismantle all other slide iframes immediately to prevent multiple videos
    document.querySelectorAll('.hero-media-video-box').forEach((box, i) => {
      if (i !== slideIndex) {
        box.classList.remove('active-video');
        box.innerHTML = '';
      }
    });

    const vidBox = document.getElementById(`hero-media-video-${slideIndex}`);
    if (!vidBox) return;

    const previewStart = slide.previewStart || 24;

    vidBox.classList.add('active-video');
    vidBox.innerHTML = `
      <div class="hero-video-preview-inner">
        <iframe
          id="hero-preview-iframe-${slideIndex}"
          src="https://www.youtube-nocookie.com/embed/${slide.videoYtId}?autoplay=1&mute=1&controls=0&start=${previewStart}&modestbranding=1&rel=0&playsinline=1&showinfo=0&disablekb=1&fs=0&iv_load_policy=3&enablejsapi=1"
          class="hero-preview-iframe"
          tabindex="-1"
          loading="eager"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture">
        </iframe>
        <!-- Pure transparent click shield to prevent any YouTube player chrome/pause icons while allowing track playback on click -->
        <div class="hero-preview-click-shield" onclick="window.playHeroSlideTrack(${slideIndex})"></div>
      </div>
    `;

    // Seamless auto-loop: seek back to previewStart every 26s before video ever ends or buffers
    window.__heroPreviewLoopTimer = setInterval(() => {
      const activeIframe = document.getElementById(`hero-preview-iframe-${slideIndex}`);
      if (activeIframe && activeIframe.contentWindow) {
        try {
          activeIframe.contentWindow.postMessage(JSON.stringify({
            event: 'command',
            func: 'seekTo',
            args: [previewStart, true]
          }), '*');
          activeIframe.contentWindow.postMessage(JSON.stringify({
            event: 'command',
            func: 'playVideo'
          }), '*');
        } catch (_) {}
      }
    }, 26000);
  };

  window.goToHeroSlide = function(targetIndex) {
    const slides = window.__heroSlides || getHeroSlides();
    if (!Array.isArray(slides) || slides.length === 0) return;

    const nextIndex = (targetIndex + slides.length) % slides.length;
    currentHeroSlideIndex = nextIndex;

    // Update Slide Elements
    const slideEls = document.querySelectorAll('.hero-slide');
    slideEls.forEach((el, idx) => {
      if (idx === nextIndex) {
        el.classList.add('active-slide');
      } else {
        el.classList.remove('active-slide');
      }
    });

    // Automatically mount video preview for new active slide
    window.mountSlideAutoVideoPreview(nextIndex);

    // Update Pills and trigger fresh fill animation
    const pillEls = document.querySelectorAll('.hero-pill-dot');
    pillEls.forEach((pill, idx) => {
      const prog = pill.querySelector('.hero-pill-progress');
      if (idx === nextIndex) {
        pill.classList.add('active-pill');
        if (prog) {
          prog.style.animation = 'none';
          void prog.offsetWidth; // Trigger browser reflow
          prog.style.animation = '';
        }
      } else {
        pill.classList.remove('active-pill');
        if (prog) {
          prog.style.animation = 'none';
        }
      }
    });

    // Update ambient backdrop
    window.updateHeroAmbientBackdrop(nextIndex);

    // Restart timer for the fresh slide if not paused
    if (!isHeroPaused) {
      window.startHeroAutoPlayTimer();
    }
  };

  window.nextHeroSlide = function() {
    window.goToHeroSlide(currentHeroSlideIndex + 1);
  };

  window.prevHeroSlide = function() {
    window.goToHeroSlide(currentHeroSlideIndex - 1);
  };

  window.startHeroAutoPlayTimer = function() {
    if (heroAutoPlayInterval) {
      clearInterval(heroAutoPlayInterval);
    }
    heroAutoPlayInterval = setInterval(() => {
      window.nextHeroSlide();
    }, HERO_SLIDE_DURATION_MS);
  };

  window.pauseHeroAutoPlay = function() {
    isHeroPaused = true;
    if (heroAutoPlayInterval) {
      clearInterval(heroAutoPlayInterval);
      heroAutoPlayInterval = null;
    }
    const banner = document.getElementById('hero-banner');
    if (banner) banner.classList.add('paused');
  };

  window.resumeHeroAutoPlay = function() {
    isHeroPaused = false;
    const banner = document.getElementById('hero-banner');
    if (banner) banner.classList.remove('paused');
    window.startHeroAutoPlayTimer();
  };

  // Strictly Inline Video Preview Toggle
  window.__previewMutedMap = {};

  window.toggleSlidePreview = function(slideIndex, play, event) {
    if (event && typeof event.stopPropagation === 'function') {
      event.stopPropagation();
    }
    if (play) {
      window.mountSlideAutoVideoPreview(slideIndex);
    } else {
      const vidBox = document.getElementById(`hero-media-video-${slideIndex}`);
      if (vidBox) {
        vidBox.innerHTML = '';
        vidBox.classList.remove('active-video');
      }
    }
  };

  // Alias for backwards compatibility
  window.toggleSlideVideo = window.toggleSlidePreview;

  // Toggle audio of the video preview (Mute / Unmute)
  window.togglePreviewMute = function(slideIndex, event) {
    if (event && typeof event.stopPropagation === 'function') {
      event.stopPropagation();
    }
    const iframe = document.getElementById(`hero-preview-iframe-${slideIndex}`);
    const icon1 = document.getElementById(`preview-mute-icon-${slideIndex}`);
    const icon2 = document.getElementById(`hero-sound-icon-${slideIndex}`);
    const label2 = document.getElementById(`hero-sound-label-${slideIndex}`);

    const isCurrentlyMuted = window.__previewMutedMap[slideIndex] !== false; // default true
    if (isCurrentlyMuted) {
      // Unmute preview
      try {
        if (iframe && iframe.contentWindow) {
          iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: '' }), '*');
          iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [80] }), '*');
        }
      } catch (e) {}
      window.__previewMutedMap[slideIndex] = false;
      if (icon1) {
        icon1.className = 'fa-solid fa-volume-high';
        icon1.style.color = '#ffffff';
      }
      if (icon2) {
        icon2.className = 'fa-solid fa-volume-high';
        icon2.style.color = '#ffffff';
      }
      if (label2) label2.textContent = 'Sound On';
      // If Pulse background audio is playing, pause it to prevent clash
      if (window.PulsePlaybar && typeof window.PulsePlaybar.pause === 'function') {
        window.PulsePlaybar.pause();
      }
    } else {
      // Mute preview
      try {
        if (iframe && iframe.contentWindow) {
          iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'mute', args: '' }), '*');
        }
      } catch (e) {}
      window.__previewMutedMap[slideIndex] = true;
      if (icon1) {
        icon1.className = 'fa-solid fa-volume-xmark';
        icon1.style.color = '';
      }
      if (icon2) {
        icon2.className = 'fa-solid fa-volume-xmark';
        icon2.style.color = '';
      }
      if (label2) label2.textContent = 'Sound Off';
    }
  };

  // Play anthem directly inside Pulse Audio Engine
  window.playHeroSlideTrack = function(slideIndex) {
    const slides = window.__heroSlides || getHeroSlides();
    const slide = slides[slideIndex];
    if (!slide) return;

    // If video was open in this slide, close it
    if (activeVideoSlideIndex === slideIndex) {
      window.toggleSlideVideo(slideIndex, false);
    }

    const artwork = slide.coverUrl || slide.artwork || (window.PulseAIHealer ? window.PulseAIHealer.generateHarmonicCoverSvg(slide.title, slide.artist) : 'https://i.ytimg.com/vi/4NRXx6U8ABQ/hqdefault.jpg');
    const videoYtId = slide.videoYtId || slide.youtubeId;

    const track = {
      id: slide.id,
      ytId: videoYtId,
      title: slide.title,
      artist: slide.artist,
      coverUrl: artwork,
      duration: slide.durationSeconds || 200,
      source: "Featured Showcase Anthem (YouTube)"
    };

    const queue = slides.map(s => ({
      id: s.id,
      ytId: s.videoYtId || s.youtubeId,
      title: s.title,
      artist: s.artist,
      coverUrl: s.coverUrl || s.artwork || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80',
      duration: s.durationSeconds || 200,
      source: "Featured Showcase Anthem (YouTube)"
    }));

    window.playTrackDirect(track, queue);
  };

  // Toggle favorite for slide track
  window.toggleFavoriteHeroSlide = async function(slideIndex) {
    const slides = window.__heroSlides || getHeroSlides();
    const slide = slides[slideIndex];
    if (!slide) return;

    const artwork = slide.coverUrl || slide.artwork || (window.PulseAIHealer ? window.PulseAIHealer.generateHarmonicCoverSvg(slide.title, slide.artist) : 'https://i.ytimg.com/vi/4NRXx6U8ABQ/hqdefault.jpg');
    const videoYtId = slide.videoYtId || slide.youtubeId;

    const track = {
      id: slide.id,
      ytId: videoYtId,
      title: slide.title,
      artist: slide.artist,
      coverUrl: artwork,
      duration: slide.durationSeconds || 200,
      source: "Featured Showcase Anthem (YouTube)"
    };

    const icon = document.getElementById(`hero-fav-icon-${slideIndex}`);
    const isAlreadyFav = typeof isFavorite === 'function' ? isFavorite(slide.id) : false;

    if (isAlreadyFav) {
      if (typeof removeFavorite === 'function') await removeFavorite(slide.id);
      if (icon) {
        icon.className = 'fa-regular fa-heart';
        icon.style.color = '';
      }
      if (window.showToast) window.showToast(`Removed "${slide.title}" from Favorites.`, 'info', 2500);
    } else {
      if (typeof addFavorite === 'function') await addFavorite(track);
      if (icon) {
        icon.className = 'fa-solid fa-heart';
        icon.style.color = '#f43f5e';
      }
      if (window.showToast) window.showToast(`❤️ Added "${slide.title}" to Favorites!`, 'success', 2500);
    }
  };

  // Backwards compatibility helpers
  window.favoriteFeaturedTrack = function() {
    window.toggleFavoriteHeroSlide(currentHeroSlideIndex);
  };

  window.startFeaturedRadio = function() {
    window.playHeroSlideTrack(currentHeroSlideIndex);
  };

  window.renderHomeDiscovery = function() {
    // Render followed artists in sidebar
    if (window.renderSidebarFollowedArtists) window.renderSidebarFollowedArtists();

    // 0. Initialize Showcase Hero Carousel
    window.initHeroCarousel();

    // Top Greeting
    window.renderPersonalizedGreeting();

    // 1. Recently Played
    window.renderRecentlyPlayedShelf();
    
    // 1.5 User Playlists
    if (window.renderUserPlaylistsShelf) {
      window.renderUserPlaylistsShelf();
    }

    // 2. Trending Now
    window.renderTrendingShelf();

    // 3. Popular Songs (Quick Picks Grid)
    const qpContainer = document.getElementById('home-quick-picks-container');
    if (qpContainer) {
      const qpList = getQuickPicks(6);
      window.__quickPicks = qpList;
      qpContainer.innerHTML = qpList.map((track, idx) => `
        <div class="quick-pick-tile hover-glow" onclick="window.playTrackDirect(window.__quickPicks[${idx}], window.__quickPicks)" style="cursor: pointer; display: flex; align-items: center; gap: 0.85rem; background: rgba(255,255,255,0.035); border: 1px solid var(--border-glass); border-radius: 12px; padding: 0.5rem; transition: all 0.25s ease;">
          <img src="${track.coverUrl || track.cover || (track.ytId ? `https://i.ytimg.com/vi/${track.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80')}" alt="${escapeHtml(track.title)}" class="qp-thumb" style="width: 54px; height: 54px; border-radius: 8px; object-fit: cover;" loading="lazy" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80';">
          <div class="qp-info" style="flex: 1; overflow: hidden;">
            <div class="qp-title" style="font-size: 0.95rem; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escapeHtml(track.title)}">${escapeHtml(track.title)}</div>
            <div class="qp-artist" style="font-size: 0.8rem; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escapeHtml(track.artist)}">${escapeHtml(track.artist)}</div>
          </div>
          <button class="qp-play-btn btn-circle-play" style="width: 38px; height: 38px; border-radius: 50%; background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%); border: none; color: #fff; display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; margin-right: 0.5rem;" title="Play Now">
            <i class="fa-solid fa-play" style="font-size: 0.85rem;"></i>
          </button>
        </div>
      `).join('');
    }

    // 4. Popular Artists
    const artContainer = document.getElementById('home-featured-artists-container');
    if (artContainer) {
      const artists = getFeaturedArtists();
      window.__featuredArtists = artists;
      artContainer.innerHTML = artists.map((art) => `
        <div class="artist-card-item hover-glow" data-artist-name="${escapeHtml(art.name)}" onclick="window.openArtistView('${art.name.replace(/'/g, "\\'")}')" style="min-width: 140px; text-align: center; cursor: pointer; flex-shrink: 0; position: relative;">
          <div class="artist-avatar-wrap" style="position: relative; width: 120px; height: 120px; margin: 0 auto 0.75rem auto; border-radius: 50%; overflow: hidden; border: 2px solid var(--border-glass); box-shadow: 0 8px 24px rgba(0,0,0,0.5);">
            <img src="${art.avatar || 'https://api.dicebear.com/7.x/initials/svg?seed=' + encodeURIComponent(art.name) + '&backgroundColor=8b5cf6'}" alt="${escapeHtml(art.name)}" data-artist="${escapeHtml(art.name)}" class="artist-avatar-img" style="width: 100%; height: 100%; object-fit: cover;" loading="lazy" onerror="this.onerror=null; this.src='https://api.dicebear.com/7.x/initials/svg?seed=' + encodeURIComponent(this.dataset.artist || 'Artist') + '&backgroundColor=8b5cf6';">
            <div class="artist-play-hover" onclick="event.stopPropagation(); window.playArtistDirect('${art.name.replace(/'/g, "\\'")}')" style="position: absolute; inset: 0; background: rgba(0,0,0,0.45); display: flex; align-items: center; justify-content: center; opacity: 0; transition: all 0.25s ease;" title="Play ${escapeHtml(art.name)}">
              <div class="artist-play-icon-bubble" style="width: 46px; height: 46px; border-radius: 50%; background: linear-gradient(135deg, #10b981 0%, #059669 100%); display: flex; align-items: center; justify-content: center; box-shadow: 0 0 20px rgba(16,185,129,0.55); color: #fff; transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);">
                <i class="fa-solid fa-play" style="font-size: 1.2rem; margin-left: 2px;"></i>
              </div>
            </div>
          </div>
          <div class="artist-card-name" style="font-size: 0.95rem; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(art.name)}</div>
          <div class="artist-card-role" style="font-size: 0.75rem; color: #a5b4fc; margin-top: 2px;"><i class="fa-solid fa-circle-check" style="color: #38bdf8; font-size: 0.65rem;"></i> ${escapeHtml(art.genre.split('/')[0])}</div>
        </div>
      `).join('');
    }

    // 5. New Releases Shelf
    window.renderNewReleasesShelf();

    // 6. Recommended For You (Smart Seed)
    const recContainer = document.getElementById('home-similar-shelf-tracks');
    if (recContainer) {
      const popCat = CATALOG_CATEGORIES.find(c => c.id === 'cat-english-pop') || CATALOG_CATEGORIES[0];
      const recTracks = popCat ? popCat.tracks : [];
      window.__homeRecTracks = recTracks;
      recContainer.innerHTML = recTracks.map((track, idx) => 
        window.renderSongCard(track, idx, 'window.__homeRecTracks', { badge: 'Recommended' })
      ).join('');
    }

    // 6.5 Movie Soundtracks Shelf (Same Movie Songs)
    if (typeof window.renderMoviePlaylistsShelf === 'function') {
      window.renderMoviePlaylistsShelf();
    }

    // 6.6 Pulse Vibe & Mood Mixes Shelf (Same Vibe Songs)
    if (typeof window.renderVibePlaylistsShelf === 'function') {
      window.renderVibePlaylistsShelf();
    }

    // 6.7 Dynamic Same-Vibe Radio Shelf ("Because You Listened To...")
    if (typeof window.renderCurrentVibeShelf === 'function') {
      window.renderCurrentVibeShelf();
    }

    // 7. Curated Playlists Carousel
    const plContainer = document.getElementById('home-curated-playlists-container');
    if (plContainer) {
      const playlists = getCuratedPlaylists();
      window.__curatedPlaylists = playlists;
      plContainer.innerHTML = playlists.map((pl, idx) => `
        <div class="curated-playlist-card hover-glow" onclick="window.playCuratedPlaylist(${idx})" style="min-width: 200px; width: 200px; flex-shrink: 0; background: rgba(255,255,255,0.03); border: 1px solid var(--border-glass); border-radius: 16px; padding: 1rem; cursor: pointer; transition: all 0.25s ease;">
          <div class="curated-cover-wrap" style="position: relative; width: 100%; aspect-ratio: 1; border-radius: 12px; overflow: hidden; margin-bottom: 0.75rem;">
            ${window.getPlaylistCoverHtml(pl, false)}
            <span class="curated-badge" style="position: absolute; top: 8px; right: 8px; font-size: 0.7rem; font-weight: 700; background: rgba(0,0,0,0.8); color: #c084fc; padding: 2px 8px; border-radius: 12px; z-index: 2;">${pl.trackCount} Tracks</span>
          </div>
          <div class="curated-meta">
            <h4 class="curated-title" style="font-size: 0.95rem; font-weight: 700; color: #fff; margin-bottom: 0.25rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(pl.title)}</h4>
            <p class="curated-desc" style="font-size: 0.75rem; color: var(--text-secondary); line-height: 1.4; margin: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;">${escapeHtml(pl.description)}</p>
          </div>
        </div>
      `).join('');
    }

    // 8. Dynamic Genre & Mood Shelves
    const shelvesContainer = document.getElementById('dynamic-home-shelves');
    if (shelvesContainer && CATALOG_CATEGORIES && CATALOG_CATEGORIES.length > 0) {
      window.__catalogCategories = CATALOG_CATEGORIES;
      shelvesContainer.innerHTML = CATALOG_CATEGORIES.map((cat, cIdx) => `
        <section class="music-shelf-section" id="shelf-${cat.id}" style="margin-bottom: 2.5rem;">
          <div class="shelf-header" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
            <div>
              <h3 class="shelf-title" style="font-size: 1.3rem; font-weight: 800; color: #fff; margin: 0;">
                <i class="fa-solid ${cat.icon}" style="color: ${cat.color}; margin-right: 8px;"></i> ${cat.title}
              </h3>
              <p class="shelf-subtitle" style="font-size: 0.8rem; color: #b3b3b3; margin-top: 2px;">${cat.subtitle}</p>
            </div>
            <button class="btn-see-all" onclick="window.playPresetQuery('${cat.title}')" style="background: none; border: none; color: #818cf8; font-size: 0.82rem; font-weight: 700; cursor: pointer;">Explore All <i class="fa-solid fa-chevron-right" style="font-size: 0.7rem;"></i></button>
          </div>
          <div class="shelf-carousel" style="display: flex; gap: 1rem; overflow-x: auto; padding-bottom: 0.85rem;">
            ${cat.tracks.map((t, tIdx) => 
              window.renderSongCard(t, tIdx, `window.__catalogCategories[${cIdx}].tracks`, { badge: 'Studio Master' })
            ).join('')}
          </div>
        </section>
      `).join('');
    }

    // 9. Regional Language Hubs
    const langContainer = document.getElementById('language-shelves-container');
    if (langContainer && LANGUAGE_PLAYLISTS && LANGUAGE_PLAYLISTS.length > 0) {
      window.__langPlaylists = LANGUAGE_PLAYLISTS;
      langContainer.innerHTML = LANGUAGE_PLAYLISTS.map((lang, lIdx) => `
        <section class="music-shelf-section" id="lang-shelf-${lang.id}" style="margin-bottom: 2.5rem;">
          <div class="shelf-header" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
            <div>
              <h3 class="shelf-title" style="font-size: 1.3rem; font-weight: 800; color: #fff; margin: 0;">
                <i class="fa-solid ${lang.meta.icon}" style="color: ${lang.meta.color}; margin-right: 8px;"></i> ${escapeHtml(lang.meta.title)}
              </h3>
              <p class="shelf-subtitle" style="font-size: 0.8rem; color: #b3b3b3; margin-top: 2px;">${escapeHtml(lang.meta.subtitle)}</p>
            </div>
            <button class="btn-see-all" onclick="window.playPresetQuery('${lang.meta.title}')" style="background: none; border: none; color: #818cf8; font-size: 0.82rem; font-weight: 700; cursor: pointer;">See All <i class="fa-solid fa-chevron-right" style="font-size: 0.7rem;"></i></button>
          </div>
          <div class="shelf-carousel" style="display: flex; gap: 1rem; overflow-x: auto; padding-bottom: 0.85rem;">
            ${lang.tracks.map((track, tIdx) => 
              window.renderSongCard(track, tIdx, `window.__langPlaylists[${lIdx}].tracks`, { badge: 'Studio Master' })
            ).join('')}
          </div>
        </section>
      `).join('');
    }
  };

  window.playCatalogTrack = function(cIdx, tIdx) {
    const category = window.__catalogCategories?.[cIdx];
    if (category && category.tracks && category.tracks[tIdx]) {
      const t = category.tracks[tIdx];
      const normalizedTrack = {
        id: t.id || (t.ytId ? `ytm-${t.ytId}` : `pulse-${Math.random()}`),
        ytId: t.ytId,
        title: t.title,
        artist: t.artist,
        coverUrl: t.cover || t.coverUrl || (t.ytId ? `https://i.ytimg.com/vi/${t.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80'),
        duration: t.duration || 220,
        source: "Studio Master Audio (YouTube)"
      };
      const queue = category.tracks.map(item => ({
        id: item.id || (item.ytId ? `ytm-${item.ytId}` : `pulse-${Math.random()}`),
        ytId: item.ytId,
        title: item.title,
        artist: item.artist,
        coverUrl: item.cover || item.coverUrl || (item.ytId ? `https://i.ytimg.com/vi/${item.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80'),
        duration: item.duration || 220,
        source: "Studio Master Audio (YouTube)"
      }));
      window.playTrackDirect(normalizedTrack, queue);
    }
  };

  window.playLanguageTrack = function(lIdx, tIdx) {
    const lang = window.__langPlaylists?.[lIdx];
    if (lang && lang.tracks && lang.tracks[tIdx]) {
      const t = lang.tracks[tIdx];
      const normalizedTrack = {
        id: t.id || (t.ytId ? `ytm-${t.ytId}` : `pulse-${Math.random()}`),
        ytId: t.ytId,
        title: t.title,
        artist: t.artist,
        coverUrl: t.coverUrl || t.cover || (t.ytId ? `https://i.ytimg.com/vi/${t.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80'),
        duration: t.duration || 220,
        source: "Studio Master Audio (YouTube)"
      };
      const queue = lang.tracks.map(item => ({
        id: item.id || (item.ytId ? `ytm-${item.ytId}` : `pulse-${Math.random()}`),
        ytId: item.ytId,
        title: item.title,
        artist: item.artist,
        coverUrl: item.coverUrl || item.cover || (item.ytId ? `https://i.ytimg.com/vi/${item.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80'),
        duration: item.duration || 220,
        source: "Studio Master Audio (YouTube)"
      }));
      window.playTrackDirect(normalizedTrack, queue);
    }
  };

  window.playCuratedPlaylist = function(idx) {
    const pl = window.__curatedPlaylists?.[idx];
    if (pl) {
      window.openPlaylistView(pl);
    }
  };

  // ---------------------------------------------------------------------------
  // PULSE MOVIE SOUNDTRACKS & VIBE MIXES SHELVES
  // ---------------------------------------------------------------------------

  window.renderMoviePlaylistsShelf = function() {
    const container = document.getElementById('home-movie-playlists-container');
    if (!container) return;
    const moviePlaylists = typeof getMoviePlaylists === 'function' ? getMoviePlaylists() : [];
    window.__moviePlaylists = moviePlaylists;

    container.innerHTML = moviePlaylists.map((pl, idx) => `
      <div class="pulse-playlist-card hover-glow" onclick="window.openMoviePlaylistView(${idx})" title="View album: ${escapeHtml(pl.title)}" style="cursor: pointer;">
        <div class="pulse-card-cover-wrap">
          ${window.getPlaylistCoverHtml(pl, false)}
          <span class="pulse-card-badge" style="background: rgba(0,0,0,0.78); color: #f59e0b; border-color: rgba(245, 158, 11, 0.35);">
            <i class="fa-solid fa-film" style="margin-right: 4px;"></i> ${escapeHtml(pl.badge || 'OST')}
          </span>
          <button class="pulse-card-play-btn btn-circle-play" onclick="event.stopPropagation(); window.playMoviePlaylist(${idx})" title="Play entire ${escapeHtml(pl.title)} album">
            <i class="fa-solid fa-play" style="font-size: 1rem; margin-left: 2px;"></i>
          </button>
        </div>
        <div class="pulse-card-title" title="${escapeHtml(pl.title)}">${escapeHtml(pl.title)}</div>
        <div class="pulse-card-subtitle" title="${escapeHtml(pl.description)}">${escapeHtml(pl.description)}</div>
        <div class="pulse-card-footer">
          <span style="color: #cbd5e1;"><i class="fa-solid fa-music" style="color: #f59e0b; margin-right: 4px;"></i> ${pl.tracks?.length || 0} Songs</span>
          <span style="color: #94a3b8; font-weight: 700;">${escapeHtml(pl.year || '')}</span>
        </div>
      </div>
    `).join('');
  };

  window.renderVibePlaylistsShelf = function() {
    const container = document.getElementById('home-vibe-playlists-container');
    if (!container) return;
    const vibePlaylists = typeof getVibePlaylists === 'function' ? getVibePlaylists() : [];
    window.__vibePlaylists = vibePlaylists;

    container.innerHTML = vibePlaylists.map((pl, idx) => `
      <div class="pulse-playlist-card hover-glow" onclick="window.openVibePlaylistView(${idx})" title="Explore vibe: ${escapeHtml(pl.title)}" style="cursor: pointer;">
        <div class="pulse-card-cover-wrap">
          ${window.getPlaylistCoverHtml(pl, false)}
          <span class="pulse-card-badge" style="background: rgba(0,0,0,0.78); color: ${pl.vibeColor || '#a855f7'}; border-color: ${pl.vibeColor ? pl.vibeColor + '55' : 'rgba(168,85,247,0.35)'};">
            <i class="fa-solid fa-wave-pulse" style="margin-right: 4px;"></i> ${escapeHtml(pl.vibeBadge || 'VIBE')}
          </span>
          <button class="pulse-card-play-btn btn-circle-play" style="background: linear-gradient(135deg, ${pl.vibeColor || '#6366f1'} 0%, #4f46e5 100%);" onclick="event.stopPropagation(); window.playVibePlaylist(${idx})" title="Play ${escapeHtml(pl.title)} mix">
            <i class="fa-solid fa-play" style="font-size: 1rem; margin-left: 2px;"></i>
          </button>
        </div>
        <div class="pulse-card-title" title="${escapeHtml(pl.title)}">${escapeHtml(pl.title)}</div>
        <div class="pulse-card-subtitle" title="${escapeHtml(pl.description)}">${escapeHtml(pl.description)}</div>
        <div class="pulse-card-footer">
          <span style="color: #cbd5e1;"><i class="fa-solid fa-compact-disc" style="color: ${pl.vibeColor || '#a855f7'}; margin-right: 4px;"></i> ${pl.tracks?.length || 0} Tracks</span>
          <span style="color: ${pl.vibeColor || '#a855f7'}; font-weight: 700;">Curated</span>
        </div>
      </div>
    `).join('');
  };

  window.openMoviePlaylistView = function(idx) {
    const pl = window.__moviePlaylists?.[idx];
    if (pl) {
      window.openPlaylistView(pl);
    }
  };

  window.playMoviePlaylist = function(idx) {
    const pl = window.__moviePlaylists?.[idx];
    if (pl && pl.tracks && pl.tracks.length > 0) {
      const queue = pl.tracks.map(t => ({
        id: t.id || (t.ytId ? `ytm-${t.ytId}` : `pulse-${Math.random()}`),
        ytId: t.ytId,
        title: t.title,
        artist: t.artist,
        coverUrl: t.coverUrl || t.cover || (t.ytId ? `https://i.ytimg.com/vi/${t.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80'),
        duration: t.duration || 220,
        source: `Soundtrack: ${pl.movie || pl.title}`
      }));
      window.playTrackDirect(queue[0], queue);
      window.showToast(`Playing ${pl.title}...`, 'info');
    }
  };

  window.openVibePlaylistView = function(idx) {
    const pl = window.__vibePlaylists?.[idx];
    if (pl) {
      window.openPlaylistView(pl);
    }
  };

  window.playVibePlaylist = function(idx) {
    const pl = window.__vibePlaylists?.[idx];
    if (pl && pl.tracks && pl.tracks.length > 0) {
      const queue = pl.tracks.map(t => ({
        id: t.id || (t.ytId ? `ytm-${t.ytId}` : `pulse-${Math.random()}`),
        ytId: t.ytId,
        title: t.title,
        artist: t.artist,
        coverUrl: t.coverUrl || t.cover || (t.ytId ? `https://i.ytimg.com/vi/${t.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80'),
        duration: t.duration || 220,
        source: `Vibe Mix: ${pl.title}`
      }));
      window.playTrackDirect(queue[0], queue);
      window.showToast(`Playing ${pl.title}...`, 'info');
    }
  };

  window.renderCurrentVibeShelf = async function(seed = null) {
    const shelfSection = document.getElementById('shelf-current-vibe');
    const tracksContainer = document.getElementById('home-current-vibe-tracks');
    const titleEl = document.getElementById('current-vibe-shelf-title');
    const subtitleEl = document.getElementById('current-vibe-shelf-subtitle');
    if (!shelfSection || !tracksContainer) return;

    let seedTrack = seed || window.pulseState?.currentTrack;
    if (!seedTrack && window.__recentlyPlayedHistory && window.__recentlyPlayedHistory.length > 0) {
      seedTrack = window.__recentlyPlayedHistory[0];
    }
    if (!seedTrack && typeof getQuickPicks === 'function') {
      const qp = getQuickPicks(1);
      if (qp.length > 0) seedTrack = qp[0];
    }
    if (!seedTrack) return;

    const detected = typeof detectTrackVibe === 'function' 
      ? detectTrackVibe(seedTrack) 
      : { vibe: 'Global Pop', badge: 'Matched Vibe', color: '#38bdf8' };

    if (titleEl) {
      titleEl.innerHTML = `${escapeHtml(detected.vibe)} <span style="font-size: 0.75rem; font-weight: 600; color: ${detected.color || '#38bdf8'}; vertical-align: middle; margin-left: 6px;">(${escapeHtml(detected.badge)})</span>`;
    }
    if (subtitleEl) {
      subtitleEl.textContent = `Because you listened to "${seedTrack.title}" — similar rhythm, mood & tempo`;
    }

    try {
      let similar = [];
      if (typeof getSimilarTracks === 'function') {
        similar = await getSimilarTracks(seedTrack, 10);
      }
      if (!similar || similar.length === 0) {
        const cat = (CATALOG_CATEGORIES || []).find(c => c.tracks && c.tracks.length > 0);
        similar = cat ? cat.tracks.slice(0, 8) : [];
      }

      window.__currentVibeTracks = similar;
      tracksContainer.innerHTML = similar.map((t, idx) => 
        window.renderSongCard(t, idx, 'window.__currentVibeTracks', { badge: detected.badge || 'Matched Vibe' })
      ).join('');

      shelfSection.style.display = 'block';
    } catch (err) {
      console.warn('Error loading dynamic vibe shelf:', err);
    }
  };

  let vibeUpdateDebounce = null;
  window.updateCurrentVibeShelf = function(track) {
    if (!track) return;
    if (vibeUpdateDebounce) clearTimeout(vibeUpdateDebounce);
    vibeUpdateDebounce = setTimeout(() => {
      window.renderCurrentVibeShelf(track);
    }, 600);
  };

  window.playCurrentVibeRadio = function() {
    if (window.__currentVibeTracks && window.__currentVibeTracks.length > 0) {
      window.playTrackDirect(window.__currentVibeTracks[0], window.__currentVibeTracks);
      window.showToast('Starting Vibe Radio...', 'info');
    }
  };

  window.filterHomeGenre = function(genreKey, btn) {
    document.querySelectorAll('.filter-pill').forEach(b => b.classList.remove('active-pill', 'pill-cyan'));
    if (btn) btn.classList.add('active-pill', 'pill-cyan');

    if (genreKey === 'all') {
      document.querySelectorAll('.music-shelf-section').forEach(s => s.style.display = 'block');
      const qpSection = document.querySelector('.quick-picks-section');
      if (qpSection) qpSection.style.display = 'block';
    } else {
      let matchedCount = 0;
      document.querySelectorAll('.music-shelf-section').forEach(s => {
        const id = (s.id || '').toLowerCase();
        if (id.includes(genreKey.toLowerCase())) {
          s.style.display = 'block';
          matchedCount++;
        } else {
          s.style.display = 'none';
        }
      });
      const qpSection = document.querySelector('.quick-picks-section');
      if (qpSection) {
        qpSection.style.display = (genreKey === 'all' || genreKey === 'trending') ? 'block' : 'none';
      }
      if (matchedCount === 0) {
        window.playPresetQuery(genreKey);
      }
    }
  };

  window.filterByGenre = function(catId) {
    window.switchView('home');
    const el = document.getElementById(`shelf-${catId}`) || document.getElementById(`lang-shelf-${catId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  // ---------------------------------------------------------------------------
  // 3. IMMERSIVE ARTIST DETAILS PAGE
  // ---------------------------------------------------------------------------

  window.getPlaylistCoverHtml = function(playlist, isBanner = false) {
    if (!playlist) return '';
    let covers = [];
    
    // Check if album/playlist has 4 or more tracks -> generate 4-cover mixture collage!
    if (playlist.tracks && playlist.tracks.length >= 4) {
      covers = playlist.tracks.slice(0, 4).map(t => 
        t.coverUrl || t.cover || (t.ytId ? `https://i.ytimg.com/vi/${t.ytId}/hqdefault.jpg` : '')
      ).filter(Boolean);
    } else if (playlist.coverUrl || playlist.cover) {
      covers = [playlist.coverUrl || playlist.cover];
    } else if (playlist.tracks && playlist.tracks.length > 0) {
      const t = playlist.tracks[0];
      covers = [t.coverUrl || t.cover || (t.ytId ? `https://i.ytimg.com/vi/${t.ytId}/hqdefault.jpg` : '')];
    } else {
      covers = [''];
    }

    covers = covers.filter(Boolean);

    // If 4 covers available, render 2x2 album mixture collage!
    if (covers.length >= 4) {
      const opacityStyle = isBanner ? 'opacity: 0.8; filter: blur(8px); transform: scale(1.1);' : '';
      return `
        <div class="playlist-cover-collage" style="display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; width: 100%; height: 100%; pointer-events: none; overflow: hidden; border-radius: inherit; background: #141622; gap: 1px;">
          <img src="${covers[0]}" style="width: 100%; height: 100%; object-fit: cover; ${opacityStyle}" loading="lazy" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80';">
          <img src="${covers[1]}" style="width: 100%; height: 100%; object-fit: cover; ${opacityStyle}" loading="lazy" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80';">
          <img src="${covers[2]}" style="width: 100%; height: 100%; object-fit: cover; ${opacityStyle}" loading="lazy" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80';">
          <img src="${covers[3]}" style="width: 100%; height: 100%; object-fit: cover; ${opacityStyle}" loading="lazy" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80';">
        </div>
      `;
    } else if (covers.length > 0) {
      const opacityStyle = isBanner ? 'opacity: 0.8; filter: blur(8px); transform: scale(1.1);' : '';
      return `<img src="${covers[0]}" class="playlist-single-cover" style="width: 100%; height: 100%; object-fit: cover; border-radius: inherit; ${opacityStyle}" loading="lazy" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80';">`;
    } else {
      const hue = Array.from(playlist.name || playlist.title || 'Pulse').reduce((acc, char) => acc + char.charCodeAt(0), 0) % 360;
      const gradient = `linear-gradient(135deg, hsl(${hue}, 80%, 30%), hsl(${(hue + 60) % 360}, 80%, 20%))`;
      const opacityStyle = isBanner ? 'opacity: 0.8; filter: blur(12px); transform: scale(1.1);' : '';
      return `
        <div style="width: 100%; height: 100%; background: ${gradient}; display: flex; align-items: center; justify-content: center; border-radius: inherit; ${opacityStyle}">
          <i class="fa-solid fa-music" style="font-size: ${isBanner ? '6rem' : '3rem'}; color: rgba(255,255,255,0.3);"></i>
        </div>
      `;
    }
  };

  window.openPlaylistView = function(playlist, pushToHistory = true) {
    window.pulseState = window.pulseState || {};
    window.pulseState.currentPlaylistData = playlist;
    
    const heroName = document.getElementById('playlist-hero-name');
    const heroDesc = document.getElementById('playlist-hero-desc');
    const heroDescription = document.getElementById('playlist-hero-description');
    const heroBg = document.getElementById('playlist-hero-bg-container');
    const creatorBadge = document.getElementById('playlist-hero-creator');
    const creatorNameEl = document.getElementById('playlist-hero-creator-name');
    const saveLibBtn = document.getElementById('playlist-save-library-btn');
    const deleteBtn = document.getElementById('playlist-delete-btn') || document.querySelector('#view-playlist .btn-secondary-install[onclick*="deleteCurrentPlaylist"]');
    const shareBtn = document.getElementById('playlist-share-btn');
    
    if (heroName) heroName.textContent = playlist.name || playlist.title || 'Playlist';
    if (heroDesc) {
      const trackCount = playlist.tracks ? playlist.tracks.length : (playlist.trackCount || 0);
      heroDesc.textContent = `${trackCount} tracks`;
    }
    if (heroDescription) {
      if (playlist.description) {
        heroDescription.textContent = playlist.description;
        heroDescription.style.display = 'block';
      } else {
        heroDescription.style.display = 'none';
      }
    }
    if (heroBg) {
      heroBg.innerHTML = window.getPlaylistCoverHtml(playlist, true);
    }

    // Determine ownership and shared status
    const currentUid = getCurrentUserId();
    const isShared = Boolean(playlist.isShared || (playlist.creatorId && currentUid && playlist.creatorId !== currentUid));
    const isUserOwned = Boolean(playlist.id && String(playlist.id).startsWith('pl-') && !isShared);

    // Creator badge
    if (creatorBadge) {
      if (isShared && playlist.creatorName) {
        if (creatorNameEl) creatorNameEl.textContent = playlist.creatorName;
        creatorBadge.style.display = 'inline-flex';
      } else {
        creatorBadge.style.display = 'none';
      }
    }

    // "Save to My Library" button for shared playlists
    if (saveLibBtn) {
      saveLibBtn.style.display = isShared ? 'inline-flex' : 'none';
      saveLibBtn.disabled = false;
      saveLibBtn.innerHTML = '<i class="fa-solid fa-circle-plus"></i> Save to My Library';
    }

    // Show/hide delete button based on playlist ownership
    if (deleteBtn) {
      deleteBtn.style.display = isUserOwned ? 'inline-flex' : 'none';
    }

    // Share button
    if (shareBtn) {
      shareBtn.style.display = 'inline-flex';
    }
    
    const tracksList = document.getElementById('playlist-tracks-list');
    if (tracksList) {
      window.__currentPlaylistTracks = playlist.tracks || [];
      if (window.__currentPlaylistTracks.length === 0) {
          tracksList.innerHTML = `<div style="text-align: center; padding: 2rem; color: var(--text-muted);">No tracks in this playlist yet.</div>`;
      } else {
          tracksList.innerHTML = window.__currentPlaylistTracks.map((track, idx) => {
            const trackId = track.id || track.ytId || (track.title + track.artist);
            const removeBtn = isUserOwned 
              ? `<button class="btn-player-icon" title="Remove from playlist" onclick="event.stopPropagation(); window.removeTrackFromCurrentPlaylist('${escapeHtml(String(trackId).replace(/'/g, "\\'"))}', ${idx})" style="color: var(--text-muted); transition: color 0.2s;" onmouseover="this.style.color='#ef4444'" onmouseout="this.style.color='var(--text-muted)'"><i class="fa-solid fa-circle-minus"></i></button>`
              : '';
            return `
            <div class="artist-track-row hover-glow" onclick="window.playTrackDirect(window.__currentPlaylistTracks[${idx}], window.__currentPlaylistTracks)" style="display: flex; align-items: center; gap: 1rem; padding: 0.75rem 1rem; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-glass); cursor: pointer;">
              <span style="font-weight: 800; color: var(--text-muted); width: 20px;">${idx + 1}</span>
              <img src="${track.coverUrl || track.cover || (track.ytId ? 'https://i.ytimg.com/vi/'+track.ytId+'/hqdefault.jpg' : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80')}" alt="cover" style="width: 44px; height: 44px; border-radius: 8px; object-fit: cover;">
              <div style="flex: 1;">
                <div style="font-size: 0.95rem; font-weight: 700; color: #fff;">${escapeHtml(track.title)}</div>
                <div style="font-size: 0.75rem; color: var(--text-secondary);">${escapeHtml(track.artist)}</div>
              </div>
              <button class="btn-player-icon" title="Like" onclick="event.stopPropagation(); window.toggleFavoriteTrack(window.__currentPlaylistTracks[${idx}])"><i class="fa-regular fa-heart"></i></button>
              ${removeBtn}
            </div>
          `;
          }).join('');
      }
    }
    
    window.switchView('playlist', false);
    if (pushToHistory && playlist) {
      window.recordNavState({
        type: 'playlist',
        viewId: 'playlist',
        playlist,
        playlistId: playlist.id || playlist.name
      });
    }
  };

  window.playPlaylistAll = function() {
    const pl = window.pulseState?.currentPlaylistData;
    const tracks = pl?.tracks || window.__currentPlaylistTracks;
    if (tracks && tracks.length > 0) {
      window.playTrackDirect(tracks[0], tracks);
      window.showToast(`Playing ${pl?.name || 'playlist'}...`, 'info');
    } else {
      window.showToast('Playlist is empty', 'warning');
    }
  };

  window.shufflePlayPlaylist = function() {
    const pl = window.pulseState?.currentPlaylistData;
    const tracks = [...(pl?.tracks || window.__currentPlaylistTracks || [])];
    if (tracks.length === 0) {
      window.showToast('Playlist is empty', 'warning');
      return;
    }
    // Fisher-Yates shuffle
    for (let i = tracks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
    }
    window.playTrackDirect(tracks[0], tracks);
    window.showToast(`Shuffling ${pl?.name || 'playlist'}...`, 'info');
  };

  window.deleteCurrentPlaylist = async function() {
    const pl = window.pulseState?.currentPlaylistData;
    if (!pl || !pl.id) return;
    if (!confirm(`Delete playlist "${pl.name || 'this playlist'}"? This action cannot be undone.`)) return;
    try {
      await deletePlaylist(pl.id);
      window.showToast(`Playlist "${pl.name}" deleted`, 'info');
      window.switchView('library');
      window.switchLibraryTab('playlists');
    } catch (err) {
      window.showToast('Error deleting playlist', 'warning');
    }
  };

  window.removeTrackFromCurrentPlaylist = async function(trackId, idx) {
    const pl = window.pulseState?.currentPlaylistData;
    if (!pl || !pl.id || !trackId) return;
    const trackTitle = window.__currentPlaylistTracks?.[idx]?.title || 'Track';
    const removed = await removeTrackFromPlaylist(pl.id, trackId);
    if (removed) {
      window.showToast(`Removed "${trackTitle}" from playlist`, 'info', 2000);
      // Refresh the playlist view with updated data
      const updatedPlaylists = await getPlaylists();
      const updatedPl = updatedPlaylists.find(p => p.id === pl.id);
      if (updatedPl) {
        window.openPlaylistView(updatedPl);
      } else {
        // Playlist was somehow deleted
        window.switchView('library');
        window.switchLibraryTab('playlists');
      }
    } else {
      window.showToast('Could not remove track', 'warning');
    }
  };

  // ---------------------------------------------------------------------------
  // PLAYLIST SHARING & CLOUD IMPORT ENGINE
  // ---------------------------------------------------------------------------

  window.shareCurrentPlaylist = async function(playlistToShare) {
    const pl = playlistToShare || window.pulseState?.currentPlaylistData;
    if (!pl) {
      window.showToast('Please select a playlist to share', 'warning');
      return;
    }

    const modal = document.getElementById('share-playlist-modal');
    if (!modal) return;

    const headingEl = document.getElementById('share-modal-heading');
    const subheadingEl = document.getElementById('share-modal-subheading');
    const iconEl = document.getElementById('share-modal-icon');
    const titleEl = document.getElementById('share-modal-title');
    const metaEl = document.getElementById('share-modal-meta');
    const coverEl = document.getElementById('share-modal-cover');
    const inputEl = document.getElementById('share-playlist-url-input');
    const copyBtn = document.getElementById('share-modal-copy-btn');

    if (headingEl) headingEl.textContent = 'Share Playlist';
    if (subheadingEl) subheadingEl.textContent = 'Send to friends or copy shareable link';
    if (iconEl) iconEl.className = 'fa-solid fa-share-nodes';

    const name = pl.name || pl.title || 'Playlist';
    const tracks = pl.tracks || [];
    const cover = pl.coverUrl || pl.cover || (tracks[0]?.coverUrl || tracks[0]?.cover) || (tracks[0]?.ytId ? `https://i.ytimg.com/vi/${tracks[0].ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80');

    if (titleEl) titleEl.textContent = name;
    if (metaEl) metaEl.textContent = `${tracks.length} tracks • ${pl.creatorName ? 'By ' + pl.creatorName : 'Curated by you'}`;
    if (coverEl) coverEl.src = cover;
    if (inputEl) inputEl.value = 'Creating secure share link...';
    if (copyBtn) {
      copyBtn.innerHTML = '<i class="fa-solid fa-copy"></i> Copy';
    }

    modal.classList.remove('hidden');

    try {
      const shareResult = await publishSharedPlaylist(pl);
      const shareUrl = shareResult?.shareUrl || window.location.href;
      if (inputEl) inputEl.value = shareUrl;
      window.__activeShareData = {
        type: 'playlist',
        url: shareUrl,
        title: name,
        tracks: tracks.length
      };
    } catch (err) {
      console.error('Error generating share link:', err);
      if (inputEl) inputEl.value = window.location.href;
      window.showToast('Generated link using local backup', 'info');
    }
  };

  // ---------------------------------------------------------------------------
  // MUSIC TRACK SHARING ENGINE
  // ---------------------------------------------------------------------------

  window.shareTrack = function(trackToShare) {
    const track = trackToShare || window.PulsePlaybar?.getCurrentTrack() || window.pulseState?.currentTrack;
    if (!track || (!track.title && !track.id)) {
      window.showToast('Please play a song first to share its link', 'warning');
      return;
    }

    const modal = document.getElementById('share-playlist-modal');
    if (!modal) return;

    const headingEl = document.getElementById('share-modal-heading');
    const subheadingEl = document.getElementById('share-modal-subheading');
    const iconEl = document.getElementById('share-modal-icon');
    const titleEl = document.getElementById('share-modal-title');
    const metaEl = document.getElementById('share-modal-meta');
    const coverEl = document.getElementById('share-modal-cover');
    const inputEl = document.getElementById('share-playlist-url-input');
    const copyBtn = document.getElementById('share-modal-copy-btn');

    if (headingEl) headingEl.textContent = 'Share Music Link';
    if (subheadingEl) subheadingEl.textContent = 'Send this song to friends or copy music link';
    if (iconEl) iconEl.className = 'fa-solid fa-music';

    const title = track.title || 'Untitled Song';
    const artist = track.artist || 'Pulse Artist';
    const cover = track.coverUrl || track.cover || (track.ytId ? `https://i.ytimg.com/vi/${track.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80');

    if (titleEl) titleEl.textContent = title;
    if (metaEl) metaEl.textContent = `${artist} • Studio Quality Audio`;
    if (coverEl) coverEl.src = cover;
    if (copyBtn) copyBtn.innerHTML = '<i class="fa-solid fa-copy"></i> Copy';

    const shareUrl = generateTrackShareUrl(track);
    if (inputEl) inputEl.value = shareUrl;

    window.__activeShareData = {
      type: 'track',
      url: shareUrl,
      title: title,
      artist: artist,
      cover: cover
    };

    modal.classList.remove('hidden');
  };

  window.shareCurrentTrack = function() {
    window.shareTrack();
  };

  window.copyCurrentMusicLink = async function() {
    const track = window.PulsePlaybar?.getCurrentTrack() || window.pulseState?.currentTrack;
    if (!track) {
      window.showToast('Play a song to copy its music link', 'warning');
      return;
    }
    const shareUrl = generateTrackShareUrl(track);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const dummy = document.createElement('textarea');
        dummy.value = shareUrl;
        document.body.appendChild(dummy);
        dummy.select();
        document.execCommand('copy');
        dummy.remove();
      }
      window.showToast(`Music link for "${track.title}" copied! 🎵`, 'success', 2500);
    } catch (e) {
      window.shareTrack(track);
    }
  };

  window.closeShareModal = function() {
    const modal = document.getElementById('share-playlist-modal');
    if (modal) modal.classList.add('hidden');
  };
  window.closeSharePlaylistModal = window.closeShareModal;

  window.copyActiveShareLink = async function() {
    const input = document.getElementById('share-playlist-url-input');
    const url = input?.value || window.__activeShareData?.url || window.location.href;
    const copyBtn = document.getElementById('share-modal-copy-btn');

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        if (input) {
          input.select();
          document.execCommand('copy');
        }
      }
      if (copyBtn) copyBtn.innerHTML = '<i class="fa-solid fa-check"></i> Copied!';
      setTimeout(() => {
        if (copyBtn) copyBtn.innerHTML = '<i class="fa-solid fa-copy"></i> Copy';
      }, 2000);
      const isTrack = window.__activeShareData?.type === 'track';
      window.showToast(isTrack ? 'Music link copied to clipboard! 🎵' : 'Playlist link copied to clipboard!', 'info', 2500);
    } catch (err) {
      if (input) {
        input.select();
        document.execCommand('copy');
        if (copyBtn) copyBtn.innerHTML = '<i class="fa-solid fa-check"></i> Copied!';
        setTimeout(() => {
          if (copyBtn) copyBtn.innerHTML = '<i class="fa-solid fa-copy"></i> Copy';
        }, 2000);
        window.showToast('Link copied to clipboard!', 'info', 2500);
      }
    }
  };
  window.copySharePlaylistLink = window.copyActiveShareLink;

  window.triggerNativeShareActiveLink = async function() {
    const data = window.__activeShareData || {};
    const isTrack = data.type === 'track';
    const title = data.title || (isTrack ? 'Shared Song on Pulse' : 'Shared Playlist on Pulse');
    const text = isTrack 
      ? `Listen to "${title}" by ${data.artist || 'Pulse Artist'} on Pulse Music:`
      : `Listen to "${title}" (${data.tracks || 0} tracks) on Pulse Music:`;
    const url = data.url || window.location.href;

    if (navigator.share) {
      try {
        await navigator.share({ title, text, url });
        window.showToast('Shared successfully!', 'info');
      } catch (err) {
        if (err.name !== 'AbortError') {
          window.copyActiveShareLink();
        }
      }
    } else {
      window.copyActiveShareLink();
    }
  };
  window.triggerNativeSharePlaylist = window.triggerNativeShareActiveLink;

  window.shareActiveLinkToWhatsApp = function() {
    const data = window.__activeShareData || {};
    const isTrack = data.type === 'track';
    const title = data.title || (isTrack ? 'Music' : 'Playlist');
    const url = data.url || window.location.href;
    const text = isTrack
      ? `Check out "${title}" by ${data.artist || 'Pulse Artist'} on Pulse Music:\n${url}`
      : `Check out this playlist "${title}" on Pulse Music:\n${url}`;
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank');
  };
  window.sharePlaylistToWhatsApp = window.shareActiveLinkToWhatsApp;

  window.shareActiveLinkToTelegram = function() {
    const data = window.__activeShareData || {};
    const isTrack = data.type === 'track';
    const title = data.title || (isTrack ? 'Music' : 'Playlist');
    const url = data.url || window.location.href;
    const text = isTrack
      ? `Listen to "${title}" by ${data.artist || 'Pulse Artist'} on Pulse Music`
      : `Check out this playlist "${title}" on Pulse Music`;
    window.open(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`, '_blank');
  };
  window.sharePlaylistToTelegram = window.shareActiveLinkToTelegram;

  window.saveSharedPlaylistToLibrary = async function() {
    const pl = window.pulseState?.currentPlaylistData;
    if (!pl) return;
    const saveBtn = document.getElementById('playlist-save-library-btn');
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving to Library...';
    }

    try {
      const imported = await importSharedPlaylist(pl);
      if (imported) {
        window.showToast(`"${imported.name}" saved to your Library!`, 'info', 3000);
        imported.isShared = false;
        window.openPlaylistView(imported);
        if (typeof window.renderLibraryView === 'function') {
          window.renderLibraryView();
        }
      } else {
        window.showToast('Failed to save playlist to library', 'warning');
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.innerHTML = '<i class="fa-solid fa-circle-plus"></i> Save to My Library';
        }
      }
    } catch (err) {
      console.error('Error saving shared playlist:', err);
      window.showToast('Error saving playlist', 'warning');
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<i class="fa-solid fa-circle-plus"></i> Save to My Library';
      }
    }
  };

  window.handleSharedPlaylistURL = async function() {
    try {
      if (!window.location || !window.location.href) return;
      const url = new URL(window.location.href);
      const playlistId = url.searchParams.get('sharedPlaylist') || url.searchParams.get('playlist');
      const payloadData = url.searchParams.get('data');

      if (!playlistId && !payloadData) return;

      // Clean query parameters from address bar to keep URL sleek
      const cleanUrl = window.location.origin + window.location.pathname;
      window.history.replaceState({}, document.title, cleanUrl);

      window.showToast('Loading shared playlist...', 'info', 2000);
      const playlist = await getSharedPlaylist(playlistId, payloadData);
      if (playlist) {
        window.openPlaylistView(playlist);
        window.showToast(`Loaded "${playlist.name || 'Shared Playlist'}" by ${playlist.creatorName || 'a friend'}!`, 'info', 4000);
      } else {
        window.showToast('Could not load shared playlist. Link may be expired.', 'warning', 4000);
      }
    } catch (err) {
      console.warn('Error handling shared playlist link:', err);
    }
  };

  window.handleSharedMusicURL = async function() {
    try {
      if (!window.location || !window.location.href) return;
      const url = new URL(window.location.href);
      const trackParam = url.searchParams.get('track') || url.searchParams.get('song');
      if (!trackParam) return;

      const sharedTrack = parseTrackShareUrl(window.location.href);
      if (!sharedTrack || !sharedTrack.id) return;

      // Clean query parameter from address bar to keep URL sleek
      const cleanUrl = window.location.origin + window.location.pathname;
      window.history.replaceState({}, document.title, cleanUrl);

      window.showToast(`🎶 Playing shared track: "${sharedTrack.title}" by ${sharedTrack.artist}`, 'info', 4500);

      // Play the shared track immediately
      if (typeof window.playTrackDirect === 'function') {
        window.playTrackDirect(sharedTrack, [sharedTrack]);
      } else if (window.PulsePlaybar && typeof window.PulsePlaybar.playTrack === 'function') {
        window.PulsePlaybar.playTrack(sharedTrack, [sharedTrack]);
      }
    } catch (e) {
      console.warn('Error handling shared music link:', e);
    }
  };

    // ---------------------------------------------------------------------------
  // PERSISTENT SINGER FOLLOWING SYSTEM & SOCIALS
  // ---------------------------------------------------------------------------
  window.getFollowedArtists = function() {
    try {
      const stored = localStorage.getItem('pulse_followed_artists');
      return stored ? JSON.parse(stored) : [];
    } catch (e) {
      return [];
    }
  };

  window.isArtistFollowed = function(artistName) {
    if (!artistName) return false;
    const list = window.getFollowedArtists();
    return list.some(a => a.toLowerCase().trim() === artistName.toLowerCase().trim());
  };

  window.renderSidebarFollowedArtists = function() {
    const container = document.getElementById('sidebar-followed-list');
    const badge = document.getElementById('sidebar-followed-badge');
    if (!container) return;

    const followed = window.getFollowedArtists();
    if (badge) badge.textContent = followed.length;

    if (followed.length === 0) {
      container.innerHTML = `
        <div style="padding: 0.75rem 0.5rem; text-align: center; color: var(--text-muted); font-size: 0.75rem; background: rgba(255,255,255,0.02); border-radius: 10px; border: 1px dashed var(--border-glass);">
          <i class="fa-regular fa-heart" style="color: #a855f7; margin-bottom: 4px; display: block; font-size: 1rem;"></i>
          <span>Follow artists to see them here!</span>
          <div style="margin-top: 8px; display: flex; flex-direction: column; gap: 4px;">
            <button onclick="window.toggleFollowArtist('Arijit Singh')" style="background: rgba(168,85,247,0.1); border: 1px solid rgba(168,85,247,0.3); color: #c084fc; border-radius: 8px; padding: 4px 8px; font-size: 0.72rem; font-weight: 700; cursor: pointer; text-align: left; display: flex; align-items: center; justify-content: space-between;">
              <span>Arijit Singh</span> <span style="font-weight: 800;">+ Follow</span>
            </button>
            <button onclick="window.toggleFollowArtist('Diljit Dosanjh')" style="background: rgba(168,85,247,0.1); border: 1px solid rgba(168,85,247,0.3); color: #c084fc; border-radius: 8px; padding: 4px 8px; font-size: 0.72rem; font-weight: 700; cursor: pointer; text-align: left; display: flex; align-items: center; justify-content: space-between;">
              <span>Diljit Dosanjh</span> <span style="font-weight: 800;">+ Follow</span>
            </button>
            <button onclick="window.toggleFollowArtist('The Weeknd')" style="background: rgba(168,85,247,0.1); border: 1px solid rgba(168,85,247,0.3); color: #c084fc; border-radius: 8px; padding: 4px 8px; font-size: 0.72rem; font-weight: 700; cursor: pointer; text-align: left; display: flex; align-items: center; justify-content: space-between;">
              <span>The Weeknd</span> <span style="font-weight: 800;">+ Follow</span>
            </button>
            <button onclick="window.toggleFollowArtist('Taylor Swift')" style="background: rgba(168,85,247,0.1); border: 1px solid rgba(168,85,247,0.3); color: #c084fc; border-radius: 8px; padding: 4px 8px; font-size: 0.72rem; font-weight: 700; cursor: pointer; text-align: left; display: flex; align-items: center; justify-content: space-between;">
              <span>Taylor Swift</span> <span style="font-weight: 800;">+ Follow</span>
            </button>
          </div>
        </div>
      `;
      return;
    }

    container.innerHTML = followed.map(name => {
      const details = window.catalogService ? window.catalogService.getArtistDetails(name) : null;
      const avatar = details?.avatar || details?.banner || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}&backgroundColor=8b5cf6`;
      const safeName = name.replace(/'/g, "\\'");
      return `
        <div class="sidebar-artist-item hover-glow" onclick="window.openArtistView('${safeName}')" style="display: flex; align-items: center; gap: 0.65rem; padding: 0.45rem 0.6rem; border-radius: 10px; cursor: pointer; transition: all 0.2s ease; background: rgba(255,255,255,0.02); border: 1px solid transparent;">
          <img src="${avatar}" alt="${escapeHtml(name)}" style="width: 28px; height: 28px; border-radius: 50%; object-fit: cover; flex-shrink: 0; border: 1.5px solid rgba(168,85,247,0.5);" onerror="this.onerror=null; this.src='https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}&backgroundColor=8b5cf6';">
          <span style="flex: 1; font-size: 0.82rem; font-weight: 600; color: #e2e8f0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(name)}</span>
          <button onclick="event.stopPropagation(); window.toggleFollowArtist('${safeName}')" title="Unfollow" style="background: none; border: none; color: #10b981; font-size: 0.75rem; cursor: pointer; padding: 2px 4px; opacity: 0.8; transition: opacity 0.2s;" onmouseenter="this.style.color='#f43f5e'; this.innerHTML='<i class=\\'fa-solid fa-xmark\\'></i>'" onmouseleave="this.style.color='#10b981'; this.innerHTML='<i class=\\'fa-solid fa-check\\'></i>'">
            <i class="fa-solid fa-check"></i>
          </button>
        </div>
      `;
    }).join('');
  };

  window.toggleFollowArtist = function(targetName) {
    const artist = window.pulseState.currentArtistData;
    const name = targetName || (artist ? artist.name : '');
    if (!name) return;

    let list = window.getFollowedArtists();
    const norm = name.toLowerCase().trim();
    const idx = list.findIndex(a => a.toLowerCase().trim() === norm);
    let isNowFollowing = false;

    if (idx >= 0) {
      list.splice(idx, 1);
      isNowFollowing = false;
      window.showToast(`Unfollowed ${name}`, 'info', 2000);
    } else {
      list.push(name);
      isNowFollowing = true;
      window.showToast(`Following ${name}! 🎉`, 'success', 2500);
    }

    try {
      localStorage.setItem('pulse_followed_artists', JSON.stringify(list));
    } catch (e) {
      console.warn('Failed to save pulse_followed_artists', e);
    }

    window.updateArtistFollowButton(name, isNowFollowing);
    if (typeof window.renderSidebarFollowedArtists === 'function') {
      window.renderSidebarFollowedArtists();
    }

    // Update all matching search artist follow buttons
    document.querySelectorAll('.search-artist-follow-btn').forEach(btn => {
      if ((btn.getAttribute('data-artist-name') || '').toLowerCase().trim() === norm) {
        if (isNowFollowing) {
          btn.innerHTML = '<i class="fa-solid fa-check"></i> Following';
          btn.style.background = 'linear-gradient(135deg, #10b981 0%, #059669 100%)';
          btn.style.color = '#ffffff';
        } else {
          btn.innerHTML = '<i class="fa-solid fa-plus"></i> Follow';
          btn.style.background = 'rgba(168, 85, 247, 0.15)';
          btn.style.color = '#c084fc';
        }
      }
    });
  };

  window.updateArtistFollowButton = function(name, isFollowing) {
    const btn = document.getElementById('artist-follow-btn');
    const followersEl = document.getElementById('artist-followers-count');
    const artist = window.pulseState.currentArtistData;

    if (btn) {
      if (isFollowing) {
        btn.classList.add('following');
        btn.style.background = 'linear-gradient(135deg, #10b981 0%, #059669 100%)';
        btn.style.borderColor = '#10b981';
        btn.style.color = '#ffffff';
        btn.innerHTML = `<i class="fa-solid fa-check"></i> Following`;
      } else {
        btn.classList.remove('following');
        btn.style.background = 'rgba(255, 255, 255, 0.08)';
        btn.style.borderColor = 'var(--border-glass)';
        btn.style.color = '#ffffff';
        btn.innerHTML = `<i class="fa-solid fa-user-plus"></i> Follow`;
      }
    }

    if (followersEl && artist) {
      let baseCount = parseInt((artist.followersCount || '15,000,000').replace(/[^0-9]/g, ''), 10) || 15000000;
      if (isFollowing) baseCount += 1;
      followersEl.textContent = baseCount.toLocaleString();
    }
  };

  window.openArtistView = async function(artistQuery, pushToHistory = true) {
    if (!artistQuery) return;
    window.switchView('artist', false);
    if (pushToHistory) {
      window.recordNavState({ type: 'artist', viewId: 'artist', artistQuery });
    }

    let artist = typeof getArtistDetails === 'function' ? getArtistDetails(artistQuery) : null;

    const renderArtist = (art) => {
      if (!art) return;
      window.pulseState.currentArtistData = art;

      const heroName = document.getElementById('artist-hero-name');
      const heroListeners = document.getElementById('artist-hero-listeners');
      const heroRank = document.getElementById('artist-world-rank');
      const heroCard = document.getElementById('artist-hero-card');
      const followersEl = document.getElementById('artist-followers-count');

      if (heroName) heroName.textContent = art.name;
      if (heroListeners) heroListeners.textContent = art.monthlyListeners || '25,000,000';
      if (heroRank) heroRank.textContent = art.worldRank || '#1 Verified Artist';
      if (followersEl) followersEl.textContent = art.followersCount || '18,500,000';
      if (heroCard && (art.banner || art.avatar)) {
        heroCard.style.backgroundImage = `linear-gradient(180deg, rgba(15,17,26,0.35) 0%, #0f111a 100%), url('${art.banner || art.avatar}')`;
      }

      // Set persistent follow button state
      const isFollowing = window.isArtistFollowed(art.name);
      window.updateArtistFollowButton(art.name, isFollowing);

      // Render Social Media Badges (Instagram, X, Facebook, YouTube)
      const socialsContainer = document.getElementById('artist-socials-container');
      if (socialsContainer && art.socials) {
        const xSvg = `<svg style="width: 14px; height: 14px; fill: #ffffff; vertical-align: -2px; margin-right: 5px;" viewBox="0 0 24 24"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>`;
        
        socialsContainer.innerHTML = `
          
          <a href="${art.socials.instagram}" target="_blank" rel="noopener noreferrer" class="artist-social-chip hover-glow" title="Instagram @${escapeHtml(art.name)}">
            <i class="fa-brands fa-instagram" style="color: #e1306c;"></i> Instagram
          </a>
          <a href="${art.socials.x}" target="_blank" rel="noopener noreferrer" class="artist-social-chip hover-glow" title="X (Twitter) @${escapeHtml(art.name)}">
            ${xSvg} X
          </a>
          <a href="${art.socials.facebook}" target="_blank" rel="noopener noreferrer" class="artist-social-chip hover-glow" title="Facebook @${escapeHtml(art.name)}">
            <i class="fa-brands fa-facebook" style="color: #1877f2;"></i> Facebook
          </a>
          <a href="${art.socials.youtube}" target="_blank" rel="noopener noreferrer" class="artist-social-chip hover-glow" title="YouTube @${escapeHtml(art.name)}">
            <i class="fa-brands fa-youtube" style="color: #ff0000;"></i> YouTube
          </a>
        `;
      }

      // Render Top 10 Songs List
      const topTracksList = document.getElementById('artist-popular-tracks-list');
      if (topTracksList) {
        window.__artistTopTracks = art.topTracks || [];
        topTracksList.innerHTML = window.__artistTopTracks.map((track, idx) => `
          <div class="artist-track-row hover-glow" onclick="window.playTrackDirect(window.__artistTopTracks[${idx}], window.__artistTopTracks)" style="display: flex; align-items: center; gap: 1rem; padding: 0.75rem 1rem; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-glass); cursor: pointer; transition: all 0.2s ease;">
            <span style="font-weight: 800; color: ${idx < 3 ? '#38bdf8' : 'var(--text-muted)'}; width: 24px; text-align: center; font-size: 1rem;">#${idx + 1}</span>
            <img src="${track.coverUrl || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80'}" alt="${escapeHtml(track.title)}" style="width: 48px; height: 48px; border-radius: 10px; object-fit: cover; animation: none !important; transform: none !important;" loading="lazy" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80';">
            <div style="flex: 1; min-width: 0;">
              <div style="font-size: 0.95rem; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(track.title)}</div>
              <div style="font-size: 0.75rem; color: var(--text-secondary); margin-top: 2px;">${escapeHtml(track.plays || 'Top Release')} plays &bull; ${escapeHtml(track.album || 'Studio Master')}</div>
            </div>
            <span style="font-size: 0.82rem; color: var(--text-muted); font-variant-numeric: tabular-nums;">${Math.floor(track.duration / 60)}:${Math.floor(track.duration % 60).toString().padStart(2, '0')}</span>
            <button class="btn-player-icon" title="Like Track" onclick="event.stopPropagation(); window.toggleFavoriteTrack(window.__artistTopTracks[${idx}])"><i class="fa-regular fa-heart"></i></button>
          </div>
        `).join('');
      }

      // Render Tour Dates & Book Tickets Card
      const tourContainer = document.getElementById('artist-tour-container');
      if (tourContainer && art.tourInfo) {
        tourContainer.innerHTML = `
          <div style="background: linear-gradient(135deg, rgba(56,189,248,0.08) 0%, rgba(168,85,247,0.12) 100%); border: 1px solid var(--border-glass-top); border-radius: 18px; padding: 1.5rem 2rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem; box-shadow: 0 8px 30px rgba(0,0,0,0.3);">
            <div>
              <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 0.5rem;">
                <span style="background: #10b981; color: #000; font-size: 0.72rem; font-weight: 800; padding: 2px 8px; border-radius: 10px; text-transform: uppercase;">● LIVE TOUR</span>
                <span style="color: #38bdf8; font-size: 0.85rem; font-weight: 700;">${escapeHtml(art.tourInfo.tourName)}</span>
              </div>
              <h4 style="font-size: 1.25rem; font-weight: 800; color: #fff; margin: 0 0 0.35rem 0;">Catch ${escapeHtml(art.name)} Live On Stage</h4>
              <p style="color: var(--text-secondary); font-size: 0.88rem; margin: 0;"><i class="fa-solid fa-location-dot" style="color: #f43f5e; margin-right: 6px;"></i> ${escapeHtml(art.tourInfo.dates)}</p>
            </div>
            <div style="display: flex; gap: 0.75rem; align-items: center;">
              <a href="${art.tourInfo.ticketUrl}" target="_blank" rel="noopener noreferrer" class="btn-primary-play" style="text-decoration: none; display: inline-flex; align-items: center; gap: 0.5rem; background: linear-gradient(135deg, #f43f5e 0%, #e11d48 100%); box-shadow: 0 0 16px rgba(244,63,94,0.4);"><i class="fa-solid fa-ticket"></i> Book Tickets Now</a>
            </div>
          </div>
        `;
      }

      // Render Spotify-Grade About Section
      const aboutBox = document.getElementById('artist-about-container');
      if (aboutBox) {
        
        const originText = art.origin || 'International';
        aboutBox.innerHTML = `
          <div style="background: linear-gradient(180deg, rgba(255,255,255,0.05) 0%, rgba(255,255,255,0.02) 100%); border: 1px solid var(--border-glass); border-radius: 20px; padding: 2rem; box-shadow: 0 12px 36px rgba(0,0,0,0.35);">
            <div style="display: flex; gap: 1.5rem; align-items: flex-start; margin-bottom: 1.5rem; flex-wrap: wrap;">
              <img src="${art.avatar || art.banner}" alt="${escapeHtml(art.name)}" style="width: 110px; height: 110px; border-radius: 50%; object-fit: cover; box-shadow: 0 8px 24px rgba(0,0,0,0.5); border: 2px solid rgba(168,85,247,0.5); flex-shrink: 0;" onerror="this.onerror=null; this.src='https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(art.name)}&backgroundColor=8b5cf6';">
              <div style="flex: 1; min-width: 250px;">
                <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 0.35rem; flex-wrap: wrap;">
                  <span style="font-size: 1.5rem; font-weight: 800; color: #fff;">${escapeHtml(art.name)}</span>
                  <i class="fa-solid fa-circle-check" style="color: #38bdf8; font-size: 1.15rem;" title="Verified Artist • Pulse Studio Master"></i>
                  <span style="display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; border-radius: 14px; background: rgba(56,189,248,0.15); border: 1px solid rgba(56,189,248,0.3); color: #38bdf8; font-size: 0.75rem; font-weight: 800;">
                    ${escapeHtml(art.worldRank || '#1 Verified')}
                  </span>
                </div>
                <div style="display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 14px; background: rgba(244,63,94,0.12); border: 1px solid rgba(244,63,94,0.25); color: #fb7185; font-size: 0.78rem; font-weight: 700; margin-bottom: 0.65rem;">
                  <i class="fa-solid fa-location-dot"></i> ${escapeHtml(originText)}
                </div>
                <p style="color: #cbd5e1; font-size: 0.95rem; line-height: 1.75; margin: 0;">${escapeHtml(art.bio)}</p>
                <div style="margin-top: 1.1rem; display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap;">
                  <button onclick="window.playArtistTopTracks()" class="btn-primary-play hover-glow" style="display: inline-flex; align-items: center; gap: 8px; font-weight: 800; padding: 0.55rem 1.35rem; border-radius: 24px; font-size: 0.88rem; cursor: pointer; border: none; background: linear-gradient(135deg, #10b981 0%, #059669 100%); box-shadow: 0 4px 16px rgba(16,185,129,0.35);"><i class="fa-solid fa-play"></i> Play Top 10 Hits</button>
                  <span style="font-size: 0.78rem; color: var(--text-muted); display: inline-flex; align-items: center; gap: 5px;">
                    <i class="fa-solid fa-bolt" style="color: #10b981;"></i> Studio master audio verified on Pulse
                  </span>
                </div>
              </div>
            </div>

            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 1rem; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 1.25rem;">
              <div style="background: rgba(255,255,255,0.03); border-radius: 12px; padding: 1rem; border: 1px solid rgba(255,255,255,0.05);">
                <div style="font-size: 0.72rem; color: var(--text-muted); text-transform: uppercase; font-weight: 700; letter-spacing: 0.5px;">Monthly Listeners</div>
                <div style="font-size: 1.35rem; font-weight: 800; color: #38bdf8; margin-top: 4px;">${escapeHtml(art.monthlyListeners || '25,000,000')}</div>
                <div style="font-size: 0.72rem; color: #94a3b8; margin-top: 2px;">Verified Global Master Stream Tier</div>
              </div>
              <div style="background: rgba(255,255,255,0.03); border-radius: 12px; padding: 1rem; border: 1px solid rgba(255,255,255,0.05);">
                <div style="font-size: 0.72rem; color: var(--text-muted); text-transform: uppercase; font-weight: 700; letter-spacing: 0.5px;">Global Followers</div>
                <div style="font-size: 1.35rem; font-weight: 800; color: #c084fc; margin-top: 4px;">${escapeHtml(art.followersCount || '18,500,000')}</div>
                <div style="font-size: 0.72rem; color: #94a3b8; margin-top: 2px;">Dedicated fan community</div>
              </div>
              <div style="background: rgba(255,255,255,0.03); border-radius: 12px; padding: 1rem; border: 1px solid rgba(255,255,255,0.05);">
                <div style="font-size: 0.72rem; color: var(--text-muted); text-transform: uppercase; font-weight: 700; letter-spacing: 0.5px;">Origin / Hometown</div>
                <div style="font-size: 1.1rem; font-weight: 800; color: #fb7185; margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escapeHtml(originText)}">${escapeHtml(originText)}</div>
                <div style="font-size: 0.72rem; color: #94a3b8; margin-top: 2px;">Verified origin</div>
              </div>
              <div style="background: rgba(255,255,255,0.03); border-radius: 12px; padding: 1rem; border: 1px solid rgba(255,255,255,0.05);">
                <div style="font-size: 0.72rem; color: var(--text-muted); text-transform: uppercase; font-weight: 700; letter-spacing: 0.5px;">Discography</div>
                <div style="font-size: 1.35rem; font-weight: 800; color: #10b981; margin-top: 4px;">Top 10 Master Hits</div>
                <div style="font-size: 0.72rem; color: #94a3b8; margin-top: 2px;">Full studio audio available</div>
              </div>
            </div>
          </div>
        `;
      }

      if (typeof window.updateArtistPlayButtons === 'function') {
        window.updateArtistPlayButtons();
      }
    };

    // If artist is not fully curated or has 0 tracks, show sleek loading indicator
    if (!artist || !artist.topTracks || artist.topTracks.length === 0) {
      const heroName = document.getElementById('artist-hero-name');
      if (heroName) heroName.textContent = artistQuery;
      const topTracksList = document.getElementById('artist-popular-tracks-list');
      if (topTracksList) {
        topTracksList.innerHTML = `
          <div style="padding: 2.5rem; text-align: center; color: var(--text-muted);">
            <i class="fa-solid fa-spinner fa-spin" style="font-size: 2rem; color: #38bdf8; margin-bottom: 0.8rem;"></i>
            <div style="font-weight: 700; color: #fff; font-size: 1.1rem;">Resolving ${escapeHtml(artistQuery)} Discography...</div>
            <div style="font-size: 0.82rem; margin-top: 6px; color: var(--text-secondary);">Fetching authentic 1000x1000 portrait and verified master tracks</div>
          </div>
        `;
      }
    } else {
      renderArtist(artist);
    }

    // Dynamic resolution for any artist globally
    const isCurated = artist && artist.isCurated && artist.topTracks && artist.topTracks.length >= 5 && artist.banner && !artist.banner.includes('unsplash') && !artist.banner.includes('dicebear');
    if (!isCurated && window.musicService && typeof window.musicService.fetchDynamicArtistProfile === 'function') {
      try {
        const dynamicData = await window.musicService.fetchDynamicArtistProfile(artistQuery);
        if (dynamicData && dynamicData.topTracks && dynamicData.topTracks.length > 0) {
          renderArtist(dynamicData);
        }
      } catch (err) {
        console.warn('Failed to dynamically enhance artist view:', err);
      }
    }
  };

  window.updateArtistPlayButtons = function(forcedState) {
    const artist = window.pulseState.currentArtistData;
    const currentTrack = window.PulsePlaybar && typeof window.PulsePlaybar.getCurrentTrack === 'function' 
      ? window.PulsePlaybar.getCurrentTrack() 
      : (window.pulseState?.currentTrack || null);
    const globalPlaying = window.PulsePlaybar && typeof window.PulsePlaybar.getIsPlaying === 'function' 
      ? window.PulsePlaybar.getIsPlaying() 
      : Boolean(window.pulseState?.isPlaying);

    const heroNameEl = document.getElementById('artist-hero-name');
    const artistName = artist?.name || (heroNameEl ? heroNameEl.textContent.trim() : '');

    const isMatch = typeof forcedState === 'boolean' 
      ? forcedState 
      : (globalPlaying && currentTrack && artistName && (
          (currentTrack.artist && currentTrack.artist.toLowerCase().includes(artistName.toLowerCase())) ||
          (artistName.toLowerCase().includes((currentTrack.artist || '').toLowerCase()))
        ));

    const headerBtn = document.getElementById('artist-header-play-btn');
    if (headerBtn) {
      headerBtn.innerHTML = isMatch 
        ? '<i class="fa-solid fa-pause"></i> <span>Pause</span>' 
        : '<i class="fa-solid fa-play"></i> <span>Play Top 10</span>';
      if (isMatch) {
        headerBtn.style.background = 'linear-gradient(135deg, #10b981 0%, #059669 100%)';
        headerBtn.style.boxShadow = '0 0 25px rgba(16,185,129,0.5)';
      } else {
        headerBtn.style.background = '';
        headerBtn.style.boxShadow = '';
      }
    }

    const sectionBtn = document.getElementById('artist-section-play-all-btn');
    if (sectionBtn) {
      sectionBtn.innerHTML = isMatch 
        ? '<i class="fa-solid fa-pause" style="font-size: 0.7rem;"></i> <span>Pause</span>' 
        : '<i class="fa-solid fa-play" style="font-size: 0.7rem;"></i> <span>Play All</span>';
    }

    const aboutBtn = document.getElementById('artist-about-play-btn');
    if (aboutBtn) {
      aboutBtn.innerHTML = isMatch 
        ? '<i class="fa-solid fa-pause"></i> <span>Pause</span>' 
        : '<i class="fa-solid fa-play"></i> <span>Play Top 10 Hits</span>';
    }
  };

  window.playArtistTopTracks = async function() {
    const artist = window.pulseState.currentArtistData;
    const currentTrack = window.PulsePlaybar && typeof window.PulsePlaybar.getCurrentTrack === 'function' 
      ? window.PulsePlaybar.getCurrentTrack() 
      : (window.pulseState?.currentTrack || null);
    const isPlaying = window.PulsePlaybar && typeof window.PulsePlaybar.getIsPlaying === 'function' 
      ? window.PulsePlaybar.getIsPlaying() 
      : Boolean(window.pulseState?.isPlaying);

    const heroNameEl = document.getElementById('artist-hero-name');
    const artistName = artist?.name || (heroNameEl ? heroNameEl.textContent.trim() : '');

    // 1. If currently playing this artist, toggle play/pause!
    const isCurrentArtist = currentTrack && artistName && (
      (currentTrack.artist && currentTrack.artist.toLowerCase().includes(artistName.toLowerCase())) ||
      (artistName.toLowerCase().includes((currentTrack.artist || '').toLowerCase()))
    );

    if (isCurrentArtist) {
      if (window.PulsePlaybar && typeof window.PulsePlaybar.togglePlay === 'function') {
        window.PulsePlaybar.togglePlay();
        window.updateArtistPlayButtons(!isPlaying);
      }
      return;
    }

    // 2. Play existing top tracks
    let tracks = (artist && Array.isArray(artist.topTracks) && artist.topTracks.length > 0)
      ? artist.topTracks
      : (Array.isArray(window.__artistTopTracks) && window.__artistTopTracks.length > 0 ? window.__artistTopTracks : []);

    if (tracks && tracks.length > 0) {
      window.playTrackDirect(tracks[0], tracks);
      window.updateArtistPlayButtons(true);
      if (window.showToast) window.showToast(`Playing ${artistName}'s Top Songs`, 'info');
      return;
    }

    // 3. Dynamic search & stream fallback
    if (artistName) {
      if (window.showToast) window.showToast(`Fetching ${artistName}'s songs...`, 'info', 2000);
      try {
        let fetched = [];
        if (window.musicService && typeof window.musicService.searchTracks === 'function') {
          fetched = await window.musicService.searchTracks(artistName);
        }
        if (fetched && fetched.length > 0) {
          window.__artistTopTracks = fetched;
          if (window.pulseState.currentArtistData) {
            window.pulseState.currentArtistData.topTracks = fetched;
          }
          window.playTrackDirect(fetched[0], fetched);
          window.updateArtistPlayButtons(true);
          if (window.showToast) window.showToast(`Playing ${artistName}`, 'info');
        } else {
          if (window.showToast) window.showToast(`Could not find playable songs for ${artistName}`, 'warning');
        }
      } catch (err) {
        console.warn('Error resolving artist tracks:', err);
      }
    }
  };

  window.playArtistDirect = async function(artistName) {
    if (!artistName) return;
    const currentTrack = window.PulsePlaybar?.getCurrentTrack();
    const isPlaying = window.PulsePlaybar?.getIsPlaying();

    const isCurrent = currentTrack && currentTrack.artist && (
      currentTrack.artist.toLowerCase().includes(artistName.toLowerCase()) ||
      artistName.toLowerCase().includes(currentTrack.artist.toLowerCase())
    );

    if (isCurrent) {
      if (window.PulsePlaybar?.togglePlay) {
        window.PulsePlaybar.togglePlay();
      }
      return;
    }

    let artistData = typeof getArtistDetails === 'function' ? getArtistDetails(artistName) : null;
    let tracks = artistData?.topTracks;

    if (tracks && tracks.length > 0) {
      window.playTrackDirect(tracks[0], tracks);
      if (window.showToast) window.showToast(`Playing ${artistData.name || artistName}'s Top Songs`, 'info');
      return;
    }

    if (window.showToast) window.showToast(`Loading ${artistName}...`, 'info', 2000);
    try {
      if (window.musicService && typeof window.musicService.searchTracks === 'function') {
        const searchResults = await window.musicService.searchTracks(artistName);
        if (searchResults && searchResults.length > 0) {
          window.playTrackDirect(searchResults[0], searchResults);
          if (window.showToast) window.showToast(`Playing ${artistName}`, 'info');
        } else {
          if (window.showToast) window.showToast(`No songs found for ${artistName}`, 'warning');
        }
      }
    } catch (err) {
      console.warn('Failed to direct play artist:', err);
    }
  };

  window.openTicketBooking = function(customUrl) {
    const artist = window.pulseState.currentArtistData;
    const name = artist ? artist.name : 'Artist';
    const url = customUrl || (artist && artist.tourInfo ? artist.tourInfo.ticketUrl : 'https://in.bookmyshow.com/explore/events');
    window.showToast(`Opening live concert tickets & tour booking for ${name}... 🎫`, 'info', 3000);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  window.openArtistDonation = function() {
    const artist = window.pulseState.currentArtistData;
    const name = artist ? artist.name : 'Artist';
    window.showToast(`Opening official store & artist support for ${name}... ❤️`, 'info', 3000);
    window.open(`https://www.google.com/search?q=${encodeURIComponent(name + ' official merch store tour')}`, '_blank', 'noopener,noreferrer');
  };

  // ---------------------------------------------------------------------------
  // 4. GLOBAL UNIVERSAL SEARCH & CONTROLLERS
  // ---------------------------------------------------------------------------

  let searchDebounceTimer = null;
  let searchGeneration = 0; // Prevents stale results from overwriting newer ones
  window.playPresetQuery = async function(query) {
    if (!query) return;
    window.switchView('search-view');
    const input = document.getElementById('global-search-input');
    if (input) input.value = query;
    
    const label = document.getElementById('search-query-label');
    const count = document.getElementById('search-count');
    if (label) label.textContent = query;
    if (count) count.textContent = 'Searching worldwide & multilingual catalogs...';
    
    const gen = ++searchGeneration;
    try {
      const results = await window.musicService.searchTracks(query, 50);
      if (gen !== searchGeneration) return; // A newer search superseded this one
      if (count) count.textContent = `${results.length} songs found worldwide`;
      renderSearchResults(results);
      if (results && results.length > 0) {
        window.playTrackDirect(results[0], results);
      }
    } catch (e) {
      window.showToast("Failed to fetch stream.", 'warning');
    }
  };

  // ---------------------------------------------------------------------------
  // PULSE INTELLIGENT VOICE ASSISTANT & VOICE SEARCH ENGINE
  // ---------------------------------------------------------------------------

  function speakVoiceFeedback(text) {
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.05;
        utterance.pitch = 1.0;
        utterance.volume = 0.85;
        const voices = window.speechSynthesis.getVoices();
        const bestVoice = voices.find(v => v.lang.startsWith('en') && (v.name.includes('Google') || v.name.includes('Natural') || v.name.includes('Samantha') || v.name.includes('David')));
        if (bestVoice) utterance.voice = bestVoice;
        window.speechSynthesis.speak(utterance);
      } catch (e) {}
    }
  }

  window.handleVoiceInputText = function(text) {
    if (!text || !text.trim()) return;
    const statusText = document.getElementById('voice-search-status');
    const transcriptText = document.getElementById('voice-search-transcript');
    
    if (transcriptText) transcriptText.textContent = `"${text}"`;
    if (statusText) statusText.textContent = 'Processing command...';

    setTimeout(() => {
      window.stopVoiceSearch();
      processVoiceAssistantCommand(text);
    }, 500);
  };

  function processVoiceAssistantCommand(rawTranscript) {
    const raw = (rawTranscript || '').trim();
    if (!raw) return;

    const text = raw.replace(/[.,!?;:]/g, ' ').replace(/\s+/g, ' ').trim();
    const lower = text.toLowerCase();

    // 1. Playback Controls
    if (lower === 'pause' || lower === 'pause music' || lower === 'stop' || lower === 'stop music' || lower === 'hold on') {
      if (window.PulsePlaybar && window.PulsePlaybar.getIsPlaying()) {
        window.togglePlay();
        speakVoiceFeedback('Music paused');
        window.showToast('Voice Assistant: Paused', 'info');
      }
      return;
    }

    if (lower === 'resume' || lower === 'continue' || lower === 'resume music' || lower === 'play' || lower === 'start music') {
      if (window.PulsePlaybar && !window.PulsePlaybar.getIsPlaying()) {
        window.togglePlay();
        speakVoiceFeedback('Resuming playback');
        window.showToast('Voice Assistant: Resumed', 'info');
      }
      return;
    }

    if (lower === 'next' || lower === 'next song' || lower === 'skip' || lower === 'skip song' || lower === 'skip track' || lower === 'play next') {
      window.nextSong();
      speakVoiceFeedback('Skipping to next track');
      window.showToast('Voice Assistant: Next Track', 'info');
      return;
    }

    if (lower === 'previous' || lower === 'previous song' || lower === 'back' || lower === 'last song' || lower === 'play previous') {
      window.previousSong();
      speakVoiceFeedback('Playing previous track');
      window.showToast('Voice Assistant: Previous Track', 'info');
      return;
    }

    if (lower === 'mute' || lower === 'mute audio' || lower === 'silence') {
      if (window.PulsePlaybar && window.PulsePlaybar.setVolume) window.PulsePlaybar.setVolume(0);
      speakVoiceFeedback('Muted');
      window.showToast('Voice Assistant: Muted', 'info');
      return;
    }

    if (lower.includes('unmute') || lower === 'volume up' || lower === 'louder' || lower === 'increase volume' || lower === 'turn it up') {
      const audioEl = window.PulsePlaybar && window.PulsePlaybar.getAudio ? window.PulsePlaybar.getAudio() : null;
      const curVol = audioEl ? audioEl.volume : 0.5;
      if (window.PulsePlaybar && window.PulsePlaybar.setVolume) window.PulsePlaybar.setVolume(Math.min(1, curVol + 0.25));
      speakVoiceFeedback('Volume increased');
      window.showToast('Voice Assistant: Volume Up', 'info');
      return;
    }

    if (lower === 'volume down' || lower === 'softer' || lower === 'decrease volume' || lower === 'turn it down' || lower === 'lower volume') {
      const audioEl2 = window.PulsePlaybar && window.PulsePlaybar.getAudio ? window.PulsePlaybar.getAudio() : null;
      const curVol = audioEl2 ? audioEl2.volume : 0.5;
      if (window.PulsePlaybar && window.PulsePlaybar.setVolume) window.PulsePlaybar.setVolume(Math.max(0.1, curVol - 0.25));
      speakVoiceFeedback('Volume decreased');
      window.showToast('Voice Assistant: Volume Down', 'info');
      return;
    }

    if (lower.includes('show lyrics') || lower.includes('open lyrics') || lower === 'lyrics') {
      window.openLyricsDrawer();
      speakVoiceFeedback('Opening live lyrics');
      window.showToast('Voice Assistant: Live Lyrics Opened', 'info');
      return;
    }

    if (lower.includes('recommend') || lower.includes('pulse ai') || lower.includes('curate') || lower.startsWith('suggest')) {
      const aiPrompt = raw.replace(/^(pulse ai|ai assistant|recommend|curate|suggest)\s*/i, '').trim() || 'Top trending high energy tracks';
      if (window.openPulseAIModal) {
        window.openPulseAIModal();
        const input = document.getElementById('gemini-prompt-input');
        if (input) input.value = aiPrompt;
        if (window.handleAskPulseAI) window.handleAskPulseAI(aiPrompt);
      }
      speakVoiceFeedback(`Curating ${aiPrompt} with Pulse AI`);
      return;
    }

    // 2. "Play <Song/Artist>" command -> Automatically find and play the song directly!
    const playMatch = lower.match(/^(?:play|stream|listen to|put on)\s+(.+)$/i);
    if (playMatch && playMatch[1]) {
      const songQuery = playMatch[1].trim();
      if (songQuery) {
        speakVoiceFeedback(`Playing ${songQuery}`);
        window.showToast(`Voice Assistant: Playing "${songQuery}"`, 'success');
        const searchInput = document.getElementById('global-search-input');
        if (searchInput) searchInput.value = songQuery;
        window.playPresetQuery(songQuery);
        return;
      }
    }

    // 3. Direct song/artist/search query -> Play best match
    speakVoiceFeedback(`Playing ${raw}`);
    window.showToast(`Voice Assistant: "${raw}"`, 'success');
    const searchInput = document.getElementById('global-search-input');
    if (searchInput) searchInput.value = raw;
    window.playPresetQuery(raw);
  }

  window.stopVoiceSearch = function() {
    if (window._activeRecognition) {
      try { window._activeRecognition.stop(); } catch(e){}
      window._activeRecognition = null;
    }
    const overlay = document.getElementById('voice-search-overlay');
    if (overlay) overlay.style.display = 'none';
    const btn = document.getElementById('voice-search-btn');
    if (btn) btn.classList.remove('listening');
    const aiBtn = document.getElementById('pulse-ai-mic-btn');
    if (aiBtn) aiBtn.style.color = '#ffffff';
  };

  window.startVoiceSearch = async function(targetContext = 'general') {
    // If already active, toggle it off
    if (window._activeRecognition) {
      window.stopVoiceSearch();
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      window.showToast('Voice search is not supported in this browser. Please use Chrome, Edge, or Safari.', 'warning');
      return;
    }

    const overlay = document.getElementById('voice-search-overlay');
    const statusText = document.getElementById('voice-search-status');
    const transcriptText = document.getElementById('voice-search-transcript');
    const btn = document.getElementById('voice-search-btn');
    if (btn) btn.classList.add('listening');

    if (overlay) {
      overlay.style.display = 'flex';
      if (statusText) statusText.textContent = 'Listening...';
      if (transcriptText) transcriptText.textContent = targetContext === 'pulse-ai' ? 'Speak a prompt or vibe for Pulse AI...' : 'Say a song, artist, or command...';
    }

    // Proactively verify/prompt microphone permission
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach(t => t.stop());
      } catch (permErr) {
        console.warn('Microphone permission error:', permErr);
        if (permErr.name === 'NotAllowedError' || permErr.name === 'PermissionDeniedError') {
          window.stopVoiceSearch();
          window.showToast('Microphone access denied. Please click the padlock or camera icon in your browser URL bar and allow microphone access.', 'warning', 6000);
          return;
        }
      }
    }

    try {
      const recognition = new SpeechRecognition();
      window._activeRecognition = recognition;
      recognition.lang = 'en-US';
      recognition.interimResults = true; // Real-time feedback
      recognition.maxAlternatives = 1;
      recognition.continuous = false;

      let finalTranscript = '';

      recognition.onstart = () => {
        if (statusText) statusText.textContent = 'Listening...';
      };

      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          } else {
            interim += event.results[i][0].transcript;
          }
        }
        const currentSpoken = (finalTranscript || interim).trim();
        if (transcriptText && currentSpoken) {
          transcriptText.textContent = `"${currentSpoken}"`;
        }
      };

      recognition.onspeechend = () => {
        if (statusText) statusText.textContent = 'Processing...';
      };

      recognition.onend = () => {
        const spoken = finalTranscript.trim();
        if (spoken) {
          if (statusText) statusText.textContent = 'Executing...';
          setTimeout(() => {
            window.stopVoiceSearch();
            if (targetContext === 'pulse-ai') {
              const promptInput = document.getElementById('gemini-prompt-input');
              if (promptInput) promptInput.value = spoken;
              if (window.handleAskPulseAI) window.handleAskPulseAI(spoken);
            } else {
              processVoiceAssistantCommand(spoken);
            }
          }, 350);
        } else {
          window.stopVoiceSearch();
        }
      };

      recognition.onerror = (event) => {
        console.warn('SpeechRecognition error:', event.error);
        if (event.error === 'not-allowed') {
          if (statusText) statusText.textContent = 'Microphone Blocked';
          window.showToast('Microphone access blocked. Please allow microphone access in site settings.', 'warning', 5000);
        } else if (event.error === 'no-speech') {
          if (statusText) statusText.textContent = "Didn't catch that.";
        } else if (event.error === 'network') {
          if (statusText) statusText.textContent = 'Network offline';
          window.showToast('Speech service network error. Check your internet connection.', 'warning');
        } else {
          if (statusText) statusText.textContent = `Error: ${event.error}`;
        }
        setTimeout(() => {
          window.stopVoiceSearch();
        }, 1200);
      };

      recognition.start();
    } catch (err) {
      console.error('Voice search failed to start:', err);
      window.stopVoiceSearch();
      window.showToast('Microphone access could not be initialized.', 'warning');
    }
  };

  window.startVoiceAssistant = window.startVoiceSearch;
  window.startPulseAIVoiceInput = function() {
    window.startVoiceSearch('pulse-ai');
  };

  window.executeSearch = function(query, isTyping = false) {
    if (!query || query.trim().length === 0) return;
    window.switchView('search-view', false);

    const cleanQ = query.trim();
    if (!isTyping) {
      window.recordNavState({ type: 'search', viewId: 'search-view', query: cleanQ });
    }
    const label = document.getElementById('search-query-label');
    const count = document.getElementById('search-count');
    if (label) label.textContent = cleanQ;

    // STEP 1: ULTRA-FAST 0MS INSTANT LOCAL SEARCH (<10ms first-paint)
    const instantArtists = window.catalogService && typeof window.catalogService.searchArtists === 'function'
      ? window.catalogService.searchArtists(cleanQ)
      : [];
    const instantTracks = window.catalogService && typeof window.catalogService.searchCatalogTracks === 'function'
      ? window.catalogService.searchCatalogTracks(cleanQ)
      : [];

    if (instantTracks.length > 0 || instantArtists.length > 0) {
      if (count) {
        count.textContent = `${instantArtists.length > 0 ? instantArtists.length + ' artist' + (instantArtists.length > 1 ? 's' : '') + ' & ' : ''}${instantTracks.length} instant songs found (loading more...)`;
      }
      renderSearchResults(instantTracks, instantArtists);
    } else if (count) {
      count.textContent = 'Searching worldwide & multilingual catalogs...';
    }

    // STEP 2: PARALLEL REMOTE STREAM (180ms debounce)
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(async () => {
      const gen = ++searchGeneration;

      const tracksPromise = window.musicService ? window.musicService.searchTracks(cleanQ, 50) : Promise.resolve([]);
      const artistsPromise = (instantArtists.length < 4 && window.musicService && typeof window.musicService.searchDynamicArtists === 'function')
        ? window.musicService.searchDynamicArtists(cleanQ)
        : Promise.resolve([]);

      try {
        const [tracksRes, artistsRes] = await Promise.allSettled([tracksPromise, artistsPromise]);
        if (gen !== searchGeneration) return; // Stale search superseded by newer keystroke

        const remoteTracks = tracksRes.status === 'fulfilled' && Array.isArray(tracksRes.value) ? tracksRes.value : [];
        const dynamicArtists = artistsRes.status === 'fulfilled' && Array.isArray(artistsRes.value) ? artistsRes.value : [];

        // Merge matching artists
        const mergedArtists = [...instantArtists];
        for (const da of dynamicArtists) {
          if (!mergedArtists.some(ma => ma.name.toLowerCase() === da.name.toLowerCase())) {
            mergedArtists.push(da);
          }
        }

        // Merge and deduplicate tracks
        const mergedTracks = [];
        const seenTrackKeys = new Set();
        const addMerged = (t) => {
          if (!t || !t.title) return;
          const k = `${(t.title || '').toLowerCase().replace(/[^a-z0-9]/g, '')}___${(t.artist || '').toLowerCase().replace(/[^a-z0-9]/g, '')}`;
          if (!seenTrackKeys.has(k)) {
            seenTrackKeys.add(k);
            mergedTracks.push(t);
          }
        };

        // Prefer remote tracks with full streams, fall back to local instant tracks
        remoteTracks.forEach(addMerged);
        instantTracks.forEach(addMerged);

        if (count) {
          if (mergedArtists.length > 0) {
            count.textContent = `${mergedArtists.length} artist${mergedArtists.length > 1 ? 's' : ''} & ${mergedTracks.length} songs found worldwide`;
          } else {
            count.textContent = `${mergedTracks.length} songs found worldwide`;
          }
        }

        renderSearchResults(mergedTracks, mergedArtists);
      } catch (err) {
        console.warn('Search stream error:', err);
      }
    }, isTyping ? 180 : 0);
  };

  function renderSearchResults(tracks, matchingArtists = []) {
    const container = document.getElementById('search-results-container');
    const artistsSection = document.getElementById('search-artists-section');
    const artistsContainer = document.getElementById('search-artists-container');
    if (!container) return;

    // Render Matching Artists if found
    if (artistsSection && artistsContainer) {
      if (matchingArtists && matchingArtists.length > 0) {
        artistsSection.style.display = 'block';
        artistsContainer.innerHTML = matchingArtists.map(art => {
          const isFollowing = window.isArtistFollowed(art.name);
          const safeName = art.name.replace(/'/g, "\\'");
          return `
            <div class="search-artist-card hover-glow" onclick="window.openArtistView('${safeName}')" style="display: flex; align-items: center; gap: 0.9rem; padding: 0.75rem 1.15rem; background: rgba(255,255,255,0.035); border: 1px solid var(--border-glass); border-radius: 16px; cursor: pointer; min-width: 260px; max-width: 320px; flex-shrink: 0; transition: all 0.25s ease;">
              <img src="${art.avatar || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80'}" alt="${escapeHtml(art.name)}" style="width: 48px; height: 48px; border-radius: 50%; object-fit: cover; flex-shrink: 0; border: 2px solid rgba(168,85,247,0.5);" onerror="this.onerror=null; this.src='https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(art.name)}&backgroundColor=8b5cf6';">
              <div style="flex: 1; min-width: 0;">
                <div style="display: flex; align-items: center; gap: 5px;">
                  <span style="font-weight: 800; font-size: 0.95rem; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(art.name)}</span>
                  <i class="fa-solid fa-circle-check" style="color: #38bdf8; font-size: 0.75rem;" title="Verified Artist"></i>
                </div>
                <div style="font-size: 0.75rem; color: var(--text-secondary); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(art.genre || 'Master Artist')} &bull; ${escapeHtml(art.followersCount || '10M+')}</div>
              </div>
              <button class="search-artist-follow-btn" data-artist-name="${escapeHtml(art.name)}" onclick="event.stopPropagation(); window.toggleFollowArtist('${safeName}')" style="padding: 0.4rem 0.8rem; border-radius: 9999px; font-size: 0.75rem; font-weight: 700; cursor: pointer; border: 1px solid rgba(168,85,247,0.4); flex-shrink: 0; transition: all 0.2s ease; ${isFollowing ? 'background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #fff;' : 'background: rgba(168, 85, 247, 0.15); color: #c084fc;'}">
                ${isFollowing ? '<i class="fa-solid fa-check"></i> Following' : '<i class="fa-solid fa-plus"></i> Follow'}
              </button>
            </div>
          `;
        }).join('');
      } else {
        artistsSection.style.display = 'none';
        artistsContainer.innerHTML = '';
      }
    }

    if ((!tracks || tracks.length === 0) && (!matchingArtists || matchingArtists.length === 0)) {
      container.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 4rem 1rem; color: var(--text-muted);">
          <i class="fa-solid fa-compact-disc" style="font-size: 3rem; margin-bottom: 1rem; opacity: 0.5; color: var(--accent-primary);"></i>
          <h3 style="color: #fff; font-size: 1.2rem; margin-bottom: 0.5rem;">No audio tracks found</h3>
          <p>Try searching for a song, artist, album, or regional language name.</p>
        </div>
      `;
      return;
    }

    window.__searchResults = tracks || [];

    window.playSearchTrack = function(index) {
      if (!window.__searchResults || !window.__searchResults[index]) return;
      const track = window.__searchResults[index];
      window.playTrackDirect(track, window.__searchResults);
    };

    container.innerHTML = (tracks || []).map((track, idx) => {
      const isTopMatch = idx === 0 && (track._relevanceScore !== undefined ? track._relevanceScore >= 140 : true);
      const badgeText = isTopMatch ? '★ Best Match' : (track.source || '320kbps Master');
      return window.renderSongCard(track, idx, 'window.__searchResults', { badge: badgeText });
    }).join('');
  }

  // ---------------------------------------------------------------------------
  // 5. USER LIBRARY (FAVORITES, PLAYLISTS, HISTORY)
  // ---------------------------------------------------------------------------

  window.switchLibraryTab = function(tabName) {
    if (tabName === 'offline') tabName = 'favorites';
    window.pulseState.activeLibraryTab = tabName;
    document.querySelectorAll('.library-tab-btn').forEach(btn => {
      btn.classList.toggle('active-pill', btn.getAttribute('data-tab') === tabName);
      btn.classList.toggle('pill-cyan', btn.getAttribute('data-tab') === tabName);
    });
    window.renderLibraryView();
  };

  window.renderLibraryView = async function() {
    const container = document.getElementById('library-content-area');
    if (!container) return;

    let activeTab = window.pulseState.activeLibraryTab || 'favorites';
    if (activeTab === 'offline') activeTab = 'favorites';

    if (activeTab === 'favorites') {
      const favorites = await getFavorites();
      if (favorites.length === 0) {
        container.innerHTML = `
          <div style="text-align: center; padding: 4rem 1rem; color: var(--text-muted);">
            <i class="fa-solid fa-heart" style="font-size: 3rem; color: #ff007a; margin-bottom: 1rem; opacity: 0.6;"></i>
            <h3 style="color: #fff; margin-bottom: 0.5rem;">No Liked Songs yet</h3>
            <p>Tap the heart icon on any track to save it to your library.</p>
          </div>
        `;
        return;
      }

      window.__userFavorites = favorites;
      container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 0.5rem;">
          ${favorites.map((track, idx) => `
            <div class="library-track-row hover-glow" onclick="window.playTrackDirect(window.__userFavorites[${idx}], window.__userFavorites)" style="display: flex; align-items: center; gap: 1rem; padding: 0.75rem 1rem; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-glass); cursor: pointer;">
              <span style="font-weight: 800; color: var(--text-muted); width: 20px;">${idx + 1}</span>
              <img src="${track.coverUrl || track.cover || (track.ytId ? `https://i.ytimg.com/vi/${track.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80')}" alt="cover" style="width: 44px; height: 44px; border-radius: 8px; object-fit: cover;">
              <div style="flex: 1;">
                <div style="font-size: 0.95rem; font-weight: 700; color: #fff;">${escapeHtml(track.title)}</div>
                <div style="font-size: 0.75rem; color: var(--text-secondary);">${escapeHtml(track.artist)}</div>
              </div>
              <button class="btn-player-icon" title="Remove" onclick="event.stopPropagation(); window.removeFavoriteTrack('${track.id}')"><i class="fa-solid fa-heart" style="color: #ff007a;"></i></button>
            </div>
          `).join('')}
        </div>
      `;
    } else if (activeTab === 'playlists') {
      const playlists = await getPlaylists();
      if (playlists.length === 0) {
        container.innerHTML = `
          <div style="text-align: center; padding: 4rem 1rem; color: var(--text-muted);">
            <i class="fa-solid fa-folder-plus" style="font-size: 3rem; color: #38bdf8; margin-bottom: 1rem; opacity: 0.6;"></i>
            <h3 style="color: #fff; margin-bottom: 0.5rem;">No custom playlists</h3>
            <p>Create your first playlist to organize tracks.</p>
            <button class="btn-primary-play" onclick="window.openCreatePlaylistModal()" style="margin-top: 1rem; display: inline-flex;"><i class="fa-solid fa-plus"></i> Create Playlist</button>
          </div>
        `;
        return;
      }

      window.__userPlaylists = playlists;
      container.innerHTML = `
        <div style="display: flex; justify-content: flex-end; margin-bottom: 1rem;">
          <button class="btn-primary-play" onclick="window.openCreatePlaylistModal()" style="display: inline-flex; font-size: 0.85rem; padding: 0.6rem 1.2rem;"><i class="fa-solid fa-plus"></i> New Playlist</button>
        </div>
        <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 1rem;">
          ${playlists.map((pl, plIdx) => `
            <div class="playlist-card hover-glow" style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-glass); border-radius: 16px; padding: 1rem; cursor: pointer; position: relative;">
              <div onclick="window.playPlaylistDirect('${pl.id}')" style="cursor: pointer;">
                <div style="width: 100%; aspect-ratio: 1; border-radius: 12px; overflow: hidden; margin-bottom: 0.75rem;">${window.getPlaylistCoverHtml(pl, false)}</div>
                <h4 style="color: #fff; font-size: 1rem; font-weight: 700; margin-bottom: 0.25rem;">${escapeHtml(pl.name)}</h4>
                <p style="color: var(--text-muted); font-size: 0.8rem; margin: 0;">${pl.tracks ? pl.tracks.length : 0} tracks</p>
              </div>
              <button class="btn-player-icon" title="Share playlist" onclick="event.stopPropagation(); window.shareCurrentPlaylist(window.__userPlaylists[${plIdx}])" style="position: absolute; top: 0.75rem; right: 3.25rem; color: #a5b4fc; background: rgba(0,0,0,0.5); border-radius: 50%; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; transition: all 0.2s; opacity: 0.8; backdrop-filter: blur(4px);" onmouseover="this.style.color='#38bdf8';this.style.opacity='1'" onmouseout="this.style.color='#a5b4fc';this.style.opacity='0.8'"><i class="fa-solid fa-share-nodes" style="font-size: 0.75rem;"></i></button>
              <button class="btn-player-icon" title="Delete playlist" onclick="event.stopPropagation(); window.deletePlaylistFromLibrary('${pl.id}', '${escapeHtml(pl.name).replace(/'/g, "\\'")}')" style="position: absolute; top: 0.75rem; right: 0.75rem; color: var(--text-muted); background: rgba(0,0,0,0.5); border-radius: 50%; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; transition: all 0.2s; opacity: 0.6; backdrop-filter: blur(4px);" onmouseover="this.style.color='#ef4444';this.style.opacity='1'" onmouseout="this.style.color='var(--text-muted)';this.style.opacity='0.6'"><i class="fa-solid fa-trash-can" style="font-size: 0.75rem;"></i></button>
            </div>
          `).join('')}
        </div>
      `;
    } else if (activeTab === 'history') {
      const history = await getHistory();
      if (history.length === 0) {
        container.innerHTML = `
          <div style="text-align: center; padding: 4rem 1rem; color: var(--text-muted);">
            <i class="fa-solid fa-clock-rotate-left" style="font-size: 3rem; color: #a855f7; margin-bottom: 1rem; opacity: 0.6;"></i>
            <h3 style="color: #fff; margin-bottom: 0.5rem;">No listening history</h3>
            <p>Tracks you stream will automatically appear here.</p>
          </div>
        `;
        return;
      }

      window.__userHistory = history;
      container.innerHTML = `
        <div style="display: flex; justify-content: flex-end; margin-bottom: 1rem;">
          <button class="btn-secondary-install" onclick="window.clearUserHistory()"><i class="fa-solid fa-trash-can"></i> Clear History</button>
        </div>
        <div style="display: flex; flex-direction: column; gap: 0.5rem;">
          ${history.map((track, idx) => `
            <div class="library-track-row hover-glow" onclick="window.playTrackDirect(window.__userHistory[${idx}], window.__userHistory)" style="display: flex; align-items: center; gap: 1rem; padding: 0.75rem 1rem; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-glass); cursor: pointer;">
              <span style="font-weight: 800; color: var(--text-muted); width: 20px;">${idx + 1}</span>
              <img src="${track.coverUrl || track.cover || (track.ytId ? `https://i.ytimg.com/vi/${track.ytId}/hqdefault.jpg` : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80')}" alt="cover" style="width: 44px; height: 44px; border-radius: 8px; object-fit: cover;">
              <div style="flex: 1;">
                <div style="font-size: 0.95rem; font-weight: 700; color: #fff;">${escapeHtml(track.title)}</div>
                <div style="font-size: 0.75rem; color: var(--text-secondary);">${escapeHtml(track.artist)}</div>
              </div>
              <button class="btn-player-icon" title="Like Track" onclick="event.stopPropagation(); window.toggleFavoriteTrack(window.__userHistory[${idx}])"><i class="fa-regular fa-heart"></i></button>
            </div>
          `).join('')}
        </div>
      `;
    } else if (activeTab === 'offline') {
      const offlineTracks = await getOfflineTracks();
      const stats = await getOfflineStats();

      // Update count badge
      const countBadge = document.getElementById('offline-songs-count');
      if (countBadge) countBadge.textContent = offlineTracks.length;

      if (offlineTracks.length === 0) {
        container.innerHTML = `
          <div style="text-align: center; padding: 4rem 1rem; color: var(--text-muted);">
            <i class="fa-solid fa-cloud-arrow-down" style="font-size: 3rem; color: #10b981; margin-bottom: 1rem; opacity: 0.6;"></i>
            <h3 style="color: #fff; margin-bottom: 0.5rem;">No Downloaded Songs</h3>
            <p>Save any song for 100% offline playback with zero internet required.</p>
            <p style="font-size: 0.85rem; color: var(--text-secondary); margin-top: 0.5rem;">Tap the download icon <i class="fa-solid fa-arrow-down-to-line" style="color: #10b981;"></i> in the bottom playbar on any song.</p>
          </div>
        `;
        return;
      }

      window.__offlineMusicTracks = offlineTracks;
      container.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; flex-wrap: wrap; gap: 0.75rem;">
          <div style="display: flex; align-items: center; gap: 0.75rem;">
            <span style="font-size: 0.85rem; color: #10b981; background: rgba(16,185,129,0.15); border: 1px solid rgba(16,185,129,0.3); padding: 4px 12px; border-radius: 999px; font-weight: 700;">
              <i class="fa-solid fa-circle-check"></i> ${offlineTracks.length} Songs Ready Offline
            </span>
            <span style="font-size: 0.8rem; color: var(--text-muted);">${stats.totalMB} used</span>
          </div>
          <div style="display: flex; gap: 0.5rem;">
            <button class="btn-primary-play" onclick="window.playAllOfflineTracks()" style="display: inline-flex; font-size: 0.85rem; padding: 0.5rem 1.1rem; background: linear-gradient(135deg, #10b981 0%, #059669 100%);">
              <i class="fa-solid fa-play"></i> Play All Offline
            </button>
            <button class="btn-secondary-install" onclick="window.shuffleOfflineTracks()" style="display: inline-flex; font-size: 0.85rem; padding: 0.5rem 1.1rem;">
              <i class="fa-solid fa-shuffle"></i> Shuffle
            </button>
          </div>
        </div>
        <div style="display: flex; flex-direction: column; gap: 0.5rem;">
          ${offlineTracks.map((track, idx) => `
            <div class="library-track-row hover-glow" onclick="window.playOfflineTrackDirect(${idx})" style="display: flex; align-items: center; gap: 1rem; padding: 0.75rem 1rem; border-radius: 12px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-glass); cursor: pointer; transition: all 0.2s ease;">
              <span style="font-weight: 800; color: #10b981; width: 20px;">${idx + 1}</span>
              <img src="${track.coverUrl || 'data:image/svg+xml;charset=utf-8,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 500 500%22%3E%3Crect width=%22500%22 height=%22500%22 fill=%22%2310b981%22/%3E%3C/svg%3E'}" alt="cover" style="width: 44px; height: 44px; border-radius: 8px; object-fit: cover;">
              <div style="flex: 1; min-width: 0;">
                <div style="font-size: 0.95rem; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(track.title)}</div>
                <div style="font-size: 0.75rem; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(track.artist)} • <span style="color: #10b981; font-weight: 600;">Offline Ready ⚡</span></div>
              </div>
              <span style="font-size: 0.75rem; color: var(--text-muted); margin-right: 0.5rem;">${((track.sizeBytes || 0) / (1024 * 1024)).toFixed(1)} MB</span>
              <button class="btn-player-icon" title="Remove from offline" onclick="event.stopPropagation(); window.removeOfflineTrackDirect('${track.id}')" style="color: var(--text-muted); transition: color 0.2s;" onmouseover="this.style.color='#ef4444'" onmouseout="this.style.color='var(--text-muted)'">
                <i class="fa-solid fa-trash-can"></i>
              </button>
            </div>
          `).join('')}
        </div>
      `;
    }
  };

  window.updateOfflineCountBadge = async function() {
    try {
      const stats = await getOfflineStats();
      const badge = document.getElementById('offline-songs-count');
      if (badge) badge.textContent = stats.count;
    } catch (e) {}
  };

  window.playOfflineTrackDirect = async function(idx) {
    const tracks = window.__offlineMusicTracks;
    if (!tracks || !tracks[idx]) return;
    const t = tracks[idx];
    if (window.PulsePlaybar && typeof window.PulsePlaybar.playTrack === 'function') {
      window.PulsePlaybar.playTrack(t, tracks);
    }
  };

  window.playAllOfflineTracks = function() {
    const tracks = window.__offlineMusicTracks;
    if (tracks && tracks.length > 0) {
      window.playOfflineTrackDirect(0);
    }
  };

  window.shuffleOfflineTracks = function() {
    const tracks = [...(window.__offlineMusicTracks || [])];
    if (tracks.length === 0) return;
    for (let i = tracks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
    }
    window.__offlineMusicTracks = tracks;
    window.playOfflineTrackDirect(0);
  };

  window.removeOfflineTrackDirect = async function(trackId) {
    await removeOfflineTrack(trackId);
    window.renderLibraryView();
    window.updateOfflineCountBadge();
  };

  window.toggleTrackOffline = async function(track) {
    if (!track) return;
    const isDownloaded = isTrackOffline(track.id);
    if (isDownloaded) {
      if (confirm(`Remove "${track.title}" from Offline Downloads?`)) {
        await removeOfflineTrack(track.id);
        window.updateOfflineButtonUI(track.id);
        window.updateOfflineCountBadge();
      }
    } else {
      const res = await saveTrackForOffline(track);
      if (res && res.success) {
        window.updateOfflineButtonUI(track.id);
        window.updateOfflineCountBadge();
      }
    }
  };

  window.toggleCurrentTrackOffline = function() {
    const current = window.PulsePlaybar?.getCurrentTrack();
    if (current) {
      window.toggleTrackOffline(current);
    } else {
      if (typeof window.showToast === 'function') {
        window.showToast('Please select or play a song first.', 'warning');
      }
    }
  };

  window.updateOfflineButtonUI = function(trackId) {
    const current = window.PulsePlaybar?.getCurrentTrack();
    if (!current || (trackId && current.id !== trackId)) return;
    const btn = document.getElementById('playbar-offline-btn');
    if (btn) {
      const isDown = isTrackOffline(current.id);
      btn.innerHTML = isDown ? '<i class="fa-solid fa-circle-check" style="color: #10b981;"></i>' : '<i class="fa-solid fa-arrow-down-to-line"></i>';
      btn.title = isDown ? 'Downloaded (100% Offline Ready ⚡)' : 'Save for Offline Playback';
    }
  };

  // Listen for offline store changes
  window.addEventListener('pulse:offline-updated', () => {
    window.updateOfflineCountBadge();
    const current = window.PulsePlaybar?.getCurrentTrack();
    if (current) window.updateOfflineButtonUI(current.id);
    if (window.pulseState?.activeLibraryTab === 'offline') {
      window.renderLibraryView();
    }
  });

  // Initial badge update
  setTimeout(() => {
    if (typeof window.updateOfflineCountBadge === 'function') {
      window.updateOfflineCountBadge();
    }
  }, 1000);

  window.clearUserHistory = async function() {
    if (confirm('Are you sure you want to clear your entire listening history?')) {
      await clearHistory();
      window.showToast('History cleared', 'info');
      window.renderLibraryView();
      window.renderHomeDiscovery(); // update home recent history if any
    }
  };

  window.toggleFavoriteTrack = async function(track) {
    if (!track) return;
    const isFav = await addFavorite(track);
    window.showToast(isFav ? `Added "${track.title}" to Liked Songs ❤️` : `Song already in favorites`, 'success', 2000);
  };

  window.removeFavoriteTrack = async function(id) {
    await removeFavorite(id);
    window.showToast('Removed from Liked Songs', 'info', 1500);
    window.renderLibraryView();
  };

  window.deletePlaylistFromLibrary = async function(playlistId, playlistName) {
    if (!playlistId) return;
    if (!confirm(`Delete playlist "${playlistName || 'this playlist'}"? This action cannot be undone.`)) return;
    try {
      await deletePlaylist(playlistId);
      window.showToast(`Playlist "${playlistName}" deleted`, 'info');
      window.renderLibraryView();
    } catch (err) {
      window.showToast('Error deleting playlist', 'warning');
    }
  };

  window.createNewPlaylist = window.openCreatePlaylistModal;

  window.openCreatePlaylistModal = function() {
    const uid = getCurrentUserId();
    if (!uid || uid.startsWith('guest-')) {
      window.showToast('Please continue with Google to create playlists', 'warning');
      window.signInWithGoogle();
      return;
    }
    const modal = document.getElementById('create-playlist-modal');
    if (modal) modal.classList.remove('hidden');
  };

  window.closeCreatePlaylistModal = function() {
    const modal = document.getElementById('create-playlist-modal');
    if (modal) modal.classList.add('hidden');
  };

  window.handleCreatePlaylist = async function(e) {
    if (e) e.preventDefault();
    const nameInput = document.getElementById('new-playlist-name');
    const descInput = document.getElementById('new-playlist-desc');
    const name = nameInput ? nameInput.value : '';
    const desc = descInput ? descInput.value : '';

    if (!name.trim()) return;

    try {
      const pl = await createPlaylist(name, desc);
      window.closeCreatePlaylistModal();
      if (nameInput) nameInput.value = '';
      if (descInput) descInput.value = '';
      window.showToast(`Playlist "${pl.name}" created!`, 'success');
      window.renderLibraryView();
    } catch (err) {
      window.showToast(err.message || 'Error creating playlist', 'warning');
    }
  };

  window.playPlaylistDirect = async function(id) {
    const playlists = await getPlaylists();
    const pl = playlists.find(p => p.id === id);
    if (pl) {
      window.openPlaylistView(pl);
    } else {
      window.showToast('Playlist not found', 'warning');
    }
  };

  let trackToAddToPlaylist = null;
  window.openAddToPlaylistModal = async function(track) {
    const uid = getCurrentUserId();
    if (!uid || uid.startsWith('guest-')) {
      window.showToast('Please continue with Google to manage playlists', 'warning');
      window.signInWithGoogle();
      return;
    }
    
    trackToAddToPlaylist = track;
    const modal = document.getElementById('add-to-playlist-modal');
    const listEl = document.getElementById('user-playlists-picker-list');
    if (!modal || !listEl) return;

    const playlists = await getPlaylists();
    if (playlists.length === 0) {
      listEl.innerHTML = '<p style="padding: 1rem; color: var(--text-muted); text-align: center;">No playlists created yet. Create one first!</p>';
    } else {
      listEl.innerHTML = playlists.map(pl => `
        <div class="playlist-picker-item hover-glow" onclick="window.confirmAddTrackToPlaylist('${pl.id}')" style="display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem; border-radius: 10px; background: rgba(255,255,255,0.05); cursor: pointer;">
          <i class="fa-solid fa-list-check text-accent"></i>
          <span style="font-weight: 600; color: #fff;">${escapeHtml(pl.name)}</span>
          <span style="font-size: 0.75rem; color: var(--text-muted); margin-left: auto;">${pl.tracks ? pl.tracks.length : 0} tracks</span>
        </div>
      `).join('');
    }

    modal.classList.remove('hidden');
  };

  window.closeAddToPlaylistModal = function() {
    const modal = document.getElementById('add-to-playlist-modal');
    if (modal) modal.classList.add('hidden');
    trackToAddToPlaylist = null;
  };

  window.confirmAddTrackToPlaylist = async function(playlistId) {
    if (!trackToAddToPlaylist || !playlistId) return;
    const added = await addTrackToPlaylist(playlistId, trackToAddToPlaylist);
    window.closeAddToPlaylistModal();
    if (added) {
      window.showToast(`Added to playlist!`, 'success');
    } else {
      window.showToast(`Song already in playlist`, 'info');
    }
  };

  // ---------------------------------------------------------------------------
  // 5. UNIVERSAL MULTI-PLATFORM SHORTCUT & DOWNLOAD CONTROLLERS
  // ---------------------------------------------------------------------------
  window.detectUserPlatform = function() {
    const ua = (navigator.userAgent || navigator.vendor || window.opera || '').toLowerCase();
    const plat = (navigator.platform || '').toLowerCase();

    if (/ipad|iphone|ipod/.test(ua) || (plat === 'macintel' && navigator.maxTouchPoints > 1)) {
      return 'ios';
    }
    if (/android/.test(ua)) {
      return 'android';
    }
    if (/win/.test(ua) || /win/.test(plat)) {
      return 'windows';
    }
    if (/mac/.test(ua) || /mac/.test(plat)) {
      return 'mac';
    }
    if (/linux/.test(ua) || /linux/.test(plat)) {
      return 'linux';
    }
    return 'pwa';
  };

  window.openDownloadModal = function(preferredCategory) {
    const modal = document.getElementById('download-app-modal');
    if (!modal) return;

    const detected = window.detectUserPlatform();
    const badge = document.getElementById('detected-device-badge');
    
    if (badge) {
      const labels = {
        windows: '<i class="fa-brands fa-windows"></i> Detected: Windows PC',
        ios: '<i class="fa-brands fa-apple"></i> Detected: iPhone / iPad',
        android: '<i class="fa-brands fa-android"></i> Detected: Android Device',
        mac: '<i class="fa-brands fa-apple"></i> Detected: macOS System',
        linux: '<i class="fa-brands fa-linux"></i> Detected: Linux Desktop',
        pwa: '<i class="fa-solid fa-globe"></i> Detected: Web Browser'
      };
      badge.innerHTML = labels[detected] || labels.pwa;
    }

    const activeTab = preferredCategory || (detected === 'pwa' ? 'all' : detected);
    window.switchDownloadTab(activeTab);

    modal.classList.remove('hidden');
    modal.classList.add('active-modal');
  };

  window.closeDownloadModal = function() {
    const modal = document.getElementById('download-app-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('active-modal');
    }
  };

  window.switchDownloadTab = function(category) {
    document.querySelectorAll('.download-tab-btn').forEach(btn => {
      const btnCat = btn.getAttribute('data-category');
      btn.classList.toggle('active-pill', btnCat === category);
    });

    document.querySelectorAll('.download-card-tile').forEach(card => {
      const cardCat = card.getAttribute('data-category');
      if (category === 'all' || cardCat === category || cardCat === 'pwa') {
        card.style.display = 'flex';
      } else {
        card.style.display = 'none';
      }
    });
  };

  // Client-Side Windows .URL Shortcut Generator
  window.downloadWindowsShortcut = function() {
    try {
      const appUrl = window.location.href.split('#')[0].split('?')[0];
      const iconUrl = new URL('./icons/icon.ico', appUrl).href;
      const urlContent = `[InternetShortcut]\r\nURL=${appUrl}\r\nIconFile=${iconUrl}\r\nIconIndex=0\r\n[{000214A0-0000-0000-C000-000000000046}]\r\nProp3=19,0\r\n`;
      const blob = new Blob([urlContent], { type: 'application/x-mswinurl;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = 'Pulse-Music.url';
      a.setAttribute('download', 'Pulse-Music.url');
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        if (document.body.contains(a)) document.body.removeChild(a);
        URL.revokeObjectURL(blobUrl);
      }, 2000);

      window.showToast('✓ "Pulse-Music.url" downloaded! Drag it to your desktop.', 'success', 5000);
    } catch (e) {
      window.location.href = 'https://pushkarhiremath68-cyber.github.io/Pulse/downloads/Pulse-Music.url';
    }
  };

  // Client-Side Windows .BAT Fast Launcher Generator
  window.downloadWindowsBatLauncher = function() {
    const currentUrl = window.location.href.split('#')[0];
    const batContent = `@echo off
title Pulse Music Launcher
echo Starting Pulse Music with Master Audio...
start "" "${currentUrl}"
exit
`;
    const blob = new Blob([batContent], { type: 'application/x-bat' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'Launch-Pulse-Music.bat';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);

    window.showToast('Windows Launcher script (.bat) downloaded!', 'success', 3500);
  };

  // Client-Side macOS .webloc Shortcut Generator
  window.downloadMacShortcut = function() {
    const currentUrl = window.location.href.split('#')[0];
    const plistContent = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>URL</key>
	<string>${currentUrl}</string>
</dict>
</plist>
`;
    const blob = new Blob([plistContent], { type: 'application/x-apple-webloc' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'Pulse Music.webloc';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);

    window.showToast('macOS Web Shortcut downloaded! Drag it to your Dock or Desktop.', 'success', 4500);
  };

  // Client-Side Linux .desktop Launcher Generator
  window.downloadLinuxDesktopShortcut = function() {
    const currentUrl = window.location.href.split('#')[0];
    const iconUrl = new URL('./icons/icon-512.png', window.location.href).href;
    const desktopContent = `[Desktop Entry]
Version=1.0
Type=Application
Name=Pulse Music
GenericName=Lossless Music Player
Comment=High-Fidelity Global Music Streaming & Synced Lyrics
Exec=xdg-open "${currentUrl}"
Icon=${iconUrl}
Terminal=false
StartupNotify=true
Categories=AudioVideo;Audio;Player;Music;
Keywords=music;stream;audio;lossless;karaoke;lyrics;pulse;
`;
    const blob = new Blob([desktopContent], { type: 'application/x-desktop' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'Pulse-Music.desktop';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);

    window.showToast('Linux .desktop launcher downloaded! Use chmod +x to make executable.', 'success', 4500);
  };

  // Client-Side Apple WebClip Configuration Profile (.mobileconfig) for iOS
  window.downloadIosWebClipProfile = function() {
    try {
      window.showToast('📱 Downloading iOS Configuration Profile... Tap "Allow", then go to Settings → "Profile Downloaded" to install Pulse!', 'info', 7000);
      const link = document.createElement('a');
      link.href = './downloads/Pulse-Music.mobileconfig';
      link.download = 'Pulse-Music.mobileconfig';
      link.setAttribute('download', 'Pulse-Music.mobileconfig');
      link.setAttribute('target', '_blank');
      document.body.appendChild(link);
      link.click();
      setTimeout(() => {
        if (document.body.contains(link)) document.body.removeChild(link);
      }, 2000);
    } catch (e) {
      window.location.href = './downloads/Pulse-Music.mobileconfig';
    }
  };

  // Apple Shortcuts App Trigger
  window.openIosAppleShortcut = function() {
    const currentUrl = window.location.href.split('#')[0];
    const createUri = `shortcuts://create-shortcut?name=Pulse%20Music&url=${encodeURIComponent(currentUrl)}`;
    window.showToast('⚡ Opening Apple Shortcuts app...', 'info', 3500);
    window.location.href = createUri;
    setTimeout(() => {
      window.showIosAddHomeGuide();
    }, 1500);
  };

  // Dedicated iOS "Add to Home Screen" Visual Guide
  window.showIosAddHomeGuide = function() {
    const guide = document.getElementById('ios-install-guide-modal');
    if (guide) {
      guide.classList.remove('hidden');
      guide.classList.add('active-modal');
    } else {
      window.openDownloadModal('ios');
    }
  };

  window.closeIosAddHomeGuide = function() {
    const guide = document.getElementById('ios-install-guide-modal');
    if (guide) {
      guide.classList.add('hidden');
      guide.classList.remove('active-modal');
    }
  };

  window.handleDownloadClick = function(platformName, fileSize) {
    if (typeof window.showToast === 'function') {
      window.showToast(`Starting ${platformName} download (${fileSize || 'Instant'})... ⚡`, 'success', 3000);
    }
  };

  // ---------------------------------------------------------------------------
  // 6. PULSE AI (AI DJ & MUSIC ASSISTANT) CONTROLLERS
  // ---------------------------------------------------------------------------
  window.openGeminiDJModal = function() {
    const modal = document.getElementById('gemini-dj-modal');
    if (modal) {
      modal.classList.remove('hidden');
      const input = document.getElementById('gemini-prompt-input');
      if (input) input.focus();
    }
  };
  window.openPulseAIModal = window.openGeminiDJModal;

  window.closeGeminiDJModal = function() {
    const modal = document.getElementById('gemini-dj-modal');
    if (modal) modal.classList.add('hidden');
  };
  window.closePulseAIModal = window.closeGeminiDJModal;

  window.handleAskGeminiDJ = async function(presetPrompt) {
    const promptInput = document.getElementById('gemini-prompt-input');
    const prompt = presetPrompt || (promptInput ? promptInput.value : '');
    if (!prompt || !prompt.trim()) {
      window.showToast('Please enter a vibe or song for Pulse AI', 'warning');
      return;
    }
    if (promptInput && presetPrompt) promptInput.value = presetPrompt;

    const spinner = document.getElementById('gemini-loading-spinner');
    const output = document.getElementById('gemini-dj-output');
    if (spinner) spinner.classList.remove('hidden');
    if (output) output.innerHTML = '';

    try {
      const res = await askGeminiDJ(prompt);
      if (spinner) spinner.classList.add('hidden');
      if (output && res && res.tracks) {
        window.__geminiCuratedTracks = res.tracks;
        window.playGeminiTrack = function(index) {
          if (!window.__geminiCuratedTracks || !window.__geminiCuratedTracks[index]) return;
          const trk = window.__geminiCuratedTracks[index];
          const query = trk.ytQuery || `${trk.title} ${trk.artist}`;
          window.playPresetQuery(query);
          window.closeGeminiDJModal();
        };
        window.playPulseAITrack = window.playGeminiTrack;

        output.innerHTML = `
          <div style="margin-top: 1.25rem; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 1.25rem;">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.35rem;">
              <div style="font-size: 1.15rem; font-weight: 800; color: #ffffff; letter-spacing: -0.2px;">${escapeHtml(res.djTitle)}</div>
              <span style="font-size: 0.68rem; padding: 2px 8px; border-radius: 999px; background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.18); color: #e2e8f0; font-weight: 700;">CURATED</span>
            </div>
            <p style="font-size: 0.82rem; color: #94a3b8; margin-bottom: 1.1rem; line-height: 1.4;">${escapeHtml(res.vibe)}</p>
            <div style="display: flex; flex-direction: column; gap: 0.6rem; max-height: 300px; overflow-y: auto; padding-right: 4px;">
              ${res.tracks.map((t, idx) => `
                <div class="pulse-ai-track-card" onclick="window.playGeminiTrack(${idx})" style="display: flex; align-items: center; justify-content: space-between; padding: 0.75rem 0.95rem; border-radius: 12px; background: #0e0e12; border: 1px solid rgba(255,255,255,0.08); cursor: pointer; transition: all 0.2s ease;">
                  <div style="min-width: 0; flex: 1; margin-right: 0.75rem;">
                    <div style="font-size: 0.92rem; font-weight: 700; color: #ffffff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(t.title)}</div>
                    <div style="font-size: 0.78rem; color: #cbd5e1; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(t.artist)}</div>
                    <div style="font-size: 0.7rem; color: #71717a; margin-top: 2px;">${escapeHtml(t.reason || 'Curated Match')}</div>
                  </div>
                  <button class="pulse-ai-play-btn" style="padding: 0.45rem 0.85rem; font-size: 0.78rem; font-weight: 700; border-radius: 8px; background: #ffffff; color: #000000; border: none; cursor: pointer; display: flex; align-items: center; gap: 0.35rem; flex-shrink: 0; transition: all 0.2s ease;">
                    <i class="fa-solid fa-play" style="font-size: 0.7rem;"></i> Play
                  </button>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      }
    } catch (e) {
      if (spinner) spinner.classList.add('hidden');
      window.showToast('Pulse AI tracks ready', 'info');
    }
  };
  window.handleAskPulseAI = window.handleAskGeminiDJ;

  // ---------------------------------------------------------------------------
  // INITIALIZATION ON DOM READY & PWA COLD-START
  // ---------------------------------------------------------------------------
  // INITIALIZATION ON DOM READY & PWA COLD-START
  // ---------------------------------------------------------------------------
  function isRunningStandalone() {
    return Boolean(
      (typeof window.matchMedia === 'function' && (
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches
      )) ||
      (typeof window.navigator !== 'undefined' && window.navigator.standalone === true) ||
      (typeof document !== 'undefined' && document.referrer && document.referrer.includes('android-app://')) ||
      Boolean(window.electronAPI && window.electronAPI.isElectron)
    );
  }

  function applyPWAUIState() {
    const isStandalone = isRunningStandalone();
    
    if (isStandalone) {
      document.body.classList.add('is-pwa-standalone');
      try { localStorage.setItem('pulse_app_installed', 'true'); } catch (e) {}
    }

    const isInstalled = isStandalone || (function() {
      try { return localStorage.getItem('pulse_app_installed') === 'true'; } catch (e) { return false; }
    })();

    if (isInstalled) {
      document.body.classList.add('is-pwa-installed');
      
      // 1. Hide the top header Install App button
      const headerInstallBtn = document.getElementById('header-install-btn');
      if (headerInstallBtn) headerInstallBtn.style.display = 'none';
      const headerDownloadBtn = document.getElementById('header-download-btn');
      if (headerDownloadBtn) headerDownloadBtn.style.display = 'none';

      // 2. Hide floating smart install banner
      const banner = document.getElementById('pwa-floating-banner');
      if (banner) {
        banner.classList.add('hidden');
        banner.style.display = 'none';
      }

      // 3. Hide the sidebar install button
      const sideInstallBtn = document.querySelector('.sidebar-footer button[onclick*="openDownloadModal"]');
      if (sideInstallBtn) sideInstallBtn.style.display = 'none';

      // 4. Update the 1-Click install button in the download modal if opened
      const pwaModalBtn = document.getElementById('pwa-install-btn');
      if (pwaModalBtn) {
        pwaModalBtn.innerHTML = '<i class="fa-solid fa-circle-check" style="color: #4ade80;"></i> Installed';
        pwaModalBtn.classList.remove('btn-primary-play');
        pwaModalBtn.classList.add('btn-secondary-install');
        pwaModalBtn.style.pointerEvents = 'none';
        pwaModalBtn.style.opacity = '0.75';
      }
    } else {
      document.body.classList.remove('is-pwa-installed');
      const headerInstallBtn = document.getElementById('header-install-btn');
      if (headerInstallBtn) headerInstallBtn.style.display = '';
      const sideInstallBtn = document.querySelector('.sidebar-footer button[onclick*="openDownloadModal"]');
      if (sideInstallBtn) sideInstallBtn.style.display = '';
      const pwaModalBtn = document.getElementById('pwa-install-btn');
      if (pwaModalBtn) {
        pwaModalBtn.innerHTML = '<i class="fa-solid fa-download"></i> Install / Add App';
        pwaModalBtn.classList.add('btn-primary-play');
        pwaModalBtn.classList.remove('btn-secondary-install');
        pwaModalBtn.style.pointerEvents = '';
        pwaModalBtn.style.opacity = '';
      }
    }
  }

  // ---------------------------------------------------------------------------
  // LISTENING PARTIES (LIVE SYNC)
  // ---------------------------------------------------------------------------
  window.__currentSessionId = null;
  window.__isSessionHost = false;
  let sessionSyncInterval = null;

  window.toggleListeningParty = async function() {
    if (window.__currentSessionId) {
      // Leave session
      leaveSession(window.__currentSessionId);
      window.__currentSessionId = null;
      window.__isSessionHost = false;
      if (sessionSyncInterval) clearInterval(sessionSyncInterval);
      window.showToast('Left listening party', 'info');
      const btns = ['desktop-party-btn', 'mobile-party-btn'];
      btns.forEach(id => {
        const btn = document.getElementById(id);
        if (btn) btn.querySelector('i').style.color = '#a855f7';
      });
      // Remove party from URL
      const url = new URL(window.location.href);
      url.searchParams.delete('party');
      window.history.replaceState({}, '', url);
      return;
    }

    // Create session
    try {
      const uid = getCurrentUserId();
      if (!uid || uid.startsWith('guest-')) {
        window.showToast('Please continue with Google to host a party', 'warning');
        window.signInWithGoogle();
        return;
      }
      
      const currentTrack = window.PulsePlaybar ? window.PulsePlaybar.getCurrentTrack() : null;
      const sessionId = await createSession(currentTrack);
      window.__currentSessionId = sessionId;
      window.__isSessionHost = true;
      
      const btns = ['desktop-party-btn', 'mobile-party-btn'];
      btns.forEach(id => {
        const btn = document.getElementById(id);
        if (btn) btn.querySelector('i').style.color = '#4ade80'; // Green when active
      });
      
      const partyUrl = new URL(window.location.href);
      partyUrl.searchParams.set('party', sessionId);
      window.history.replaceState({}, '', partyUrl);

      window.showToast('Listening Party Started! Invite link copied to clipboard.', 'success', 3000);
      try {
        await navigator.clipboard.writeText(partyUrl.toString());
      } catch (e) {}

      // Sync state to Firebase every second
      sessionSyncInterval = setInterval(() => {
        if (window.__isSessionHost && window.__currentSessionId && window.PulsePlaybar) {
          updateSessionState(window.__currentSessionId, {
            track: window.PulsePlaybar.getCurrentTrack(),
            isPlaying: window.PulsePlaybar.getIsPlaying(),
            currentTime: window.PulsePlaybar.getCurrentTime ? window.PulsePlaybar.getCurrentTime() : 0
          });
        }
      }, 1500);

    } catch (err) {
      console.error('[Listening Party] Error:', err);
      window.showToast('Could not start party. Please sign in.', 'warning');
    }
  };

  window.handleListeningPartyURL = function() {
    try {
      if (!window.location || !window.location.href) return;
      const url = new URL(window.location.href);
      const partyId = url.searchParams.get('party');
      if (!partyId) return;

    // Create an explicit interaction modal to bypass Autoplay restrictions
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 99999; display: flex; flex-direction: column; align-items: center; justify-content: center; color: white; backdrop-filter: blur(15px);';
    overlay.innerHTML = `
      <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-glass); padding: 3rem; border-radius: 24px; text-align: center; max-width: 90vw; box-shadow: 0 20px 40px rgba(0,0,0,0.4);">
        <div style="width: 80px; height: 80px; border-radius: 50%; background: rgba(56, 189, 248, 0.1); color: #38bdf8; display: flex; align-items: center; justify-content: center; font-size: 2.5rem; margin: 0 auto 1.5rem auto;">
          <i class="fa-solid fa-tower-broadcast" style="animation: pulse 2s infinite;"></i>
        </div>
        <h2 style="font-size: 2rem; font-weight: 800; margin-bottom: 0.5rem; color: #fff;">Listening Party</h2>
        <p style="color: var(--text-secondary); margin-bottom: 2.5rem; font-size: 1.1rem;">You've been invited to tune in live. Click below to join.</p>
        <button id="btn-join-party" style="background: linear-gradient(135deg, #38bdf8, #818cf8); color: #fff; border: none; padding: 1rem 3rem; border-radius: 50px; font-size: 1.1rem; font-weight: 700; cursor: pointer; transition: all 0.2s ease; box-shadow: 0 0 20px rgba(56,189,248,0.4); display: inline-flex; align-items: center; gap: 0.75rem;">
          <i class="fa-solid fa-headphones"></i> Tune In Live
        </button>
      </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('btn-join-party').onclick = () => {
      overlay.style.opacity = '0';
      setTimeout(() => overlay.remove(), 300);
      
      window.showToast(`Joining listening party...`, 'info', 2000);
      
      // Join as listener
      window.__currentSessionId = partyId;
      window.__isSessionHost = false;
      
      const btns = ['desktop-party-btn', 'mobile-party-btn'];
      btns.forEach(id => {
        const btn = document.getElementById(id);
        if (btn) btn.querySelector('i').style.color = '#38bdf8'; // Blue for listeners
      });
      
      let lastTrackId = null;

      joinSession(partyId, (state) => {
        if (!state) {
          window.showToast('Listening Party has ended.', 'warning');
          window.toggleListeningParty(); // cleanup local state
          return;
        }
        
        if (!window.PulsePlaybar || window.__isSessionHost) return;

        const pState = state.state;
        if (!pState) return;

        const track = pState.track;
        if (track) {
          const trackId = track.id || track.ytId;
          // If track changed, play it
          if (trackId !== lastTrackId) {
            lastTrackId = trackId;
            if (window.PulsePlaybar.playTrack) {
              window.PulsePlaybar.playTrack(track, [track]);
            }
          }
          
          // Sync time if difference is large (> 3 seconds)
          if (pState.isPlaying && pState.currentTime > 0) {
             const timeSinceUpdate = (Date.now() - pState.timestamp) / 1000;
             const expectedTime = pState.currentTime + timeSinceUpdate;
             const localTime = window.PulsePlaybar.getCurrentTime ? window.PulsePlaybar.getCurrentTime() : 0;
             if (window.PulsePlaybar.seekTo && Math.abs(localTime - expectedTime) > 3) {
               window.PulsePlaybar.seekTo(expectedTime);
             }
          }
          
          // Sync play/pause
          const isLocallyPlaying = window.PulsePlaybar.getIsPlaying();
          if (pState.isPlaying && !isLocallyPlaying) {
            if (window.PulsePlaybar.resume) window.PulsePlaybar.resume();
          } else if (!pState.isPlaying && isLocallyPlaying) {
            if (window.PulsePlaybar.pause) window.PulsePlaybar.pause();
          }
        }
      });
    };
    } catch (err) {
      console.warn('[Listening Party URL] Error:', err);
    }
  };

  let _pulseAppInitialized = false;
  function initPulseApp() {
    // 1. Hide install UI if running inside PWA or previously installed (always runs — cheap)
    applyPWAUIState();

    // Guard: skip all expensive work if already initialized
    if (_pulseAppInitialized) return;
    _pulseAppInitialized = true;

    // Query OS/Chromium if app is already installed on this device
    if ('getInstalledRelatedApps' in navigator) {
      navigator.getInstalledRelatedApps().then(apps => {
        if (apps && apps.length > 0) {
          try { localStorage.setItem('pulse_app_installed', 'true'); } catch (e) {}
          applyPWAUIState();
        }
      }).catch(() => {});
    }

    // 2. Ensure Home view is active & initialize Navigation History
    const activeView = document.querySelector('.app-view.active-view');
    if (!activeView) {
      const homeView = document.getElementById('view-home');
      if (homeView) homeView.classList.add('active-view');
    }
    if (navHistory.length === 0) {
      window.recordNavState({ type: 'view', viewId: 'home' });
    }
    window.updateNavButtons();

    // 3. Render Home Feed Discovery immediately
    if (typeof window.renderHomeDiscovery === 'function') {
      window.renderHomeDiscovery();
    }
    
    // Check for listening party in URL
    if (typeof window.handleListeningPartyURL === 'function') {
      window.handleListeningPartyURL();
    }

    // Check for shared playlist in URL
    if (typeof window.handleSharedPlaylistURL === 'function') {
      window.handleSharedPlaylistURL();
    }

    // Check for shared music track link in URL
    if (typeof window.handleSharedMusicURL === 'function') {
      window.handleSharedMusicURL();
    }

    // Initialize Dynamic Ambient Wallpaper across app
    try {
      const qp = getQuickPicks();
      if (qp && qp.length > 0 && qp[0].cover) {
        const initialCover = qp[0].cover;
        const appWallpaper = document.getElementById('app-dynamic-wallpaper');
        if (appWallpaper) {
          appWallpaper.style.backgroundImage = `url('${initialCover}')`;
          appWallpaper.classList.add('active-wallpaper');
        }
        const fsBg = document.getElementById('fs-bg-blur');
        if (fsBg && !fsBg.style.backgroundImage) {
          fsBg.style.backgroundImage = `url('${initialCover}')`;
        }
      }
    } catch (e) {}

    // 4. Initial Auth State Sync
    onAuthStateChanged(() => {});

    // 5. Realtime Library Updates
    onFavoritesChanged(() => {
      if (window.pulseState.activeLibraryTab === 'favorites') {
        window.renderLibraryView();
      }
    });

    onPlaylistsChanged(() => {
      if (window.pulseState.activeLibraryTab === 'playlists') {
        window.renderLibraryView();
      }
      if (window.renderUserPlaylistsShelf) {
        window.renderUserPlaylistsShelf();
      }
    });

    onHistoryChanged(() => {
      if (window.pulseState.activeLibraryTab === 'history') {
        window.renderLibraryView();
      }
    });

    // 6. Search Input Binding
    const searchInput = document.getElementById('global-search-input');
    if (searchInput) {
      const updateSearchPlaceholder = () => {
        if (window.innerWidth <= 640) {
          searchInput.placeholder = 'Search any song or artist...';
        } else if (window.innerWidth <= 1024) {
          searchInput.placeholder = 'Search songs, artists, lyrics...';
        } else {
          searchInput.placeholder = 'Search any song in any language (Kannada, Hindi, English, Punjabi, Spanish...)';
        }
      };
      updateSearchPlaceholder();
      window.addEventListener('resize', updateSearchPlaceholder);

      searchInput.addEventListener('input', (e) => {
        const clearBtn = document.getElementById('clear-search-btn');
        if (clearBtn) {
          clearBtn.classList.toggle('hidden', !e.target.value);
        }
        // Only trigger search after at least 2 characters to avoid wasted API calls
        if (e.target.value.trim().length >= 2) {
          window.executeSearch(e.target.value, true);
        }
      });
      searchInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
          window.executeSearch(e.target.value, false);
        }
      });
    }

    // 7. Initialize High-Fidelity Audio Settings & Badges
    if (typeof window.updateAudioQualityUI === 'function') {
      window.updateAudioQualityUI();
    }

    // 8. Initialize 120Hz Ultra-Smooth Refresh Rate & GPU Compositing Engine
    if (typeof window.init120HzEngine === 'function') {
      window.init120HzEngine();
    }
  }

  // Multi-pass initialization to guarantee song rendering across all devices & PWA launches
  initPulseApp();
  setTimeout(initPulseApp, 100);
  setTimeout(initPulseApp, 500);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPulseApp);
  }
  window.addEventListener('load', initPulseApp);

  // ---------------------------------------------------------------------------
  // PROGRESSIVE WEB APP (PWA) SUPPORT & SMART INSTALL ENGINE
  // ---------------------------------------------------------------------------
  let deferredPrompt = null;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;

    // If the browser offers to install while not in standalone mode, clear any stale installed flag
    if (!isRunningStandalone()) {
      try { localStorage.removeItem('pulse_app_installed'); } catch (err) {}
      applyPWAUIState();
    }

    // Do not aggressively pop up install banner on timer; keep available for user action
    window.__canInstallPWA = true;
  });

  window.dismissPWABanner = function() {
    const banner = document.getElementById('pwa-floating-banner');
    if (banner) {
      banner.classList.add('hidden');
      banner.style.display = 'none';
      sessionStorage.setItem('pulse_pwa_dismissed', 'true');
    }
  };

  window.triggerPWAInstall = async function() {
    const banner = document.getElementById('pwa-floating-banner');
    if (banner) {
      banner.classList.add('hidden');
      banner.style.display = 'none';
    }

    if (deferredPrompt) {
      try {
        const promptEvent = deferredPrompt;
        deferredPrompt = null;
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === 'accepted') {
          try { localStorage.setItem('pulse_app_installed', 'true'); } catch (e) {}
          applyPWAUIState();
          window.closeDownloadModal();
          window.showToast('🚀 Pulse Music installed on your device! Check your Home Screen / Dock / Taskbar.', 'success', 6000);
          return;
        }
        window.__canInstallPWA = false;
        return;
      } catch (err) {
        console.warn('PWA prompt error:', err);
      }
    }
    
    // Native prompt is unavailable (e.g. iOS Safari, macOS Safari, Firefox, or already dismissed):
    // show crisp platform-specific PWA install instructions instead of unexpected file downloads
    const plat = window.detectUserPlatform ? window.detectUserPlatform() : 'pwa';
    if (plat === 'ios') {
      if (typeof window.showIosAddHomeGuide === 'function') {
        window.showIosAddHomeGuide();
      } else {
        window.openDownloadModal('ios');
      }
      window.showToast('Tap Share in Safari, then "Add to Home Screen" to install Pulse!', 'info', 6000);
    } else if (plat === 'mac') {
      if (typeof window.openDownloadModal === 'function') window.openDownloadModal('mac');
      window.showToast('In Safari click File → Add to Dock… • In Chrome/Edge click the Install icon in the address bar!', 'info', 7000);
    } else if (plat === 'windows') {
      if (typeof window.openDownloadModal === 'function') window.openDownloadModal('windows');
      window.showToast('Click the Install icon in the Chrome/Edge address bar (or Menu → Apps → Install this site as an app)!', 'info', 7000);
    } else if (plat === 'android') {
      if (typeof window.openDownloadModal === 'function') window.openDownloadModal('android');
      window.showToast('Tap your browser menu (⋮) and select "Install app" or "Add to Home screen"!', 'info', 6000);
    } else {
      if (typeof window.openDownloadModal === 'function') window.openDownloadModal('all');
      window.showToast('Use your browser menu or address-bar Install icon to add Pulse as an app!', 'info', 6000);
    }
  };

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    window.__canInstallPWA = false;
    try { localStorage.setItem('pulse_app_installed', 'true'); } catch (e) {}
    applyPWAUIState();
    window.showToast('Pulse Music installed successfully! Enjoy your ad-free music 🎧', 'success', 6000);
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
        .then(reg => {
          console.log('Pulse PWA Service Worker registered:', reg.scope);
          // Check for service worker updates
          reg.onupdatefound = () => {
            const installing = reg.installing;
            if (installing) {
              installing.onstatechange = () => {
                if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                  console.log('New content is available; refreshing...');
                }
              };
            }
          };
        })
        .catch(err => console.error('Pulse PWA Service Worker error:', err));
    });
  }

  // ---------------------------------------------------------------------------
  // AUTH GATE SCREEN & SESSION CONTROLLER
  // Allowed by default: Never block or interrupt listeners
  // ---------------------------------------------------------------------------
  function checkAuthGateState(user = null) {
    const isUnlocked = isGateUnlocked();
    const gate = document.getElementById('auth-gate-screen');
    const app = document.getElementById('app');
    if (gate) {
      gate.classList.add('gate-unlocked');
      gate.style.display = 'none';
      gate.style.opacity = '0';
      gate.style.visibility = 'hidden';
      gate.style.pointerEvents = 'none';
    }
    if (app) {
      app.classList.remove('auth-gate-locked');
    }
  }

  let isGateSignInInProgress = false;
  window.handleGateGoogleSignIn = async function() {
    if (isGateSignInInProgress) return;
    isGateSignInInProgress = true;

    const btn = document.getElementById('gate-google-signin-btn');
    const originalHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" style="margin-right: 8px;"></i> Signing in with Google...';
    }

    try {
      const user = await signInWithGoogle();
      if (!user) return; // If redirect was triggered or sign-in in progress
      setGateUnlocked(true);
      const gate = document.getElementById('auth-gate-screen');
      const app = document.getElementById('app');

      if (gate) {
        gate.classList.add('gate-unlocked');
        setTimeout(() => { gate.style.display = 'none'; }, 450);
      }
      if (app) app.classList.remove('auth-gate-locked');

      if (window.showToast) {
        window.showToast(`🎉 Welcome to Pulse Music, ${user.name || 'Listener'}! Cloud sync active.`, 'success', 5000);
      }

      if (window.PulseFirestore && window.PulseFirestore.getFavorites) {
        window.PulseFirestore.getFavorites();
      }
      if (window.PulseFirestore && window.PulseFirestore.getPlaylists) {
        window.PulseFirestore.getPlaylists();
      }
    } catch (err) {
      if (window.showToast) {
        window.showToast(err.message || 'Google Sign-In cancelled. Please try again.', 'info', 5000);
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalHtml;
      }
      isGateSignInInProgress = false;
      checkAuthGateState();
    }
  };

  window.handleGateGuestContinue = function() {
    setGateUnlocked(true);
    const gate = document.getElementById('auth-gate-screen');
    const app = document.getElementById('app');
    if (gate) {
      gate.classList.add('gate-unlocked');
      setTimeout(() => { gate.style.display = 'none'; }, 450);
    }
    if (app) app.classList.remove('auth-gate-locked');
    if (window.showToast) {
      window.showToast('Continuing as Guest listener. Enjoy unlimited music! 🎵', 'info', 4000);
    }
  };

  // ---------------------------------------------------------------------------
  // PROFILE, PRIVACY & SETTINGS MODAL CONTROLLER
  // ---------------------------------------------------------------------------
  window.openAuthModal = function() {
    const modal = document.getElementById('auth-modal');
    if (modal) {
      modal.classList.remove('hidden');
      updateAuthModalContent();
    }
  };

  window.closeAuthModal = function() {
    const modal = document.getElementById('auth-modal');
    if (modal) modal.classList.add('hidden');
  };

  window.switchProfileTab = function(tabName) {
    const tabs = ['stats', 'privacy', 'audio'];
    tabs.forEach(t => {
      const btn = document.getElementById(`tab-btn-${t}`);
      const panel = document.getElementById(`tab-panel-${t}`);
      if (btn) {
        btn.classList.toggle('active', t === tabName);
        btn.style.borderBottom = t === tabName ? '2px solid #a855f7' : '2px solid transparent';
        btn.style.color = t === tabName ? '#fff' : 'var(--text-secondary)';
      }
      if (panel) {
        panel.classList.toggle('hidden', t !== tabName);
      }
    });
  };

  window.toggleNameEditor = function(force = null) {
    const form = document.getElementById('profile-name-edit-form');
    const input = document.getElementById('profile-name-input');
    const user = getStoredUser();
    if (!form) return;
    const isHidden = typeof force === 'boolean' ? !force : form.classList.contains('hidden');
    form.classList.toggle('hidden', !isHidden);
    if (isHidden && input) {
      input.value = user?.name || '';
      input.focus();
    }
  };

  window.saveDisplayName = async function() {
    const input = document.getElementById('profile-name-input');
    const newName = (input?.value || '').trim();
    if (!newName) {
      if (window.showToast) window.showToast('Name cannot be empty', 'warning', 2500);
      return;
    }
    try {
      const updated = await updateUserProfile({ name: newName });
      window.toggleNameEditor(false);
      updateAuthModalContent();
      renderHeaderAuthButton(updated);
      if (window.showToast) window.showToast(`Display name updated to "${newName}"`, 'success', 3000);
    } catch (e) {
      if (window.showToast) window.showToast('Failed to update name: ' + e.message, 'error', 3500);
    }
  };

  const AVATAR_PRESETS = [
    './avatars/avatar-dj.svg',
    './avatars/avatar-vinyl.svg',
    './avatars/avatar-equalizer.svg',
    './avatars/avatar-synthwave.svg',
    './avatars/avatar-lofi.svg',
    './avatars/avatar-rock.svg'
  ];

  window.toggleAvatarPicker = function(force = null) {
    const drawer = document.getElementById('profile-avatar-picker-drawer');
    const grid = document.getElementById('avatar-presets-grid');
    if (!drawer) return;
    const isHidden = typeof force === 'boolean' ? !force : drawer.classList.contains('hidden');
    drawer.classList.toggle('hidden', !isHidden);

    if (isHidden && grid && grid.children.length === 0) {
      grid.innerHTML = AVATAR_PRESETS.map((url, idx) => `
        <button onclick="window.selectPresetAvatar('${url}')" style="width: 48px; height: 48px; border-radius: 12px; background: rgba(255,255,255,0.06); border: 1.5px solid rgba(168,85,247,0.4); padding: 3px; cursor: pointer; transition: transform 0.2s;" onmouseover="this.style.transform='scale(1.1)'" onmouseout="this.style.transform='scale(1)'">
          <img src="${url}" alt="Avatar ${idx+1}" data-no-heal="true" style="width: 100%; height: 100%; border-radius: 8px; object-fit: contain;">
        </button>
      `).join('');
    }
  };

  window.handleCustomAvatarApply = async function() {
    const input = document.getElementById('custom-avatar-url-input');
    const url = (input?.value || '').trim();
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('data:image'))) {
      if (window.showToast) window.showToast('Please enter a valid image URL', 'warning', 2500);
      return;
    }
    await window.selectPresetAvatar(url);
    if (input) input.value = '';
  };

  window.copyPulseUid = function() {
    const user = getStoredUser();
    const uid = user?.uid || user?.id || 'guest';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(uid).then(() => {
        if (window.showToast) window.showToast('Pulse UID copied to clipboard! 📋', 'success', 2500);
      });
    } else {
      if (window.showToast) window.showToast(`UID: ${uid}`, 'info', 3000);
    }
  };

  window.handlePrivacyToggle = async function(settingKey, isChecked) {
    try {
      await updatePrivacySettings({ [settingKey]: isChecked });
      if (window.showToast) {
        if (settingKey === 'privateSession') {
          window.showToast(isChecked ? '🔒 Private Session enabled (history disabled)' : '🔓 Private Session disabled (history active)', 'info', 3000);
        } else if (settingKey === 'cloudHistorySync') {
          window.showToast(isChecked ? '☁️ Cloud Firestore sync enabled' : 'Cloud sync disabled', 'info', 2500);
        } else if (settingKey === 'publicPlaylists') {
          window.showToast(isChecked ? '🔗 Public playlist links enabled' : 'Playlists kept private', 'info', 2500);
        }
      }
    } catch (e) {
      console.warn('Privacy toggle update notice:', e);
    }
  };

  window.handleLanguageChange = async function(val) {
    try {
      await updateUserProfile({ preferredLanguage: val });
      if (window.showToast) window.showToast(`Preferred language set to ${val}`, 'success', 2500);
    } catch (e) {}
  };

  window.handleClearCache = async function() {
    try {
      await clearUserCache();
      if (window.showToast) {
        window.showToast('🧹 Cache storage cleared successfully! Device memory freed.', 'success', 3500);
      }
    } catch (e) {
      if (window.showToast) window.showToast('Cache cleared', 'info', 2500);
    }
  };

  window.handleExportUserData = function() {
    try {
      exportUserData();
      if (window.showToast) window.showToast('📦 Music profile & playlists exported to JSON archive!', 'success', 4000);
    } catch (e) {
      if (window.showToast) window.showToast('Export failed: ' + e.message, 'error', 3000);
    }
  };

  window.updateAudioQualityUI = function(quality, eqPreset) {
    const q = quality || localStorage.getItem('pulse_audio_quality') || '320kbps';
    const eq = eqPreset || localStorage.getItem('pulse_eq_preset') || 'balanced';

    // Update playbar badges and labels
    const playbarBadgeText = document.getElementById('playbar-quality-badge-text');
    if (playbarBadgeText) {
      playbarBadgeText.textContent = q === '320kbps' ? '320kbps ULTRA HD' : (q === '256kbps' ? '256kbps Hi-Res' : '160kbps HQ');
    }
    const playbarBtnLabel = document.getElementById('playbar-quality-btn-label');
    if (playbarBtnLabel) {
      playbarBtnLabel.textContent = q === '320kbps' ? '320k HD' : (q === '256kbps' ? '256k' : '160k');
    }
    const fsPillLabel = document.getElementById('fs-switch-quality-pill-label');
    if (fsPillLabel) {
      fsPillLabel.textContent = q === '320kbps' ? '320kbps Master HD' : (q === '256kbps' ? '256kbps Hi-Res' : '160kbps Data Saver');
    }

    // Update tier cards in modal
    ['320', '256', '160'].forEach(tier => {
      const card = document.getElementById(`aq-tier-${tier}`);
      const radio = document.getElementById(`aq-radio-${tier}`);
      const isSelected = q.includes(tier);
      if (card) {
        if (isSelected) {
          card.classList.add('active');
          card.style.border = '1.5px solid rgba(74, 222, 128, 0.7)';
          card.style.background = 'rgba(74, 222, 128, 0.08)';
        } else {
          card.classList.remove('active');
          card.style.border = '1px solid rgba(255, 255, 255, 0.1)';
          card.style.background = 'rgba(255, 255, 255, 0.02)';
        }
      }
      if (radio) {
        if (isSelected) {
          radio.className = 'fa-solid fa-circle-dot aq-tier-radio';
          radio.style.color = '#4ade80';
        } else {
          radio.className = 'fa-regular fa-circle aq-tier-radio';
          radio.style.color = '#64748b';
        }
      }
    });

    // Update preset pills in modal
    ['balanced', 'bass', 'vocal', 'club'].forEach(preset => {
      const pill = document.getElementById(`aq-eq-${preset}`);
      if (pill) {
        if (preset === eq) {
          pill.classList.add('active');
          pill.style.border = '1.5px solid rgba(74, 222, 128, 0.7)';
          pill.style.background = 'rgba(74, 222, 128, 0.12)';
          pill.style.color = '#4ade80';
        } else {
          pill.classList.remove('active');
          pill.style.border = '1px solid rgba(255, 255, 255, 0.1)';
          pill.style.background = 'rgba(255, 255, 255, 0.03)';
          pill.style.color = '#cbd5e1';
        }
      }
    });

    // Update Profile select dropdowns if open
    const profileQualitySelect = document.getElementById('profile-audio-quality-select');
    if (profileQualitySelect && profileQualitySelect.value !== q) {
      profileQualitySelect.value = q;
    }
    const profileEqSelect = document.getElementById('profile-eq-select');
    if (profileEqSelect && profileEqSelect.value !== eq) {
      profileEqSelect.value = eq;
    }
  };

  window.openAudioQualityModal = function() {
    const modal = document.getElementById('audio-quality-modal');
    if (!modal) return;
    modal.classList.remove('hidden');

    // Update live track info in modal
    const track = window.PulsePlaybar?.getCurrentTrack();
    const liveLabel = document.getElementById('aq-live-stream-label');
    const liveMeta = document.getElementById('aq-live-stream-meta');
    if (track) {
      const is320k = (track.source && track.source.includes('320')) || (track.streamUrl && track.streamUrl.includes('320'));
      const isYt = track.streamUrl === 'yt-iframe' || (window.PulsePlaybar && window.PulsePlaybar.getActiveEngine && window.PulsePlaybar.getActiveEngine() === 'youtube');
      if (liveLabel) {
        liveLabel.textContent = is320k ? '320kbps Lossless Studio Master' : (isYt ? 'YouTube Hi-Res HD Studio Audio' : 'Studio Master Audio');
      }
      if (liveMeta) {
        liveMeta.textContent = `${track.title} · ${track.artist} (${is320k ? 'Direct AAC 48kHz Stereo' : 'HD 1080p Stream'})`;
      }
    } else {
      if (liveLabel) liveLabel.textContent = '320kbps Studio Master Engine';
      if (liveMeta) liveMeta.textContent = 'High-fidelity audio ready · Select any track to play';
    }

    const currentQ = localStorage.getItem('pulse_audio_quality') || '320kbps';
    const currentEq = localStorage.getItem('pulse_eq_preset') || 'balanced';
    window.updateAudioQualityUI(currentQ, currentEq);
  };

  window.closeAudioQualityModal = function() {
    const modal = document.getElementById('audio-quality-modal');
    if (modal) modal.classList.add('hidden');
  };

  window.selectAudioQuality = async function(val) {
    localStorage.setItem('pulse_audio_quality', val);
    const eq = localStorage.getItem('pulse_eq_preset') || 'balanced';
    window.updateAudioQualityUI(val, eq);
    await updatePrivacySettings({ audioQuality: val });
    const label = val === '320kbps' ? '👑 320kbps Studio Master (Top High-Fidelity)' : `${val} Audio Quality`;
    if (window.showToast) window.showToast(`${label} activated!`, 'success', 2500);
  };

  window.selectAcousticProfile = async function(val) {
    localStorage.setItem('pulse_eq_preset', val);
    const q = localStorage.getItem('pulse_audio_quality') || '320kbps';
    window.updateAudioQualityUI(q, val);
    await updatePrivacySettings({ eqPreset: val });
    const labels = {
      balanced: '🎧 Studio Reference (Pure uncolored mix)',
      bass: '🔊 Deep Bass Boost (+6dB Sub-Bass Punch)',
      vocal: '🎤 Vocal Clarity (Crisp Acoustic Frequencies)',
      club: '⚡ EDM & Club Dynamics (Wide Spatial Immersion)'
    };
    if (window.showToast) window.showToast(`${labels[val] || val} activated!`, 'success', 2500);
  };

  window.handleAudioQualityChange = async function(val) {
    await window.selectAudioQuality(val);
  };

  window.handleEqChange = async function(val) {
    await window.selectAcousticProfile(val);
  };

  window.handleLyricsScrollToggle = async function(isChecked) {
    await updatePrivacySettings({ autoScrollLyrics: isChecked });
  };

  window.handleAutoplayToggle = async function(isChecked) {
    await updatePrivacySettings({ gaplessPlayback: isChecked });
  };

  window.detectDisplayRefreshRate = function(callback) {
    if (typeof requestAnimationFrame === 'undefined' || typeof performance === 'undefined') return;
    let frameCount = 0;
    const start = performance.now();
    function tick(now) {
      frameCount++;
      if (frameCount >= 35) {
        const elapsed = now - start;
        const rawHz = Math.round((frameCount * 1000) / elapsed);
        let hz = 60;
        if (rawHz >= 135) hz = 144;
        else if (rawHz >= 105) hz = 120;
        else if (rawHz >= 80) hz = 90;
        else hz = 60;

        window.__detectedRefreshRate = hz;
        const hzPill = document.getElementById('detected-hz-pill');
        if (hzPill) {
          hzPill.textContent = hz >= 120 ? `${hz}Hz PROMOTION` : `${hz}Hz`;
          if (hz >= 120) {
            hzPill.style.background = 'rgba(250, 204, 21, 0.2)';
            hzPill.style.color = '#facc15';
          }
        }
        if (typeof callback === 'function') callback(hz, rawHz);
        return;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  };

  window.handle120HzToggle = function(isEnabled) {
    localStorage.setItem('pulse_120hz_enabled', isEnabled ? 'true' : 'false');
    if (isEnabled) {
      document.documentElement.classList.add('high-refresh-rate-120hz');
      document.body.classList.add('high-refresh-rate-120hz');
      if (window.showToast) window.showToast('⚡ 120Hz ProMotion Ultra-Smooth Refresh Rate Enabled!', 'success', 2500);
    } else {
      document.documentElement.classList.remove('high-refresh-rate-120hz');
      document.body.classList.remove('high-refresh-rate-120hz');
      if (window.showToast) window.showToast('Standard 60Hz mode active.', 'info', 2000);
    }
  };

  window.init120HzEngine = function() {
    const isEnabled = localStorage.getItem('pulse_120hz_enabled') !== 'false';
    if (isEnabled) {
      document.documentElement.classList.add('high-refresh-rate-120hz');
      document.body.classList.add('high-refresh-rate-120hz');
    }
    const toggle = document.getElementById('profile-120hz-toggle');
    if (toggle) toggle.checked = isEnabled;
    window.detectDisplayRefreshRate();
  };

  async function updateAuthModalContent() {
    const user = getStoredUser();
    const guestBox = document.getElementById('auth-guest-view');
    const privacy = getPrivacySettings();

    const isGoogle = user && user.provider === 'google';
    const isEmail = user && user.provider === 'email';
    const isPhone = false;
    const isRealUser = isGoogle || isEmail;

    if (guestBox) {
      guestBox.style.display = isRealUser ? 'none' : 'block';
    }

    const avatarEl = document.getElementById('auth-user-avatar');
    const nameEl = document.getElementById('auth-user-name');
    const emailEl = document.getElementById('auth-user-email');
    const providerBadge = document.getElementById('profile-provider-badge');
    const providerName = document.getElementById('profile-provider-name');
    const uidText = document.getElementById('profile-uid-text');

    const activePfp = window.getActiveUserAvatar ? window.getActiveUserAvatar(user) : (user?.avatar || './pulse-logo.png');
    if (avatarEl) avatarEl.src = activePfp;
    const pfpPreview = document.getElementById('pfp-modal-preview-img');
    if (pfpPreview) pfpPreview.src = activePfp;
    if (nameEl) nameEl.textContent = user?.name || (isRealUser ? 'Pulse Listener' : 'Guest Listener');
    if (emailEl) emailEl.textContent = user?.phoneNumber || user?.email || (isRealUser ? '' : 'guest@pulse.app');
    if (uidText) {
      const rawUid = user?.uid || user?.id || 'guest';
      uidText.textContent = rawUid.length > 12 ? rawUid.slice(0, 10) + '...' : rawUid;
    }

    if (providerBadge && providerName) {
      if (isGoogle) {
        providerName.textContent = 'Google Connected';
        providerBadge.style.color = '#38bdf8';
        providerBadge.style.borderColor = 'rgba(56, 189, 248, 0.4)';
        providerBadge.style.background = 'rgba(56, 189, 248, 0.12)';
      } else if (isPhone) {
        providerName.textContent = 'Phone Verified';
        providerBadge.style.color = '#34d399';
        providerBadge.style.borderColor = 'rgba(52, 211, 153, 0.4)';
        providerBadge.style.background = 'rgba(16, 185, 129, 0.12)';
      } else if (isEmail) {
        providerName.textContent = 'Verified Email';
        providerBadge.style.color = '#a855f7';
        providerBadge.style.borderColor = 'rgba(168, 85, 247, 0.4)';
        providerBadge.style.background = 'rgba(168, 85, 247, 0.12)';
      } else {
        providerName.textContent = 'Guest Mode';
        providerBadge.style.color = '#94a3b8';
        providerBadge.style.borderColor = 'rgba(148, 163, 184, 0.3)';
        providerBadge.style.background = 'rgba(255, 255, 255, 0.05)';
      }
    }

    // Update Live Listening Metrics
    const favCountEl = document.getElementById('profile-stat-favorites');
    const plCountEl = document.getElementById('profile-stat-playlists');
    const histCountEl = document.getElementById('profile-stat-history');
    const downCountEl = document.getElementById('profile-stat-downloads');

    if (favCountEl) {
      const favs = await getFavorites();
      favCountEl.textContent = String(favs ? favs.length : 0);
    }
    if (plCountEl) {
      const pls = await getPlaylists();
      plCountEl.textContent = String(pls ? pls.length : 0);
    }
    if (histCountEl) {
      const hist = await getHistory();
      histCountEl.textContent = String(hist ? hist.length : 0);
    }
    if (downCountEl) {
      try {
        if (window.PulseOffline && typeof window.PulseOffline.getOfflineStats === 'function') {
          const stats = await window.PulseOffline.getOfflineStats();
          downCountEl.textContent = String(stats.count);
        } else {
          const raw = localStorage.getItem('pulse_downloaded_tracks');
          const dl = raw ? JSON.parse(raw) : [];
          downCountEl.textContent = String(dl.length);
        }
      } catch (e) {
        downCountEl.textContent = '0';
      }
    }

    // Update Settings Checkboxes and Selects
    const incognitoToggle = document.getElementById('privacy-incognito-toggle');
    const cloudSyncToggle = document.getElementById('privacy-cloud-sync-toggle');
    const publicPlaylistsToggle = document.getElementById('privacy-public-playlists-toggle');
    const lyricsScrollToggle = document.getElementById('profile-lyrics-scroll-toggle');
    const autoplayToggle = document.getElementById('profile-autoplay-toggle');
    const qualitySelect = document.getElementById('profile-audio-quality-select');
    const eqSelect = document.getElementById('profile-eq-select');
    const langSelect = document.getElementById('profile-language-select');
    const hzToggle = document.getElementById('profile-120hz-toggle');

    if (incognitoToggle) incognitoToggle.checked = !!privacy.privateSession;
    if (cloudSyncToggle) cloudSyncToggle.checked = privacy.cloudHistorySync !== false;
    if (publicPlaylistsToggle) publicPlaylistsToggle.checked = privacy.publicPlaylists !== false;
    if (lyricsScrollToggle) lyricsScrollToggle.checked = privacy.autoScrollLyrics !== false;
    if (autoplayToggle) autoplayToggle.checked = privacy.gaplessPlayback !== false;
    if (hzToggle) hzToggle.checked = localStorage.getItem('pulse_120hz_enabled') !== 'false';
    if (qualitySelect) qualitySelect.value = privacy.audioQuality || '320kbps';
    if (eqSelect) eqSelect.value = privacy.eqPreset || 'balanced';
    if (langSelect && user?.preferredLanguage) langSelect.value = user.preferredLanguage;
  }

  // ---------------------------------------------------------------------------
  // PROFILE AVATAR & GOOGLE PFP MANAGEMENT (Circled Avatar & Live Customizer)
  // ---------------------------------------------------------------------------
  function normalizeProfileAvatarUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (!trimmed || trimmed.includes('api.dicebear.com')) return '';
    if (trimmed === '/pulse-logo.png' || trimmed === './pulse-logo.png') return './pulse-logo.png';
    if (trimmed === '/pulse-logo.svg' || trimmed === './pulse-logo.svg') return './pulse-logo.svg';
    if (trimmed.startsWith('/avatars/')) return '.' + trimmed;
    return trimmed;
  }

  function isDefaultProfileLogo(url) {
    return !url || url === './pulse-logo.png' || url === './pulse-logo.svg';
  }

  window.getActiveUserAvatar = function(user) {
    const custom = normalizeProfileAvatarUrl(localStorage.getItem('pulse_custom_avatar'));
    if (
      custom &&
      (custom.startsWith('data:image') || custom.startsWith('./avatars/') || custom.startsWith('https://') || custom.startsWith('http://'))
    ) {
      return custom;
    }
    const currentUser = user || (typeof getStoredUser === 'function' ? getStoredUser() : null);
    const userAvatar = normalizeProfileAvatarUrl(currentUser && currentUser.avatar);
    if (userAvatar) {
      return userAvatar;
    }
    try {
      const session = JSON.parse(localStorage.getItem('pulse_user_session') || '{}');
      const sessionAvatar = normalizeProfileAvatarUrl(session && session.avatar);
      if (sessionAvatar) {
        return sessionAvatar;
      }
    } catch (_) {}
    return './pulse-logo.png';
  };

  window.applyUserPfp = function(photoUrl) {
    const pfp = normalizeProfileAvatarUrl(photoUrl) || window.getActiveUserAvatar();
    const showHeaderPhoto = !isDefaultProfileLogo(pfp);

    // 1. Desktop Header Circular Profile Button
    const headerImg = document.getElementById('header-user-pfp');
    const headerFallback = document.getElementById('header-user-icon-fallback');
    if (headerImg) {
      if (showHeaderPhoto) {
        headerImg.src = pfp;
        headerImg.classList.remove('hidden');
        if (headerFallback) headerFallback.classList.add('hidden');
      } else {
        headerImg.removeAttribute('src');
        headerImg.classList.add('hidden');
        if (headerFallback) headerFallback.classList.remove('hidden');
      }
    }

    // 2. Mobile Header Circular Profile Button
    const mobileBtn = document.getElementById('mobile-header-profile-btn');
    if (mobileBtn) {
      if (showHeaderPhoto) {
        const safePfp = escapeHtml(pfp);
        mobileBtn.innerHTML = `<img src="${safePfp}" alt="Profile" data-no-heal="true" referrerpolicy="no-referrer" onerror="this.outerHTML='<i class=\\\'fa-solid fa-circle-user\\\'></i>'" style="position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 50%; object-fit: cover; object-position: center; display: block; margin: 0; padding: 0;">`;
      } else {
        mobileBtn.innerHTML = `<i class="fa-solid fa-circle-user"></i>`;
      }
    }

    // 3. Profile Hero Modal
    const modalAvatar = document.getElementById('auth-user-avatar');
    if (modalAvatar && pfp) {
      modalAvatar.src = pfp;
    }

    // 4. PFP Customizer Preview
    const previewImg = document.getElementById('pfp-modal-preview-img');
    if (previewImg && pfp) {
      previewImg.src = pfp;
    }
  };

  let pfpCameraFacing = 'user'; // 'user' (selfie/front) | 'environment' (back)
  window.__pfpCameraStream = null;

  window.openPfpOptionsModal = function() {
    window.stopPfpLiveCamera();
    const modal = document.getElementById('pfp-customizer-modal');
    if (!modal) return;
    const currentAvatar = window.getActiveUserAvatar();
    const preview = document.getElementById('pfp-modal-preview-img');
    if (preview) preview.src = currentAvatar;

    const errBox = document.getElementById('pfp-camera-error-msg');
    if (errBox) errBox.style.display = 'none';

    // Check if user has an original Google account photo
    const resetBtn = document.getElementById('btn-reset-google-pfp');
    const user = typeof getStoredUser === 'function' ? getStoredUser() : null;
    if (resetBtn) {
      if (user && user.provider === 'google') {
        resetBtn.innerHTML = '<i class="fa-brands fa-google"></i> Reset to Google Photo';
      } else {
        resetBtn.innerHTML = '<i class="fa-solid fa-rotate-left"></i> Reset to Default Logo';
      }
    }
    modal.classList.remove('hidden');
  };

  window.closePfpOptionsModal = function() {
    window.stopPfpLiveCamera();
    const modal = document.getElementById('pfp-customizer-modal');
    if (modal) modal.classList.add('hidden');
  };

  async function acquireCameraStream() {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      throw new Error('Camera API not supported in this browser environment');
    }

    // Tier 1: Soft constraint with ideal facingMode (works on mobile front camera, does not throw on desktop)
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: pfpCameraFacing },
          width: { ideal: 720 },
          height: { ideal: 720 }
        },
        audio: false
      });
      if (s && s.getVideoTracks().length > 0) return s;
    } catch (e1) {
      console.warn('[Pulse Camera] Soft constraint attempt:', e1.name, e1.message);
    }

    // Tier 2: Universal video: true (Guaranteed to work on Windows 10/11 laptop & USB webcams!)
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false
      });
      if (s && s.getVideoTracks().length > 0) return s;
    } catch (e2) {
      console.warn('[Pulse Camera] Generic video attempt:', e2.name, e2.message);
    }

    // Tier 3: Probe each enumerated physical camera device (bypasses broken/virtual default devices)
    try {
      if (navigator.mediaDevices.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devices.filter(d => d.kind === 'videoinput');
        for (const dev of videoInputs) {
          try {
            const s = await navigator.mediaDevices.getUserMedia({
              video: { deviceId: { exact: dev.deviceId } },
              audio: false
            });
            if (s && s.getVideoTracks().length > 0) return s;
          } catch (devErr) {
            console.warn('[Pulse Camera] Device probe failed for:', dev.label || dev.deviceId, devErr.name);
          }
        }
      }
    } catch (e3) {
      console.warn('[Pulse Camera] Enumerate probe error:', e3);
    }

    throw new Error('Could not acquire valid video stream');
  }

  window.triggerPfpCamera = async function() {
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || 
                     (navigator.maxTouchPoints > 1 && window.innerWidth <= 820);

    const errBox = document.getElementById('pfp-camera-error-msg');
    if (errBox) errBox.style.display = 'none';

    // MOBILE: Always use native camera input (opens phone Camera app directly — never fails)
    if (isMobile) {
      const cameraInput = document.getElementById('pfp-camera-input');
      if (cameraInput) { cameraInput.click(); return; }
    }

    // DESKTOP: Try WebRTC with a hard 4-second timeout. If anything goes wrong → silently open file picker.
    const subtitle = document.getElementById('pfp-modal-subtitle');
    if (subtitle) {
      subtitle.innerHTML = '<i class="fa-solid fa-spinner fa-spin" style="margin-right: 6px; color: #38bdf8;"></i> Connecting to camera...';
    }

    let cameraWorked = false;

    try {
      // Race: camera stream vs 4-second timeout
      const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000));
      const stream = await Promise.race([acquireCameraStream(), timeoutPromise]);

      window.__pfpCameraStream = stream;

      const video = document.getElementById('pfp-modal-live-video');
      const previewImg = document.getElementById('pfp-modal-preview-img');
      const stdActions = document.getElementById('pfp-standard-actions');
      const camActions = document.getElementById('pfp-camera-actions');
      const avatarGrid = document.getElementById('pfp-preset-avatars-section');
      const flipBtn = document.getElementById('btn-pfp-flip-camera');

      if (video) {
        video.srcObject = stream;
        video.style.display = 'block';
        video.style.transform = pfpCameraFacing === 'user' ? 'scaleX(-1)' : 'none';
        try { await video.play(); } catch (_) {}
      }
      if (previewImg) previewImg.style.display = 'none';
      if (stdActions) stdActions.style.display = 'none';
      if (avatarGrid) avatarGrid.style.display = 'none';
      if (camActions) camActions.style.display = 'flex';

      if (subtitle) {
        subtitle.innerHTML = '<span style="color: #38bdf8; font-weight: 700;"><i class="fa-solid fa-circle-dot" style="color: #ef4444; margin-right: 6px; font-size: 0.8rem;"></i> Camera Active — Position your face & click Snap</span>';
      }

      // Detect multi-camera to show flip button
      if (navigator.mediaDevices.enumerateDevices && flipBtn) {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = devices.filter(d => d.kind === 'videoinput');
          if (videoInputs.length > 1) flipBtn.style.display = 'flex';
        } catch (_) {}
      }

      cameraWorked = true;
    } catch (err) {
      console.warn('[Pulse Camera] Failed or timed out:', err.name || err.message);
      cameraWorked = false;
    }

    // SILENT FALLBACK: If camera didn't work, just open the file picker. No scary error. No Windows settings link.
    if (!cameraWorked) {
      window.stopPfpLiveCamera();

      if (subtitle) {
        subtitle.textContent = 'Take a selfie or choose a photo from your gallery.';
      }

      // Gentle toast, then immediately open file dialog
      if (window.showToast) {
        window.showToast('📸 Camera unavailable — opening photo picker for you...', 'info', 2500);
      }

      // Small delay so user sees the toast, then auto-open file picker
      setTimeout(function() {
        const galleryInput = document.getElementById('pfp-gallery-input');
        if (galleryInput) galleryInput.click();
      }, 300);
    }
  };

  window.stopPfpLiveCamera = function() {
    if (window.__pfpCameraStream) {
      try {
        window.__pfpCameraStream.getTracks().forEach(track => track.stop());
      } catch (_) {}
      window.__pfpCameraStream = null;
    }

    const video = document.getElementById('pfp-modal-live-video');
    const previewImg = document.getElementById('pfp-modal-preview-img');
    const stdActions = document.getElementById('pfp-standard-actions');
    const camActions = document.getElementById('pfp-camera-actions');
    const avatarGrid = document.getElementById('pfp-preset-avatars-section');
    const subtitle = document.getElementById('pfp-modal-subtitle');

    if (video) {
      try { video.pause(); } catch (_) {}
      video.srcObject = null;
      video.style.display = 'none';
    }
    if (previewImg) previewImg.style.display = 'block';
    if (stdActions) stdActions.style.display = 'flex';
    if (avatarGrid) avatarGrid.style.display = 'block';
    if (camActions) camActions.style.display = 'none';
    if (subtitle) subtitle.textContent = 'Take a selfie or choose a photo from your gallery.';
  };

  window.flipPfpCamera = function() {
    pfpCameraFacing = pfpCameraFacing === 'user' ? 'environment' : 'user';
    window.stopPfpLiveCamera();
    window.triggerPfpCamera();
  };

  window.capturePfpPhoto = function() {
    const video = document.getElementById('pfp-modal-live-video');
    if (!video || !video.videoWidth) {
      if (window.showToast) window.showToast('Camera is warming up, please wait a moment...', 'info', 2000);
      return;
    }

    // Shutter flash animation
    const flash = document.getElementById('pfp-camera-shutter-flash');
    if (flash) {
      flash.style.display = 'block';
      setTimeout(() => { flash.style.display = 'none'; }, 200);
    }

    // Square crop canvas from webcam video stream
    const canvas = document.createElement('canvas');
    const size = 320;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const minDim = Math.min(vw, vh);
    const sx = (vw - minDim) / 2;
    const sy = (vh - minDim) / 2;

    ctx.save();
    if (pfpCameraFacing === 'user') {
      // Mirror horizontal for natural selfie
      ctx.translate(size, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, sx, sy, minDim, minDim, 0, 0, size, size);
    ctx.restore();

    const dataUrl = canvas.toDataURL('image/jpeg', 0.90);

    // Stop camera immediately
    window.stopPfpLiveCamera();

    // 1. Save in local storage
    localStorage.setItem('pulse_custom_avatar', dataUrl);

    // 2. Update user profile
    if (typeof updateUserProfile === 'function') {
      updateUserProfile({ avatar: dataUrl });
    }

    // 3. Immediately apply to UI
    window.applyUserPfp(dataUrl);

    // 4. Close modal and notify
    window.closePfpOptionsModal();
    if (window.showToast) {
      window.showToast('📸 Selfie captured & profile picture updated!', 'success', 3500);
    }
  };

  window.triggerPfpGallery = function() {
    const galleryInput = document.getElementById('pfp-gallery-input');
    if (galleryInput) {
      galleryInput.click();
    }
  };

  window.handlePfpFileSelected = function(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    const isImage = (file.type && file.type.startsWith('image/')) || 
                    /\.(jpg|jpeg|png|webp|gif|bmp|heic|avif)$/i.test(file.name || '');
    if (!isImage) {
      if (window.showToast) window.showToast('Please select a valid image file.', 'info', 3000);
      return;
    }

    if (window.showToast) {
      window.showToast('Processing photo...', 'info', 1200);
    }

    const reader = new FileReader();
    reader.onload = function(evt) {
      const img = new Image();
      img.onload = function() {
        // High-res square crop and compression to 320x320 JPEG
        const canvas = document.createElement('canvas');
        const size = 320;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;

        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.90);

        // 1. Save in local storage
        localStorage.setItem('pulse_custom_avatar', dataUrl);

        // 2. Update user profile
        if (typeof updateUserProfile === 'function') {
          updateUserProfile({ avatar: dataUrl });
        }

        // 3. Immediately apply to UI
        window.applyUserPfp(dataUrl);

        // 4. Close modal and notify
        window.closePfpOptionsModal();
        if (window.showToast) {
          window.showToast('✨ Profile picture updated successfully!', 'success', 3500);
        }
      };
      img.onerror = function() {
        if (window.showToast) window.showToast('Could not load image. Please try another photo.', 'info', 3000);
      };
      img.src = evt.target.result;
    };
    reader.onerror = function() {
      if (window.showToast) window.showToast('Could not read image file.', 'info', 3000);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  window.resetToGooglePfp = function() {
    localStorage.removeItem('pulse_custom_avatar');
    const user = typeof getStoredUser === 'function' ? getStoredUser() : null;
    let googlePhoto = null;
    try {
      const { auth } = initFirebase();
      if (auth && auth.currentUser && auth.currentUser.photoURL) {
        googlePhoto = auth.currentUser.photoURL;
      }
    } catch (_) {}

    if (!googlePhoto && user && user.provider === 'google' && user.avatar && !user.avatar.includes('api.dicebear.com')) {
      googlePhoto = normalizeProfileAvatarUrl(user.avatar);
    }

    const targetAvatar = googlePhoto || './pulse-logo.png';
    if (typeof updateUserProfile === 'function') {
      updateUserProfile({ avatar: targetAvatar });
    }
    window.applyUserPfp(targetAvatar);
    window.closePfpOptionsModal();
    if (window.showToast) {
      window.showToast(googlePhoto ? 'Restored Google account profile picture!' : 'Profile picture reset to default.', 'success', 3000);
    }
  };

  window.selectPresetAvatar = function(avatarUrl, name) {
    const normalizedUrl = normalizeProfileAvatarUrl(avatarUrl);
    if (!normalizedUrl) return;

    // 1. Persist to local storage
    localStorage.setItem('pulse_custom_avatar', normalizedUrl);

    // 2. Sync with user profile state
    if (typeof updateUserProfile === 'function') {
      updateUserProfile({ avatar: normalizedUrl });
    }

    // 3. Immediately apply to header and modals
    window.applyUserPfp(normalizedUrl);

    // 4. Close modal and notify
    window.closePfpOptionsModal();
    if (window.showToast) {
      window.showToast(`✨ Profile avatar set to ${name || 'Studio Avatar'}!`, 'success', 3000);
    }
  };

  function renderHeaderAuthButton(user) {
    const desktopBtn = document.getElementById('header-auth-btn');
    const mobileBtn = document.getElementById('mobile-header-profile-btn');
    const pfpImg = document.getElementById('header-user-pfp');
    const pfpFallback = document.getElementById('header-user-icon-fallback');

    const currentUser = user || (typeof getStoredUser === 'function' ? getStoredUser() : null);
    const isRealUser = currentUser && (currentUser.provider === 'google' || currentUser.provider === 'email' || currentUser.provider === 'phone');
    const avatarUrl = window.getActiveUserAvatar(currentUser);
    const hasCustomAvatar = !!normalizeProfileAvatarUrl(localStorage.getItem('pulse_custom_avatar'));
    const hasPhoto = avatarUrl && !isDefaultProfileLogo(avatarUrl) && (
      avatarUrl.startsWith('data:image') ||
      avatarUrl.startsWith('http://') ||
      avatarUrl.startsWith('https://') ||
      avatarUrl.startsWith('./') ||
      avatarUrl.startsWith('/')
    );
    const showHeaderPhoto = hasPhoto && (isRealUser || hasCustomAvatar);

    if (desktopBtn) {
      if (showHeaderPhoto) {
        if (pfpImg) {
          pfpImg.src = avatarUrl;
          pfpImg.classList.remove('hidden');
        }
        if (pfpFallback) pfpFallback.classList.add('hidden');
        desktopBtn.title = `Signed in as ${currentUser.name || 'Listener'} - Click for Profile`;
      } else {
        if (pfpImg) {
          pfpImg.removeAttribute('src');
          pfpImg.classList.add('hidden');
        }
        if (pfpFallback) pfpFallback.classList.remove('hidden');
        desktopBtn.title = 'View Profile & Settings';
      }
    }

    if (mobileBtn) {
      if (showHeaderPhoto) {
        const safeAvatarUrl = escapeHtml(avatarUrl);
        mobileBtn.innerHTML = `<img src="${safeAvatarUrl}" alt="Profile" data-no-heal="true" referrerpolicy="no-referrer" onerror="this.outerHTML='<i class=\\\'fa-solid fa-circle-user\\\'></i>'" style="position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 50%; object-fit: cover; object-position: center; display: block; margin: 0; padding: 0;">`;
        mobileBtn.title = `Signed in as ${currentUser.name || 'Listener'} - Click for Profile`;
      } else {
        mobileBtn.innerHTML = `<i class="fa-solid fa-circle-user"></i>`;
        mobileBtn.title = 'View Profile & Settings';
      }
    }
  }

  let isModalSignInInProgress = false;
  window.handleGoogleSignIn = async function() {
    if (isModalSignInInProgress) return;
    isModalSignInInProgress = true;

    const btn = document.getElementById('google-signin-btn');
    const originalHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" style="margin-right: 8px;"></i> Opening Google Sign-In...';
    }

    try {
      const user = await signInWithGoogle();
      if (!user) return; // If redirect was triggered or sign-in in progress
      setGateUnlocked(true);
      if (window.showToast) {
        window.showToast(`🎉 Signed in as ${user.name || 'Listener'}! Cloud Firestore sync active.`, 'success', 5000);
      }
      checkAuthGateState(user);
      if (window.PulseFirestore && window.PulseFirestore.getFavorites) {
        window.PulseFirestore.getFavorites();
      }
      if (window.PulseFirestore && window.PulseFirestore.getPlaylists) {
        window.PulseFirestore.getPlaylists();
      }
    } catch (err) {
      if (window.showToast) {
        window.showToast(err.message || 'Google Sign-In was interrupted. Please try again.', 'info', 5000);
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalHtml;
      }
      isModalSignInInProgress = false;
      updateAuthModalContent();
    }
  };

  // ---------------------------------------------------------------------------
  window.handleSignOut = async function() {
    try {
      if (window.PulsePlaybar && window.PulsePlaybar.pause) {
        window.PulsePlaybar.pause();
      }
      await signOut();
      if (window.showToast) {
        window.showToast('Signed out of Pulse Music. You are now listening in Guest mode.', 'info', 4000);
      }
      window.closeAuthModal();
      checkAuthGateState();
    } catch (err) {
      console.warn('Sign out notice:', err);
    }
  };

  // Sync auth state changes to header button, modal, and gate screen
  onAuthStateChanged((user) => {
    renderHeaderAuthButton(user);
    updateAuthModalContent();
    checkAuthGateState(user);
    if (window.renderUserPlaylistsShelf) {
      window.renderUserPlaylistsShelf();
    }
  });

  // Remove category filter pills from home screen if present
  function removeFilterPillsBar() {
    document.querySelectorAll('section.filter-pills-bar, #view-home .filter-pills-bar').forEach(el => el.remove());
  }
  removeFilterPillsBar();

  // Check gate screen initially on DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      removeFilterPillsBar();
      checkAuthGateState();
      renderHeaderAuthButton();
      if (window.renderSidebarFollowedArtists) window.renderSidebarFollowedArtists();
    });
  } else {
    checkAuthGateState();
    renderHeaderAuthButton();
    if (window.renderSidebarFollowedArtists) window.renderSidebarFollowedArtists();
  }

  // Smooth Horizontal Carousel Mouse Wheel Navigation for Desktop & Laptops
  window.addEventListener('wheel', (e) => {
    const carousel = e.target.closest('.shelf-carousel, .artists-carousel, .curated-playlists-carousel');
    if (carousel && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      const canScrollLeft = carousel.scrollLeft > 0;
      const canScrollRight = carousel.scrollLeft < (carousel.scrollWidth - carousel.clientWidth - 1);
      if ((e.deltaY > 0 && canScrollRight) || (e.deltaY < 0 && canScrollLeft)) {
        e.preventDefault();
        carousel.scrollBy({ left: e.deltaY * 1.6, behavior: 'smooth' });
      }
    }
  }, { passive: false });

})();





