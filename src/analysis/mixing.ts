/**
 * Mixing-extruder lag model: what actually leaves the nozzle when the file
 * commands a two-material mix.
 *
 * The mix is set at the mixer, but the material then has to travel through
 * the mixing chamber and the nozzle before it is deposited, so a change of
 * ratio reaches the part only after that volume has been pushed out — and
 * the chamber blends neighbouring ratios on the way. Both depend on volume
 * pushed, not on time or path length, so the model runs in the file's own
 * E units (material pushed), and travel moves (nothing pushed) don't move it.
 *
 * Model, for a delay volume V and smear share s (0–1):
 *   - s·V behaves as a well-mixed chamber (first-order blend), then
 *   - (1−s)·V as a plug (pure delay).
 * s = 0 is a pure delay: sharp transitions arrive late. s = 1 is a fully
 * mixed chamber: transitions arrive late and smeared out.
 *
 * Exporters may already shift the mix commands earlier to compensate
 * (`;MIX_DELAY: <n> E0`): the mix written at a point is then the one intended
 * `n` units of material further on. So
 *   intended(x) = commanded(x − n)   and   at the nozzle(x) = model(commanded)(x)
 * and the deviation is how far the two are apart. With n = V and s = 0 they
 * match exactly.
 *
 * Pure function, no DOM, no Three.js. O(moves).
 */

export interface MixLagSettings {
  /** Volume between the mixer and the nozzle exit, in E units (material pushed). */
  delay: number;
  /** Share of the delay volume that blends like a stirred chamber, 0–1. */
  smear: number;
  /** Look-ahead the exporter already applied, in E units. */
  compensation: number;
}

export interface MixLagResult {
  /** Predicted share of B leaving the nozzle on each move; NaN where nothing is extruded. */
  nozzle: Float32Array;
  /** Share of B the design wants on each move (the file's commands, un-shifted by its compensation). */
  intended: Float32Array;
  /** |nozzle − intended| per move; NaN where nothing is extruded. */
  deviation: Float32Array;
  stats: MixLagStats;
}

export interface MixLagStats {
  /** Material-weighted mean deviation, share of B (0–1). */
  meanDeviation: number;
  maxDeviation: number;
  /** Share of the deposited material whose mix is off by more than 10 points. */
  offShare: number;
}

/** Deviation counted as "off" in MixLagStats.offShare. */
export const MIX_OFF_THRESHOLD = 0.1;

const SAMPLES = [0.125, 0.375, 0.625, 0.875];

export function predictMix(
  commanded: Float32Array,
  amount: Float32Array,
  settings: MixLagSettings,
): MixLagResult {
  const n = commanded.length;
  const nozzle = new Float32Array(n).fill(NaN);
  const intended = new Float32Array(n).fill(NaN);
  const deviation = new Float32Array(n).fill(NaN);

  // The moves that push material, in order, with their cumulative volume.
  const index: number[] = [];
  for (let i = 0; i < n; i++) if (!Number.isNaN(commanded[i]) && amount[i] > 0) index.push(i);
  const stats: MixLagStats = { meanDeviation: 0, maxDeviation: 0, offShare: 0 };
  if (index.length === 0) return { nozzle, intended, deviation, stats };

  const count = index.length;
  const c = new Float64Array(count);
  const start = new Float64Array(count);
  const end = new Float64Array(count);
  let total = 0;
  for (let k = 0; k < count; k++) {
    c[k] = commanded[index[k]];
    start[k] = total;
    total += amount[index[k]];
    end[k] = total;
  }

  const delay = Math.max(0, settings.delay);
  const smear = Math.min(1, Math.max(0, settings.smear));
  const mixedVolume = delay * smear;
  const plugVolume = delay - mixedVolume;
  const compensation = Math.max(0, settings.compensation);

  // Chamber output at the end of each segment (the blend carried into the next).
  // Before the first move the chamber holds the first commanded mix.
  const chamberEnd = new Float64Array(count);
  if (mixedVolume > 1e-9) {
    let y = c[0];
    for (let k = 0; k < count; k++) {
      y = c[k] + (y - c[k]) * Math.exp(-(end[k] - start[k]) / mixedVolume);
      chamberEnd[k] = y;
    }
  }

  // Both lookups only ever move forward in volume, so one cursor each.
  let chamberCursor = 0;
  function chamberAt(t: number): number {
    if (t <= 0) return c[0];
    while (chamberCursor < count - 1 && t > end[chamberCursor]) chamberCursor++;
    const k = chamberCursor;
    if (mixedVolume <= 1e-9) return c[k];
    const before = k > 0 ? chamberEnd[k - 1] : c[0];
    return c[k] + (before - c[k]) * Math.exp(-(Math.min(t, end[k]) - start[k]) / mixedVolume);
  }
  let commandCursor = 0;
  function commandedAt(t: number): number {
    if (t <= 0) return c[0];
    while (commandCursor < count - 1 && t > end[commandCursor]) commandCursor++;
    return c[commandCursor];
  }

  let weightedDeviation = 0;
  let offAmount = 0;
  for (let k = 0; k < count; k++) {
    const length = end[k] - start[k];
    let atNozzle = 0;
    let wanted = 0;
    for (const f of SAMPLES) {
      const x = start[k] + f * length;
      atNozzle += chamberAt(x - plugVolume);
      wanted += commandedAt(x - compensation);
    }
    atNozzle /= SAMPLES.length;
    wanted /= SAMPLES.length;
    const i = index[k];
    const d = Math.abs(atNozzle - wanted);
    nozzle[i] = atNozzle;
    intended[i] = wanted;
    deviation[i] = d;
    weightedDeviation += d * length;
    if (d > MIX_OFF_THRESHOLD) offAmount += length;
    if (d > stats.maxDeviation) stats.maxDeviation = d;
  }
  stats.meanDeviation = total > 0 ? weightedDeviation / total : 0;
  stats.offShare = total > 0 ? offAmount / total : 0;
  return { nozzle, intended, deviation, stats };
}
