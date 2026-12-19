/**
 * @file controls.js
 * @description UI control bindings and DOM synchronization for Digital ASCII Portrait.
 * Dispatches clean, typed state updates to main.js without coupling to rendering internals.
 */

import {
  ANIMATION_SPEED_PRESETS,
  DISTRIBUTION_MODES,
  EXPORT_PRESETS,
  MAPPING_MODES,
  QUALITY_PRESETS,
} from './config.js';

/**
 * Queries required DOM references and attaches all interactive event listeners.
 *
 * @param {{
 *   onQualityChange: (presetId: string) => void,
 *   onParamChange: (patch: Record<string, unknown>, needsReprocess: boolean) => void,
 *   onMappingModeChange: (mode: string) => void,
 *   onFileSelect: (file: File) => void,
 *   onReset: () => void,
 *   onZoomToggle: () => void
 * }} handlers
 */
export function initControls(handlers) {
  const elements = {
    imageUploadInput: document.getElementById('imageUploadInput'),
    originalPreview: document.getElementById('originalPreview'),
    sourceFileName: document.getElementById('sourceFileName'),
    sourceDimensions: document.getElementById('sourceDimensions'),
    qualityPresetGroup: document.getElementById('qualityPresetGroup'),
    qualityDesc: document.getElementById('qualityDesc'),
    mappingModeGroup: document.getElementById('mappingModeGroup'),
    distributionModeGroup: document.getElementById('distributionModeGroup'),
    animSpeedGroup: document.getElementById('animSpeedGroup'),
    animPlayBtn: document.getElementById('animPlayBtn'),
    animPauseBtn: document.getElementById('animPauseBtn'),
    animResumeBtn: document.getElementById('animResumeBtn'),
    animReplayBtn: document.getElementById('animReplayBtn'),
    animStageBadge: document.getElementById('animStageBadge'),
    animProgressFill: document.getElementById('animProgressFill'),
    exportPresetGroup: document.getElementById('exportPresetGroup'),
    exportPngBtn: document.getElementById('exportPngBtn'),
    densitySlider: document.getElementById('densitySlider'),
    densityValue: document.getElementById('densityValue'),
    fontSizeSlider: document.getElementById('fontSizeSlider'),
    fontSizeValue: document.getElementById('fontSizeValue'),
    spacingSlider: document.getElementById('spacingSlider'),
    spacingValue: document.getElementById('spacingValue'),
    brightnessSlider: document.getElementById('brightnessSlider'),
    brightnessValue: document.getElementById('brightnessValue'),
    contrastSlider: document.getElementById('contrastSlider'),
    contrastValue: document.getElementById('contrastValue'),
    colorIntensitySlider: document.getElementById('colorIntensitySlider'),
    colorIntensityValue: document.getElementById('colorIntensityValue'),
    resetBtn: document.getElementById('resetBtn'),
    zoomToggleBtn: document.getElementById('zoomToggleBtn'),
    canvasStage: document.getElementById('canvasStage'),
    stageLoader: document.getElementById('stageLoader'),
    stageLoaderText: document.getElementById('stageLoaderText'),
    portraitCanvas: document.getElementById('portraitCanvas'),
    statusBanner: document.getElementById('statusBanner'),
    statGrid: document.getElementById('statGrid'),
    statGlyphs: document.getElementById('statGlyphs'),
    statProcessTime: document.getElementById('statProcessTime'),
    statRenderTime: document.getElementById('statRenderTime'),
    statFps: document.getElementById('statFps'),
    canvasResolution: document.getElementById('canvasResolution'),
    // Phase 6 Surprise 1 Greeting & Surprise 2 Bouquet elements
    birthdayRevealCard: document.getElementById('birthdayRevealCard'),
    closeGreetingBtn: document.getElementById('closeGreetingBtn'),
    openBouquetSurpriseBtn: document.getElementById('openBouquetSurpriseBtn'),
    bouquetOverlay: document.getElementById('bouquetOverlay'),
    bouquetCanvas: document.getElementById('bouquetCanvas'),
    bouquetLoader: document.getElementById('bouquetLoader'),
    bouquetStageLabel: document.getElementById('bouquetStageLabel'),
    bouquetMessageBox: document.getElementById('bouquetMessageBox'),
    bouquetQuickReturnBtn: document.getElementById('bouquetQuickReturnBtn'),
    replayBouquetBtn: document.getElementById('replayBouquetBtn'),
    returnToPortraitBtn: document.getElementById('returnToPortraitBtn'),
  };

  // Quality preset buttons
  elements.qualityPresetGroup.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-quality]');
    if (!btn) return;
    const presetId = btn.dataset.quality;
    if (QUALITY_PRESETS[presetId]) {
      handlers.onQualityChange(presetId);
    }
  });

  // Mapping mode buttons
  elements.mappingModeGroup.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-mode]');
    if (!btn) return;
    const mode = btn.dataset.mode;
    if (mode === MAPPING_MODES.BRIGHT_DENSE || mode === MAPPING_MODES.DARK_DENSE) {
      handlers.onMappingModeChange(mode);
    }
  });

  // Character distribution mode buttons (Detail-Aware vs Uniform)
  if (elements.distributionModeGroup) {
    elements.distributionModeGroup.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-distribution]');
      if (!btn) return;
      const dist = btn.dataset.distribution;
      if (
        dist === DISTRIBUTION_MODES.DETAIL_AWARE ||
        dist === DISTRIBUTION_MODES.UNIFORM
      ) {
        handlers.onDistributionModeChange(dist);
      }
    });
  }

  // Export resolution preset buttons & download action
  if (elements.exportPresetGroup) {
    elements.exportPresetGroup.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-export]');
      if (!btn) return;
      const presetId = btn.dataset.export;
      if (EXPORT_PRESETS[presetId]) {
        handlers.onExportPresetChange(presetId);
      }
    });
  }

  if (elements.exportPngBtn) {
    elements.exportPngBtn.addEventListener('click', () => {
      handlers.onExportClick();
    });
  }

  // Animation speed presets & transport buttons
  if (elements.animSpeedGroup) {
    elements.animSpeedGroup.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-speed]');
      if (!btn) return;
      const speedId = btn.dataset.speed;
      if (ANIMATION_SPEED_PRESETS[speedId]) {
        handlers.onAnimSpeedChange?.(speedId);
      }
    });
  }
  elements.animPlayBtn?.addEventListener('click', () => handlers.onAnimPlay?.());
  elements.animPauseBtn?.addEventListener('click', () => handlers.onAnimPause?.());
  elements.animResumeBtn?.addEventListener('click', () => handlers.onAnimResume?.());
  elements.animReplayBtn?.addEventListener('click', () => handlers.onAnimReplay?.());

  // Phase 6 Surprise 1 Greeting & Surprise 2 Bouquet triggers
  elements.closeGreetingBtn?.addEventListener('click', () => handlers.onDismissGreeting?.());
  elements.openBouquetSurpriseBtn?.addEventListener('click', () => handlers.onOpenBouquet?.());
  elements.replayBouquetBtn?.addEventListener('click', () => handlers.onReplayBouquet?.());
  elements.returnToPortraitBtn?.addEventListener('click', () => handlers.onReturnToPortrait?.());
  elements.bouquetQuickReturnBtn?.addEventListener('click', () => handlers.onReturnToPortrait?.());

  // Allow Escape key to return cleanly from Surprise 2 back to portrait
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && elements.bouquetOverlay?.classList.contains('is-open')) {
      handlers.onReturnToPortrait?.();
    }
  });

  // Track interactive slider drag for responsive draft-DPR -> HiDPI commit
  const interactiveSliders = [
    elements.densitySlider,
    elements.fontSizeSlider,
    elements.spacingSlider,
    elements.brightnessSlider,
    elements.contrastSlider,
    elements.colorIntensitySlider,
  ];
  interactiveSliders.forEach((slider) => {
    slider.addEventListener('pointerdown', () => handlers.onInteractionStateChange?.(true));
    slider.addEventListener('change', () => handlers.onInteractionStateChange?.(false));
  });

  // Processing-level sliders (trigger re-processing + render)
  elements.densitySlider.addEventListener('input', (e) => {
    const density = Number(e.target.value);
    elements.densityValue.textContent = `${density} cols`;
    handlers.onParamChange({ quality: 'CUSTOM', density }, true);
  });

  elements.brightnessSlider.addEventListener('input', (e) => {
    const brightness = Number(e.target.value);
    elements.brightnessValue.textContent = brightness > 0 ? `+${brightness}` : `${brightness}`;
    handlers.onParamChange({ brightness }, true);
  });

  elements.contrastSlider.addEventListener('input', (e) => {
    const contrast = Number(e.target.value);
    elements.contrastValue.textContent = contrast > 0 ? `+${contrast}` : `${contrast}`;
    handlers.onParamChange({ contrast }, true);
  });

  // Render-only sliders (skip image downsampling; re-render cached CharacterMatrix instantly)
  elements.fontSizeSlider.addEventListener('input', (e) => {
    const fontSize = Number(e.target.value);
    elements.fontSizeValue.textContent = `${fontSize.toFixed(1)} px`;
    handlers.onParamChange({ quality: 'CUSTOM', fontSize }, false);
  });

  elements.spacingSlider.addEventListener('input', (e) => {
    const charSpacing = Number(e.target.value);
    elements.spacingValue.textContent = `${charSpacing.toFixed(2)}×`;
    handlers.onParamChange({ quality: 'CUSTOM', charSpacing }, false);
  });

  elements.colorIntensitySlider.addEventListener('input', (e) => {
    const colorIntensity = Number(e.target.value);
    elements.colorIntensityValue.textContent = `${colorIntensity.toFixed(2)}×`;
    handlers.onParamChange({ colorIntensity }, false);
  });

  // File upload input
  elements.imageUploadInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) {
      handlers.onFileSelect(file);
    }
    e.target.value = '';
  });

  // Reset & Zoom toggle buttons
  elements.resetBtn.addEventListener('click', () => handlers.onReset());
  elements.zoomToggleBtn.addEventListener('click', () => handlers.onZoomToggle());

  /**
   * Synchronizes all DOM input controls and active states with application state.
   */
  function syncControls(state) {
    elements.densitySlider.value = String(state.density);
    elements.densityValue.textContent = `${state.density} cols`;

    elements.fontSizeSlider.value = String(state.fontSize);
    elements.fontSizeValue.textContent = `${Number(state.fontSize).toFixed(1)} px`;

    elements.spacingSlider.value = String(state.charSpacing);
    elements.spacingValue.textContent = `${Number(state.charSpacing).toFixed(2)}×`;

    elements.brightnessSlider.value = String(state.brightness);
    elements.brightnessValue.textContent =
      state.brightness > 0 ? `+${state.brightness}` : `${state.brightness}`;

    elements.contrastSlider.value = String(state.contrast);
    elements.contrastValue.textContent =
      state.contrast > 0 ? `+${state.contrast}` : `${state.contrast}`;

    elements.colorIntensitySlider.value = String(state.colorIntensity);
    elements.colorIntensityValue.textContent = `${Number(state.colorIntensity).toFixed(2)}×`;

    // Active quality preset pill
    const presetButtons = elements.qualityPresetGroup.querySelectorAll('button[data-quality]');
    presetButtons.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.quality === state.quality);
    });
    const presetObj = QUALITY_PRESETS[state.quality];
    elements.qualityDesc.textContent = presetObj ? presetObj.description : 'Custom settings';

    // Active mapping mode pill
    const modeButtons = elements.mappingModeGroup.querySelectorAll('button[data-mode]');
    modeButtons.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.mode === state.mappingMode);
    });

    // Active character distribution pill
    if (elements.distributionModeGroup) {
      const distButtons = elements.distributionModeGroup.querySelectorAll('button[data-distribution]');
      distButtons.forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.distribution === state.distributionMode);
      });
    }

    // Active export resolution pill
    if (elements.exportPresetGroup) {
      const expButtons = elements.exportPresetGroup.querySelectorAll('button[data-export]');
      expButtons.forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.export === state.exportPreset);
      });
    }

    // Active animation speed pill
    if (elements.animSpeedGroup) {
      const spdButtons = elements.animSpeedGroup.querySelectorAll('button[data-speed]');
      spdButtons.forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.speed === state.animationSpeed);
      });
    }
  }

  /**
   * Synchronizes PLAY / PAUSE / RESUME / REPLAY buttons, stage badge, progress bar, and FPS.
   */
  function updateAnimationUI({ status, stageLabel, progress, fps }) {
    const isRunning = status === 'running';
    const isPaused = status === 'paused';

    if (elements.animPlayBtn) {
      elements.animPlayBtn.disabled = isRunning || isPaused;
    }
    if (elements.animPauseBtn) {
      elements.animPauseBtn.disabled = !isRunning;
    }
    if (elements.animResumeBtn) {
      elements.animResumeBtn.disabled = !isPaused;
    }
    if (elements.animStageBadge && stageLabel) {
      elements.animStageBadge.textContent = stageLabel;
    }
    if (elements.animProgressFill && typeof progress === 'number') {
      elements.animProgressFill.style.width = `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`;
    }
    if (elements.statFps) {
      elements.statFps.textContent =
        isRunning && fps > 0 ? `${fps.toFixed(0)} fps` : isPaused ? 'PAUSED' : '—';
    }
  }

  /**
   * Updates the source image thumbnail and metadata readout.
   */
  function updateSourcePreview(previewUrl, meta) {
    if (previewUrl) {
      elements.originalPreview.src = previewUrl;
    }
    elements.sourceFileName.textContent = meta.fileName || 'Uploaded image';
    elements.sourceFileName.title = meta.fileName || '';
    elements.sourceDimensions.textContent = `${meta.width} × ${meta.height} (${meta.orientation})`;
  }

  /**
   * Updates performance and geometry telemetry readouts.
   */
  function updateTelemetry(matrix, renderMetrics) {
    elements.statGrid.textContent = `${matrix.cols}×${matrix.rows}`;
    elements.statGlyphs.textContent = matrix.cellCount.toLocaleString();
    elements.statProcessTime.textContent = `${matrix.metrics.processingTimeMs.toFixed(1)} ms`;
    elements.statRenderTime.textContent = `${renderMetrics.renderTimeMs.toFixed(1)} ms`;
    elements.canvasResolution.textContent =
      `${renderMetrics.backingWidth}×${renderMetrics.backingHeight}px ` +
      `(DPR ${renderMetrics.effectiveScale}× · ΔAR ${(renderMetrics.aspectRatioError * 100).toFixed(2)}%)`;
  }

  /**
   * Updates status banner text and error state.
   */
  function setStatus(message, isError = false) {
    elements.statusBanner.textContent = message;
    elements.statusBanner.classList.toggle('is-error', Boolean(isError));
  }

  /**
   * Toggles native 1:1 inspection zoom vs responsive fit-to-viewport mode.
   */
  function setNativeZoom(isNativeZoom) {
    elements.canvasStage.classList.toggle('is-native-zoom', isNativeZoom);
    elements.zoomToggleBtn.classList.toggle('is-active', isNativeZoom);
    elements.zoomToggleBtn.textContent = isNativeZoom ? 'VIEW: 1:1' : 'VIEW: FIT';
  }

  /**
   * Shows or hides the Surprise 1 birthday greeting card (with "ONE MORE SURPRISE" CTA).
   */
  function setBirthdayGreetingVisible(visible) {
    if (!elements.birthdayRevealCard) return;
    elements.birthdayRevealCard.classList.toggle('is-visible', Boolean(visible));
    elements.birthdayRevealCard.setAttribute('aria-hidden', visible ? 'false' : 'true');
  }

  /**
   * Opens or closes the dedicated pure-black Surprise 2 bouquet experience overlay.
   */
  function setBouquetOverlayOpen(open) {
    if (!elements.bouquetOverlay) return;
    elements.bouquetOverlay.classList.toggle('is-open', Boolean(open));
    elements.bouquetOverlay.setAttribute('aria-hidden', open ? 'false' : 'true');
  }

  /**
   * Shows or hides the Stage 6 personalized bouquet birthday message & action buttons.
   */
  function setBouquetMessageVisible(visible) {
    if (!elements.bouquetMessageBox) return;
    elements.bouquetMessageBox.classList.toggle('is-visible', Boolean(visible));
    elements.bouquetMessageBox.setAttribute('aria-hidden', visible ? 'false' : 'true');
  }

  /**
   * Shows or hides the loading shimmer overlay on the primary portrait canvas stage.
   */
  function setStageLoading(loading, message) {
    if (!elements.stageLoader) return;
    if (message && elements.stageLoaderText) {
      elements.stageLoaderText.textContent = message;
    }
    elements.stageLoader.classList.toggle('is-visible', Boolean(loading));
    elements.stageLoader.setAttribute('aria-hidden', loading ? 'false' : 'true');
  }

  /**
   * Shows or hides the loading indicator inside Surprise 2 while botanical layers load.
   */
  function setBouquetLoading(loading) {
    if (!elements.bouquetLoader) return;
    elements.bouquetLoader.classList.toggle('is-visible', Boolean(loading));
    elements.bouquetLoader.setAttribute('aria-hidden', loading ? 'false' : 'true');
  }

  /**
   * Updates the subtle top-left stage indicator inside Surprise 2.
   */
  function setBouquetStageLabel(label) {
    if (elements.bouquetStageLabel && label) {
      elements.bouquetStageLabel.textContent = label;
    }
  }

  return {
    elements,
    syncControls,
    updateSourcePreview,
    updateTelemetry,
    updateAnimationUI,
    setStageLoading,
    setBouquetLoading,
    setBirthdayGreetingVisible,
    setBouquetOverlayOpen,
    setBouquetMessageVisible,
    setBouquetStageLabel,
    setStatus,
    setNativeZoom,
  };
}
