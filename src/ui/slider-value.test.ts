import { describe, expect, it } from 'vitest';
import { parseTypedNumber } from './slider-value';

describe('parseTypedNumber', () => {
  it('reads plain numbers, decimal commas and values with their unit', () => {
    expect(parseTypedNumber('0.45')).toBe(0.45);
    expect(parseTypedNumber('0,45 mm')).toBe(0.45);
    expect(parseTypedNumber(' 80%')).toBe(80);
    expect(parseTypedNumber('.5')).toBe(0.5);
    expect(parseTypedNumber('12 / 300')).toBe(12);
  });

  it('rejects text without a number', () => {
    expect(parseTypedNumber('')).toBeNull();
    expect(parseTypedNumber('abc')).toBeNull();
  });
});
