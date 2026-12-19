/**
 * @file blessingsPage.js
 * @description Page 06 (Jagannath Blessings) controller.
 * Renders warm, peaceful golden diya-light embers rising gently across the midnight-gold
 * background while softly revealing the traditional Lord Jagannath artwork and blessings.
 */

import { initPageNavigation, prefersReducedMotion } from './navigation.js';

export function mount(options = {}) {
  const canvas = document.getElementById('blessingsCanvas');
  const ctx = canvas ? canvas.getContext('2d') : null;
  const revealBtn = document.getElementById('revealBlessingsBtn');
  const steps = Array.from(document.querySelectorAll('.blessing-step'));

  const reduced = prefersReducedMotion();
  let rafId = null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let elapsed = 0;
  let lastTs = 0;
  let paused = false;
  let disposed = false;
  const timers = [];

  const embers = Array.from({ length: 40 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 0.9 + Math.random() * 2.4,
    vy: 0.008 + Math.random() * 0.018,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.18 + Math.random() * 0.42,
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

    for (let i = 0; i < embers.length; i++) {
      const e = embers[i];
      if (!reduced) {
        e.y -= e.vy * dt;
        if (e.y < -0.04) {
          e.y = 1.04;
          e.x = Math.random();
        }
      }
      const ex = e.x * width + Math.sin(elapsed * 0.65 + e.phase) * 12;
      const ey = e.y * height;
      const flicker = 0.55 + 0.45 * Math.sin(elapsed * 2.2 + e.phase);
      ctx.fillStyle = `rgba(248, 206, 114, ${(e.alpha * flicker).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(ex, ey, e.r, 0, Math.PI * 2);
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
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    timers.forEach((id) => clearTimeout(id));
    timers.length = 0;
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  }

  initPageNavigation('blessings', {
    onBeforeLeave: cleanup,
    fromSpaNavigation: Boolean(options.fromSpaNavigation),
  });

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
        }
      }, 300 + idx * 900);
      timers.push(id);
    });
  }

  window.__BLESSINGS_PAGE__ = { revealAll, cleanup };
  return cleanup;
}

if (!window.__GIFT_SPA_MANAGED__) {
  mount();
}
