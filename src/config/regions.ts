/**
 * NIVORUN 7.0 world regions.
 *
 * Every region is a real driving world: its own road segments (layout, elevation, corners, width,
 * surfaces), terrain palette, roadside vegetation, structures, weather and scenery. Kaldvik Pass
 * keeps its original geometry and snow look; the six new regions are built with the same road,
 * terrain and physics pipeline so streaming, ground queries and AI drivers work unchanged.
 */
import type { SurfaceId } from './physics';
import type { WeatherId } from './weather';
import { KALDVIK_FEATURES, KALDVIK_SEGMENTS, type RoadSegment, type StageFeature } from '../game/RoadPath';

export type RegionId = 'kaldvik' | 'touge' | 'autobahn' | 'port' | 'forest' | 'coast' | 'city';

export interface RegionTerrain {
  /** True = the original snow terrain shading (Kaldvik Pass and its endless mode). */
  snow: boolean;
  /** Base ground colour (linear 0..1 RGB) for non-snow regions. */
  base: [number, number, number];
  rock: [number, number, number];
  brush: [number, number, number];
  bank: [number, number, number];
  bankStrength: number;
  variation: number;
  /** Distant mountain backdrop colour and scale (0..1 relative height). */
  mountainColor: number;
  mountainScale: number;
  mountainY: number;
}

export type RegionTrees = 'pine' | 'broadleaf' | 'mixed' | 'palm';

export interface RegionDef {
  id: RegionId;
  name: string;
  country: string;
  tagline: string;
  description: string;
  accent: string;
  /** Half width of the drivable carriageway (metres). */
  halfWidth: number;
  seed: number;
  /** Authored stage geometry (empty for endless-only regions such as the forest). */
  segments: RoadSegment[];
  features: StageFeature | null;
  tunnels: { start: number; end: number }[];
  terrain: RegionTerrain;
  /** Height of the shoulder bank next to the road (m). */
  bankHeight: number;
  /** Multiplier on the off-road terrain relief. */
  reliefScale: number;
  /** 0 = natural hills, 1 = flat apron around the road (city / dockyard). */
  flatten: number;
  /** Drops the right-hand side to the sea. */
  coastal: boolean;
  offroadSurface: SurfaceId;
  farOffroadSurface: SurfaceId;
  trees: RegionTrees;
  treeDensity: number;
  /** Multiplicative tint applied to the tree geometry vertex colours. */
  treeTint: [number, number, number];
  structures: 'none' | 'port' | 'city';
  railMode: 'legacy' | 'curves' | 'both';
  lampSpacing: number;
  snowPoles: boolean;
  /** Surface mix for endless-road events hosted in this region (undefined = Nordic snow mix). */
  endlessSurfaces?: Partial<Record<SurfaceId, number>>;
  defaultWeather: WeatherId;
  startS: number;
}

export const STAGE_START_S = 48;
/** Finish line is this many metres before the end of an authored stage. */
export const STAGE_FINISH_BACK = 46;

const TOUGE_SEGMENTS: RoadSegment[] = [
  { length: 70, curvature: 0, grade: 0.02, surface: 'dry_asphalt', blend: 0 },
  { length: 45, curvature: -0.022, grade: 0.03, surface: 'dry_asphalt', blend: 16 },
  { length: 30, curvature: 0, grade: 0.05, surface: 'dry_asphalt', blend: 10 },
  { length: 60, curvature: 0.033, grade: 0.04, surface: 'dry_asphalt', blend: 18 },
  { length: 36, curvature: 0, grade: 0.055, surface: 'dry_asphalt', blend: 10 },
  { length: 55, curvature: -0.03, grade: 0.045, surface: 'dry_asphalt', blend: 18 },
  { length: 40, curvature: 0, grade: 0.04, surface: 'dry_asphalt', blend: 10 },
  // Tunnel section (s = 336 .. 456): long left-hand gallery bend, lit inside.
  { length: 120, curvature: 0.006, grade: 0.03, surface: 'dry_asphalt', blend: 16 },
  { length: 50, curvature: 0, grade: 0.03, surface: 'dry_asphalt', blend: 10 },
  { length: 48, curvature: 0.03, grade: 0.02, surface: 'wet_asphalt', blend: 16 },
  { length: 28, curvature: 0, grade: 0.01, surface: 'wet_asphalt', blend: 10 },
  { length: 46, curvature: -0.032, grade: 0.0, surface: 'wet_asphalt', blend: 16 },
  { length: 40, curvature: 0, grade: -0.02, surface: 'wet_asphalt', blend: 10 },
  { length: 50, curvature: 0.028, grade: -0.03, surface: 'dry_asphalt', blend: 16 },
  { length: 44, curvature: 0, grade: -0.04, surface: 'dry_asphalt', blend: 10 },
  { length: 55, curvature: -0.03, grade: -0.035, surface: 'dry_asphalt', blend: 16 },
  { length: 35, curvature: 0, grade: -0.02, surface: 'dry_asphalt', blend: 10 },
  { length: 60, curvature: 0.024, grade: -0.02, surface: 'dry_asphalt', blend: 16 },
  { length: 50, curvature: 0, grade: -0.005, surface: 'dry_asphalt', blend: 10 },
  { length: 42, curvature: -0.034, grade: 0.005, surface: 'wet_asphalt', blend: 16 },
  { length: 80, curvature: 0, grade: 0.015, surface: 'dry_asphalt', blend: 10 },
  { length: 46, curvature: 0.028, grade: 0.02, surface: 'dry_asphalt', blend: 16 },
  { length: 50, curvature: 0, grade: 0.02, surface: 'dry_asphalt', blend: 10 },
  { length: 45, curvature: -0.028, grade: -0.01, surface: 'dry_asphalt', blend: 16 },
  { length: 55, curvature: 0, grade: 0.0, surface: 'dry_asphalt', blend: 10 },
  { length: 90, curvature: 0, grade: 0.0, surface: 'dry_asphalt', blend: 10 },
];

const AUTOBAHN_SEGMENTS: RoadSegment[] = [
  { length: 90, curvature: 0, grade: 0.01, surface: 'dry_asphalt', blend: 0 },
  { length: 140, curvature: 0.0045, grade: 0.008, surface: 'dry_asphalt', blend: 30 },
  { length: 160, curvature: 0, grade: 0.012, surface: 'wet_asphalt', blend: 20 },
  { length: 150, curvature: -0.005, grade: 0.004, surface: 'dry_asphalt', blend: 30 },
  { length: 120, curvature: 0, grade: 0.01, surface: 'dry_asphalt', blend: 20 },
  { length: 130, curvature: 0.0055, grade: -0.006, surface: 'wet_asphalt', blend: 30 },
  { length: 150, curvature: 0, grade: 0.004, surface: 'dry_asphalt', blend: 20 },
  { length: 140, curvature: -0.0045, grade: -0.012, surface: 'dry_asphalt', blend: 30 },
  { length: 110, curvature: 0, grade: -0.008, surface: 'wet_asphalt', blend: 20 },
  { length: 120, curvature: 0.005, grade: 0.004, surface: 'dry_asphalt', blend: 30 },
  { length: 160, curvature: 0, grade: 0.008, surface: 'wet_asphalt', blend: 20 },
  { length: 120, curvature: -0.006, grade: 0.0, surface: 'dry_asphalt', blend: 30 },
  { length: 100, curvature: 0, grade: 0.0, surface: 'dry_asphalt', blend: 20 },
];

const PORT_SEGMENTS: RoadSegment[] = [
  { length: 70, curvature: 0, grade: 0.002, surface: 'dry_asphalt', blend: 0 },
  { length: 55, curvature: -0.028, grade: 0.002, surface: 'dry_asphalt', blend: 14 },
  { length: 50, curvature: 0, grade: 0, surface: 'dry_asphalt', blend: 10 },
  { length: 60, curvature: 0.028, grade: -0.002, surface: 'gravel', blend: 14 },
  { length: 45, curvature: 0, grade: 0, surface: 'gravel', blend: 10 },
  { length: 50, curvature: -0.03, grade: 0.002, surface: 'dry_asphalt', blend: 14 },
  { length: 70, curvature: 0, grade: 0, surface: 'dry_asphalt', blend: 10 },
  { length: 55, curvature: 0.03, grade: -0.002, surface: 'wet_asphalt', blend: 14 },
  { length: 40, curvature: 0, grade: 0, surface: 'wet_asphalt', blend: 10 },
  { length: 45, curvature: -0.03, grade: 0.002, surface: 'dry_asphalt', blend: 14 },
  { length: 65, curvature: 0, grade: 0.002, surface: 'dry_asphalt', blend: 10 },
  { length: 50, curvature: 0.028, grade: 0, surface: 'gravel', blend: 14 },
  { length: 40, curvature: 0, grade: 0, surface: 'gravel', blend: 10 },
  { length: 55, curvature: -0.026, grade: 0, surface: 'wet_asphalt', blend: 14 },
  { length: 60, curvature: 0, grade: 0.002, surface: 'dry_asphalt', blend: 10 },
  { length: 50, curvature: 0.03, grade: -0.002, surface: 'dry_asphalt', blend: 14 },
  { length: 50, curvature: 0, grade: 0, surface: 'dry_asphalt', blend: 10 },
  { length: 45, curvature: -0.03, grade: 0, surface: 'dry_asphalt', blend: 14 },
  { length: 90, curvature: 0, grade: 0, surface: 'dry_asphalt', blend: 10 },
];

const COAST_SEGMENTS: RoadSegment[] = [
  { length: 80, curvature: 0, grade: 0.012, surface: 'wet_asphalt', blend: 0 },
  { length: 90, curvature: -0.012, grade: 0.02, surface: 'wet_asphalt', blend: 20 },
  { length: 70, curvature: 0, grade: 0.02, surface: 'wet_asphalt', blend: 12 },
  { length: 100, curvature: 0.016, grade: 0.018, surface: 'wet_asphalt', blend: 20 },
  { length: 60, curvature: 0, grade: 0.025, surface: 'wet_asphalt', blend: 12 },
  { length: 90, curvature: -0.02, grade: 0.02, surface: 'wet_asphalt', blend: 20 },
  { length: 80, curvature: 0, grade: 0.03, surface: 'wet_asphalt', blend: 12 },
  // Inlet bridge (s = 670 .. 750) on the coastal crest.
  { length: 100, curvature: 0.014, grade: 0.02, surface: 'wet_asphalt', blend: 20 },
  { length: 80, curvature: 0, grade: 0.015, surface: 'wet_asphalt', blend: 12 },
  { length: 90, curvature: -0.022, grade: -0.01, surface: 'wet_asphalt', blend: 20 },
  { length: 70, curvature: 0, grade: -0.02, surface: 'wet_asphalt', blend: 12 },
  { length: 100, curvature: 0.018, grade: -0.03, surface: 'wet_asphalt', blend: 20 },
  { length: 80, curvature: -0.014, grade: -0.025, surface: 'wet_asphalt', blend: 18 },
  { length: 90, curvature: 0.02, grade: -0.02, surface: 'wet_asphalt', blend: 20 },
  { length: 80, curvature: 0, grade: -0.01, surface: 'wet_asphalt', blend: 12 },
  { length: 70, curvature: -0.02, grade: 0.0, surface: 'wet_asphalt', blend: 18 },
  { length: 90, curvature: 0, grade: 0.0, surface: 'wet_asphalt', blend: 12 },
];

const CITY_SEGMENTS: RoadSegment[] = [
  { length: 80, curvature: 0, grade: 0.006, surface: 'wet_asphalt', blend: 0 },
  { length: 55, curvature: -0.029, grade: 0.004, surface: 'wet_asphalt', blend: 14 },
  { length: 90, curvature: 0, grade: 0.004, surface: 'wet_asphalt', blend: 10 },
  { length: 60, curvature: 0.028, grade: 0.0, surface: 'wet_asphalt', blend: 14 },
  { length: 70, curvature: 0, grade: -0.004, surface: 'wet_asphalt', blend: 10 },
  { length: 55, curvature: -0.03, grade: -0.004, surface: 'wet_asphalt', blend: 14 },
  { length: 110, curvature: 0, grade: 0.0, surface: 'wet_asphalt', blend: 10 },
  { length: 60, curvature: 0.029, grade: 0.004, surface: 'wet_asphalt', blend: 14 },
  { length: 70, curvature: 0, grade: 0.004, surface: 'wet_asphalt', blend: 10 },
  { length: 50, curvature: -0.031, grade: 0.0, surface: 'wet_asphalt', blend: 14 },
  { length: 80, curvature: 0, grade: -0.004, surface: 'wet_asphalt', blend: 10 },
  { length: 60, curvature: 0.028, grade: -0.004, surface: 'wet_asphalt', blend: 14 },
  { length: 80, curvature: 0, grade: 0.0, surface: 'wet_asphalt', blend: 10 },
  { length: 55, curvature: -0.028, grade: 0.004, surface: 'wet_asphalt', blend: 14 },
  { length: 90, curvature: 0, grade: 0.004, surface: 'wet_asphalt', blend: 10 },
  { length: 60, curvature: 0.03, grade: 0.0, surface: 'wet_asphalt', blend: 14 },
  { length: 100, curvature: 0, grade: 0.0, surface: 'wet_asphalt', blend: 10 },
];

const KALDVIK_TERRAIN: RegionTerrain = {
  snow: true, base: [0.88, 0.905, 0.95], rock: [0.39, 0.4, 0.43], brush: [0.58, 0.56, 0.55], bank: [0.8, 0.84, 0.89],
  bankStrength: 0.3, variation: 0.07, mountainColor: 0xffffff, mountainScale: 1, mountainY: 0,
};

export const REGIONS: Record<RegionId, RegionDef> = {
  kaldvik: {
    id: 'kaldvik', name: 'Kaldvik Pass', country: 'Nordland', tagline: 'Frozen mountain stage',
    description: 'The original ice-bound pass: snowbanks, a frozen bridge and a lake arena.',
    accent: '#f05a1c', halfWidth: 4.6, seed: 20261228, segments: KALDVIK_SEGMENTS, features: KALDVIK_FEATURES, tunnels: [],
    terrain: KALDVIK_TERRAIN, bankHeight: 0.46, reliefScale: 1, flatten: 0, coastal: false,
    offroadSurface: 'loose_snow', farOffroadSurface: 'deep_snow', trees: 'pine', treeDensity: 1, treeTint: [1, 1, 1],
    structures: 'none', railMode: 'legacy', lampSpacing: 64, snowPoles: true, defaultWeather: 'winter_day', startS: STAGE_START_S,
  },
  touge: {
    id: 'touge', name: 'Touge Highlands', country: 'Honshu', tagline: 'Japanese mountain pass · tunnel · hairpins',
    description: 'A narrow mountain touge of tight hairpins, a 120 m lit tunnel and autumn forest under a low amber sun.',
    accent: '#e8613c', halfWidth: 4.0, seed: 7001, segments: TOUGE_SEGMENTS, features: null, tunnels: [{ start: 336, end: 456 }],
    terrain: {
      snow: false, base: [0.2, 0.26, 0.13], rock: [0.36, 0.34, 0.31], brush: [0.5, 0.36, 0.13], bank: [0.42, 0.4, 0.32],
      bankStrength: 0.55, variation: 0.09, mountainColor: 0x49566b, mountainScale: 0.85, mountainY: -8,
    },
    bankHeight: 0.16, reliefScale: 0.95, flatten: 0, coastal: false,
    offroadSurface: 'gravel', farOffroadSurface: 'gravel', trees: 'broadleaf', treeDensity: 1.05, treeTint: [1.35, 0.68, 0.32],
    structures: 'none', railMode: 'curves', lampSpacing: 80, snowPoles: false, defaultWeather: 'golden_hour', startS: STAGE_START_S,
  },
  autobahn: {
    id: 'autobahn', name: 'Alpine Autobahn', country: 'Central Europe', tagline: 'Wide European highway · fast sweepers',
    description: 'A wide, fast motorway with long sweeping bends, overhead signs, an elevated bridge and open Alpine air.',
    accent: '#4f9be0', halfWidth: 5.7, seed: 7002, segments: AUTOBAHN_SEGMENTS, features: { bridgeStart: 800, bridgeEnd: 930 }, tunnels: [],
    terrain: {
      snow: false, base: [0.27, 0.34, 0.2], rock: [0.44, 0.46, 0.48], brush: [0.42, 0.48, 0.24], bank: [0.42, 0.44, 0.42],
      bankStrength: 0.6, variation: 0.08, mountainColor: 0x8fa3bd, mountainScale: 1.15, mountainY: -18,
    },
    bankHeight: 0.14, reliefScale: 0.8, flatten: 0, coastal: false,
    offroadSurface: 'gravel', farOffroadSurface: 'gravel', trees: 'broadleaf', treeDensity: 0.35, treeTint: [0.72, 0.95, 0.55],
    structures: 'none', railMode: 'both', lampSpacing: 48, snowPoles: false, defaultWeather: 'overcast', startS: STAGE_START_S,
  },
  port: {
    id: 'port', name: 'Ironport Docks', country: 'North Sea', tagline: 'Industrial port · containers · 90° corners',
    description: 'A flat dockyard circuit of right-angle corners between container stacks, warehouses and gantry cranes.',
    accent: '#5fa8d3', halfWidth: 5.0, seed: 7003, segments: PORT_SEGMENTS, features: null, tunnels: [],
    terrain: {
      snow: false, base: [0.33, 0.34, 0.36], rock: [0.4, 0.4, 0.42], brush: [0.32, 0.34, 0.3], bank: [0.45, 0.45, 0.47],
      bankStrength: 0.5, variation: 0.05, mountainColor: 0x5c6874, mountainScale: 0.35, mountainY: -30,
    },
    bankHeight: 0.08, reliefScale: 0.1, flatten: 0.92, coastal: false,
    offroadSurface: 'gravel', farOffroadSurface: 'dry_asphalt', trees: 'broadleaf', treeDensity: 0.12, treeTint: [0.7, 0.9, 0.55],
    structures: 'port', railMode: 'curves', lampSpacing: 44, snowPoles: false, defaultWeather: 'overcast', startS: STAGE_START_S,
  },
  forest: {
    id: 'forest', name: 'Blackpine Forest', country: 'Nordland', tagline: 'Endless forest backroads',
    description: 'A dense mixed forest of broadleaf and conifer trees over flowing gravel and tarmac backroads.',
    accent: '#4f9e63', halfWidth: 4.3, seed: 7004, segments: [], features: null, tunnels: [],
    terrain: {
      snow: false, base: [0.16, 0.24, 0.12], rock: [0.32, 0.32, 0.3], brush: [0.22, 0.34, 0.15], bank: [0.36, 0.33, 0.25],
      bankStrength: 0.65, variation: 0.1, mountainColor: 0x3f5245, mountainScale: 0.9, mountainY: -12,
    },
    bankHeight: 0.22, reliefScale: 1.0, flatten: 0, coastal: false,
    offroadSurface: 'gravel', farOffroadSurface: 'gravel', trees: 'mixed', treeDensity: 1.8, treeTint: [0.7, 1.0, 0.55],
    structures: 'none', railMode: 'curves', lampSpacing: 72, snowPoles: false, defaultWeather: 'overcast', startS: STAGE_START_S,
    endlessSurfaces: { dry_asphalt: 0.42, wet_asphalt: 0.16, gravel: 0.42 },
  },
  coast: {
    id: 'coast', name: 'Northsea Coast', country: 'Vestland', tagline: 'Cliff road · ocean views · storm weather',
    description: 'A sweeping cliff road above the open sea, with an inlet bridge, palm-lined corners and Atlantic rain.',
    accent: '#3fa3a0', halfWidth: 4.5, seed: 7005, segments: COAST_SEGMENTS, features: { bridgeStart: 670, bridgeEnd: 750 }, tunnels: [],
    terrain: {
      snow: false, base: [0.27, 0.36, 0.2], rock: [0.45, 0.43, 0.4], brush: [0.48, 0.46, 0.24], bank: [0.62, 0.58, 0.46],
      bankStrength: 0.6, variation: 0.08, mountainColor: 0x9db0bd, mountainScale: 1.0, mountainY: -22,
    },
    bankHeight: 0.15, reliefScale: 0.9, flatten: 0, coastal: true,
    offroadSurface: 'gravel', farOffroadSurface: 'gravel', trees: 'palm', treeDensity: 0.55, treeTint: [0.85, 1.0, 0.7],
    structures: 'none', railMode: 'both', lampSpacing: 72, snowPoles: false, defaultWeather: 'rain', startS: STAGE_START_S,
  },
  city: {
    id: 'city', name: 'Neon City', country: 'Metropolis', tagline: 'Night-time urban streets',
    description: 'Wet city avenues between lit towers, neon signs and right-angle junctions under a dark sky.',
    accent: '#c46bff', halfWidth: 5.2, seed: 7006, segments: CITY_SEGMENTS, features: null, tunnels: [],
    terrain: {
      snow: false, base: [0.17, 0.18, 0.2], rock: [0.22, 0.22, 0.24], brush: [0.18, 0.2, 0.2], bank: [0.36, 0.37, 0.4],
      bankStrength: 0.65, variation: 0.04, mountainColor: 0x202a3a, mountainScale: 0.4, mountainY: -30,
    },
    bankHeight: 0.1, reliefScale: 0.06, flatten: 0.96, coastal: false,
    offroadSurface: 'dry_asphalt', farOffroadSurface: 'dry_asphalt', trees: 'broadleaf', treeDensity: 0.16, treeTint: [0.6, 0.8, 0.55],
    structures: 'city', railMode: 'curves', lampSpacing: 36, snowPoles: false, defaultWeather: 'night', startS: STAGE_START_S,
  },
};

export const REGION_ORDER: RegionId[] = ['kaldvik', 'touge', 'autobahn', 'port', 'forest', 'coast', 'city'];
export const WORLD_TOUR_ORDER: RegionId[] = ['touge', 'autobahn', 'port', 'forest', 'coast', 'city'];

export const isRegionId = (v: unknown): v is RegionId => typeof v === 'string' && v in REGIONS;

export const regionFor = (id: RegionId | undefined | null): RegionDef => REGIONS[id ?? 'kaldvik'] ?? REGIONS.kaldvik;

/** Finish station of an authored stage (Kaldvik Pass keeps its original 1.75 km measurement line). */
export const stageFinishS = (region: RegionDef, pathLength: number): number =>
  region.id === 'kaldvik' ? 1748 : Math.max(region.startS + 200, pathLength - STAGE_FINISH_BACK);

/** Split stations for an authored stage: six evenly spaced splits between start and finish. */
export const stageSplitsFor = (region: RegionDef, pathLength: number): number[] => {
  if (region.id === 'kaldvik') return [280, 520, 760, 1000, 1240, 1500];
  const start = region.startS;
  const finish = stageFinishS(region, pathLength);
  const out: number[] = [];
  for (let i = 1; i <= 6; i++) out.push(Math.round(start + ((finish - start) * i) / 7));
  return out;
};

/** Straight road-space helper for region tests: true when the path has a tunnel covering s. */
export const inTunnel = (region: RegionDef, s: number): boolean =>
  region.tunnels.some((t) => s >= t.start && s <= t.end);
