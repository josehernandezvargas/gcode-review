import * as THREE from 'three';

/**
 * ============================================================================
 *  COLOUR SETTINGS — 3D scene
 * ============================================================================
 *
 * Every colour drawn inside the 3D canvas is defined in this file. (Colours
 * for the page around it — sidebar, buttons, start screen — are CSS custom
 * properties at the top of src/ui/style.css. See docs/theming.md.)
 *
 * Two groups:
 *
 * 1. SCENE_THEMES — scenery that has to change with light/dark mode:
 *    background, build plate, grid, scale bar, bounding box, measurement
 *    overlay, current-line highlight. Edit a value here and it applies the
 *    next time the theme is switched or a file is loaded.
 *
 * 2. Toolpath data colours (MATERIAL_PRESETS and below) — what the toolpath
 *    itself is painted with. These are the same in both themes on purpose:
 *    "orange = extrusion" or "red = infill" should not change meaning when
 *    you flip the background.
 */

export type Theme = 'dark' | 'light';

/** Scene colours that depend on the UI theme. Hex numbers are Three.js colours; strings are CSS colours for canvas-drawn text. */
export interface SceneTheme {
  background: number;
  /** "Gradient" background option: colour at the top and bottom of the view. */
  backgroundGradient: { top: string; bottom: string };
  buildPlate: number;
  buildPlateOpacity: number;
  gridMajor: number;
  gridMinor: number;
  /** Wireframe of a selected machine's print volume. */
  volumeBox: number;
  /** Scale-bar ticks and their "Nmm" labels. */
  scaleBar: string;
  /** Wireframe drawn around the printed part ("Show bounding box"). */
  boundingBox: number;
  boundingBoxLabel: string;
  /** Measurement markers, span line and distance label. */
  measure: number;
  measureLabel: string;
  /** Segment(s) of the G-code line being inspected / played back ("Highlight current line"). */
  currentMove: number;
}

export const SCENE_THEMES: Record<Theme, SceneTheme> = {
  dark: {
    background: 0x1a1a1a,
    backgroundGradient: { top: '#2e333a', bottom: '#0e0f11' },
    buildPlate: 0x444444,
    buildPlateOpacity: 0.3,
    gridMajor: 0x666666,
    gridMinor: 0x333333,
    volumeBox: 0x6688aa,
    scaleBar: '#cfd8dc',
    boundingBox: 0x66d9a0,
    boundingBoxLabel: '#8ce8c0',
    measure: 0xffffff,
    measureLabel: '#ffffff',
    currentMove: 0x00ffa2,
  },
  light: {
    background: 0xf3f4f6,
    backgroundGradient: { top: '#ffffff', bottom: '#d3d8de' },
    buildPlate: 0xcfd4da,
    buildPlateOpacity: 0.55,
    gridMajor: 0x9aa1aa,
    gridMinor: 0xd5d9de,
    volumeBox: 0x4a6a8f,
    scaleBar: '#37474f',
    boundingBox: 0x0f8a5f,
    boundingBoxLabel: '#0b6e4b',
    measure: 0x1d1d1f,
    measureLabel: '#1d1d1f',
    currentMove: 0x00a376,
  },
};

/** Starting colour of the "Solid colour" background option, before the user picks one. */
export const DEFAULT_SOLID_BACKGROUND = '#20242a';

// ---- Toolpath data colours (theme-independent) ------------------------------

/**
 * Filament / material presets for "Colour by: Material". The first entry is the
 * default and matches the orange the viewer has always used for extrusion.
 * The Settings panel lists these in order, followed by "Custom".
 */
export const MATERIAL_PRESETS: ReadonlyArray<{ id: string; name: string; color: string }> = [
  { id: 'pla-orange', name: 'PLA orange', color: '#ff8c1a' },
  { id: 'pla-white', name: 'PLA white', color: '#ecebe6' },
  { id: 'pla-black', name: 'PLA black', color: '#3b3d40' },
  { id: 'pla-red', name: 'PLA red', color: '#d7322e' },
  { id: 'petg-blue', name: 'PETG translucent blue', color: '#4aa3df' },
  { id: 'petg-green', name: 'PETG green', color: '#3fbf7f' },
  { id: 'abs-grey', name: 'ABS grey', color: '#9aa0a6' },
  { id: 'tpu-yellow', name: 'TPU yellow', color: '#f2c94c' },
  { id: 'silk-silver', name: 'Silk silver', color: '#c9ced6' },
  { id: 'silk-gold', name: 'Silk gold', color: '#d4a63a' },
  { id: 'wood', name: 'Wood fill', color: '#a47148' },
  { id: 'clay', name: 'Clay / terracotta', color: '#c0643a' },
  { id: 'concrete', name: 'Concrete / mortar', color: '#a9a49b' },
  { id: 'hydrogel', name: 'Bio-ink / hydrogel', color: '#f08ab4' },
];
export const DEFAULT_MATERIAL_ID = MATERIAL_PRESETS[0].id;

export const EXTRUSION_COLOR = new THREE.Color(MATERIAL_PRESETS[0].color);
export const TRAVEL_COLOR = new THREE.Color(0x3399ff);
/** Highlight accent for the current-point marker shown in Points scrub mode. */
export const POINT_MARKER_COLOR = 0x00ffa2;

/** Analysis issue markers, by issue kind (see src/analysis). */
export const ISSUE_COLORS = {
  'out-of-volume': 0xff3b30,
  'below-plate': 0xff9500,
  'travel-collision': 0xff00aa,
  'steep-overhang': 0xff7a1a,
  'long-bridge': 0xd63fd0,
  unsupported: 0xff2d2d,
  'nozzle-collision': 0x9b5cff,
  'path-crossing': 0x00c2a8,
} as const;

/**
 * "Colour by: Support" — one colour per support class (src/analysis
 * SupportClass, by index): green is fine, yellow near the limit, orange past
 * the overhang limit, red in the air; cyan is a bridge within the material's
 * span, magenta one that is too long. Grey until the analysis has run.
 */
export const SUPPORT_CLASS_COLORS = [
  0x8a8f96, // None / not analysed
  0x3fbf6f, // Ok
  0xf2c230, // Near the limit
  0x35c4e0, // Bridge within limit
  0xff7a1a, // Steep overhang
  0xd63fd0, // Bridge too long
  0xff2d2d, // Unsupported
].map((hex) => new THREE.Color(hex));
/** Travel moves in the Support colour mode: faint, so problems stand out. */
export const SUPPORT_TRAVEL_COLOR = new THREE.Color(0x5a6470);

export function supportClassToColor(cls: number | undefined, out = new THREE.Color()): THREE.Color {
  return out.copy(SUPPORT_CLASS_COLORS[cls ?? 0] ?? SUPPORT_CLASS_COLORS[0]);
}

/** Measurement tool's per-axis breakdown: ΔX, ΔY, ΔZ segments. */
export const MEASURE_AXIS_COLORS = {
  x: 0xff5555,
  y: 0x55dd55,
  z: 0x5599ff,
} as const;

const SPEED_HUE_LOW = 240 / 360; // blue
const SPEED_HUE_HIGH = 0; // red

/** Maps a feedrate into a blue (slow) -> red (fast) gradient, given the file's min/max. */
export function speedToColor(feedrate: number, min: number, max: number, out = new THREE.Color()): THREE.Color {
  const t = max > min ? Math.min(1, Math.max(0, (feedrate - min) / (max - min))) : 0;
  const hue = SPEED_HUE_LOW + (SPEED_HUE_HIGH - SPEED_HUE_LOW) * t;
  return out.setHSL(hue, 0.9, 0.5);
}

/** Maps a layer index into a repeating rainbow sweep, so adjacent layers are visually distinct. */
export function layerToColor(layerIndex: number, totalLayers: number, out = new THREE.Color()): THREE.Color {
  const denom = Math.max(1, totalLayers);
  const hue = (layerIndex % denom) / denom;
  return out.setHSL(hue, 0.7, 0.55);
}

const HEIGHT_HUE_LOW = 260 / 360; // violet at the bed
const HEIGHT_HUE_HIGH = 50 / 360; // yellow at the top

/** Maps a Z height into a violet (bottom) -> yellow (top) gradient across the print's height. */
export function heightToColor(z: number, minZ: number, maxZ: number, out = new THREE.Color()): THREE.Color {
  const t = maxZ > minZ ? Math.min(1, Math.max(0, (z - minZ) / (maxZ - minZ))) : 0;
  const hue = HEIGHT_HUE_LOW + (HEIGHT_HUE_HIGH - HEIGHT_HUE_LOW) * t;
  return out.setHSL(hue, 0.75, 0.55);
}

/**
 * "Colour by: Extruder" — one colour per tool (T0, T1 …), repeating after
 * eight. Moves before the file selects a tool count as T0.
 */
export const TOOL_COLORS = [0xff8c1a, 0x3fa7ff, 0x5ad16b, 0xe15bd0, 0xf2d43c, 0x37d6c8, 0xff5a5a, 0xa98bff].map(
  (hex) => new THREE.Color(hex),
);

export function toolToColor(tool: number | undefined, out = new THREE.Color()): THREE.Color {
  const index = Math.max(0, tool ?? 0) % TOOL_COLORS.length;
  return out.copy(TOOL_COLORS[index]);
}

/**
 * "Colour by: Mix" — default colours of the two materials of a mixing
 * extruder (A, B). The user picks their own in Settings → Mixing; a mix is
 * drawn as the blend of the two.
 */
export const DEFAULT_MIX_COLORS = { a: '#f2efe6', b: '#c0442a' } as const;
/** Moves on a mixing file that push neither material (or files without mix data). */
export const MIX_NONE_COLOR = new THREE.Color(0x8a8f96);

/** Blends material A and B colours by the share of B (0 = all A, 1 = all B). */
export function mixToColor(shareB: number, a: THREE.Color, b: THREE.Color, out = new THREE.Color()): THREE.Color {
  if (Number.isNaN(shareB)) return out.copy(MIX_NONE_COLOR);
  return out.copy(a).lerp(b, Math.min(1, Math.max(0, shareB)));
}

/**
 * "Colour by: Mix deviation" — how far the predicted mix at the nozzle is from
 * the intended one: green on target, yellow at 10 points off, red from
 * `full` (share of B, default 20 points) on.
 */
const DEVIATION_STOPS = [new THREE.Color(0x3fbf6f), new THREE.Color(0xf2c230), new THREE.Color(0xff2d2d)];
export function mixDeviationToColor(deviation: number, full = 0.2, out = new THREE.Color()): THREE.Color {
  if (Number.isNaN(deviation)) return out.copy(MIX_NONE_COLOR);
  const t = Math.min(1, Math.max(0, deviation / full)) * 2;
  return t <= 1
    ? out.copy(DEVIATION_STOPS[0]).lerp(DEVIATION_STOPS[1], t)
    : out.copy(DEVIATION_STOPS[1]).lerp(DEVIATION_STOPS[2], t - 1);
}
/** CSS stops of the deviation scale, for the legend. */
export const MIX_DEVIATION_LEGEND = DEVIATION_STOPS.map((c) => `#${c.getHexString()}`);

// Canonical feature-type colours, keyed by substrings found in Cura/PrusaSlicer/Slic3r
// `;TYPE:` comments (which use different casing/wording for the same concepts).
const FEATURE_COLOR_RULES: Array<{ match: RegExp; color: THREE.Color }> = [
  { match: /wall-outer|outer wall|perimeter(?!.*inner)/i, color: new THREE.Color(0xffb000) },
  { match: /wall-inner|inner wall/i, color: new THREE.Color(0xffd699) },
  { match: /skin|top.?solid|solid infill|top surface/i, color: new THREE.Color(0xe0e000) },
  { match: /fill|infill/i, color: new THREE.Color(0xff5050) },
  { match: /support/i, color: new THREE.Color(0x8080ff) },
  { match: /skirt|brim/i, color: new THREE.Color(0x50e0e0) },
  { match: /bridge/i, color: new THREE.Color(0xff00ff) },
];
const FEATURE_FALLBACK_COLOR = new THREE.Color(0x999999);

/** Maps a slicer feature/type tag to a canonical colour; unknown/missing tags fall back to grey. */
export function featureToColor(feature: string | undefined, out = new THREE.Color()): THREE.Color {
  if (!feature) return out.copy(FEATURE_FALLBACK_COLOR);
  for (const rule of FEATURE_COLOR_RULES) {
    if (rule.match.test(feature)) return out.copy(rule.color);
  }
  return out.copy(FEATURE_FALLBACK_COLOR);
}
