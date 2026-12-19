/**
 * @file musicController.js
 * @description Persistent, page-wise timed background music controller and discreet
 * floating music player for RutuPrajna's six-chapter birthday surprise website.
 *
 * Key Capabilities:
 * - Single persistent <audio> element (zero duplicate players, zero overlapping tracks)
 * - Exact per-page `start` and `end` section timestamps + per-page default `volume`
 * - Smooth fade-out -> full stop -> seek to `start` -> fade-in on every page transition
 * - Exact completion signaling (`canAdvanceFromPage`) so Next Surprise buttons appear
 *   ONLY after the curated music segment has finished its final fade-out (or gracefully
 *   falls back if audio is missing/blocked, never treating manual Pause as track end)
 * - On-demand per-page Blob URL caching for reliable seeking across all static HTTP servers
 *   without eagerly downloading future pages' audio files
 * - Visitor volume & mute persistence across all pages during the same visit
 */

const SINGLETON_KEY = '__BIRTHDAY_MUSIC_CONTROLLER_SINGLETON__';
const PREFS_STORAGE_KEY = 'rutuprajna_birthday_music_prefs_v2';
const DEFAULT_MANIFEST_URL = 'assets/audio/playlist.json';

const PAGE_IDS = Object.freeze([
  'landing',
  'portrait',
  'bouquet',
  'chocolate',
  'wishes',
  'blessings',
]);

const PAGE_LABELS = Object.freeze({
  landing: 'Welcome',
  portrait: 'ASCII Portrait',
  bouquet: 'Flower Bouquet',
  chocolate: 'Chocolate Gift',
  wishes: 'Birthday Wishes',
  blessings: 'Jagannath Blessings',
});

const GOLD_THEME_PAGES = new Set(['chocolate', 'blessings']);

const DEFAULT_SETTINGS = Object.freeze({
  defaultVolume: 0.3,
  playbackMode: 'sequential',
  fadeInMs: 950,
  fadeOutMs: 420,
  crossfadeMs: 650,
  sectionEndFadeMs: 1600,
  blessingsAutoFadeOut: true,
});

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function decodeURIComponentSafe(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function encodeAudioSrc(rawSrc) {
  if (!rawSrc || typeof rawSrc !== 'string') return '';
  if (/^(https?:|blob:|data:)/i.test(rawSrc)) return rawSrc;
  return rawSrc
    .split('/')
    .map((seg) => encodeURIComponent(decodeURIComponentSafe(seg)))
    .join('/');
}

function resolveAudioUrl(rawSrc) {
  if (!rawSrc || typeof rawSrc !== 'string') return '';
  try {
    return new URL(encodeAudioSrc(rawSrc), window.location.href).href;
  } catch {
    return rawSrc;
  }
}

function deriveTitleFromPath(path) {
  const clean = String(path || '').split('?')[0].split('#')[0];
  const fileName = clean.split('/').pop() || 'Birthday Music';
  return (
    decodeURIComponentSafe(fileName)
      .replace(/\.(mp3|wav|ogg|m4a|flac|aac|webm)$/i, '')
      .replace(/[_]+/g, ' ')
      .trim() || 'Birthday Music'
  );
}

function normalizeTrackEntry(entry, pageId, fallbackVolume) {
  if (!entry) return null;
  let rawPath = '';
  let title = '';
  let start = 0;
  let end = null;
  let volume = fallbackVolume;
  let loopSection = false;

  if (typeof entry === 'string') {
    rawPath = entry.trim();
  } else if (typeof entry === 'object') {
    rawPath = String(entry.src || entry.path || entry.file || entry.url || '').trim();
    title = typeof entry.title === 'string' ? entry.title.trim() : '';
    if (typeof entry.start === 'number' && Number.isFinite(entry.start) && entry.start >= 0) {
      start = entry.start;
    }
    if (typeof entry.end === 'number' && Number.isFinite(entry.end) && entry.end > start) {
      end = entry.end;
    }
    if (typeof entry.volume === 'number' && Number.isFinite(entry.volume)) {
      volume = clamp(entry.volume, 0, 1);
    }
    if (typeof entry.loopSection === 'boolean') {
      loopSection = entry.loopSection;
    }
  }

  if (!rawPath) return null;

  const src =
    rawPath.includes('/') || /^(https?:|blob:|data:)/i.test(rawPath)
      ? rawPath
      : `assets/audio/${pageId}/${rawPath}`;

  return {
    src,
    encodedSrc: encodeAudioSrc(src),
    resolvedSrc: resolveAudioUrl(src),
    title: title || deriveTitleFromPath(src),
    start,
    end,
    volume,
    loopSection,
    pageId,
  };
}

function parseManifest(rawManifest) {
  const settings = { ...DEFAULT_SETTINGS };
  const playlists = {};
  const pageModes = {};
  PAGE_IDS.forEach((id) => {
    playlists[id] = [];
  });

  if (!rawManifest || typeof rawManifest !== 'object') {
    return { settings, playlists, pageModes };
  }

  if (rawManifest.settings && typeof rawManifest.settings === 'object') {
    const s = rawManifest.settings;
    if (typeof s.defaultVolume === 'number' && Number.isFinite(s.defaultVolume)) {
      settings.defaultVolume = clamp(s.defaultVolume, 0, 1);
    }
    if (s.playbackMode === 'sequential' || s.playbackMode === 'random') {
      settings.playbackMode = s.playbackMode;
    }
    if (typeof s.fadeInMs === 'number' && s.fadeInMs >= 0) settings.fadeInMs = s.fadeInMs;
    if (typeof s.fadeOutMs === 'number' && s.fadeOutMs >= 0) settings.fadeOutMs = s.fadeOutMs;
    if (typeof s.crossfadeMs === 'number' && s.crossfadeMs >= 0) settings.crossfadeMs = s.crossfadeMs;
    if (typeof s.sectionEndFadeMs === 'number' && s.sectionEndFadeMs >= 0) {
      settings.sectionEndFadeMs = s.sectionEndFadeMs;
    }
    if (typeof s.blessingsAutoFadeOut === 'boolean') {
      settings.blessingsAutoFadeOut = s.blessingsAutoFadeOut;
    }
  }

  const sourceMap =
    rawManifest.playlists && typeof rawManifest.playlists === 'object'
      ? rawManifest.playlists
      : rawManifest;

  for (const pageId of PAGE_IDS) {
    const rawPage = sourceMap[pageId];
    if (!rawPage) continue;

    if (Array.isArray(rawPage)) {
      playlists[pageId] = rawPage
        .map((item) => normalizeTrackEntry(item, pageId, settings.defaultVolume))
        .filter(Boolean);
    } else if (typeof rawPage === 'object' && Array.isArray(rawPage.tracks)) {
      if (rawPage.playbackMode === 'sequential' || rawPage.playbackMode === 'random') {
        pageModes[pageId] = rawPage.playbackMode;
      }
      const pageVol =
        typeof rawPage.volume === 'number' && Number.isFinite(rawPage.volume)
          ? clamp(rawPage.volume, 0, 1)
          : settings.defaultVolume;
      playlists[pageId] = rawPage.tracks
        .map((item) => normalizeTrackEntry(item, pageId, pageVol))
        .filter(Boolean);
    } else if (typeof rawPage === 'object' && (rawPage.src || rawPage.path || rawPage.file)) {
      const normalized = normalizeTrackEntry(rawPage, pageId, settings.defaultVolume);
      if (normalized) playlists[pageId] = [normalized];
    }
  }

  return { settings, playlists, pageModes };
}

function loadSavedPrefs() {
  try {
    const raw = sessionStorage.getItem(PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        userVolumeOverride:
          typeof parsed.userVolumeOverride === 'number' && Number.isFinite(parsed.userVolumeOverride)
            ? clamp(parsed.userVolumeOverride, 0, 1)
            : null,
        muted: Boolean(parsed.muted),
        userEnabled: Boolean(parsed.userEnabled),
      };
    }
  } catch {
    // Ignore storage restrictions
  }
  return { userVolumeOverride: null, muted: false, userEnabled: false };
}

function savePrefs(ctrl) {
  try {
    sessionStorage.setItem(
      PREFS_STORAGE_KEY,
      JSON.stringify({
        userVolumeOverride: ctrl.userVolumeOverride,
        muted: ctrl.muted,
        userEnabled: ctrl.userEnabled,
      })
    );
  } catch {
    // Ignore storage restrictions
  }
}

function createAudioDeck(label) {
  const audio = new Audio();
  audio.preload = 'metadata';
  audio.loop = false;
  audio.volume = 0;
  audio.setAttribute('playsinline', '');
  audio.dataset.deck = label;
  return {
    label,
    audio,
    track: null,
    rampId: null,
    rampCancel: null,
    endFadeTriggered: false,
    finishingEnd: false,
  };
}

function cancelDeckRamp(deck) {
  if (!deck) return;
  if (deck.rampId !== null) {
    cancelAnimationFrame(deck.rampId);
    deck.rampId = null;
  }
  if (typeof deck.rampCancel === 'function') {
    const cb = deck.rampCancel;
    deck.rampCancel = null;
    cb();
  }
}

/**
 * Resolves a guaranteed-seekable local Blob URL on demand for tracks with `start > 0`
 * (ensures exact `currentTime = start` works even on static servers without HTTP 206
 * byte-range support, such as `python -m http.server 8000`). Only fetches when a page
 * is actually entered; cached per session and revoked cleanly in `disposeMusic()`.
 */
async function resolvePlayableSrc(ctrl, track) {
  const direct = track.encodedSrc || track.src;
  if (!track.start || track.start <= 0 || /^(blob:|data:)/i.test(direct)) {
    return { url: direct, failed: false };
  }

  const key = track.resolvedSrc || direct;
  const cached = ctrl.blobUrlCache.get(key);
  if (cached && cached.blobUrl) {
    return { url: cached.blobUrl, failed: false };
  }
  if (cached && cached.promise) {
    return cached.promise;
  }

  const promise = (async () => {
    try {
      const resp = await fetch(direct);
      if (!resp.ok) {
        ctrl.blobUrlCache.delete(key);
        return { url: null, failed: true, status: resp.status };
      }
      const blob = await resp.blob();
      if (ctrl.disposed) return { url: direct, failed: false };
      const blobUrl = URL.createObjectURL(blob);
      ctrl.blobUrlCache.set(key, { blobUrl, promise: null });
      return { url: blobUrl, failed: false };
    } catch {
      ctrl.blobUrlCache.delete(key);
      // Fallback to direct URL if fetch was blocked (e.g., unusual CORS setup)
      return { url: direct, failed: false };
    }
  })();

  ctrl.blobUrlCache.set(key, { blobUrl: null, promise });
  return promise;
}

function seekAudioReliably(audio, targetSec) {
  const sec = Math.max(0, Number(targetSec) || 0);
  return new Promise((resolve) => {
    const applySeek = () => {
      try {
        const dur = audio.duration;
        const clamped = Number.isFinite(dur) && dur > 0 ? Math.min(sec, Math.max(0, dur - 0.1)) : sec;
        if (Math.abs(audio.currentTime - clamped) > 0.08) {
          audio.currentTime = clamped;
        }
      } catch {
        // Ignore seek quirks on unbuffered streams
      }
      resolve();
    };

    if (audio.readyState >= 1) {
      applySeek();
      return;
    }

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      audio.removeEventListener('loadedmetadata', finish);
      audio.removeEventListener('canplay', finish);
      audio.removeEventListener('error', finish);
      applySeek();
    };

    audio.addEventListener('loadedmetadata', finish, { once: true });
    audio.addEventListener('canplay', finish, { once: true });
    audio.addEventListener('error', finish, { once: true });
    setTimeout(finish, 3000);
  });
}

function createSingletonController() {
  const primaryDeck = createAudioDeck('A');

  const ctrl = {
    initialized: false,
    initPromise: null,
    disposed: false,

    manifestUrl: DEFAULT_MANIFEST_URL,
    settings: { ...DEFAULT_SETTINGS },
    playlists: Object.fromEntries(PAGE_IDS.map((id) => [id, []])),
    pageModes: {},

    decks: [primaryDeck],
    activeDeckIndex: 0,

    currentPageId: 'landing',
    activePlaylistPageId: null,
    currentTrackIndex: -1,
    currentTrack: null,

    userVolumeOverride: null,
    volume: DEFAULT_SETTINGS.defaultVolume,
    muted: false,

    // Explicit lifecycle flags for exact Next-Surprise button gating
    isLoadingTrack: false,
    isPlaying: false,
    sectionCompleted: false,
    musicUnavailable: false,
    userEnabled: false,
    userPaused: false,
    userStopped: false,
    awaitingGesture: false,

    statusMessage: '',
    failedUrls: new Set(),

    boundaryIntervalId: null,
    blobUrlCache: new Map(),
    serverSupportsRanges: true, // Auto-falls back to Blob URL only on non-range servers (e.g. python http.server)
    gestureListenersInstalled: false,
    onGlobalFirstGesture: null,
    listeners: new Set(),
    ui: null,
    mobileOpen: false,
    opSeq: 0,
  };

  primaryDeck.onEnded = () => {
    if (ctrl.disposed) return;
    handleSectionReachedEnd(ctrl, primaryDeck);
  };
  primaryDeck.onTimeUpdate = () => {
    if (ctrl.disposed) return;
    checkSectionBoundary(ctrl, primaryDeck);
  };
  primaryDeck.onError = () => {
    if (ctrl.disposed || !primaryDeck.track) return;
    handleTrackLoadFailure(ctrl, primaryDeck.track, 'Audio element reported load/format error');
  };

  primaryDeck.audio.addEventListener('ended', primaryDeck.onEnded);
  primaryDeck.audio.addEventListener('timeupdate', primaryDeck.onTimeUpdate);
  primaryDeck.audio.addEventListener('error', primaryDeck.onError);

  ctrl.boundaryIntervalId = setInterval(() => {
    if (!ctrl.disposed && ctrl.isPlaying) {
      checkSectionBoundary(ctrl, primaryDeck);
    }
  }, 80);

  return ctrl;
}

function getCtrl() {
  if (typeof window === 'undefined') return null;
  if (!window[SINGLETON_KEY] || window[SINGLETON_KEY].disposed) {
    window[SINGLETON_KEY] = createSingletonController();
  }
  return window[SINGLETON_KEY];
}

function getActiveDeck(ctrl) {
  return ctrl.decks[0];
}

function getTargetVolumeForTrack(ctrl, track) {
  if (ctrl.userVolumeOverride !== null) {
    return ctrl.userVolumeOverride;
  }
  if (track && typeof track.volume === 'number' && Number.isFinite(track.volume)) {
    return clamp(track.volume, 0, 1);
  }
  return ctrl.settings.defaultVolume;
}

function getEffectiveVolume(ctrl, track = ctrl.currentTrack) {
  const base = getTargetVolumeForTrack(ctrl, track);
  ctrl.volume = base;
  return ctrl.muted ? 0 : base;
}

function getPlaybackModeForPage(ctrl, pageId) {
  return ctrl.pageModes[pageId] || ctrl.settings.playbackMode || 'sequential';
}

/**
 * Single source of truth for whether the Next Surprise button is allowed to appear on `pageId`.
 * - NEVER returns true while the page's music is loading, playing, or manually paused by the visitor.
 * - Returns true ONLY once the curated music segment has finished its final fade-out, OR if
 *   music is genuinely unavailable/missing/blocked by autoplay so the visitor is never trapped.
 */
function computeCanAdvance(ctrl, pageId) {
  if (!ctrl || ctrl.disposed) return true;
  if (!ctrl.initialized) return false;
  if (ctrl.currentPageId !== pageId) return false;

  // Never unlock while actively loading, playing, or manually paused mid-track
  if (ctrl.isLoadingTrack) return false;
  if (ctrl.isPlaying) return false;
  if (ctrl.userPaused && !ctrl.sectionCompleted) return false;

  // Unlock ONLY when segment genuinely finished + faded out, user explicitly stopped,
  // audio is missing/unavailable, or browser blocked autoplay before any gesture
  if (ctrl.sectionCompleted) return true;
  if (ctrl.userStopped) return true;
  if (ctrl.musicUnavailable) return true;
  if (ctrl.awaitingGesture) return true;

  const list = ctrl.playlists[pageId] || [];
  if (list.length === 0) return true;
  const playable = list.filter((t) => !ctrl.failedUrls.has(t.resolvedSrc));
  if (playable.length === 0) return true;

  return false;
}

export function canAdvanceFromPage(pageId) {
  const ctrl = getCtrl();
  return computeCanAdvance(ctrl, pageId);
}

function buildStateSnapshot(ctrl) {
  const pageTracks = ctrl.playlists[ctrl.currentPageId] || [];
  const activeTracks = ctrl.activePlaylistPageId
    ? ctrl.playlists[ctrl.activePlaylistPageId] || []
    : pageTracks;
  const totalTracksAcrossSite = Object.values(ctrl.playlists).reduce(
    (sum, list) => sum + list.length,
    0
  );
  const deck = getActiveDeck(ctrl);

  return {
    initialized: ctrl.initialized,
    disposed: ctrl.disposed,
    currentPageId: ctrl.currentPageId,
    activePlaylistPageId: ctrl.activePlaylistPageId,
    currentTrackIndex: ctrl.currentTrackIndex,
    currentTrack: ctrl.currentTrack ? { ...ctrl.currentTrack } : null,
    currentTime: deck && deck.audio ? Number((deck.audio.currentTime || 0).toFixed(2)) : 0,
    pageTrackCount: pageTracks.length,
    activeTrackCount: activeTracks.length,
    totalTracksAcrossSite,
    isLoadingTrack: ctrl.isLoadingTrack,
    isPlaying: ctrl.isPlaying,
    sectionCompleted: ctrl.sectionCompleted,
    musicUnavailable: ctrl.musicUnavailable,
    canAdvance: computeCanAdvance(ctrl, ctrl.currentPageId),
    volume: ctrl.volume,
    userVolumeOverride: ctrl.userVolumeOverride,
    muted: ctrl.muted,
    userEnabled: ctrl.userEnabled,
    userPaused: ctrl.userPaused,
    userStopped: ctrl.userStopped,
    awaitingGesture: ctrl.awaitingGesture,
    playbackMode: getPlaybackModeForPage(ctrl, ctrl.activePlaylistPageId || ctrl.currentPageId),
    statusMessage: ctrl.statusMessage,
    activeDeckLabel: deck.label,
  };
}

function notifyListeners(ctrl) {
  const snapshot = buildStateSnapshot(ctrl);
  syncPlayerUI(ctrl, snapshot);
  ctrl.listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // Never break audio loop on listener errors
    }
  });
}

function pickNextIndex(ctrl, pageId, currentIdx, direction = 1) {
  const list = ctrl.playlists[pageId] || [];
  if (list.length === 0) return -1;
  if (list.length === 1) return 0;

  const mode = getPlaybackModeForPage(ctrl, pageId);
  if (mode === 'random') {
    const candidates = [];
    for (let i = 0; i < list.length; i++) {
      if (i !== currentIdx && !ctrl.failedUrls.has(list[i].resolvedSrc)) {
        candidates.push(i);
      }
    }
    if (candidates.length === 0) return (currentIdx + 1) % list.length;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  const len = list.length;
  return (((currentIdx < 0 ? (direction > 0 ? -1 : 0) : currentIdx) + direction) % len + len) % len;
}

/**
 * Monitors playback time against the curated `end` timestamp.
 * Triggers smooth fade-out during the final `sectionEndFadeMs` window, and ONLY marks
 * `sectionCompleted = true` AFTER the segment reaches `end` AND the fade-out reaches silence.
 */
function checkSectionBoundary(ctrl, deck) {
  if (!ctrl.isPlaying || !deck.track || deck.audio.paused || deck.finishingEnd) return;
  const track = deck.track;
  const dur = deck.audio.duration;
  const cur = deck.audio.currentTime;

  const effectiveEnd =
    typeof track.end === 'number' && Number.isFinite(track.end)
      ? (Number.isFinite(dur) && dur > 0 ? Math.min(track.end, dur) : track.end)
      : (Number.isFinite(dur) && dur > 0 ? dur : null);

  if (effectiveEnd === null) return;

  const remaining = effectiveEnd - cur;
  const fadeWindowSec = Math.min(
    (ctrl.settings.sectionEndFadeMs || 1600) / 1000,
    Math.max(0.4, (effectiveEnd - (track.start || 0)) * 0.25)
  );

  // Smoothly fade volume down across the final ~1.6s (keeping isPlaying=true & sectionCompleted=false!)
  if (remaining <= fadeWindowSec && remaining > 0.06 && !deck.endFadeTriggered) {
    deck.endFadeTriggered = true;
    const fadeMs = Math.max(250, Math.round(remaining * 960));
    fadeMusicOut(deck, fadeMs, { pauseOnEnd: false });
  }

  // Only finalize completion when we reach `end` (0.06s precision)
  if (remaining <= 0.06) {
    handleSectionReachedEnd(ctrl, deck);
  }
}

async function handleSectionReachedEnd(ctrl, deck) {
  if (!deck || !deck.track || deck.finishingEnd) return;
  deck.finishingEnd = true;
  const track = deck.track;
  const mySeq = ctrl.opSeq;

  // Ensure volume has completely faded to silence before pausing & signaling completion
  if (!deck.audio.paused && deck.audio.volume > 0.008) {
    await fadeMusicOut(deck, 180, { pauseOnEnd: true });
  } else {
    cancelDeckRamp(deck);
    deck.audio.volume = 0;
    deck.audio.pause();
  }

  deck.finishingEnd = false;
  if (mySeq !== ctrl.opSeq || ctrl.disposed) return;

  const pid = ctrl.activePlaylistPageId || ctrl.currentPageId;
  const list = ctrl.playlists[pid] || [];

  // Multi-song page playlist: advance to next track cleanly
  if (list.length > 1 && ctrl.currentPageId !== 'blessings') {
    await playNextTrack({ autoAdvance: true });
    return;
  }

  // Looping section (Landing page birthday intro loops gently while visitor admires welcome screen)
  if (track.loopSection && ctrl.isPlaying && mySeq === ctrl.opSeq) {
    deck.endFadeTriggered = false;
    await seekAudioReliably(deck.audio, track.start || 0);
    if (mySeq !== ctrl.opSeq || ctrl.disposed || !ctrl.isPlaying) return;
    try {
      await deck.audio.play();
      await fadeMusicIn(deck, getEffectiveVolume(ctrl, track), Math.min(800, ctrl.settings.fadeInMs));
    } catch {
      ctrl.isPlaying = false;
      notifyListeners(ctrl);
    }
    return;
  }

  // Curated segment has completely finished and faded out -> unlock Next Surprise button!
  ctrl.isPlaying = false;
  ctrl.isLoadingTrack = false;
  ctrl.sectionCompleted = true;
  ctrl.userPaused = false;
  ctrl.statusMessage = ctrl.currentPageId === 'blessings' ? 'Peaceful silence' : 'Replay anytime';
  notifyListeners(ctrl);
}

function handleTrackLoadFailure(ctrl, failedTrack, reason) {
  if (!failedTrack) return;
  ctrl.isLoadingTrack = false;
  if (!ctrl.failedUrls.has(failedTrack.resolvedSrc)) {
    ctrl.failedUrls.add(failedTrack.resolvedSrc);
    console.error(`[MusicController] Failed to load audio "${failedTrack.src}": ${reason}`);
  }

  const pid = ctrl.activePlaylistPageId || ctrl.currentPageId;
  const list = ctrl.playlists[pid] || [];
  const remainingPlayable = list.filter((t) => !ctrl.failedUrls.has(t.resolvedSrc));

  if (remainingPlayable.length === 0) {
    ctrl.isPlaying = false;
    ctrl.musicUnavailable = true;
    ctrl.statusMessage = 'Audio unavailable';
    notifyListeners(ctrl);
    return;
  }

  if (ctrl.userEnabled && !ctrl.awaitingGesture) {
    playNextTrack({ skipFailed: true });
  }
}

export function fadeMusicIn(deck, targetVol, durationMs = 950) {
  const ctrl = getCtrl();
  const d = deck && deck.audio ? deck : ctrl ? getActiveDeck(ctrl) : null;
  if (!d || !d.audio) return Promise.resolve(false);

  const clampedTarget = clamp(
    typeof targetVol === 'number' ? targetVol : ctrl ? getEffectiveVolume(ctrl) : 0.3,
    0,
    1
  );

  cancelDeckRamp(d);

  const ms = Math.max(0, Number(durationMs) || 0);
  if (ms < 16) {
    d.audio.volume = clampedTarget;
    return Promise.resolve(true);
  }

  const startVol = clamp(d.audio.volume, 0, 1);
  const startTime = performance.now();

  return new Promise((resolve) => {
    let settled = false;
    const finish = (completed) => {
      if (settled) return;
      settled = true;
      d.rampId = null;
      d.rampCancel = null;
      resolve(completed);
    };

    d.rampCancel = () => finish(false);

    const step = (now) => {
      if (settled) return;
      const t = clamp((now - startTime) / ms, 0, 1);
      const eased = Math.sin(t * Math.PI * 0.5);
      d.audio.volume = clamp(startVol + (clampedTarget - startVol) * eased, 0, 1);

      if (t >= 1) {
        d.audio.volume = clampedTarget;
        finish(true);
      } else {
        d.rampId = requestAnimationFrame(step);
      }
    };

    d.rampId = requestAnimationFrame(step);
  });
}

export function fadeMusicOut(deck, durationMs = 420, options = {}) {
  const ctrl = getCtrl();
  const d = deck && deck.audio ? deck : ctrl ? getActiveDeck(ctrl) : null;
  if (!d || !d.audio) return Promise.resolve(false);

  const pauseOnEnd = options.pauseOnEnd !== false;
  cancelDeckRamp(d);

  const ms = Math.max(0, Number(durationMs) || 0);
  const startVol = clamp(d.audio.volume, 0, 1);

  if (ms < 16 || startVol <= 0.001) {
    d.audio.volume = 0;
    if (pauseOnEnd && !d.audio.paused) {
      d.audio.pause();
    }
    return Promise.resolve(true);
  }

  const startTime = performance.now();

  return new Promise((resolve) => {
    let settled = false;
    const finish = (completed) => {
      if (settled) return;
      settled = true;
      d.rampId = null;
      d.rampCancel = null;
      resolve(completed);
    };

    d.rampCancel = () => finish(false);

    const step = (now) => {
      if (settled) return;
      const t = clamp((now - startTime) / ms, 0, 1);
      const eased = Math.cos(t * Math.PI * 0.5);
      d.audio.volume = clamp(startVol * eased, 0, 1);

      if (t >= 1) {
        d.audio.volume = 0;
        if (pauseOnEnd && !d.audio.paused) {
          d.audio.pause();
        }
        finish(true);
      } else {
        d.rampId = requestAnimationFrame(step);
      }
    };

    d.rampId = requestAnimationFrame(step);
  });
}

function removeGestureRecoveryListeners(ctrl) {
  if (!ctrl || !ctrl.gestureListenersInstalled || !ctrl.onGlobalFirstGesture) return;
  document.removeEventListener('pointerdown', ctrl.onGlobalFirstGesture, true);
  document.removeEventListener('keydown', ctrl.onGlobalFirstGesture, true);
  ctrl.gestureListenersInstalled = false;
  ctrl.onGlobalFirstGesture = null;
}

function installGestureRecoveryListeners(ctrl) {
  if (typeof document === 'undefined' || !ctrl || ctrl.disposed || ctrl.gestureListenersInstalled) return;

  ctrl.onGlobalFirstGesture = (event) => {
    if (ctrl.disposed) return;
    // Let #openGiftBtn transition straight into Portrait music, and let music player buttons handle themselves
    const target = event.target;
    if (target && target.closest && (target.closest('#openGiftBtn') || target.closest('#musicPlayerRoot'))) {
      removeGestureRecoveryListeners(ctrl);
      return;
    }
    removeGestureRecoveryListeners(ctrl);
    if (ctrl.awaitingGesture && !ctrl.isPlaying && !ctrl.userPaused) {
      playMusic();
    }
  };

  ctrl.gestureListenersInstalled = true;
  document.addEventListener('pointerdown', ctrl.onGlobalFirstGesture, true);
  document.addEventListener('keydown', ctrl.onGlobalFirstGesture, true);
}

/**
 * Cleanly transitions to `nextTrack`:
 * 1) Fades out & completely stops any playing audio (zero overlap!)
 * 2) Streams directly via HTTP 206 byte ranges (Vercel/CDN) for instant seeking;
 *    automatically falls back to cached Blob URL only on servers lacking byte-range support
 * 3) Plays with smooth fade-in
 */
export async function crossfadeTracks(nextTrack, durationMs, options = {}) {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed || !nextTrack || !nextTrack.src) return false;

  const mySeq = ++ctrl.opSeq;
  const deck = getActiveDeck(ctrl);
  const fadeOutMs = typeof durationMs === 'number' ? Math.min(durationMs, 550) : ctrl.settings.fadeOutMs;
  const fadeInMs = typeof durationMs === 'number' ? durationMs : ctrl.settings.fadeInMs;

  const isSameLoaded =
    deck.track &&
    deck.track.resolvedSrc === nextTrack.resolvedSrc &&
    deck.track.start === nextTrack.start &&
    deck.track.end === nextTrack.end;

  if (isSameLoaded && !options.forceRestart && !deck.audio.paused && !ctrl.sectionCompleted) {
    ctrl.currentTrack = nextTrack;
    ctrl.isLoadingTrack = false;
    ctrl.statusMessage = '';
    notifyListeners(ctrl);
    return true;
  }

  ctrl.isLoadingTrack = true;
  ctrl.sectionCompleted = false;
  ctrl.musicUnavailable = false;
  ctrl.userStopped = false;
  ctrl.userPaused = false;
  notifyListeners(ctrl);

  // Step 1: Completely stop any active audio first (never overlap!)
  if (!deck.audio.paused && deck.audio.volume > 0.002) {
    await fadeMusicOut(deck, fadeOutMs, { pauseOnEnd: true });
  } else {
    cancelDeckRamp(deck);
    deck.audio.pause();
    deck.audio.volume = 0;
  }

  if (mySeq !== ctrl.opSeq || ctrl.disposed) return false;

  // Step 2: Load source (prefer direct HTTP 206 streaming for instant playback on Vercel/CDN;
  // use Blob URL cache only if server lacks byte-range support or Blob is already cached)
  deck.endFadeTriggered = false;
  deck.finishingEnd = false;
  deck.track = nextTrack;
  ctrl.currentTrack = nextTrack;

  const directUrl = nextTrack.encodedSrc || nextTrack.src;
  const cachedBlob = ctrl.blobUrlCache.get(nextTrack.resolvedSrc);
  let targetSrc = directUrl;

  if (cachedBlob && cachedBlob.blobUrl) {
    targetSrc = cachedBlob.blobUrl;
  } else if (!ctrl.serverSupportsRanges && (nextTrack.start || 0) > 0) {
    const resolved = await resolvePlayableSrc(ctrl, nextTrack);
    if (mySeq !== ctrl.opSeq || ctrl.disposed) return false;
    if (resolved.failed || !resolved.url) {
      deck.track = null;
      handleTrackLoadFailure(ctrl, nextTrack, `HTTP ${resolved.status || 'fetch error'}`);
      return false;
    }
    targetSrc = resolved.url;
  }

  const currentLoadedKey = deck.audio.dataset.loadedKey || '';
  const nextKey = nextTrack.resolvedSrc;
  if (currentLoadedKey !== nextKey || !deck.audio.src || deck.audio.src.startsWith('data:')) {
    deck.audio.src = targetSrc;
    deck.audio.dataset.loadedKey = nextKey;
    deck.audio.load();
  }

  await seekAudioReliably(deck.audio, nextTrack.start || 0);
  if (mySeq !== ctrl.opSeq || ctrl.disposed) return false;

  // Step 3: Start playback & fade in smoothly
  deck.audio.volume = 0;
  try {
    await deck.audio.play();
  } catch (err) {
    if (mySeq !== ctrl.opSeq || ctrl.disposed) return false;
    ctrl.isLoadingTrack = false;

    if (err && err.name === 'NotAllowedError') {
      ctrl.awaitingGesture = true;
      ctrl.isPlaying = false;
      ctrl.statusMessage = 'Tap anywhere for music';
      installGestureRecoveryListeners(ctrl);
      notifyListeners(ctrl);
      return false;
    }

    deck.track = null;
    deck.audio.removeAttribute('src');
    delete deck.audio.dataset.loadedKey;
    handleTrackLoadFailure(ctrl, nextTrack, err?.message || 'Playback failed');
    return false;
  }

  if (mySeq !== ctrl.opSeq || ctrl.disposed) {
    deck.audio.pause();
    return false;
  }

  // Verify seek position held after play(); if a non-range dev server (e.g. python http.server)
  // snapped currentTime back to 0, switch seamlessly to a cached Blob URL!
  if ((nextTrack.start || 0) > 0.5 && deck.audio.currentTime < (nextTrack.start || 0) - 0.8) {
    try {
      deck.audio.currentTime = nextTrack.start;
    } catch {
      // ignore
    }
    await new Promise((r) => setTimeout(r, 60));
    if (mySeq !== ctrl.opSeq || ctrl.disposed) return false;

    if (deck.audio.currentTime < (nextTrack.start || 0) - 0.8) {
      ctrl.serverSupportsRanges = false;
      deck.audio.pause();
      const resolved = await resolvePlayableSrc(ctrl, nextTrack);
      if (mySeq !== ctrl.opSeq || ctrl.disposed) return false;
      if (resolved.failed || !resolved.url) {
        deck.track = null;
        handleTrackLoadFailure(ctrl, nextTrack, `HTTP ${resolved.status || 'fetch error'}`);
        return false;
      }
      deck.audio.src = resolved.url;
      deck.audio.dataset.loadedKey = nextKey;
      deck.audio.load();
      await seekAudioReliably(deck.audio, nextTrack.start || 0);
      if (mySeq !== ctrl.opSeq || ctrl.disposed) return false;
      deck.audio.volume = 0;
      try {
        await deck.audio.play();
      } catch (err) {
        ctrl.isLoadingTrack = false;
        if (err && err.name === 'NotAllowedError') {
          ctrl.awaitingGesture = true;
          ctrl.isPlaying = false;
          ctrl.statusMessage = 'Tap anywhere for music';
          installGestureRecoveryListeners(ctrl);
          notifyListeners(ctrl);
          return false;
        }
        handleTrackLoadFailure(ctrl, nextTrack, err?.message || 'Playback failed');
        return false;
      }
    }
  }

  removeGestureRecoveryListeners(ctrl);
  ctrl.isLoadingTrack = false;
  ctrl.isPlaying = true;
  ctrl.userEnabled = true;
  ctrl.awaitingGesture = false;
  ctrl.musicUnavailable = false;
  ctrl.statusMessage = '';
  savePrefs(ctrl);
  const targetVol = getEffectiveVolume(ctrl, nextTrack);
  notifyListeners(ctrl);

  await fadeMusicIn(deck, targetVol, fadeInMs);
  return true;
}

/**
 * Smoothly fades out & completely stops audio during page transitions.
 */
export async function stopMusicGracefully(fadeMs) {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed) return;
  ctrl.opSeq++;
  const deck = getActiveDeck(ctrl);
  ctrl.isLoadingTrack = false;
  ctrl.isPlaying = false;
  notifyListeners(ctrl);
  await fadeMusicOut(deck, typeof fadeMs === 'number' ? fadeMs : ctrl.settings.fadeOutMs, {
    pauseOnEnd: true,
  });
}

/**
 * Explicit visitor stop/skip action (distinct from Pause) — stops current music cleanly
 * and allows navigation to continue without trapping the visitor.
 */
export async function stopCurrentTrack() {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed) return false;
  ctrl.opSeq++;
  const deck = getActiveDeck(ctrl);
  ctrl.isLoadingTrack = false;
  ctrl.isPlaying = false;
  ctrl.userPaused = false;
  ctrl.userStopped = true;
  ctrl.statusMessage = 'Music stopped';
  notifyListeners(ctrl);
  await fadeMusicOut(deck, 300, { pauseOnEnd: true });
  return true;
}

export async function initializeMusic(options = {}) {
  const ctrl = getCtrl();
  if (!ctrl) return null;

  if (options.initialPageId) {
    ctrl.currentPageId = options.initialPageId;
  }

  const applyParsed = (parsed) => {
    ctrl.settings = parsed.settings;
    ctrl.playlists = parsed.playlists;
    ctrl.pageModes = parsed.pageModes;
    ctrl.failedUrls.clear();
    const prefs = loadSavedPrefs();
    ctrl.userVolumeOverride = prefs.userVolumeOverride;
    ctrl.muted = prefs.muted;
    ctrl.userEnabled = prefs.userEnabled;
    const initialTrack = (ctrl.playlists[ctrl.currentPageId] || [])[0] || null;
    ctrl.volume = getTargetVolumeForTrack(ctrl, initialTrack);
    ctrl.initialized = true;
  };

  if (options.manifest && typeof options.manifest === 'object') {
    applyParsed(parseManifest(options.manifest));
    if (options.mountUI !== false) ensureFloatingPlayerMounted(ctrl);
    setPlayerTheme(ctrl.currentPageId);
    notifyListeners(ctrl);
    return buildStateSnapshot(ctrl);
  }

  if (ctrl.initialized) {
    if (options.mountUI !== false) ensureFloatingPlayerMounted(ctrl);
    setPlayerTheme(ctrl.currentPageId);
    notifyListeners(ctrl);
    return buildStateSnapshot(ctrl);
  }

  if (ctrl.initPromise) {
    await ctrl.initPromise;
    if (options.mountUI !== false) ensureFloatingPlayerMounted(ctrl);
    return buildStateSnapshot(ctrl);
  }

  ctrl.manifestUrl = options.manifestUrl || DEFAULT_MANIFEST_URL;

  ctrl.initPromise = (async () => {
    try {
      const resp = await fetch(ctrl.manifestUrl, { cache: 'no-cache' });
      if (resp.ok) {
        const json = await resp.json();
        applyParsed(parseManifest(json));
      } else {
        applyParsed(parseManifest(null));
      }
    } catch {
      applyParsed(parseManifest(null));
    }

    ctrl.initPromise = null;
    if (options.mountUI !== false) ensureFloatingPlayerMounted(ctrl);
    setPlayerTheme(ctrl.currentPageId);
    notifyListeners(ctrl);
    return buildStateSnapshot(ctrl);
  })();

  return ctrl.initPromise;
}

export async function loadPlaylist(pageId, options = {}) {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed) return null;

  if (!ctrl.initialized) {
    await initializeMusic({ initialPageId: pageId });
  }

  const targetPage = Object.prototype.hasOwnProperty.call(ctrl.playlists, pageId)
    ? pageId
    : 'landing';

  const isSamePage = ctrl.currentPageId === targetPage;
  ctrl.currentPageId = targetPage;
  setPlayerTheme(targetPage);

  const pageTracks = ctrl.playlists[targetPage] || [];

  if (options.autoStart) {
    ctrl.userEnabled = true;
    ctrl.userPaused = false;
    savePrefs(ctrl);
  }

  // Attempt automatic playback on every page (including Landing); if the browser blocks
  // autoplay before visitor interaction, crossfadeTracks catches NotAllowedError cleanly
  // and unlocks playback on the visitor's very first click/tap!
  const shouldPlayNow = Boolean(options.autoStart || !ctrl.userPaused);

  // Already on this exact page with an active track — do not restart unnecessarily
  if (
    isSamePage &&
    !options.forceReload &&
    ctrl.activePlaylistPageId === targetPage &&
    ctrl.currentTrack &&
    !ctrl.musicUnavailable
  ) {
    if (options.autoStart && !ctrl.isPlaying) {
      await playMusic();
    } else {
      notifyListeners(ctrl);
    }
    return buildStateSnapshot(ctrl);
  }

  // Reset per-chapter completion flags when entering a chapter
  ctrl.sectionCompleted = false;
  ctrl.musicUnavailable = false;
  ctrl.userStopped = false;

  if (pageTracks.length > 0) {
    const startIdx = pickNextIndex(ctrl, targetPage, -1, 1);
    const nextTrack = pageTracks[startIdx];
    ctrl.activePlaylistPageId = targetPage;
    ctrl.currentTrackIndex = startIdx;
    ctrl.volume = getTargetVolumeForTrack(ctrl, nextTrack);

    if (shouldPlayNow) {
      await crossfadeTracks(nextTrack, undefined, { forceRestart: Boolean(options.forceReload) });
    } else {
      const deck = getActiveDeck(ctrl);
      if (!deck.audio.paused) {
        await fadeMusicOut(deck, ctrl.settings.fadeOutMs, { pauseOnEnd: true });
      }
      ctrl.currentTrack = nextTrack;
      ctrl.isPlaying = false;
      ctrl.isLoadingTrack = false;
      ctrl.statusMessage = '';
      notifyListeners(ctrl);
    }
    return buildStateSnapshot(ctrl);
  }

  // Empty chapter playlist: stop previous audio cleanly & allow navigation
  const deck = getActiveDeck(ctrl);
  if (!deck.audio.paused) {
    ctrl.isPlaying = false;
    ctrl.isLoadingTrack = false;
    ctrl.musicUnavailable = true;
    ctrl.statusMessage = targetPage === 'blessings' ? 'Peaceful silence' : '';
    notifyListeners(ctrl);
    await fadeMusicOut(deck, ctrl.settings.fadeOutMs, { pauseOnEnd: true });
  } else {
    ctrl.currentTrack = null;
    ctrl.activePlaylistPageId = targetPage;
    ctrl.currentTrackIndex = -1;
    ctrl.isPlaying = false;
    ctrl.isLoadingTrack = false;
    ctrl.musicUnavailable = true;
    ctrl.statusMessage = '';
    notifyListeners(ctrl);
  }
  return buildStateSnapshot(ctrl);
}

export async function playMusic() {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed) return false;

  if (!ctrl.initialized) {
    await initializeMusic();
  }

  ctrl.userEnabled = true;
  ctrl.userPaused = false;
  ctrl.userStopped = false;
  savePrefs(ctrl);

  const deck = getActiveDeck(ctrl);

  if (ctrl.sectionCompleted && ctrl.currentTrack) {
    return replayMusicSection();
  }

  if (
    ctrl.currentTrack &&
    deck.track &&
    deck.track.resolvedSrc === ctrl.currentTrack.resolvedSrc &&
    !ctrl.sectionCompleted
  ) {
    if (!deck.audio.paused) {
      ctrl.isPlaying = true;
      await fadeMusicIn(deck, getEffectiveVolume(ctrl, ctrl.currentTrack), ctrl.settings.fadeInMs);
      notifyListeners(ctrl);
      return true;
    }

    const startSec = ctrl.currentTrack.start || 0;
    const endSec = ctrl.currentTrack.end;
    if (deck.audio.currentTime < startSec - 0.2 || (endSec && deck.audio.currentTime >= endSec - 0.3)) {
      await seekAudioReliably(deck.audio, startSec);
    }

    deck.endFadeTriggered = false;
    deck.finishingEnd = false;
    deck.audio.volume = 0;
    try {
      await deck.audio.play();
      ctrl.isPlaying = true;
      ctrl.awaitingGesture = false;
      ctrl.musicUnavailable = false;
      ctrl.statusMessage = '';
      notifyListeners(ctrl);
      await fadeMusicIn(deck, getEffectiveVolume(ctrl, ctrl.currentTrack), ctrl.settings.fadeInMs);
      return true;
    } catch (err) {
      if (err && err.name === 'NotAllowedError') {
        ctrl.awaitingGesture = true;
        ctrl.isPlaying = false;
        ctrl.statusMessage = 'Tap play for music';
        notifyListeners(ctrl);
        return false;
      }
      handleTrackLoadFailure(ctrl, ctrl.currentTrack, err?.message || 'Resume failed');
      return false;
    }
  }

  let targetTrack = ctrl.currentTrack;
  if (!targetTrack) {
    const list = ctrl.playlists[ctrl.currentPageId] || [];
    if (list.length > 0) {
      const idx = pickNextIndex(ctrl, ctrl.currentPageId, -1, 1);
      ctrl.activePlaylistPageId = ctrl.currentPageId;
      ctrl.currentTrackIndex = idx;
      targetTrack = list[idx];
    }
  }

  if (!targetTrack) {
    ctrl.isPlaying = false;
    ctrl.musicUnavailable = true;
    ctrl.statusMessage = 'No music for this chapter';
    notifyListeners(ctrl);
    return false;
  }

  return crossfadeTracks(targetTrack, ctrl.settings.fadeInMs, { forceRestart: true });
}

export async function replayMusicSection() {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed) return false;

  if (!ctrl.initialized) {
    await initializeMusic();
  }

  const list = ctrl.playlists[ctrl.currentPageId] || [];
  const track = ctrl.currentTrack || list[0] || null;
  if (!track) return false;

  ctrl.userEnabled = true;
  ctrl.userPaused = false;
  ctrl.userStopped = false;
  ctrl.sectionCompleted = false;
  savePrefs(ctrl);

  return crossfadeTracks(track, Math.min(700, ctrl.settings.fadeInMs), { forceRestart: true });
}

export async function pauseMusic(options = {}) {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed) return false;

  ctrl.opSeq++;
  const deck = getActiveDeck(ctrl);
  ctrl.isLoadingTrack = false;
  ctrl.isPlaying = false;
  ctrl.userPaused = true; // Explicitly distinct from sectionCompleted!
  ctrl.statusMessage = 'Paused';
  notifyListeners(ctrl);

  const ms = typeof options.fadeMs === 'number' ? options.fadeMs : Math.min(420, ctrl.settings.fadeOutMs);
  await fadeMusicOut(deck, ms, { pauseOnEnd: true });
  return true;
}

export async function toggleMusic() {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed) return false;

  if (ctrl.isPlaying) {
    await pauseMusic();
    return false;
  }
  return playMusic();
}

export function setMusicVolume(volume) {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed) return 0;

  const v = clamp(Number(volume), 0, 1);
  if (!Number.isFinite(v)) return ctrl.volume;

  ctrl.userVolumeOverride = v;
  ctrl.volume = v;
  if (v > 0 && ctrl.muted) {
    ctrl.muted = false;
  }
  savePrefs(ctrl);

  const deck = getActiveDeck(ctrl);
  if (deck && !deck.audio.paused) {
    cancelDeckRamp(deck);
    deck.audio.volume = getEffectiveVolume(ctrl);
  }

  notifyListeners(ctrl);
  return ctrl.volume;
}

export function toggleMute() {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed) return false;

  ctrl.muted = !ctrl.muted;
  savePrefs(ctrl);

  const deck = getActiveDeck(ctrl);
  if (deck && !deck.audio.paused) {
    cancelDeckRamp(deck);
    deck.audio.volume = getEffectiveVolume(ctrl);
  }

  notifyListeners(ctrl);
  return ctrl.muted;
}

export async function playNextTrack(options = {}) {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed) return false;

  const pid = ctrl.activePlaylistPageId || ctrl.currentPageId;
  const list = ctrl.playlists[pid] || [];
  if (list.length === 0) return false;
  if (list.length === 1) return replayMusicSection();

  const nextIdx = pickNextIndex(ctrl, pid, ctrl.currentTrackIndex, 1);
  if (nextIdx < 0) return false;

  ctrl.activePlaylistPageId = pid;
  ctrl.currentTrackIndex = nextIdx;
  const nextTrack = list[nextIdx];

  if (ctrl.isPlaying || options.autoAdvance || options.skipFailed) {
    return crossfadeTracks(nextTrack, undefined, { forceRestart: true });
  }

  ctrl.currentTrack = nextTrack;
  notifyListeners(ctrl);
  return true;
}

export async function playPreviousTrack() {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed) return false;

  const pid = ctrl.activePlaylistPageId || ctrl.currentPageId;
  const list = ctrl.playlists[pid] || [];
  if (list.length === 0) return false;
  if (list.length === 1) return replayMusicSection();

  const prevIdx = pickNextIndex(ctrl, pid, ctrl.currentTrackIndex, -1);
  if (prevIdx < 0) return false;

  ctrl.activePlaylistPageId = pid;
  ctrl.currentTrackIndex = prevIdx;
  const prevTrack = list[prevIdx];

  if (ctrl.isPlaying) {
    return crossfadeTracks(prevTrack, undefined, { forceRestart: true });
  }

  ctrl.currentTrack = prevTrack;
  notifyListeners(ctrl);
  return true;
}

export function setPlaybackMode(mode) {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed) return;
  if (mode === 'sequential' || mode === 'random') {
    ctrl.settings.playbackMode = mode;
    notifyListeners(ctrl);
  }
}

export function unlockAudioGesture() {
  const ctrl = getCtrl();
  if (!ctrl || ctrl.disposed) return;
  removeGestureRecoveryListeners(ctrl);
  ctrl.userEnabled = true;
  ctrl.userPaused = false;
  ctrl.awaitingGesture = false;
  savePrefs(ctrl);

  const deck = getActiveDeck(ctrl);
  if (deck && deck.audio && deck.audio.paused) {
    deck.audio.volume = 0;
    if (!deck.audio.src) {
      const silentWav = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
      deck.audio.src = silentWav;
    }
    deck.audio.play().then(() => {
      if (!ctrl.isPlaying) deck.audio.pause();
    }).catch(() => {});
  }
}

export async function startMusicFromUserGesture(targetPageId) {
  unlockAudioGesture();
  return loadPlaylist(targetPageId, { autoStart: true });
}

export function setPlayerTheme(pageId) {
  const ctrl = getCtrl();
  if (!ctrl || !ctrl.ui || !ctrl.ui.root) return;
  const theme = GOLD_THEME_PAGES.has(pageId) ? 'gold' : 'rose';
  ctrl.ui.root.setAttribute('data-theme', theme);
}

export function onMusicStateChange(listener) {
  const ctrl = getCtrl();
  if (!ctrl || typeof listener !== 'function') return () => {};
  ctrl.listeners.add(listener);
  return () => ctrl.listeners.delete(listener);
}

export function getMusicState() {
  const ctrl = getCtrl();
  return ctrl ? buildStateSnapshot(ctrl) : null;
}

export function disposeMusic() {
  if (typeof window === 'undefined') return;
  const ctrl = window[SINGLETON_KEY];
  if (!ctrl) return;

  ctrl.disposed = true;
  ctrl.opSeq++;
  ctrl.isPlaying = false;
  removeGestureRecoveryListeners(ctrl);

  if (ctrl.boundaryIntervalId !== null) {
    clearInterval(ctrl.boundaryIntervalId);
    ctrl.boundaryIntervalId = null;
  }

  ctrl.decks.forEach((deck) => {
    cancelDeckRamp(deck);
    try {
      deck.audio.pause();
      deck.audio.removeEventListener('ended', deck.onEnded);
      deck.audio.removeEventListener('timeupdate', deck.onTimeUpdate);
      deck.audio.removeEventListener('error', deck.onError);
      deck.audio.removeAttribute('src');
      deck.audio.load();
    } catch {
      // Ignore teardown quirks
    }
    deck.track = null;
  });

  if (ctrl.blobUrlCache) {
    ctrl.blobUrlCache.forEach((entry) => {
      if (entry && entry.blobUrl) {
        try {
          URL.revokeObjectURL(entry.blobUrl);
        } catch {
          // ignore
        }
      }
    });
    ctrl.blobUrlCache.clear();
  }

  if (ctrl.ui && ctrl.ui.root && ctrl.ui.root.parentNode) {
    ctrl.ui.root.parentNode.removeChild(ctrl.ui.root);
  }
  ctrl.ui = null;
  ctrl.listeners.clear();
  delete window[SINGLETON_KEY];
}

/* ==========================================================================
   Minimal Floating Music Player UI (Single Persistent Instance)
   ========================================================================== */

const ICONS = Object.freeze({
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.6-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7V5Zm6.5 0H17v14h-3.5V5Z"/></svg>',
  replay: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5V2.21a.5.5 0 0 0-.85-.36L7.35 5.65a.5.5 0 0 0 0 .7l3.8 3.8a.5.5 0 0 0 .85-.36V7a5 5 0 1 1-4.58 7.01 1 1 0 1 0-1.84.8A7 7 0 1 0 12 5Z"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h2v12H6V6Zm3.5 6 8.5 6V6l-8.5 6Z"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 6h2v12h-2V6ZM6 18l8.5-6L6 6v12Z"/></svg>',
  volOn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Zm11.5 3a3.5 3.5 0 0 0-2-3.16v6.32a3.5 3.5 0 0 0 2-3.16Zm-2-7.5v2.06a6 6 0 0 1 0 10.88v2.06a8 8 0 0 0 0-15Z"/></svg>',
  volMute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Zm13.59 3 2.7-2.7-1.41-1.42L16.17 10.6l-2.7-2.71-1.42 1.41L14.76 12l-2.71 2.7 1.42 1.42 2.7-2.71 2.71 2.71 1.41-1.42L17.59 12Z"/></svg>',
  expand: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6 1.41 1.41Z"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41Z"/></svg>',
});

function ensureFloatingPlayerMounted(ctrl) {
  if (typeof document === 'undefined' || !document.body) return;

  const existing = document.getElementById('musicPlayerRoot');
  if (existing && ctrl.ui && ctrl.ui.root === existing) return;
  if (existing) existing.remove();

  const root = document.createElement('aside');
  root.id = 'musicPlayerRoot';
  root.className = 'music-player-root';
  root.setAttribute('aria-label', 'Background music player');
  root.setAttribute('data-theme', GOLD_THEME_PAGES.has(ctrl.currentPageId) ? 'gold' : 'rose');

  root.innerHTML = `
    <div class="music-player-bar" role="region" aria-label="Music controls">
      <div class="music-primary-row">
        <div class="music-eq" aria-hidden="true">
          <span class="music-eq-bar"></span>
          <span class="music-eq-bar"></span>
          <span class="music-eq-bar"></span>
        </div>
        <div class="music-controls">
          <button type="button" class="mp-icon-btn" data-mp="prev" aria-label="Previous song" title="Previous song">${ICONS.prev}</button>
          <button type="button" class="mp-icon-btn mp-icon-btn--play" data-mp="toggle" aria-label="Play music" title="Play / Pause">${ICONS.play}</button>
          <button type="button" class="mp-icon-btn music-replay-desktop" data-mp="replay" aria-label="Replay music section" title="Replay music">${ICONS.replay}</button>
          <button type="button" class="mp-icon-btn" data-mp="next" aria-label="Next song" title="Next song">${ICONS.next}</button>
        </div>
        <div class="music-meta" data-mp="meta">
          <span class="music-track-title" data-mp="title">Birthday Music</span>
          <span class="music-track-sub" data-mp="sub">Welcome</span>
        </div>
        <button type="button" class="mp-icon-btn music-expand-btn" data-mp="expand" aria-label="Expand music controls" aria-expanded="false" title="Volume & replay">${ICONS.expand}</button>
        <button type="button" class="mp-icon-btn music-collapse-btn" data-mp="collapse" aria-label="Collapse music controls" title="Collapse">${ICONS.close}</button>
      </div>
      <div class="music-extra-row" aria-label="Volume and replay controls">
        <button type="button" class="mp-icon-btn music-replay-mobile" data-mp="replay-mobile" aria-label="Replay music section" title="Replay music">${ICONS.replay}</button>
        <div class="music-volume-wrap">
          <button type="button" class="mp-icon-btn" data-mp="mute" aria-label="Mute music" title="Mute / Unmute">${ICONS.volOn}</button>
          <input
            type="range"
            class="music-volume-slider"
            data-mp="volume"
            min="0"
            max="100"
            step="1"
            value="${Math.round(ctrl.volume * 100)}"
            aria-label="Music volume"
          />
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(root);

  const ui = {
    root,
    prevBtn: root.querySelector('[data-mp="prev"]'),
    toggleBtn: root.querySelector('[data-mp="toggle"]'),
    replayBtn: root.querySelector('[data-mp="replay"]'),
    replayMobileBtn: root.querySelector('[data-mp="replay-mobile"]'),
    nextBtn: root.querySelector('[data-mp="next"]'),
    metaEl: root.querySelector('[data-mp="meta"]'),
    titleEl: root.querySelector('[data-mp="title"]'),
    subEl: root.querySelector('[data-mp="sub"]'),
    muteBtn: root.querySelector('[data-mp="mute"]'),
    volumeSlider: root.querySelector('[data-mp="volume"]'),
    expandBtn: root.querySelector('[data-mp="expand"]'),
    collapseBtn: root.querySelector('[data-mp="collapse"]'),
  };

  const setMobileOpen = (open) => {
    ctrl.mobileOpen = Boolean(open);
    root.classList.toggle('is-mobile-open', ctrl.mobileOpen);
    ui.expandBtn?.setAttribute('aria-expanded', ctrl.mobileOpen ? 'true' : 'false');
  };

  ui.toggleBtn.addEventListener('click', () => toggleMusic());
  ui.replayBtn.addEventListener('click', () => replayMusicSection());
  ui.replayMobileBtn.addEventListener('click', () => replayMusicSection());
  ui.prevBtn.addEventListener('click', () => playPreviousTrack());
  ui.nextBtn.addEventListener('click', () => playNextTrack());
  ui.muteBtn.addEventListener('click', () => toggleMute());
  ui.volumeSlider.addEventListener('input', (e) => setMusicVolume(Number(e.target.value) / 100));
  ui.expandBtn.addEventListener('click', () => setMobileOpen(true));
  ui.collapseBtn.addEventListener('click', () => setMobileOpen(false));
  // Tapping the short track title pill on mobile also smoothly toggles expanded controls
  ui.metaEl.addEventListener('click', () => {
    if (window.innerWidth <= 768 || window.innerHeight <= 500) {
      setMobileOpen(!ctrl.mobileOpen);
    }
  });

  ctrl.ui = ui;
  syncPlayerUI(ctrl, buildStateSnapshot(ctrl));
}

function syncPlayerUI(ctrl, snap) {
  if (!ctrl.ui || !ctrl.ui.root) return;
  const { ui } = ctrl;

  ui.root.classList.toggle('is-playing', snap.isPlaying && !snap.muted);
  ui.root.classList.toggle('is-muted', snap.muted);
  ui.root.classList.toggle('is-needs-gesture', snap.awaitingGesture && !snap.isPlaying);
  ui.root.classList.toggle('is-mobile-open', ctrl.mobileOpen);
  ui.root.setAttribute('data-theme', GOLD_THEME_PAGES.has(snap.currentPageId) ? 'gold' : 'rose');

  ui.toggleBtn.innerHTML = snap.isPlaying ? ICONS.pause : ICONS.play;
  ui.toggleBtn.setAttribute('aria-label', snap.isPlaying ? 'Pause music' : 'Play music');

  const hasMultiple = snap.activeTrackCount > 1;
  const hasAny = snap.pageTrackCount > 0 || Boolean(snap.currentTrack);

  ui.prevBtn.style.display = hasMultiple ? '' : 'none';
  ui.nextBtn.style.display = hasMultiple ? '' : 'none';
  ui.replayBtn.disabled = !hasAny;
  if (ui.replayMobileBtn) ui.replayMobileBtn.disabled = !hasAny;
  ui.toggleBtn.disabled = !hasAny;

  ui.muteBtn.innerHTML = snap.muted || snap.volume <= 0.001 ? ICONS.volMute : ICONS.volOn;
  ui.muteBtn.setAttribute('aria-label', snap.muted ? 'Unmute music' : 'Mute music');

  const sliderVal = String(Math.round((snap.muted ? 0 : snap.volume) * 100));
  if (ui.volumeSlider.value !== sliderVal) {
    ui.volumeSlider.value = sliderVal;
  }

  const chapterName = PAGE_LABELS[snap.currentPageId] || 'Birthday Gift';
  if (snap.currentTrack) {
    ui.titleEl.textContent = snap.currentTrack.title;
    ui.titleEl.title = snap.currentTrack.title;
    ui.subEl.textContent = snap.statusMessage || chapterName;
  } else {
    ui.titleEl.textContent = snap.statusMessage || 'Birthday Music';
    ui.titleEl.title = ui.titleEl.textContent;
    ui.subEl.textContent = chapterName;
  }
}

if (typeof window !== 'undefined') {
  window.__BIRTHDAY_MUSIC__ = {
    initializeMusic,
    playMusic,
    pauseMusic,
    toggleMusic,
    replayMusicSection,
    stopCurrentTrack,
    stopMusicGracefully,
    canAdvanceFromPage,
    setMusicVolume,
    toggleMute,
    loadPlaylist,
    playNextTrack,
    playPreviousTrack,
    fadeMusicIn,
    fadeMusicOut,
    crossfadeTracks,
    disposeMusic,
    getMusicState,
    onMusicStateChange,
    setPlaybackMode,
    startMusicFromUserGesture,
  };
}
