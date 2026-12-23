import { IssueCollector, walkCells } from './grid';
import type { PackedToolpath } from './pack';
import {
  SupportClass,
  type IssueGroup,
  type IssueSpot,
  type SupportOptions,
  type SupportReport,
  type SupportStats,
} from './types';

/**
 * Support analysis: does every bead have something under it?
 *
 * This looks at the deposited beads themselves, not at a mesh. Each bead is
 * treated as the tube the viewer draws — `beadWidthMm` wide, sitting on top
 * of the layer printed before it. Points are sampled along every extruding
 * move. At each one the two edges of the bead (half a bead width either
 * side, across the direction of travel) are checked against the beads of the
 * previous layer: how far an edge sticks out past the material below, `o`,
 * over the rise between the layers, `dz`, is the overhang angle
 * atan(o / dz) — the angle of the wall that the beads build up. When the
 * nearest bead below is a full bead width away from the centre, nothing
 * touches and that point is in the air. Checking edges rather than centres
 * is what keeps a bead crossing dense infill at right angles from looking
 * like an overhang: its edges sit on the crossing beads.
 *
 * Each segment is then judged once from its own points, and runs of
 * consecutive problem segments along a continuous path are judged as a
 * whole, the way a slicer or a printer operator would:
 *
 * - still touching the bead below, but too far out → steep overhang;
 * - in the air, straight, and anchored on good points at both ends → a
 *   bridge, which is fine up to the material's bridge length;
 * - in the air with a loose end, or curving → unsupported, fine only up to a
 *   short length.
 *
 * Runs that sit on a run of the same kind on the layer below merge into one
 * problem area, reported (and marked) once.
 *
 * Pure function over the packed toolpath, like the other checks, so it runs
 * in the analysis worker.
 */

const DEFAULT_MAX_ISSUES_PER_GROUP = 200;
/** Total sample points before the sampling step is widened to keep the scan bounded. */
const SAMPLE_BUDGET = 1_500_000;
/** Layer grid cells allowed before the cell size is widened. */
const MAX_GRID_CELLS = 2_000_000;
/** Most samples along one move; very long moves get coarser sampling. */
const MAX_SAMPLES_PER_MOVE = 256;
/** Share of the overhang limit past which a point counts as "near the limit". */
const NEAR_LIMIT_SHARE = 0.8;
/** A run of air whose ends are this close to a straight line counts as straight (a bridge). */
const BRIDGE_STRAIGHTNESS = 0.9;
const RAD_TO_DEG = 180 / Math.PI;
/** Class of a problem segment until its run has been judged. */
const PENDING = 255;

/** One sample's verdict, worst last. */
const S_OK = 0;
const S_NEAR = 1;
const S_STEEP = 2;
const S_AIR = 3;

/** A run of consecutive problem segments along one continuous path, judged as a whole. */
interface Run {
  startAnchored: boolean;
  hasAir: boolean;
  /** Extruded length of the run's segments. */
  length: number;
  /** Length of the run's samples that are actually past the limit or in the air. */
  span: number;
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  firstMove: number;
  lastMove: number;
  layer: number;
  maxAngle: number;
  /** The point furthest out from the layer below: where the marker goes. */
  worstD: number;
  wx: number;
  wy: number;
  wz: number;
  wMove: number;
  /** Issue regions on the layer below that this run sits on. */
  below: Set<number>;
  lastSampleGood: boolean;
}

/**
 * One reported problem area: runs of the same kind stacked layer on layer
 * (a wall that keeps leaning out, the same bridge printed twice) merge into
 * one region, so a problem is listed and marked once rather than on every
 * layer it spans.
 */
interface Region {
  kind: 'steep-overhang' | 'long-bridge' | 'unsupported';
  parent: number;
  firstLayer: number;
  lastLayer: number;
  length: number;
  /** Longest single span (bridge / unsupported) in the region. */
  maxSpan: number;
  maxAngle: number;
  /** Severity of the worst run: angle for overhangs, span for the others. */
  worst: number;
  point: { x: number; y: number; z: number };
  moveIndex: number;
  layerIndex: number;
  why: string;
  /** Worst point of each run in the region. */
  spots: IssueSpot[];
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function fmt(value: number, digits = 1): string {
  return value.toFixed(digits);
}

function fmtLength(mm: number): string {
  return mm >= 1000 ? `${fmt(mm / 1000, 2)} m` : `${fmt(mm)} mm`;
}

/**
 * Runs the support analysis over every extruding move.
 *
 * Every extruding segment (one G-code move, or one piece of an arc) gets
 * exactly one class: the samples along it are measured, the segment is
 * judged from them, and runs of problem segments are then judged as a whole.
 * A segment never belongs to two runs, so the colours never overlap and the
 * legend's shares add up to the whole extruded length.
 */
export function analyzeSupport(packed: PackedToolpath, options: SupportOptions): SupportReport {
  const startedAt = Date.now();
  const { profile } = options;
  const w = Math.max(options.beadWidthMm, 1e-3);
  const maxIssues = options.maxIssuesPerGroup ?? DEFAULT_MAX_ISSUES_PER_GROUP;
  const { moveCount, positions, extruding, layerStart, layerEnd, layerZ } = packed;
  const classes = new Uint8Array(moveCount);
  const tanLimit = Math.tan(Math.min(profile.maxOverhangDeg, 89.9) / RAD_TO_DEG);

  // ---- Pass 1: which layers print anything, typical layer rise, total length.
  const printedLayers: number[] = [];
  let totalLength = 0;
  let minZ = Infinity;
  for (let layer = 0; layer < layerZ.length; layer++) {
    let printed = false;
    for (let i = layerStart[layer]; i < layerEnd[layer]; i++) {
      if (!extruding[i]) continue;
      const o = i * 6;
      const len = Math.hypot(positions[o + 3] - positions[o], positions[o + 4] - positions[o + 1]);
      if (len < 1e-6) continue;
      printed = true;
      totalLength += len;
      minZ = Math.min(minZ, positions[o + 2], positions[o + 5]);
    }
    if (printed) printedLayers.push(layer);
  }

  const layerRises: number[] = [];
  for (let k = 1; k < printedLayers.length; k++) {
    const rise = layerZ[printedLayers[k]] - layerZ[printedLayers[k - 1]];
    if (rise > 1e-4) layerRises.push(rise);
  }
  const medianRise = median(layerRises);
  // Anything this close to the lowest bead sits on the plate.
  const bedTolerance = 0.5 * (medianRise ?? w * 0.5);
  /** A rise smaller than this over the bead below is not a new layer on top of it. */
  const minRise = 0.25 * (medianRise ?? w * 0.5);

  let spacing = w / 2;
  let coarsened = false;
  if (totalLength / spacing > SAMPLE_BUDGET) {
    spacing = totalLength / SAMPLE_BUDGET;
    coarsened = true;
  }

  const stats: SupportStats = {
    extrudedMm: totalLength,
    okMm: 0,
    nearLimitMm: 0,
    steepMm: 0,
    bridgeMm: 0,
    longBridgeMm: 0,
    unsupportedMm: 0,
    bridgeCount: 0,
    longestBridgeMm: 0,
    maxOverhangDeg: 0,
    medianLayerHeightMm: medianRise,
  };

  // ---- Pass 2: layer by layer, sample against a grid of the layer below.
  //
  // The grid is a dense array over the print's XY bounds, rebuilt per layer
  // in compressed form (count → offsets → items), touching only the cells the
  // layer uses. A segment is filed in the cells its centreline crosses; with
  // cells at least as wide as the largest search radius, a 3×3 neighbourhood
  // around a query point finds everything within reach.
  const searchRadius = 1.5 * w;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < moveCount; i++) {
    if (!extruding[i]) continue;
    const o = i * 6;
    minX = Math.min(minX, positions[o], positions[o + 3]);
    maxX = Math.max(maxX, positions[o], positions[o + 3]);
    minY = Math.min(minY, positions[o + 1], positions[o + 4]);
    maxY = Math.max(maxY, positions[o + 1], positions[o + 4]);
  }
  if (!Number.isFinite(minX)) {
    minX = minY = 0;
    maxX = maxY = 1;
  }
  let cell = Math.max(searchRadius, 0.1);
  const spanX = maxX - minX + 4 * cell;
  const spanY = maxY - minY + 4 * cell;
  if ((spanX / cell) * (spanY / cell) > MAX_GRID_CELLS) cell = Math.sqrt((spanX * spanY) / MAX_GRID_CELLS);
  const originX = minX - 2 * cell;
  const originY = minY - 2 * cell;
  const cols = Math.ceil((maxX - originX) / cell) + 3;
  const rows = Math.ceil((maxY - originY) / cell) + 3;
  const cellCount = new Int32Array(cols * rows);
  const cellStart = new Int32Array(cols * rows);
  const cellFill = new Int32Array(cols * rows);
  let items = new Int32Array(1024);
  let touched: number[] = [];

  function cellsOf(i: number, visit: (id: number) => void): void {
    const o = i * 6;
    walkCells(
      positions[o] - originX,
      positions[o + 1] - originY,
      positions[o + 3] - originX,
      positions[o + 4] - originY,
      cell,
      (cx, cy) => {
        if (cx >= 0 && cy >= 0 && cx < cols && cy < rows) visit(cy * cols + cx);
        return true;
      },
    );
  }

  /** Rebuilds the grid from one layer's extruding moves. */
  function buildGrid(layer: number): void {
    for (const id of touched) {
      cellCount[id] = 0;
      cellFill[id] = 0;
    }
    touched = [];
    for (let i = layerStart[layer]; i < layerEnd[layer]; i++) {
      if (!extruding[i]) continue;
      cellsOf(i, (id) => {
        if (cellCount[id]++ === 0) touched.push(id);
      });
    }
    let total = 0;
    for (const id of touched) {
      cellStart[id] = total;
      total += cellCount[id];
    }
    if (total > items.length) items = new Int32Array(Math.max(total, items.length * 2));
    for (let i = layerStart[layer]; i < layerEnd[layer]; i++) {
      if (!extruding[i]) continue;
      cellsOf(i, (id) => {
        items[cellStart[id] + cellFill[id]++] = i;
      });
    }
  }

  // Nearest bead of the layer below within `radius`: XY distance, its Z at
  // the closest point and which move it is. Infinity when nothing is that close.
  let nearestD = Infinity;
  let nearestZ = 0;
  let nearestMove = -1;
  function nearestBelow(px: number, py: number, radius: number): void {
    nearestD = Infinity;
    nearestMove = -1;
    const cx = Math.floor((px - originX) / cell);
    const cy = Math.floor((py - originY) / cell);
    let bestSq = radius * radius;
    for (let y = cy - 1; y <= cy + 1; y++) {
      if (y < 0 || y >= rows) continue;
      for (let x = cx - 1; x <= cx + 1; x++) {
        if (x < 0 || x >= cols) continue;
        const id = y * cols + x;
        const n = cellCount[id];
        if (n === 0) continue;
        const start = cellStart[id];
        for (let k = start; k < start + n; k++) {
          const o = items[k] * 6;
          const ax = positions[o];
          const ay = positions[o + 1];
          const dx = positions[o + 3] - ax;
          const dy = positions[o + 4] - ay;
          const lenSq = dx * dx + dy * dy;
          let t = lenSq > 0 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = ax + dx * t - px;
          const ey = ay + dy * t - py;
          const distSq = ex * ex + ey * ey;
          if (distSq < bestSq) {
            bestSq = distSq;
            nearestD = Math.sqrt(distSq);
            nearestZ = positions[o + 2] + (positions[o + 5] - positions[o + 2]) * t;
            nearestMove = items[k];
          }
        }
      }
    }
  }

  /** How far a bead edge at (ex, ey) sticks out past the material below it. */
  function edgeOverhang(ex: number, ey: number): number {
    nearestBelow(ex, ey, searchRadius);
    return nearestD === Infinity ? w : Math.max(0, nearestD - w / 2);
  }

  // ---- Issue regions, merged across layers (union–find).
  const regions: Region[] = [];
  /** Region id of each move that ended up in a reported run, else -1. */
  const moveRegion = new Int32Array(moveCount).fill(-1);
  function findRegion(id: number): number {
    while (regions[id].parent !== id) {
      regions[id].parent = regions[regions[id].parent].parent;
      id = regions[id].parent;
    }
    return id;
  }
  function mergeRegions(a: number, b: number): void {
    const ra = findRegion(a);
    const rb = findRegion(b);
    if (ra === rb) return;
    const [keep, drop] = ra < rb ? [ra, rb] : [rb, ra];
    const k = regions[keep];
    const d = regions[drop];
    d.parent = keep;
    k.firstLayer = Math.min(k.firstLayer, d.firstLayer);
    k.lastLayer = Math.max(k.lastLayer, d.lastLayer);
    k.length += d.length;
    k.maxSpan = Math.max(k.maxSpan, d.maxSpan);
    k.maxAngle = Math.max(k.maxAngle, d.maxAngle);
    for (const spot of d.spots) k.spots.push(spot);
    d.spots = [];
    if (d.worst > k.worst) {
      k.worst = d.worst;
      k.point = d.point;
      k.moveIndex = d.moveIndex;
      k.layerIndex = d.layerIndex;
      k.why = d.why;
    }
  }

  function assign(r: Run, cls: number): void {
    for (let i = r.firstMove; i <= r.lastMove; i++) {
      if (classes[i] === PENDING) classes[i] = cls;
    }
  }

  /** Files a run as an issue region, merged with matching regions on the layer below. */
  function report(r: Run, kind: Region['kind'], worst: number, why: string): void {
    const id = regions.length;
    regions.push({
      kind,
      parent: id,
      firstLayer: r.layer,
      lastLayer: r.layer,
      length: r.length,
      maxSpan: r.span,
      maxAngle: r.maxAngle,
      worst,
      point: { x: r.wx, y: r.wy, z: r.wz },
      moveIndex: r.wMove,
      layerIndex: r.layer,
      why,
      spots: [{ moveIndex: r.wMove, layerIndex: r.layer, point: { x: r.wx, y: r.wy, z: r.wz } }],
    });
    for (let i = r.firstMove; i <= r.lastMove; i++) if (classes[i] === PENDING) moveRegion[i] = id;
    for (const other of r.below) if (regions[findRegion(other)].kind === kind) mergeRegions(id, other);
  }

  let run: Run | null = null;

  function closeRun(endAnchored: boolean): void {
    const r = run;
    run = null;
    if (!r) return;
    endAnchored ||= r.lastSampleGood;
    if (!r.hasAir) {
      // Overhangs shorter than a bead width are carried by the bead's own body.
      if (r.span < w) {
        assign(r, SupportClass.NearLimit);
        return;
      }
      report(r, 'steep-overhang', r.maxAngle, '');
      assign(r, SupportClass.Steep);
      return;
    }

    const chord = Math.hypot(r.ex - r.sx, r.ey - r.sy);
    const straight = r.length <= 2 * w || chord >= BRIDGE_STRAIGHTNESS * r.length;
    if (r.startAnchored && endAnchored && straight) {
      stats.longestBridgeMm = Math.max(stats.longestBridgeMm, r.span);
      if (r.span <= profile.maxBridgeMm) {
        assign(r, SupportClass.Bridge);
        stats.bridgeCount++;
        return;
      }
      report(r, 'long-bridge', r.span, '');
      assign(r, SupportClass.LongBridge);
      return;
    }

    if (r.span <= profile.maxUnsupportedMm) {
      assign(r, SupportClass.NearLimit);
      return;
    }
    const why = !r.startAnchored && !endAnchored ? 'no anchor' : !straight ? 'curved, not a bridge' : 'one loose end';
    report(r, 'unsupported', r.span, why);
    assign(r, SupportClass.Unsupported);
  }

  // Per-segment accumulators, reset for every extruding segment.
  let segBadLen = 0;
  let segAirLen = 0;
  let segNearLen = 0;
  let segMaxAngle = 0;
  let segWorstD = -1;
  let segWX = 0;
  let segWY = 0;
  let segWZ = 0;
  let segFirstGood = false;
  let segLastGood = false;
  const segBelow: number[] = [];

  /** The previous segment on the current continuous path was fine. */
  let prevSegGood = false;

  let previousPrinted = -1;
  for (let layer = 0; layer < layerZ.length; layer++) {
    const hasBelow = previousPrinted >= 0;
    let printedHere = false;
    prevSegGood = false;
    let lastEndX = NaN;
    let lastEndY = NaN;
    let lastEndZ = NaN;

    for (let i = layerStart[layer]; i < layerEnd[layer]; i++) {
      const o = i * 6;
      const x0 = positions[o];
      const y0 = positions[o + 1];
      const z0 = positions[o + 2];
      const x1 = positions[o + 3];
      const y1 = positions[o + 4];
      const z1 = positions[o + 5];
      const len = Math.hypot(x1 - x0, y1 - y0);

      if (!extruding[i]) {
        // A real travel ends the continuous path; a bare Z hop or a
        // zero-length move doesn't move the bead anywhere.
        if (len > 1e-6) {
          closeRun(false);
          prevSegGood = false;
        }
        continue;
      }
      if (len < 1e-6) {
        // A prime or a pure Z move while extruding: nothing to support.
        classes[i] = SupportClass.Ok;
        continue;
      }

      printedHere = true;
      const continuous = Math.hypot(x0 - lastEndX, y0 - lastEndY, z0 - lastEndZ) <= w * 0.25;
      if (!continuous) {
        closeRun(false);
        prevSegGood = false;
      }
      lastEndX = x1;
      lastEndY = y1;
      lastEndZ = z1;

      // ---- Measure the segment.
      segBadLen = 0;
      segAirLen = 0;
      segNearLen = 0;
      segMaxAngle = 0;
      segWorstD = -1;
      segBelow.length = 0;
      // Unit normal across the bead, for its two edges.
      const nx = -(y1 - y0) / len;
      const ny = (x1 - x0) / len;
      const half = w / 2;
      const samples = Math.min(MAX_SAMPLES_PER_MOVE, Math.max(1, Math.ceil(len / spacing)));
      const step = len / samples;
      for (let k = 0; k < samples; k++) {
        const t = (k + 0.5) / samples;
        const px = x0 + (x1 - x0) * t;
        const py = y0 + (y1 - y0) * t;
        const pz = z0 + (z1 - z0) * t;

        let state = S_OK;
        let angle = 0;
        let out = 0;
        if (pz - minZ <= bedTolerance) {
          state = S_OK;
        } else if (!hasBelow) {
          state = S_AIR;
          out = w;
        } else {
          nearestBelow(px, py, w);
          if (nearestD === Infinity) {
            state = S_AIR;
            out = w;
            // Still look a little wider, to tie this run to a problem area
            // right below it (an overhang that has stepped out into the air).
            nearestBelow(px, py, searchRadius);
            if (nearestMove >= 0 && moveRegion[nearestMove] >= 0) segBelow.push(moveRegion[nearestMove]);
          } else {
            if (moveRegion[nearestMove] >= 0) segBelow.push(moveRegion[nearestMove]);
            const rise = pz - nearestZ;
            if (rise >= minRise) {
              // (A rise below minRise is level with, or below, the bead it
              // touches: it leans on it sideways rather than sitting on top,
              // so there is no overhang angle to speak of.)
              out = Math.max(edgeOverhang(px + nx * half, py + ny * half), edgeOverhang(px - nx * half, py - ny * half));
              const ratio = out / rise;
              angle = Math.atan(ratio) * RAD_TO_DEG;
              if (ratio > tanLimit + 1e-9) state = S_STEEP;
              else if (angle > NEAR_LIMIT_SHARE * profile.maxOverhangDeg) state = S_NEAR;
            }
          }
        }

        if (state !== S_AIR && angle > stats.maxOverhangDeg) stats.maxOverhangDeg = angle;
        const good = state <= S_NEAR;
        if (k === 0) segFirstGood = good;
        if (k === samples - 1) segLastGood = good;
        if (state === S_NEAR) segNearLen += step;
        else if (state >= S_STEEP) {
          segBadLen += step;
          if (state === S_AIR) segAirLen += step;
          else if (angle > segMaxAngle) segMaxAngle = angle;
          if (out > segWorstD) {
            segWorstD = out;
            segWX = px;
            segWY = py;
            segWZ = pz;
          }
        }
      }

      // ---- Judge the segment once. A problem needs at least a bead width
      // (or half the segment) of it; a sliver at one end of a long move is
      // the next segment's business, not this one's.
      const bad = segBadLen >= Math.min(0.5 * len, w);
      if (!bad) {
        closeRun(true);
        classes[i] = segNearLen + segBadLen >= 0.5 * len ? SupportClass.NearLimit : SupportClass.Ok;
        prevSegGood = true;
        continue;
      }

      classes[i] = PENDING;
      if (!run) {
        run = {
          startAnchored: prevSegGood || segFirstGood,
          hasAir: false,
          length: 0,
          span: 0,
          sx: x0,
          sy: y0,
          ex: x1,
          ey: y1,
          firstMove: i,
          lastMove: i,
          layer,
          maxAngle: 0,
          worstD: -1,
          wx: segWX,
          wy: segWY,
          wz: segWZ,
          wMove: i,
          below: new Set(),
          lastSampleGood: false,
        };
      }
      const r: Run = run;
      // Air only counts once there is a bead width of it: a steep wall
      // whose edge samples dip into the air here and there is still a wall.
      r.hasAir ||= segAirLen >= Math.min(0.5 * len, w) && segAirLen >= segBadLen - segAirLen;
      r.length += len;
      r.span += segBadLen;
      r.ex = x1;
      r.ey = y1;
      r.lastMove = i;
      r.lastSampleGood = segLastGood;
      r.maxAngle = Math.max(r.maxAngle, segMaxAngle);
      for (const id of segBelow) r.below.add(id);
      if (segWorstD > r.worstD) {
        r.worstD = segWorstD;
        r.wx = segWX;
        r.wy = segWY;
        r.wz = segWZ;
        r.wMove = i;
      }
      prevSegGood = false;
    }
    closeRun(false);

    if (printedHere) {
      previousPrinted = layer;
      buildGrid(layer);
    }
  }

  // ---- Lengths per class, from the final class of every segment.
  for (let i = 0; i < moveCount; i++) {
    const cls = classes[i];
    if (cls === SupportClass.None) continue;
    const o = i * 6;
    const len = Math.hypot(positions[o + 3] - positions[o], positions[o + 4] - positions[o + 1]);
    switch (cls) {
      case SupportClass.Ok:
        stats.okMm += len;
        break;
      case SupportClass.NearLimit:
        stats.nearLimitMm += len;
        break;
      case SupportClass.Bridge:
        stats.bridgeMm += len;
        break;
      case SupportClass.Steep:
        stats.steepMm += len;
        break;
      case SupportClass.LongBridge:
        stats.longBridgeMm += len;
        break;
      case SupportClass.Unsupported:
        stats.unsupportedMm += len;
        break;
    }
  }

  // ---- One issue per merged region.
  const steep = new IssueCollector('steep-overhang', `Overhang steeper than ${profile.maxOverhangDeg}°`, maxIssues);
  const longBridge = new IssueCollector(
    'long-bridge',
    profile.maxBridgeMm > 0 ? `Bridge longer than ${profile.maxBridgeMm} mm` : 'Bridge (this material cannot bridge)',
    maxIssues,
  );
  const unsupported = new IssueCollector('unsupported', 'Unsupported bead (hanging in the air)', maxIssues);
  for (let id = 0; id < regions.length; id++) {
    const g = regions[id];
    if (g.parent !== id) continue;
    const where =
      g.firstLayer === g.lastLayer ? `Layer ${g.firstLayer + 1}` : `Layers ${g.firstLayer + 1}–${g.lastLayer + 1}`;
    const many = g.firstLayer !== g.lastLayer;
    const base = {
      moveIndex: g.moveIndex,
      layerIndex: g.layerIndex,
      point: g.point,
      ...(g.spots.length > 1 ? { spots: g.spots.sort((a, b) => a.moveIndex - b.moveIndex) } : {}),
    };
    if (g.kind === 'steep-overhang') {
      steep.add({
        ...base,
        kind: g.kind,
        message: `${where}: ${many ? 'up to ' : ''}${fmt(g.maxAngle)}° overhang over ${fmtLength(g.length)} (limit ${profile.maxOverhangDeg}°)`,
      });
    } else if (g.kind === 'long-bridge') {
      longBridge.add({
        ...base,
        kind: g.kind,
        message: `${where}: ${many ? 'bridges up to ' : ''}${fmt(g.maxSpan)} mm${many ? '' : ' bridge'} (limit ${profile.maxBridgeMm} mm)`,
      });
    } else {
      unsupported.add({
        ...base,
        kind: g.kind,
        message: `${where}: ${many ? 'up to ' : ''}${fmt(g.maxSpan)} mm in the air (${g.why})`,
      });
    }
  }

  const collectorFor = { 'steep-overhang': steep, 'long-bridge': longBridge, unsupported };
  for (let i = 0; i < moveCount; i++) {
    if (moveRegion[i] >= 0) collectorFor[regions[moveRegion[i]].kind].mark(i);
  }

  const warnings: string[] = [];
  const range = (r: { min: number; max: number }) => `${r.min}–${r.max} mm`;
  if (w < profile.beadWidthMm.min || w > profile.beadWidthMm.max) {
    warnings.push(
      `Bead width ${fmt(w, 2)} mm is outside the usual ${range(profile.beadWidthMm)} for ${profile.name}. Check the material or the Bead width setting.`,
    );
  }
  if (medianRise !== null) {
    if (medianRise < profile.layerHeightMm.min || medianRise > profile.layerHeightMm.max) {
      warnings.push(
        `Layer height ${fmt(medianRise, 2)} mm is outside the usual ${range(profile.layerHeightMm)} for ${profile.name}.`,
      );
    }
    if (medianRise / w > profile.maxLayerToWidth) {
      warnings.push(
        `Layers are ${Math.round((medianRise / w) * 100)}% of the bead width (limit ${Math.round(
          profile.maxLayerToWidth * 100,
        )}%): beads may not bond or may slump.`,
      );
    }
  }

  const groups: IssueGroup[] = [unsupported.toGroup(), longBridge.toGroup(), steep.toGroup()].filter(
    (g) => g.count > 0,
  );

  return {
    profile,
    beadWidthMm: w,
    classes,
    groups,
    stats,
    warnings,
    coarsened,
    durationMs: Date.now() - startedAt,
  };
}
