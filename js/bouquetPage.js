/**
 * @file bouquetPage.js
 * @description Page 03 (Surprise 2 — Animated Flower Bouquet) controller.
 * Reuses the existing independent bouquetAnimation.js engine and all 9 transparent
 * botanical & butterfly layers with an unhurried ~21.5s romantic reveal choreography.
 */

import {
  createBouquetState,
  disposeBouquet,
  replayBouquet,
  startBouquetSurprise,
  stepBouquetToTime,
} from './bouquetAnimation.js';
import { initPageNavigation } from './navigation.js';
import {
  canAdvanceFromPage,
  getMusicState,
  onMusicStateChange,
  replayMusicSection,
} from './musicController.js';

const ROMANTIC_STAGES = Object.freeze({
  blackScreenEndMs: 1400,
  butterflyEnterEndMs: 5600,
  bouquetAppearEndMs: 11000,
  bloomRotateEndMs: 16600,
  butterflyOrbitEndMs: 21500,
  messageRevealMs: 21500,
});

export function mount(options = {}) {
  const canvas = document.getElementById('bouquetCanvas');
  const loader = document.getElementById('bouquetLoader');
  const revealPanel = document.getElementById('bouquetRevealPanel');
  const nextBtn = document.getElementById('openAnotherGiftBtn');
  const skipBtn = document.getElementById('skipBouquetBtn');
  const replayBtn = document.getElementById('replayBouquetBtn');

  const bouquetState = createBouquetState({
    stages: ROMANTIC_STAGES,
  });

  let animationDone = false;
  let unsubMusic = null;
  let disposed = false;

  function syncNextButtonVisibility() {
    if (disposed || !nextBtn) return;
    const unlocked = animationDone && canAdvanceFromPage('bouquet');
    nextBtn.classList.toggle('is-unlocked', unlocked);
    nextBtn.setAttribute('aria-hidden', unlocked ? 'false' : 'true');
    nextBtn.tabIndex = unlocked ? 0 : -1;
  }

  function showMessagePanel(visible) {
    if (disposed || !revealPanel) return;
    animationDone = Boolean(visible);
    revealPanel.classList.toggle('is-visible', visible);
    revealPanel.setAttribute('aria-hidden', visible ? 'false' : 'true');
    skipBtn?.classList.toggle('is-hidden', visible);
    syncNextButtonVisibility();
  }

  function skipToCompletedBouquet() {
    if (disposed || !bouquetState.assets) return;
    stepBouquetToTime(bouquetState, ROMANTIC_STAGES.messageRevealMs + 500, 40);
    showMessagePanel(true);
  }

  async function handleReplay() {
    if (disposed) return;
    showMessagePanel(false);
    const ms = getMusicState();
    if (ms && ms.userEnabled) {
      replayMusicSection();
    }
    await replayBouquet(bouquetState);
  }

  function cleanup() {
    if (disposed) return;
    disposed = true;
    if (typeof unsubMusic === 'function') {
      unsubMusic();
      unsubMusic = null;
    }
    disposeBouquet(bouquetState);
    window.removeEventListener('beforeunload', cleanup);
  }

  initPageNavigation('bouquet', {
    onBeforeLeave: cleanup,
    fromSpaNavigation: Boolean(options.fromSpaNavigation),
  });

  unsubMusic = onMusicStateChange(() => syncNextButtonVisibility());
  syncNextButtonVisibility();

  window.addEventListener('beforeunload', cleanup);
  skipBtn?.addEventListener('click', skipToCompletedBouquet);
  replayBtn?.addEventListener('click', handleReplay);

  const readyPromise = (async () => {
    try {
      await startBouquetSurprise(bouquetState, canvas, {
        onMessageReveal() {
          showMessagePanel(true);
        },
      });
      if (disposed) {
        disposeBouquet(bouquetState);
        return;
      }
      loader?.classList.remove('is-visible');
    } catch (err) {
      if (disposed) return;
      console.error('[Bouquet Page] Failed to load bouquet:', err);
      if (loader) {
        const txt = loader.querySelector('.page-loader-text');
        if (txt) txt.textContent = 'Unable to load bouquet assets.';
      }
    }
  })();

  window.__BOUQUET_PAGE__ = {
    ready: readyPromise,
    getState: () => bouquetState,
    skipToCompleted: skipToCompletedBouquet,
    replay: handleReplay,
    cleanup,
  };

  return cleanup;
}

if (!window.__GIFT_SPA_MANAGED__) {
  mount();
}
