/**
 * @file chocolateAnimation.js
 * @description Independent Surprise 3 — Animated Chocolate Gift Box Engine.
 * Orchestrates a 6-stage 2.5D animated luxury chocolate box reveal (~15.5s):
 *   Stage 1 — Closed luxury chocolate box appears in center
 *   Stage 2 — Satin ribbon loosens, unties & floats gracefully away
 *   Stage 3 — Velvet box lid lifts and opens smoothly in 2.5D perspective
 *   Stage 4 — Artisanal Belgian heart & round chocolates emerge and arrange around the box
 *   Stage 5 — Soft blush hearts & golden sparkles float gently around the chocolates
 *   Stage 6 — Final personalized message reveals while serene ambient motion continues
 *
 * Completely independent from animation.js, bouquetAnimation.js, asciiRenderer.js, and imageProcessor.js.
 */

export const CHOCOLATE_STAGES = Object.freeze({
  IDLE: 'IDLE',
  BOX_APPEARS: 'STAGE_1_BOX_APPEARS',
  RIBBON_UNTIES: 'STAGE_2_RIBBON_UNTIES',
  BOX_OPENS: 'STAGE_3_BOX_OPENS',
  CHOCOLATE_REVEAL: 'STAGE_4_CHOCOLATE_REVEAL',
  FLOATING_HEARTS: 'STAGE_5_FLOATING_HEARTS',
  FINAL_MESSAGE: 'STAGE_6_FINAL_MESSAGE',
});

export const CHOCOLATE_STAGE_LABELS = Object.freeze({
  [CHOCOLATE_STAGES.IDLE]: 'Ready',
  [CHOCOLATE_STAGES.BOX_APPEARS]: 'Stage 1 · A Sweet Gift Arrives',
  [CHOCOLATE_STAGES.RIBBON_UNTIES]: 'Stage 2 · Unwrapping the Ribbon',
  [CHOCOLATE_STAGES.BOX_OPENS]: 'Stage 3 · Opening the Box',
  [CHOCOLATE_STAGES.CHOCOLATE_REVEAL]: 'Stage 4 · Chocolate Reveal',
  [CHOCOLATE_STAGES.FLOATING_HEARTS]: 'Stage 5 · Floating Hearts',
  [CHOCOLATE_STAGES.FINAL_MESSAGE]: 'Stage 6 · Sweetest Wishes',
});

export const CHOCOLATE_CONFIG = Object.freeze({
  assets: Object.freeze({
    boxBase: 'assets/images/chocolate/box-base.png',
    boxLid: 'assets/images/chocolate/box-lid.png',
    ribbonBow: 'assets/images/chocolate/ribbon-bow.png',
    truffleHeart: 'assets/images/chocolate/truffle-heart.png',
    truffleRound: 'assets/images/chocolate/truffle-round.png',
  }),
  stages: Object.freeze({
    boxAppearEndMs: 2600,
    ribbonUntieEndMs: 5400,
    boxOpenEndMs: 8600,
    chocolateRevealEndMs: 12400,
    heartsEndMs: 15400,
    messageRevealMs: 15400,
  }),
});

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t) {
  const c = clamp01(t);
  const inv = 1 - c;
  return 1 - inv * inv * inv;
}

function easeOutQuint(t) {
  const c = clamp01(t);
  const inv = 1 - c;
  return 1 - inv * inv * inv * inv * inv;
}

function easeInOutCubic(t) {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) * 0.5;
}

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Curated arrangement of Belgian artisanal heart & round chocolate truffles
 * emerging out of the open box compartments and gracefully framing the box.
 * Coordinates are normalized relative to boxScale S.
 */
function buildTruffleChoreography() {
  return [
    // Nestled visibly inside the open velvet box
    { key: 'truffleHeart', endX: -0.14, endY: -0.05, scale: 0.22, rot: -0.12, delay: 0.00, arcH: 0.14, phase: 0.4, inside: true },
    { key: 'truffleRound', endX: 0.02, endY: -0.09, scale: 0.21, rot: 0.04, delay: 0.08, arcH: 0.16, phase: 1.4, inside: true },
    { key: 'truffleHeart', endX: 0.16, endY: -0.04, scale: 0.22, rot: 0.14, delay: 0.15, arcH: 0.15, phase: 2.3, inside: true },

    // Emerging gracefully around the gift box in an artistic floating halo
    { key: 'truffleHeart', endX: -0.44, endY: -0.26, scale: 0.28, rot: -0.24, delay: 0.22, arcH: 0.24, phase: 0.9, inside: false },
    { key: 'truffleRound', endX: 0.44, endY: -0.24, scale: 0.27, rot: 0.18, delay: 0.28, arcH: 0.25, phase: 2.1, inside: false },
    { key: 'truffleRound', endX: -0.54, endY: 0.08, scale: 0.26, rot: -0.14, delay: 0.36, arcH: 0.22, phase: 3.3, inside: false },
    { key: 'truffleHeart', endX: 0.54, endY: 0.09, scale: 0.27, rot: 0.22, delay: 0.42, arcH: 0.23, phase: 4.2, inside: false },
    { key: 'truffleHeart', endX: -0.34, endY: 0.34, scale: 0.25, rot: -0.18, delay: 0.50, arcH: 0.18, phase: 5.0, inside: false },
    { key: 'truffleRound', endX: 0.34, endY: 0.34, scale: 0.25, rot: 0.15, delay: 0.56, arcH: 0.18, phase: 1.8, inside: false },
    { key: 'truffleHeart', endX: 0.0, endY: -0.42, scale: 0.30, rot: -0.05, delay: 0.32, arcH: 0.28, phase: 3.8, inside: false },
  ];
}

function loadImageEl(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load chocolate asset: ${url}`));
    img.src = url;
  });
}

export async function loadChocolateAssets(assetMap = CHOCOLATE_CONFIG.assets) {
  const loaded = {};
  await Promise.all(
    Object.entries(assetMap).map(async ([k, url]) => {
      loaded[k] = await loadImageEl(url);
    })
  );
  return loaded;
}

export function createChocolateState(options = {}) {
  const hearts = [];
  for (let i = 0; i < 28; i++) {
    const s = ((i * 7919 + 104729) % 100000) / 100000;
    const s2 = ((i * 3571 + 29173) % 100000) / 100000;
    const s3 = ((i * 5381 + 8731) % 100000) / 100000;
    hearts.push({
      x: 0.14 + s * 0.72,
      y: 0.22 + s2 * 0.68,
      size: 7 + s3 * 12,
      speedY: 0.024 + s * 0.032,
      swayPhase: s2 * Math.PI * 2,
      swayAmp: 10 + s3 * 18,
      color:
        i % 3 === 0
          ? 'rgba(255, 178, 206, 0.72)'
          : i % 3 === 1
            ? 'rgba(248, 212, 146, 0.68)'
            : 'rgba(255, 232, 240, 0.62)',
    });
  }

  const sparkles = [];
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const r = 0.22 + ((i * 37) % 100) / 145;
    sparkles.push({
      angle: a,
      radius: r,
      size: 1.2 + (i % 3) * 0.9,
      phase: i * 0.73,
      speed: 1.4 + (i % 4) * 0.45,
    });
  }

  return {
    config: {
      ...CHOCOLATE_CONFIG,
      ...options,
      stages: {
        ...CHOCOLATE_CONFIG.stages,
        ...(options.stages || {}),
      },
    },
    status: 'idle',
    stage: CHOCOLATE_STAGES.IDLE,
    rafId: null,
    elapsedMs: 0,
    lastFrameMs: 0,
    reducedMotion: false,
    wasPausedByVisibility: false,
    messageRevealed: false,

    canvas: null,
    ctx: null,
    logicalWidth: 0,
    logicalHeight: 0,
    dpr: 1,

    assets: null,
    truffles: buildTruffleChoreography(),
    hearts,
    sparkles,

    callbacks: {
      onStageChange: null,
      onMessageReveal: null,
      onFrame: null,
    },

    _visibilityHandler: null,
    _resizeObserver: null,
  };
}

function resolveStage(elapsedMs, st) {
  if (elapsedMs < st.boxAppearEndMs) return CHOCOLATE_STAGES.BOX_APPEARS;
  if (elapsedMs < st.ribbonUntieEndMs) return CHOCOLATE_STAGES.RIBBON_UNTIES;
  if (elapsedMs < st.boxOpenEndMs) return CHOCOLATE_STAGES.BOX_OPENS;
  if (elapsedMs < st.chocolateRevealEndMs) return CHOCOLATE_STAGES.CHOCOLATE_REVEAL;
  if (elapsedMs < st.heartsEndMs) return CHOCOLATE_STAGES.FLOATING_HEARTS;
  return CHOCOLATE_STAGES.FINAL_MESSAGE;
}

export function resizeChocolateCanvas(state) {
  if (!state || !state.canvas) return;
  const rect = state.canvas.getBoundingClientRect();
  const w = Math.max(300, Math.round(rect.width || window.innerWidth || 960));
  const h = Math.max(300, Math.round(rect.height || window.innerHeight || 720));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  state.logicalWidth = w;
  state.logicalHeight = h;
  state.dpr = dpr;

  const tw = Math.round(w * dpr);
  const th = Math.round(h * dpr);
  if (state.canvas.width !== tw || state.canvas.height !== th) {
    state.canvas.width = tw;
    state.canvas.height = th;
  }
}

export function updateChocolateScene(state, deltaMs) {
  const safeDt = Math.max(0, Math.min(deltaMs, 64));
  state.elapsedMs += safeDt;

  const prevStage = state.stage;
  const nextStage = state.reducedMotion
    ? state.elapsedMs < 900
      ? CHOCOLATE_STAGES.CHOCOLATE_REVEAL
      : CHOCOLATE_STAGES.FINAL_MESSAGE
    : resolveStage(state.elapsedMs, state.config.stages);
  state.stage = nextStage;

  // Drift floating hearts upward smoothly once Stage 4/5 begins
  const sec = safeDt * 0.001;
  if (!state.reducedMotion && state.elapsedMs > state.config.stages.boxOpenEndMs) {
    for (let i = 0; i < state.hearts.length; i++) {
      const ht = state.hearts[i];
      ht.y -= ht.speedY * sec;
      if (ht.y < 0.06) {
        ht.y = 0.88;
      }
    }
  }

  if (prevStage !== nextStage && typeof state.callbacks.onStageChange === 'function') {
    state.callbacks.onStageChange(nextStage, CHOCOLATE_STAGE_LABELS[nextStage]);
  }

  if (!state.messageRevealed && nextStage === CHOCOLATE_STAGES.FINAL_MESSAGE) {
    state.messageRevealed = true;
    if (typeof state.callbacks.onMessageReveal === 'function') {
      state.callbacks.onMessageReveal();
    }
  }
}

function drawHeartShape(ctx, x, y, size, color, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  const s = size * 0.5;
  ctx.moveTo(0, s * 0.35);
  ctx.bezierCurveTo(-s, -s * 0.55, -s * 1.45, s * 0.55, 0, s * 1.45);
  ctx.bezierCurveTo(s * 1.45, s * 0.55, s, -s * 0.55, 0, s * 0.35);
  ctx.fill();
  ctx.restore();
}

export function renderChocolateFrame(state) {
  const { ctx, logicalWidth: w, logicalHeight: h, dpr, assets, elapsedMs, config } = state;
  if (!ctx || !assets || w <= 0 || h <= 0) return;

  const st = config.stages;
  const timeSec = elapsedMs * 0.001;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Warm luxury cocoa-velvet background gradient
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, 20, w * 0.5, h * 0.46, Math.max(w, h) * 0.72);
  bg.addColorStop(0, '#22100b');
  bg.addColorStop(0.45, '#120806');
  bg.addColorStop(1, '#070303');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Responsive box framing (generous margins above final message on both desktop & 390px mobile)
  const boxScale = Math.min(w * 0.58, h * 0.44);
  const cx = w * 0.5;
  const cy = h * 0.43;

  // Stage progress factors (0..1)
  const pAppear = state.reducedMotion ? 1 : easeOutCubic(elapsedMs / st.boxAppearEndMs);
  const pRibbon = state.reducedMotion
    ? 1
    : easeInOutCubic((elapsedMs - st.boxAppearEndMs) / (st.ribbonUntieEndMs - st.boxAppearEndMs));
  const pLid = state.reducedMotion
    ? 1
    : easeInOutCubic((elapsedMs - st.ribbonUntieEndMs) / (st.boxOpenEndMs - st.ribbonUntieEndMs));
  const pChoco = state.reducedMotion
    ? 1
    : clamp01((elapsedMs - st.boxOpenEndMs) / (st.chocolateRevealEndMs - st.boxOpenEndMs));
  const pHearts = state.reducedMotion
    ? 1
    : easeOutCubic((elapsedMs - st.chocolateRevealEndMs * 0.85) / (st.heartsEndMs - st.chocolateRevealEndMs * 0.85));

  // Subtle ambient levitation once settled
  const floatY = state.reducedMotion ? 0 : Math.sin(timeSec * 1.1) * 5 * pAppear;
  const entryY = (1 - pAppear) * 42;

  // Warm golden-blush studio spotlight behind the gift box
  const spotAlpha = pAppear * (0.18 + 0.10 * pLid);
  const spot = ctx.createRadialGradient(cx, cy + floatY, boxScale * 0.08, cx, cy + floatY, boxScale * 0.92);
  spot.addColorStop(0, `rgba(248, 206, 138, ${spotAlpha.toFixed(3)})`);
  spot.addColorStop(0.55, `rgba(242, 165, 192, ${(spotAlpha * 0.42).toFixed(3)})`);
  spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, w, h);

  // Soft golden sparkles around the box
  if (pAppear > 0.2) {
    for (let i = 0; i < state.sparkles.length; i++) {
      const sp = state.sparkles[i];
      const twinkle = 0.35 + 0.65 * Math.sin(timeSec * sp.speed + sp.phase);
      const rad = boxScale * (0.46 + sp.radius * 0.56);
      const sx = cx + Math.cos(sp.angle + timeSec * 0.08) * rad;
      const sy = cy + floatY + Math.sin(sp.angle + timeSec * 0.08) * rad * 0.72;
      ctx.fillStyle = `rgba(255, 228, 176, ${(0.55 * twinkle * pAppear).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sp.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Soft ground reflection shadow beneath box
  ctx.save();
  ctx.globalAlpha = pAppear * 0.55;
  const shadowGrad = ctx.createRadialGradient(
    cx,
    cy + boxScale * 0.34,
    boxScale * 0.05,
    cx,
    cy + boxScale * 0.34,
    boxScale * 0.58
  );
  shadowGrad.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
  shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(cx, cy + boxScale * 0.34, boxScale * 0.56, boxScale * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Helper to draw scaled aspect-preserved image centered
  const drawSprite = (img, x, y, targetW, rot = 0, alpha = 1, shadowBlur = 16) => {
    if (!img || alpha <= 0.005) return;
    const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
    const dw = targetW;
    const dh = dw / aspect;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = alpha;
    if (shadowBlur > 0) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = shadowBlur;
      ctx.shadowOffsetY = 8;
    }
    ctx.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh);
    ctx.restore();
  };

  const boxBaseW = boxScale * 0.92;
  const boxCenterY = cy + floatY + entryY;

  // 1. Opened lid tucked softly behind-left once pLid > 0.45 (true 2.5D depth swap!)
  const lidBehind = pLid > 0.55;
  const drawAnimatedLid = () => {
    const lidW = boxBaseW * (1.03 - 0.14 * pLid);
    const lidX = cx - boxScale * 0.34 * pLid;
    const lidY =
      boxCenterY -
      boxScale * 0.12 -
      Math.sin(pLid * Math.PI) * boxScale * 0.32 -
      pLid * boxScale * 0.16;
    const lidRot = -0.34 * pLid;
    const lidAlpha = pAppear * (1 - pLid * 0.25);
    drawSprite(assets.boxLid, lidX, lidY, lidW, lidRot, lidAlpha, 18);
  };

  if (lidBehind) {
    drawAnimatedLid();
  }

  // 2. Luxury Velvet Chocolate Box Base
  drawSprite(assets.boxBase, cx, boxCenterY + boxScale * 0.02, boxBaseW, 0, pAppear, 22);

  // Subtle warm golden glow emanating from inside the open box during Stages 3–6
  if (pLid > 0.15) {
    const innerGlow = ctx.createRadialGradient(
      cx,
      boxCenterY - boxScale * 0.08,
      boxScale * 0.04,
      cx,
      boxCenterY - boxScale * 0.08,
      boxScale * 0.42
    );
    innerGlow.addColorStop(0, `rgba(255, 224, 158, ${(0.28 * pLid).toFixed(3)})`);
    innerGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = innerGlow;
    ctx.beginPath();
    ctx.arc(cx, boxCenterY - boxScale * 0.08, boxScale * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Inside Chocolates (revealed inside box compartments as lid opens)
  if (pChoco > 0.01) {
    for (let i = 0; i < state.truffles.length; i++) {
      const tr = state.truffles[i];
      if (!tr.inside) continue;
      const localT = easeOutQuint(clamp01((pChoco - tr.delay) / 0.42));
      if (localT <= 0.01) continue;
      const tx = cx + tr.endX * boxScale * localT;
      const ty =
        boxCenterY +
        tr.endY * boxScale * localT -
        Math.sin(localT * Math.PI) * tr.arcH * boxScale;
      const sc = tr.scale * (0.45 + 0.55 * localT);
      drawSprite(assets[tr.key], tx, ty, boxScale * sc, tr.rot * localT, localT, 12);
    }
  }

  // 4. Closed / Lifting Lid (in front while still closed or lifting)
  if (!lidBehind) {
    drawAnimatedLid();
  }

  // 5. Champagne-Gold Satin Ribbon Bow (unwraps, lifts & fades smoothly in Stage 2)
  if (pRibbon < 0.99) {
    const ribbonAlpha = pAppear * (1 - easeOutCubic(clamp01((pRibbon - 0.35) / 0.65)));
    if (ribbonAlpha > 0.01) {
      const bowY =
        boxCenterY -
        boxScale * 0.16 -
        easeOutCubic(pRibbon) * boxScale * 0.46;
      const bowX = cx + Math.sin(pRibbon * Math.PI) * boxScale * 0.14;
      const bowScale = boxScale * (0.46 + 0.12 * pRibbon);
      const bowRot = pRibbon * 0.32;

      // Subtle golden ribbon sash line across lid that dissolves as bow loosens
      if (pRibbon < 0.45) {
        const bandAlpha = pAppear * (1 - pRibbon / 0.45) * 0.62;
        ctx.save();
        ctx.strokeStyle = `rgba(244, 212, 162, ${bandAlpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(4, boxScale * 0.032);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - boxBaseW * 0.4, boxCenterY - boxScale * 0.10);
        ctx.lineTo(cx + boxBaseW * 0.4, boxCenterY - boxScale * 0.14);
        ctx.stroke();
        ctx.restore();
      }

      drawSprite(assets.ribbonBow, bowX, bowY, bowScale, bowRot, ribbonAlpha, 14);
    }
  }

  // 6. Hero Artisanal Chocolates Emerging & Arranging Around the Box (Stage 4–6)
  if (pChoco > 0.05) {
    for (let i = 0; i < state.truffles.length; i++) {
      const tr = state.truffles[i];
      if (tr.inside) continue;
      const localT = easeOutQuint(clamp01((pChoco - tr.delay) / 0.46));
      if (localT <= 0.01) continue;

      const bob = state.reducedMotion ? 0 : Math.sin(timeSec * 1.45 + tr.phase) * 5 * localT;
      const sway = state.reducedMotion ? 0 : Math.sin(timeSec * 0.95 + tr.phase) * 0.06 * localT;

      const tx = cx + tr.endX * boxScale * localT;
      const ty =
        boxCenterY -
        boxScale * 0.04 * (1 - localT) +
        tr.endY * boxScale * localT -
        Math.sin(localT * Math.PI) * tr.arcH * boxScale +
        bob;

      const sc = tr.scale * (0.38 + 0.62 * localT);
      drawSprite(assets[tr.key], tx, ty, boxScale * sc, tr.rot * localT + sway, localT, 16);
    }
  }

  // 7. Floating Romantic Hearts & Sweet Sparkles (Stages 5–6)
  if (pHearts > 0.01) {
    for (let i = 0; i < state.hearts.length; i++) {
      const ht = state.hearts[i];
      const hx = ht.x * w + Math.sin(timeSec * 1.2 + ht.swayPhase) * ht.swayAmp;
      const hy = ht.y * h;
      const edgeFade = clamp01(Math.min((hy / h) * 4.5, (1 - hy / h) * 4.5));
      drawHeartShape(ctx, hx, hy, ht.size, ht.color, pHearts * edgeFade * 0.85);
    }
  }
}

function tickChocolate(state, nowMs) {
  if (state.status !== 'running') return;
  const dt = state.lastFrameMs > 0 ? nowMs - state.lastFrameMs : 16.67;
  state.lastFrameMs = nowMs;

  updateChocolateScene(state, dt);
  renderChocolateFrame(state);

  if (typeof state.callbacks.onFrame === 'function') {
    state.callbacks.onFrame({
      elapsedMs: state.elapsedMs,
      stage: state.stage,
      stageLabel: CHOCOLATE_STAGE_LABELS[state.stage],
      messageRevealed: state.messageRevealed,
    });
  }

  state.rafId = requestAnimationFrame((ts) => tickChocolate(state, ts));
}

function attachListeners(state) {
  if (typeof document !== 'undefined' && !state._visibilityHandler) {
    state._visibilityHandler = () => {
      if (document.hidden) {
        if (state.status === 'running') {
          state.wasPausedByVisibility = true;
          if (state.rafId !== null) {
            cancelAnimationFrame(state.rafId);
            state.rafId = null;
          }
          state.status = 'paused';
          state.lastFrameMs = 0;
        }
      } else if (state.wasPausedByVisibility && state.status === 'paused') {
        state.wasPausedByVisibility = false;
        state.status = 'running';
        state.lastFrameMs = 0;
        state.rafId = requestAnimationFrame((ts) => tickChocolate(state, ts));
      }
    };
    document.addEventListener('visibilitychange', state._visibilityHandler);
  }

  if (typeof ResizeObserver !== 'undefined' && state.canvas && !state._resizeObserver) {
    state._resizeObserver = new ResizeObserver(() => {
      resizeChocolateCanvas(state);
      if (state.status !== 'running') {
        renderChocolateFrame(state);
      }
    });
    state._resizeObserver.observe(state.canvas);
  }
}

export async function startChocolateSurprise(state, canvas, callbacks = {}) {
  if (!state || state.status === 'disposed') {
    throw new Error('startChocolateSurprise requires an active ChocolateState.');
  }
  stopChocolate(state);

  state.canvas = canvas;
  state.ctx = canvas.getContext('2d', { alpha: false });
  state.callbacks.onStageChange = callbacks.onStageChange || state.callbacks.onStageChange;
  state.callbacks.onMessageReveal = callbacks.onMessageReveal || state.callbacks.onMessageReveal;
  state.callbacks.onFrame = callbacks.onFrame || state.callbacks.onFrame;
  state.reducedMotion = !callbacks.ignoreReducedMotion && prefersReducedMotion();

  resizeChocolateCanvas(state);

  if (!state.assets) {
    state.assets = await loadChocolateAssets(state.config.assets);
  }

  state.elapsedMs = 0;
  state.lastFrameMs = 0;
  state.stage = CHOCOLATE_STAGES.BOX_APPEARS;
  state.messageRevealed = false;
  state.wasPausedByVisibility = false;

  attachListeners(state);
  state.status = 'running';
  renderChocolateFrame(state);

  if (typeof state.callbacks.onStageChange === 'function') {
    state.callbacks.onStageChange(
      CHOCOLATE_STAGES.BOX_APPEARS,
      CHOCOLATE_STAGE_LABELS[CHOCOLATE_STAGES.BOX_APPEARS]
    );
  }

  state.rafId = requestAnimationFrame((ts) => tickChocolate(state, ts));
  return state;
}

export function stepChocolateToTime(state, targetMs, stepMs = 33.33) {
  if (!state || !state.assets) return;
  if (targetMs < state.elapsedMs) {
    state.elapsedMs = 0;
    state.messageRevealed = false;
  }
  while (state.elapsedMs < targetMs) {
    const step = Math.min(stepMs, targetMs - state.elapsedMs);
    updateChocolateScene(state, step);
  }
  renderChocolateFrame(state);
}

export function replayChocolate(state) {
  if (!state || !state.canvas) return false;
  return startChocolateSurprise(state, state.canvas, state.callbacks);
}

export function stopChocolate(state) {
  if (!state) return;
  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
  state.status = 'idle';
  state.lastFrameMs = 0;
  state.wasPausedByVisibility = false;
}

export function disposeChocolate(state) {
  if (!state) return;
  stopChocolate(state);
  if (state._visibilityHandler && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', state._visibilityHandler);
    state._visibilityHandler = null;
  }
  if (state._resizeObserver) {
    state._resizeObserver.disconnect();
    state._resizeObserver = null;
  }
  state.canvas = null;
  state.ctx = null;
  state.assets = null;
  state.status = 'disposed';
}
