/**
 * All tunable vehicle-physics parameters live here so handling can be tuned
 * without touching the simulation code.
 */

export type SurfaceId =
  | 'dry_asphalt'
  | 'wet_asphalt'
  | 'packed_snow'
  | 'loose_snow'
  | 'deep_snow'
  | 'ice'
  | 'gravel';

export interface SurfaceProps {
  id: SurfaceId;
  name: string;
  /** Peak friction coefficient (multiplied by weather + car modifiers). */
  mu: number;
  /** Longitudinal rolling resistance coefficient. */
  rollRes: number;
  /** Pacejka-style magic-formula shape parameters, lateral. */
  latB: number;
  latC: number;
  latE: number;
  /** Pacejka-style magic-formula shape parameters, longitudinal. */
  longB: number;
  longC: number;
  longE: number;
  /** Visual / audio character. */
  trackColor: number;
  trackStrength: number;
  spray: number;
  dust: number;
  skidAudio: number;
  rumble: number;
}

export const SURFACES: Record<SurfaceId, SurfaceProps> = {
  dry_asphalt: {
    id: 'dry_asphalt', name: 'Dry Asphalt', mu: 1.06, rollRes: 0.014,
    latB: 9.5, latC: 1.48, latE: 0.55, longB: 14, longC: 1.55, longE: 0.4,
    trackColor: 0x0f1216, trackStrength: 0.44, spray: 0, dust: 0.12, skidAudio: 0.9, rumble: 0.15,
  },
  wet_asphalt: {
    id: 'wet_asphalt', name: 'Wet Asphalt', mu: 0.82, rollRes: 0.018,
    latB: 8.6, latC: 1.45, latE: 0.6, longB: 12, longC: 1.5, longE: 0.45,
    trackColor: 0x0b0e12, trackStrength: 0.34, spray: 0.35, dust: 0.02, skidAudio: 0.75, rumble: 0.15,
  },
  packed_snow: {
    id: 'packed_snow', name: 'Packed Snow', mu: 0.52, rollRes: 0.03,
    latB: 6.8, latC: 1.4, latE: 0.7, longB: 9.5, longC: 1.5, longE: 0.5,
    trackColor: 0x738dab, trackStrength: 0.8, spray: 0.65, dust: 0, skidAudio: 0.35, rumble: 0.3,
  },
  loose_snow: {
    id: 'loose_snow', name: 'Loose Snow', mu: 0.38, rollRes: 0.065,
    latB: 5.8, latC: 1.32, latE: 0.75, longB: 8, longC: 1.45, longE: 0.55,
    trackColor: 0x6984a3, trackStrength: 0.9, spray: 0.95, dust: 0, skidAudio: 0.2, rumble: 0.45,
  },
  deep_snow: {
    id: 'deep_snow', name: 'Deep Snow', mu: 0.34, rollRes: 0.16,
    latB: 5.2, latC: 1.3, latE: 0.8, longB: 7, longC: 1.4, longE: 0.6,
    trackColor: 0x6e89a8, trackStrength: 1.0, spray: 1.0, dust: 0, skidAudio: 0.1, rumble: 0.6,
  },
  ice: {
    id: 'ice', name: 'Ice', mu: 0.2, rollRes: 0.006,
    latB: 4.0, latC: 1.25, latE: 0.85, longB: 4.5, longC: 1.3, longE: 0.7,
    trackColor: 0x7d98b3, trackStrength: 0.6, spray: 0.15, dust: 0, skidAudio: 0.5, rumble: 0.08,
  },
  gravel: {
    id: 'gravel', name: 'Gravel', mu: 0.66, rollRes: 0.045,
    latB: 7.2, latC: 1.35, latE: 0.75, longB: 9, longC: 1.45, longE: 0.55,
    trackColor: 0x3b352f, trackStrength: 0.65, spray: 0.25, dust: 0.85, skidAudio: 0.6, rumble: 0.55,
  },
};

/** Weather multipliers applied on top of the surface friction. */
export const WEATHER_GRIP: Record<string, number> = {
  after_dark: 0.9,
  winter_day: 1.0,
  clear: 1.0,
  overcast: 0.97,
  snowfall: 0.9,
  heavy_snow: 0.82,
  fog: 0.93,
  night: 0.92,
  rain: 0.78,
  golden_hour: 1.0,
};

/** Global physics constants. Everything else is per-vehicle in vehicles.ts. */
export const PHYSICS = {
  fixedDt: 1 / 60,
  maxSubSteps: 5,
  gravity: -9.81,
  airDensity: 1.2,
  /** Height of the chassis origin (centre of mass) above the ground at rest. */
  comHeight: 0.62,
  /** Suspension geometry shared by all vehicles (metres). */
  mountY: 0.05,
  restLength: 0.43,
  minLength: 0.06,
  maxCompressionForce: 150000,
  bumpStopStart: 0.31,
  bumpStopK: 260000,
  wheelInertia: 1.9,
  /** Low-speed denominator floor for slip ratio / slip angle. */
  slipRatioSpeedFloor: 2.4,
  slipAngleSpeedFloor: 0.9,
  /** Steering input ramp speeds (keyboard) in units per second. */
  steerInputSpeed: 3.4,
  steerInputReturn: 5.5,
  /** Aerodynamic drag area Cd*A (m^2). */
  dragArea: 0.72,
  /** Extra drag in deep snow (quadratic coefficient). */
  deepSnowDrag: 0.55,
  /** Downward normal force assist for stability at speed. */
  antiRollFront: 8500,
  antiRollRear: 6200,
  maxWheelSpinRpm: 7400,
  /** Seconds for full gear change. */
  shiftTimeAuto: 0.2,
  shiftTimeManual: 0.26,
  /** Handbrake lateral grip reduction on locked rear tires. */
  handbrakeLatFactor: 0.62,
  /** Slight yaw damping at very low speed to simulate tire scrub. */
  lowSpeedYawDamping: 2.4,
  /** Collision speed change (m/s) that counts as a crash event. */
  crashThreshold: 2.2,
  resetBaseYawVelocity: 0.0,
};

export type Drivetrain = 'AWD' | 'RWD' | 'FWD';
