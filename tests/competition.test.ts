import { describe, it, expect, afterEach, vi } from 'vitest';
import { Vector3, Quaternion } from 'three';
import { KALDVIK_FEATURES, KALDVIK_SEGMENTS, RoadPath, createRoadFrame, ROAD_HALF_WIDTH } from '../src/game/RoadPath';
import { DIFFICULTIES, DIFFICULTY_ORDER, difficultyProfile, isDifficultyId } from '../src/game/Difficulty';
import {
  AI_PERSONALITIES, AI_PERSONALITY_ORDER, AI_LATERAL_LIMIT, AIDriver, cornerSpeed, straightSpeed, planTargetSpeed,
  computePurePursuitSteer, decideAvoidance, createAIProfile, type AIPersonalityId,
} from '../src/game/AIDriver';
import { buildGridLayout, rankRacers, racePositionFor, distanceRemaining, PLAYER_GRID_SLOT, GRID_LANE_OFFSET, type RaceProgressState } from '../src/game/Race';
import {
  GhostRecorder, GhostStore, ghostPoseAt, ghostDeltaAt, migrateGhostStore, loadBestGhost, saveBestGhost, saveGhostStore,
  GHOST_STORAGE_KEY, MAX_GHOST_SAMPLES, type GhostRun,
} from '../src/game/Ghost';
import {
  applyCareerResult, migrateCareer, levelForXp, xpProgress, eventRecordFor, loadCareer, saveCareer, resetCareer, recordRaceStart,
  CAREER_STORAGE_KEY, type CareerData, type CareerResultInput,
} from '../src/game/Career';
import { EVENTS, EVENT_ORDER, evaluateEvent, eventUnlocked } from '../src/game/Events';
import { defaultSettings, loadSettings, saveSettings, defaultStats } from '../src/core/Settings';
import { applyRunResult } from '../src/core/EngineEvents';
import type { RunResult } from '../src/game/GameSession';

const memoryStorage = (): Storage => {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
  } as Storage;
};

const SETTINGS_KEY = 'nivorun.settings.v1';

afterEach(() => vi.unstubAllGlobals());

const kaldvik = (): RoadPath => RoadPath.fromSegments(KALDVIK_SEGMENTS, 1, KALDVIK_FEATURES);

const raceResult = (patch: Partial<RunResult>): RunResult => ({
  mode: 'free', vehicleId: 'vargen-r7', weather: 'overcast', time: 90, splits: [], distanceM: 1700, topSpeedKmh: 150,
  score: 0, bestCombo: 0, driftCount: 0, driftDistance: 0, bestChain: 0, gates: 0, timeLeft: 0,
  finished: true, reason: 'finish', clean: true, resets: 0, ...patch,
});

describe('6.0 AI driver personalities and difficulty', () => {
  it('exposes four distinct personalities with the requested traits', () => {
    expect(AI_PERSONALITY_ORDER).toEqual(['balanced', 'aggressive', 'technical', 'beginner']);
    const b = AI_PERSONALITIES.balanced, a = AI_PERSONALITIES.aggressive, t = AI_PERSONALITIES.technical, n = AI_PERSONALITIES.beginner;
    expect(a.aggression).toBeGreaterThan(b.aggression);
    expect(b.aggression).toBeGreaterThan(t.aggression);
    expect(t.precision).toBeGreaterThan(b.precision);
    expect(t.precision).toBeGreaterThan(a.precision);
    expect(t.steerResponse).toBeLessThan(b.steerResponse);
    expect(a.brakeDecel).toBeGreaterThan(b.brakeDecel);
    expect(n.speedCap).toBeLessThan(b.speedCap);
    expect(n.mistakeRate).toBeGreaterThan(b.mistakeRate * 3);
    expect(n.cornerGrip).toBeLessThan(t.cornerGrip);
  });

  it('difficulty profiles improve behaviour without touching any physics field', () => {
    expect(DIFFICULTY_ORDER).toEqual(['easy', 'medium', 'hard']);
    expect(isDifficultyId('hard')).toBe(true);
    expect(isDifficultyId('insane')).toBe(false);
    expect(difficultyProfile('easy').pace).toBeLessThan(difficultyProfile('hard').pace);
    expect(DIFFICULTIES.hard.planning).toBeGreaterThan(DIFFICULTIES.easy.planning);
    expect(DIFFICULTIES.hard.cornerUse).toBeGreaterThan(DIFFICULTIES.easy.cornerUse);
    expect(DIFFICULTIES.hard.mistakes).toBeLessThan(DIFFICULTIES.easy.mistakes);
    expect(DIFFICULTIES.hard.avoidance).toBeGreaterThan(DIFFICULTIES.easy.avoidance);
    for (const id of DIFFICULTY_ORDER) {
      const p = createAIProfile('balanced', id);
      // Only behaviour values are derived from difficulty; all keys belong to the driver profile.
      expect(Object.keys(p).sort()).toEqual([
        'aggression', 'avoidance', 'brakeDecel', 'cornerGrip', 'difficulty', 'id', 'laneBias', 'lookahead', 'mistakeRate', 'name',
        'nitroUse', 'personalityId', 'precision', 'reaction', 'speedCap', 'steerResponse',
      ]);
    }
    const easy = createAIProfile('balanced', 'easy'), hard = createAIProfile('balanced', 'hard');
    expect(hard.speedCap).toBeGreaterThan(easy.speedCap);
    expect(hard.precision).toBeGreaterThan(easy.precision);
    expect(hard.mistakeRate).toBeLessThan(easy.mistakeRate);
    expect(hard.avoidance).toBeGreaterThan(easy.avoidance);
    expect(hard.brakeDecel).toBeGreaterThanOrEqual(easy.brakeDecel);
    // Personalities stay ordered under the same difficulty.
    const aggro = createAIProfile('aggressive', 'medium'), tech = createAIProfile('technical', 'medium');
    expect(aggro.aggression).toBeGreaterThan(tech.aggression);
    expect(tech.precision).toBeGreaterThan(aggro.precision);
  });

  it('corner speed falls with curvature and grip; hard drivers use more of the available grip', () => {
    const hard = createAIProfile('balanced', 'hard'), easy = createAIProfile('balanced', 'easy');
    const tight = cornerSpeed(0.03, 0.52, 1, hard);
    const gentle = cornerSpeed(0.006, 0.52, 1, hard);
    expect(tight).toBeLessThan(gentle);
    expect(cornerSpeed(0.02, 0.52, 1, hard)).toBeGreaterThan(cornerSpeed(0.02, 0.52, 1, easy));
    expect(cornerSpeed(0.02, 0.52, 0.82, hard)).toBeLessThan(cornerSpeed(0.02, 0.52, 1, hard));
    expect(cornerSpeed(0.02, 0.25, 1, hard)).toBeLessThan(cornerSpeed(0.02, 0.65, 1, hard));
    // Zero curvature is clamped to a very gentle bend, never infinite.
    expect(Number.isFinite(cornerSpeed(0, 0.52, 1, hard))).toBe(true);
    expect(straightSpeed(hard, 0.52, 1)).toBeGreaterThan(straightSpeed(easy, 0.52, 1));
    expect(straightSpeed(hard, 0.25, 0.82)).toBeLessThan(straightSpeed(hard, 0.65, 1));
  });

  it('plans lower target speeds before tight corners and accelerates out on straights', () => {
    const path = kaldvik();
    const profile = createAIProfile('balanced', 'hard');
    const frame = createRoadFrame();
    let cornerS = 200, bestK = 0;
    for (let s = 80; s < path.length - 120; s += 4) {
      path.frameAt(s, frame);
      if (Math.abs(frame.curvature) > bestK) { bestK = Math.abs(frame.curvature); cornerS = s; }
    }
    expect(bestK).toBeGreaterThan(0.01);
    const mu = 0.52;
    const maxStraight = straightSpeed(profile, mu, 1);
    const approach = planTargetSpeed(path, Math.max(20, cornerS - 40), mu, 1, profile);
    const inside = planTargetSpeed(path, cornerS, mu, 1, profile);
    expect(inside.targetSpeed).toBeLessThan(maxStraight * 0.7);
    expect(inside.straightAhead).toBe(false);
    expect(inside.targetSpeed).toBeLessThan(profile.speedCap);
    expect(approach.targetSpeed).toBeLessThan(maxStraight);
    expect(approach.brakeDistance).toBeGreaterThan(0);
    expect(inside.targetSpeed).toBeLessThanOrEqual(approach.targetSpeed + 0.5);
    expect(inside.maxCurvatureAhead).toBeGreaterThanOrEqual(bestK * 0.05);
    // Straight section: full straight-line target, no braking needed.
    path.frameAt(1750, frame);
    const straight = planTargetSpeed(path, 1750, mu, 1, profile);
    expect(straight.straightAhead).toBe(true);
    expect(straight.targetSpeed).toBeGreaterThan(straight.maxStraight * 0.95);
    // Hard difficulty plans faster through the same corner than easy.
    const easy = createAIProfile('balanced', 'easy');
    expect(planTargetSpeed(path, cornerS - 30, mu, 1, profile).targetSpeed).toBeGreaterThanOrEqual(planTargetSpeed(path, cornerS - 30, mu, 1, easy).targetSpeed);
  });

  it('pure-pursuit steering points toward the target side', () => {
    const left = computePurePursuitSteer(0, 0, 0, -1, 1, 0, -8, -12, 20, 0.55, 2.6, 12, 0, 0.04); // target ahead-left (negative x)
    const right = computePurePursuitSteer(0, 0, 0, -1, 1, 0, 8, -12, 20, 0.55, 2.6, 12, 0, 0.04); // target ahead-right
    const straight = computePurePursuitSteer(0, 0, 0, -1, 1, 0, 0, -12, 20, 0.55, 2.6, 12, 0, 0.04);
    expect(left).toBeGreaterThan(0);
    expect(right).toBeLessThan(0);
    expect(Math.abs(straight)).toBeLessThan(0.05);
    // Target directly behind must not produce NaN.
    expect(Number.isFinite(computePurePursuitSteer(0, 0, 0, -1, 1, 0, 0, 12, 20, 0.55, 2.6, 12, 0, 0.04))).toBe(true);
  });

  it('decides believable overtakes, follows safely and opens a lane beside a car', () => {
    const hard = createAIProfile('aggressive', 'hard');
    const self = { id: 'self', s: 100, lateral: 0, speed: 32 };
    const slowLeader = { id: 'ai-1', s: 118, lateral: 0, speed: 20 };
    const free = decideAvoidance(self, [slowLeader], hard);
    expect(free.overtaking).toBe(true);
    expect(Math.abs(free.targetLateral)).toBeGreaterThan(2);
    expect(free.targetLateral).toBeGreaterThanOrEqual(-AI_LATERAL_LIMIT);
    expect(free.targetLateral).toBeLessThanOrEqual(AI_LATERAL_LIMIT);
    // Very close: speed target drops below the player's speed so the AI does not ram the leader.
    const close = decideAvoidance({ ...self, s: 110 }, [slowLeader], hard);
    expect(close.speedCap).toBeLessThan(self.speed);
    // Side by side: move away from the neighbouring car.
    const side = decideAvoidance({ id: 'self', s: 100, lateral: 0.4, speed: 30 }, [{ id: 'ai-2', s: 101, lateral: 1.2, speed: 30 }], hard);
    expect(side.targetLateral).toBeLessThan(0.4);
    // Passing lane occupied by a third car: no committed overtake on that side.
    const blocked = decideAvoidance(self, [slowLeader, { id: 'ai-3', s: 116, lateral: -2.95, speed: 25 }], hard);
    expect(blocked.overtaking === false || blocked.blockedBy !== null).toBe(true);
    // Aggressive profile is more willing to pass than a beginner at medium distance.
    const easyBeg = createAIProfile('beginner', 'easy');
    const farLeader = { id: 'ai-1', s: 135, lateral: 0, speed: 22 };
    const a = decideAvoidance({ id: 'self', s: 100, lateral: 0, speed: 30 }, [farLeader], hard);
    const b = decideAvoidance({ id: 'self', s: 100, lateral: 0, speed: 30 }, [farLeader], easyBeg);
    expect(a.overtaking || a.blockedBy === null).toBe(true);
    expect(b.overtaking).toBe(false);
    // Own observation is ignored.
    const solo = decideAvoidance(self, [self], hard);
    expect(solo.overtaking).toBe(false);
    expect(solo.blockedBy).toBeNull();
  });

  it('AIDriver runs the countdown hold, drives once green and brakes after the finish', () => {
    const path = kaldvik();
    const frame = path.frameAt(60, createRoadFrame());
    const basePose = {
      x: frame.x, z: frame.z, fx: frame.tx, fz: frame.tz, rx: frame.rx, rz: frame.rz,
      forwardSpeed: 0, yawRate: 0, upY: 1, nitroFuel: 0.5,
    };
    for (const personality of AI_PERSONALITY_ORDER) {
      const d = new AIDriver(path, personality as AIPersonalityId, 'medium', 1234, 60, { maxSteerAngle: 0.55, wheelbase: 2.6, trackHalfWidth: 0.8 }, 0);
      const hold = d.update(1 / 60, basePose, [], 1, false);
      expect(hold.input.handbrake).toBe(1);
      expect(hold.input.throttle).toBeGreaterThan(0);
      expect(hold.input.steer).toBe(0);
      const go = d.update(1 / 60, { ...basePose, forwardSpeed: 5 }, [], 1, true);
      expect(go.input.handbrake).toBe(0);
      expect(go.input.throttle).toBeGreaterThan(0.2);
      expect(Number.isFinite(go.input.steer)).toBe(true);
      expect(go.input.steer).toBeGreaterThanOrEqual(-1);
      expect(go.input.steer).toBeLessThanOrEqual(1);
      expect(go.targetSpeed).toBeGreaterThan(5);
      d.markFinished(100);
      const done = d.update(1 / 60, { ...basePose, forwardSpeed: 20 }, [], 1, true);
      expect(done.input.throttle).toBe(0);
      expect(done.input.brake).toBeGreaterThan(0.3);
      expect(d.finished).toBe(true);
      expect(d.finishTime).toBe(100);
      d.reset(60);
      expect(d.finished).toBe(false);
      expect(d.s).toBe(60);
    }
  });
});

describe('6.0 starting grid and race position tracking', () => {
  it('builds a staggered two-wide grid with the player in slot 2', () => {
    const grid = buildGridLayout(48, 6, PLAYER_GRID_SLOT);
    expect(grid.slots).toHaveLength(6);
    expect(grid.opponents).toHaveLength(5);
    expect(grid.player.slot).toBe(2);
    expect(grid.player.row).toBe(1);
    expect(grid.player.col).toBe(0);
    expect(grid.player.lateral).toBe(-GRID_LANE_OFFSET);
    expect(Math.abs(grid.player.lateral) < ROAD_HALF_WIDTH).toBe(true);
    expect(grid.slots.map((g) => g.slot)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(grid.slots[0].s).toBe(48);
    expect(grid.slots[1].s).toBe(48);
    expect(grid.slots[2].s).toBeLessThan(grid.slots[1].s);
    expect(grid.slots[4].s).toBe(grid.slots[5].s);
    expect(grid.slots[4].s).toBeLessThan(grid.slots[2].s);
    // Every grid position is unique.
    const keys = new Set(grid.slots.map((g) => `${g.s}:${g.lateral.toFixed(2)}`));
    expect(keys.size).toBe(6);
    // Clamps bad player slot / tiny grids.
    const two = buildGridLayout(48, 1, 99);
    expect(two.slots).toHaveLength(2);
    expect(two.player.slot).toBe(1);
  });

  it('ranks finishers by time, then road progress, and updates positions live', () => {
    const states: RaceProgressState[] = [
      { id: 'player', s: 600, finished: false, finishTime: null },
      { id: 'ai-1', s: 700, finished: false, finishTime: null },
      { id: 'ai-2', s: 100, finished: true, finishTime: 82.5 },
      { id: 'ai-3', s: 120, finished: true, finishTime: 80.1 },
    ];
    const ranked = rankRacers(states);
    expect(ranked.map((r) => r.id)).toEqual(['ai-3', 'ai-2', 'ai-1', 'player']);
    expect(ranked.map((r) => r.position)).toEqual([1, 2, 3, 4]);
    expect(racePositionFor(states, 'player')).toEqual({ position: 4, total: 4 });
    states[0].s = 800;
    expect(racePositionFor(states, 'player')).toEqual({ position: 3, total: 4 });
    states[0].s = 900; states[0].finished = true; states[0].finishTime = 85;
    expect(racePositionFor(states, 'player').position).toBe(3);
    expect(distanceRemaining(700, 1748)).toBe(1048);
    expect(distanceRemaining(1900, 1748)).toBe(0);
  });
});

describe('6.0 time-trial ghost system', () => {
  it('records at 20 Hz, adds a finish sample and rejects dirty runs', () => {
    const rec = new GhostRecorder();
    rec.reset();
    const p = new Vector3(0, 0, 0), q = new Quaternion();
    rec.record(0, p, q, 10, 48);
    rec.record(0.01, p.set(1, 0, 0), q, 10, 49); // too early: ignored
    p.set(2, 0, 0); rec.record(0.05, p, q, 12, 50);
    p.set(4, 0, 0); rec.record(0.1, p, q, 14, 52);
    p.set(6, 0, 0); rec.finish(1.0, p, q, 14, 54);
    const run = rec.finalize('vargen-r7', true, 1000);
    expect(run).not.toBeNull();
    expect(run!.time).toBe(1.0);
    expect(run!.samples).toHaveLength(4);
    expect(run!.samples[1]).toMatchObject({ t: 0.05, x: 2, s: 50 });
    expect(run!.samples[3]).toMatchObject({ t: 1.0, x: 6, s: 54 });
    expect(run!.vehicleId).toBe('vargen-r7');
    expect(rec.isClean).toBe(true);
    // A reset / recovery teleport makes the recording dirty.
    rec.markDirty();
    expect(rec.isClean).toBe(false);
    expect(rec.finalize('vargen-r7', true)).toBeNull();
    expect(rec.finalize('vargen-r7', false)).toBeNull();
    // Reset starts a fresh clean recording.
    rec.reset();
    expect(rec.isClean).toBe(true);
    expect(rec.sampleCount).toBe(0);
    expect(rec.finalize('vargen-r7', true)).toBeNull();
    // Overflow is rejected.
    const big = new GhostRecorder();
    for (let i = 0; i < MAX_GHOST_SAMPLES + 5; i++) big.record(i * 0.05, p, q, 10, 48 + i);
    expect(big.isClean).toBe(false);
    expect(big.finalize('vargen-r7', true)).toBeNull();
  });

  it('interpolates position, speed and rotation deterministically at any timestamp', () => {
    const q0 = new Quaternion(0, 0, 0, 1);
    const q1 = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    const run: GhostRun = {
      version: 1, vehicleId: 'vargen-r7', time: 2, recordedAt: 5,
      samples: [
        { t: 0, x: 0, y: 1, z: 0, qx: q0.x, qy: q0.y, qz: q0.z, qw: q0.w, speed: 10, s: 48 },
        { t: 1, x: 10, y: 1, z: 0, qx: q1.x, qy: q1.y, qz: q1.z, qw: q1.w, speed: 20, s: 58 },
        { t: 2, x: 30, y: 2, z: 0, qx: q1.x, qy: q1.y, qz: q1.z, qw: q1.w, speed: 30, s: 78 },
      ],
    };
    const mid = ghostPoseAt(run, 0.5);
    expect(mid.x).toBeCloseTo(5, 5);
    expect(mid.y).toBeCloseTo(1, 5);
    expect(mid.speed).toBeCloseTo(15, 5);
    expect(mid.s).toBeCloseTo(53, 5);
    expect(mid.done).toBe(false);
    const len = Math.hypot(mid.qx, mid.qy, mid.qz, mid.qw);
    expect(len).toBeCloseTo(1, 5);
    expect(mid.qy).toBeCloseTo(Math.sin(Math.PI / 8), 4);
    expect(mid.qw).toBeCloseTo(Math.cos(Math.PI / 8), 4);
    // Timestamp in a non-uniform second interval.
    const late = ghostPoseAt(run, 1.75);
    expect(late.x).toBeCloseTo(25, 5);
    expect(late.y).toBeCloseTo(1.75, 5);
    // Before the first sample holds it; after the last returns the final pose with done.
    expect(ghostPoseAt(run, -3).x).toBe(0);
    const end = ghostPoseAt(run, 9);
    expect(end.x).toBe(30);
    expect(end.done).toBe(true);
    // Deterministic repeated calls give identical values.
    const a = ghostPoseAt(run, 1.25), b = ghostPoseAt(run, 1.25);
    expect(a.x).toBe(b.x); expect(a.qy).toBe(b.qy); expect(a.s).toBe(b.s);
    expect(ghostPoseAt(run, 0.5).x).toBeCloseTo(mid.x, 6);
  });

  it('computes the time difference against the ghost from road progress', () => {
    const q = new Quaternion();
    const run: GhostRun = {
      version: 1, vehicleId: 'vargen-r7', time: 10, recordedAt: 1,
      samples: [
        { t: 0, x: 0, y: 0, z: 0, qx: q.x, qy: q.y, qz: q.z, qw: q.w, speed: 10, s: 48 },
        { t: 5, x: 50, y: 0, z: 0, qx: q.x, qy: q.y, qz: q.z, qw: q.w, speed: 10, s: 98 },
        { t: 10, x: 120, y: 0, z: 0, qx: q.x, qy: q.y, qz: q.z, qw: q.w, speed: 10, s: 168 },
      ],
    };
    // Ghost reached s=73 at t=2.5. Player at s=73 and t=2.0 is 0.5s ahead (negative).
    expect(ghostDeltaAt(run, 73, 2.0)).toBeCloseTo(-0.5, 5);
    expect(ghostDeltaAt(run, 73, 3.0)).toBeCloseTo(0.5, 5);
    expect(ghostDeltaAt(run, 48, 0.4)).toBeCloseTo(0.4, 5);
    expect(ghostDeltaAt(run, 400, 11)).toBeCloseTo(1, 5);
    expect(ghostDeltaAt(run, 73, 2.5)).toBeCloseTo(0, 5);
    expect(ghostDeltaAt({ ...run, samples: run.samples.slice(0, 1) }, 60, 1)).toBeNull();
  });

  it('sanitises and migrates ghost saves (v0 single run and corrupt data)', () => {
    const q = new Quaternion();
    const legacy = {
      vehicleId: 'nordkapp-s', time: 3, recordedAt: 9,
      samples: [
        { t: 0, x: 0, y: 0, z: 0, qx: q.x, qy: q.y, qz: q.z, qw: q.w, speed: 5, s: 48 },
        { t: 3, x: 30, y: 0, z: 0, qx: q.x, qy: q.y, qz: q.z, qw: q.w, speed: 8, s: 78 },
        { t: 'bad', x: 1, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, speed: 1, s: 1 },
      ],
    };
    const migrated = migrateGhostStore(legacy);
    expect(migrated.version).toBe(1);
    expect(migrated.best.timetrial!.vehicleId).toBe('nordkapp-s');
    expect(migrated.best.timetrial!.samples).toHaveLength(2);
    expect(migrateGhostStore(null)).toEqual({ version: 1, best: {} });
    expect(migrateGhostStore('garbage')).toEqual({ version: 1, best: {} });
    expect(migrateGhostStore([legacy]).best.timetrial!.samples).toHaveLength(2);
    const v1 = migrateGhostStore({ version: 1, best: { timetrial: legacy, broken: { samples: 'no' } } });
    expect(v1.best.timetrial!.samples).toHaveLength(2);
    expect(v1.best.broken).toBeUndefined();
    // Duplicate timestamps are nudged apart; a run whose samples are all out of order is rejected.
    const dupRun: GhostRun = {
      version: 1, vehicleId: 'vargen-r7', time: 2, recordedAt: 1,
      samples: [
        { t: 0.5, x: 5, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, speed: 10, s: 53 },
        { t: 0.5, x: 6, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, speed: 10, s: 54 },
        { t: 1, x: 10, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, speed: 10, s: 58 },
      ],
    };
    const sanitized = migrateGhostStore({ version: 1, best: { timetrial: dupRun } }).best.timetrial;
    expect(sanitized!.samples).toHaveLength(3);
    expect(sanitized!.samples[1].t).toBeGreaterThan(sanitized!.samples[0].t);
    const backwardsRun: GhostRun = {
      version: 1, vehicleId: 'vargen-r7', time: 2, recordedAt: 1,
      samples: [
        { t: 1, x: 10, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, speed: 10, s: 58 },
        { t: 0.5, x: 5, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, speed: 10, s: 53 },
      ],
    };
    expect(migrateGhostStore({ version: 1, best: { timetrial: backwardsRun } }).best.timetrial).toBeUndefined();
  });

  it('persists only faster clean ghosts and skips slower ones', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    const make = (time: number, x: number): GhostRun => ({
      version: 1, vehicleId: 'vargen-r7', time, recordedAt: 1,
      samples: [
        { t: 0, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, speed: 10, s: 48 },
        { t: time, x, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, speed: 10, s: 48 + x },
      ],
    });
    expect(loadBestGhost('timetrial')).toBeNull();
    expect(saveBestGhost(make(90, 90), 'timetrial')).toBe(true);
    expect(loadBestGhost('timetrial')!.time).toBe(90);
    expect(saveBestGhost(make(95, 80), 'timetrial')).toBe(false);
    expect(loadBestGhost('timetrial')!.time).toBe(90);
    expect(saveBestGhost(make(80, 100), 'timetrial')).toBe(true);
    expect(loadBestGhost('timetrial')!.time).toBe(80);
    // Garbage in storage falls back to an empty store, never throws.
    localStorage.setItem(GHOST_STORAGE_KEY, '{broken');
    expect(loadBestGhost('timetrial')).toBeNull();
    // Versioned store round-trip.
    const store: GhostStore = { version: 1, best: { timetrial: make(70, 110) } };
    saveGhostStore(store);
    expect(loadBestGhost('timetrial')!.samples[1].s).toBe(158);
    // Interrupted / non-clean runs are not saved.
    expect(saveBestGhost(null, 'timetrial')).toBe(false);
  });
});

describe('6.0 events and career progression', () => {
  it('defines six events with unique objectives, rewards and unlock levels', () => {
    expect(EVENT_ORDER).toEqual([
      'short_sprint', 'time_trial', 'drift_competition', 'long_distance', 'technical_mountain', 'night_race',
      'touge_sprint', 'autobahn_attack', 'port_sprint', 'forest_endurance', 'coast_storm', 'city_night',
    ]);
    expect(Object.keys(EVENTS)).toHaveLength(12);
    const names = new Set(EVENT_ORDER.map((id) => EVENTS[id].name));
    expect(names.size).toBe(12);
    expect(EVENTS.short_sprint.mode).toBe('sprint');
    expect(EVENTS.time_trial.mode).toBe('timetrial');
    expect(EVENTS.drift_competition.mode).toBe('drift');
    expect(EVENTS.long_distance.mode).toBe('endless');
    expect(EVENTS.technical_mountain.weather).toBe('snowfall');
    expect(EVENTS.night_race.weather).toBe('night');
    for (const id of EVENT_ORDER) {
      const e = EVENTS[id];
      expect(e.xp).toBeGreaterThan(0);
      expect(e.unlockLevel).toBeGreaterThanOrEqual(1);
      expect(e.objective.length).toBeGreaterThan(5);
      expect(() => evaluateEvent(e, raceResult({}))).not.toThrow();
    }
  });

  it('evaluates completion conditions from real results', () => {
    const sprint = EVENTS.short_sprint;
    expect(evaluateEvent(sprint, raceResult({ race: true, position: 3, totalRacers: 6 })).completed).toBe(true);
    expect(evaluateEvent(sprint, raceResult({ race: true, position: 4, totalRacers: 6 })).completed).toBe(false);
    expect(evaluateEvent(sprint, raceResult({ race: true, position: 1, finished: false, reason: 'ended' })).completed).toBe(false);
    expect(evaluateEvent(sprint, raceResult({ race: true, position: 1, finished: false, reason: 'ended' })).valid).toBe(false);
    const mountain = EVENTS.technical_mountain;
    expect(evaluateEvent(mountain, raceResult({ race: true, position: 2 })).completed).toBe(true);
    expect(evaluateEvent(mountain, raceResult({ race: true, position: 3 })).completed).toBe(false);
    const long = EVENTS.long_distance;
    expect(evaluateEvent(long, raceResult({ mode: 'endless', race: true, position: 3 })).completed).toBe(true);
    expect(evaluateEvent(EVENTS.time_trial, raceResult({ mode: 'timetrial', clean: true })).completed).toBe(true);
    expect(evaluateEvent(EVENTS.time_trial, raceResult({ mode: 'timetrial', clean: false })).completed).toBe(false);
    expect(evaluateEvent(EVENTS.time_trial, raceResult({ mode: 'timetrial', clean: false })).valid).toBe(true);
    const drift = EVENTS.drift_competition;
    expect(evaluateEvent(drift, raceResult({ mode: 'drift', reason: 'time', score: 15000 })).completed).toBe(true);
    expect(evaluateEvent(drift, raceResult({ mode: 'drift', reason: 'time', score: 14999 })).completed).toBe(false);
    expect(evaluateEvent(drift, raceResult({ mode: 'drift', reason: 'ended', score: 20000 })).completed).toBe(false);
  });

  it('computes levels and XP progress with a scalable threshold table', () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(249)).toBe(1);
    expect(levelForXp(250)).toBe(2);
    expect(levelForXp(550)).toBe(3);
    expect(levelForXp(950)).toBe(4);
    expect(levelForXp(1500)).toBe(5);
    expect(levelForXp(2200)).toBe(6);
    expect(levelForXp(3100)).toBe(7);
    expect(levelForXp(-50)).toBe(1);
    expect(xpProgress(0)).toEqual({ level: 1, into: 0, need: 250, nextAt: 250 });
    expect(xpProgress(300)).toEqual({ level: 2, into: 50, need: 300, nextAt: 550 });
    expect(xpProgress(2500).need).toBe(900);
  });

  it('unlocks events by driver level and tracks completion records', () => {
    const career = resetCareer();
    expect(eventUnlocked(EVENTS.short_sprint, career)).toBe(true);
    expect(eventUnlocked(EVENTS.drift_competition, career)).toBe(false);
    career.xp = 550;
    expect(levelForXp(career.xp)).toBe(3);
    expect(eventUnlocked(EVENTS.drift_competition, career)).toBe(true);
    expect(eventUnlocked(EVENTS.long_distance, career)).toBe(true);
    expect(eventUnlocked(EVENTS.technical_mountain, career)).toBe(false);
    expect(eventUnlocked(EVENTS.night_race, career)).toBe(false);
  });

  it('applies career results: first completion, repeat scaling, records and race stats', () => {
    const c: CareerData = resetCareer();
    const result: CareerResultInput = {
      mode: 'sprint', race: true, finished: true, reason: 'finish', time: 96.4, score: 0, position: 2, totalRacers: 6, clean: true,
    };
    recordRaceStart(c);
    expect(c.stats.starts).toBe(1);
    const out1 = applyCareerResult(c, 'short_sprint', result, evaluateEvent(EVENTS.short_sprint, result), 1000);
    expect(out1).toMatchObject({ completed: true, firstCompletion: true, newRecord: true, leveledUp: false, xpGained: 220, levelAfter: 1 });
    expect(c.xp).toBe(220);
    expect(c.stats).toEqual({ starts: 1, finishes: 1, wins: 0, podiums: 1, bestPosition: 2 });
    expect(eventRecordFor(c, 'short_sprint')).toMatchObject({ runs: 1, completed: true, bestTime: 96.4, bestPosition: 2, bestXp: 220 });
    // Repeat completion with a better finish: 35 % XP, win + new best position/time.
    const better: CareerResultInput = { ...result, time: 92.1, position: 1 };
    const out2 = applyCareerResult(c, 'short_sprint', better, evaluateEvent(EVENTS.short_sprint, better), 2000);
    expect(out2.firstCompletion).toBe(false);
    expect(out2.completed).toBe(true);
    expect(out2.xpGained).toBe(77); // round(220 * 0.35)
    expect(out2.newRecord).toBe(true);
    expect(out2.prevBestTime).toBe(96.4);
    expect(out2.leveledUp).toBe(true); // 297 XP -> level 2
    expect(out2.levelAfter).toBe(2);
    expect(c.stats).toMatchObject({ finishes: 2, wins: 1, podiums: 2, bestPosition: 1 });
    expect(eventRecordFor(c, 'short_sprint').bestTime).toBe(92.1);
    // Missed objective: 25 % XP, still a finish but no podium / best record.
    const c2 = resetCareer();
    const miss: CareerResultInput = { ...result, position: 5, time: 110 };
    const out3 = applyCareerResult(c2, 'short_sprint', miss, evaluateEvent(EVENTS.short_sprint, miss), 3000);
    expect(out3.completed).toBe(false);
    expect(out3.xpGained).toBe(55);
    expect(c2.stats).toMatchObject({ finishes: 1, wins: 0, podiums: 0, bestPosition: 5 });
    expect(eventRecordFor(c2, 'short_sprint').completed).toBe(false);
    // DNF pays nothing and does not count as a finish.
    const dnf: CareerResultInput = { ...result, finished: false, reason: 'ended' };
    const out4 = applyCareerResult(c2, 'short_sprint', dnf, evaluateEvent(EVENTS.short_sprint, dnf), 4000);
    expect(out4.completed).toBe(false);
    expect(out4.xpGained).toBe(0);
    expect(c2.stats.finishes).toBe(1);
    expect(eventRecordFor(c2, 'short_sprint').runs).toBe(1);
  });

  it('tracks solo event records (time trial clean lap and drift score)', () => {
    const c = resetCareer();
    const tt: CareerResultInput = { mode: 'timetrial', finished: true, reason: 'finish', time: 104.2, score: 0, clean: true };
    const ttOut = applyCareerResult(c, 'time_trial', tt, evaluateEvent(EVENTS.time_trial, tt));
    expect(ttOut.completed).toBe(true);
    expect(eventRecordFor(c, 'time_trial').bestTime).toBe(104.2);
    expect(c.stats.finishes).toBe(0);
    // Dirty lap is a valid run but never completes the event or sets a record.
    const dirty: CareerResultInput = { ...tt, time: 99, clean: false };
    const dirtyOut = applyCareerResult(c, 'time_trial', dirty, evaluateEvent(EVENTS.time_trial, dirty));
    expect(dirtyOut.completed).toBe(false);
    expect(dirtyOut.xpGained).toBe(40); // valid finish that misses the clean-lap objective: 25 %
    expect(dirtyOut.newRecord).toBe(false);
    expect(eventRecordFor(c, 'time_trial').bestTime).toBe(104.2);
    const drift: CareerResultInput = { mode: 'drift', finished: true, reason: 'time', time: 90, score: 16250 };
    const driftOut = applyCareerResult(c, 'drift_competition', drift, evaluateEvent(EVENTS.drift_competition, drift));
    expect(driftOut.completed).toBe(true);
    expect(eventRecordFor(c, 'drift_competition').bestScore).toBe(16250);
    expect(c.xp).toBe(160 + 40 + 220);
  });

  it('migrates legacy stats and malformed career saves', () => {
    const empty = migrateCareer(null, undefined);
    expect(empty).toMatchObject({ version: 2, xp: 0, level: 1, history: [] });
    expect(empty.stats).toEqual({ starts: 0, finishes: 0, wins: 0, podiums: 0, bestPosition: null });
    const migrated = migrateCareer(null, { runs: 4, sprintBest: 100, timetrialBest: 95, driftBest: 8000, lastUpdated: 123 });
    expect(migrated.migratedFrom).toBe('stats.v1');
    expect(migrated.xp).toBe(4 * 25 + 80 + 100 + 40);
    expect(migrated.level).toBe(levelForXp(migrated.xp));
    expect(migrated.updatedAt).toBe(123);
    expect(migrated.stats.starts).toBe(0);
    // Legacy stats without runs do not fabricate progress.
    expect(migrateCareer(null, { runs: 0 }).migratedFrom).toBeUndefined();
    // Corrupt / old career documents are sanitised, not trusted.
    const raw = migrateCareer({
      version: 0, xp: '9001', stats: { starts: -4, finishes: 3, wins: 1, podiums: '2', bestPosition: 0 },
      events: { short_sprint: { runs: 2, completed: true, bestTime: -5, bestPosition: 1.6, bestScore: 'x' }, bad: 'nope' },
    });
    expect(raw.xp).toBe(0);
    expect(raw.migratedFrom).toBe('career.v0');
    expect(raw.stats).toEqual({ starts: 0, finishes: 3, wins: 1, podiums: 0, bestPosition: null });
    expect(raw.events.short_sprint).toMatchObject({ runs: 2, completed: true, bestTime: null, bestPosition: 2, bestScore: 0 });
    expect(raw.events.bad).toBeUndefined();
    expect(migrateCareer({ version: 1, xp: 600, stats: { starts: 2, finishes: 2, wins: 0, podiums: 1, bestPosition: 2 }, events: {} }).level).toBe(3);
  });

  it('persists career data and seeds from legacy stats on first load', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    expect(loadCareer()).toMatchObject({ xp: 0, level: 1 });
    localStorage.setItem('nivorun.stats.v1', JSON.stringify({ ...defaultStats(), runs: 5, sprintBest: 101, timetrialBest: null }));
    const seeded = loadCareer();
    expect(seeded.migratedFrom).toBe('stats.v1');
    expect(seeded.xp).toBe(5 * 25 + 80);
    seeded.xp = 600;
    recordRaceStart(seeded);
    saveCareer(seeded);
    const loaded = loadCareer();
    expect(loaded.xp).toBe(600);
    expect(loaded.level).toBe(3);
    expect(loaded.stats.starts).toBe(1);
    localStorage.setItem(CAREER_STORAGE_KEY, 'not json');
    expect(loadCareer().xp).toBe(0);
  });

  it('keeps race event results out of solo personal-best stats while still counting runs', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    const settings = defaultSettings();
    expect(settings.game.ghosts).toBe(true);
    expect(settings.game.difficulty).toBe('medium');
    settings.game.ghosts = false;
    settings.game.difficulty = 'hard';
    saveSettings(settings);
    const loaded = loadSettings();
    expect(loaded.game.ghosts).toBe(false);
    expect(loaded.game.difficulty).toBe('hard');
    // Invalid values fall back safely.
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY)!);
    raw.game.difficulty = 'impossible';
    raw.game.ghosts = 'yes';
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(raw));
    const fixed = loadSettings();
    expect(fixed.game.difficulty).toBe('medium');
    expect(fixed.game.ghosts).toBe(true);
    // Race results do not overwrite solo sprint / endless records.
    const st = defaultStats();
    const race = applyRunResult(st, raceResult({ mode: 'sprint', race: true, time: 60, eventId: 'short_sprint', position: 1, totalRacers: 6 }));
    expect(race.record).toBe(false);
    expect(st.sprintBest).toBeNull();
    expect(st.runs).toBe(1);
    const endurance = applyRunResult(st, raceResult({ mode: 'endless', race: true, distanceM: 3000, eventId: 'long_distance' }));
    expect(endurance.record).toBe(false);
    expect(st.endlessBest).toBe(0);
    const solo = applyRunResult(st, raceResult({ mode: 'sprint', time: 101, splits: [10, 20, 30, 40, 50, 60] }));
    expect(solo.record).toBe(true);
    expect(st.sprintBest).toBe(101);
    // Time trial records still count normal laps (and clean event laps).
    const trial = applyRunResult(st, raceResult({ mode: 'timetrial', time: 99, eventId: 'time_trial' }));
    expect(trial.record).toBe(true);
    expect(st.timetrialBest).toBe(99);
  });
});
