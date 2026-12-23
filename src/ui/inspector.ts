import { highlightLine, type LineExplanation, type ModalState } from '../parser';

/**
 * G-code inspector: the optional side panel listing the loaded file line by
 * line, colour-coded, with go-to-line, find, keyboard stepping, and a detail
 * pane explaining the current line.
 *
 * The list is virtualised — only the rows in view (plus a margin) exist in
 * the DOM — so a 200k-line file scrolls as smoothly as a 20-line one.
 * Everything file-specific comes in through `setSource`; this module knows
 * nothing about moves or the 3D view beyond what `LineContext` reports.
 */

export interface InspectorElements {
  panel: HTMLElement;
  list: HTMLElement;
  detail: HTMLElement;
  gotoForm: HTMLFormElement;
  gotoInput: HTMLInputElement;
  searchInput: HTMLInputElement;
  searchPrev: HTMLButtonElement;
  searchNext: HTMLButtonElement;
  searchStatus: HTMLElement;
}

/** What the rest of the app knows about a line, shown under the explanation. */
export interface LineContext {
  layerIndex?: number;
  layerZ?: number;
  /** Range of toolpath moves this line produced, [start, end). Empty when it moves nothing. */
  moveStart: number;
  moveEnd: number;
  feature?: string;
  /** Problems the analysis found on this line's moves. */
  issues?: readonly LineIssue[];
}

export interface LineIssue {
  /** IssueKind; picks the mark's colour in style.css. */
  kind: string;
  label: string;
}

export interface InspectorSource {
  lines: readonly string[];
  explain(lineIndex: number): LineExplanation;
  context(lineIndex: number): LineContext;
  /** Line differs from the file as loaded/saved — drawn with an "edited" gutter mark. */
  isEdited?(lineIndex: number): boolean;
  /** Line was added in the viewer (a stronger mark than edited). */
  isNew?(lineIndex: number): boolean;
  /** Problems on this line, worst first; empty or absent leaves it unmarked. */
  issues?(lineIndex: number): readonly LineIssue[];
}

export interface InspectorController {
  setSource(source: InspectorSource | null): void;
  /** Marks `lineIndex` as current and (optionally) scrolls it into view. Doesn't fire onSelect. */
  setCurrentLine(lineIndex: number, scroll: boolean): void;
  getCurrentLine(): number;
  /** Call after the panel is shown — a hidden list has no height to fill. */
  refresh(): void;
  /** The issues of some lines changed: repaints the rows in view and the detail pane, without scrolling. */
  issuesChanged(): void;
  /**
   * The source's lines changed in place (edited, inserted, removed): re-measure
   * and repaint without jumping to the top. `focusLine` becomes current.
   */
  linesChanged(focusLine: number): void;
  /** Repaints the detail pane, e.g. once a re-parse brings fresh line context. */
  refreshDetail(): void;
}

/** Must match `.inspector-row` height in style.css. */
const ROW_HEIGHT = 20;
const OVERSCAN = 12;

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (text: string): string => text.replace(/[&<>"]/g, (c) => ESCAPES[c]);

function codeHtml(raw: string): string {
  if (raw.length === 0) return '';
  return highlightLine(raw)
    .map((t) => (t.kind === 'space' ? esc(t.text) : `<span class="tok-${t.kind}">${esc(t.text)}</span>`))
    .join('');
}

const num = (n: number, digits = 3): string => String(Number(n.toFixed(digits)));

function modeChips(state: ModalState): string {
  const chips = [
    state.absolutePosition ? 'G90 absolute XYZ' : 'G91 relative XYZ',
    state.absoluteExtrusion ? 'M82 absolute E' : 'M83 relative E',
    state.unitsScale === 1 ? 'G21 mm' : 'G20 inch',
    `T${state.tool}`,
  ];
  if (state.nozzleTargetC !== undefined) chips.push(`Nozzle ${num(state.nozzleTargetC, 0)} °C`);
  if (state.bedTargetC !== undefined) chips.push(`Bed ${num(state.bedTargetC, 0)} °C`);
  chips.push(`Fan ${num((state.fanSpeed / 255) * 100, 0)} %`);
  return chips.map((c) => `<span class="mode-chip">${esc(c)}</span>`).join('');
}

function detailHtml(lineIndex: number, raw: string, ex: LineExplanation, ctx: LineContext): string {
  const parts: string[] = [];
  parts.push(
    `<header class="detail-header"><span class="detail-line">Line ${lineIndex + 1}</span>` +
      (ex.command ? `<span class="detail-command">${codeHtml(ex.command)}</span>` : '') +
      `<span class="detail-title">${esc(ex.title)}</span></header>`,
  );
  parts.push(`<pre class="detail-code">${codeHtml(raw) || '&nbsp;'}</pre>`);
  if (ctx.issues && ctx.issues.length > 0) {
    parts.push(
      `<ul class="detail-issues">${ctx.issues
        .map((i) => `<li><span class="issue-swatch" data-kind="${esc(i.kind)}"></span>${esc(i.label)}</li>`)
        .join('')}</ul>`,
    );
  }
  parts.push(`<p class="detail-description${ex.known ? '' : ' is-unknown'}">${esc(ex.description)}</p>`);

  if (ex.params.length > 0) {
    const rows = ex.params
      .map(
        (p) =>
          `<tr><td><span class="tok-param">${esc(p.letter)}</span></td>` +
          `<td class="param-value"><span class="tok-value">${esc(num(p.value, 5))}</span></td>` +
          `<td>${esc(p.meaning)}</td></tr>`,
      )
      .join('');
    parts.push(`<table class="detail-params"><thead><tr><th>Param</th><th>Value</th><th>Meaning</th></tr></thead><tbody>${rows}</tbody></table>`);
  }

  if (ex.effects.length > 0) {
    parts.push(`<ul class="detail-effects">${ex.effects.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`);
  }

  if (ex.comment !== null && ex.command !== null) {
    parts.push(`<p class="detail-comment"><span class="tok-comment">; ${esc(ex.comment)}</span></p>`);
  }

  const facts: string[] = [];
  if (ctx.layerIndex !== undefined) {
    facts.push(`Layer ${ctx.layerIndex + 1}${ctx.layerZ !== undefined ? ` (Z ${num(ctx.layerZ)} mm)` : ''}`);
  }
  if (ctx.feature) facts.push(`Feature: ${ctx.feature}`);
  const moveCount = ctx.moveEnd - ctx.moveStart;
  if (moveCount === 1) facts.push(`Toolpath point ${ctx.moveStart + 1}`);
  else if (moveCount > 1) facts.push(`Toolpath points ${ctx.moveStart + 1}–${ctx.moveEnd} (arc, ${moveCount} segments)`);
  if (facts.length > 0) parts.push(`<p class="detail-facts">${facts.map(esc).join(' · ')}</p>`);

  parts.push(`<div class="detail-modes" title="Machine state at the start of this line">${modeChips(ex.before)}</div>`);
  return parts.join('');
}

export function initInspector(
  elements: InspectorElements,
  onSelect: (lineIndex: number) => void,
  /** Fires whenever the current line changes, however it changed (-1 = none). */
  onCurrentChange?: (lineIndex: number) => void,
): InspectorController {
  const { list, detail, gotoForm, gotoInput, searchInput, searchPrev, searchNext, searchStatus } = elements;

  const spacer = document.createElement('div');
  spacer.className = 'inspector-spacer';
  const rows = document.createElement('div');
  rows.className = 'inspector-rows';
  list.replaceChildren(spacer, rows);

  let source: InspectorSource | null = null;
  let current = -1;
  let renderedFrom = -1;
  let renderedTo = -1;
  let frame = 0;

  function lineCount(): number {
    return source?.lines.length ?? 0;
  }

  function renderRows(force = false): void {
    const count = lineCount();
    const viewHeight = list.clientHeight;
    const from = Math.max(0, Math.floor(list.scrollTop / ROW_HEIGHT) - OVERSCAN);
    const to = Math.min(count, Math.ceil((list.scrollTop + viewHeight) / ROW_HEIGHT) + OVERSCAN);
    if (!force && from === renderedFrom && to === renderedTo) return;
    renderedFrom = from;
    renderedTo = to;

    const gutterDigits = String(count).length;
    const html: string[] = [];
    for (let i = from; i < to; i++) {
      const raw = source!.lines[i];
      const mark = source!.isNew?.(i) ? ' is-new' : source!.isEdited?.(i) ? ' is-edited' : '';
      const issues = source!.issues?.(i) ?? [];
      const issue =
        issues.length > 0 ? ` data-kind="${esc(issues[0].kind)}" title="${esc(issues.map((x) => x.label).join('\n'))}"` : '';
      html.push(
        `<div class="inspector-row${i === current ? ' is-current' : ''}${mark}${issue ? ' has-issue' : ''}"${issue} role="option" aria-selected="${i === current}" data-line="${i}" style="top:${i * ROW_HEIGHT}px">` +
          `<span class="ln" style="min-width:${gutterDigits + 1}ch">${i + 1}</span><span class="code">${codeHtml(raw)}</span></div>`,
      );
    }
    rows.innerHTML = html.join('');
  }

  function scheduleRender(): void {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      renderRows();
    });
  }

  function scrollToLine(lineIndex: number): void {
    const top = lineIndex * ROW_HEIGHT;
    const bottom = top + ROW_HEIGHT;
    const view = list.clientHeight;
    if (top < list.scrollTop || bottom > list.scrollTop + view) {
      // Land the line about a third of the way down, so there's context above and below.
      list.scrollTop = Math.max(0, top - view / 3);
    }
  }

  function renderDetail(): void {
    if (!source || current < 0) {
      detail.innerHTML = '<p class="panel-hint">Select a line to see what it does.</p>';
      return;
    }
    detail.innerHTML = detailHtml(current, source.lines[current], source.explain(current), source.context(current));
  }

  function setCurrentLine(lineIndex: number, scroll: boolean): void {
    if (!source) return;
    const clamped = Math.max(0, Math.min(lineIndex, lineCount() - 1));
    if (clamped === current) {
      if (scroll) scrollToLine(clamped);
      return;
    }
    current = clamped;
    if (scroll) scrollToLine(clamped);
    renderRows(true);
    renderDetail();
    onCurrentChange?.(current);
  }

  function select(lineIndex: number): void {
    if (!source || lineCount() === 0) return;
    setCurrentLine(lineIndex, true);
    onSelect(current);
  }

  list.addEventListener('scroll', scheduleRender, { passive: true });

  rows.addEventListener('click', (event) => {
    const row = (event.target as HTMLElement).closest<HTMLElement>('.inspector-row');
    if (!row) return;
    list.focus({ preventScroll: true });
    select(Number(row.dataset.line));
  });

  list.addEventListener('keydown', (event) => {
    const page = Math.max(1, Math.floor(list.clientHeight / ROW_HEIGHT) - 1);
    const moves: Record<string, number> = {
      ArrowDown: 1,
      ArrowUp: -1,
      PageDown: page,
      PageUp: -page,
      Home: -Infinity,
      End: Infinity,
    };
    const delta = moves[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    const base = current < 0 ? 0 : current;
    select(Number.isFinite(delta) ? base + delta : delta < 0 ? 0 : lineCount() - 1);
  });

  gotoForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const line = Math.round(Number(gotoInput.value));
    if (!Number.isFinite(line) || line < 1) return;
    select(line - 1);
  });

  function find(direction: 1 | -1): void {
    const query = searchInput.value.trim().toLowerCase();
    if (!source || query.length === 0) {
      searchStatus.textContent = '';
      return;
    }
    const count = lineCount();
    const start = current < 0 ? (direction === 1 ? -1 : count) : current;
    for (let step = 1; step <= count; step++) {
      const i = (((start + direction * step) % count) + count) % count;
      if (source.lines[i].toLowerCase().includes(query)) {
        searchStatus.textContent = `Line ${i + 1}`;
        select(i);
        return;
      }
    }
    searchStatus.textContent = 'No match';
  }

  searchInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    find(event.shiftKey ? -1 : 1);
  });
  searchInput.addEventListener('input', () => {
    searchStatus.textContent = '';
  });
  searchPrev.addEventListener('click', () => find(-1));
  searchNext.addEventListener('click', () => find(1));

  function setSource(next: InspectorSource | null): void {
    source = next;
    current = -1;
    spacer.style.height = `${lineCount() * ROW_HEIGHT}px`;
    gotoInput.max = String(lineCount());
    gotoInput.placeholder = lineCount() > 0 ? `1–${lineCount()}` : 'Line';
    searchStatus.textContent = '';
    list.scrollTop = 0;
    renderRows(true);
    renderDetail();
    onCurrentChange?.(current);
  }

  function linesChanged(focusLine: number): void {
    if (!source) return;
    spacer.style.height = `${lineCount() * ROW_HEIGHT}px`;
    gotoInput.max = String(lineCount());
    gotoInput.placeholder = lineCount() > 0 ? `1–${lineCount()}` : 'Line';
    current = Math.max(0, Math.min(focusLine, lineCount() - 1));
    scrollToLine(current);
    renderRows(true);
    renderDetail();
    onCurrentChange?.(current);
  }

  function refresh(): void {
    renderRows(true);
    if (current >= 0) scrollToLine(current);
  }

  function issuesChanged(): void {
    if (!source) return;
    renderRows(true);
    renderDetail();
  }

  renderDetail();

  return {
    setSource,
    setCurrentLine,
    getCurrentLine: () => current,
    refresh,
    issuesChanged,
    linesChanged,
    refreshDetail: renderDetail,
  };
}
