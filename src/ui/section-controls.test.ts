import { describe, expect, it } from 'vitest';
import { sliderStep } from './section-controls';

describe('sliderStep', () => {
  it('scales with the print, from bioprints to 3DCP', () => {
    expect(sliderStep(1)).toBe(0.01);
    expect(sliderStep(30)).toBeCloseTo(0.1);
    expect(sliderStep(250)).toBe(1);
    expect(sliderStep(5000)).toBe(10);
  });

  it('copes with a flat print', () => {
    expect(sliderStep(0)).toBe(0.01);
  });
});
