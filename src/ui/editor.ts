import { EditBuffer, hasCommand, isCommentedOutCommand, nextVersionName, toggleCommentOut } from './edit-buffer';

/**
 * Line editing for the G-code inspector: an edit field for the current line,
 * buttons to insert/delete lines, comment a command out (or back in) and add
 * a note, plus undo/redo, "revert all" and "save as new version".
 *
 * Saving never touches the original file: the edited text is downloaded as a
 * new file (`part.gcode` → `part_v2.gcode`). Everything stays in the browser.
 *
 * This module owns the EditBuffer; `main.ts` reacts to `onEdit` by refreshing
 * the inspector and re-parsing the text so the 3D view shows the result.
 */

export interface LineEditorElements {
  form: HTMLFormElement;
  input: HTMLInputElement;
  insertButton: HTMLButtonElement;
  noteButton: HTMLButtonElement;
  commentButton: HTMLButtonElement;
  deleteButton: HTMLButtonElement;
  summary: HTMLElement;
  undoButton: HTMLButtonElement;
  redoButton: HTMLButtonElement;
  revertButton: HTMLButtonElement;
  saveButton: HTMLButtonElement;
}

export interface LineEditorHost {
  /** The inspector's current line, or -1. */
  currentLine(): number;
  /** The buffer changed; make `focusLine` current and re-render. */
  onEdit(focusLine: number): void;
  fileName(): string;
  /** The edited text was saved under `fileName`; it is now the baseline. */
  onSaved(fileName: string): void;
}

export interface LineEditor {
  /** Starts a fresh buffer for a newly loaded file. */
  load(text: string): EditBuffer;
  buffer(): EditBuffer | null;
  /** Fills the edit field with line `index` (-1 clears and disables it). */
  showLine(index: number): void;
  focusInput(): void;
  undo(): void;
  redo(): void;
  save(): Promise<void>;
  /** True when there are edits that haven't been saved. */
  isDirty(): boolean;
  /** Short status after the summary, e.g. "Updating view…". */
  setBusy(busy: boolean): void;
}

const NOTE_PREFIX = '; NOTE: ';

interface SaveFilePickerWindow {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<{ name: string; createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }> }>;
}

function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function initLineEditor(elements: LineEditorElements, host: LineEditorHost): LineEditor {
  const { form, input, insertButton, noteButton, commentButton, deleteButton } = elements;
  const { summary, undoButton, redoButton, revertButton, saveButton } = elements;

  let buf: EditBuffer | null = null;
  /** Line the edit field is showing; edits apply here even if selection moves first. */
  let editingLine = -1;
  let busy = false;

  function updateToolbar(): void {
    const hasLine = buf !== null && editingLine >= 0;
    for (const el of [input, insertButton, noteButton, deleteButton]) el.disabled = !hasLine;

    const line = hasLine ? buf!.lines[editingLine] : '';
    const restorable = isCommentedOutCommand(line);
    commentButton.disabled = !hasLine || !(restorable || hasCommand(line));
    commentButton.textContent = restorable ? 'Restore' : 'Comment out';
    commentButton.title = restorable
      ? 'Remove the leading ; so this command runs again'
      : 'Put ; in front so the printer skips this command (Ctrl+/)';

    const dirty = buf?.isDirty() ?? false;
    undoButton.disabled = !buf?.canUndo();
    redoButton.disabled = !buf?.canRedo();
    revertButton.disabled = !dirty;
    saveButton.disabled = !buf;
    saveButton.classList.toggle('is-primary', dirty);

    let text = 'No edits';
    if (buf && dirty) {
      const { changed, added, removed } = buf.summary();
      const parts: string[] = [];
      if (changed) parts.push(`${changed} changed`);
      if (added) parts.push(`${added} added`);
      if (removed) parts.push(`${removed} removed`);
      text = parts.join(' · ');
    }
    if (busy) text += ' · updating view…';
    summary.textContent = text;
    summary.classList.toggle('is-dirty', dirty);
  }

  function showLine(index: number): void {
    editingLine = buf && index >= 0 && index < buf.lineCount ? index : -1;
    input.value = editingLine >= 0 ? buf!.lines[editingLine] : '';
    input.classList.remove('is-pending');
    updateToolbar();
  }

  function edited(focusLine: number): void {
    host.onEdit(focusLine);
    // onEdit makes focusLine current, which calls showLine — but make sure.
    showLine(focusLine);
  }

  /** Applies whatever is in the edit field to the line it was opened on. */
  function commitInput(): boolean {
    if (!buf || editingLine < 0) return false;
    if (!buf.setLine(editingLine, input.value)) {
      input.classList.remove('is-pending');
      return false;
    }
    edited(editingLine);
    return true;
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    commitInput();
  });
  // Leaving the field (clicking another line, a button, the canvas) keeps what was typed.
  input.addEventListener('change', () => commitInput());
  input.addEventListener('input', () => {
    input.classList.toggle('is-pending', buf !== null && editingLine >= 0 && input.value !== buf.lines[editingLine]);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      showLine(editingLine);
      event.preventDefault();
      event.stopPropagation();
    } else if (event.key === '/' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      commitInput();
      commentButton.click();
    }
  });

  insertButton.addEventListener('click', () => {
    if (!buf || editingLine < 0) return;
    commitInput();
    buf.insert(editingLine + 1, ['']);
    edited(editingLine + 1);
    input.focus();
  });

  noteButton.addEventListener('click', () => {
    if (!buf || editingLine < 0) return;
    commitInput();
    // Same indent as the line it describes.
    const indent = /^\s*/.exec(buf.lines[editingLine])![0];
    buf.insert(editingLine, [indent + NOTE_PREFIX]);
    edited(editingLine);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });

  commentButton.addEventListener('click', () => {
    if (!buf || editingLine < 0) return;
    commitInput();
    if (buf.setLine(editingLine, toggleCommentOut(buf.lines[editingLine]))) edited(editingLine);
  });

  deleteButton.addEventListener('click', () => {
    if (!buf || editingLine < 0) return;
    const line = editingLine;
    buf.remove(line, 1);
    edited(Math.min(line, buf.lineCount - 1));
  });

  function undo(): void {
    if (!buf) return;
    const line = buf.undo();
    if (line !== null) edited(Math.min(line, buf.lineCount - 1));
  }

  function redo(): void {
    if (!buf) return;
    const line = buf.redo();
    if (line !== null) edited(Math.min(line, buf.lineCount - 1));
  }

  undoButton.addEventListener('click', undo);
  redoButton.addEventListener('click', redo);

  revertButton.addEventListener('click', () => {
    if (!buf || !buf.isDirty()) return;
    // eslint-disable-next-line no-alert
    if (!confirm('Discard every edit and go back to the file as loaded? This can’t be undone.')) return;
    buf.revertAll();
    edited(Math.min(Math.max(0, host.currentLine()), buf.lineCount - 1));
  });

  async function save(): Promise<void> {
    if (!buf) return;
    commitInput();
    const suggested = nextVersionName(host.fileName() || 'edited.gcode');
    const blob = new Blob([buf.toText()], { type: 'text/plain' });
    let savedName = suggested;
    const picker = (window as unknown as SaveFilePickerWindow).showSaveFilePicker;
    if (picker) {
      try {
        const handle = await picker.call(window, {
          suggestedName: suggested,
          types: [{ description: 'G-code', accept: { 'text/plain': ['.gcode', '.gco', '.g'] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        savedName = handle.name;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return; // user cancelled
        download(blob, suggested); // picker refused (e.g. inside an iframe): plain download
      }
    } else {
      download(blob, suggested);
    }
    buf.markSaved();
    host.onSaved(savedName);
    edited(Math.max(0, Math.min(host.currentLine(), buf.lineCount - 1)));
  }

  saveButton.addEventListener('click', () => void save());

  updateToolbar();

  return {
    load(text: string): EditBuffer {
      buf = new EditBuffer(text);
      editingLine = -1;
      showLine(-1);
      return buf;
    },
    buffer: () => buf,
    showLine,
    focusInput(): void {
      if (editingLine < 0) return;
      input.focus();
      input.select();
    },
    undo,
    redo,
    save,
    isDirty: () => buf?.isDirty() ?? false,
    setBusy(next: boolean): void {
      busy = next;
      updateToolbar();
    },
  };
}
