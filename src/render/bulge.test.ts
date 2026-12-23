import { describe, expect, it } from 'vitest';
import type { Move } from '../parser';
import { RING_COUNT, bulgeProfile, partialProfile, ringPositions } from './bulge';
// Width multipliers from Rhino_PyWorkshop's beadlib.windowed_turn, evaluated at the ring positions.
import reference from './fixtures/beadlib_bulge.json';

type Point = [number, number];

function pathMoves(points: Point[], closed = false): Move[] {
  const all = closed ? [...points, points[0]] : points;
  return all.slice(1).map((p, i) => ({
    x0: all[i][0], y0: all[i][1], z0: 1, x1: p[0], y1: p[1], z1: 1, extruding: true, feedrate: 600, line: i,
  }));
}
const indices = (n: number, from = 0) => Array.from({ length: n }, (_, i) => i + from);

describe('bulgeProfile', () => {
  for (const [name, c] of Object.entries(reference)) {
    it(`matches beadlib: ${name}`, () => {
      const moves = pathMoves(c.points as Point[], c.closed);
      const profile = bulgeProfile(moves, indices(moves.length), c.width, c.bulge);
      c.rings.flat().forEach((expected, i) => expect(profile[i]).toBeCloseTo(expected, 4));
    });
  }

  it('widens a 90° corner by half the 180° amount and leaves the rest of the move alone', () => {
    const profile = bulgeProfile(pathMoves([[0, 0], [100, 0], [100, 100]]), [0, 1], 10, 0.25);
    expect(Array.from(profile.slice(0, RING_COUNT))).toEqual([1, 1, 1, 1, 1.125, 1.125]);
  });

  it('does not bulge across a travel, even back to the same point', () => {
    const moves = pathMoves([[0, 0], [100, 0], [100, 100]]);
    expect(Array.from(bulgeProfile(moves, [0, 5], 10, 0.25)).every((v) => v === 1)).toBe(true);
  });

  it('is off at zero', () => {
    const moves = pathMoves([[0, 0], [100, 0], [100, 100]]);
    expect(Array.from(bulgeProfile(moves, [0, 1], 10, 0)).every((v) => v === 1)).toBe(true);
  });
});

describe('partialProfile', () => {
  it('follows the full move as it is laid', () => {
    const profile = new Float32Array([1.2, 1.2, 1, 1, 1.1, 1.1]);
    expect(partialProfile(profile, 0, 100, 1, 10).map((v) => Number(v.toFixed(4)))).toEqual([1.2, 1.2, 1, 1, 1.1, 1.1]);
    // Half laid: the start corner is there, the end one isn't yet.
    expect(partialProfile(profile, 0, 100, 0.5, 10).map((v) => Number(v.toFixed(4)))).toEqual([1.2, 1.2, 1, 1, 1, 1]);
  });

  it('keeps the rings in order on a move shorter than the bead is wide', () => {
    const rings = ringPositions(3, 10);
    expect([...rings].sort((a, b) => a - b)).toEqual(rings);
  });
});
