import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { initRapier } from '../src/physics/rapier';
import { PHYSICS } from '../src/config/physics';
import { getVehicle } from '../src/config/vehicles';
import { VehiclePhysics, neutralInput, type VehicleInput } from '../src/physics/VehiclePhysics';
import { GROUND_FALL_DEPTH, isBelowGroundRecovery } from '../src/physics/GroundRecovery';
import { createGroundSample } from '../src/physics/Ground';
import { RoadPath, createRoadFrame } from '../src/game/RoadPath';
import { RoadWorld } from '../src/game/RoadWorld';

const DT = PHYSICS.fixedDt;
const mockMats = (): never => {
  const m = new THREE.MeshBasicMaterial();
  return { snowRunoffMat: m, roadMats: new Proxy({}, { get: () => m }) } as never;
};
const wrap = (a: number): number => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};
interface DriveStats {
  station: number;
  maxStation: number;
  minY: number;
  maxY: number;
  groundFaults: number;
  nonFinite: number;
  lostSupportSeconds: number;
  longestLoss: number;
  offRoadFraction: number;
  minGroundedWhileMoving: number;
  lowSupportSeconds: number;
  maxStepJump: number;
  vehicleY: number;
  groundY: number;
  belowRecovery: boolean;
}

/** Drives a real VehiclePhysics car with the same look-ahead autopilot as the browser tests. */
const autopilotDrive = (rw: RoadWorld, path: RoadPath, startS: number, seconds: number, minStation = 0): DriveStats => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = DT;
  const f = path.frameAt(startS, createRoadFrame());
  const car = new VehiclePhysics(world, getVehicle('vargen-r7'), rw, {
    x: f.x, y: f.y + PHYSICS.comHeight + 0.04, z: f.z, yaw: f.heading,
  });
  car.autoTransmission = true;
  const gs = createGroundSample();
  const tmp = createRoadFrame();
  const fo = createRoadFrame();
  let hint = startS;
  let station = startS;
  let prevStation = startS;
  let maxStation = startS;
  let minY = Infinity;
  let maxY = -Infinity;
  let nonFinite = 0;
  let lostTime = 0;
  let runLoss = 0;
  let longestLoss = 0;
  let offSteps = 0;
  let steps = 0;
  let minGroundedWhileMoving = 4;
  let lowSupportSeconds = 0;
  let maxStepJump = 0;
  const input: VehicleInput = { ...neutralInput() };
  const total = Math.round(seconds / DT);
  for (let i = 0; i < total; i++) {
    // Settle first (0.6 s) so the car rests on its springs before the controller starts.
    if (i * DT > 0.6) {
      if (i % 2 === 0) {
        hint = rw.query(car.position.x, car.position.z, gs, hint);
        const yaw = Math.atan2(-car.forward.x, -car.forward.z);
        const sp = Math.max(0, car.speed);
        path.frameAt(Math.min(path.length - 5, Math.max(0, gs.s) + 6 + sp * 0.55), tmp);
        let kmax = 0;
        for (let d = 4; d < 14 + sp * 2.2; d += 6) {
          path.frameAt(Math.min(path.length - 5, Math.max(0, gs.s) + d), fo);
          kmax = Math.max(kmax, Math.abs(fo.curvature));
        }
        const vt = Math.min(46, Math.sqrt(4.2 / Math.max(kmax, 0.0006)));
        const delta = wrap(tmp.heading - yaw) + Math.atan(1.6 * gs.lateral / (sp + 3));
        input.throttle = sp < vt - 0.5 ? 1 : 0;
        input.brake = sp > vt + 1 ? Math.min(1, (sp - vt) / 5) : 0;
        input.steer = Math.max(-1, Math.min(1, delta / 0.24));
        input.handbrake = 0;
        station = gs.s;
        const jump = Math.abs(station - prevStation);
        if (i > 60 && jump > maxStepJump) maxStepJump = jump;
        prevStation = station;
        if (station > maxStation) maxStation = station;
        if (car.speed > 0.5) {
          minGroundedWhileMoving = Math.min(minGroundedWhileMoving, car.groundedWheels);
        }
        if (!car.onRoad) offSteps++;
        if (i % 12 === 0) rw.update(car.position, station, 1);
      }
    }
    car.step(DT, input);
    steps++;
    const p = car.position;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z) || !Number.isFinite(car.velocity.y)) nonFinite++;
    if (!Number.isFinite(car.velocity.x) || !Number.isFinite(car.rpm) || !Number.isFinite(car.steerAngle)) nonFinite++;
    for (const w of car.wheelGround) if (!Number.isFinite(w.height) || !Number.isFinite(w.nx) || !Number.isFinite(w.ny) || !Number.isFinite(w.nz)) nonFinite++;
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    if (i * DT > 0.6) {
      if (car.speed > 0.5 && car.groundedWheels <= 2) lowSupportSeconds += DT;
      if (car.groundedWheels === 0) {
        lostTime += DT;
        runLoss += DT;
        longestLoss = Math.max(longestLoss, runLoss);
      } else {
        runLoss = 0;
      }
    }
    if (minStation > 0 && station >= minStation) break;
  }
  // Final ground under the car for the recovery check.
  hint = rw.query(car.position.x, car.position.z, gs, hint);
  const stats: DriveStats = {
    station, maxStation, minY, maxY, groundFaults: car.groundFaults, nonFinite,
    lostSupportSeconds: lostTime, longestLoss, offRoadFraction: offSteps / Math.max(1, steps),
    minGroundedWhileMoving, lowSupportSeconds, maxStepJump, vehicleY: car.position.y, groundY: gs.height,
    belowRecovery: isBelowGroundRecovery(car.position.y, gs.height),
  };
  car.dispose();
  world.free();
  return stats;
};

describe('NIVORUN 3.2 — ground recovery rule', () => {
  it('uses a depth below the local ground, not an absolute altitude floor', () => {
    expect(GROUND_FALL_DEPTH).toBe(9);
    expect(isBelowGroundRecovery(10, 10)).toBe(false);
    expect(isBelowGroundRecovery(10 - 8.9, 10)).toBe(false);
    expect(isBelowGroundRecovery(10 - 9.1, 10)).toBe(true);
    // Deep road altitude (below -30 m) with the car on the ground: never a reset.
    expect(isBelowGroundRecovery(-100, -99.5)).toBe(false);
    expect(isBelowGroundRecovery(-45.2, -45)).toBe(false);
    // Car really below the local ground: reset.
    expect(isBelowGroundRecovery(-110, -95)).toBe(true);
    expect(isBelowGroundRecovery(-30.2, -12)).toBe(true);
    // Broken values.
    expect(isBelowGroundRecovery(Number.NaN, 0)).toBe(true);
    expect(isBelowGroundRecovery(-Infinity, 0)).toBe(true);
    expect(isBelowGroundRecovery(0, Number.NaN)).toBe(false);
  });
});

describe('NIVORUN 3.2 — four-wheel suspension support on real road ground', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it('settles on all four wheels at rest far out on the endless road (4 km, 8 km)', () => {
    for (const station of [4000, 8000]) {
      const path = new RoadPath(20261228);
      const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
      world.timestep = DT;
      const rw = new RoadWorld(new THREE.Scene(), path, mockMats(), world, 'endless', 20261228);
      while (path.length < station + 600) path.extendEndless(520);
      try {
        const f = path.frameAt(station, createRoadFrame());
        // Spawn a little above the road and let gravity + springs settle.
        const car = new VehiclePhysics(world, getVehicle('vargen-r7'), rw, {
          x: f.x, y: f.y + PHYSICS.comHeight + 0.25, z: f.z, yaw: f.heading,
        });
        car.autoTransmission = true;
        const input = neutralInput();
        for (let i = 0; i < Math.round(2.5 / DT); i++) car.step(DT, input);
        expect(car.groundFaults, `faults at ${station}`).toBe(0);
        expect(car.groundedWheels, `grounded wheels at ${station}`).toBe(4);
        expect(car.onRoad, `onRoad at ${station}`).toBe(true);
        expect(Math.abs(car.position.y - (f.y + PHYSICS.comHeight))).toBeLessThan(0.25);
        for (let i = 0; i < 4; i++) {
          const w = car.wheelGround[i];
          expect(w.grounded, `wheel ${i} grounded`).toBe(true);
          expect(w.onRoad, `wheel ${i} on road`).toBe(true);
          expect(w.ny, `wheel ${i} normal`).toBeGreaterThan(0.9);
          expect(Number.isFinite(w.height) && Number.isFinite(w.nx) && Number.isFinite(w.nz)).toBe(true);
          expect(w.surface).toBe(f.surface);
          expect(Math.abs(w.s - station)).toBeLessThan(3);
          expect(Math.abs(w.hint - w.s)).toBeLessThan(1e-6);
        }
        car.dispose();
      } finally {
        rw.dispose();
        world.free();
      }
    }
  }, 60000);

  it('keeps four-wheel support while driving the endless road for several seeds (autopilot)', () => {
    for (const seed of [20261228, 7, 99, 4711]) {
      const path = new RoadPath(seed);
      const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
      const rw = new RoadWorld(new THREE.Scene(), path, mockMats(), world, 'endless', seed);
      try {
        const r = autopilotDrive(rw, path, 12, 75);
        expect(r.groundFaults, `seed ${seed} ground faults`).toBe(0);
        expect(r.nonFinite, `seed ${seed} non-finite values`).toBe(0);
        expect(r.maxStation, `seed ${seed} distance driven`).toBeGreaterThan(1000);
        expect(r.minGroundedWhileMoving, `seed ${seed} min grounded wheels while moving`).toBeGreaterThanOrEqual(2);
        // At least three wheels carry the car during almost all of the drive (a short crest can
        // unload one wheel for a moment).
        expect(r.lowSupportSeconds, `seed ${seed} low-support time`).toBeLessThan(0.6);
        expect(r.longestLoss, `seed ${seed} longest support loss`).toBeLessThan(0.4);
        expect(r.offRoadFraction, `seed ${seed} off-road fraction`).toBeLessThan(0.05);
        expect(r.maxStepJump, `seed ${seed} station jump per control step`).toBeLessThan(1.2);
        expect(r.belowRecovery, `seed ${seed} recovery flag on the road`).toBe(false);
      } finally {
        rw.dispose();
        world.free();
      }
    }
  }, 180000);

  it('stays supported on a road that descends far below -30 m altitude (old absolute floor bug)', () => {
    // 1400 m at -5.5 % grade: the road reaches about -77 m. Spawn near s=950 (about -52 m).
    const path = RoadPath.fromSegments([
      { length: 1400, curvature: 0, grade: -0.055, surface: 'packed_snow', blend: 0 },
    ], 4);
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const rw = new RoadWorld(new THREE.Scene(), path, mockMats(), world, 'endless', 4);
    try {
      const f0 = path.frameAt(950, createRoadFrame());
      expect(f0.y).toBeLessThan(-45);
      const r = autopilotDrive(rw, path, 950, 18);
      expect(r.minY, 'car went below -30 m').toBeLessThan(-45);
      expect(r.maxY).toBeLessThan(-30);
      expect(r.vehicleY).toBeLessThan(-30);
      expect(r.groundY).toBeLessThan(-30);
      expect(Math.abs(r.vehicleY - r.groundY)).toBeLessThan(0.8);
      expect(r.belowRecovery, 'car is on the local ground, not below it').toBe(false);
      expect(r.groundFaults).toBe(0);
      expect(r.nonFinite).toBe(0);
      expect(r.longestLoss).toBeLessThan(0.4);
      expect(r.minGroundedWhileMoving).toBeGreaterThanOrEqual(3);
      expect(r.maxStation).toBeGreaterThan(1100);
      // A car that is really under the local ground is still detected.
      expect(isBelowGroundRecovery(f0.y - 12, f0.y)).toBe(true);
    } finally {
      rw.dispose();
      world.free();
    }
  }, 60000);
});
