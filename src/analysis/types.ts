import type { Vec3 } from '../parser';
import type { MaterialProfile } from './materials';

export type IssueKind =
  | 'out-of-volume'
  | 'below-plate'
  | 'travel-collision'
  | 'steep-overhang'
  | 'long-bridge'
  | 'unsupported'
  | 'nozzle-collision'
  | 'path-crossing';

export interface Issue {
  kind: IssueKind;
  /** Index into ParseResult.moves. */
  moveIndex: number;
  layerIndex: number;
  /** Where the problem is, in G-code mm space. */
  point: Vec3;
  message: string;
  /**
   * For a problem area spanning several layers: where it is on each of them,
   * in move order. Lets the marker follow the slice being looked at instead
   * of sitting at the worst point only. Absent when there is just `point`.
   */
  spots?: IssueSpot[];
}

export interface IssueSpot {
  moveIndex: number;
  layerIndex: number;
  point: Vec3;
}

export interface IssueGroup {
  kind: IssueKind;
  label: string;
  /** Total issues found of this kind — may exceed `issues.length`. */
  count: number;
  /** Bounded sample, in file order, for display and scene markers. */
  issues: Issue[];
  /** Every move with this problem (not bounded like `issues`), ascending: marks the G-code lines. */
  moves: Uint32Array;
}

export interface AnalysisSummary {
  moveCount: number;
  layerCount: number;
  extrusionDistanceMm: number;
  travelDistanceMm: number;
  /** Bounding box of extrusion moves only — travel/priming lines excluded. */
  printBounds: { min: Vec3; max: Vec3 } | null;
}

export interface AnalysisReport {
  summary: AnalysisSummary;
  groups: IssueGroup[];
  totalIssues: number;
  /** True when a scan hit its work budget and stopped early; counts are then lower bounds. */
  truncated: boolean;
  durationMs: number;
  /** Name of the build volume the check ran against, when one was supplied. */
  volumeName?: string;
}

/** Axis-aligned build volume in G-code mm space. */
export interface BuildVolume {
  name: string;
  min: Vec3;
  max: Vec3;
}

export interface AnalysisOptions {
  volume?: BuildVolume;
  /**
   * Intersections nearer than this to a travel's own endpoints are ignored:
   * a travel always starts where the last bead ended, which touches without
   * colliding.
   */
  endpointToleranceMm?: number;
  /** Max issues kept per group (all are still counted). */
  maxIssuesPerGroup?: number;
}

// ---- Support analysis (overhangs, bridges, unsupported runs) ----------------

/**
 * Per-move result of the support analysis, worst first by number: a move
 * gets the most severe class of any point along it.
 */
export const SupportClass = {
  /** Travel, or not analysed. */
  None: 0,
  /** Sits on the plate or on the bead below within the overhang limit. */
  Ok: 1,
  /** Overhang within the last 20% of the limit, or a short excursion past it. */
  NearLimit: 2,
  /** Crosses a gap anchored at both ends, within the material's bridge length. */
  Bridge: 3,
  /** Partly on the bead below, but stepping out further than the overhang limit allows. */
  Steep: 4,
  /** A bridge longer than the material can span. */
  LongBridge: 5,
  /** Hanging in the air with no anchor at one or both ends, longer than the material allows. */
  Unsupported: 6,
} as const;
export type SupportClass = (typeof SupportClass)[keyof typeof SupportClass];

export interface SupportOptions {
  profile: MaterialProfile;
  /** Bead width the beads are assumed to have (the Bead width slider). */
  beadWidthMm: number;
  maxIssuesPerGroup?: number;
}

export interface SupportStats {
  extrudedMm: number;
  okMm: number;
  nearLimitMm: number;
  steepMm: number;
  bridgeMm: number;
  longBridgeMm: number;
  unsupportedMm: number;
  /** Bridges within the limit (anchored both ends). */
  bridgeCount: number;
  longestBridgeMm: number;
  /** Steepest overhang measured on a bead that still touches the one below, degrees from vertical. */
  maxOverhangDeg: number;
  /** Median rise between consecutive printed layers, measured from the toolpath. */
  medianLayerHeightMm: number | null;
}

export interface SupportReport {
  profile: MaterialProfile;
  beadWidthMm: number;
  /** One SupportClass per move, indexed like ParseResult.moves. */
  classes: Uint8Array;
  groups: IssueGroup[];
  stats: SupportStats;
  /** Bead width / layer height outside what the material is normally printed at. */
  warnings: string[];
  /** True when sampling was coarsened to stay within the work budget. */
  coarsened: boolean;
  durationMs: number;
}

// ---- Collision analysis (on demand) ---------------------------------------

export interface CollisionOptions {
  beadWidthMm: number;
  /** Radius around the nozzle tip that must stay clear of taller printed material. */
  nozzleClearanceMm: number;
  endpointToleranceMm?: number;
  maxIssuesPerGroup?: number;
}

export interface CollisionReport {
  groups: IssueGroup[];
  totalIssues: number;
  truncated: boolean;
  durationMs: number;
  nozzleClearanceMm: number;
}
