/**
 * @file wishesPage.js
 * @description Page 05 (Personal Birthday Wishes) controller.
 * Gently reveals RutuPrajna's handwritten-feel birthday letter paragraph by paragraph
 * over a soft floating warm bokeh & rose-petal Canvas backdrop.
 */

import { initPageNavigation, prefersReducedMotion } from './navigation.js';
import { canAdvanceFromPage, onMusicStateChange } from './musicController.js';

export function mount(options = {}) {
  const canvas = document.getElementById('wishesCanvas');
  const ctx = canvas ? canvas.getContext('2d') : null;
  const revealBtn = document.getElementById('revealAllWishesBtn');
  const nextBtn = document.getElementById('receiveBlessingsBtn');
  const steps = Array.from(document.querySelectorAll('.letter-step'));

  const reduced = prefersReducedMotion();
  let rafId = null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let elapsed = 0;
  let lastTs = 0;
  let paused = false;
  let letterRevealed = false;
  let unsubMusic = null;
  let disposed = false;
  const timers = [];

  function syncNextButtonVisibility() {
    if (disposed || !nextBtn) return;
    const unlocked = letterRevealed && canAdvanceFromPage('wishes');
    nextBtn.classList.toggle('is-unlocked', unlocked);
    nextBtn.setAttribute('aria-hidden', unlocked ? 'false' : 'true');
    nextBtn.tabIndex = unlocked ? 0 : -1;
  }

  const bokeh = Array.from({ length: 28 }, (_, i) => ({
    x: Math.random(),
    y: Math.random(),
    r: 1.4 + Math.random() * 4.5,
    vy: 0.006 + Math.random() * 0.012,
    phase: Math.random() * Math.PI * 2,
    warm: i % 2 === 0,
    alpha: 0.1 + Math.random() * 0.24,
  }));

  function resize() {
    if (!canvas || disposed) return;
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }

  function render(ts) {
    if (paused || disposed || !ctx) return;
    const dt = lastTs ? Math.min(0.05, (ts - lastTs) * 0.001) : 0.016;
    lastTs = ts;
    elapsed += dt;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    for (let i = 0; i < bokeh.length; i++) {
      const b = bokeh[i];
      if (!reduced) {
        b.y -= b.vy * dt;
        if (b.y < -0.05) {
          b.y = 1.05;
          b.x = Math.random();
        }
      }
      const bx = b.x * width + Math.sin(elapsed * 0.55 + b.phase) * 14;
      const by = b.y * height;
      const pulse = 0.65 + 0.35 * Math.sin(elapsed * 1.1 + b.phase);
      ctx.fillStyle = b.warm
        ? `rgba(255, 214, 174, ${(b.alpha * pulse).toFixed(3)})`
        : `rgba(246, 174, 202, ${(b.alpha * pulse).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(bx, by, b.r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (!reduced) {
      rafId = requestAnimationFrame(render);
    }
  }

  function revealAll() {
    timers.forEach((id) => clearTimeout(id));
    timers.length = 0;
    steps.forEach((el) => el.classList.add('is-shown'));
    revealBtn?.classList.add('is-hidden');
    letterRevealed = true;
    syncNextButtonVisibility();
  }

  function onVisibilityChange() {
    if (disposed) return;
    if (document.hidden) {
      paused = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    } else if (!reduced) {
      paused = false;
      lastTs = 0;
      rafId = requestAnimationFrame(render);
    }
  }

  function cleanup() {
    if (disposed) return;
    disposed = true;
    paused = true;
    if (typeof unsubMusic === 'function') {
      unsubMusic();
      unsubMusic = null;
    }
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    timers.forEach((id) => clearTimeout(id));
    timers.length = 0;
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  }

  initPageNavigation('wishes', {
    onBeforeLeave: cleanup,
    fromSpaNavigation: Boolean(options.fromSpaNavigation),
  });

  unsubMusic = onMusicStateChange(() => syncNextButtonVisibility());
  syncNextButtonVisibility();

  resize();
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', onVisibilityChange);
  revealBtn?.addEventListener('click', revealAll);

  if (reduced) {
    render(0);
    revealAll();
  } else {
    rafId = requestAnimationFrame(render);
    steps.forEach((el, idx) => {
      const id = setTimeout(() => {
        if (disposed) return;
        el.classList.add('is-shown');
        if (idx === steps.length - 1) {
          revealBtn?.classList.add('is-hidden');
          letterRevealed = true;
          syncNextButtonVisibility();
        }
      }, 350 + idx * 1050);
      timers.push(id);
    });
  }

  window.__WISHES_PAGE__ = { revealAll, cleanup };
  return cleanup;
}

if (!window.__GIFT_SPA_MANAGED__) {
  mount();
}
