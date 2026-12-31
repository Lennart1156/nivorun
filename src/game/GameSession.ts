import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PHYSICS, SURFACES, WEATHER_GRIP } from '../config/physics';
import type { WeatherPreset } from '../config/weather';
import { getVehicle, type VehicleSpec } from '../config/vehicles';
import type { CarConfig } from '../core/Settings';
import { clamp, wrapAngle } from '../core/math';
import { VehiclePhysics, type SpawnPose, type VehicleInput } from '../physics/VehiclePhysics';
import { isBelowGroundRecovery } from '../physics/GroundRecovery';
import { CarVisual } from '../vehicles/CarModel';
import { CarContactShadow } from './CarContactShadow';
import type { WorldMaterials } from './Textures';
import {
  KALDVIK_FINISH_S, KALDVIK_SPLITS, KALDVIK_START_S, RoadWorld, buildEndlessPath, buildKaldvikPath,
} from './RoadWorld';
import { ARENA_RADIUS, DriftArena } from './DriftArena';
import { createRoadFrame, type RoadPath } from './RoadPath';

export type GameMode = 'sprint' | 'timetrial' | 'checkpoint' | 'endless' | 'drift' | 'free';

export interface ModeInfo {
  id: GameMode;
  name: string;
  tag: string;
  description: string;
  location: string;
  accent: string;
}

export const MODE_INFO: Record<GameMode, ModeInfo> = {
  sprint: {
    id: 'sprint', name: 'Kaldvik Sprint', tag: 'STAGE SS1 · 1.70 KM',
    description: 'One timed run up Kaldvik Pass. Ice, gravel, a frozen bridge and six splits stand between you and the flying finish.',
    location: 'Kaldvik Pass, Nordland', accent: '#f05a1c',
  },
  timetrial: {
    id: 'timetrial', name: 'Time Trial', tag: 'KALDVIK PASS · TIME ATTACK',
    description: 'One clean lap of the pass against the clock. No splits to chase, just a fast line, a tidy exit and a new personal best.',
    location: 'Kaldvik Pass, Nordland', accent: '#7bb7ff',
  },
  checkpoint: {
    id: 'checkpoint', name: 'Checkpoint Challenge', tag: 'GATES ADD TIME · BEAT THE CLOCK',
    description: 'A shrinking clock and a road full of gates. Every gate adds seconds; miss the finish line before time runs out and the run ends.',
    location: 'Kaldvik Pass, Nordland', accent: '#ffb347',
  },
  endless: {
    id: 'endless', name: 'Distance Challenge', tag: 'OPEN ROAD · NO FINISH',
    description: 'A procedurally winding road that never ends. Read the surface, survive the switchbacks and chase your longest distance.',
    location: 'Nordland backroads', accent: '#59b7e8',
  },
  drift: {
    id: 'drift', name: 'Drift Challenge', tag: '90 SECONDS · FROZEN LAKE',
    description: 'Hold big angles on the frozen lake pad. Chain slides to grow the multiplier, then bank the combo before the timer runs out.',
    location: 'Kaldvik Lake, Sector 04', accent: '#e8b13a',
  },
  free: {
    id: 'free', name: 'Free Drive', tag: 'NO CLOCK · NO PRESSURE',
    description: 'The whole pass to yourself. Change weather on the fly, switch cameras and learn every corner without a timer.',
    location: 'Kaldvik Pass, Nordland', accent: '#7ed6a6',
  },
};

export const DRIFT_DURATION = 90;
export const ENDLESS_SEED = 20261228;
export const CHECKPOINT_START_TIME = 26;
export const CHECKPOINT_BONUS = 11;
export const CHECKPOINT_CAP = 46;
export const CHECKPOINT_SPACING = 200;
export const CHECKPOINT_COUNT = Math.floor((KALDVIK_FINISH_S - KALDVIK_START_S) / CHECKPOINT_SPACING);

export interface RunResult {
  mode: GameMode;
  vehicleId: string;
  weather: string;
  /** Sprint: elapsed seconds. Others: time driven. */
  time: number;
  /** Sprint splits. */
  splits: number[];
  distanceM: number;
  topSpeedKmh: number;
  score: number;
  bestCombo: number;
  driftCount: number;
  /** 5.1 drift telemetry: metres slid and the longest chain of linked slides. */
  driftDistance: number;
  bestChain: number;
  /** Checkpoint Challenge gates cleared; other modes 0. */
  gates: number;
  /** Timer remaining at the finish (drift / checkpoint). */
  timeLeft: number;
  finished: boolean;
  reason: 'finish' | 'time' | 'ended' | 'fell' | 'none';
}

export interface SessionEvent {
  type: 'checkpoint' | 'finish' | 'driftBank' | 'collision' | 'reset' | 'lap' | 'countdown' | 'go' | 'offroadReset';
  index?: number;
  time?: number;
  amount?: number;
  result?: RunResult;
  text?: string;
}

export type SessionState = 'countdown' | 'running' | 'finished';

/** One recorded ground-support sample of the dev debug mode (?debug=1). */
export interface GroundDebugFrame {
  t: number;
  state: SessionState;
  x: number; y: number; z: number; vy: number;
  distanceM: number; s: number; lateral: number;
  groundedWheels: number; speedKmh: number; resets: number;
  /** Local ground height under the car's projected position. */
  groundBelow: number;
  pathLength: number;
  loadedChunks: number[];
  nextChunk: number;
  wheels: { height: number; nx: number; ny: number; nz: number; surface: string; onRoad: boolean; s: number; lateral: number; pathIndex: number; hint: number; grounded: boolean }[];
}

/** Ground-support diagnostics report (dev debug mode only). */
export interface GroundDebugReport {
  enabled: boolean;
  incidents: GroundDebugFrame[];
  recent: GroundDebugFrame[];
}

export interface SessionOptions {
  scene: THREE.Scene;
  mats: WorldMaterials;
  mode: GameMode;
  vehicleId: string;
  carConfig: CarConfig;
  weather: WeatherPreset;
  shadows: boolean;
  spotlights: boolean;
  transmission: 'auto' | 'manual';
  countdown?: boolean;
  seed?: number;
}

const _up = new THREE.Vector3();
const _f = createRoadFrame();

export class GameSession {
  readonly mode: GameMode;
  readonly spec: VehicleSpec;
  readonly world: RAPIER.World;
  readonly vehicle: VehiclePhysics;
  readonly car: CarVisual;
  private readonly contact: CarContactShadow;
  readonly roadWorld: RoadWorld | null = null;
  readonly arena: DriftArena | null = null;
  readonly path: RoadPath | null = null;

  state: SessionState = 'countdown';
  countdown = 2.4;
  timer = 0;
  s = 0;
  lateral = 0;
  progress = 0;
  distanceM = 0;
  topSpeedKmh = 0;
  resetCount = 0;
  finishReason: RunResult['reason'] = 'none';

  // Sprint
  splits: number[] = [];
  nextSplit = 0;

  // Drift
  score = 0;
  pending = 0;
  combo = 0;
  driftCount = 0;
  multiplier = 1;
  chainTime = 0;
  grace = 0;
  driftTimeLeft = DRIFT_DURATION;
  driftTimeTotal = 0;
  driftDistance = 0;
  bestChain = 0;
  chain = 0;
  slideActive = false;
  spinTime = 0;

  // Checkpoint Challenge
  checkpointTimeLeft = CHECKPOINT_START_TIME;
  checkpointGates = 0;
  nextCheckpointGate = 1;

  // Endless
  nextEndlessGate = 0;

  events: SessionEvent[] = [];
  /** Dev debug mode (?debug=1): records ground-support diagnostics. Off in normal play. */
  readonly groundDebugEnabled: boolean;
  private groundTrace: GroundDebugFrame[] = [];
  private groundIncidents: GroundDebugFrame[] = [];
  private groundTraceTick = 0;
  private lowSupport = 0;
  private incidentOpen = false;
  private accumulator = 0;
  private shiftUpEdge = false;
  private shiftDownEdge = false;
  private flipTimer = 0;
  private strengthTimer = 0;
  private weatherGrip = 1;
  /** Manual wiper override; null = automatic (wipers run when it snows). */
  wiperOverride: boolean | null = null;
  private lastGear = '';
  private lastSurface = '';
  private wasCountdown = true;
  private readonly scene: THREE.Scene;
  private readonly visualOpts: { shadows: boolean; spotlights: boolean };
  weather: WeatherPreset;
  private disposed = false;
  private offroadTimer = 0;

  constructor(opts: SessionOptions) {
    let debugParam = false;
    try {
      debugParam = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1';
    } catch {
      debugParam = false;
    }
    this.groundDebugEnabled = debugParam;
    this.mode = opts.mode;
    this.spec = getVehicle(opts.vehicleId);
    this.weather = opts.weather;
    this.weatherGrip = WEATHER_GRIP[opts.weather.id] ?? 1;
    this.scene = opts.scene;
    this.visualOpts = { shadows: opts.shadows, spotlights: opts.spotlights };
    this.world = new RAPIER.World({ x: 0, y: PHYSICS.gravity, z: 0 });
    this.world.timestep = PHYSICS.fixedDt;

    const isDrift = opts.mode === 'drift';
    if (isDrift) {
      this.arena = new DriftArena(opts.scene, this.world, opts.mats);
      this.path = null;
    } else {
      const endless = opts.mode === 'endless';
      this.path = endless ? buildEndlessPath(opts.seed ?? ENDLESS_SEED) : buildKaldvikPath();
      this.roadWorld = new RoadWorld(opts.scene, this.path, opts.mats, this.world, endless ? 'endless' : 'kaldvik', opts.seed ?? ENDLESS_SEED);
    }

    const spawn = this.spawnPoseAtStart();
    this.vehicle = new VehiclePhysics(this.world, this.spec, isDrift ? this.arena! : this.roadWorld!, spawn);
    this.vehicle.autoTransmission = opts.transmission === 'auto';
    this.vehicle.gripMultiplier = this.weatherGrip;
    this.car = new CarVisual(this.spec, opts.carConfig, { shadows: opts.shadows, spotlights: opts.spotlights });
    opts.scene.add(this.car.root);
    this.contact = new CarContactShadow(opts.scene);
    this.syncContactShadow();
    this.vehicle.onCollision = (intensity, x, y, z) => {
      this.events.push({ type: 'collision', amount: intensity });
      this.car.registerImpact(intensity, x, y, z);
    };

    const countdownEnabled = opts.countdown ?? true;
    if (!countdownEnabled) {
      this.state = 'running';
      this.countdown = 0;
    }
    this.refreshProjection(true);
    this.car.updateFromPhysics(this.vehicle, 0, false);
    this.syncContactShadow();
    this.events.push({ type: 'countdown', text: '3' });
  }

  private spawnPoseAtStart(): SpawnPose {
    if (this.mode === 'drift') {
      return { x: 0, y: PHYSICS.comHeight + 0.12, z: 36, yaw: 0 };
    }
    const path = this.path!;
    const startS = this.mode === 'endless' ? 8 : KALDVIK_START_S;
    path.frameAt(startS, _f);
    const y = (this.roadWorld?.heightAtSD(startS, 0) ?? _f.y) + 0.03;
    return { x: _f.x, y: y + PHYSICS.comHeight + 0.06, z: _f.z, yaw: _f.heading };
  }

  private spawnAtS(s: number, lateral = 0): SpawnPose {
    const path = this.path!;
    const sc = clamp(s, 4, path.length - 6);
    path.frameAt(sc, _f);
    const y = this.roadWorld!.heightAtSD(sc, lateral);
    return {
      x: _f.x + _f.rx * lateral,
      y: y + 0.03 + PHYSICS.comHeight + 0.08,
      z: _f.z + _f.rz * lateral,
      yaw: _f.heading,
    };
  }

  private refreshProjection(force = false): void {
    if (this.arena) {
      const p = this.vehicle.position;
      const r = Math.hypot(p.x, p.z);
      this.s = 0;
      this.lateral = r;
      this.progress = clamp(1 - r / ARENA_RADIUS, 0, 1);
      this.distanceM = this.vehicle.odometer;
      return;
    }
    const path = this.path!;
    const p = this.vehicle.position;
    // Continuity-aware projection: use the previous station as the tracking hint so the reported
    // distance, lateral offset and streaming position stay on the section the car is driving on,
    // even where the road passes close to an earlier section. `force` (spawn / reset) re-acquires
    // globally.
    const pr = path.project(p.x, p.z, force ? -1 : this.s);
    this.s = pr.s;
    this.lateral = pr.lateral;
    const startS = this.mode === 'endless' ? 8 : KALDVIK_START_S;
    if (this.mode === 'sprint' || this.mode === 'timetrial' || this.mode === 'checkpoint') {
      this.progress = clamp((this.s - startS) / (KALDVIK_FINISH_S - startS), 0, 1);
      this.distanceM = Math.max(0, this.s - startS);
    } else if (this.mode === 'endless') {
      this.distanceM = Math.max(0, this.s - startS);
      this.progress = (this.distanceM % 500) / 500;
    } else {
      this.distanceM = this.vehicle.odometer;
      this.progress = clamp(this.s / path.length, 0, 1);
    }
  }

  setTransmission(mode: 'auto' | 'manual'): void {
    this.vehicle.autoTransmission = mode === 'auto';
    if (mode === 'auto') {
      this.vehicle.manualShiftUpEdge = false;
      this.vehicle.manualShiftDownEdge = false;
    }
  }

  /** Call right before the simulation step that follows a key press. */
  queueShift(up: boolean, down: boolean): void {
    if (up) this.shiftUpEdge = true;
    if (down) this.shiftDownEdge = true;
  }

  /** Per-frame update: advances physics with a fixed timestep and handles rules. */
  update(dt: number, input: VehicleInput): void {
    if (this.disposed) return;
    const clamped = clamp(dt, 0, 0.1);
    this.accumulator += clamped;
    let steps = 0;
    const active = this.state === 'countdown' || this.state === 'running';
    const zero: VehicleInput = { throttle: 0, brake: 0, steer: input.steer, handbrake: 1 };
    while (this.accumulator >= PHYSICS.fixedDt && steps < PHYSICS.maxSubSteps + 2) {
      const h = PHYSICS.fixedDt;
      this.accumulator -= h;
      if (this.state === 'countdown') {
        this.countdown -= h;
        if (this.countdown <= 0) {
          this.countdown = 0;
          this.state = 'running';
          this.events.push({ type: 'go' });
        }
        // Hold the car on the line with the handbrake while the driver revs on the throttle
        // (both gearboxes: the clutch slips on launch once the countdown reaches GO).
        const revInput: VehicleInput = { ...zero, throttle: input.throttle };
        this.vehicle.step(h, revInput);
      } else if (this.state === 'running') {
        this.vehicle.step(h, input);
        this.timer += h;
        this.afterRunningStep(h);
      } else {
        // Finished: coast with brakes applied by the game.
        const brakeInput: VehicleInput = { throttle: 0, brake: 0.65, steer: input.steer * 0.4, handbrake: 0 };
        this.vehicle.step(h, brakeInput);
      }
      // Manual shift edges are consumed by the first physics step of the frame.
      this.vehicle.manualShiftUpEdge = this.shiftUpEdge;
      this.vehicle.manualShiftDownEdge = this.shiftDownEdge;
      this.shiftUpEdge = false;
      this.shiftDownEdge = false;
      steps++;
    }
    if (this.accumulator > PHYSICS.fixedDt * 3) this.accumulator = 0;
    if (this.groundDebugEnabled && this.mode !== 'drift') this.recordGroundDebug(clamped);

    // Lightweight per-frame checks
    if (this.state === 'running') {
      this.topSpeedKmh = Math.max(this.topSpeedKmh, this.vehicle.speedKmh);
      this.checkRecovery(clamped);
    }

    // Visual model follows physics once per rendered frame.
    this.car.updateFromPhysics(this.vehicle, clamped, this.wipersActive());
    this.syncContactShadow();
    this.refreshProjection();
    this.updateDriftFrame(clamped);

    // Gear/surface change events for UI flashes / audio
    const gear = this.vehicle.gearLabel;
    if (gear !== this.lastGear) this.lastGear = gear;
    const surf = this.vehicle.surface;
    if (surf !== this.lastSurface) this.lastSurface = surf;
    void active;
  }

  private afterRunningStep(h: number): void {
    // 5.1 drift scoring runs in every driving mode on the physics clock.
    const v = this.vehicle;
    const sliding = v.drifting && v.speedKmh > 14 && !v.airborne;
    const angle = Math.abs(wrapAngle(v.driftAngle));
    if (sliding) {
      if (!this.slideActive) { this.slideActive = true; this.chain++; this.spinTime = 0; }
      // Controlled angles score best (about 14-60 deg); a spin or a straight line earns little.
      const inWindow = angle >= 0.24 && angle <= 1.05;
      const angleFactor = inWindow ? 1 + 0.25 * Math.sin(((angle - 0.24) / 0.81) * Math.PI) : clamp((angle - 0.12) / 0.45, 0.06, 0.55);
      const speedFactor = clamp(v.speedKmh / 75, 0.42, 1.85);
      const spin = angle > 1.25;
      if (spin) this.spinTime += h; else this.spinTime = Math.max(0, this.spinTime - h * 2);
      const spinPenalty = spin ? 0.2 : 1;
      this.chainTime += h;
      this.grace = 0.85;
      this.multiplier = Math.min(8, 1 + Math.floor(this.chainTime / 1.25) + Math.min(2, Math.max(0, this.chain - 1)));
      this.pending += 62 * angleFactor * speedFactor * this.multiplier * spinPenalty * h;
      this.driftDistance += Math.abs(v.forwardSpeed) * h;
      this.driftTimeTotal += h;
      this.bestChain = Math.max(this.bestChain, this.chain);
      if (this.spinTime > 1.4) { this.slideActive = false; this.bankDrift(); }
    } else {
      this.slideActive = false;
      if (this.grace > 0) {
        this.grace -= h;
        if (this.grace <= 0) this.bankDrift();
      }
    }
    if (this.grace <= 0 && this.pending === 0) {
      this.chainTime = 0;
      this.multiplier = 1;
      if (!sliding) this.chain = 0;
    }
    if (this.mode === 'drift') {
      // Out-of-bounds safety inside the arena (should not trigger with barriers).
      const r = Math.hypot(this.vehicle.position.x, this.vehicle.position.z);
      if (r > ARENA_RADIUS + 14) this.reset('offroadReset');
    } else if (this.mode === 'checkpoint') {
      this.checkpointTimeLeft -= h;
      if (this.checkpointTimeLeft <= 0) {
        this.checkpointTimeLeft = 0;
        this.bankDrift();
        this.finish('time');
      }
    }
  }

  private bankDrift(): void {
    if (this.pending < 1) { this.pending = 0; this.grace = 0; this.chain = 0; this.slideActive = false; return; }
    const banked = Math.round(this.pending);
    this.score += banked;
    this.combo = Math.max(this.combo, banked);
    this.driftCount++;
    this.events.push({ type: 'driftBank', amount: banked });
    this.pending = 0;
    this.grace = 0;
    this.chainTime = 0;
    this.multiplier = 1;
    this.chain = 0;
    this.slideActive = false;
    this.spinTime = 0;
  }

  private updateDriftFrame(dt: number): void {
    if (this.mode !== 'drift' || this.state !== 'running') {
      if (this.mode === 'drift' && this.state === 'finished') this.bankDrift();
      return;
    }
    this.driftTimeLeft = Math.max(0, this.driftTimeLeft - dt);
    // If the car stops drifting while the grace timer is active, bank at frame level too (so the
    // HUD reacts immediately even if physics substeps are paused by a slow frame).
    if (this.driftTimeLeft <= 0) {
      this.bankDrift();
      this.finish('time');
    }
  }

  private finish(reason: RunResult['reason']): void {
    if (this.state === 'finished') return;
    this.state = 'finished';
    this.finishReason = reason;
    const result = this.buildResult(true, reason);
    this.events.push({ type: 'finish', result });
  }

  /** Force-finish the run (pause menu "End Run" / endless finish). */
  endRun(): void {
    if (this.state === 'finished') return;
    if (this.mode === 'sprint' && this.s < KALDVIK_FINISH_S) {
      // Ending early is allowed but flagged as incomplete.
      this.finish('ended');
      return;
    }
    this.finish('ended');
  }

  private buildResult(finished: boolean, reason: RunResult['reason']): RunResult {
    const startS = this.mode === 'endless' ? 8 : KALDVIK_START_S;
    const distance = this.mode === 'drift' ? this.vehicle.odometer : Math.max(0, this.s - startS);
    return {
      mode: this.mode, vehicleId: this.spec.id, weather: this.weather.id, time: this.timer, splits: [...this.splits],
      distanceM: distance, topSpeedKmh: this.topSpeedKmh, score: Math.round(this.score + this.pending),
      bestCombo: Math.round(Math.max(this.combo, this.pending)), driftCount: this.driftCount,
      driftDistance: this.driftDistance, bestChain: this.bestChain,
      gates: this.checkpointGates, timeLeft: this.mode === 'checkpoint' ? this.checkpointTimeLeft : this.driftTimeLeft,
      finished, reason,
    };
  }

  private checkRecovery(dt: number): void {
    const v = this.vehicle;
    if (this.mode === 'drift') {
      // Flip recovery only
      _up.set(0, 1, 0).applyQuaternion(v.quaternion);
      if (_up.y < 0.25 && v.speedKmh < 12) this.flipTimer += dt; else this.flipTimer = 0;
      if (this.flipTimer > 1.8) this.reset('offroadReset');
      return;
    }
    const path = this.path!;
    // Off-road and far outside the corridor
    if (Math.abs(this.lateral) > 34) this.offroadTimer += dt; else this.offroadTimer = 0;
    if (this.offroadTimer > 2.2) { this.reset('offroadReset'); return; }
    // Flipped or stuck upside down
    _up.set(0, 1, 0).applyQuaternion(v.quaternion);
    if (_up.y < 0.2 && v.speedKmh < 14) this.flipTimer += dt; else this.flipTimer = 0;
    if (this.flipTimer > 1.6) { this.reset('offroadReset'); return; }
    // Fell into the ravine / below the local ground. The test is relative to the ground surface at
    // the car's position: there is NO absolute world-altitude floor, because Endless Rally keeps
    // generating valid road far below the start altitude (a fixed limit caused reset loops).
    const ground = this.roadWorld!.heightAtSD(clamp(this.s, 0, path.length - 0.01), clamp(this.lateral, -40, 40));
    if (isBelowGroundRecovery(v.position.y, ground)) { this.reset('offroadReset'); return; }

    // Timed modes: sprint splits, checkpoint gates and the flying finish.
    if (this.mode === 'sprint' || this.mode === 'timetrial' || this.mode === 'checkpoint') {
      if (this.mode === 'sprint') {
        while (this.nextSplit < KALDVIK_SPLITS.length && this.s >= KALDVIK_SPLITS[this.nextSplit]) {
          this.splits.push(this.timer);
          this.events.push({ type: 'checkpoint', index: this.nextSplit, time: this.timer });
          this.nextSplit++;
        }
      } else if (this.mode === 'checkpoint') {
        while (this.nextCheckpointGate <= CHECKPOINT_COUNT && this.s >= KALDVIK_START_S + this.nextCheckpointGate * CHECKPOINT_SPACING) {
          const gate = this.nextCheckpointGate;
          this.checkpointGates++;
          this.checkpointTimeLeft = Math.min(CHECKPOINT_CAP, this.checkpointTimeLeft + CHECKPOINT_BONUS);
          this.events.push({ type: 'checkpoint', index: gate - 1, time: this.timer, amount: gate * CHECKPOINT_SPACING });
          this.nextCheckpointGate++;
        }
      }
      if (this.s >= KALDVIK_FINISH_S) this.finish('finish');
    } else if (this.mode === 'endless') {
      // Gate every 500 m of progress (first gate at 250 m).
      const gate = Math.floor((this.distanceM + 250) / 500);
      if (gate > this.nextEndlessGate && this.distanceM > 40) {
        this.nextEndlessGate = gate;
        this.events.push({ type: 'checkpoint', index: gate, time: this.timer, amount: gate * 500 });
      }
    } else if (this.mode === 'free') {
      const len = path.length;
      if (this.s > len - 22) {
        this.resetTo(this.spawnAtS(KALDVIK_START_S), 'lap');
      }
    }
  }

  /** Manual reset (R): place the car on the road at its current position. */
  reset(reason: 'manual' | 'offroadReset' = 'manual'): void {
    this.resetCount++;
    let sAt = this.s;
    if (this.mode === 'drift') {
      // Same path as a road reset: clears the substep accumulator, flip timer and projection so a
      // reset after a rollover cannot immediately re-trigger on the stale timer.
      this.resetTo({ x: 0, y: PHYSICS.comHeight + 0.14, z: 36, yaw: 0 }, reason === 'manual' ? 'reset' : 'offroadReset');
      return;
    }
    const path = this.path!;
    const minS = this.mode === 'endless' ? 6 : KALDVIK_START_S - 6;
    sAt = clamp(sAt, minS, Math.min(path.length - 14, this.mode === 'sprint' ? KALDVIK_FINISH_S : path.length - 14));
    if (Math.abs(this.lateral) > 12) sAt = clamp(sAt - 6, minS, path.length - 14);
    this.resetTo(this.spawnAtS(sAt, 0), reason === 'manual' ? 'reset' : 'offroadReset');
  }

  private resetTo(spawn: SpawnPose, eventType: 'reset' | 'offroadReset' | 'lap'): void {
    this.vehicle.resetTo(spawn);
    this.vehicle.gripMultiplier = this.weatherGrip;
    this.accumulator = 0;
    this.flipTimer = 0;
    this.offroadTimer = 0;
    this.grace = 0;
    this.chainTime = 0;
    this.multiplier = 1;
    this.refreshProjection(true);
    this.events.push({ type: eventType });
    void eventType;
  }

  /** Update weather grip multiplier when the weather changes. */
  setWeather(weather: WeatherPreset): void {
    this.weather = weather;
    this.weatherGrip = WEATHER_GRIP[weather.id] ?? 1;
    this.vehicle.gripMultiplier = this.weatherGrip;
    // A weather change returns the wipers to automatic (they run when it snows).
    this.wiperOverride = null;
  }

  /** Swap the visual model (garage paint/wheels) without touching physics. */
  replaceCar(config: CarConfig): void {
    if (this.disposed) return;
    if (this.car.root.parent) this.car.root.parent.remove(this.car.root);
    this.car.dispose();
    const next = new CarVisual(this.spec, config, this.visualOpts);
    this.scene.add(next.root);
    (this as { car: CarVisual }).car = next;
    next.updateFromPhysics(this.vehicle, 0, false);
    this.syncContactShadow();
  }

  /** Keeps the soft contact shadow decal under the car (visual only). */
  private syncContactShadow(): void {
    this.contact.update(this.vehicle, (x, z) => this.groundHeightAt(x, z));
  }

  /** Place the parked car at its static ride height for menu previews (no physics stepping). */
  settleForPreview(): void {
    for (let i = 0; i < 4; i++) {
      const w = this.vehicle.wheels[i];
      w.grounded = true;
      w.compression = 0.1;
      w.suspensionLength = PHYSICS.restLength - 0.1;
      w.steerAngle = 0;
      w.spinAngle = 0;
      w.surface = this.arena ? 'packed_snow' : 'packed_snow';
      w.contactNY = 1;
      w.contactNX = 0;
      w.contactNZ = 0;
      w.contactX = 0; w.contactY = 0; w.contactZ = 0;
    }
    this.vehicle.rpm = this.spec.engine.idleRpm;
    this.car.updateFromPhysics(this.vehicle, 0, false);
    this.syncContactShadow();
  }

  drainEvents(): SessionEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  /** Ground height used for camera collision, or undefined for the flat arena. */
  groundHeightAt(x: number, z: number): number {
    if (this.arena) return 0;
    const rw = this.roadWorld!;
    // Track from the session station so the camera stays on the car's road section.
    const pr = rw.path.project(x, z, this.s);
    const len = rw.path.length;
    return rw.heightAtSD(clamp(pr.s, 0, Math.max(0, len - 0.01)), clamp(pr.lateral, -98, 98));
  }

  private groundDebugFrame(): GroundDebugFrame {
    const v = this.vehicle;
    const rw = this.roadWorld;
    const len = this.path ? this.path.length : 0;
    const snap = v.groundSnapshot();
    return {
      t: Math.round(this.timer * 1000) / 1000, state: this.state,
      x: snap.x, y: snap.y, z: snap.z, vy: snap.vy,
      distanceM: this.distanceM, s: this.s, lateral: this.lateral, groundedWheels: snap.groundedWheels,
      speedKmh: v.speedKmh, resets: this.resetCount,
      groundBelow: rw ? rw.heightAtSD(clamp(this.s, 0, Math.max(0, len - 0.01)), clamp(this.lateral, -40, 40)) : 0,
      pathLength: len, loadedChunks: rw ? rw.loadedChunkIndices : [], nextChunk: rw ? rw.chunkCursor : -1,
      wheels: snap.wheels,
    };
  }

  /** Dev debug mode: sample the ground support at 10 Hz and keep an incident snapshot on loss of support. */
  private recordGroundDebug(dt: number): void {
    const v = this.vehicle;
    this.groundTraceTick++;
    const lost = v.groundedWheels === 0 && this.state === 'running';
    if (lost) this.lowSupport += dt; else this.lowSupport = 0;
    if (v.groundedWheels >= 2) this.incidentOpen = false;
    const due = this.groundTraceTick % 6 === 0 || lost;
    const frame = due ? this.groundDebugFrame() : null;
    if (frame) {
      this.groundTrace.push(frame);
      if (this.groundTrace.length > 240) this.groundTrace.shift();
    }
    const sinking = frame ? frame.y < frame.groundBelow - 1.2 : false;
    if (!this.incidentOpen && frame && ((lost && this.lowSupport >= 0.1) || sinking)) {
      this.incidentOpen = true;
      this.groundIncidents.push(frame);
      if (this.groundIncidents.length > 12) this.groundIncidents.shift();
    }
  }

  /** Ground-support diagnostics; empty unless the session runs in dev debug mode (?debug=1). */
  groundDebugReport(): GroundDebugReport {
    return {
      enabled: this.groundDebugEnabled,
      incidents: this.groundIncidents.map((f) => ({ ...f })),
      recent: this.groundTrace.slice(-30).map((f) => ({ ...f })),
    };
  }

  /** True when the wipers should run: manual override, else automatic in snowfall. */
  wipersActive(): boolean {
    return this.wiperOverride ?? this.weather.snowRate > 0.08;
  }

  /** Cycle the wiper switch: auto -> on -> off -> auto. Returns the new active state. */
  toggleWipers(): boolean {
    const cur = this.wipersActive();
    this.wiperOverride = cur ? false : true;
    return this.wiperOverride;
  }

  hudSurfaceName(): string {
    const w = this.vehicle.wheels;
    let surf = 'packed_snow';
    if (!this.vehicle.airborne) {
      // Use the most representative grounded wheel (prefer front wheels).
      surf = (w[0].grounded ? w[0].surface : w[1].grounded ? w[1].surface : w[2].grounded ? w[2].surface : w[3].surface);
    } else surf = this.vehicle.surface;
    return SURFACES[surf as keyof typeof SURFACES]?.name ?? 'Snow';
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.vehicle.dispose();
    this.car.dispose();
    this.contact.dispose();
    if (this.car.root.parent) this.car.root.parent.remove(this.car.root);
    if (this.roadWorld) this.roadWorld.dispose();
    if (this.arena) this.arena.dispose();
    try {
      this.world.free();
    } catch {
      // ignore
    }
    void this.strengthTimer;
    void this.wasCountdown;
  }
}
