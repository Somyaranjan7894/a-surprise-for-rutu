/**
 * @file asciiRenderer.js
 * @description High-resolution, high-performance pure-character HTML5 Canvas 2D
 * rendering engine for Digital ASCII Portrait. Renders structured CharacterMatrix
 * data solely as individually coloured monospace glyphs over pure black (#000000)
 * using:
 *  - Hue-preserving soft-shoulder optical tone mapping
 *  - Scanline cache-coherent row-major rendering
 *  - Monospace horizontal run-length fillText() batching (massive reduction in
 *    Canvas bridge calls and ctx.fillStyle parses with zero visual compromise)
 */

import {
  LUMINANCE_WEIGHTS,
  resolveRenderConfig,
} from './config.js';

const colorStringCache = new Map();
const opticalLutCache = new Map();

/**
 * Builds and caches a 256-entry hue-preserving optical tone LUT that compensates
 * for the ~55-60% pure-black inter-glyph space on #000000 while applying a smooth
 * tanh highlight shoulder above 208 so warm cream highlights never clip to white.
 *
 * @param {number} blackCanvasGain
 * @param {number} shadowGamma
 * @returns {Float32Array} Maps maxChannel (0..255) -> targetMax (0..255)
 */
export function buildOpticalToneLUT(blackCanvasGain, shadowGamma) {
  const key = `${blackCanvasGain.toFixed(3)}_${shadowGamma.toFixed(3)}`;
  const cached = opticalLutCache.get(key);
  if (cached) return cached;

  const lut = new Float32Array(256);
  const shoulderStart = 208;
  const shoulderHeadroom = 255 - shoulderStart;

  for (let i = 0; i < 256; i++) {
    if (i === 0) {
      lut[0] = 0;
      continue;
    }
    const gammaLifted =
      Math.abs(shadowGamma - 1.0) > 0.001
        ? 255 * Math.pow(i / 255, shadowGamma)
        : i;
    const boosted = gammaLifted * blackCanvasGain;
    if (boosted <= shoulderStart) {
      lut[i] = boosted;
    } else {
      const excess = boosted - shoulderStart;
      lut[i] = shoulderStart + shoulderHeadroom * Math.tanh(excess / 72);
    }
  }

  if (opticalLutCache.size > 32) {
    opticalLutCache.clear();
  }
  opticalLutCache.set(key, lut);
  return lut;
}

/**
 * Returns a cached CSS rgb(r,g,b) string for a packed 24-bit colour key.
 *
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {string}
 */
function getCachedRgbString(r, g, b) {
  const key = (r << 16) | (g << 8) | b;
  let str = colorStringCache.get(key);
  if (str === undefined) {
    str = `rgb(${r},${g},${b})`;
    if (colorStringCache.size > 120000) {
      colorStringCache.clear();
    }
    colorStringCache.set(key, str);
  }
  return str;
}

/**
 * Computes exact typographic layout metrics for a CharacterMatrix at the
 * requested font size and spacing while strictly preserving source proportions.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} matrix Structured CharacterMatrix from imageProcessor.js
 * @param {ReturnType<typeof resolveRenderConfig>} config
 * @param {{ maxDimension?: number, pixelRatio?: number }} [surfaceOptions={}]
 */
export function computeRenderLayout(ctx, matrix, config, surfaceOptions = {}) {
  const fontSpec = `${config.fontWeight} ${config.fontSize}px ${config.fontFamily}`;
  ctx.font = fontSpec;

  const measuredAdvance = ctx.measureText('M').width;
  const fallbackAdvance = config.fontSize * (matrix.metrics?.glyphAspectRatio || 0.55);
  const advanceWidth = measuredAdvance > 0 ? measuredAdvance : fallbackAdvance;

  // Match the exact glyphAspectRatio used by imageProcessor.js to compute rows
  const targetGlyphAspect =
    matrix.metrics &&
    Number.isFinite(matrix.metrics.glyphAspectRatio) &&
    matrix.metrics.glyphAspectRatio > 0
      ? matrix.metrics.glyphAspectRatio
      : advanceWidth / config.fontSize;

  // Proportional cell geometry: scaling charSpacing scales BOTH axes equally,
  // preserving facial proportions with zero horizontal overlap or distortion.
  const cellWidth = advanceWidth * config.charSpacing;
  const cellHeight = cellWidth / targetGlyphAspect;

  const logicalWidth = Math.max(1, Math.ceil(matrix.cols * cellWidth));
  const logicalHeight = Math.max(1, Math.ceil(matrix.rows * cellHeight));

  const requestedDpr =
    typeof surfaceOptions.pixelRatio === 'number' && Number.isFinite(surfaceOptions.pixelRatio)
      ? Math.max(1, surfaceOptions.pixelRatio)
      : Math.min(
          typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1,
          config.maxDevicePixelRatio
        );

  const maxDimension = surfaceOptions.maxDimension || config.maxPreviewDimension;

  // Clamp backing store dimensions safely within GPU/Canvas limits without altering aspect ratio
  const maxLogicalEdge = Math.max(logicalWidth, logicalHeight);
  const effectiveScale =
    maxLogicalEdge * requestedDpr > maxDimension
      ? maxDimension / maxLogicalEdge
      : requestedDpr;

  const backingWidth = Math.max(1, Math.round(logicalWidth * effectiveScale));
  const backingHeight = Math.max(1, Math.round(logicalHeight * effectiveScale));

  const renderedAspectRatio = logicalWidth / logicalHeight;
  const sourceAspectRatio =
    matrix.source && matrix.source.aspectRatio ? matrix.source.aspectRatio : renderedAspectRatio;
  const aspectRatioError =
    Math.abs(renderedAspectRatio - sourceAspectRatio) / sourceAspectRatio;

  return {
    fontSpec,
    advanceWidth,
    cellWidth,
    cellHeight,
    logicalWidth,
    logicalHeight,
    backingWidth,
    backingHeight,
    effectiveScale,
    renderedAspectRatio,
    aspectRatioError,
  };
}

/**
 * Clears a canvas completely to pure black (or configured background colour).
 *
 * @param {HTMLCanvasElement} canvas
 * @param {string} [backgroundColor='#000000']
 */
export function clearCanvas(canvas, backgroundColor = '#000000') {
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

/**
 * Renders a CharacterMatrix purely as individually coloured monospace text glyphs
 * onto the provided HTML5 <canvas> over a solid #000000 background.
 *
 * Architectural guarantee: This function accepts ONLY the structured CharacterMatrix
 * (no image bitmap or photo element), ensuring 100% character-only output.
 *
 * @param {HTMLCanvasElement} canvas Target rendering surface
 * @param {object} matrix Structured CharacterMatrix produced by imageProcessor.js
 * @param {Partial<import('./config.js').DEFAULT_RENDER_CONFIG> & {
 *   mode?: 'preview' | 'export',
 *   pixelRatio?: number,
 *   colorQuantizeBits?: number,
 *   fitWidth?: number,
 *   fitHeight?: number
 * }} [options={}]
 */
export function renderPortrait(canvas, matrix, options = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    throw new Error('renderPortrait requires a valid HTMLCanvasElement.');
  }
  if (!matrix || !matrix.cols || !matrix.rows || !matrix.ramp) {
    throw new Error('renderPortrait requires a valid CharacterMatrix from imageProcessor.js.');
  }

  const startMs = performance.now();
  const config = resolveRenderConfig(options);
  const mode = options.mode === 'export' ? 'export' : 'preview';
  const maxDimension =
    mode === 'export' ? config.maxExportDimension : config.maxPreviewDimension;

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Unable to acquire 2D rendering context on target canvas.');
  }

  const layout = computeRenderLayout(ctx, matrix, config, {
    maxDimension,
    pixelRatio: options.pixelRatio,
  });

  // Resize backing buffer only when dimensions actually change (avoids GPU reallocations)
  if (canvas.width !== layout.backingWidth || canvas.height !== layout.backingHeight) {
    canvas.width = layout.backingWidth;
    canvas.height = layout.backingHeight;
  }

  // Apply responsive display sizing for preview canvases while preserving exact aspect ratio
  if (mode === 'preview' && canvas.style) {
    applyResponsiveCanvasStyle(canvas, layout.logicalWidth, layout.logicalHeight, {
      fitWidth: options.fitWidth,
      fitHeight: options.fitHeight,
    });
  }

  const scaleX = layout.backingWidth / layout.logicalWidth;
  const scaleY = layout.backingHeight / layout.logicalHeight;

  // Reset transform and paint pure black background (#000000)
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  ctx.fillStyle = config.backgroundColor;
  ctx.fillRect(0, 0, layout.logicalWidth, layout.logicalHeight);

  const cols = matrix.cols;
  const rows = matrix.rows;
  const cellCount = cols * rows;
  const cellWidth = layout.cellWidth;
  const cellHeight = layout.cellHeight;
  const halfCellW = cellWidth * 0.5;
  const halfCellH = cellHeight * 0.5;

  const rampChars = Array.from(matrix.ramp);
  const hasBuffers =
    matrix.buffers &&
    matrix.buffers.r &&
    matrix.buffers.g &&
    matrix.buffers.b &&
    matrix.buffers.charIndex;

  const intensity = config.colorIntensity;
  const adjustColor = Math.abs(intensity - 1.0) > 0.001;
  const applyOpticalTone =
    Math.abs(config.blackCanvasGain - 1.0) > 0.001 ||
    Math.abs(config.shadowGamma - 1.0) > 0.001;
  const opticalLut = applyOpticalTone
    ? buildOpticalToneLUT(config.blackCanvasGain, config.shadowGamma)
    : null;

  const wR = LUMINANCE_WEIGHTS.r;
  const wG = LUMINANCE_WEIGHTS.g;
  const wB = LUMINANCE_WEIGHTS.b;

  // Preview uses 5-bit/ch (step=8, visually imperceptible on tiny glyphs) or configured quantBits
  // to unlock long cache-coherent horizontal fillText() runs; Export always uses exact 8-bit RGB.
  const quantBits =
    typeof options.colorQuantizeBits === 'number'
      ? Math.max(5, Math.min(8, Math.round(options.colorQuantizeBits)))
      : mode === 'export'
        ? 8
        : config.previewColorQuantizeBits;
  const quantShift = 8 - quantBits;
  const quantMask = quantShift > 0 ? ~((1 << quantShift) - 1) & 0xff : 0xff;
  const quantHalf = quantShift > 0 ? 1 << (quantShift - 1) : 0;

  // When charSpacing === 1.0, monospace characters advance identically to cellWidth,
  // enabling scanline-coherent horizontal run-length fillText(runStr, x, y) batching!
  const useHorizontalRunBatching = Math.abs(config.charSpacing - 1.0) <= 0.002;

  ctx.font = layout.fontSpec;
  ctx.textBaseline = 'middle';
  ctx.textAlign = useHorizontalRunBatching ? 'left' : 'center';

  const rBuf = hasBuffers ? matrix.buffers.r : null;
  const gBuf = hasBuffers ? matrix.buffers.g : null;
  const bBuf = hasBuffers ? matrix.buffers.b : null;
  const charIndexBuf = hasBuffers ? matrix.buffers.charIndex : null;

  let lastColorKey = -1;
  let fillStyleChanges = 0;
  let fillTextCalls = 0;
  let skippedInvisibleCells = 0;

  if (useHorizontalRunBatching) {
    // Fast path: Scanline-coherent horizontal run-length fillText() batching
    let idx = 0;
    for (let row = 0; row < rows; row++) {
      const y = row * cellHeight + halfCellH;
      let runStartCol = -1;
      let runColorKey = -1;
      let runR = 0;
      let runG = 0;
      let runB = 0;
      let runStr = '';

      for (let col = 0; col < cols; col++) {
        let r;
        let g;
        let b;
        let ch;

        if (hasBuffers) {
          r = rBuf[idx];
          g = gBuf[idx];
          b = bBuf[idx];
          ch = rampChars[charIndexBuf[idx]];
        } else {
          const cell = matrix.cells[row][col];
          r = cell.r;
          g = cell.g;
          b = cell.b;
          ch = cell.char;
        }
        idx++;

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

        if (r <= 0 && g <= 0 && b <= 0) {
          // Flush any active run before skipping pure-black invisible cell
          if (runStartCol !== -1) {
            if (runColorKey !== lastColorKey) {
              ctx.fillStyle = getCachedRgbString(runR, runG, runB);
              lastColorKey = runColorKey;
              fillStyleChanges++;
            }
            ctx.fillText(runStr, runStartCol * cellWidth, y);
            fillTextCalls++;
            runStartCol = -1;
            runColorKey = -1;
            runStr = '';
          }
          skippedInvisibleCells++;
          continue;
        }

        if (quantShift > 0) {
          r = (r & quantMask) + quantHalf;
          g = (g & quantMask) + quantHalf;
          b = (b & quantMask) + quantHalf;
          if (r > 255) r = 255;
          if (g > 255) g = 255;
          if (b > 255) b = 255;
        }

        const colorKey = (r << 16) | (g << 8) | b;

        if (colorKey === runColorKey) {
          runStr += ch;
        } else {
          if (runStartCol !== -1) {
            if (runColorKey !== lastColorKey) {
              ctx.fillStyle = getCachedRgbString(runR, runG, runB);
              lastColorKey = runColorKey;
              fillStyleChanges++;
            }
            ctx.fillText(runStr, runStartCol * cellWidth, y);
            fillTextCalls++;
          }
          runStartCol = col;
          runColorKey = colorKey;
          runR = r;
          runG = g;
          runB = b;
          runStr = ch;
        }
      }

      // Flush trailing run at end of scanline
      if (runStartCol !== -1) {
        if (runColorKey !== lastColorKey) {
          ctx.fillStyle = getCachedRgbString(runR, runG, runB);
          lastColorKey = runColorKey;
          fillStyleChanges++;
        }
        ctx.fillText(runStr, runStartCol * cellWidth, y);
        fillTextCalls++;
      }
    }
  } else {
    // Custom character spacing path: scanline-coherent per-glyph fillText() with cached RGB strings
    let idx = 0;
    for (let row = 0; row < rows; row++) {
      const y = row * cellHeight + halfCellH;

      for (let col = 0; col < cols; col++) {
        let r;
        let g;
        let b;
        let ch;

        if (hasBuffers) {
          r = rBuf[idx];
          g = gBuf[idx];
          b = bBuf[idx];
          ch = rampChars[charIndexBuf[idx]];
        } else {
          const cell = matrix.cells[row][col];
          r = cell.r;
          g = cell.g;
          b = cell.b;
          ch = cell.char;
        }
        idx++;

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

        if (r <= 0 && g <= 0 && b <= 0) {
          skippedInvisibleCells++;
          continue;
        }

        if (quantShift > 0) {
          r = (r & quantMask) + quantHalf;
          g = (g & quantMask) + quantHalf;
          b = (b & quantMask) + quantHalf;
          if (r > 255) r = 255;
          if (g > 255) g = 255;
          if (b > 255) b = 255;
        }

        const colorKey = (r << 16) | (g << 8) | b;
        if (colorKey !== lastColorKey) {
          ctx.fillStyle = getCachedRgbString(r, g, b);
          lastColorKey = colorKey;
          fillStyleChanges++;
        }

        ctx.fillText(ch, col * cellWidth + halfCellW, y);
        fillTextCalls++;
      }
    }
  }

  return {
    renderTimeMs: Number((performance.now() - startMs).toFixed(2)),
    cols,
    rows,
    cellCount,
    logicalWidth: layout.logicalWidth,
    logicalHeight: layout.logicalHeight,
    backingWidth: layout.backingWidth,
    backingHeight: layout.backingHeight,
    effectiveScale: Number(layout.effectiveScale.toFixed(3)),
    cellWidth: Number(layout.cellWidth.toFixed(3)),
    cellHeight: Number(layout.cellHeight.toFixed(3)),
    renderedAspectRatio: Number(layout.renderedAspectRatio.toFixed(4)),
    aspectRatioError: layout.aspectRatioError,
    fillStyleChanges,
    fillTextCalls,
    skippedInvisibleCells,
    colorQuantizeBits: quantBits,
    usedRunBatching: useHorizontalRunBatching,
  };
}

/**
 * Updates CSS display dimensions on a preview canvas so it scales smoothly
 * inside its responsive viewport without ever distorting aspect ratio or
 * triggering a Canvas redraw.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {number} logicalWidth
 * @param {number} logicalHeight
 * @param {{ fitWidth?: number, fitHeight?: number }} [bounds={}]
 */
export function applyResponsiveCanvasStyle(canvas, logicalWidth, logicalHeight, bounds = {}) {
  if (!canvas || !canvas.style) return;

  const ratio = logicalWidth / logicalHeight;
  canvas.style.aspectRatio = `${logicalWidth} / ${logicalHeight}`;

  if (
    typeof bounds.fitWidth === 'number' &&
    bounds.fitWidth > 0 &&
    typeof bounds.fitHeight === 'number' &&
    bounds.fitHeight > 0
  ) {
    let displayW = bounds.fitWidth;
    let displayH = displayW / ratio;
    if (displayH > bounds.fitHeight) {
      displayH = bounds.fitHeight;
      displayW = displayH * ratio;
    }
    canvas.style.width = `${Math.floor(displayW)}px`;
    canvas.style.height = `${Math.floor(displayH)}px`;
  } else {
    canvas.style.width = '';
    canvas.style.height = '';
  }
}

/**
 * Renders the CharacterMatrix onto a dedicated detached high-resolution Canvas
 * with exact 24-bit RGB colour (zero quantization) and lossless layout fidelity,
 * completely separated from the interactive preview surface.
 *
 * @param {object} matrix Structured CharacterMatrix from imageProcessor.js
 * @param {Partial<import('./config.js').DEFAULT_RENDER_CONFIG> & {
 *   exportScale?: number,
 *   colorQuantizeBits?: number
 * }} [options={}]
 * @returns {{ canvas: HTMLCanvasElement, metrics: ReturnType<typeof renderPortrait> }}
 */
export function renderForExport(matrix, options = {}) {
  const exportCanvas = document.createElement('canvas');
  const exportScale =
    typeof options.exportScale === 'number' && Number.isFinite(options.exportScale)
      ? Math.max(1, options.exportScale)
      : 3;

  const metrics = renderPortrait(exportCanvas, matrix, {
    ...options,
    mode: 'export',
    pixelRatio: exportScale,
    colorQuantizeBits: options.colorQuantizeBits ?? 8,
  });

  return { canvas: exportCanvas, metrics };
}

/**
 * Creates a lightweight requestAnimationFrame-coalesced render scheduler so
 * rapid UI slider inputs or window resizes never trigger redundant synchronous
 * renders within the same frame. Does not run a continuous animation loop.
 *
 * @param {() => void} callback
 * @returns {{ schedule: () => void, cancel: () => void }}
 */
export function createRenderScheduler(callback) {
  let rafId = null;

  return {
    schedule() {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        callback();
      });
    },
    cancel() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
  };
}
