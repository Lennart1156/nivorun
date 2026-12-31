import { describe, it, expect, afterEach, vi } from 'vitest';
import { loadStats, defaultStats, loadSettings } from '../src/core/Settings';
import { InputManager } from '../src/core/Input';
import { NITRO } from '../src/physics/Nitro';
import { PHYSICS } from '../src/config/physics';
import { getVehicle } from '../src/config/vehicles';
import { FlatGround } from '../src/physics/Ground';
import RAPIER from '@dimforge/rapier3d-compat';
import { initRapier } from '../src/physics/rapier';
import { VehiclePhysics } from '../src/physics/VehiclePhysics';
import { CameraRig } from '../src/cameras/CameraRig';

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

afterEach(() => vi.unstubAllGlobals());

describe('NIVORUN 5.0 persistence regressions', () => {
  it('loads saved sprint records back from localStorage (nullable fields)', () => {
    const storage = memoryStorage();
    storage.setItem('nivorun.stats.v1', JSON.stringify({
      sprintBest: 124.43, sprintBestWeather: 'winter_day', endlessBest: 8123, driftBest: 4500,
      totalDistanceKm: 12.5, topSpeedKmh: 178, totalDrifts: 9, runs: 14, lastUpdated: 1700000000000,
    }));
    vi.stubGlobal('localStorage', storage);
    const s = loadStats();
    // The old loader compared typeof stored value to typeof null ('object') and dropped both.
    expect(s.sprintBest).toBeCloseTo(124.43, 6);
    expect(s.sprintBestWeather).toBe('winter_day');
    expect(s.endlessBest).toBe(8123);
    expect(s.driftBest).toBe(4500);
    expect(s.totalDistanceKm).toBe(12.5);
    expect(s.topSpeedKmh).toBe(178);
    expect(s.totalDrifts).toBe(9);
    expect(s.runs).toBe(14);
    expect(s.lastUpdated).toBe(1700000000000);
  });

  it('keeps null sprint records, rejects corrupt values and ignores blank storage', () => {
    const storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
    expect(loadStats()).toEqual(defaultStats());
    storage.setItem('nivorun.stats.v1', JSON.stringify({
      sprintBest: null, sprintBestWeather: null, endlessBest: -50, driftBest: 'oops',
      totalDistanceKm: null, topSpeedKmh: -999, runs: 3,
    }));
    const s = loadStats();
    expect(s.sprintBest).toBeNull();
    expect(s.sprintBestWeather).toBeNull();
    expect(s.endlessBest).toBe(0);
    expect(s.driftBest).toBe(0);
    expect(s.totalDistanceKm).toBe(0);
    expect(s.topSpeedKmh).toBe(0);
    expect(s.runs).toBe(3);
    storage.setItem('nivorun.stats.v1', JSON.stringify({ sprintBest: -3, sprintBestWeather: { bad: true } }));
    const neg = loadStats();
    expect(neg.sprintBest).toBeNull();
    expect(neg.sprintBestWeather).toBeNull();
  });

  it('sanitises stored graphics and camera ranges on load', () => {
    const storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
    storage.setItem('nivorun.settings.v1', JSON.stringify({
      graphics: { renderScale: 9, viewDistance: -2, preset: 'potato' },
      camera: { focalMm: 999, seatX: -5, mirrors: false },
      game: { weather: 'lava' },
    }));
    const s = loadSettings();
    expect(s.graphics.renderScale).toBe(1);
    expect(s.graphics.viewDistance).toBe(0.5);
    expect(s.graphics.preset).toBe('high');
    expect(s.camera.focalMm).toBe(40);
    expect(s.camera.seatX).toBe(-0.12);
    expect(s.camera.mirrors).toBe(false);
    expect(s.game.weather).toBe('winter_day');
  });
});

describe('NIVORUN 5.0 input regressions', () => {
  const ctrl = () => ({
    bindings: {
      throttle: 'KeyW', brake: 'KeyS', left: 'KeyA', right: 'KeyD', handbrake: 'Space',
      shiftUp: 'ShiftLeft', shiftDown: 'ControlLeft', camera: 'KeyC', reset: 'KeyR', pause: 'Escape',
      lights: 'KeyL', fogLights: 'KeyJ', wipers: 'KeyV', nitro: 'KeyN',
    },
    transmission: 'auto' as const, steeringSensitivity: 1, steeringDeadzone: 0.08,
    touchControls: 'auto' as const, vibration: false,
  });

  it('releases touch input on reset and when disabled (no stuck gas after pause)', () => {
    const input = new InputManager(ctrl, {} as Window);
    input.setTouch({ throttle: 1, brake: 0, steer: 1, handbrake: 0, nitro: 1 }, true);
    const held = input.update(1 / 60);
    expect(held.throttle).toBe(1);
    expect(held.nitro).toBe(1);
    input.reset();
    const afterReset = input.update(1 / 60);
    expect(afterReset.throttle).toBe(0);
    expect(afterReset.nitro).toBe(0);
    expect(afterReset.steer).toBe(0);
    // Pausing disables input: a touch that was held must not survive the pause.
    input.setTouch({ throttle: 1, brake: 0, steer: 1, handbrake: 1, nitro: 1 }, true);
    input.setEnabled(false);
    input.setEnabled(true);
    const afterPause = input.update(1 / 60);
    expect(afterPause.throttle).toBe(0);
    expect(afterPause.handbrake).toBe(0);
    expect(afterPause.nitro).toBe(0);
  });
});

describe('NIVORUN 5.0 nitro feedback states', () => {
  it('flags an empty tank request and a refilling tank for HUD and audio', async () => {
    await initRapier();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = PHYSICS.fixedDt;
    const car = new VehiclePhysics(world, getVehicle('vargen-r7'), new FlatGround(0, 'dry_asphalt'), { x: 0, y: PHYSICS.comHeight + 0.04, z: 0, yaw: 0 });
    car.autoTransmission = true;
    const dt = PHYSICS.fixedDt;
    for (let i = 0; i < 60; i++) car.step(dt, { throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 0 });
    expect(car.nitroEmpty).toBe(false);
    expect(car.nitroRecharging).toBe(false);
    // Burn the whole tank while holding throttle + nitro.
    const burnSteps = Math.ceil((NITRO.capacity / NITRO.drainPerSec + 0.2) / dt);
    for (let i = 0; i < burnSteps; i++) car.step(dt, { throttle: 1, brake: 0, steer: 0, handbrake: 0, nitro: 1 });
    // Holding nitrous on an empty tank is a denied request, and the tank is refilling.
    expect(car.nitroFuel).toBeLessThanOrEqual(1e-6);
    expect(car.nitroActive).toBe(false);
    expect(car.nitroEmpty).toBe(true);
    expect(car.nitroRecharging).toBe(true);
    // Releasing throttle clears the denied request (nitro needs throttle to fire).
    car.step(dt, { throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 1 });
    expect(car.nitroEmpty).toBe(false);
    // A reset refills the tank and clears both feedback flags.
    car.resetTo({ x: 0, y: PHYSICS.comHeight + 0.04, z: 0, yaw: 0 });
    expect(car.nitroEmpty).toBe(false);
    expect(car.nitroRecharging).toBe(false);
    expect(car.nitroFuel).toBe(NITRO.capacity);
    world.free();
  });
});

describe('NIVORUN 5.0 camera transitions and boom clearance', () => {
  it('blends between camera modes instead of hard-cutting, and lands on the new mode', async () => {
    await initRapier();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = PHYSICS.fixedDt;
    const ground = new FlatGround(0, 'dry_asphalt');
    const car = new VehiclePhysics(world, getVehicle('vargen-r7'), ground, { x: 0, y: PHYSICS.comHeight + 0.04, z: 0, yaw: 0 });
    for (let i = 0; i < 30; i++) car.step(PHYSICS.fixedDt, { throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 0 });
    const rig = new CameraRig(16 / 9);
    const groundAt = (): number => ground.height;
    rig.setMode('chase');
    rig.snap(car, null);
    for (let i = 0; i < 30; i++) rig.update(1 / 60, car, null, groundAt, 0, 0, 0);
    const chasePos = rig.camera.position.clone();
    rig.setMode('cockpit');
    rig.update(1 / 60, car, null, groundAt, 0, 0, 0);
    // One frame in, the camera must still be near the old chase pose (no hard cut).
    expect(rig.camera.position.distanceTo(chasePos)).toBeLessThan(1.2);
    // Halfway through the 0.32 s blend the camera is somewhere in between.
    for (let i = 0; i < 7; i++) rig.update(1 / 60, car, null, groundAt, 0, 0, 0);
    const mid = rig.camera.position.clone();
    // After the blend the camera sits at the cockpit eye position.
    for (let i = 0; i < 30; i++) rig.update(1 / 60, car, null, groundAt, 0, 0, 0);
    const eye = rig.camera.position.clone();
    const toChase = eye.distanceTo(chasePos);
    expect(toChase).toBeGreaterThan(2.5); // cockpit is well inside the car, chase is behind it
    // Mid-blend the camera is genuinely between the two poses (not already on either end).
    expect(mid.distanceTo(chasePos)).toBeGreaterThan(0.25);
    expect(mid.distanceTo(eye)).toBeGreaterThan(0.25);
    // Once the transition is over, updates are stable and finite.
    const settled = rig.camera.position.clone();
    rig.update(1 / 60, car, null, groundAt, 0, 0, 0);
    expect(rig.camera.position.distanceTo(settled)).toBeLessThan(0.05);
    expect(Number.isFinite(eye.x + eye.y + eye.z)).toBe(true);
    world.free();
  });

  it('lifts the chase camera over a bank on the boom and never sinks below ground', async () => {
    await initRapier();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = PHYSICS.fixedDt;
    const car = new VehiclePhysics(world, getVehicle('vargen-r7'), new FlatGround(0, 'packed_snow'), { x: 0, y: PHYSICS.comHeight + 0.04, z: 0, yaw: 0 });
    for (let i = 0; i < 20; i++) car.step(PHYSICS.fixedDt, { throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 0 });
    const rig = new CameraRig(16 / 9);
    rig.setMode('chase');
    rig.snap(car, null);
    // Flat ground, then a 4 m tall ridge 3 m behind the car (halfway along the ~7 m boom).
    const bank = (x: number, z: number): number => (Math.abs(z - 3.2) < 1.2 ? 4 : 0) + 0 * x;
    for (let i = 0; i < 60; i++) rig.update(1 / 60, car, null, bank, 0, 0, 0);
    const cam = rig.camera.position;
    const cy = car.position.y;
    // The sight line from the car to the camera clears the top of the ridge (4 m + 0.5 m margin).
    const fMid = 3.2 / Math.max(0.1, cam.z - car.position.z);
    const lineY = cy + (cam.y - cy) * fMid;
    expect(lineY).toBeGreaterThan(4.45);
    // Even if terrain rises right under the camera, the camera stays above it.
    const high = (): number => 6;
    for (let i = 0; i < 40; i++) rig.update(1 / 60, car, null, high, 0, 0, 0);
    expect(rig.camera.position.y).toBeGreaterThan(6.4);
    world.free();
  });
});
