import { describe, expect, it } from 'vitest';
import { sanitizeMixingSettings } from './mixing-settings';

const colors = { a: '#ffffff', b: '#000000' };

describe('sanitizeMixingSettings', () => {
  it('keeps valid stored values and drops the rest', () => {
    const s = sanitizeMixingSettings(
      { version: 2, nameA: 'White', colorA: '#112233', colorB: 'red', delay: 120, delayUnit: 'mm', smearPct: 250 },
      colors,
    );
    expect(s).toEqual({ nameA: 'White', nameB: '', colorA: '#112233', colorB: '#000000', delay: 120, delayUnit: 'mm', smearPct: 0 });
  });
  it('drops a blend saved before version 2, so the delay is a plain shift', () => {
    expect(sanitizeMixingSettings({ smearPct: 30, delay: 600, delayUnit: 'e' }, colors)).toMatchObject({
      smearPct: 0,
      delay: 600,
      delayUnit: 'e',
    });
    expect(sanitizeMixingSettings({ version: 2, smearPct: 30 }, colors).smearPct).toBe(30);
  });
  it('falls back to defaults for junk', () => {
    expect(sanitizeMixingSettings('nope', colors).delay).toBe(0);
    expect(sanitizeMixingSettings({ delay: -5 }, colors).delay).toBe(0);
  });
});
