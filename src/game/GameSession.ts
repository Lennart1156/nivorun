import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PHYSICS, SURFACES, WEATHER_GRIP } from '../config/physics';
import type { WeatherPreset } from '../config/weather';
import { getVehicle, type VehicleSpec } from '../config/vehicles';
import { regionFor, stageFinishS, stageSplitsFor, STAGE_START_S, type RegionId } from '../config/regions';
import type { CarSetup } from '../config/tuning';
import { defaultCarConfigs, type CarConfig } from '../core/Settings';
import { clamp, wrapAngle } from '../core/math';
import { VehiclePhysics, type SpawnPose, type VehicleInput } from '../physics/VehiclePhysics';
import { isBelowGroundRecovery } from '../physics/GroundRecovery';
import { CarVisual } from '../vehicles/CarModel';
import { GhostVisual } from '../vehicles/GhostVisual';
import { CarContactShadow } from './CarContactShadow';
import type { WorldMaterials } from './Textures';
import {
  KALDVIK_FINISH_S, KALDVIK_SPLITS, KALDVIK_START_S, RoadWorld, buildEndlessPath, buildKaldvikPath, buildRegionPath,
} from './RoadWorld';
import { ARENA_RADIUS, DriftArena } from './DriftArena';
import { createRoadFrame, type RoadPath } from './RoadPath';
import type { DifficultyId } from './Difficulty';
import { AIDriver, difficultyLabel, type AIDriverPose, type AIPersonalityId, type RacerObservation } from './AIDriver';
import { selectAIRoster } from './AIRoster';
import type { AITelemetry } from './AITelemetry';
import { PLAYER_GRID_SLOT, buildGridLayout, rankRacers, type RaceProgressState } from './Race';
import { GhostRecorder, ghostDeltaAt, ghostPoseAt, type GhostPose, type GhostRun } from './Ghost';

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
/** Race sessions use the same 48 m start line as the sprint stage for every mode (incl. endless races). */
export const RACE_START_S = KALDVIK_START_S;

export interface RaceOptions {
  /** Event definition id (career tracking). */
  eventId?: string;
  /** AI behaviour difficulty; never changes car physics. */
  difficulty: DifficultyId;
  /** Number of AI opponents on the grid. */
  opponents: number;
  /** Endless-road race distance in metres (0 = stage finish line). */
  distanceM?: number;
}

export interface RaceResultEntry {
  id: string;
  name: string;
  vehicleId: string;
  isPlayer: boolean;
  personality?: AIPersonalityId;
  position: number;
  /** Finishing time (s) when this racer crossed the line, else null. */
  time: number | null;
  finished: boolean;
  /** Metres left to the finish line for cars still on the road. */
  gapM: number;
}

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
  /** 6.0: no reset / recovery during the run (a clean lap can be saved as a ghost). */
  clean?: boolean;
  resets?: number;
  /** 6.0 competitive race fields (only set when AI opponents are on the grid). */
  race?: boolean;
  position?: number;
  totalRacers?: number;
  raceEntries?: RaceResultEntry[];
  eventId?: string;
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
  /** 6.0: competitive race with AI opponents. */
  race?: RaceOptions | null;
  /** 6.0: saved time-trial ghost to replay (visual only). */
  ghost?: GhostRun | null;
  /** Visual config used for the ghost model. */
  ghostConfig?: CarConfig | null;
  ghostsEnabled?: boolean;
  /** Personal best for the HUD (event record or lap record). */
  bestRecord?: number | null;
  eventName?: string | null;
  /** 7.0: world region for this session (default Kaldvik). */
  region?: RegionId;
  /** 7.0: player car race setup; AI cars always run the stock setup. */
  setup?: CarSetup | null;
}

interface Opponent {
  id: string;
  name: string;
  personalityId: AIPersonalityId;
  vehicleId: string;
  vehicle: VehiclePhysics;
  car: CarVisual;
  driver: AIDriver;
  telemetry: AIDriver['telemetry'];
  s: number;
  lateral: number;
  finished: boolean;
  finishTime: number | null;
  recoveryCount: number;
}

const opponentConfig = (spec: VehicleSpec, index: number): CarConfig => {
  const base = defaultCarConfigs()[spec.id];
  return {
    ...base,
    color: spec.paints[(index + 1) % spec.paints.length].id,
    finish: spec.finishes[index % spec.finishes.length],
    wheelStyle: spec.wheelStyles[(index + 1) % spec.wheelStyles.length]?.id ?? base.wheelStyle,
    wheelColor: spec.wheelColors[(index + 1) % spec.wheelColors.length]?.id ?? base.wheelColor,
    customColor: null,
  };
};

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

  // 6.0 competitive race
  readonly raceEnabled: boolean;
  readonly raceEventId: string | null;
  readonly raceFinishS: number;
  /** 7.0: world region, stage start / finish and split stations. */
  readonly region: RegionId;
  readonly stageStartS: number;
  readonly stageFinishS: number;
  readonly stageSplits: number[];
  /** HUD / pause header strings (region and event aware). */
  readonly modeName: string;
  readonly modeTag: string;
  readonly modeLocation: string;
  readonly bestRecord: number | null;
  readonly eventName: string | null;
  readonly opponents: Opponent[] = [];
  /** Reused per-step buffers for the AI layer (no array allocations in the physics loop). */
  private readonly racerObs: RacerObservation[] = [];
  private readonly aiInputs: VehicleInput[] = [];
  private raceDifficultyLabel = 'Medium';
  racePosition = 1;
  private readonly raceOptions: RaceOptions | null;
  private readonly raceCheckpointS: number[] = [];
  private raceNextCp = 0;
  private playerFinished = false;
  private playerFinishTime: number | null = null;
  private readonly sharedEvents: RAPIER.EventQueue;
  private readonly colliderIndex = new Map<number, number>();
  private readonly stepForces: { f: number; x: number; y: number; z: number }[] = [];

  // 6.0 ghost system (time trial only; visual playback + clean-run recording)
  readonly ghostRecorder: GhostRecorder | null = null;
  ghostEnabled = true;
  ghostActive = false;
  ghostDelta: number | null = null;
  private readonly ghostRun: GhostRun | null;
  private readonly ghostConfig: CarConfig | null;
  private ghostVisual: GhostVisual | null = null;
  private readonly ghostPose: GhostPose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, speed: 0, s: 0, done: false };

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
    this.sharedEvents = new RAPIER.EventQueue(true);
    this.raceOptions = opts.race ?? null;
    this.raceEnabled = !!this.raceOptions && this.raceOptions.opponents > 0;
    this.raceEventId = this.raceOptions?.eventId ?? null;
    this.bestRecord = opts.bestRecord ?? null;
    this.eventName = opts.eventName ?? null;
    this.ghostRun = opts.ghost ?? null;
    this.ghostConfig = opts.ghostConfig ?? null;
    this.ghostEnabled = opts.ghostsEnabled ?? true;
    this.ghostRecorder = opts.mode === 'timetrial' ? new GhostRecorder() : null;

    const isDrift = opts.mode === 'drift';
    const regionId: RegionId = opts.region ?? 'kaldvik';
    const region = regionFor(regionId);
    this.region = regionId;
    this.stageStartS = KALDVIK_START_S;
    this.stageFinishS = KALDVIK_FINISH_S;
    this.stageSplits = [...KALDVIK_SPLITS];
    if (isDrift) {
      this.arena = new DriftArena(opts.scene, this.world, opts.mats);
      this.path = null;
    } else {
      const endless = opts.mode === 'endless';
      const customStage = !endless && regionId !== 'kaldvik';
      this.path = endless
        ? buildEndlessPath(opts.seed ?? ENDLESS_SEED, regionId)
        : customStage ? buildRegionPath(regionId) : buildKaldvikPath();
      if (customStage) {
        this.stageStartS = region.startS;
        this.stageFinishS = stageFinishS(region, this.path.length);
        this.stageSplits = stageSplitsFor(region, this.path.length);
      }
      const worldMode = endless ? 'endless' : customStage ? 'stage' : 'kaldvik';
      this.roadWorld = new RoadWorld(opts.scene, this.path, opts.mats, this.world, worldMode, opts.seed ?? ENDLESS_SEED, regionId);
      // Fast-forwarded endless races need the path ahead even when no render frames run.
      if (endless && this.raceEnabled) this.roadWorld.ensurePathAhead(STAGE_START_S, 1600);
    }
    const baseInfo = MODE_INFO[opts.mode];
    if (regionId === 'kaldvik') {
      this.modeName = baseInfo.name;
      this.modeTag = baseInfo.tag;
      this.modeLocation = baseInfo.location;
    } else {
      const kind = opts.mode === 'endless' ? 'ENDURANCE' : opts.mode === 'timetrial' ? 'TIME ATTACK' : opts.mode === 'sprint' ? 'SPRINT' : baseInfo.name.toUpperCase();
      const dist = opts.mode === 'endless'
        ? Math.max(200, this.raceOptions?.distanceM || 3000)
        : Math.max(100, this.stageFinishS - this.stageStartS);
      this.modeName = opts.eventName ?? `${region.name} ${kind}`;
      this.modeTag = `${region.name.toUpperCase()} · ${kind} · ${(dist / 1000).toFixed(2)} KM`;
      this.modeLocation = `${region.name.toUpperCase()}, ${region.country.toUpperCase()}`;
    }
    this.raceFinishS = this.raceEnabled
      ? (opts.mode === 'endless' ? STAGE_START_S + Math.max(200, this.raceOptions?.distanceM || 3000) : this.stageFinishS)
      : 0;
    if (this.raceEnabled && this.mode === 'endless') {
      for (let d = 500; STAGE_START_S + d < this.raceFinishS - 50; d += 500) this.raceCheckpointS.push(STAGE_START_S + d);
    }

    const spawn = this.spawnPoseAtStart();
    this.vehicle = new VehiclePhysics(this.world, this.spec, isDrift ? this.arena! : this.roadWorld!, spawn, opts.setup ?? undefined);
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
    for (const h of this.vehicle.colliderHandles) this.colliderIndex.set(h, 0);
    if (this.raceEnabled) this.createOpponents(opts);
    if (this.ghostRun && this.ghostEnabled) this.ensureGhostVisual();

    const countdownEnabled = opts.countdown ?? true;
    if (this.raceEnabled) this.countdown = 3.2;
    if (!countdownEnabled) {
      this.state = 'running';
      this.countdown = 0;
    }
    this.refreshProjection(true);
    this.car.updateFromPhysics(this.vehicle, 0, false);
    this.syncContactShadow();
    this.events.push({ type: 'countdown', text: '3' });
  }

  private createOpponents(opts: SessionOptions): void {
    const ro = this.raceOptions!;
    const path = this.path!;
    const rw = this.roadWorld!;
    const count = Math.max(1, Math.min(9, ro.opponents));
    const grid = buildGridLayout(this.stageStartS, 1 + count, PLAYER_GRID_SLOT);
    this.stepForces.length = 1 + count;
    for (let i = 0; i < this.stepForces.length; i++) this.stepForces[i] = { f: 0, x: 0, y: 0, z: 0 };
    const dark = this.weather.sunIntensity < 1.25;
    // 6.1: roster chosen for the event surface (no rear-driven car as a snow filler).
    const roster = selectAIRoster(this.weather.id, count, ro.eventId ?? null);
    this.raceDifficultyLabel = difficultyLabel(ro.difficulty);
    for (let i = 0; i < count; i++) {
      const slot = grid.opponents[i];
      const meta = roster[i];
      const spec = getVehicle(meta.vehicleId);
      const pose = this.spawnAtS(slot.s, slot.lateral);
      const vehicle = new VehiclePhysics(this.world, spec, rw, pose);
      vehicle.autoTransmission = true;
      vehicle.gripMultiplier = this.weatherGrip;
      const cfg = opponentConfig(spec, i);
      const car = new CarVisual(spec, cfg, { shadows: false, spotlights: false, beamsOnly: true });
      car.headMode = dark ? 2 : 1;
      opts.scene.add(car.root);
      car.updateFromPhysics(vehicle, 0, false);
      const driver = new AIDriver(
        path, meta.personality, ro.difficulty, (opts.seed ?? 6000) + 137 + i * 911, slot.s,
        { maxSteerAngle: spec.maxSteerAngle, wheelbase: spec.wheelbase, trackHalfWidth: spec.trackWidth / 2, drivetrain: spec.drivetrain, roadHalfWidth: rw.halfWidth }, i * 1.73,
      );
      const id = `ai-${i}`;
      driver.racerId = id;
      driver.laneBiasOffset = slot.lateral >= 0 ? 0.3 : -0.3;
      const opp: Opponent = {
        id, name: i < roster.length ? meta.name : `${meta.name} ${i + 1}`,
        personalityId: meta.personality, vehicleId: meta.vehicleId, vehicle, car, driver, telemetry: driver.telemetry,
        s: slot.s, lateral: slot.lateral, finished: false, finishTime: null, recoveryCount: 0,
      };
      vehicle.onCollision = (intensity, x, y, z) => {
        car.registerImpact(intensity, x, y, z);
        // Count real impacts only (force above ~4800 N), not the continuous wheel contacts.
        if (intensity >= 0.2) opp.telemetry.addCollision(intensity);
      };
      for (const h of vehicle.colliderHandles) this.colliderIndex.set(h, i + 1);
      this.opponents.push(opp);
    }
  }

  private spawnPoseAtStart(): SpawnPose {
    if (this.mode === 'drift') {
      return { x: 0, y: PHYSICS.comHeight + 0.12, z: 36, yaw: 0 };
    }
    if (this.raceEnabled) {
      const grid = buildGridLayout(this.stageStartS, 1 + this.raceOptions!.opponents, PLAYER_GRID_SLOT);
      return this.spawnAtS(grid.player.s, grid.player.lateral);
    }
    const path = this.path!;
    const startS = this.mode === 'endless' ? 8 : this.stageStartS;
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
    const startS = this.startStation();
    if (this.mode === 'sprint' || this.mode === 'timetrial' || this.mode === 'checkpoint') {
      this.progress = clamp((this.s - startS) / (this.stageFinishS - startS), 0, 1);
      this.distanceM = Math.max(0, this.s - startS);
    } else if (this.mode === 'endless') {
      this.distanceM = Math.max(0, this.s - startS);
      this.progress = this.raceEnabled
        ? clamp(this.distanceM / Math.max(1, this.raceFinishS - startS), 0, 1)
        : (this.distanceM % 500) / 500;
    } else {
      this.distanceM = this.vehicle.odometer;
      this.progress = clamp(this.s / path.length, 0, 1);
    }
    if (this.raceEnabled) this.refreshRacePosition();
  }

  /** Start station used for progress / distance (race sessions always start at 48 m). */
  private startStation(): number {
    if (this.raceEnabled) return this.stageStartS;
    return this.mode === 'endless' ? 8 : this.stageStartS;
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
    if (this.raceEnabled && this.mode === 'endless') this.roadWorld?.ensurePathAhead(this.s, 900);
    this.accumulator += clamped;
    let steps = 0;
    const zero: VehicleInput = { throttle: 0, brake: 0, steer: input.steer, handbrake: 1 };
    while (this.accumulator >= PHYSICS.fixedDt && steps < PHYSICS.maxSubSteps + 2) {
      const h = PHYSICS.fixedDt;
      this.accumulator -= h;
      const inCountdown = this.state === 'countdown';
      if (inCountdown) {
        this.countdown -= h;
        if (this.countdown <= 0) {
          this.countdown = 0;
          this.state = 'running';
          this.events.push({ type: 'go' });
          if (this.mode === 'timetrial') { this.refreshProjection(); this.beginGhostRecording(); }
        }
        // Hold every car on the grid with the handbrake while the drivers rev on the throttle.
        const revInput: VehicleInput = { ...zero, throttle: input.throttle };
        if (this.raceEnabled) this.stepRaceFixed(h, revInput, true);
        else this.vehicle.step(h, revInput);
      } else if (this.state === 'running') {
        if (this.raceEnabled) {
          this.stepRaceFixed(h, input, false);
          this.timer += h;
          this.refreshProjection();
          this.checkOpponentFinish();
          this.refreshRacePosition();
          this.afterRunningStep(h);
        } else {
          this.vehicle.step(h, input);
          this.timer += h;
          if (this.mode === 'timetrial') { this.refreshProjection(); this.recordGhostStep(); }
          this.afterRunningStep(h);
        }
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

    // Visual models follow physics once per rendered frame.
    this.car.updateFromPhysics(this.vehicle, clamped, this.wipersActive());
    for (const opp of this.opponents) {
      opp.car.updateFromPhysics(opp.vehicle, clamped, this.wipersActive());
      opp.car.setAtmosphere(this.car.beamAtmo);
    }
    this.syncContactShadow();
    this.refreshProjection();
    this.updateDriftFrame(clamped);
    this.updateGhostFrame(clamped);

    // Gear/surface change events for UI flashes / audio
    const gear = this.vehicle.gearLabel;
    if (gear !== this.lastGear) this.lastGear = gear;
    const surf = this.vehicle.surface;
    if (surf !== this.lastSurface) this.lastSurface = surf;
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
    if (this.raceEnabled) {
      if (reason === 'finish') {
        this.playerFinished = true;
        this.playerFinishTime = this.timer;
      }
      this.refreshRacePosition();
    }
    if (this.mode === 'timetrial' && this.ghostRecorder) {
      this.ghostRecorder.finish(this.timer, this.vehicle.position, this.vehicle.quaternion, this.vehicle.forwardSpeed, this.s);
    }
    const result = this.buildResult(true, reason);
    this.events.push({ type: 'finish', result });
  }

  /** Force-finish the run (pause menu "End Run" / endless finish). */
  endRun(): void {
    if (this.state === 'finished') return;
    if (this.mode === 'sprint' && this.s < this.stageFinishS) {
      // Ending early is allowed but flagged as incomplete.
      this.finish('ended');
      return;
    }
    this.finish('ended');
  }

  private buildResult(finished: boolean, reason: RunResult['reason']): RunResult {
    const startS = this.startStation();
    const distance = this.mode === 'drift' ? this.vehicle.odometer : Math.max(0, this.s - startS);
    const clean = finished && reason === 'finish' && this.resetCount === 0;
    const base: RunResult = {
      mode: this.mode, vehicleId: this.spec.id, weather: this.weather.id, time: this.timer, splits: [...this.splits],
      distanceM: distance, topSpeedKmh: this.topSpeedKmh, score: Math.round(this.score + this.pending),
      bestCombo: Math.round(Math.max(this.combo, this.pending)), driftCount: this.driftCount,
      driftDistance: this.driftDistance, bestChain: this.bestChain,
      gates: this.checkpointGates, timeLeft: this.mode === 'checkpoint' ? this.checkpointTimeLeft : this.driftTimeLeft,
      finished, reason, clean, resets: this.resetCount,
    };
    if (this.raceEnabled) {
      const entries = this.buildRaceClassification();
      const me = entries.find((e) => e.isPlayer);
      base.race = true;
      base.position = me ? me.position : this.racePosition;
      base.totalRacers = entries.length;
      base.raceEntries = entries;
      if (this.raceEventId) base.eventId = this.raceEventId;
    }
    return base;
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
        while (this.nextSplit < this.stageSplits.length && this.s >= this.stageSplits[this.nextSplit]) {
          this.splits.push(this.timer);
          this.events.push({ type: 'checkpoint', index: this.nextSplit, time: this.timer });
          this.nextSplit++;
        }
      } else if (this.mode === 'checkpoint') {
        while (this.nextCheckpointGate <= CHECKPOINT_COUNT && this.s >= this.stageStartS + this.nextCheckpointGate * CHECKPOINT_SPACING) {
          const gate = this.nextCheckpointGate;
          this.checkpointGates++;
          this.checkpointTimeLeft = Math.min(CHECKPOINT_CAP, this.checkpointTimeLeft + CHECKPOINT_BONUS);
          this.events.push({ type: 'checkpoint', index: gate - 1, time: this.timer, amount: gate * CHECKPOINT_SPACING });
          this.nextCheckpointGate++;
        }
      }
      if (this.s >= this.stageFinishS) this.finish('finish');
    } else if (this.mode === 'endless') {
      if (this.raceEnabled) {
        // Competitive long-distance race: checkpoints every 500 m and a real finish line.
        while (this.raceNextCp < this.raceCheckpointS.length && this.s >= this.raceCheckpointS[this.raceNextCp]) {
          this.splits.push(this.timer);
          this.events.push({ type: 'checkpoint', index: this.raceNextCp, time: this.timer, amount: this.raceCheckpointS[this.raceNextCp] - STAGE_START_S });
          this.raceNextCp++;
        }
        if (this.s >= this.raceFinishS) this.finish('finish');
      } else {
        // Gate every 500 m of progress (first gate at 250 m).
        const gate = Math.floor((this.distanceM + 250) / 500);
        if (gate > this.nextEndlessGate && this.distanceM > 40) {
          this.nextEndlessGate = gate;
          this.events.push({ type: 'checkpoint', index: gate, time: this.timer, amount: gate * 500 });
        }
      }
    } else if (this.mode === 'free') {
      const len = path.length;
      if (this.s > len - 22) {
        this.resetTo(this.spawnAtS(this.stageStartS), 'lap');
      }
    }
  }

  /** Manual reset (R): place the car on the road at its current position. */
  reset(reason: 'manual' | 'offroadReset' = 'manual'): void {
    this.resetCount++;
    // A reset teleport means the lap is no longer a clean ghost run.
    if (this.mode === 'timetrial') this.ghostRecorder?.markDirty();
    let sAt = this.s;
    if (this.mode === 'drift') {
      // Same path as a road reset: clears the substep accumulator, flip timer and projection so a
      // reset after a rollover cannot immediately re-trigger on the stale timer.
      this.resetTo({ x: 0, y: PHYSICS.comHeight + 0.14, z: 36, yaw: 0 }, reason === 'manual' ? 'reset' : 'offroadReset');
      return;
    }
    const path = this.path!;
    const minS = this.mode === 'endless' ? 6 : this.stageStartS - 6;
    sAt = clamp(sAt, minS, Math.min(path.length - 14, this.mode === 'sprint' ? this.stageFinishS : path.length - 14));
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

  // ------------------------------------------------------------------ 6.0 AI race layer

  private opponentPose(opp: Opponent): AIDriverPose {
    const v = opp.vehicle;
    return {
      x: v.position.x, z: v.position.z,
      fx: v.forward.x, fz: v.forward.z,
      rx: v.right.x, rz: v.right.z,
      forwardSpeed: v.forwardSpeed,
      sideSpeed: v.velocity.x * v.right.x + v.velocity.z * v.right.z,
      driftAngle: v.driftAngle,
      yawRate: v.angularVelocity.y,
      upY: v.up.y,
      nitroFuel: v.nitroFuel,
    };
  }

  /** Fill the reusable observation buffer (no per-step allocation). */
  private buildRacerObservations(): RacerObservation[] {
    const obs = this.racerObs;
    obs.length = 0;
    obs.push({ id: 'player', s: this.s, lateral: this.lateral, speed: this.vehicle.forwardSpeed });
    for (const opp of this.opponents) obs.push({ id: opp.id, s: opp.s, lateral: opp.lateral, speed: opp.vehicle.forwardSpeed });
    return obs;
  }

  private recoverOpponent(opp: Opponent, sAt: number): void {
    const path = this.path!;
    const s = clamp(sAt, 6, Math.max(8, path.length - 14));
    const pose = this.spawnAtS(s, 0);
    opp.vehicle.resetTo(pose);
    opp.vehicle.gripMultiplier = this.weatherGrip;
    opp.driver.onRecovered(s);
    opp.s = s;
    opp.lateral = 0;
    opp.recoveryCount++;
  }

  /** Prepare forces for every car, step the shared Rapier world once, dispatch contacts, finish. */
  private stepRaceFixed(h: number, playerInput: VehicleInput, countdown: boolean): void {
    const observations = this.buildRacerObservations();
    const aiInputs = this.aiInputs;
    aiInputs.length = 0;
    for (const opp of this.opponents) {
      // The driver skips its own entry (racerId) inside the shared observation list.
      const out = opp.driver.update(h, this.opponentPose(opp), observations, this.weatherGrip, !countdown);
      if (!countdown && out.wantsRecovery) this.recoverOpponent(opp, out.s);
      aiInputs.push(out.input);
    }
    this.vehicle.prepareStep(h, playerInput);
    for (let i = 0; i < this.opponents.length; i++) this.opponents[i].vehicle.prepareStep(h, aiInputs[i]);
    this.world.step(this.sharedEvents);
    const forces = this.stepForces;
    for (const f of forces) f.f = 0;
    this.sharedEvents.drainContactForceEvents((ev) => {
      const f = ev.totalForceMagnitude();
      const h1 = ev.collider1();
      const h2 = ev.collider2();
      const i1 = this.colliderIndex.get(h1);
      const i2 = this.colliderIndex.get(h2);
      if (i1 !== undefined && f > forces[i1].f) {
        const c = i1 === 0 ? this.vehicle.collider.translation() : this.opponents[i1 - 1].vehicle.collider.translation();
        forces[i1].f = f; forces[i1].x = c.x; forces[i1].y = c.y; forces[i1].z = c.z;
      }
      if (i2 !== undefined && f > forces[i2].f) {
        const c = i2 === 0 ? this.vehicle.collider.translation() : this.opponents[i2 - 1].vehicle.collider.translation();
        forces[i2].f = f; forces[i2].x = c.x; forces[i2].y = c.y; forces[i2].z = c.z;
      }
    });
    this.vehicle.applyCollision(h, forces[0].f, forces[0].x, forces[0].y, forces[0].z);
    this.vehicle.finishSharedStep();
    for (let i = 0; i < this.opponents.length; i++) {
      const opp = this.opponents[i];
      const f = forces[i + 1];
      opp.vehicle.applyCollision(h, f.f, f.x, f.y, f.z);
      opp.vehicle.finishSharedStep();
    }
  }

  /** Update every AI road station after the world step and record opponents crossing the line. */
  private checkOpponentFinish(): void {
    if (!this.raceEnabled || !this.path) return;
    const path = this.path;
    for (const opp of this.opponents) {
      if (opp.finished) continue;
      const pr = path.project(opp.vehicle.position.x, opp.vehicle.position.z, opp.driver.s);
      opp.s = pr.s;
      opp.lateral = pr.lateral;
      opp.driver.s = pr.s;
      if (pr.s >= this.raceFinishS) {
        opp.finished = true;
        opp.finishTime = this.timer;
        opp.driver.markFinished(this.timer);
      }
    }
  }

  private raceStates(): RaceProgressState[] {
    const states: RaceProgressState[] = [
      { id: 'player', s: this.s, finished: this.playerFinished, finishTime: this.playerFinishTime },
    ];
    for (const opp of this.opponents) {
      states.push({ id: opp.id, s: opp.s, finished: opp.finished, finishTime: opp.finishTime });
    }
    return states;
  }

  /** Recompute the player's live race position from real road progress / finishing times. */
  private refreshRacePosition(): void {
    if (!this.raceEnabled) return;
    const ranked = rankRacers(this.raceStates());
    const me = ranked.find((r) => r.id === 'player');
    this.racePosition = me ? me.position : ranked.length;
  }

  /** Actual classification built from every racer's road progress and finish time. */
  private buildRaceClassification(): RaceResultEntry[] {
    const ranked = rankRacers(this.raceStates());
    return ranked.map((r) => {
      if (r.id === 'player') {
        return {
          id: 'player', name: 'YOU', vehicleId: this.spec.id, isPlayer: true,
          position: r.position, time: r.finished ? r.finishTime : null, finished: r.finished,
          gapM: r.finished ? 0 : Math.max(0, this.raceFinishS - Math.min(r.s, this.raceFinishS)),
        };
      }
      const opp = this.opponents.find((o) => o.id === r.id)!;
      return {
        id: opp.id, name: opp.name, vehicleId: opp.vehicleId, isPlayer: false, personality: opp.personalityId,
        position: r.position, time: r.finished ? r.finishTime : null, finished: r.finished,
        gapM: r.finished ? 0 : Math.max(0, this.raceFinishS - Math.min(r.s, this.raceFinishS)),
      };
    });
  }

  get totalRacers(): number {
    return this.opponents.length + 1;
  }

  /** True once the player crossed the finish line of a competitive race. */
  get playerHasFinished(): boolean {
    return this.playerFinished;
  }

  /** Lightweight ghost diagnostics for the debug overlay and automated checks. */
  getGhostDebug(): Record<string, unknown> {
    return {
      active: this.ghostActive, enabled: this.ghostEnabled, delta: this.ghostDelta,
      hasRecording: !!this.ghostRun, recording: this.mode === 'timetrial' ? (this.ghostRecorder?.sampleCount ?? 0) : 0,
      clean: this.ghostRecorder?.isClean ?? false, time: this.ghostRun?.time ?? null,
      visible: this.ghostVisual?.root.visible ?? false,
      x: this.ghostVisual?.root.position.x ?? null, y: this.ghostVisual?.root.position.y ?? null, z: this.ghostVisual?.root.position.z ?? null,
      samples: this.ghostRun?.samples.length ?? 0,
    };
  }

  /** Public live standings snapshot (debug / results / tests). */
  getRaceClassification(): RaceResultEntry[] {
    return this.raceEnabled ? this.buildRaceClassification() : [];
  }

  /**
   * NIVORUN 6.1 AI performance diagnostics: real per-driver statistics sampled from the physics
   * steps (speed vs plan, throttle/brake, corner speeds, off-road, collisions, recoveries, nitro,
   * progress, finish time). Used by tests and benchmarks; never shown during normal play.
   */
  getAITelemetry(): AITelemetry[] {
    const startS = this.startStation();
    return this.opponents.map((opp) => opp.telemetry.report(
      { name: opp.name, personality: opp.personalityId, vehicleId: opp.vehicleId, difficulty: this.raceDifficultyLabel },
      Math.max(0, opp.s - startS), opp.finished ? opp.finishTime : null, opp.driver.recoveryCount, opp.driver.mistakeCount,
    ));
  }

  raceCheckpointTotal(): number {
    return this.raceEnabled && this.mode === 'endless' ? this.raceCheckpointS.length : this.stageSplits.length;
  }

  raceCheckpointCleared(): number {
    return this.splits.length;
  }

  // ------------------------------------------------------------------ 6.0 ghost system

  private beginGhostRecording(): void {
    if (!this.ghostRecorder) return;
    this.ghostRecorder.reset();
    this.ghostRecorder.record(0, this.vehicle.position, this.vehicle.quaternion, this.vehicle.forwardSpeed, this.s);
  }

  private recordGhostStep(): void {
    this.ghostRecorder?.record(this.timer, this.vehicle.position, this.vehicle.quaternion, this.vehicle.forwardSpeed, this.s);
  }

  /** Finalise the recording of a clean finished lap (returns null for dirty / interrupted runs). */
  finalizeGhostRun(): GhostRun | null {
    if (!this.ghostRecorder) return null;
    const clean = this.state === 'finished' && this.finishReason === 'finish' && this.resetCount === 0;
    return this.ghostRecorder.finalize(this.spec.id, clean);
  }

  setGhostEnabled(enabled: boolean): void {
    this.ghostEnabled = enabled;
    if (!enabled) {
      this.ghostVisual?.setVisible(false);
      this.ghostActive = false;
      this.ghostDelta = null;
    } else if (this.ghostRun) {
      this.ensureGhostVisual();
    }
  }

  private ensureGhostVisual(): void {
    if (this.ghostVisual || !this.ghostRun || this.mode !== 'timetrial') return;
    const spec = getVehicle(this.ghostRun.vehicleId);
    const cfg = this.ghostConfig ?? defaultCarConfigs()[spec.id] ?? this.spec as unknown as CarConfig;
    this.ghostVisual = new GhostVisual(spec, cfg);
    this.ghostVisual.setVisible(false);
    this.scene.add(this.ghostVisual.root);
  }

  /** Move the translucent ghost along its deterministic interpolated trajectory (visual only). */
  private updateGhostFrame(dt: number): void {
    if (this.mode !== 'timetrial' || !this.ghostRun) {
      this.ghostActive = false;
      this.ghostDelta = null;
      return;
    }
    if (!this.ghostEnabled || this.state === 'countdown') {
      this.ghostVisual?.setVisible(false);
      this.ghostActive = false;
      this.ghostDelta = null;
      return;
    }
    this.ensureGhostVisual();
    if (!this.ghostVisual) return;
    this.ghostActive = true;
    this.ghostVisual.setVisible(true);
    const pose = ghostPoseAt(this.ghostRun, this.timer, this.ghostPose);
    this.ghostVisual.applyPose(pose, dt);
    this.ghostDelta = ghostDeltaAt(this.ghostRun, this.s, this.timer);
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
    return this.wiperOverride ?? (this.weather.snowRate > 0.08 || (this.weather.rainRate ?? 0) > 0.1);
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
    for (const opp of this.opponents) {
      opp.vehicle.dispose();
      opp.car.dispose();
      if (opp.car.root.parent) opp.car.root.parent.remove(opp.car.root);
    }
    this.opponents.length = 0;
    this.vehicle.dispose();
    this.car.dispose();
    this.contact.dispose();
    if (this.car.root.parent) this.car.root.parent.remove(this.car.root);
    if (this.ghostVisual) { this.ghostVisual.dispose(); this.ghostVisual = null; }
    if (this.roadWorld) this.roadWorld.dispose();
    if (this.arena) this.arena.dispose();
    try {
      this.sharedEvents.free();
    } catch {
      // ignore
    }
    try {
      this.world.free();
    } catch {
      // ignore
    }
    void this.strengthTimer;
    void this.wasCountdown;
  }
}
