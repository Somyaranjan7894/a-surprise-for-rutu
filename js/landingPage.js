/**
 * @file landingPage.js
 * @description Page 01 (Landing Page) controller for RutuPrajna's Birthday Gift.
 * Renders floating hearts, tiny glowing stars, and gentle flower petals on a
 * lightweight Canvas 2D backdrop while orchestrating a 6.5-second choreographed welcome.
 */

import { initPageNavigation, prefersReducedMotion } from './navigation.js';
import { getMusicState, startMusicFromUserGesture } from './musicController.js';

function drawHeart(c, x, y, size, alpha) {
  c.save();
  c.translate(x, y);
  c.fillStyle = `rgba(246, 152, 188, ${alpha.toFixed(3)})`;
  c.beginPath();
  const s = size * 0.5;
  c.moveTo(0, s * 0.4);
  c.bezierCurveTo(-s, -s * 0.5, -s * 1.4, s * 0.6, 0, s * 1.5);
  c.bezierCurveTo(s * 1.4, s * 0.6, s, -s * 0.5, 0, s * 0.4);
  c.fill();
  c.restore();
}

function drawPetal(c, x, y, size, rot, color) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(0, 0, size * 0.45, size, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

export function mount(options = {}) {
  const canvas = document.getElementById('landingCanvas');
  const ctx = canvas ? canvas.getContext('2d') : null;
  const skipBtn = document.getElementById('skipWelcomeBtn');

  const steps = [
    { el: document.getElementById('welcomeLine1'), delayMs: 550 },
    { el: document.getElementById('welcomeLine2'), delayMs: 1950 },
    { el: document.getElementById('welcomeLine3'), delayMs: 3500 },
    { el: document.getElementById('welcomeLine4'), delayMs: 4750 },
    { el: document.getElementById('welcomeActions'), delayMs: 6100 },
  ];

  let rafId = null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let lastTs = 0;
  let elapsed = 0;
  let paused = false;
  let disposed = false;
  const timers = [];

  const reduced = prefersReducedMotion();

  const stars = [];
  const petals = [];
  const hearts = [];

  for (let i = 0; i < 64; i++) {
    stars.push({
      x: Math.random(),
      y: Math.random(),
      r: 0.7 + Math.random() * 1.6,
      phase: Math.random() * Math.PI * 2,
      speed: 1.2 + Math.random() * 2.2,
      alpha: 0.25 + Math.random() * 0.55,
    });
  }

  for (let i = 0; i < 24; i++) {
    petals.push({
      x: Math.random(),
      y: Math.random(),
      size: 6 + Math.random() * 8,
      vy: 0.014 + Math.random() * 0.022,
      vx: (Math.random() - 0.5) * 0.012,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.9,
      swayPhase: Math.random() * Math.PI * 2,
      hue: i % 2 === 0 ? 'rgba(247, 178, 204, 0.58)' : 'rgba(255, 224, 236, 0.46)',
    });
  }

  for (let i = 0; i < 16; i++) {
    hearts.push({
      x: 0.06 + Math.random() * 0.88,
      y: Math.random(),
      size: 6 + Math.random() * 9,
      vy: 0.012 + Math.random() * 0.018,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.16 + Math.random() * 0.26,
    });
  }

  function resizeCanvas() {
    if (!canvas || disposed) return;
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }

  function renderFrame(ts) {
    if (paused || disposed || !ctx) return;

    const dt = lastTs ? Math.min(0.05, (ts - lastTs) * 0.001) : 0.016;
    lastTs = ts;
    elapsed += dt;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const twinkle = 0.45 + 0.55 * Math.sin(elapsed * s.speed + s.phase);
      ctx.fillStyle = `rgba(255, 240, 224, ${(s.alpha * twinkle).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x * width, s.y * height, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let i = 0; i < petals.length; i++) {
      const p = petals[i];
      if (!reduced) {
        p.y += p.vy * dt;
        p.x += (p.vx + Math.sin(elapsed * 0.9 + p.swayPhase) * 0.008) * dt;
        p.rot += p.vRot * dt;
        if (p.y > 1.06) {
          p.y = -0.06;
          p.x = Math.random();
        }
        if (p.x < -0.05) p.x = 1.05;
        if (p.x > 1.05) p.x = -0.05;
      }
      drawPetal(ctx, p.x * width, p.y * height, p.size, p.rot, p.hue);
    }

    for (let i = 0; i < hearts.length; i++) {
      const h = hearts[i];
      if (!reduced) {
        h.y -= h.vy * dt;
        if (h.y < -0.06) {
          h.y = 1.06;
          h.x = 0.06 + Math.random() * 0.88;
        }
      }
      const hx = h.x * width + Math.sin(elapsed * 0.8 + h.phase) * 14;
      const pulse = 0.78 + 0.22 * Math.sin(elapsed * 1.5 + h.phase);
      drawHeart(ctx, hx, h.y * height, h.size, h.alpha * pulse);
    }

    if (!reduced) {
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function revealAllImmediately() {
    timers.forEach((id) => clearTimeout(id));
    timers.length = 0;
    steps.forEach((s) => s.el?.classList.add('is-shown'));
    skipBtn?.classList.add('is-hidden');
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
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function onFirstLandingInteraction(event) {
    if (disposed) return;
    // Let #openGiftBtn transition straight to portrait music, and let music player handle its own buttons
    if (event.target && event.target.closest && (event.target.closest('#openGiftBtn') || event.target.closest('#musicPlayerRoot'))) {
      return;
    }
    const snap = getMusicState();
    if (snap && !snap.isPlaying && !snap.userEnabled) {
      startMusicFromUserGesture('landing');
    }
    document.removeEventListener('pointerdown', onFirstLandingInteraction);
    document.removeEventListener('keydown', onFirstLandingInteraction);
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
    window.removeEventListener('resize', resizeCanvas);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('pointerdown', onFirstLandingInteraction);
    document.removeEventListener('keydown', onFirstLandingInteraction);
  }

  initPageNavigation('landing', {
    onBeforeLeave: cleanup,
    fromSpaNavigation: Boolean(options.fromSpaNavigation),
  });

  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('pointerdown', onFirstLandingInteraction);
  document.addEventListener('keydown', onFirstLandingInteraction);
  skipBtn?.addEventListener('click', revealAllImmediately);

  if (reduced) {
    renderFrame(0);
    revealAllImmediately();
  } else {
    rafId = requestAnimationFrame(renderFrame);
    steps.forEach((step, idx) => {
      const id = setTimeout(() => {
        if (disposed) return;
        step.el?.classList.add('is-shown');
        if (idx === steps.length - 1) {
          skipBtn?.classList.add('is-hidden');
        }
      }, step.delayMs);
      timers.push(id);
    });
  }

  window.__LANDING_PAGE__ = { revealAllImmediately, cleanup };
  return cleanup;
}

if (!window.__GIFT_SPA_MANAGED__) {
  mount();
}
