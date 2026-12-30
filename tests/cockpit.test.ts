import { describe, it, expect, afterEach } from 'vitest';
import { WEATHER_ORDER, WEATHER_PRESETS } from '../src/config/weather';
import { WEATHER_GRIP } from '../src/config/physics';
import { ACTION_LABELS, WEATHER_GLYPHS } from '../src/ui/UI';
import { defaultSettings, loadSettings, type ActionName } from '../src/core/Settings';
import { focalToFov } from '../src/cameras/CameraRig';

describe('NIVORUN 3.0 cockpit, lens and weather defaults', () => {
  afterEach(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it('adds Kaldvik After Dark as the lead night preset', () => {
    const w = WEATHER_PRESETS.after_dark;
    expect(w.id).toBe('after_dark');
    expect(w.name).toBe('Kaldvik After Dark');
    expect(WEATHER_ORDER[0]).toBe('after_dark');
    expect(WEATHER_ORDER.length).toBe(Object.keys(WEATHER_PRESETS).length);
    expect(w.snowRate).toBeGreaterThan(0.5);
    expect(w.aurora).toBeGreaterThan(0.3);
    expect(WEATHER_GRIP.after_dark).toBeCloseTo(w.grip, 6);
    expect(WEATHER_GLYPHS.after_dark.length).toBeGreaterThan(0);
  });

  it('defaults to Winter Day, live mirrors and a 21 mm cockpit lens', () => {
    const s = defaultSettings();
    expect(s.game.weather).toBe('winter_day');
    expect(s.camera.mirrors).toBe(true);
    expect(s.camera.focalMm).toBe(21);
    expect(s.camera.chromatic).toBe(0);
    expect(s.camera.vignette).toBeGreaterThan(0.3);
    expect(s.controls.bindings.lights).toBe('KeyL');
    expect(s.controls.bindings.fogLights).toBe('KeyJ');
    expect(s.controls.bindings.wipers).toBe('KeyV');
  });

  it('exposes labels for every action including headlights, fog lights and wipers', () => {
    const names = Object.keys(ACTION_LABELS) as ActionName[];
    for (const n of ['lights', 'fogLights', 'wipers', 'camera', 'reset', 'pause'] as ActionName[]) {
      expect(names).toContain(n);
      expect(ACTION_LABELS[n].length).toBeGreaterThan(1);
    }
  });

  it('converts focal length to a vertical field of view and narrows with longer lenses', () => {
    const f21 = focalToFov(21);
    expect(f21).toBeGreaterThan(57);
    expect(f21).toBeLessThan(62);
    expect(focalToFov(14)).toBeGreaterThan(focalToFov(21));
    expect(focalToFov(40)).toBeLessThan(focalToFov(21));
    expect(focalToFov(0)).toBe(focalToFov(6));
  });

  it('sanitises stored cockpit and lens settings', () => {
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: () => JSON.stringify({
        camera: { focalMm: 999, seatY: 5, seatZ: -9, seatX: 3, tilt: 2, distortion: -1, vignette: 4, chromatic: 9, mirrors: 'yes' },
        game: { weather: 'not_a_weather' },
      }),
      setItem: () => undefined,
    };
    const s = loadSettings();
    expect(s.camera.focalMm).toBe(40);
    expect(s.camera.seatY).toBeCloseTo(0.16, 5);
    expect(s.camera.seatZ).toBeCloseTo(-0.22, 5);
    expect(s.camera.seatX).toBeCloseTo(0.12, 5);
    expect(s.camera.tilt).toBeCloseTo(0.14, 5);
    expect(s.camera.distortion).toBe(0);
    expect(s.camera.vignette).toBe(0.85);
    expect(s.camera.chromatic).toBe(0.004);
    expect(s.camera.mirrors).toBe(true);
    expect(s.game.weather).toBe('winter_day');
  });
});
