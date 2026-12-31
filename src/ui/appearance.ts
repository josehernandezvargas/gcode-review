/**
 * Appearance settings: how the toolpath and the overlays around it are drawn.
 * Colour mode, render mode, material colour, background, label sizing, the
 * size of the current-segment highlight and tool marker, and the opacity of
 * the inspector/details panels. Saved in localStorage like the other
 * settings; a missing or unreadable value falls back to its default.
 *
 * The option lists (colour modes, render modes, material presets) come from
 * src/render, which owns what they mean. This module only keeps the inputs
 * and the stored values in step.
 */

export type LabelSizingMode = 'world' | 'screen';

export interface AppearanceSettings {
  colorMode: string;
  renderMode: string;
  /** Darkness of the bead outlines (technical render mode), %. */
  outlinePct: number;
  /** Darkness of the shadow on the plate (realistic render mode), %. */
  shadowPct: number;
  /** Where the light comes from (realistic render mode), degrees clockwise from the back of the plate. */
  lightDirectionDeg: number;
  /** How beads turn corners: `round` or `bulge`. */
  cornerStyle: string;
  /** Extra width at a 180° turn for `bulge`, % of the bead width. */
  cornerBulgePct: number;
  /** A material preset id, or 'custom' for `materialColor`. */
  materialId: string;
  /** CSS hex colour used when `materialId` is 'custom' (and kept in step with the chosen preset). */
  materialColor: string;
  background: string;
  backgroundColor: string;
  labelSizing: LabelSizingMode;
  /** Label height in CSS pixels for the fixed-screen-size mode. */
  labelPx: number;
  /** Current-line highlight diameter, % of bead width. */
  segmentSizePct: number;
  /** Tool marker diameter, % of bead width. */
  markerSizePct: number;
  /** Inspector/details panel background opacity, %. */
  panelOpacityPct: number;
}

export const CUSTOM_MATERIAL_ID = 'custom';

export interface AppearanceOptionLists {
  colorModes: readonly string[];
  renderModes: readonly string[];
  cornerStyles: readonly string[];
  /** Starting corner bulge, % (the default lives with the geometry in src/render/bulge.ts). */
  defaultCornerBulgePct: number;
  backgrounds: readonly string[];
  materials: ReadonlyArray<{ id: string; name: string; color: string }>;
  /** Starting colour for the solid background (colours live in src/render/colors.ts). */
  defaultBackgroundColor: string;
}

export interface AppearanceElements {
  colorMode: HTMLSelectElement;
  renderMode: HTMLSelectElement;
  /** One line on what the chosen render mode is for. */
  renderModeHint: HTMLElement;
  /** Rows marked `data-render-mode` are shown only for that mode. */
  renderModeRows: Iterable<HTMLElement>;
  outline: HTMLInputElement;
  outlineLabel: HTMLElement;
  shadow: HTMLInputElement;
  shadowLabel: HTMLElement;
  lightDirection: HTMLInputElement;
  lightDirectionLabel: HTMLElement;
  cornerStyle: HTMLSelectElement;
  cornerBulge: HTMLInputElement;
  cornerBulgeLabel: HTMLElement;
  /** Shown only while corners bulge. */
  cornerBulgeRow: HTMLElement;
  materialPreset: HTMLSelectElement;
  materialColor: HTMLInputElement;
  background: HTMLSelectElement;
  backgroundColor: HTMLInputElement;
  labelSizing: HTMLSelectElement;
  labelPx: HTMLInputElement;
  labelPxLabel: HTMLElement;
  /** Shown only for fixed-size labels. */
  labelPxRow: HTMLElement;
  segmentSize: HTMLInputElement;
  segmentSizeLabel: HTMLElement;
  markerSize: HTMLInputElement;
  markerSizeLabel: HTMLElement;
  panelOpacity: HTMLInputElement;
  panelOpacityLabel: HTMLElement;
  reset: HTMLButtonElement;
}

const RENDER_MODE_HINTS: Record<string, string> = {
  tubes: 'Shaded beads. Lightest on large files.',
  technical: 'Matte, outlined beads; the light turns with the view. Zoom in to see the outlines.',
  realistic: 'Shadows and soft reflections. Slower on large files.',
  xray: 'See-through beads, to look at inner walls and infill.',
  flat: 'Solid colour without shading, for reading colours.',
  wireframe: 'Mesh edges only.',
  lines: 'Path centre lines, no bead width.',
};

const STORAGE_KEY = 'gcode-review-appearance';
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function defaultAppearance(lists: AppearanceOptionLists): AppearanceSettings {
  return {
    colorMode: lists.colorModes[0],
    renderMode: lists.renderModes[0],
    outlinePct: 70,
    shadowPct: 60,
    lightDirectionDeg: 225,
    cornerStyle: lists.cornerStyles[0],
    cornerBulgePct: lists.defaultCornerBulgePct,
    materialId: lists.materials[0].id,
    materialColor: lists.materials[0].color,
    background: lists.backgrounds[0],
    backgroundColor: lists.defaultBackgroundColor,
    labelSizing: 'world',
    labelPx: 14,
    segmentSizePct: 40,
    markerSizePct: 60,
    panelOpacityPct: 80,
  };
}

/** Takes stored values only when they are valid for their setting; everything else keeps its default. */
export function sanitizeAppearance(stored: unknown, lists: AppearanceOptionLists): AppearanceSettings {
  const settings = defaultAppearance(lists);
  if (!stored || typeof stored !== 'object') return settings;
  const s = stored as Partial<Record<keyof AppearanceSettings, unknown>>;
  const oneOf = (value: unknown, allowed: readonly string[]): value is string =>
    typeof value === 'string' && allowed.includes(value);
  const inRange = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
  const isHex = (value: unknown): value is string => typeof value === 'string' && HEX_COLOR.test(value);

  if (oneOf(s.colorMode, lists.colorModes)) settings.colorMode = s.colorMode;
  if (oneOf(s.renderMode, lists.renderModes)) settings.renderMode = s.renderMode;
  if (inRange(s.outlinePct, 0, 100)) settings.outlinePct = s.outlinePct;
  if (inRange(s.shadowPct, 0, 100)) settings.shadowPct = s.shadowPct;
  if (inRange(s.lightDirectionDeg, 0, 359)) settings.lightDirectionDeg = s.lightDirectionDeg;
  if (oneOf(s.cornerStyle, lists.cornerStyles)) settings.cornerStyle = s.cornerStyle;
  if (inRange(s.cornerBulgePct, 0, 100)) settings.cornerBulgePct = s.cornerBulgePct;
  if (oneOf(s.background, lists.backgrounds)) settings.background = s.background;
  if (isHex(s.backgroundColor)) settings.backgroundColor = s.backgroundColor;
  if (oneOf(s.labelSizing, ['world', 'screen'])) settings.labelSizing = s.labelSizing as LabelSizingMode;
  if (inRange(s.labelPx, 6, 64)) settings.labelPx = s.labelPx;
  if (inRange(s.segmentSizePct, 1, 400)) settings.segmentSizePct = s.segmentSizePct;
  if (inRange(s.markerSizePct, 1, 400)) settings.markerSizePct = s.markerSizePct;
  if (inRange(s.panelOpacityPct, 20, 100)) settings.panelOpacityPct = s.panelOpacityPct;

  const preset = lists.materials.find((m) => m.id === s.materialId);
  if (preset) {
    settings.materialId = preset.id;
    settings.materialColor = preset.color;
  } else if (s.materialId === CUSTOM_MATERIAL_ID && isHex(s.materialColor)) {
    settings.materialId = CUSTOM_MATERIAL_ID;
    settings.materialColor = s.materialColor;
  }
  return settings;
}

function load(lists: AppearanceOptionLists): AppearanceSettings {
  try {
    return sanitizeAppearance(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'), lists);
  } catch {
    return defaultAppearance(lists);
  }
}

function save(settings: AppearanceSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable: the choice just won't persist.
  }
}

/**
 * Fills the inputs from saved settings and calls `onChange` with the whole
 * set after every edit (sliders while dragging). Returns the starting set.
 */
export function initAppearanceSettings(
  el: AppearanceElements,
  lists: AppearanceOptionLists,
  onChange: (settings: AppearanceSettings) => void,
): AppearanceSettings {
  let settings = load(lists);

  for (const material of lists.materials) {
    const option = document.createElement('option');
    option.value = material.id;
    option.textContent = material.name;
    el.materialPreset.appendChild(option);
  }
  const custom = document.createElement('option');
  custom.value = CUSTOM_MATERIAL_ID;
  custom.textContent = 'Custom colour';
  el.materialPreset.appendChild(custom);

  function render(): void {
    el.colorMode.value = settings.colorMode;
    el.renderMode.value = settings.renderMode;
    el.renderModeHint.textContent = RENDER_MODE_HINTS[settings.renderMode] ?? '';
    for (const row of el.renderModeRows) row.hidden = row.dataset.renderMode !== settings.renderMode;
    el.outline.value = String(settings.outlinePct);
    el.outlineLabel.textContent = `${settings.outlinePct}%`;
    el.shadow.value = String(settings.shadowPct);
    el.shadowLabel.textContent = `${settings.shadowPct}%`;
    el.lightDirection.value = String(settings.lightDirectionDeg);
    el.lightDirectionLabel.textContent = `${settings.lightDirectionDeg}°`;
    el.cornerStyle.value = settings.cornerStyle;
    el.cornerBulge.value = String(settings.cornerBulgePct);
    el.cornerBulgeLabel.textContent = `${settings.cornerBulgePct}%`;
    el.cornerBulgeRow.hidden = settings.cornerStyle !== 'bulge';
    el.materialPreset.value = settings.materialId;
    el.materialColor.value = settings.materialColor;
    el.background.value = settings.background;
    el.backgroundColor.value = settings.backgroundColor;
    el.backgroundColor.hidden = settings.background !== 'solid';
    el.labelSizing.value = settings.labelSizing;
    el.labelPx.value = String(settings.labelPx);
    el.labelPxLabel.textContent = `${settings.labelPx} px`;
    // The pixel size only means something in fixed-size mode.
    el.labelPxRow.hidden = settings.labelSizing !== 'screen';
    el.segmentSize.value = String(settings.segmentSizePct);
    el.segmentSizeLabel.textContent = `${settings.segmentSizePct}%`;
    el.markerSize.value = String(settings.markerSizePct);
    el.markerSizeLabel.textContent = `${settings.markerSizePct}%`;
    el.panelOpacity.value = String(settings.panelOpacityPct);
    el.panelOpacityLabel.textContent = `${settings.panelOpacityPct}%`;
  }

  function update(patch: Partial<AppearanceSettings>): void {
    settings = { ...settings, ...patch };
    render();
    save(settings);
    onChange(settings);
  }

  el.colorMode.addEventListener('change', () => update({ colorMode: el.colorMode.value }));
  el.renderMode.addEventListener('change', () => update({ renderMode: el.renderMode.value }));
  el.outline.addEventListener('input', () => update({ outlinePct: Number(el.outline.value) }));
  el.shadow.addEventListener('input', () => update({ shadowPct: Number(el.shadow.value) }));
  el.lightDirection.addEventListener('input', () => update({ lightDirectionDeg: Number(el.lightDirection.value) }));
  el.cornerStyle.addEventListener('change', () => update({ cornerStyle: el.cornerStyle.value }));
  el.cornerBulge.addEventListener('input', () => update({ cornerBulgePct: Number(el.cornerBulge.value) }));
  el.materialPreset.addEventListener('change', () => {
    const preset = lists.materials.find((m) => m.id === el.materialPreset.value);
    update(preset ? { materialId: preset.id, materialColor: preset.color } : { materialId: CUSTOM_MATERIAL_ID });
  });
  // Picking a colour by hand makes it a custom material.
  el.materialColor.addEventListener('input', () =>
    update({ materialId: CUSTOM_MATERIAL_ID, materialColor: el.materialColor.value }),
  );
  el.background.addEventListener('change', () => update({ background: el.background.value }));
  el.backgroundColor.addEventListener('input', () => update({ backgroundColor: el.backgroundColor.value }));
  el.labelSizing.addEventListener('change', () => update({ labelSizing: el.labelSizing.value as LabelSizingMode }));
  el.labelPx.addEventListener('input', () => update({ labelPx: Number(el.labelPx.value) }));
  el.segmentSize.addEventListener('input', () => update({ segmentSizePct: Number(el.segmentSize.value) }));
  el.markerSize.addEventListener('input', () => update({ markerSizePct: Number(el.markerSize.value) }));
  el.panelOpacity.addEventListener('input', () => update({ panelOpacityPct: Number(el.panelOpacity.value) }));
  el.reset.addEventListener('click', () => update(defaultAppearance(lists)));

  render();
  return settings;
}
