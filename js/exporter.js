/**
 * @file exporter.js
 * @description Lossless high-resolution PNG export pipeline for Digital ASCII Portrait.
 * Renders a dedicated detached Canvas using exact 24-bit RGB colour and pure #000000
 * background, encodes as uncompressed-artifact-free PNG Blob, triggers browser download,
 * and releases temporary GPU backing buffers immediately.
 */

import { EXPORT_PRESETS } from './config.js';
import { renderForExport } from './asciiRenderer.js';

/**
 * Generates a clean descriptive PNG filename with quality tag, pixel dimensions, and date.
 *
 * @param {{ quality?: string, width: number, height: number, prefix?: string }} meta
 * @returns {string}
 */
export function buildExportFilename({
  quality = 'HIGH',
  width,
  height,
  prefix = 'ascii-portrait',
}) {
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('');
  const safeQuality = String(quality).replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase() || 'CUSTOM';
  return `${prefix}-${safeQuality}-${width}x${height}-${stamp}.png`;
}

/**
 * Converts a rendered HTMLCanvasElement to a lossless PNG Blob asynchronously.
 *
 * @param {HTMLCanvasElement} canvas
 * @returns {Promise<Blob>}
 */
function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob !== 'function') {
      reject(new Error('Canvas.toBlob is not supported in this browser.'));
      return;
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode high-resolution PNG blob.'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}

/**
 * Renders the CharacterMatrix to a dedicated high-resolution offscreen canvas,
 * encodes a lossless PNG Blob, and immediately frees temporary Canvas memory.
 *
 * @param {object} matrix Structured CharacterMatrix from imageProcessor.js
 * @param {object} [renderOptions={}] Font size, spacing, colour intensity, tone options
 * @param {{
 *   presetId?: 'HD' | 'UHD_4K' | 'PRINT',
 *   exportScale?: number,
 *   qualityLabel?: string
 * }} [exportOptions={}]
 * @returns {Promise<{
 *   blob: Blob,
 *   width: number,
 *   height: number,
 *   byteSize: number,
 *   aspectRatioError: number,
 *   renderTimeMs: number,
 *   encodeTimeMs: number,
 *   filename: string
 * }>}
 */
export async function exportPortraitToPngBlob(
  matrix,
  renderOptions = {},
  exportOptions = {}
) {
  if (!matrix || !matrix.cols || !matrix.rows) {
    throw new Error('A valid CharacterMatrix is required for PNG export.');
  }

  const preset = EXPORT_PRESETS[exportOptions.presetId] || EXPORT_PRESETS.UHD_4K;
  const exportScale =
    typeof exportOptions.exportScale === 'number' && Number.isFinite(exportOptions.exportScale)
      ? exportOptions.exportScale
      : preset.scale;

  const { canvas, metrics } = renderForExport(matrix, {
    ...renderOptions,
    exportScale,
    colorQuantizeBits: 8,
  });

  const encodeStart = performance.now();
  try {
    const blob = await canvasToPngBlob(canvas);
    const encodeTimeMs = Number((performance.now() - encodeStart).toFixed(2));
    const filename = buildExportFilename({
      quality: exportOptions.qualityLabel || 'HIGH',
      width: metrics.backingWidth,
      height: metrics.backingHeight,
    });

    return {
      blob,
      width: metrics.backingWidth,
      height: metrics.backingHeight,
      byteSize: blob.size,
      aspectRatioError: metrics.aspectRatioError,
      renderTimeMs: metrics.renderTimeMs,
      encodeTimeMs,
      filename,
    };
  } finally {
    // Release detached high-resolution GPU/RAM backing buffer promptly
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Triggers a browser file download for the supplied Blob and revokes the Object URL.
 *
 * @param {Blob} blob
 * @param {string} filename
 */
export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  // Defer revocation slightly so the browser initiates the download stream safely
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Convenience one-shot high-resolution PNG export and download.
 *
 * @param {object} matrix
 * @param {object} [renderOptions={}]
 * @param {{ presetId?: 'HD' | 'UHD_4K' | 'PRINT', exportScale?: number, qualityLabel?: string }} [exportOptions={}]
 */
export async function exportAndDownloadPortrait(
  matrix,
  renderOptions = {},
  exportOptions = {}
) {
  const result = await exportPortraitToPngBlob(matrix, renderOptions, exportOptions);
  triggerBlobDownload(result.blob, result.filename);
  return result;
}
