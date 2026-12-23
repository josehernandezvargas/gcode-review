/**
 * Click-to-type values: the number shown beside a slider is a button, and
 * clicking it swaps in a text field. Enter or leaving the field applies the
 * value, Esc puts the old one back.
 */

/** Reads what someone types into a value field: `0.45`, `0,45`, `45 %`, `12 / 300`. Null when there's no number. */
export function parseTypedNumber(text: string): number | null {
  const match = /[-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+)/.exec(text);
  if (!match) return null;
  const value = Number(match[0].replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

export interface EditableValue {
  /** Number to start editing from, as shown to the user. */
  get(): number;
  /** Applies a typed number (already within min–max). */
  set(value: number): void;
  range(): { min: number; max: number };
  label: string;
}

/** Makes `button` (which shows a value) editable in place. */
export function makeEditable(button: HTMLButtonElement, value: EditableValue): void {
  button.title = 'Click to type a value';
  button.addEventListener('click', (event) => {
    event.preventDefault();
    if (button.hidden || button.disabled) return;
    const { min, max } = value.range();
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.className = 'range-input';
    input.value = String(value.get());
    input.title = `${min} – ${max}`;
    input.setAttribute('aria-label', `${value.label}, ${min} to ${max}`);
    button.hidden = true;
    button.after(input);
    input.focus();
    input.select();

    let done = false;
    const finish = (apply: boolean, refocus: boolean): void => {
      if (done) return;
      done = true;
      const typed = apply && input.value !== input.defaultValue ? parseTypedNumber(input.value) : null;
      input.remove();
      button.hidden = false;
      if (typed !== null) value.set(Math.min(max, Math.max(min, typed)));
      if (refocus) button.focus();
    };
    input.defaultValue = input.value;
    input.addEventListener('blur', () => finish(true, false));
    input.addEventListener('keydown', (e) => {
      e.stopPropagation(); // typing is never a viewer shortcut
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true, true);
      } else if (e.key === 'Escape') {
        finish(false, true);
      }
    });
    // The value sits inside the slider's <label>: a click in the field must not move focus to the slider.
    input.addEventListener('click', (e) => e.preventDefault());
  });
}

/**
 * Wires every `<button class="range-value" data-slider="id">` under `root` to
 * its slider. A typed value goes through the slider's own `input` and `change`
 * events, so whatever listens to dragging handles typing too. `data-offset`
 * is added for display (a 0-based layer index shown as layer 1).
 */
export function initSliderValues(root: ParentNode): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>('button.range-value[data-slider]')) {
    const slider = document.getElementById(button.dataset.slider!) as HTMLInputElement | null;
    if (!slider) continue;
    const offset = Number(button.dataset.offset ?? 0);
    const label = slider.closest('label')?.firstChild?.textContent?.trim() || 'Value';
    makeEditable(button, {
      label,
      get: () => Number(slider.value) + offset,
      set(value) {
        slider.value = String(value - offset);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        slider.dispatchEvent(new Event('change', { bubbles: true }));
      },
      range: () => ({ min: Number(slider.min) + offset, max: Number(slider.max) + offset }),
    });
  }
}
