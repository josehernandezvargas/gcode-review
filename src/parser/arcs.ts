import type { Vec3 } from './types';

export interface ArcParams {
  start: Vec3;
  end: Vec3;
  /** Offset from start to arc centre, X (already unit-scaled). */
  i: number;
  /** Offset from start to arc centre, Y (already unit-scaled). */
  j: number;
  /** G2 = true (clockwise), G3 = false (counter-clockwise). */
  clockwise: boolean;
}

const MAX_SEGMENT_ANGLE = Math.PI / 18; // 10 degrees per segment
/** Large arcs get more segments, so the polyline never strays further than this from the arc, mm. */
const CHORD_TOLERANCE_MM = 0.05;
/** Lower bound on the segment angle, so a huge radius can't explode into thousands of moves. */
const MIN_SEGMENT_ANGLE = Math.PI / 360;
const MIN_SEGMENTS = 1;

/**
 * Offset from an arc's start to its centre: I/J as written, or derived from
 * the radius form (`G2 X… Y… R…`; a negative R takes the long way round).
 * Everything already in mm.
 */
export function arcCenterOffset(
  start: { x: number; y: number },
  end: { x: number; y: number },
  arc: { i?: number; j?: number; r?: number },
  clockwise: boolean,
): { i: number; j: number } {
  if (arc.r === undefined || arc.i !== undefined || arc.j !== undefined) return { i: arc.i ?? 0, j: arc.j ?? 0 };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9) return { i: 0, j: 0 };
  // A radius slightly too short for the chord (rounding) becomes a half circle.
  const h = Math.sqrt(Math.max(0, arc.r * arc.r - (chord * chord) / 4));
  const side = clockwise !== arc.r < 0 ? -1 : 1;
  return { i: dx / 2 - (side * h * dy) / chord, j: dy / 2 + (side * h * dx) / chord };
}

/**
 * Subdivides a G2/G3 I/J-form arc into a polyline. Reference approach: same
 * centre-point + angle-sweep method used by gcode-preview's arc handling
 * (see src/parser/README.md).
 */
export function subdivideArc(arc: ArcParams): Vec3[] {
  const { start, end, i, j, clockwise } = arc;
  const centerX = start.x + i;
  const centerY = start.y + j;
  const radius = Math.hypot(start.x - centerX, start.y - centerY);

  if (!Number.isFinite(radius) || radius < 1e-6) {
    return [end];
  }

  const startAngle = Math.atan2(start.y - centerY, start.x - centerX);
  let endAngle = Math.atan2(end.y - centerY, end.x - centerX);

  if (clockwise) {
    if (endAngle >= startAngle) endAngle -= 2 * Math.PI;
  } else {
    if (endAngle <= startAngle) endAngle += 2 * Math.PI;
  }

  const sweep = Math.abs(endAngle - startAngle);
  const segments = Math.max(MIN_SEGMENTS, Math.ceil(sweep / segmentAngle(radius)));

  const points: Vec3[] = [];
  for (let s = 1; s < segments; s++) {
    const t = s / segments;
    const angle = startAngle + (endAngle - startAngle) * t;
    points.push({
      x: centerX + radius * Math.cos(angle),
      y: centerY + radius * Math.sin(angle),
      z: start.z + (end.z - start.z) * t,
    });
  }
  // Exactly the commanded end: I/J are rounded in the file, so the computed
  // point can miss it and leave a gap before the next move.
  points.push(end);
  return points;
}

function segmentAngle(radius: number): number {
  const byTolerance = radius > CHORD_TOLERANCE_MM ? 2 * Math.acos(1 - CHORD_TOLERANCE_MM / radius) : MAX_SEGMENT_ANGLE;
  return Math.min(MAX_SEGMENT_ANGLE, Math.max(MIN_SEGMENT_ANGLE, byTolerance));
}
