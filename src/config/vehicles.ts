import type { Drivetrain } from './physics';

export interface PaintColor {
  id: string;
  name: string;
  hex: number;
}

export type PaintFinish = 'metallic' | 'gloss' | 'pearl' | 'matte';

export interface WheelStyle {
  id: 'aero' | 'mesh' | 'five' | 'dish' | 'steel';
  name: string;
}

export interface VehicleSpec {
  id: string;
  brand: string;
  name: string;
  year: string;
  tagline: string;
  description: string;
  country: string;
  /** Career driver level needed to drive this car (NIVORUN 7.0). Omit for stock cars. */
  unlockLevel?: number;
  drivetrain: Drivetrain;
  /** Set by the model builder: 'rally_sedan' | 'coupe' | 'hatch'. */
  bodyStyle: 'rally_sedan' | 'coupe' | 'hatch';
  mass: number;
  /** Fraction of static weight on the front axle. */
  frontWeightBias: number;
  wheelbase: number;
  trackWidth: number;
  wheelRadius: number;
  tireWidth: number;
  /** Visual wheel radius differs slightly from physics radius only by tyre profile. */
  rimRadius: number;
  gearRatios: number[];
  reverseRatio: number;
  finalDrive: number;
  drivetrainEfficiency: number;
  /** Front/rear torque split for AWD (fraction to front axle). */
  awdFrontSplit: number;
  brakeTorqueFront: number;
  brakeTorqueRear: number;
  handbrakeTorque: number;
  maxSteerAngle: number;
  steerRate: number;
  /** Multiplier on surface grip. */
  gripScale: number;
  /** Suspension stiffness multipliers relative to a critically supported spring. */
  suspensionFront: number;
  suspensionRear: number;
  dampingFront: number;
  dampingRear: number;
  arbFront: number;
  arbRear: number;
  /** Aerodynamic downforce coefficient (N per m/s^2 at speed). */
  downforce: number;
  /** Engine sound character. */
  engine: {
    cylinders: number;
    idleRpm: number;
    redlineRpm: number;
    maxRpm: number;
    /** [rpm, Nm] naturally-aspirated base curve. */
    torqueCurve: [number, number][];
    turbo: boolean;
    boostGain: number;
    spoolRpm: number;
    boostLag: number;
    tone: number;
    exhaustPop: boolean;
  };
  paints: PaintColor[];
  finishes: PaintFinish[];
  wheelStyles: WheelStyle[];
  wheelColors: { id: string; name: string; hex: number; metalness: number; roughness: number }[];
  stats: { power: number; grip: number; drift: number; stability: number };
  /** Visual dimensions used by the procedural model builder. */
  model: {
    length: number;
    width: number;
    height: number;
    /** Wheelbase in model coordinates (front axle at -wheelbase/2). */
    wheelbase: number;
  };
}

export const VEHICLES: VehicleSpec[] = [
  {
    id: 'vargen-r7',
    brand: 'VARGEN',
    name: 'R-7',
    year: '2026',
    tagline: 'Nordic Rally Works',
    description:
      'A purpose-built AWD rally saloon. Turbocharged five-cylinder, closely stacked six-speed and a chassis that bites into snow. The flagship of the NIVORUN garage.',
    country: 'Kaldvik, Nordland',
    drivetrain: 'AWD',
    bodyStyle: 'rally_sedan',
    mass: 1385,
    frontWeightBias: 0.58,
    wheelbase: 2.64,
    trackWidth: 1.60,
    wheelRadius: 0.34,
    tireWidth: 0.245,
    rimRadius: 0.225,
    gearRatios: [3.36, 2.18, 1.6, 1.23, 0.98, 0.8],
    reverseRatio: 3.2,
    finalDrive: 4.11,
    drivetrainEfficiency: 0.88,
    awdFrontSplit: 0.42,
    brakeTorqueFront: 2500,
    brakeTorqueRear: 1650,
    handbrakeTorque: 4200,
    maxSteerAngle: 0.56,
    steerRate: 3.5,
    gripScale: 1.0,
    suspensionFront: 1.02,
    suspensionRear: 1.0,
    dampingFront: 0.44,
    dampingRear: 0.4,
    arbFront: 8500,
    arbRear: 6800,
    downforce: 0.95,
    engine: {
      cylinders: 5, idleRpm: 950, redlineRpm: 7000, maxRpm: 7600,
      torqueCurve: [
        [800, 205], [1500, 270], [2500, 345], [3500, 378], [4500, 385],
        [5500, 372], [6300, 338], [6900, 280], [7300, 180], [7600, 70],
      ],
      turbo: true, boostGain: 0.22, spoolRpm: 2600, boostLag: 2.6, tone: 1.0, exhaustPop: true,
    },
    paints: [
      { id: 'fjord', name: 'Fjord Blue', hex: 0x1e4f8f },
      { id: 'glacier', name: 'Glacier White', hex: 0xe6ecf0 },
      { id: 'ember', name: 'Ember Orange', hex: 0xd6491b },
      { id: 'pine', name: 'Black Pine', hex: 0x1f4438 },
      { id: 'graphite', name: 'Storm Graphite', hex: 0x2b3037 },
      { id: 'gold', name: 'Midnight Gold', hex: 0xa77a2c },
    ],
    finishes: ['metallic', 'gloss', 'pearl', 'matte'],
    wheelStyles: [
      { id: 'five', name: 'Five Spoke' },
      { id: 'mesh', name: 'Rally Mesh' },
      { id: 'aero', name: 'Turbofan Aero' },
    ],
    wheelColors: [
      { id: 'satin', name: 'Satin Anthracite', hex: 0x4a4f57, metalness: 0.85, roughness: 0.36 },
      { id: 'white', name: 'Rally White', hex: 0xe9ecef, metalness: 0.4, roughness: 0.32 },
      { id: 'bronze', name: 'Nordic Bronze', hex: 0x9a6a2f, metalness: 0.9, roughness: 0.3 },
      { id: 'silver', name: 'Machined Silver', hex: 0xb9bec5, metalness: 0.95, roughness: 0.22 },
    ],
    stats: { power: 0.93, grip: 0.9, drift: 0.84, stability: 0.9 },
    model: { length: 4.56, width: 1.86, height: 1.42, wheelbase: 2.66 },
  },
  {
    id: 'fjelldal-240',
    brand: 'FJELLDAL',
    name: '240 RS',
    year: '1984',
    tagline: 'Scandinavian Six',
    description:
      'A rear-driven cult coupe with a naturally aspirated inline-six. Light, talkative and endlessly willing to rotate. Lift, steer, hold the throttle and let the rear axle write the line.',
    country: 'Fjelldal, Nordland',
    drivetrain: 'RWD',
    bodyStyle: 'coupe',
    mass: 1235,
    frontWeightBias: 0.53,
    wheelbase: 2.52,
    trackWidth: 1.52,
    wheelRadius: 0.33,
    tireWidth: 0.235,
    rimRadius: 0.215,
    gearRatios: [3.32, 2.1, 1.48, 1.12, 0.88],
    reverseRatio: 3.1,
    finalDrive: 3.92,
    drivetrainEfficiency: 0.89,
    awdFrontSplit: 0,
    brakeTorqueFront: 2200,
    brakeTorqueRear: 1500,
    handbrakeTorque: 3900,
    maxSteerAngle: 0.62,
    steerRate: 3.7,
    gripScale: 0.97,
    suspensionFront: 0.9,
    suspensionRear: 0.86,
    dampingFront: 0.38,
    dampingRear: 0.36,
    arbFront: 6800,
    arbRear: 5200,
    downforce: 0.3,
    engine: {
      cylinders: 6, idleRpm: 850, redlineRpm: 7200, maxRpm: 7800,
      torqueCurve: [
        [700, 165], [2000, 240], [3200, 300], [4200, 332], [5200, 340],
        [6000, 324], [6800, 275], [7400, 190], [7800, 95],
      ],
      turbo: false, boostGain: 0, spoolRpm: 0, boostLag: 0, tone: 0.78, exhaustPop: true,
    },
    paints: [
      { id: 'racing-red', name: 'Racing Red', hex: 0xb01f2a },
      { id: 'cream', name: 'Fjord Cream', hex: 0xe4dcc8 },
      { id: 'midnight', name: 'Midnight Blue', hex: 0x15233e },
      { id: 'olive', name: 'Forest Olive', hex: 0x536343 },
      { id: 'silver', name: 'Polar Silver', hex: 0xb6bcc2 },
      { id: 'black', name: 'Onyx Black', hex: 0x17191c },
    ],
    finishes: ['gloss', 'metallic', 'pearl', 'matte'],
    wheelStyles: [
      { id: 'dish', name: 'Deep Dish' },
      { id: 'steel', name: 'Classic Steel' },
      { id: 'mesh', name: 'Rally Mesh' },
    ],
    wheelColors: [
      { id: 'silver', name: 'Machined Silver', hex: 0xbfc4ca, metalness: 0.95, roughness: 0.24 },
      { id: 'gunmetal', name: 'Gunmetal', hex: 0x3c4047, metalness: 0.85, roughness: 0.34 },
      { id: 'gold', name: 'Rally Gold', hex: 0xb48a3c, metalness: 0.92, roughness: 0.28 },
      { id: 'white', name: 'Rally White', hex: 0xe8ebee, metalness: 0.35, roughness: 0.35 },
    ],
    stats: { power: 0.78, grip: 0.78, drift: 0.95, stability: 0.74 },
    model: { length: 4.34, width: 1.76, height: 1.33, wheelbase: 2.54 },
  },
  {
    id: 'nordkapp-s',
    brand: 'NORDKAPP',
    name: 'S',
    year: '2025',
    tagline: 'Front-Driven Fury',
    description:
      'A compact turbocharged hot hatch with a mechanical front differential. Scrubs wide, pulls hard out of hairpins and rewards a patient right foot on packed snow.',
    country: 'Nordkapp, Finnmark',
    drivetrain: 'FWD',
    bodyStyle: 'hatch',
    mass: 1310,
    frontWeightBias: 0.62,
    wheelbase: 2.56,
    trackWidth: 1.58,
    wheelRadius: 0.335,
    tireWidth: 0.24,
    rimRadius: 0.225,
    gearRatios: [3.4, 2.24, 1.6, 1.22, 0.98, 0.8],
    reverseRatio: 3.3,
    finalDrive: 3.95,
    drivetrainEfficiency: 0.88,
    awdFrontSplit: 1,
    brakeTorqueFront: 2550,
    brakeTorqueRear: 1400,
    handbrakeTorque: 4100,
    maxSteerAngle: 0.58,
    steerRate: 3.6,
    gripScale: 1.0,
    suspensionFront: 1.1,
    suspensionRear: 0.96,
    dampingFront: 0.46,
    dampingRear: 0.42,
    arbFront: 7200,
    arbRear: 9000,
    downforce: 0.55,
    engine: {
      cylinders: 4, idleRpm: 900, redlineRpm: 6800, maxRpm: 7200,
      torqueCurve: [
        [800, 140], [1800, 225], [2800, 320], [3600, 348], [4500, 342],
        [5500, 320], [6300, 280], [6800, 220], [7200, 115],
      ],
      turbo: true, boostGain: 0.22, spoolRpm: 2300, boostLag: 2.2, tone: 1.18, exhaustPop: true,
    },
    paints: [
      { id: 'polar', name: 'Polar White', hex: 0xedf0f2 },
      { id: 'signal', name: 'Signal Yellow', hex: 0xe3ad1c },
      { id: 'cobalt', name: 'Cobalt Blue', hex: 0x1b4b9c },
      { id: 'crystal', name: 'Crystal Red', hex: 0x9f1d2b },
      { id: 'moss', name: 'Moss Green', hex: 0x46573e },
      { id: 'storm', name: 'Storm Grey', hex: 0x555d66 },
    ],
    finishes: ['gloss', 'metallic', 'pearl', 'matte'],
    wheelStyles: [
      { id: 'mesh', name: 'Rally Mesh' },
      { id: 'five', name: 'Five Spoke' },
      { id: 'aero', name: 'Turbofan Aero' },
    ],
    wheelColors: [
      { id: 'black', name: 'Gloss Black', hex: 0x17191c, metalness: 0.7, roughness: 0.25 },
      { id: 'silver', name: 'Machined Silver', hex: 0xc0c5cb, metalness: 0.95, roughness: 0.22 },
      { id: 'white', name: 'Rally White', hex: 0xe9ecef, metalness: 0.4, roughness: 0.32 },
      { id: 'bronze', name: 'Nordic Bronze', hex: 0x9a6a2f, metalness: 0.9, roughness: 0.3 },
    ],
    stats: { power: 0.87, grip: 0.86, drift: 0.72, stability: 0.82 },
    model: { length: 4.06, width: 1.8, height: 1.45, wheelbase: 2.58 },
  },
  {
    id: 'nordlys-gt6',
    brand: 'NORDLYS',
    name: 'GT-6',
    year: '2027',
    tagline: 'Twin-Turbo Grand Tourer',
    description:
      'The 2027 flagship. A twin-turbo straight-six sends power to all four wheels through a torque-sensing centre split. Fast, stable and heavy: unlock it at driver level 5.',
    country: 'Tromsø, Norway',
    unlockLevel: 5,
    drivetrain: 'AWD',
    bodyStyle: 'rally_sedan',
    mass: 1440,
    frontWeightBias: 0.54,
    wheelbase: 2.78,
    trackWidth: 1.64,
    wheelRadius: 0.35,
    tireWidth: 0.255,
    rimRadius: 0.235,
    gearRatios: [3.2, 2.1, 1.55, 1.2, 0.97, 0.8, 0.67],
    reverseRatio: 3.1,
    finalDrive: 3.9,
    drivetrainEfficiency: 0.9,
    awdFrontSplit: 0.36,
    brakeTorqueFront: 2650,
    brakeTorqueRear: 1650,
    handbrakeTorque: 4200,
    maxSteerAngle: 0.54,
    steerRate: 3.4,
    gripScale: 1.06,
    suspensionFront: 0.98,
    suspensionRear: 1.02,
    dampingFront: 0.44,
    dampingRear: 0.42,
    arbFront: 9000,
    arbRear: 7200,
    downforce: 1.15,
    engine: {
      cylinders: 6, idleRpm: 900, redlineRpm: 7200, maxRpm: 7800,
      torqueCurve: [
        [800, 230], [1800, 360], [2600, 440], [3400, 520], [4200, 540],
        [5000, 520], [5800, 480], [6600, 420], [7200, 340], [7800, 180],
      ],
      turbo: true, boostGain: 0.2, spoolRpm: 2500, boostLag: 2.0, tone: 0.86, exhaustPop: true,
    },
    paints: [
      { id: 'aurora', name: 'Aurora Green', hex: 0x1d6b57 },
      { id: 'glacier', name: 'Glacier White', hex: 0xe9eef0 },
      { id: 'obsidian', name: 'Obsidian', hex: 0x14171b },
      { id: 'copper', name: 'Copper Bronze', hex: 0x9b5f33 },
      { id: 'sapphire', name: 'Sapphire Blue', hex: 0x1a3f7a },
      { id: 'silver', name: 'Liquid Silver', hex: 0xb9c0c6 },
    ],
    finishes: ['gloss', 'metallic', 'pearl', 'matte'],
    wheelStyles: [
      { id: 'five', name: 'Five Spoke' },
      { id: 'aero', name: 'Turbofan Aero' },
      { id: 'mesh', name: 'Rally Mesh' },
    ],
    wheelColors: [
      { id: 'gunmetal', name: 'Gunmetal', hex: 0x3c4047, metalness: 0.85, roughness: 0.34 },
      { id: 'silver', name: 'Machined Silver', hex: 0xbfc4ca, metalness: 0.95, roughness: 0.24 },
      { id: 'black', name: 'Gloss Black', hex: 0x17191c, metalness: 0.7, roughness: 0.25 },
      { id: 'gold', name: 'Rally Gold', hex: 0xb48a3c, metalness: 0.92, roughness: 0.28 },
    ],
    stats: { power: 0.93, grip: 0.9, drift: 0.68, stability: 0.9 },
    model: { length: 4.72, width: 1.92, height: 1.38, wheelbase: 2.78 },
  },
];

export const getVehicle = (id: string): VehicleSpec => VEHICLES.find((v) => v.id === id) ?? VEHICLES[0];

/** Peak crank power in hp, accounting for turbo boost. */
export const vehiclePowerHp = (s: VehicleSpec): number => {
  let best = 0;
  for (const [rpm, torque] of s.engine.torqueCurve) {
    const t = torque * (1 + (s.engine.turbo ? s.engine.boostGain : 0));
    const hp = (t * rpm) / 7127; // Nm * rpm / 9549 = kW; kW * 1.341 = hp
    if (hp > best) best = hp;
  }
  return Math.round(best);
};

export const vehiclePeakTorque = (s: VehicleSpec): number => {
  const peak = Math.max(...s.engine.torqueCurve.map((p) => p[1]));
  return Math.round(peak * (1 + (s.engine.turbo ? s.engine.boostGain : 0)));
};
