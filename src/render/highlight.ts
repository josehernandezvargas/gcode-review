import * as THREE from 'three';
import type { Move } from '../parser';
import { SCENE_THEMES, type Theme } from './colors';

/**
 * Overlay that picks out the segment(s) produced by one G-code line — the
 * line selected in the inspector, or the one playback has reached. Drawn as
 * thick cylinders that ignore depth, so the current move stays visible even
 * when it is buried inside a dense print.
 */
export interface CurrentMoveHighlight {
  object: THREE.Object3D;
  /** Shows these moves (usually all from one line; an arc gives several). Empty hides the overlay. */
  show(moves: readonly Move[]): void;
  /** Cylinder radius in mm — follow the bead width so it reads at any print scale. */
  setRadius(radius: number): void;
  setTheme(theme: Theme): void;
  dispose(): void;
}

const UP = new THREE.Vector3(0, 1, 0);

export function createCurrentMoveHighlight(theme: Theme): CurrentMoveHighlight {
  // Unit cylinder from y=0 to y=1, so each instance is scaled to its segment length.
  const geometry = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false);
  geometry.translate(0, 0.5, 0);
  const material = new THREE.MeshBasicMaterial({
    color: SCENE_THEMES[theme].currentMove,
    transparent: true,
    opacity: 0.9,
    depthTest: false,
  });

  const group = new THREE.Group();
  let capacity = 0;
  let mesh: THREE.InstancedMesh | null = null;
  let radius = 0.3;
  let current: readonly Move[] = [];

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const matrix = new THREE.Matrix4();

  function ensureCapacity(count: number): THREE.InstancedMesh {
    if (mesh && count <= capacity) return mesh;
    if (mesh) {
      group.remove(mesh);
      mesh.dispose();
    }
    capacity = Math.max(16, 2 ** Math.ceil(Math.log2(Math.max(1, count))));
    mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    group.add(mesh);
    return mesh;
  }

  function rebuild(): void {
    const target = ensureCapacity(current.length);
    for (let i = 0; i < current.length; i++) {
      const m = current[i];
      a.set(m.x0, m.z0, -m.y0);
      b.set(m.x1, m.z1, -m.y1);
      dir.subVectors(b, a);
      const length = dir.length();
      if (length > 1e-9) quat.setFromUnitVectors(UP, dir.divideScalar(length));
      else quat.identity();
      scale.set(radius, Math.max(length, radius * 0.5), radius);
      matrix.compose(a, quat, scale);
      target.setMatrixAt(i, matrix);
    }
    target.count = current.length;
    target.instanceMatrix.needsUpdate = true;
    group.visible = current.length > 0;
  }

  group.visible = false;

  return {
    object: group,
    show(moves) {
      current = moves;
      rebuild();
    },
    setRadius(r) {
      radius = Math.max(r, 1e-3);
      if (current.length > 0) rebuild();
    },
    setTheme(next) {
      material.color.setHex(SCENE_THEMES[next].currentMove);
    },
    dispose() {
      mesh?.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
