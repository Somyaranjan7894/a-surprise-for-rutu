/**
 * @file animation.js
 * @description Cinematic Canvas 2D particle formation engine for Digital ASCII Portrait.
 * Animates thousands of individually coloured programming characters (up to 85,000 in ULTRA)
 * through four choreographed stages:
 *   STAGE A — Black Screen (sparse floating ambient characters)
 *   STAGE B — Character Scatter (deterministic scattered drifting field)
 *   STAGE C — Character Formation (staggered wave flight with quintic easing, trails & arrival glow)
 *   STAGE D — Final Portrait (smooth settle into exact Phase 4 static rendering, then idle hold)
 *
 * Uses Structure-of-Arrays TypedArrays, a progressive offscreen settled layer, and
 * sliding-window active particle updates to maintain smooth FPS with zero memory leaks.
 */

import {
  ANIMATION_SPEED_PRESETS,
  DEFAULT_ANIMATION_CONFIG,
  LUMINANCE_WEIGHTS,
  resolveRenderConfig,
} from './config.js';
import {
  applyResponsiveCanvasStyle,
  buildOpticalToneLUT,
  computeRenderLayout,
  renderPortrait,
} from './asciiRenderer.js';

export const ANIMATION_STAGES = Object.freeze({
  IDLE: 'IDLE',
  BLACK_SCREEN: 'STAGE_A_BLACK_SCREEN',
  SCATTER: 'STAGE_B_SCATTER',
  FORMATION: 'STAGE_C_FORMATION',
  FINAL: 'STAGE_D_FINAL_PORTRAIT',
});

export const ANIMATION_STAGE_LABELS = Object.freeze({
  [ANIMATION_STAGES.IDLE]: 'Static Portrait',
  [ANIMATION_STAGES.BLACK_SCREEN]: 'Stage A · Black Screen',
  [ANIMATION_STAGES.SCATTER]: 'Stage B · Character Scatter',
  [ANIMATION_STAGES.FORMATION]: 'Stage C · Portrait Formation',
  [ANIMATION_STAGES.FINAL]: 'Stage D · Final Portrait',
});

/**
 * Deterministic Mulberry32 PRNG for repeatable, balanced scatter and wave jitter.
 *
 * @param {number} seed
 * @returns {() => number} Float in [0, 1)
 */
function createSeededRandom(seed) {
  let a = seed >>> 0;
  return function nextRandom() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Smooth quintic ease-in-out for natural acceleration and soft final settling.
 *
 * @param {number} t Progress in [0, 1]
 * @returns {number}
 */
function easeInOutQuint(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < 0.5
    ? 16 * t * t * t * t * t
    : 1 - Math.pow(-2 * t + 2, 5) * 0.5;
}

/**
 * Smooth cubic ease-out for gentle ambient fade-ins and arrival glow decay.
 *
 * @param {number} t Progress in [0, 1]
 * @returns {number}
 */
function easeOutCubic(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

/**
 * Checks whether the user prefers reduced motion via OS/browser accessibility setting.
 *
 * @returns {boolean}
 */
function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Creates a reusable animation state controller object.
 *
 * @param {Partial<typeof DEFAULT_ANIMATION_CONFIG>} [options={}]
 */
export function createAnimationState(options = {}) {
  const speedKey =
    options.speedPreset && ANIMATION_SPEED_PRESETS[options.speedPreset]
      ? options.speedPreset
      : DEFAULT_ANIMATION_CONFIG.speedPreset;
  const durationMs =
    typeof options.durationMs === 'number' && options.durationMs >= 1000
      ? options.durationMs
      : ANIMATION_SPEED_PRESETS[speedKey].durationMs;

  return {
    // Configuration
    config: {
      ...DEFAULT_ANIMATION_CONFIG,
      ...options,
      speedPreset: speedKey,
      durationMs,
    },

    // Lifecycle & playback state
    status: 'idle', // 'idle' | 'running' | 'paused' | 'completed' | 'disposed'
    stage: ANIMATION_STAGES.IDLE,
    rafId: null,
    elapsedMs: 0,
    lastFrameMs: 0,
    reducedMotion: false,
    wasPausedByVisibility: false,

    // Target rendering context & source data
    canvas: null,
    ctx: null,
    matrix: null,
    renderOptions: null,
    renderConfig: null,
    layout: null,

    // Persistent offscreen layer holding all permanently settled characters
    settledCanvas: null,
    settledCtx: null,
    settledCount: 0,

    // Structure-of-Arrays particle store
    particles: null,

    // Sliding window cursors over particles.sortedOrder
    settledCursor: 0,
    activeCursor: 0,

    // Compact ring buffer of recently arrived particle indices for subtle arrival glow
    recentArrivals: new Int32Array(600),
    recentArrivalCount: 0,

    // Reusable RGB CSS string cache scoped to this animation instance
    rgbCache: new Map(),

    // FPS & performance telemetry
    metrics: {
      frameCount: 0,
      fps: 0,
      avgFps: 0,
      minFps: Infinity,
      maxFrameMs: 0,
      totalFrameTimeMs: 0,
      fpsSampleStartMs: 0,
      fpsSampleFrames: 0,
    },

    // Event callbacks
    callbacks: {
      onFrame: null,
      onStageChange: null,
      onComplete: null,
    },

    // Bound visibility handler reference for clean removal
    _visibilityHandler: null,
  };
}

/**
 * Retrieves or caches a CSS rgb(r,g,b) string with bounded cache size.
 *
 * @param {Map<number, string>} cache
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {string}
 */
function getRgb(cache, r, g, b) {
  const key = (r << 16) | (g << 8) | b;
  let str = cache.get(key);
  if (str === undefined) {
    str = `rgb(${r},${g},${b})`;
    if (cache.size > 65536) {
      cache.clear();
    }
    cache.set(key, str);
  }
  return str;
}

/**
 * Initializes the Structure-of-Arrays TypedArray particle system from a Phase 2/4
 * CharacterMatrix and exact Phase 4 render layout.
 *
 * Every cell receives:
 * - character index & exact Phase 4 tone-mapped RGB colour
 * - deterministic scattered starting coordinates (startX, startY)
 * - exact destination coordinates (destX, destY) matching renderPortrait()
 * - smooth curved trajectory arc offsets & gentle floating drift parameters
 * - staggered wave delay radiating organically from the portrait face/focal region
 * - individual movement speed & progress tracker
 *
 * @param {ReturnType<typeof createAnimationState>} state
 * @param {object} matrix Structured CharacterMatrix
 * @param {ReturnType<typeof computeRenderLayout>} layout Exact Phase 4 render layout
 * @param {ReturnType<typeof resolveRenderConfig>} renderConfig
 */
export function initializeParticles(state, matrix, layout, renderConfig) {
  const cols = matrix.cols;
  const rows = matrix.rows;
  const count = cols * rows;
  const rampChars = Array.from(matrix.ramp);

  const cellW = layout.cellWidth;
  const cellH = layout.cellHeight;
  const halfW = cellW * 0.5;
  const halfH = cellH * 0.5;
  const logicalW = layout.logicalWidth;
  const logicalH = layout.logicalHeight;

  const charIdx = new Uint16Array(count);
  const rArr = new Uint8Array(count);
  const gArr = new Uint8Array(count);
  const bArr = new Uint8Array(count);

  const startX = new Float32Array(count);
  const startY = new Float32Array(count);
  const launchX = new Float32Array(count);
  const launchY = new Float32Array(count);
  const destX = new Float32Array(count);
  const destY = new Float32Array(count);
  const curX = new Float32Array(count);
  const curY = new Float32Array(count);
  const prevX = new Float32Array(count);
  const prevY = new Float32Array(count);
  const ctrlOffsetX = new Float32Array(count);
  const ctrlOffsetY = new Float32Array(count);

  const driftPhase = new Float32Array(count);
  const driftAmp = new Float32Array(count);
  const delay = new Float32Array(count);
  const duration = new Float32Array(count);
  const speed = new Float32Array(count);
  const progress = new Float32Array(count);
  const settledAt = new Float32Array(count);
  const pState = new Uint8Array(count); // 0 = waiting, 1 = flying, 2 = settled
  const sortedOrder = new Uint32Array(count);

  const rand = createSeededRandom(state.config.seed ^ (count * 2654435761));

  // Match Phase 4 optical tone mapping & colour intensity identically
  const intensity = renderConfig.colorIntensity;
  const adjustColor = Math.abs(intensity - 1.0) > 0.001;
  const applyOpticalTone =
    Math.abs(renderConfig.blackCanvasGain - 1.0) > 0.001 ||
    Math.abs(renderConfig.shadowGamma - 1.0) > 0.001;
  const opticalLut = applyOpticalTone
    ? buildOpticalToneLUT(renderConfig.blackCanvasGain, renderConfig.shadowGamma)
    : null;

  const wR = LUMINANCE_WEIGHTS.r;
  const wG = LUMINANCE_WEIGHTS.g;
  const wB = LUMINANCE_WEIGHTS.b;

  const hasBuffers =
    matrix.buffers &&
    matrix.buffers.r &&
    matrix.buffers.g &&
    matrix.buffers.b &&
    matrix.buffers.charIndex;

  // Stage timing window in milliseconds
  const totalMs = state.config.durationMs;
  const formationStartMs = totalMs * state.config.stages.scatterEnd;
  const formationEndMs = totalMs * state.config.stages.formationEnd;
  const formationWindowMs = Math.max(800, formationEndMs - formationStartMs);

  // Adaptive per-particle flight duration: smoother, broader flight overlap avoids blocky pop-ins
  const baseFlightRatio = count > 60000 ? 0.29 : count > 30000 ? 0.33 : 0.36;
  const baseFlightMs = Math.max(620, Math.min(2800, formationWindowMs * baseFlightRatio));
  const maxDelaySpanMs = Math.max(300, formationWindowMs - baseFlightMs * 1.24);

  // Focal origin near upper-center face/eyes for organic wave crystallization
  const focalX = logicalW * 0.51;
  const focalY = logicalH * 0.35;
  const faceRx = Math.max(1, logicalW * 0.25);
  const faceRy = Math.max(1, logicalH * 0.23);
  const maxDist = Math.hypot(
    Math.max(focalX, logicalW - focalX),
    Math.max(focalY, logicalH - focalY)
  );
  const edgeSalienceBuf =
    matrix.buffers && matrix.buffers.edgeSalience ? matrix.buffers.edgeSalience : null;

  // Deterministic ambient candidate pool (biased gently toward visible bright/midtone cells)
  const ambientCount = Math.min(count, state.config.ambientGlyphCount);
  const ambientIndices = new Uint32Array(ambientCount);
  const ambientStride = Math.max(1, Math.floor(count / ambientCount));

  // Scatter field subset for Stage B (balanced visual density without screen clutter)
  const scatterVisualCount = Math.min(count, Math.max(2400, Math.min(4800, Math.floor(count * 0.14))));
  const scatterIndices = new Uint32Array(scatterVisualCount);
  const scatterStride = Math.max(1, Math.floor(count / scatterVisualCount));

  let ambCursor = 0;
  let scatCursor = 0;

  let idx = 0;
  for (let row = 0; row < rows; row++) {
    const dy = row * cellH + halfH;
    const normY = row / Math.max(1, rows - 1);

    for (let col = 0; col < cols; col++) {
      const dx = col * cellW + halfW;
      const normX = col / Math.max(1, cols - 1);

      let r;
      let g;
      let b;
      let cIdx;

      if (hasBuffers) {
        r = matrix.buffers.r[idx];
        g = matrix.buffers.g[idx];
        b = matrix.buffers.b[idx];
        cIdx = matrix.buffers.charIndex[idx];
      } else {
        const cell = matrix.cells[row][col];
        r = cell.r;
        g = cell.g;
        b = cell.b;
        cIdx = cell.charIndex;
      }

      if (adjustColor) {
        const luma = wR * r + wG * g + wB * b;
        r = luma + (r - luma) * intensity;
        g = luma + (g - luma) * intensity;
        b = luma + (b - luma) * intensity;
        r = r < 0 ? 0 : r > 255 ? 255 : r;
        g = g < 0 ? 0 : g > 255 ? 255 : g;
        b = b < 0 ? 0 : b > 255 ? 255 : b;
      }

      if (opticalLut) {
        const maxC = r >= g ? (r >= b ? r : b) : g >= b ? g : b;
        const maxIdx = maxC >= 255 ? 255 : maxC <= 0 ? 0 : Math.round(maxC);
        if (maxIdx > 0) {
          const scale = opticalLut[maxIdx] / maxC;
          r = Math.round(r * scale);
          g = Math.round(g * scale);
          b = Math.round(b * scale);
        } else {
          r = 0;
          g = 0;
          b = 0;
        }
      } else if (adjustColor) {
        r = Math.round(r);
        g = Math.round(g);
        b = Math.round(b);
      }

      charIdx[idx] = cIdx;
      rArr[idx] = r;
      gArr[idx] = g;
      bArr[idx] = b;

      destX[idx] = dx;
      destY[idx] = dy;

      // Deterministic scattered start position (organic orbital dispersion across canvas)
      const angle = rand() * Math.PI * 2;
      const spreadRadius = (0.14 + Math.pow(rand(), 0.72) * 0.58) * Math.max(logicalW, logicalH);
      let sx = dx + Math.cos(angle) * spreadRadius;
      let sy = dy + Math.sin(angle) * spreadRadius;

      // Gently fold far-out positions back near canvas margins so scatter fills viewport cleanly
      const padX = logicalW * 0.08;
      const padY = logicalH * 0.08;
      if (sx < -padX || sx > logicalW + padX) {
        sx = rand() * logicalW;
      }
      if (sy < -padY || sy > logicalH + padY) {
        sy = rand() * logicalH;
      }

      startX[idx] = sx;
      startY[idx] = sy;
      launchX[idx] = sx;
      launchY[idx] = sy;
      curX[idx] = sx;
      curY[idx] = sy;
      prevX[idx] = sx;
      prevY[idx] = sy;

      // Subtle perpendicular arc control offset for graceful curved motion
      const vx = dx - sx;
      const vy = dy - sy;
      const curveSign = rand() < 0.5 ? -1 : 1;
      const curveScale = (0.06 + rand() * 0.14) * curveSign;
      ctrlOffsetX[idx] = -vy * curveScale;
      ctrlOffsetY[idx] = vx * curveScale;

      driftPhase[idx] = rand() * Math.PI * 2;
      driftAmp[idx] = 4 + rand() * 14;

      // Facial-feature-priority progressive wave:
      // 1) High-salience contours around eyes, eyebrows, nose, lips & earrings lead smoothly
      // 2) Facial skin midtones & hair waves crystallize outward naturally
      // 3) Clothing & warm background settle around the completed likeness with broad organic jitter
      const radialDist = Math.hypot(dx - focalX, dy - focalY) / Math.max(1, maxDist);
      const diagonalWave = normY * 0.52 + normX * 0.48;
      const fx = (dx - focalX) / faceRx;
      const fy = (dy - focalY) / faceRy;
      const faceAffinity = Math.exp(-0.5 * (fx * fx + fy * fy));
      const salience = edgeSalienceBuf ? edgeSalienceBuf[idx] / 255 : 0;
      const featureLead = salience * (0.12 + 0.20 * faceAffinity) + faceAffinity * 0.08;
      const rawWave = radialDist * 0.48 + diagonalWave * 0.26 + rand() * 0.26 - featureLead;
      const waveFactor = Math.min(1, Math.max(0, rawWave * 1.06));
      const pSpeed = 0.85 + rand() * 0.30;

      speed[idx] = pSpeed;
      delay[idx] = formationStartMs + waveFactor * maxDelaySpanMs;
      duration[idx] = baseFlightMs / pSpeed;
      progress[idx] = 0;
      settledAt[idx] = -1;
      pState[idx] = 0;
      sortedOrder[idx] = idx;

      if (ambCursor < ambientCount && idx % ambientStride === 0) {
        ambientIndices[ambCursor++] = idx;
      }
      if (scatCursor < scatterVisualCount && idx % scatterStride === 0) {
        scatterIndices[scatCursor++] = idx;
      }

      idx++;
    }
  }

  // Sort particle indices by ascending launch delay so updates run in O(active) sliding window
  sortedOrder.sort((a, b) => delay[a] - delay[b]);

  state.particles = {
    count,
    cols,
    rows,
    rampChars,
    charIdx,
    r: rArr,
    g: gArr,
    b: bArr,
    startX,
    startY,
    launchX,
    launchY,
    destX,
    destY,
    curX,
    curY,
    prevX,
    prevY,
    ctrlOffsetX,
    ctrlOffsetY,
    driftPhase,
    driftAmp,
    delay,
    duration,
    speed,
    progress,
    settledAt,
    state: pState,
    sortedOrder,
    ambientIndices: ambientIndices.subarray(0, ambCursor),
    scatterIndices: scatterIndices.subarray(0, scatCursor),
  };

  state.settledCursor = 0;
  state.activeCursor = 0;
  state.settledCount = 0;
  state.recentArrivalCount = 0;

  return state.particles;
}

/**
 * Prepares or resets the persistent offscreen settledCanvas matching the exact
 * HiDPI backing resolution and logical transform of the primary canvas.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 */
function resetSettledLayer(state) {
  const { layout, renderConfig } = state;

  if (!state.settledCanvas) {
    state.settledCanvas = document.createElement('canvas');
    state.settledCtx = state.settledCanvas.getContext('2d', { alpha: false });
  }

  const sc = state.settledCanvas;
  const sctx = state.settledCtx;

  if (sc.width !== layout.backingWidth || sc.height !== layout.backingHeight) {
    sc.width = layout.backingWidth;
    sc.height = layout.backingHeight;
  }

  const scaleX = layout.backingWidth / layout.logicalWidth;
  const scaleY = layout.backingHeight / layout.logicalHeight;

  sctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  sctx.fillStyle = renderConfig.backgroundColor;
  sctx.fillRect(0, 0, layout.logicalWidth, layout.logicalHeight);
  sctx.font = layout.fontSpec;
  sctx.textAlign = 'center';
  sctx.textBaseline = 'middle';
}

/**
 * Resets all particle runtime positions and states back to t = 0 without reallocating arrays.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 */
function resetParticleProgress(state) {
  const p = state.particles;
  if (!p) return;

  for (let i = 0; i < p.count; i++) {
    p.launchX[i] = p.startX[i];
    p.launchY[i] = p.startY[i];
    p.curX[i] = p.startX[i];
    p.curY[i] = p.startY[i];
    p.prevX[i] = p.startX[i];
    p.prevY[i] = p.startY[i];
    p.progress[i] = 0;
    p.settledAt[i] = -1;
    p.state[i] = 0;
  }

  state.settledCursor = 0;
  state.activeCursor = 0;
  state.settledCount = 0;
  state.recentArrivalCount = 0;
  state.elapsedMs = 0;
  state.stage = ANIMATION_STAGES.BLACK_SCREEN;

  state.metrics.frameCount = 0;
  state.metrics.fps = 0;
  state.metrics.avgFps = 0;
  state.metrics.minFps = Infinity;
  state.metrics.maxFrameMs = 0;
  state.metrics.totalFrameTimeMs = 0;
  state.metrics.fpsSampleStartMs = 0;
  state.metrics.fpsSampleFrames = 0;

  resetSettledLayer(state);
}

/**
 * Resolves the current choreographed stage for a normalized timeline position [0..1].
 *
 * @param {number} normT
 * @param {typeof DEFAULT_ANIMATION_CONFIG.stages} stages
 */
function resolveStage(normT, stages) {
  if (normT < stages.blackScreenEnd) return ANIMATION_STAGES.BLACK_SCREEN;
  if (normT < stages.scatterEnd) return ANIMATION_STAGES.SCATTER;
  if (normT < stages.formationEnd) return ANIMATION_STAGES.FORMATION;
  return ANIMATION_STAGES.FINAL;
}

/**
 * Stamps a batch of newly settled particles permanently onto the offscreen settledCanvas
 * at their exact Phase 4 destination coordinates and RGB colours.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 * @param {number[]} arrivedIndices
 */
function stampSettledParticles(state, arrivedIndices) {
  if (arrivedIndices.length === 0) return;
  const sctx = state.settledCtx;
  const p = state.particles;
  const cache = state.rgbCache;

  let lastColorKey = -1;
  for (let i = 0; i < arrivedIndices.length; i++) {
    const idx = arrivedIndices[i];
    const r = p.r[idx];
    const g = p.g[idx];
    const b = p.b[idx];
    if (r === 0 && g === 0 && b === 0) continue;

    const colorKey = (r << 16) | (g << 8) | b;
    if (colorKey !== lastColorKey) {
      sctx.fillStyle = getRgb(cache, r, g, b);
      lastColorKey = colorKey;
    }
    sctx.fillText(p.rampChars[p.charIdx[idx]], p.destX[idx], p.destY[idx]);
  }
}

/**
 * Advances particle physics, sliding-window launch activation, quintic flight easing,
 * and progressive settling for the current elapsed animation timestamp.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 * @param {number} deltaMs Milliseconds elapsed since previous update
 * @returns {{ stageChanged: boolean, completed: boolean, activeCount: number }}
 */
export function updateParticles(state, deltaMs) {
  const p = state.particles;
  if (!p) {
    return { stageChanged: false, completed: true, activeCount: 0 };
  }

  // Clamp deltaMs so tab switches or debugger pauses never cause wild position jumps
  const safeDelta = Math.max(0, Math.min(deltaMs, 64));
  state.elapsedMs = Math.min(state.config.durationMs, state.elapsedMs + safeDelta);

  const elapsed = state.elapsedMs;
  const totalMs = state.config.durationMs;
  const normT = totalMs > 0 ? elapsed / totalMs : 1;

  const prevStage = state.stage;
  const nextStage = resolveStage(normT, state.config.stages);
  const stageChanged = prevStage !== nextStage;
  state.stage = nextStage;

  // Reduced-motion accessibility path: gentle fade settle without high-speed particle flight
  if (state.reducedMotion) {
    if (normT >= 1) {
      state.settledCount = p.count;
      return { stageChanged, completed: true, activeCount: 0 };
    }
    return { stageChanged, completed: false, activeCount: 0 };
  }

  const order = p.sortedOrder;
  const count = p.count;
  const timeSec = elapsed * 0.001;

  // 1. Activate particles whose launch delay has been reached
  while (state.activeCursor < count && p.delay[order[state.activeCursor]] <= elapsed) {
    const idx = order[state.activeCursor];
    if (p.state[idx] === 0) {
      p.state[idx] = 1;
      // Start smoothly from the drifted position so there is zero snap at launch
      const phase = p.driftPhase[idx];
      const amp = p.driftAmp[idx];
      const driftX = p.startX[idx] + Math.cos(timeSec * 1.15 + phase) * amp;
      const driftY = p.startY[idx] + Math.sin(timeSec * 0.95 + phase * 1.3) * amp;
      p.launchX[idx] = driftX;
      p.launchY[idx] = driftY;
      p.curX[idx] = driftX;
      p.curY[idx] = driftY;
      p.prevX[idx] = driftX;
      p.prevY[idx] = driftY;
    }
    state.activeCursor++;
  }

  // 2. Update active in-flight particles inside sliding window [settledCursor .. activeCursor)
  const newlySettled = [];
  const arrivalCap = state.recentArrivals.length;

  for (let wi = state.settledCursor; wi < state.activeCursor; wi++) {
    const idx = order[wi];
    if (p.state[idx] !== 1) continue;

    const rawProg = (elapsed - p.delay[idx]) / p.duration[idx];
    if (rawProg >= 1) {
      p.progress[idx] = 1;
      p.prevX[idx] = p.curX[idx];
      p.prevY[idx] = p.curY[idx];
      p.curX[idx] = p.destX[idx];
      p.curY[idx] = p.destY[idx];
      p.state[idx] = 2;
      p.settledAt[idx] = elapsed;
      state.settledCount++;
      newlySettled.push(idx);

      // Track a bounded sample of recent arrivals for subtle arrival shimmer
      if (state.recentArrivalCount < arrivalCap && (idx & 3) === 0) {
        state.recentArrivals[state.recentArrivalCount++] = idx;
      }
    } else {
      const t = rawProg < 0 ? 0 : rawProg;
      p.progress[idx] = t;
      const eased = easeInOutQuint(t);
      const inv = 1 - eased;
      // Quadratic Bézier-style smooth arc: P(u) = lerp(start, dest, u) + 2*u*(1-u)*ctrlOffset
      const arcWeight = 2 * eased * inv;

      p.prevX[idx] = p.curX[idx];
      p.prevY[idx] = p.curY[idx];
      p.curX[idx] = p.launchX[idx] * inv + p.destX[idx] * eased + p.ctrlOffsetX[idx] * arcWeight;
      p.curY[idx] = p.launchY[idx] * inv + p.destY[idx] * eased + p.ctrlOffsetY[idx] * arcWeight;
    }
  }

  // Advance settledCursor past contiguous settled particles at front of window
  while (state.settledCursor < state.activeCursor && p.state[order[state.settledCursor]] === 2) {
    state.settledCursor++;
  }

  // Stamp newly arrived particles onto the persistent offscreen settledCanvas
  if (newlySettled.length > 0) {
    stampSettledParticles(state, newlySettled);
  }

  // Compact expired arrival glows in-place (zero allocation)
  const glowMs = state.config.arrivalGlowMs;
  let writeIdx = 0;
  for (let i = 0; i < state.recentArrivalCount; i++) {
    const pIdx = state.recentArrivals[i];
    if (elapsed - p.settledAt[pIdx] < glowMs) {
      state.recentArrivals[writeIdx++] = pIdx;
    }
  }
  state.recentArrivalCount = writeIdx;

  // Ensure every particle settles cleanly before Stage D completes
  if (normT >= state.config.stages.formationEnd && state.settledCount < count) {
    const remaining = [];
    for (let wi = state.settledCursor; wi < count; wi++) {
      const idx = order[wi];
      if (p.state[idx] !== 2) {
        p.progress[idx] = 1;
        p.curX[idx] = p.destX[idx];
        p.curY[idx] = p.destY[idx];
        p.state[idx] = 2;
        p.settledAt[idx] = elapsed;
        state.settledCount++;
        remaining.push(idx);
      }
    }
    state.settledCursor = count;
    state.activeCursor = count;
    stampSettledParticles(state, remaining);
  }

  const completed = elapsed >= totalMs && state.settledCount >= count;
  return {
    stageChanged,
    completed,
    activeCount: Math.max(0, state.activeCursor - state.settledCursor),
  };
}

/**
 * Renders the current animation frame onto the primary Canvas 2D context.
 * Combines the persistent settled layer with subtle Stage A ambient glyphs,
 * Stage B scattered field, Stage C active flying code streams + subtle trails,
 * and understated arrival highlights.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 * @param {CanvasRenderingContext2D} [targetCtx]
 */
export function renderAnimationFrame(state, targetCtx) {
  const ctx = targetCtx || state.ctx;
  const p = state.particles;
  const { layout, renderConfig, config } = state;
  if (!ctx || !p || !layout) return;

  const logicalW = layout.logicalWidth;
  const logicalH = layout.logicalHeight;
  const scaleX = layout.backingWidth / logicalW;
  const scaleY = layout.backingHeight / logicalH;

  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

  // Reduced-motion gentle opacity reveal directly over exact settled portrait
  if (state.reducedMotion) {
    const normT = Math.min(1, state.elapsedMs / Math.max(1, config.durationMs));
    ctx.fillStyle = renderConfig.backgroundColor;
    ctx.fillRect(0, 0, logicalW, logicalH);
    ctx.save();
    ctx.globalAlpha = easeOutCubic(normT);
    ctx.drawImage(state.settledCanvas, 0, 0, logicalW, logicalH);
    ctx.restore();
    return;
  }

  // 1. Blit persistent settled characters layer (includes solid #000000 background)
  ctx.drawImage(state.settledCanvas, 0, 0, logicalW, logicalH);

  ctx.font = layout.fontSpec;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const elapsed = state.elapsedMs;
  const totalMs = config.durationMs;
  const normT = totalMs > 0 ? elapsed / totalMs : 1;
  const timeSec = elapsed * 0.001;
  const cache = state.rgbCache;

  const stageAEnd = config.stages.blackScreenEnd;
  const stageBEnd = config.stages.scatterEnd;

  // 2. STAGE A & STAGE B — Ambient floating & scattered drifting characters
  if (normT < stageBEnd + 0.14) {
    // Stage A sparse floating constellation
    const ambFadeIn = easeOutCubic(Math.min(1, normT / (stageAEnd * 0.85)));
    const ambFadeOut =
      normT <= stageBEnd
        ? 1
        : 1 - easeOutCubic(Math.min(1, (normT - stageBEnd) / 0.14));
    const ambAlpha = ambFadeIn * ambFadeOut;

    if (ambAlpha > 0.01) {
      const amb = p.ambientIndices;
      ctx.globalAlpha = ambAlpha * 0.88;
      for (let i = 0; i < amb.length; i++) {
        const idx = amb[i];
        if (p.state[idx] !== 0) continue;
        const r = p.r[idx];
        const g = p.g[idx];
        const b = p.b[idx];
        if (r + g + b < 24) continue;

        const phase = p.driftPhase[idx];
        const amp = p.driftAmp[idx];
        const x = p.startX[idx] + Math.cos(timeSec * 1.15 + phase) * amp;
        const y = p.startY[idx] + Math.sin(timeSec * 0.95 + phase * 1.3) * amp;

        // Subtle shimmer brightness variation
        const shimmer = 0.82 + 0.18 * Math.sin(timeSec * 2.4 + phase * 2.1);
        const sr = Math.min(255, Math.round(r * shimmer));
        const sg = Math.min(255, Math.round(g * shimmer));
        const sb = Math.min(255, Math.round(b * shimmer));

        ctx.fillStyle = getRgb(cache, sr, sg, sb);
        ctx.fillText(p.rampChars[p.charIdx[idx]], x, y);
      }
    }

    // Stage B broader deterministic scatter field fading in smoothly
    if (normT >= stageAEnd * 0.75) {
      const scatIn = easeOutCubic(
        Math.min(1, (normT - stageAEnd * 0.75) / (stageBEnd - stageAEnd * 0.75))
      );
      const scatOut =
        normT <= stageBEnd
          ? 1
          : 1 - easeOutCubic(Math.min(1, (normT - stageBEnd) / 0.14));
      const scatAlpha = scatIn * scatOut;

      if (scatAlpha > 0.01) {
        const scat = p.scatterIndices;
        ctx.globalAlpha = scatAlpha * 0.78;
        for (let i = 0; i < scat.length; i++) {
          const idx = scat[i];
          if (p.state[idx] !== 0) continue;
          const r = p.r[idx];
          const g = p.g[idx];
          const b = p.b[idx];
          if (r + g + b < 18) continue;

          const phase = p.driftPhase[idx];
          const amp = p.driftAmp[idx];
          const x = p.startX[idx] + Math.cos(timeSec * 1.15 + phase) * amp;
          const y = p.startY[idx] + Math.sin(timeSec * 0.95 + phase * 1.3) * amp;

          ctx.fillStyle = getRgb(cache, r, g, b);
          ctx.fillText(p.rampChars[p.charIdx[idx]], x, y);
        }
      }
    }
  }

  // 3. STAGE C — Active flying characters with subtle motion trails
  const windowSpan = state.activeCursor - state.settledCursor;
  if (windowSpan > 0) {
    const order = p.sortedOrder;
    const maxDraw = config.maxActiveFlyingDraw;
    // Frame-budgeted deterministic stride keeps ULTRA (85k glyphs) silky smooth
    const stride = windowSpan > maxDraw ? Math.ceil(windowSpan / maxDraw) : 1;
    const trailAlpha = config.trailAlpha;

    // Pass 3a: Subtle character trails behind mid-flight high-velocity glyphs
    if (trailAlpha > 0.01) {
      ctx.globalAlpha = trailAlpha;
      const trailStride = stride * 2;
      for (let wi = state.settledCursor; wi < state.activeCursor; wi += trailStride) {
        const idx = order[wi];
        if (p.state[idx] !== 1) continue;
        const prog = p.progress[idx];
        if (prog < 0.08 || prog > 0.92) continue;

        const r = p.r[idx];
        const g = p.g[idx];
        const b = p.b[idx];
        if (r + g + b < 24) continue;

        const tx = p.curX[idx] - (p.curX[idx] - p.prevX[idx]) * 2.2;
        const ty = p.curY[idx] - (p.curY[idx] - p.prevY[idx]) * 2.2;

        ctx.fillStyle = getRgb(cache, r, g, b);
        ctx.fillText(p.rampChars[p.charIdx[idx]], tx, ty);
      }
    }

    // Pass 3b: Crisp flying characters travelling smoothly toward exact destinations
    ctx.globalAlpha = 1.0;
    for (let wi = state.settledCursor; wi < state.activeCursor; wi += stride) {
      const idx = order[wi];
      if (p.state[idx] !== 1) continue;

      const r = p.r[idx];
      const g = p.g[idx];
      const b = p.b[idx];
      if (r === 0 && g === 0 && b === 0) continue;

      // Subtle mid-flight luminance breath (gentle +7% peak, no harsh flashing)
      const prog = p.progress[idx];
      const breath = 1 + 0.07 * Math.sin(prog * Math.PI);
      const cr = Math.min(255, Math.round(r * breath));
      const cg = Math.min(255, Math.round(g * breath));
      const cb = Math.min(255, Math.round(b * breath));

      ctx.fillStyle = getRgb(cache, cr, cg, cb);
      ctx.fillText(p.rampChars[p.charIdx[idx]], p.curX[idx], p.curY[idx]);
    }
  }

  // 4. Subtle arrival glow on recently settled characters (decays smoothly over 180 ms)
  if (state.recentArrivalCount > 0) {
    const glowMs = config.arrivalGlowMs;
    for (let i = 0; i < state.recentArrivalCount; i++) {
      const idx = state.recentArrivals[i];
      const age = elapsed - p.settledAt[idx];
      if (age < 0 || age >= glowMs) continue;

      const decay = 1 - easeOutCubic(age / glowMs);
      const r = p.r[idx];
      const g = p.g[idx];
      const b = p.b[idx];
      if (r + g + b < 30) continue;

      const gr = Math.min(255, Math.round(r + (255 - r) * 0.24 * decay));
      const gg = Math.min(255, Math.round(g + (255 - g) * 0.24 * decay));
      const gb = Math.min(255, Math.round(b + (255 - b) * 0.24 * decay));

      ctx.globalAlpha = 0.42 * decay;
      ctx.fillStyle = getRgb(cache, gr, gg, gb);
      ctx.fillText(p.rampChars[p.charIdx[idx]], p.destX[idx], p.destY[idx]);
    }
  }

  ctx.globalAlpha = 1.0;
}

/**
 * Internal requestAnimationFrame loop driver.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 * @param {number} nowMs
 */
function tickAnimation(state, nowMs) {
  if (state.status !== 'running') return;

  const frameStart = performance.now();
  const deltaMs = state.lastFrameMs > 0 ? nowMs - state.lastFrameMs : 16.67;
  state.lastFrameMs = nowMs;

  const { stageChanged, completed, activeCount } = updateParticles(state, deltaMs);

  if (completed) {
    finalizeCompletedPortrait(state);
    return;
  }

  renderAnimationFrame(state, state.ctx);

  // Track real frame-rate and frame-cost telemetry
  const frameWorkMs = performance.now() - frameStart;
  const m = state.metrics;
  m.frameCount++;
  m.totalFrameTimeMs += frameWorkMs;
  if (frameWorkMs > m.maxFrameMs) m.maxFrameMs = frameWorkMs;

  if (m.fpsSampleStartMs === 0) {
    m.fpsSampleStartMs = nowMs;
  }
  m.fpsSampleFrames++;
  const sampleElapsed = nowMs - m.fpsSampleStartMs;
  if (sampleElapsed >= 250) {
    const currentFps = (m.fpsSampleFrames * 1000) / sampleElapsed;
    m.fps = Number(currentFps.toFixed(1));
    if (currentFps > 0 && currentFps < m.minFps) {
      m.minFps = Number(currentFps.toFixed(1));
    }
    m.fpsSampleStartMs = nowMs;
    m.fpsSampleFrames = 0;
  }

  if (stageChanged && typeof state.callbacks.onStageChange === 'function') {
    state.callbacks.onStageChange(state.stage, ANIMATION_STAGE_LABELS[state.stage]);
  }

  if (typeof state.callbacks.onFrame === 'function') {
    state.callbacks.onFrame({
      elapsedMs: state.elapsedMs,
      durationMs: state.config.durationMs,
      progress: state.elapsedMs / Math.max(1, state.config.durationMs),
      stage: state.stage,
      stageLabel: ANIMATION_STAGE_LABELS[state.stage],
      settledCount: state.settledCount,
      totalCount: state.particles ? state.particles.count : 0,
      activeCount,
      fps: m.fps,
    });
  }

  state.rafId = requestAnimationFrame((ts) => tickAnimation(state, ts));
}

/**
 * Completes Stage D by invoking Phase 4's exact renderPortrait() so the final
 * on-screen artwork is 100% pixel-identical to the static rendering, then stops
 * all animation work cleanly.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 */
function finalizeCompletedPortrait(state) {
  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }

  state.status = 'completed';
  state.stage = ANIMATION_STAGES.FINAL;
  state.elapsedMs = state.config.durationMs;

  // Render exact Phase 4 static portrait onto the primary canvas
  const finalRenderMetrics = renderPortrait(
    state.canvas,
    state.matrix,
    state.renderOptions
  );

  const m = state.metrics;
  const totalSec = state.config.durationMs / 1000;
  m.avgFps = totalSec > 0 ? Number((m.frameCount / totalSec).toFixed(1)) : 0;
  if (!Number.isFinite(m.minFps)) {
    m.minFps = m.fps || m.avgFps;
  }

  if (typeof state.callbacks.onStageChange === 'function') {
    state.callbacks.onStageChange(
      ANIMATION_STAGES.FINAL,
      ANIMATION_STAGE_LABELS[ANIMATION_STAGES.FINAL]
    );
  }

  if (typeof state.callbacks.onFrame === 'function') {
    state.callbacks.onFrame({
      elapsedMs: state.config.durationMs,
      durationMs: state.config.durationMs,
      progress: 1,
      stage: ANIMATION_STAGES.FINAL,
      stageLabel: ANIMATION_STAGE_LABELS[ANIMATION_STAGES.FINAL],
      settledCount: state.particles ? state.particles.count : 0,
      totalCount: state.particles ? state.particles.count : 0,
      activeCount: 0,
      fps: m.avgFps,
    });
  }

  if (typeof state.callbacks.onComplete === 'function') {
    state.callbacks.onComplete({
      durationMs: state.config.durationMs,
      frameCount: m.frameCount,
      avgFps: m.avgFps,
      minFps: m.minFps,
      maxFrameMs: Number(m.maxFrameMs.toFixed(2)),
      avgFrameWorkMs:
        m.frameCount > 0 ? Number((m.totalFrameTimeMs / m.frameCount).toFixed(2)) : 0,
      finalRenderMetrics,
    });
  }
}

/**
 * Attaches a single visibilitychange listener to gracefully pause/resume when
 * the user switches browser tabs.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 */
function attachVisibilityListener(state) {
  if (typeof document === 'undefined' || state._visibilityHandler) return;

  state._visibilityHandler = () => {
    if (document.hidden) {
      if (state.status === 'running') {
        state.wasPausedByVisibility = true;
        pauseAnimation(state);
      }
    } else if (state.wasPausedByVisibility && state.status === 'paused') {
      state.wasPausedByVisibility = false;
      resumeAnimation(state);
    }
  };
  document.addEventListener('visibilitychange', state._visibilityHandler);
}

/**
 * Starts the cinematic ASCII character formation animation on the target Canvas.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 * @param {HTMLCanvasElement} canvas
 * @param {object} matrix Structured CharacterMatrix from imageProcessor.js
 * @param {object} [renderOptions={}] Phase 4 renderPortrait options
 * @param {{
 *   speedPreset?: 'SLOW' | 'NORMAL' | 'FAST',
 *   durationMs?: number,
 *   ignoreReducedMotion?: boolean,
 *   onFrame?: (info: object) => void,
 *   onStageChange?: (stage: string, label: string) => void,
 *   onComplete?: (summary: object) => void
 * }} [options={}]
 */
export function startFormation(state, canvas, matrix, renderOptions = {}, options = {}) {
  if (!state || state.status === 'disposed') {
    throw new Error('startFormation requires an active AnimationState.');
  }
  if (!canvas || !matrix) {
    throw new Error('startFormation requires a valid canvas and CharacterMatrix.');
  }

  // Cancel any previously running loop cleanly
  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }

  // Update target speed/duration if provided
  if (options.speedPreset && ANIMATION_SPEED_PRESETS[options.speedPreset]) {
    state.config.speedPreset = options.speedPreset;
    state.config.durationMs = ANIMATION_SPEED_PRESETS[options.speedPreset].durationMs;
  }
  if (typeof options.durationMs === 'number' && options.durationMs >= 1000) {
    state.config.durationMs = options.durationMs;
  }

  state.canvas = canvas;
  state.ctx = canvas.getContext('2d', { alpha: false });
  state.matrix = matrix;
  state.renderOptions = { ...renderOptions, mode: 'preview' };
  state.renderConfig = resolveRenderConfig(state.renderOptions);

  state.callbacks.onFrame = options.onFrame || state.callbacks.onFrame;
  state.callbacks.onStageChange = options.onStageChange || state.callbacks.onStageChange;
  state.callbacks.onComplete = options.onComplete || state.callbacks.onComplete;

  // Compute exact Phase 4 layout and prepare canvas dimensions identically
  const layout = computeRenderLayout(state.ctx, matrix, state.renderConfig, {
    maxDimension: state.renderConfig.maxPreviewDimension,
    pixelRatio: state.renderOptions.pixelRatio,
  });
  state.layout = layout;

  if (canvas.width !== layout.backingWidth || canvas.height !== layout.backingHeight) {
    canvas.width = layout.backingWidth;
    canvas.height = layout.backingHeight;
  }

  applyResponsiveCanvasStyle(canvas, layout.logicalWidth, layout.logicalHeight, {
    fitWidth: state.renderOptions.fitWidth,
    fitHeight: state.renderOptions.fitHeight,
  });

  state.reducedMotion = !options.ignoreReducedMotion && prefersReducedMotion();

  // Build particles & offscreen settled layer
  initializeParticles(state, matrix, layout, state.renderConfig);
  resetSettledLayer(state);

  // Under prefers-reduced-motion, pre-populate settledCanvas for calm cross-fade
  if (state.reducedMotion) {
    state.config.durationMs = Math.min(state.config.durationMs, 1400);
    renderPortrait(state.settledCanvas, matrix, {
      ...state.renderOptions,
      mode: 'preview',
      pixelRatio: layout.effectiveScale,
    });
  }

  attachVisibilityListener(state);

  state.status = 'running';
  state.stage = ANIMATION_STAGES.BLACK_SCREEN;
  state.elapsedMs = 0;
  state.lastFrameMs = 0;
  state.wasPausedByVisibility = false;

  // Paint initial pure-black Stage A frame immediately
  renderAnimationFrame(state, state.ctx);

  if (typeof state.callbacks.onStageChange === 'function') {
    state.callbacks.onStageChange(
      ANIMATION_STAGES.BLACK_SCREEN,
      ANIMATION_STAGE_LABELS[ANIMATION_STAGES.BLACK_SCREEN]
    );
  }

  state.rafId = requestAnimationFrame((ts) => tickAnimation(state, ts));
  return state;
}

/**
 * Pauses an actively running formation animation, preserving exact particle positions.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 */
export function pauseAnimation(state) {
  if (!state || state.status !== 'running') return false;
  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
  state.status = 'paused';
  state.lastFrameMs = 0;
  return true;
}

/**
 * Resumes a paused formation animation smoothly from its exact saved progress.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 */
export function resumeAnimation(state) {
  if (!state || state.status !== 'paused') return false;
  state.status = 'running';
  state.lastFrameMs = 0;
  state.wasPausedByVisibility = false;
  state.rafId = requestAnimationFrame((ts) => tickAnimation(state, ts));
  return true;
}

/**
 * Resets all particles deterministically back to Stage A and replays the full
 * cinematic formation from the beginning without re-processing the source photo.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 * @param {{ speedPreset?: 'SLOW' | 'NORMAL' | 'FAST', durationMs?: number }} [overrides={}]
 */
export function replayAnimation(state, overrides = {}) {
  if (!state || !state.canvas || !state.matrix) return false;

  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }

  let speedChanged = false;
  if (overrides.speedPreset && ANIMATION_SPEED_PRESETS[overrides.speedPreset]) {
    const newDur = ANIMATION_SPEED_PRESETS[overrides.speedPreset].durationMs;
    if (newDur !== state.config.durationMs) {
      speedChanged = true;
    }
    state.config.speedPreset = overrides.speedPreset;
    state.config.durationMs = newDur;
  }
  if (typeof overrides.durationMs === 'number' && overrides.durationMs >= 1000) {
    if (overrides.durationMs !== state.config.durationMs) {
      speedChanged = true;
    }
    state.config.durationMs = overrides.durationMs;
  }

  // Re-initialize particles cleanly so start positions and timing match the chosen speed
  if (speedChanged || !state.particles) {
    initializeParticles(state, state.matrix, state.layout, state.renderConfig);
  }
  resetParticleProgress(state);

  if (state.reducedMotion) {
    renderPortrait(state.settledCanvas, state.matrix, {
      ...state.renderOptions,
      mode: 'preview',
      pixelRatio: state.layout.effectiveScale,
    });
  }

  state.status = 'running';
  state.lastFrameMs = 0;
  state.wasPausedByVisibility = false;

  renderAnimationFrame(state, state.ctx);
  if (typeof state.callbacks.onStageChange === 'function') {
    state.callbacks.onStageChange(
      ANIMATION_STAGES.BLACK_SCREEN,
      ANIMATION_STAGE_LABELS[ANIMATION_STAGES.BLACK_SCREEN]
    );
  }

  state.rafId = requestAnimationFrame((ts) => tickAnimation(state, ts));
  return true;
}

/**
 * Stops the animation cleanly. Optionally renders the exact completed static
 * portrait immediately so the user is never left with a partial frame.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 * @param {{ renderFinalStatic?: boolean }} [options={}]
 */
export function stopAnimation(state, options = {}) {
  if (!state) return;
  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
  state.status = 'idle';
  state.stage = ANIMATION_STAGES.IDLE;
  state.wasPausedByVisibility = false;
  state.lastFrameMs = 0;

  if (options.renderFinalStatic && state.canvas && state.matrix) {
    renderPortrait(state.canvas, state.matrix, state.renderOptions || {});
  }
}

/**
 * Deterministically steps the animation to a target progress [0..1] in fixed
 * sub-steps (useful for reproducible visual inspection and frame capture).
 *
 * @param {ReturnType<typeof createAnimationState>} state
 * @param {number} targetProgress01
 * @param {number} [stepMs=33.33]
 */
export function stepAnimationToProgress(state, targetProgress01, stepMs = 33.33) {
  if (!state || !state.particles) return;
  const clamped = Math.max(0, Math.min(1, targetProgress01));
  const targetMs = state.config.durationMs * clamped;

  if (targetMs < state.elapsedMs) {
    resetParticleProgress(state);
  }

  while (state.elapsedMs < targetMs) {
    const step = Math.min(stepMs, targetMs - state.elapsedMs);
    const { completed } = updateParticles(state, step);
    if (completed) break;
  }

  if (clamped >= 1) {
    renderPortrait(state.canvas, state.matrix, state.renderOptions);
    state.stage = ANIMATION_STAGES.FINAL;
  } else {
    renderAnimationFrame(state, state.ctx);
  }
}

/**
 * Releases all offscreen canvases, TypedArrays, caches, and DOM event listeners
 * to guarantee zero memory leaks.
 *
 * @param {ReturnType<typeof createAnimationState>} state
 */
export function disposeAnimation(state) {
  if (!state) return;
  stopAnimation(state, { renderFinalStatic: false });

  if (state._visibilityHandler && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', state._visibilityHandler);
    state._visibilityHandler = null;
  }

  if (state.settledCanvas) {
    state.settledCanvas.width = 0;
    state.settledCanvas.height = 0;
    state.settledCanvas = null;
    state.settledCtx = null;
  }

  state.particles = null;
  state.matrix = null;
  state.canvas = null;
  state.ctx = null;
  state.layout = null;
  state.rgbCache.clear();
  state.status = 'disposed';
}
