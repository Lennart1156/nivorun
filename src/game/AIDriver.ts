/**
 * NIVORUN 6.0 AI racing drivers.
 *
 * Each opponent is a real VehiclePhysics car driven by a controller that reads the generated
 * RoadPath: it plans corner speeds from road curvature and surface grip, brakes before tight
 * bends, accelerates on straights, follows the road with pure-pursuit steering, reacts to nearby
 * cars and makes overtaking decisions. Personalities and difficulty change behaviour (planning,
 * precision, mistakes, aggression, avoidance), never engine torque or tyre grip.
 *
 * The controller is deterministic for a given seed and updates its strategy at 10 Hz while
 * steering/speed inputs are refreshed every physics step.
 */
import { Rng, clamp } from '../core/math';
import { SURFACES } from '../config/physics';
import { DIFFICULTY_ORDER, difficultyProfile, type DifficultyId, type DifficultyProfile } from './Difficulty';
import { ROAD_HALF_WIDTH, createRoadFrame, type RoadFrame, type RoadPath, type RoadProjection } from './RoadPath';
import type { VehicleInput } from '../physics/VehicleTypes';

export type AIPersonalityId = 'balanced' | 'aggressive' | 'technical' | 'beginner';

export interface AIPersonality {
  id: AIPersonalityId;
  name: string;
  /** Straight-line speed the driver aims for (m/s) before difficulty scaling. */
  speedCap: number;
  /** Cornering grip the driver dares to use (behaviour, not physics grip). */
  cornerGrip: number;
  /** Planned braking deceleration (m/s^2). Higher = later braking. */
  brakeDecel: number;
  /** 0..1: how readily the driver commits to overtakes and drives close. */
  aggression: number;
  /** 0..1: steering / line precision. */
  precision: number;
  /** Base probability of a minor mistake per 10 Hz decision. */
  mistakeRate: number;
  /** Steering response (1/s) — technical drivers are smoother, beginners more hesitant. */
  steerResponse: number;
  /** How far ahead the driver plans corners. */
  lookahead: number;
  /** Preferred lateral lane offset on a clear road (m). */
  laneBias: number;
  /** 0..1: how often the driver uses nitro on a clear straight. */
  nitroUse: number;
}

export const AI_PERSONALITIES: Record<AIPersonalityId, AIPersonality> = {
  balanced: {
    id: 'balanced', name: 'Balanced Driver', speedCap: 42, cornerGrip: 0.92, brakeDecel: 6.6,
    aggression: 0.45, precision: 0.88, mistakeRate: 0.006, steerResponse: 12, lookahead: 1.0, laneBias: 0.15, nitroUse: 0.35,
  },
  aggressive: {
    id: 'aggressive', name: 'Aggressive Driver', speedCap: 44, cornerGrip: 0.9, brakeDecel: 8.0,
    aggression: 0.95, precision: 0.8, mistakeRate: 0.012, steerResponse: 19, lookahead: 0.82, laneBias: 0.05, nitroUse: 0.9,
  },
  technical: {
    id: 'technical', name: 'Technical Driver', speedCap: 42, cornerGrip: 0.98, brakeDecel: 6.2,
    aggression: 0.3, precision: 0.97, mistakeRate: 0.003, steerResponse: 8.5, lookahead: 1.12, laneBias: 0.25, nitroUse: 0.2,
  },
  beginner: {
    id: 'beginner', name: 'Beginner Driver', speedCap: 35, cornerGrip: 0.74, brakeDecel: 4.4,
    aggression: 0.12, precision: 0.52, mistakeRate: 0.03, steerResponse: 6, lookahead: 0.72, laneBias: 0, nitroUse: 0,
  },
};

export const AI_PERSONALITY_ORDER: AIPersonalityId[] = ['balanced', 'aggressive', 'technical', 'beginner'];

/** Behaviour profile: personality merged with the difficulty settings (no physics changes). */
export interface AIProfile extends AIPersonality {
  personalityId: AIPersonalityId;
  difficulty: DifficultyProfile;
  /** From the difficulty profile: reaction quality and car-avoidance reliability (0..1). */
  avoidance: number;
  reaction: number;
}

export function createAIProfile(personalityId: AIPersonalityId, difficulty: DifficultyId): AIProfile {
  const p = AI_PERSONALITIES[personalityId] ?? AI_PERSONALITIES.balanced;
  const d = difficultyProfile(difficulty);
  return {
    ...p,
    personalityId: p.id,
    difficulty: d,
    avoidance: d.avoidance,
    reaction: d.reaction,
    // Difficulty scales behaviour values only. Technical / balanced drivers benefit most from
    // reading the road accurately, while beginners keep a lower cornering limit.
    speedCap: p.speedCap * d.pace,
    cornerGrip: p.cornerGrip * d.cornerUse,
    brakeDecel: p.brakeDecel * (0.8 + 0.2 * d.planning),
    precision: p.precision * d.planning,
    mistakeRate: p.mistakeRate * d.mistakes,
    lookahead: p.lookahead * (0.82 + 0.18 * d.planning),
  };
}

/** Highest lateral offset a car may aim for (centre line ± this, stays inside the carriageway). */
export const AI_LATERAL_LIMIT = ROAD_HALF_WIDTH - 1.35;

/** Safe corner speed (m/s) for a bend of signed curvature (1/m) on a surface with friction mu. */
export function cornerSpeed(
  curvature: number,
  surfaceMu: number,
  weatherGrip: number,
  profile: Pick<AIProfile, 'cornerGrip'>,
): number {
  const k = Math.max(Math.abs(curvature), 0.0007);
  const latAccel = 9.81 * Math.max(0.1, surfaceMu) * clamp(weatherGrip, 0.5, 1.15) * profile.cornerGrip;
  return Math.sqrt(latAccel / k);
}

/** Straight-line speed target for a profile, scaled slightly by available grip. */
export function straightSpeed(profile: AIProfile, surfaceMu: number, weatherGrip: number): number {
  const gripScale = 0.86 + 0.14 * clamp((surfaceMu * weatherGrip) / 0.52, 0.4, 1.15);
  return profile.speedCap * gripScale;
}

export interface SpeedPlan {
  targetSpeed: number;
  straightAhead: boolean;
  maxCurvatureAhead: number;
  brakeDistance: number;
  maxStraight: number;
}

const _planFrame: RoadFrame = createRoadFrame();

/**
 * Plan the speed the driver should hold now. Scans the generated road ahead for curvature and
 * computes, for each corner, the highest current speed from which the driver can still brake down
 * to the corner speed (v = sqrt(vCorner^2 + 2 * decel * distance)). The tightest limit wins.
 */
export function planTargetSpeed(
  path: RoadPath,
  s: number,
  surfaceMu: number,
  weatherGrip: number,
  profile: AIProfile,
  frame: RoadFrame = _planFrame,
): SpeedPlan {
  const maxStraight = straightSpeed(profile, surfaceMu, weatherGrip);
  const horizon = 135 * profile.lookahead * (0.72 + 0.28 * profile.difficulty.planning);
  const decel = profile.brakeDecel * (0.8 + 0.2 * profile.difficulty.planning);
  const len = path.length;
  let target = maxStraight;
  let brakeDistance = 0;
  let maxCurvAhead = 0;
  for (let d = 3; d <= horizon; d += 5) {
    const at = clamp(s + d, 0, Math.max(0, len - 0.01));
    path.frameAt(at, frame);
    const k = Math.abs(frame.curvature);
    maxCurvAhead = Math.max(maxCurvAhead, k);
    const surfMu = SURFACES[frame.surface]?.mu ?? surfaceMu;
    const vCorner = cornerSpeed(k, surfMu, weatherGrip, profile);
    const allowed = Math.sqrt(vCorner * vCorner + 2 * decel * Math.max(0, d - 2));
    if (allowed < target) {
      target = allowed;
      brakeDistance = d;
    }
  }
  // A small safety margin, tighter for precise drivers.
  target *= 0.94 + 0.06 * profile.precision;
  const straightAhead = maxCurvAhead < 0.008;
  return {
    targetSpeed: clamp(target, 6, maxStraight),
    straightAhead,
    maxCurvatureAhead: maxCurvAhead,
    brakeDistance,
    maxStraight,
  };
}

/**
 * Pure-pursuit steering input (+1 = left, -1 = right). The physical steering angle falls with
 * speed, so the same speed factor is used here to convert the desired wheel angle to an input.
 */
export function computePurePursuitSteer(
  px: number, pz: number,
  fx: number, fz: number,
  rx: number, rz: number,
  tx: number, tz: number,
  forwardSpeed: number,
  maxSteerAngle: number,
  wheelbase: number,
  lookahead: number,
  yawRate: number,
  damping: number,
): number {
  const dx = tx - px;
  const dz = tz - pz;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.25) return 0;
  const relForward = dx * fx + dz * fz;
  const relRight = dx * rx + dz * rz;
  const alpha = Math.atan2(relRight, relForward);
  const speedAbs = Math.abs(forwardSpeed);
  const L = Math.max(2.5, lookahead);
  // Kinematic bicycle steering angle to reach the lookahead point.
  const desiredAngle = Math.atan((2 * wheelbase * Math.sin(alpha)) / L);
  const steerSpeedFactor = 1 - 0.58 * clamp((speedAbs - 9) / (55 - 9), 0, 1);
  const effectiveMax = Math.max(0.08, maxSteerAngle * steerSpeedFactor);
  const raw = -desiredAngle / effectiveMax - yawRate * damping;
  return clamp(raw, -1, 1);
}

export interface RacerObservation {
  id: string;
  s: number;
  lateral: number;
  /** Signed forward speed (m/s). */
  speed: number;
}

export interface AvoidanceDecision {
  targetLateral: number;
  speedCap: number;
  overtaking: boolean;
  blockedBy: string | null;
}

/**
 * React to nearby cars. Looks for the nearest car ahead in the same lane, picks a free side
 * (left or right inside the carriageway), commits to the pass when the lane is clear and the
 * driver's personality supports it, otherwise follows at a safe distance. Cars alongside push the
 * target line away so cars do not steer into each other.
 */
export function decideAvoidance(
  self: RacerObservation,
  others: RacerObservation[],
  profile: Pick<AIProfile, 'aggression' | 'avoidance' | 'reaction' | 'laneBias'>,
  lateralLimit = AI_LATERAL_LIMIT,
): AvoidanceDecision {
  const limit = Math.max(0.8, lateralLimit);
  let targetLateral = clamp(profile.laneBias, -limit, limit);
  let speedCap = Infinity;
  let overtaking = false;
  let blockedBy: string | null = null;

  // 1) Side-by-side safety: if another car is within car-length range, open a lane gap first.
  for (const o of others) {
    if (o.id === self.id) continue;
    const ds = o.s - self.s;
    const dlat = o.lateral - self.lateral;
    if (Math.abs(ds) < 7.2 && Math.abs(dlat) < 2.45) {
      const away = dlat >= 0 ? -1 : 1;
      targetLateral = clamp(self.lateral + away * 1.75, -limit, limit);
    }
  }

  // 2) Nearest car ahead that overlaps our planned line.
  let leader: RacerObservation | null = null;
  let leaderGap = Infinity;
  for (const o of others) {
    if (o.id === self.id) continue;
    const ds = o.s - self.s;
    if (ds <= 1.0 || ds > 52) continue;
    const dlat = Math.abs(o.lateral - targetLateral);
    const overlap = dlat < 2.15 || Math.abs(o.lateral - self.lateral) < 2.15;
    if (!overlap) continue;
    if (ds < leaderGap) { leader = o; leaderGap = ds; }
  }
  if (!leader) return { targetLateral, speedCap, overtaking, blockedBy };

  const ds = leaderGap;
  const closing = Math.max(0, self.speed - leader.speed);
  const reaction = (7.2 + self.speed * 0.5) * profile.reaction * (0.72 + 0.28 * profile.avoidance);
  const baseTrigger = Math.min(36, reaction + closing * 0.55 + (profile.aggression > 0.7 ? 6 : 0));
  // Imprecise drivers notice cars later (difficulty / personality avoidance).
  const trigger = baseTrigger * (0.62 + 0.38 * profile.avoidance);
  if (ds > trigger) return { targetLateral, speedCap, overtaking, blockedBy };

  // 3) Pick a free side. Passing left means a smaller (more negative) lateral offset.
  const separation = 2.95;
  const candLeft = leader.lateral - separation;
  const candRight = leader.lateral + separation;
  const canLeft = candLeft >= -limit;
  const canRight = candRight <= limit;
  const ownSide = self.lateral <= leader.lateral ? -1 : 1;
  let side = 0;
  let cand = targetLateral;
  if (ownSide < 0 && canLeft) { side = -1; cand = candLeft; }
  else if (ownSide > 0 && canRight) { side = 1; cand = candRight; }
  else if (canLeft) { side = -1; cand = candLeft; }
  else if (canRight) { side = 1; cand = candRight; }
  cand = clamp(cand, -limit, limit);

  // 4) Is the passing lane occupied by another car near the leader?
  let laneBlocked: RacerObservation | null = null;
  for (const o of others) {
    if (o.id === self.id || o.id === leader.id) continue;
    if (Math.abs(o.s - leader.s) < 12.5 && Math.abs(o.lateral - cand) < 2.3) { laneBlocked = o; break; }
  }
  if (side === 0) {
    // No room either side: stay behind, edge toward the side with more space.
    targetLateral = clamp(self.lateral + (leader.lateral >= 0 ? -0.55 : 0.55), -limit, limit);
    blockedBy = leader.id;
  } else if (laneBlocked) {
    targetLateral = clamp(self.lateral + side * 0.6, -limit, limit);
    blockedBy = laneBlocked.id;
  } else {
    const wantsPass = profile.aggression > 0.25 || closing > 0.8;
    const commit = profile.avoidance > 0.5 && (wantsPass || closing > 0.4) && ds > 4.5;
    if (commit) {
      targetLateral = cand;
      overtaking = true;
    } else {
      // Hesitant / low-avoidance driver only starts moving over when close.
      if (ds < 9) targetLateral = clamp(self.lateral + side * 0.85, -limit, limit);
      blockedBy = leader.id;
    }
  }

  // 5) Safe following distance: never keep accelerating into the car ahead.
  const safeGap = 4.2 + self.speed * 0.22 * profile.reaction;
  if (ds < safeGap) {
    speedCap = Math.min(speedCap, Math.max(2.5, leader.speed + Math.max(0, ds - 3.3) * 0.45));
  } else if (!overtaking && closing > 0) {
    speedCap = Math.min(speedCap, Math.max(2.5, leader.speed + Math.max(0, ds - 4.0) * 0.5 + 0.9));
  }
  return { targetLateral, speedCap, overtaking, blockedBy };
}

// ---------------------------------------------------------------- runtime controller

export interface AIDriverPose {
  x: number; z: number;
  fx: number; fz: number;
  rx: number; rz: number;
  forwardSpeed: number;
  yawRate: number;
  upY: number;
  nitroFuel: number;
}

export interface AIDriverOutput {
  input: VehicleInput;
  targetSpeed: number;
  targetLateral: number;
  s: number;
  lateral: number;
  overtaking: boolean;
  mistakeActive: boolean;
  wantsRecovery: boolean;
}

export interface AIDriverParams {
  maxSteerAngle: number;
  wheelbase: number;
  trackHalfWidth: number;
}

export interface AIOpponentInfo {
  id: string;
  /** Optional display name (diagnostics). */
  name?: string;
}

const DECISION_INTERVAL = 0.1;

interface ActiveMistake {
  kind: 'wobble' | 'wide' | 'lift';
  time: number;
  duration: number;
  amp: number;
}

/**
 * Stateful AI driver. Call update() once per physics step; it returns the VehicleInput for the
 * car and the controller's own road station / target state for the race layer.
 */
export class AIDriver {
  readonly profile: AIProfile;
  readonly params: AIDriverParams;
  readonly phase: number;
  s = 0;
  lateral = 0;
  targetSpeed = 0;
  targetLateral = 0;
  overtaking = false;
  mistakeCount = 0;
  recoveryCount = 0;
  finished = false;
  finishTime: number | null = null;

  private readonly path: RoadPath;
  private readonly rng: Rng;
  private readonly frame: RoadFrame = createRoadFrame();
  private readonly projection: RoadProjection = { index: 0, s: 0, lateral: 0, distance: 0 };
  private decisionTimer = 0;
  private straightAhead = false;
  private straightTime = 0;
  private smoothSteer = 0;
  private mistake: ActiveMistake | null = null;
  private mistakeLateral = 0;
  private stuckTime = 0;
  private flipTime = 0;
  private offTime = 0;
  private wasRunning = false;
  private lastOutput: AIDriverOutput;

  constructor(
    path: RoadPath,
    personalityId: AIPersonalityId,
    difficulty: DifficultyId,
    seed: number,
    startS: number,
    params: AIDriverParams,
    phase = 0,
  ) {
    this.path = path;
    this.profile = createAIProfile(personalityId, difficulty);
    this.rng = new Rng((seed >>> 0) || 1);
    this.params = params;
    this.s = startS;
    this.phase = phase;
    this.targetSpeed = 0;
    this.lastOutput = {
      input: { throttle: 0, brake: 0, steer: 0, handbrake: 1, nitro: 0 },
      targetSpeed: 0, targetLateral: 0, s: startS, lateral: 0, overtaking: false, mistakeActive: false, wantsRecovery: false,
    };
  }

  /** Call after a reset teleport so the controller reacquires the road at the new station. */
  onRecovered(s: number): void {
    this.s = s;
    this.lateral = 0;
    this.smoothSteer = 0;
    this.stuckTime = 0;
    this.flipTime = 0;
    this.offTime = 0;
    this.mistake = null;
    this.mistakeLateral = 0;
    this.decisionTimer = 0;
    this.straightTime = 0;
  }

  markFinished(time: number): void {
    this.finished = true;
    this.finishTime = time;
  }

  /** Reset per-session state for a fresh restart. */
  reset(startS: number): void {
    this.s = startS;
    this.lateral = 0;
    this.targetSpeed = 0;
    this.targetLateral = 0;
    this.overtaking = false;
    this.finished = false;
    this.finishTime = null;
    this.decisionTimer = 0;
    this.straightTime = 0;
    this.smoothSteer = 0;
    this.mistake = null;
    this.mistakeLateral = 0;
    this.stuckTime = 0;
    this.flipTime = 0;
    this.offTime = 0;
    this.wasRunning = false;
  }

  /**
   * Advance one physics step. `running` is false during the countdown (car held on the grid,
   * engine revving) and true once the lights go green.
   */
  update(
    dt: number,
    pose: AIDriverPose,
    opponents: RacerObservation[],
    weatherGrip: number,
    running: boolean,
  ): AIDriverOutput {
    // Track the road station continuously with the previous station as hint.
    const pr = this.path.project(pose.x, pose.z, this.s, this.projection);
    this.s = pr.s;
    this.lateral = pr.lateral;

    if (!running && !this.finished) {
      this.wasRunning = false;
      this.smoothSteer = 0;
      this.straightTime = 0;
      this.decisionTimer = 0;
      this.mistake = null;
      this.lastOutput = {
        input: { throttle: 0.62, brake: 0, steer: 0, handbrake: 1, nitro: 0 },
        targetSpeed: 0, targetLateral: this.lateral, s: this.s, lateral: this.lateral,
        overtaking: false, mistakeActive: false, wantsRecovery: false,
      };
      return this.lastOutput;
    }
    if (running && !this.wasRunning) {
      this.wasRunning = true;
      this.decisionTimer = 0; // decide immediately at lights out
    }

    // Finished cars brake smoothly to a stop on their side of the road.
    if (this.finished) {
      const frame = this.path.frameAt(clamp(this.s + 9, 0, Math.max(0, this.path.length - 0.01)), this.frame);
      const steer = computePurePursuitSteer(
        pose.x, pose.z, pose.fx, pose.fz, pose.rx, pose.rz,
        frame.x, frame.z, pose.forwardSpeed, this.params.maxSteerAngle, this.params.wheelbase, 9, pose.yawRate, 0.04,
      );
      this.lastOutput = {
        input: { throttle: 0, brake: clamp(0.35 + Math.abs(pose.forwardSpeed) * 0.03, 0.35, 0.85), steer, handbrake: 0, nitro: 0 },
        targetSpeed: 0, targetLateral: this.lateral, s: this.s, lateral: this.lateral,
        overtaking: false, mistakeActive: false, wantsRecovery: false,
      };
      return this.lastOutput;
    }

    const profile = this.profile;
    const selfObs: RacerObservation = { id: 'self', s: this.s, lateral: this.lateral, speed: pose.forwardSpeed };
    const frame = this.path.frameAt(clamp(this.s + 2, 0, Math.max(0, this.path.length - 0.01)), this.frame);
    const mu = SURFACES[frame.surface]?.mu ?? 0.52;

    // ---- strategy at 10 Hz
    this.decisionTimer -= dt;
    if (this.decisionTimer <= 0) {
      this.decisionTimer += DECISION_INTERVAL;
      if (this.decisionTimer < 0) this.decisionTimer = DECISION_INTERVAL;
      const plan = planTargetSpeed(this.path, this.s, mu, weatherGrip, profile, this.frame);
      this.straightAhead = plan.straightAhead;
      const avoid = decideAvoidance(selfObs, opponents, profile);
      let target = Math.min(plan.targetSpeed, avoid.speedCap);
      this.targetLateral = avoid.targetLateral;
      this.overtaking = avoid.overtaking;

      // Minor mistakes: a brief steering wobble, running wide, or lifting off.
      if (!this.mistake && this.rng.next() < profile.mistakeRate) {
        const roll = this.rng.next();
        const scale = 1 - profile.precision * 0.35;
        if (roll < 0.42) {
          this.mistake = { kind: 'wobble', time: 0, duration: this.rng.range(0.4, 0.85), amp: this.rng.range(0.1, 0.26) * scale };
        } else if (roll < 0.76) {
          const dir = this.rng.chance(0.5) ? 1 : -1;
          this.mistake = { kind: 'wide', time: 0, duration: this.rng.range(0.9, 1.7), amp: this.rng.range(0.75, 1.45) * scale * dir };
        } else {
          this.mistake = { kind: 'lift', time: 0, duration: this.rng.range(0.35, 0.7), amp: 0.35 };
        }
        this.mistakeCount++;
      }
      if (this.mistake?.kind === 'lift') target *= 0.72;
      this.targetSpeed = Math.max(4.5, target);
    }

    // ---- active mistake envelope
    let steerJitter = 0;
    let lateralShift = 0;
    let throttleCap = 1;
    let mistakeActive = false;
    if (this.mistake) {
      this.mistake.time += dt;
      const u = clamp(this.mistake.time / this.mistake.duration, 0, 1);
      const envelope = Math.sin(u * Math.PI);
      mistakeActive = true;
      if (this.mistake.kind === 'wobble') {
        steerJitter = Math.sin(this.mistake.time * 15 + this.phase) * this.mistake.amp * envelope;
      } else if (this.mistake.kind === 'wide') {
        lateralShift = this.mistake.amp * envelope;
        this.mistakeLateral = lateralShift;
      } else {
        throttleCap = 1 - (1 - this.mistake.amp) * envelope;
      }
      if (this.mistake.time >= this.mistake.duration) {
        this.mistake = null;
        this.mistakeLateral = 0;
      }
    }

    // ---- steering every physics step
    const speedAbs = Math.abs(pose.forwardSpeed);
    const lookahead = clamp(5.2 + speedAbs * 0.56, 7, 28) * (0.82 + 0.18 * profile.precision);
    const targetLat = clamp(this.targetLateral + lateralShift, -AI_LATERAL_LIMIT, AI_LATERAL_LIMIT);
    const tf = this.path.frameAt(clamp(this.s + lookahead, 0, Math.max(0, this.path.length - 0.01)), this.frame);
    const tx = tf.x + tf.rx * targetLat;
    const tz = tf.z + tf.rz * targetLat;
    // Gentle yaw damping keeps braking and snow surfaces stable; technical drivers damp most.
    const damping = 0.045 + (profile.id === 'technical' ? 0.03 : profile.id === 'beginner' ? 0.015 : 0.02);
    let steerRaw = computePurePursuitSteer(
      pose.x, pose.z, pose.fx, pose.fz, pose.rx, pose.rz, tx, tz,
      pose.forwardSpeed, this.params.maxSteerAngle, this.params.wheelbase, lookahead, pose.yawRate, damping,
    );
    steerRaw = clamp(steerRaw + steerJitter, -1, 1);
    const response = profile.steerResponse * clamp(dt * 60, 0.2, 2);
    this.smoothSteer += (steerRaw - this.smoothSteer) * clamp(dt * response, 0, 1);

    // ---- speed control
    // Ease off when off the carriageway or when the car is not pointing down the road.
    const headingDot = pose.fx * tf.tx + pose.fz * tf.tz;
    let desired = this.targetSpeed;
    if (Math.abs(this.lateral) > ROAD_HALF_WIDTH - 0.6) desired *= clamp(1 - (Math.abs(this.lateral) - (ROAD_HALF_WIDTH - 0.6)) * 0.22, 0.35, 1);
    if (headingDot < 0.55) desired = Math.min(desired, 7);
    else if (headingDot < 0.85) desired = Math.min(desired, desired * 0.7 + 3);
    const fwd = pose.forwardSpeed;
    const err = desired - fwd;
    let throttle = 0;
    let brake = 0;
    if (fwd < -0.8) {
      // Rolling backwards after a hit: stop the reverse motion first, then drive on.
      throttle = 1; brake = 0;
    } else if (err > 0.35) {
      throttle = clamp(0.34 + err * 0.2, 0.34, 1);
      if (err < 1.2) throttle = Math.min(throttle, 0.45);
    } else if (err < -0.3) {
      brake = clamp((-err - 0.05) * 0.24, 0, 1);
    } else {
      throttle = 0.12;
    }
    throttle *= throttleCap;

    // ---- nitro on a clear straight (personality dependent; effects and tank are real)
    if (this.straightAhead && speedAbs > 12) this.straightTime += dt; else this.straightTime = 0;
    const nitroThreshold = profile.nitroUse > 0.6 ? 0.45 : profile.nitroUse > 0.25 ? 1.6 : 2.8;
    const nitro = profile.nitroUse > 0 && pose.nitroFuel > 24 && throttle > 0.55 && brake < 0.05
      && this.straightTime > nitroThreshold && !this.overtaking && err >= -0.4 && this.targetSpeed > 20
      ? 1 : 0;

    // ---- recovery: flipped, deep off-road or stuck against an obstacle
    if (pose.upY < 0.3) this.flipTime += dt; else this.flipTime = 0;
    if (Math.abs(this.lateral) > 9.5) this.offTime += dt; else this.offTime = 0;
    if (speedAbs < 1.0) this.stuckTime += dt; else this.stuckTime = 0;
    let wantsRecovery = false;
    if (this.flipTime > 1.1 || this.offTime > 1.2 || this.stuckTime > 2.4) {
      wantsRecovery = true;
      this.recoveryCount++;
      this.stuckTime = 0;
      this.flipTime = 0;
      this.offTime = 0;
      this.smoothSteer = 0;
      this.mistake = null;
      this.mistakeLateral = 0;
    }

    this.lastOutput = {
      input: { throttle: clamp(throttle, 0, 1), brake: clamp(brake, 0, 1), steer: clamp(this.smoothSteer, -1, 1), handbrake: 0, nitro },
      targetSpeed: desired, targetLateral: targetLat, s: this.s, lateral: this.lateral,
      overtaking: this.overtaking, mistakeActive, wantsRecovery,
    };
    return this.lastOutput;
  }
}

/** Select a deterministic personality/difficulty order for the grid roster (tests / UI). */
export const difficultyLabel = (id: DifficultyId): string => difficultyProfile(id).name;
export const difficultyOrder = DIFFICULTY_ORDER;
