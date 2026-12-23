import { describe, expect, it } from 'vitest';
import { parseGCode } from './parse';

const last = <T>(items: T[]): T => items[items.length - 1];

describe('command spellings', () => {
  it('reads zero-padded commands and words written without spaces', () => {
    expect(parseGCode('G01 X10 E1').moves).toHaveLength(1);
    const moves = parseGCode('G1X10Y5E1F600').moves;
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ x1: 10, y1: 5, extruding: true, feedrate: 600 });
  });

  it('reads exponents as part of the number, not as an E word', () => {
    const move = parseGCode('G1 X1e-05 Y2').moves[0];
    expect(move.x1).toBeCloseTo(1e-5, 9);
    expect(move.extruding).toBe(false);
  });

  it('converts feed rates as well as positions under G20', () => {
    const move = parseGCode('G20\nG1 X1 F60 E1').moves[0];
    expect(move.x1).toBeCloseTo(25.4);
    expect(move.feedrate).toBeCloseTo(1524);
  });
});

describe('arcs', () => {
  it('draws R-form arcs as arcs', () => {
    const moves = parseGCode('G1 X0 Y0 E1\nG2 X10 Y0 R5 E2').moves;
    expect(moves.length).toBeGreaterThan(8);
    // Clockwise from the left end of the diameter goes over the top.
    expect(Math.max(...moves.map((m) => m.y1))).toBeCloseTo(5, 1);
  });

  it('ends exactly on the commanded point when I/J is slightly off', () => {
    const end = last(parseGCode('M83\nG1 X10 Y0\nG3 X0 Y10.02 I-10 J0 E1').moves);
    expect([end.x1, end.y1]).toEqual([0, 10.02]);
  });

  it('uses more segments for larger arcs, keeping the chord error small', () => {
    const moves = parseGCode('M83\nG1 X500 Y0\nG3 X0 Y500 I-500 J0 E1').moves.slice(1);
    for (const m of moves) {
      expect(500 - Math.hypot((m.x0 + m.x1) / 2, (m.y0 + m.y1) / 2)).toBeLessThan(0.06);
    }
  });
});

describe('layers and bounds', () => {
  it('takes the layer height from the first bead, not from a Z-hop before it', () => {
    const gcode = [
      'M83', ';LAYER_CHANGE', 'G1 Z0.8', 'G1 X5', 'G1 Z0.2', 'G1 X10 E1',
      ';LAYER_CHANGE', 'G1 Z1', 'G1 X1', 'G1 Z0.4', 'G1 X10 E1',
    ].join('\n');
    expect(parseGCode(gcode).layers.map((l) => l.z)).toEqual([0.2, 0.4]);
  });

  it('leaves a prime in place at the park position out of the print bounds', () => {
    const bounds = parseGCode('M83\nG1 X-50 Y-50 Z10\nG1 E5\nG1 X0 Y0 Z.2\nG1 X10 E1').extrusionBounds!;
    expect(bounds).toEqual({ min: { x: 0, y: 0, z: 0.2 }, max: { x: 10, y: 0, z: 0.2 } });
  });

  it('gives a spiral vase one layer per turn', () => {
    const lines = ['M83', 'G1 X10 Y0 Z0.2'];
    for (let i = 1; i <= 720; i++) {
      const a = (i * Math.PI) / 36;
      lines.push(`G1 X${(10 * Math.cos(a)).toFixed(3)} Y${(10 * Math.sin(a)).toFixed(3)} Z${(0.2 + (i * 0.2) / 72).toFixed(4)} E0.1`);
    }
    expect(parseGCode(lines.join('\n')).layers).toHaveLength(10);
  });
});
