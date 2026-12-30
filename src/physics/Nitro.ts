/**
 * NIVORUN 4.0 — Nitro (boost) state machine.
 * Pure logic with no THREE / DOM dependency: the physics step drains and recharges the tank,
 * while the HUD, audio, camera and 3D exhaust effects read the resulting `level` (0..1).
 */
export const NITRO = {
  /** Tank capacity in fuel units. */
  capacity: 100,
  /** Fuel burned per second at full boost (a full tank lasts ~3.3 s). */
  drainPerSec: 30,
  /** Fuel restored per second once the recharge delay has passed. */
  rechargePerSec: 10,
  /** Seconds without boost before the tank starts refilling. */
  rechargeDelay: 1.2,
  /** Fuel needed to (re)engage: an empty tank must refill to this level first. */
  minEngage: 15,
  /** Extra crank torque at full boost, as a fraction of the engine torque (+50 %). */
  torqueBonus: 0.5,
  /** Seconds for the boost to ramp in / out. */
  rampUp: 0.16,
  rampDown: 0.3,
} as const;

export class NitroSystem {
  fuel: number = NITRO.capacity;
  active = false;
  /** Smoothed 0..1 boost strength used by physics, camera, audio and FX. */
  level = 0;
  private idle = 0;

  get ratio(): number {
    return this.fuel / NITRO.capacity;
  }

  /** True when a new burn can start (or the current one is still running). */
  get ready(): boolean {
    return this.active ? this.fuel > 0 : this.fuel >= NITRO.minEngage;
  }

  reset(): void {
    this.fuel = NITRO.capacity;
    this.active = false;
    this.level = 0;
    this.idle = 0;
  }

  /**
   * Advance the nitro state.
   * @param dt seconds
   * @param want true while the player holds the nitro control
   * @param allowed false in reverse, while shifting or with the throttle closed
   */
  step(dt: number, want: boolean, allowed = true): void {
    if (!(dt > 0)) return;
    const engage = want && allowed && this.fuel > 0 && (this.active || this.fuel >= NITRO.minEngage);
    this.active = engage;
    if (engage) {
      this.fuel = Math.max(0, this.fuel - NITRO.drainPerSec * dt);
      this.idle = 0;
      if (this.fuel <= 0) this.active = false;
    } else {
      this.idle += dt;
      if (this.idle >= NITRO.rechargeDelay) {
        this.fuel = Math.min(NITRO.capacity, this.fuel + NITRO.rechargePerSec * dt);
      }
    }
    const target = this.active ? 1 : 0;
    const rate = target > this.level ? dt / NITRO.rampUp : dt / NITRO.rampDown;
    this.level += (target - this.level) * Math.min(1, Math.max(0, rate));
    if (Math.abs(target - this.level) < 0.002) this.level = target;
  }
}
