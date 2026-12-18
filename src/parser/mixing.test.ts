import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseGCode } from './parse';
import { tokenizeLine } from './tokenizer';
import { explainLine } from './explain';

const fixture = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'mixing_delta.gcode'), 'utf-8');

describe('mixing extruder (E0:E1:E2)', () => {
  it('keeps colon-separated drive values and the first value as E', () => {
    const tok = tokenizeLine('G1 X1 E3.5:2.5:1.0');
    expect(tok.params.E).toBe(3.5);
    expect(tok.multi?.E).toEqual([3.5, 2.5, 1]);
    expect(tokenizeLine('G1 X1 E3.5').multi).toBeUndefined();
  });

  it('reads the Delta Export header', () => {
    const { metadata } = parseGCode(fixture);
    expect(metadata.nozzleDiameterMm).toBe(10);
    expect(metadata.layerHeightMm).toBe(4);
    expect(metadata.machineName).toMatch(/^Delta clay/);
    expect(metadata.mixing?.mode).toBe('mixing (mix = share of B)');
    expect(metadata.mixing?.delayCompensation).toBe(50);
    expect(metadata.mixing?.delayCompensationMm).toBe(5);
    expect(metadata.mixing?.ePerMm).toBe(10);
    expect(metadata.mixing?.totalChannel).toBe(0);
    expect(metadata.mixing?.materials).toEqual([
      { label: 'A', channel: 1, declaredTotal: 250 },
      { label: 'B', channel: 2, declaredTotal: 150, name: 'Red clay' },
    ]);
  });

  it('gives each move its commanded share of B, arcs split by length', () => {
    const result = parseGCode(fixture);
    const mixing = result.mixing!;
    expect(mixing.channels).toEqual([1, 2]);
    expect(mixing.materials).toEqual([{ label: 'A' }, { label: 'B', name: 'Red clay' }]);
    expect(mixing.totalA).toBeCloseTo(250);
    expect(mixing.totalB).toBeCloseTo(150);
    expect(mixing.delayCompensation).toBe(50);
    expect(mixing.ePerMm).toBe(10);
    expect(mixing.ePerMmMeasured).toBe(false);

    const share = (i: number) => mixing.commanded[i];
    const extruding = result.moves.map((_, i) => i).filter((i) => result.moves[i].extruding);
    expect(share(extruding[0])).toBe(0);
    expect(share(extruding[1])).toBeCloseTo(0.5);
    const arc = extruding.filter((i) => result.moves[i].line === result.moves[extruding[2]].line);
    expect(arc.length).toBeGreaterThan(1);
    for (const i of arc) expect(share(i)).toBe(1);
    const arcAmount = arc.reduce((sum, i) => sum + mixing.amount[i], 0);
    expect(arcAmount).toBeCloseTo(100, 3);
    expect(share(extruding[extruding.length - 1])).toBe(0);
    // Travel carries no mix.
    const travel = result.moves.findIndex((m) => !m.extruding);
    expect(Number.isNaN(share(travel))).toBe(true);
    expect(mixing.amount[travel]).toBe(0);
  });

  it('works without a header: two drives are A and B, absolute (M82) values are differenced', () => {
    const text = ['M82', 'G1 X10 E1:3', 'G1 X20 E2:6', 'G1 X30 E2:9'].join('\n');
    const mixing = parseGCode(text).mixing!;
    expect(mixing.channels).toEqual([0, 1]);
    expect(Array.from(mixing.commanded)).toEqual([0.75, 0.75, 1]);
    expect(Array.from(mixing.amount)).toEqual([4, 4, 3]);
    expect(mixing.ePerMmMeasured).toBe(true);
    expect(mixing.ePerMm).toBeCloseTo(11 / 30);
  });

  it('a move that only advances a later drive still extrudes', () => {
    const result = parseGCode(['M83', 'G1 X10 E0:2'].join('\n'));
    expect(result.moves[0].extruding).toBe(true);
    expect(result.mixing?.commanded[0]).toBe(1);
  });

  it('detects a total drive with no header', () => {
    const text = ['M83', 'G1 X10 E4:3:1', 'G1 X20 E4:1:3'].join('\n');
    const mixing = parseGCode(text).mixing!;
    expect(mixing.channels).toEqual([1, 2]);
    expect(Array.from(mixing.commanded)).toEqual([0.25, 0.75]);
  });

  it('files without drive values have no mixing data', () => {
    expect(parseGCode('G1 X10 E1').mixing).toBeUndefined();
  });

  it('explains per-drive values and M567 in the inspector', () => {
    const move = explainLine('G1 X10 E152.7887:150.9913:1.7974', {
      ...explainLine('M83').before,
      absoluteExtrusion: false,
    });
    expect(move.effects.join(' ')).toMatch(/E0 is the total.*E1 98\.8 % \/ E2 1\.2 %/);
    expect(explainLine('M567 P0 E1:1:1').title).toBe('Set mixing ratio');
  });
});
