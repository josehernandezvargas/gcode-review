import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createLineInspector, explainLine, highlightLine } from './explain';
import { parseGCode } from './parse';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

describe('highlightLine', () => {
  it('round-trips the line text and classifies each word', () => {
    const raw = 'N12 G1 X10.5 Y-3 E0.4 F1200 ; perimeter *57';
    const tokens = highlightLine(raw);
    expect(tokens.map((t) => t.text).join('')).toBe(raw);
    const kinds = tokens.filter((t) => t.kind !== 'space').map((t) => [t.kind, t.text]);
    expect(kinds).toEqual([
      ['line-number', 'N12'],
      ['motion', 'G1'],
      ['param', 'X'],
      ['value', '10.5'],
      ['param', 'Y'],
      ['value', '-3'],
      ['param', 'E'],
      ['value', '0.4'],
      ['param', 'F'],
      ['value', '1200'],
      ['comment', '; perimeter *57'],
    ]);
  });

  it('marks non-motion commands, tool changes and M117 text', () => {
    expect(highlightLine('M104 S200')[0]).toEqual({ kind: 'command', text: 'M104' });
    expect(highlightLine('T1')[0]).toEqual({ kind: 'tool', text: 'T1' });
    const msg = highlightLine('M117 Printing X1 ; c');
    expect(msg.map((t) => t.kind)).toEqual(['command', 'text', 'comment']);
    expect(msg.map((t) => t.text).join('')).toBe('M117 Printing X1 ; c');
    expect(highlightLine('g01 x1')[0].kind).toBe('motion');
  });
});

describe('explainLine', () => {
  it('describes a linear extrusion move with distance, flow and speed', () => {
    const ex = explainLine('G1 X10 Y0 E0.4 F1200');
    expect(ex.command).toBe('G1');
    expect(ex.title).toBe('Linear move');
    expect(ex.params.map((p) => p.letter)).toEqual(['X', 'Y', 'E', 'F']);
    expect(ex.effects.join(' ')).toContain('Path length 10 mm');
    expect(ex.effects.join(' ')).toContain('Extrudes 0.4 mm');
    expect(ex.effects.join(' ')).toContain('20 mm/s');
  });

  it('reports retraction and unknown commands', () => {
    expect(explainLine('G1 E-0.8 F2400').effects.join(' ')).toContain('Retracts 0.8 mm');
    const unknown = explainLine('M9999 S1');
    expect(unknown.known).toBe(false);
    expect(unknown.params).toHaveLength(1);
  });

  it('explains comments and temperatures', () => {
    expect(explainLine(';LAYER:3').title).toBe('Comment');
    expect(explainLine('M109 S215').effects.join(' ')).toMatch(/215 °C.*waits|Motion stops/);
    expect(explainLine('M106 S127.5').effects[0]).toContain('50 %');
  });
});

describe('createLineInspector', () => {
  it('replays modal state so relative moves are resolved', () => {
    const lines = ['G91', 'M83', 'G1 X5 E1', 'G1 X5 E1'];
    const inspector = createLineInspector(lines);
    const ex = inspector.explain(3);
    expect(ex.before.absolutePosition).toBe(false);
    expect(ex.before.x).toBe(5);
    expect(ex.effects[0]).toContain('to (10, 0, 0)');
    expect(ex.effects.join(' ')).toContain('relative');
  });

  it('agrees with checkpointed state far into a long file', () => {
    const lines = ['G90', 'M82'];
    for (let i = 1; i <= 6000; i++) lines.push(`G1 X${i} E${i * 0.01}`);
    const inspector = createLineInspector(lines);
    // Ask out of order so checkpoints are filled and reused.
    expect(inspector.stateBefore(5002).x).toBe(5000);
    expect(inspector.stateBefore(4097).x).toBe(4095);
    expect(inspector.stateBefore(lines.length).x).toBe(6000);
  });
});

describe('Move.line', () => {
  it('points every move back at the line that produced it', () => {
    const text = fixture('prusaslicer_style.gcode');
    const lines = text.split(/\r?\n/);
    const result = parseGCode(text);
    expect(result.moves.length).toBeGreaterThan(0);
    let previous = -1;
    for (const move of result.moves) {
      expect(move.line).toBeGreaterThanOrEqual(previous);
      expect(lines[move.line]).toMatch(/^\s*G[0-3]\b/i);
      previous = move.line;
    }
    // The G2 arc is subdivided, and every segment keeps the arc's line.
    const arcLine = lines.findIndex((l) => /^G2\s/.test(l));
    expect(result.moves.filter((m) => m.line === arcLine).length).toBeGreaterThan(1);
  });
});
