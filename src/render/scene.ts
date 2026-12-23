import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { SCENE_THEMES, type SceneTheme, type Theme } from './colors';
import type { Bounds } from '../parser';
import type { MachineProfile } from './machines';
import { disposeObjectTree, makeLabel, setLabelHeight } from './labels';

export interface BuildVolumeOptions {
  bounds: Bounds;
  /** Omit (or leave undefined) to size the plate to the model's own bounds instead of a fixed machine volume. */
  machine?: MachineProfile;
  /** Rebuild the plate/grid but leave the camera where the user put it (e.g. after an edit re-parse). */
  keepCamera?: boolean;
}

export type ViewPreset = 'top' | 'front' | 'right' | 'iso';
/** `theme`: the theme's flat background; `gradient`: the theme's vertical gradient; `solid`: a colour of the user's choosing. */
export type BackgroundMode = 'theme' | 'gradient' | 'solid';
export const BACKGROUND_MODES: readonly BackgroundMode[] = ['theme', 'gradient', 'solid'];
export type Projection = 'perspective' | 'orthographic';
export type ViewerCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera;

export interface ViewerScene {
  scene: THREE.Scene;
  /** The active camera — it changes object when switching projection, so don't cache it. */
  getCamera(): ViewerCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  /** Looks at the model from a standard direction, framing its bounds. */
  setView(preset: ViewPreset): void;
  /** Re-frames the model's bounds from the current viewing direction. */
  fitToModel(): void;
  setProjection(projection: Projection): void;
  getProjection(): Projection;
  setAxesVisible(show: boolean): void;
  /** Build plate, grid and machine volume box. */
  setPlateVisible(show: boolean): void;
  /** Sizes/positions the build plate + grid, either fit to the model's own bounds or to a fixed machine volume. */
  setBuildVolume(options: BuildVolumeOptions): void;
  setScaleVisible(show: boolean): void;
  /** Background behind the model. `color` is only used by `solid`. */
  setBackground(mode: BackgroundMode, color?: string): void;
  /** Repaints background, plate, grid and scale bar for a theme. Leaves the camera where it is. */
  setTheme(theme: Theme): void;
  resize(): void;
  /**
   * Draws a frame if anything asked for one since the last (see
   * `invalidate`), or the camera moved. Call it every animation frame: an
   * idle viewer then costs next to nothing instead of redrawing a few
   * hundred thousand beads 60 times a second.
   */
  render(): void;
  /** Asks for a redraw on the next render() call. */
  invalidate(): void;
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

  // Sized to the tick spacing so neighbouring numbers never run into each
  // other; only the last tick carries the unit.
  const labelHeight = Math.min(interval * 0.25, Math.max(sizeX, 1) * 0.04);
  tickPositions.forEach((x, index) => {
    const last = index === tickPositions.length - 1;
    const label = makeLabel(`${Math.round(x)}${last ? ' mm' : ''}`, color);
    setLabelHeight(label, labelHeight);
    label.position.set(minWorldX + x, tickHeight + labelHeight * 0.8, frontWorldZ);
    group.add(label);
  });

  return group;
}

export function createViewerScene(canvas: HTMLCanvasElement, initialTheme: Theme = 'dark'): ViewerScene {
  let palette: SceneTheme = SCENE_THEMES[initialTheme];
  const scene = new THREE.Scene();
  const background = new THREE.Color(palette.background);
  scene.background = background;
  let backgroundMode: BackgroundMode = 'theme';
  let backgroundSolid = '#000000';
  let gradientTexture: THREE.CanvasTexture | null = null;

  /** A 2×256 vertical gradient, stretched over the viewport by Three.js. */
  function makeGradientTexture(top: string, bottom: string): THREE.CanvasTexture {
    const gradientCanvas = document.createElement('canvas');
    gradientCanvas.width = 2;
    gradientCanvas.height = 256;
    const ctx = gradientCanvas.getContext('2d')!;
    const gradient = ctx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, top);
    gradient.addColorStop(1, bottom);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 2, 256);
    const texture = new THREE.CanvasTexture(gradientCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  function applyBackground(): void {
    gradientTexture?.dispose();
    gradientTexture = null;
    if (backgroundMode === 'gradient') {
      gradientTexture = makeGradientTexture(palette.backgroundGradient.top, palette.backgroundGradient.bottom);
      scene.background = gradientTexture;
      return;
    }
    background.set(backgroundMode === 'solid' ? backgroundSolid : palette.background);
    scene.background = background;
  }
  const axes = new THREE.AxesHelper(50);
  scene.add(axes);
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
  keyLight.position.set(1, 2, 1); // gives tube geometry a visible highlight/shadow side
  scene.add(keyLight);

  const perspectiveCamera = new THREE.PerspectiveCamera(50, 1, 0.1, 20000);
  perspectiveCamera.position.set(150, 150, 150);
  // Orthographic frustum is sized in world units by `orthoHeight` / zoom; the
  // near/far span is symmetric so orbiting never clips the model.
  const orthographicCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, -50000, 50000);
  let orthoHeight = 200;
  let camera: ViewerCamera = perspectiveCamera;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  // The layer-range view clips the toolpath's materials with a plane.
  renderer.localClippingEnabled = true;

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;

  // ---- Render on demand.
  let dirty = true;
  let lastRenderAt = 0;
  const invalidate = (): void => {
    dirty = true;
  };
  controls.addEventListener('change', invalidate);
  // Adding or removing anything (markers, overlays, a new toolpath) needs a frame.
  const addToScene = scene.add.bind(scene);
  const removeFromScene = scene.remove.bind(scene);
  scene.add = (...objects: THREE.Object3D[]) => {
    dirty = true;
    return addToScene(...objects);
  };
  scene.remove = (...objects: THREE.Object3D[]) => {
    dirty = true;
    return removeFromScene(...objects);
  };

  /** Size and centre (scene coordinates) of the printed part, for view presets and Fit. */
  let modelFrame = { center: new THREE.Vector3(), radius: 100 };
  let plateVisible = true;

  let buildPlate: THREE.Mesh | null = null;
  let grid: THREE.GridHelper | null = null;
  let volumeBox: THREE.LineSegments | null = null;
  let scaleGroup: THREE.Group | null = null;
  let scaleVisible = false;
  /** Last options applied, so a theme switch can rebuild the scenery in place. */
  let currentOptions: BuildVolumeOptions | null = null;

  function updateModelFrame(bounds: Bounds): void {
    const modelSize = new THREE.Vector3(
      bounds.max.x - bounds.min.x,
      bounds.max.z - bounds.min.z,
      bounds.max.y - bounds.min.y,
    );
    modelFrame = {
      center: new THREE.Vector3(
        (bounds.min.x + bounds.max.x) / 2,
        (bounds.min.z + bounds.max.z) / 2,
        -(bounds.min.y + bounds.max.y) / 2,
      ),
      radius: Math.max(modelSize.length() / 2, 1),
    };
  }

  function setBuildVolume(options: BuildVolumeOptions): void {
    currentOptions = options;
    const frame = buildScenery(options);
    // Fit and the view presets frame the model as it is now, also after an edit.
    const { bounds } = options;
    updateModelFrame(bounds);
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
    // Ortho shows the same framing: visible height = what the perspective view sees at the target.
    orthoHeight =
      2 * camera.position.distanceTo(controls.target) * Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov / 2));
    orthographicCamera.zoom = 1;
    updateProjection();
    controls.update();
  }

  /** Directions are from the target towards the camera, scene coordinates (Y up, -Z = G-code +Y). */
  const PRESET_DIRECTIONS: Record<ViewPreset, THREE.Vector3> = {
    top: new THREE.Vector3(0, 1, 0),
    front: new THREE.Vector3(0, 0, 1), // looking towards +Y in G-code, i.e. from the front of the plate
    right: new THREE.Vector3(1, 0, 0),
    iso: new THREE.Vector3(1, 0.8, 1).normalize(),
  };

  function frameFrom(direction: THREE.Vector3): void {
    following = false;
    const { center, radius } = modelFrame;
    const fov = THREE.MathUtils.degToRad(perspectiveCamera.fov);
    const aspect = perspectiveCamera.aspect || 1;
    // Distance at which a sphere around the model fits both vertically and horizontally.
    const fitHeight = radius / Math.sin(fov / 2);
    const fitWidth = radius / Math.sin(Math.atan(Math.tan(fov / 2) * aspect));
    const distance = Math.max(fitHeight, fitWidth) * 1.05;
    controls.target.copy(center);
    camera.position.copy(center).addScaledVector(direction, distance);
    // Top view looks straight down; keep G-code +Y pointing up the screen.
    camera.up.set(0, 1, 0);
    if (Math.abs(direction.y) > 0.999) {
      camera.position.addScaledVector(new THREE.Vector3(0, 0, 1), distance * 1e-4);
    }
    orthoHeight = (radius * 2 * 1.1) / Math.min(1, aspect);
    orthographicCamera.zoom = 1;
    updateProjection();
    camera.lookAt(center);
    controls.update();
  }

  function setView(preset: ViewPreset): void {
    frameFrom(PRESET_DIRECTIONS[preset]);
  }

  function fitToModel(): void {
    const direction = new THREE.Vector3().subVectors(camera.position, controls.target);
    if (direction.lengthSq() < 1e-12) direction.copy(PRESET_DIRECTIONS.iso);
    frameFrom(direction.normalize());
  }

  function updateProjection(): void {
    const aspect = perspectiveCamera.aspect || 1;
    orthographicCamera.left = (-orthoHeight * aspect) / 2;
    orthographicCamera.right = (orthoHeight * aspect) / 2;
    orthographicCamera.top = orthoHeight / 2;
    orthographicCamera.bottom = -orthoHeight / 2;
    orthographicCamera.updateProjectionMatrix();
    perspectiveCamera.updateProjectionMatrix();
  }

  function setProjection(projection: Projection): void {
    const next = projection === 'orthographic' ? orthographicCamera : perspectiveCamera;
    if (next === camera) return;
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov / 2));
    const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
    const distance = offset.length() || 1;
    if (next === orthographicCamera) {
      // Same apparent size at the orbit target.
      orthoHeight = 2 * distance * tanHalfFov;
      orthographicCamera.zoom = 1;
    } else {
      // Pull the perspective camera back to where it sees what the ortho view showed.
      const visibleHeight = orthoHeight / orthographicCamera.zoom;
      offset.setLength(visibleHeight / (2 * tanHalfFov));
    }
    next.position.copy(controls.target).add(offset);
    next.up.copy(camera.up);
    camera = next;
    controls.object = camera;
    updateProjection();
    camera.lookAt(controls.target);
    controls.update();
  }

  function setAxesVisible(show: boolean): void {
    axes.visible = show;
  }

  function setPlateVisible(show: boolean): void {
    plateVisible = show;
    for (const object of [buildPlate, grid, volumeBox]) if (object) object.visible = show;
  }

  function setTheme(theme: Theme): void {
    palette = SCENE_THEMES[theme];
    applyBackground();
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
    plate.visible = plateVisible;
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
    gridHelper.visible = plateVisible;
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
      box.visible = plateVisible;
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
    perspectiveCamera.aspect = width / (height || 1);
    updateProjection();
    renderer.setSize(width, height, false);
    dirty = true;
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

  /** An idle viewer still redraws this often, in case a change didn't ask for a frame. */
  const IDLE_REDRAW_MS = 1000;

  function render(): void {
    if (following) {
      followDelta.subVectors(followTarget, controls.target);
      if (followDelta.lengthSq() > 1e-8) {
        followDelta.multiplyScalar(FOLLOW_EASING);
        controls.target.add(followDelta);
        camera.position.add(followDelta);
        dirty = true;
      }
    }
    // True while the camera is still moving (damping included).
    if (controls.update()) dirty = true;
    const now = performance.now();
    if (!dirty && now - lastRenderAt < IDLE_REDRAW_MS) return;
    dirty = false;
    lastRenderAt = now;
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

  return {
    scene,
    getCamera: () => camera,
    renderer,
    controls,
    setView,
    fitToModel,
    setProjection,
    getProjection: () => (camera === orthographicCamera ? 'orthographic' : 'perspective'),
    setAxesVisible,
    setPlateVisible,
    setBuildVolume,
    setBackground(mode: BackgroundMode, color?: string) {
      backgroundMode = mode;
      if (color) backgroundSolid = color;
      applyBackground();
    },
    setScaleVisible,
    setTheme,
    resize,
    render,
    invalidate,
    setFollowPoint,
    dispose,
  };
}
