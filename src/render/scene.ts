import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { SCENE_THEMES, type SceneTheme, type Theme } from './colors';
import type { Bounds } from '../parser';
import type { MachineProfile } from './machines';
import { disposeObjectTree, makeLabelSprite, setLabelHeight } from './labels';

export interface BuildVolumeOptions {
  bounds: Bounds;
  /** Omit (or leave undefined) to size the plate to the model's own bounds instead of a fixed machine volume. */
  machine?: MachineProfile;
  /** Rebuild the plate/grid but leave the camera where the user put it (e.g. after an edit re-parse). */
  keepCamera?: boolean;
}

export interface ViewerScene {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  /** Sizes/positions the build plate + grid, either fit to the model's own bounds or to a fixed machine volume. */
  setBuildVolume(options: BuildVolumeOptions): void;
  setScaleVisible(show: boolean): void;
  /** Repaints background, plate, grid and scale bar for a theme. Leaves the camera where it is. */
  setTheme(theme: Theme): void;
  resize(): void;
  render(): void;
  /**
   * Keeps the orbit target on a moving point (G-code coordinates, mm) — the
   * camera glides along with it, keeping its current angle and distance, so
   * the user can still orbit and zoom while following. `null` stops following.
   */
  setFollowPoint(point: { x: number; y: number; z: number } | null): void;
  dispose(): void;
}

const MAX_SCALE_TICKS = 8;
/** Upper bound on grid lines per axis, so the cell size scales with the print. */
const MAX_GRID_DIVISIONS = 40;

/** Picks a "nice" tick spacing (1/2/5 x a power of ten) for a given span, D3-tick-style. */
function niceInterval(span: number, maxTicks = MAX_SCALE_TICKS): number {
  if (span <= 0) return 1;
  const rough = span / maxTicks;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const residual = rough / magnitude;
  let niceResidual: number;
  if (residual > 5) niceResidual = 10;
  else if (residual > 2) niceResidual = 5;
  else if (residual > 1) niceResidual = 2;
  else niceResidual = 1;
  return niceResidual * magnitude;
}

/** A row of tick marks + "Nmm" labels along the build plate's front edge, as a graphical scale reference. */
function buildScaleGroup(sizeX: number, minWorldX: number, frontWorldZ: number, color: string): THREE.Group {
  const group = new THREE.Group();
  const interval = niceInterval(sizeX);
  const tickHeight = Math.max(sizeX, 1) * 0.02;

  const tickPositions: number[] = [];
  for (let x = 0; x <= sizeX + 1e-6; x += interval) tickPositions.push(x);

  const linePoints: number[] = [];
  for (const x of tickPositions) {
    linePoints.push(minWorldX + x, 0, frontWorldZ, minWorldX + x, tickHeight, frontWorldZ);
  }
  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute('position', new THREE.Float32BufferAttribute(linePoints, 3));
  group.add(new THREE.LineSegments(lineGeometry, new THREE.LineBasicMaterial({ color })));

  const labelHeight = Math.max(sizeX, 1) * 0.05;
  for (const x of tickPositions) {
    const sprite = makeLabelSprite(`${Math.round(x)}mm`, color);
    setLabelHeight(sprite, labelHeight);
    sprite.position.set(minWorldX + x, tickHeight * 2.5, frontWorldZ);
    group.add(sprite);
  }

  return group;
}

export function createViewerScene(canvas: HTMLCanvasElement, initialTheme: Theme = 'dark'): ViewerScene {
  let palette: SceneTheme = SCENE_THEMES[initialTheme];
  const scene = new THREE.Scene();
  const background = new THREE.Color(palette.background);
  scene.background = background;
  scene.add(new THREE.AxesHelper(50));
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
  keyLight.position.set(1, 2, 1); // gives tube geometry a visible highlight/shadow side
  scene.add(keyLight);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 20000);
  camera.position.set(150, 150, 150);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;

  let buildPlate: THREE.Mesh | null = null;
  let grid: THREE.GridHelper | null = null;
  let volumeBox: THREE.LineSegments | null = null;
  let scaleGroup: THREE.Group | null = null;
  let scaleVisible = false;
  /** Last options applied, so a theme switch can rebuild the scenery in place. */
  let currentOptions: BuildVolumeOptions | null = null;

  function setBuildVolume(options: BuildVolumeOptions): void {
    currentOptions = options;
    const frame = buildScenery(options);
    if (options.keepCamera) return;
    // Height counts towards framing whether or not a machine is selected — a
    // headless file can be a 500mm-tall column on a narrow footprint. Orbiting
    // around mid-height rather than the plate keeps a tall print centred
    // instead of stacked against the top of the viewport.
    const distance = Math.max(frame.sizeX, frame.sizeY, frame.sizeZ, 100) * 1.2;
    camera.position.set(
      frame.centerX + distance * 0.7,
      frame.centerHeight + distance * 0.6,
      frame.centerZ + distance * 0.7,
    );
    controls.target.set(frame.centerX, frame.centerHeight, frame.centerZ);
    controls.update();
  }

  function setTheme(theme: Theme): void {
    palette = SCENE_THEMES[theme];
    background.set(palette.background);
    if (currentOptions) buildScenery(currentOptions);
  }

  /** (Re)builds plate, grid, volume box and scale bar in the current palette; returns what to frame. */
  function buildScenery(options: BuildVolumeOptions): {
    sizeX: number;
    sizeY: number;
    sizeZ: number;
    centerX: number;
    centerZ: number;
    centerHeight: number;
  } {
    const { bounds, machine } = options;

    if (buildPlate) {
      scene.remove(buildPlate);
      buildPlate.geometry.dispose();
      (buildPlate.material as THREE.Material).dispose();
      buildPlate = null;
    }
    if (grid) {
      scene.remove(grid);
      grid.dispose();
      grid = null;
    }
    if (volumeBox) {
      scene.remove(volumeBox);
      volumeBox.geometry.dispose();
      (volumeBox.material as THREE.Material).dispose();
      volumeBox = null;
    }
    if (scaleGroup) {
      scene.remove(scaleGroup);
      disposeObjectTree(scaleGroup);
      scaleGroup = null;
    }

    let sizeX: number;
    let sizeY: number;
    let sizeZ: number;
    let centerX: number;
    let centerY: number;
    /** Mid-height of whatever is being framed, in world Y — the camera orbits this. */
    let centerHeight: number;

    if (machine) {
      sizeX = machine.size.x;
      sizeY = machine.size.y;
      sizeZ = machine.size.z;
      centerX = machine.origin === 'center' ? 0 : sizeX / 2;
      centerY = machine.origin === 'center' ? 0 : sizeY / 2;
      centerHeight = sizeZ / 2; // the volume stands on the plate
    } else {
      sizeX = Math.max(1, bounds.max.x - bounds.min.x);
      sizeY = Math.max(1, bounds.max.y - bounds.min.y);
      sizeZ = Math.max(1, bounds.max.z - bounds.min.z);
      centerX = (bounds.max.x + bounds.min.x) / 2;
      centerY = (bounds.max.y + bounds.min.y) / 2;
      centerHeight = (bounds.max.z + bounds.min.z) / 2; // the print may float above z=0
    }
    // Same X/Y -> X/-Z mapping used for the toolpath (see toolpath.ts).
    const centerZ = -centerY;

    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(sizeX, sizeY),
      new THREE.MeshBasicMaterial({
        color: palette.buildPlate,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: palette.buildPlateOpacity,
      }),
    );
    plate.rotation.x = -Math.PI / 2;
    plate.position.set(centerX, 0, centerZ);
    buildPlate = plate;
    scene.add(plate);

    const gridSize = Math.max(sizeX, sizeY) * (machine ? 1.05 : 1.2);
    // A fixed 10mm cell is right for a desktop plate but turns a metre-scale
    // 3DCP file into a solid block of lines, so step up to the next "nice"
    // spacing once 10mm would draw too many.
    const cellSize = Math.max(10, niceInterval(gridSize, MAX_GRID_DIVISIONS));
    const divisions = Math.max(2, Math.round(gridSize / cellSize));
    const gridHelper = new THREE.GridHelper(gridSize, divisions, palette.gridMajor, palette.gridMinor);
    gridHelper.position.set(centerX, 0, centerZ);
    grid = gridHelper;
    scene.add(gridHelper);

    // The full 3D print volume only makes sense for a fixed machine profile — "fit to
    // model" has no defined height, so there's nothing to wrap in a volume box for it.
    if (machine) {
      const boxGeometry = new THREE.BoxGeometry(sizeX, sizeZ, sizeY);
      const edges = new THREE.EdgesGeometry(boxGeometry);
      boxGeometry.dispose();
      const box = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: palette.volumeBox, transparent: true, opacity: 0.6 }),
      );
      box.position.set(centerX, sizeZ / 2, centerZ);
      volumeBox = box;
      scene.add(box);
    }

    scaleGroup = buildScaleGroup(sizeX, centerX - sizeX / 2, centerZ + sizeY / 2, palette.scaleBar);
    scaleGroup.visible = scaleVisible;
    scene.add(scaleGroup);

    return { sizeX, sizeY, sizeZ, centerX, centerZ, centerHeight };
  }

  function setScaleVisible(show: boolean): void {
    scaleVisible = show;
    if (scaleGroup) scaleGroup.visible = show;
  }

  function resize(): void {
    // The canvas's own box, not its parent's: the viewer grid puts side panels
    // (inspector, sidebar) and the controls bar around it.
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    camera.aspect = width / (height || 1);
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }

  const followTarget = new THREE.Vector3();
  const followDelta = new THREE.Vector3();
  let following = false;
  /** Fraction of the remaining distance covered each frame — smooth but keeps up with playback. */
  const FOLLOW_EASING = 0.2;

  function setFollowPoint(point: { x: number; y: number; z: number } | null): void {
    following = point !== null;
    // Same G-code (x, y, z) -> Three.js (x, z, -y) mapping as the toolpath.
    if (point) followTarget.set(point.x, point.z, -point.y);
  }

  function render(): void {
    if (following) {
      followDelta.subVectors(followTarget, controls.target);
      if (followDelta.lengthSq() > 1e-8) {
        followDelta.multiplyScalar(FOLLOW_EASING);
        controls.target.add(followDelta);
        camera.position.add(followDelta);
      }
    }
    controls.update();
    renderer.render(scene, camera);
  }

  function dispose(): void {
    if (buildPlate) {
      buildPlate.geometry.dispose();
      (buildPlate.material as THREE.Material).dispose();
    }
    grid?.dispose();
    if (volumeBox) {
      volumeBox.geometry.dispose();
      (volumeBox.material as THREE.Material).dispose();
    }
    disposeObjectTree(scaleGroup);
    controls.dispose();
    renderer.dispose();
  }

  resize();

  return { scene, camera, renderer, controls, setBuildVolume, setScaleVisible, setTheme, resize, render, setFollowPoint, dispose };
}
