import {
  MATERIAL_PROFILES,
  DEFAULT_PROFILE_ID,
  PROFILE_FIELD_LIMITS,
  applyProfileOverrides,
  getMaterialProfile,
  type MaterialProfile,
  type ProfileNumberField,
} from '../analysis';

/**
 * Settings → Print analysis: which material profile the support and
 * collision analysis use, and the user's edits to its limits. Edits are
 * stored per profile, so switching PLA → clay → PLA keeps both sets.
 */

const STORAGE_KEY = 'gcode-review-material-profiles';

interface StoredMaterialSettings {
  profileId: string;
  /** Per profile id: only the values the user changed from the guideline. */
  overrides: Record<string, Partial<MaterialProfile>>;
}

export interface MaterialSettingsElements {
  profile: HTMLSelectElement;
  /** One number input per editable limit. */
  fields: Record<ProfileNumberField, HTMLInputElement>;
  beadMin: HTMLInputElement;
  beadMax: HTMLInputElement;
  layerMin: HTMLInputElement;
  layerMax: HTMLInputElement;
  reset: HTMLButtonElement;
}

export interface MaterialSettingsController {
  /** The selected profile with the user's edits applied. */
  getProfile(): MaterialProfile;
  /** Switches profile (e.g. to the one a file declares) and notifies. */
  setProfileId(id: string): void;
}

function load(): StoredMaterialSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<StoredMaterialSettings>;
    const profileId = MATERIAL_PROFILES.some((p) => p.id === raw.profileId) ? raw.profileId! : DEFAULT_PROFILE_ID;
    const overrides = raw.overrides && typeof raw.overrides === 'object' ? raw.overrides : {};
    return { profileId, overrides };
  } catch {
    return { profileId: DEFAULT_PROFILE_ID, overrides: {} };
  }
}

function save(settings: StoredMaterialSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable: edits just won't persist.
  }
}

export function initMaterialSettings(
  el: MaterialSettingsElements,
  onChange: (profile: MaterialProfile) => void,
): MaterialSettingsController {
  const state = load();

  for (const profile of MATERIAL_PROFILES) {
    const option = document.createElement('option');
    option.value = profile.id;
    option.textContent = profile.name;
    el.profile.appendChild(option);
  }
  for (const [field, input] of Object.entries(el.fields) as Array<[ProfileNumberField, HTMLInputElement]>) {
    input.min = String(PROFILE_FIELD_LIMITS[field].min);
    input.max = String(PROFILE_FIELD_LIMITS[field].max);
  }

  const current = (): MaterialProfile =>
    applyProfileOverrides(getMaterialProfile(state.profileId), state.overrides[state.profileId]);

  function render(): void {
    const profile = current();
    const guideline = getMaterialProfile(state.profileId);
    el.profile.value = profile.id;
    for (const [field, input] of Object.entries(el.fields) as Array<[ProfileNumberField, HTMLInputElement]>) {
      input.value = String(profile[field]);
      // Mark edited values so it's clear what Reset will undo.
      input.classList.toggle('edited', profile[field] !== guideline[field]);
      input.title = `Guideline for ${guideline.name}: ${guideline[field]}`;
    }
    el.beadMin.value = String(profile.beadWidthMm.min);
    el.beadMax.value = String(profile.beadWidthMm.max);
    el.layerMin.value = String(profile.layerHeightMm.min);
    el.layerMax.value = String(profile.layerHeightMm.max);
    el.beadMin.classList.toggle('edited', profile.beadWidthMm.min !== guideline.beadWidthMm.min);
    el.beadMax.classList.toggle('edited', profile.beadWidthMm.max !== guideline.beadWidthMm.max);
    el.layerMin.classList.toggle('edited', profile.layerHeightMm.min !== guideline.layerHeightMm.min);
    el.layerMax.classList.toggle('edited', profile.layerHeightMm.max !== guideline.layerHeightMm.max);
  }

  function commit(): void {
    save(state);
    render();
    onChange(current());
  }

  function edit(patch: Partial<MaterialProfile>): void {
    state.overrides[state.profileId] = { ...state.overrides[state.profileId], ...patch };
    commit();
  }

  el.profile.addEventListener('change', () => {
    state.profileId = el.profile.value;
    commit();
  });
  for (const [field, input] of Object.entries(el.fields) as Array<[ProfileNumberField, HTMLInputElement]>) {
    input.addEventListener('change', () => {
      const value = Number(input.value);
      const limits = PROFILE_FIELD_LIMITS[field];
      if (input.value === '' || !Number.isFinite(value) || value < limits.min || value > limits.max) {
        render(); // put the last good value back
        return;
      }
      edit({ [field]: value });
    });
  }
  const rangeInput = (min: HTMLInputElement, max: HTMLInputElement, key: 'beadWidthMm' | 'layerHeightMm') => {
    const onEdit = () => {
      const lo = Number(min.value);
      const hi = Number(max.value);
      if (!(lo > 0) || !(hi > 0) || lo > hi) {
        render();
        return;
      }
      edit({ [key]: { min: lo, max: hi } });
    };
    min.addEventListener('change', onEdit);
    max.addEventListener('change', onEdit);
  };
  rangeInput(el.beadMin, el.beadMax, 'beadWidthMm');
  rangeInput(el.layerMin, el.layerMax, 'layerHeightMm');

  el.reset.addEventListener('click', () => {
    delete state.overrides[state.profileId];
    commit();
  });

  render();

  return {
    getProfile: current,
    setProfileId(id: string): void {
      if (id === state.profileId || !MATERIAL_PROFILES.some((p) => p.id === id)) return;
      state.profileId = id;
      commit();
    },
  };
}
