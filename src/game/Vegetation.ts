import { ROAD_CORRIDOR, corridorClearance, type RoadCorridorConfig } from '../config/environment';
import { Rng, valueNoise2 } from '../core/math';
import { createRoadFrame, type RoadPath, type StageFeature } from './RoadPath';

/**
 * Roadside vegetation and rock placement shared by the renderer (RoadWorld) and the unit tests.
 *
 * All functions here are pure (no THREE / WebGL) so the corridor rules can be verified
 * exhaustively on the real road path at every chunk. RoadWorld calls the same generators and
 * only turns the records into InstancedMesh matrices and colliders.
 */

export type PineVariantId = 'classic' | 'slim' | 'bushy';
export const PINE_VARIANTS: readonly PineVariantId[] = ['classic', 'slim', 'bushy'];

export interface PineSpecies {
  id: PineVariantId;
  /** Height of the modelled tree at scale 1 (metres). */
  height: number;
  /** Horizontal bough factor applied to the base geometry. */
  bough: number;
  tiersNear: number;
  tiersFar: number;
  /** Snow-load factor on the boughs. */
  snow: number;
}

/** Three original conifer archetypes: the classic snow-laden pine, a tall slim spruce and a broad bushy fir. */
export const PINE_SPECIES: Record<PineVariantId, PineSpecies> = {
  classic: { id: 'classic', height: 11.4, bough: 1.0, tiersNear: 9, tiersFar: 4, snow: 1.0 },
  slim: { id: 'slim', height: 12.1, bough: 0.84, tiersNear: 10, tiersFar: 5, snow: 0.92 },
  bushy: { id: 'bushy', height: 10.4, bough: 1.1, tiersNear: 8, tiersFar: 4, snow: 1.12 },
};

/** Horizontal bough reach of a pine variant for the given uniform scale and XZ scale multiplier. */
export const pineCanopyRadius = (variant: PineVariantId, scale: number, xzMul = 1, cfg: RoadCorridorConfig = ROAD_CORRIDOR): number =>
  (cfg.pineCanopyBase * PINE_SPECIES[variant].bough + cfg.pineStemOffset) * scale * xzMul;

export interface Clearing { s: number; d: number; r: number }

export interface TreePlacement {
  s: number; d: number; x: number; z: number; side: -1 | 1;
  scale: number; xz: number; yaw: number;
  variant: PineVariantId;
  /** Outer bough radius of this instance (metres). */
  canopy: number;
  /** Exact horizontal distance from the trunk axis to the nearest road-centreline point. */
  clearance: number;
  /** Subtle per-tree tint (multiplies the vertex colours). */
  tint: [number, number, number];
}

export interface RockPlacement {
  s: number; d: number; x: number; z: number; side: -1 | 1;
  scale: number; sx: number; sy: number; sz: number;
  rotX: number; rotY: number; rotZ: number;
  radius: number;
  clearance: number;
  /** True for larger boulders close enough to the road to matter for the car. */
  solid: boolean;
}

export interface BushPlacement {
  s: number; d: number; x: number; z: number; side: -1 | 1;
  scale: number; yaw: number;
  radius: number;
  clearance: number;
  tint: [number, number, number];
}

export interface VegetationContext {
  path: RoadPath;
  mode: 'kaldvik' | 'endless';
  seed: number;
  chunkIndex: number;
  s0: number;
  s1: number;
  clearings: readonly Clearing[];
  features: StageFeature | null;
  config?: RoadCorridorConfig;
  /** Ground-height lookup; when given, steep slopes are rejected like in the world. */
  heightAt?: (s: number, d: number) => number;
}

/**
 * Exact horizontal distance from (x, z) to the road centreline polyline (all segments, in the XZ
 * plane). Uses a global coarse-to-fine nearest-sample search (never a local hint window), then
 * projects onto the neighbouring segments. A hint window would miss the closer branch of a hairpin
 * or a switchback that folds back towards a tree, so every query measures against the WHOLE road.
 */
export const distanceToRoadCentre = (path: RoadPath, x: number, z: number): number => {
  const n = path.samples.length;
  if (n === 0) return Infinity;
  if (n === 1) return Math.hypot(path.samples[0].x - x, path.samples[0].z - z);
  const idx = path.nearestIndex(x, z, -1);
  let best = Infinity;
  const lo = Math.max(0, idx - 2);
  const hi = Math.min(n - 2, idx + 2);
  for (let i = lo; i <= hi; i++) {
    const a = path.samples[i];
    const b = path.samples[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const l2 = abx * abx + abz * abz || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / l2));
    const d = Math.hypot(x - (a.x + abx * t), z - (a.z + abz * t));
    if (d < best) best = d;
  }
  return best;
};

const isCleared = (clearings: readonly Clearing[], s: number, d: number, extra: number): boolean => {
  for (const c of clearings) {
    const ds = s - c.s;
    const dd = d - c.d;
    if (ds * ds + dd * dd < (c.r + extra) * (c.r + extra)) return true;
  }
  return false;
};

const inRavineZone = (features: StageFeature | null, s: number, nearLimit: number): boolean =>
  !!features && s > features.bridgeStart - nearLimit && s < features.bridgeEnd + nearLimit;

const slopeAt = (heightAt: (s: number, d: number) => number, s: number, d: number): number => {
  const hs1 = heightAt(s, d + 1.2);
  const hs0 = heightAt(s, d - 1.2);
  const ht1 = heightAt(s + 1.2, d);
  const ht0 = heightAt(s - 1.2, d);
  return Math.hypot((hs1 - hs0) / 2.4, (ht1 - ht0) / 2.4);
};

/**
 * Generates the tree placements for one chunk. A tree is accepted only if its bough canopy stays
 * outside the road corridor. The check uses the exact road-centreline distance, so tight bends,
 * crests and hidden near-collisions with another road section are all rejected.
 */
export const generateTreePlacements = (ctx: VegetationContext): TreePlacement[] => {
  const cfg = ctx.config ?? ROAD_CORRIDOR;
  const rng = new Rng(ctx.seed + ctx.chunkIndex * 7919 + 101);
  const out: TreePlacement[] = [];
  const frame = createRoadFrame();
  const target = cfg.treeTargetPerChunk;
  let attempts = 0;
  while (out.length < target && attempts < target * 8) {
    attempts++;
    const s = rng.range(ctx.s0 + 1, ctx.s1 - 1);
    const side: -1 | 1 = rng.chance(0.5) ? 1 : -1;
    // Species, size and footprint are drawn first so the corridor test uses the real canopy: the
    // lateral offset then starts at the corridor clearance itself (road half width + shoulder
    // buffer + canopy reach) and spreads outwards from there. The config is therefore authoritative:
    // widening or narrowing the corridor moves the forest edge with it.
    const vr = rng.next();
    const variant: PineVariantId = vr < 0.5 ? 'classic' : vr < 0.78 ? 'slim' : 'bushy';
    const xz = rng.range(0.86, 1.1);
    let scale = rng.range(cfg.treeScaleMin, cfg.treeScaleMax);
    let canopy = pineCanopyRadius(variant, scale, xz, cfg);
    let need = corridorClearance(cfg, canopy);
    const minMag = Math.max(0.5, Math.min(need, cfg.treeMaxLateral - 2));
    const mag = minMag + Math.pow(rng.next(), 1.28) * Math.max(0.1, cfg.treeMaxLateral - minMag);
    const d = side * mag;
    if (isCleared(ctx.clearings, s, d, 1.5)) continue;
    if (inRavineZone(ctx.features, s, 22) && mag < 30) continue;
    // Forest density noise makes clearings and thick stands.
    const density = valueNoise2(s * 0.024 + 3.1, d * 0.03 + 5.2, ctx.seed + 222);
    if (rng.next() > 0.24 + 0.76 * density) continue;
    // Trees close to the forest edge are slightly smaller; recompute the real footprint for the test.
    if (mag < 16) {
      scale *= 0.86;
      canopy = pineCanopyRadius(variant, scale, xz, cfg);
      need = corridorClearance(cfg, canopy);
    }
    // Cheap reject on the road-space offset first; the exact projection below is authoritative.
    if (mag < need) continue;
    if (ctx.heightAt && slopeAt(ctx.heightAt, s, d) > 0.72) continue;
    ctx.path.frameAt(s, frame);
    const x = frame.x + frame.rx * d;
    const z = frame.z + frame.rz * d;
    const clearance = distanceToRoadCentre(ctx.path, x, z);
    if (clearance < need) continue;
    const yaw = rng.range(0, Math.PI * 2);
    out.push({
      s, d, x, z, side, scale, xz, yaw, variant, canopy, clearance,
      tint: [0.82 + rng.next() * 0.3, 0.86 + rng.next() * 0.24, 0.86 + rng.next() * 0.24],
    });
  }
  return out;
};

/** Generates the rock placements for one chunk, keeping every boulder body outside the corridor. */
export const generateRockPlacements = (ctx: VegetationContext): RockPlacement[] => {
  const cfg = ctx.config ?? ROAD_CORRIDOR;
  const rng = new Rng(ctx.seed + ctx.chunkIndex * 3571 + 202);
  const out: RockPlacement[] = [];
  const frame = createRoadFrame();
  const count = rng.int(cfg.rockMinPerChunk, cfg.rockMaxPerChunk);
  let attempts = 0;
  while (out.length < count && attempts < count * 10) {
    attempts++;
    const s = rng.range(ctx.s0 + 2, ctx.s1 - 2);
    const side: -1 | 1 = rng.chance(0.5) ? 1 : -1;
    const scale = rng.range(0.45, 1.9);
    const sx = scale * rng.range(0.75, 1.35);
    const sy = scale * rng.range(0.55, 0.95);
    const sz = scale * rng.range(0.75, 1.3);
    const radius = cfg.rockBodyBase * Math.max(sx, sz);
    const need = corridorClearance(cfg, radius);
    const minMag = Math.max(0.5, Math.min(need, cfg.rockMaxLateral - 2));
    const mag = minMag + Math.pow(rng.next(), 1.2) * Math.max(0.1, cfg.rockMaxLateral - minMag);
    const d = side * mag;
    if (isCleared(ctx.clearings, s, d, 2)) continue;
    if (inRavineZone(ctx.features, s, 10) && mag < 26) continue;
    if (mag < need) continue;
    ctx.path.frameAt(s, frame);
    const x = frame.x + frame.rx * d;
    const z = frame.z + frame.rz * d;
    const clearance = distanceToRoadCentre(ctx.path, x, z);
    if (clearance < need) continue;
    out.push({
      s, d, x, z, side, scale, sx, sy, sz, radius, clearance,
      rotX: rng.range(-0.2, 0.2), rotY: rng.range(0, 6.28), rotZ: rng.range(-0.2, 0.2),
      solid: scale > 0.95 && mag < 14,
    });
  }
  return out;
};

/** Generates low roadside bushes / dead shrubs outside the (slightly narrower) bush corridor. */
export const generateBushPlacements = (ctx: VegetationContext): BushPlacement[] => {
  const cfg = ctx.config ?? ROAD_CORRIDOR;
  const rng = new Rng(ctx.seed + ctx.chunkIndex * 6131 + 303);
  const out: BushPlacement[] = [];
  const frame = createRoadFrame();
  const target = cfg.bushTargetPerChunk;
  let attempts = 0;
  while (out.length < target && attempts < target * 6) {
    attempts++;
    const s = rng.range(ctx.s0 + 1, ctx.s1 - 1);
    const side: -1 | 1 = rng.chance(0.5) ? 1 : -1;
    const scale = rng.range(0.55, 1.3);
    const radius = cfg.bushBodyBase * scale;
    const need = cfg.roadHalfWidth + cfg.bushShoulderBuffer + radius;
    const maxMag = cfg.bushMaxLateral;
    const mag = need + Math.pow(rng.next(), 1.7) * Math.max(0.1, maxMag - need);
    const d = side * mag;
    if (isCleared(ctx.clearings, s, d, 0.5)) continue;
    if (inRavineZone(ctx.features, s, 10) && mag < 30) continue;
    // Keep bushes out of the steepest rock faces.
    if (ctx.heightAt && slopeAt(ctx.heightAt, s, d) > 1.05) continue;
    ctx.path.frameAt(s, frame);
    const x = frame.x + frame.rx * d;
    const z = frame.z + frame.rz * d;
    const clearance = distanceToRoadCentre(ctx.path, x, z);
    if (clearance < need) continue;
    const yaw = rng.range(0, Math.PI * 2);
    out.push({
      s, d, x, z, side, scale, yaw, radius, clearance,
      tint: [0.82 + rng.next() * 0.3, 0.84 + rng.next() * 0.26, 0.84 + rng.next() * 0.26],
    });
  }
  return out;
};
