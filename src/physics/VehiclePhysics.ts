import { Quaternion, Vector3 } from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { VehicleSpec } from '../config/vehicles';
import { PHYSICS, SURFACES, type SurfaceId } from '../config/physics';
import { clamp, lerp, moveToward, smoothstep } from '../core/math';
import type { GroundProvider, GroundSample } from './Ground';
import { createGroundSample } from './Ground';
import { magic, loadGripFactor, relax } from './TireMath';
import type { SpawnPose, VehicleInput, WheelState } from './VehicleTypes';
import { NITRO, NitroSystem } from './Nitro';
import { resolveSetup, type CarSetup, type ResolvedSetup } from '../config/tuning';

export { neutralInput } from './VehicleTypes';
export type { SpawnPose, VehicleInput, WheelState } from './VehicleTypes';

const _v1 = new Vector3();
const _v2 = new Vector3();
const _v3 = new Vector3();
const _v4 = new Vector3();
const _v5 = new Vector3();
const _v6 = new Vector3();
const _mount = new Vector3();
const _wheelCenter = new Vector3();
const _contact = new Vector3();
const _fwd = new Vector3();
const _fwdBase = new Vector3();
const _right = new Vector3();
const _force = new Vector3();
const _up = new Vector3();

const rap = (v: Vector3): { x: number; y: number; z: number } => ({ x: v.x, y: v.y, z: v.z });

const yawToQuat = (yaw: number): Quaternion => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);

/** Ground query result for one wheel during the last physics step (diagnostics / dev debug mode). */
export interface WheelGroundInfo {
  height: number;
  nx: number; ny: number; nz: number;
  surface: SurfaceId;
  onRoad: boolean;
  s: number;
  lateral: number;
  pathIndex: number;
  hint: number;
  grounded: boolean;
}

export class VehiclePhysics {
  readonly spec: VehicleSpec;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly colliderHandle: number;
  /** Main and cabin collider handles (used to map shared-world contact events to this car). */
  readonly colliderHandles: number[] = [];
  readonly wheels: WheelState[] = [];
  /** NIVORUN 7.0: the race setup fitted to this car and the physics values it resolves to. */
  readonly setup: CarSetup;
  readonly tuning: ResolvedSetup;

  readonly position = new Vector3();
  readonly quaternion = new Quaternion();
  readonly velocity = new Vector3();
  readonly angularVelocity = new Vector3();
  readonly forward = new Vector3(0, 0, -1);
  readonly right = new Vector3(1, 0, 0);
  readonly up = new Vector3(0, 1, 0);

  // Drivetrain / chassis state exposed for HUD, audio and tests.
  gear = 1;
  gearLabel = '1';
  shiftTimer = 0;
  rpm = 950;
  boost = 0;
  /** Nitro tank / boost state machine (see Nitro.ts). */
  readonly nitro = new NitroSystem();
  nitroFuel: number = NITRO.capacity;
  nitroActive = false;
  /** Smoothed 0..1 nitro strength used by the FX, camera and audio layers. */
  nitroLevel = 0;
  /** True while the driver holds nitro but the tank is below the minimum engage level. */
  nitroEmpty = false;
  /** True while the tank is refilling (not burning). */
  nitroRecharging = false;
  throttle = 0;
  brake = 0;
  handbrake = 0;
  steerInput = 0;
  steerAngle = 0;
  /** Signed forward speed (m/s). */
  speed = 0;
  speedKmh = 0;
  forwardSpeed = 0;
  /** Velocity heading vs. car heading, radians. Positive = moving to the right. */
  driftAngle = 0;
  drifting = false;
  surface: SurfaceId = 'packed_snow';
  onRoad = true;
  airborne = true;
  yawRate = 0;
  odometer = 0;
  gripMultiplier = 1;
  groundedWheels = 0;
  /** 0..1 smoothed longitudinal acceleration for audio / camera. */
  accelLong = 0;
  /** 0..1 engine load. */
  engineLoad = 0;

  onCollision?: (intensity: number, x: number, y: number, z: number) => void;
  dbg = { crank: 0, tcs: 1, fxFront: 0, fzFront: 0, tcsSlip: 0 };
  /** Ground query result for each wheel from the last physics step. */
  readonly wheelGround: WheelGroundInfo[] = [0, 1, 2, 3].map(() => ({
    height: 0, nx: 0, ny: 1, nz: 0, surface: 'packed_snow' as SurfaceId, onRoad: false,
    s: 0, lateral: 0, pathIndex: 0, hint: -1, grounded: false,
  }));
  /** Count of ground queries that returned a non-finite value (must stay 0). */
  groundFaults = 0;

  private readonly world: RAPIER.World;
  private readonly ground: GroundProvider;
  private readonly eventQueue: RAPIER.EventQueue;
  private readonly groundSample: GroundSample = createGroundSample();
  private readonly hints = [-1, -1, -1, -1];
  private readonly springs: [number, number, number, number];
  private readonly dampers: [number, number, number, number];
  private readonly springBase: [number, number, number, number];
  private readonly arbAdj: [number, number, number, number] = [0, 0, 0, 0];
  private readonly driveTorque: [number, number, number, number] = [0, 0, 0, 0];
  private prevShiftUp = false;
  private prevShiftDown = false;
  private reverseHold = 0;
  private impactCooldown = 0;
  private prevSpeedForAccel = 0;
  private disposed = false;
  private lastStepDt = 0;
  private lastAnyGrounded = false;

  constructor(world: RAPIER.World, spec: VehicleSpec, ground: GroundProvider, spawn: SpawnPose, setup?: CarSetup) {
    this.world = world;
    this.spec = spec;
    this.ground = ground;
    this.tuning = resolveSetup(spec, setup);
    this.setup = setup ? { ...setup } : { suspension: 'stock', brakeBalance: 50, steering: 'stock', differential: 'limited', tyres: 'allseason', finalDrive: 'stock' };

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawn.x, spawn.y, spawn.z)
      .setRotation({ x: 0, y: Math.sin(spawn.yaw / 2), z: 0, w: Math.cos(spawn.yaw / 2) })
      .setLinearDamping(0.015)
      .setAngularDamping(0.1)
      .setCanSleep(false)
      .setCcdEnabled(true);
    this.body = world.createRigidBody(bodyDesc);

    const m = spec.mass;
    const mainDesc = RAPIER.ColliderDesc.cuboid(0.88, 0.35, 2.12)
      .setTranslation(0, -0.09, 0)
      .setMass(m * 0.84)
      .setFriction(0.35)
      .setRestitution(0.14)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(1800);
    this.collider = world.createCollider(mainDesc, this.body);
    this.colliderHandle = this.collider.handle;
    this.colliderHandles.push(this.colliderHandle);
    const cabinDesc = RAPIER.ColliderDesc.cuboid(0.68, 0.23, 0.86)
      .setTranslation(0, 0.49, 0.2)
      .setMass(m * 0.16)
      .setFriction(0.3)
      .setRestitution(0.1);
    const cabinCol = world.createCollider(cabinDesc, this.body);
    this.colliderHandles.push(cabinCol.handle);

    // Suspension rates derived from static corner loads so every car sits at ~0.10 m compression.
    const frontCorner = (m * 9.81 * spec.frontWeightBias) / 2;
    const rearCorner = (m * 9.81 * (1 - spec.frontWeightBias)) / 2;
    const staticComp = 0.1;
    const springMul = this.tuning.springMul;
    const kf = (frontCorner / staticComp) * spec.suspensionFront * springMul;
    const kr = (rearCorner / staticComp) * spec.suspensionRear * springMul;
    const cornerMass = m / 4;
    const df = 2 * spec.dampingFront * Math.sqrt(kf * cornerMass);
    const dr = 2 * spec.dampingRear * Math.sqrt(kr * cornerMass);
    this.springs = [kf, kf, kr, kr];
    this.dampers = [df, df, dr, dr];
    this.springBase = [kf, kf, kr, kr];

    // The body origin is the centre of mass. Axles are placed so the static corner loads
    // match the car's front weight bias (front-heavy cars have the front axle closer to the CoM).
    const frontZ = -spec.wheelbase * (1 - spec.frontWeightBias);
    const rearZ = spec.wheelbase * spec.frontWeightBias;
    const defs: [boolean, boolean, number, number][] = [
      [true, true, -spec.trackWidth / 2, frontZ],
      [true, false, spec.trackWidth / 2, frontZ],
      [false, true, -spec.trackWidth / 2, rearZ],
      [false, false, spec.trackWidth / 2, rearZ],
    ];
    defs.forEach(([front, left, localX, localZ], index) => {
      this.wheels.push({
        index, front, left, side: left ? -1 : 1, localX, localZ,
        grounded: false, compression: 0, suspensionLength: PHYSICS.restLength, load: 0, springForce: 0,
        omega: 0, spinAngle: 0, steerAngle: 0, slipRatio: 0, slipAngle: 0, slipSpeed: 0, wheelspin: 0,
        locked: false, surface: 'packed_snow', onRoad: true,
        centerX: 0, centerY: 0, centerZ: 0, contactX: 0, contactY: 0, contactZ: 0,
        contactNX: 0, contactNY: 1, contactNZ: 0,
      });
    });

    this.eventQueue = new RAPIER.EventQueue(true);
    this.rpm = spec.engine.idleRpm;
    this.readBodyState();
    this.speedKmh = 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.eventQueue.free();
    this.world.removeRigidBody(this.body);
  }

  get maxSteer(): number {
    return this.spec.maxSteerAngle;
  }

  /** Teleport the car, zero all velocities and reset drivetrain state. */
  resetTo(spawn: SpawnPose): void {
    const q = yawToQuat(spawn.yaw);
    this.body.setTranslation({ x: spawn.x, y: spawn.y, z: spawn.z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.gear = 1;
    this.gearLabel = '1';
    this.shiftTimer = 0;
    this.rpm = this.spec.engine.idleRpm;
    this.boost = 0;
    this.nitro.reset();
    this.nitroFuel = NITRO.capacity;
    this.nitroActive = false;
    this.nitroLevel = 0;
    this.nitroEmpty = false;
    this.nitroRecharging = false;
    this.steerAngle = 0;
    this.steerInput = 0;
    this.speed = 0;
    this.forwardSpeed = 0;
    this.speedKmh = 0;
    this.driftAngle = 0;
    this.drifting = false;
    this.accelLong = 0;
    this.engineLoad = 0;
    this.reverseHold = 0;
    this.impactCooldown = 0;
    this.prevSpeedForAccel = 0;
    this.prevShiftUp = false;
    this.prevShiftDown = false;
    for (let i = 0; i < 4; i++) {
      this.hints[i] = -1;
      const w = this.wheels[i];
      w.omega = 0;
      w.spinAngle = 0;
      w.compression = 0;
      w.suspensionLength = PHYSICS.restLength;
      w.grounded = false;
      w.slipRatio = 0;
      w.slipAngle = 0;
      w.slipSpeed = 0;
      w.wheelspin = 0;
      w.locked = false;
      const gi = this.wheelGround[i];
      gi.grounded = false;
      gi.hint = -1;
    }
    this.readBodyState();
  }

  /** Snapshot of the vehicle state and the four wheel ground queries (dev debug mode / tests). */
  groundSnapshot(): { x: number; y: number; z: number; vy: number; groundedWheels: number; groundFaults: number; hints: number[]; wheels: WheelGroundInfo[] } {
    return {
      x: this.position.x, y: this.position.y, z: this.position.z, vy: this.velocity.y,
      groundedWheels: this.groundedWheels, groundFaults: this.groundFaults,
      hints: [...this.hints],
      wheels: this.wheelGround.map((w) => ({ ...w })),
    };
  }

  private readBodyState(): void {
    const p = this.body.translation();
    const r = this.body.rotation();
    const lv = this.body.linvel();
    const av = this.body.angvel();
    this.position.set(p.x, p.y, p.z);
    this.quaternion.set(r.x, r.y, r.z, r.w);
    this.velocity.set(lv.x, lv.y, lv.z);
    this.angularVelocity.set(av.x, av.y, av.z);
    this.forward.set(0, 0, -1).applyQuaternion(this.quaternion);
    this.right.set(1, 0, 0).applyQuaternion(this.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(this.quaternion);
  }

  private ratioFor(g: number): number {
    if (g === -1) return -this.spec.reverseRatio;
    if (g <= 0) return 0;
    return this.spec.gearRatios[Math.min(g, this.spec.gearRatios.length) - 1];
  }

  private drivenWheelOmega(): number {
    const dt = this.spec.drivetrain;
    let sum = 0;
    let n = 0;
    for (const w of this.wheels) {
      const driven = dt === 'AWD' || (dt === 'FWD' && w.front) || (dt === 'RWD' && !w.front);
      if (driven) {
        sum += w.omega;
        n++;
      }
    }
    return n > 0 ? sum / n : 0;
  }

  private rpmForGear(g: number): number {
    const ratio = this.ratioFor(g);
    if (ratio === 0) return this.spec.engine.idleRpm;
    return Math.abs(this.drivenWheelOmega() * ratio * this.spec.finalDrive * this.tuning.finalDriveMul * 9.5493);
  }

  private computeRpm(g: number, throttlePedal: number): number {
    const wheelRpm = this.rpmForGear(g);
    const e = this.spec.engine;
    // Clutch slip on launch lets the engine rev while the wheels are still slow.
    const launch = e.idleRpm + throttlePedal * 1500 * (1 - smoothstep(e.idleRpm, e.idleRpm + 1700, wheelRpm));
    return clamp(Math.max(wheelRpm, launch), e.idleRpm, e.maxRpm);
  }

  private torqueAt(rpm: number): number {
    const curve = this.spec.engine.torqueCurve;
    if (rpm <= curve[0][0]) return curve[0][1];
    for (let i = 1; i < curve.length; i++) {
      if (rpm <= curve[i][0]) {
        const [r0, t0] = curve[i - 1];
        const [r1, t1] = curve[i];
        return lerp(t0, t1, (rpm - r0) / (r1 - r0));
      }
    }
    return curve[curve.length - 1][1];
  }

  /**
   * NIVORUN 6.0 multi-car stepping.
   *
   * `prepareStep()` computes and applies all suspension / tyre / drivetrain forces for one fixed
   * tick without stepping the Rapier world. A session with several cars calls prepareStep() for
   * every vehicle, steps the shared world once, then calls `finishSharedStep()` on each car. The
   * original single-car `step()` below keeps its exact previous behaviour for solo tests and
   * single-car callers.
   */
  prepareStep(dt: number, input: VehicleInput): void {
    if (this.disposed) return;
    this.lastStepDt = dt;
    this.body.resetForces(true);
    this.body.resetTorques(true);
    this.readBodyState();

    const spec = this.spec;
    const eng = spec.engine;
    const m = spec.mass;
    const r = spec.wheelRadius;
    const rawThrottle = clamp(input.throttle, 0, 1);
    const rawBrake = clamp(input.brake, 0, 1);
    const rawSteer = clamp(input.steer, -1, 1);
    const handbrake = clamp(input.handbrake, 0, 1);
    this.handbrake = handbrake;

    // ---------------------------------------------------------------- transmission
    if (this.shiftTimer > 0) this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    const speedAbs = Math.hypot(this.velocity.x, this.velocity.z);
    const auto = this.autoTransmission;

    // Reverse handling. In reverse the pedals swap roles: brake = reverse throttle, throttle = brake.
    if (auto) {
      if (this.gear >= 1) {
        if (rawBrake > 0.55 && rawThrottle < 0.12 && Math.abs(this.forwardSpeed) < 0.8) {
          this.reverseHold += dt;
          if (this.reverseHold > 0.42) {
            this.gear = -1;
            this.shiftTimer = 0.32;
            this.reverseHold = 0;
          }
        } else this.reverseHold = 0;
      } else if (this.gear === -1) {
        if (rawThrottle > 0.25 && this.forwardSpeed > -0.8) {
          this.gear = 1;
          this.shiftTimer = 0.28;
          this.reverseHold = 0;
        }
      }
    } else {
      // Manual gearbox. Reverse is selected with shift-down at walking pace.
      if (this.manualShiftUpEdge && !this.prevShiftUp) {
        if (this.gear === -1) {
          this.gear = 1;
          this.shiftTimer = PHYSICS.shiftTimeManual;
        } else if (this.gear < spec.gearRatios.length) {
          this.gear++;
          this.shiftTimer = PHYSICS.shiftTimeManual;
        }
      }
      if (this.manualShiftDownEdge && !this.prevShiftDown) {
        if (this.gear > 1) {
          const lowerRpm = this.rpmForGear(this.gear - 1);
          if (lowerRpm < eng.redlineRpm + 500 || speedAbs < 12) {
            this.gear--;
            this.shiftTimer = PHYSICS.shiftTimeManual;
          }
        } else if (this.gear === 1 && Math.abs(this.forwardSpeed) < 2.2) {
          this.gear = -1;
          this.shiftTimer = PHYSICS.shiftTimeManual;
        }
      }
    }
    this.prevShiftUp = this.manualShiftUpEdge;
    this.prevShiftDown = this.manualShiftDownEdge;

    const inReverse = this.gear === -1;
    const throttlePedal = inReverse ? rawBrake : rawThrottle;
    const brakePedal = inReverse ? rawThrottle : rawBrake;
    this.throttle = throttlePedal;
    this.brake = brakePedal;

    // Nitro: burns while held with the throttle open in a forward gear, then recharges after a
    // short delay. An empty tank cuts out and must refill before it can engage again.
    const wantNitro = (input.nitro ?? 0) > 0.5;
    const nitroAllowed = !inReverse && throttlePedal > 0.05;
    this.nitro.step(dt, wantNitro, nitroAllowed);
    this.nitroFuel = this.nitro.fuel;
    this.nitroActive = this.nitro.active;
    this.nitroLevel = this.nitro.level;
    // Feedback states: a held boost request that cannot fire because the tank is below the minimum
    // engage level (HUD "empty" pulse + denied blip), and a tank that is refilling after a burn.
    this.nitroEmpty = wantNitro && nitroAllowed && !this.nitro.active && this.nitro.fuel < NITRO.minEngage;
    this.nitroRecharging = !this.nitro.active && this.nitro.fuel < NITRO.capacity - 1e-6;

    // Automatic shift decisions use rpm before the current step's force update.
    if (auto && this.shiftTimer <= 0) {
      if (this.gear >= 1) {
        const rpmNow = this.computeRpm(this.gear, throttlePedal);
        // Nitro holds each gear a little longer so the extra torque is not cut short by a shift.
        const upRpm = Math.min(6800, 2700 + throttlePedal * 3800 + this.nitroLevel * 420);
        const maxGear = spec.gearRatios.length;
        if (rpmNow > upRpm && this.gear < maxGear && this.forwardSpeed > 1.5) {
          this.gear++;
          this.shiftTimer = PHYSICS.shiftTimeAuto;
        } else if (this.gear > 1) {
          const downRpm = 1350 + throttlePedal * 750;
          if (rpmNow < downRpm && this.rpmForGear(this.gear - 1) < eng.redlineRpm - 250) {
            this.gear--;
            this.shiftTimer = 0.14;
          }
        }
      }
    }
    this.gearLabel = this.gear === -1 ? 'R' : String(this.gear);

    // ---------------------------------------------------------------- engine & boost
    this.rpm = this.computeRpm(this.gear, throttlePedal);
    let boostTarget = 0;
    if (eng.turbo) {
      const spool = smoothstep(eng.spoolRpm * 0.55, eng.spoolRpm * 1.75, this.rpm);
      boostTarget = throttlePedal * spool * (0.6 + 0.4 * smoothstep(0.25, 1, throttlePedal));
      const rate = boostTarget > this.boost ? dt / Math.max(0.1, eng.boostLag) : dt * 5;
      this.boost += (boostTarget - this.boost) * clamp(rate, 0, 1);
    } else {
      this.boost = 0;
    }
    const clutchOpen = this.shiftTimer > 0;
    const ratio = this.ratioFor(this.gear);
    const boostFactor = 1 + this.boost * eng.boostGain;
    // Nitro adds a strong, short-lived torque bonus on top of the turbo boost.
    const nitroFactor = 1 + this.nitroLevel * NITRO.torqueBonus;
    let crankTorque = this.torqueAt(this.rpm) * boostFactor * nitroFactor * throttlePedal;
    // Soft rev limiter and reverse speed limit.
    if (this.rpm > eng.redlineRpm) {
      crankTorque *= 1 - smoothstep(eng.redlineRpm, eng.maxRpm, this.rpm) * 0.95;
    }
    if (inReverse && this.forwardSpeed < -12) crankTorque = 0;
    let engineBrake = 0;
    if (throttlePedal < 0.06 && !clutchOpen && Math.abs(this.drivenWheelOmega()) > 1.8) {
      engineBrake = (12 + this.rpm * 0.014) * smoothstep(1200, 2600, this.rpm) * (1 - throttlePedal / 0.06);
    }
    if (clutchOpen) {
      crankTorque = 0;
      engineBrake = 0;
    }
    const drv = spec.drivetrain;
    // Automatic mode includes a gentle traction control to tame wheelspin on launch.
    // It backs off as soon as the car is deliberately sliding, so drifts stay throttle-driven.
    if (auto && handbrake < 0.1 && throttlePedal > 0.05) {
      let slipSum = 0;
      let slipN = 0;
      for (const w of this.wheels) {
        const driven = drv === 'AWD' || (drv === 'FWD' && w.front) || (drv === 'RWD' && !w.front);
        if (driven) {
          slipSum += Math.max(0, w.slipRatio);
          slipN++;
        }
      }
      const avgSlip = slipN > 0 ? slipSum / slipN : 0;
      const slideBlend = 1 - smoothstep(0.1, 0.32, Math.abs(this.driftAngle));
      const tcsF = 1 - 0.85 * smoothstep(0.12, 0.42, avgSlip) * slideBlend;
      crankTorque *= tcsF;
      this.dbg.tcs = tcsF;
      this.dbg.tcsSlip = avgSlip;
    }
    this.dbg.crank = crankTorque;
    const axleTorque = (crankTorque - engineBrake) * ratio * spec.finalDrive * this.tuning.finalDriveMul * spec.drivetrainEfficiency;
    this.engineLoad = clamp(throttlePedal * (0.55 + 0.45 * smoothstep(0.2, 1, Math.max(this.boost, this.nitroLevel) || (this.rpm / eng.redlineRpm))), 0, 1);

    // Split drive torque across driven wheels (open differentials, fixed AWD split).
    const frontShare = drv === 'FWD' ? 1 : drv === 'RWD' ? 0 : spec.awdFrontSplit;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      let t = 0;
      if (w.front && frontShare > 0) t = (axleTorque * frontShare) / 2;
      if (!w.front && frontShare < 1) t = (axleTorque * (1 - frontShare)) / 2;
      if (!w.front && handbrake > 0.2) t *= 1 - smoothstep(0.2, 0.7, handbrake);
      this.driveTorque[i] = t;
    }
    // Mechanical limited-slip bias on each driven axle: torque moves away from a wheel that is
    // spinning faster toward the wheel that still has grip (keeps the sum of axle torque constant).
    if (handbrake < 0.3) {
      for (const [a, b] of [[0, 1], [2, 3]] as [number, number][]) {
        const tA = this.driveTorque[a];
        const tB = this.driveTorque[b];
        if (Math.abs(tA) < 1 && Math.abs(tB) < 1) continue;
        const diff = clamp((this.wheels[a].slipRatio - this.wheels[b].slipRatio) * 2.2, -1, 1);
        const transfer = this.tuning.diffTransfer * diff;
        this.driveTorque[a] = tA * (1 - transfer);
        this.driveTorque[b] = tB + tA * transfer;
      }
    }

    // ---------------------------------------------------------------- steering
    const steerSpeedFactor = 1 - 0.58 * smoothstep(9, 55, speedAbs);
    const steerTarget = rawSteer * spec.maxSteerAngle * this.tuning.maxSteerMul * steerSpeedFactor;
    const returning = Math.abs(steerTarget) < Math.abs(this.steerAngle) || steerTarget * this.steerAngle < 0;
    const steerRate = spec.steerRate * this.tuning.steerRateMul * (returning ? 1.25 : 1) * lerp(1, 0.62, smoothstep(10, 55, speedAbs));
    this.steerAngle = moveToward(this.steerAngle, steerTarget, steerRate * dt);
    this.steerInput = rawSteer;

    // ---------------------------------------------------------------- suspension pass
    const up = this.up;
    const upDot = Math.max(0.3, up.y);
    const restLen = PHYSICS.restLength;
    const minLen = PHYSICS.minLength;
    const maxComp = restLen - minLen;
    const springs = this.springs;
    const dampers = this.dampers;
    let groundedCount = 0;

    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      w.steerAngle = w.front ? this.steerAngle : 0;
      _mount.set(w.localX, PHYSICS.mountY, w.localZ).applyQuaternion(this.quaternion).add(this.position);
      const hintValue = this.ground.query(_mount.x, _mount.z, this.groundSample, this.hints[i]);
      const gs = this.groundSample;
      // Defensive guard: a ground provider must return finite values. A bad sample is repaired to
      // a finite, support-preserving value and counted, so NaN can never reach the suspension.
      if (!Number.isFinite(gs.height) || !Number.isFinite(gs.nx) || !Number.isFinite(gs.ny) || !Number.isFinite(gs.nz) ||
        !Number.isFinite(gs.s) || !Number.isFinite(gs.lateral) || !Number.isFinite(gs.pathIndex)) {
        this.groundFaults++;
        if (!Number.isFinite(gs.height)) gs.height = this.position.y - PHYSICS.comHeight;
        if (!Number.isFinite(gs.s)) gs.s = this.hints[i] >= 0 ? this.hints[i] : 0;
        if (!Number.isFinite(gs.lateral)) gs.lateral = 0;
        if (!Number.isFinite(gs.pathIndex)) gs.pathIndex = 0;
        const nLen = Math.hypot(gs.nx, gs.ny, gs.nz);
        if (!Number.isFinite(nLen) || nLen < 1e-6) { gs.nx = 0; gs.ny = 1; gs.nz = 0; } else { gs.nx /= nLen; gs.ny /= nLen; gs.nz /= nLen; }
      }
      this.hints[i] = Number.isFinite(hintValue) ? hintValue : -1;
      w.surface = gs.surface;
      w.onRoad = gs.onRoad;
      w.contactNX = gs.nx;
      w.contactNY = gs.ny;
      w.contactNZ = gs.nz;
      const gi = this.wheelGround[i];
      gi.height = gs.height; gi.nx = gs.nx; gi.ny = gs.ny; gi.nz = gs.nz; gi.surface = gs.surface;
      gi.onRoad = gs.onRoad; gi.s = gs.s; gi.lateral = gs.lateral; gi.pathIndex = gs.pathIndex; gi.hint = this.hints[i];

      const rayLen = (_mount.y - gs.height) / upDot;
      const rawSus = rayLen - r;
      const grounded = rawSus < restLen;
      w.grounded = grounded;
      gi.grounded = grounded;
      if (!grounded) {
        w.compression = 0;
        w.suspensionLength = restLen;
        w.springForce = 0;
        w.load = 0;
        this.arbAdj[i] = 0;
        _wheelCenter.copy(_mount).addScaledVector(up, -restLen);
        w.centerX = _wheelCenter.x; w.centerY = _wheelCenter.y; w.centerZ = _wheelCenter.z;
        w.contactX = _wheelCenter.x - gs.nx * r;
        w.contactY = _wheelCenter.y - gs.ny * r;
        w.contactZ = _wheelCenter.z - gs.nz * r;
        continue;
      }
      groundedCount++;
      const comp = clamp(restLen - rawSus, 0, maxComp);
      const susLen = clamp(rawSus, minLen, restLen);
      w.compression = comp;
      w.suspensionLength = susLen;
      _wheelCenter.copy(_mount).addScaledVector(up, -susLen);
      w.centerX = _wheelCenter.x; w.centerY = _wheelCenter.y; w.centerZ = _wheelCenter.z;
      _contact.copy(_wheelCenter).addScaledVector(_v1.set(gs.nx, gs.ny, gs.nz), -r);
      w.contactX = _contact.x; w.contactY = _contact.y; w.contactZ = _contact.z;

      // Velocity of the wheel centre gives the suspension compression rate (incl. pitch / roll).
      _v1.copy(_wheelCenter).sub(this.position);
      _v2.copy(this.angularVelocity).cross(_v1).add(this.velocity);
      const compRate = -_v2.dot(up);
      // Digressive damping: softer in compression, firmer in rebound so the body settles after bumps.
      const dampScale = compRate > 0 ? 0.84 : 1.16;
      let fs = springs[i] * comp + dampers[i] * compRate * dampScale;
      if (comp > PHYSICS.bumpStopStart) {
        const b = comp - PHYSICS.bumpStopStart;
        fs += PHYSICS.bumpStopK * b * b;
      }
      fs = clamp(fs, 0, PHYSICS.maxCompressionForce);
      w.springForce = fs;
      w.load = fs;

      // Spring support acts along the ground normal at the contact patch.
      _force.set(gs.nx, gs.ny, gs.nz).multiplyScalar(fs);
      this.body.addForceAtPoint(rap(_force), { x: _contact.x, y: _contact.y, z: _contact.z }, true);

    }
    // Pick the surface under the most loaded wheel for HUD / audio.
    let bestLoad = -1;
    let bestSurface: SurfaceId = this.surface;
    let groundedCountForRoad = 0;
    let onRoadWheels = 0;
    for (const w of this.wheels) {
      if (!w.grounded) continue;
      groundedCountForRoad++;
      if (w.onRoad) onRoadWheels++;
      if (w.load > bestLoad) {
        bestLoad = w.load;
        bestSurface = w.surface;
      }
    }
    if (bestLoad >= 0) {
      this.surface = bestSurface;
      // "On road" is a car-level property: at least half of the grounded wheels are on the
      // carriageway. A car on the road with two wheels brushing the snowbank stays "on road".
      this.onRoad = onRoadWheels * 2 >= groundedCountForRoad;
    }

    // ---------------------------------------------------------------- anti-roll bars
    for (let axle = 0; axle < 2; axle++) {
      const li = axle * 2;
      const ri = axle * 2 + 1;
      const wl = this.wheels[li];
      const wr = this.wheels[ri];
      const kArb = axle === 0 ? spec.arbFront : spec.arbRear;
      const arb = kArb * (wl.compression - wr.compression);
      this.arbAdj[li] = arb;
      this.arbAdj[ri] = -arb;
      // Limit the transfer so a wheel is never pulled below zero load by the bar.
      if (wl.grounded && wl.springForce + this.arbAdj[li] < 0) {
        const lim = -wl.springForce;
        this.arbAdj[li] = lim;
        this.arbAdj[ri] = -lim;
      }
      if (wr.grounded && wr.springForce + this.arbAdj[ri] < 0) {
        const lim = wr.springForce;
        this.arbAdj[ri] = -lim;
        this.arbAdj[li] = lim;
      }
      if (wl.grounded || wr.grounded) {
        if (this.arbAdj[li] !== 0) {
          _mount.set(wl.localX, PHYSICS.mountY, wl.localZ).applyQuaternion(this.quaternion).add(this.position);
          _force.copy(up).multiplyScalar(this.arbAdj[li]);
          this.body.addForceAtPoint(rap(_force), { x: _mount.x, y: _mount.y, z: _mount.z }, true);
          wl.load = wl.grounded ? Math.max(0, wl.springForce + this.arbAdj[li]) : 0;
        }
        if (this.arbAdj[ri] !== 0) {
          _mount.set(wr.localX, PHYSICS.mountY, wr.localZ).applyQuaternion(this.quaternion).add(this.position);
          _force.copy(up).multiplyScalar(this.arbAdj[ri]);
          this.body.addForceAtPoint(rap(_force), { x: _mount.x, y: _mount.y, z: _mount.z }, true);
          wr.load = wr.grounded ? Math.max(0, wr.springForce + this.arbAdj[ri]) : 0;
        }
      }
    }

    // ---------------------------------------------------------------- tires
    _fwdBase.copy(this.forward);
    const dfFrontAxle = spec.downforce * this.forwardSpeed * this.forwardSpeed * spec.frontWeightBias * 0.5;
    const dfRearAxle = spec.downforce * this.forwardSpeed * this.forwardSpeed * (1 - spec.frontWeightBias) * 0.5;
    const snowDragCoef = this.surface === 'deep_snow' ? 0.14 : this.surface === 'loose_snow' ? 0.028 : 0;
    let anyGrounded = false;

    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      if (!w.grounded) {
        // Free-spinning wheel slowly loses speed in the air.
        w.omega *= 1 - 0.25 * dt;
        w.slipRatio = 0;
        w.slipAngle = 0;
        w.slipSpeed = Math.abs(w.omega * r);
        w.wheelspin = w.front ? 0 : w.wheelspin; // keep visuals stable
        w.locked = false;
        w.spinAngle = (w.spinAngle + w.omega * dt) % (Math.PI * 2);
        if (w.front) w.wheelspin = 0;
        continue;
      }
      anyGrounded = true;
      const surf = SURFACES[w.surface];
      const mu = surf.mu * spec.gripScale * this.gripMultiplier * this.tuning.tyreGrip[w.surface];

      // Wheel heading in the ground plane.
      _fwd.copy(_fwdBase).applyAxisAngle(up, w.steerAngle);
      _v1.set(w.contactNX, w.contactNY, w.contactNZ);
      _fwd.addScaledVector(_v1, -_fwd.dot(_v1)).normalize();
      _right.crossVectors(_fwd, _v1);

      _contact.set(w.contactX, w.contactY, w.contactZ);
      _v2.copy(_contact).sub(this.position);
      _v3.copy(this.angularVelocity).cross(_v2).add(this.velocity);
      const vLong = _v3.dot(_fwd);
      const vLat = _v3.dot(_right);

      const prevOmega = w.omega;
      const sr = clamp((prevOmega * r - vLong) / Math.max(Math.abs(vLong), PHYSICS.slipRatioSpeedFloor), -4, 4);
      // Slip angle relaxes toward its kinematic value instead of snapping instantly.
      const saRaw = Math.atan2(vLat, Math.abs(vLong) + PHYSICS.slipAngleSpeedFloor);
      const sa = relax(w.slipAngle, saRaw, 18, dt);

      const load = w.load + (w.front ? dfFrontAxle : dfRearAxle) / 2;
      // Tire load sensitivity: the friction coefficient drops slightly as load rises,
      // so the outside tire in a corner gives less grip than the lightly loaded inside tire.
      const D = mu * loadGripFactor(load, (m * 9.81) / 4) * load;
      let fxN = magic(sr, surf.longB, surf.longC, surf.longE);
      let fyN = -magic(sa, surf.latB, surf.latC, surf.latE);
      if (!w.front && handbrake > 0.15) {
        fyN *= lerp(1, PHYSICS.handbrakeLatFactor, smoothstep(0.15, 0.8, handbrake));
      }
      // Combined slip: keep the force vector inside the friction circle.
      const magN = Math.hypot(fxN, fyN);
      if (magN > 1) {
        fxN /= magN;
        fyN /= magN;
      }
      const fx = D * fxN;
      const fy = D * fyN;
      if (w.front) { this.dbg.fxFront += fx / 2; this.dbg.fzFront += load / 2; }

      // Apply tire force at the contact patch.
      _force.copy(_fwd).multiplyScalar(fx).addScaledVector(_right, fy);
      this.body.addForceAtPoint(rap(_force), { x: _contact.x, y: _contact.y, z: _contact.z }, true);

      // Rolling resistance opposes longitudinal motion.
      if (w.load > 10) {
        const rollF = -surf.rollRes * w.load * Math.tanh(vLong * 0.6);
        _force.copy(_fwd).multiplyScalar(rollF);
        this.body.addForceAtPoint(rap(_force), { x: _contact.x, y: _contact.y, z: _contact.z }, true);
      }
      if (snowDragCoef > 0 && w.load > 10) {
        _v4.set(_v3.x, 0, _v3.z).multiplyScalar(-(m / 4) * snowDragCoef);
        this.body.addForceAtPoint(rap(_v4), { x: _contact.x, y: _contact.y, z: _contact.z }, true);
      }

      // Wheel spin dynamics: drive torque minus brake torque minus tire reaction.
      // The tire is very stiff at low slip, so an explicit update would be unstable at 60 Hz.
      // We semi-implicitly add the tire's local rotational stiffness (dt * r^2 * dFx/domega) to the inertia.
      const vRef = Math.max(Math.abs(vLong), PHYSICS.slipRatioSpeedFloor);
      const kOmega = (D * surf.longC * surf.longB * r) / vRef;
      const effInertia = PHYSICS.wheelInertia + dt * r * r * kOmega;
      let omega = prevOmega + ((this.driveTorque[i] - fx * r) / effInertia) * dt;
      let brakeT = 0;
      if (brakePedal > 0.01) {
        const brakeAxle = w.front ? this.tuning.brakeTotal * this.tuning.brakeFrontShare : this.tuning.brakeTotal * (1 - this.tuning.brakeFrontShare);
        const configured = brakeAxle * brakePedal;
        // Brake torque is capped just below the grip limit so normal braking reaches peak slip without locking.
        brakeT = Math.min(configured, 0.97 * mu * load * r);
        const brakeDv = (brakeT / effInertia) * dt;
        if (omega > 0) omega = Math.max(0, omega - brakeDv);
        else if (omega < 0) omega = Math.min(0, omega + brakeDv);
      }
      if (!w.front && handbrake > 0.01) {
        // The handbrake locks the rear wheels quickly; this is the main drift initiation tool.
        const hbDv = ((spec.handbrakeTorque * handbrake) / Math.max(0.6, effInertia * 0.25)) * dt;
        if (omega > 0) omega = Math.max(0, omega - hbDv);
        else if (omega < 0) omega = Math.min(0, omega + hbDv);
      }
      w.omega = clamp(omega, -420, 420);
      w.locked = !w.front && handbrake > 0.25 && Math.abs(w.omega) < 2;
      w.slipRatio = sr;
      w.slipAngle = sa;
      w.slipSpeed = Math.max(Math.abs(w.omega * r - vLong), Math.abs(vLat));
      const driveSpin = Math.max(0, Math.abs(w.omega * r - vLong) - 1.0);
      const lateralSlipAmt = Math.max(0, Math.abs(vLat) - 1.2);
      w.wheelspin = clamp((driveSpin + lateralSlipAmt) / 9, 0, 1);
      w.spinAngle = (w.spinAngle + w.omega * dt) % (Math.PI * 2);
    }
    this.groundedWheels = groundedCount;
    this.airborne = !anyGrounded;
    this.lastAnyGrounded = anyGrounded;

    // ---------------------------------------------------------------- chassis forces
    // Aerodynamic drag.
    const speed3 = this.velocity.length();
    if (speed3 > 0.1) {
      const dragK = 0.5 * PHYSICS.airDensity * PHYSICS.dragArea * speed3;
      _force.copy(this.velocity).multiplyScalar(-dragK);
      this.body.addForce(rap(_force), true);
    }
    // Keep lateral / rolling drag on snow even when a wheel is lightly loaded.
    if (snowDragCoef > 0 && !this.airborne) {
      _force.set(-this.velocity.x * (m * snowDragCoef * 0.25), 0, -this.velocity.z * (m * snowDragCoef * 0.25));
      this.body.addForce(rap(_force), true);
    }
    // Holding the brake at walking pace gives a clean stop instead of creeping.
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (horizSpeed < 0.9 && anyGrounded) {
      if (brakePedal > 0.08 && throttlePedal < 0.05) {
        _force.set(-this.velocity.x * m * 9, 0, -this.velocity.z * m * 9);
        this.body.addForce(rap(_force), true);
      } else if (horizSpeed < 0.12 && throttlePedal < 0.04 && Math.abs(this.velocity.y) < 0.5) {
        _force.set(-this.velocity.x * m * 4, 0, -this.velocity.z * m * 4);
        this.body.addForce(rap(_force), true);
      }
      // Low-speed tire scrub damps residual yaw so parked cars do not rotate forever.
      if (horizSpeed < 2.2) {
        this.body.addTorque({ x: 0, y: -this.angularVelocity.y * m * 0.35, z: 0 }, true);
      }
    }

    // Forces are now queued on the rigid body; the world is stepped by step() or the session.
  }

  /** Single-car fixed step: prepare forces, step Rapier, handle collisions, read telemetry. */
  step(dt: number, input: VehicleInput): void {
    if (this.disposed) return;
    this.prepareStep(dt, input);
    this.world.step(this.eventQueue);
    let maxImpact = 0;
    let impactX = 0, impactY = 0, impactZ = 0;
    this.eventQueue.drainContactForceEvents((ev) => {
      const h1 = ev.collider1();
      const h2 = ev.collider2();
      if (h1 === this.colliderHandle || h2 === this.colliderHandle) {
        const f = ev.totalForceMagnitude();
        if (f > maxImpact) {
          maxImpact = f;
          const c = this.collider.translation();
          impactX = c.x; impactY = c.y; impactZ = c.z;
        }
      }
    });
    this.applyCollision(dt, maxImpact, impactX, impactY, impactZ);
    this.finishSharedStep();
  }

  /**
   * Shared-world collision notification: called by the session after it drained the shared contact
   * force queue. Uses the same cooldown and intensity mapping as the single-car path.
   */
  applyCollision(dt: number, totalForce: number, x: number, y: number, z: number): void {
    if (this.impactCooldown > 0) this.impactCooldown -= dt;
    if (totalForce > 0 && this.impactCooldown <= 0) {
      this.impactCooldown = 0.25;
      this.onCollision?.(clamp(totalForce / 24000, 0.08, 1.6), x, y, z);
    }
  }

  /** Post-step telemetry after the shared Rapier world has advanced. */
  finishSharedStep(): void {
    if (this.disposed) return;
    const dt = this.lastStepDt;
    this.readBodyState();
    _v1.set(this.forward.x, 0, this.forward.z).normalize();
    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.forwardSpeed = this.velocity.x * _v1.x + this.velocity.z * _v1.z;
    this.speed = this.forwardSpeed;
    this.speedKmh = Math.abs(this.forwardSpeed) * 3.6;
    this.yawRate = this.angularVelocity.y;
    if (hSpeed > 2.2) {
      const vLat = this.velocity.x * this.right.x + this.velocity.z * this.right.z;
      this.driftAngle = Math.atan2(vLat, Math.max(0.5, this.forwardSpeed));
      this.drifting = Math.abs(this.driftAngle) > 0.16 && this.lastAnyGrounded;
    } else {
      this.driftAngle = 0;
      this.drifting = false;
    }
    this.odometer += Math.abs(this.forwardSpeed) * dt * (this.lastAnyGrounded ? 1 : 0);
    const accel = (this.forwardSpeed - this.prevSpeedForAccel) / Math.max(dt, 1e-4);
    this.prevSpeedForAccel = this.forwardSpeed;
    this.accelLong += (clamp(accel / 16, -1.2, 1.2) - this.accelLong) * clamp(dt * 6, 0, 1);
    this.rpm = this.computeRpm(this.gear, this.throttle);
  }

  // Manual shift edge signals are written by InputManager each frame.
  manualShiftUpEdge = false;
  manualShiftDownEdge = false;
  autoTransmission = true;
}

