export { createViewerScene } from './scene';
export type { ViewerScene, BuildVolumeOptions, ViewPreset, Projection, ViewerCamera, BackgroundMode, Lighting } from './scene';
export { BACKGROUND_MODES } from './scene';
export { buildToolpath, DEFAULT_EXTRUSION_WIDTH, DEFAULT_LAYER_HEIGHT, COLOR_MODES, MIX_COLOR_MODES, RENDER_MODES, CORNER_STYLES } from './toolpath';
export type { Toolpath, ColorMode, RenderMode, CornerStyle, LayerCount, MixColorData } from './toolpath';
export { SECTION_AXES, spreadHeight } from './section';
export type { SectionAxis, SectionCut } from './section';
export {
  MACHINE_PRESETS,
  FIT_TO_MODEL_ID,
  FILE_DECLARED_MACHINE_ID,
  getMachineProfile,
  findMachineByName,
  machineFromMetadata,
  machineBuildVolume,
} from './machines';
export type { MachineProfile } from './machines';
export {
  classifyScale,
  resolveBeadSize,
  printBounds,
  isBeadWidthDerived,
  DESKTOP_PROFILE,
  LARGE_FORMAT_PROFILE,
} from './scale';
export type { ScaleProfile, SliderRange } from './scale';
export { createBoundingBoxHelper, createIssueMarkers } from './annotations';
export type { Annotation, IssueMarkers } from './annotations';
export { DEFAULT_CORNER_BULGE } from './bulge';
export { createMeasureTool } from './measure';
export type { MeasureTool, MeasureState, MeasureResult } from './measure';
export {
  SCENE_THEMES,
  MATERIAL_PRESETS,
  DEFAULT_MATERIAL_ID,
  DEFAULT_SOLID_BACKGROUND,
  ISSUE_COLORS,
  SUPPORT_CLASS_COLORS,
  DEFAULT_MIX_COLORS,
  MIX_DEVIATION_LEGEND,
} from './colors';
export { setLabelSizing } from './labels';
export type { LabelSizing } from './labels';
export type { Theme, SceneTheme } from './colors';
export { createCurrentMoveHighlight } from './highlight';
export type { CurrentMoveHighlight } from './highlight';
