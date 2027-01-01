/**
 * NIVORUN AI racing drivers (6.0 controller, rebalanced in 6.1).
 *
 * Each opponent is a real VehiclePhysics car driven by a controller that reads the generated
 * RoadPath: it plans corner speeds from road curvature and surface grip, brakes before tight
 * bends, accelerates on straights, follows the road with pure-pursuit steering, picks an inside
 * racing line for bends, reacts to nearby cars and makes overtaking decisions. Personalities and
 * difficulty change behaviour (planning, precision, mistakes, aggression, avoidance), never engine
 * torque or tyre grip.
 *
 * 6.1 changes (measured with AITelemetry): the corner speed model now uses the real available
 * lateral grip (6.0 multiplied four conservative factors and lost 20-30 % corner speed), gentle
 * bends below 1/250 m are ignored instead of triggering early braking, the inside line is used for
 * curves, throttle is traction-limited when the car slides (more for RWD), recovery only teleports
 * when a car is truly beached or flipped, and mistakes are bounded so cars are not pushed off the
 * road. All updates avoid per-step allocations.
 *
 * The controller is deterministic for a given seed and updates its strategy at 10 Hz while
 * steering/speed inputs are refreshed every physics step.
 */
import { Rng, clamp } from '../core/math';
import { SURFACES, type Drivetrain } from '../config/physics';
import { DIFFICULTY_ORDER, difficultyProfile, type DifficultyId, type DifficultyProfile } from './Difficulty';
import { ROAD_HALF_WIDTH, createRoadFrame, type RoadFrame, type RoadPath, type RoadProjection } from './RoadPath';
import type { VehicleInput } from '../physics/VehicleTypes';
import { AITelemetryRecorder } from './AITelemetry';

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
    id: 'balanced', name: 'Balanced Driver', speedCap: 45, cornerGrip: 0.78, brakeDecel: 7.0,
    aggression: 0.5, precision: 0.9, mistakeRate: 0.004, steerResponse: 13, lookahead: 1.0, laneBias: 0.15, nitroUse: 0.45,
  },
  aggressive: {
    id: 'aggressive', name: 'Aggressive Driver', speedCap: 47, cornerGrip: 0.77, brakeDecel: 8.6,
    aggression: 0.95, precision: 0.82, mistakeRate: 0.008, steerResponse: 19, lookahead: 0.85, laneBias: -0.15, nitroUse: 0.9,
  },
  technical: {
    id: 'technical', name: 'Technical Driver', speedCap: 45, cornerGrip: 0.81, brakeDecel: 7.4,
    aggression: 0.32, precision: 0.97, mistakeRate: 0.002, steerResponse: 9, lookahead: 1.12, laneBias: 0.3, nitroUse: 0.3,
  },
  beginner: {
    id: 'beginner', name: 'Beginner Driver', speedCap: 37, cornerGrip: 0.6, brakeDecel: 5.0,
    aggression: 0.12, precision: 0.55, mistakeRate: 0.014, steerResponse: 6.5, lookahead: 0.74, laneBias: -0.1, nitroUse: 0,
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
    brakeDecel: p.brakeDecel * (0.88 + 0.12 * d.planning),
    precision: p.precision * d.planning,
    mistakeRate: p.mistakeRate * d.mistakes,
    lookahead: p.lookahead * (0.84 + 0.16 * d.planning),
  };
}

/** Highest lateral offset a car may aim for (centre line ± this, stays inside the carriageway). */
export const AI_LATERAL_LIMIT = ROAD_HALF_WIDTH - 1.35;

/**
 * Safe corner speed (m/s) for a bend of signed curvature (1/m). The lateral acceleration the
 * driver dares to use is the surface friction (times weather grip) times the driver's cornering
 * skill. This is a behaviour limit only: the tyres still decide what the car actually does.
 */
export function cornerSpeed(
  curvature: number,
  surfaceMu: number,
  weatherGrip: number,
  profile: Pick<AIProfile, 'cornerGrip'>,
): number {
  const k = Math.max(Math.abs(curvature), 0.0007);
  // 8.6 m/s^2: the usable share of g after suspension, slip and weight transfer; measured on snow
  // and ice (6.1 benchmark) so the planned corner speed is one the tyres can really hold.
  const latAccel = 8.6 * clamp(surfaceMu, 0.2, 1.06) * clamp(weatherGrip, 0.7, 1.1) * clamp(profile.cornerGrip, 0.3, 1.02);
  return Math.sqrt(latAccel / k);
}

/** Straight-line speed target for a profile, scaled slightly by available grip. */
export function straightSpeed(profile: AIProfile, surfaceMu: number, weatherGrip: number): number {
  const gripScale = 0.88 + 0.12 * clamp((surfaceMu * weatherGrip) / 0.52, 0.4, 1.12);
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

/** Curvature below this (radius above 250 m) counts as a gentle bend: flat out. */
export const GENTLE_CURVATURE = 0.004;
/** Maximum curvature counted as "straight ahead" for nitro and line centring. */
export const STRAIGHT_CURVATURE = 0.006;
/** Curvature above which the racing line moves toward the inside of the bend. */
export const LINE_CURVATURE = 0.008;

/**
 * Racing-line lateral offset (m, positive = right) for the road bend ahead: the driver moves to
 * the inside of the corner (negative lateral for a left bend) to open the radius. The offset is
 * stronger for precise drivers and returns to zero on straights. `frame` is a scratch frame.
 */
export function racingLineOffset(
  path: RoadPath,
  s: number,
  profile: Pick<AIProfile, 'precision'>,
  frame: RoadFrame = _planFrame,
): number {
  let best = 0;
  let bestK = LINE_CURVATURE;
  const len = path.length;
  for (let d = 10; d <= 48; d += 6) {
    path.frameAt(clamp(s + d, 0, Math.max(0, len - 0.01)), frame);
    const k = frame.curvature;
    if (Math.abs(k) > bestK) { bestK = Math.abs(k); best = k; }
  }
  if (best === 0) return 0;
  const strength = 0.55 + 0.45 * clamp(profile.precision, 0, 1);
  return clamp(-Math.sign(best) * strength * Math.min(1.45, 20 * bestK), -1.5, 1.5);
}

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
  const horizon = 150 * profile.lookahead * (0.78 + 0.22 * profile.difficulty.planning);
  const decel = profile.brakeDecel * (0.88 + 0.12 * profile.difficulty.planning);
  const len = path.length;
  let target = maxStraight;
  let brakeDistance = 0;
  let maxCurvAhead = 0;
  for (let d = 3; d <= horizon; d += 4) {
    const at = clamp(s + d, 0, Math.max(0, len - 0.01));
    path.frameAt(at, frame);
    const kRaw = Math.abs(frame.curvature);
    if (kRaw > maxCurvAhead) maxCurvAhead = kRaw;
    // Gentle bends (radius above 250 m) are taken flat: do not lift or brake for them.
    if (kRaw < GENTLE_CURVATURE) continue;
    const surfMu = SURFACES[frame.surface]?.mu ?? surfaceMu;
    const vCorner = cornerSpeed(kRaw, surfMu, weatherGrip, profile);
    // Latest braking point the driver dares to use; 1 m of reaction margin for the planner step.
    const allowed = Math.sqrt(vCorner * vCorner + 2 * decel * Math.max(0, d - 1));
    if (allowed < target) {
      target = allowed;
      brakeDistance = d;
    }
  }
  // Very small safety margin (precision is already part of the cornering skill).
  target *= 0.97 + 0.03 * profile.precision;
  const straightAhead = maxCurvAhead < STRAIGHT_CURVATURE;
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
  // Kinematic pursuit gives the exact wheel angle for the arc; the direct bearing term adds
  // authority at speed and low grip, where the kinematic angle alone is far too small once the
  // car starts to slide. Yaw-rate damping stops overshoot.
  const pursuit = -desiredAngle / effectiveMax;
  const bearing = -alpha / 0.42;
  const raw = pursuit + bearing - yawRate * damping * 3;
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
  /** True when a car alongside forced an evasive lane (racing-line offset is suppressed). */
  evasive: boolean;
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
  allowOvertake = true,
  baseLane?: number,
): AvoidanceDecision {
  const limit = Math.max(0.8, lateralLimit);
  let targetLateral = clamp(baseLane ?? profile.laneBias, -limit, limit);
  let speedCap = Infinity;
  let overtaking = false;
  let blockedBy: string | null = null;
  let evasive = false;

  // 1) Side-by-side safety. A car within car-length range claims its side: the target line
  //    opens a full lane to the free side (never a sudden half-lane jump). When both sides
  //    are occupied, or the free side has no room, the driver holds its line and lifts off
  //    so the cars fall into a line instead of swapping paint.
  let sideThreat: RacerObservation | null = null;
  let sideThreatGap = Infinity;
  let leftBlocked = false;
  let rightBlocked = false;
  for (const o of others) {
    if (o.id === self.id) continue;
    const ds = o.s - self.s;
    if (Math.abs(ds) >= 6.0) continue;
    const dlat = o.lateral - self.lateral;
    if (Math.abs(dlat) >= 2.5) continue;
    if (dlat >= 0) rightBlocked = true; else leftBlocked = true;
    if (Math.abs(ds) < sideThreatGap) { sideThreatGap = Math.abs(ds); sideThreat = o; }
  }
  if (sideThreat) {
    evasive = true;
    if (leftBlocked && rightBlocked) {
      // Boxed in between two cars: hold the line and ease off; never swerve into either car.
      targetLateral = clamp(self.lateral, -limit, limit);
      // Cap to the slowest adjacent car (slightly ahead or alongside) so we drop back cleanly.
      let cap = sideThreat.speed;
      let anyAhead = false;
      for (const o of others) {
        if (o.id === self.id) continue;
        const ds = o.s - self.s;
        if (ds > 5.5 || ds < -0.5) continue;
        if (Math.abs(o.lateral - self.lateral) >= 2.5) continue;
        anyAhead = true;
        if (o.speed < cap) cap = o.speed;
      }
      speedCap = Math.min(speedCap, Math.max(2.5, cap - (anyAhead ? 0.6 : 0.2)));
      return { targetLateral, speedCap, overtaking: false, blockedBy: sideThreat.id, evasive };
    } else {
      const dlat = sideThreat.lateral - self.lateral;
      const away = dlat >= 0 ? -1 : 1;
      const room = away < 0 ? self.lateral + limit : limit - self.lateral;
      const otherAhead = sideThreat.s >= self.s - 0.5;
      if (room < 1.4) {
        // No room on the free side: hold the current line (never get pushed over the edge) and
        // ease off when the other car is alongside or ahead so it clears first.
        targetLateral = clamp(self.lateral, -limit, limit);
        if (otherAhead) speedCap = Math.min(speedCap, Math.max(2.5, sideThreat.speed - 0.4));
      } else {
        // Open a lane on the free side of the other car (not relative to our own moving position).
        targetLateral = clamp(sideThreat.lateral + away * 2.5, -limit, limit);
      }
    }
  }

  // 2) Nearest car ahead that overlaps our planned line.
  let leader: RacerObservation | null = null;
  let leaderGap = Infinity;
  for (const o of others) {
    if (o.id === self.id) continue;
    const ds = o.s - self.s;
    if (ds <= 1.2 || ds > 40) continue;
    if (Math.abs(o.lateral - targetLateral) >= 2.2 && Math.abs(o.lateral - self.lateral) >= 2.2) continue;
    if (ds < leaderGap) { leader = o; leaderGap = ds; }
  }
  if (!leader) return { targetLateral, speedCap, overtaking, blockedBy, evasive };

  const ds = leaderGap;
  const closing = Math.max(0, self.speed - leader.speed);
  const reaction = (4.2 + self.speed * 0.34) * profile.reaction * (0.72 + 0.28 * profile.avoidance);
  const baseTrigger = Math.min(30, reaction + closing * 0.5 + (profile.aggression > 0.7 ? 5 : 0));
  // Imprecise drivers notice cars later (difficulty / personality avoidance).
  const trigger = baseTrigger * (0.66 + 0.34 * profile.avoidance);
  if (ds > trigger) return { targetLateral, speedCap, overtaking, blockedBy, evasive };

  // 3) Pick a free side. Passing left means a smaller (more negative) lateral offset.
  const separation = 2.7;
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
    if (Math.abs(o.s - leader.s) < 11 && Math.abs(o.lateral - cand) < 2.2) { laneBlocked = o; break; }
  }
  if (side === 0) {
    // No room either side: stay behind, edge toward the side with more space.
    targetLateral = clamp(self.lateral + (leader.lateral >= 0 ? -0.5 : 0.5), -limit, limit);
    blockedBy = leader.id;
  } else if (laneBlocked) {
    targetLateral = clamp(self.lateral + side * 0.5, -limit, limit);
    blockedBy = laneBlocked.id;
  } else if (!allowOvertake) {
    // Bend ahead: no passing, hold the lane and follow.
    blockedBy = leader.id;
  } else {
    const wantsPass = profile.aggression > 0.25 || closing > 0.8;
    // Confident (hard / aggressive) drivers commit earlier and from further back.
    const commit = profile.avoidance > 0.55 && (wantsPass || closing > 0.4) && ds > 3.8 && (ds < 14 || closing > 0.4 || profile.aggression > 0.7);
    if (commit) {
      targetLateral = cand;
      overtaking = true;
    } else {
      // Hesitant / low-avoidance driver only starts moving over when close.
      if (ds < 7) targetLateral = clamp(self.lateral + side * 0.5, -limit, limit);
      blockedBy = leader.id;
    }
  }

  // 5) Safe following distance: close smoothly to the gap, never accelerate into the leader.
  const safeGap = 3.6 + self.speed * 0.2 * profile.reaction;
  if (ds < safeGap) {
    speedCap = Math.min(speedCap, Math.max(2.5, leader.speed + (ds - safeGap) * 1.1));
  } else if (!overtaking && closing > 0.2) {
    speedCap = Math.min(speedCap, Math.max(2.5, leader.speed + (ds - safeGap) * 0.4 + 0.5));
  }
  return { targetLateral, speedCap, overtaking, blockedBy, evasive };
}

// ---------------------------------------------------------------- runtime controller

export interface AIDriverPose {
  x: number; z: number;
  fx: number; fz: number;
  rx: number; rz: number;
  forwardSpeed: number;
  /** Lateral (sideways) velocity along the car's right vector (m/s); used for traction control. */
  sideSpeed?: number;
  /** Body slip angle (rad, positive = velocity to the right of the nose); used for traction control. */
  driftAngle?: number;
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
  /** Real drivetrain of the car; only used for smoother throttle when the car slides. */
  drivetrain?: Drivetrain;
  /** Road half width of the current venue (NIVORUN 7.0); default 4.6 m. */
  roadHalfWidth?: number;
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
  /** Per-driver driving telemetry (aggregated from the real physics steps). */
  readonly telemetry: AITelemetryRecorder;
  /** Observation id used when this driver appears in the shared racer observation list. */
  racerId = 'self';
  /** Grid-column lane offset added to the personality lane bias (set by the session). */
  laneBiasOffset = 0;

  private readonly path: RoadPath;
  private readonly rng: Rng;
  private readonly frame: RoadFrame = createRoadFrame();
  private readonly frameLine: RoadFrame = createRoadFrame();
  private readonly projection: RoadProjection = { index: 0, s: 0, lateral: 0, distance: 0 };
  private readonly selfObs: RacerObservation = { id: 'self', s: 0, lateral: 0, speed: 0 };
  private decisionTimer = 0;
  private straightAhead = false;
  private straightTime = 0;
  private smoothSteer = 0;
  private lineOffset = 0;
  private mistake: ActiveMistake | null = null;
  private mistakeLateral = 0;
  private stuckTime = 0;
  private flipTime = 0;
  private offTime = 0;
  private wasRunning = false;
  private readonly lastOutput: AIDriverOutput;
  /** Carriageway half width and the lane limit derived from it (narrow touge vs wide autobahn). */
  private readonly roadHalfWidth: number;
  private readonly lateralLimit: number;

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
    this.roadHalfWidth = params.roadHalfWidth ?? ROAD_HALF_WIDTH;
    this.lateralLimit = Math.max(1.2, this.roadHalfWidth - 1.35);
    this.telemetry = new AITelemetryRecorder(`driver-${(seed >>> 0) || 1}`);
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
    this.lineOffset = 0;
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
    this.lineOffset = 0;
    this.mistake = null;
    this.mistakeLateral = 0;
    this.stuckTime = 0;
    this.flipTime = 0;
    this.offTime = 0;
    this.wasRunning = false;
    this.mistakeCount = 0;
    this.recoveryCount = 0;
    this.telemetry.reset();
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
    const out = this.lastOutput;
    const inp = out.input;

    if (!running && !this.finished) {
      this.wasRunning = false;
      this.smoothSteer = 0;
      this.straightTime = 0;
      this.decisionTimer = 0;
      this.mistake = null;
      inp.throttle = 0.62; inp.brake = 0; inp.steer = 0; inp.handbrake = 1; inp.nitro = 0;
      out.targetSpeed = 0; out.targetLateral = this.lateral; out.s = this.s; out.lateral = this.lateral;
      out.overtaking = false; out.mistakeActive = false; out.wantsRecovery = false;
      return out;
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
      inp.throttle = 0; inp.brake = clamp(0.35 + Math.abs(pose.forwardSpeed) * 0.03, 0.35, 0.85); inp.steer = steer; inp.handbrake = 0; inp.nitro = 0;
      out.targetSpeed = 0; out.targetLateral = this.lateral; out.s = this.s; out.lateral = this.lateral;
      out.overtaking = false; out.mistakeActive = false; out.wantsRecovery = false;
      return out;
    }

    const profile = this.profile;
    const selfObs = this.selfObs;
    selfObs.id = this.racerId; selfObs.s = this.s; selfObs.lateral = this.lateral; selfObs.speed = pose.forwardSpeed;
    const frame = this.path.frameAt(clamp(this.s + 2, 0, Math.max(0, this.path.length - 0.01)), this.frame);
    const mu = SURFACES[frame.surface]?.mu ?? 0.52;
    const localCurvature = frame.curvature;
    // A clear straight just ahead (next ~40 m) where nitro can be used safely.
    let straightSoon = true;
    for (let d = 4; d <= 40; d += 6) {
      this.path.frameAt(clamp(this.s + d, 0, Math.max(0, this.path.length - 0.01)), this.frameLine);
      if (Math.abs(this.frameLine.curvature) > 0.0075) { straightSoon = false; break; }
    }

    // ---- strategy at 10 Hz
    this.decisionTimer -= dt;
    if (this.decisionTimer <= 0) {
      this.decisionTimer += DECISION_INTERVAL;
      if (this.decisionTimer < 0) this.decisionTimer = DECISION_INTERVAL;
      const plan = planTargetSpeed(this.path, this.s, mu, weatherGrip, profile, this.frame);
      this.straightAhead = plan.straightAhead;
      // No new overtakes when a bend is close: passes happen on clear straights.
      const baseLane = clamp(profile.laneBias + this.laneBiasOffset, -2.2, 2.2);
      const avoid = decideAvoidance(selfObs, opponents, profile, this.lateralLimit, plan.maxCurvatureAhead < 0.008, baseLane);
      const target = Math.min(plan.targetSpeed, avoid.speedCap);
      // Use the inside of the bend only when free to choose a line; overtaking / traffic keeps the
      // avoidance lane so cars do not steer into each other.
      const lineGoal = (!avoid.overtaking && !avoid.evasive) ? racingLineOffset(this.path, this.s, profile, this.frameLine) : 0;
      this.lineOffset += (lineGoal - this.lineOffset) * 0.35;
      let laneGoal = clamp(avoid.targetLateral + this.lineOffset, -this.lateralLimit, this.lateralLimit);
      // Near the carriageway edge: aim straight back toward the road centre, whatever traffic says.
      if (Math.abs(this.lateral) > this.lateralLimit) laneGoal = clamp(this.lateral * 0.2, -0.9, 0.9);
      // Slew-limit the lateral target: a full lane change takes ~2 s instead of one decision tick.
      const maxStep = 1.15 * DECISION_INTERVAL;
      this.targetLateral += clamp(laneGoal - this.targetLateral, -maxStep, maxStep);
      this.overtaking = avoid.overtaking;

      // Minor mistakes: a brief steering wobble, running wide, or lifting off. A "wide" mistake
      // never pushes a car that is already off the road further out.
      if (!this.mistake && this.rng.next() < profile.mistakeRate) {
        const roll = this.rng.next();
        const scale = 1 - profile.precision * 0.35;
        if (roll < 0.45) {
          this.mistake = { kind: 'wobble', time: 0, duration: this.rng.range(0.35, 0.7), amp: this.rng.range(0.08, 0.2) * scale };
        } else if (roll < 0.78) {
          const dir = this.rng.chance(0.5) ? 1 : -1;
          this.mistake = { kind: 'wide', time: 0, duration: this.rng.range(0.7, 1.3), amp: this.rng.range(0.55, 1.0) * scale * dir };
        } else {
          this.mistake = { kind: 'lift', time: 0, duration: this.rng.range(0.3, 0.6), amp: 0.4 };
        }
        this.mistakeCount++;
      }
      const plannedTarget = this.mistake?.kind === 'lift' ? target * 0.8 : target;
      this.targetSpeed = Math.max(4.5, plannedTarget);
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
        lateralShift = this.mistake.amp * envelope * (Math.abs(this.lateral) < this.lateralLimit ? 1 : 0);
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
    // Beyond the normal lane limit the driver looks closer so it turns back in sooner.
    const nearEdge = Math.abs(this.lateral) > this.lateralLimit;
    const lookahead = (nearEdge
      ? clamp(4.5 + speedAbs * 0.35, 6, 16)
      : clamp(5.2 + speedAbs * 0.56, 7, 28)) * (0.82 + 0.18 * profile.precision);
    const targetLat = clamp(this.targetLateral + lateralShift, -this.lateralLimit, this.lateralLimit);
    const tf = this.path.frameAt(clamp(this.s + lookahead, 0, Math.max(0, this.path.length - 0.01)), this.frame);
    const tx = tf.x + tf.rx * targetLat;
    const tz = tf.z + tf.rz * targetLat;
    // Gentle yaw damping keeps braking and snow surfaces stable; technical drivers damp most.
    const damping = 0.045 + (profile.id === 'technical' ? 0.03 : profile.id === 'beginner' ? 0.015 : 0.02);
    let steerRaw = computePurePursuitSteer(
      pose.x, pose.z, pose.fx, pose.fz, pose.rx, pose.rz, tx, tz,
      pose.forwardSpeed, this.params.maxSteerAngle, this.params.wheelbase, lookahead, pose.yawRate, damping,
    );
    // Damp sideways sliding: steer gently against the lateral velocity so slides stop early.
    steerRaw = clamp(steerRaw + clamp((pose.sideSpeed ?? 0) * 0.035, -0.25, 0.25), -1, 1);
    steerRaw = clamp(steerRaw + steerJitter, -1, 1);
    const response = profile.steerResponse * clamp(dt * 60, 0.2, 2);
    this.smoothSteer += (steerRaw - this.smoothSteer) * clamp(dt * response, 0, 1);

    // ---- speed control
    // Ease off when off the carriageway or when the car is not pointing down the road.
    const headingDot = pose.fx * tf.tx + pose.fz * tf.tz;
    const absLat = Math.abs(this.lateral);
    const offRoad = absLat > this.roadHalfWidth;
    let desired = this.targetSpeed;
    if (absLat > this.lateralLimit) desired *= clamp(1 - (absLat - this.lateralLimit) * 0.18, 0.6, 1);
    if (headingDot < 0.6) desired = Math.min(desired, 7);
    else if (headingDot < 0.9) desired = Math.min(desired, desired * 0.75 + 2);
    const fwd = pose.forwardSpeed;
    const err = desired - fwd;
    let throttle = 0;
    let brake = 0;
    if (fwd < -0.8) {
      // Rolling backwards after a hit: stop the reverse motion first, then drive on.
      throttle = 1; brake = 0;
    } else if (err > 0.25) {
      throttle = clamp(0.45 + err * 0.32, 0.45, 1);
      if (err < 1.0) throttle = Math.min(throttle, 0.45);
    } else if (err < -0.25) {
      // Proportional braking: light for a small overspeed, full for a large one.
      brake = clamp((-err - 0.08) / Math.max(1.4, desired * 0.16), 0, 1);
    } else {
      throttle = 0.15;
    }
    // Off-road: never slam the brakes (locked wheels in deep snow cause long slides).
    if (offRoad) brake = Math.min(brake, 0.35);
    throttle *= throttleCap;

    // Traction-aware throttle: when the car slides sideways, feed the power in gently; in a big
    // slide the driver lifts completely. Rear-driven cars need the most care. This is behaviour
    // (a right foot), not a grip or torque change.
    const drift = Math.abs(pose.driftAngle ?? 0);
    const slide = clamp((Math.abs(pose.sideSpeed ?? 0) - 1.2) / 3.2, 0, 1);
    const drift01 = clamp((drift - 0.09) / 0.22, 0, 1);
    const tc = Math.max(slide, drift01);
    const driveBias = this.params.drivetrain === 'RWD' ? 0.68 : this.params.drivetrain === 'FWD' ? 0.4 : 0.3;
    if (tc > 0 && !offRoad) {
      throttle *= 1 - driveBias * tc;
      if (drift > 0.3) throttle = 0;
    }

    // ---- nitro on a clear straight (personality dependent; effects and tank are real)
    if (straightSoon && speedAbs > 10 && !offRoad) this.straightTime += dt; else this.straightTime = 0;
    const nitroThreshold = profile.nitroUse > 0.6 ? 0.3 : profile.nitroUse > 0.25 ? 0.8 : 1.3;
    const nitro = profile.nitroUse > 0 && pose.nitroFuel > 16 && throttle > 0.5 && brake < 0.05
      && this.straightTime > nitroThreshold && !this.overtaking && err >= -0.4 && this.targetSpeed > 19 && !offRoad
      ? 1 : 0;

    // ---- recovery: flipped, far off-road or stuck against an obstacle
    if (pose.upY < 0.3) this.flipTime += dt; else this.flipTime = 0;
    if (absLat > 11) this.offTime += dt; else this.offTime = 0;
    if (speedAbs < 0.9) this.stuckTime += dt; else this.stuckTime = 0;
    let wantsRecovery = false;
    if (this.flipTime > 1.0 || this.offTime > 2.2 || this.stuckTime > 2.8) {
      wantsRecovery = true;
      this.recoveryCount++;
      this.stuckTime = 0;
      this.flipTime = 0;
      this.offTime = 0;
      this.smoothSteer = 0;
      this.mistake = null;
      this.mistakeLateral = 0;
      this.lineOffset = 0;
    }

    inp.throttle = clamp(throttle, 0, 1);
    inp.brake = clamp(brake, 0, 1);
    inp.steer = clamp(this.smoothSteer, -1, 1);
    inp.handbrake = 0;
    inp.nitro = nitro;
    out.targetSpeed = desired; out.targetLateral = targetLat; out.s = this.s; out.lateral = this.lateral;
    out.overtaking = this.overtaking; out.mistakeActive = mistakeActive; out.wantsRecovery = wantsRecovery;

    this.telemetry.sample(dt, {
      speed: fwd, targetSpeed: desired, throttle: inp.throttle, brake: inp.brake,
      lateral: this.lateral, offRoad, recovering: wantsRecovery, nitro: nitro === 1, curvature: localCurvature,
    });
    return out;
  }
}

/** Select a deterministic personality/difficulty order for the grid roster (tests / UI). */
export const difficultyLabel = (id: DifficultyId): string => difficultyProfile(id).name;
export const difficultyOrder = DIFFICULTY_ORDER;
