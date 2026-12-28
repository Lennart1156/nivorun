// Global physics constants: surfaces, weather grip, fixed timestep and collision filter groups.

/** Fixed simulation timestep (60 Hz). The renderer interpolates between steps. */
export const FIXED_DT = 1 / 60;

/** Guard against a single slow frame turning into a huge physics catch-up burst. */
export const MAX_SUBSTEPS = 5;

export const GRAVITY = -9.81;

/** Rapier collision groups (membership << 16 | filter). */
export const COLLISION_GROUPS = {
  ground: 0x0001,
  props: 0x0002,
  car: 0x0004,
} as const;

export type SurfaceId =
  | 'packed_snow'
  | 'loose_snow'
  | 'deep_snow'
  | 'ice'
  | 'asphalt'
  | 'gravel'
  | 'snow_runoff';

export interface SurfaceDef {
  id: SurfaceId;
  label: string;
  /** Peak friction coefficient. */
  mu: number;
  /** Rolling resistance coefficient. */
  rollRes: number;
  /** Extra lateral / longitudinal drag from ploughing through deep snow, 1/s. */
  snowDragCoef: number;
  /** How strongly snow under the tire compacts into a track (0..1). */
  compacts: number;
  /** Visual track colour written into the snow texture. */
  trackColor: [number, number, number];
  /** Spray colour (snow / slush / dust). */
  sprayColor: [number, number, number];
  /** Particle kind emitted by this surface. */
  spray: 'snow' | 'slush' | 'dust' | 'spray' | 'none';
  /** Dust / snow spray opacity scale. */
  sprayStrength: number;
  /** Audio: volume of rolling tire noise. */
  noise: number;
}

export const SURFACES: Record<SurfaceId, SurfaceDef> = {
  packed_snow: {
    id: 'packed_snow', label: 'Packed snow', mu: 0.58, rollRes: 0.028, snowDragCoef: 0,
    compacts: 0.35, trackColor: [148, 160, 176], sprayColor: [232, 240, 250], spray: 'snow', sprayStrength: 0.35, noise: 0.35,
  },
  loose_snow: {
    id: 'loose_snow', label: 'Loose snow', mu: 0.44, rollRes: 0.05, snowDragCoef: 0.05,
    compacts: 0.6, trackColor: [110, 124, 146], sprayColor: [240, 246, 255], spray: 'snow', sprayStrength: 0.6, noise: 0.5,
  },
  deep_snow: {
    id: 'deep_snow', label: 'Deep snow', mu: 0.32, rollRes: 0.16, snowDragCoef: 0.32,
    compacts: 0.85, trackColor: [86, 100, 124], sprayColor: [244, 248, 255], spray: 'snow', sprayStrength: 0.95, noise: 0.62,
  },
  ice: {
    id: 'ice', label: 'Ice', mu: 0.16, rollRes: 0.014, snowDragCoef: 0,
    compacts: 0.0, trackColor: [190, 205, 220], sprayColor: [220, 235, 250], spray: 'spray', sprayStrength: 0.15, noise: 0.22,
  },
  asphalt: {
    id: 'asphalt', label: 'Asphalt', mu: 0.92, rollRes: 0.015, snowDragCoef: 0,
    compacts: 0.0, trackColor: [60, 64, 70], sprayColor: [40, 42, 46], spray: 'dust', sprayStrength: 0.12, noise: 0.55,
  },
  gravel: {
    id: 'gravel', label: 'Gravel', mu: 0.6, rollRes: 0.04, snowDragCoef: 0,
    compacts: 0.0, trackColor: [96, 88, 78], sprayColor: [150, 128, 104], spray: 'dust', sprayStrength: 0.5, noise: 0.78,
  },
  snow_runoff: {
    id: 'snow_runoff', label: 'Snow runoff', mu: 0.34, rollRes: 0.09, snowDragCoef: 0.1,
    compacts: 0.7, trackColor: [120, 132, 150], sprayColor: [236, 242, 250], spray: 'slush', sprayStrength: 0.5, noise: 0.48,
  },
};

/** Grip multiplier applied to every tire by weather / surface state. */
export const WEATHER_GRIP: Record<string, number> = {
  clear: 1.0,
  overcast: 0.96,
  snowfall: 0.88,
  heavy_snow: 0.78,
  fog: 0.9,
  night: 0.92,
};

export const PHYSICS = {
  /** Grip multiplier on snow-covered road vs. a dry road. */
  tireB: 9.5,
  tireC: 1.55,
  tireE: 0.35,
  /** Reference vertical load for the load-sensitivity term (one corner at rest). */
  refLoadRatio: 0.25,
} as const;
