/**
 * @file imageProcessor.js
 * @description Browser-native computer vision and image processing engine for
 * Digital ASCII Portrait. Handles validated image decoding, aspect-ratio-preserving
 * progressive downsampling, Rec. 709 perceptual luminance analysis, empirical
 * monospace glyph calibration, and structured character matrix generation.
 */

import {
  FONT_DEFAULTS,
  LUMINANCE_WEIGHTS,
  SUPPORTED_IMAGE_FORMATS,
  resolveProcessingConfig,
} from './config.js';

/**
 * Structured error class for all image loading and processing failures.
 */
export class ImageProcessingError extends Error {
  /**
   * @param {string} code Machine-readable error identifier
   * @param {string} message Human-readable error explanation
   * @param {unknown} [cause] Optional underlying error
   */
  constructor(code, message, cause) {
    super(message);
    this.name = 'ImageProcessingError';
    this.code = code;
    if (cause !== undefined) {
      this.cause = cause;
    }
  }
}

/**
 * Inspects leading file signature ("magic bytes") to verify actual raster format
 * independent of filename extension or spoofed MIME types.
 *
 * @param {Uint8Array} bytes Leading bytes (at least 12 bytes recommended)
 * @returns {'image/jpeg' | 'image/png' | 'image/webp' | null}
 */
export function detectImageMimeFromBytes(bytes) {
  if (!bytes || bytes.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Extracts lowercase extension from a filename or URL path.
 *
 * @param {string} pathOrName
 * @returns {string}
 */
function getLowercaseExtension(pathOrName) {
  if (typeof pathOrName !== 'string') {
    return '';
  }
  const clean = pathOrName.split('?')[0].split('#')[0];
  const dotIdx = clean.lastIndexOf('.');
  return dotIdx >= 0 ? clean.slice(dotIdx).toLowerCase() : '';
}

/**
 * Validates a File or Blob against supported formats, size limits, and binary header.
 *
 * @param {Blob | File} blob
 * @returns {Promise<{ mimeType: string, fileName: string | null }>}
 */
export async function validateImageBlob(blob) {
  if (!(blob instanceof Blob)) {
    throw new ImageProcessingError(
      'INVALID_INPUT',
      'Expected a File or Blob object for image validation.'
    );
  }

  const fileName = typeof blob.name === 'string' ? blob.name : null;

  if (blob.size === 0) {
    throw new ImageProcessingError(
      'EMPTY_IMAGE',
      'The provided image file is empty (0 bytes).'
    );
  }

  if (blob.size > SUPPORTED_IMAGE_FORMATS.maxFileSizeBytes) {
    const limitMb = Math.round(SUPPORTED_IMAGE_FORMATS.maxFileSizeBytes / (1024 * 1024));
    throw new ImageProcessingError(
      'FILE_TOO_LARGE',
      `Image exceeds the ${limitMb} MB size limit.`
    );
  }

  const headerSlice = blob.slice(0, 16);
  const headerBuffer = await headerSlice.arrayBuffer();
  const detectedMime = detectImageMimeFromBytes(new Uint8Array(headerBuffer));

  const declaredMime = typeof blob.type === 'string' ? blob.type.toLowerCase() : '';
  const ext = fileName ? getLowercaseExtension(fileName) : '';

  if (detectedMime) {
    return { mimeType: detectedMime, fileName };
  }

  const mimeSupported = SUPPORTED_IMAGE_FORMATS.mimeTypes.includes(declaredMime);
  const extSupported = SUPPORTED_IMAGE_FORMATS.extensions.includes(ext);

  if (!mimeSupported && !extSupported) {
    throw new ImageProcessingError(
      'UNSUPPORTED_FORMAT',
      `Unsupported image format. Supported formats: JPG, JPEG, PNG, WEBP.`
    );
  }

  throw new ImageProcessingError(
    'DECODE_FAILED',
    'The file header does not match a valid JPG, PNG, or WEBP image (file may be corrupted).'
  );
}

/**
 * Creates a temporary 2D canvas and context, preferring OffscreenCanvas when available.
 *
 * @param {number} width
 * @param {number} height
 * @param {{ willReadFrequently?: boolean }} [contextOptions]
 * @returns {{ canvas: HTMLCanvasElement | OffscreenCanvas, ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D }}
 */
function createWorkingCanvas(width, height, contextOptions = {}) {
  let canvas = null;

  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d', contextOptions);
      if (ctx) {
        return { canvas, ctx };
      }
    } catch {
      canvas = null;
    }
  }

  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', contextOptions);
    if (ctx) {
      return { canvas, ctx };
    }
  }

  throw new ImageProcessingError(
    'CANVAS_UNAVAILABLE',
    'HTML5 Canvas 2D context is not available in this environment.'
  );
}

/**
 * Releases temporary Canvas backing buffers promptly to reduce memory pressure.
 *
 * @param {HTMLCanvasElement | OffscreenCanvas | null | undefined} canvas
 */
function disposeCanvas(canvas) {
  if (!canvas) {
    return;
  }
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Ignore disposal errors on already-detached canvases
  }
}

/**
 * Decodes a validated Blob into an ImageBitmap (preferred) or HTMLImageElement.
 *
 * @param {Blob} blob
 * @returns {Promise<{ drawable: ImageBitmap | HTMLImageElement, width: number, height: number, release: () => void }>}
 */
async function decodeBlobToDrawable(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, {
        imageOrientation: 'from-image',
      });
      if (bitmap.width <= 0 || bitmap.height <= 0) {
        bitmap.close();
        throw new ImageProcessingError(
          'EMPTY_IMAGE',
          'Decoded image has invalid zero dimensions.'
        );
      }
      return {
        drawable: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => {
          try {
            bitmap.close();
          } catch {
            // Already closed
          }
        },
      };
    } catch (err) {
      if (err instanceof ImageProcessingError) {
        throw err;
      }
      // Fall through to HTMLImageElement decoding if createImageBitmap options are unsupported
    }
  }

  if (typeof Image === 'undefined' || typeof URL === 'undefined') {
    throw new ImageProcessingError(
      'DECODE_FAILED',
      'No supported browser image decoder is available.'
    );
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = objectUrl;

    if (typeof img.decode === 'function') {
      await img.decode();
    } else {
      await new Promise((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = (e) => reject(e);
      });
    }

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width <= 0 || height <= 0) {
      throw new ImageProcessingError(
        'EMPTY_IMAGE',
        'Decoded image has invalid zero dimensions.'
      );
    }

    return {
      drawable: img,
      width,
      height,
      release: () => {
        img.src = '';
      },
    };
  } catch (err) {
    if (err instanceof ImageProcessingError) {
      throw err;
    }
    throw new ImageProcessingError(
      'DECODE_FAILED',
      'Failed to decode image file. The image may be corrupted or truncated.',
      err
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Classifies image orientation from pixel dimensions.
 *
 * @param {number} width
 * @param {number} height
 * @returns {'portrait' | 'landscape' | 'square'}
 */
function classifyOrientation(width, height) {
  if (height > width) return 'portrait';
  if (width > height) return 'landscape';
  return 'square';
}

/**
 * Loads, validates, and decodes an image from a File, Blob, URL/path string,
 * HTMLImageElement, or ImageBitmap.
 *
 * @param {File | Blob | string | HTMLImageElement | ImageBitmap} source
 * @returns {Promise<{
 *   drawable: ImageBitmap | HTMLImageElement,
 *   width: number,
 *   height: number,
 *   aspectRatio: number,
 *   orientation: 'portrait' | 'landscape' | 'square',
 *   mimeType: string | null,
 *   fileName: string | null,
 *   release: () => void
 * }>}
 */
export async function loadImage(source) {
  if (!source) {
    throw new ImageProcessingError('INVALID_INPUT', 'Image source is required.');
  }

  // Case 1: URL or relative asset path string
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) {
      throw new ImageProcessingError('INVALID_INPUT', 'Image URL/path cannot be empty.');
    }

    let response;
    try {
      response = await fetch(trimmed);
    } catch (err) {
      throw new ImageProcessingError(
        'NETWORK_ERROR',
        `Failed to fetch image from "${trimmed}".`,
        err
      );
    }

    if (!response.ok) {
      throw new ImageProcessingError(
        'NETWORK_ERROR',
        `Image request failed with HTTP ${response.status} for "${trimmed}".`
      );
    }

    const blob = await response.blob();
    const { mimeType } = await validateImageBlob(blob);
    const decoded = await decodeBlobToDrawable(blob);
    const cleanPath = trimmed.split('?')[0].split('#')[0];
    const fileName = cleanPath.substring(cleanPath.lastIndexOf('/') + 1) || null;

    return {
      ...decoded,
      aspectRatio: decoded.width / decoded.height,
      orientation: classifyOrientation(decoded.width, decoded.height),
      mimeType,
      fileName,
    };
  }

  // Case 2: File or Blob (upload / drag-and-drop)
  if (source instanceof Blob) {
    const { mimeType, fileName } = await validateImageBlob(source);
    const decoded = await decodeBlobToDrawable(source);

    return {
      ...decoded,
      aspectRatio: decoded.width / decoded.height,
      orientation: classifyOrientation(decoded.width, decoded.height),
      mimeType,
      fileName,
    };
  }

  // Case 3: Already-decoded ImageBitmap
  if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) {
    if (source.width <= 0 || source.height <= 0) {
      throw new ImageProcessingError('EMPTY_IMAGE', 'ImageBitmap has invalid dimensions.');
    }
    return {
      drawable: source,
      width: source.width,
      height: source.height,
      aspectRatio: source.width / source.height,
      orientation: classifyOrientation(source.width, source.height),
      mimeType: null,
      fileName: null,
      // Caller owns externally supplied ImageBitmap
      release: () => {},
    };
  }

  // Case 4: Already-loaded HTMLImageElement
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    if (!source.complete && typeof source.decode === 'function') {
      try {
        await source.decode();
      } catch (err) {
        throw new ImageProcessingError(
          'DECODE_FAILED',
          'Failed to decode HTMLImageElement.',
          err
        );
      }
    }
    const width = source.naturalWidth || source.width;
    const height = source.naturalHeight || source.height;
    if (width <= 0 || height <= 0) {
      throw new ImageProcessingError('EMPTY_IMAGE', 'HTMLImageElement has invalid dimensions.');
    }
    return {
      drawable: source,
      width,
      height,
      aspectRatio: width / height,
      orientation: classifyOrientation(width, height),
      mimeType: null,
      fileName: null,
      release: () => {},
    };
  }

  throw new ImageProcessingError(
    'INVALID_INPUT',
    'Unsupported image source type. Provide a File, Blob, URL string, HTMLImageElement, or ImageBitmap.'
  );
}

/**
 * Releases resources associated with a loaded image object returned by loadImage().
 *
 * @param {{ release?: () => void } | null | undefined} loadedImage
 */
export function releaseLoadedImage(loadedImage) {
  if (loadedImage && typeof loadedImage.release === 'function') {
    loadedImage.release();
  }
}

/**
 * Computes aspect-ratio-preserving character grid dimensions (cols x rows),
 * compensating for monospace glyph width-to-height proportions so facial
 * geometry is never stretched or compressed.
 *
 * Math:
 *   Rendered physical ratio = (cols * glyphWidth) / (rows * glyphHeight)
 *                           = (cols * glyphAspectRatio) / rows
 *   Setting Rendered ratio == sourceWidth / sourceHeight yields:
 *   rows = round(cols * (sourceHeight / sourceWidth) * glyphAspectRatio)
 *
 * @param {number} sourceWidth
 * @param {number} sourceHeight
 * @param {ReturnType<typeof resolveProcessingConfig>} config
 * @returns {{
 *   cols: number,
 *   rows: number,
 *   cellCount: number,
 *   sourceAspectRatio: number,
 *   renderedAspectRatio: number,
 *   aspectRatioError: number
 * }}
 */
export function calculateGridDimensions(sourceWidth, sourceHeight, config) {
  if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) || sourceWidth <= 0 || sourceHeight <= 0) {
    throw new ImageProcessingError(
      'EMPTY_IMAGE',
      'Source image dimensions must be positive numbers.'
    );
  }

  const resolved = resolveProcessingConfig(config);
  const sourceAspectRatio = sourceWidth / sourceHeight;

  const scaledDensity = Math.round(resolved.density * resolved.imageScale);
  let cols = Math.min(
    resolved.maxProcessingResolution,
    Math.max(resolved.minDensity, Math.min(resolved.maxDensity, scaledDensity))
  );

  let rows = Math.max(
    1,
    Math.round(cols * (sourceHeight / sourceWidth) * resolved.glyphAspectRatio)
  );

  // Enforce maxProcessingResolution on vertical axis (protects extreme tall panoramas)
  if (rows > resolved.maxProcessingResolution) {
    const scaleDown = resolved.maxProcessingResolution / rows;
    rows = resolved.maxProcessingResolution;
    cols = Math.max(1, Math.round(cols * scaleDown));
  }

  // Enforce total cell budget while preserving exact aspect ratio
  if (cols * rows > resolved.maxGridCells) {
    const scaleDown = Math.sqrt(resolved.maxGridCells / (cols * rows));
    cols = Math.max(1, Math.floor(cols * scaleDown));
    rows = Math.max(
      1,
      Math.round(cols * (sourceHeight / sourceWidth) * resolved.glyphAspectRatio)
    );
  }

  const renderedAspectRatio = (cols * resolved.glyphAspectRatio) / rows;
  const aspectRatioError =
    Math.abs(renderedAspectRatio - sourceAspectRatio) / sourceAspectRatio;

  return {
    cols,
    rows,
    cellCount: cols * rows,
    sourceAspectRatio,
    renderedAspectRatio,
    aspectRatioError,
  };
}

/**
 * Downsamples a decoded image into a (targetCols x targetRows) RGBA pixel array
 * using progressive multi-step halving (mip-chain box filtering) to eliminate
 * aliasing and preserve smooth facial tone and edge fidelity.
 *
 * All temporary Canvas backing stores are explicitly released before returning.
 *
 * @param {ImageBitmap | HTMLImageElement} drawable
 * @param {number} sourceWidth
 * @param {number} sourceHeight
 * @param {number} targetCols
 * @param {number} targetRows
 * @param {number} maxProcessingResolution
 * @returns {Uint8ClampedArray} Flat RGBA buffer of length targetCols * targetRows * 4
 */
export function downsampleImageToRGBA(
  drawable,
  sourceWidth,
  sourceHeight,
  targetCols,
  targetRows,
  maxProcessingResolution
) {
  let stepA = null;
  let stepB = null;
  let finalStage = null;

  try {
    let currentSource = drawable;
    let currentW = sourceWidth;
    let currentH = sourceHeight;

    // Step 1: Cap oversized high-megapixel photos to maxProcessingResolution
    const maxEdge = Math.max(currentW, currentH);
    if (maxEdge > maxProcessingResolution) {
      const ratio = maxProcessingResolution / maxEdge;
      const cappedW = Math.max(targetCols, Math.round(currentW * ratio));
      const cappedH = Math.max(targetRows, Math.round(currentH * ratio));
      stepA = createWorkingCanvas(cappedW, cappedH);
      stepA.ctx.imageSmoothingEnabled = true;
      stepA.ctx.imageSmoothingQuality = 'high';
      stepA.ctx.drawImage(currentSource, 0, 0, cappedW, cappedH);
      currentSource = stepA.canvas;
      currentW = cappedW;
      currentH = cappedH;
    }

    // Step 2: Progressive 2x halving pyramid until within 2x of target grid
    while (currentW > targetCols * 2 || currentH > targetRows * 2) {
      const nextW = Math.max(targetCols, Math.ceil(currentW * 0.5));
      const nextH = Math.max(targetRows, Math.ceil(currentH * 0.5));

      const targetBuffer =
        currentSource === (stepA && stepA.canvas)
          ? (stepB || (stepB = createWorkingCanvas(nextW, nextH)))
          : (stepA || (stepA = createWorkingCanvas(nextW, nextH)));

      targetBuffer.canvas.width = nextW;
      targetBuffer.canvas.height = nextH;
      targetBuffer.ctx.imageSmoothingEnabled = true;
      targetBuffer.ctx.imageSmoothingQuality = 'high';
      targetBuffer.ctx.drawImage(
        currentSource,
        0,
        0,
        currentW,
        currentH,
        0,
        0,
        nextW,
        nextH
      );

      currentSource = targetBuffer.canvas;
      currentW = nextW;
      currentH = nextH;
    }

    // Step 3: Final high-quality resample onto exact character grid
    finalStage = createWorkingCanvas(targetCols, targetRows, {
      willReadFrequently: true,
    });
    finalStage.ctx.imageSmoothingEnabled = true;
    finalStage.ctx.imageSmoothingQuality = 'high';
    finalStage.ctx.drawImage(
      currentSource,
      0,
      0,
      currentW,
      currentH,
      0,
      0,
      targetCols,
      targetRows
    );

    const imageData = finalStage.ctx.getImageData(0, 0, targetCols, targetRows);
    return imageData.data;
  } finally {
    disposeCanvas(stepA && stepA.canvas);
    disposeCanvas(stepB && stepB.canvas);
    disposeCanvas(finalStage && finalStage.canvas);
  }
}

/**
 * Computes Rec. 709 perceptual luminance normalized to [0, 255].
 *
 * @param {number} r Red channel (0-255)
 * @param {number} g Green channel (0-255)
 * @param {number} b Blue channel (0-255)
 * @returns {number} Luminance in [0, 255]
 */
export function computeLuminance(r, g, b) {
  return (
    LUMINANCE_WEIGHTS.r * r +
    LUMINANCE_WEIGHTS.g * g +
    LUMINANCE_WEIGHTS.b * b
  );
}

/**
 * Builds a 256-entry lookup table applying contrast and brightness adjustments
 * in O(1) per pixel.
 *
 * Contrast formula: F = (259 * (C + 255)) / (255 * (259 - C))
 * Adjusted value:   clamp(round(F * (v - 128) + 128 + brightness), 0, 255)
 *
 * @param {number} brightness (-100 to +100)
 * @param {number} contrast (-100 to +100)
 * @returns {Uint8Array}
 */
export function buildToneLUT(brightness, contrast) {
  const lut = new Uint8Array(256);

  if (brightness === 0 && contrast === 0) {
    for (let i = 0; i < 256; i++) {
      lut[i] = i;
    }
    return lut;
  }

  // Scale [-100, 100] contrast range to standard [-255, 255] tonal curve space
  const scaledContrast = contrast * 2.55;
  const factor =
    (259 * (scaledContrast + 255)) / (255 * (259 - scaledContrast));
  const brightnessOffset = brightness * 2.55;

  for (let i = 0; i < 256; i++) {
    const adjusted = Math.round(factor * (i - 128) + 128 + brightnessOffset);
    lut[i] = adjusted < 0 ? 0 : adjusted > 255 ? 255 : adjusted;
  }

  return lut;
}

/**
 * Builds 256-entry lookup tables mapping normalized luminance (0..255)
 * directly to character ramp indices and character strings.
 *
 * Default mapping (invertBrightnessMapping = false):
 *   lum = 0   (darkest)   -> index 0               (visually densest character)
 *   lum = 255 (brightest) -> index ramp.length - 1 (visually lightest character)
 *
 * @param {string} ramp Ordered dense-to-light character ramp
 * @param {boolean} [invertBrightnessMapping=false]
 * @returns {{ indexLut: Uint16Array, charLut: string[] }}
 */
export function buildCharacterMapLUT(ramp, invertBrightnessMapping = false) {
  const rampLen = ramp.length;
  const maxIdx = rampLen - 1;
  const indexLut = new Uint16Array(256);
  const charLut = new Array(256);

  for (let lum = 0; lum < 256; lum++) {
    const mapped = Math.round((lum / 255) * maxIdx);
    const idx = invertBrightnessMapping ? maxIdx - mapped : mapped;
    indexLut[lum] = idx;
    charLut[lum] = ramp[idx];
  }

  return { indexLut, charLut };
}

/**
 * Empirically measures the actual visual ink density and width/height ratio of
 * a candidate character set using the browser's live HTML5 Canvas font rasterizer.
 *
 * Sorts unique characters strictly from highest ink coverage (densest -> dark)
 * to lowest ink coverage (lightest -> bright).
 *
 * @param {string} candidateChars Characters to measure and order
 * @param {{
 *   family?: string,
 *   weight?: string,
 *   sizePx?: number,
 *   lineHeightRatio?: number
 * }} [fontOptions={}]
 * @returns {{
 *   ramp: string,
 *   glyphAspectRatio: number,
 *   measurements: Array<{ char: string, density: number }>
 * }}
 */
export function calibrateCharacterRamp(candidateChars, fontOptions = {}) {
  const family = fontOptions.family || FONT_DEFAULTS.family;
  const weight = fontOptions.weight || FONT_DEFAULTS.weight;
  const sizePx = fontOptions.sizePx || FONT_DEFAULTS.calibrationSizePx;
  const lineHeightRatio = fontOptions.lineHeightRatio || FONT_DEFAULTS.lineHeightRatio;

  // Deduplicate characters while preserving candidate order
  const uniqueChars = Array.from(new Set(Array.from(candidateChars)));
  if (uniqueChars.length < 2) {
    throw new ImageProcessingError(
      'INVALID_INPUT',
      'At least 2 unique characters are required for ramp calibration.'
    );
  }

  const fontSpec = `${weight} ${sizePx}px ${family}`;
  const lineHeight = Math.ceil(sizePx * lineHeightRatio);
  const padding = 8;

  // Probe advance width using 'M'
  const probeStage = createWorkingCanvas(sizePx * 2, lineHeight + padding * 2, {
    willReadFrequently: true,
  });

  try {
    const { canvas, ctx } = probeStage;
    ctx.font = fontSpec;
    const metrics = ctx.measureText('M');
    const advanceWidth = Math.max(1, metrics.width);

    const measuredAscent =
      typeof metrics.fontBoundingBoxAscent === 'number' && metrics.fontBoundingBoxAscent > 0
        ? metrics.fontBoundingBoxAscent
        : sizePx * 0.8;
    const measuredDescent =
      typeof metrics.fontBoundingBoxDescent === 'number' && metrics.fontBoundingBoxDescent > 0
        ? metrics.fontBoundingBoxDescent
        : sizePx * 0.2;
    const effectiveLineHeight = Math.max(
      1,
      (measuredAscent + measuredDescent) * lineHeightRatio
    );

    const cellW = Math.ceil(advanceWidth) + padding * 2;
    const cellH = Math.ceil(effectiveLineHeight) + padding * 2;
    canvas.width = cellW;
    canvas.height = cellH;

    // Re-apply font state after canvas resize
    ctx.font = fontSpec;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';

    const normalizationArea = advanceWidth * effectiveLineHeight * 255;
    const measurements = new Array(uniqueChars.length);

    for (let i = 0; i < uniqueChars.length; i++) {
      const ch = uniqueChars[i];
      ctx.clearRect(0, 0, cellW, cellH);
      ctx.fillText(ch, padding, padding);

      const data = ctx.getImageData(0, 0, cellW, cellH).data;
      let alphaSum = 0;
      for (let p = 3; p < data.length; p += 4) {
        alphaSum += data[p];
      }

      measurements[i] = {
        char: ch,
        density: alphaSum / normalizationArea,
      };
    }

    // Sort strictly densest -> lightest (deterministic tie-break by char code)
    measurements.sort((a, b) => {
      if (b.density !== a.density) {
        return b.density - a.density;
      }
      return a.char.charCodeAt(0) - b.char.charCodeAt(0);
    });

    return {
      ramp: measurements.map((m) => m.char).join(''),
      glyphAspectRatio: advanceWidth / (sizePx * lineHeightRatio),
      boundingBoxAspectRatio: advanceWidth / effectiveLineHeight,
      measurements,
    };
  } finally {
    disposeCanvas(probeStage.canvas);
  }
}

/**
 * Builds a bounded percentile-anchored dynamic-range LUT from a 256-bin luminance
 * histogram so portrait highlights and shadows span the full calibrated character ramp
 * without over-stretching flat backgrounds.
 *
 * @param {Uint32Array} histogram 256-bin luminance counts
 * @param {number} totalCells
 * @param {boolean} invertBrightnessMapping
 * @returns {{ lut: Uint8Array, pLow: number, pHigh: number }}
 */
export function buildDynamicRangeLUT(histogram, totalCells, invertBrightnessMapping = false) {
  const lowTarget = Math.max(1, Math.floor(totalCells * 0.01));
  const highTarget = Math.max(1, Math.ceil(totalCells * 0.99));

  let acc = 0;
  let pLow = 0;
  let pHigh = 255;

  for (let i = 0; i < 256; i++) {
    acc += histogram[i];
    if (acc >= lowTarget) {
      pLow = i;
      break;
    }
  }

  acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += histogram[i];
    if (acc >= highTarget) {
      pHigh = i;
      break;
    }
  }

  // Guard against low-contrast/flat inputs by enforcing minimum span & capping gain
  const rawSpan = Math.max(1, pHigh - pLow);
  const effectiveSpan = Math.max(64, rawSpan);
  const maxStretch = 1.5;
  const stretch = Math.min(maxStretch, 255 / effectiveSpan);
  const mid = (pLow + pHigh) * 0.5;
  // Gentle black-canvas gamma lifts skin/facial midtones into richer glyph density
  // without over-brightening background midtones
  const gamma = invertBrightnessMapping ? 0.93 : 1.0;

  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    let stretched = (i - mid) * stretch + 127.5;
    if (stretched < 0) stretched = 0;
    else if (stretched > 255) stretched = 255;
    const curved =
      gamma === 1.0 ? stretched : 255 * Math.pow(stretched / 255, gamma);
    const val = Math.round(curved);
    lut[i] = val < 0 ? 0 : val > 255 ? 255 : val;
  }

  return { lut, pLow, pHigh };
}

/**
 * Deterministic 4x4 Bayer ordered micro-dither thresholds centered around 0
 * (range -7.5 to +7.5). Scaled softly during glyph lookup to eliminate smooth
 * skin-tone and background quantization banding with zero random grain.
 */
const BAYER_4X4 = new Float32Array([
  -7.5, 0.5, -5.5, 2.5,
  4.5, -3.5, 6.5, -1.5,
  -4.5, 3.5, -6.5, 1.5,
  7.5, -0.5, 5.5, -2.5,
]);

/**
 * Builds a monotonic shadow-separation and highlight-shoulder LUT that lifts
 * deep dark-hair/lash shadows subtly off pure black (#000000) while preserving
 * delicate fold detail in bright cream fabrics.
 *
 * @param {number} strength (0..1)
 * @returns {Uint8Array}
 */
function buildShadowSeparationLUT(strength) {
  const lut = new Uint8Array(256);
  lut[0] = 0;
  let prev = 0;
  for (let i = 1; i < 256; i++) {
    const t = i / 255;
    const rampIn = t < 0.035 ? t / 0.035 : 1;
    const shadowBump =
      strength * 20 * rampIn * Math.exp(-Math.pow((t - 0.14) / 0.15, 2));
    const highlightDrop =
      t > 0.78 ? strength * 11 * Math.pow((t - 0.78) / 0.22, 2) : 0;
    let val = Math.round(i + shadowBump - highlightDrop);
    if (val < prev) val = prev;
    if (val > 255) val = 255;
    lut[i] = val;
    prev = val;
  }
  return lut;
}

/**
 * Computes a fast O(N) separable 7x7 Gaussian-weighted local mean using the
 * integer kernel [1, 4, 7, 8, 7, 4, 1] / 32 to isolate medium-scale facial
 * structure (eyes, eyebrows, nose bridge, lips, hair waves, earrings).
 *
 * @param {Uint8Array} src
 * @param {number} cols
 * @param {number} rows
 * @returns {Float32Array}
 */
function computeLocalMean7x7(src, cols, rows) {
  const count = cols * rows;
  const horiz = new Float32Array(count);
  const out = new Float32Array(count);
  const maxC = cols - 1;
  const maxR = rows - 1;

  // Horizontal pass
  for (let r = 0; r < rows; r++) {
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      const c_3 = c >= 3 ? c - 3 : 0;
      const c_2 = c >= 2 ? c - 2 : 0;
      const c_1 = c >= 1 ? c - 1 : 0;
      const c1 = c + 1 <= maxC ? c + 1 : maxC;
      const c2 = c + 2 <= maxC ? c + 2 : maxC;
      const c3 = c + 3 <= maxC ? c + 3 : maxC;

      horiz[rowOff + c] =
        (src[rowOff + c_3] +
          4 * src[rowOff + c_2] +
          7 * src[rowOff + c_1] +
          8 * src[rowOff + c] +
          7 * src[rowOff + c1] +
          4 * src[rowOff + c2] +
          src[rowOff + c3]) *
        0.03125;
    }
  }

  // Vertical pass
  for (let r = 0; r < rows; r++) {
    const r_3 = (r >= 3 ? r - 3 : 0) * cols;
    const r_2 = (r >= 2 ? r - 2 : 0) * cols;
    const r_1 = (r >= 1 ? r - 1 : 0) * cols;
    const r0 = r * cols;
    const r1 = (r + 1 <= maxR ? r + 1 : maxR) * cols;
    const r2 = (r + 2 <= maxR ? r + 2 : maxR) * cols;
    const r3 = (r + 3 <= maxR ? r + 3 : maxR) * cols;

    for (let c = 0; c < cols; c++) {
      out[r0 + c] =
        (horiz[r_3 + c] +
          4 * horiz[r_2 + c] +
          7 * horiz[r_1 + c] +
          8 * horiz[r0 + c] +
          7 * horiz[r1 + c] +
          4 * horiz[r2 + c] +
          horiz[r3 + c]) *
        0.03125;
    }
  }

  return out;
}

/**
 * Converts a downsampled RGBA pixel buffer into a structured CharacterMatrix
 * containing both a 2D [row][col] grid of cell objects and compact TypedArray
 * buffers for high-performance downstream Canvas rendering and animation.
 *
 * @param {Uint8ClampedArray} rgbaPixels Flat RGBA array (cols * rows * 4)
 * @param {number} cols
 * @param {number} rows
 * @param {ReturnType<typeof resolveProcessingConfig>} config
 * @param {{
 *   width: number,
 *   height: number,
 *   aspectRatio: number,
 *   orientation: 'portrait' | 'landscape' | 'square',
 *   mimeType: string | null,
 *   fileName: string | null
 * }} sourceMeta
 * @param {number} [startTimeMs]
 */
export function analyzePixelsToMatrix(
  rgbaPixels,
  cols,
  rows,
  config,
  sourceMeta,
  startTimeMs = performance.now()
) {
  const resolved = resolveProcessingConfig(config);
  const cellCount = cols * rows;

  if (!rgbaPixels || rgbaPixels.length < cellCount * 4) {
    throw new ImageProcessingError(
      'INVALID_INPUT',
      `RGBA buffer length (${rgbaPixels ? rgbaPixels.length : 0}) is smaller than required (${cellCount * 4}).`
    );
  }

  const ramp = resolved.characterRamp;
  const toneLut = buildToneLUT(resolved.brightness, resolved.contrast);
  const { indexLut, charLut } = buildCharacterMapLUT(
    ramp,
    resolved.invertBrightnessMapping
  );

  const matteR = resolved.matteColor.r;
  const matteG = resolved.matteColor.g;
  const matteB = resolved.matteColor.b;
  const preserveOriginalColor = resolved.preserveOriginalColor;
  const useEnhancedPipeline =
    resolved.autoDynamicRange ||
    resolved.detailStrength > 0 ||
    resolved.localContrastStrength > 0 ||
    resolved.shadowSeparation > 0 ||
    resolved.orderedDither;

  // Compact Structure-of-Arrays buffers for zero-GC Phase 3/4 loops
  const rBuf = new Uint8Array(cellCount);
  const gBuf = new Uint8Array(cellCount);
  const bBuf = new Uint8Array(cellCount);
  const lumBuf = new Uint8Array(cellCount);
  const charIndexBuf = new Uint16Array(cellCount);
  let edgeSalienceBuf = null;

  // Structured 2D cell grid [row][col] -> { char, charIndex, r, g, b, lum }
  const cells = new Array(rows);

  const charHistogram = new Uint32Array(ramp.length);
  let minLum = 255;
  let maxLum = 0;
  let lumSum = 0;
  let dynamicRangeMeta = null;

  if (!useEnhancedPipeline) {
    // Strict single-pass baseline path (preserves exact Phase 2 Rec. 709 contract)
    let pixelOffset = 0;
    let cellOffset = 0;

    for (let row = 0; row < rows; row++) {
      const rowCells = new Array(cols);

      for (let col = 0; col < cols; col++) {
        let r = rgbaPixels[pixelOffset];
        let g = rgbaPixels[pixelOffset + 1];
        let b = rgbaPixels[pixelOffset + 2];
        const a = rgbaPixels[pixelOffset + 3];
        pixelOffset += 4;

        if (a < 255) {
          const alpha = a / 255;
          const invAlpha = 1 - alpha;
          r = Math.round(r * alpha + matteR * invAlpha);
          g = Math.round(g * alpha + matteG * invAlpha);
          b = Math.round(b * alpha + matteB * invAlpha);
        }

        const rawLum = Math.round(
          LUMINANCE_WEIGHTS.r * r +
            LUMINANCE_WEIGHTS.g * g +
            LUMINANCE_WEIGHTS.b * b
        );
        const clampedRawLum = rawLum < 0 ? 0 : rawLum > 255 ? 255 : rawLum;
        const lum = toneLut[clampedRawLum];

        const outR = preserveOriginalColor ? r : toneLut[r];
        const outG = preserveOriginalColor ? g : toneLut[g];
        const outB = preserveOriginalColor ? b : toneLut[b];

        const charIndex = indexLut[lum];
        const char = charLut[lum];

        rBuf[cellOffset] = outR;
        gBuf[cellOffset] = outG;
        bBuf[cellOffset] = outB;
        lumBuf[cellOffset] = lum;
        charIndexBuf[cellOffset] = charIndex;
        cellOffset++;

        rowCells[col] = {
          char,
          charIndex,
          r: outR,
          g: outG,
          b: outB,
          lum,
        };

        charHistogram[charIndex]++;
        if (lum < minLum) minLum = lum;
        if (lum > maxLum) maxLum = lum;
        lumSum += lum;
      }

      cells[row] = rowCells;
    }
  } else {
    // Phase 4 enhanced path:
    // Pass 1: Extract exact RGB + raw Rec. 709 luminance + 256-bin histogram
    const rawLumBuf = new Uint8Array(cellCount);
    const lumHistogram = new Uint32Array(256);

    let pixelOffset = 0;
    for (let i = 0; i < cellCount; i++) {
      let r = rgbaPixels[pixelOffset];
      let g = rgbaPixels[pixelOffset + 1];
      let b = rgbaPixels[pixelOffset + 2];
      const a = rgbaPixels[pixelOffset + 3];
      pixelOffset += 4;

      if (a < 255) {
        const alpha = a / 255;
        const invAlpha = 1 - alpha;
        r = Math.round(r * alpha + matteR * invAlpha);
        g = Math.round(g * alpha + matteG * invAlpha);
        b = Math.round(b * alpha + matteB * invAlpha);
      }

      const rawLum = Math.round(
        LUMINANCE_WEIGHTS.r * r +
          LUMINANCE_WEIGHTS.g * g +
          LUMINANCE_WEIGHTS.b * b
      );
      const clampedRaw = rawLum < 0 ? 0 : rawLum > 255 ? 255 : rawLum;

      rBuf[i] = preserveOriginalColor ? r : toneLut[r];
      gBuf[i] = preserveOriginalColor ? g : toneLut[g];
      bBuf[i] = preserveOriginalColor ? b : toneLut[b];
      rawLumBuf[i] = clampedRaw;
      lumHistogram[clampedRaw]++;
    }

    // Optional percentile-anchored dynamic range calibration
    let baseLumBuf = rawLumBuf;
    if (resolved.autoDynamicRange) {
      const dr = buildDynamicRangeLUT(
        lumHistogram,
        cellCount,
        resolved.invertBrightnessMapping
      );
      dynamicRangeMeta = { pLow: dr.pLow, pHigh: dr.pHigh };
      baseLumBuf = new Uint8Array(cellCount);
      for (let i = 0; i < cellCount; i++) {
        baseLumBuf[i] = dr.lut[rawLumBuf[i]];
      }
    }

    // Optional shadow/highlight tonal separation (lifts dark hair/eyes off #000000,
    // preserves delicate cream fabric texture without overexposure)
    if (resolved.shadowSeparation > 0) {
      const sepLut = buildShadowSeparationLUT(resolved.shadowSeparation);
      if (baseLumBuf === rawLumBuf) {
        baseLumBuf = new Uint8Array(cellCount);
        for (let i = 0; i < cellCount; i++) {
          baseLumBuf[i] = sepLut[rawLumBuf[i]];
        }
      } else {
        for (let i = 0; i < cellCount; i++) {
          baseLumBuf[i] = sepLut[baseLumBuf[i]];
        }
      }
    }

    // Optional medium-scale 7x7 local facial contrast map
    const localContrastStrength = resolved.localContrastStrength;
    const applyLocalContrast = localContrastStrength > 0 && cols >= 7 && rows >= 7;
    const localMean7Buf = applyLocalContrast
      ? computeLocalMean7x7(baseLumBuf, cols, rows)
      : null;

    // Pass 2: Optional Sobel edge-guided micro-contrast + local facial contrast + ordered micro-dither
    const detailStrength = resolved.detailStrength;
    const applyDetail = detailStrength > 0 && cols >= 3 && rows >= 3;
    const applyDither = resolved.orderedDither;
    if (applyDetail) {
      edgeSalienceBuf = new Uint8Array(cellCount);
    }

    let cellOffset = 0;
    for (let row = 0; row < rows; row++) {
      const rowCells = new Array(cols);
      const rowUp = row > 0 ? (row - 1) * cols : 0;
      const rowCur = row * cols;
      const rowDn = row < rows - 1 ? (row + 1) * cols : (rows - 1) * cols;
      const bayerRowOff = (row & 3) << 2;

      for (let col = 0; col < cols; col++) {
        let baseLum = baseLumBuf[cellOffset];
        let edgeMag = 0;

        if (applyDetail) {
          const colL = col > 0 ? col - 1 : 0;
          const colR = col < cols - 1 ? col + 1 : cols - 1;

          const nw = baseLumBuf[rowUp + colL];
          const n = baseLumBuf[rowUp + col];
          const ne = baseLumBuf[rowUp + colR];
          const w = baseLumBuf[rowCur + colL];
          const e = baseLumBuf[rowCur + colR];
          const sw = baseLumBuf[rowDn + colL];
          const s = baseLumBuf[rowDn + col];
          const se = baseLumBuf[rowDn + colR];

          // 3x3 Gaussian weighted local average
          const localMean = (4 * baseLum + 2 * (n + s + e + w) + (nw + ne + sw + se)) * 0.0625;
          const localDetail = baseLum - localMean;

          // Sobel gradient magnitude focuses micro-contrast onto eyes, lips, earrings & hair edges
          const gx = (ne + 2 * e + se) - (nw + 2 * w + sw);
          const gy = (sw + 2 * s + se) - (nw + 2 * n + ne);
          edgeMag = Math.min(1.0, Math.hypot(gx, gy) / 340);
          edgeSalienceBuf[cellOffset] = Math.round(edgeMag * 255);

          // Calm smoothing on flat backgrounds; crisp definition on facial structures
          const adaptiveWeight = detailStrength * (0.25 + 1.35 * edgeMag);
          let delta = adaptiveWeight * localDetail;

          // Add multi-scale 7x7 local structure boost (soft-clamped to avoid halos)
          if (localMean7Buf) {
            const medDetail = baseLum - localMean7Buf[cellOffset];
            const absMed = Math.abs(medDetail);
            if (absMed > 2.5) {
              const gate = absMed >= 12.5 ? 1.0 : (absMed - 2.5) * 0.1;
              const medBoost = localContrastStrength * gate * (0.45 + 0.75 * edgeMag) * medDetail;
              delta += medBoost < -26 ? -26 : medBoost > 26 ? 26 : medBoost;
            }
          }

          const enhanced = Math.round(baseLum + delta);
          baseLum = enhanced < 0 ? 0 : enhanced > 255 ? 255 : enhanced;
        } else if (localMean7Buf) {
          const medDetail = baseLum - localMean7Buf[cellOffset];
          const absMed = Math.abs(medDetail);
          if (absMed > 2.5) {
            const gate = absMed >= 12.5 ? 1.0 : (absMed - 2.5) * 0.1;
            const medBoost = localContrastStrength * gate * medDetail;
            const clampedBoost = medBoost < -26 ? -26 : medBoost > 26 ? 26 : medBoost;
            const enhanced = Math.round(baseLum + clampedBoost);
            baseLum = enhanced < 0 ? 0 : enhanced > 255 ? 255 : enhanced;
          }
        }

        const lum = toneLut[baseLum];
        // Deterministic 4x4 Bayer micro-dither eliminates flat skin/background bands
        let glyphLum = lum;
        if (applyDither && lum > 2 && lum < 253) {
          const dithered = Math.round(lum + BAYER_4X4[bayerRowOff + (col & 3)] * 0.34);
          glyphLum = dithered < 0 ? 0 : dithered > 255 ? 255 : dithered;
        }
        const charIndex = indexLut[glyphLum];
        const char = charLut[glyphLum];

        lumBuf[cellOffset] = lum;
        charIndexBuf[cellOffset] = charIndex;

        rowCells[col] = {
          char,
          charIndex,
          r: rBuf[cellOffset],
          g: gBuf[cellOffset],
          b: bBuf[cellOffset],
          lum,
        };

        cellOffset++;
        charHistogram[charIndex]++;
        if (lum < minLum) minLum = lum;
        if (lum > maxLum) maxLum = lum;
        lumSum += lum;
      }

      cells[row] = rowCells;
    }
  }

  let uniqueCharsUsed = 0;
  for (let i = 0; i < charHistogram.length; i++) {
    if (charHistogram[i] > 0) {
      uniqueCharsUsed++;
    }
  }

  const renderedAspectRatio = (cols * resolved.glyphAspectRatio) / rows;
  const sourceAspectRatio = sourceMeta.aspectRatio || sourceMeta.width / sourceMeta.height;
  const aspectRatioError =
    Math.abs(renderedAspectRatio - sourceAspectRatio) / sourceAspectRatio;

  return {
    cols,
    rows,
    cellCount,
    ramp,
    cells,
    buffers: {
      r: rBuf,
      g: gBuf,
      b: bBuf,
      lum: lumBuf,
      charIndex: charIndexBuf,
      ...(edgeSalienceBuf ? { edgeSalience: edgeSalienceBuf } : {}),
    },
    source: {
      width: sourceMeta.width,
      height: sourceMeta.height,
      aspectRatio: sourceAspectRatio,
      orientation: sourceMeta.orientation || classifyOrientation(sourceMeta.width, sourceMeta.height),
      mimeType: sourceMeta.mimeType || null,
      fileName: sourceMeta.fileName || null,
    },
    metrics: {
      glyphAspectRatio: resolved.glyphAspectRatio,
      renderedAspectRatio,
      aspectRatioError,
      processingTimeMs: Number((performance.now() - startTimeMs).toFixed(2)),
      luminance: {
        min: cellCount > 0 ? minLum : 0,
        max: cellCount > 0 ? maxLum : 0,
        mean: cellCount > 0 ? Number((lumSum / cellCount).toFixed(2)) : 0,
      },
      uniqueCharsUsed,
      charHistogram,
      dynamicRange: dynamicRangeMeta,
    },
    config: resolved,
  };
}

/**
 * Processes an already-decoded image (from loadImage) into a structured
 * character matrix. Ideal for interactive parameter updates (density, brightness,
 * contrast, ramp) without re-decoding the source file.
 *
 * @param {Awaited<ReturnType<typeof loadImage>>} loadedImage
 * @param {Partial<import('./config.js').DEFAULT_PROCESSING_CONFIG>} [options={}]
 */
export function processLoadedImage(loadedImage, options = {}) {
  if (!loadedImage || !loadedImage.drawable) {
    throw new ImageProcessingError(
      'INVALID_INPUT',
      'A decoded image object from loadImage() is required.'
    );
  }

  const startTimeMs = performance.now();
  const config = resolveProcessingConfig(options);

  const { cols, rows } = calculateGridDimensions(
    loadedImage.width,
    loadedImage.height,
    config
  );

  const rgbaPixels = downsampleImageToRGBA(
    loadedImage.drawable,
    loadedImage.width,
    loadedImage.height,
    cols,
    rows,
    config.maxProcessingResolution
  );

  return analyzePixelsToMatrix(
    rgbaPixels,
    cols,
    rows,
    config,
    {
      width: loadedImage.width,
      height: loadedImage.height,
      aspectRatio: loadedImage.aspectRatio,
      orientation: loadedImage.orientation,
      mimeType: loadedImage.mimeType,
      fileName: loadedImage.fileName,
    },
    startTimeMs
  );
}

/**
 * End-to-end convenience pipeline: loads, validates, decodes, downsamples, and
 * analyzes an image source into a structured character matrix, automatically
 * releasing temporary decoded resources unless keepLoadedImage is requested.
 *
 * @param {File | Blob | string | HTMLImageElement | ImageBitmap} source
 * @param {Partial<import('./config.js').DEFAULT_PROCESSING_CONFIG> & {
 *   autoCalibrateFont?: boolean,
 *   fontOptions?: { family?: string, weight?: string, sizePx?: number, lineHeightRatio?: number },
 *   keepLoadedImage?: boolean
 * }} [options={}]
 */
export async function processImage(source, options = {}) {
  const startTimeMs = performance.now();
  const loadedImage = await loadImage(source);

  try {
    let effectiveOptions = options;

    if (options && options.autoCalibrateFont) {
      const baseRamp =
        options.characterRamp || resolveProcessingConfig(options).characterRamp;
      const calibrated = calibrateCharacterRamp(baseRamp, options.fontOptions);
      effectiveOptions = {
        ...options,
        characterRamp: calibrated.ramp,
        glyphAspectRatio:
          options.glyphAspectRatio ?? calibrated.glyphAspectRatio,
      };
    }

    const matrix = processLoadedImage(loadedImage, effectiveOptions);
    matrix.metrics.totalTimeMs = Number((performance.now() - startTimeMs).toFixed(2));

    if (options && options.keepLoadedImage) {
      return { matrix, loadedImage };
    }

    return matrix;
  } finally {
    if (!options || !options.keepLoadedImage) {
      releaseLoadedImage(loadedImage);
    }
  }
}
