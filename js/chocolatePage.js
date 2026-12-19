/**
 * @file chocolatePage.js
 * @description Page 04 (Surprise 3 — Animated Chocolate Gift) controller.
 */

import {
  CHOCOLATE_CONFIG,
  createChocolateState,
  disposeChocolate,
  replayChocolate,
  startChocolateSurprise,
  stepChocolateToTime,
} from './chocolateAnimation.js';
import { initPageNavigation } from './navigation.js';
import {
  canAdvanceFromPage,
  getMusicState,
  onMusicStateChange,
  replayMusicSection,
} from './musicController.js';

export function mount(options = {}) {
  const canvas = document.getElementById('chocolateCanvas');
  const loader = document.getElementById('chocolateLoader');
  const revealPanel = document.getElementById('chocolateRevealPanel');
  const nextBtn = document.getElementById('readWishesBtn');
  const skipBtn = document.getElementById('skipChocolateBtn');
  const replayBtn = document.getElementById('replayChocolateBtn');

  const chocoState = createChocolateState();
  let animationDone = false;
  let unsubMusic = null;
  let disposed = false;

  function syncNextButtonVisibility() {
    if (disposed || !nextBtn) return;
    const unlocked = animationDone && canAdvanceFromPage('chocolate');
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

  function skipToCompleted() {
    if (disposed || !chocoState.assets) return;
    stepChocolateToTime(chocoState, CHOCOLATE_CONFIG.stages.messageRevealMs + 500, 40);
    showMessagePanel(true);
  }

  async function handleReplay() {
    if (disposed) return;
    showMessagePanel(false);
    const ms = getMusicState();
    if (ms && ms.userEnabled) {
      replayMusicSection();
    }
    await replayChocolate(chocoState);
  }

  function cleanup() {
    if (disposed) return;
    disposed = true;
    if (typeof unsubMusic === 'function') {
      unsubMusic();
      unsubMusic = null;
    }
    disposeChocolate(chocoState);
    window.removeEventListener('beforeunload', cleanup);
  }

  initPageNavigation('chocolate', {
    onBeforeLeave: cleanup,
    fromSpaNavigation: Boolean(options.fromSpaNavigation),
  });

  unsubMusic = onMusicStateChange(() => syncNextButtonVisibility());
  syncNextButtonVisibility();

  window.addEventListener('beforeunload', cleanup);
  skipBtn?.addEventListener('click', skipToCompleted);
  replayBtn?.addEventListener('click', handleReplay);

  const readyPromise = (async () => {
    try {
      await startChocolateSurprise(chocoState, canvas, {
        onMessageReveal() {
          showMessagePanel(true);
        },
      });
      if (disposed) {
        disposeChocolate(chocoState);
        return;
      }
      loader?.classList.remove('is-visible');
    } catch (err) {
      if (disposed) return;
      console.error('[Chocolate Page] Failed to load chocolate assets:', err);
      if (loader) {
        const txt = loader.querySelector('.page-loader-text');
        if (txt) txt.textContent = 'Unable to load chocolate surprise.';
      }
    }
  })();

  window.__CHOCOLATE_PAGE__ = {
    ready: readyPromise,
    getState: () => chocoState,
    skipToCompleted,
    replay: handleReplay,
    cleanup,
  };

  return cleanup;
}

if (!window.__GIFT_SPA_MANAGED__) {
  mount();
}
