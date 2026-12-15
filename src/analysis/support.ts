import { IssueCollector, walkCells } from './grid';
import type { PackedToolpath } from './pack';
import {
  SupportClass,
  type IssueGroup,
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
 * Runs of consecutive bad points along a continuous path are then judged as
 * a whole, the way a slicer or a printer operator would:
 *
 * - still touching the bead below, but too far out → steep overhang;
 * - in the air, straight, and anchored on good points at both ends → a
 *   bridge, which is fine up to the material's bridge length;
 * - in the air with a loose end, or curving → unsupported, fine only up to a
 *   short length.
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

interface Run {
  startAnchored: boolean;
  hasAir: boolean;
  length: number;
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
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function fmt(value: number, digits = 1): string {
  return value.toFixed(digits);
}

/** Runs the support analysis over every extruding move. */
export function analyzeSupport(packed: PackedToolpath, options: SupportOptions): SupportReport {
  const startedAt = Date.now();
  const { profile } = options;
  const w = Math.max(options.beadWidthMm, 1e-3);
  const maxIssues = options.maxIssuesPerGroup ?? DEFAULT_MAX_ISSUES_PER_GROUP;
  const { moveCount, positions, extruding, layerStart, layerEnd, layerZ } = packed;
  const classes = new Uint8Array(moveCount);
  const tanLimit = Math.tan(Math.min(profile.maxOverhangDeg, 89.9) / RAD_TO_DEG);

  const steep = new IssueCollector('steep-overhang', `Overhang steeper than ${profile.maxOverhangDeg}°`, maxIssues);
  const longBridge = new IssueCollector(
    'long-bridge',
    profile.maxBridgeMm > 0 ? `Bridge longer than ${profile.maxBridgeMm} mm` : 'Bridge (this material cannot bridge)',
    maxIssues,
  );
  const unsupported = new IssueCollector('unsupported', 'Unsupported bead (hanging in the air)', maxIssues);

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

  // Nearest bead of the layer below within `radius`: XY distance and its Z
  // at the closest point. Infinity when nothing is that close.
  let nearestD = Infinity;
  let nearestZ = 0;
  function nearestBelow(px: number, py: number, radius: number): void {
    nearestD = Infinity;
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

  function mark(first: number, last: number, cls: number): void {
    for (let i = first; i <= last; i++) if (classes[i] < cls) classes[i] = cls;
  }

  let run: Run | null = null;
  /** The last sample on the current continuous path was supported. */
  let prevGood = false;

  function closeRun(endAnchored: boolean): void {
    const r = run;
    run = null;
    if (!r) return;
    const point = { x: r.wx, y: r.wy, z: r.wz };
    const where = `Layer ${r.layer + 1}`;
    if (!r.hasAir) {
      // Overhangs shorter than a bead width are carried by the bead's own body.
      if (r.length < w) {
        mark(r.firstMove, r.lastMove, SupportClass.NearLimit);
        stats.nearLimitMm += r.length;
        return;
      }
      mark(r.firstMove, r.lastMove, SupportClass.Steep);
      stats.steepMm += r.length;
      steep.add({
        kind: 'steep-overhang',
        moveIndex: r.wMove,
        layerIndex: r.layer,
        point,
        message: `${where}: ${fmt(r.maxAngle)}° overhang over ${fmt(r.length)} mm (limit ${profile.maxOverhangDeg}°)`,
      });
      return;
    }

    const chord = Math.hypot(r.ex - r.sx, r.ey - r.sy);
    const straight = r.length <= 2 * w || chord >= BRIDGE_STRAIGHTNESS * r.length;
    if (r.startAnchored && endAnchored && straight) {
      stats.longestBridgeMm = Math.max(stats.longestBridgeMm, r.length);
      if (r.length <= profile.maxBridgeMm) {
        mark(r.firstMove, r.lastMove, SupportClass.Bridge);
        stats.bridgeMm += r.length;
        stats.bridgeCount++;
        return;
      }
      mark(r.firstMove, r.lastMove, SupportClass.LongBridge);
      stats.longBridgeMm += r.length;
      longBridge.add({
        kind: 'long-bridge',
        moveIndex: r.wMove,
        layerIndex: r.layer,
        point,
        message: `${where}: ${fmt(r.length)} mm bridge (limit ${profile.maxBridgeMm} mm)`,
      });
      return;
    }

    if (r.length <= profile.maxUnsupportedMm) {
      mark(r.firstMove, r.lastMove, SupportClass.NearLimit);
      stats.nearLimitMm += r.length;
      return;
    }
    mark(r.firstMove, r.lastMove, SupportClass.Unsupported);
    stats.unsupportedMm += r.length;
    const why = !r.startAnchored && !endAnchored ? 'no anchor' : !straight ? 'curved, not a bridge' : 'one loose end';
    unsupported.add({
      kind: 'unsupported',
      moveIndex: r.wMove,
      layerIndex: r.layer,
      point,
      message: `${where}: ${fmt(r.length)} mm in the air (${why})`,
    });
  }

  let previousPrinted = -1;
  for (let layer = 0; layer < layerZ.length; layer++) {
    const hasBelow = previousPrinted >= 0;
    let printedHere = false;
    prevGood = false;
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
          prevGood = false;
        }
        continue;
      }
      if (len < 1e-6) continue;

      printedHere = true;
      const continuous = Math.hypot(x0 - lastEndX, y0 - lastEndY, z0 - lastEndZ) <= w * 0.25;
      if (!continuous) {
        closeRun(false);
        prevGood = false;
      }
      lastEndX = x1;
      lastEndY = y1;
      lastEndZ = z1;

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

        let good: number = SupportClass.Ok;
        let inAir = false;
        let angle = 0;
        let out = 0;
        if (pz - minZ <= bedTolerance) {
          good = SupportClass.Ok;
        } else if (!hasBelow) {
          inAir = true;
          out = w;
        } else {
          nearestBelow(px, py, w);
          if (nearestD === Infinity) {
            inAir = true;
            out = w;
          } else {
            const rise = pz - nearestZ;
            if (rise < minRise) {
              // Level with (or below) the bead it touches: it leans on it
              // sideways rather than sitting on top, so there is no overhang
              // angle to speak of.
              good = SupportClass.Ok;
            } else {
              out = Math.max(edgeOverhang(px + nx * half, py + ny * half), edgeOverhang(px - nx * half, py - ny * half));
              const ratio = out / rise;
              angle = Math.atan(ratio) * RAD_TO_DEG;
              if (ratio > tanLimit + 1e-9) good = -1;
              else if (angle > NEAR_LIMIT_SHARE * profile.maxOverhangDeg) good = SupportClass.NearLimit;
            }
          }
        }

        if (!inAir && good > 0) {
          if (angle > stats.maxOverhangDeg) stats.maxOverhangDeg = angle;
          closeRun(true);
          if (classes[i] < good) classes[i] = good;
          if (good === SupportClass.NearLimit) stats.nearLimitMm += step;
          else stats.okMm += step;
          prevGood = true;
          continue;
        }

        if (!inAir && angle > stats.maxOverhangDeg) stats.maxOverhangDeg = angle;
        if (!run) {
          run = {
            startAnchored: prevGood,
            hasAir: false,
            length: 0,
            sx: px,
            sy: py,
            ex: px,
            ey: py,
            firstMove: i,
            lastMove: i,
            layer,
            maxAngle: 0,
            worstD: -1,
            wx: px,
            wy: py,
            wz: pz,
            wMove: i,
          };
        }
        const r: Run = run;
        r.hasAir ||= inAir;
        r.length += step;
        r.ex = px;
        r.ey = py;
        r.lastMove = i;
        if (!inAir) r.maxAngle = Math.max(r.maxAngle, angle);
        if (out > r.worstD) {
          r.worstD = out;
          r.wx = px;
          r.wy = py;
          r.wz = pz;
          r.wMove = i;
        }
        prevGood = false;
      }
    }
    closeRun(false);

    if (printedHere) {
      previousPrinted = layer;
      buildGrid(layer);
    }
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
