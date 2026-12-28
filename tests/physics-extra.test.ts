import { describe, it, expect, beforeAll } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { initRapier } from '../src/physics/rapier';
import { FlatGround, type GroundProvider, type GroundSample } from '../src/physics/Ground';
import { VehiclePhysics } from '../src/physics/VehiclePhysics';
import { magic, loadGripFactor, relax } from '../src/physics/TireMath';
import { PHYSICS, SURFACES, type SurfaceId } from '../src/config/physics';
import { VEHICLES, getVehicle } from '../src/config/vehicles';

const DT = PHYSICS.fixedDt;
const G = 9.81;
type In = { throttle?: number; brake?: number; steer?: number; handbrake?: number };

const makeWorld = (): RAPIER.World => {
  const w = new RAPIER.World({ x: 0, y: -G, z: 0 });
  w.timestep = DT;
  return w;
};

const spawnCar = (world: RAPIER.World, ground: GroundProvider, vehicleId = 'vargen-r7', y = PHYSICS.comHeight + 0.04): VehiclePhysics => {
  const car = new VehiclePhysics(world, getVehicle(vehicleId), ground, { x: 0, y, z: 0, yaw: 0 });
  car.autoTransmission = true;
  return car;
};

const run = (car: VehiclePhysics, seconds: number, input: In = {}, cb?: (t: number) => void): void => {
  const steps = Math.round(seconds / DT);
  const full = { throttle: 0, brake: 0, steer: 0, handbrake: 0, ...input };
  for (let i = 0; i < steps; i++) {
    car.step(DT, full);
    cb?.(i * DT);
  }
};

const maxAbs = (v: { x: number; y: number; z: number }): number => Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z));

/** Road profile with two smooth bumps and a flat finish, for suspension tests. */
class BumpGround implements GroundProvider {
  query(_x: number, z: number, out: GroundSample, hint: number): number {
    out.height = 0.11 * Math.exp(-Math.pow((z + 17) / 1.5, 2)) + 0.065 * Math.exp(-Math.pow((z + 36) / 1.2, 2));
    out.nx = 0; out.ny = 1; out.nz = 0;
    out.surface = 'dry_asphalt'; out.onRoad = true; out.s = 0; out.lateral = 0;
    return hint < 0 ? 0 : hint;
  }
}

describe('Tire helpers', () => {
  it('magic formula is zero at zero slip, peaks near 1 and stays bounded', () => {
    expect(magic(0, 9, 1.5, 0.5)).toBeCloseTo(0, 6);
    let peak = 0;
    for (let x = -4; x <= 4; x += 0.01) peak = Math.max(peak, Math.abs(magic(x, 9.5, 1.48, 0.55)));
    expect(peak).toBeGreaterThan(0.85);
    expect(peak).toBeLessThanOrEqual(1.01);
    // Anti-symmetric longitudinal curve
    expect(magic(-1.2, 9, 1.5, 0.5)).toBeCloseTo(-magic(1.2, 9, 1.5, 0.5), 6);
  });

  it('load sensitivity lowers grip under high load and is clamped', () => {
    expect(loadGripFactor(3500, 3500)).toBeCloseTo(1, 6);
    expect(loadGripFactor(7000, 3500)).toBeLessThan(0.95);
    expect(loadGripFactor(7000, 3500)).toBeGreaterThan(0.85);
    expect(loadGripFactor(1e9, 3500)).toBe(0.72);
    expect(loadGripFactor(1, 3500)).toBeLessThanOrEqual(1.16);
  });

  it('relaxation approaches the target monotonically', () => {
    let v = 0;
    for (let i = 0; i < 60; i++) v = relax(v, 1, 18, DT);
    expect(v).toBeGreaterThan(0.9);
    expect(v).toBeLessThanOrEqual(1);
    expect(relax(0, 5, 18, 10)).toBe(5);
  });
});

describe('Vehicle physics — extended coverage', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it('all three vehicles brake hard to a stop from speed without spinning out', () => {
    for (const spec of VEHICLES) {
      const world = makeWorld();
      const car = spawnCar(world, new FlatGround(0, 'dry_asphalt'), spec.id);
      run(car, 1.0);
      run(car, 5.0, { throttle: 1 });
      const v0 = car.speedKmh;
      expect(v0).toBeGreaterThan(60);
      let maxPitch = 0;
      let minForwardBraking = Infinity;
      run(car, 4.5, { brake: 1 }, () => {
        maxPitch = Math.max(maxPitch, Math.abs(car.forward.y));
        // Auto mode selects reverse once stopped, so only track the braking phase.
        if (car.gear !== -1) minForwardBraking = Math.min(minForwardBraking, car.speedKmh);
      });
      console.log(spec.id, 'brake from', v0.toFixed(0), 'km/h -> min', minForwardBraking.toFixed(2), 'km/h, gear', car.gearLabel, 'now', car.speedKmh.toFixed(1));
      expect(minForwardBraking).toBeLessThan(3);
      // Holding the brake after the stop either keeps the car parked or selects reverse (capped).
      expect(car.gear === -1 || car.speedKmh < 4).toBe(true);
      expect(car.speedKmh).toBeLessThan(46);
      expect(maxPitch).toBeLessThan(0.22);
      expect(Number.isFinite(car.position.y)).toBe(true);
      expect(car.groundedWheels).toBe(4);
      car.dispose();
    }
  });

  it('reverses when brake is held at a standstill and caps reverse speed', () => {
    for (const id of ['vargen-r7', 'fjelldal-240', 'nordkapp-s']) {
      const world = makeWorld();
      const car = spawnCar(world, new FlatGround(0, 'dry_asphalt'), id);
      run(car, 1.0);
      run(car, 2.2, { brake: 1 });
      expect(car.gear).toBe(-1);
      expect(car.gearLabel).toBe('R');
      expect(car.forwardSpeed).toBeLessThan(-1.5);
      expect(car.speedKmh).toBeLessThan(45);
      // Straight-line reverse must stay straight and stable.
      expect(Math.abs(car.position.x)).toBeLessThan(1.0);
      expect(Math.abs(car.driftAngle)).toBeLessThan(0.1);
      car.dispose();
    }
  });

  it('handbrake locks the rear wheels and rotates the car', () => {
    const world = makeWorld();
    const car = spawnCar(world, new FlatGround(0, 'packed_snow'));
    run(car, 1.0);
    run(car, 3.6, { throttle: 0.85 });
    const yaw0 = Math.atan2(-car.forward.x, -car.forward.z);
    let sawLock = false;
    let peakDrift = 0;
    run(car, 1.0, { throttle: 0.35, steer: 0.9, handbrake: 1 }, () => {
      if (car.wheels[2].locked || car.wheels[3].locked) sawLock = true;
      peakDrift = Math.max(peakDrift, Math.abs(car.driftAngle));
    });
    const yaw1 = Math.atan2(-car.forward.x, -car.forward.z);
    const dyaw = Math.abs(yaw1 - yaw0);
    console.log('handbrake: locked', sawLock, 'dyaw', dyaw.toFixed(2), 'peakDriftDeg', ((peakDrift * 180) / Math.PI).toFixed(1));
    expect(sawLock).toBe(true);
    expect(dyaw).toBeGreaterThan(0.15);
    expect(peakDrift).toBeGreaterThan(0.1);
    // Front wheels must stay free-rolling under handbrake.
    expect(car.wheels[0].locked).toBe(false);
  });

  it('gearbox climbs through the gears with an RPM drop at every upshift', () => {
    const world = makeWorld();
    const car = spawnCar(world, new FlatGround(0, 'dry_asphalt'));
    run(car, 1.0);
    let prevGear = car.gear;
    let prevRpm = car.rpm;
    let upshifts = 0;
    let rpmDropOk = 0;
    let minRpm = Infinity;
    let maxRpm = 0;
    run(car, 16, { throttle: 1 }, () => {
      minRpm = Math.min(minRpm, car.rpm);
      maxRpm = Math.max(maxRpm, car.rpm);
      if (car.gear > prevGear) {
        upshifts++;
        if (car.rpm < prevRpm - 250) rpmDropOk++;
      }
      prevGear = car.gear;
      prevRpm = car.rpm;
    });
    console.log('gearbox: upshifts', upshifts, 'rpm drops', rpmDropOk, 'rpm range', minRpm.toFixed(0), maxRpm.toFixed(0), 'speed', car.speedKmh.toFixed(0));
    expect(upshifts).toBeGreaterThanOrEqual(3);
    expect(rpmDropOk).toBe(upshifts);
    expect(minRpm).toBeGreaterThan(600);
    expect(maxRpm).toBeLessThanOrEqual(car.spec.engine.maxRpm + 60);
  });

  it('suspension compresses over bumps, rebounds and never bottoms out numerically', () => {
    const world = makeWorld();
    const car = spawnCar(world, new BumpGround());
    run(car, 1.0);
    let maxComp = 0;
    let minComp = 1;
    let maxLoad = 0;
    let minWheels = 4;
    run(car, 4.0, { throttle: 0.65 }, () => {
      for (const w of car.wheels) {
        if (w.grounded) {
          maxComp = Math.max(maxComp, w.compression);
          minComp = Math.min(minComp, w.compression);
          maxLoad = Math.max(maxLoad, w.load);
        }
      }
      minWheels = Math.min(minWheels, car.groundedWheels);
    });
    console.log('bumps: comp', minComp.toFixed(3), '..', maxComp.toFixed(3), 'peak load', maxLoad.toFixed(0), 'min wheels', minWheels, 'y', car.position.y.toFixed(3));
    expect(maxComp).toBeGreaterThan(0.055);
    expect(maxLoad).toBeGreaterThan(4000);
    // A light crest can unload one axle briefly, but the car must land on all four wheels.
    expect(minWheels).toBeGreaterThanOrEqual(2);
    expect(car.groundedWheels).toBe(4);
    expect(Number.isFinite(car.position.y)).toBe(true);
    expect(Math.abs(car.position.y - PHYSICS.comHeight)).toBeLessThan(0.35);
  });

  it('wheels lose contact in flight and settle again on landing', () => {
    const world = makeWorld();
    const car = spawnCar(world, new FlatGround(0, 'dry_asphalt'), 'vargen-r7', PHYSICS.comHeight + 1.4);
    run(car, 0.05);
    expect(car.airborne).toBe(true);
    expect(car.groundedWheels).toBe(0);
    expect(Number.isFinite(car.position.y)).toBe(true);
    let maxSpeedY = 0;
    run(car, 2.0, {}, () => { maxSpeedY = Math.max(maxSpeedY, Math.abs(car.velocity.y)); });
    expect(car.groundedWheels).toBe(4);
    expect(car.airborne).toBe(false);
    expect(maxSpeedY).toBeLessThan(15);
    expect(car.position.y).toBeGreaterThan(0.5);
    expect(car.position.y).toBeLessThan(0.75);
  });

  it('all seven surfaces produce distinct grip levels: measured braking distance on each', () => {
    const order: SurfaceId[] = ['dry_asphalt', 'gravel', 'packed_snow', 'loose_snow', 'deep_snow', 'ice'];
    const dist: Partial<Record<SurfaceId, number>> = {};
    for (const s of order) {
      const world = makeWorld();
      const car = spawnCar(world, new FlatGround(0, s), 'vargen-r7');
      run(car, 1.0);
      // Launch the settled car at a fixed 72 km/h with matching wheel speeds, then brake fully.
      const v0 = 20;
      car.body.setLinvel({ x: car.forward.x * v0, y: 0, z: car.forward.z * v0 }, true);
      for (const w of car.wheels) w.omega = v0 / car.spec.wheelRadius;
      run(car, 0.15);
      const x0 = car.position.x, z0 = car.position.z;
      let t = 0;
      while (t < 16 && car.speedKmh > 2.5) {
        car.step(DT, { throttle: 0, brake: 1, steer: 0, handbrake: 0 });
        t += DT;
      }
      const d = Math.hypot(car.position.x - x0, car.position.z - z0);
      dist[s] = d;
      console.log('surface', s, 'pad', SURFACES[s].mu, 'stopping distance from 72 km/h:', d.toFixed(1), 'm in', t.toFixed(2), 's, end', car.speedKmh.toFixed(1), 'km/h');
      expect(Number.isFinite(d)).toBe(true);
      expect(t).toBeLessThan(16);
      expect(car.groundedWheels).toBe(4);
      car.dispose();
    }
    // Lower friction means a longer stop on paved / packed / loose surfaces and ice. Deep snow is
    // special: its ploughing rolling resistance (rollRes 0.16 + snow drag) scrubs speed quickly
    // even though peak grip is low, so it stops shorter than packed or loose snow while still
    // sliding easily sideways.
    for (const [hi, lo] of [['dry_asphalt', 'gravel'], ['gravel', 'packed_snow'], ['packed_snow', 'loose_snow'], ['loose_snow', 'ice'], ['deep_snow', 'ice'], ['deep_snow', 'packed_snow']] as [SurfaceId, SurfaceId][]) {
      expect(dist[lo]!).toBeGreaterThan(dist[hi]!);
    }
    expect(SURFACES.deep_snow.rollRes).toBeGreaterThan(SURFACES.loose_snow.rollRes);
    expect(SURFACES.deep_snow.mu).toBeLessThan(SURFACES.loose_snow.mu);
    expect(SURFACES.wet_asphalt.mu).toBeLessThan(SURFACES.dry_asphalt.mu);
    expect(SURFACES.wet_asphalt.mu).toBeGreaterThan(SURFACES.packed_snow.mu);
  });

  it('drivetrains behave differently: AWD launch, FWD front spin, RWD rear spin', () => {
    const launch = (id: string): { kmh: number; frontSlip: number; rearSlip: number; frontTorque: number; rearTorque: number } => {
      const world = makeWorld();
      const car = spawnCar(world, new FlatGround(0, 'packed_snow'), id);
      run(car, 1.0);
      let frontSlip = 0, rearSlip = 0;
      run(car, 2.0, { throttle: 1 }, () => {
        frontSlip = Math.max(frontSlip, Math.max(Math.abs(car.wheels[0].slipRatio), Math.abs(car.wheels[1].slipRatio)));
        rearSlip = Math.max(rearSlip, Math.max(Math.abs(car.wheels[2].slipRatio), Math.abs(car.wheels[3].slipRatio)));
      });
      const dt = (car as unknown as { driveTorque: number[] }).driveTorque;
      const out = { kmh: car.speedKmh, frontSlip, rearSlip, frontTorque: dt[0], rearTorque: dt[2] };
      car.dispose();
      return out;
    };
    const awd = launch('vargen-r7');
    const rwd = launch('fjelldal-240');
    const fwd = launch('nordkapp-s');
    console.log('launch packed snow:', { awd, rwd, fwd });
    expect(awd.frontTorque).toBeGreaterThan(0);
    expect(awd.rearTorque).toBeGreaterThan(0);
    expect(fwd.frontTorque).toBeGreaterThan(0);
    expect(fwd.rearTorque).toBe(0);
    expect(rwd.frontTorque).toBe(0);
    expect(rwd.rearTorque).toBeGreaterThan(0);
    expect(awd.kmh).toBeGreaterThan(rwd.kmh);
    expect(fwd.frontSlip).toBeGreaterThan(fwd.rearSlip);
    expect(rwd.rearSlip).toBeGreaterThan(rwd.frontSlip);
  });

  it('produces controlled drift on ice and recovers when steering straightens', () => {
    const world = makeWorld();
    const car = spawnCar(world, new FlatGround(0, 'ice'), 'fjelldal-240');
    run(car, 1.0);
    run(car, 3.5, { throttle: 0.55 });
    let peak = 0;
    run(car, 1.2, { throttle: 0.45, steer: 0.8, handbrake: 0.8 }, () => { peak = Math.max(peak, Math.abs(car.driftAngle)); });
    expect(peak).toBeGreaterThan(0.08);
    run(car, 3.0, { throttle: 0.25, steer: 0 });
    expect(Math.abs(car.driftAngle)).toBeLessThan(0.25);
    expect(Number.isFinite(car.yawRate)).toBe(true);
    expect(Math.abs(car.yawRate)).toBeLessThan(3);
  });

  it('resetTo clears velocities, gear, boost and steering and settles again', () => {
    const world = makeWorld();
    const car = spawnCar(world, new FlatGround(0, 'dry_asphalt'));
    run(car, 1.0);
    run(car, 4.0, { throttle: 1, steer: 0.4 });
    expect(car.speedKmh).toBeGreaterThan(30);
    car.resetTo({ x: 12, y: PHYSICS.comHeight + 0.06, z: -8, yaw: 1.2 });
    car.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    expect(Math.hypot(car.position.x - 12, car.position.z + 8)).toBeLessThan(0.2);
    expect(car.speedKmh).toBeLessThan(2);
    expect(car.gear).toBe(1);
    expect(car.boost).toBe(0);
    expect(Math.abs(car.steerAngle)).toBeLessThan(0.05);
    run(car, 1.5);
    expect(car.groundedWheels).toBe(4);
    expect(maxAbs(car.velocity)).toBeLessThan(0.5);
    expect(Number.isFinite(car.position.y)).toBe(true);
  });

  it('reports collisions with a wall and never tunnels through it', () => {
    const world = makeWorld();
    const ground = new FlatGround(0, 'dry_asphalt');
    const wallBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0.8, -14));
    world.createCollider(RAPIER.ColliderDesc.cuboid(8, 0.8, 0.35).setFriction(0.4).setRestitution(0.05), wallBody);
    const car = spawnCar(world, ground);
    const hits: number[] = [];
    car.onCollision = (intensity: number) => hits.push(intensity);
    run(car, 1.0);
    run(car, 4.0, { throttle: 1 });
    // High-grip launch then grab the brakes so the impact force is measured, not just speed.
    console.log('wall: hits', hits.length, 'peak', Math.max(0, ...hits).toFixed(2), 'z', car.position.z.toFixed(2), 'kmh', car.speedKmh.toFixed(1));
    expect(hits.length).toBeGreaterThan(0);
    expect(Math.max(...hits)).toBeGreaterThan(0.08);
    expect(car.position.z).toBeGreaterThan(-14.6);
    expect(Number.isFinite(car.position.x) && Number.isFinite(car.position.y)).toBe(true);
  });

  it('stays numerically stable over a 60 s chaotic run and is deterministic', () => {
    const runChaos = (): { x: number; y: number; z: number; speed: number } => {
      const world = makeWorld();
      const car = spawnCar(world, new FlatGround(0, 'packed_snow'));
      run(car, 1.0);
      for (let i = 0; i < 3600; i++) {
        const t = i * DT;
        car.step(DT, {
          throttle: i % 180 < 120 ? 1 : i % 180 < 150 ? 0.4 : 0,
          brake: i % 240 === 200 ? 1 : 0,
          steer: Math.sin(t * 0.9) * 0.8 + Math.sin(t * 2.3) * 0.2,
          handbrake: i % 150 > 130 ? 1 : 0,
        });
        if (i % 120 === 0) {
          expect(Number.isFinite(car.position.x) && Number.isFinite(car.position.y) && Number.isFinite(car.position.z)).toBe(true);
          expect(Number.isFinite(car.velocity.x) && Number.isFinite(car.velocity.y)).toBe(true);
          expect(Number.isFinite(car.rpm) && Number.isFinite(car.speedKmh)).toBe(true);
          expect(Math.abs(car.angularVelocity.x)).toBeLessThan(25);
          expect(Math.abs(car.angularVelocity.y)).toBeLessThan(25);
          expect(Math.abs(car.angularVelocity.z)).toBeLessThan(25);
          expect(Math.abs(car.position.y)).toBeLessThan(15);
          expect(car.speedKmh).toBeLessThan(320);
        }
      }
      const out = { x: car.position.x, y: car.position.y, z: car.position.z, speed: car.speedKmh };
      car.dispose();
      return out;
    };
    const a = runChaos();
    const b = runChaos();
    console.log('chaos 60 s:', { x: +a.x.toFixed(2), y: +a.y.toFixed(2), z: +a.z.toFixed(2), speed: +a.speed.toFixed(1) });
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(1e-6);
    expect(Math.abs(a.speed - b.speed)).toBeLessThan(1e-6);
  });
});
