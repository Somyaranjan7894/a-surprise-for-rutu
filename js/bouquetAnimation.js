/**
 * @file bouquetAnimation.js
 * @description Independent Phase 6 Surprise 2 engine — "One More Surprise for You".
 * Renders a realistic, multi-layered 2.5D animated flower bouquet (pink Stargazer lilies,
 * blush roses, flower buds, botanical foliage, blush-cream wrapping cone, satin ribbon bow)
 * and an articulated iridescent Blue Morpho butterfly (separate body + left/right wings)
 * on a pure #000000 black canvas.
 *
 * Completely independent from js/animation.js, js/asciiRenderer.js, and js/imageProcessor.js.
 */

import { BOUQUET_CONFIG } from './config.js';

export const BOUQUET_STAGES = Object.freeze({
  IDLE: 'IDLE',
  BLACK_SCREEN: 'STAGE_1_BLACK_SCREEN',
  BUTTERFLY_ENTER: 'STAGE_2_BUTTERFLY_ENTER',
  BOUQUET_EMERGE: 'STAGE_3_BOUQUET_EMERGE',
  BLOOM_ROTATE: 'STAGE_4_BLOOM_ROTATE',
  BUTTERFLY_ORBIT: 'STAGE_5_BUTTERFLY_ORBIT',
  MESSAGE_REVEAL: 'STAGE_6_MESSAGE_REVEAL',
});

export const BOUQUET_STAGE_LABELS = Object.freeze({
  [BOUQUET_STAGES.IDLE]: 'Ready',
  [BOUQUET_STAGES.BLACK_SCREEN]: 'Stage 1 · Quiet Darkness',
  [BOUQUET_STAGES.BUTTERFLY_ENTER]: 'Stage 2 · Butterfly Arrival',
  [BOUQUET_STAGES.BOUQUET_EMERGE]: 'Stage 3 · Bouquet Appearing',
  [BOUQUET_STAGES.BLOOM_ROTATE]: 'Stage 4 · Blooming & Gentle Sway',
  [BOUQUET_STAGES.BUTTERFLY_ORBIT]: 'Stage 5 · Butterfly Flight',
  [BOUQUET_STAGES.MESSAGE_REVEAL]: 'Stage 6 · Birthday Message',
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

function easeInOutSine(t) {
  const c = clamp01(t);
  return -(Math.cos(Math.PI * c) - 1) * 0.5;
}

function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Curated florist arrangement of individual transparent botanical layers.
 * Coordinates (x, y) are normalized relative to bouquet base scale S (where S = min(w, h) * 0.62).
 * Positive z sits closer to the viewer for realistic 2.5D depth parallax & shadow layering.
 */
function buildBouquetLayers() {
  return [
    // --- Back Foliage Crown (depth z < -0.25) ---
    { key: 'greenLeaves', kind: 'leaf', x: -0.27, y: -0.24, scale: 0.46, rot: -0.52, z: -0.38, appearStart: 0.16, bloomStart: 0.08, swayPhase: 0.3, flipX: true },
    { key: 'greenLeaves', kind: 'leaf', x: 0.27, y: -0.23, scale: 0.46, rot: 0.52, z: -0.37, appearStart: 0.18, bloomStart: 0.10, swayPhase: 1.7, flipX: false },
    { key: 'greenLeaves', kind: 'leaf', x: -0.02, y: -0.34, scale: 0.44, rot: -0.04, z: -0.40, appearStart: 0.14, bloomStart: 0.05, swayPhase: 2.5, flipX: false },
    { key: 'greenLeaves', kind: 'leaf', x: -0.34, y: -0.04, scale: 0.40, rot: -0.96, z: -0.32, appearStart: 0.20, bloomStart: 0.14, swayPhase: 3.4, flipX: true },
    { key: 'greenLeaves', kind: 'leaf', x: 0.34, y: -0.04, scale: 0.40, rot: 0.96, z: -0.31, appearStart: 0.22, bloomStart: 0.16, swayPhase: 4.1, flipX: false },

    // --- Luxury Blush & Cream Paper Wrapping Cone ---
    { key: 'bouquetWrapping', kind: 'wrap', x: 0.0, y: 0.14, scale: 0.98, rot: 0.0, z: -0.22, appearStart: 0.0, bloomStart: 0.0, swayPhase: 0.0, flipX: false },

    // --- Outer Flower Buds Peeking Around Crown ---
    { key: 'flowerBud', kind: 'bud', x: -0.23, y: -0.34, scale: 0.21, rot: -0.42, z: -0.14, appearStart: 0.30, bloomStart: 0.20, swayPhase: 0.8, flipX: false },
    { key: 'flowerBud', kind: 'bud', x: 0.22, y: -0.35, scale: 0.21, rot: 0.38, z: -0.13, appearStart: 0.32, bloomStart: 0.24, swayPhase: 2.2, flipX: true },
    { key: 'flowerBud', kind: 'bud', x: -0.36, y: -0.13, scale: 0.19, rot: -0.78, z: -0.10, appearStart: 0.35, bloomStart: 0.28, swayPhase: 3.6, flipX: false },
    { key: 'flowerBud', kind: 'bud', x: 0.36, y: -0.13, scale: 0.19, rot: 0.78, z: -0.10, appearStart: 0.37, bloomStart: 0.30, swayPhase: 4.8, flipX: true },
    { key: 'flowerBud', kind: 'bud', x: 0.03, y: -0.42, scale: 0.20, rot: 0.05, z: -0.16, appearStart: 0.28, bloomStart: 0.18, swayPhase: 5.5, flipX: false },

    // --- Secondary & Outer Blush-Pink Garden Roses ---
    { key: 'pinkRose', kind: 'rose', x: -0.24, y: -0.21, scale: 0.27, rot: -0.25, z: -0.04, appearStart: 0.38, bloomStart: 0.18, swayPhase: 0.5, flipX: false },
    { key: 'pinkRose', kind: 'rose', x: 0.24, y: -0.21, scale: 0.27, rot: 0.24, z: -0.03, appearStart: 0.40, bloomStart: 0.22, swayPhase: 1.9, flipX: true },
    { key: 'pinkRose', kind: 'rose', x: -0.09, y: -0.31, scale: 0.25, rot: -0.12, z: -0.06, appearStart: 0.36, bloomStart: 0.14, swayPhase: 3.1, flipX: false },
    { key: 'pinkRose', kind: 'rose', x: 0.11, y: -0.30, scale: 0.25, rot: 0.14, z: -0.05, appearStart: 0.42, bloomStart: 0.26, swayPhase: 4.4, flipX: true },
    { key: 'pinkRose', kind: 'rose', x: -0.28, y: -0.02, scale: 0.26, rot: -0.38, z: 0.06, appearStart: 0.46, bloomStart: 0.34, swayPhase: 1.1, flipX: false },
    { key: 'pinkRose', kind: 'rose', x: 0.28, y: -0.02, scale: 0.26, rot: 0.36, z: 0.07, appearStart: 0.48, bloomStart: 0.36, swayPhase: 2.8, flipX: true },

    // --- Mid-Layer Accent Foliage ---
    { key: 'greenLeaves', kind: 'leaf', x: -0.18, y: 0.06, scale: 0.30, rot: -0.82, z: 0.10, appearStart: 0.44, bloomStart: 0.30, swayPhase: 5.1, flipX: true },
    { key: 'greenLeaves', kind: 'leaf', x: 0.18, y: 0.06, scale: 0.30, rot: 0.82, z: 0.11, appearStart: 0.45, bloomStart: 0.32, swayPhase: 0.9, flipX: false },

    // --- Hero Pink Stargazer Lilies (staggered independent bloom) ---
    { key: 'pinkLily', kind: 'lily', x: -0.16, y: -0.15, scale: 0.36, rot: -0.28, z: 0.18, appearStart: 0.52, bloomStart: 0.28, swayPhase: 1.2, flipX: true },
    { key: 'pinkLily', kind: 'lily', x: 0.17, y: -0.14, scale: 0.36, rot: 0.26, z: 0.20, appearStart: 0.55, bloomStart: 0.34, swayPhase: 2.7, flipX: false },
    { key: 'pinkLily', kind: 'lily', x: -0.15, y: 0.03, scale: 0.34, rot: -0.20, z: 0.26, appearStart: 0.60, bloomStart: 0.44, swayPhase: 4.0, flipX: false },
    { key: 'pinkLily', kind: 'lily', x: 0.16, y: 0.03, scale: 0.34, rot: 0.22, z: 0.27, appearStart: 0.62, bloomStart: 0.48, swayPhase: 5.3, flipX: true },

    // --- Front Nestling Blush Roses ---
    { key: 'pinkRose', kind: 'rose', x: 0.0, y: 0.07, scale: 0.28, rot: 0.04, z: 0.31, appearStart: 0.64, bloomStart: 0.52, swayPhase: 3.3, flipX: false },
    { key: 'pinkRose', kind: 'rose', x: -0.22, y: 0.09, scale: 0.23, rot: -0.32, z: 0.29, appearStart: 0.66, bloomStart: 0.54, swayPhase: 0.6, flipX: true },
    { key: 'pinkRose', kind: 'rose', x: 0.22, y: 0.09, scale: 0.23, rot: 0.30, z: 0.30, appearStart: 0.67, bloomStart: 0.56, swayPhase: 4.7, flipX: false },

    // --- Centerpiece Hero Stargazer Pink Lily ---
    { key: 'pinkLily', kind: 'lily', x: 0.0, y: -0.09, scale: 0.42, rot: -0.03, z: 0.36, appearStart: 0.58, bloomStart: 0.40, swayPhase: 2.0, flipX: false },

    // --- Satin Ribbon Bow Tied at Wrapping Waist ---
    { key: 'decorativeRibbon', kind: 'ribbon', x: 0.0, y: 0.365, scale: 0.35, rot: 0.0, z: 0.44, appearStart: 0.26, bloomStart: 0.20, swayPhase: 0.0, flipX: false },
  ];
}

/**
 * Loads a single transparent image asset asynchronously.
 *
 * @param {string} url
 * @returns {Promise<HTMLImageElement>}
 */
function loadImageElement(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load bouquet asset: ${url}`));
    img.src = url;
  });
}

/**
 * Preloads all bespoke transparent PNG/WebP botanical & butterfly layers.
 *
 * @param {Record<string, string>} [assetMap=BOUQUET_CONFIG.assets]
 * @returns {Promise<Record<string, HTMLImageElement>>}
 */
export async function loadBouquetAssets(assetMap = BOUQUET_CONFIG.assets) {
  const entries = Object.entries(assetMap);
  const loaded = {};

  await Promise.all(
    entries.map(async ([key, url]) => {
      loaded[key] = await loadImageElement(url);
    })
  );

  return loaded;
}

/**
 * Creates a reusable Surprise 2 bouquet animation state object.
 *
 * @param {Partial<typeof BOUQUET_CONFIG>} [options={}]
 */
export function createBouquetState(options = {}) {
  const motes = [];
  for (let i = 0; i < 42; i++) {
    const seed = (i * 9301 + 49297) % 233280;
    const r1 = seed / 233280;
    const r2 = ((seed * 7 + 131) % 233280) / 233280;
    const r3 = ((seed * 13 + 733) % 233280) / 233280;
    motes.push({
      x: r1,
      y: r2,
      radius: 0.9 + r3 * 1.9,
      speedY: 0.008 + r1 * 0.016,
      driftPhase: r2 * Math.PI * 2,
      warm: i % 3 !== 0,
      baseAlpha: 0.16 + r3 * 0.34,
    });
  }

  return {
    config: {
      ...BOUQUET_CONFIG,
      ...options,
      stages: {
        ...BOUQUET_CONFIG.stages,
        ...(options.stages || {}),
      },
    },
    status: 'idle', // 'idle' | 'running' | 'paused' | 'disposed'
    stage: BOUQUET_STAGES.IDLE,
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
    layers: buildBouquetLayers(),
    motes,

    // Butterfly sparkle trail ring buffer (pre-allocated, zero GC)
    trail: Array.from({ length: 34 }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
      size: 2,
    })),
    trailCursor: 0,
    trailEmitAccMs: 0,

    // Current butterfly kinematics state
    butterfly: {
      visible: false,
      x: 0,
      y: 0,
      z: 1, // < 0 renders behind bouquet; >= 0 renders in front
      scale: 1,
      heading: 0,
      flapAngle: 0,
      flapPhase: 0,
      alpha: 0,
    },

    callbacks: {
      onStageChange: null,
      onMessageReveal: null,
      onFrame: null,
    },

    _visibilityHandler: null,
    _resizeObserver: null,
  };
}

/**
 * Resolves the active stage for the given elapsed milliseconds.
 */
function resolveBouquetStage(elapsedMs, stages) {
  if (elapsedMs < stages.blackScreenEndMs) return BOUQUET_STAGES.BLACK_SCREEN;
  if (elapsedMs < stages.butterflyEnterEndMs) return BOUQUET_STAGES.BUTTERFLY_ENTER;
  if (elapsedMs < stages.bouquetAppearEndMs) return BOUQUET_STAGES.BOUQUET_EMERGE;
  if (elapsedMs < stages.bloomRotateEndMs) return BOUQUET_STAGES.BLOOM_ROTATE;
  if (elapsedMs < stages.butterflyOrbitEndMs) return BOUQUET_STAGES.BUTTERFLY_ORBIT;
  return BOUQUET_STAGES.MESSAGE_REVEAL;
}

/**
 * Synchronizes bouquet canvas HiDPI backing resolution to its container element.
 */
export function resizeBouquetCanvas(state) {
  if (!state || !state.canvas) return;
  const rect = state.canvas.getBoundingClientRect();
  const w = Math.max(300, Math.round(rect.width || window.innerWidth || 960));
  const h = Math.max(300, Math.round(rect.height || window.innerHeight || 720));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  state.logicalWidth = w;
  state.logicalHeight = h;
  state.dpr = dpr;

  const targetW = Math.round(w * dpr);
  const targetH = Math.round(h * dpr);
  if (state.canvas.width !== targetW || state.canvas.height !== targetH) {
    state.canvas.width = targetW;
    state.canvas.height = targetH;
  }
}

/**
 * Computes natural 3D-projected butterfly flight coordinates & articulated wingbeat angle.
 */
function updateButterflyKinematics(state, deltaMs) {
  const { elapsedMs, logicalWidth: w, logicalHeight: h, config, butterfly } = state;
  const st = config.stages;

  const cx = w * 0.5;
  const bouquetCenterY = h * 0.39;
  const radius = Math.min(w * 0.64, h * 0.54) * 0.52;

  if (elapsedMs < st.blackScreenEndMs * 0.85) {
    butterfly.visible = false;
    butterfly.alpha = 0;
    return;
  }

  butterfly.visible = true;
  const prevX = butterfly.x;
  const prevY = butterfly.y;

  let flapSpeed = 10.5;

  if (elapsedMs < st.butterflyEnterEndMs) {
    // STAGE 2: Graceful diagonal S-curve glide across the pure black screen
    const t = clamp01(
      (elapsedMs - st.blackScreenEndMs * 0.85) /
        (st.butterflyEnterEndMs - st.blackScreenEndMs * 0.85)
    );
    const e = easeInOutSine(t);
    butterfly.x = w * (-0.08 + e * 0.68) + Math.sin(t * Math.PI * 2.2) * (w * 0.05);
    butterfly.y = h * (0.28 + Math.sin(t * Math.PI * 1.4) * 0.14) - e * h * 0.06;
    butterfly.z = 0.8 + Math.sin(t * Math.PI) * 0.25;
    butterfly.alpha = easeOutCubic(Math.min(1, t * 4));
    flapSpeed = 13.0;
  } else if (elapsedMs < st.bouquetAppearEndMs) {
    // STAGE 3: Butterfly arcs softly over center as the bouquet materializes underneath
    const t = clamp01(
      (elapsedMs - st.butterflyEnterEndMs) /
        (st.bouquetAppearEndMs - st.butterflyEnterEndMs)
    );
    const angle = -0.3 + t * Math.PI * 1.15;
    butterfly.x = cx + Math.cos(angle) * radius * 0.72;
    butterfly.y = bouquetCenterY - radius * 0.52 + Math.sin(angle * 2) * (radius * 0.16);
    butterfly.z = Math.sin(angle) * 0.5 + 0.35;
    butterfly.alpha = 1;
    flapSpeed = 11.2;
  } else if (elapsedMs < st.bloomRotateEndMs) {
    // STAGE 4: Hovers delicately near the upper pink Stargazer lily as flowers bloom
    const t = clamp01(
      (elapsedMs - st.bouquetAppearEndMs) /
        (st.bloomRotateEndMs - st.bouquetAppearEndMs)
    );
    const hoverAngle = t * Math.PI * 1.65;
    butterfly.x = cx + Math.cos(hoverAngle + 2.5) * radius * 0.48;
    butterfly.y = bouquetCenterY - radius * 0.44 + Math.sin(hoverAngle * 1.3) * (radius * 0.15);
    butterfly.z = 0.65 + Math.cos(hoverAngle) * 0.25;
    butterfly.alpha = 1;
    // Gentle slower wingbeats while hovering near the lily petals
    flapSpeed = 8.4;
  } else {
    // STAGE 5 & STAGE 6: Serene 3D orbital figure-eight around the completed bouquet
    // Passes naturally both in front of (z >= 0) and behind (z < 0) the blooms!
    const orbitSec = (elapsedMs - st.bloomRotateEndMs) * 0.001;
    const phase = orbitSec * 0.72 + 0.35;
    const orbitRx = radius * 0.96;
    const orbitRy = radius * 0.36;

    butterfly.x = cx + Math.sin(phase) * orbitRx;
    butterfly.y =
      bouquetCenterY -
      radius * 0.24 +
      Math.sin(phase * 2) * orbitRy * 0.55 +
      Math.cos(phase * 0.5) * (radius * 0.12);
    butterfly.z = Math.cos(phase); // smoothly oscillates [-1, +1] for true front/back depth sorting
    butterfly.alpha = 1;
    flapSpeed = 9.8 + Math.max(0, Math.cos(phase * 2)) * 2.4;
  }

  // Smooth heading tangent so the butterfly banks naturally along its flight direction
  if (prevX !== 0 || prevY !== 0) {
    const vx = butterfly.x - prevX;
    const vy = butterfly.y - prevY;
    if (Math.hypot(vx, vy) > 0.15) {
      const targetHeading = Math.atan2(vy, vx) + Math.PI * 0.5;
      // Smooth angular interpolation avoiding wrap jumps
      let diff = targetHeading - butterfly.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      butterfly.heading += diff * Math.min(1, deltaMs * 0.009);
    }
  }

  // Depth perspective scale
  butterfly.scale = 0.84 + (butterfly.z + 1) * 0.14;

  // Articulated wing-flap rhythm with subtle glide pauses
  const secDelta = deltaMs * 0.001;
  butterfly.flapPhase += secDelta * flapSpeed;
  const glideMod = 0.75 + 0.25 * Math.sin(elapsedMs * 0.0013);
  butterfly.flapAngle = Math.sin(butterfly.flapPhase) * 1.18 * glideMod;

  // Emit delicate luminescent azure/pearl stardust particles during active flight
  state.trailEmitAccMs += deltaMs;
  if (!state.reducedMotion && state.trailEmitAccMs >= 42 && butterfly.alpha > 0.2) {
    state.trailEmitAccMs = 0;
    const mote = state.trail[state.trailCursor];
    state.trailCursor = (state.trailCursor + 1) % state.trail.length;
    mote.active = true;
    mote.x = butterfly.x + (Math.sin(elapsedMs * 0.03) * 4);
    mote.y = butterfly.y + (Math.cos(elapsedMs * 0.027) * 4);
    mote.vx = (Math.cos(elapsedMs * 0.019) * 8);
    mote.vy = 10 + Math.abs(Math.sin(elapsedMs * 0.023)) * 12;
    mote.life = 0;
    mote.maxLife = 0.85 + (state.trailCursor % 5) * 0.14;
    mote.size = 1.2 + (state.trailCursor % 3) * 0.75;
  }
}

/**
 * Advances bouquet emergence, individual flower bloom/sway, ambient motes,
 * butterfly flight, and stage transitions.
 *
 * @param {ReturnType<typeof createBouquetState>} state
 * @param {number} deltaMs
 */
export function updateBouquetScene(state, deltaMs) {
  const safeDelta = Math.max(0, Math.min(deltaMs, 64));
  state.elapsedMs += safeDelta;

  const prevStage = state.stage;
  const nextStage = state.reducedMotion
    ? state.elapsedMs < 900
      ? BOUQUET_STAGES.BOUQUET_EMERGE
      : BOUQUET_STAGES.MESSAGE_REVEAL
    : resolveBouquetStage(state.elapsedMs, state.config.stages);
  state.stage = nextStage;

  // Update ambient floating dust/pollen motes
  const sec = safeDelta * 0.001;
  if (!state.reducedMotion) {
    for (let i = 0; i < state.motes.length; i++) {
      const m = state.motes[i];
      m.y -= m.speedY * sec;
      if (m.y < -0.04) {
        m.y = 1.04;
      }
    }
  }

  // Update butterfly sparkle wake particles
  for (let i = 0; i < state.trail.length; i++) {
    const tr = state.trail[i];
    if (!tr.active) continue;
    tr.life += sec;
    if (tr.life >= tr.maxLife) {
      tr.active = false;
    } else {
      tr.x += tr.vx * sec;
      tr.y += tr.vy * sec;
    }
  }

  updateButterflyKinematics(state, safeDelta);

  if (prevStage !== nextStage && typeof state.callbacks.onStageChange === 'function') {
    state.callbacks.onStageChange(nextStage, BOUQUET_STAGE_LABELS[nextStage]);
  }

  if (!state.messageRevealed && nextStage === BOUQUET_STAGES.MESSAGE_REVEAL) {
    state.messageRevealed = true;
    if (typeof state.callbacks.onMessageReveal === 'function') {
      state.callbacks.onMessageReveal();
    }
  }
}

/**
 * Draws the articulated Blue Morpho butterfly using its separate body, left wing,
 * and right wing transparent layers with realistic 3D foreshortened wingbeats.
 */
function drawArticulatedButterfly(ctx, state) {
  const { butterfly, assets, logicalWidth, logicalHeight } = state;
  if (!butterfly.visible || butterfly.alpha <= 0.01 || !assets) return;

  const bodyImg = assets.butterflyBody;
  const leftWingImg = assets.butterflyWingLeft;
  const rightWingImg = assets.butterflyWingRight;
  if (!bodyImg || !leftWingImg || !rightWingImg) return;

  const baseSize = Math.min(logicalWidth, logicalHeight) * 0.105 * butterfly.scale;
  const wingFlapCos = Math.cos(butterfly.flapAngle);
  // Foreshortening scale along X axis creates realistic 3D wingbeat motion
  const wingScaleX = 0.20 + 0.80 * Math.abs(wingFlapCos);
  const wingTilt = Math.sin(butterfly.flapAngle) * 0.14;

  ctx.save();
  ctx.translate(butterfly.x, butterfly.y);
  ctx.rotate(butterfly.heading);
  ctx.globalAlpha = butterfly.alpha;

  // Soft understated atmospheric sheen around the Morpho butterfly (never harsh neon)
  const halo = ctx.createRadialGradient(0, 0, baseSize * 0.08, 0, 0, baseSize * 0.9);
  halo.addColorStop(0, 'rgba(65, 165, 255, 0.20)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, baseSize * 0.9, 0, Math.PI * 2);
  ctx.fill();

  const wingH = baseSize * 0.94;
  const wingW = wingH * (leftWingImg.naturalWidth / Math.max(1, leftWingImg.naturalHeight));
  const bodyH = baseSize * 0.66;
  const bodyW = bodyH * (bodyImg.naturalWidth / Math.max(1, bodyImg.naturalHeight));

  // Subtle shadow under wings
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 6;

  // Left wing pivoted cleanly along its inner right hinge edge
  ctx.save();
  ctx.translate(-bodyW * 0.14, 0);
  ctx.rotate(-wingTilt);
  ctx.scale(wingScaleX, 1);
  ctx.drawImage(leftWingImg, -wingW, -wingH * 0.52, wingW, wingH);
  ctx.restore();

  // Right wing pivoted cleanly along its inner left hinge edge
  ctx.save();
  ctx.translate(bodyW * 0.14, 0);
  ctx.rotate(wingTilt);
  ctx.scale(wingScaleX, 1);
  ctx.drawImage(rightWingImg, 0, -wingH * 0.52, wingW, wingH);
  ctx.restore();

  // Separate butterfly body & antennae centered above wing hinges
  ctx.shadowBlur = 4;
  ctx.drawImage(bodyImg, -bodyW * 0.5, -bodyH * 0.56, bodyW, bodyH);

  ctx.restore();
}

/**
 * Draws the multi-layered 2.5D animated flower bouquet with independent per-flower
 * blooming, natural drop shadows, depth parallax, and gentle floating rotation.
 */
function drawLayeredBouquet(ctx, state) {
  const { elapsedMs, logicalWidth: w, logicalHeight: h, config, assets, layers } = state;
  if (!assets) return;

  const st = config.stages;
  if (!state.reducedMotion && elapsedMs < st.butterflyEnterEndMs * 0.92) {
    return;
  }

  const appearDuration = st.bouquetAppearEndMs - st.butterflyEnterEndMs * 0.92;
  const appearProgress = state.reducedMotion
    ? clamp01(elapsedMs / 900)
    : clamp01((elapsedMs - st.butterflyEnterEndMs * 0.92) / appearDuration);

  const bloomDuration = st.bloomRotateEndMs - st.bouquetAppearEndMs * 0.82;
  const bloomProgress = state.reducedMotion
    ? 1
    : clamp01((elapsedMs - st.bouquetAppearEndMs * 0.82) / bloomDuration);

  // Smooth onset of gentle 2.5D floating & sculptural rotation from Stage 4 onward
  const floatOnset = state.reducedMotion
    ? 0
    : easeInOutSine(clamp01((elapsedMs - st.bouquetAppearEndMs * 0.88) / 2400));

  const timeSec = elapsedMs * 0.001;
  // Responsive scale keeps full floral crown & leaves generously framed on desktop and 390px mobile
  const bouquetScale = Math.min(w * 0.64, h * 0.54);
  const baseCx = w * 0.5;
  const baseCy = h * 0.39;

  // Gentle vertical levitation + subtle sculptural roll/yaw
  const floatY = Math.sin(timeSec * 0.92) * 8.5 * floatOnset;
  const riseY = (1 - easeOutCubic(appearProgress)) * 38;
  const globalRoll = Math.sin(timeSec * 0.56) * 0.036 * floatOnset;
  const globalYaw = Math.sin(timeSec * 0.48) * 0.16 * floatOnset;

  // Subtle romantic warm studio backlight halo (very soft — zero neon)
  const haloAlpha = easeOutCubic(appearProgress) * 0.13;
  if (haloAlpha > 0.005) {
    const grad = ctx.createRadialGradient(
      baseCx,
      baseCy - bouquetScale * 0.04 + floatY,
      bouquetScale * 0.06,
      baseCx,
      baseCy - bouquetScale * 0.04 + floatY,
      bouquetScale * 0.68
    );
    grad.addColorStop(0, `rgba(255, 198, 218, ${haloAlpha.toFixed(3)})`);
    grad.addColorStop(0.55, `rgba(215, 145, 175, ${(haloAlpha * 0.4).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  ctx.save();
  ctx.translate(baseCx, baseCy + floatY + riseY);
  ctx.rotate(globalRoll);

  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    const img = assets[layer.key];
    if (!img) continue;

    // Staggered emergence per depth layer during Stage 3
    const layerAppear = easeOutCubic(
      clamp01((appearProgress - layer.appearStart * 0.68) / 0.36)
    );
    if (layerAppear <= 0.005) continue;

    // Independent organic blooming curve for lilies, roses, buds & foliage during Stage 4
    const isBloomable =
      layer.kind === 'lily' ||
      layer.kind === 'rose' ||
      layer.kind === 'bud' ||
      layer.kind === 'leaf';

    const localBloom = isBloomable
      ? easeOutQuint(clamp01((bloomProgress - layer.bloomStart * 0.55) / 0.52))
      : 1;

    // Bloom scale opens gracefully from furled (0.58–0.72) to lush full bloom (1.0)
    const bloomStartScale =
      layer.kind === 'lily'
        ? 0.56
        : layer.kind === 'rose'
          ? 0.64
          : layer.kind === 'bud'
            ? 0.72
            : layer.kind === 'leaf'
              ? 0.78
              : 0.90;

    const scaleNow =
      layer.scale *
      (bloomStartScale + (1 - bloomStartScale) * localBloom) *
      (0.86 + 0.14 * layerAppear);

    // Subtle organic petal breathing & gentle independent flower sway
    const breath = isBloomable
      ? 1 + Math.sin(timeSec * 1.15 + layer.swayPhase) * 0.018 * floatOnset
      : 1;
    const microSway = isBloomable
      ? Math.sin(timeSec * 0.85 + layer.swayPhase) * 0.032 * floatOnset
      : 0;
    const bloomUnfurlRot =
      layer.kind === 'lily' || layer.kind === 'rose'
        ? (1 - localBloom) * (layer.x < 0 ? -0.18 : 0.18)
        : 0;

    // 2.5D parallax displacement driven by depth z & gentle rotational yaw
    const parallaxX = layer.z * globalYaw * bouquetScale * 0.36;
    const parallaxScale = 1 + layer.z * 0.045 * Math.cos(timeSec * 0.48) * floatOnset;

    const px = layer.x * bouquetScale + parallaxX;
    const py = layer.y * bouquetScale + (1 - layerAppear) * 18;

    const drawSize = bouquetScale * scaleNow * breath * parallaxScale;
    const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
    const drawW = aspect >= 1 ? drawSize : drawSize * aspect;
    const drawH = aspect >= 1 ? drawSize / aspect : drawSize;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(layer.rot + microSway + bloomUnfurlRot);
    if (layer.flipX) {
      ctx.scale(-1, 1);
    }

    ctx.globalAlpha = layerAppear;

    // Realistic inter-layer depth shadow (stronger on foreground hero lilies & satin ribbon)
    if (layer.z > 0.05) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.56)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetX = -globalYaw * 18;
      ctx.shadowOffsetY = 9;
    } else if (layer.kind === 'wrap') {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 14;
    } else {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 6;
    }

    ctx.drawImage(img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Renders one full frame of the Surprise 2 flower bouquet & butterfly scene.
 *
 * @param {ReturnType<typeof createBouquetState>} state
 */
export function renderBouquetFrame(state) {
  const { ctx, logicalWidth: w, logicalHeight: h, dpr, config, butterfly } = state;
  if (!ctx || w <= 0 || h <= 0) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Pure #000000 black background
  ctx.fillStyle = config.backgroundColor;
  ctx.fillRect(0, 0, w, h);

  // Subtle floating romantic light motes
  const timeSec = state.elapsedMs * 0.001;
  const moteFade = easeOutCubic(clamp01(state.elapsedMs / 1800));
  if (moteFade > 0.01) {
    for (let i = 0; i < state.motes.length; i++) {
      const m = state.motes[i];
      const mx = m.x * w + Math.sin(timeSec * 0.7 + m.driftPhase) * 14;
      const my = m.y * h;
      const twinkle = 0.55 + 0.45 * Math.sin(timeSec * 1.9 + m.driftPhase);
      ctx.fillStyle = m.warm
        ? `rgba(255, 224, 236, ${(m.baseAlpha * twinkle * moteFade).toFixed(3)})`
        : `rgba(175, 218, 255, ${(m.baseAlpha * 0.85 * twinkle * moteFade).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(mx, my, m.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Butterfly sparkle wake particles (subtle luminescent trail)
  for (let i = 0; i < state.trail.length; i++) {
    const tr = state.trail[i];
    if (!tr.active) continue;
    const t = tr.life / tr.maxLife;
    const alpha = (1 - t) * (1 - t) * 0.62;
    ctx.fillStyle = `rgba(120, 200, 255, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(tr.x, tr.y, tr.size * (1 - t * 0.4), 0, Math.PI * 2);
    ctx.fill();
  }

  // True 3D depth sorting: if butterfly is behind the bouquet (z < 0), draw it first!
  const butterflyBehind = butterfly.visible && butterfly.z < 0;
  if (butterflyBehind) {
    drawArticulatedButterfly(ctx, state);
  }

  drawLayeredBouquet(ctx, state);

  if (!butterflyBehind) {
    drawArticulatedButterfly(ctx, state);
  }
}

/**
 * Internal requestAnimationFrame loop.
 */
function tickBouquet(state, nowMs) {
  if (state.status !== 'running') return;

  const deltaMs = state.lastFrameMs > 0 ? nowMs - state.lastFrameMs : 16.67;
  state.lastFrameMs = nowMs;

  updateBouquetScene(state, deltaMs);
  renderBouquetFrame(state);

  if (typeof state.callbacks.onFrame === 'function') {
    state.callbacks.onFrame({
      elapsedMs: state.elapsedMs,
      stage: state.stage,
      stageLabel: BOUQUET_STAGE_LABELS[state.stage],
      messageRevealed: state.messageRevealed,
    });
  }

  state.rafId = requestAnimationFrame((ts) => tickBouquet(state, ts));
}

/**
 * Attaches clean visibility & resize listeners once per active bouquet controller.
 */
function attachBouquetListeners(state) {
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
        state.rafId = requestAnimationFrame((ts) => tickBouquet(state, ts));
      }
    };
    document.addEventListener('visibilitychange', state._visibilityHandler);
  }

  if (typeof ResizeObserver !== 'undefined' && state.canvas && !state._resizeObserver) {
    state._resizeObserver = new ResizeObserver(() => {
      resizeBouquetCanvas(state);
      if (state.status !== 'running') {
        renderBouquetFrame(state);
      }
    });
    state._resizeObserver.observe(state.canvas);
  }
}

/**
 * Starts the 6-stage Surprise 2 animated flower bouquet experience on the target Canvas.
 *
 * @param {ReturnType<typeof createBouquetState>} state
 * @param {HTMLCanvasElement} canvas
 * @param {{
 *   ignoreReducedMotion?: boolean,
 *   onStageChange?: (stage: string, label: string) => void,
 *   onMessageReveal?: () => void,
 *   onFrame?: (info: object) => void
 * }} [callbacks={}]
 */
export async function startBouquetSurprise(state, canvas, callbacks = {}) {
  if (!state || state.status === 'disposed') {
    throw new Error('startBouquetSurprise requires an active BouquetState.');
  }
  if (!canvas) {
    throw new Error('startBouquetSurprise requires a valid HTMLCanvasElement.');
  }

  stopBouquet(state);

  state.canvas = canvas;
  state.ctx = canvas.getContext('2d', { alpha: false });
  state.callbacks.onStageChange = callbacks.onStageChange || state.callbacks.onStageChange;
  state.callbacks.onMessageReveal = callbacks.onMessageReveal || state.callbacks.onMessageReveal;
  state.callbacks.onFrame = callbacks.onFrame || state.callbacks.onFrame;
  state.reducedMotion = !callbacks.ignoreReducedMotion && prefersReducedMotion();

  resizeBouquetCanvas(state);

  // Paint pure black immediately while transparent botanical layers preload
  state.ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  state.ctx.fillStyle = state.config.backgroundColor;
  state.ctx.fillRect(0, 0, state.logicalWidth, state.logicalHeight);

  if (!state.assets) {
    state.assets = await loadBouquetAssets(state.config.assets);
  }

  // Reset timeline cleanly to Stage 1
  state.elapsedMs = 0;
  state.lastFrameMs = 0;
  state.stage = BOUQUET_STAGES.BLACK_SCREEN;
  state.messageRevealed = false;
  state.wasPausedByVisibility = false;
  state.butterfly.visible = false;
  state.butterfly.x = 0;
  state.butterfly.y = 0;
  state.butterfly.heading = 0;
  state.butterfly.flapPhase = 0;
  for (let i = 0; i < state.trail.length; i++) {
    state.trail[i].active = false;
  }

  attachBouquetListeners(state);

  state.status = 'running';
  renderBouquetFrame(state);

  if (typeof state.callbacks.onStageChange === 'function') {
    state.callbacks.onStageChange(
      BOUQUET_STAGES.BLACK_SCREEN,
      BOUQUET_STAGE_LABELS[BOUQUET_STAGES.BLACK_SCREEN]
    );
  }

  state.rafId = requestAnimationFrame((ts) => tickBouquet(state, ts));
  return state;
}

/**
 * Deterministically steps the bouquet scene to a target timestamp in ms
 * (useful for reproducible stage screenshots and recording verification).
 */
export function stepBouquetToTime(state, targetMs, stepMs = 33.33) {
  if (!state || !state.assets) return;
  if (targetMs < state.elapsedMs) {
    state.elapsedMs = 0;
    state.messageRevealed = false;
    state.butterfly.x = 0;
    state.butterfly.y = 0;
    state.butterfly.heading = 0;
    for (let i = 0; i < state.trail.length; i++) {
      state.trail[i].active = false;
    }
  }
  while (state.elapsedMs < targetMs) {
    const step = Math.min(stepMs, targetMs - state.elapsedMs);
    updateBouquetScene(state, step);
  }
  renderBouquetFrame(state);
}

/**
 * Replays the full 6-stage bouquet surprise cleanly from Stage 1 without re-fetching assets.
 */
export function replayBouquet(state) {
  if (!state || !state.canvas) return false;
  return startBouquetSurprise(state, state.canvas, state.callbacks);
}

/**
 * Stops the bouquet requestAnimationFrame loop cleanly.
 */
export function stopBouquet(state) {
  if (!state) return;
  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
  state.status = 'idle';
  state.lastFrameMs = 0;
  state.wasPausedByVisibility = false;
}

/**
 * Releases listeners, observers, and references cleanly to avoid memory leaks.
 */
export function disposeBouquet(state) {
  if (!state) return;
  stopBouquet(state);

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
