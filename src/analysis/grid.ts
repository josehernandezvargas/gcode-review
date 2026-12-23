import type { Issue, IssueGroup, IssueKind, IssueSpot } from './types';

/**
 * Shared helpers for the XY grid indexes the checks build: cell keys, a
 * grid walk along a segment, segment intersection and a bounded issue list.
 */

/** Guards the DDA walk against absurd coordinates in a malformed file. */
const MAX_CELLS_PER_WALK = 4096;

/** Cell key packing: exact in a double for cell coordinates within +/-2^20. */
const CELL_OFFSET = 1 << 20;
const CELL_STRIDE = 1 << 21;

export function cellKey(cx: number, cy: number): number {
  return (cx + CELL_OFFSET) * CELL_STRIDE + (cy + CELL_OFFSET);
}

/**
 * Visits every grid cell a 2D segment passes through (Amanatides–Woo). The
 * visitor returns false to stop the walk early.
 */
export function walkCells(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  cell: number,
  visit: (cx: number, cy: number) => boolean,
): void {
  let cx = Math.floor(x0 / cell);
  let cy = Math.floor(y0 / cell);
  const endX = Math.floor(x1 / cell);
  const endY = Math.floor(y1 / cell);

  const dx = x1 - x0;
  const dy = y1 - y0;
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const tDeltaX = stepX !== 0 ? cell / Math.abs(dx) : Infinity;
  const tDeltaY = stepY !== 0 ? cell / Math.abs(dy) : Infinity;
  let tMaxX = stepX > 0 ? ((cx + 1) * cell - x0) / dx : stepX < 0 ? (cx * cell - x0) / dx : Infinity;
  let tMaxY = stepY > 0 ? ((cy + 1) * cell - y0) / dy : stepY < 0 ? (cy * cell - y0) / dy : Infinity;

  for (let i = 0; i < MAX_CELLS_PER_WALK; i++) {
    if (!visit(cx, cy)) return;
    if (cx === endX && cy === endY) return;
    if (tMaxX < tMaxY) {
      cx += stepX;
      tMaxX += tDeltaX;
    } else {
      cy += stepY;
      tMaxY += tDeltaY;
    }
    if (tMaxX > 1 && tMaxY > 1 && (cx !== endX || cy !== endY)) {
      // Past the far end without landing on the end cell: floating-point
      // drift, not a real cell. Visit the end cell and stop.
      visit(endX, endY);
      return;
    }
  }
}

export interface Crossing {
  x: number;
  y: number;
}

/** Proper (non-parallel) segment intersection in XY, or null. */
export function intersectSegments(
  ax0: number,
  ay0: number,
  ax1: number,
  ay1: number,
  bx0: number,
  by0: number,
  bx1: number,
  by1: number,
): Crossing | null {
  const rx = ax1 - ax0;
  const ry = ay1 - ay0;
  const sx = bx1 - bx0;
  const sy = by1 - by0;
  const denom = rx * sy - ry * sx;
  // Collinear overlaps are not crossings in any useful sense here (a travel
  // running along a bead), so parallel pairs are skipped.
  if (Math.abs(denom) < 1e-12) return null;

  const qpx = bx0 - ax0;
  const qpy = by0 - ay0;
  const t = (qpx * sy - qpy * sx) / denom;
  if (t < 0 || t > 1) return null;
  const u = (qpx * ry - qpy * rx) / denom;
  if (u < 0 || u > 1) return null;

  return { x: ax0 + t * rx, y: ay0 + t * ry };
}

/**
 * Merging of nearby issues into one problem area: occurrences of the same
 * kind within `radiusMm` in XY and `layerGap` layers of an area already
 * found join it instead of starting a new one.
 */
export interface IssueMerge {
  radiusMm: number;
  layerGap: number;
}

interface Area {
  issue: Issue;
  firstLayer: number;
  lastLayer: number;
  occurrences: number;
  /** First occurrence on each layer. */
  spots: IssueSpot[];
}

/**
 * Collects at most `limit` issues of one kind while counting every
 * occurrence. With `merge`, nearby occurrences are folded into one area, so
 * a defect that repeats along a wall or up a stack of layers is reported
 * (and marked) once; `count` is then the number of areas.
 */
export class IssueCollector {
  count = 0;
  readonly issues: Issue[] = [];
  private readonly moves: number[] = [];
  private readonly areas: Area[] = [];
  /** Spatial hash of area member points: cell key → area ids. */
  private readonly index = new Map<number, number[]>();
  /** Areas beyond the issue limit are still tracked so the count stays right, but capped. */
  private static readonly MAX_AREAS = 20_000;

  constructor(
    readonly kind: IssueKind,
    readonly label: string,
    private readonly limit: number,
    private readonly merge?: IssueMerge,
  ) {}

  /** Another move with the same problem as the last issue added: counted and marked, not listed. */
  extend(moveIndex: number): void {
    this.count++;
    this.moves.push(moveIndex);
  }

  /** Moves the problem covers beyond the one each issue names. */
  mark(moveIndex: number): void {
    this.moves.push(moveIndex);
  }

  add(issue: Issue): void {
    this.moves.push(issue.moveIndex);
    if (!this.merge || this.merge.radiusMm <= 0) {
      this.count++;
      if (this.issues.length < this.limit) this.issues.push(issue);
      return;
    }
    const { radiusMm, layerGap } = this.merge;
    const cx = Math.floor(issue.point.x / radiusMm);
    const cy = Math.floor(issue.point.y / radiusMm);
    let found = -1;
    for (let y = cy - 1; y <= cy + 1 && found < 0; y++) {
      for (let x = cx - 1; x <= cx + 1 && found < 0; x++) {
        const bucket = this.index.get(cellKey(x, y));
        if (!bucket) continue;
        for (let k = bucket.length - 1; k >= 0; k--) {
          const area = this.areas[bucket[k]];
          if (issue.layerIndex - area.lastLayer > layerGap || area.firstLayer - issue.layerIndex > layerGap) continue;
          found = bucket[k];
          break;
        }
      }
    }
    if (found < 0) {
      if (this.areas.length >= IssueCollector.MAX_AREAS) {
        this.count++;
        return;
      }
      found = this.areas.length;
      this.areas.push({ issue, firstLayer: issue.layerIndex, lastLayer: issue.layerIndex, occurrences: 0, spots: [] });
      this.count++;
    }
    const area = this.areas[found];
    area.occurrences++;
    if (area.spots.length === 0 || area.spots[area.spots.length - 1].layerIndex !== issue.layerIndex) {
      area.spots.push({ moveIndex: issue.moveIndex, layerIndex: issue.layerIndex, point: issue.point });
    }
    area.firstLayer = Math.min(area.firstLayer, issue.layerIndex);
    area.lastLayer = Math.max(area.lastLayer, issue.layerIndex);
    const key = cellKey(cx, cy);
    const bucket = this.index.get(key);
    if (!bucket) this.index.set(key, [found]);
    else if (bucket[bucket.length - 1] !== found && !bucket.includes(found)) bucket.push(found);
  }

  toGroup(): IssueGroup {
    const moves = Uint32Array.from(new Set(this.moves)).sort();
    if (!this.merge || this.merge.radiusMm <= 0) {
      return { kind: this.kind, label: this.label, count: this.count, issues: this.issues, moves };
    }
    const issues = this.areas.slice(0, this.limit).map(({ issue, firstLayer, lastLayer, occurrences, spots }) => {
      let message = issue.message;
      if (lastLayer > firstLayer) message = message.replace(/^Layer \d+:/, `Layers ${firstLayer + 1}–${lastLayer + 1}:`);
      if (occurrences > 1) message += ` (${occurrences.toLocaleString('en-US')} spots in this area)`;
      return { ...issue, message, ...(spots.length > 1 ? { spots } : {}) };
    });
    return { kind: this.kind, label: this.label, count: this.count, issues, moves };
  }
}

/** Squared XY distance from a point to a segment, and where along it (0–1) the closest point is. */
export function pointSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { distSq: number; t: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 0 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = ax + dx * t - px;
  const cy = ay + dy * t - py;
  return { distSq: cx * cx + cy * cy, t };
}
