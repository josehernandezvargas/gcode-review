import type { PackedToolpath } from './pack';
import { IssueCollector, cellKey, intersectSegments, walkCells, type Crossing, type IssueMerge } from './grid';
import type {
  AnalysisOptions,
  AnalysisReport,
  AnalysisSummary,
  CollisionOptions,
  CollisionReport,
  IssueGroup,
} from './types';

/**
 * Static collision / sanity checks over a parsed toolpath. Pure functions —
 * no DOM, no Three.js — so this runs unchanged in a Web Worker and in unit
 * tests.
 *
 * What it can see: the toolpath itself and an axis-aligned build volume.
 * What it cannot see: gantry/carriage shape, part cooling ducts, clips or
 * anything else physical the G-code doesn't describe. These checks are
 * advisory, not a substitute for watching the first layer print.
 */

const DEFAULT_ENDPOINT_TOLERANCE_MM = 0.4;
const DEFAULT_MAX_ISSUES_PER_GROUP = 200;
/** XY bucket size for the same-layer segment index, in mm. */
const GRID_CELL_MM = 4;
/**
 * Total segment-pair tests before the crossing scan gives up and reports
 * truncation. The scan only runs when asked for, so it may take a few
 * seconds on a large file.
 */
const PAIR_TEST_BUDGET = 150_000_000;
const Z_EPSILON = 1e-4;
const PLATE_EPSILON = 1e-3;

function summarize(packed: PackedToolpath): AnalysisSummary {
  const { moveCount, positions, extruding, layerZ } = packed;
  let extrusionDistanceMm = 0;
  let travelDistanceMm = 0;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let sawExtrusion = false;

  for (let i = 0; i < moveCount; i++) {
    const o = i * 6;
    const x0 = positions[o];
    const y0 = positions[o + 1];
    const z0 = positions[o + 2];
    const x1 = positions[o + 3];
    const y1 = positions[o + 4];
    const z1 = positions[o + 5];
    const length = Math.hypot(x1 - x0, y1 - y0, z1 - z0);

    if (extruding[i]) {
      extrusionDistanceMm += length;
      sawExtrusion = true;
      minX = Math.min(minX, x0, x1);
      minY = Math.min(minY, y0, y1);
      minZ = Math.min(minZ, z0, z1);
      maxX = Math.max(maxX, x0, x1);
      maxY = Math.max(maxY, y0, y1);
      maxZ = Math.max(maxZ, z0, z1);
    } else {
      travelDistanceMm += length;
    }
  }

  return {
    moveCount,
    layerCount: layerZ.length,
    extrusionDistanceMm,
    travelDistanceMm,
    printBounds: sawExtrusion
      ? { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } }
      : null,
  };
}

/** Flags moves that leave the build volume, and any move dipping below the plate. */
function checkVolume(
  packed: PackedToolpath,
  options: Required<Pick<AnalysisOptions, 'maxIssuesPerGroup'>> & AnalysisOptions,
): IssueGroup[] {
  const { moveCount, positions, layerIndex } = packed;
  const volume = options.volume;
  const outside = new IssueCollector(
    'out-of-volume',
    volume ? `Outside ${volume.name} build volume` : 'Outside build volume',
    options.maxIssuesPerGroup,
  );
  const belowPlate = new IssueCollector('below-plate', 'Below the build plate (Z < 0)', options.maxIssuesPerGroup);

  let previousOutside = false;
  let previousBelow = false;

  for (let i = 0; i < moveCount; i++) {
    const o = i * 6;
    const x = positions[o + 3];
    const y = positions[o + 4];
    const z = positions[o + 5];

    const below = z < -PLATE_EPSILON || positions[o + 2] < -PLATE_EPSILON;
    if (below) {
      // Only the first move of a run gets a marker; the count covers them all.
      if (!previousBelow) {
        belowPlate.add({
          kind: 'below-plate',
          moveIndex: i,
          layerIndex: layerIndex[i],
          point: { x, y, z },
          message: `Z ${Math.min(z, positions[o + 2]).toFixed(2)} mm is below the plate`,
        });
      } else {
        belowPlate.extend(i);
      }
    }
    previousBelow = below;

    if (!volume) continue;
    const out =
      isOutside(positions[o], positions[o + 1], positions[o + 2], volume) ||
      isOutside(x, y, z, volume);
    if (out) {
      if (!previousOutside) {
        outside.add({
          kind: 'out-of-volume',
          moveIndex: i,
          layerIndex: layerIndex[i],
          point: { x, y, z },
          message: `Move leaves the ${volume.name} volume at X${x.toFixed(1)} Y${y.toFixed(1)} Z${z.toFixed(1)}`,
        });
      } else {
        outside.extend(i);
      }
    }
    previousOutside = out;
  }

  const groups = [outside.toGroup(), belowPlate.toGroup()];
  return groups.filter((group) => group.count > 0);
}

function isOutside(x: number, y: number, z: number, volume: NonNullable<AnalysisOptions['volume']>): boolean {
  return (
    x < volume.min.x - PLATE_EPSILON ||
    x > volume.max.x + PLATE_EPSILON ||
    y < volume.min.y - PLATE_EPSILON ||
    y > volume.max.y + PLATE_EPSILON ||
    z < volume.min.z - PLATE_EPSILON ||
    z > volume.max.z + PLATE_EPSILON
  );
}

/**
 * Same-layer crossing checks, sharing one XY grid of the beads laid so far on
 * each layer:
 *
 * - **Travel collision** (nozzle drag): a travel that stays at (or below) the
 *   height of material already deposited on the same layer and crosses one of
 *   those beads will scrape it. Slicers avoid this with a Z-hop or by routing
 *   around perimeters; a file full of these usually means both were switched
 *   off.
 * - **Path crossing**: an extruding move that crosses a bead laid earlier on
 *   the same layer deposits material twice at the crossing. Normal for grid
 *   or triangle infill in thermoplastics; a real defect (a blob a layer high,
 *   that the next layer collides with) for clay and concrete.
 */
function checkLayerCrossings(
  packed: PackedToolpath,
  options: { endpointToleranceMm: number; maxIssuesPerGroup: number; merge: IssueMerge },
): { groups: IssueGroup[]; truncated: boolean } {
  const { positions, extruding, layerStart, layerEnd, layerZ } = packed;
  const travelCollector = new IssueCollector(
    'travel-collision',
    'Travel crosses printed material (no Z-hop)',
    options.maxIssuesPerGroup,
    options.merge,
  );
  const crossingCollector = new IssueCollector(
    'path-crossing',
    'Bead crosses a bead of the same layer',
    options.maxIssuesPerGroup,
    options.merge,
  );

  const grid = new Map<number, number[]>();
  // Dedupes candidates that span several cells; stores queryId + 1 per move.
  const lastSeen = new Int32Array(packed.moveCount);
  const tolerance = options.endpointToleranceMm;
  let budget = PAIR_TEST_BUDGET;
  let truncated = false;

  /**
   * First crossing of move `i` with a bead already in the grid, ignoring
   * touches near its own endpoints. `maxZ` skips beads lower than the move
   * (a Z-hop clears them); `skipFrom` skips the move's immediate
   * predecessors on the same path.
   */
  function firstCrossing(i: number, minZ: number, skipFrom: number): Crossing | null {
    const o = i * 6;
    const x0 = positions[o];
    const y0 = positions[o + 1];
    const x1 = positions[o + 3];
    const y1 = positions[o + 4];
    const queryId = i + 1;
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    // A one-slot array rather than a `let`: the assignment happens inside a
    // callback, which control-flow narrowing doesn't follow.
    const hit: Crossing[] = [];

    walkCells(x0, y0, x1, y1, GRID_CELL_MM, (cx, cy) => {
      const bucket = grid.get(cellKey(cx, cy));
      if (!bucket) return true;
      for (const candidate of bucket) {
        if (lastSeen[candidate] === queryId) continue;
        lastSeen[candidate] = queryId;
        if (candidate >= skipFrom) continue;
        if (budget-- <= 0) {
          truncated = true;
          return false;
        }
        const c = candidate * 6;
        // The bead's top sits at the nozzle height that laid it; a move
        // above that clears it.
        if (minZ > Math.max(positions[c + 2], positions[c + 5]) + Z_EPSILON) continue;
        // Bounding-box reject before the intersection maths. Most candidates
        // share a cell with the move without going near it — infill lines
        // in particular — and this is several times cheaper than the full test.
        if (Math.min(positions[c], positions[c + 3]) > maxX) continue;
        if (Math.max(positions[c], positions[c + 3]) < minX) continue;
        if (Math.min(positions[c + 1], positions[c + 4]) > maxY) continue;
        if (Math.max(positions[c + 1], positions[c + 4]) < minY) continue;
        const crossing = intersectSegments(
          x0,
          y0,
          x1,
          y1,
          positions[c],
          positions[c + 1],
          positions[c + 3],
          positions[c + 4],
        );
        if (!crossing) continue;
        // A move starts where the previous bead ended and ends where the
        // next one begins; those touches are not collisions.
        if (Math.hypot(crossing.x - x0, crossing.y - y0) <= tolerance) continue;
        if (Math.hypot(crossing.x - x1, crossing.y - y1) <= tolerance) continue;
        // The crossed bead's own endpoints are touches too (infill meeting a wall).
        if (Math.hypot(crossing.x - positions[c], crossing.y - positions[c + 1]) <= tolerance) continue;
        if (Math.hypot(crossing.x - positions[c + 3], crossing.y - positions[c + 4]) <= tolerance) continue;
        hit.push(crossing);
        return false;
      }
      return true;
    });
    return hit[0] ?? null;
  }

  for (let layer = 0; layer < layerZ.length && !truncated; layer++) {
    grid.clear();
    let depositedTopZ = -Infinity;
    /** First move of the current continuous extrusion path: a path may not "cross" its own last few segments. */
    let pathStart = layerStart[layer];

    for (let i = layerStart[layer]; i < layerEnd[layer]; i++) {
      const o = i * 6;
      const x0 = positions[o];
      const y0 = positions[o + 1];
      const x1 = positions[o + 3];
      const y1 = positions[o + 4];
      if (x0 === x1 && y0 === y1) continue; // pure Z or zero-length move

      if (extruding[i]) {
        if (i > 0 && !extruding[i - 1]) pathStart = i;
        // Two segments back is the nearest a path can genuinely cross itself.
        const crossing = firstCrossing(i, -Infinity, Math.max(pathStart, i - 2));
        if (crossing) {
          crossingCollector.add({
            kind: 'path-crossing',
            moveIndex: i,
            layerIndex: layer,
            point: { x: crossing.x, y: crossing.y, z: positions[o + 5] },
            message: `Layer ${layer + 1}: bead crosses an earlier bead at X${crossing.x.toFixed(1)} Y${crossing.y.toFixed(1)}`,
          });
        }
        depositedTopZ = Math.max(depositedTopZ, positions[o + 2], positions[o + 5]);
        walkCells(x0, y0, x1, y1, GRID_CELL_MM, (cx, cy) => {
          const key = cellKey(cx, cy);
          const bucket = grid.get(key);
          if (bucket) bucket.push(i);
          else grid.set(key, [i]);
          return true;
        });
        continue;
      }

      const travelMinZ = Math.min(positions[o + 2], positions[o + 5]);
      // Clear of everything laid down so far on this layer — a Z-hop.
      if (travelMinZ > depositedTopZ + Z_EPSILON) continue;

      const crossing = firstCrossing(i, travelMinZ, packed.moveCount);
      if (crossing) {
        travelCollector.add({
          kind: 'travel-collision',
          moveIndex: i,
          layerIndex: layer,
          point: { x: crossing.x, y: crossing.y, z: travelMinZ },
          message: `Layer ${layer + 1}: travel at Z${travelMinZ.toFixed(2)} crosses a bead at X${crossing.x.toFixed(1)} Y${crossing.y.toFixed(1)}`,
        });
      }
    }
  }

  return { groups: [travelCollector.toGroup(), crossingCollector.toGroup()], truncated };
}

/** Height-map cell size as a share of the bead width. */
const HEIGHT_CELL_SHARE = 0.5;
/** Height-map cells allowed before the cell size is widened to bound memory. */
const MAX_HEIGHT_CELLS = 4_000_000;
/** Fine cells per coarse cell side: the coarse map lets a move skip whole areas lower than its tip. */
const COARSE_FACTOR = 8;
/** Fine-cell visits for the nozzle sweep before the scan stops and reports truncation. */
const SWEEP_BUDGET = 400_000_000;

/**
 * Nozzle collision: the nozzle tip, and the clearance radius around it, must
 * stay above every bead printed before. Beads are rasterised into an XY
 * height map (the top of the tallest bead in each cell, which is the nozzle
 * height that laid it); each move then sweeps its clearance disc over the
 * map and is flagged where printed material stands taller than the tip.
 *
 * This catches what the same-layer check cannot: dropping back down next to
 * a part that is already taller (sequential / one-at-a-time printing, a
 * second tool, a non-planar pass), and travel moves that descend through the
 * print.
 */
function checkNozzleCollisions(
  packed: PackedToolpath,
  options: {
    beadWidthMm: number;
    nozzleClearanceMm: number;
    maxIssuesPerGroup: number;
    layerHeightMm: number;
    merge: IssueMerge;
  },
): { group: IssueGroup; truncated: boolean } {
  const { moveCount, positions, extruding, layerIndex } = packed;
  const collector = new IssueCollector(
    'nozzle-collision',
    'Nozzle hits taller printed material',
    options.maxIssuesPerGroup,
    options.merge,
  );
  const w = Math.max(options.beadWidthMm, 1e-3);
  const reach = options.nozzleClearanceMm + w / 2;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < moveCount; i++) {
    const o = i * 6;
    minX = Math.min(minX, positions[o], positions[o + 3]);
    maxX = Math.max(maxX, positions[o], positions[o + 3]);
    minY = Math.min(minY, positions[o + 1], positions[o + 4]);
    maxY = Math.max(maxY, positions[o + 1], positions[o + 4]);
  }
  if (!Number.isFinite(minX)) return { group: collector.toGroup(), truncated: false };
  minX -= reach;
  minY -= reach;
  maxX += reach;
  maxY += reach;

  let cell = Math.max(w * HEIGHT_CELL_SHARE, 0.05);
  const area = (maxX - minX) * (maxY - minY);
  if (area / (cell * cell) > MAX_HEIGHT_CELLS) cell = Math.sqrt(area / MAX_HEIGHT_CELLS);
  const cols = Math.max(1, Math.ceil((maxX - minX) / cell) + 1);
  const rows = Math.max(1, Math.ceil((maxY - minY) / cell) + 1);
  const height = new Float32Array(cols * rows).fill(-Infinity);
  // Coarse max-height map over blocks of COARSE_FACTOR² cells. Nearly every
  // move runs above everything printed so far, and the coarse map shows that
  // without visiting the fine cells.
  const coarseCols = Math.ceil(cols / COARSE_FACTOR);
  const coarseRows = Math.ceil(rows / COARSE_FACTOR);
  const coarse = new Float32Array(coarseCols * coarseRows).fill(-Infinity);
  // A bead is "taller" only past this margin: the tip legitimately runs at the
  // height of the bead it just laid, and slightly below it while squashing.
  const tolerance = Math.max(options.layerHeightMm * 0.5, 1e-3);
  let budget = SWEEP_BUDGET;
  let truncated = false;

  // Stamps (or tests) a disc of radius `r` swept along the segment, over
  // fine cells c0..c1 × r0..r1.
  function sweepCells(
    i: number,
    r: number,
    write: boolean,
    c0: number,
    c1: number,
    r0: number,
    r1: number,
  ): { x: number; y: number; z: number } | null {
    const o = i * 6;
    const x0 = positions[o];
    const y0 = positions[o + 1];
    const z0 = positions[o + 2];
    const z1 = positions[o + 5];
    const dx = positions[o + 3] - x0;
    const dy = positions[o + 4] - y0;
    const lenSq = dx * dx + dy * dy;
    const rr = (r + cell * 0.5) * (r + cell * 0.5);
    const top = Math.max(z0, z1);
    for (let cy = r0; cy <= r1; cy++) {
      const py = minY + (cy + 0.5) * cell;
      for (let cx = c0; cx <= c1; cx++) {
        if (budget-- <= 0) {
          truncated = true;
          return null;
        }
        const px = minX + (cx + 0.5) * cell;
        let t = lenSq > 0 ? ((px - x0) * dx + (py - y0) * dy) / lenSq : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x0 + dx * t - px;
        const ey = y0 + dy * t - py;
        if (ex * ex + ey * ey > rr) continue;
        const k = cy * cols + cx;
        if (write) {
          if (top > height[k]) {
            height[k] = top;
            const ck = Math.floor(cy / COARSE_FACTOR) * coarseCols + Math.floor(cx / COARSE_FACTOR);
            if (top > coarse[ck]) coarse[ck] = top;
          }
        } else {
          const tipZ = z0 + (z1 - z0) * t;
          if (height[k] > tipZ + tolerance) return { x: px, y: py, z: tipZ };
        }
      }
    }
    return null;
  }

  function cellRange(i: number, r: number): [number, number, number, number] {
    const o = i * 6;
    return [
      Math.max(0, Math.floor((Math.min(positions[o], positions[o + 3]) - r - minX) / cell)),
      Math.min(cols - 1, Math.floor((Math.max(positions[o], positions[o + 3]) + r - minX) / cell)),
      Math.max(0, Math.floor((Math.min(positions[o + 1], positions[o + 4]) - r - minY) / cell)),
      Math.min(rows - 1, Math.floor((Math.max(positions[o + 1], positions[o + 4]) + r - minY) / cell)),
    ];
  }

  function sweep(i: number, r: number, write: boolean): { x: number; y: number; z: number } | null {
    const [c0, c1, r0, r1] = cellRange(i, r);
    if (write) return sweepCells(i, r, true, c0, c1, r0, r1);
    // Test coarse blocks first; only blocks holding material taller than the
    // lowest point of the move are looked at cell by cell.
    const o = i * 6;
    const lowTip = Math.min(positions[o + 2], positions[o + 5]) + tolerance;
    for (let by = Math.floor(r0 / COARSE_FACTOR); by <= Math.floor(r1 / COARSE_FACTOR); by++) {
      for (let bx = Math.floor(c0 / COARSE_FACTOR); bx <= Math.floor(c1 / COARSE_FACTOR); bx++) {
        if (coarse[by * coarseCols + bx] <= lowTip) continue;
        const hit = sweepCells(
          i,
          r,
          false,
          Math.max(c0, bx * COARSE_FACTOR),
          Math.min(c1, bx * COARSE_FACTOR + COARSE_FACTOR - 1),
          Math.max(r0, by * COARSE_FACTOR),
          Math.min(r1, by * COARSE_FACTOR + COARSE_FACTOR - 1),
        );
        if (hit || truncated) return hit;
      }
    }
    return null;
  }

  for (let i = 0; i < moveCount && !truncated; i++) {
    const o = i * 6;
    const moved = positions[o] !== positions[o + 3] || positions[o + 1] !== positions[o + 4] || positions[o + 2] !== positions[o + 5];
    if (!moved) continue;
    const hit = sweep(i, options.nozzleClearanceMm, false);
    if (hit) {
      // Consecutive colliding moves, and the same spot hit layer after
      // layer, fold into one area in the collector.
      collector.add({
        kind: 'nozzle-collision',
        moveIndex: i,
        layerIndex: layerIndex[i],
        point: hit,
        message: `Layer ${layerIndex[i] + 1}: ${extruding[i] ? 'printing' : 'travel'} at Z${hit.z.toFixed(2)} runs into material printed higher, at X${hit.x.toFixed(1)} Y${hit.y.toFixed(1)}`,
      });
    }
    if (extruding[i]) sweep(i, w / 2, true);
  }

  return { group: collector.toGroup(), truncated };
}

/**
 * The on-demand collision analysis: nozzle against taller printed material,
 * travel moves dragging through the current layer, and beads crossing beads
 * of the same layer. Kept out of the automatic checks because it is the
 * expensive one on large files.
 */
export function analyzeCollisions(packed: PackedToolpath, options: CollisionOptions): CollisionReport {
  const startedAt = Date.now();
  const maxIssuesPerGroup = options.maxIssuesPerGroup ?? DEFAULT_MAX_ISSUES_PER_GROUP;
  const endpointToleranceMm = options.endpointToleranceMm ?? Math.max(DEFAULT_ENDPOINT_TOLERANCE_MM, options.beadWidthMm / 2);

  const rises: number[] = [];
  for (let l = 1; l < packed.layerZ.length; l++) {
    const rise = packed.layerZ[l] - packed.layerZ[l - 1];
    if (rise > 1e-4) rises.push(rise);
  }
  rises.sort((a, b) => a - b);
  const layerHeightMm = rises.length ? rises[Math.floor(rises.length / 2)] : options.beadWidthMm / 2;

  // Reports are per problem area, not per move: hits this close together
  // (in XY, and on neighbouring layers) are one area.
  const merge: IssueMerge = { radiusMm: Math.max(3 * options.beadWidthMm, options.nozzleClearanceMm), layerGap: 1 };
  const nozzle = checkNozzleCollisions(packed, {
    merge,
    beadWidthMm: options.beadWidthMm,
    nozzleClearanceMm: options.nozzleClearanceMm,
    maxIssuesPerGroup,
    layerHeightMm,
  });
  const crossings = checkLayerCrossings(packed, { endpointToleranceMm, maxIssuesPerGroup, merge });
  const groups = [nozzle.group, ...crossings.groups].filter((g) => g.count > 0);

  return {
    groups,
    totalIssues: groups.reduce((total, group) => total + group.count, 0),
    truncated: nozzle.truncated || crossings.truncated,
    durationMs: Date.now() - startedAt,
    nozzleClearanceMm: options.nozzleClearanceMm,
  };
}

/** Runs every check over a packed toolpath and returns one combined report. */
export function analyzeToolpath(packed: PackedToolpath, options: AnalysisOptions = {}): AnalysisReport {
  const startedAt = Date.now();
  const resolved = {
    ...options,
    endpointToleranceMm: options.endpointToleranceMm ?? DEFAULT_ENDPOINT_TOLERANCE_MM,
    maxIssuesPerGroup: options.maxIssuesPerGroup ?? DEFAULT_MAX_ISSUES_PER_GROUP,
  };

  const summary = summarize(packed);
  const groups = checkVolume(packed, resolved);

  return {
    summary,
    groups,
    totalIssues: groups.reduce((total, group) => total + group.count, 0),
    truncated: false,
    durationMs: Date.now() - startedAt,
    volumeName: options.volume?.name,
  };
}
