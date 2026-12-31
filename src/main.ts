import { analyzeToolpathAsync, parseGCodeFile, runAnalysisJob } from './worker/client';
import {
  createViewerScene,
  buildToolpath,
  MACHINE_PRESETS,
  FIT_TO_MODEL_ID,
  FILE_DECLARED_MACHINE_ID,
  getMachineProfile,
  findMachineByName,
  machineFromMetadata,
  classifyScale,
  resolveBeadSize,
  printBounds,
  isBeadWidthDerived,
  machineBuildVolume,
  createBoundingBoxHelper,
  createIssueMarkers,
  createMeasureTool,
  createCurrentMoveHighlight,
  SCENE_THEMES,
  MATERIAL_PRESETS,
  SUPPORT_CLASS_COLORS,
  DEFAULT_SOLID_BACKGROUND,
  COLOR_MODES,
  MIX_COLOR_MODES,
  DEFAULT_MIX_COLORS,
  MIX_DEVIATION_LEGEND,
  RENDER_MODES,
  CORNER_STYLES,
  DEFAULT_CORNER_BULGE,
  BACKGROUND_MODES,
  setLabelSizing,
  spreadHeight,
  type Annotation,
  type BackgroundMode,
  type ColorMode,
  type CornerStyle,
  type IssueMarkers,
  type RenderMode,
  type SectionAxis,
  type Toolpath,
  type MachineProfile,
  type SliderRange,
  type ViewPreset,
} from './render';
import {
  initDropZone,
  renderSidebar,
  initPlayback,
  renderMeasurePanel,
  renderAnalysisPanel,
  renderSupportPanel,
  renderCollisionPanel,
  markShownIssues,
  renderCount,
  initSliderValues,
  makeEditable,
  initMaterialSettings,
  EXAMPLE_FILES,
  loadExampleFile,
  initThemeToggle,
  resolveInitialTheme,
  initInspector,
  initLineEditor,
  loadViewOptions,
  saveViewOptions,
  initMotionSettings,
  initAppearanceSettings,
  initMixingSettings,
  initSectionControls,
  renderMixingPanel,
  type AppearanceSettings,
  type AnalysisStatus,
  type SupportStatus,
  type CollisionStatus,
  type LineContext,
  type LineIssue,
  type PlaybackPosition,
  type PlaybackTimeline,
} from './ui';
import {
  extractVertices,
  packToolpath,
  computeTimeline,
  locateTime,
  moveEndTime,
  type AnalysisReport,
  type IssueGroup,
  type CollisionReport,
  type SupportReport,
  MATERIAL_PROFILES,
  PROFILE_NUMBER_FIELDS,
  matchMaterialProfile,
  predictMix,
  visibleSpot,
  type MixLagResult,
  type MotionSettings,
  type MotionTimeline,
  type PackedToolpath,
} from './analysis';
import { createLineInspector, type Bounds, type LineInspector, type Move, type ParseResult } from './parser';

const startScreen = document.getElementById('start-screen') as HTMLElement;
const dropZone = document.getElementById('drop-zone') as HTMLElement;
const fileInput = document.getElementById('file-input') as HTMLInputElement;
const viewer = document.getElementById('viewer') as HTMLElement;
const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
const loadNewButton = document.getElementById('load-new') as HTMLButtonElement;
const sidebarContent = document.getElementById('sidebar-content') as HTMLElement;
const playPauseButton = document.getElementById('play-pause') as HTMLButtonElement;
const layerScrubber = document.getElementById('layer-scrubber') as HTMLInputElement;
const layerLabel = document.getElementById('layer-label') as HTMLButtonElement;
const fileNameLabel = document.getElementById('file-name') as HTMLElement;
const modeLayersRadio = document.getElementById('mode-layers') as HTMLInputElement;
const modePointsRadio = document.getElementById('mode-points') as HTMLInputElement;
const modeTimeRadio = document.getElementById('mode-time') as HTMLInputElement;
const playSpeedSelect = document.getElementById('play-speed') as HTMLSelectElement;
const playTimeLabel = document.getElementById('play-time') as HTMLElement;
const toggleTravel = document.getElementById('toggle-travel') as HTMLInputElement;
const toggleExtrusion = document.getElementById('toggle-extrusion') as HTMLInputElement;
const toggleAxes = document.getElementById('toggle-axes') as HTMLInputElement;
const togglePlate = document.getElementById('toggle-plate') as HTMLInputElement;
const layerFromSlider = document.getElementById('layer-from') as HTMLInputElement;
const layerFromLabel = document.getElementById('layer-from-label') as HTMLElement;
const toggleSingleLayer = document.getElementById('toggle-single-layer') as HTMLInputElement;
const viewToolbar = document.getElementById('view-toolbar') as HTMLElement;
const viewFitButton = document.getElementById('view-fit') as HTMLButtonElement;
const viewProjectionButton = document.getElementById('view-projection') as HTMLButtonElement;
const motionResetButton = document.getElementById('motion-reset') as HTMLButtonElement;
const colorModeSelect = document.getElementById('color-mode') as HTMLSelectElement;
const settingsToggle = document.getElementById('settings-toggle') as HTMLButtonElement;
const settingsPanel = document.getElementById('settings-panel') as HTMLElement;
const settingsClose = document.getElementById('settings-close') as HTMLButtonElement;
const mixingSettingsSection = document.getElementById('mixing-settings') as HTMLElement;
const renderModeSelect = document.getElementById('render-mode') as HTMLSelectElement;
const extrusionWidthSlider = document.getElementById('extrusion-width') as HTMLInputElement;
const extrusionWidthLabel = document.getElementById('extrusion-width-label') as HTMLElement;
const layerHeightSlider = document.getElementById('layer-height') as HTMLInputElement;
const layerHeightLabel = document.getElementById('layer-height-label') as HTMLElement;
const machineSelect = document.getElementById('machine-select') as HTMLSelectElement;
const toggleScale = document.getElementById('toggle-scale') as HTMLInputElement;
const exampleFileList = document.getElementById('example-file-list') as HTMLElement;
const toggleBoundingBox = document.getElementById('toggle-bounding-box') as HTMLInputElement;
const toggleIssueMarkers = document.getElementById('toggle-issue-markers') as HTMLInputElement;
const measureToggle = document.getElementById('measure-toggle') as HTMLButtonElement;
const viewMeasureButton = document.getElementById('view-measure') as HTMLButtonElement;
const displayToggle = document.getElementById('display-toggle') as HTMLButtonElement;
const displayPanel = document.getElementById('display-panel') as HTMLElement;
const displayActive = document.getElementById('display-active') as HTMLElement;
const measureHint = document.getElementById('measure-hint') as HTMLElement;
const sidebarPanel = document.getElementById('sidebar') as HTMLElement;
const sidebarClose = document.getElementById('sidebar-close') as HTMLButtonElement;
const detailsToggle = document.getElementById('details-toggle') as HTMLButtonElement;
const measureClear = document.getElementById('measure-clear') as HTMLButtonElement;
const measureReadout = document.getElementById('measure-readout') as HTMLElement;
const analysisRunButton = document.getElementById('analysis-run') as HTMLButtonElement;
const analysisResults = document.getElementById('analysis-results') as HTMLElement;
const supportResults = document.getElementById('support-results') as HTMLElement;
const supportProfileQuick = document.getElementById('support-profile-quick') as HTMLSelectElement;
const collisionRunButton = document.getElementById('collision-run') as HTMLButtonElement;
const collisionResults = document.getElementById('collision-results') as HTMLElement;
const analysisCount = document.getElementById('analysis-count') as HTMLElement;
const supportCount = document.getElementById('support-count') as HTMLElement;
const collisionCount = document.getElementById('collision-count') as HTMLElement;
const measureSection = document.getElementById('measure-section') as HTMLDetailsElement;
const mixingSection = document.getElementById('mixing-section') as HTMLElement;
const mixingResults = document.getElementById('mixing-results') as HTMLElement;
const inspectorPanel = document.getElementById('inspector') as HTMLElement;
const inspectorToggle = document.getElementById('inspector-toggle') as HTMLButtonElement;
const inspectorClose = document.getElementById('inspector-close') as HTMLButtonElement;
const optInspectorFollow = document.getElementById('opt-inspector-follow') as HTMLInputElement;
const optHighlightLine = document.getElementById('opt-highlight-line') as HTMLInputElement;
const optCameraFollow = document.getElementById('opt-camera-follow') as HTMLInputElement;

for (const machine of MACHINE_PRESETS) {
  const option = document.createElement('option');
  option.value = machine.id;
  option.textContent = `${machine.name} (${machine.size.x}×${machine.size.y}×${machine.size.z}mm)`;
  machineSelect.appendChild(option);
}

for (const example of EXAMPLE_FILES) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'example-card';
  button.title = example.fileName;
  const label = document.createElement('span');
  label.className = 'example-label';
  label.textContent = example.label;
  const fileName = document.createElement('span');
  fileName.className = 'example-file';
  fileName.textContent = example.fileName;
  button.append(label, fileName);
  button.addEventListener('click', () => {
    loadExampleFile(example.fileName)
      .then((file) => loadFile(file))
      .catch((err) => {
        console.error('Failed to load example file', err);
        alert(`Could not load example file: ${err instanceof Error ? err.message : err}`);
      });
  });
  item.appendChild(button);
  exampleFileList.appendChild(item);
}

const initialTheme = resolveInitialTheme();
const viewerScene = createViewerScene(canvas, initialTheme);
let sceneTheme = SCENE_THEMES[initialTheme];
let currentToolpath: Toolpath | null = null;
let currentResult: ParseResult | null = null;
let currentFileName = '';
let currentScaleName = '';
/** Bead width deduced from layer height when the file declares none; undefined when declared. */
let currentDerivedBeadWidthMm: number | undefined;
/** Machine profile built from the loaded file's own `;Build volume:` header, if it has one. */
let fileDeclaredMachine: MachineProfile | null = null;
let packed: PackedToolpath | null = null;
let boundingBox: Annotation | null = null;
let issueMarkers: IssueMarkers | null = null;
/** Bitmask per G-code line of the entries of `issueKinds` found on it; null when there are none to show. */
let lineIssues: Uint16Array | null = null;
let issueKinds: LineIssue[] = [];
let currentReport: AnalysisReport | null = null;
let pendingAnalysis: { cancel(): void } | null = null;
let supportReport: SupportReport | null = null;
let pendingSupport: { cancel(): void } | null = null;
let collisionReport: CollisionReport | null = null;
let pendingCollision: { cancel(): void } | null = null;
/** CSS colours of the support classes, for the panel legend (same as the 3D colours). */
const supportClassCss = SUPPORT_CLASS_COLORS.map((c) => `#${c.getHexString()}`);
/** Estimated move timing for the loaded file, from the motion settings. */
let currentTimeline: MotionTimeline | null = null;

const measureTool = createMeasureTool(
  () => viewerScene.getCamera(),
  (state) => renderMeasurePanel(measureReadout, state),
  initialTheme,
);
viewerScene.scene.add(measureTool.object);
renderMeasurePanel(measureReadout, measureTool.getState());

const currentMoveHighlight = createCurrentMoveHighlight(initialTheme);
viewerScene.scene.add(currentMoveHighlight.object);
renderAnalysisPanel(analysisResults, { state: 'idle' });
renderSupportPanel(supportResults, { state: 'idle' }, supportClassCss);
renderCollisionPanel(collisionResults, { state: 'idle' });

// Light/dark switch: the page repaints through CSS tokens; the 3D scene and
// its overlays have to be told. The start screen's button and Settings →
// Appearance → Theme drive the same state.
const themeSelect = document.getElementById('theme-select') as HTMLSelectElement;
initThemeToggle(document.querySelectorAll<HTMLButtonElement>('.theme-toggle'), themeSelect, (theme) => {
  sceneTheme = SCENE_THEMES[theme];
  viewerScene.setTheme(theme);
  measureTool.setTheme(theme);
  currentMoveHighlight.setTheme(theme);
  refreshBoundingBox();
});

const viewOptions = loadViewOptions();

// ---- Appearance: colour/render modes, material, background, labels, marker sizes ----

const appearanceLists = {
  colorModes: COLOR_MODES,
  renderModes: RENDER_MODES,
  cornerStyles: CORNER_STYLES,
  defaultCornerBulgePct: DEFAULT_CORNER_BULGE * 100,
  backgrounds: BACKGROUND_MODES,
  materials: MATERIAL_PRESETS,
  defaultBackgroundColor: DEFAULT_SOLID_BACKGROUND,
};

let appearance: AppearanceSettings = initAppearanceSettings(
  {
    colorMode: colorModeSelect,
    renderMode: renderModeSelect,
    renderModeHint: document.getElementById('render-mode-hint') as HTMLElement,
    renderModeRows: displayPanel.querySelectorAll<HTMLElement>('[data-render-mode]'),
    outline: document.getElementById('outline-strength') as HTMLInputElement,
    outlineLabel: document.getElementById('outline-strength-label') as HTMLElement,
    shadow: document.getElementById('shadow-strength') as HTMLInputElement,
    shadowLabel: document.getElementById('shadow-strength-label') as HTMLElement,
    lightDirection: document.getElementById('light-direction') as HTMLInputElement,
    lightDirectionLabel: document.getElementById('light-direction-label') as HTMLElement,
    cornerStyle: document.getElementById('corner-style') as HTMLSelectElement,
    cornerBulge: document.getElementById('corner-bulge') as HTMLInputElement,
    cornerBulgeLabel: document.getElementById('corner-bulge-label') as HTMLElement,
    cornerBulgeRow: document.getElementById('corner-bulge-row') as HTMLElement,
    materialPreset: document.getElementById('material-preset') as HTMLSelectElement,
    materialColor: document.getElementById('material-color') as HTMLInputElement,
    background: document.getElementById('background-mode') as HTMLSelectElement,
    backgroundColor: document.getElementById('background-color') as HTMLInputElement,
    labelSizing: document.getElementById('label-sizing') as HTMLSelectElement,
    labelPx: document.getElementById('label-px') as HTMLInputElement,
    labelPxLabel: document.getElementById('label-px-label') as HTMLElement,
    labelPxRow: document.getElementById('label-px-row') as HTMLElement,
    segmentSize: document.getElementById('segment-size') as HTMLInputElement,
    segmentSizeLabel: document.getElementById('segment-size-label') as HTMLElement,
    markerSize: document.getElementById('marker-size') as HTMLInputElement,
    markerSizeLabel: document.getElementById('marker-size-label') as HTMLElement,
    panelOpacity: document.getElementById('panel-opacity') as HTMLInputElement,
    panelOpacityLabel: document.getElementById('panel-opacity-label') as HTMLElement,
    reset: document.getElementById('appearance-reset') as HTMLButtonElement,
  },
  appearanceLists,
  (settings) => {
    const materialChanged = settings.materialId !== appearance.materialId;
    appearance = settings;
    applyAppearance();
    // Picking "Clay / terracotta" as the colour also means clay limits for the
    // support analysis; a preset with no matching profile (PETG …) leaves it.
    if (materialChanged) {
      const preset = MATERIAL_PRESETS.find((m) => m.id === settings.materialId);
      const profile = matchMaterialProfile(preset?.name);
      if (profile) materialSettings.setProfileId(profile.id);
    }
  },
);

// ---- Mixing extruder: two materials, mix colours and the nozzle-lag model ----

/** Lag-model prediction for the loaded file; null without mix data. */
let mixPrediction: MixLagResult | null = null;
let mixRange = { min: 0, max: 0 };

const mixingSettings = initMixingSettings(
  {
    nameA: document.getElementById('mix-name-a') as HTMLInputElement,
    nameB: document.getElementById('mix-name-b') as HTMLInputElement,
    colorA: document.getElementById('mix-color-a') as HTMLInputElement,
    colorB: document.getElementById('mix-color-b') as HTMLInputElement,
    delay: document.getElementById('mix-delay') as HTMLInputElement,
    delayUnit: document.getElementById('mix-delay-unit') as HTMLSelectElement,
    delayHint: document.getElementById('mix-delay-hint') as HTMLElement,
    smear: document.getElementById('mix-smear') as HTMLInputElement,
    smearLabel: document.getElementById('mix-smear-label') as HTMLElement,
    compensation: document.getElementById('mix-compensation') as HTMLInputElement,
    compensationHint: document.getElementById('mix-compensation-hint') as HTMLElement,
    swap: document.getElementById('mix-swap') as HTMLButtonElement,
    reset: document.getElementById('mix-reset') as HTMLButtonElement,
  },
  DEFAULT_MIX_COLORS,
  (_settings, colorsOnly) => refreshMixing(!colorsOnly),
);

/** Display names of A and B: the user's, else the file's, else "Material A/B". */
function mixNames(): [string, string] {
  const data = currentResult?.mixing;
  const s = mixingSettings.getSettings();
  const [a, b] = data?.materials ?? [{ label: 'A' }, { label: 'B' }];
  return [s.nameA || a.name || `Material ${a.label}`, s.nameB || b.name || `Material ${b.label}`];
}

/**
 * Re-runs the lag model (unless only names/colours changed) and hands the
 * mix values to the toolpath and the Details panel. Cheap — one pass over
 * the moves — so it runs on the main thread on every settings edit.
 */
function refreshMixing(recompute = true): void {
  const data = currentResult?.mixing;
  for (const option of colorModeSelect.querySelectorAll<HTMLOptionElement>('option[data-mixing]')) option.hidden = !data;
  mixingSettingsSection.hidden = !data;
  if (!data) {
    mixPrediction = null;
    currentToolpath?.setMixData(null);
    renderMixing();
    return;
  }
  if (recompute || !mixPrediction) {
    const s = mixingSettings.getSettings();
    mixPrediction = predictMix(data.commanded, data.amount, {
      delay: mixingSettings.delayInE(),
      smear: s.smearPct / 100,
      compensation: mixingSettings.getCompensation(),
    });
  }
  const s = mixingSettings.getSettings();
  currentToolpath?.setMixData({
    commanded: data.commanded,
    nozzle: mixPrediction.nozzle,
    deviation: mixPrediction.deviation,
    colorA: s.colorA,
    colorB: s.colorB,
  });
  renderMixing();
  viewerScene.invalidate();
}

function renderMixing(): void {
  const data = currentResult?.mixing;
  mixingSection.hidden = !data;
  if (!data || !mixPrediction) {
    renderMixingPanel(mixingResults, null);
    return;
  }
  const s = mixingSettings.getSettings();
  renderMixingPanel(mixingResults, {
    data,
    names: mixNames(),
    colors: [s.colorA, s.colorB],
    stats: mixPrediction.stats,
    delayE: mixingSettings.delayInE(),
    compensationE: mixingSettings.getCompensation(),
    smearPct: s.smearPct,
    minShare: mixRange.min,
    maxShare: mixRange.max,
    deviationStops: MIX_DEVIATION_LEGEND,
    colorMode: appearance.colorMode,
  });
}

function commandedRange(commanded: Float32Array): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const v of commanded) {
    if (Number.isNaN(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return Number.isFinite(min) ? { min, max } : { min: 0, max: 0 };
}

mixingResults.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-action="color-by-mix"]');
  if (!button?.dataset.mode) return;
  colorModeSelect.value = button.dataset.mode;
  colorModeSelect.dispatchEvent(new Event('change'));
});

// ---- Print analysis: material limits for the support and collision checks ----

for (const profile of MATERIAL_PROFILES) {
  const option = document.createElement('option');
  option.value = profile.id;
  option.textContent = profile.name;
  supportProfileQuick.appendChild(option);
}

const materialSettings = initMaterialSettings(
  {
    profile: document.getElementById('material-profile') as HTMLSelectElement,
    fields: Object.fromEntries(
      PROFILE_NUMBER_FIELDS.map((field) => [field, document.getElementById(`profile-${field}`) as HTMLInputElement]),
    ) as Record<(typeof PROFILE_NUMBER_FIELDS)[number], HTMLInputElement>,
    beadMin: document.getElementById('profile-bead-min') as HTMLInputElement,
    beadMax: document.getElementById('profile-bead-max') as HTMLInputElement,
    layerMin: document.getElementById('profile-layer-min') as HTMLInputElement,
    layerMax: document.getElementById('profile-layer-max') as HTMLInputElement,
    reset: document.getElementById('material-reset') as HTMLButtonElement,
  },
  (profile) => {
    supportProfileQuick.value = profile.id;
    runSupportAnalysis();
    resetCollisions();
  },
);
supportProfileQuick.value = materialSettings.getProfile().id;
supportProfileQuick.addEventListener('change', () => materialSettings.setProfileId(supportProfileQuick.value));

/** Current-line highlight radius in mm: a share of the bead width, so it reads at any print scale. */
function highlightRadius(): number {
  return (Number(extrusionWidthSlider.value) * appearance.segmentSizePct) / 100 / 2;
}

/** Applies the appearance settings to the scene, the toolpath (if any) and the overlay panels. */
function applyAppearance(): void {
  viewerScene.setBackground(appearance.background as BackgroundMode, appearance.backgroundColor);
  setLabelSizing(appearance.labelSizing === 'screen' ? { mode: 'screen', px: appearance.labelPx } : { mode: 'world' });
  applyLighting();
  currentMoveHighlight.setRadius(highlightRadius());
  viewer.style.setProperty('--panel-opacity', String(appearance.panelOpacityPct / 100));
  applyToolpathAppearance();
}

/** Each render mode brings its own lights; only `realistic` costs more than one pass. */
function applyLighting(): void {
  if (appearance.renderMode === 'realistic') {
    viewerScene.setLighting({
      mode: 'studio',
      directionDeg: appearance.lightDirectionDeg,
      shadow: appearance.shadowPct / 100,
    });
  } else {
    viewerScene.setLighting({ mode: appearance.renderMode === 'technical' ? 'camera' : 'standard' });
  }
}

/** The colour mode to draw with: the mix modes fall back to Material on a file without mix data. */
function effectiveColorMode(): ColorMode {
  const mode = appearance.colorMode as ColorMode;
  return MIX_COLOR_MODES.includes(mode) && !currentResult?.mixing ? 'move-type' : mode;
}

function applyToolpathAppearance(): void {
  renderMixing();
  if (!currentToolpath) return;
  currentToolpath.setMaterialColor(appearance.materialColor);
  currentToolpath.setColorMode(effectiveColorMode());
  currentToolpath.setRenderMode(appearance.renderMode as RenderMode);
  currentToolpath.setOutline(appearance.outlinePct / 100);
  currentToolpath.setCorners(appearance.cornerStyle as CornerStyle, appearance.cornerBulgePct / 100);
  currentToolpath.setPointMarkerSize(appearance.markerSizePct / 100);
}
applyAppearance();

playSpeedSelect.value = String(viewOptions.playbackSpeed);
if (playSpeedSelect.value === '') playSpeedSelect.value = '10';
playSpeedSelect.addEventListener('change', () => {
  viewOptions.playbackSpeed = Number(playSpeedSelect.value);
  saveViewOptions(viewOptions);
});

const playback = initPlayback(
  {
    playPauseButton,
    scrubber: layerScrubber,
    label: layerLabel,
    timeLabel: playTimeLabel,
    speedSelect: playSpeedSelect,
    modeTimeRadio,
    modeLayersRadio,
    modePointsRadio,
  },
  (position: PlaybackPosition) => {
    viewerScene.invalidate();
    if (currentToolpath) {
      currentToolpath.setProgress(position.moveIndex, position.fraction);
      // The tool marker belongs to point/time stepping and to Play; whole-layer scrubbing doesn't need it.
      currentToolpath.setPointMarkerVisible(position.playing || !modeLayersRadio.checked);
    }
    syncMeasureVisibility();
    onPlaybackMove(position.moveIndex);
    if (toggleSingleLayer.checked) updateLayerClip();
    else syncIssueSlice();
  },
);

initSliderValues(viewer);
makeEditable(layerLabel, {
  label: 'Layer or point',
  get: () => playback.getNumber().value,
  set: (value) => playback.goToNumber(value),
  range: () => ({ min: 1, max: Math.max(1, playback.getNumber().max) }),
});

/** Adapts the estimated timeline + layer table to what playback needs. */
function playbackTimeline(result: ParseResult, timeline: MotionTimeline): PlaybackTimeline {
  return {
    totalSeconds: timeline.totalSeconds,
    moveCount: result.moves.length,
    layerCount: result.layers.length,
    locate: (t) => locateTime(timeline, t),
    moveEndTime: (i) => moveEndTime(timeline, i),
    moveStartTime: (i) => timeline.startTime[Math.max(0, Math.min(i, timeline.moveCount))],
    layerEndMove: (l) => result.layers[l]?.endMove ?? 0,
    layerOfMove: (m) => layerForMove(m) ?? 0,
  };
}

let motionSettings: MotionSettings = initMotionSettings(settingsPanel, motionResetButton, (settings) => {
  motionSettings = settings;
  if (!currentResult) return;
  currentTimeline = computeTimeline(currentResult.moves, motionSettings);
  playback.setTimeline(playbackTimeline(currentResult, currentTimeline), true);
  applyBuildVolume('sidebar');
});

// ---- View: presets, projection, visibility, layer range ---------------------------

function setView(preset: ViewPreset): void {
  viewerScene.setView(preset);
}

viewToolbar.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-view]');
  if (button) setView(button.dataset.view as ViewPreset);
});
viewFitButton.addEventListener('click', () => viewerScene.fitToModel());

function setOrthographic(ortho: boolean): void {
  viewerScene.setProjection(ortho ? 'orthographic' : 'perspective');
  viewProjectionButton.setAttribute('aria-pressed', String(ortho));
  viewOptions.orthographic = ortho;
  saveViewOptions(viewOptions);
}
viewProjectionButton.addEventListener('click', () => setOrthographic(viewerScene.getProjection() !== 'orthographic'));
setOrthographic(viewOptions.orthographic);

toggleExtrusion.checked = viewOptions.showExtrusion;
toggleAxes.checked = viewOptions.showAxes;
togglePlate.checked = viewOptions.showPlate;
viewerScene.setAxesVisible(toggleAxes.checked);
viewerScene.setPlateVisible(togglePlate.checked);

toggleExtrusion.addEventListener('change', () => {
  currentToolpath?.setShowExtrusion(toggleExtrusion.checked);
  viewOptions.showExtrusion = toggleExtrusion.checked;
  saveViewOptions(viewOptions);
});
toggleAxes.addEventListener('change', () => {
  viewerScene.setAxesVisible(toggleAxes.checked);
  viewOptions.showAxes = toggleAxes.checked;
  saveViewOptions(viewOptions);
});
togglePlate.addEventListener('change', () => {
  viewerScene.setPlateVisible(togglePlate.checked);
  viewOptions.showPlate = togglePlate.checked;
  saveViewOptions(viewOptions);
});

/**
 * Layer range: everything below the first shown layer is clipped away with a
 * horizontal plane halfway between that layer and the one under it. The top
 * of the range is wherever the scrubber / playback has reached. "Single
 * layer" pins the bottom of the range to the current layer.
 */
/** Bottom of the layer range on screen. */
let firstShownLayer = 0;

function updateLayerClip(): void {
  const layers = currentResult?.layers ?? [];
  let from = Number(layerFromSlider.value);
  if (toggleSingleLayer.checked) from = layerForMove(Math.max(currentMoveIndex, 0)) ?? 0;
  layerFromLabel.textContent = String(Math.min(Number(layerFromSlider.value), Math.max(layers.length - 1, 0)) + 1);
  if (!currentToolpath) return;
  const clipped = from > 0 && from < layers.length;
  currentToolpath.setClipBelow(clipped ? (layers[from - 1].z + layers[from].z) / 2 : null);
  firstShownLayer = clipped ? from : 0;
  syncIssueSlice();
}

layerFromSlider.addEventListener('input', () => updateLayerClip());
toggleSingleLayer.addEventListener('change', () => {
  layerFromSlider.disabled = toggleSingleLayer.checked;
  updateLayerClip();
});

/**
 * Where a letter key is text (or picks an option) rather than a shortcut. A
 * slider or checkbox keeps focus after a click, and shortcuts still work there.
 */
const TYPING_FIELD = 'input:not([type=range], [type=checkbox], [type=radio]), select, textarea, [contenteditable]';

// ---- Display panel: section cut and exploded layers ---------------------------------

const sectionControls = initSectionControls(
  {
    axis: document.getElementById('section-axis') as HTMLSelectElement,
    positionRow: document.getElementById('section-position-row') as HTMLElement,
    position: document.getElementById('section-position') as HTMLInputElement,
    positionLabel: document.getElementById('section-position-label') as HTMLElement,
    flip: document.getElementById('section-flip') as HTMLInputElement,
    flipRow: document.getElementById('section-flip-row') as HTMLElement,
    spread: document.getElementById('layer-spread') as HTMLInputElement,
    spreadLabel: document.getElementById('layer-spread-label') as HTMLElement,
  },
  () => applySection(),
);

/** Where a G-code height is drawn, given how far the layers are spread. */
function drawnHeight(z: number): number {
  return spreadHeight(z, currentResult?.layers[0]?.z ?? 0, sectionControls.getState().spreadPct / 100);
}

/** Puts the cut and the spread on the toolpath, and moves everything drawn around it along. */
function applySection(): void {
  const { axis, position, flip, spreadPct } = sectionControls.getState();
  displayActive.hidden = axis === 'off' && spreadPct === 0;
  if (!currentToolpath || !currentResult) return;
  // Distances between spread layers aren't the print's.
  if (spreadPct > 0 && measureTool.getState().enabled) setMeasuring(false);
  measureTool.object.visible = spreadPct === 0;
  if (boundingBox) boundingBox.object.visible = spreadPct === 0;

  currentToolpath.setSection(axis === 'off' ? null : { axis: axis as Exclude<SectionAxis, 'off'>, position, flip });
  currentToolpath.setSpread(spreadPct / 100);
  const { max } = printBounds(currentResult);
  viewerScene.setExtraHeight(Math.max(0, drawnHeight(max.z) - max.z));
  issueMarkers?.setHeightMap(drawnHeight);
  updateCurrentLineVisuals(currentLineForVisuals());
  viewerScene.invalidate();
}

function setDisplayOpen(open: boolean): void {
  displayPanel.hidden = !open;
  displayToggle.setAttribute('aria-pressed', String(open));
}
displayToggle.addEventListener('click', () => setDisplayOpen(displayPanel.hidden));

// Keyboard: Space plays/pauses; 1–4 view presets, 0/F fit, 5 ortho toggle.
document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || viewer.hidden) return;
  const target = event.target as HTMLElement;
  if (target.closest('input:not([type=range]), select, textarea, [contenteditable], #inspector')) return;
  const presets: Record<string, ViewPreset> = { '1': 'top', '2': 'front', '3': 'right', '4': 'iso' };
  if (event.key === ' ') {
    if (target.closest('button')) return; // Space already clicks a focused button
    event.preventDefault();
    playback.togglePlay();
  } else if (presets[event.key]) {
    setView(presets[event.key]);
  } else if (event.key === '0' || event.key === 'f' || event.key === 'F') {
    viewerScene.fitToModel();
  } else if (event.key === '5') {
    setOrthographic(viewerScene.getProjection() !== 'orthographic');
  }
});

/** Keeps measurement snapping to the part of the toolpath the scrubber reveals. */
function syncMeasureVisibility(): void {
  const visibleMoves = currentToolpath?.getVisibleMoveCount() ?? 0;
  measureTool.setVisibleVertexCount(visibleMoves > 0 ? visibleMoves + 1 : 0);
}

toggleTravel.addEventListener('change', () => {
  currentToolpath?.setShowTravel(toggleTravel.checked);
});

extrusionWidthSlider.addEventListener('input', () => {
  const width = Number(extrusionWidthSlider.value);
  extrusionWidthLabel.textContent = formatMm(width);
  currentToolpath?.setExtrusionWidth(width);
  currentMoveHighlight.setRadius(highlightRadius());
});
// The support analysis treats beads as this wide: re-run once the slider is let go.
extrusionWidthSlider.addEventListener('change', () => {
  runSupportAnalysis();
  resetCollisions();
});

layerHeightSlider.addEventListener('input', () => {
  const height = Number(layerHeightSlider.value);
  layerHeightLabel.textContent = formatMm(height);
  currentToolpath?.setLayerHeight(height);
});

machineSelect.addEventListener('change', () => {
  applyBuildVolume();
  runAnalysis();
});
toggleScale.addEventListener('change', () => viewerScene.setScaleVisible(toggleScale.checked));
toggleBoundingBox.addEventListener('change', () => refreshBoundingBox());
toggleIssueMarkers.addEventListener('change', () => refreshIssueMarkers());

loadNewButton.addEventListener('click', () => fileInput.click());

/** One measure state, shown by the toolbar button, the Details switch and the hint over the canvas. */
function setMeasuring(enabled: boolean): void {
  measureToggle.setAttribute('aria-checked', String(enabled));
  viewMeasureButton.setAttribute('aria-pressed', String(enabled));
  measureHint.hidden = !enabled;
  canvas.classList.toggle('measuring', enabled);
  measureTool.setEnabled(enabled);
  if (enabled) {
    sectionControls.closeSpread();
    // The readout is in there.
    measureSection.open = true;
    if (!settingsPanel.hidden) setDetailsOpen(true);
  }
  if (enabled) syncMeasureVisibility();
}

measureToggle.addEventListener('click', () => setMeasuring(!measureTool.getState().enabled));
viewMeasureButton.addEventListener('click', () => setMeasuring(!measureTool.getState().enabled));

// M toggles measuring, Esc stops it (unless typing in a field).
document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || viewer.hidden) return;
  const target = event.target as HTMLElement;
  if (target.closest(TYPING_FIELD)) return;
  if (event.key === 'm' || event.key === 'M') setMeasuring(!measureTool.getState().enabled);
  else if (event.key === 'Escape' && measureTool.getState().enabled) setMeasuring(false);
});

measureClear.addEventListener('click', () => measureTool.clear());

// Distinguishes a measurement click from an orbit drag: OrbitControls owns the
// same pointer events, so only a near-stationary press counts as a pick.
let pointerDownAt: { x: number; y: number } | null = null;
const CLICK_SLOP_PX = 4;

canvas.addEventListener('pointerdown', (event) => {
  pointerDownAt = { x: event.clientX, y: event.clientY };
});

canvas.addEventListener('pointerup', (event) => {
  const down = pointerDownAt;
  pointerDownAt = null;
  if (!down || !measureTool.getState().enabled) return;
  if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > CLICK_SLOP_PX) return;
  const rect = canvas.getBoundingClientRect();
  measureTool.pick(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
});

analysisRunButton.addEventListener('click', () => runAnalysis());
collisionRunButton.addEventListener('click', () => runCollisionAnalysis());

function onResultsClick(event: Event): void {
  const element = event.target as HTMLElement;
  if (element.closest('[data-action="color-by-support"]')) {
    colorModeSelect.value = 'support';
    colorModeSelect.dispatchEvent(new Event('change'));
    return;
  }
  const target = element.closest('.issue-row');
  if (!(target instanceof HTMLElement)) return;
  const layer = Number(target.dataset.layer);
  if (!Number.isFinite(layer)) return;
  playback.showLayer(layer);
  // Then point at the line itself: its row in the inspector and its segment in 3D.
  const line = currentResult?.moves[Number(target.dataset.move)]?.line;
  if (line === undefined) return;
  if (!inspectorPanel.hidden) inspector.setCurrentLine(line, true);
  updateCurrentLineVisuals(line);
}
for (const results of [analysisResults, supportResults, collisionResults]) {
  results.addEventListener('click', onResultsClick);
}

window.addEventListener('resize', () => viewerScene.resize());
// Opening, closing or dragging the width of the inspector resizes the canvas
// without the window changing size.
new ResizeObserver(() => viewerScene.resize()).observe(canvas);

// ---- G-code inspector and playback visuals ----------------------------------------

optInspectorFollow.checked = viewOptions.inspectorFollowsPlayback;
optHighlightLine.checked = viewOptions.highlightCurrentLine;
optCameraFollow.checked = viewOptions.cameraFollowsTool;

/** Move index revealed last by the scrubber/playback/inspector; -1 = nothing yet. */
let currentMoveIndex = -1;
/** Set while the inspector itself drives playback, so playback doesn't move the selection back. */
let selectingFromInspector = false;

const inspector = initInspector(
  {
    panel: inspectorPanel,
    list: document.getElementById('inspector-list') as HTMLElement,
    detail: document.getElementById('inspector-detail') as HTMLElement,
    gotoForm: document.getElementById('inspector-goto') as HTMLFormElement,
    gotoInput: document.getElementById('inspector-goto-input') as HTMLInputElement,
    searchInput: document.getElementById('inspector-search') as HTMLInputElement,
    searchPrev: document.getElementById('inspector-search-prev') as HTMLButtonElement,
    searchNext: document.getElementById('inspector-search-next') as HTMLButtonElement,
    searchStatus: document.getElementById('inspector-search-status') as HTMLElement,
  },
  (line) => {
    if (!currentResult) return;
    // Show the toolpath exactly as it stands once this line has run.
    selectingFromInspector = true;
    playback.showMove(lastMoveAtOrBefore(currentResult.moves, line));
    selectingFromInspector = false;
    updateCurrentLineVisuals(line);
  },
  (line) => lineEditor.showLine(line),
);

// ---- Editing: change lines, add notes, save a new version ---------------------------

/** Explains lines of the text as it stands now; rebuilt after each edit (it caches modal state). */
let explainer: LineInspector | null = null;
/** Bumped per re-parse, so a slow parse of older text never overwrites a newer one. */
let reparseSeq = 0;
let reparseTimer: ReturnType<typeof setTimeout> | null = null;
const REPARSE_DELAY_MS = 250;

const lineEditor = initLineEditor(
  {
    form: document.getElementById('inspector-edit') as HTMLFormElement,
    input: document.getElementById('inspector-edit-input') as HTMLInputElement,
    insertButton: document.getElementById('edit-insert') as HTMLButtonElement,
    noteButton: document.getElementById('edit-note') as HTMLButtonElement,
    commentButton: document.getElementById('edit-comment') as HTMLButtonElement,
    deleteButton: document.getElementById('edit-delete') as HTMLButtonElement,
    summary: document.getElementById('edit-summary') as HTMLElement,
    undoButton: document.getElementById('edit-undo') as HTMLButtonElement,
    redoButton: document.getElementById('edit-redo') as HTMLButtonElement,
    revertButton: document.getElementById('edit-revert') as HTMLButtonElement,
    saveButton: document.getElementById('edit-save') as HTMLButtonElement,
  },
  {
    currentLine: () => inspector.getCurrentLine(),
    onEdit(focusLine) {
      const buffer = lineEditor.buffer();
      if (!buffer) return;
      explainer = createLineInspector(buffer.lines);
      lineIssues = null; // line numbers may have shifted; back once the re-parse is analysed
      inspector.linesChanged(focusLine);
      scheduleReparse();
    },
    fileName: () => currentFileName,
    onSaved(fileName) {
      currentFileName = fileName;
      applyBuildVolume('sidebar'); // repaints the sidebar's file name
    },
  },
);

/** Re-parses the edited text off the main thread, then redraws without moving the camera. */
function scheduleReparse(): void {
  if (reparseTimer) clearTimeout(reparseTimer);
  lineEditor.setBusy(true);
  reparseTimer = setTimeout(() => {
    reparseTimer = null;
    const buffer = lineEditor.buffer();
    if (!buffer) return;
    const seq = ++reparseSeq;
    parseGCodeFile(new File([buffer.toText()], currentFileName))
      .then((result) => {
        if (seq !== reparseSeq) return;
        showParsedResult(result, false);
        lineEditor.setBusy(false);
      })
      .catch((err: unknown) => {
        if (seq !== reparseSeq) return;
        lineEditor.setBusy(false);
        console.error('Re-parse after edit failed', err);
      });
  }, REPARSE_DELAY_MS);
}

const inspectorListEl = document.getElementById('inspector-list') as HTMLElement;
// Enter or F2 on the list jumps into the edit field for the current line.
inspectorListEl.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== 'F2') return;
  event.preventDefault();
  if (inspectorPanel.hidden) return;
  lineEditor.focusInput();
});

document.addEventListener('keydown', (event) => {
  if (viewer.hidden || !(event.ctrlKey || event.metaKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === 's') {
    event.preventDefault();
    void lineEditor.save();
    return;
  }
  // Text fields keep their own undo.
  const target = event.target as HTMLElement;
  if (target.closest(TYPING_FIELD)) return;
  if (key === 'z' && !event.shiftKey) {
    event.preventDefault();
    lineEditor.undo();
  } else if ((key === 'z' && event.shiftKey) || key === 'y') {
    event.preventDefault();
    lineEditor.redo();
  }
});

window.addEventListener('beforeunload', (event) => {
  if (!lineEditor.isDirty()) return;
  event.preventDefault();
  event.returnValue = '';
});

function setInspectorOpen(open: boolean): void {
  inspectorPanel.hidden = !open;
  inspectorToggle.setAttribute('aria-pressed', String(open));
  viewOptions.inspectorOpen = open;
  saveViewOptions(viewOptions);
  if (open) {
    inspector.refresh();
    // Sync to wherever playback is now, even if "Follow playback" is off.
    const move = currentResult?.moves[currentMoveIndex];
    if (move && inspector.getCurrentLine() < 0) inspector.setCurrentLine(move.line, true);
  }
}

/**
 * Details and Settings share the right-hand side: Settings takes Details'
 * place while it is open, and gives it back when closed.
 */
let detailsBehindSettings = false;
function setSettingsOpen(open: boolean): void {
  if (open === !settingsPanel.hidden) return;
  settingsPanel.hidden = !open;
  settingsToggle.setAttribute('aria-pressed', String(open));
  if (open) {
    detailsBehindSettings = !sidebarPanel.hidden;
    showDetails(false);
  } else if (detailsBehindSettings) {
    detailsBehindSettings = false;
    showDetails(true);
  }
}

function showDetails(open: boolean): void {
  sidebarPanel.hidden = !open;
  detailsToggle.setAttribute('aria-pressed', String(open));
}

function setDetailsOpen(open: boolean): void {
  detailsBehindSettings = false;
  setSettingsOpen(false);
  showDetails(open);
  viewOptions.detailsOpen = open;
  saveViewOptions(viewOptions);
}

detailsToggle.addEventListener('click', () => setDetailsOpen(sidebarPanel.hidden));
sidebarClose.addEventListener('click', () => setDetailsOpen(false));
setDetailsOpen(viewOptions.detailsOpen);

settingsToggle.addEventListener('click', () => setSettingsOpen(settingsPanel.hidden));
settingsClose.addEventListener('click', () => setSettingsOpen(false));

inspectorToggle.addEventListener('click', () => setInspectorOpen(inspectorPanel.hidden));
inspectorClose.addEventListener('click', () => setInspectorOpen(false));
setInspectorOpen(viewOptions.inspectorOpen);

// "I" toggles the inspector, "D" the details panel, "S" the settings, "V" the display panel, unless typing in a field.
document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || viewer.hidden) return;
  const target = event.target as HTMLElement;
  if (target.closest(TYPING_FIELD)) return;
  if (event.key === 'i' || event.key === 'I') setInspectorOpen(inspectorPanel.hidden);
  else if (event.key === 'd' || event.key === 'D') setDetailsOpen(sidebarPanel.hidden);
  else if (event.key === 's' || event.key === 'S') setSettingsOpen(settingsPanel.hidden);
  else if (event.key === 'v' || event.key === 'V') setDisplayOpen(displayPanel.hidden);
});

optInspectorFollow.addEventListener('change', () => {
  viewOptions.inspectorFollowsPlayback = optInspectorFollow.checked;
  saveViewOptions(viewOptions);
  if (optInspectorFollow.checked) onPlaybackMove(currentMoveIndex);
});

optHighlightLine.addEventListener('change', () => {
  viewOptions.highlightCurrentLine = optHighlightLine.checked;
  saveViewOptions(viewOptions);
  updateCurrentLineVisuals(currentLineForVisuals());
});

optCameraFollow.addEventListener('change', () => {
  viewOptions.cameraFollowsTool = optCameraFollow.checked;
  saveViewOptions(viewOptions);
  updateCurrentLineVisuals(currentLineForVisuals());
});

/** Index of the last move produced at or before `line` (moves are in line order), or -1. */
function lastMoveAtOrBefore(moves: readonly Move[], line: number): number {
  let lo = 0;
  let hi = moves.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (moves[mid].line <= line) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** Moves produced by exactly `line`, as [start, end). */
function moveRangeForLine(moves: readonly Move[], line: number): [number, number] {
  const end = lastMoveAtOrBefore(moves, line) + 1;
  let start = end;
  while (start > 0 && moves[start - 1].line === line) start--;
  return [start, end];
}

function layerForMove(moveIndex: number): number | undefined {
  const layers = currentResult?.layers ?? [];
  let lo = 0;
  let hi = layers.length - 1;
  if (hi < 0 || moveIndex < 0) return undefined;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (layers[mid].endMove <= moveIndex) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function lineContext(line: number): LineContext {
  const moves = currentResult?.moves ?? [];
  const [moveStart, moveEnd] = moveRangeForLine(moves, line);
  // A line that moves nothing still sits in the layer of the move before it.
  const anchor = moveEnd > moveStart ? moveStart : moveEnd - 1;
  const layerIndex = layerForMove(anchor);
  return {
    moveStart,
    moveEnd,
    layerIndex,
    layerZ: layerIndex !== undefined ? currentResult?.layers[layerIndex]?.z : undefined,
    feature: moves[anchor]?.feature,
    issues: issuesOnLine(line),
  };
}

/** The line the 3D overlay should mark: the inspector's selection while open, else playback's. */
function currentLineForVisuals(): number {
  if (!inspectorPanel.hidden && inspector.getCurrentLine() >= 0) return inspector.getCurrentLine();
  return currentResult?.moves[currentMoveIndex]?.line ?? -1;
}

/** Called for every scrubber/playback step (every frame while playing) with the move the tool is on. */
function onPlaybackMove(moveIndex: number): void {
  const moveChanged = moveIndex !== currentMoveIndex;
  currentMoveIndex = moveIndex;
  if (selectingFromInspector || !currentResult) return;
  const move = currentResult.moves[moveIndex];
  if (!move) {
    updateCurrentLineVisuals(-1);
    return;
  }
  if (!moveChanged) {
    // Same move, tool further along it: only the follow camera needs to know.
    updateFollowPoint();
    return;
  }
  if (optInspectorFollow.checked && !inspectorPanel.hidden && inspector.getCurrentLine() !== move.line) {
    inspector.setCurrentLine(move.line, true);
  }
  updateCurrentLineVisuals(move.line);
}

function updateFollowPoint(): void {
  const tcp = optCameraFollow.checked ? currentToolpath?.getToolPosition() : null;
  viewerScene.setFollowPoint(tcp ?? null);
}

/** Repaints the 3D current-line highlight and moves the follow camera. */
function updateCurrentLineVisuals(line: number): void {
  const moves = currentResult?.moves ?? [];
  // Only the part of the line that's revealed: mid-arc playback shows a partial arc.
  let [start, end] = line >= 0 ? moveRangeForLine(moves, line) : [0, 0];
  end = Math.min(end, currentMoveIndex + 1);
  start = Math.min(start, end);

  currentMoveHighlight.object.visible = optHighlightLine.checked;
  currentMoveHighlight.object.position.y = currentToolpath?.getLift(end - 1) ?? 0;
  currentMoveHighlight.show(optHighlightLine.checked ? moves.slice(start, end) : []);
  currentMoveHighlight.setRadius(highlightRadius());

  updateFollowPoint();
}

// The whole page accepts a dropped file, so a near-miss beside the box still
// loads it rather than the browser navigating away to display the file.
initDropZone({ container: dropZone, input: fileInput, dropTarget: document.body }, (file) => {
  loadFile(file).catch((err) => {
    console.error('Failed to parse G-code file', err);
    alert(`Could not read this file as G-code: ${err instanceof Error ? err.message : err}`);
  });
});

/** Resolves the machine select's value to a profile: preset, the loaded file's own declared machine, or none. */
function selectedMachine(): MachineProfile | undefined {
  if (machineSelect.value === FIT_TO_MODEL_ID) return undefined;
  if (machineSelect.value === FILE_DECLARED_MACHINE_ID) return fileDeclaredMachine ?? undefined;
  return getMachineProfile(machineSelect.value);
}

/** Applies the currently selected machine (or "fit to model") to the scene and refreshes the sidebar warning. */
/**
 * `reframe` rebuilds the plate and frames the camera (new file, new machine);
 * `keepCamera` rebuilds the plate but leaves the view alone (re-parse after an
 * edit); `sidebar` only repaints the sidebar (timing or file name changed).
 */
function applyBuildVolume(mode: 'reframe' | 'keepCamera' | 'sidebar' = 'reframe'): void {
  if (!currentResult) return;
  const machine = selectedMachine();
  fileNameLabel.textContent = currentFileName;
  fileNameLabel.title = currentFileName;
  renderSidebar(sidebarContent, currentResult, {
    warning: outOfBoundsWarning(printBounds(currentResult), machine),
    scaleName: currentScaleName,
    derivedBeadWidthMm: currentDerivedBeadWidthMm,
    estimatedSeconds: currentTimeline?.totalSeconds,
    movesUsingDefaultFeed: currentTimeline?.movesUsingDefaultFeed,
  });
  if (mode === 'sidebar') return;
  viewerScene.setBuildVolume({ bounds: printBounds(currentResult), machine, keepCamera: mode === 'keepCamera' });
}

const formatMm = (mm: number) => `${Number(mm.toFixed(3))} mm`;

/** Reconfigures a range slider to a profile's min/max/step and sets its value + label. */
function configureSlider(slider: HTMLInputElement, label: HTMLElement, range: SliderRange, value: number): void {
  slider.min = String(range.min);
  slider.max = String(range.max);
  slider.step = String(range.step);
  slider.value = String(value);
  // The slider snaps to its step: show what is drawn.
  label.textContent = formatMm(Number(slider.value));
}

/** Adds/removes the "machine from file header" option in the machine dropdown for the file just loaded. */
function updateFileDeclaredMachineOption(): void {
  const existing = machineSelect.querySelector<HTMLOptionElement>(`option[value="${FILE_DECLARED_MACHINE_ID}"]`);
  existing?.remove();
  if (machineSelect.value === '') machineSelect.value = FIT_TO_MODEL_ID;
  if (!fileDeclaredMachine) return;

  const option = document.createElement('option');
  option.value = FILE_DECLARED_MACHINE_ID;
  const { x, y, z } = fileDeclaredMachine.size;
  option.textContent = `${fileDeclaredMachine.name} (${x}×${y}×${z}mm, from file)`;
  machineSelect.appendChild(option);
  machineSelect.value = FILE_DECLARED_MACHINE_ID;
}

/**
 * Falls back to "Fit to model" when the file says nothing about its machine and
 * the preset still selected from a previous file cannot hold it. Without this a
 * metre-scale headless file loads onto whatever desktop plate was last chosen,
 * and the whole view stays at the wrong scale. A deliberate choice that still
 * fits the print is left alone.
 */
function fitToModelIfPresetTooSmall(result: ParseResult): void {
  if (result.metadata.machineName || result.metadata.buildVolume) return;
  const machine = selectedMachine();
  if (!machine) return;
  if (!outOfBoundsWarning(printBounds(result), machine)) return;
  machineSelect.value = FIT_TO_MODEL_ID;
}

/** Largest model dimension, used to scale in-scene annotations. */
function sceneSize(): number {
  if (!currentResult) return 100;
  const { min, max } = printBounds(currentResult);
  return Math.max(max.x - min.x, max.y - min.y, max.z - min.z, 1);
}

/** Bounds for the drawn box: the printed part, available as soon as the file is parsed. */
function boundingBoxBounds(): Bounds | null {
  return currentResult ? printBounds(currentResult) : null;
}

function refreshBoundingBox(): void {
  if (boundingBox) {
    viewerScene.scene.remove(boundingBox.object);
    boundingBox.dispose();
    boundingBox = null;
  }
  const bounds = boundingBoxBounds();
  if (!toggleBoundingBox.checked || !bounds) return;
  boundingBox = createBoundingBoxHelper(bounds, sceneTheme);
  boundingBox.object.visible = sectionControls.getState().spreadPct === 0;
  viewerScene.scene.add(boundingBox.object);
}

function refreshIssueMarkers(): void {
  if (issueMarkers) {
    viewerScene.scene.remove(issueMarkers.object);
    issueMarkers.dispose();
    issueMarkers = null;
  }
  const total = (groups: IssueGroup[] | undefined) => (groups ? groups.reduce((sum, g) => sum + g.count, 0) : null);
  renderCount(analysisCount, total(currentReport?.groups));
  renderCount(supportCount, total(supportReport?.groups));
  renderCount(collisionCount, total(collisionReport?.groups));

  const groups = toggleIssueMarkers.checked ? allIssueGroups() : [];
  updateLineIssues(groups);
  if (groups.length > 0) {
    issueMarkers = createIssueMarkers(groups, sceneSize());
    issueMarkers.setHeightMap(drawnHeight);
    viewerScene.scene.add(issueMarkers.object);
  }
  syncIssueSlice(true);
}

/** Every issue group found so far, most serious first: the first one on a line colours its mark. */
function allIssueGroups(): IssueGroup[] {
  return [...(currentReport?.groups ?? []), ...(collisionReport?.groups ?? []), ...(supportReport?.groups ?? [])];
}

/** Works out which G-code lines the issues are on, for the marks in the inspector. */
function updateLineIssues(groups: IssueGroup[]): void {
  const had = lineIssues !== null;
  lineIssues = null;
  issueKinds = groups.map(({ kind, label }) => ({ kind, label }));
  if (currentResult && groups.length > 0) {
    const mask = new Uint16Array(currentResult.lineCount);
    groups.forEach((group, k) => {
      for (const move of group.moves) mask[currentResult!.moves[move].line] |= 1 << k;
    });
    lineIssues = mask;
  }
  if (had || lineIssues) inspector.issuesChanged();
}

const NO_ISSUES: readonly LineIssue[] = [];
function issuesOnLine(line: number): readonly LineIssue[] {
  const mask = lineIssues?.[line] ?? 0;
  return mask === 0 ? NO_ISSUES : issueKinds.filter((_, k) => mask & (1 << k));
}

/** Follows the slice on screen: only the issues in the layers shown so far are marked; the lists dim the rest. */
let shownSlice = '';
function syncIssueSlice(force = false): void {
  const visibleMoves = currentToolpath?.getVisibleMoveCount() ?? 0;
  // Most playback frames are still on the same move.
  const slice = `${visibleMoves}:${firstShownLayer}`;
  if (!force && slice === shownSlice) return;
  shownSlice = slice;
  issueMarkers?.setSlice(visibleMoves, firstShownLayer);
  const groups = new Map(allIssueGroups().map((g) => [g.kind as string, g]));
  if (groups.size === 0) return;
  for (const container of [analysisResults, supportResults, collisionResults]) {
    markShownIssues(container, (kind, index) => {
      const issue = groups.get(kind)?.issues[index];
      return !issue || visibleSpot(issue, visibleMoves, firstShownLayer) !== null;
    });
  }
}

/** Runs the collision/volume checks in a worker; a newer run supersedes an in-flight one. */
function runAnalysis(): void {
  if (!packed) return;
  pendingAnalysis?.cancel();
  currentReport = null;
  refreshIssueMarkers();
  renderAnalysisPanel(analysisResults, { state: 'running' });

  const machine = selectedMachine();
  const run = analyzeToolpathAsync(packed, {
    volume: machine ? machineBuildVolume(machine) : undefined,
  });
  pendingAnalysis = run;

  run.promise
    .then((report) => {
      pendingAnalysis = null;
      currentReport = report;
      const status: AnalysisStatus = { state: 'ready', report };
      renderAnalysisPanel(analysisResults, status);
      refreshIssueMarkers();
      refreshBoundingBox();
    })
    .catch((err: unknown) => {
      if (err instanceof Error && err.name === 'AbortError') return;
      pendingAnalysis = null;
      const message = err instanceof Error ? err.message : String(err);
      renderAnalysisPanel(analysisResults, { state: 'error', message: `Analysis failed: ${message}` });
    });
}

/**
 * Overhang / bridge / unsupported analysis for the selected material, in a
 * worker. Runs on load and whenever the material limits or the bead width
 * change; a newer run supersedes an in-flight one.
 */
function runSupportAnalysis(): void {
  if (!packed) return;
  pendingSupport?.cancel();
  supportReport = null;
  currentToolpath?.setSupportClasses(null);
  refreshIssueMarkers();
  const profile = materialSettings.getProfile();
  renderSupportPanel(supportResults, { state: 'running', profileName: profile.name }, supportClassCss);

  const run = runAnalysisJob('support', packed, { profile, beadWidthMm: Number(extrusionWidthSlider.value) });
  pendingSupport = run;
  run.promise
    .then((report) => {
      pendingSupport = null;
      supportReport = report;
      currentToolpath?.setSupportClasses(report.classes);
      viewerScene.invalidate();
      const status: SupportStatus = { state: 'ready', report };
      renderSupportPanel(supportResults, status, supportClassCss);
      refreshIssueMarkers();
    })
    .catch((err: unknown) => {
      if (err instanceof Error && err.name === 'AbortError') return;
      pendingSupport = null;
      const message = err instanceof Error ? err.message : String(err);
      renderSupportPanel(supportResults, { state: 'error', message: `Support analysis failed: ${message}` }, supportClassCss);
    });
}

/** Drops collision results that no longer match the file, material or bead width. */
function resetCollisions(): void {
  pendingCollision?.cancel();
  pendingCollision = null;
  const had = collisionReport !== null;
  collisionReport = null;
  renderCollisionPanel(collisionResults, { state: 'idle' });
  collisionRunButton.textContent = 'Check';
  if (had) refreshIssueMarkers();
}

/** The on-demand collision check: only runs when asked for, so loading stays fast. */
function runCollisionAnalysis(): void {
  if (!packed) return;
  pendingCollision?.cancel();
  collisionReport = null;
  refreshIssueMarkers();
  renderCollisionPanel(collisionResults, { state: 'running' });
  collisionRunButton.disabled = true;

  const profile = materialSettings.getProfile();
  const run = runAnalysisJob('collisions', packed, {
    beadWidthMm: Number(extrusionWidthSlider.value),
    nozzleClearanceMm: profile.nozzleClearanceMm,
  });
  pendingCollision = run;
  run.promise
    .then((report) => {
      pendingCollision = null;
      collisionReport = report;
      const status: CollisionStatus = { state: 'ready', report };
      renderCollisionPanel(collisionResults, status);
      collisionRunButton.textContent = 'Re-check';
      refreshIssueMarkers();
    })
    .catch((err: unknown) => {
      if (err instanceof Error && err.name === 'AbortError') return;
      pendingCollision = null;
      const message = err instanceof Error ? err.message : String(err);
      renderCollisionPanel(collisionResults, { state: 'error', message: `Collision check failed: ${message}` });
    })
    .finally(() => {
      collisionRunButton.disabled = false;
    });
}

function outOfBoundsWarning(bounds: Bounds, machine: MachineProfile | undefined): string | undefined {
  if (!machine) return undefined;
  const sizeX = bounds.max.x - bounds.min.x;
  const sizeY = bounds.max.y - bounds.min.y;
  const sizeZ = bounds.max.z - bounds.min.z;
  if (sizeX > machine.size.x || sizeY > machine.size.y || sizeZ > machine.size.z) {
    return `Model exceeds the ${machine.name}'s build volume.`;
  }
  return undefined;
}

/** Bumped per opened file, so a slow parse of an earlier file can't land on top of a later one. */
let loadSeq = 0;

async function loadFile(file: File): Promise<void> {
  // eslint-disable-next-line no-alert
  if (lineEditor.isDirty() && !confirm('You have unsaved edits. Open the new file and discard them?')) return;
  const seq = ++loadSeq;
  // The worker parses; the inspector needs the raw lines on this side. Both
  // split on the same pattern, so Move.line indexes these lines directly.
  const [result, text] = await Promise.all([parseGCodeFile(file), file.text()]);
  if (seq !== loadSeq) return;
  if (reparseTimer) clearTimeout(reparseTimer);
  reparseSeq++; // drop any re-parse of the previous file still in flight
  lineEditor.setBusy(false);
  const buffer = lineEditor.load(text);
  explainer = createLineInspector(buffer.lines);
  currentMoveIndex = -1;
  currentFileName = file.name;
  inspector.setSource({
    lines: buffer.lines,
    explain: (i) => explainer!.explain(i),
    context: lineContext,
    isEdited: (i) => buffer.isEdited(i),
    isNew: (i) => buffer.isNew(i),
    issues: issuesOnLine,
  });
  showParsedResult(result, true);
}

/**
 * Puts a parse result on screen. `fresh` is a newly opened file: detect its
 * machine, size the bead sliders and frame the camera. Otherwise it's the
 * same file re-parsed after an edit: keep the user's machine, slider values,
 * camera and position in the file, and only swap the geometry.
 */
function showParsedResult(result: ParseResult, fresh: boolean): void {
  currentResult = result;
  mixPrediction = null;
  currentReport = null;
  pendingSupport?.cancel();
  pendingSupport = null;
  supportReport = null;

  if (currentToolpath) {
    viewerScene.scene.remove(currentToolpath.object);
    currentToolpath.dispose();
  }

  // Desktop FDM and large-format (3DCP) files get different bead-size slider
  // ranges and defaults — a 0.4mm nozzle scale is useless for 8mm concrete layers.
  const profile = classifyScale(result);
  currentScaleName = profile.name;

  currentToolpath = buildToolpath(result.moves, result.layers, profile);
  viewerScene.scene.add(currentToolpath.object);
  currentToolpath.setShowTravel(toggleTravel.checked);
  currentToolpath.setShowExtrusion(toggleExtrusion.checked);

  // Mixing-extruder files: the file's own compensation and E/mm, and open on
  // the mix colours when the user hasn't picked another colour mode.
  const mixing = result.mixing;
  mixRange = mixing ? commandedRange(mixing.commanded) : { min: 0, max: 0 };
  if (fresh) {
    mixingSettings.setFile(
      mixing
        ? {
            compensation: mixing.delayCompensation,
            ePerMm: mixing.ePerMm,
            labels: [mixing.materials[0].label, mixing.materials[1].label],
            names: [mixing.materials[0].name, mixing.materials[1].name],
          }
        : null,
    );
    if (mixing && appearance.colorMode === 'move-type') {
      colorModeSelect.value = 'mix';
      colorModeSelect.dispatchEvent(new Event('change'));
    }
  }
  refreshMixing();
  applyToolpathAppearance();

  if (fresh) {
    // Prefer the file's own declared bead width/layer height, then sizes
    // measured from its geometry, over whatever a previous file left behind.
    const { beadWidthMm, layerHeightMm } = resolveBeadSize(result, profile);
    currentDerivedBeadWidthMm = isBeadWidthDerived(result) ? beadWidthMm : undefined;
    configureSlider(extrusionWidthSlider, extrusionWidthLabel, profile.beadWidth, beadWidthMm);
    configureSlider(layerHeightSlider, layerHeightLabel, profile.layerHeight, layerHeightMm);

    // A build volume declared in the file's header beats preset matching by name.
    fileDeclaredMachine = machineFromMetadata(result.metadata) ?? null;
    updateFileDeclaredMachineOption();
    if (!fileDeclaredMachine && result.metadata.machineName) {
      const matched = findMachineByName(result.metadata.machineName);
      if (matched) machineSelect.value = matched.id;
    }
    fitToModelIfPresetTooSmall(result);
  }
  currentToolpath.setExtrusionWidth(Number(extrusionWidthSlider.value));
  currentToolpath.setLayerHeight(Number(layerHeightSlider.value));

  packed = packToolpath(result.moves, result.layers);
  measureTool.setVertices(extractVertices(packed));
  measureTool.setSceneSize(sceneSize());

  currentTimeline = computeTimeline(result.moves, motionSettings);

  layerFromSlider.max = String(Math.max(0, result.layers.length - 1));
  layerFromSlider.value = '0';

  applyBuildVolume(fresh ? 'reframe' : 'keepCamera');
  // After an edit, resetting the scrubber mustn't drag the inspector's selection to the end.
  const editedLine = fresh ? -1 : inspector.getCurrentLine();
  selectingFromInspector = !fresh;
  playback.setTimeline(playbackTimeline(result, currentTimeline));
  selectingFromInspector = false;
  updateLayerClip();
  if (fresh) sectionControls.reset();
  const { min, max } = printBounds(result);
  sectionControls.setRanges({
    x: { min: min.x, max: max.x },
    y: { min: min.y, max: max.y },
    z: { min: min.z, max: max.z },
  });
  syncMeasureVisibility();
  refreshBoundingBox();
  runAnalysis();
  if (fresh) {
    // A file that names its material ("Material: Concrete", "filament_type = PLA") picks the limits.
    const declared = matchMaterialProfile(result.metadata.material ?? result.metadata.filamentType);
    if (declared) materialSettings.setProfileId(declared.id); // re-runs the support analysis if it changed
  }
  if (!supportReport && !pendingSupport) runSupportAnalysis();
  resetCollisions();

  if (fresh) {
    startScreen.hidden = true;
    viewer.hidden = false;
    viewerScene.resize();
    if (!inspectorPanel.hidden) inspector.refresh();
    return;
  }

  // After an edit: show the toolpath as it stands once the edited line has run,
  // and refresh the explanation with the new line → move mapping.
  if (editedLine >= 0) {
    selectingFromInspector = true;
    playback.showMove(lastMoveAtOrBefore(result.moves, editedLine));
    selectingFromInspector = false;
    updateCurrentLineVisuals(editedLine);
  }
  inspector.refreshDetail();
}

// The scene only redraws when asked (see ViewerScene.render). Anything the
// user does may change the picture, so every input asks for a frame;
// worker results and playback ask for theirs where they land.
// Pointer movement and the wheel aren't among them: orbiting and zooming
// report their own changes (without redrawing the shadows), and a passing
// mouse shouldn't redraw a few hundred thousand beads.
for (const type of ['pointerdown', 'pointerup', 'keydown', 'keyup', 'input', 'change', 'click']) {
  window.addEventListener(type, () => viewerScene.invalidate(), { capture: true, passive: true });
}

function animate(): void {
  requestAnimationFrame(animate);
  viewerScene.render();
}
animate();
