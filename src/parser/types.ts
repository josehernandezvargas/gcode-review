export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A single straight-line segment of the toolpath (arcs are pre-subdivided into these). */
export interface Move {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  extruding: boolean;
  feedrate: number;
  /** Slicer feature/type tag from the nearest preceding `;TYPE:` comment (e.g. "WALL-OUTER", "FILL"), if any. */
  feature?: string;
  /**
   * Active extruder/tool from the last bare `T<n>` (or `M6 T<n>`) before this
   * move. Absent until the file selects a tool, so single-extruder files keep
   * no extra field.
   */
  tool?: number;
  /**
   * 0-based index of the source line that produced this move (same split as
   * ParseResult.lineCount: `text.split(/\r?\n/)`). An arc's subdivided
   * segments all share their G2/G3 line. Non-decreasing across `moves`.
   */
  line: number;
}

export interface Layer {
  index: number;
  z: number;
  /** Index into ParseResult.moves, inclusive. */
  startMove: number;
  /** Index into ParseResult.moves, exclusive. */
  endMove: number;
}

export interface Bounds {
  min: Vec3;
  max: Vec3;
}

export interface ParseMetadata {
  slicer?: string;
  printTimeSeconds?: number;
  filamentUsedMm?: number;
  filamentUsedGrams?: number;
  /** First nozzle/bed set-temperature seen (M104/M109/M140/M190) — actual commands, not comments. */
  nozzleTempC?: number;
  bedTempC?: number;
  layerHeightMm?: number;
  nozzleDiameterMm?: number;
  filamentType?: string;
  /** Target printer name/model as declared by the slicer (Cura's TARGET_MACHINE.NAME, PrusaSlicer's printer_model). */
  machineName?: string;
  /** File creation date/time, as declared by the slicer/script (raw string, not reformatted). */
  createdAt?: string;
  /** Deposited material as declared in a custom `;Material:` header (e.g. "Concrete", "Clay"). */
  material?: string;
  /** Machine build volume in mm, from a custom `;Build volume: X x Y x Z` header. */
  buildVolume?: Vec3;
  /** Where the machine's XY origin sits, from a custom `;Origin:` header. */
  originMode?: 'center' | 'corner';
  /**
   * Mixing-extruder header (Delta Export and similar): which E drive carries
   * which material, the exporter's own mix-delay compensation and its
   * material-per-mm figure. See docs/mixing.md.
   */
  mixing?: MixingHeader;
  /** All comment lines encountered, unparsed — kept for display/debugging fallback. */
  raw: string[];
}

/** What a mixing-extruder file declares about its materials, all optional. */
export interface MixingHeader {
  /** `;MODE: mixing (...)` — the text after MODE:. */
  mode?: string;
  /**
   * Materials by E drive, from `;E1(A): …  E2(B): …` — drive index (0-based
   * position in `E0:E1:E2`) and the label in brackets. Optional
   * `;Material A: <name>` lines add names.
   */
  materials: Array<{ label: string; channel?: number; name?: string; declaredTotal?: number }>;
  /** Drive that carries the total (E0 when it is the sum of the others), from `;E0: <total>`. */
  totalChannel?: number;
  /** `;MIX_DELAY: <n> E0 (~<m> mm look-ahead)` — compensation the exporter already applied, in E units. */
  delayCompensation?: number;
  /** The same compensation as path length, when the header gives it. */
  delayCompensationMm?: number;
  /** Material units per mm of path (`E/mm:`). */
  ePerMm?: number;
}

/**
 * Two-material mix along the toolpath, for files whose moves carry
 * per-drive E values (`E0:E1:E2`). Arrays are parallel to ParseResult.moves.
 */
export interface MixingData {
  /** Labels/names of the two materials, A first. */
  materials: [MixMaterial, MixMaterial];
  /** Drive index of A and B in the E word. */
  channels: [number, number];
  /** Share of B (0 = all A, 1 = all B) commanded by each move; NaN where nothing of either is extruded. */
  commanded: Float32Array;
  /** Material pushed by each move (A + B, in E units); 0 for travel. Arcs are split by segment length. */
  amount: Float32Array;
  /** Totals of A and B over the file, E units. */
  totalA: number;
  totalB: number;
  /** Material per mm of extruding path: declared (`E/mm:`) or else measured from the file. */
  ePerMm: number;
  ePerMmMeasured: boolean;
  /** Mix-delay compensation already applied by the exporter, E units (0 if none declared). */
  delayCompensation: number;
}

export interface MixMaterial {
  label: string;
  name?: string;
}

export interface ParseResult {
  moves: Move[];
  layers: Layer[];
  bounds: Bounds;
  metadata: ParseMetadata;
  lineCount: number;
  /**
   * Median Z step between consecutive layers, measured from the toolpath
   * itself. Distinct from metadata.layerHeightMm (which the file declares) —
   * this is derived geometry, used as a fallback for bead rendering defaults.
   */
  detectedLayerHeightMm?: number;
  /** Total XYZ path length of extruding moves, in mm. For 3DCP-style files whose E axis tracks path distance, this is the deposition length. */
  totalExtrusionDistanceMm: number;
  /**
   * Bounds of extruding moves only — the printed part, without travel.
   * Headless files start from an assumed (0,0,0) and park off to one side, so
   * `bounds` can be noticeably larger than anything actually deposited.
   * Undefined when the file deposits nothing.
   */
  extrusionBounds?: Bounds;
  /** Present when moves carry per-drive E values for a two-material mixing extruder. */
  mixing?: MixingData;
}
