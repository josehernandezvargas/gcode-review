/**
 * Settings → Mixing: how a two-material mixing-extruder file is drawn and
 * interpreted. Material names and colours (the mix is drawn as their blend),
 * and the lag model that predicts what leaves the nozzle: the delay volume
 * between mixer and nozzle exit, how much of it blends, and the look-ahead
 * the exporter already applied. See docs/mixing.md and src/analysis/mixing.ts.
 *
 * Names, colours, delay and smear are saved in localStorage. The file's own
 * compensation is per file: it is filled in from the header on every load
 * and can be edited to try another value.
 */

export type DelayUnit = 'e' | 'mm';

export interface MixingSettings {
  nameA: string;
  nameB: string;
  colorA: string;
  colorB: string;
  /** Delay volume, in `delayUnit`. */
  delay: number;
  /** `e`: material units, as the file's E words. `mm`: path length at the file's E per mm. */
  delayUnit: DelayUnit;
  /** Share of the delay volume that blends (stirred chamber), %. 0 = the colours just shift. */
  smearPct: number;
}

/**
 * Stored settings format. Version 2 made blend default to 0, so the delay
 * is a plain shift of the colours; older saved blends are dropped.
 */
const SETTINGS_VERSION = 2;

export interface MixingElements {
  nameA: HTMLInputElement;
  nameB: HTMLInputElement;
  colorA: HTMLInputElement;
  colorB: HTMLInputElement;
  delay: HTMLInputElement;
  delayUnit: HTMLSelectElement;
  delayHint: HTMLElement;
  smear: HTMLInputElement;
  smearLabel: HTMLElement;
  compensation: HTMLInputElement;
  compensationHint: HTMLElement;
  /** Details → Mixing: the delay as a slider in mm of bead, with its value button and a hint line. */
  quickDelay: HTMLInputElement;
  quickDelayLabel: HTMLElement;
  quickDelayHint: HTMLElement;
  swap: HTMLButtonElement;
  reset: HTMLButtonElement;
}

export interface MixingController {
  getSettings(): MixingSettings;
  /** Look-ahead the exporter applied, E units (from the file or as edited). */
  getCompensation(): number;
  /** New file: its declared compensation and E per mm (for mm ⇄ E), and default names from its header. */
  setFile(file: { compensation: number; ePerMm: number; labels: [string, string]; names: [string?, string?] } | null): void;
  /** Delay in E units, whatever unit it was entered in. */
  delayInE(): number;
  /** Delay as mm of bead, at the file's E per mm. */
  delayMm(): number;
}

const STORAGE_KEY = 'gcode-review-mixing';
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function defaultMixingSettings(colors: { a: string; b: string }): MixingSettings {
  return { nameA: '', nameB: '', colorA: colors.a, colorB: colors.b, delay: 0, delayUnit: 'mm', smearPct: 0 };
}

export function sanitizeMixingSettings(stored: unknown, colors: { a: string; b: string }): MixingSettings {
  const settings = defaultMixingSettings(colors);
  if (!stored || typeof stored !== 'object') return settings;
  const s = stored as Partial<Record<keyof MixingSettings, unknown>>;
  const text = (v: unknown) => typeof v === 'string' && v.length <= 60;
  if (text(s.nameA)) settings.nameA = s.nameA as string;
  if (text(s.nameB)) settings.nameB = s.nameB as string;
  if (typeof s.colorA === 'string' && HEX_COLOR.test(s.colorA)) settings.colorA = s.colorA;
  if (typeof s.colorB === 'string' && HEX_COLOR.test(s.colorB)) settings.colorB = s.colorB;
  if (typeof s.delay === 'number' && Number.isFinite(s.delay) && s.delay >= 0) settings.delay = s.delay;
  if (s.delayUnit === 'e' || s.delayUnit === 'mm') settings.delayUnit = s.delayUnit;
  const current = (stored as { version?: unknown }).version === SETTINGS_VERSION;
  if (current && typeof s.smearPct === 'number' && Number.isFinite(s.smearPct) && s.smearPct >= 0 && s.smearPct <= 100) {
    settings.smearPct = s.smearPct;
  }
  return settings;
}

function load(colors: { a: string; b: string }): MixingSettings {
  try {
    return sanitizeMixingSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'), colors);
  } catch {
    return defaultMixingSettings(colors);
  }
}

function save(settings: MixingSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...settings, version: SETTINGS_VERSION }));
  } catch {
    // Storage unavailable: the choice just won't persist.
  }
}

const fmt = (n: number, digits = 1) => String(Number(n.toFixed(digits)));

/**
 * Fills the inputs from saved settings and calls `onChange` after every edit.
 * `colorsOnly` is true when only names/colours changed, so the caller can skip
 * re-running the lag model.
 */
export function initMixingSettings(
  el: MixingElements,
  defaultColors: { a: string; b: string },
  onChange: (settings: MixingSettings, colorsOnly: boolean) => void,
): MixingController {
  let settings = load(defaultColors);
  let compensation = 0;
  let declaredCompensation = 0;
  let ePerMm = 0;
  let labels: [string, string] = ['A', 'B'];

  function delayInE(): number {
    return settings.delayUnit === 'mm' ? settings.delay * (ePerMm || 1) : settings.delay;
  }

  function delayMm(): number {
    return settings.delayUnit === 'mm' ? settings.delay : settings.delay / (ePerMm || 1);
  }

  function render(): void {
    el.nameA.value = settings.nameA;
    el.nameB.value = settings.nameB;
    el.nameA.placeholder = `Material ${labels[0]}`;
    el.nameB.placeholder = `Material ${labels[1]}`;
    el.colorA.value = settings.colorA;
    el.colorB.value = settings.colorB;
    el.delay.value = String(settings.delay);
    el.delayUnit.value = settings.delayUnit;
    el.smear.value = String(settings.smearPct);
    el.smearLabel.textContent = `${settings.smearPct}%`;
    el.compensation.value = String(compensation);
    const mm = delayMm();
    if (document.activeElement !== el.quickDelay) {
      // Long delays stretch the slider rather than being clipped by it.
      if (mm > Number(el.quickDelay.max)) el.quickDelay.max = String(Math.ceil(mm / 100) * 100);
      el.quickDelay.value = String(Math.round(mm));
    }
    el.quickDelayLabel.textContent = `${fmt(mm, 0)} mm`;
    el.quickDelayHint.textContent =
      mm > 0
        ? `≈ ${fmt(delayInE(), 0)} E. The first ${fmt(mm, 0)} mm repeat the starting colour (material already in the nozzle).`
        : '';
    if (ePerMm > 0) {
      el.delayHint.textContent =
        settings.delayUnit === 'mm' ? `= ${fmt(delayInE(), 0)} E` : `≈ ${fmt(settings.delay / ePerMm)} mm of bead`;
      el.compensationHint.textContent = `E ≈ ${fmt(compensation / ePerMm)} mm${
        compensation === declaredCompensation ? ' (from file)' : ` (file: ${fmt(declaredCompensation, 0)})`
      }`;
    } else {
      el.delayHint.textContent = '';
      el.compensationHint.textContent = 'E';
    }
  }

  function update(patch: Partial<MixingSettings>, colorsOnly = false): void {
    settings = { ...settings, ...patch };
    render();
    save(settings);
    onChange(settings, colorsOnly);
  }

  el.nameA.addEventListener('input', () => update({ nameA: el.nameA.value.slice(0, 60) }, true));
  el.nameB.addEventListener('input', () => update({ nameB: el.nameB.value.slice(0, 60) }, true));
  el.colorA.addEventListener('input', () => update({ colorA: el.colorA.value }, true));
  el.colorB.addEventListener('input', () => update({ colorB: el.colorB.value }, true));
  el.delay.addEventListener('change', () => {
    const value = Number(el.delay.value);
    if (!Number.isFinite(value) || value < 0) {
      render();
      return;
    }
    update({ delay: value });
  });
  el.delayUnit.addEventListener('change', () => {
    // Keep the same physical delay when switching units.
    const unit = el.delayUnit.value === 'mm' ? 'mm' : 'e';
    if (unit === settings.delayUnit) return;
    const e = delayInE();
    const factor = ePerMm || 1;
    update({ delayUnit: unit, delay: Number((unit === 'mm' ? e / factor : e).toFixed(unit === 'mm' ? 1 : 0)) });
  });
  // The quick slider is in mm of bead; the setting keeps whatever unit it was entered in.
  el.quickDelay.addEventListener('input', () => {
    const mm = Number(el.quickDelay.value);
    if (!Number.isFinite(mm) || mm < 0) return;
    update({ delay: settings.delayUnit === 'mm' ? mm : Math.round(mm * (ePerMm || 1)) });
  });
  el.smear.addEventListener('input', () => update({ smearPct: Number(el.smear.value) }));
  el.compensation.addEventListener('change', () => {
    const value = Number(el.compensation.value);
    if (Number.isFinite(value) && value >= 0) compensation = value;
    render();
    onChange(settings, false);
  });
  el.swap.addEventListener('click', () =>
    update({ nameA: settings.nameB, nameB: settings.nameA, colorA: settings.colorB, colorB: settings.colorA }, true),
  );
  el.reset.addEventListener('click', () => {
    compensation = declaredCompensation;
    update(defaultMixingSettings(defaultColors));
  });

  render();

  return {
    getSettings: () => settings,
    getCompensation: () => compensation,
    delayInE,
    delayMm,
    setFile(file) {
      declaredCompensation = file?.compensation ?? 0;
      compensation = declaredCompensation;
      ePerMm = file?.ePerMm ?? 0;
      labels = file?.labels ?? ['A', 'B'];
      render();
      // Names the file declares show in empty name fields (not saved: they belong to the file).
      if (file) {
        if (!settings.nameA && file.names[0]) el.nameA.placeholder = file.names[0];
        if (!settings.nameB && file.names[1]) el.nameB.placeholder = file.names[1];
      }
    },
  };
}
