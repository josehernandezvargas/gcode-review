/**
 * In-memory edit buffer for the loaded G-code file: the lines as they stand
 * now, which of them differ from the file as loaded (or last saved), and an
 * undo/redo history. Pure — no DOM — so it's unit-tested on its own
 * (`edit-buffer.test.ts`).
 *
 * Every change is a splice: replace `removeCount` lines at `index` with new
 * ones. Editing a line keeps its link to the original line, so the inspector
 * can mark it as changed; inserted lines have no original and always count
 * as new.
 */

export interface EditSummary {
  /** Original lines whose text now differs. */
  changed: number;
  /** Lines that weren't in the original. */
  added: number;
  /** Original lines that are gone. */
  removed: number;
}

interface Splice {
  index: number;
  removedTexts: string[];
  removedOrigins: number[];
  insertedTexts: string[];
  insertedOrigins: number[];
}

/** Marks a line that isn't in the original file. */
const NEW_LINE = -1;
const MAX_HISTORY = 500;

export class EditBuffer {
  /** Current lines. The same array is mutated in place, so a reference to it stays live. */
  readonly lines: string[];
  private original: string[];
  /** For each current line, the index of the original line it came from, or NEW_LINE. */
  private origins: number[];
  private undoStack: Splice[] = [];
  private redoStack: Splice[] = [];
  private eol: string;
  /** Counting edits walks the whole file, and the toolbar asks on every line change; kept until the next edit. */
  private cachedSummary: EditSummary | null = null;

  constructor(text: string) {
    this.eol = text.includes('\r\n') ? '\r\n' : '\n';
    // Split exactly as the parser worker does, so Move.line indexes these lines.
    this.lines = text.split(/\r?\n/);
    this.original = this.lines.slice();
    this.origins = this.lines.map((_, i) => i);
  }

  get lineCount(): number {
    return this.lines.length;
  }

  /** True when line `index` isn't the original file's text for that line. */
  isEdited(index: number): boolean {
    const origin = this.origins[index];
    if (origin === undefined) return false;
    return origin === NEW_LINE || this.lines[index] !== this.original[origin];
  }

  isNew(index: number): boolean {
    return this.origins[index] === NEW_LINE;
  }

  summary(): EditSummary {
    if (this.cachedSummary) return this.cachedSummary;
    let changed = 0;
    let added = 0;
    let kept = 0;
    for (let i = 0; i < this.lines.length; i++) {
      const origin = this.origins[i];
      if (origin === NEW_LINE) {
        added++;
      } else {
        kept++;
        if (this.lines[i] !== this.original[origin]) changed++;
      }
    }
    this.cachedSummary = { changed, added, removed: this.original.length - kept };
    return this.cachedSummary;
  }

  isDirty(): boolean {
    const { changed, added, removed } = this.summary();
    return changed + added + removed > 0;
  }

  /** Replaces the text of one line. Returns false (and records nothing) when it's unchanged. */
  setLine(index: number, text: string): boolean {
    if (index < 0 || index >= this.lines.length) return false;
    const clean = text.replace(/\r?\n/g, ' ');
    if (clean === this.lines[index]) return false;
    this.apply({
      index,
      removedTexts: [this.lines[index]],
      removedOrigins: [this.origins[index]],
      insertedTexts: [clean],
      insertedOrigins: [this.origins[index]],
    });
    return true;
  }

  /** Inserts new lines before `index` (`index === lineCount` appends). */
  insert(index: number, texts: string[]): void {
    const at = Math.max(0, Math.min(index, this.lines.length));
    this.apply({
      index: at,
      removedTexts: [],
      removedOrigins: [],
      insertedTexts: texts.map((t) => t.replace(/\r?\n/g, ' ')),
      insertedOrigins: texts.map(() => NEW_LINE),
    });
  }

  /** Removes `count` lines from `index`. Keeps at least one (empty) line in the file. */
  remove(index: number, count = 1): void {
    if (index < 0 || index >= this.lines.length || count < 1) return;
    const n = Math.min(count, this.lines.length - index);
    const removingAll = n === this.lines.length;
    this.apply({
      index,
      removedTexts: this.lines.slice(index, index + n),
      removedOrigins: this.origins.slice(index, index + n),
      insertedTexts: removingAll ? [''] : [],
      insertedOrigins: removingAll ? [NEW_LINE] : [],
    });
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Undoes the last change; returns the line to put the cursor on, or null when there's nothing to undo. */
  undo(): number | null {
    const op = this.undoStack.pop();
    if (!op) return null;
    this.splice(op.index, op.insertedTexts.length, op.removedTexts, op.removedOrigins);
    this.redoStack.push(op);
    return op.index;
  }

  redo(): number | null {
    const op = this.redoStack.pop();
    if (!op) return null;
    this.splice(op.index, op.removedTexts.length, op.insertedTexts, op.insertedOrigins);
    this.undoStack.push(op);
    return op.index;
  }

  /** Drops every edit, back to the text as loaded (or last saved). Can't be undone. */
  revertAll(): void {
    // Element by element: spreading a whole file into splice() overflows the stack past ~100k lines.
    this.lines.length = this.original.length;
    for (let i = 0; i < this.original.length; i++) this.lines[i] = this.original[i];
    this.origins = this.original.map((_, i) => i);
    this.cachedSummary = null;
    this.undoStack = [];
    this.redoStack = [];
  }

  /** Makes the current text the new baseline, e.g. after saving it as a new file. */
  markSaved(): void {
    this.original = this.lines.slice();
    this.origins = this.lines.map((_, i) => i);
    this.cachedSummary = null;
    this.undoStack = [];
    this.redoStack = [];
  }

  /** The whole file, with the line endings it was loaded with. */
  toText(): string {
    // A trailing newline shows up as a final empty line, so join round-trips the file exactly.
    return this.lines.join(this.eol);
  }

  private apply(op: Splice): void {
    this.splice(op.index, op.removedTexts.length, op.insertedTexts, op.insertedOrigins);
    this.undoStack.push(op);
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack = [];
  }

  private splice(index: number, removeCount: number, texts: string[], origins: number[]): void {
    this.cachedSummary = null;
    // Chunked so a huge paste can't overflow the argument limit of splice(...spread).
    this.lines.splice(index, removeCount);
    this.origins.splice(index, removeCount);
    const CHUNK = 10000;
    for (let i = 0; i < texts.length; i += CHUNK) {
      this.lines.splice(index + i, 0, ...texts.slice(i, i + CHUNK));
      this.origins.splice(index + i, 0, ...origins.slice(i, i + CHUNK));
    }
  }
}

const COMMENTED_COMMAND = /^(\s*);\s?(?=[GMT]\d)/i;

/** True when the line is a G/M/T command that has been commented out with a leading `;`. */
export function isCommentedOutCommand(line: string): boolean {
  return COMMENTED_COMMAND.test(line);
}

/** True when the line has a command on it that can be commented out. */
export function hasCommand(line: string): boolean {
  const code = line.split(';', 1)[0].trim();
  return code.length > 0;
}

/** Comments out a command line (`G1 X5` → `; G1 X5`), or restores one that was commented out. */
export function toggleCommentOut(line: string): string {
  if (isCommentedOutCommand(line)) return line.replace(COMMENTED_COMMAND, '$1');
  if (!hasCommand(line)) return line;
  const indent = /^\s*/.exec(line)![0];
  return `${indent}; ${line.slice(indent.length)}`;
}

/**
 * File name for a saved copy: `part.gcode` → `part_v2.gcode`,
 * `part_v2.gcode` → `part_v3.gcode`. Keeps the original extension.
 */
export function nextVersionName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const hasExt = dot > 0;
  const stem = hasExt ? fileName.slice(0, dot) : fileName;
  const ext = hasExt ? fileName.slice(dot) : '.gcode';
  const match = /^(.*)_v(\d+)$/i.exec(stem);
  if (match) return `${match[1]}_v${Number(match[2]) + 1}${ext}`;
  return `${stem}_v2${ext}`;
}
