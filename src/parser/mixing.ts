import type { MixingData, MixMaterial, Move, ParseMetadata } from './types';

/**
 * Turns per-move drive amounts (`E0:E1:E2` words) into the two-material mix
 * along the toolpath. Which drive is material A and which is B comes from the
 * header (`;E1(A): …  E2(B): …`); without one, two drives are A and B, and
 * with three or more, a first drive that carries the sum of the others is the
 * total and the next two are A and B. Returns undefined for files without
 * per-drive E values.
 */
export function buildMixing(
  moves: readonly Move[],
  drives: ReadonlyArray<number[] | null>,
  metadata: ParseMetadata,
): MixingData | undefined {
  let driveCount = 0;
  for (const d of drives) if (d && d.length > driveCount) driveCount = d.length;
  if (driveCount < 2) return undefined;

  const header = metadata.mixing;
  const channels = pickChannels(drives, driveCount, header?.materials ?? []);
  const [chA, chB] = channels;

  const commanded = new Float32Array(moves.length).fill(NaN);
  const amount = new Float32Array(moves.length);
  let totalA = 0;
  let totalB = 0;
  let mixPathMm = 0;

  for (let i = 0; i < moves.length; i++) {
    const d = drives[i];
    const m = moves[i];
    if (!d || !m.extruding) continue;
    const a = Math.max(0, d[chA] ?? 0);
    const b = Math.max(0, d[chB] ?? 0);
    const total = a + b;
    if (total <= 1e-9) continue;
    commanded[i] = b / total;
    amount[i] = total;
    totalA += a;
    totalB += b;
    mixPathMm += Math.hypot(m.x1 - m.x0, m.y1 - m.y0, m.z1 - m.z0);
  }
  if (totalA + totalB <= 0) return undefined;

  const declaredEPerMm = header?.ePerMm;
  const ePerMm = declaredEPerMm && declaredEPerMm > 0 ? declaredEPerMm : mixPathMm > 0 ? (totalA + totalB) / mixPathMm : 1;

  return {
    materials: materialsFor(channels, header?.materials ?? []),
    channels,
    commanded,
    amount,
    totalA,
    totalB,
    ePerMm,
    ePerMmMeasured: !(declaredEPerMm && declaredEPerMm > 0),
    delayCompensation: header?.delayCompensation ?? 0,
  };
}

function pickChannels(
  drives: ReadonlyArray<number[] | null>,
  driveCount: number,
  declared: ReadonlyArray<{ label: string; channel?: number }>,
): [number, number] {
  const withChannel = declared.filter((m) => m.channel !== undefined && m.channel < driveCount);
  if (withChannel.length >= 2) return [withChannel[0].channel!, withChannel[1].channel!];
  if (driveCount === 2) return [0, 1];

  // Is the first drive the total of the rest? (Delta Export: E0 = E1 + E2.)
  let first = 0;
  let rest = 0;
  for (const d of drives) {
    if (!d) continue;
    first += Math.abs(d[0] ?? 0);
    for (let i = 1; i < d.length; i++) rest += Math.abs(d[i]);
  }
  const firstIsTotal = rest > 0 && Math.abs(first - rest) <= 0.02 * rest;
  return firstIsTotal ? [1, 2] : [0, 1];
}

function materialsFor(
  channels: [number, number],
  declared: ReadonlyArray<{ label: string; channel?: number; name?: string }>,
): [MixMaterial, MixMaterial] {
  const fallback = ['A', 'B'];
  return channels.map((channel, i) => {
    const byChannel = declared.find((m) => m.channel === channel);
    const byLabel = declared.find((m) => m.label.toUpperCase() === fallback[i]);
    const found = byChannel ?? byLabel;
    const material: MixMaterial = { label: found?.label ?? fallback[i] };
    const name = found?.name ?? (byLabel && byLabel !== found ? byLabel.name : undefined);
    if (name) material.name = name;
    return material;
  }) as [MixMaterial, MixMaterial];
}
