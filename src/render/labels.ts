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
 */

let font: Font | null = null;
function getFont(): Font {
  font ??= new FontLoader().parse(fontData as unknown as Parameters<FontLoader['parse']>[0]);
  return font;
}

/** Glyph em size relative to the label's nominal height (which includes line spacing, as the sprites did). */
const GLYPH_SCALE = 0.7;

const parentQuaternion = new THREE.Quaternion();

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
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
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
