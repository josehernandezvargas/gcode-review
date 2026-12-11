import * as THREE from 'three';
import { FontLoader, type Font } from 'three/examples/jsm/loaders/FontLoader.js';
import fontData from 'three/examples/fonts/helvetiker_regular.typeface.json';

/**
 * In-scene text (scale-bar ticks, bounding-box dimensions, measurement
 * distance) drawn as flat vector glyphs rather than a canvas texture.
 *
 * The old canvas sprites were rasterised once at a fixed pixel size, so they
 * went soft and blocky as soon as you zoomed in on them. Vector glyphs are
 * triangles: they stay sharp at any zoom, and because their height is set in
 * world millimetres they grow and shrink with the model like any other part
 * of the scene. Each label turns to face the camera every frame (a
 * billboard), in both perspective and orthographic views.
 *
 * Label sizing has two modes, set globally with `setLabelSizing`:
 * - `world`: text height is in millimetres (set per label with
 *   `setLabelHeight`), so it scales with the model as you zoom.
 * - `screen`: text is a fixed number of CSS pixels tall whatever the zoom,
 *   like a CAD dimension. The size is recomputed for each label every frame
 *   from its distance to the camera.
 */

export type LabelSizing = { mode: 'world' } | { mode: 'screen'; px: number };

let sizing: LabelSizing = { mode: 'world' };

export function setLabelSizing(next: LabelSizing): void {
  sizing = next;
}

let font: Font | null = null;
function getFont(): Font {
  font ??= new FontLoader().parse(fontData as unknown as Parameters<FontLoader['parse']>[0]);
  return font;
}

/** Glyph em size relative to the label's nominal height (which includes line spacing, as the sprites did). */
const GLYPH_SCALE = 0.7;

const parentQuaternion = new THREE.Quaternion();
const labelWorldPosition = new THREE.Vector3();
const parentWorldScale = new THREE.Vector3();
const viewportSize = new THREE.Vector2();
const toLabel = new THREE.Vector3();
const cameraForward = new THREE.Vector3();

/** World units covered by one CSS pixel at the label's depth. */
function worldPerPixel(renderer: THREE.WebGLRenderer, camera: THREE.Camera, label: THREE.Object3D): number {
  renderer.getSize(viewportSize);
  const heightPx = Math.max(viewportSize.y, 1);
  if (camera instanceof THREE.OrthographicCamera) {
    return (camera.top - camera.bottom) / camera.zoom / heightPx;
  }
  if (camera instanceof THREE.PerspectiveCamera) {
    label.getWorldPosition(labelWorldPosition);
    camera.getWorldDirection(cameraForward);
    const depth = Math.max(toLabel.subVectors(labelWorldPosition, camera.position).dot(cameraForward), camera.near);
    return (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / camera.zoom / heightPx;
  }
  return 1;
}

/**
 * A camera-facing text label. Its geometry is centred on the origin with
 * glyphs one unit tall; size it with `setLabelHeight`.
 */
export function makeLabel(text: string, color: string): THREE.Mesh {
  const shapes = getFont().generateShapes(text, 1);
  const geometry = new THREE.ShapeGeometry(shapes, 4);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box) {
    geometry.translate(-(box.min.x + box.max.x) / 2, -(box.min.y + box.max.y) / 2, 0);
  }
  const material = new THREE.MeshBasicMaterial({
    color,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    if (sizing.mode === 'screen') {
      const parentScale = mesh.parent ? mesh.parent.getWorldScale(parentWorldScale).x || 1 : 1;
      mesh.scale.setScalar((sizing.px * worldPerPixel(renderer, camera, mesh) * GLYPH_SCALE) / parentScale);
    } else {
      mesh.scale.setScalar((mesh.userData.worldHeight ?? 1) * GLYPH_SCALE);
    }
    // Face the camera: world rotation = camera rotation, undoing any parent rotation.
    if (mesh.parent) {
      mesh.parent.getWorldQuaternion(parentQuaternion).invert();
      mesh.quaternion.copy(parentQuaternion).multiply(camera.quaternion);
    } else {
      mesh.quaternion.copy(camera.quaternion);
    }
    mesh.updateMatrixWorld();
  };
  return mesh;
}

/** Sets a label's height in world units (mm). */
export function setLabelHeight(label: THREE.Object3D, height: number): void {
  label.userData.worldHeight = height;
  label.scale.setScalar(height * GLYPH_SCALE);
}

/**
 * Disposes geometry/materials under a helper object. Sprite geometry is a
 * shared static instance in Three.js, so only sprite materials/textures are
 * released.
 */
export function disposeObjectTree(object: THREE.Object3D | null): void {
  if (!object) return;
  object.traverse((child) => {
    if (child instanceof THREE.Sprite) {
      child.material.map?.dispose();
      child.material.dispose();
      return;
    }
    if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Points) {
      child.geometry.dispose();
      const material = child.material;
      if (Array.isArray(material)) material.forEach((m) => m.dispose());
      else material.dispose();
    }
  });
}
