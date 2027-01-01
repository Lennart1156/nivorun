import { describe, it, expect } from 'vitest';
import { KALDVIK_FEATURES, KALDVIK_SEGMENTS, RoadPath, createRoadFrame, type RoadSegment } from '../src/game/RoadPath';
import { SURFACES } from '../src/config/physics';
import { getVehicle } from '../src/config/vehicles';
import {
  AI_PERSONALITIES, AI_PERSONALITY_ORDER, AI_LATERAL_LIMIT, AIDriver, cornerSpeed, straightSpeed, planTargetSpeed,
  racingLineOffset, decideAvoidance, createAIProfile, computePurePursuitSteer,
} from '../src/game/AIDriver';
import { DIFFICULTIES, DIFFICULTY_ORDER, difficultyProfile } from '../src/game/Difficulty';
import { AI_ROSTER_MIXED, AI_ROSTER_SNOW, isSnowEvent, selectAIRoster } from '../src/game/AIRoster';
import { AITelemetryRecorder } from '../src/game/AITelemetry';

const seg = (length: number, curvature: number, surface: RoadSegment['surface'] = 'packed_snow'): RoadSegment =>
  ({ length, curvature, grade: 0, surface, blend: 8 });

const kaldvik = (): RoadPath => RoadPath.fromSegments(KALDVIK_SEGMENTS, 1, KALDVIK_FEATURES);

describe('AI corner speed and speed planning (6.1)', () => {
  const prof = createAIProfile('balanced', 'medium');

  it('uses real surface grip: snow faster than ice, wet slower than dry', () => {
    const k = 0.02;
    const ice = cornerSpeed(k, SURFACES.ice.mu, 1, prof);
    const snow = cornerSpeed(k, SURFACES.packed_snow.mu, 1, prof);
    const wet = cornerSpeed(k, SURFACES.wet_asphalt.mu, 1, prof);
    const dry = cornerSpeed(k, SURFACES.dry_asphalt.mu, 1, prof);
    expect(ice).toBeLessThan(snow);
    expect(snow).toBeLessThan(wet);
    expect(wet).toBeLessThan(dry);
    // sqrt scaling with lateral acceleration.
    expect(snow / ice).toBeCloseTo(Math.sqrt(SURFACES.packed_snow.mu / SURFACES.ice.mu), 2);
    // Weather grip reduces corner speed (snowfall 0.9 vs winter day 1.0).
    expect(cornerSpeed(k, SURFACES.packed_snow.mu, 0.9, prof)).toBeLessThan(snow);
  });

  it('a more precise / higher-grip driver plans faster corners; difficulty scales it', () => {
    const k = 0.02;
    const easy = cornerSpeed(k, 0.52, 1, createAIProfile('balanced', 'easy'));
    const medium = cornerSpeed(k, 0.52, 1, createAIProfile('balanced', 'medium'));
    const hard = cornerSpeed(k, 0.52, 1, createAIProfile('balanced', 'hard'));
    expect(easy).toBeLessThan(medium);
    expect(medium).toBeLessThan(hard);
    expect(cornerSpeed(k, 0.52, 1, AI_PERSONALITIES.technical)).toBeGreaterThan(cornerSpeed(k, 0.52, 1, AI_PERSONALITIES.beginner));
  });

  it('straight-line target follows grip and difficulty pace without exceeding the cap', () => {
    const dry = straightSpeed(prof, SURFACES.dry_asphalt.mu, 1);
    const snow = straightSpeed(prof, SURFACES.packed_snow.mu, 1);
    expect(snow).toBeLessThan(dry);
    const easy = straightSpeed(createAIProfile('balanced', 'easy'), 0.52, 1);
    const medium = straightSpeed(createAIProfile('balanced', 'medium'), 0.52, 1);
    const hard = straightSpeed(createAIProfile('balanced', 'hard'), 0.52, 1);
    expect(easy).toBeLessThan(medium);
    expect(medium).toBeLessThan(hard);
    expect(hard).toBeLessThanOrEqual(prof.speedCap * 1.12 + 1e-6);
  });

  it('ignores gentle bends (flat out) and plans braking for tight bends', () => {
    const straight = RoadPath.fromSegments([seg(100, 0), seg(300, 0), seg(100, 0)], 1);
    const gentle = RoadPath.fromSegments([seg(100, 0), seg(260, 0.0025), seg(200, 0)], 1);
    const tight = RoadPath.fromSegments([seg(100, 0), seg(160, 0.03), seg(200, 0)], 1);
    const f = createRoadFrame();
    const onStraight = planTargetSpeed(straight, 40, 0.52, 1, prof, f);
    const onGentle = planTargetSpeed(gentle, 40, 0.52, 1, prof, f);
    expect(onGentle.brakeDistance).toBe(0);
    expect(onGentle.targetSpeed).toBeCloseTo(onStraight.targetSpeed, 5);
    expect(onGentle.maxCurvatureAhead).toBeLessThan(0.004);
    const beforeTight = planTargetSpeed(tight, 30, 0.52, 1, prof, f);
    expect(beforeTight.brakeDistance).toBeGreaterThan(0);
    expect(beforeTight.targetSpeed).toBeLessThan(onStraight.targetSpeed);
    expect(beforeTight.straightAhead).toBe(false);
    // Closer to the bend the allowed speed drops (braking plan).
    const closer = planTargetSpeed(tight, 120, 0.52, 1, prof, f);
    expect(closer.targetSpeed).toBeLessThan(beforeTight.targetSpeed);
    // Hard difficulty plans a higher speed for the same bend than easy.
    const hardPlan = planTargetSpeed(tight, 30, 0.52, 1, createAIProfile('balanced', 'hard'), f);
    const easyPlan = planTargetSpeed(tight, 30, 0.52, 1, createAIProfile('balanced', 'easy'), f);
    expect(hardPlan.targetSpeed).toBeGreaterThan(easyPlan.targetSpeed);
    // Ice needs a lower corner speed than packed snow.
    const iceSegs = [seg(100, 0), seg(160, 0.03, 'ice'), seg(200, 0)];
    const icePlan = planTargetSpeed(RoadPath.fromSegments(iceSegs, 1), 30, 0.52, 1, prof, f);
    expect(icePlan.targetSpeed).toBeLessThan(beforeTight.targetSpeed);
  });

  it('racing line moves to the inside of a bend, more for precise drivers, and centres on straights', () => {
    const left = RoadPath.fromSegments([seg(100, 0), seg(200, 0.03), seg(200, 0)], 1);
    const right = RoadPath.fromSegments([seg(100, 0), seg(200, -0.03), seg(200, 0)], 1);
    const straight = RoadPath.fromSegments([seg(100, 0), seg(300, 0)], 1);
    const f = createRoadFrame();
    const prec = { precision: 0.95 };
    const rough = { precision: 0.3 };
    expect(racingLineOffset(left, 75, prec, f)).toBeLessThan(-0.3);
    expect(racingLineOffset(right, 75, prec, f)).toBeGreaterThan(0.3);
    expect(racingLineOffset(straight, 40, prec, f)).toBe(0);
    expect(Math.abs(racingLineOffset(left, 75, prec, f))).toBeGreaterThan(Math.abs(racingLineOffset(left, 75, rough, f)));
    expect(Math.abs(racingLineOffset(left, 75, prec, f))).toBeLessThanOrEqual(1.5);
  });

  it('pure-pursuit steering still points toward the target side', () => {
    const left = computePurePursuitSteer(0, 0, 0, -1, 1, 0, -8, -12, 20, 0.55, 2.6, 12, 0, 0.04);
    const right = computePurePursuitSteer(0, 0, 0, -1, 1, 0, 8, -12, 20, 0.55, 2.6, 12, 0, 0.04);
    const straight = computePurePursuitSteer(0, 0, 0, -1, 1, 0, 0, -12, 20, 0.55, 2.6, 12, 0, 0.04);
    expect(left).toBeGreaterThan(0.1);
    expect(right).toBeLessThan(-0.1);
    expect(Math.abs(straight)).toBeLessThan(1e-6);
    // Yaw-rate damping opposes an existing yaw.
    const yawing = computePurePursuitSteer(0, 0, 0, -1, 1, 0, 0, -12, 20, 0.55, 2.6, 12, 0.8, 0.04);
    expect(yawing).toBeLessThan(0);
  });
});

describe('AI traffic decisions (6.1)', () => {
  const hard = createAIProfile('aggressive', 'hard');
  const self = { id: 'self', s: 100, lateral: 0, speed: 32 };

  it('does not start an overtake when a bend is close', () => {
    const leader = { id: 'ai-1', s: 118, lateral: 0, speed: 20 };
    const open = decideAvoidance(self, [leader], hard, AI_LATERAL_LIMIT, true, 0);
    const bend = decideAvoidance(self, [leader], hard, AI_LATERAL_LIMIT, false, 0);
    expect(open.overtaking).toBe(true);
    expect(bend.overtaking).toBe(false);
    expect(bend.blockedBy).toBe('ai-1');
    expect(bend.targetLateral).toBe(0);
    // Still follows at a safe speed not to hit the slower leader.
    expect(bend.speedCap).toBeLessThan(self.speed);
  });

  it('opens a full lane to the free side beside another car', () => {
    const side = decideAvoidance({ id: 'self', s: 100, lateral: 0.4, speed: 30 }, [{ id: 'ai-2', s: 101, lateral: 1.2, speed: 30 }], hard);
    expect(side.evasive).toBe(true);
    expect(side.targetLateral).toBeCloseTo(1.2 - 2.5, 5);
    expect(side.targetLateral).toBeGreaterThanOrEqual(-AI_LATERAL_LIMIT);
    expect(side.overtaking).toBe(false);
  });

  it('holds the line and lifts when there is no room at the road edge', () => {
    const other = { id: 'ai-2', s: 101, lateral: 0.4, speed: 25 };
    const atEdge = decideAvoidance({ id: 'self', s: 100, lateral: 2.7, speed: 25 }, [other], hard);
    expect(atEdge.evasive).toBe(true);
    expect(atEdge.targetLateral).toBeCloseTo(2.7, 5);
    expect(atEdge.speedCap).toBeLessThan(25);
    expect(atEdge.speedCap).toBeCloseTo(24.6, 5);
  });

  it('holds the line and yields when boxed in between two cars', () => {
    const boxed = decideAvoidance(
      { id: 'self', s: 100, lateral: 0, speed: 28 },
      [{ id: 'left', s: 101, lateral: -1.8, speed: 27 }, { id: 'right', s: 101.5, lateral: 1.8, speed: 26 }],
      hard,
    );
    expect(boxed.evasive).toBe(true);
    expect(boxed.targetLateral).toBe(0);
    expect(boxed.speedCap).toBeLessThan(26);
    expect(boxed.overtaking).toBe(false);
  });

  it('follows at a safe gap instead of ramming a slower car', () => {
    const leader = { id: 'ai-1', s: 108, lateral: 0, speed: 20 };
    const close = decideAvoidance({ ...self, s: 100 }, [leader], hard);
    expect(close.speedCap).toBeLessThan(20);
    // Very close traffic is never negative or zero speed.
    const touching = decideAvoidance({ ...self, s: 103 }, [{ ...leader, s: 104.5 }], hard);
    expect(touching.speedCap).toBeGreaterThanOrEqual(2.5);
  });

  it('ignores its own observation entry', () => {
    const solo = decideAvoidance(self, [self], hard);
    expect(solo.overtaking).toBe(false);
    expect(solo.blockedBy).toBeNull();
    expect(solo.evasive).toBe(false);
  });
});

describe('AI roster and difficulty (6.1)', () => {
  it('uses AWD/FWD only on snow events and keeps every personality', () => {
    for (const w of ['winter_day', 'snowfall', 'heavy_snow', 'night', 'after_dark', 'fog']) {
      expect(isSnowEvent(w, null)).toBe(true);
      const roster = selectAIRoster(w, 5, null);
      expect(roster).toHaveLength(5);
      for (const r of roster) expect(getVehicle(r.vehicleId).drivetrain).not.toBe('RWD');
      expect(new Set(roster.map((r) => r.personality)).size).toBe(4);
    }
    // Event-driven snow events stay snow even with a neutral saved weather.
    expect(isSnowEvent('overcast', 'technical_mountain')).toBe(true);
    expect(isSnowEvent('clear', 'night_race')).toBe(true);
    expect(isSnowEvent('winter_day', 'short_sprint')).toBe(true);
  });

  it('Long Distance keeps the mixed roster with the RWD technical driver', () => {
    expect(isSnowEvent('overcast', 'long_distance')).toBe(false);
    expect(isSnowEvent('winter_day', 'long_distance')).toBe(false);
    const roster = selectAIRoster('winter_day', 5, 'long_distance');
    expect(roster.map((r) => r.vehicleId)).toContain('fjelldal-240');
    expect(roster.find((r) => r.vehicleId === 'fjelldal-240')?.personality).toBe('technical');
    const vehicles = new Set(roster.map((r) => r.vehicleId));
    expect(vehicles.size).toBe(3);
    expect(new Set(roster.map((r) => r.personality)).size).toBe(4);
  });

  it('mixed roster covers all vehicles and RWD is not in the snow roster', () => {
    expect(AI_ROSTER_MIXED.map((r) => r.vehicleId)).toContain('fjelldal-240');
    expect(AI_ROSTER_MIXED.map((r) => r.vehicleId)).toContain('vargen-r7');
    expect(AI_ROSTER_MIXED.map((r) => r.vehicleId)).toContain('nordkapp-s');
    for (const r of AI_ROSTER_SNOW) expect(getVehicle(r.vehicleId).drivetrain).not.toBe('RWD');
    for (const p of AI_PERSONALITY_ORDER) expect(AI_ROSTER_MIXED.some((r) => r.personality === p)).toBe(true);
  });

  it('roster repeats deterministically for larger grids', () => {
    const seven = selectAIRoster('snowfall', 7, null);
    expect(seven).toHaveLength(7);
    expect(seven[5]).toEqual(seven[0]);
    expect(seven[6]).toEqual(seven[1]);
  });

  it('difficulty profiles are ordered Easy < Medium < Hard in behaviour values', () => {
    const [easy, medium, hard] = DIFFICULTY_ORDER.map((id) => difficultyProfile(id));
    expect(easy.pace).toBeLessThan(medium.pace);
    expect(medium.pace).toBeLessThan(hard.pace);
    expect(easy.cornerUse).toBeLessThan(medium.cornerUse);
    expect(medium.cornerUse).toBeLessThan(hard.cornerUse);
    expect(easy.planning).toBeLessThan(medium.planning);
    expect(medium.planning).toBeLessThan(hard.planning);
    expect(easy.mistakes).toBeGreaterThan(medium.mistakes);
    expect(medium.mistakes).toBeGreaterThan(hard.mistakes);
    expect(easy.avoidance).toBeLessThan(medium.avoidance);
    expect(medium.avoidance).toBeLessThan(hard.avoidance);
    expect(easy.reaction).toBeLessThan(medium.reaction);
    expect(medium.reaction).toBeLessThan(hard.reaction);
    // Difficulty never changes vehicle physics: no grip/torque field exists on the profiles.
    expect(Object.keys(DIFFICULTIES.easy)).toEqual(Object.keys(DIFFICULTIES.hard));
  });

  it('merged AI profiles keep the difficulty ordering for every personality', () => {
    for (const p of AI_PERSONALITY_ORDER) {
      const e = createAIProfile(p, 'easy');
      const m = createAIProfile(p, 'medium');
      const h = createAIProfile(p, 'hard');
      expect(e.speedCap).toBeLessThan(m.speedCap);
      expect(m.speedCap).toBeLessThan(h.speedCap);
      expect(e.cornerGrip).toBeLessThan(m.cornerGrip);
      expect(m.cornerGrip).toBeLessThan(h.cornerGrip);
      expect(e.mistakeRate).toBeGreaterThan(m.mistakeRate);
      expect(m.mistakeRate).toBeGreaterThan(h.mistakeRate);
      expect(h.brakeDecel).toBeGreaterThanOrEqual(m.brakeDecel);
    }
    // Technical driver is the smoothest (steer response) and beginner the least precise.
    expect(AI_PERSONALITIES.technical.precision).toBeGreaterThan(AI_PERSONALITIES.beginner.precision);
    expect(AI_PERSONALITIES.beginner.mistakeRate).toBeGreaterThan(AI_PERSONALITIES.balanced.mistakeRate);
  });
});

describe('AI telemetry (6.1)', () => {
  it('aggregates real samples: speed, throttle/brake, corners, off-road, stuck, nitro, collisions', () => {
    const rec = new AITelemetryRecorder('ai-test');
    const base = { targetSpeed: 20, throttle: 0.8, brake: 0, lateral: 0.5, offRoad: false, recovering: false, nitro: false, curvature: 0 };
    rec.sample(1, { ...base, speed: 18 });
    rec.sample(1, { ...base, speed: 22, curvature: 0.02 }); // corner entry
    rec.sample(1, { ...base, speed: 12, throttle: 0, brake: 0.8, curvature: 0.02 }); // braking in corner
    rec.sample(1, { ...base, speed: 8, throttle: 0, brake: 0.3, curvature: 0.001, offRoad: true, lateral: 5.2, nitro: true }); // corner exit + offroad
    rec.sample(1, { ...base, speed: 0.4, throttle: 0.6, nitro: true, curvature: 0 });
    rec.sample(1, { ...base, speed: -1.2, throttle: 0, brake: 0.2, nitro: true });
    rec.addCollision(0.5);
    rec.addCollision(0);
    const r = rec.report({ name: 'TEST', personality: 'balanced', vehicleId: 'vargen-r7', difficulty: 'Medium' }, 123.4, null, 2, 3);
    expect(r.time).toBe(6);
    expect(r.avgSpeed).toBeCloseTo((18 + 22 + 12 + 8 + 0.4 + 0) / 6, 5);
    expect(r.maxSpeed).toBe(22);
    expect(r.avgTargetSpeed).toBe(20);
    expect(r.throttleShare).toBeCloseTo(3 / 6, 5); // samples 1, 2 and 5 (throttle > 0.1)
    expect(r.brakeShare).toBeCloseTo(3 / 6, 5);
    expect(r.hardBrakeShare).toBeCloseTo(1 / 6, 5); // only the 0.8 brake sample
    // Braking in samples 3, 4 and 6 happened well below the 20 m/s plan: wasted momentum.
    expect(r.unnecessaryBrakeTime).toBeCloseTo(3, 5);
    expect(r.cornerCount).toBe(1);
    expect(r.cornerEntrySpeed).toBe(22);
    expect(r.cornerExitSpeed).toBe(8);
    expect(r.offRoadTime).toBe(1);
    expect(r.lateralDeviationMax).toBe(5.2);
    expect(r.recoveries).toBe(2);
    expect(r.mistakes).toBe(3);
    expect(r.collisions).toBe(1);
    expect(r.nitroActivations).toBe(1);
    expect(r.nitroTime).toBe(3);
    expect(r.stuckTime).toBe(1); // |speed| < 1.0: only the 0.4 m/s sample (reverse is tracked separately)
    expect(r.reverseTime).toBe(1);
    expect(r.progressM).toBe(123.4);
    expect(r.finishTime).toBeNull();
  });

  it('flags braking while already slower than the plan as unnecessary', () => {
    const rec = new AITelemetryRecorder('x');
    rec.sample(1, { speed: 10, targetSpeed: 20, throttle: 0, brake: 0.6, lateral: 0, offRoad: false, recovering: false, nitro: false, curvature: 0 });
    const r = rec.report({ name: 'X', personality: 'balanced', vehicleId: 'vargen-r7', difficulty: 'Easy' }, 0, 10, 0, 0);
    expect(r.unnecessaryBrakeTime).toBe(1);
    expect(r.finishTime).toBe(10);
  });

  it('reset clears every accumulator', () => {
    const rec = new AITelemetryRecorder('x');
    rec.sample(2, { speed: 10, targetSpeed: 20, throttle: 1, brake: 0, lateral: 3, offRoad: true, recovering: false, nitro: true, curvature: 0.02 });
    rec.addCollision(1);
    rec.reset();
    const r = rec.report({ name: 'X', personality: 'balanced', vehicleId: 'vargen-r7', difficulty: 'Easy' }, 0, null, 0, 0);
    expect(r.time).toBe(0);
    expect(r.avgSpeed).toBe(0);
    expect(r.offRoadTime).toBe(0);
    expect(r.nitroActivations).toBe(0);
    expect(r.collisions).toBe(0);
    expect(r.cornerCount).toBe(0);
  });

  it('AIDriver.reset clears driver state and telemetry', () => {
    const path = kaldvik();
    const driver = new AIDriver(path, 'balanced', 'medium', 1234, 60, { maxSteerAngle: 0.56, wheelbase: 2.6, trackHalfWidth: 0.8 });
    driver.mistakeCount = 3;
    driver.recoveryCount = 2;
    driver.targetLateral = 1.5;
    driver.telemetry.sample(1, { speed: 10, targetSpeed: 20, throttle: 1, brake: 0, lateral: 0, offRoad: false, recovering: false, nitro: false, curvature: 0 });
    expect(driver.telemetry.sampleCount).toBe(1);
    driver.reset(48);
    expect(driver.s).toBe(48);
    expect(driver.lateral).toBe(0);
    expect(driver.targetLateral).toBe(0);
    expect(driver.targetSpeed).toBe(0);
    expect(driver.mistakeCount).toBe(0);
    expect(driver.recoveryCount).toBe(0);
    expect(driver.finished).toBe(false);
    expect(driver.telemetry.sampleCount).toBe(0);
  });
});
