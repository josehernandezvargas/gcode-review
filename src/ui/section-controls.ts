/**
 * Section cut and spread layers in the Display panel. Unlike the render mode
 * next to them these are ways of looking into one print, not preferences, so
 * they aren't saved and a new file starts whole again.
 */

export interface SectionElements {
  axis: HTMLSelectElement;
  /** Shown only while there is a cut. */
  positionRow: HTMLElement;
  position: HTMLInputElement;
  positionLabel: HTMLElement;
  flip: HTMLInputElement;
  flipRow: HTMLElement;
  spread: HTMLInputElement;
  spreadLabel: HTMLElement;
}

export interface SectionState {
  /** `off`, `x`, `y` or `z`. */
  axis: string;
  /** G-code mm along the axis. */
  position: number;
  flip: boolean;
  /** Extra gap between layers, % of the layer spacing. */
  spreadPct: number;
}

export type AxisRanges = Record<'x' | 'y' | 'z', { min: number; max: number }>;

export interface SectionControls {
  getState(): SectionState;
  /** Limits of the position slider for each axis. Keeps a cut that is still inside them (a re-parse after an edit). */
  setRanges(ranges: AxisRanges): void;
  closeSpread(): void;
  /** No cut, no spread, cut positions back to the middle. */
  reset(): void;
}

/** A slider step that gives a few hundred stops over the span, as a round number. */
export function sliderStep(span: number): number {
  if (!(span > 0)) return 0.01;
  return Math.min(10, Math.max(0.01, 10 ** Math.floor(Math.log10(span / 200))));
}

export function initSectionControls(el: SectionElements, onChange: (state: SectionState) => void): SectionControls {
  let ranges: AxisRanges | null = null;
  /** Each axis remembers where its cut was. */
  const positions: Partial<Record<string, number>> = {};

  function getState(): SectionState {
    return {
      axis: el.axis.value,
      position: Number(el.position.value),
      flip: el.flip.checked,
      spreadPct: Number(el.spread.value),
    };
  }

  function render(): void {
    const { axis, position, spreadPct } = getState();
    el.positionRow.hidden = el.flipRow.hidden = axis === 'off';
    el.positionLabel.textContent = `${Number(position.toFixed(2))} mm`;
    el.spreadLabel.textContent = `${spreadPct}%`;
  }

  /** Points the position slider at the chosen axis. */
  function syncSlider(): void {
    const range = ranges?.[el.axis.value as keyof AxisRanges];
    if (range) {
      const step = sliderStep(range.max - range.min);
      const min = Math.floor(range.min / step) * step;
      const max = Math.ceil(range.max / step) * step;
      el.position.step = String(step);
      // Wide limits first: an input clamps its value to whatever they are now.
      el.position.min = String(Number(min.toFixed(4)));
      el.position.max = String(Number(max.toFixed(4)));
      const saved = positions[el.axis.value];
      const inside = saved !== undefined && saved >= min && saved <= max;
      el.position.value = String(inside ? saved : (min + max) / 2);
    }
    render();
  }

  function changed(): void {
    render();
    onChange(getState());
  }

  el.axis.addEventListener('change', () => {
    syncSlider();
    changed();
  });
  el.position.addEventListener('input', () => {
    positions[el.axis.value] = Number(el.position.value);
    changed();
  });
  el.flip.addEventListener('change', changed);
  el.spread.addEventListener('input', changed);
  render();

  return {
    getState,
    setRanges(next) {
      ranges = next;
      syncSlider();
      onChange(getState());
    },
    closeSpread() {
      if (el.spread.value === '0') return;
      el.spread.value = '0';
      changed();
    },
    reset() {
      for (const axis of Object.keys(positions)) delete positions[axis];
      el.axis.value = 'off';
      el.flip.checked = false;
      el.spread.value = '0';
      changed();
    },
  };
}
