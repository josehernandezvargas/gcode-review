import { describe, expect, it } from 'vitest';
import type { Layer, Move } from '../parser';
import { applyProfileOverrides, getMaterialProfile, matchMaterialProfile } from './materials';
import { parseGCode } from '../parser';
import { packToolpath } from './pack';
import { analyzeSupport } from './support';
import { SupportClass } from './types';

function bead(x0: number, y0: number, x1: number, y1: number, z: number): Move {
  return { x0, y0, z0: z, x1, y1, z1: z, extruding: true, feedrate: 1200, line: 0 };
}

/** One layer per entry, each a list of beads at that layer's Z (0.2 mm layers). */
function build(layerBeads: Array<Array<[number, number, number, number]>>, dz = 0.2) {
  const moves: Move[] = [];
  const layers: Layer[] = [];
  layerBeads.forEach((beads, k) => {
    const z = dz * (k + 1);
    const start = moves.length;
    for (const [x0, y0, x1, y1] of beads) moves.push(bead(x0, y0, x1, y1, z));
    layers.push({ index: k, z, startMove: start, endMove: moves.length });
  });
  return packToolpath(moves, layers);
}

const pla = getMaterialProfile('pla');
const run = (packed: ReturnType<typeof build>, profile = pla, beadWidthMm = 0.4) =>
  analyzeSupport(packed, { profile, beadWidthMm });
const countOf = (report: ReturnType<typeof run>, kind: string) =>
  report.groups.find((g) => g.kind === kind)?.count ?? 0;

describe('analyzeSupport', () => {
  it('passes a straight vertical wall', () => {
    const report = run(build(Array.from({ length: 5 }, () => [[0, 0, 10, 0]])));
    expect(report.groups).toEqual([]);
    expect(Array.from(report.classes).every((c) => c === SupportClass.Ok)).toBe(true);
    expect(report.stats.medianLayerHeightMm).toBeCloseTo(0.2, 5);
  });

  it('flags a wall leaning further than the overhang limit', () => {
    // 0.3 mm step per 0.2 mm layer = 56° from vertical; beads still overlap.
    const layers = Array.from({ length: 5 }, (_, k) => [[0, 0.3 * k, 10, 0.3 * k]] as Array<[number, number, number, number]>);
    const report = run(build(layers));
    // One leaning wall is one problem area, not one per layer.
    expect(countOf(report, 'steep-overhang')).toBe(1);
    expect(report.groups[0].issues[0].message).toMatch(/^Layers 2–5:/);
    expect(report.classes[4]).toBe(SupportClass.Steep);
    expect(report.stats.maxOverhangDeg).toBeGreaterThan(55);
    // The same lean is fine for a material rated to 60°.
    const lenient = applyProfileOverrides(pla, { maxOverhangDeg: 60 });
    expect(countOf(run(build(layers), lenient), 'steep-overhang')).toBe(0);
  });

  it('passes a lean within the limit', () => {
    const layers = Array.from({ length: 5 }, (_, k) => [[0, 0.1 * k, 10, 0.1 * k]] as Array<[number, number, number, number]>);
    expect(run(build(layers)).groups).toEqual([]);
  });

  it('treats a straight span anchored at both ends as a bridge, up to the material limit', () => {
    const packed = build([
      [
        [0, 0, 2, 0],
        [20, 0, 22, 0],
      ],
      [[0, 0, 22, 0]],
    ]);
    const report = run(packed);
    expect(report.groups).toEqual([]);
    expect(report.classes[2]).toBe(SupportClass.Bridge);
    expect(report.stats.bridgeCount).toBe(1);
    expect(report.stats.longestBridgeMm).toBeGreaterThan(17);

    const short = applyProfileOverrides(pla, { maxBridgeMm: 10 });
    const strict = run(packed, short);
    expect(countOf(strict, 'long-bridge')).toBe(1);
    expect(strict.classes[2]).toBe(SupportClass.LongBridge);
  });

  it('flags a bead hanging off the edge with a loose end', () => {
    const report = run(build([[[0, 0, 2, 0]], [[0, 0, 10, 0]]]));
    expect(countOf(report, 'unsupported')).toBe(1);
    expect(report.classes[1]).toBe(SupportClass.Unsupported);
    expect(report.groups[0].issues[0].message).toContain('one loose end');
  });

  it('gives every segment one class, so the class lengths add up to the whole', () => {
    // A flaring wall drawn as many short segments, over a straight base.
    const layers: Array<Array<[number, number, number, number]>> = [];
    for (let k = 0; k < 8; k++) {
      const y = k < 3 ? 0 : 0.3 * (k - 2);
      layers.push(Array.from({ length: 20 }, (_, j) => [j * 0.5, y, (j + 1) * 0.5, y] as [number, number, number, number]));
    }
    const report = run(build(layers));
    const s = report.stats;
    const sum = s.okMm + s.nearLimitMm + s.bridgeMm + s.steepMm + s.longBridgeMm + s.unsupportedMm;
    expect(sum).toBeCloseTo(s.extrudedMm, 6);
    expect(Array.from(report.classes).every((c) => c >= SupportClass.Ok && c <= SupportClass.Unsupported)).toBe(true);
    // One problem area, one marker, however many layers and segments it spans.
    expect(report.groups.map((g) => g.count)).toEqual([1]);
  });

  it('does not flag a long move for a sliver over the edge', () => {
    // 20 mm bead over a 19.8 mm base: the last 0.2 mm is out in the air.
    const report = run(build([[[0, 0, 19.8, 0]], [[0, 0, 20, 0]]]));
    expect(report.groups).toEqual([]);
    expect(report.classes[1]).toBe(SupportClass.Ok);
  });

  it('warns when the bead size does not fit the material scale', () => {
    const concrete = getMaterialProfile('concrete');
    const report = run(build([[[0, 0, 10, 0]], [[0, 0, 10, 0]]]), concrete, 0.4);
    expect(report.warnings.length).toBeGreaterThanOrEqual(2);
    expect(report.warnings[0]).toContain('Bead width');
  });

  it('scales to large-format beads', () => {
    // 40 mm concrete beads, 15 mm layers, stepping out 3 mm a layer (11°).
    const layers = Array.from({ length: 4 }, (_, k) => [[0, 3 * k, 2000, 3 * k]] as Array<[number, number, number, number]>);
    const report = run(build(layers, 15), getMaterialProfile('concrete'), 40);
    expect(report.groups).toEqual([]);
    expect(report.warnings).toEqual([]);
  });
});

describe('material profiles', () => {
  it('matches declared material names', () => {
    expect(matchMaterialProfile('Concrete')?.id).toBe('concrete');
    expect(matchMaterialProfile('Clay / terracotta')?.id).toBe('clay');
    expect(matchMaterialProfile('PA12-CF')?.id).toBe('nylon');
    expect(matchMaterialProfile('ABS grey')?.id).toBe('abs');
    expect(matchMaterialProfile('PETG')).toBeUndefined();
  });

  it('keeps guideline values when an override is invalid', () => {
    const profile = applyProfileOverrides(pla, { maxOverhangDeg: 'x', maxBridgeMm: -4, beadWidthMm: { min: 3, max: 1 } });
    expect(profile.maxOverhangDeg).toBe(45);
    expect(profile.maxBridgeMm).toBe(50);
    expect(profile.beadWidthMm).toEqual(pla.beadWidthMm);
  });
});

describe('analyzeSupport — real G-code', () => {
  it('reads solid crossing infill as supported, not as an overhang', () => {
    // Alternating 0°/90° solid zig-zag at 0.4 mm spacing, like 100% rectilinear infill.
    const lines = ['M83', 'G90'];
    for (let layer = 0; layer < 6; layer++) {
      const z = (0.2 * (layer + 1)).toFixed(2);
      lines.push(`;LAYER:${layer}`, `G0 X0 Y0 Z${z}`);
      for (let k = 0; k < 50; k++) {
        const a = (k * 0.4).toFixed(1);
        const b = ((k + 1) * 0.4).toFixed(1);
        // Both directions cover the same 19.6 mm square, so no layer sticks out past the one below.
        const far = k % 2 === 0 ? 19.6 : 0;
        const turn = k < 49;
        if (layer % 2 === 0) lines.push(`G1 X${far} Y${a} E0.1 F3000`, ...(turn ? [`G1 Y${b} E0.01`] : []));
        else lines.push(`G1 X${a} Y${far} E0.1 F3000`, ...(turn ? [`G1 X${b} E0.01`] : []));
      }
    }
    const parsed = parseGCode(lines.join('\n'));
    const report = run(packToolpath(parsed.moves, parsed.layers));
    expect(report.groups).toEqual([]);
    expect(report.stats.okMm / report.stats.extrudedMm).toBeGreaterThan(0.95);
  });
});
