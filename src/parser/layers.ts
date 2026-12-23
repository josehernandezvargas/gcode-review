import type { Layer, Move } from './types';

/** Builds layers from explicit slicer layer-change comment positions (preferred). */
export function buildLayersFromComments(breakPoints: number[], moves: Move[]): Layer[] {
  const points = Array.from(new Set([0, ...breakPoints.filter((p) => p > 0)])).sort(
    (a, b) => a - b,
  );

  const layers: Layer[] = [];
  for (let i = 0; i < points.length; i++) {
    const startMove = points[i];
    const endMove = i + 1 < points.length ? points[i + 1] : moves.length;
    if (startMove >= endMove) continue;
    layers.push({
      index: layers.length,
      z: printHeight(moves, startMove, endMove),
      startMove,
      endMove,
    });
  }
  return layers;
}

/** The height a layer is printed at: its first bead, not the Z-hop or approach that often opens it. */
function printHeight(moves: Move[], startMove: number, endMove: number): number {
  for (let i = startMove; i < endMove; i++) if (moves[i].extruding && !isStationary(moves[i])) return moves[i].z1;
  return moves[startMove].z1;
}

function isStationary(m: Move): boolean {
  return m.x0 === m.x1 && m.y0 === m.y1 && m.z0 === m.z1;
}

/**
 * Fallback: groups moves by Z-height when no layer comments are present.
 *
 * A layer is the height material is laid at, so only extruding moves start
 * one. A Z-hop (travel up, across, back down) therefore stays inside its
 * layer instead of splitting it into three, and the travel up to the next
 * layer belongs to the layer it leads to. A file with no extrusion at all is
 * grouped by every Z change, as before.
 *
 * Beads that climb while they travel (spiral vase, non-planar paths) have no
 * layer height to group by: every segment is at a new Z. A run of them counts
 * one layer per full turn of the path instead, which is what a layer of a
 * spiral is: the coil that the next coil sits on. A single ramp up to a new
 * flat layer belongs to that layer.
 */
export function buildLayersFromZHeight(moves: Move[], tolerance = 0.01): Layer[] {
  if (moves.length === 0) return [];
  if (!moves.some((m) => m.extruding)) return groupByAnyZ(moves, tolerance);

  const layers: Layer[] = [];
  let currentZ = NaN;
  let startMove = 0;
  /** End (exclusive) of the last extruding move seen in the current layer. */
  let lastExtrusionEnd = 0;
  /** Where the current run of climbing beads began, or -1; its last bead, and the turning since the last cut. */
  let climbStart = -1;
  let previousClimb = -1;
  let turned = 0;

  function cut(at: number, z: number): void {
    if (at > startMove) layers.push({ index: layers.length, z: currentZ, startMove, endMove: at });
    startMove = at;
    currentZ = z;
  }

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (!m.extruding || isStationary(m)) continue;
    const z = m.z1;

    const climbing = Math.abs(m.z1 - m.z0) > 1e-9 && (m.x0 !== m.x1 || m.y0 !== m.y1);
    if (climbing) {
      const continuous = lastExtrusionEnd === i && climbStart >= 0;
      if (!continuous) {
        // A climb that starts at another height after a travel is a new layer.
        const jumped = lastExtrusionEnd !== i && !Number.isNaN(currentZ) && Math.abs(m.z0 - lastZ(moves, lastExtrusionEnd)) > tolerance;
        if (Number.isNaN(currentZ)) currentZ = m.z0;
        else if (jumped) cut(lastExtrusionEnd, m.z0);
        climbStart = i;
        turned = 0;
      } else {
        turned += signedTurn(moves[previousClimb], m);
        if (Math.abs(turned) >= FULL_TURN) {
          // A loop that comes back to its own height (wavy, or rounding noise) is still the same layer.
          if (Math.abs(m.z0 - currentZ) > tolerance) cut(i, m.z0);
          climbStart = i;
          turned = 0;
        }
      }
      previousClimb = i;
      lastExtrusionEnd = i + 1;
      continue;
    }
    if (climbStart >= 0) {
      const from = climbStart;
      climbStart = -1;
      if (Math.abs(z - currentZ) > tolerance) {
        cut(from, z);
        lastExtrusionEnd = i + 1;
        continue;
      }
    }

    if (Number.isNaN(currentZ)) {
      currentZ = z;
    } else if (Math.abs(z - currentZ) > tolerance) {
      cut(lastExtrusionEnd, z);
    }
    lastExtrusionEnd = i + 1;
  }
  layers.push({ index: layers.length, z: currentZ, startMove, endMove: moves.length });
  return layers;
}

/** A full turn, less a little for coordinates rounded in the file. */
const FULL_TURN = 2 * Math.PI - 0.02;

function lastZ(moves: Move[], end: number): number {
  return end > 0 ? moves[end - 1].z1 : NaN;
}

/** Signed XY turning angle from one bead's direction to the next, radians. */
function signedTurn(a: Move, b: Move): number {
  const ax = a.x1 - a.x0;
  const ay = a.y1 - a.y0;
  const bx = b.x1 - b.x0;
  const by = b.y1 - b.y0;
  return Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
}

function groupByAnyZ(moves: Move[], tolerance: number): Layer[] {
  const layers: Layer[] = [];
  let currentZ = moves[0].z1;
  let startMove = 0;

  for (let i = 1; i < moves.length; i++) {
    const z = moves[i].z1;
    if (Math.abs(z - currentZ) > tolerance) {
      layers.push({ index: layers.length, z: currentZ, startMove, endMove: i });
      startMove = i;
      currentZ = z;
    }
  }
  layers.push({ index: layers.length, z: currentZ, startMove, endMove: moves.length });
  return layers;
}
