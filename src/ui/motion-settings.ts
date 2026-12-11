import { DEFAULT_MOTION_SETTINGS, type MotionSettings } from '../analysis';

/**
 * The "firmware defaults" used for time estimation and smooth playback
 * (see src/analysis/timing.ts): number inputs in the Settings panel, saved in
 * localStorage. A file's own F words always win over the default feed rate;
 * the rest (acceleration, max speed, cornering) stand in for what the
 * printer's firmware would apply.
 */

const STORAGE_KEY = 'gcode-review-motion-settings';

/** Input element id for each setting, in the order they appear. */
export const MOTION_SETTING_INPUTS: Record<keyof MotionSettings, string> = {
  defaultFeedrateMmMin: 'motion-default-feed',
  maxSpeedMmS: 'motion-max-speed',
  accelerationMmS2: 'motion-acceleration',
  junctionDeviationMm: 'motion-junction-deviation',
  speedFactorPct: 'motion-speed-factor',
};

export function loadMotionSettings(): MotionSettings {
  const settings = { ...DEFAULT_MOTION_SETTINGS };
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Record<keyof MotionSettings, unknown>>;
    for (const key of Object.keys(settings) as Array<keyof MotionSettings>) {
      const value = stored[key];
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) settings[key] = value;
    }
  } catch {
    // Unreadable: defaults.
  }
  return settings;
}

function saveMotionSettings(settings: MotionSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable.
  }
}

/**
 * Fills the inputs from saved settings and calls `onChange` with the full set
 * whenever one of them is edited to a valid value. The reset button restores
 * the built-in defaults.
 */
export function initMotionSettings(
  root: ParentNode,
  resetButton: HTMLButtonElement,
  onChange: (settings: MotionSettings) => void,
): MotionSettings {
  let settings = loadMotionSettings();
  const inputs = new Map<keyof MotionSettings, HTMLInputElement>();
  for (const [key, id] of Object.entries(MOTION_SETTING_INPUTS) as Array<[keyof MotionSettings, string]>) {
    const input = root.querySelector<HTMLInputElement>(`#${id}`);
    if (!input) continue;
    inputs.set(key, input);
    input.value = String(settings[key]);
    input.addEventListener('change', () => {
      const value = Number(input.value);
      if (!Number.isFinite(value) || value <= 0) {
        input.value = String(settings[key]); // reject and restore
        return;
      }
      settings = { ...settings, [key]: value };
      saveMotionSettings(settings);
      onChange(settings);
    });
  }
  resetButton.addEventListener('click', () => {
    settings = { ...DEFAULT_MOTION_SETTINGS };
    for (const [key, input] of inputs) input.value = String(settings[key]);
    saveMotionSettings(settings);
    onChange(settings);
  });
  return settings;
}
