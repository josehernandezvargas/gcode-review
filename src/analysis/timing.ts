import type { Move } from '../parser';

/**
 * Print-time estimation and the time base for smooth playback.
 *
 * A G-code file says how fast each move *wants* to go (F), but the time a
 * printer actually takes also depends on firmware settings the file usually
 * doesn't carry: acceleration, cornering speed, speed caps, and the feed rate
 * to use before the first F word. Those are the `MotionSettings` here —
 * viewer-side stand-ins for the firmware's defaults, configurable by the user.
 *
 * The model is a simplified version of the Marlin/Grbl look-ahead planner:
 * each move is a trapezoid (accelerate, cruise, decelerate) whose entry and
 * exit speeds come from a junction-deviation corner limit, then a backward and
 * forward pass make every speed change reachable within the move's length.
 * The machine starts and ends at rest. Single acceleration for all axes, no
 * per-axis limits, no extruder-only moves or dwells — good enough to place the
 * tool in time and to give an order-of-magnitude print time, not to replace
 * the slicer's own estimate.
 *
 * Pure: no DOM, no Three.js.
 */

export interface MotionSettings {
  /** Feed rate assumed until the file sets one with an F word, mm/min (firmware default feed). */
  defaultFeedrateMmMin: number;
  /** Speed cap applied to every move, mm/s (firmware max feed rate). */
  maxSpeedMmS: number;
  /** Acceleration and deceleration, mm/s². */
  accelerationMmS2: number;
  /** Cornering tolerance, mm (Marlin's junction deviation; 0.013 by default). */
  junctionDeviationMm: number;
  /** Feed-rate override, percent (M220). 100 = as programmed. */
  speedFactorPct: number;
}

/** Marlin-ish desktop defaults. Large-format machines will want lower acceleration. */
export const DEFAULT_MOTION_SETTINGS: MotionSettings = {
  defaultFeedrateMmMin: 1500,
  maxSpeedMmS: 300,
  accelerationMmS2: 1000,
  junctionDeviationMm: 0.013,
  speedFactorPct: 100,
};

/** Lower bound on any planned speed, so a zero feed rate can't stall the clock. */
const MIN_SPEED_MM_S = 0.1;

export interface MotionTimeline {
  /** Number of moves planned (same as the moves array). */
  moveCount: number;
  /** Estimated time from the first move to the end of the last, seconds. */
  totalSeconds: number;
  /** Start time of each move; `startTime[moveCount]` is the end of the last move. */
  startTime: Float64Array;
  /** Per-move speed profile, mm/s: entry, cruise (peak), exit. */
  entrySpeed: Float32Array;
  cruiseSpeed: Float32Array;
  exitSpeed: Float32Array;
  /** Per-move length, mm. */
  length: Float32Array;
  /** Acceleration used for every move, mm/s². */
  acceleration: number;
  /** How many moves had no F in effect and used `defaultFeedrateMmMin`. */
  movesUsingDefaultFeed: number;
}

export interface TimelinePosition {
  /** Move the tool is on. Moves before it are complete. -1 before the first move starts. */
  moveIndex: number;
  /** 0–1: how far along that move (by distance) the tool is. */
  fraction: number;
}

/** Plans every move and returns their start times and speed profiles. O(n). */
export function computeTimeline(moves: readonly Move[], settings: MotionSettings = DEFAULT_MOTION_SETTINGS): MotionTimeline {
  const n = moves.length;
  const accel = Math.max(settings.accelerationMmS2, 1e-3);
  const factor = Math.max(settings.speedFactorPct, 1) / 100;
  const maxSpeed = Math.max(settings.maxSpeedMmS, MIN_SPEED_MM_S);
  const defaultSpeed = Math.max(settings.defaultFeedrateMmMin / 60, MIN_SPEED_MM_S);
  const jd = Math.max(settings.junctionDeviationMm, 0);

  const length = new Float32Array(n);
  const nominal = new Float32Array(n);
  const dirX = new Float32Array(n);
  const dirY = new Float32Array(n);
  const dirZ = new Float32Array(n);
  /** Max entry speed allowed by the corner into each move (Infinity = straight on). */
  const junction = new Float32Array(n);
  let movesUsingDefaultFeed = 0;

  for (let i = 0; i < n; i++) {
    const m = moves[i];
    const dx = m.x1 - m.x0;
    const dy = m.y1 - m.y0;
    const dz = m.z1 - m.z0;
    const len = Math.hypot(dx, dy, dz);
    length[i] = len;
    let feed = m.feedrate / 60;
    if (!(feed > 0)) {
      feed = defaultSpeed;
      movesUsingDefaultFeed++;
    }
    nominal[i] = Math.max(MIN_SPEED_MM_S, Math.min(feed * factor, maxSpeed));
    if (len > 1e-9) {
      dirX[i] = dx / len;
      dirY[i] = dy / len;
      dirZ[i] = dz / len;
    }
  }

  // Corner limits between consecutive non-empty moves. Zero-length moves are
  // skipped over: they take no time and don't change direction.
  let prev = -1;
  for (let i = 0; i < n; i++) {
    if (length[i] <= 1e-9) {
      junction[i] = 0;
      continue;
    }
    if (prev < 0) {
      junction[i] = 0; // starts from rest
    } else {
      // Marlin: cos(theta) = -(prev · next); theta = 180° when going straight on.
      const cosTheta = -(dirX[prev] * dirX[i] + dirY[prev] * dirY[i] + dirZ[prev] * dirZ[i]);
      let vJunction: number;
      if (cosTheta > 0.999999) {
        vJunction = MIN_SPEED_MM_S; // full reversal
      } else if (cosTheta < -0.999999) {
        vJunction = Infinity; // straight on
      } else {
        const sinHalf = Math.sqrt(0.5 * (1 - cosTheta));
        vJunction = Math.sqrt((accel * jd * sinHalf) / (1 - sinHalf));
      }
      junction[i] = Math.min(vJunction, nominal[i], nominal[prev]);
    }
    prev = i;
  }

  // Entry speed per move, then reverse pass (must be able to stop / slow for the
  // next corner) and forward pass (can't accelerate faster than `accel`).
  const entry = new Float32Array(n);
  let nextEntry = 0; // machine ends at rest
  for (let i = n - 1; i >= 0; i--) {
    if (length[i] <= 1e-9) {
      entry[i] = nextEntry;
      continue;
    }
    entry[i] = Math.min(junction[i], Math.sqrt(nextEntry * nextEntry + 2 * accel * length[i]));
    nextEntry = entry[i];
  }
  let reachable = 0; // starts at rest
  for (let i = 0; i < n; i++) {
    if (length[i] <= 1e-9) {
      entry[i] = reachable;
      continue;
    }
    if (entry[i] > reachable) entry[i] = reachable;
    reachable = Math.sqrt(entry[i] * entry[i] + 2 * accel * length[i]);
  }

  const startTime = new Float64Array(n + 1);
  const entrySpeed = new Float32Array(n);
  const cruiseSpeed = new Float32Array(n);
  const exitSpeed = new Float32Array(n);
  let t = 0;
  // Exit speed of move i is the entry speed of the next non-empty move.
  let exitOfNext = 0;
  const exitFor = new Float32Array(n);
  for (let i = n - 1; i >= 0; i--) {
    exitFor[i] = exitOfNext;
    if (length[i] > 1e-9) exitOfNext = entry[i];
  }

  for (let i = 0; i < n; i++) {
    startTime[i] = t;
    const len = length[i];
    if (len <= 1e-9) {
      entrySpeed[i] = cruiseSpeed[i] = exitSpeed[i] = entry[i];
      continue;
    }
    const vi = entry[i];
    const vf = Math.min(exitFor[i], Math.sqrt(vi * vi + 2 * accel * len));
    let vc = nominal[i];
    let accelDist = (vc * vc - vi * vi) / (2 * accel);
    let decelDist = (vc * vc - vf * vf) / (2 * accel);
    if (accelDist + decelDist > len) {
      // Triangle profile: never reaches the nominal speed.
      vc = Math.sqrt((2 * accel * len + vi * vi + vf * vf) / 2);
      vc = Math.max(vc, vi, vf);
      accelDist = Math.max(0, (vc * vc - vi * vi) / (2 * accel));
      decelDist = Math.max(0, len - accelDist);
    }
    const cruiseDist = Math.max(0, len - accelDist - decelDist);
    const duration = (vc - vi) / accel + cruiseDist / vc + (vc - vf) / accel;
    entrySpeed[i] = vi;
    cruiseSpeed[i] = vc;
    exitSpeed[i] = vf;
    t += Math.max(duration, 0);
  }
  startTime[n] = t;

  return {
    moveCount: n,
    totalSeconds: t,
    startTime,
    entrySpeed,
    cruiseSpeed,
    exitSpeed,
    length,
    acceleration: accel,
    movesUsingDefaultFeed,
  };
}

/** Distance (mm) covered `dt` seconds into move `i`, following its trapezoid. */
function distanceInto(timeline: MotionTimeline, i: number, dt: number): number {
  const a = timeline.acceleration;
  const vi = timeline.entrySpeed[i];
  const vc = timeline.cruiseSpeed[i];
  const vf = timeline.exitSpeed[i];
  const len = timeline.length[i];
  if (len <= 0) return 0;
  const tAccel = Math.max(0, (vc - vi) / a);
  const accelDist = vi * tAccel + 0.5 * a * tAccel * tAccel;
  if (dt <= tAccel) return Math.min(len, vi * dt + 0.5 * a * dt * dt);
  const decelDist = Math.max(0, (vc * vc - vf * vf) / (2 * a));
  const cruiseDist = Math.max(0, len - accelDist - decelDist);
  const tCruise = vc > 0 ? cruiseDist / vc : 0;
  if (dt <= tAccel + tCruise) return Math.min(len, accelDist + vc * (dt - tAccel));
  const td = dt - tAccel - tCruise;
  return Math.min(len, accelDist + cruiseDist + vc * td - 0.5 * a * td * td);
}

/** Where the tool is at time `t` (seconds from the first move). */
export function locateTime(timeline: MotionTimeline, t: number): TimelinePosition {
  const n = timeline.moveCount;
  if (n === 0) return { moveIndex: -1, fraction: 0 };
  if (t <= 0) return { moveIndex: 0, fraction: 0 };
  if (t >= timeline.totalSeconds) return { moveIndex: n - 1, fraction: 1 };
  // Last move whose start time is <= t. Zero-duration moves share a start
  // time with the next move; landing on the last of them is fine.
  const starts = timeline.startTime;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (starts[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  const duration = starts[lo + 1] - starts[lo];
  const len = timeline.length[lo];
  if (duration <= 0 || len <= 0) return { moveIndex: lo, fraction: 1 };
  return { moveIndex: lo, fraction: Math.min(1, Math.max(0, distanceInto(timeline, lo, t - starts[lo]) / len)) };
}

/** Time at which move `i` finishes. -1 = before anything (0 s). */
export function moveEndTime(timeline: MotionTimeline, i: number): number {
  if (i < 0) return 0;
  return timeline.startTime[Math.min(i + 1, timeline.moveCount)];
}

/** "1:02:03" / "2:03" style clock for durations. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}
