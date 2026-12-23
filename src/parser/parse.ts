import { tokenizeLine } from './tokenizer';
import { createInitialState, type ParserState } from './state';
import { arcCenterOffset, subdivideArc } from './arcs';
import { buildLayersFromComments, buildLayersFromZHeight } from './layers';
import { collectMetadata, isLayerChangeComment, parseFeatureTypeComment } from './metadata';
import { buildMixing } from './mixing';
import type { Bounds, Layer, Move, ParseResult, Vec3 } from './types';

/**
 * Per-move drive amounts for mixing-extruder files (`E0:E1:E2`), parallel to
 * `moves`; null where the move has none. Kept out of Move so ordinary files
 * pay nothing for it — buildMixing() turns it into typed arrays.
 */
type DriveAmounts = Array<number[] | null>;

/**
 * Parses raw G-code text into a flat list of line-segment moves plus layer
 * and bounds metadata. Pure function — no DOM, no Three.js, safe to call
 * from a Web Worker or a unit test.
 */
export function parseGCode(text: string): ParseResult {
  const lines = text.split(/\r?\n/);
  const state = createInitialState();
  const moves: Move[] = [];
  const commentBreaks: number[] = [];
  const commentLines: string[] = [];
  let currentFeature: string | undefined;
  const drives: DriveAmounts = [];

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const tok = tokenizeLine(lines[lineIndex]);

    if (tok.comment) {
      commentLines.push(tok.comment);
      if (isLayerChangeComment(tok.comment)) {
        commentBreaks.push(moves.length);
      }
      const featureType = parseFeatureTypeComment(tok.comment);
      if (featureType) currentFeature = featureType;
    }

    // `T1` on its own line (or `M6 T1`) changes tool. A T word on M104/M109
    // etc. only names which hotend the temperature is for, so it is ignored.
    if (tok.params.T !== undefined && (tok.command === null || tok.command === 'M6')) {
      state.tool = Math.trunc(tok.params.T);
    }

    if (!tok.command) continue;
    const movesBefore = moves.length;
    const driveAmounts = applyCommand(tok.command, tok.params, tok.multi?.E, state, moves, currentFeature, lineIndex);
    distributeDriveAmounts(drives, moves, movesBefore, driveAmounts);
  }

  const layers =
    commentBreaks.length > 0
      ? buildLayersFromComments(commentBreaks, moves)
      : buildLayersFromZHeight(moves);

  const metadata = collectMetadata(commentLines);
  if (state.nozzleTempC !== undefined) metadata.nozzleTempC = state.nozzleTempC;
  if (state.bedTempC !== undefined) metadata.bedTempC = state.bedTempC;

  const mixing = buildMixing(moves, drives, metadata);

  return {
    ...(mixing ? { mixing } : {}),
    moves,
    layers,
    bounds: computeBounds(moves),
    metadata,
    lineCount: lines.length,
    detectedLayerHeightMm: detectLayerHeight(layers),
    totalExtrusionDistanceMm: computeExtrusionDistance(moves),
    extrusionBounds: computeExtrusionBounds(moves),
  };
}

/**
 * Median Z step between consecutive layers — measured from the file's own
 * geometry, never invented. Undefined with fewer than two layers. Large-scale
 * (3DCP) files routinely omit declared layer height, so this is what keeps
 * their beads rendered at a sensible size.
 */
function detectLayerHeight(layers: Layer[]): number | undefined {
  const steps: number[] = [];
  for (let i = 1; i < layers.length; i++) {
    const step = layers[i].z - layers[i - 1].z;
    if (step > 1e-6) steps.push(step);
  }
  if (steps.length === 0) return undefined;
  steps.sort((a, b) => a - b);
  return steps[Math.floor(steps.length / 2)];
}

/** Total XYZ path length of extruding moves — the deposition length for path-distance E files. */
function computeExtrusionDistance(moves: Move[]): number {
  let total = 0;
  for (const m of moves) {
    if (!m.extruding) continue;
    total += Math.hypot(m.x1 - m.x0, m.y1 - m.y0, m.z1 - m.z0);
  }
  return total;
}

/**
 * Records the drive amounts of the line that produced moves[from…] — split
 * across an arc's segments by length — and pads `drives` to stay parallel.
 */
function distributeDriveAmounts(drives: DriveAmounts, moves: Move[], from: number, amounts: number[] | null): void {
  const count = moves.length - from;
  if (count <= 0) return;
  while (drives.length < from) drives.push(null);
  if (!amounts) {
    for (let i = 0; i < count; i++) drives.push(null);
    return;
  }
  if (count === 1) {
    drives.push(amounts);
    return;
  }
  let total = 0;
  for (let i = from; i < moves.length; i++) total += segmentLength(moves[i]);
  for (let i = from; i < moves.length; i++) {
    const share = total > 0 ? segmentLength(moves[i]) / total : 1 / count;
    drives.push(amounts.map((a) => a * share));
  }
}

function segmentLength(m: Move): number {
  return Math.hypot(m.x1 - m.x0, m.y1 - m.y0, m.z1 - m.z0);
}

/**
 * Per-drive amounts this move pushes, from an `E0:E1:E2` word: relative
 * values as they are (M83), absolute ones (M82) against each drive's last
 * position. Updates the tracked drive positions.
 */
function resolveDriveAmounts(values: number[] | undefined, state: ParserState): number[] | null {
  if (!values) return null;
  const scale = state.unitsScale;
  const previous = state.drives ?? [];
  const amounts = values.map((v, i) => (state.absoluteExtrusion ? v * scale - (previous[i] ?? 0) : v * scale));
  state.drives = values.map((v, i) => (state.absoluteExtrusion ? v * scale : (previous[i] ?? 0) + v * scale));
  return amounts;
}

/** Applies one command; returns per-drive amounts when the move carried an `E0:E1:E2` word. */
function applyCommand(
  command: string,
  params: Record<string, number>,
  driveValues: number[] | undefined,
  state: ParserState,
  moves: Move[],
  feature: string | undefined,
  line: number,
): number[] | null {
  switch (command) {
    case 'G20':
      state.unitsScale = 25.4;
      return null;
    case 'G21':
      state.unitsScale = 1;
      return null;
    case 'G90':
      state.absolutePosition = true;
      return null;
    case 'G91':
      state.absolutePosition = false;
      return null;
    case 'M82':
      state.absoluteExtrusion = true;
      return null;
    case 'M83':
      state.absoluteExtrusion = false;
      return null;
    case 'M104':
    case 'M109':
      if (params.S !== undefined && state.nozzleTempC === undefined) state.nozzleTempC = params.S;
      return null;
    case 'M140':
    case 'M190':
      if (params.S !== undefined && state.bedTempC === undefined) state.bedTempC = params.S;
      return null;
    case 'G92':
      // Sets current position without moving — used to reset E, mainly.
      // A bare G92 sets every axis to zero (Marlin, RepRap).
      if (params.X === undefined && params.Y === undefined && params.Z === undefined && params.E === undefined) {
        state.x = state.y = state.z = state.e = 0;
        if (state.drives) state.drives = state.drives.map(() => 0);
        return null;
      }
      if (params.X !== undefined) state.x = params.X * state.unitsScale;
      if (params.Y !== undefined) state.y = params.Y * state.unitsScale;
      if (params.Z !== undefined) state.z = params.Z * state.unitsScale;
      if (params.E !== undefined) {
        state.e = params.E * state.unitsScale;
        if (state.drives) state.drives = state.drives.map(() => state.e);
      }
      return null;
    case 'G0':
    case 'G1':
    case 'G2':
    case 'G3': {
      const amounts = resolveDriveAmounts(driveValues, state);
      // On a mixing extruder the move extrudes when any drive advances, not
      // only the first one.
      const extrudes = amounts ? amounts.some((a) => a > 1e-9) : undefined;
      if (command === 'G0' || command === 'G1') applyLinearMove(params, state, moves, feature, line, extrudes);
      else applyArcMove(command === 'G2', params, state, moves, feature, line, extrudes);
      return amounts;
    }
    default:
      return null;
  }
}

/** Where a G0–G3 lands, honouring G90/G91, M82/M83 and G20/G21. Shared with the line inspector (explain.ts). */
export function resolveTarget(
  params: Record<string, number>,
  state: ParserState,
): { x: number; y: number; z: number; e: number } {
  const scale = state.unitsScale;
  const x =
    params.X !== undefined
      ? state.absolutePosition
        ? params.X * scale
        : state.x + params.X * scale
      : state.x;
  const y =
    params.Y !== undefined
      ? state.absolutePosition
        ? params.Y * scale
        : state.y + params.Y * scale
      : state.y;
  const z =
    params.Z !== undefined
      ? state.absolutePosition
        ? params.Z * scale
        : state.z + params.Z * scale
      : state.z;
  const e =
    params.E !== undefined
      ? state.absoluteExtrusion
        ? params.E * scale
        : state.e + params.E * scale
      : state.e;
  return { x, y, z, e };
}

function applyLinearMove(
  params: Record<string, number>,
  state: ParserState,
  moves: Move[],
  feature: string | undefined,
  line: number,
  extrudes?: boolean,
): void {
  const { x, y, z, e } = resolveTarget(params, state);
  const feedrate = params.F !== undefined ? params.F * state.unitsScale : state.feedrate;
  const extruding = extrudes ?? e > state.e + 1e-9;

  if (x !== state.x || y !== state.y || z !== state.z || extruding) {
    moves.push({
      x0: state.x,
      y0: state.y,
      z0: state.z,
      x1: x,
      y1: y,
      z1: z,
      extruding,
      feedrate,
      feature,
      ...(state.tool !== undefined ? { tool: state.tool } : {}),
      line,
    });
  }

  state.x = x;
  state.y = y;
  state.z = z;
  state.e = e;
  state.feedrate = feedrate;
}

function applyArcMove(
  clockwise: boolean,
  params: Record<string, number>,
  state: ParserState,
  moves: Move[],
  feature: string | undefined,
  line: number,
  extrudes?: boolean,
): void {
  const scale = state.unitsScale;
  const { x, y, z, e } = resolveTarget(params, state);
  const scaled = (v: number | undefined) => (v === undefined ? undefined : v * scale);
  const { i, j } = arcCenterOffset(state, { x, y }, { i: scaled(params.I), j: scaled(params.J), r: scaled(params.R) }, clockwise);
  const feedrate = params.F !== undefined ? params.F * state.unitsScale : state.feedrate;
  const extruding = extrudes ?? e > state.e + 1e-9;

  const points = subdivideArc({
    start: { x: state.x, y: state.y, z: state.z },
    end: { x, y, z },
    i,
    j,
    clockwise,
  });

  let prev: Vec3 = { x: state.x, y: state.y, z: state.z };
  for (const point of points) {
    moves.push({
      x0: prev.x,
      y0: prev.y,
      z0: prev.z,
      x1: point.x,
      y1: point.y,
      z1: point.z,
      extruding,
      feedrate,
      feature,
      ...(state.tool !== undefined ? { tool: state.tool } : {}),
      line,
    });
    prev = point;
  }

  state.x = x;
  state.y = y;
  state.z = z;
  state.e = e;
  state.feedrate = feedrate;
}

function computeBounds(moves: Move[]): Bounds {
  if (moves.length === 0) {
    return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  }

  const min: Vec3 = { x: Infinity, y: Infinity, z: Infinity };
  const max: Vec3 = { x: -Infinity, y: -Infinity, z: -Infinity };

  for (const m of moves) {
    min.x = Math.min(min.x, m.x0, m.x1);
    min.y = Math.min(min.y, m.y0, m.y1);
    min.z = Math.min(min.z, m.z0, m.z1);
    max.x = Math.max(max.x, m.x0, m.x1);
    max.y = Math.max(max.y, m.y0, m.y1);
    max.z = Math.max(max.z, m.z0, m.z1);
  }

  return { min, max };
}

/**
 * Bounds of the deposited material alone. A headless file has no `G28`/`G92`
 * to establish a start position, so its first move is drawn from an assumed
 * (0,0,0) that the machine was never actually at — travel also parks outside
 * the part. Neither belongs in "how big is this print".
 */
function computeExtrusionBounds(moves: Move[]): Bounds | undefined {
  const min: Vec3 = { x: Infinity, y: Infinity, z: Infinity };
  const max: Vec3 = { x: -Infinity, y: -Infinity, z: -Infinity };
  let sawExtrusion = false;

  for (const m of moves) {
    // A prime or un-retract at a standstill (often at the park position) is not part of the print.
    if (!m.extruding || (m.x0 === m.x1 && m.y0 === m.y1 && m.z0 === m.z1)) continue;
    sawExtrusion = true;
    min.x = Math.min(min.x, m.x0, m.x1);
    min.y = Math.min(min.y, m.y0, m.y1);
    min.z = Math.min(min.z, m.z0, m.z1);
    max.x = Math.max(max.x, m.x0, m.x1);
    max.y = Math.max(max.y, m.y0, m.y1);
    max.z = Math.max(max.z, m.z0, m.z1);
  }

  return sawExtrusion ? { min, max } : undefined;
}
