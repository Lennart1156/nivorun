/**
 * Pure tire / wheel helper functions shared by the vehicle simulation and its tests.
 */

/** Pacejka-style magic formula, normalised so the peak is close to 1. */
export const magic = (x: number, B: number, C: number, E: number): number =>
  Math.sin(C * Math.atan(B * x - E * (B * x - Math.atan(B * x))));

/** Tire load sensitivity: the grip coefficient falls slightly as the vertical load rises. */
export const loadGripFactor = (load: number, refLoad: number, k = 0.085): number => {
  const ratio = load / Math.max(refLoad, 1);
  return Math.max(0.72, Math.min(1.16, 1 - k * (ratio - 1)));
};

/** First-order relaxation toward a target value (used for slip-angle lag). */
export const relax = (current: number, target: number, rate: number, dt: number): number =>
  current + (target - current) * Math.min(1, Math.max(0, dt * rate));
