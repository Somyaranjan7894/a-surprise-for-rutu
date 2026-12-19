/**
 * @file navigation.js
 * @description Lightweight History API multi-page router + persistent audio shell
 * coordinator for RutuPrajna's six-chapter birthday gift website.
 *
 * Preserves all six standalone HTML routes (direct URL access, refresh, subpath hosting,
 * and Browser Back/Forward) while swapping only `#appStageRoot` and the chapter CSS
 * during normal navigation so the single background music controller stays active
 * with smooth equal-power crossfades and zero duplicate audio players.
 */

import {
  initializeMusic,
  loadPlaylist,
  startMusicFromUserGesture,
  stopMusicGracefully,
  unlockAudioGesture,
} from './musicController.js';

export const CHAPTERS = Object.freeze([
  Object.freeze({ id: 'landing', index: 1, title: 'Welcome', path: 'index.html' }),
  Object.freeze({ id: 'portrait', index: 2, title: 'ASCII Portrait', path: 'portrait.html' }),
  Object.freeze({ id: 'bouquet', index: 3, title: 'Flower Bouquet', path: 'bouquet.html' }),
  Object.freeze({ id: 'chocolate', index: 4, title: 'Chocolate Gift', path: 'chocolate.html' }),
  Object.freeze({ id: 'wishes', index: 5, title: 'Birthday Wishes', path: 'wishes.html' }),
  Object.freeze({ id: 'blessings', index: 6, title: 'Jagannath Blessings', path: 'blessings.html' }),
]);

const CHAPTER_LOADERS = {
  landing: () => import('./landingPage.js'),
  portrait: () => import('./portraitPage.js'),
  bouquet: () => import('./bouquetPage.js'),
  chocolate: () => import('./chocolatePage.js'),
  wishes: () => import('./wishesPage.js'),
  blessings: () => import('./blessingsPage.js'),
};

const STORAGE_KEY = 'rutuprajna_birthday_progress_v1';

let isTransitioning = false;
let activeChapterId = null;
let activeCleanup = null;
let globalBindingsInstalled = false;
let navSeq = 0;

/**
 * Checks whether the user prefers reduced motion.
 *
 * @returns {boolean}
 */
export function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Resolves a CHAPTER entry from a relative href or full pathname.
 *
 * @param {string} hrefOrPath
 * @returns {object}
 */
export function resolveChapterFromPath(hrefOrPath) {
  const clean = String(hrefOrPath || '')
    .split('?')[0]
    .split('#')[0]
    .replace(/\/+$/, '');
  const segment = clean.split('/').pop() || 'index.html';
  return (
    CHAPTERS.find((c) => c.path === segment || c.id === segment) ||
    CHAPTERS[0]
  );
}

/**
 * Loads persisted chapter visit state from sessionStorage safely.
 *
 * @returns {{ visited: string[], current: string }}
 */
export function loadProgress() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.visited)) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage restriction errors in private browsing
  }
  return { visited: [], current: 'landing' };
}

/**
 * Records that the recipient has visited a chapter.
 *
 * @param {string} chapterId
 */
export function markChapterVisited(chapterId) {
  const progress = loadProgress();
  if (!progress.visited.includes(chapterId)) {
    progress.visited.push(chapterId);
  }
  progress.current = chapterId;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage restriction errors
  }
  return progress;
}

function renderProgressDots(currentChapter, progress) {
  const dotsRoot = document.getElementById('chapterProgressDots');
  if (!dotsRoot) return;
  dotsRoot.innerHTML = '';
  CHAPTERS.forEach((ch) => {
    const dot = document.createElement('span');
    dot.className = 'chapter-dot';
    if (ch.id === currentChapter.id) {
      dot.classList.add('is-current');
      dot.setAttribute('aria-current', 'step');
    } else if (progress.visited.includes(ch.id) || ch.index < currentChapter.index) {
      dot.classList.add('is-visited');
    }
    dot.title = `${ch.index} of ${CHAPTERS.length} · ${ch.title}`;
    dotsRoot.appendChild(dot);
  });
}

function swapPageStylesheet(nextHref) {
  if (!nextHref) return Promise.resolve();
  const currentLink = document.querySelector('link[data-page-css]');
  if (currentLink && currentLink.getAttribute('href') === nextHref) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = nextHref;
    link.setAttribute('data-page-css', '');

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (currentLink && currentLink.parentNode) {
        currentLink.parentNode.removeChild(currentLink);
      }
      resolve();
    };

    link.addEventListener('load', finish, { once: true });
    link.addEventListener('error', finish, { once: true });
    // Safety fallback so a slow stylesheet never stalls transitions
    setTimeout(finish, 450);

    if (currentLink && currentLink.parentNode) {
      currentLink.parentNode.insertBefore(link, currentLink.nextSibling);
    } else {
      document.head.appendChild(link);
    }
  });
}

function runActiveCleanup() {
  if (typeof activeCleanup === 'function') {
    const fn = activeCleanup;
    activeCleanup = null;
    try {
      fn();
    } catch {
      // Never block navigation on teardown errors
    }
  }
}

/**
 * Performs a seamless History API chapter transition while keeping the single
 * background music controller active and crossfading playlists cleanly.
 *
 * @param {string} targetHref Relative HTML page URL (e.g., 'portrait.html')
 * @param {{
 *   beforeNavigate?: () => void,
 *   pushHistory?: boolean,
 *   fromUserGiftStart?: boolean
 * }} [options={}]
 */
export async function navigateToPage(targetHref, options = {}) {
  if (!targetHref) return;
  const targetChapter = resolveChapterFromPath(targetHref);
  const pushHistory = options.pushHistory !== false;

  // Same-page guard: do not restart animations or music unnecessarily
  if (targetChapter.id === activeChapterId && pushHistory) {
    if (options.fromUserGiftStart) {
      startMusicFromUserGesture(targetChapter.id);
    }
    return;
  }

  if (isTransitioning) return;
  isTransitioning = true;
  const seq = ++navSeq;

  // Synchronously unlock mobile audio gesture on OPEN YOUR GIFT click
  if (options.fromUserGiftStart) {
    unlockAudioGesture();
  }

  const stageRoot = document.getElementById('appStageRoot');
  const reduced = prefersReducedMotion();
  const fadeMs = reduced ? 50 : 280;

  // Fallback to hard navigation if this document isn't wrapped in #appStageRoot
  if (!stageRoot) {
    runActiveCleanup();
    await stopMusicGracefully(fadeMs);
    if (typeof options.beforeNavigate === 'function') {
      try {
        options.beforeNavigate();
      } catch {
        // ignore
      }
    }
    document.body.classList.add('is-page-leaving');
    setTimeout(() => {
      window.location.href = targetChapter.path;
    }, fadeMs);
    return;
  }

  // Fade out & completely stop the previous page's music in parallel with stage fade-out & HTML fetch
  const fetchPromise = fetch(targetChapter.path, { cache: 'no-cache' })
    .then((resp) => {
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return resp.text();
    });

  stageRoot.classList.add('is-stage-leaving');

  const stopAudioPromise = stopMusicGracefully(fadeMs);
  const delayPromise = new Promise((r) => setTimeout(r, fadeMs));

  let htmlText = '';
  try {
    [htmlText] = await Promise.all([fetchPromise, stopAudioPromise, delayPromise]);
  } catch {
    // Graceful fallback to normal browser navigation on fetch failure
    isTransitioning = false;
    window.location.href = targetChapter.path;
    return;
  }

  if (seq !== navSeq) {
    isTransitioning = false;
    return;
  }

  // Tear down outgoing page animations, timers, and listeners
  runActiveCleanup();
  if (typeof options.beforeNavigate === 'function') {
    try {
      options.beforeNavigate();
    } catch {
      // ignore
    }
  }

  // Parse incoming standalone HTML document
  const parsed = new DOMParser().parseFromString(htmlText, 'text/html');
  const nextStage = parsed.getElementById('appStageRoot');
  const nextCssLink = parsed.querySelector('link[data-page-css]');
  const nextCssHref = nextCssLink ? nextCssLink.getAttribute('href') : '';
  const nextTitle = parsed.title || document.title;
  const nextBodyClass = parsed.body ? parsed.body.className : '';
  const nextThemeMeta = parsed.querySelector('meta[name="theme-color"]');

  if (!nextStage) {
    isTransitioning = false;
    window.location.href = targetChapter.path;
    return;
  }

  // Load chapter stylesheet before revealing swapped DOM
  await swapPageStylesheet(nextCssHref);

  // Swap document metadata, theme class, and stage DOM (keeping #musicPlayerRoot untouched!)
  document.title = nextTitle;
  document.body.className = `${nextBodyClass} is-page-ready`.trim();
  if (nextThemeMeta) {
    const curMeta = document.querySelector('meta[name="theme-color"]');
    if (curMeta) curMeta.setAttribute('content', nextThemeMeta.getAttribute('content') || '#000000');
  }

  stageRoot.innerHTML = nextStage.innerHTML;
  window.scrollTo(0, 0);

  if (pushHistory) {
    const nextUrl = new URL(targetChapter.path, window.location.href).href;
    history.pushState({ chapterId: targetChapter.id, path: targetChapter.path }, nextTitle, nextUrl);
  }

  // Mount the incoming chapter's JS controller cleanly
  window.__GIFT_SPA_MANAGED__ = true;
  try {
    const loader = CHAPTER_LOADERS[targetChapter.id];
    if (loader) {
      const mod = await loader();
      if (mod && typeof mod.mount === 'function') {
        await mod.mount({ fromSpaNavigation: true });
      }
    }
  } catch (err) {
    console.error(`[Navigation] Failed to mount chapter "${targetChapter.id}":`, err);
  }

  // Start the incoming chapter's curated music section AFTER previous audio has completely stopped
  if (options.fromUserGiftStart) {
    startMusicFromUserGesture(targetChapter.id);
  } else {
    loadPlaylist(targetChapter.id);
  }

  requestAnimationFrame(() => {
    stageRoot.classList.remove('is-stage-leaving');
    isTransitioning = false;
  });
}

function installGlobalNavigationBindings() {
  if (globalBindingsInstalled) return;
  globalBindingsInstalled = true;

  const restoreVisible = () => {
    isTransitioning = false;
    document.body.classList.remove('is-page-leaving');
    const stageRoot = document.getElementById('appStageRoot');
    stageRoot?.classList.remove('is-stage-leaving');
    requestAnimationFrame(() => {
      document.body.classList.add('is-page-ready');
    });
  };

  window.addEventListener('pageshow', restoreVisible);

  // Global delegated click handler for all chapter navigation links
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-nav-to]');
    if (!trigger) return;
    if (trigger.disabled) return;
    // Allow Ctrl/Cmd/Shift-click to open in a new tab natively
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }

    event.preventDefault();
    const target = trigger.getAttribute('data-nav-to');
    const isOpenGiftStart = trigger.id === 'openGiftBtn' || trigger.hasAttribute('data-music-start');
    navigateToPage(target, {
      pushHistory: true,
      fromUserGiftStart: isOpenGiftStart,
    });
  });

  // Seamless Browser Back & Forward navigation without cutting off music!
  window.addEventListener('popstate', (event) => {
    const chapter =
      event.state && event.state.path
        ? resolveChapterFromPath(event.state.path)
        : resolveChapterFromPath(window.location.pathname);

    if (chapter.id === activeChapterId) {
      restoreVisible();
      return;
    }

    navigateToPage(chapter.path, { pushHistory: false });
  });
}

/**
 * Registers the active chapter with the persistent navigation & music shell.
 * Safe to call both on direct full-page load/refresh and after SPA History transitions.
 *
 * @param {string} chapterId One of CHAPTERS[].id
 * @param {{ onBeforeLeave?: () => void, fromSpaNavigation?: boolean }} [options={}]
 */
export function initPageNavigation(chapterId, options = {}) {
  const currentChapter = CHAPTERS.find((c) => c.id === chapterId) || CHAPTERS[0];
  activeChapterId = currentChapter.id;
  activeCleanup = typeof options.onBeforeLeave === 'function' ? options.onBeforeLeave : null;

  installGlobalNavigationBindings();

  // Stamp initial history state so Back to the very first page always has chapter metadata
  if (!history.state || !history.state.chapterId) {
    try {
      history.replaceState(
        { chapterId: currentChapter.id, path: currentChapter.path },
        document.title,
        window.location.href
      );
    } catch {
      // Ignore history restrictions in sandboxed iframes if any
    }
  }

  const progress = markChapterVisited(currentChapter.id);
  renderProgressDots(currentChapter, progress);

  isTransitioning = false;
  document.body.classList.remove('is-page-leaving');
  requestAnimationFrame(() => {
    document.body.classList.add('is-page-ready');
  });

  // Initialize persistent music controller & cue/load this page's playlist (never autoplays on fresh landing)
  if (!options.fromSpaNavigation) {
    initializeMusic({ initialPageId: currentChapter.id })
      .then(() => loadPlaylist(currentChapter.id))
      .catch(() => {
        // Music errors must never affect the birthday website
      });
  }

  return { currentChapter, progress };
}

if (typeof window !== 'undefined') {
  window.__BIRTHDAY_NAV__ = {
    CHAPTERS,
    navigateToPage,
    getActiveChapterId: () => activeChapterId,
  };
}
