import type { Move } from '../parser';

/**
 * "Bulge" bead corners: the bead gets wider where the path turns, because the
 * nozzle slows down there while the material keeps flowing.
 *
 * This is the `bulge` corner type of the Rhino_PyWorkshop library
 * (libs/beadlib.py), re-implemented so the viewer shows the same bead the
 * Rhino side draws, without depending on that repository:
 *
 *   width(s) = w · (1 + cornerBulge · turn(s) / π)
 *
 * where turn(s) is the turning of the path (radians, XY only) summed over a
 * window of one bead width of arc length centred on s, and capped at π. Using
 * a window makes a sharp corner and a tight arc of the same total turn equally
 * wide, however finely the arc is sampled. Ends are always round.
 *
 * beadlib samples the path every quarter bead width and tapers linearly in
 * between. Here each move is one tube with six rings, placed so that a long
 * move reproduces that shape: full bulge up to half a bead width from the
 * corner, back to the nominal width a quarter bead width further on.
 *
 * Pure: no DOM, no Three.js. Tests compare against values from beadlib.
 */

/** beadlib's default `corner_bulge`: 25% wider at a 180° turn. */
export const DEFAULT_CORNER_BULGE = 0.25;

/** Rings along a tube, ends included. */
export const RING_COUNT = 6;

/** A path is closed when its ends meet within this, mm (coordinates in a file are rounded). */
const CLOSED_TOLERANCE_MM = 0.01;
/** Largest gap between one move's end and the next one's start that still counts as one path, mm. */
const JOIN_TOLERANCE_MM = 1e-3;
const MIN_SEGMENT_MM = 1e-3;

/** Distance from the start of a move of `length` to each of its rings. Mirrored in the tube shader (tubes.ts). */
export function ringPositions(length: number, beadWidth: number, out: number[] = []): number[] {
  const inner = Math.min(beadWidth / 2, length / 4);
  const outer = Math.min(beadWidth * 0.75, length / 2);
  out[0] = 0;
  out[1] = inner;
  out[2] = outer;
  out[3] = length - outer;
  out[4] = length - inner;
  out[5] = length;
  return out;
}

/**
 * Width multiplier at every ring of every move (`moves.length * RING_COUNT`
 * values). `moveIndex` is each move's index in the whole file: a gap in it
 * means a travel in between, which ends the path. O(moves).
 */
export function bulgeProfile(
  moves: readonly Move[],
  moveIndex: ArrayLike<number>,
  beadWidth: number,
  cornerBulge: number,
): Float32Array {
  const out = new Float32Array(moves.length * RING_COUNT).fill(1);
  if (!(cornerBulge > 0) || !(beadWidth > 0)) return out;

  // One path at a time: indices of its moves that go anywhere in XY.
  let path: number[] = [];
  let previous = -1;
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (previous >= 0) {
      const p = moves[previous];
      const joined =
        moveIndex[i] === moveIndex[previous] + 1 && Math.hypot(m.x0 - p.x1, m.y0 - p.y1) <= JOIN_TOLERANCE_MM;
      if (!joined) {
        profilePath(moves, path, beadWidth, cornerBulge, out);
        path = [];
      }
    }
    if (Math.hypot(m.x1 - m.x0, m.y1 - m.y0) > MIN_SEGMENT_MM) path.push(i);
    previous = i;
  }
  profilePath(moves, path, beadWidth, cornerBulge, out);
  return out;
}

function profilePath(
  moves: readonly Move[],
  path: readonly number[],
  beadWidth: number,
  cornerBulge: number,
  out: Float32Array,
): void {
  const n = path.length;
  if (n < 2) return;
  const first = moves[path[0]];
  const last = moves[path[n - 1]];
  const closed = n > 2 && Math.hypot(last.x1 - first.x0, last.y1 - first.y0) <= CLOSED_TOLERANCE_MM;

  // Arc length at the start of each move, and the turning on entering it.
  const at = new Float64Array(n + 1);
  const turn = new Float64Array(n + 1);
  for (let k = 0; k < n; k++) {
    const m = moves[path[k]];
    at[k + 1] = at[k] + Math.hypot(m.x1 - m.x0, m.y1 - m.y0);
    if (k > 0) turn[k] = turnAngle(moves[path[k - 1]], m);
  }
  if (closed) turn[0] = turnAngle(last, first);
  // total[k]: turning at the first k corners. The closing corner is corner 0, so it is counted once.
  const total = new Float64Array(n + 1);
  for (let k = 0; k < n; k++) total[k + 1] = total[k] + turn[k];

  const length = at[n];
  const half = beadWidth / 2 + 1e-9;
  const widen = cornerBulge / Math.PI;
  const rings: number[] = [];

  // Corners are at at[0..n-1]. Both window ends only move forward along the path.
  let lo = 0;
  let hi = 0;
  for (let k = 0; k < n; k++) {
    ringPositions(at[k + 1] - at[k], beadWidth, rings);
    for (let r = 0; r < RING_COUNT; r++) {
      const s = at[k] + rings[r];
      while (lo < n && at[lo] < s - half) lo++;
      while (hi < n && at[hi] <= s + half) hi++;
      let sum: number;
      if (closed && length <= 2 * half) {
        sum = total[n];
      } else {
        sum = total[hi] - total[lo];
        if (closed) {
          // The window reaches over the seam: add the corners on its other side.
          if (s - half < 0) sum += total[n] - total[lowerBound(at, n, length + s - half)];
          if (s + half >= length) sum += total[upperBound(at, n, s + half - length)];
        }
      }
      out[path[k] * RING_COUNT + r] = 1 + widen * Math.min(sum, Math.PI);
    }
  }
}

/** First corner at or after `s`. */
function lowerBound(at: Float64Array, n: number, s: number): number {
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (at[mid] < s) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** First corner after `s`. */
function upperBound(at: Float64Array, n: number, s: number): number {
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (at[mid] <= s) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Turning from one move to the next in XY: 0 straight on, π a reversal. */
function turnAngle(a: Move, b: Move): number {
  const ux = a.x1 - a.x0;
  const uy = a.y1 - a.y0;
  const vx = b.x1 - b.x0;
  const vy = b.y1 - b.y0;
  return Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
}

/**
 * Ring multipliers for the first `fraction` of a move (the bead being laid
 * during playback), read off the whole move's profile at `offset`.
 */
export function partialProfile(
  profile: Float32Array,
  offset: number,
  length: number,
  fraction: number,
  beadWidth: number,
): number[] {
  const rings = ringPositions(length, beadWidth);
  return ringPositions(length * fraction, beadWidth).map((s) => {
    let r = 1;
    while (r < RING_COUNT - 1 && rings[r] < s) r++;
    const span = rings[r] - rings[r - 1];
    const t = span > 0 ? Math.min(1, Math.max(0, (s - rings[r - 1]) / span)) : 1;
    return profile[offset + r - 1] + (profile[offset + r] - profile[offset + r - 1]) * t;
  });
}
