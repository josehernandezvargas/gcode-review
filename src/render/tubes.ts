import * as THREE from 'three';
import type { Move } from '../parser';
import { RING_COUNT } from './bulge';

/**
 * Instanced capsule ("round-capped tube") rendering for extrusion moves.
 *
 * Each move is one instance. Capsules — rather than the open-ended cylinders
 * this used to draw — solve two artefacts at once:
 *
 * - **Hollow ends.** An open cylinder is a wall with no lid, so you could see
 *   straight down the bore at the start/end of every path.
 * - **Broken corners.** Consecutive segments meet at an angle, leaving a
 *   wedge-shaped gap between two flat-ended cylinders. A cap of the same
 *   cross-section fills that wedge, which is the standard "round join" — and
 *   it matches how a nozzle actually lays material down.
 *
 * The cross-section is an ellipse, not a circle: a bead is as wide as the
 * nozzle and as tall as the layer height, which for 3DCP means something like
 * 30mm x 10mm. So the instance matrix carries an oriented basis (width axis
 * horizontal, height axis vertical) and the caps are half-ellipsoids.
 *
 * Scaling a capsule through the instance matrix would squash the caps along
 * the segment, so the matrix carries rotation + translation only and a vertex
 * shader rebuilds the real geometry from a unit template plus a per-instance
 * (width radius, height radius, half-length) attribute.
 */

/**
 * How the capsules are drawn: lit and solid (`shaded`), solid colour with no
 * lighting (`flat`), triangle edges only (`wireframe`), or see-through so
 * inner walls and infill show (`xray`).
 */
export type TubeStyle = 'shaded' | 'flat' | 'wireframe' | 'xray';

export interface TubeMesh {
  mesh: THREE.InstancedMesh;
  setStyle(style: TubeStyle): void;
  /** Every material the mesh can switch between, e.g. for clipping planes. */
  materials: THREE.Material[];
  /** Cheap: rewrites two floats per instance, no matrix recomposition. */
  setBeadSize(widthRadius: number, heightRadius: number): void;
  /**
   * Bulged corners: a width multiplier per ring per instance (see bulge.ts),
   * or null for a constant-width bead. The extra rings are only drawn while on.
   */
  setProfile(profile: ArrayLike<number> | null): void;
  /** Rewrites one instance to a different segment (used for the partly drawn move during playback). */
  setMove(index: number, move: Move): void;
  dispose(): void;
}

interface TubeQuality {
  radialSegments: number;
  capSegments: number;
}

/**
 * Round caps cost triangles, so roundness is traded away as the segment count
 * climbs — past ~100k segments a bead is only a few pixels across and the
 * facets are invisible. At the coarsest tier the caps degenerate to a single
 * cone band, which still closes the tube and still fills corner joints.
 */
function qualityFor(instanceCount: number): TubeQuality {
  if (instanceCount <= 30_000) return { radialSegments: 10, capSegments: 3 };
  if (instanceCount <= 100_000) return { radialSegments: 8, capSegments: 2 };
  if (instanceCount <= 250_000) return { radialSegments: 6, capSegments: 2 };
  return { radialSegments: 5, capSegments: 1 };
}

/**
 * Unit template: radius 1 with a cylindrical section of length 1, so wall
 * vertices sit exactly at y = ±0.5 and cap vertices beyond them. The shader
 * relies on that split, so this geometry must not be pre-scaled.
 */
function createTemplateGeometry(quality: TubeQuality): THREE.BufferGeometry {
  const geometry = new THREE.CapsuleGeometry(1, 1, quality.capSegments, quality.radialSegments);
  // Per-instance colours only reach the fragment shader when the material has
  // vertexColors on (Three.js multiplies instanceColor into the geometry's
  // own `color` attribute), so the template needs an all-white one. Without
  // this the tubes render black regardless of the selected colour mode.
  const vertexCount = geometry.getAttribute('position').count;
  const white = new Float32Array(vertexCount * 3).fill(1);
  geometry.setAttribute('color', new THREE.BufferAttribute(white, 3));
  return geometry;
}

/**
 * Same capsule with RING_COUNT rings along the body instead of two, evenly
 * spaced over y = -0.5…0.5; the shader reads the ring number back from y and
 * puts the ring where bulge.ts wants it.
 */
function createRingedTemplateGeometry(quality: TubeQuality): THREE.BufferGeometry {
  const points: THREE.Vector2[] = [];
  const arc = quality.capSegments * 2;
  for (let i = 0; i < arc; i++) {
    const angle = (-Math.PI / 2) * (1 - i / arc);
    points.push(new THREE.Vector2(Math.max(Math.cos(angle), 0), -0.5 + Math.sin(angle)));
  }
  for (let r = 0; r < RING_COUNT; r++) points.push(new THREE.Vector2(1, -0.5 + r / (RING_COUNT - 1)));
  for (let i = 1; i <= arc; i++) {
    const angle = ((Math.PI / 2) * i) / arc;
    points.push(new THREE.Vector2(Math.max(Math.cos(angle), 0), 0.5 + Math.sin(angle)));
  }
  const geometry = new THREE.LatheGeometry(points, quality.radialSegments);
  const white = new Float32Array(geometry.getAttribute('position').count * 3).fill(1);
  geometry.setAttribute('color', new THREE.BufferAttribute(white, 3));
  return geometry;
}

const TUBE_VERTEX_DECLARATIONS = /* glsl */ `
attribute vec3 aTube; // x = width radius, y = height radius, z = half the segment length
#ifdef TUBE_BULGE
attribute vec3 aRingsA; // width multipliers of rings 0-2
attribute vec3 aRingsB; // and 3-5
#endif

// Width radius at this vertex, and its position along the segment.
vec2 tubeRadiusAndY() {
  float capSign = position.y >= 0.0 ? 1.0 : -1.0;
#ifdef TUBE_BULGE
  float ring = clamp(floor((position.y + 0.5) * 5.0 + 0.5), 0.0, 5.0);
  // Ring positions: keep in step with ringPositions() in bulge.ts.
  float len = 2.0 * aTube.z;
  float inner = min(aTube.x, len * 0.25);
  float outer = min(aTube.x * 1.5, len * 0.5);
  float s = ring < 0.5 ? 0.0 : ring < 1.5 ? inner : ring < 2.5 ? outer
    : ring < 3.5 ? len - outer : ring < 4.5 ? len - inner : len;
  float widen = ring < 0.5 ? aRingsA.x : ring < 1.5 ? aRingsA.y : ring < 2.5 ? aRingsA.z
    : ring < 3.5 ? aRingsB.x : ring < 4.5 ? aRingsB.y : aRingsB.z;
  float radius = aTube.x * widen;
  float cap = abs(position.y) > 0.5 ? position.y - capSign * 0.5 : 0.0;
  return vec2(radius, s - aTube.z + cap * radius);
#else
  return vec2(aTube.x, (position.y - capSign * 0.5) * aTube.x + capSign * aTube.z);
#endif
}
`;

/**
 * Local x is the bead's width axis, z its height axis, y the segment. The
 * caps are half-ellipsoids with semi-axes (width, width, height): a turn
 * happens in the horizontal plane, so the cap has to reach a full width
 * radius past the segment end to meet the next segment's flank, while its
 * vertical profile stays the bead height.
 *
 * capSign picks which cap a vertex belongs to; wall vertices sit exactly on
 * the +/-0.5 boundary and land on the cylinder ends either way.
 */
const TUBE_VERTEX_TRANSFORM = /* glsl */ `
vec2 tubeAt = tubeRadiusAndY();
vec3 transformed = vec3(position.x * tubeAt.x, tubeAt.y, position.z * aTube.y);
`;

// A non-uniform scale needs the inverse transpose on normals, or the lighting
// reads as a round bead however flat the cross-section actually is.
const TUBE_NORMAL_TRANSFORM = /* glsl */ `
float normalRadius = max(tubeRadiusAndY().x, 1e-6);
vec3 objectNormal = normalize(vec3(
  normal.x / normalRadius,
  normal.y / normalRadius,
  normal.z / max(aTube.y, 1e-6)
));
`;

function patchTubeShader(material: THREE.Material, cacheKey: string): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${TUBE_VERTEX_DECLARATIONS}`)
      .replace('#include <beginnormal_vertex>', TUBE_NORMAL_TRANSFORM)
      .replace('#include <begin_vertex>', TUBE_VERTEX_TRANSFORM);
  };
  // Without a distinct cache key Three.js could hand this material a program
  // compiled for a plain MeshStandardMaterial with the same parameters.
  material.customProgramCacheKey = () => cacheKey;
}

function createTubeMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.6,
    metalness: 0.05,
    vertexColors: true,
  });
  patchTubeShader(material, 'gcode-capsule-tube-v3');
  return material;
}

/** Unlit variant for the flat style. MeshBasicMaterial skips the normal chunk unless env-mapped, so only the position patch matters. */
function createFlatTubeMaterial(): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ vertexColors: true });
  patchTubeShader(material, 'gcode-capsule-tube-flat-v2');
  return material;
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const WORLD_X = new THREE.Vector3(1, 0, 0);

/**
 * Picks a stable perpendicular basis for a move direction: `right` is
 * horizontal (perpendicular to both the direction and world-up — the bead's
 * "width" axis), `up` is whatever's left (the "height" axis, close to
 * vertical except for near-vertical moves like Z-hops).
 */
function computeCrossSectionBasis(direction: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3): void {
  right.crossVectors(direction, WORLD_UP);
  if (right.lengthSq() < 1e-8) right.crossVectors(direction, WORLD_X); // direction ~parallel to world-up
  right.normalize();
  up.crossVectors(right, direction).normalize();
}

/** Builds one capsule instance per move. Radii are half the bead width/height, in mm. */
export function createTubeMesh(moves: Move[], widthRadius: number, heightRadius: number): TubeMesh {
  const quality = qualityFor(moves.length);
  const geometry = createTemplateGeometry(quality);
  const material = createTubeMaterial();
  const flatMaterial = createFlatTubeMaterial();
  const instanceCount = Math.max(1, moves.length);
  const mesh = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>(geometry, material, instanceCount);
  mesh.count = moves.length;

  // Half-length is fixed per move; the radii change when the user drags the
  // bead-width or layer-height sliders.
  const tubeData = new Float32Array(instanceCount * 3);
  const tubeAttribute = new THREE.InstancedBufferAttribute(tubeData, 3);
  tubeAttribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aTube', tubeAttribute);

  const start = new THREE.Vector3();
  const end = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const midpoint = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const unitScale = new THREE.Vector3(1, 1, 1);
  const matrix = new THREE.Matrix4();

  let widthR = widthRadius;
  let heightR = heightRadius;

  function writeInstance(i: number, m: Move): void {
    // G-code Z-up -> Three.js Y-up: (x, y, z) -> (x, z, -y). Same mapping as
    // toolpath.ts uses for the line geometry.
    start.set(m.x0, m.z0, -m.y0);
    end.set(m.x1, m.z1, -m.y1);
    direction.subVectors(end, start);
    const length = direction.length();
    midpoint.addVectors(start, end).multiplyScalar(0.5);

    if (length < 1e-6) {
      // Zero-length move (a bare retract/prime, for instance) — nothing to draw.
      quaternion.identity();
      tubeData[i * 3] = 0;
      tubeData[i * 3 + 1] = 0;
      tubeData[i * 3 + 2] = 0;
    } else {
      direction.divideScalar(length);
      computeCrossSectionBasis(direction, right, up);
      // Template's local axes: X is the width axis, Z the height axis, Y the length.
      basis.makeBasis(right, direction, up);
      quaternion.setFromRotationMatrix(basis);
      tubeData[i * 3] = widthR;
      tubeData[i * 3 + 1] = heightR;
      tubeData[i * 3 + 2] = length / 2;
    }

    matrix.compose(midpoint, quaternion, unitScale);
    mesh.setMatrixAt(i, matrix);
  }

  for (let i = 0; i < moves.length; i++) writeInstance(i, moves[i]);
  mesh.instanceMatrix.needsUpdate = true;
  tubeAttribute.needsUpdate = true;

  function setBeadSize(nextWidth: number, nextHeight: number): void {
    widthR = nextWidth;
    heightR = nextHeight;
    for (let i = 0; i < instanceCount; i++) {
      // Leave degenerate moves collapsed.
      if (tubeData[i * 3 + 2] > 0) {
        tubeData[i * 3] = nextWidth;
        tubeData[i * 3 + 1] = nextHeight;
      }
    }
    tubeAttribute.needsUpdate = true;
  }

  function setStyle(style: TubeStyle): void {
    const next = style === 'flat' ? flatMaterial : material;
    material.wireframe = style === 'wireframe';
    const xray = style === 'xray';
    if (material.transparent !== xray) material.needsUpdate = true;
    material.transparent = xray;
    material.opacity = xray ? 0.28 : 1;
    material.depthWrite = !xray;
    mesh.material = next;
  }

  let ringed: { geometry: THREE.BufferGeometry; a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute } | null = null;

  function setProfile(profile: ArrayLike<number> | null): void {
    if (profile && !ringed) {
      const ringedGeometry = createRingedTemplateGeometry(quality);
      const a = new THREE.InstancedBufferAttribute(new Float32Array(instanceCount * 3).fill(1), 3);
      const b = new THREE.InstancedBufferAttribute(new Float32Array(instanceCount * 3).fill(1), 3);
      ringedGeometry.setAttribute('aTube', tubeAttribute);
      ringedGeometry.setAttribute('aRingsA', a);
      ringedGeometry.setAttribute('aRingsB', b);
      ringed = { geometry: ringedGeometry, a, b };
    }
    if (profile && ringed) {
      const a = ringed.a.array as Float32Array;
      const b = ringed.b.array as Float32Array;
      for (let i = 0; i < moves.length; i++) {
        for (let r = 0; r < 3; r++) {
          a[i * 3 + r] = profile[i * RING_COUNT + r];
          b[i * 3 + r] = profile[i * RING_COUNT + r + 3];
        }
      }
      ringed.a.needsUpdate = true;
      ringed.b.needsUpdate = true;
    }
    const on = profile !== null;
    if (on === (mesh.geometry !== geometry)) return;
    mesh.geometry = on ? ringed!.geometry : geometry;
    for (const m of [material, flatMaterial]) {
      m.defines = { ...m.defines };
      if (on) m.defines.TUBE_BULGE = '';
      else delete m.defines.TUBE_BULGE;
      m.needsUpdate = true;
    }
  }

  function dispose(): void {
    geometry.dispose();
    ringed?.geometry.dispose();
    mesh.dispose();
    material.dispose();
    flatMaterial.dispose();
  }

  function setMove(index: number, move: Move): void {
    if (index < 0 || index >= instanceCount) return;
    writeInstance(index, move);
    mesh.instanceMatrix.needsUpdate = true;
    tubeAttribute.needsUpdate = true;
  }

  return { mesh, setStyle, materials: [material, flatMaterial], setBeadSize, setProfile, setMove, dispose };
}
