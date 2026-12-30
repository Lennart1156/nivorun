import { describe, it, expect, beforeAll } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { initRapier } from '../src/physics/rapier';
import { FlatGround } from '../src/physics/Ground';
import { VehiclePhysics } from '../src/physics/VehiclePhysics';
import { PHYSICS } from '../src/config/physics';
import { VEHICLES, getVehicle } from '../src/config/vehicles';
import { NITRO, NitroSystem } from '../src/physics/Nitro';
import { exhaustTips } from '../src/vehicles/NitroFX';

const DT = PHYSICS.fixedDt;

const makeCar = (id = 'vargen-r7'): VehiclePhysics => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = DT;
  const ground = new FlatGround(0, 'dry_asphalt');
  const car = new VehiclePhysics(world, getVehicle(id), ground, { x: 0, y: PHYSICS.comHeight + 0.04, z: 0, yaw: 0 });
  car.autoTransmission = true;
  return car;
};

const run = (car: VehiclePhysics, seconds: number, input: Partial<{ throttle: number; brake: number; steer: number; handbrake: number; nitro: number }>): void => {
  const steps = Math.round(seconds / DT);
  const full = { throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 0, ...input };
  for (let i = 0; i < steps; i++) car.step(DT, full);
};

describe('Nitro state machine', () => {
  it('drains at the configured rate and cuts out when the tank is empty', () => {
    const n = new NitroSystem();
    expect(n.fuel).toBe(NITRO.capacity);
    expect(n.ratio).toBe(1);
    n.step(1 / 60, true);
    expect(n.active).toBe(true);
    for (let i = 0; i < 59; i++) n.step(1 / 60, true);
    // One second of boost burns drainPerSec units.
    expect(n.fuel).toBeCloseTo(NITRO.capacity - NITRO.drainPerSec, 4);
    expect(n.level).toBe(1);
    const maxBurn = NITRO.capacity / NITRO.drainPerSec;
    for (let i = 0; i < Math.ceil(maxBurn * 60) + 5; i++) n.step(1 / 60, true);
    expect(n.fuel).toBe(0);
    expect(n.active).toBe(false);
    expect(n.level).toBeLessThan(0.05);
  });

  it('will not re-engage on an empty tank until it has recharged to the minimum', () => {
    const n = new NitroSystem();
    n.fuel = 0;
    n.step(1 / 60, true);
    expect(n.active).toBe(false);
    // No recharge during the delay.
    for (let i = 0; i < 40; i++) n.step(1 / 60, false);
    expect(n.fuel).toBe(0);
    // After the delay the tank refills slowly and cannot fire below minEngage.
    for (let i = 0; i < 60; i++) n.step(1 / 60, true);
    expect(n.fuel).toBeGreaterThan(0);
    expect(n.fuel).toBeLessThan(NITRO.minEngage);
    expect(n.active).toBe(false);
    n.fuel = NITRO.minEngage;
    n.step(1 / 60, true);
    expect(n.active).toBe(true);
  });

  it('recharges after the delay and is capped at capacity', () => {
    const n = new NitroSystem();
    n.fuel = 40;
    n.step(1, false);
    expect(n.fuel).toBe(40); // still inside the recharge delay
    n.step(0.1, false);
    expect(n.fuel).toBe(40); // 1.1 s < 1.2 s delay
    n.step(0.2, false); // crosses the delay: this step refills at the recharge rate
    expect(n.fuel).toBeCloseTo(40 + NITRO.rechargePerSec * 0.2, 4);
    n.step(2, false);
    expect(n.fuel).toBeCloseTo(40 + NITRO.rechargePerSec * 2.2, 4);
    n.step(60, false);
    expect(n.fuel).toBe(NITRO.capacity);
    n.reset();
    expect(n.fuel).toBe(NITRO.capacity);
    expect(n.level).toBe(0);
    expect(n.active).toBe(false);
  });

  it('needs both a request and permission (throttle, forward gear)', () => {
    const n = new NitroSystem();
    n.step(0.2, true, false);
    expect(n.active).toBe(false);
    expect(n.fuel).toBe(NITRO.capacity);
    n.step(0.2, false, true);
    expect(n.active).toBe(false);
  });
});

describe('Nitro in the vehicle physics', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it('adds noticeable acceleration without destabilising the car', () => {
    const plain = makeCar();
    const boosted = makeCar();
    run(plain, 1.0, {});
    run(boosted, 1.0, {});
    run(plain, 3.0, { throttle: 1 });
    run(boosted, 3.0, { throttle: 1, nitro: 1 });
    expect(boosted.nitroActive).toBe(true);
    expect(boosted.nitroLevel).toBeGreaterThan(0.9);
    expect(boosted.nitroFuel).toBeLessThan(NITRO.capacity - 60);
    expect(boosted.speedKmh).toBeGreaterThan(plain.speedKmh + 4);
    expect(Number.isFinite(boosted.position.x + boosted.position.y + boosted.position.z)).toBe(true);
    expect(boosted.position.y).toBeGreaterThan(0.4);
    expect(boosted.position.y).toBeLessThan(1.2);
    for (const w of boosted.wheels) expect(Number.isFinite(w.slipRatio + w.omega)).toBe(true);
  });

  it('is finite: a full tank burns out and speed stays bounded', () => {
    const car = makeCar();
    run(car, 1.0, {});
    let maxKmh = 0;
    const maxBurn = Math.round((NITRO.capacity / NITRO.drainPerSec + 1.05) / DT);
    for (let i = 0; i < maxBurn; i++) {
      car.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0, nitro: 1 });
      maxKmh = Math.max(maxKmh, car.speedKmh);
    }
    // One tank is burned out: the boost cuts and holds off while the tank refills.
    expect(car.nitroFuel).toBe(0);
    expect(car.nitroActive).toBe(false);
    expect(car.nitroLevel).toBeLessThan(0.05);
    // Holding the button longer only produces bounded pulses: no runaway acceleration.
    for (let i = 0; i < Math.round(6 / DT); i++) {
      car.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0, nitro: 1 });
      maxKmh = Math.max(maxKmh, car.speedKmh);
    }
    expect(maxKmh).toBeLessThan(400);
    expect(car.nitroFuel).toBeLessThanOrEqual(NITRO.capacity);
    expect(Math.hypot(car.position.x, car.position.z)).toBeLessThan(1200);
  });

  it('does not engage in reverse or with the throttle closed, and reset clears it', () => {
    const car = makeCar();
    run(car, 1.0, {});
    run(car, 1.0, { throttle: 1, nitro: 1 });
    expect(car.nitroActive).toBe(true);
    run(car, 0.5, { throttle: 0, nitro: 1 });
    expect(car.nitroActive).toBe(false);
    expect(car.nitroFuel).toBeLessThan(NITRO.capacity);
    car.resetTo({ x: 0, y: PHYSICS.comHeight + 0.04, z: 0, yaw: 0 });
    expect(car.nitroFuel).toBe(NITRO.capacity);
    expect(car.nitroActive).toBe(false);
    expect(car.nitroLevel).toBe(0);
    expect(car.boost).toBe(0);
    // Reverse: brake selects reverse at a standstill, nitro must stay off.
    run(car, 1.3, { brake: 1, nitro: 1 });
    expect(car.gear).toBe(-1);
    expect(car.nitroActive).toBe(false);
  });
});

describe('Exhaust tip anchors', () => {
  it('places every nitro flame at the real rear exhaust tip of each car', () => {
    for (const spec of VEHICLES) {
      const tips = exhaustTips(spec);
      expect(tips.length).toBeGreaterThanOrEqual(1);
      for (const [x, y, z] of tips) {
        expect(z).toBeGreaterThan(spec.wheelbase / 2); // behind the rear axle
        expect(z).toBeLessThanOrEqual(spec.model.length / 2 + 0.2);
        expect(Math.abs(x)).toBeLessThan(spec.model.width / 2);
        expect(y).toBeGreaterThan(0.2);
        expect(y).toBeLessThan(0.45);
      }
    }
  });
});
