import { describe, expect, it } from 'vitest';
import { sectionPlane, spreadHeight, type SectionCut } from './section';

/** Whether a G-code point survives the cut, through the same (x, z, -y) mapping the scene uses. */
function kept(cut: SectionCut, x: number, y: number, z: number): boolean {
  const { normal, constant } = sectionPlane(cut);
  return normal[0] * x + normal[1] * z + normal[2] * -y + constant >= 0;
}

describe('sectionPlane', () => {
  it('removes the side facing the isometric camera', () => {
    expect(kept({ axis: 'x', position: 10, flip: false }, 9, 0, 0)).toBe(true);
    expect(kept({ axis: 'x', position: 10, flip: false }, 11, 0, 0)).toBe(false);
    expect(kept({ axis: 'y', position: 10, flip: false }, 0, 11, 0)).toBe(true);
    expect(kept({ axis: 'y', position: 10, flip: false }, 0, 9, 0)).toBe(false);
    expect(kept({ axis: 'z', position: 10, flip: false }, 0, 0, 9)).toBe(true);
    expect(kept({ axis: 'z', position: 10, flip: false }, 0, 0, 11)).toBe(false);
  });

  it('keeps the other side when flipped, also at negative positions', () => {
    for (const axis of ['x', 'y', 'z'] as const) {
      const below = [-6, -6, -6] as const;
      const above = [-4, -4, -4] as const;
      const plain = { axis, position: -5, flip: false };
      const flipped = { ...plain, flip: true };
      expect(kept(plain, ...below)).toBe(!kept(flipped, ...below));
      expect(kept(plain, ...above)).toBe(!kept(flipped, ...above));
    }
  });
});

describe('spreadHeight', () => {
  it('leaves the first layer in place and widens the gaps above it', () => {
    expect(spreadHeight(0.2, 0.2, 3)).toBe(0.2);
    expect(spreadHeight(0.6, 0.2, 1)).toBeCloseTo(1.0);
    expect(spreadHeight(7, 0.2, 0)).toBe(7);
  });
});
