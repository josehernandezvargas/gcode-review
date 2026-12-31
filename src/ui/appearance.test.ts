import { describe, expect, it } from 'vitest';
import { CUSTOM_MATERIAL_ID, defaultAppearance, sanitizeAppearance, type AppearanceOptionLists } from './appearance';

const lists: AppearanceOptionLists = {
  colorModes: ['move-type', 'speed'],
  cornerStyles: ['round', 'bulge'],
  defaultCornerBulgePct: 25,
  renderModes: ['tubes', 'lines'],
  backgrounds: ['theme', 'gradient', 'solid'],
  materials: [
    { id: 'pla-orange', name: 'PLA orange', color: '#ff8c1a' },
    { id: 'pla-white', name: 'PLA white', color: '#ecebe6' },
  ],
  defaultBackgroundColor: '#20242a',
};

describe('sanitizeAppearance', () => {
  it('falls back to defaults for missing or garbage input', () => {
    expect(sanitizeAppearance(null, lists)).toEqual(defaultAppearance(lists));
    expect(sanitizeAppearance('nope', lists)).toEqual(defaultAppearance(lists));
  });

  it('keeps valid values and rejects unknown options and out-of-range numbers', () => {
    const result = sanitizeAppearance(
      {
        colorMode: 'speed',
        renderMode: 'hologram',
        background: 'solid',
        backgroundColor: 'red',
        labelSizing: 'screen',
        labelPx: 18,
        segmentSizePct: -5,
        markerSizePct: 25,
        panelOpacityPct: 5,
      },
      lists,
    );
    expect(result.colorMode).toBe('speed');
    expect(result.renderMode).toBe('tubes');
    expect(result.background).toBe('solid');
    expect(result.backgroundColor).toBe('#20242a');
    expect(result.labelSizing).toBe('screen');
    expect(result.labelPx).toBe(18);
    expect(result.segmentSizePct).toBe(40);
    expect(result.markerSizePct).toBe(25);
    expect(result.panelOpacityPct).toBe(80);
  });

  it('takes the colour from a preset, and a hex colour only for custom', () => {
    expect(sanitizeAppearance({ materialId: 'pla-white', materialColor: '#000000' }, lists)).toMatchObject({
      materialId: 'pla-white',
      materialColor: '#ecebe6',
    });
    expect(sanitizeAppearance({ materialId: CUSTOM_MATERIAL_ID, materialColor: '#123456' }, lists)).toMatchObject({
      materialId: CUSTOM_MATERIAL_ID,
      materialColor: '#123456',
    });
    expect(sanitizeAppearance({ materialId: CUSTOM_MATERIAL_ID, materialColor: 'blue' }, lists).materialId).toBe('pla-orange');
  });

  it('keeps a known corner style and a bulge within range', () => {
    expect(sanitizeAppearance({ cornerStyle: 'bulge', cornerBulgePct: 60 }, lists)).toMatchObject({
      cornerStyle: 'bulge',
      cornerBulgePct: 60,
    });
    expect(sanitizeAppearance({ cornerStyle: 'star', cornerBulgePct: 400 }, lists)).toMatchObject({ cornerStyle: 'round', cornerBulgePct: 25 });
  });

  it('starts in the first (fast) render mode and keeps the options of the others in range', () => {
    expect(defaultAppearance(lists).renderMode).toBe('tubes');
    expect(sanitizeAppearance({ outlinePct: 30, shadowPct: 101, lightDirectionDeg: 360 }, lists)).toMatchObject({
      outlinePct: 30,
      shadowPct: 60,
      lightDirectionDeg: 225,
    });
  });
});
