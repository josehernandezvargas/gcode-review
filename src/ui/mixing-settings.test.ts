import { describe, expect, it } from 'vitest';
import { sanitizeMixingSettings } from './mixing-settings';

const colors = { a: '#ffffff', b: '#000000' };

describe('sanitizeMixingSettings', () => {
  it('keeps valid stored values and drops the rest', () => {
    const s = sanitizeMixingSettings(
      { nameA: 'White', colorA: '#112233', colorB: 'red', delay: 120, delayUnit: 'mm', smearPct: 250 },
      colors,
    );
    expect(s).toEqual({ nameA: 'White', nameB: '', colorA: '#112233', colorB: '#000000', delay: 120, delayUnit: 'mm', smearPct: 30 });
  });
  it('falls back to defaults for junk', () => {
    expect(sanitizeMixingSettings('nope', colors).delay).toBe(0);
    expect(sanitizeMixingSettings({ delay: -5 }, colors).delay).toBe(0);
  });
});
