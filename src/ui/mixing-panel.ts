import type { MixingData } from '../parser';
import type { MixLagStats } from '../analysis';
import { escapeHtml } from './html';

export interface MixingPanelState {
  data: MixingData;
  names: [string, string];
  colors: [string, string];
  stats: MixLagStats;
  /** Model delay and the file's compensation, E units. */
  delayE: number;
  compensationE: number;
  smearPct: number;
  /** Range of the commanded share of B. */
  minShare: number;
  maxShare: number;
  /** CSS stops of the deviation scale (green, yellow, red). */
  deviationStops: string[];
  /** Current colour mode, so the matching button reads as pressed. */
  colorMode: string;
}

const pct = (share: number) => `${(share * 100).toFixed(1)}%`;
const fmt = (n: number, digits = 0) => Number(n.toFixed(digits)).toLocaleString();

/**
 * Details → Mixing: the two materials and how much of each the file uses,
 * the commanded mix range, the lag model's settings and how far the
 * predicted nozzle output is from the intended mix. Buttons carry
 * `data-action="color-by-mix"` and the colour mode in `data-mode`.
 */
export function renderMixingPanel(container: HTMLElement, state: MixingPanelState | null): void {
  if (!state) {
    container.innerHTML = '';
    return;
  }
  const { data, names, colors, stats } = state;
  const total = data.totalA + data.totalB;
  const mm = (e: number) => (data.ePerMm > 0 ? ` ≈ ${fmt(e / data.ePerMm, 1)} mm` : '');
  const material = (i: 0 | 1, amount: number) => `
    <li><span class="legend-swatch" style="background:${escapeHtml(colors[i])}"></span>${escapeHtml(names[i])}
      <span class="legend-value">${fmt(amount)} E · ${pct(total > 0 ? amount / total : 0)}</span></li>`;

  const gradient = `linear-gradient(90deg, ${colors[0]}, ${colors[1]})`;
  const deviationGradient = `linear-gradient(90deg, ${state.deviationStops.join(', ')})`;
  const button = (mode: string, label: string, title: string) =>
    `<button type="button" class="panel-action${state.colorMode === mode ? ' active' : ''}" data-action="color-by-mix" data-mode="${mode}" title="${escapeHtml(title)}">${label}</button>`;

  const model =
    state.delayE > 0
      ? `<dl class="stats compact">
          <div class="stat"><dt>Mixing delay</dt><dd>${fmt(state.delayE)} E${mm(state.delayE)}, ${state.smearPct}% blend</dd></div>
          <div class="stat"><dt>Off by &gt;10 pts</dt><dd>${pct(stats.offShare)} of material</dd></div>
          <div class="stat"><dt>Mean / max off</dt><dd>${(stats.meanDeviation * 100).toFixed(1)} / ${(stats.maxDeviation * 100).toFixed(0)} pts</dd></div>
        </dl>`
      : '<p class="panel-hint">Drag the mixing delay above to shift the colours to where each mix actually comes out.</p>';

  container.innerHTML = `
    <ul class="support-legend" title="Material pushed by each drive over the whole file">${material(0, data.totalA)}${material(1, data.totalB)}</ul>
    <div class="mix-scale" title="Share of ${escapeHtml(names[1])}: 0% = all ${escapeHtml(names[0])}, 100% = all ${escapeHtml(names[1])}">
      <span class="mix-scale-bar" style="background:${gradient}"></span>
      <span class="mix-scale-labels"><span>0%</span><span>share of ${escapeHtml(names[1])}</span><span>100%</span></span>
    </div>
    <dl class="stats compact">
      <div class="stat"><dt>Commanded mix</dt><dd>${pct(state.minShare)} – ${pct(state.maxShare)} ${escapeHtml(names[1])}</dd></div>
      <div class="stat"><dt>Compensation in file</dt><dd>${fmt(state.compensationE)} E${mm(state.compensationE)}</dd></div>
    </dl>
    ${model}
    <div class="mix-scale" title="Deviation of the predicted nozzle mix from the intended mix">
      <span class="mix-scale-bar" style="background:${deviationGradient}"></span>
      <span class="mix-scale-labels"><span>on target</span><span>10 pts</span><span>≥20 pts off</span></span>
    </div>
    <div class="mix-actions">
      ${button('mix-nozzle', 'With delay', 'Colour by the mix that comes out of the nozzle, shifted by the mixing delay')}
      ${button('mix', 'As commanded', 'Colour by the mix each move commands, without the delay')}
      ${button('mix-deviation', 'Deviation', 'Colour by how far the nozzle mix is from the intended mix')}
    </div>`;
}
