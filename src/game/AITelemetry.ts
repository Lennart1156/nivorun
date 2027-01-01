/**
 * NIVORUN 6.1 AI performance telemetry.
 *
 * Accumulates per-driver driving statistics from the real physics step (no analytic estimates):
 * actual versus planned speed, throttle/brake usage, braking while not overspeed, corner entry and
 * exit speeds, lateral deviation, off-road time, stuck / reverse time, nitro usage, collisions and
 * recoveries. Automated benchmarks read these numbers through `GameSession.getAITelemetry()`.
 */
export interface AITelemetrySample {
  /** Signed forward speed (m/s). */
  speed: number;
  /** Planned target speed for this step (m/s). */
  targetSpeed: number;
  throttle: number;
  brake: number;
  /** Lateral offset from the road centre line (m, positive = right). */
  lateral: number;
  /** True when the car is beyond the carriageway edge. */
  offRoad: boolean;
  /** True when the controller is asking for recovery this step. */
  recovering: boolean;
  /** True when the driver is applying nitro this step. */
  nitro: boolean;
  /** Signed road curvature at the car (1/m). */
  curvature: number;
}

export interface AITelemetry {
  id: string;
  name: string;
  personality: string;
  vehicleId: string;
  difficulty: string;
  /** Running time sampled (s). */
  time: number;
  avgSpeed: number;
  maxSpeed: number;
  avgTargetSpeed: number;
  avgSpeedError: number;
  /** Time fractions 0..1 of running time. */
  throttleShare: number;
  brakeShare: number;
  hardBrakeShare: number;
  /** Time braking while at or below the planned speed (unnecessary braking). */
  unnecessaryBrakeTime: number;
  cornerEntrySpeed: number;
  cornerExitSpeed: number;
  cornerCount: number;
  lateralDeviationAvg: number;
  lateralDeviationMax: number;
  offRoadTime: number;
  collisions: number;
  recoveries: number;
  /** Time slower than 1 m/s (s) with the race running. */
  stuckTime: number;
  /** Time rolling backwards faster than 0.5 m/s (s). */
  reverseTime: number;
  nitroTime: number;
  nitroActivations: number;
  mistakes: number;
  /** Metres of real road progress (current station - start station). */
  progressM: number;
  finishTime: number | null;
}

export class AITelemetryRecorder {
  readonly id: string;
  private time = 0;
  private speedSum = 0;
  private maxSpeed = 0;
  private targetSum = 0;
  private errorSum = 0;
  private throttleTime = 0;
  private brakeTime = 0;
  private hardBrakeTime = 0;
  private unnecessaryBrake = 0;
  private lateralSum = 0;
  private lateralMax = 0;
  private offRoadTime = 0;
  private stuckTime = 0;
  private reverseTime = 0;
  private nitroTime = 0;
  private nitroActivations = 0;
  private nitroWasOn = false;
  private collisions = 0;
  private inCorner = false;
  private cornerEntrySum = 0;
  private cornerExitSum = 0;
  private cornerCount = 0;
  private samples = 0;

  constructor(id: string) {
    this.id = id;
  }

  reset(): void {
    this.time = 0; this.speedSum = 0; this.maxSpeed = 0; this.targetSum = 0; this.errorSum = 0;
    this.throttleTime = 0; this.brakeTime = 0; this.hardBrakeTime = 0; this.unnecessaryBrake = 0;
    this.lateralSum = 0; this.lateralMax = 0; this.offRoadTime = 0; this.stuckTime = 0; this.reverseTime = 0;
    this.nitroTime = 0; this.nitroActivations = 0; this.nitroWasOn = false; this.collisions = 0;
    this.inCorner = false; this.cornerEntrySum = 0; this.cornerExitSum = 0; this.cornerCount = 0; this.samples = 0;
  }

  /** One physics step of running time. */
  sample(dt: number, a: AITelemetrySample): void {
    if (!(dt > 0)) return;
    const speed = Math.max(0, a.speed);
    this.time += dt;
    this.samples += 1;
    this.speedSum += speed * dt;
    if (speed > this.maxSpeed) this.maxSpeed = speed;
    const target = Math.max(0, a.targetSpeed);
    this.targetSum += target * dt;
    this.errorSum += Math.abs(speed - target) * dt;
    if (a.throttle > 0.1 && !a.recovering) this.throttleTime += dt;
    if (a.brake > 0.05) {
      this.brakeTime += dt;
      if (a.brake > 0.5) this.hardBrakeTime += dt;
      // Braking although the car is already slower than the plan: wasted momentum. (Braking
      // after the plan drops is necessary, so only a small release band is ignored.)
      if (speed <= target + 0.1) this.unnecessaryBrake += dt;
    }
    const absLat = Math.abs(a.lateral);
    this.lateralSum += absLat * dt;
    if (absLat > this.lateralMax) this.lateralMax = absLat;
    if (a.offRoad) this.offRoadTime += dt;
    if (Math.abs(a.speed) < 1.0) this.stuckTime += dt;
    if (a.speed < -0.5) this.reverseTime += dt;
    if (a.nitro) {
      this.nitroTime += dt;
      if (!this.nitroWasOn) this.nitroActivations += 1;
      this.nitroWasOn = true;
    } else {
      this.nitroWasOn = false;
    }
    // Corner entry / exit speeds: a corner is active while |curvature| > 1/90 m.
    const k = Math.abs(a.curvature);
    if (!this.inCorner && k > 0.011) {
      this.inCorner = true;
      this.cornerEntrySum += speed;
      this.cornerCount += 1;
    } else if (this.inCorner && k < 0.006) {
      this.inCorner = false;
      this.cornerExitSum += speed;
    }
  }

  addCollision(force: number): void {
    if (force > 0) this.collisions += 1;
  }

  get sampleCount(): number {
    return this.samples;
  }

  report(meta: { name: string; personality: string; vehicleId: string; difficulty: string }, progressM: number, finishTime: number | null, recoveries: number, mistakes: number): AITelemetry {
    const t = Math.max(this.time, 1e-6);
    return {
      id: this.id,
      name: meta.name,
      personality: meta.personality,
      vehicleId: meta.vehicleId,
      difficulty: meta.difficulty,
      time: this.time,
      avgSpeed: this.speedSum / t,
      maxSpeed: this.maxSpeed,
      avgTargetSpeed: this.targetSum / t,
      avgSpeedError: this.errorSum / t,
      throttleShare: this.throttleTime / t,
      brakeShare: this.brakeTime / t,
      hardBrakeShare: this.hardBrakeTime / t,
      unnecessaryBrakeTime: this.unnecessaryBrake,
      cornerEntrySpeed: this.cornerCount > 0 ? this.cornerEntrySum / this.cornerCount : 0,
      cornerExitSpeed: this.cornerCount > 0 ? this.cornerExitSum / this.cornerCount : 0,
      cornerCount: this.cornerCount,
      lateralDeviationAvg: this.lateralSum / t,
      lateralDeviationMax: this.lateralMax,
      offRoadTime: this.offRoadTime,
      collisions: this.collisions,
      recoveries,
      stuckTime: this.stuckTime,
      reverseTime: this.reverseTime,
      nitroTime: this.nitroTime,
      nitroActivations: this.nitroActivations,
      mistakes,
      progressM,
      finishTime,
    };
  }
}
