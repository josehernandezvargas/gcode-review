/**
 * The maths behind the section cut and the spread (exploded) layers. Pure
 * functions in G-code coordinates (Z up); toolpath.ts applies them.
 */

export type SectionAxis = 'off' | 'x' | 'y' | 'z';
export const SECTION_AXES: readonly SectionAxis[] = ['off', 'x', 'y', 'z'];

export interface SectionCut {
  axis: Exclude<SectionAxis, 'off'>;
  /** Where the cut is, G-code mm along the axis. */
  position: number;
  /** Keep the other side. */
  flip: boolean;
}

/** A plane in scene coordinates (Y up): points with normal·p + constant >= 0 are kept. */
export interface ScenePlane {
  normal: [number, number, number];
  constant: number;
}

/**
 * Unflipped, the side towards the default isometric camera is removed (+X,
 * the front, or the top), so the cut face is in view straight away.
 */
export function sectionPlane({ axis, position, flip }: SectionCut): ScenePlane {
  const s = flip ? -1 : 1;
  // `+ 0` turns -0 into 0.
  switch (axis) {
    case 'x':
      return { normal: [-s, 0, 0], constant: s * position + 0 };
    case 'y': // scene Z is G-code -Y: keep y >= position
      return { normal: [0, 0, -s], constant: -s * position + 0 };
    case 'z': // scene Y is G-code Z
      return { normal: [0, -s, 0], constant: s * position + 0 };
  }
}

/**
 * Height at which something at `z` is drawn when layers are spread: the gaps
 * between layers grow by `spread` times their size, the first layer stays put.
 */
export function spreadHeight(z: number, firstLayerZ: number, spread: number): number {
  return z + spread * (z - firstLayerZ);
}
