import * as THREE from 'three';
import type { Layer, Move } from '../parser';
import {
  EXTRUSION_COLOR,
  POINT_MARKER_COLOR,
  TRAVEL_COLOR,
  featureToColor,
  heightToColor,
  layerToColor,
  mixDeviationToColor,
  mixToColor,
  speedToColor,
  supportClassToColor,
  SUPPORT_TRAVEL_COLOR,
  toolToColor,
} from './colors';
import { DESKTOP_PROFILE, type ScaleProfile } from './scale';
import { bulgeProfile, partialProfile, RING_COUNT } from './bulge';
import { sectionPlane, spreadHeight, type SectionCut } from './section';
import { createTubeMesh, type TubeMesh, type TubeStyle } from './tubes';

/**
 * `move-type` paints extrusion in the material colour and travel blue.
 * `support` paints each bead by the support analysis (overhangs, bridges,
 * unsupported runs) — see setSupportClasses.
 * `mix`, `mix-nozzle` and `mix-deviation` are for two-material mixing
 * extruders: the mix as commanded in the file, as predicted at the nozzle
 * after the mixing delay, and how far apart those are — see setMixData.
 */
export type ColorMode =
  | 'move-type'
  | 'feature'
  | 'speed'
  | 'layer'
  | 'height'
  | 'tool'
  | 'support'
  | 'mix'
  | 'mix-nozzle'
  | 'mix-deviation';
export const COLOR_MODES: readonly ColorMode[] = [
  'move-type',
  'feature',
  'speed',
  'layer',
  'height',
  'tool',
  'support',
  'mix',
  'mix-nozzle',
  'mix-deviation',
];
/** Colour modes that need mix data (a mixing-extruder file). */
export const MIX_COLOR_MODES: readonly ColorMode[] = ['mix', 'mix-nozzle', 'mix-deviation'];

/** Per-move mix values for the `mix*` colour modes, all indexed like the parsed moves. */
export interface MixColorData {
  /** Share of B as written in the file. */
  commanded: Float32Array;
  /** Predicted share of B at the nozzle. */
  nozzle: Float32Array;
  /** |nozzle − intended|. */
  deviation: Float32Array;
  /** CSS colours of material A and B. */
  colorA: string;
  colorB: string;
}
/** How beads look where the path turns: constant width, or Rhino_PyWorkshop's `bulge` corner (see bulge.ts). */
export type CornerStyle = 'round' | 'bulge';
export const CORNER_STYLES: readonly CornerStyle[] = ['round', 'bulge'];

/**
 * `tubes` is the lit, solid bead: the fast default. `technical` (matte,
 * outlined), `realistic` (shadows, reflections), `flat`, `wireframe` and
 * `xray` are tube variants; `lines` is 1px lines.
 */
export type RenderMode = 'tubes' | 'technical' | 'realistic' | 'flat' | 'wireframe' | 'xray' | 'lines';
export const RENDER_MODES: readonly RenderMode[] = [
  'tubes',
  'technical',
  'realistic',
  'xray',
  'flat',
  'wireframe',
  'lines',
];

const TUBE_STYLE: Record<Exclude<RenderMode, 'lines'>, TubeStyle> = {
  tubes: 'shaded',
  technical: 'technical',
  realistic: 'realistic',
  flat: 'flat',
  wireframe: 'wireframe',
  xray: 'xray',
};

export const DEFAULT_EXTRUSION_WIDTH = DESKTOP_PROFILE.beadWidth.default;
export const DEFAULT_LAYER_HEIGHT = DESKTOP_PROFILE.layerHeight.default;

export interface LayerCount {
  extrusion: number;
  travel: number;
}

export interface Toolpath {
  /** Single object to add/remove from the scene; internally swaps lines <-> tubes. */
  object: THREE.Object3D;
  totalMoves: number;
  layerCount: number;
  setVisibleThroughLayer(layerIndex: number): void;
  setVisibleThroughMove(moveIndex: number): void;
  setShowTravel(show: boolean): void;
  setColorMode(mode: ColorMode): void;
  /** Extrusion colour for the `move-type` ("Material") colour mode, any CSS colour. */
  setMaterialColor(color: string): void;
  setRenderMode(mode: RenderMode): void;
  /** Corner style of the tubes, and for `bulge` the extra width at a 180° turn as a share of the bead width. */
  setCorners(style: CornerStyle, bulge: number): void;
  /** Horizontal bead width (nozzle diameter) — the tube's cross-section is wider than it is tall. */
  setExtrusionWidth(width: number): void;
  /** Vertical bead height (layer height) — the tube's cross-section is wider than it is tall. */
  setLayerHeight(height: number): void;
  /**
   * Smooth-playback reveal: moves before `moveIndex` are drawn in full, move
   * `moveIndex` only up to `fraction` (0–1) of its length, and the tool marker
   * sits at that point. `fraction` 1 is the same as setVisibleThroughMove(moveIndex).
   */
  setProgress(moveIndex: number, fraction: number): void;
  /** Where the tool marker is drawn, in G-code coordinates (end of the revealed path, raised with its layer by the spread). */
  getToolPosition(): { x: number; y: number; z: number } | null;
  setShowExtrusion(show: boolean): void;
  /**
   * Hides everything below a G-code Z height (layer-range view). `null` shows
   * the whole toolpath again.
   */
  setClipBelow(z: number | null): void;
  /** Cuts the toolpath open along a plane, with the cut beads filled in; null closes it. */
  setSection(cut: SectionCut | null): void;
  /**
   * Exploded view: widens the gaps between layers by this factor (0 = as
   * printed). Drawing only; the parsed moves don't change.
   */
  setSpread(spread: number): void;
  /** How far a move is raised by the spread, mm. */
  getLift(moveIndex: number): number;
  /** Darkness of the bead outlines in the `technical` render mode, 0–1. */
  setOutline(strength: number): void;
  /** Shows/hides the highlighted sphere marking the last revealed point (Points scrub mode). */
  setPointMarkerVisible(visible: boolean): void;
  /** Tool marker diameter as a fraction of the bead width (1 = as wide as the bead). */
  setPointMarkerSize(fraction: number): void;
  /**
   * Per-move support classes (indexed like the parsed moves) for the
   * `support` colour mode; null until the analysis has run, which paints
   * everything neutral grey.
   */
  setSupportClasses(classes: Uint8Array | null): void;
  /** Mix values and material colours for the `mix*` colour modes; null paints them grey. */
  setMixData(data: MixColorData | null): void;
  /** Number of leading moves currently revealed by the scrubber. */
  getVisibleMoveCount(): number;
  dispose(): void;
}

/** Per-subset context a colour mode needs to resolve a move's colour. */
interface ColorContext {
  minFeedrate: number;
  maxFeedrate: number;
  totalLayers: number;
  minZ: number;
  maxZ: number;
  /** Layer index of each move, parallel to the move subset being coloured. */
  layerIndexFor: number[];
  /** Index into the full move list of each move, parallel to the subset. */
  moveIndexFor: number[];
  /** Whether the subset is travel (the support mode greys it out). */
  travel: boolean;
  support: { classes: Uint8Array | null };
  mix: { data: MixColorData | null; a: THREE.Color; b: THREE.Color };
}

function resolveMoveColor(
  move: Move,
  index: number,
  mode: ColorMode,
  fallback: THREE.Color,
  ctx: ColorContext,
  out: THREE.Color,
): THREE.Color {
  switch (mode) {
    case 'speed':
      return speedToColor(move.feedrate, ctx.minFeedrate, ctx.maxFeedrate, out);
    case 'layer':
      return layerToColor(ctx.layerIndexFor[index], ctx.totalLayers, out);
    case 'feature':
      return featureToColor(move.feature, out);
    case 'height':
      return heightToColor((move.z0 + move.z1) / 2, ctx.minZ, ctx.maxZ, out);
    case 'tool':
      return toolToColor(move.tool, out);
    case 'support':
      if (ctx.travel) return out.copy(SUPPORT_TRAVEL_COLOR);
      return supportClassToColor(ctx.support.classes?.[ctx.moveIndexFor[index]], out);
    case 'mix':
    case 'mix-nozzle':
    case 'mix-deviation': {
      if (ctx.travel) return out.copy(SUPPORT_TRAVEL_COLOR);
      const data = ctx.mix.data;
      const i = ctx.moveIndexFor[index];
      if (mode === 'mix-deviation') return mixDeviationToColor(data ? data.deviation[i] : NaN, undefined, out);
      const share = data ? (mode === 'mix' ? data.commanded[i] : data.nozzle[i]) : NaN;
      return mixToColor(share, ctx.mix.a, ctx.mix.b, out);
    }
    default:
      return out.copy(fallback);
  }
}

/**
 * G-code is Z-up (X/Y horizontal, Z vertical); Three.js's convention here is
 * Y-up. Map gcode (x, y, z) -> three (x, z, -y): a -90deg rotation about X
 * that keeps the scene right-handed.
 */
function toSceneVec(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(x, z, -y);
}

function writePosition(positions: Float32Array, offset: number, x: number, y: number, z: number): void {
  positions[offset] = x;
  positions[offset + 1] = z;
  positions[offset + 2] = -y;
}

function buildLineGeometry(moves: Move[]): THREE.BufferGeometry {
  const positions = new Float32Array(moves.length * 6);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const o = i * 6;
    writePosition(positions, o, m.x0, m.y0, m.z0);
    writePosition(positions, o + 3, m.x1, m.y1, m.z1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(moves.length * 6), 3));
  return geometry;
}

function applyLineColors(
  geometry: THREE.BufferGeometry,
  moves: Move[],
  mode: ColorMode,
  fallback: THREE.Color,
  ctx: ColorContext,
): void {
  const colorAttr = geometry.getAttribute('color') as THREE.BufferAttribute;
  const colors = colorAttr.array as Float32Array;
  const tmp = new THREE.Color();

  for (let i = 0; i < moves.length; i++) {
    const color = resolveMoveColor(moves[i], i, mode, fallback, ctx, tmp);
    const o = i * 6;
    colors[o] = color.r;
    colors[o + 1] = color.g;
    colors[o + 2] = color.b;
    colors[o + 3] = color.r;
    colors[o + 4] = color.g;
    colors[o + 5] = color.b;
  }
  colorAttr.needsUpdate = true;
}

/** Tubes take the colours already worked out for the lines, one per move. */
function copyColorsToTubes(mesh: THREE.InstancedMesh, lines: THREE.BufferGeometry, count: number): void {
  if (count === 0) return;
  if (!mesh.instanceColor) mesh.setColorAt(0, new THREE.Color());
  const from = lines.getAttribute('color').array;
  const to = mesh.instanceColor!.array;
  for (let i = 0; i < count; i++) {
    to[i * 3] = from[i * 6];
    to[i * 3 + 1] = from[i * 6 + 1];
    to[i * 3 + 2] = from[i * 6 + 2];
  }
  mesh.instanceColor!.needsUpdate = true;
}

function computeLayerCounts(layers: Layer[], moves: Move[]): LayerCount[] {
  const counts: LayerCount[] = [];
  let extrusion = 0;
  let travel = 0;
  for (const layer of layers) {
    for (let i = layer.startMove; i < layer.endMove; i++) {
      if (moves[i].extruding) extrusion++;
      else travel++;
    }
    counts.push({ extrusion, travel });
  }
  return counts;
}

/** Cumulative extrusion/travel counts through each move index, for point-level scrubbing. */
function computeMovePrefixCounts(moves: Move[]): { extrusion: Uint32Array; travel: Uint32Array } {
  const extrusion = new Uint32Array(moves.length + 1);
  const travel = new Uint32Array(moves.length + 1);
  for (let i = 0; i < moves.length; i++) {
    extrusion[i + 1] = extrusion[i] + (moves[i].extruding ? 1 : 0);
    travel[i + 1] = travel[i] + (moves[i].extruding ? 0 : 1);
  }
  return { extrusion, travel };
}

const PLACEHOLDER_MOVE: Move = { x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, extruding: true, feedrate: 0, line: 0 };

function buildPointMarker(): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(1, 16, 12);
  // Drawn over the toolpath so a marker thinner than the bead isn't buried in it.
  const material = new THREE.MeshBasicMaterial({ color: POINT_MARKER_COLOR, depthTest: false, transparent: true });
  const marker = new THREE.Mesh(geometry, material);
  marker.renderOrder = 11;
  marker.visible = false;
  marker.frustumCulled = false;
  return marker;
}

/**
 * Builds toolpath geometry once; layer/point scrubbing after this is just a
 * drawRange/count update. `profile` sets the bead-size clamp range — pass the
 * large-format profile for 3DCP files or centimetre-scale beads get crushed
 * to desktop-printer sizes.
 */
export function buildToolpath(moves: Move[], layers: Layer[], profile: ScaleProfile = DESKTOP_PROFILE): Toolpath {
  const extrudeMoves: Move[] = [];
  const travelMoves: Move[] = [];
  const extrudeLayerIndex: number[] = [];
  const travelLayerIndex: number[] = [];
  const extrudeMoveIndex: number[] = [];
  const travelMoveIndex: number[] = [];
  let minFeedrate = Infinity;
  let maxFeedrate = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  let layerCursor = 0;
  for (let i = 0; i < moves.length; i++) {
    while (layerCursor < layers.length - 1 && i >= layers[layerCursor].endMove) layerCursor++;
    const move = moves[i];
    if (move.extruding) {
      extrudeMoves.push(move);
      extrudeLayerIndex.push(layerCursor);
      extrudeMoveIndex.push(i);
    } else {
      travelMoves.push(move);
      travelLayerIndex.push(layerCursor);
      travelMoveIndex.push(i);
    }
    if (move.extruding) {
      minZ = Math.min(minZ, move.z0, move.z1);
      maxZ = Math.max(maxZ, move.z0, move.z1);
    }
    if (move.feedrate > 0) {
      minFeedrate = Math.min(minFeedrate, move.feedrate);
      maxFeedrate = Math.max(maxFeedrate, move.feedrate);
    }
  }
  if (!Number.isFinite(minFeedrate)) {
    minFeedrate = 0;
    maxFeedrate = 0;
  }

  if (!Number.isFinite(minZ)) {
    minZ = 0;
    maxZ = 0;
  }

  const ranges = { minFeedrate, maxFeedrate, minZ, maxZ, totalLayers: layers.length };
  const support: ColorContext['support'] = { classes: null };
  const mix: ColorContext['mix'] = { data: null, a: new THREE.Color(), b: new THREE.Color() };
  const extrudeCtx: ColorContext = {
    ...ranges,
    layerIndexFor: extrudeLayerIndex,
    moveIndexFor: extrudeMoveIndex,
    travel: false,
    support,
    mix,
  };
  const travelCtx: ColorContext = {
    ...ranges,
    layerIndexFor: travelLayerIndex,
    moveIndexFor: travelMoveIndex,
    travel: true,
    support,
    mix,
  };
  const materialColor = EXTRUSION_COLOR.clone();
  let colorMode: ColorMode = 'move-type';
  let markerFraction = 0.6;

  const extrusionGeometry = buildLineGeometry(extrudeMoves);
  const travelGeometry = buildLineGeometry(travelMoves);
  applyLineColors(extrusionGeometry, extrudeMoves, 'move-type', materialColor, extrudeCtx);
  applyLineColors(travelGeometry, travelMoves, 'move-type', TRAVEL_COLOR, travelCtx);

  const extrusionLinesMaterial = new THREE.LineBasicMaterial({ vertexColors: true });
  const travelMaterial = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.35 });

  const extrusionLines = new THREE.LineSegments(extrusionGeometry, extrusionLinesMaterial);
  const travelLines = new THREE.LineSegments(travelGeometry, travelMaterial);
  extrusionLines.frustumCulled = false;
  travelLines.frustumCulled = false;

  let extrusionWidth = profile.beadWidth.default;
  let layerHeight = profile.layerHeight.default;
  const extrusionTubes: TubeMesh = createTubeMesh(extrudeMoves, extrusionWidth / 2, layerHeight / 2);
  copyColorsToTubes(extrusionTubes.mesh, extrusionGeometry, extrudeMoves.length);
  extrusionTubes.mesh.frustumCulled = false;
  extrusionTubes.mesh.visible = false;

  const pointMarker = buildPointMarker();

  // The move playback is part-way through, drawn separately so the full-move
  // buffers above only ever change their draw counts.
  const partialLineGeometry = new THREE.BufferGeometry();
  partialLineGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  partialLineGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(6), 3));
  const partialExtrusionMaterial = new THREE.LineBasicMaterial({ vertexColors: true });
  const partialTravelMaterial = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.35 });
  const partialLine = new THREE.LineSegments(partialLineGeometry, partialExtrusionMaterial);
  partialLine.frustumCulled = false;
  partialLine.visible = false;
  const partialTube = createTubeMesh([PLACEHOLDER_MOVE], extrusionWidth / 2, layerHeight / 2);
  partialTube.mesh.frustumCulled = false;
  partialTube.mesh.visible = false;
  partialTube.mesh.setColorAt(0, materialColor);

  const group = new THREE.Group();
  group.add(extrusionLines, extrusionTubes.mesh, travelLines, partialLine, partialTube.mesh, pointMarker);

  let renderMode: RenderMode = 'lines';
  /** Exploded view factor, and the layer that stays where it is. */
  let spread = 0;
  const firstLayerZ = layers[0]?.z ?? 0;
  let showExtrusion = true;
  let showTravel = true;
  /** Partly drawn move: index into `moves` and how far along it is; -1 = none. */
  let partialIndex = -1;
  let partialFraction = 0;
  const toolPosition = new THREE.Vector3();
  let hasToolPosition = false;

  const layerCounts = computeLayerCounts(layers, moves);
  const movePrefix = computeMovePrefixCounts(moves);
  let visibleMoveCount = moves.length;

  function applyCounts(extrusionCount: number, travelCount: number): void {
    extrusionGeometry.setDrawRange(0, extrusionCount * 2);
    travelGeometry.setDrawRange(0, travelCount * 2);
    extrusionTubes.mesh.count = extrusionCount;
  }

  function setVisibleThroughLayer(layerIndex: number): void {
    const clamped = Math.max(0, Math.min(layerIndex, layerCounts.length - 1));
    const counts = layerCounts[clamped] ?? { extrusion: 0, travel: 0 };
    visibleMoveCount = layers[clamped]?.endMove ?? 0;
    applyCounts(counts.extrusion, counts.travel);
    clearPartial();
    const last = moves[visibleMoveCount - 1];
    if (last) setToolPosition(last.x1, last.y1, last.z1 + getLift(visibleMoveCount - 1));
  }

  function setVisibleThroughMove(moveIndex: number): void {
    const clamped = Math.max(-1, Math.min(moveIndex, moves.length - 1));
    visibleMoveCount = clamped + 1;
    applyCounts(movePrefix.extrusion[clamped + 1], movePrefix.travel[clamped + 1]);
    clearPartial();

    if (clamped >= 0) {
      const m = moves[clamped];
      setToolPosition(m.x1, m.y1, m.z1 + getLift(clamped));
    }
  }

  function setToolPosition(x: number, y: number, z: number): void {
    toSceneVec(x, y, z, toolPosition);
    pointMarker.position.copy(toolPosition);
    hasToolPosition = true;
  }

  function clearPartial(): void {
    partialIndex = -1;
    partialLine.visible = false;
    partialTube.mesh.visible = false;
  }

  /** Shows the partial move in whichever object matches its type and the render mode. */
  function syncPartialVisibility(): void {
    if (partialIndex < 0) {
      partialLine.visible = false;
      partialTube.mesh.visible = false;
      return;
    }
    const extruding = moves[partialIndex].extruding;
    const shown = extruding ? showExtrusion : showTravel;
    partialTube.mesh.visible = shown && extruding && renderMode !== 'lines';
    partialLine.visible = shown && !(extruding && renderMode !== 'lines');
  }

  const partialColor = new THREE.Color();

  function setProgress(moveIndex: number, fraction: number): void {
    if (moveIndex < 0 || moveIndex >= moves.length) {
      setVisibleThroughMove(moveIndex);
      return;
    }
    if (fraction >= 1) {
      setVisibleThroughMove(moveIndex);
      return;
    }
    setVisibleThroughMove(moveIndex - 1);
    const m = moves[moveIndex];
    const f = Math.max(0, fraction);
    const x = m.x0 + (m.x1 - m.x0) * f;
    const y = m.y0 + (m.y1 - m.y0) * f;
    const z = m.z0 + (m.z1 - m.z0) * f;
    const lift = getLift(moveIndex);
    setToolPosition(x, y, z + lift);
    partialLine.position.y = lift;
    partialTube.mesh.position.y = lift;
    partialIndex = moveIndex;
    partialFraction = f;

    // Colour of this move as currently painted (colour mode may be anything).
    const colors = (m.extruding ? extrusionGeometry : travelGeometry).getAttribute('color') as THREE.BufferAttribute;
    const subsetIndex = m.extruding ? movePrefix.extrusion[moveIndex] : movePrefix.travel[moveIndex];
    partialColor.setRGB(colors.getX(subsetIndex * 2), colors.getY(subsetIndex * 2), colors.getZ(subsetIndex * 2));

    const positions = partialLineGeometry.getAttribute('position') as THREE.BufferAttribute;
    positions.setXYZ(0, m.x0, m.z0, -m.y0);
    positions.setXYZ(1, x, z, -y);
    positions.needsUpdate = true;
    const lineColors = partialLineGeometry.getAttribute('color') as THREE.BufferAttribute;
    lineColors.setXYZ(0, partialColor.r, partialColor.g, partialColor.b);
    lineColors.setXYZ(1, partialColor.r, partialColor.g, partialColor.b);
    lineColors.needsUpdate = true;
    partialLine.material = m.extruding ? partialExtrusionMaterial : partialTravelMaterial;

    if (m.extruding) {
      partialTube.setMove(0, { ...m, x1: x, y1: y, z1: z });
      if (cornerProfile) {
        const length = Math.hypot(m.x1 - m.x0, m.y1 - m.y0, m.z1 - m.z0);
        partialTube.setProfile(partialProfile(cornerProfile, subsetIndex * RING_COUNT, length, f, extrusionWidth));
      }
      partialTube.mesh.setColorAt(0, partialColor);
      if (partialTube.mesh.instanceColor) partialTube.mesh.instanceColor.needsUpdate = true;
    }
    syncPartialVisibility();
  }

  function setShowTravel(show: boolean): void {
    showTravel = show;
    travelLines.visible = show;
    syncPartialVisibility();
  }

  function setShowExtrusion(show: boolean): void {
    showExtrusion = show;
    extrusionLines.visible = show && renderMode === 'lines';
    extrusionTubes.mesh.visible = show && renderMode !== 'lines';
    syncPartialVisibility();
  }

  const clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const clippedMaterials: THREE.Material[] = [
    extrusionLinesMaterial,
    travelMaterial,
    ...extrusionTubes.materials,
    partialExtrusionMaterial,
    partialTravelMaterial,
    ...partialTube.materials,
  ];

  const cutPlane = new THREE.Plane();
  let clipBelow: number | null = null;
  let section: SectionCut | null = null;
  let planeCount = 0;

  /**
   * Scene Y is G-code Z; the layer-range plane keeps everything with y >= z.
   * Moving a plane is free; only adding or removing one recompiles the materials.
   */
  function syncClipping(): void {
    const planes: THREE.Plane[] = [];
    if (section) {
      const position = section.axis === 'z' ? spreadHeight(section.position, firstLayerZ, spread) : section.position;
      const { normal, constant } = sectionPlane({ ...section, position });
      cutPlane.normal.set(...normal);
      cutPlane.constant = constant;
      planes.push(cutPlane);
    }
    if (clipBelow !== null) {
      clipPlane.constant = -spreadHeight(clipBelow, firstLayerZ, spread);
      planes.push(clipPlane);
    }
    const recompile = planes.length !== planeCount;
    planeCount = planes.length;
    for (const material of clippedMaterials) {
      material.clippingPlanes = planes.length > 0 ? planes : null;
      material.clipShadows = true;
      if (recompile) material.needsUpdate = true;
    }
    extrusionTubes.setCutFaces(section !== null);
    partialTube.setCutFaces(section !== null);
  }

  function setClipBelow(z: number | null): void {
    clipBelow = z;
    syncClipping();
  }

  function setSection(cut: SectionCut | null): void {
    section = cut;
    syncClipping();
  }

  function getLift(moveIndex: number): number {
    if (spread === 0 || moveIndex < 0 || moveIndex >= moves.length) return 0;
    const subset = moves[moveIndex].extruding ? movePrefix.extrusion[moveIndex] : movePrefix.travel[moveIndex];
    const layer = layers[(moves[moveIndex].extruding ? extrudeLayerIndex : travelLayerIndex)[subset]];
    return layer ? spreadHeight(layer.z, firstLayerZ, spread) - layer.z : 0;
  }

  function setSpread(next: number): void {
    if (next === spread) return;
    spread = next;
    const layerLift = layers.map((layer) => spreadHeight(layer.z, firstLayerZ, spread) - layer.z);
    const liftLines = (geometry: THREE.BufferGeometry, subset: Move[], layerIndex: number[]): void => {
      const position = geometry.getAttribute('position') as THREE.BufferAttribute;
      const array = position.array as Float32Array;
      for (let i = 0; i < subset.length; i++) {
        const lift = layerLift[layerIndex[i]] ?? 0;
        array[i * 6 + 1] = subset[i].z0 + lift;
        array[i * 6 + 4] = subset[i].z1 + lift;
      }
      position.needsUpdate = true;
    };
    liftLines(extrusionGeometry, extrudeMoves, extrudeLayerIndex);
    liftLines(travelGeometry, travelMoves, travelLayerIndex);
    extrusionTubes.setLift(spread === 0 ? null : Float32Array.from(extrudeLayerIndex, (l) => layerLift[l] ?? 0));
    syncClipping();
    // Puts the tool marker and the partly drawn move at their new height.
    if (partialIndex >= 0) setProgress(partialIndex, partialFraction);
    else if (visibleMoveCount > 0) setVisibleThroughMove(visibleMoveCount - 1);
  }

  /** Repaints every move: worth avoiding on a large file, so only called when a colour really changed. */
  function repaint(): void {
    applyLineColors(extrusionGeometry, extrudeMoves, colorMode, materialColor, extrudeCtx);
    applyLineColors(travelGeometry, travelMoves, colorMode, TRAVEL_COLOR, travelCtx);
    copyColorsToTubes(extrusionTubes.mesh, extrusionGeometry, extrudeMoves.length);
    if (partialIndex >= 0) setProgress(partialIndex, partialFraction);
  }

  function setColorMode(mode: ColorMode): void {
    if (mode === colorMode) return;
    colorMode = mode;
    repaint();
  }

  let cornerStyle: CornerStyle = 'round';
  let cornerBulge = 0;
  /** Width multipliers per extruding move while corners bulge; depends on the bead width. */
  let cornerProfile: Float32Array | null = null;

  function updateProfile(): void {
    const next =
      cornerStyle === 'bulge' && cornerBulge > 0
        ? bulgeProfile(extrudeMoves, extrudeMoveIndex, extrusionWidth, cornerBulge)
        : null;
    if (!next && !cornerProfile) return;
    cornerProfile = next;
    extrusionTubes.setProfile(cornerProfile);
    partialTube.setProfile(cornerProfile ? new Float32Array(RING_COUNT).fill(1) : null);
    if (partialIndex >= 0) setProgress(partialIndex, partialFraction);
  }

  function setCorners(style: CornerStyle, bulge: number): void {
    if (style === cornerStyle && bulge === cornerBulge) return;
    cornerStyle = style;
    cornerBulge = bulge;
    updateProfile();
  }

  function setSupportClasses(classes: Uint8Array | null): void {
    support.classes = classes && classes.length === moves.length ? classes : null;
    if (colorMode === 'support') repaint();
  }

  function setMixData(data: MixColorData | null): void {
    mix.data = data && data.commanded.length === moves.length ? data : null;
    if (mix.data) {
      mix.a.set(mix.data.colorA);
      mix.b.set(mix.data.colorB);
    }
    if (MIX_COLOR_MODES.includes(colorMode)) repaint();
  }

  function setMaterialColor(color: string): void {
    const next = new THREE.Color(color);
    if (next.equals(materialColor)) return;
    materialColor.copy(next);
    if (colorMode === 'move-type') repaint();
  }

  function setRenderMode(mode: RenderMode): void {
    renderMode = mode;
    if (mode !== 'lines') {
      extrusionTubes.setStyle(TUBE_STYLE[mode]);
      partialTube.setStyle(TUBE_STYLE[mode]);
    }
    setShowExtrusion(showExtrusion);
  }

  function updateMarkerScale(): void {
    pointMarker.scale.setScalar(Math.max((extrusionWidth * markerFraction) / 2, 1e-3));
  }

  function setExtrusionWidth(width: number): void {
    extrusionWidth = Math.max(profile.beadWidth.min, Math.min(width, profile.beadWidth.max));
    extrusionTubes.setBeadSize(extrusionWidth / 2, layerHeight / 2);
    partialTube.setBeadSize(extrusionWidth / 2, layerHeight / 2);
    updateProfile();
    updateMarkerScale();
  }

  function setLayerHeight(height: number): void {
    layerHeight = Math.max(profile.layerHeight.min, Math.min(height, profile.layerHeight.max));
    extrusionTubes.setBeadSize(extrusionWidth / 2, layerHeight / 2);
    partialTube.setBeadSize(extrusionWidth / 2, layerHeight / 2);
  }

  function setPointMarkerVisible(visible: boolean): void {
    pointMarker.visible = visible;
  }

  function dispose(): void {
    extrusionGeometry.dispose();
    travelGeometry.dispose();
    extrusionLinesMaterial.dispose();
    travelMaterial.dispose();
    extrusionTubes.dispose();
    pointMarker.geometry.dispose();
    (pointMarker.material as THREE.Material).dispose();
    partialLineGeometry.dispose();
    partialExtrusionMaterial.dispose();
    partialTravelMaterial.dispose();
    partialTube.dispose();
  }

  setVisibleThroughLayer(layers.length - 1);
  updateMarkerScale();

  return {
    object: group,
    totalMoves: moves.length,
    layerCount: layers.length,
    setVisibleThroughLayer,
    setVisibleThroughMove,
    setProgress,
    getToolPosition: () =>
      hasToolPosition ? { x: toolPosition.x, y: -toolPosition.z, z: toolPosition.y } : null,
    setShowExtrusion,
    setClipBelow,
    setSection,
    setSpread,
    getLift,
    setOutline(strength: number) {
      extrusionTubes.setOutline(strength);
      partialTube.setOutline(strength);
    },
    setShowTravel,
    setColorMode,
    setMaterialColor,
    setSupportClasses,
    setMixData,
    setRenderMode,
    setCorners,
    setExtrusionWidth,
    setLayerHeight,
    setPointMarkerVisible,
    setPointMarkerSize(fraction: number) {
      markerFraction = Math.max(0.02, fraction);
      updateMarkerScale();
    },
    getVisibleMoveCount: () => visibleMoveCount,
    dispose,
  };
}
