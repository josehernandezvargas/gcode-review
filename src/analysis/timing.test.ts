import { describe, expect, it } from 'vitest';
import type { Move } from '../parser';
import { computeTimeline, DEFAULT_MOTION_SETTINGS, formatClock, locateTime, moveEndTime, type MotionSettings } from './timing';

function move(x0: number, y0: number, x1: number, y1: number, feedrate: number, line = 0): Move {
  return { x0, y0, z0: 0, x1, y1, z1: 0, extruding: true, feedrate, line };
}

const FAST_ACCEL: MotionSettings = { ...DEFAULT_MOTION_SETTINGS, accelerationMmS2: 1e9, maxSpeedMmS: 1000 };

describe('computeTimeline', () => {
  it('reduces to length / feed rate with near-infinite acceleration', () => {
    // 100 mm at 3000 mm/min = 50 mm/s -> 2 s
    const timeline = computeTimeline([move(0, 0, 100, 0, 3000)], FAST_ACCEL);
    expect(timeline.totalSeconds).toBeCloseTo(2, 3);
  });

  it('adds acceleration time for a single move from rest to rest', () => {
    // 100 mm, 50 mm/s, 1000 mm/s²: 0.05 s ramps (1.25 mm each), 97.5 mm cruise.
    const settings = { ...DEFAULT_MOTION_SETTINGS, accelerationMmS2: 1000 };
    const timeline = computeTimeline([move(0, 0, 100, 0, 3000)], settings);
    expect(timeline.totalSeconds).toBeCloseTo(0.05 + 97.5 / 50 + 0.05, 5);
  });

  it('uses a triangle profile on moves too short to reach the feed rate', () => {
    // 1 mm at 1000 mm/s² from rest to rest: peak sqrt(1000) mm/s, t = 2*sqrt(1/1000)
    const settings = { ...DEFAULT_MOTION_SETTINGS, accelerationMmS2: 1000 };
    const timeline = computeTimeline([move(0, 0, 1, 0, 60000)], settings);
    expect(timeline.totalSeconds).toBeCloseTo(2 * Math.sqrt(1 / 1000), 5);
  });

  it('carries speed through a straight junction but slows for a sharp corner', () => {
    const settings = { ...DEFAULT_MOTION_SETTINGS, accelerationMmS2: 500 };
    const straight = computeTimeline([move(0, 0, 50, 0, 3000), move(50, 0, 100, 0, 3000)], settings);
    const corner = computeTimeline([move(0, 0, 50, 0, 3000), move(50, 0, 50, 50, 3000)], settings);
    expect(straight.entrySpeed[1]).toBeCloseTo(50, 3);
    expect(corner.entrySpeed[1]).toBeLessThan(10);
    expect(corner.totalSeconds).toBeGreaterThan(straight.totalSeconds);
  });

  it('falls back to the default feed rate when the file never sets F', () => {
    const settings = { ...FAST_ACCEL, defaultFeedrateMmMin: 600 };
    const timeline = computeTimeline([move(0, 0, 10, 0, 0)], settings);
    expect(timeline.movesUsingDefaultFeed).toBe(1);
    expect(timeline.totalSeconds).toBeCloseTo(1, 3);
  });

  it('caps feed at the max speed and applies the speed factor', () => {
    const capped = computeTimeline([move(0, 0, 100, 0, 60000)], { ...FAST_ACCEL, maxSpeedMmS: 100 });
    expect(capped.totalSeconds).toBeCloseTo(1, 3);
    const doubled = computeTimeline([move(0, 0, 100, 0, 3000)], { ...FAST_ACCEL, speedFactorPct: 200 });
    expect(doubled.totalSeconds).toBeCloseTo(1, 3);
  });

  it('gives zero-length moves zero duration', () => {
    const timeline = computeTimeline([move(0, 0, 10, 0, 600), move(10, 0, 10, 0, 600), move(10, 0, 20, 0, 600)], FAST_ACCEL);
    expect(timeline.startTime[2] - timeline.startTime[1]).toBe(0);
    expect(timeline.totalSeconds).toBeCloseTo(2, 3);
  });
});

describe('locateTime', () => {
  const timeline = computeTimeline([move(0, 0, 10, 0, 600), move(10, 0, 10, 20, 600)], FAST_ACCEL);

  it('places the tool inside a move by elapsed time', () => {
    expect(locateTime(timeline, 0.5)).toEqual({ moveIndex: 0, fraction: expect.closeTo(0.5, 3) });
    const second = locateTime(timeline, 2);
    expect(second.moveIndex).toBe(1);
    expect(second.fraction).toBeCloseTo(0.5, 2);
  });

  it('clamps before the start and after the end', () => {
    expect(locateTime(timeline, -1)).toEqual({ moveIndex: 0, fraction: 0 });
    expect(locateTime(timeline, 99)).toEqual({ moveIndex: 1, fraction: 1 });
  });

  it('round-trips with moveEndTime', () => {
    expect(moveEndTime(timeline, -1)).toBe(0);
    expect(moveEndTime(timeline, 0)).toBeCloseTo(1, 3);
    expect(moveEndTime(timeline, 1)).toBeCloseTo(timeline.totalSeconds, 6);
  });

  it('moves monotonically through an accelerating move', () => {
    const slow = computeTimeline([move(0, 0, 100, 0, 3000)], { ...DEFAULT_MOTION_SETTINGS, accelerationMmS2: 100 });
    let last = -1;
    for (let t = 0; t <= slow.totalSeconds; t += slow.totalSeconds / 50) {
      const { fraction } = locateTime(slow, t);
      expect(fraction).toBeGreaterThanOrEqual(last - 1e-6);
      last = fraction;
    }
    expect(last).toBeGreaterThan(0.95);
  });
});

describe('formatClock', () => {
  it('formats minutes and hours', () => {
    expect(formatClock(5)).toBe('0:05');
    expect(formatClock(125)).toBe('2:05');
    expect(formatClock(3723)).toBe('1:02:03');
  });
});
