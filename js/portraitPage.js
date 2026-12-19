/**
 * @file portraitPage.js
 * @description Page 02 (Surprise 1 — Digital ASCII Portrait) recipient experience.
 * Automatically configures the verified optimal Phase 4 settings (HIGH,
 * Bright -> Dense, Detail-Aware) with zero developer UI and plays a smooth
 * ~17.5-second cinematic character formation into RutuPrajna's exact portrait.
 */

import {
  CHARACTER_RAMPS,
  DEFAULT_SOURCE_IMAGE_PATH,
  QUALITY_PRESETS,
} from './config.js';
import {
  loadImage,
  processLoadedImage,
  releaseLoadedImage,
} from './imageProcessor.js';
import {
  applyResponsiveCanvasStyle,
  renderPortrait,
} from './asciiRenderer.js';
import {
  createAnimationState,
  disposeAnimation,
  replayAnimation,
  startFormation,
  stopAnimation,
} from './animation.js';
import { initPageNavigation } from './navigation.js';
import {
  canAdvanceFromPage,
  getMusicState,
  onMusicStateChange,
  replayMusicSection,
} from './musicController.js';

const FORMATION_DURATION_MS = 17500;

export function mount(options = {}) {
  const canvas = document.getElementById('portraitCanvas');
  const stage = document.getElementById('portraitStage');
  const loader = document.getElementById('portraitLoader');
  const progressBar = document.getElementById('portraitProgressBar');
  const progressFill = document.getElementById('portraitProgressFill');
  const revealPanel = document.getElementById('portraitRevealPanel');
  const nextBtn = document.getElementById('nextSurpriseBtn');
  const skipBtn = document.getElementById('skipPortraitBtn');
  const replayTopBtn = document.getElementById('replayPortraitTopBtn');
  const replayBtn = document.getElementById('replayPortraitBtn');

  const animState = createAnimationState({
    durationMs: FORMATION_DURATION_MS,
  });

  let loadedImage = null;
  let matrix = null;
  let lastLayout = null;
  let resizeObserver = null;
  let animationDone = false;
  let unsubMusic = null;
  let disposed = false;

  function syncNextButtonVisibility() {
    if (disposed || !nextBtn) return;
    const unlocked = animationDone && canAdvanceFromPage('portrait');
    nextBtn.classList.toggle('is-unlocked', unlocked);
    nextBtn.setAttribute('aria-hidden', unlocked ? 'false' : 'true');
    nextBtn.tabIndex = unlocked ? 0 : -1;
  }

  function getFitBounds() {
    const rect = stage ? stage.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
    const padX = window.innerWidth <= 640 ? 20 : 48;
    const padY = window.innerWidth <= 640 ? 86 : 108;
    return {
      fitWidth: Math.max(200, rect.width - padX),
      fitHeight: Math.max(240, rect.height - padY),
    };
  }

  function getRenderOptions() {
    return {
      fontSize: QUALITY_PRESETS.HIGH.fontSize,
      charSpacing: QUALITY_PRESETS.HIGH.charSpacing,
      colorIntensity: 1.0,
      mode: 'preview',
      ...getFitBounds(),
    };
  }

  function showCompletedState() {
    if (disposed) return;
    animationDone = true;
    progressBar?.classList.add('is-hidden');
    skipBtn?.classList.add('is-hidden');
    replayTopBtn?.classList.remove('is-hidden');
    if (revealPanel) {
      revealPanel.classList.add('is-visible');
      revealPanel.setAttribute('aria-hidden', 'false');
    }
    syncNextButtonVisibility();
  }

  function showAnimatingState() {
    if (disposed) return;
    animationDone = false;
    syncNextButtonVisibility();
    progressBar?.classList.remove('is-hidden');
    if (progressFill) progressFill.style.width = '0%';
    skipBtn?.classList.remove('is-hidden');
    replayTopBtn?.classList.add('is-hidden');
    if (revealPanel) {
      revealPanel.classList.remove('is-visible');
      revealPanel.setAttribute('aria-hidden', 'true');
    }
  }

  function playPortraitFormation(isReplay = false) {
    if (disposed || !matrix || !canvas) return;
    showAnimatingState();

    if (isReplay) {
      const ms = getMusicState();
      if (ms && ms.userEnabled) {
        replayMusicSection();
      }
    }

    const opts = getRenderOptions();
    const callbacks = {
      onFrame(info) {
        if (disposed) return;
        if (progressFill) {
          progressFill.style.width = `${Math.round(info.progress * 100)}%`;
        }
      },
      onComplete(summary) {
        if (disposed) return;
        lastLayout = summary.finalRenderMetrics;
        showCompletedState();
      },
    };

    animState.callbacks.onFrame = callbacks.onFrame;
    animState.callbacks.onComplete = callbacks.onComplete;

    if (isReplay && animState.particles) {
      replayAnimation(animState, { durationMs: FORMATION_DURATION_MS });
    } else {
      startFormation(animState, canvas, matrix, opts, {
        durationMs: FORMATION_DURATION_MS,
        ...callbacks,
      });
    }
  }

  function skipToFinalPortrait() {
    if (disposed || !matrix || !canvas) return;
    stopAnimation(animState, { renderFinalStatic: false });
    lastLayout = renderPortrait(canvas, matrix, getRenderOptions());
    showCompletedState();
  }

  function cleanup() {
    if (disposed) return;
    disposed = true;
    if (typeof unsubMusic === 'function') {
      unsubMusic();
      unsubMusic = null;
    }
    disposeAnimation(animState);
    releaseLoadedImage(loadedImage);
    loadedImage = null;
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    window.removeEventListener('beforeunload', cleanup);
  }

  initPageNavigation('portrait', {
    onBeforeLeave: cleanup,
    fromSpaNavigation: Boolean(options.fromSpaNavigation),
  });

  unsubMusic = onMusicStateChange(() => syncNextButtonVisibility());
  syncNextButtonVisibility();

  window.addEventListener('beforeunload', cleanup);
  skipBtn?.addEventListener('click', skipToFinalPortrait);
  replayTopBtn?.addEventListener('click', () => playPortraitFormation(true));
  replayBtn?.addEventListener('click', () => playPortraitFormation(true));

  const readyPromise = (async () => {
    try {
      loadedImage = await loadImage(DEFAULT_SOURCE_IMAGE_PATH);
      if (disposed) {
        releaseLoadedImage(loadedImage);
        loadedImage = null;
        return;
      }

      matrix = processLoadedImage(loadedImage, {
        density: QUALITY_PRESETS.HIGH.density,
        brightness: 0,
        contrast: 0,
        characterRamp: CHARACTER_RAMPS.calibratedConsolas,
        invertBrightnessMapping: true,
        preserveOriginalColor: true,
        autoDynamicRange: true,
        detailStrength: 0.55,
      });

      if (typeof ResizeObserver !== 'undefined' && stage) {
        resizeObserver = new ResizeObserver(() => {
          if (disposed) return;
          const ref = animState.layout || lastLayout;
          if (!ref) return;
          applyResponsiveCanvasStyle(
            canvas,
            ref.logicalWidth,
            ref.logicalHeight,
            getFitBounds()
          );
        });
        resizeObserver.observe(stage);
      }

      loader?.classList.remove('is-visible');
      playPortraitFormation(false);
    } catch (err) {
      if (disposed) return;
      console.error('[Portrait Page] Failed to load portrait:', err);
      if (loader) {
        const txt = loader.querySelector('.page-loader-text');
        if (txt) txt.textContent = 'Unable to load portrait.';
      }
    }
  })();

  window.__PORTRAIT_PAGE__ = {
    ready: readyPromise,
    getAnimState: () => animState,
    getMatrix: () => matrix,
    skipToFinal: skipToFinalPortrait,
    replay: () => playPortraitFormation(true),
    cleanup,
  };

  return cleanup;
}

if (!window.__GIFT_SPA_MANAGED__) {
  mount();
}
