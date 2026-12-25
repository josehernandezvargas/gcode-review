import { describe, expect, it } from 'vitest';
import { predictMix } from './mixing';

/** A step from all A to all B halfway: 10 moves of 10 units each. */
function step(): { commanded: Float32Array; amount: Float32Array } {
  const commanded = new Float32Array(10);
  for (let i = 5; i < 10; i++) commanded[i] = 1;
  return { commanded, amount: new Float32Array(10).fill(10) };
}

describe('predictMix', () => {
  it('with no delay, the nozzle gives what the file commands', () => {
    const { commanded, amount } = step();
    const r = predictMix(commanded, amount, { delay: 0, smear: 0, compensation: 0 });
    expect(Array.from(r.nozzle)).toEqual(Array.from(commanded));
    expect(r.stats.maxDeviation).toBe(0);
  });

  it('a pure delay shifts the change later by the delay volume', () => {
    const { commanded, amount } = step();
    const r = predictMix(commanded, amount, { delay: 20, smear: 0, compensation: 0 });
    expect(Array.from(r.nozzle)).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1, 1]);
    expect(r.stats.offShare).toBeCloseTo(0.2);
    expect(r.stats.maxDeviation).toBe(1);
  });

  it('the start repeats the first mix: that material is already in the nozzle', () => {
    const commanded = new Float32Array([1, 1, 0, 0, 0, 0]);
    const amount = new Float32Array(6).fill(10);
    const r = predictMix(commanded, amount, { delay: 30, smear: 0, compensation: 0 });
    expect(Array.from(r.nozzle)).toEqual([1, 1, 1, 1, 1, 0]);
  });

  it('compensation equal to the delay brings the nozzle back on target', () => {
    const { commanded, amount } = step();
    const r = predictMix(commanded, amount, { delay: 20, smear: 0, compensation: 20 });
    expect(r.stats.maxDeviation).toBe(0);
    // The intended mix is the commanded one, shifted by the compensation.
    expect(Array.from(r.intended)).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1, 1]);
  });

  it('blending smears the step but stays between the two mixes', () => {
    const { commanded, amount } = step();
    const r = predictMix(commanded, amount, { delay: 20, smear: 1, compensation: 0 });
    const values = Array.from(r.nozzle);
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThanOrEqual(values[i - 1]);
    expect(values[4]).toBe(0);
    expect(values[5]).toBeGreaterThan(0);
    expect(values[5]).toBeLessThan(0.5);
    expect(values[9]).toBeGreaterThan(0.85);
  });

  it('skips travel (NaN) without moving the material clock', () => {
    const commanded = new Float32Array([0, NaN, 1, 1]);
    const amount = new Float32Array([10, 0, 10, 10]);
    const r = predictMix(commanded, amount, { delay: 10, smear: 0, compensation: 0 });
    expect(Number.isNaN(r.nozzle[1])).toBe(true);
    expect(r.nozzle[2]).toBe(0);
    expect(r.nozzle[3]).toBe(1);
  });
});
