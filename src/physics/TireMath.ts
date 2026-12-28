// Shared tire-model helpers used by the vehicle physics and the unit tests.

/**
 * Simplified Magic Formula (Pacejka-style) curve: peaks at x ≈ 1 with value 1, then falls
 * gently. Used for both normalized slip ratio and slip angle inputs.
 */
export function magic(x: number, B: number, C: number, E: number): number {
  const bx = B * x;
  return Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}

/**
 * Tire load sensitivity: the friction coefficient falls slightly as vertical load rises,
 * so the heavily loaded outside tire in a corner gives proportionally less grip than the
 * lightly loaded inside tire. Returns a multiplier clamped to a realistic range.
 */
export function loadGripFactor(load: number, refLoad: number, k = 0.085): number {
  const ratio = Math.max(load, 0) / Math.max(refLoad, 1);
  return Math.min(1.16, Math.max(0.72, 1 - k * (ratio - 1)));
}

/** Exponential relaxation towards a target value with a time constant in seconds. */
export function relax(current: number, target: number, rate: number, dt: number): number {
  const k = 1 - Math.exp(-rate * dt);
  return current + (target - current) * k;
}
