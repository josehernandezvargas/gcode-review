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
      z: moves[startMove].z1,
      startMove,
      endMove,
    });
  }
  return layers;
}

/**
 * Fallback: groups moves by Z-height when no layer comments are present.
 *
 * A layer is the height material is laid at, so only extruding moves start
 * one. A Z-hop (travel up, across, back down) therefore stays inside its
 * layer instead of splitting it into three, and the travel up to the next
 * layer belongs to the layer it leads to. A file with no extrusion at all is
 * grouped by every Z change, as before.
 */
export function buildLayersFromZHeight(moves: Move[], tolerance = 0.01): Layer[] {
  if (moves.length === 0) return [];
  if (!moves.some((m) => m.extruding)) return groupByAnyZ(moves, tolerance);

  const layers: Layer[] = [];
  let currentZ = NaN;
  let startMove = 0;
  /** End (exclusive) of the last extruding move seen in the current layer. */
  let lastExtrusionEnd = 0;

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (!m.extruding) continue;
    const z = m.z1;
    if (Number.isNaN(currentZ)) {
      currentZ = z;
    } else if (Math.abs(z - currentZ) > tolerance) {
      layers.push({ index: layers.length, z: currentZ, startMove, endMove: lastExtrusionEnd });
      startMove = lastExtrusionEnd;
      currentZ = z;
    }
    lastExtrusionEnd = i + 1;
  }
  layers.push({ index: layers.length, z: currentZ, startMove, endMove: moves.length });
  return layers;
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
