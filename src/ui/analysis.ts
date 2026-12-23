import type { AnalysisReport, CollisionReport, Issue, IssueGroup, SupportReport } from '../analysis';
import { escapeHtml, formatDistance } from './html';

export type AnalysisStatus =
  | { state: 'idle' }
  | { state: 'running' }
  | { state: 'error'; message: string }
  | { state: 'ready'; report: AnalysisReport };

/** Issue rows to list per group before collapsing into "and N more". */
const ROWS_PER_GROUP = 5;

/**
 * Renders the analysis results. Issue rows are buttons carrying their layer
 * index in a data attribute; the caller listens on the container and jumps
 * the scrubber there.
 */
export function renderAnalysisPanel(container: HTMLElement, status: AnalysisStatus): void {
  if (status.state === 'idle') {
    container.innerHTML = '<p class="panel-hint">Load a file to run the checks.</p>';
    return;
  }
  if (status.state === 'running') {
    container.innerHTML = '<p class="panel-hint">Checking toolpath&hellip;</p>';
    return;
  }
  if (status.state === 'error') {
    container.innerHTML = `<p class="sidebar-warning">${escapeHtml(status.message)}</p>`;
    return;
  }

  const { report } = status;
  const summary = `
    <dl class="stats compact">
      <div class="stat"><dt>Extruded path</dt><dd>${formatDistance(report.summary.extrusionDistanceMm)}</dd></div>
      <div class="stat"><dt>Travel path</dt><dd>${formatDistance(report.summary.travelDistanceMm)}</dd></div>
    </dl>`;

  if (report.totalIssues === 0) {
    container.innerHTML = `${summary}<p class="panel-ok">No out-of-volume moves found${
      report.volumeName ? ` for the ${escapeHtml(report.volumeName)}` : ''
    }.</p>${caveat()}`;
    return;
  }

  const groups = renderGroups(report.groups);

  const truncated = report.truncated
    ? '<p class="panel-hint">Scan stopped at its work limit — counts are a lower bound.</p>'
    : '';

  container.innerHTML = `${summary}${groups}${truncated}${caveat()}`;
}

/** Issue groups as headed lists of jump-to-layer buttons. */
function renderGroups(groups: IssueGroup[]): string {
  return groups
    .map((group) => {
      const rows = group.issues.slice(0, ROWS_PER_GROUP).map((issue, i) => issueRow(issue, i)).join('');
      const hidden = group.count - Math.min(group.issues.length, ROWS_PER_GROUP);
      const more = hidden > 0 ? `<li class="issue-more">and ${hidden.toLocaleString()} more</li>` : '';
      return `
        <section class="issue-group" data-kind="${escapeHtml(group.kind)}">
          <h3><span class="issue-swatch" data-kind="${escapeHtml(group.kind)}"></span>${escapeHtml(
            group.label,
          )} <span class="issue-count">${group.count.toLocaleString()}</span></h3>
          <ul class="issue-list">${rows}${more}</ul>
        </section>`;
    })
    .join('');
}

export type SupportStatus =
  | { state: 'idle' }
  | { state: 'running'; profileName: string }
  | { state: 'error'; message: string }
  | { state: 'ready'; report: SupportReport };

/** Legend rows for the Support colour mode, in SupportClass order (skipping None). */
const SUPPORT_LEGEND = [
  { cls: 1, label: 'Supported' },
  { cls: 2, label: 'Near the limit' },
  { cls: 3, label: 'Bridge within limit' },
  { cls: 4, label: 'Steep overhang' },
  { cls: 5, label: 'Bridge too long' },
  { cls: 6, label: 'Unsupported' },
];

/**
 * Overhang / bridge / unsupported results for the chosen material, with a
 * colour legend matching "Colour by: Support". `classColors` are CSS colours
 * indexed by SupportClass.
 */
export function renderSupportPanel(container: HTMLElement, status: SupportStatus, classColors: string[]): void {
  if (status.state === 'idle') {
    container.innerHTML = '<p class="panel-hint">Load a file to check overhangs and bridges.</p>';
    return;
  }
  if (status.state === 'running') {
    container.innerHTML = `<p class="panel-hint">Checking beads against the ${escapeHtml(status.profileName)} limits&hellip;</p>`;
    return;
  }
  if (status.state === 'error') {
    container.innerHTML = `<p class="sidebar-warning">${escapeHtml(status.message)}</p>`;
    return;
  }

  const { report } = status;
  const { stats, profile } = report;
  const pct = (mm: number) => (stats.extrudedMm > 0 ? (mm / stats.extrudedMm) * 100 : 0);
  const lengthFor: Record<number, number> = {
    1: stats.okMm,
    2: stats.nearLimitMm,
    3: stats.bridgeMm,
    4: stats.steepMm,
    5: stats.longBridgeMm,
    6: stats.unsupportedMm,
  };
  const legend = SUPPORT_LEGEND.map(
    ({ cls, label }) => `
      <li><span class="legend-swatch" style="background:${escapeHtml(classColors[cls] ?? '#888')}"></span>${label}
        <span class="legend-value">${pct(lengthFor[cls]).toFixed(1)}%</span></li>`,
  ).join('');

  const limits = `${profile.maxOverhangDeg}° overhang · ${profile.maxBridgeMm} mm bridge · ${profile.maxUnsupportedMm} mm unsupported`;
  const warnings = report.warnings.map((w) => `<p class="sidebar-warning">${escapeHtml(w)}</p>`).join('');
  const summary = `
    <p class="panel-hint">${escapeHtml(profile.name)}: ${escapeHtml(limits)}, bead ${report.beadWidthMm.toFixed(2)} mm.</p>
    ${warnings}
    <dl class="stats compact">
      <div class="stat"><dt>Steepest overhang</dt><dd>${stats.maxOverhangDeg.toFixed(1)}°</dd></div>
      <div class="stat"><dt>Bridges (longest)</dt><dd>${stats.bridgeCount.toLocaleString()} (${formatDistance(
        stats.longestBridgeMm,
      )})</dd></div>
    </dl>
    <ul class="support-legend" title="Share of the extruded length. Colour by: Support paints the model with these colours.">${legend}</ul>
    <button type="button" class="panel-action" data-action="color-by-support">Colour model by support</button>`;

  const coarse = report.coarsened
    ? '<p class="panel-hint">Large file: sampled more coarsely than one point per half bead to stay fast.</p>'
    : '';
  const body =
    report.groups.length === 0
      ? `<p class="panel-ok">Every bead is supported within the ${escapeHtml(profile.name)} limits.</p>`
      : renderGroups(report.groups);
  container.innerHTML = `${summary}${body}${coarse}`;
}

export type CollisionStatus =
  | { state: 'idle' }
  | { state: 'running' }
  | { state: 'error'; message: string }
  | { state: 'ready'; report: CollisionReport };

/** On-demand collision results. Idle shows what the check does and that it has to be asked for. */
export function renderCollisionPanel(container: HTMLElement, status: CollisionStatus): void {
  if (status.state === 'idle') {
    container.innerHTML =
      '<p class="panel-hint">Not run yet: the nozzle against taller printed material, travel moves through the current layer, and beads crossing beads. Press <b>Check</b>; it can take a few seconds on large files.</p>';
    return;
  }
  if (status.state === 'running') {
    container.innerHTML = '<p class="panel-hint">Checking for collisions&hellip;</p>';
    return;
  }
  if (status.state === 'error') {
    container.innerHTML = `<p class="sidebar-warning">${escapeHtml(status.message)}</p>`;
    return;
  }
  const { report } = status;
  const duration =
    report.durationMs < 1000 ? `${Math.round(report.durationMs)} ms` : `${(report.durationMs / 1000).toFixed(1)} s`;
  const took = `<p class="panel-hint">Nozzle clearance ${report.nozzleClearanceMm} mm · ${duration}</p>`;
  const truncated = report.truncated
    ? '<p class="panel-hint">Scan stopped at its work limit — counts are a lower bound.</p>'
    : '';
  if (report.totalIssues === 0) {
    container.innerHTML = `<p class="panel-ok">No collisions found.</p>${took}${truncated}`;
    return;
  }
  container.innerHTML = `${renderGroups(report.groups)}${took}${truncated}`;
}

/**
 * Dims the listed issues that are outside the slice on screen. `isShown` gets
 * the issue's kind and its index in that group's `issues`.
 */
export function markShownIssues(container: HTMLElement, isShown: (kind: string, index: number) => boolean): void {
  for (const row of container.querySelectorAll<HTMLElement>('.issue-row')) {
    const kind = row.closest<HTMLElement>('.issue-group')?.dataset.kind ?? '';
    const hidden = !isShown(kind, Number(row.dataset.index));
    row.classList.toggle('is-outside', hidden);
    row.title = hidden ? 'Not in the layers shown. Click to go there.' : 'Go to this layer and G-code line';
  }
}

/** Number of problems next to a section title: hidden until a check has run, green 0 when it found none. */
export function renderCount(badge: HTMLElement, count: number | null): void {
  badge.hidden = count === null;
  badge.textContent = count === null ? '' : count.toLocaleString();
  badge.classList.toggle('is-clear', count === 0);
}

function issueRow(issue: Issue, index: number): string {
  return `<li><button type="button" class="issue-row" data-index="${index}" data-layer="${issue.layerIndex}" data-move="${issue.moveIndex}">${escapeHtml(
    issue.message,
  )}</button></li>`;
}

function caveat(): string {
  return `<p class="panel-hint">Checks cover the toolpath and the selected build volume only — not gantry, ducts or clips.</p>`;
}
