/**
 * @file main.js
 * @description Application bootstrap and state orchestrator for Digital ASCII Portrait.
 * Connects controls.js, imageProcessor.js, asciiRenderer.js, animation.js, and exporter.js
 * through a clean unidirectional data flow.
 */

import {
  ANIMATION_SPEED_PRESETS,
  DEFAULT_APP_STATE,
  DEFAULT_SOURCE_IMAGE_PATH,
  DISTRIBUTION_MODES,
  MAPPING_MODES,
  QUALITY_PRESETS,
  SURPRISE_CONFIG,
} from './config.js';
import {
  loadImage,
  processLoadedImage,
  releaseLoadedImage,
} from './imageProcessor.js';
import {
  applyResponsiveCanvasStyle,
  createRenderScheduler,
  renderPortrait,
} from './asciiRenderer.js';
import {
  ANIMATION_STAGE_LABELS,
  ANIMATION_STAGES,
  createAnimationState,
  disposeAnimation,
  pauseAnimation,
  replayAnimation,
  resumeAnimation,
  startFormation,
  stopAnimation,
} from './animation.js';
import {
  createBouquetState,
  disposeBouquet,
  replayBouquet,
  startBouquetSurprise,
  stopBouquet,
} from './bouquetAnimation.js';
import {
  exportAndDownloadPortrait,
  exportPortraitToPngBlob,
} from './exporter.js';
import { initControls } from './controls.js';

const appState = {
  ...DEFAULT_APP_STATE,
  isNativeZoom: false,
};

let currentLoadedImage = null;
let currentPreviewObjectUrl = null;
let currentMatrix = null;
let lastRenderMetrics = null;
let pendingReprocess = false;
let isSliderDragging = false;
let hiDpiCommitTimer = null;

let ui = null;
let bouquetLaunchToken = 0;
const animationState = createAnimationState({
  speedPreset: appState.animationSpeed,
});
const bouquetState = createBouquetState();

/**
 * Computes available inner viewport dimensions of the canvas stage for fit-to-screen sizing.
 */
function getStageFitBounds() {
  if (!ui || appState.isNativeZoom) {
    return {};
  }
  const rect = ui.elements.canvasStage.getBoundingClientRect();
  const padding = 32;
  return {
    fitWidth: Math.max(120, rect.width - padding),
    fitHeight: Math.max(120, rect.height - padding),
  };
}

/**
 * Builds current Phase 4 preview render options consistently for static and animated paths.
 */
function buildPreviewRenderOptions() {
  const fitBounds = getStageFitBounds();
  const opts = {
    fontSize: appState.fontSize,
    charSpacing: appState.charSpacing,
    colorIntensity: appState.colorIntensity,
    mode: 'preview',
    ...fitBounds,
  };
  if (isSliderDragging && appState.density >= 200) {
    opts.pixelRatio = 1;
  }
  return opts;
}

/**
 * Stops any running or paused animation safely before static parameter updates.
 */
function haltAnimationForStaticUpdate() {
  if (animationState.status === 'running' || animationState.status === 'paused') {
    stopAnimation(animationState, { renderFinalStatic: false });
    ui?.updateAnimationUI({
      status: 'idle',
      stageLabel: ANIMATION_STAGE_LABELS[ANIMATION_STAGES.IDLE],
      progress: 0,
      fps: 0,
    });
  }
}

/**
 * Re-processes (if needed) and renders the pure-ASCII portrait onto the main Canvas.
 */
function executePipeline() {
  if (!currentLoadedImage || !ui) {
    return;
  }

  haltAnimationForStaticUpdate();

  try {
    const isDetailAware = appState.distributionMode === DISTRIBUTION_MODES.DETAIL_AWARE;

    if (pendingReprocess || !currentMatrix) {
      currentMatrix = processLoadedImage(currentLoadedImage, {
        density: appState.density,
        brightness: appState.brightness,
        contrast: appState.contrast,
        characterRamp: appState.characterRamp,
        invertBrightnessMapping: appState.mappingMode === MAPPING_MODES.BRIGHT_DENSE,
        preserveOriginalColor: true,
        autoDynamicRange: isDetailAware,
        detailStrength: isDetailAware ? appState.detailStrength : 0,
      });
      pendingReprocess = false;
    }

    lastRenderMetrics = renderPortrait(
      ui.elements.portraitCanvas,
      currentMatrix,
      buildPreviewRenderOptions()
    );

    ui.updateTelemetry(currentMatrix, lastRenderMetrics);
    const modeLabel =
      appState.mappingMode === MAPPING_MODES.BRIGHT_DENSE
        ? 'Bright → Dense'
        : 'Dark → Dense';
    const distLabel = isDetailAware ? 'Detail-Aware' : 'Uniform';
    ui.setStatus(`Ready · ${appState.quality} · ${modeLabel} · ${distLabel}`);
  } catch (err) {
    ui.setStatus(err.message || 'Failed to render portrait.', true);
    console.error('[ASCII Portrait]', err);
  }
}

const renderScheduler = createRenderScheduler(executePipeline);

function scheduleUpdate(needsReprocess) {
  if (needsReprocess) {
    pendingReprocess = true;
  }
  renderScheduler.schedule();
}

function scheduleHiDpiCommit() {
  if (hiDpiCommitTimer) {
    clearTimeout(hiDpiCommitTimer);
  }
  hiDpiCommitTimer = setTimeout(() => {
    hiDpiCommitTimer = null;
    isSliderDragging = false;
    renderScheduler.schedule();
  }, 110);
}

/**
 * Starts or replays the cinematic Phase 5 character formation animation using the
 * already-processed CharacterMatrix (no redundant image reprocessing).
 *
 * @param {boolean} [isReplay=false]
 */
function runFormationAnimation(isReplay = false) {
  if (!currentMatrix || !ui) return;

  // Hide Surprise 1 greeting card while formation plays; reveals smoothly upon Stage D completion
  ui.setBirthdayGreetingVisible(false);

  const renderOptions = {
    fontSize: appState.fontSize,
    charSpacing: appState.charSpacing,
    colorIntensity: appState.colorIntensity,
    mode: 'preview',
    ...getStageFitBounds(),
  };

  const canFastReplay =
    isReplay &&
    animationState.matrix === currentMatrix &&
    animationState.particles &&
    animationState.renderConfig &&
    animationState.renderOptions &&
    animationState.renderOptions.fontSize === renderOptions.fontSize &&
    animationState.renderOptions.charSpacing === renderOptions.charSpacing &&
    animationState.renderOptions.colorIntensity === renderOptions.colorIntensity;

  const callbacks = {
    onStageChange(stage, label) {
      ui.updateAnimationUI({
        status: animationState.status,
        stageLabel: label,
        progress: animationState.elapsedMs / Math.max(1, animationState.config.durationMs),
        fps: animationState.metrics.fps,
      });
      ui.setStatus(`Animating · ${label}`);
    },
    onFrame(info) {
      ui.updateAnimationUI({
        status: animationState.status,
        stageLabel: info.stageLabel,
        progress: info.progress,
        fps: info.fps,
      });
    },
    onComplete(summary) {
      lastRenderMetrics = summary.finalRenderMetrics;
      ui.updateTelemetry(currentMatrix, lastRenderMetrics);
      ui.updateAnimationUI({
        status: 'completed',
        stageLabel: ANIMATION_STAGE_LABELS[ANIMATION_STAGES.FINAL],
        progress: 1,
        fps: summary.avgFps,
      });
      ui.setStatus(
        `Formation complete · ${(summary.durationMs / 1000).toFixed(1)}s · ` +
          `${summary.avgFps} avg FPS · Phase 4 exact portrait`
      );
      // Reveal Surprise 1 personalized birthday greeting & user-triggered Surprise 2 button
      ui.setBirthdayGreetingVisible(true);
    },
  };

  animationState.callbacks.onStageChange = callbacks.onStageChange;
  animationState.callbacks.onFrame = callbacks.onFrame;
  animationState.callbacks.onComplete = callbacks.onComplete;

  if (canFastReplay) {
    replayAnimation(animationState, { speedPreset: appState.animationSpeed });
  } else {
    startFormation(
      animationState,
      ui.elements.portraitCanvas,
      currentMatrix,
      renderOptions,
      {
        speedPreset: appState.animationSpeed,
        ...callbacks,
      }
    );
  }

  ui.updateAnimationUI({
    status: animationState.status,
    stageLabel: ANIMATION_STAGE_LABELS[animationState.stage],
    progress: 0,
    fps: 0,
  });
}

/**
 * Opens the dedicated pure-black Surprise 2 animated flower bouquet experience.
 * Triggered strictly by user click on "💝 ONE MORE SURPRISE FOR YOU".
 */
async function openBouquetSurprise() {
  if (!ui || !ui.elements.bouquetCanvas) return;

  const launchId = ++bouquetLaunchToken;

  // Ensure portrait animation is idle so zero background work runs during Surprise 2
  haltAnimationForStaticUpdate();

  ui.setBouquetMessageVisible(false);
  ui.setBouquetOverlayOpen(true);
  ui.setBouquetLoading(!bouquetState.assets);

  try {
    await startBouquetSurprise(bouquetState, ui.elements.bouquetCanvas, {
      onStageChange(_stage, label) {
        if (launchId === bouquetLaunchToken) {
          ui.setBouquetStageLabel(label);
        }
      },
      onMessageReveal() {
        if (launchId === bouquetLaunchToken) {
          ui.setBouquetMessageVisible(true);
        }
      },
    });
    if (launchId !== bouquetLaunchToken) {
      stopBouquet(bouquetState);
      return;
    }
    ui.setBouquetLoading(false);
  } catch (err) {
    ui.setBouquetLoading(false);
    console.error('[ASCII Portrait] Bouquet surprise error:', err);
    ui.setBouquetStageLabel('Unable to load bouquet assets');
  }
}

/**
 * Replays the full 6-stage Surprise 2 bouquet animation cleanly from Stage 1.
 */
async function handleReplayBouquet() {
  if (!ui) return;
  ui.setBouquetMessageVisible(false);
  ui.setBouquetLoading(false);
  await replayBouquet(bouquetState);
}

/**
 * Closes Surprise 2 cleanly, stopping the bouquet loop and returning to RutuPrajna's portrait.
 */
function closeBouquetSurprise() {
  if (!ui) return;
  bouquetLaunchToken++;
  stopBouquet(bouquetState);
  ui.setBouquetLoading(false);
  ui.setBouquetMessageVisible(false);
  ui.setBouquetOverlayOpen(false);
  ui.setBirthdayGreetingVisible(true);
}

/**
 * Loads a photograph from a URL path or uploaded File, updates the source preview,
 * and triggers initial processing + Canvas rendering.
 *
 * @param {string | File} source
 */
async function loadSourcePhotograph(source) {
  if (!ui) return;
  haltAnimationForStaticUpdate();
  ui.setBirthdayGreetingVisible(false);
  ui.setStageLoading(true, 'Decoding photograph & rendering characters…');
  ui.setStatus('Loading and decoding photograph…');

  try {
    const decoded = await loadImage(source);

    releaseLoadedImage(currentLoadedImage);
    if (currentPreviewObjectUrl) {
      URL.revokeObjectURL(currentPreviewObjectUrl);
      currentPreviewObjectUrl = null;
    }

    currentLoadedImage = decoded;
    currentMatrix = null;
    pendingReprocess = true;

    let previewUrl = '';
    if (typeof source === 'string') {
      previewUrl = source;
    } else if (source instanceof Blob) {
      currentPreviewObjectUrl = URL.createObjectURL(source);
      previewUrl = currentPreviewObjectUrl;
    }

    ui.updateSourcePreview(previewUrl, {
      fileName: decoded.fileName,
      width: decoded.width,
      height: decoded.height,
      orientation: decoded.orientation,
    });

    executePipeline();
  } catch (err) {
    ui.setStatus(err.message || 'Unable to load source image.', true);
    console.error('[ASCII Portrait] Load error:', err);
  } finally {
    ui.setStageLoading(false);
  }
}

/**
 * Applies a named quality preset (LOW, MEDIUM, HIGH, ULTRA) and re-renders.
 */
function applyQualityPreset(presetId) {
  const preset = QUALITY_PRESETS[presetId];
  if (!preset) return;
  appState.quality = preset.id;
  appState.density = preset.density;
  appState.fontSize = preset.fontSize;
  appState.charSpacing = preset.charSpacing;
  ui.syncControls(appState);
  scheduleUpdate(true);
}

/**
 * Exports the current portrait at full lossless PNG resolution via exporter.js.
 */
async function handleExportPng() {
  if (!currentMatrix || !ui) return;
  const btn = ui.elements.exportPngBtn;
  if (btn) btn.disabled = true;
  ui.setStatus('Rendering lossless high-resolution PNG…');

  try {
    const result = await exportAndDownloadPortrait(
      currentMatrix,
      {
        fontSize: appState.fontSize,
        charSpacing: appState.charSpacing,
        colorIntensity: appState.colorIntensity,
      },
      {
        presetId: appState.exportPreset,
        qualityLabel: appState.quality,
      }
    );
    const sizeKb = (result.byteSize / 1024).toFixed(0);
    ui.setStatus(
      `Exported ${result.width}×${result.height}px PNG (${sizeKb} KB · ${result.renderTimeMs} ms)`
    );
  } catch (err) {
    ui.setStatus(err.message || 'PNG export failed.', true);
    console.error('[ASCII Portrait] Export error:', err);
  } finally {
    if (btn) btn.disabled = false;
  }
}

/**
 * Initializes UI controls, responsive ResizeObserver, and loads the default portrait.
 */
async function bootstrap() {
  ui = initControls({
    onQualityChange(presetId) {
      applyQualityPreset(presetId);
    },
    onParamChange(patch, needsReprocess) {
      Object.assign(appState, patch);
      ui.syncControls(appState);
      scheduleUpdate(needsReprocess);
      if (isSliderDragging) {
        scheduleHiDpiCommit();
      }
    },
    onMappingModeChange(mode) {
      if (appState.mappingMode === mode) return;
      appState.mappingMode = mode;
      ui.syncControls(appState);
      scheduleUpdate(true);
    },
    onDistributionModeChange(mode) {
      if (appState.distributionMode === mode) return;
      appState.distributionMode = mode;
      ui.syncControls(appState);
      scheduleUpdate(true);
    },
    onAnimSpeedChange(speedId) {
      if (!ANIMATION_SPEED_PRESETS[speedId]) return;
      appState.animationSpeed = speedId;
      ui.syncControls(appState);
    },
    onAnimPlay() {
      runFormationAnimation(false);
    },
    onAnimPause() {
      if (pauseAnimation(animationState)) {
        ui.updateAnimationUI({
          status: animationState.status,
          stageLabel: `${ANIMATION_STAGE_LABELS[animationState.stage]} (Paused)`,
          progress: animationState.elapsedMs / Math.max(1, animationState.config.durationMs),
          fps: 0,
        });
        ui.setStatus('Animation paused');
      }
    },
    onAnimResume() {
      if (resumeAnimation(animationState)) {
        ui.updateAnimationUI({
          status: animationState.status,
          stageLabel: ANIMATION_STAGE_LABELS[animationState.stage],
          progress: animationState.elapsedMs / Math.max(1, animationState.config.durationMs),
          fps: animationState.metrics.fps,
        });
        ui.setStatus(`Resumed · ${ANIMATION_STAGE_LABELS[animationState.stage]}`);
      }
    },
    onAnimReplay() {
      runFormationAnimation(true);
    },
    onDismissGreeting() {
      ui.setBirthdayGreetingVisible(false);
    },
    onOpenBouquet() {
      openBouquetSurprise();
    },
    onReplayBouquet() {
      handleReplayBouquet();
    },
    onReturnToPortrait() {
      closeBouquetSurprise();
    },
    onExportPresetChange(presetId) {
      appState.exportPreset = presetId;
      ui.syncControls(appState);
    },
    onExportClick() {
      handleExportPng();
    },
    onInteractionStateChange(active) {
      isSliderDragging = active;
      if (!active) {
        if (hiDpiCommitTimer) {
          clearTimeout(hiDpiCommitTimer);
          hiDpiCommitTimer = null;
        }
        renderScheduler.schedule();
      }
    },
    onFileSelect(file) {
      loadSourcePhotograph(file);
    },
    onReset() {
      haltAnimationForStaticUpdate();
      Object.assign(appState, DEFAULT_APP_STATE);
      ui.syncControls(appState);
      scheduleUpdate(true);
    },
    onZoomToggle() {
      appState.isNativeZoom = !appState.isNativeZoom;
      ui.setNativeZoom(appState.isNativeZoom);
      if (lastRenderMetrics) {
        applyResponsiveCanvasStyle(
          ui.elements.portraitCanvas,
          lastRenderMetrics.logicalWidth,
          lastRenderMetrics.logicalHeight,
          getStageFitBounds()
        );
      }
    },
  });

  ui.syncControls(appState);
  ui.setNativeZoom(appState.isNativeZoom);
  ui.updateAnimationUI({
    status: 'idle',
    stageLabel: ANIMATION_STAGE_LABELS[ANIMATION_STAGES.IDLE],
    progress: 0,
    fps: 0,
  });

  // Smooth responsive resizing without re-running image processing or Canvas redraws
  if (typeof ResizeObserver !== 'undefined') {
    const resizeScheduler = createRenderScheduler(() => {
      if (!lastRenderMetrics || appState.isNativeZoom) return;
      applyResponsiveCanvasStyle(
        ui.elements.portraitCanvas,
        lastRenderMetrics.logicalWidth,
        lastRenderMetrics.logicalHeight,
        getStageFitBounds()
      );
    });
    const observer = new ResizeObserver(() => resizeScheduler.schedule());
    observer.observe(ui.elements.canvasStage);
  }

  window.addEventListener('beforeunload', () => {
    disposeAnimation(animationState);
    disposeBouquet(bouquetState);
    releaseLoadedImage(currentLoadedImage);
    if (currentPreviewObjectUrl) {
      URL.revokeObjectURL(currentPreviewObjectUrl);
    }
  });

  // Expose controlled inspection API for verification & diagnostics
  window.__ASCII_PORTRAIT_APP__ = {
    getState: () => ({ ...appState }),
    getMatrix: () => currentMatrix,
    getLastRenderMetrics: () => lastRenderMetrics,
    getAnimationState: () => animationState,
    getBouquetState: () => bouquetState,
    playAnimation: (isReplay = false) => runFormationAnimation(isReplay),
    pauseAnimation: () => pauseAnimation(animationState),
    resumeAnimation: () => resumeAnimation(animationState),
    stopAnimation: () => stopAnimation(animationState, { renderFinalStatic: true }),
    showGreetingCard: (visible = true) => ui.setBirthdayGreetingVisible(visible),
    openBouquetSurprise: () => openBouquetSurprise(),
    replayBouquet: () => handleReplayBouquet(),
    closeBouquetSurprise: () => closeBouquetSurprise(),
    surpriseCopy: SURPRISE_CONFIG,
    setStateSync(patch, needsReprocess = true) {
      haltAnimationForStaticUpdate();
      Object.assign(appState, patch);
      ui.syncControls(appState);
      if (needsReprocess) pendingReprocess = true;
      executePipeline();
      return { matrix: currentMatrix, renderMetrics: lastRenderMetrics };
    },
    exportBlob(presetId = appState.exportPreset) {
      return exportPortraitToPngBlob(
        currentMatrix,
        {
          fontSize: appState.fontSize,
          charSpacing: appState.charSpacing,
          colorIntensity: appState.colorIntensity,
        },
        {
          presetId,
          qualityLabel: appState.quality,
        }
      );
    },
  };

  await loadSourcePhotograph(DEFAULT_SOURCE_IMAGE_PATH);
}

bootstrap();
