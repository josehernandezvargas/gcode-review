import { describe, expect, it } from 'vitest';
import { EditBuffer, isCommentedOutCommand, nextVersionName, toggleCommentOut } from './edit-buffer';

describe('EditBuffer', () => {
  it('round-trips the text exactly, including CRLF and a trailing newline', () => {
    const text = 'G28\r\nG1 X1\r\n';
    expect(new EditBuffer(text).toText()).toBe(text);
    expect(new EditBuffer('a\nb').toText()).toBe('a\nb');
  });

  it('tracks edited, added and removed lines', () => {
    const buf = new EditBuffer('A\nB\nC\nD');
    expect(buf.isDirty()).toBe(false);
    buf.setLine(1, 'B2');
    buf.insert(3, ['new']);
    buf.remove(0);
    expect(buf.lines).toEqual(['B2', 'C', 'new', 'D']);
    expect([0, 1, 2, 3].map((i) => buf.isEdited(i))).toEqual([true, false, true, false]);
    expect(buf.isNew(2)).toBe(true);
    expect(buf.summary()).toEqual({ changed: 1, added: 1, removed: 1 });
    expect(buf.toText()).toBe('B2\nC\nnew\nD');
  });

  it('reverts a file with hundreds of thousands of lines', () => {
    const buf = new EditBuffer('G1 X1\n'.repeat(250_000));
    buf.setLine(0, 'x');
    buf.revertAll();
    expect(buf.lines[0]).toBe('G1 X1');
    expect(buf.isDirty()).toBe(false);
  });

  it('editing a line back to its original text clears the mark', () => {
    const buf = new EditBuffer('A\nB');
    buf.setLine(0, 'X');
    buf.setLine(0, 'A');
    expect(buf.isEdited(0)).toBe(false);
    expect(buf.isDirty()).toBe(false);
  });

  it('ignores a no-op edit', () => {
    const buf = new EditBuffer('A');
    expect(buf.setLine(0, 'A')).toBe(false);
    expect(buf.canUndo()).toBe(false);
  });

  it('undoes and redoes in order', () => {
    const buf = new EditBuffer('A\nB\nC');
    buf.setLine(0, 'A1');
    buf.remove(1);
    buf.insert(0, ['; note']);
    expect(buf.lines).toEqual(['; note', 'A1', 'C']);
    expect(buf.undo()).toBe(0);
    expect(buf.lines).toEqual(['A1', 'C']);
    expect(buf.undo()).toBe(1);
    expect(buf.lines).toEqual(['A1', 'B', 'C']);
    expect(buf.isEdited(1)).toBe(false);
    buf.undo();
    expect(buf.isDirty()).toBe(false);
    expect(buf.undo()).toBeNull();
    buf.redo();
    buf.redo();
    expect(buf.lines).toEqual(['A1', 'C']);
    buf.setLine(0, 'Z');
    expect(buf.canRedo()).toBe(false);
  });

  it('keeps the same lines array across edits, so references stay live', () => {
    const buf = new EditBuffer('A\nB');
    const ref = buf.lines;
    buf.insert(1, ['x', 'y']);
    buf.revertAll();
    expect(ref).toBe(buf.lines);
    expect(ref).toEqual(['A', 'B']);
  });

  it('never leaves the file with zero lines', () => {
    const buf = new EditBuffer('A\nB');
    buf.remove(0, 2);
    expect(buf.lines).toEqual(['']);
    buf.undo();
    expect(buf.lines).toEqual(['A', 'B']);
  });

  it('markSaved makes the current text the new baseline', () => {
    const buf = new EditBuffer('A');
    buf.setLine(0, 'B');
    buf.markSaved();
    expect(buf.isDirty()).toBe(false);
    expect(buf.canUndo()).toBe(false);
    expect(buf.toText()).toBe('B');
  });

  it('keeps an edit on one line', () => {
    const buf = new EditBuffer('A');
    buf.setLine(0, 'G1\nX5');
    expect(buf.lines).toEqual(['G1 X5']);
  });
});

describe('comment helpers', () => {
  it('comments a command out and back in', () => {
    expect(toggleCommentOut('G1 X5 E1 ; wall')).toBe('; G1 X5 E1 ; wall');
    expect(toggleCommentOut('; G1 X5 E1 ; wall')).toBe('G1 X5 E1 ; wall');
    expect(toggleCommentOut('  M104 S200')).toBe('  ; M104 S200');
    expect(toggleCommentOut('  ;M104 S200')).toBe('  M104 S200');
  });

  it('leaves plain comments and blank lines alone', () => {
    expect(toggleCommentOut(';LAYER:3')).toBe(';LAYER:3');
    expect(toggleCommentOut('')).toBe('');
    expect(isCommentedOutCommand(';LAYER:3')).toBe(false);
    expect(isCommentedOutCommand('; G1 X1')).toBe(true);
  });
});

describe('nextVersionName', () => {
  it('adds or bumps a _vN suffix', () => {
    expect(nextVersionName('part.gcode')).toBe('part_v2.gcode');
    expect(nextVersionName('part_v2.gcode')).toBe('part_v3.gcode');
    expect(nextVersionName('part_V9.gco')).toBe('part_v10.gco');
    expect(nextVersionName('part')).toBe('part_v2.gcode');
    expect(nextVersionName('my.part.g')).toBe('my.part_v2.g');
  });
});
