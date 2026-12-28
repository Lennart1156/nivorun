// Vehicle catalogue for NIVORUN. All three cars are fictional designs.
// Each entry bundles the physical parameters used by the Rapier-backed simulation,
// the drivetrain layout and the visual description consumed by the procedural body kit.

import type { PaintFinish } from '../core/Settings';

export type DriveLayout = 'AWD' | 'RWD' | 'FWD';

export type PaintId =
  | 'fjord'
  | 'glacier'
  | 'ember'
  | 'aurora'
  | 'moss'
  | 'graphite'
  | 'ivory'
  | 'taxi'
  | 'sunburst'
  | 'pine'
  | 'cream'
  | 'midnight'
  | 'copper'
  | 'silver';

export type WheelStyle = 'five' | 'mesh' | 'aero' | 'dish' | 'steel';
export type WheelColor = 'silver' | 'gunmetal' | 'white' | 'gold' | 'black';

export interface PaintDef {
  id: PaintId;
  name: string;
  hex: string;
  /** Secondary flake / pearl tint used by the clearcoat flake layer. */
  flake?: string;
}

export interface WheelStyleDef {
  id: WheelStyle;
  name: string;
  description: string;
}

export interface WheelColorDef {
  id: WheelColor;
  name: string;
  hex: number;
  roughness: number;
}

export interface VehicleSpec {
  id: string;
  name: string;
  tagline: string;
  country: string;
  year: number;
  /** 'AWD' | 'RWD' | 'FWD' */
  layout: DriveLayout;
  /** Front torque share for AWD cars (0..1). */
  awdFrontShare?: number;
  mass: number;
  /** Centre of mass height above the ground at rest (m). */
  comHeight: number;
  wheelbase: number;
  trackWidth: number;
  frontWeight: number;
  engine: {
    /** Peak torque (Nm). */
    peakTorque: number;
    /** RPM at which peak torque is reached. */
    peakRpm: number;
    redline: number;
    idle: number;
    /** Electronic rev-limiter (RPM). */
    limiter: number;
    /** Final drive ratio. */
    finalDrive: number;
    /** Gear ratios (forward gears). */
    gears: number[];
    /** Turbo boost threshold (RPM) and peak boost pressure (bar). */
    turboRpm?: number;
    turboBar?: number;
    /** Torque curve control points: [rpm, torqueFraction][]. */
    torqueCurve: [number, number][];
  };
  /** Peak per-wheel braking torque (Nm). */
  brakeTorque: number;
  /** Fraction of braking torque sent to the front axle (0..1). */
  brakeBias: number;
  /** Manual handbrake torque on the rear wheels (Nm). */
  handbrakeTorque: number;
  suspension: {
    /** Spring rate (N/m) per wheel. */
    spring: number;
    /** Bump / rebound damper rate (Ns/m) per wheel. */
    damper: number;
    /** Anti-roll bar rate (N/m). */
    antiRoll: number;
    /** Maximum suspension travel up / down from rest (m). */
    travel: number;
    /** Rest compression at static load (m). */
    restCompression: number;
  };
  steering: {
    maxAngle: number;
    speedFalloff: number;
    rate: number;
  };
  aero: {
    drag: number;
    downforce: number;
  };
  /** Tire dimensions (m). */
  wheelRadius: number;
  wheelWidth: number;
  /** Tire model scaling factors (B, C, E are shared in PHYSICS). */
  tirePeakSlip: number;
  /** Rolling resistance multiplier on the tire. */
  rollingResistance: number;
  /** Anti-lock brake modulation (true = ABS on). */
  abs: boolean;
  /** Steering assist strength (0 = none, 1 = max) for keyboard / gamepad countersteer help. */
  steerAssist: number;
  description: string;
  /** Visual description consumed by the procedural body kit. */
  visual: VehicleVisual;
  /** Optional default paint (first entry of `paints` is used otherwise). */
  defaultPaint?: PaintId;
  /** Default wheel style (first entry of `wheelStyles` is used otherwise). */
  defaultWheelStyle?: WheelStyle;
  paints: PaintId[];
  wheelStyles: WheelStyle[];
  wheelColors: WheelColor[];
}

export interface VehicleVisual {
  /** Body style archetype. */
  form: 'hatch' | 'sedan' | 'coupe';
  length: number;
  width: number;
  height: number;
  wheelbase: number;
  /** Ground clearance under the sills (m). */
  clearance: number;
  /** Body colour zone shapes are driven by the body shell; these tune the kit. */
  spoiler: 'none' | 'lip' | 'wing' | 'roof';
  hoodVents: boolean;
  fogLights: boolean;
  roofRails: boolean;
  /** Number of doors (visual). */
  doors: 2 | 4;
  /** Front grille style. */
  grille: 'mesh' | 'slats' | 'bar';
  /** Extra body cladding for the rally look. */
  cladding: boolean;
  /** Extra spot lamps on the front bumper / bonnet. */
  lampPod: boolean;
}

export const VEHICLE_ORDER = ['vargen-r7', 'nordkapp-s', 'fjelldal-240'] as const;

export const VEHICLES: Record<string, VehicleSpec> = {
  'vargen-r7': {
    id: 'vargen-r7', name: 'Vargen R-7', tagline: 'Turbo AWD rally weapon', country: 'Sweden', year: 2019, layout: 'AWD', awdFrontShare: 0.42,
    mass: 1320, comHeight: 0.43, wheelbase: 2.62, trackWidth: 1.6, frontWeight: 0.57,
    engine: { peakTorque: 480, peakRpm: 4100, redline: 7200, idle: 950, limiter: 7450, finalDrive: 4.15, gears: [3.05, 1.95, 1.42, 1.1, 0.88, 0.72], turboRpm: 2400, turboBar: 1.35,
      torqueCurve: [[800, 0.38], [1500, 0.55], [2400, 0.72], [3400, 0.94], [4100, 1.0], [5200, 0.95], [6200, 0.83], [7200, 0.68]] },
    brakeTorque: 3100, brakeBias: 0.63, handbrakeTorque: 4200,
    suspension: { spring: 36500, damper: 4400, antiRoll: 17500, travel: 0.2, restCompression: 0.1 },
    steering: { maxAngle: 0.55, speedFalloff: 0.045, rate: 4.6 }, aero: { drag: 0.5, downforce: 0.52 },
    wheelRadius: 0.335, wheelWidth: 0.235, tirePeakSlip: 0.115, rollingResistance: 0.014, abs: true, steerAssist: 0.18,
    description: 'Turbocharged AWD hatch built for snow stages. Neutral on entry, drives out of corners with boost.',
    visual: { form: 'hatch', length: 4.22, width: 1.74, height: 1.4, wheelbase: 2.62, clearance: 0.19, spoiler: 'wing', hoodVents: true, fogLights: true, roofRails: false, doors: 4, grille: 'mesh', cladding: true, lampPod: true },
    defaultPaint: 'fjord', defaultWheelStyle: 'five', paints: ['fjord', 'glacier', 'ember', 'aurora', 'moss', 'graphite', 'ivory'], wheelStyles: ['five', 'mesh', 'aero'], wheelColors: ['silver', 'gunmetal', 'white', 'gold', 'black'],
  },
  'nordkapp-s': {
    id: 'nordkapp-s', name: 'Nordkapp S', tagline: 'RWD sports coupe', country: 'Norway', year: 1996, layout: 'RWD',
    mass: 1280, comHeight: 0.42, wheelbase: 2.76, trackWidth: 1.62, frontWeight: 0.5,
    engine: { peakTorque: 385, peakRpm: 5600, redline: 7400, idle: 900, limiter: 7650, finalDrive: 3.9, gears: [3.15, 2.05, 1.45, 1.1, 0.86],
      torqueCurve: [[900, 0.42], [1800, 0.62], [3000, 0.8], [4200, 0.94], [5600, 1.0], [6600, 0.9], [7400, 0.74]] },
    brakeTorque: 3200, brakeBias: 0.66, handbrakeTorque: 4500,
    suspension: { spring: 34000, damper: 3850, antiRoll: 15500, travel: 0.19, restCompression: 0.1 },
    steering: { maxAngle: 0.55, speedFalloff: 0.042, rate: 4.4 }, aero: { drag: 0.47, downforce: 0.34 },
    wheelRadius: 0.33, wheelWidth: 0.245, tirePeakSlip: 0.125, rollingResistance: 0.013, abs: true, steerAssist: 0.14,
    description: 'Balanced rear-drive coupe. Progressive breakaway, easy to hold a slide with the throttle.',
    visual: { form: 'coupe', length: 4.3, width: 1.74, height: 1.26, wheelbase: 2.76, clearance: 0.15, spoiler: 'lip', hoodVents: false, fogLights: false, roofRails: false, doors: 2, grille: 'slats', cladding: false, lampPod: false },
    defaultWheelStyle: 'mesh', paints: ['ember', 'glacier', 'fjord', 'moss', 'graphite', 'ivory'], wheelStyles: ['mesh', 'five', 'aero'], wheelColors: ['silver', 'gunmetal', 'black', 'gold'],
  },
  'fjelldal-240': {
    id: 'fjelldal-240', name: 'Fjelldal 240', tagline: 'Front-drive classic rally', country: 'Norway', year: 1984, layout: 'FWD',
    mass: 1090, comHeight: 0.45, wheelbase: 2.4, trackWidth: 1.5, frontWeight: 0.61,
    engine: { peakTorque: 228, peakRpm: 4700, redline: 6800, idle: 850, limiter: 7050, finalDrive: 4.3, gears: [3.25, 1.95, 1.38, 1.02, 0.8],
      torqueCurve: [[800, 0.48], [1600, 0.68], [2800, 0.85], [3800, 0.96], [4700, 1.0], [5800, 0.88], [6800, 0.7]] },
    brakeTorque: 2500, brakeBias: 0.6, handbrakeTorque: 3600,
    suspension: { spring: 29000, damper: 3200, antiRoll: 12500, travel: 0.21, restCompression: 0.1 },
    steering: { maxAngle: 0.58, speedFalloff: 0.046, rate: 4.9 }, aero: { drag: 0.56, downforce: 0.2 },
    wheelRadius: 0.31, wheelWidth: 0.195, tirePeakSlip: 0.135, rollingResistance: 0.015, abs: false, steerAssist: 0.2,
    description: 'Light, rev-happy front-drive saloon. Lifts a rear wheel under hard trail braking.',
    visual: { form: 'sedan', length: 4.26, width: 1.64, height: 1.36, wheelbase: 2.4, clearance: 0.2, spoiler: 'lip', hoodVents: false, fogLights: true, roofRails: true, doors: 4, grille: 'bar', cladding: true, lampPod: false },
    defaultWheelStyle: 'steel', paints: ['cream', 'taxi', 'sunburst', 'pine', 'fjord', 'graphite'], wheelStyles: ['steel', 'dish', 'five'], wheelColors: ['silver', 'gunmetal', 'white', 'black'],
  },
};

/** Shared paint palette (original colour names). */
export const PAINTS: Record<PaintId, PaintDef> = {
  fjord: { id: 'fjord', name: 'Fjord Blue', hex: '#1b44a8', flake: '#4c7ce0' },
  glacier: { id: 'glacier', name: 'Glacier White', hex: '#e8edf2', flake: '#ffffff' },
  ember: { id: 'ember', name: 'Ember Red', hex: '#a8141c', flake: '#e04a3a' },
  aurora: { id: 'aurora', name: 'Aurora Green', hex: '#14805a', flake: '#56d9a6' },
  moss: { id: 'moss', name: 'Moss Olive', hex: '#4d5c28', flake: '#9ab05a' },
  graphite: { id: 'graphite', name: 'Graphite', hex: '#23272e', flake: '#5d6470' },
  ivory: { id: 'ivory', name: 'Ivory', hex: '#ddd6c4', flake: '#fff6e2' },
  taxi: { id: 'taxi', name: 'Taxi Amber', hex: '#d7861a', flake: '#ffc15c' },
  sunburst: { id: 'sunburst', name: 'Sunburst Yellow', hex: '#d8a11c', flake: '#ffe272' },
  pine: { id: 'pine', name: 'Pine Green', hex: '#1d4b32', flake: '#4f9d72' },
  cream: { id: 'cream', name: 'Cream', hex: '#e4dcc8', flake: '#fff8e6' },
  midnight: { id: 'midnight', name: 'Midnight', hex: '#10141c', flake: '#38445c' },
  copper: { id: 'copper', name: 'Copper', hex: '#9a4a22', flake: '#e08a55' },
  silver: { id: 'silver', name: 'Silver', hex: '#b5bcc3', flake: '#f0f4f8' },
};

/** Paint finish presets (clearcoat strength and roughness). */
export const FINISHES: Record<PaintFinish, { roughness: number; clearcoat: number; clearcoatRoughness: number; metalness?: number }> = {
  gloss: { roughness: 0.16, clearcoat: 1.0, clearcoatRoughness: 0.05 },
  metallic: { roughness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.14, metalness: 0.62 },
  satin: { roughness: 0.48, clearcoat: 0.45, clearcoatRoughness: 0.3 },
  matte: { roughness: 0.78, clearcoat: 0.06, clearcoatRoughness: 0.6 },
};

export const WHEEL_STYLES: Record<WheelStyle, WheelStyleDef> = {
  five: { id: 'five', name: '5-Spoke', description: 'Five chunky motorsport spokes with a deep lip.' },
  mesh: { id: 'mesh', name: 'Mesh', description: 'Dense multi-spoke mesh wheel.' },
  aero: { id: 'aero', name: 'Aero', description: 'Smooth turbine-style aero disc wheel.' },
  dish: { id: 'dish', name: 'Dish', description: 'Classic deep-dish steel wheel.' },
  steel: { id: 'steel', name: 'Steel', description: 'Pressed steel wheel with a centre cap.' },
};

export const WHEEL_COLORS: Record<WheelColor, WheelColorDef> = {
  silver: { id: 'silver', name: 'Silver', hex: 0xc2c8cf, roughness: 0.24 },
  gunmetal: { id: 'gunmetal', name: 'Gunmetal', hex: 0x4a4f57, roughness: 0.3 },
  white: { id: 'white', name: 'White', hex: 0xeceff2, roughness: 0.3 },
  gold: { id: 'gold', name: 'Gold', hex: 0xb58a3c, roughness: 0.26 },
  black: { id: 'black', name: 'Black', hex: 0x14161a, roughness: 0.36 },
};
