import { describe, expect, it } from 'vitest';
import type { Layer, Move } from '../parser';
import { getMaterialProfile } from './materials';
import { packToolpath } from './pack';
import { visibleSpot } from './spots';
import { analyzeSupport } from './support';

/** A wall that leans out 0.35 mm per 0.2 mm layer from layer 3 on: one problem area over many layers. */
function leaningWall(layerCount: number) {
  const moves: Move[] = [];
  const layers: Layer[] = [];
  for (let k = 0; k < layerCount; k++) {
    const z = 0.2 * (k + 1);
    const y = Math.max(0, k - 2) * 0.35;
    const startMove = moves.length;
    for (let x = 0; x < 30; x += 10) {
      moves.push({ x0: x, y0: y, z0: z, x1: x + 10, y1: y, z1: z, extruding: true, feedrate: 1200, line: moves.length });
    }
    layers.push({ index: k, z, startMove, endMove: moves.length });
  }
  return { moves, layers, packed: packToolpath(moves, layers) };
}

const wall = leaningWall(10);
const report = analyzeSupport(wall.packed, { profile: getMaterialProfile('pla'), beadWidthMm: 0.4 });
const group = report.groups[0];
const issue = group.issues[0];

describe('issues within the shown layers', () => {
  it('merges the wall into one issue that knows where it is on each layer', () => {
    expect(report.groups).toHaveLength(1);
    expect(group.issues).toHaveLength(1);
    const layers = issue.spots!.map((s) => s.layerIndex);
    expect(layers).toEqual([3, 4, 5, 6, 7, 8, 9]);
    expect(issue.spots!.map((s) => s.moveIndex)).toEqual([...issue.spots!.map((s) => s.moveIndex)].sort((a, b) => a - b));
  });

  it('lists every affected move, for marking the lines', () => {
    expect(Array.from(group.moves)).toEqual(Array.from({ length: 21 }, (_, i) => 9 + i));
  });

  it('hides the issue until its first affected bead is laid', () => {
    expect(visibleSpot(issue, wall.layers[3].startMove, 0)).toBeNull();
    expect(visibleSpot(issue, wall.layers[3].endMove, 0)?.layerIndex).toBe(3);
  });

  it('follows the top layer shown, and stays within a single layer', () => {
    for (let k = 3; k < 10; k++) {
      expect(visibleSpot(issue, wall.layers[k].endMove, k)?.layerIndex).toBe(k);
    }
  });

  it('hides the issue when the shown layers start above it', () => {
    expect(visibleSpot({ ...issue, layerIndex: 0, moveIndex: 0, spots: issue.spots!.slice(0, 2) }, wall.moves.length, 7)).toBeNull();
  });
});
