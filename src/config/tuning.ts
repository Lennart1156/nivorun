/**
 * NIVORUN 7.0 race setups (tuning).
 *
 * Every setup field is resolved into real physics parameters by `resolveSetup()` and consumed by
 * `VehiclePhysics`. Nothing here is a display-only statistic: spring rates, damper rates, brake
 * torque split, steering rate and lock, differential torque transfer, tyre grip per surface and
 * the final drive ratio all change the Rapier simulation.
 *
 * The stock setup (every field at its default) reproduces the 6.1 physics exactly.
 */
import type { SurfaceId } from './physics';
import { VEHICLES, type VehicleSpec } from './vehicles';

export type SuspensionMode = 'soft' | 'stock' | 'stiff';
export type SteeringMode = 'relaxed' | 'stock' | 'quick';
export type DiffMode = 'open' | 'limited' | 'locked';
export type TyreCompound = 'winter' | 'allseason' | 'sport';
export type FinalDriveMode = 'short' | 'stock' | 'tall';

export interface CarSetup {
  /** Spring and damper rate multiplier choice. */
  suspension: SuspensionMode;
  /** Front brake balance nudge in percent: 50 = the car's stock split, lower = more rear, higher = more front. */
  brakeBalance: number;
  /** Steering rate and steering lock choice. */
  steering: SteeringMode;
  /** Differential torque transfer between the two wheels of an axle. */
  differential: DiffMode;
  /** Tyre compound: changes grip on every surface (never a hidden bonus; it is the player's choice). */
  tyres: TyreCompound;
  /** Final drive ratio choice: short = more acceleration, tall = higher top speed. */
  finalDrive: FinalDriveMode;
}

export interface SetupOption {
  id: string;
  name: string;
  detail: string;
}

export const SUSPENSION_OPTIONS: SetupOption[] = [
  { id: 'soft', name: 'Soft', detail: 'Spring & damper rate ×0.82 · more roll and weight transfer' },
  { id: 'stock', name: 'Stock', detail: 'Factory spring & damper rates' },
  { id: 'stiff', name: 'Stiff', detail: 'Spring & damper rate ×1.22 · less roll, sharper direction change' },
];

export const STEERING_OPTIONS: SetupOption[] = [
  { id: 'relaxed', name: 'Relaxed', detail: 'Steering rate ×0.84 · steering lock ×0.93' },
  { id: 'stock', name: 'Stock', detail: 'Factory steering rate and lock' },
  { id: 'quick', name: 'Quick', detail: 'Steering rate ×1.16 · steering lock ×1.05' },
];

export const DIFF_OPTIONS: SetupOption[] = [
  { id: 'open', name: 'Open', detail: 'No torque transfer between the wheels of an axle' },
  { id: 'limited', name: 'Limited slip', detail: 'Factory LSD torque transfer' },
  { id: 'locked', name: 'Locked', detail: 'Full torque transfer to the wheel with grip' },
];

export const TYRE_OPTIONS: SetupOption[] = [
  { id: 'winter', name: 'Winter', detail: 'Snow & ice +8 to +15 % grip · dry asphalt −4 %' },
  { id: 'allseason', name: 'All-season', detail: 'Factory compound · neutral grip on every surface' },
  { id: 'sport', name: 'Sport', detail: 'Dry asphalt +8 % · snow & ice −14 to −28 %' },
];

export const FINAL_DRIVE_OPTIONS: SetupOption[] = [
  { id: 'short', name: 'Short', detail: 'Final drive ratio ×1.08 · stronger acceleration, lower top speed' },
  { id: 'stock', name: 'Stock', detail: 'Factory final drive ratio' },
  { id: 'tall', name: 'Tall', detail: 'Final drive ratio ×0.92 · higher top speed, slower acceleration' },
];

export const BRAKE_BALANCE_STEPS = [35, 42.5, 50, 57.5, 65];

export const SUSPENSION_MUL: Record<SuspensionMode, number> = { soft: 0.82, stock: 1, stiff: 1.22 };
export const STEER_RATE_MUL: Record<SteeringMode, number> = { relaxed: 0.84, stock: 1, quick: 1.16 };
export const MAX_STEER_MUL: Record<SteeringMode, number> = { relaxed: 0.93, stock: 1, quick: 1.05 };
export const DIFF_TRANSFER: Record<DiffMode, number> = { open: 0, limited: 0.5, locked: 1.0 };
export const FINAL_DRIVE_MUL: Record<FinalDriveMode, number> = { short: 1.08, stock: 1, tall: 0.92 };

/** Tyre grip multiplier per surface. All-season is 1.0 everywhere (the factory baseline). */
export const TYRE_GRIP: Record<TyreCompound, Record<SurfaceId, number>> = {
  winter: {
    dry_asphalt: 0.96, wet_asphalt: 1.0, packed_snow: 1.08, loose_snow: 1.12, deep_snow: 1.12, ice: 1.15, gravel: 1.0,
  },
  allseason: {
    dry_asphalt: 1, wet_asphalt: 1, packed_snow: 1, loose_snow: 1, deep_snow: 1, ice: 1, gravel: 1,
  },
  sport: {
    dry_asphalt: 1.08, wet_asphalt: 1.05, packed_snow: 0.86, loose_snow: 0.82, deep_snow: 0.8, ice: 0.72, gravel: 0.98,
  },
};

export const defaultSetup = (): CarSetup => ({
  suspension: 'stock', brakeBalance: 50, steering: 'stock', differential: 'limited', tyres: 'allseason', finalDrive: 'stock',
});

export const isStockSetup = (s: CarSetup): boolean => {
  const d = defaultSetup();
  return s.suspension === d.suspension && s.brakeBalance === d.brakeBalance && s.steering === d.steering &&
    s.differential === d.differential && s.tyres === d.tyres && s.finalDrive === d.finalDrive;
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : fallback);

/** Validate any setup-shaped value; unknown fields fall back to the stock setup. */
export function sanitizeSetup(raw: unknown): CarSetup {
  const d = defaultSetup();
  if (!isRecord(raw)) return d;
  return {
    suspension: oneOf(raw.suspension, ['soft', 'stock', 'stiff'] as const, d.suspension),
    brakeBalance: typeof raw.brakeBalance === 'number' && Number.isFinite(raw.brakeBalance)
      ? Math.max(35, Math.min(65, raw.brakeBalance)) : d.brakeBalance,
    steering: oneOf(raw.steering, ['relaxed', 'stock', 'quick'] as const, d.steering),
    differential: oneOf(raw.differential, ['open', 'limited', 'locked'] as const, d.differential),
    tyres: oneOf(raw.tyres, ['winter', 'allseason', 'sport'] as const, d.tyres),
    finalDrive: oneOf(raw.finalDrive, ['short', 'stock', 'tall'] as const, d.finalDrive),
  };
}

export type CarSetups = Record<string, CarSetup>;

export const defaultSetups = (): CarSetups => {
  const out: CarSetups = {};
  for (const v of VEHICLES) out[v.id] = defaultSetup();
  return out;
};

/** Validate a stored setups map; only known vehicle ids are kept. */
export function sanitizeSetups(raw: unknown): CarSetups {
  const out = defaultSetups();
  if (!isRecord(raw)) return out;
  for (const v of VEHICLES) {
    if (raw[v.id] !== undefined) out[v.id] = sanitizeSetup(raw[v.id]);
  }
  return out;
}

export const SETUPS_KEY = 'nivorun.setups.v1';

export const loadSetups = (): CarSetups => {
  try {
    if (typeof localStorage === 'undefined') return defaultSetups();
    const raw = localStorage.getItem(SETUPS_KEY);
    return raw ? sanitizeSetups(JSON.parse(raw)) : defaultSetups();
  } catch {
    return defaultSetups();
  }
};

export const saveSetups = (setups: CarSetups): void => {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SETUPS_KEY, JSON.stringify(setups));
  } catch {
    // Storage unavailable: setups stay in memory for this session.
  }
};

/** Physics parameters resolved from a car setup and the car's factory spec. */
export interface ResolvedSetup {
  springMul: number;
  steerRateMul: number;
  maxSteerMul: number;
  /** Total brake torque of both axles (same as stock) and the front share. */
  brakeTotal: number;
  brakeFrontShare: number;
  /** Torque transfer factor for the driven axle limited-slip model (0 = open). */
  diffTransfer: number;
  finalDriveMul: number;
  tyreGrip: Record<SurfaceId, number>;
}

export const brakeShareFor = (spec: VehicleSpec, brakeBalance: number): number => {
  const total = Math.max(1, spec.brakeTorqueFront + spec.brakeTorqueRear);
  const stockShare = spec.brakeTorqueFront / total;
  const nudge = (Math.max(35, Math.min(65, brakeBalance)) - 50) * 0.012;
  return Math.max(0.15, Math.min(0.9, stockShare + nudge));
};

export function resolveSetup(spec: VehicleSpec, setup?: CarSetup): ResolvedSetup {
  const s = setup ? sanitizeSetup(setup) : defaultSetup();
  return {
    springMul: SUSPENSION_MUL[s.suspension],
    steerRateMul: STEER_RATE_MUL[s.steering],
    maxSteerMul: MAX_STEER_MUL[s.steering],
    brakeTotal: spec.brakeTorqueFront + spec.brakeTorqueRear,
    brakeFrontShare: brakeShareFor(spec, s.brakeBalance),
    diffTransfer: DIFF_TRANSFER[s.differential],
    finalDriveMul: FINAL_DRIVE_MUL[s.finalDrive],
    tyreGrip: TYRE_GRIP[s.tyres],
  };
}

/** Human-readable helper for the garage: effective final drive ratio and factory brake split. */
export function setupSummary(spec: VehicleSpec, setup: CarSetup): {
  finalDrive: number; frontBrakeShare: number; springMul: number; diffTransfer: number; tyreCompound: string;
} {
  const r = resolveSetup(spec, setup);
  return {
    finalDrive: spec.finalDrive * r.finalDriveMul,
    frontBrakeShare: r.brakeFrontShare,
    springMul: r.springMul,
    diffTransfer: r.diffTransfer,
    tyreCompound: setup.tyres,
  };
}
