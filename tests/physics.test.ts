import { describe, it, expect, beforeAll } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { initRapier } from '../src/physics/rapier';
import { FlatGround, type GroundProvider } from '../src/physics/Ground';
import { VehiclePhysics } from '../src/physics/VehiclePhysics';
import { PHYSICS, type SurfaceId } from '../src/config/physics';
import { VEHICLES, getVehicle } from '../src/config/vehicles';
import { clamp } from '../src/core/math';

const DT = PHYSICS.fixedDt;

const makeWorld = () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = DT;
  return world;
};

const spawnCar = (world: RAPIER.World, ground: GroundProvider, vehicleId = 'vargen-r7') => {
  const spec = getVehicle(vehicleId);
  const car = new VehiclePhysics(world, spec, ground, { x: 0, y: PHYSICS.comHeight + 0.04, z: 0, yaw: 0 });
  car.autoTransmission = true;
  return car;
};

const run = (car: VehiclePhysics, seconds: number, input: Partial<{ throttle: number; brake: number; steer: number; handbrake: number }>, cb?: (t: number) => void) => {
  const steps = Math.round(seconds / DT);
  const full = { throttle: 0, brake: 0, steer: 0, handbrake: 0, ...input };
  for (let i = 0; i < steps; i++) {
    car.step(DT, full);
    cb?.(i * DT);
  }
};

describe('Vehicle physics', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it('settles on its suspension at rest', () => {
    const world = makeWorld();
    const ground = new FlatGround(0, 'dry_asphalt');
    const car = spawnCar(world, ground);
    run(car, 1.5, {});
    expect(Number.isFinite(car.position.y)).toBe(true);
    expect(car.groundedWheels).toBe(4);
    expect(car.position.y).toBeGreaterThan(0.5);
    expect(car.position.y).toBeLessThan(0.72);
    expect(Math.abs(car.speedKmh)).toBeLessThan(1);
    for (const w of car.wheels) {
      expect(w.compression).toBeGreaterThan(0.03);
      expect(w.compression).toBeLessThan(0.2);
    }
  });

  it('accelerates, shifts gears and brakes to a stop', () => {
    const world = makeWorld();
    const ground = new FlatGround(0, 'dry_asphalt');
    const car = spawnCar(world, ground);
    run(car, 1, {});
    const speeds: number[] = [];
    run(car, 6, { throttle: 1 }, () => speeds.push(car.speedKmh));
     
    console.log('dry accel after 6s:', car.speedKmh.toFixed(1), 'km/h gear', car.gearLabel, 'rpm', car.rpm.toFixed(0));
    expect(car.speedKmh).toBeGreaterThan(90);
    expect(car.speedKmh).toBeLessThan(280);
    expect(car.gear).toBeGreaterThanOrEqual(2);

    // 114 km/h -> standstill needs about 3.5 s at the tyre grip limit (≈0.9 g).
    run(car, 4.2, { brake: 1 });
    console.log('after 4.2s brake:', car.speedKmh.toFixed(2), 'km/h gear', car.gearLabel);
    expect(car.speedKmh).toBeLessThan(3);

    run(car, 0.1, {});
    expect(car.speedKmh).toBeLessThan(5);
    // Holding brake at a standstill selects reverse in auto mode.
    run(car, 1.0, { brake: 1 });
    expect(car.gear).toBe(-1);
    expect(car.forwardSpeed).toBeLessThan(-0.5);
  });

  it('steers left and right with yaw response', () => {
    const world = makeWorld();
    const ground = new FlatGround(0, 'dry_asphalt');
    const car = spawnCar(world, ground);
    run(car, 1, {});
    run(car, 2, { throttle: 0.7 });
    const yaw0 = Math.atan2(-car.forward.x, -car.forward.z);
    run(car, 1.0, { throttle: 0.5, steer: 1 });
    const yaw1 = Math.atan2(-car.forward.x, -car.forward.z);
     
    console.log('steer left yaw delta', (yaw1 - yaw0).toFixed(3), 'speed', car.speedKmh.toFixed(1));
    expect(yaw1 - yaw0).toBeGreaterThan(0.08);
    run(car, 1.5, { throttle: 0.4, steer: -1 });
    const yaw2 = Math.atan2(-car.forward.x, -car.forward.z);
    expect(yaw2).toBeLessThan(yaw1);
  });

  it('rotates under handbrake + steering (drift)', () => {
    const world = makeWorld();
    const ground = new FlatGround(0, 'packed_snow');
    const car = spawnCar(world, ground);
    run(car, 1, {});
    run(car, 3.5, { throttle: 0.85 });
    const yaw0 = Math.atan2(-car.forward.x, -car.forward.z);
    let maxDrift = 0;
    run(car, 1.2, { throttle: 0.45, steer: 1, handbrake: 1 }, () => {
      maxDrift = Math.max(maxDrift, Math.abs(car.driftAngle));
    });
    const yaw1 = Math.atan2(-car.forward.x, -car.forward.z);
     
    console.log('handbrake drift: yaw delta', (yaw1 - yaw0).toFixed(3), 'slip deg', ((maxDrift * 180) / Math.PI).toFixed(1), 'speed', car.speedKmh.toFixed(1));
    expect(maxDrift).toBeGreaterThan(0.12);
    // release and recover in a straight line
    run(car, 1.5, { throttle: 0.3 });
     
    console.log('after release slip deg', ((car.driftAngle * 180) / Math.PI).toFixed(1), 'speed', car.speedKmh.toFixed(1));
  });

  it('surfaces change grip: asphalt > packed snow > ice', () => {
    const results: Record<string, number> = {};
    for (const surface of ['dry_asphalt', 'packed_snow', 'ice'] as SurfaceId[]) {
      const world = makeWorld();
      const ground = new FlatGround(0, surface);
      const car = spawnCar(world, ground);
      run(car, 1, {});
      run(car, 4, { throttle: 0.7 });
      results[surface] = car.speedKmh;
    }
     
    console.log('surface accel after 4s:', results);
    expect(results.dry_asphalt).toBeGreaterThan(results.packed_snow);
    expect(results.packed_snow).toBeGreaterThan(results.ice);
  });

  it('all three vehicles accelerate without instability', () => {
    for (const spec of VEHICLES) {
      const world = makeWorld();
      const ground = new FlatGround(0, 'dry_asphalt');
      const car = spawnCar(world, ground, spec.id);
      run(car, 1, {});
      run(car, 5, { throttle: 1 });
       
      console.log(spec.id, '5s dry:', car.speedKmh.toFixed(1), 'km/h gear', car.gearLabel, 'y', car.position.y.toFixed(3), 'roll', Math.abs(car.right.y).toFixed(3));
      expect(Number.isFinite(car.position.y)).toBe(true);
      // Launch is traction-limited on the driven axle: the AWD rally car is quickest, the RWD
      // coupe sits in between and the 300 hp FWD hatch spins its front tyres the most.
      const min5s = spec.drivetrain === 'AWD' ? 92 : spec.drivetrain === 'RWD' ? 76 : 66;
      expect(car.speedKmh).toBeGreaterThan(min5s);
      expect(Math.abs(car.position.y - PHYSICS.comHeight)).toBeLessThan(0.25);
      car.dispose();
    }
  });

  it('manual gearbox shifts', () => {
    const world = makeWorld();
    const ground = new FlatGround(0, 'dry_asphalt');
    const car = spawnCar(world, ground);
    car.autoTransmission = false;
    run(car, 1, {});
    run(car, 2.0, { throttle: 1 });
    expect(car.gear).toBe(1);
    car.manualShiftUpEdge = true;
    run(car, DT, { throttle: 1 });
    car.manualShiftUpEdge = false;
    run(car, 0.5, { throttle: 1 });
    expect(car.gear).toBe(2);
    car.manualShiftDownEdge = true;
    run(car, DT, { throttle: 1 });
    car.manualShiftDownEdge = false;
    run(car, 0.4, { throttle: 1 });
    expect(car.gear).toBe(1);
  });

  it('does not produce NaN or explode on bumpy / tilted inputs', () => {
    const world = makeWorld();
    const ground = new FlatGround(0, 'loose_snow');
    const car = spawnCar(world, ground);
    run(car, 1, {});
    for (let i = 0; i < 600; i++) {
      const t = i * DT;
      car.step(DT, {
        throttle: i % 120 < 80 ? 1 : 0,
        brake: i % 200 > 170 ? 1 : 0,
        steer: Math.sin(t * 1.3),
        handbrake: i % 90 > 70 ? 1 : 0,
      });
    }
     
    console.log('chaos test pos', car.position.toArray().map((n) => n.toFixed(2)), 'speed', car.speedKmh.toFixed(1));
    expect(Number.isFinite(car.position.x)).toBe(true);
    expect(Number.isFinite(car.position.y)).toBe(true);
    expect(Math.abs(car.position.y)).toBeLessThan(5);
    expect(clamp(car.position.y, -1, 10)).toBeGreaterThan(0);
  });
});
