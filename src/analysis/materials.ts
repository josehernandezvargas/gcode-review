/**
 * Material profiles for the support (overhang/bridge) and collision analysis.
 *
 * Each profile holds rule-of-thumb limits for one material family. They are
 * starting points, not guarantees: every value is editable in Settings →
 * Print analysis, and the edits are saved per profile. See
 * docs/print-analysis.md for where the numbers come from and how each one is
 * used.
 *
 * Pure data and validation — no DOM — so the analysis worker and the tests
 * use it as is.
 */

export interface NumberRange {
  min: number;
  max: number;
}

export interface MaterialProfile {
  id: string;
  name: string;
  /**
   * Steepest overhang the material holds without support, measured from
   * vertical: a bead stepping out by `d` over a layer rise `dz` overhangs by
   * atan(d / dz). 45° means each bead may step out by one layer height.
   */
  maxOverhangDeg: number;
  /** Longest straight span a bead may cross with nothing under it, anchored at both ends. */
  maxBridgeMm: number;
  /** Longest run of bead hanging in the air with only one end (or no end) anchored. */
  maxUnsupportedMm: number;
  /** Bead width range the material is normally printed at (nozzle / bead scale). */
  beadWidthMm: NumberRange;
  /** Layer height range the material is normally printed at. */
  layerHeightMm: NumberRange;
  /** Layer height above this share of the bead width squashes too little to bond (or slumps, for paste). */
  maxLayerToWidth: number;
  /**
   * Radius around the nozzle tip that must stay clear of printed material
   * taller than the tip — the flat of a hotend nozzle, or the outer radius
   * of a paste nozzle. Used by the collision check only.
   */
  nozzleClearanceMm: number;
}

/** Numeric fields a user can edit, in the order the Settings panel shows them. */
export const PROFILE_NUMBER_FIELDS = [
  'maxOverhangDeg',
  'maxBridgeMm',
  'maxUnsupportedMm',
  'nozzleClearanceMm',
  'maxLayerToWidth',
] as const;
export type ProfileNumberField = (typeof PROFILE_NUMBER_FIELDS)[number];

/** Limits for each editable number: anything outside is rejected as a typo. */
export const PROFILE_FIELD_LIMITS: Record<ProfileNumberField, NumberRange> = {
  maxOverhangDeg: { min: 0, max: 89 },
  maxBridgeMm: { min: 0, max: 10_000 },
  maxUnsupportedMm: { min: 0, max: 10_000 },
  nozzleClearanceMm: { min: 0, max: 1_000 },
  maxLayerToWidth: { min: 0.05, max: 2 },
};

/**
 * Guideline defaults. Thermoplastics follow the usual desktop-FDM rules
 * (45° overhangs; bridges shrink as the material cools slower or shrinks
 * more). Clay and concrete are wet pastes that hold their shape by yield
 * stress alone, so overhangs are much shallower and bridging is close to nil.
 */
export const MATERIAL_PROFILES: readonly MaterialProfile[] = [
  {
    id: 'pla',
    name: 'PLA',
    maxOverhangDeg: 45,
    maxBridgeMm: 50,
    maxUnsupportedMm: 2,
    beadWidthMm: { min: 0.2, max: 1.2 },
    layerHeightMm: { min: 0.05, max: 0.6 },
    maxLayerToWidth: 0.8,
    nozzleClearanceMm: 1,
  },
  {
    id: 'abs',
    name: 'ABS / ASA',
    maxOverhangDeg: 45,
    maxBridgeMm: 30,
    maxUnsupportedMm: 1.5,
    beadWidthMm: { min: 0.2, max: 1.2 },
    layerHeightMm: { min: 0.05, max: 0.6 },
    maxLayerToWidth: 0.8,
    nozzleClearanceMm: 1,
  },
  {
    id: 'nylon',
    name: 'Nylon (PA)',
    maxOverhangDeg: 40,
    maxBridgeMm: 20,
    maxUnsupportedMm: 1,
    beadWidthMm: { min: 0.2, max: 1.2 },
    layerHeightMm: { min: 0.05, max: 0.5 },
    maxLayerToWidth: 0.75,
    nozzleClearanceMm: 1,
  },
  {
    id: 'clay',
    name: 'Clay / ceramic paste',
    maxOverhangDeg: 30,
    maxBridgeMm: 5,
    maxUnsupportedMm: 2,
    beadWidthMm: { min: 1, max: 12 },
    layerHeightMm: { min: 0.5, max: 6 },
    maxLayerToWidth: 0.6,
    nozzleClearanceMm: 4,
  },
  {
    id: 'concrete',
    name: 'Concrete / mortar',
    maxOverhangDeg: 20,
    maxBridgeMm: 0,
    maxUnsupportedMm: 5,
    beadWidthMm: { min: 10, max: 80 },
    layerHeightMm: { min: 5, max: 30 },
    maxLayerToWidth: 0.6,
    nozzleClearanceMm: 30,
  },
];

export const DEFAULT_PROFILE_ID = MATERIAL_PROFILES[0].id;

export function getMaterialProfile(id: string): MaterialProfile {
  return MATERIAL_PROFILES.find((p) => p.id === id) ?? MATERIAL_PROFILES[0];
}

const PROFILE_KEYWORDS: Array<{ id: string; match: RegExp }> = [
  { id: 'concrete', match: /concrete|mortar|cement|3dcp/i },
  { id: 'clay', match: /clay|ceramic|porcelain|terracotta|stoneware|earth/i },
  { id: 'nylon', match: /nylon|\bpa(6|12|-?cf|-?gf)?\b|polyamide/i },
  { id: 'abs', match: /\babs\b|\basa\b/i },
  { id: 'pla', match: /\bpla\b/i },
];

/**
 * Profile for a material name as a file declares it (`;Material: Concrete`,
 * `;filament_type = PLA`) or as an appearance preset names it. Undefined
 * when nothing matches, so the caller keeps the user's choice.
 */
export function matchMaterialProfile(text: string | undefined): MaterialProfile | undefined {
  if (!text) return undefined;
  const hit = PROFILE_KEYWORDS.find((k) => k.match.test(text));
  return hit ? getMaterialProfile(hit.id) : undefined;
}

function finiteIn(value: unknown, limits: NumberRange): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= limits.min && value <= limits.max;
}

function sanitizeRange(value: unknown, fallback: NumberRange): NumberRange {
  if (!value || typeof value !== 'object') return { ...fallback };
  const v = value as Partial<NumberRange>;
  const limits = { min: 0.001, max: 10_000 };
  if (!finiteIn(v.min, limits) || !finiteIn(v.max, limits) || v.min > v.max) return { ...fallback };
  return { min: v.min, max: v.max };
}

/**
 * The guideline profile with any valid user edits laid over it. Invalid or
 * missing values keep the guideline, so a corrupt store can't break the check.
 */
export function applyProfileOverrides(base: MaterialProfile, overrides: unknown): MaterialProfile {
  const profile: MaterialProfile = {
    ...base,
    beadWidthMm: { ...base.beadWidthMm },
    layerHeightMm: { ...base.layerHeightMm },
  };
  if (!overrides || typeof overrides !== 'object') return profile;
  const o = overrides as Partial<Record<keyof MaterialProfile, unknown>>;
  for (const field of PROFILE_NUMBER_FIELDS) {
    const value = o[field];
    if (finiteIn(value, PROFILE_FIELD_LIMITS[field])) profile[field] = value;
  }
  if (o.beadWidthMm !== undefined) profile.beadWidthMm = sanitizeRange(o.beadWidthMm, base.beadWidthMm);
  if (o.layerHeightMm !== undefined) profile.layerHeightMm = sanitizeRange(o.layerHeightMm, base.layerHeightMm);
  return profile;
}
