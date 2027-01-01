import { describe, it, expect, beforeAll, vi } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { initRapier } from '../src/physics/rapier';
import { FlatGround, type GroundProvider } from '../src/physics/Ground';
import { VehiclePhysics } from '../src/physics/VehiclePhysics';
import { PHYSICS, type SurfaceId } from '../src/config/physics';
import { getVehicle } from '../src/config/vehicles';
import {
  BRAKE_BALANCE_STEPS, DIFF_TRANSFER, FINAL_DRIVE_MUL, SUSPENSION_MUL, TYRE_GRIP,
  defaultSetup, defaultSetups, isStockSetup, loadSetups, resolveSetup, sanitizeSetup, sanitizeSetups, saveSetups,
  setupSummary, type CarSetup,
} from '../src/config/tuning';

const DT = PHYSICS.fixedDt;
const makeWorld = () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = DT;
  return world;
};
const spawn = (ground: GroundProvider, setup: CarSetup, vehicleId = 'vargen-r7'): VehiclePhysics => {
  const world = makeWorld();
  const car = new VehiclePhysics(world, getVehicle(vehicleId), ground, { x: 0, y: PHYSICS.comHeight + 0.04, z: 0, yaw: 0 }, setup);
  car.autoTransmission = true;
  return car;
};
const drive = (car: VehiclePhysics, seconds: number, input: Partial<{ throttle: number; brake: number; steer: number; handbrake: number }>, cb?: (t: number) => void): void => {
  const steps = Math.round(seconds / DT);
  const full = { throttle: 0, brake: 0, steer: 0, handbrake: 0, ...input };
  for (let i = 0; i < steps; i++) {
    car.step(DT, full);
    cb?.(i * DT);
  }
};
const setupWith = (patch: Partial<CarSetup>): CarSetup => ({ ...defaultSetup(), ...patch });

describe('NIVORUN 7.0 race setup definitions', () => {
  it('keeps the stock setup neutral and resolves it to factory physics', () => {
    const spec = getVehicle('vargen-r7');
    const d = defaultSetup();
    expect(isStockSetup(d)).toBe(true);
    expect(isStockSetup(setupWith({ tyres: 'sport' }))).toBe(false);
    const r = resolveSetup(spec, d);
    expect(r.springMul).toBe(1);
    expect(r.steerRateMul).toBe(1);
    expect(r.maxSteerMul).toBe(1);
    expect(r.finalDriveMul).toBe(1);
    expect(r.diffTransfer).toBe(DIFF_TRANSFER.limited);
    expect(r.brakeTotal).toBe(spec.brakeTorqueFront + spec.brakeTorqueRear);
    expect(r.brakeFrontShare).toBeCloseTo(spec.brakeTorqueFront / r.brakeTotal, 6);
    for (const s of Object.keys(r.tyreGrip) as SurfaceId[]) expect(r.tyreGrip[s]).toBe(1);
  });

  it('changes real resolved physics values for every setup field', () => {
    const spec = getVehicle('vargen-r7');
    const stock = resolveSetup(spec, defaultSetup());
    expect(resolveSetup(spec, setupWith({ suspension: 'stiff' })).springMul).toBe(SUSPENSION_MUL.stiff);
    expect(resolveSetup(spec, setupWith({ steering: 'quick' })).steerRateMul).toBeGreaterThan(1);
    expect(resolveSetup(spec, setupWith({ steering: 'relaxed' })).maxSteerMul).toBeLessThan(1);
    expect(resolveSetup(spec, setupWith({ differential: 'open' })).diffTransfer).toBe(0);
    expect(resolveSetup(spec, setupWith({ differential: 'locked' })).diffTransfer).toBe(1);
    expect(resolveSetup(spec, setupWith({ finalDrive: 'short' })).finalDriveMul).toBe(FINAL_DRIVE_MUL.short);
    const front = resolveSetup(spec, setupWith({ brakeBalance: 65 }));
    const rear = resolveSetup(spec, setupWith({ brakeBalance: 35 }));
    expect(front.brakeFrontShare).toBeGreaterThan(stock.brakeFrontShare);
    expect(rear.brakeFrontShare).toBeLessThan(stock.brakeFrontShare);
    expect(front.brakeTotal).toBe(stock.brakeTotal);
    const winter = resolveSetup(spec, setupWith({ tyres: 'winter' }));
    const sport = resolveSetup(spec, setupWith({ tyres: 'sport' }));
    expect(winter.tyreGrip.ice).toBe(TYRE_GRIP.winter.ice);
    expect(winter.tyreGrip.ice).toBeGreaterThan(sport.tyreGrip.ice);
    expect(sport.tyreGrip.dry_asphalt).toBeGreaterThan(winter.tyreGrip.dry_asphalt);
    const sum = setupSummary(spec, setupWith({ finalDrive: 'tall', brakeBalance: 57.5 }));
    expect(sum.finalDrive).toBeCloseTo(spec.finalDrive * FINAL_DRIVE_MUL.tall, 6);
    expect(sum.frontBrakeShare).toBeCloseTo(resolveSetup(spec, setupWith({ brakeBalance: 57.5 })).brakeFrontShare, 6);
  });

  it('sanitises corrupted setup data, clamps brake balance and ignores unknown cars', () => {
    const bad = sanitizeSetup({ suspension: 'magic', brakeBalance: 999, steering: 4, differential: null, tyres: 'slick', finalDrive: 'x' });
    expect(bad).toEqual({ ...defaultSetup(), brakeBalance: 65 });
    expect(sanitizeSetup({ brakeBalance: -40 }).brakeBalance).toBe(35);
    expect(sanitizeSetup({ brakeBalance: 42.5 }).brakeBalance).toBe(42.5);
    expect(sanitizeSetup('nope')).toEqual(defaultSetup());
    for (const v of BRAKE_BALANCE_STEPS) expect(sanitizeSetup({ brakeBalance: v }).brakeBalance).toBe(v);
    const map = sanitizeSetups({ 'vargen-r7': { suspension: 'stiff' }, 'ghost-car': { suspension: 'soft' } });
    expect(map['vargen-r7'].suspension).toBe('stiff');
    expect((map as Record<string, unknown>)['ghost-car']).toBeUndefined();
    expect(Object.keys(defaultSetups())).toContain('nordlys-gt6');
  });

  it('persists setups in localStorage and survives damaged storage', () => {
    const map = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (map.has(k) ? map.get(k)! : null), setItem: (k: string, v: string) => map.set(k, String(v)),
      removeItem: (k: string) => map.delete(k), clear: () => map.clear(), key: () => null, length: 0,
    } as Storage);
    const s = defaultSetups();
    s['vargen-r7'] = setupWith({ tyres: 'winter', suspension: 'soft', finalDrive: 'short', differential: 'locked', steering: 'quick', brakeBalance: 57.5 });
    saveSetups(s);
    expect(loadSetups()['vargen-r7']).toEqual(s['vargen-r7']);
    map.set('nivorun.setups.v1', '{broken');
    expect(loadSetups()['vargen-r7']).toEqual(defaultSetup());
    vi.unstubAllGlobals();
  });
});

describe('NIVORUN 7.0 setups change the real vehicle simulation', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it('stores the fitted setup on the physics body', () => {
    const setup = setupWith({ suspension: 'stiff', brakeBalance: 57.5, steering: 'quick', differential: 'locked', tyres: 'winter', finalDrive: 'tall' });
    const car = spawn(new FlatGround(0, 'dry_asphalt'), setup);
    expect(car.setup).toEqual(setup);
    expect(car.tuning.springMul).toBe(SUSPENSION_MUL.stiff);
    expect(car.tuning.diffTransfer).toBe(1);
  });

  it('final drive changes acceleration and engine rpm', () => {
    const road = () => new FlatGround(0, 'dry_asphalt');
    const short = spawn(road(), setupWith({ finalDrive: 'short' }));
    const tall = spawn(road(), setupWith({ finalDrive: 'tall' }));
    drive(short, 0.8, {});
    drive(tall, 0.8, {});
    drive(short, 3, { throttle: 1 });
    drive(tall, 3, { throttle: 1 });
    console.log('final drive 3s:', { shortKmh: short.speedKmh.toFixed(1), tallKmh: tall.speedKmh.toFixed(1), shortRpm: short.rpm.toFixed(0), tallRpm: tall.rpm.toFixed(0) });
    expect(short.speedKmh).toBeGreaterThan(tall.speedKmh + 2);
    expect(short.rpm).toBeGreaterThan(tall.rpm + 150);
  });

  it('tyre compound changes grip on ice and dry asphalt', () => {
    const ice = () => new FlatGround(0, 'ice');
    const winter = spawn(ice(), setupWith({ tyres: 'winter' }));
    const sport = spawn(ice(), setupWith({ tyres: 'sport' }));
    drive(winter, 0.8, {});
    drive(sport, 0.8, {});
    drive(winter, 3, { throttle: 0.7 });
    drive(sport, 3, { throttle: 0.7 });
    console.log('ice 3s:', { winterKmh: winter.speedKmh.toFixed(1), sportKmh: sport.speedKmh.toFixed(1) });
    expect(winter.speedKmh).toBeGreaterThan(sport.speedKmh + 1.5);

    const dry = () => new FlatGround(0, 'dry_asphalt');
    const winterDry = spawn(dry(), setupWith({ tyres: 'winter' }));
    const sportDry = spawn(dry(), setupWith({ tyres: 'sport' }));
    drive(winterDry, 0.8, {});
    drive(sportDry, 0.8, {});
    drive(winterDry, 3, { throttle: 1 });
    drive(sportDry, 3, { throttle: 1 });
    console.log('dry 3s:', { winterKmh: winterDry.speedKmh.toFixed(1), sportKmh: sportDry.speedKmh.toFixed(1) });
    // More grip on dry tarmac cannot create power, but braking from speed is shorter with sport tyres.
    for (const car of [winterDry, sportDry]) drive(car, 2.2, { throttle: 1 });
    for (const car of [winterDry, sportDry]) drive(car, 1.6, { brake: 1 });
    console.log('dry brake 1.6s:', { winterKmh: winterDry.speedKmh.toFixed(1), sportKmh: sportDry.speedKmh.toFixed(1) });
    expect(sportDry.speedKmh).toBeLessThan(winterDry.speedKmh - 0.3);
  });

  it('steering setup changes yaw response', () => {
    const road = () => new FlatGround(0, 'dry_asphalt');
    const quick = spawn(road(), setupWith({ steering: 'quick' }));
    const relaxed = spawn(road(), setupWith({ steering: 'relaxed' }));
    for (const car of [quick, relaxed]) {
      drive(car, 0.8, {});
      drive(car, 0.8, { throttle: 0.8 });
      drive(car, 1.4, { throttle: 0.5, steer: 0.7 });
    }
    // Heading change from the physics forward vector (the car starts facing -Z).
    const yawOf = (car: VehiclePhysics): number => Math.atan2(car.forward.x, -car.forward.z);
    console.log('steer yaw:', { quick: yawOf(quick).toFixed(3), relaxed: yawOf(relaxed).toFixed(3) });
    expect(Math.abs(yawOf(quick))).toBeGreaterThan(Math.abs(yawOf(relaxed)) + 0.02);
  });

  it('suspension stiffness changes body roll in a corner', () => {
    const road = () => new FlatGround(0, 'dry_asphalt');
    const soft = spawn(road(), setupWith({ suspension: 'soft' }));
    const stiff = spawn(road(), setupWith({ suspension: 'stiff' }));
    const rollOf = (car: VehiclePhysics): number => {
      const v = new THREE.Vector3(1, 0, 0).applyQuaternion(car.quaternion);
      return Math.abs(v.y);
    };
    let softMax = 0;
    let stiffMax = 0;
    for (const car of [soft, stiff]) {
      drive(car, 0.8, {});
      drive(car, 1.2, { throttle: 0.8 });
      drive(car, 2.5, { throttle: 0.6, steer: 0.55 }, () => {
        if (car === soft) softMax = Math.max(softMax, rollOf(car)); else stiffMax = Math.max(stiffMax, rollOf(car));
      });
    }
    console.log('body roll (sin):', { soft: softMax.toFixed(4), stiff: stiffMax.toFixed(4) });
    expect(softMax).toBeGreaterThan(stiffMax + 0.002);
  });

  it('brake balance moves braking torque between the axles', () => {
    const road = () => new FlatGround(0, 'dry_asphalt');
    const runBrake = (balance: number): { dist: number; speed: number } => {
      const car = spawn(road(), setupWith({ brakeBalance: balance }));
      drive(car, 0.8, {});
      drive(car, 3.4, { throttle: 1 });
      const z0 = car.position.z;
      drive(car, 2.0, { brake: 1 });
      return { dist: Math.abs(car.position.z - z0), speed: car.speedKmh };
    };
    const front = runBrake(65);
    const rear = runBrake(35);
    console.log('brake 100->2s:', { front: front.dist.toFixed(2), rear: rear.dist.toFixed(2), frontKmh: front.speed.toFixed(1), rearKmh: rear.speed.toFixed(1) });
    expect(front.speed).toBeLessThan(20);
    expect(rear.speed).toBeLessThan(20);
    expect(Math.abs(front.dist - rear.dist)).toBeGreaterThan(0.15);
  });

  it('differential setting changes driven-wheel speed split in a corner', () => {
    const road = () => new FlatGround(0, 'dry_asphalt');
    const corner = (diff: 'open' | 'locked'): number => {
      const car = spawn(road(), setupWith({ differential: diff }));
      drive(car, 0.8, {});
      drive(car, 1.0, { throttle: 0.7 });
      let maxDiff = 0;
      drive(car, 2.0, { throttle: 0.65, steer: 0.45 }, () => {
        const left = car.wheels[0].omega;
        const right = car.wheels[1].omega;
        maxDiff = Math.max(maxDiff, Math.abs(left - right));
      });
      return maxDiff;
    };
    const open = corner('open');
    const locked = corner('locked');
    console.log('front omega split:', { open: open.toFixed(2), locked: locked.toFixed(2) });
    // A locked differential transfers torque across the axle and reduces the speed difference.
    expect(open).toBeGreaterThan(locked + 0.05);
  });
});
