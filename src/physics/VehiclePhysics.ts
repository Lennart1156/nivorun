import { Quaternion, Vector3 } from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { VehicleSpec } from '../config/vehicles';
import { PHYSICS, SURFACES, type SurfaceId } from '../config/physics';
import { clamp, lerp, moveToward, smoothstep } from '../core/math';
import type { GroundProvider, GroundSample } from './Ground';
import { createGroundSample } from './Ground';
import { magic, loadGripFactor, relax } from './TireMath';
import type { SpawnPose, VehicleInput, WheelState } from './VehicleTypes';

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
  readonly wheels: WheelState[] = [];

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

  constructor(world: RAPIER.World, spec: VehicleSpec, ground: GroundProvider, spawn: SpawnPose) {
    this.world = world;
    this.spec = spec;
    this.ground = ground;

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
    const cabinDesc = RAPIER.ColliderDesc.cuboid(0.68, 0.23, 0.86)
      .setTranslation(0, 0.49, 0.2)
      .setMass(m * 0.16)
      .setFriction(0.3)
      .setRestitution(0.1);
    world.createCollider(cabinDesc, this.body);

    // Suspension rates derived from static corner loads so every car sits at ~0.10 m compression.
    const frontCorner = (m * 9.81 * spec.frontWeightBias) / 2;
    const rearCorner = (m * 9.81 * (1 - spec.frontWeightBias)) / 2;
    const staticComp = 0.1;
    const kf = (frontCorner / staticComp) * spec.suspensionFront;
    const kr = (rearCorner / staticComp) * spec.suspensionRear;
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
    return Math.abs(this.drivenWheelOmega() * ratio * this.spec.finalDrive * 9.5493);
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

  step(dt: number, input: VehicleInput): void {
    if (this.disposed) return;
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

    // Automatic shift decisions use rpm before the current step's force update.
    if (auto && this.shiftTimer <= 0) {
      if (this.gear >= 1) {
        const rpmNow = this.computeRpm(this.gear, throttlePedal);
        const upRpm = Math.min(6600, 2700 + throttlePedal * 3800);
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
    let crankTorque = this.torqueAt(this.rpm) * boostFactor * throttlePedal;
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
    const axleTorque = (crankTorque - engineBrake) * ratio * spec.finalDrive * spec.drivetrainEfficiency;
    this.engineLoad = clamp(throttlePedal * (0.55 + 0.45 * smoothstep(0.2, 1, this.boost || (this.rpm / eng.redlineRpm))), 0, 1);

    // Split drive torque across driven wheels (open differentials, fixed AWD split).
    const frontShare = drv === 'FWD' ? 1 : drv === 'RWD' ? 0 : spec.awdFrontSplit;
    for (let i = 0