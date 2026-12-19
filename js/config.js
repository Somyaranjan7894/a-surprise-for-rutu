/**
 * @file config.js
 * @description Centralized, immutable configuration for the Digital ASCII Portrait
 * image processing pipeline, empirically calibrated monospace character ramps,
 * validation boundaries, and shared constants.
 */

/**
 * Supported raster image formats for upload and decoding.
 */
export const SUPPORTED_IMAGE_FORMATS = Object.freeze({
  mimeTypes: Object.freeze([
    'image/jpeg',
    'image/png',
    'image/webp',
  ]),
  extensions: Object.freeze([
    '.jpg',
    '.jpeg',
    '.png',
    '.webp',
  ]),
  maxFileSizeBytes: 25 * 1024 * 1024, // 25 MB safety limit
});

/**
 * Rec. 709 perceptual luminance coefficients (ITU-R BT.709).
 * L = 0.2126 * R + 0.7152 * G + 0.0722 * B
 */
export const LUMINANCE_WEIGHTS = Object.freeze({
  r: 0.2126,
  g: 0.7152,
  b: 0.0722,
});

/**
 * Empirically measured monospace character ramps ordered strictly from
 * highest visual ink density (index 0 -> darkest regions) to
 * lowest visual ink density (last index -> brightest regions).
 *
 * Calibrated by rasterizing each glyph at 64px and computing exact
 * ink coverage = sum(alpha) / (advanceWidth * lineHeight * 255).
 */
export const CHARACTER_RAMPS = Object.freeze({
  /**
   * Full 69-character ramp empirically calibrated on live Chrome Canvas 2D
   * using Consolas (advance/em = 0.5498).
   * Density spans 0.3562 ('@') down to 0.0223 ('`').
   */
  calibratedConsolas:
    '@&QM0%W$B8#OmqbdpUXwhZkajoCf1nuI[]Y{}txlJiz)(v|Lc?r+/\\*!<>;~^",_:\'-.`',

  /**
   * 34-character programming/code-symbol ramp calibrated on Consolas.
   * Ideal for a developer-aesthetic portrait rich in code syntax glyphs.
   */
  calibratedProgramming:
    '@&0M$BW8%#][{}()?+/*=!<>;~^_,:\'-.`',

  /**
   * 16-character ramp selected for near-uniform visual density steps on Consolas.
   * High tonal separation with minimal glyph noise.
   */
  calibratedUniform16:
    '@&Q0MOqhCJc\\~,\'`',

  /**
   * Full 69-character ramp calibrated on Courier New (aspect w/h = 0.5135).
   * Density spans 0.1471 ('M') down to 0.0112 ('`').
   */
  calibratedCourierNew:
    'MWQB#@qpmbd8X$ZhUwOkaxf0&LYnCouzJ%jItcvrl1i"?><][()+{;}*\\/!:|,_\'-^~.`',
});

/**
 * Default font calibration specification for runtime Canvas glyph measurement.
 */
export const FONT_DEFAULTS = Object.freeze({
  family: '"Consolas", "Cascadia Mono", "JetBrains Mono", "Fira Code", "Courier New", monospace',
  weight: 'normal',
  calibrationSizePx: 64,
  lineHeightRatio: 1.0,
  /**
   * Empirically measured Consolas glyph advance-width / em-height ratio
   * on Chrome Canvas 2D (35.19px / 64px = 0.5498 at lineHeightRatio = 1.0).
   */
  glyphAspectRatio: 0.5498,
});

/**
 * Hard numeric bounds for all configurable image processing parameters.
 */
export const PROCESSING_LIMITS = Object.freeze({
  minDensity: 40,
  maxDensity: 360,
  minBrightness: -100,
  maxBrightness: 100,
  minContrast: -100,
  maxContrast: 100,
  minImageScale: 0.25,
  maxImageScale: 2.0,
  minGlyphAspectRatio: 0.35,
  maxGlyphAspectRatio: 0.9,
  minProcessingResolution: 256,
  maxProcessingResolution: 2048,
  maxGridCells: 160000,
});

/**
 * Default image processing configuration consumed by imageProcessor.js.
 */
export const DEFAULT_PROCESSING_CONFIG = Object.freeze({
  /** Target character columns across the horizontal axis at scale = 1.0 */
  density: 160,
  minDensity: PROCESSING_LIMITS.minDensity,
  maxDensity: PROCESSING_LIMITS.maxDensity,

  /** Luminance brightness offset (-100 to +100) */
  brightness: 0,

  /** Luminance contrast adjustment (-100 to +100) */
  contrast: 0,

  /** Multiplier applied to effective grid density (0.25 to 2.0) */
  imageScale: 1.0,

  /** Monospace glyph width-to-height ratio (width / height) to preserve proportions */
  glyphAspectRatio: FONT_DEFAULTS.glyphAspectRatio,

  /** Maximum source working edge (px) before progressive multi-step downsampling */
  maxProcessingResolution: 1600,

  /** Maximum total grid cells (cols * rows) to prevent UI stalls on extreme aspect ratios */
  maxGridCells: PROCESSING_LIMITS.maxGridCells,

  /**
   * Ordered dense-to-light character ramp.
   * Index 0 maps to darkest luminance (0); last index maps to brightest luminance (255).
   */
  characterRamp: CHARACTER_RAMPS.calibratedConsolas,

  /**
   * When false (default): dark regions -> dense glyphs, bright regions -> light glyphs.
   * When true: flips mapping for optional dark-canvas highlight emphasis in later phases.
   */
  invertBrightnessMapping: false,

  /**
   * Preserve original sampled RGB colour values even when brightness/contrast
   * adjustments are applied to luminance-based character selection.
   */
  preserveOriginalColor: true,

  /**
   * Matte RGB colour used to composite semi-transparent PNG/WEBP pixels.
   * Matches the dark developer theme background (#0a0a0c).
   */
  matteColor: Object.freeze({ r: 10, g: 10, b: 12 }),

  /**
   * Phase 4 optional dynamic-range percentile normalization (off by default in
   * base processing config to preserve strict Rec. 709 Phase 2 test contracts;
   * enabled in DEFAULT_APP_STATE for photographic portrait rendering).
   */
  autoDynamicRange: false,

  /**
   * Phase 4 optional detail-aware adaptive glyph distribution strength (0..1).
   * 0 = uniform mapping; >0 applies edge-guided unsharp micro-contrast to glyph selection.
   */
  detailStrength: 0,

  /**
   * Optional multi-scale (7x7) local facial contrast enhancement (0..1).
   * Sharpens medium-scale structures (eyes, eyebrows, nose bridge, lips, hair waves)
   * while remaining calm on smooth background and skin gradients.
   */
  localContrastStrength: 0,

  /**
   * Optional shadow/highlight tonal separation strength (0..1).
   * Gently lifts deep dark-hair/lash shadows off #000000 while softly rolling off
   * extreme cream highlights so fabric folds stay textured.
   */
  shadowSeparation: 0,

  /**
   * Optional deterministic 4x4 Bayer ordered micro-dithering during glyph mapping.
   * Eliminates smooth-gradient quantization bands across skin tones and background.
   */
  orderedDither: false,
});

/**
 * Clamps a numeric value to [min, max], returning fallback if non-finite.
 *
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 * @returns {number}
 */
export function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, num));
}

/**
 * Merges user-supplied overrides with DEFAULT_PROCESSING_CONFIG and enforces
 * all safety bounds and invariants.
 *
 * @param {Partial<typeof DEFAULT_PROCESSING_CONFIG>} [overrides={}]
 * @returns {Readonly<typeof DEFAULT_PROCESSING_CONFIG>}
 */
export function resolveProcessingConfig(overrides = {}) {
  const input = overrides && typeof overrides === 'object' ? overrides : {};

  const minDensity = Math.round(
    clampNumber(
      input.minDensity,
      10,
      PROCESSING_LIMITS.maxDensity,
      DEFAULT_PROCESSING_CONFIG.minDensity
    )
  );
  const maxDensity = Math.round(
    clampNumber(
      input.maxDensity,
      minDensity,
      PROCESSING_LIMITS.maxDensity,
      DEFAULT_PROCESSING_CONFIG.maxDensity
    )
  );
  const density = Math.round(
    clampNumber(
      input.density,
      minDensity,
      maxDensity,
      DEFAULT_PROCESSING_CONFIG.density
    )
  );

  const brightness = clampNumber(
    input.brightness,
    PROCESSING_LIMITS.minBrightness,
    PROCESSING_LIMITS.maxBrightness,
    DEFAULT_PROCESSING_CONFIG.brightness
  );
  const contrast = clampNumber(
    input.contrast,
    PROCESSING_LIMITS.minContrast,
    PROCESSING_LIMITS.maxContrast,
    DEFAULT_PROCESSING_CONFIG.contrast
  );
  const imageScale = clampNumber(
    input.imageScale,
    PROCESSING_LIMITS.minImageScale,
    PROCESSING_LIMITS.maxImageScale,
    DEFAULT_PROCESSING_CONFIG.imageScale
  );
  const glyphAspectRatio = clampNumber(
    input.glyphAspectRatio,
    PROCESSING_LIMITS.minGlyphAspectRatio,
    PROCESSING_LIMITS.maxGlyphAspectRatio,
    DEFAULT_PROCESSING_CONFIG.glyphAspectRatio
  );
  const maxProcessingResolution = Math.round(
    clampNumber(
      input.maxProcessingResolution,
      PROCESSING_LIMITS.minProcessingResolution,
      PROCESSING_LIMITS.maxProcessingResolution,
      DEFAULT_PROCESSING_CONFIG.maxProcessingResolution
    )
  );
  const maxGridCells = Math.round(
    clampNumber(
      input.maxGridCells,
      100,
      PROCESSING_LIMITS.maxGridCells,
      DEFAULT_PROCESSING_CONFIG.maxGridCells
    )
  );

  const rawRamp =
    typeof input.characterRamp === 'string' && input.characterRamp.length >= 2
      ? input.characterRamp
      : DEFAULT_PROCESSING_CONFIG.characterRamp;

  const matteInput = input.matteColor || DEFAULT_PROCESSING_CONFIG.matteColor;
  const matteColor = Object.freeze({
    r: Math.round(clampNumber(matteInput.r, 0, 255, 10)),
    g: Math.round(clampNumber(matteInput.g, 0, 255, 10)),
    b: Math.round(clampNumber(matteInput.b, 0, 255, 12)),
  });

  return Object.freeze({
    density,
    minDensity,
    maxDensity,
    brightness,
    contrast,
    imageScale,
    glyphAspectRatio,
    maxProcessingResolution,
    maxGridCells,
    characterRamp: rawRamp,
    invertBrightnessMapping: Boolean(
      input.invertBrightnessMapping ?? DEFAULT_PROCESSING_CONFIG.invertBrightnessMapping
    ),
    preserveOriginalColor: Boolean(
      input.preserveOriginalColor ?? DEFAULT_PROCESSING_CONFIG.preserveOriginalColor
    ),
    matteColor,
    autoDynamicRange: Boolean(
      input.autoDynamicRange ?? DEFAULT_PROCESSING_CONFIG.autoDynamicRange
    ),
    detailStrength: clampNumber(
      input.detailStrength,
      0,
      1,
      DEFAULT_PROCESSING_CONFIG.detailStrength
    ),
    localContrastStrength: clampNumber(
      input.localContrastStrength,
      0,
      1,
      DEFAULT_PROCESSING_CONFIG.localContrastStrength
    ),
    shadowSeparation: clampNumber(
      input.shadowSeparation,
      0,
      1,
      DEFAULT_PROCESSING_CONFIG.shadowSeparation
    ),
    orderedDither: Boolean(
      input.orderedDither ?? DEFAULT_PROCESSING_CONFIG.orderedDither
    ),
  });
}

/**
 * Default portrait source asset for Phase 3 rendering and testing.
 */
export const DEFAULT_SOURCE_IMAGE_PATH =
  'assets/images/friend_enhanced_original_preserved.png';

/**
 * Supported brightness-to-character density mapping modes.
 * - DARK_DENSE   (Mode A): Dark regions -> dense glyphs, bright regions -> light glyphs.
 * - BRIGHT_DENSE (Mode B): Bright regions -> dense glyphs, dark regions -> light glyphs.
 */
export const MAPPING_MODES = Object.freeze({
  DARK_DENSE: 'dark-dense',
  BRIGHT_DENSE: 'bright-dense',
});

/**
 * Character distribution strategies for Phase 4 facial detail optimization.
 * - UNIFORM: Pure luminance-to-glyph mapping across every cell.
 * - DETAIL_AWARE: Percentile dynamic-range calibration + Sobel edge-guided
 *   micro-contrast enhancing eyes, eyebrows, nose, lips, earrings, and hair boundaries.
 */
export const DISTRIBUTION_MODES = Object.freeze({
  UNIFORM: 'uniform',
  DETAIL_AWARE: 'detail-aware',
});

/**
 * Lossless PNG export resolution presets for exporter.js.
 */
export const EXPORT_PRESETS = Object.freeze({
  HD: Object.freeze({
    id: 'HD',
    label: '2× HD',
    description: 'High-definition digital sharing PNG',
    scale: 2,
  }),
  UHD_4K: Object.freeze({
    id: 'UHD_4K',
    label: '3× 4K',
    description: 'Ultra-sharp 4K display PNG',
    scale: 3,
  }),
  PRINT: Object.freeze({
    id: 'PRINT',
    label: '4× PRINT',
    description: 'Maximum print-grade lossless PNG',
    scale: 4,
  }),
});

/**
 * Four quality presets balancing character density, legibility, and rendering speed.
 */
export const QUALITY_PRESETS = Object.freeze({
  LOW: Object.freeze({
    id: 'LOW',
    label: 'Low',
    description: 'Fast preview',
    density: 100,
    fontSize: 10,
    charSpacing: 1.0,
  }),
  MEDIUM: Object.freeze({
    id: 'MEDIUM',
    label: 'Medium',
    description: 'Balanced character density',
    density: 170,
    fontSize: 8,
    charSpacing: 1.0,
  }),
  HIGH: Object.freeze({
    id: 'HIGH',
    label: 'High',
    description: 'Detailed portrait',
    density: 250,
    fontSize: 7,
    charSpacing: 1.0,
  }),
  ULTRA: Object.freeze({
    id: 'ULTRA',
    label: 'Ultra',
    description: 'Maximum practical character density',
    density: 340,
    fontSize: 6,
    charSpacing: 1.0,
  }),
});

/**
 * Hard numeric bounds for Canvas rendering parameters.
 */
export const RENDER_LIMITS = Object.freeze({
  minFontSize: 4,
  maxFontSize: 18,
  minCharSpacing: 0.85,
  maxCharSpacing: 1.35,
  minColorIntensity: 0.5,
  maxColorIntensity: 1.5,
  maxPreviewDimension: 3600,
  maxExportDimension: 6400,
});

/**
 * Default HTML5 Canvas 2D rendering configuration for asciiRenderer.js.
 */
export const DEFAULT_RENDER_CONFIG = Object.freeze({
  /** Pure black canvas background (#000000) */
  backgroundColor: '#000000',

  /** Monospace font stack matching Phase 2 calibration */
  fontFamily: FONT_DEFAULTS.family,

  /** Bold weight activates Consolas Bold for +30% glyph ink coverage on #000000 */
  fontWeight: 'bold',

  /** Logical character font size in px */
  fontSize: QUALITY_PRESETS.HIGH.fontSize,

  /** Proportional character spacing multiplier (scales cell width & height equally) */
  charSpacing: 1.0,

  /**
   * Luminance-preserving chroma multiplier (1.0 = exact sampled RGB values).
   * Values < 1.0 desaturate smoothly; values > 1.0 subtly enrich natural colours.
   */
  colorIntensity: 1.0,

  /**
   * Hue-preserving optical exposure gain compensating for the ~60% pure-black
   * empty space around each monospace glyph on a #000000 canvas.
   * Uses a soft highlight shoulder so cream fabrics stay warm rather than clipping.
   */
  blackCanvasGain: 1.28,

  /**
   * Gentle shadow gamma (< 1.0 lifts dark brown hair strands subtly while keeping pure black deep).
   */
  shadowGamma: 0.92,

  /**
   * Per-channel bit depth for scanline run-length preview batching (5 = 32 levels/ch = 32,768 colours,
   * visually seamless on 6-10px glyphs while slashing ctx.fillText() & fillStyle calls by ~55%).
   * Full 8-bit exact 24-bit RGB is always used for PNG export.
   */
  previewColorQuantizeBits: 5,

  /** Maximum HiDPI pixel scale factor for preview canvases */
  maxDevicePixelRatio: 2,

  /** Separate resolution ceilings for interactive preview vs high-res export */
  maxPreviewDimension: RENDER_LIMITS.maxPreviewDimension,
  maxExportDimension: RENDER_LIMITS.maxExportDimension,
});

/**
 * Target formation duration presets for Phase 5 cinematic character animation.
 */
export const ANIMATION_SPEED_PRESETS = Object.freeze({
  SLOW: Object.freeze({
    id: 'SLOW',
    label: 'Slow (12s)',
    shortLabel: 'SLOW · 12s',
    durationMs: 12000,
  }),
  NORMAL: Object.freeze({
    id: 'NORMAL',
    label: 'Normal (8s)',
    shortLabel: 'NORM · 8s',
    durationMs: 8000,
  }),
  FAST: Object.freeze({
    id: 'FAST',
    label: 'Fast (5s)',
    shortLabel: 'FAST · 5s',
    durationMs: 5000,
  }),
});

/**
 * Default configuration for the cinematic ASCII formation engine (animation.js).
 */
export const DEFAULT_ANIMATION_CONFIG = Object.freeze({
  speedPreset: 'NORMAL',
  durationMs: ANIMATION_SPEED_PRESETS.NORMAL.durationMs,
  /** Deterministic PRNG seed for reproducible initial scatter */
  seed: 20261219,
  /** Normalized stage boundaries (0..1 of total duration) */
  stages: Object.freeze({
    blackScreenEnd: 0.12,
    scatterEnd: 0.26,
    formationEnd: 0.93,
  }),
  /** Maximum active flying glyphs drawn simultaneously per frame for smooth FPS */
  maxActiveFlyingDraw: 4200,
  /** Ambient character count during Stage A black screen */
  ambientGlyphCount: 900,
  /** Subtle trail opacity during high-velocity character flight */
  trailAlpha: 0.28,
  /** Duration of the soft arrival highlight glow in milliseconds */
  arrivalGlowMs: 180,
});

/**
 * Phase 6 Birthday Surprise copy and asset/stage configuration for RutuPrajna.
 */
export const SURPRISE_CONFIG = Object.freeze({
  recipientName: 'RutuPrajna',
  portraitGreetingEyebrow: 'FOR RUTUPRAJNA',
  portraitGreetingTitle: 'Happy Birthday, RutuPrajna! ✨',
  portraitGreetingSubtitle:
    'Built character by character — every tiny symbol placed just for you.',
  secondSurpriseButtonLabel: '💝 ONE MORE SURPRISE FOR YOU',
  bouquetMessageLine1:
    'A little bouquet for someone who makes the world more beautiful.',
  bouquetMessageLine2: 'Happy Birthday, RutuPrajna! ❤️',
});

/**
 * Phase 6 Surprise 2 — Independent Animated Flower Bouquet configuration.
 */
export const BOUQUET_CONFIG = Object.freeze({
  backgroundColor: '#000000',
  assets: Object.freeze({
    pinkLily: 'assets/images/bouquet/pink-lily.png',
    pinkRose: 'assets/images/bouquet/pink-rose.png',
    flowerBud: 'assets/images/bouquet/flower-bud.png',
    greenLeaves: 'assets/images/bouquet/green-leaves.png',
    bouquetWrapping: 'assets/images/bouquet/bouquet-wrapping.png',
    decorativeRibbon: 'assets/images/bouquet/decorative-ribbon.png',
    butterflyBody: 'assets/images/bouquet/butterfly-body.png',
    butterflyWingLeft: 'assets/images/bouquet/butterfly-wing-left.png',
    butterflyWingRight: 'assets/images/bouquet/butterfly-wing-right.png',
  }),
  stages: Object.freeze({
    blackScreenEndMs: 1100,
    butterflyEnterEndMs: 3800,
    bouquetAppearEndMs: 7000,
    bloomRotateEndMs: 10500,
    butterflyOrbitEndMs: 13200,
    messageRevealMs: 13200,
  }),
});

/**
 * Default interactive application state for the portrait studio.
 */
export const DEFAULT_APP_STATE = Object.freeze({
  quality: 'HIGH',
  density: QUALITY_PRESETS.HIGH.density,
  fontSize: QUALITY_PRESETS.HIGH.fontSize,
  charSpacing: QUALITY_PRESETS.HIGH.charSpacing,
  brightness: 0,
  contrast: 0,
  colorIntensity: 1.0,
  mappingMode: MAPPING_MODES.BRIGHT_DENSE,
  distributionMode: DISTRIBUTION_MODES.DETAIL_AWARE,
  detailStrength: 0.55,
  exportPreset: 'UHD_4K',
  animationSpeed: 'NORMAL',
  characterRamp: CHARACTER_RAMPS.calibratedConsolas,
});

/**
 * Merges and validates overrides against DEFAULT_RENDER_CONFIG.
 *
 * @param {Partial<typeof DEFAULT_RENDER_CONFIG>} [overrides={}]
 * @returns {Readonly<typeof DEFAULT_RENDER_CONFIG>}
 */
export function resolveRenderConfig(overrides = {}) {
  const input = overrides && typeof overrides === 'object' ? overrides : {};

  return Object.freeze({
    backgroundColor:
      typeof input.backgroundColor === 'string' && input.backgroundColor.trim()
        ? input.backgroundColor
        : DEFAULT_RENDER_CONFIG.backgroundColor,
    fontFamily:
      typeof input.fontFamily === 'string' && input.fontFamily.trim()
        ? input.fontFamily
        : DEFAULT_RENDER_CONFIG.fontFamily,
    fontWeight:
      typeof input.fontWeight === 'string' && input.fontWeight.trim()
        ? input.fontWeight
        : DEFAULT_RENDER_CONFIG.fontWeight,
    fontSize: clampNumber(
      input.fontSize,
      RENDER_LIMITS.minFontSize,
      RENDER_LIMITS.maxFontSize,
      DEFAULT_RENDER_CONFIG.fontSize
    ),
    charSpacing: clampNumber(
      input.charSpacing,
      RENDER_LIMITS.minCharSpacing,
      RENDER_LIMITS.maxCharSpacing,
      DEFAULT_RENDER_CONFIG.charSpacing
    ),
    colorIntensity: clampNumber(
      input.colorIntensity,
      RENDER_LIMITS.minColorIntensity,
      RENDER_LIMITS.maxColorIntensity,
      DEFAULT_RENDER_CONFIG.colorIntensity
    ),
    blackCanvasGain: clampNumber(
      input.blackCanvasGain,
      1.0,
      1.6,
      DEFAULT_RENDER_CONFIG.blackCanvasGain
    ),
    shadowGamma: clampNumber(
      input.shadowGamma,
      0.75,
      1.2,
      DEFAULT_RENDER_CONFIG.shadowGamma
    ),
    previewColorQuantizeBits: Math.round(
      clampNumber(
        input.previewColorQuantizeBits,
        5,
        8,
        DEFAULT_RENDER_CONFIG.previewColorQuantizeBits
      )
    ),
    maxDevicePixelRatio: clampNumber(
      input.maxDevicePixelRatio,
      1,
      3,
      DEFAULT_RENDER_CONFIG.maxDevicePixelRatio
    ),
    maxPreviewDimension: Math.round(
      clampNumber(
        input.maxPreviewDimension,
        512,
        RENDER_LIMITS.maxExportDimension,
        DEFAULT_RENDER_CONFIG.maxPreviewDimension
      )
    ),
    maxExportDimension: Math.round(
      clampNumber(
        input.maxExportDimension,
        1024,
        8192,
        DEFAULT_RENDER_CONFIG.maxExportDimension
      )
    ),
  });
}
