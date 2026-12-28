import { describe, it, expect } from 'vitest';
import { KALDVIK_FEATURES, KALDVIK_SEGMENTS, ROAD_HALF_WIDTH, RoadPath, createRoadFrame } from '../src/game/RoadPath';
import { terrainColor } from '../src/game/RoadChunks';
import { WEATHER_ORDER, WEATHER_PRESETS } from '../src/config/weather';
import { SURFACES, WEATHER_GRIP } from '../src/config/physics';
import * as THREE from 'three';

describe('Kaldvik Pass road geometry', () => {
  const path = RoadPath.fromSegments(KALDVIK_SEGMENTS, 1, KALDVIK_FEATURES);

  it('contains every planned surface type and the bridge feature', () => {
    const surfaces = new Set(path.samples.map((s) => s.surface));
    for (const s of ['packed_snow', 'dry_asphalt', 'wet_asphalt', 'gravel', 'loose_snow', 'ice'] as const) {
      expect(surfaces.has(s)).toBe(true);
    }
    expect(KALDVIK_FEATURES.bridgeStart).toBeGreaterThan(0);
    expect(KALDVIK_FEATURES.bridgeEnd).toBeGreaterThan(KALDVIK_FEATURES.bridgeStart);
    expect(KALDVIK_FEATURES.bridgeEnd).toBeLessThan(path.length);
  });

  it('samples stay finite with smooth heading, grade and curvature', () => {
    let prevHeading = path.samples[0].heading;
    for (const s of path.samples) {
      expect(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z)).toBe(true);
      expect(Number.isFinite(s.heading) && Number.isFinite(s.curvature) && Number.isFinite(s.grade)).toBe(true);
      expect(Math.abs(s.grade)).toBeLessThan(0.06);
      expect(Math.abs(s.curvature)).toBeLessThanOrEqual(1 / 24 + 1e-6);
      let dh = s.heading - prevHeading;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      expect(Math.abs(dh)).toBeLessThan(0.09);
      prevHeading = s.heading;
    }
  });

  it('frames are orthonormal and continuous along the stage', () => {
    const f = createRoadFrame();
    let prevX = 0, prevZ = 0, prevY = 0;
    for (let s = 0; s <= path.length; s += 25) {
      path.frameAt(s, f);
      expect(f.tx * f.tx + f.tz * f.tz).toBeCloseTo(1, 5);
      expect(f.rx * f.rx + f.rz * f.rz).toBeCloseTo(1, 5);
      expect(f.tx * f.rx + f.tz * f.rz).toBeCloseTo(0, 5);
      // right vector is the forward vector rotated -90 degrees
      expect(f.rx).toBeCloseTo(-f.tz, 5);
      expect(f.rz).toBeCloseTo(f.tx, 5);
      expect(Math.abs(f.x - prevX)).toBeLessThan(30);
      expect(Math.abs(f.z - prevZ)).toBeLessThan(30);
      expect(Math.abs(f.y - prevY)).toBeLessThan(4);
      prevX = f.x; prevZ = f.z; prevY = f.y;
    }
    // Out-of-range requests clamp instead of throwing or returning NaN.
    path.frameAt(-50, f);
    expect(f.s).toBe(0);
    path.frameAt(path.length + 500, f);
    expect(Number.isFinite(f.x) && f.s <= path.length).toBe(true);
  });

  it('projects points beside the road back to the correct station', () => {
    const f = createRoadFrame();
    for (let s = 40; s < path.length - 40; s += 95) {
      path.frameAt(s, f);
      for (const off of [-ROAD_HALF_WIDTH + 0.5, 0, ROAD_HALF_WIDTH - 0.5]) {
        const p = path.project(f.x + f.rx * off, f.z + f.rz * off);
        expect(Math.abs(p.s - s)).toBeLessThan(6);
        expect(Math.abs(p.lateral - off)).toBeLessThan(0.75);
        expect(Number.isFinite(p.distance)).toBe(true);
      }
    }
  });

  it('produces valid terrain vertex colours across the roadside', () => {
    const c = new THREE.Color();
    for (let s = 0; s < path.length; s += 70) {
      for (const d of [-60, -20, -6, 0, 6, 20, 60]) {
        terrainColor(20261228, s, d, 0, 0.2, -0.4, c);
        expect(Number.isFinite(c.r) && Number.isFinite(c.g) && Number.isFinite(c.b)).toBe(true);
        expect(c.r).toBeGreaterThanOrEqual(0);
        expect(c.r).toBeLessThanOrEqual(1.3);
        expect(c.b).toBeGreaterThan(c.r * 0.9);
      }
    }
  });

  it('endless mode grows varied, smooth, non-overlapping road', () => {
    const p = new RoadPath(99);
    p.extendEndless(1500);
    expect(p.length).toBeGreaterThanOrEqual(1500);
    const surfaces = new Set(p.samples.map((s) => s.surface));
    expect(surfaces.size).toBeGreaterThanOrEqual(4);
    for (let i = 2; i < p.samples.length; i++) {
      const a = p.samples[i - 1];
      const b = p.samples[i];
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThan(1.7);
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(2.1);
      expect(Math.abs(b.curvature - a.curvature)).toBeLessThan(0.05);
      expect(Math.abs(b.curvature)).toBeLessThanOrEqual(1 / 26 + 1e-6);
      expect(Math.abs(b.grade)).toBeLessThanOrEqual(0.061);
    }
    expect(p.minSelfDistance(90)).toBeGreaterThan(35);
    // Extending again is incremental and keeps the old prefix intact.
    const before = p.samples.length;
    const lenBefore = p.length;
    p.extendEndless(400);
    expect(p.samples.length).toBeGreaterThan(before);
    expect(p.length).toBeGreaterThan(lenBefore + 380);
  });
});

describe('Weather and surface configuration', () => {
  it('every weather preset is complete, valid and distinct, including polar night', () => {
    expect(WEATHER_ORDER).toContain('night');
    expect(WEATHER_ORDER.length).toBe(Object.keys(WEATHER_PRESETS).length);
    for (const id of WEATHER_ORDER) {
      const w = WEATHER_PRESETS[id];
      expect(w.id).toBe(id);
      for (const k of ['zenith', 'horizon', 'ground', 'sunColor', 'hemiSky', 'hemiGround', 'fogColor'] as const) {
        expect(Number.isFinite(w[k])).toBe(true);
      }
      for (const k of ['sunIntensity', 'sunElevationDeg', 'sunAzimuthDeg', 'hemiIntensity', 'ambientIntensity', 'fogDensity', 'cloudCover', 'cloudSoftness', 'snowRate', 'snowSpeed', 'snowOpacity', 'snowSize', 'exposure', 'envIntensity', 'bloom', 'windStrength', 'grip', 'aurora'] as const) {
        expect(Number.isFinite(w[k])).toBe(true);
      }
      expect(w.fogDensity).toBeGreaterThan(0);
      expect(w.grip).toBeGreaterThan(0.7);
      expect(w.grip).toBeLessThanOrEqual(1);
      expect(WEATHER_GRIP[id]).toBeCloseTo(w.grip, 6);
    }
    const night = WEATHER_PRESETS.night;
    expect(night.aurora).toBeGreaterThan(0.5);
    expect(night.sunIntensity).toBeLessThan(1);
    expect(night.zenith).toBeLessThan(0x202020);
    // Snow weather is much denser than clear.
    expect(WEATHER_PRESETS.snowfall.snowRate).toBeGreaterThan(WEATHER_PRESETS.clear.snowRate);
    expect(WEATHER_PRESETS.heavy_snow.snowRate).toBeGreaterThan(WEATHER_PRESETS.snowfall.snowRate);
    expect(WEATHER_PRESETS.heavy_snow.fogDensity).toBeGreaterThan(WEATHER_PRESETS.snowfall.fogDensity);
    expect(WEATHER_PRESETS.fog.fogDensity).toBeGreaterThan(WEATHER_PRESETS.heavy_snow.fogDensity);
  });

  it('all surface definitions carry physically sensible parameters', () => {
    const entries = Object.values(SURFACES);
    expect(entries.length).toBeGreaterThanOrEqual(7);
    for (const s of entries) {
      expect(s.mu).toBeGreaterThan(0.1);
      expect(s.mu).toBeLessThan(1.3);
      expect(s.rollRes).toBeGreaterThanOrEqual(0);
      expect(s.latC).toBeGreaterThan(1);
      expect(s.longC).toBeGreaterThan(1);
      for (const k of ['latB', 'latE', 'longB', 'longE', 'trackColor', 'trackStrength', 'spray', 'dust', 'skidAudio', 'rumble'] as const) {
        expect(Number.isFinite(s[k])).toBe(true);
      }
    }
    expect(SURFACES.ice.mu).toBeLessThan(SURFACES.packed_snow.mu);
    expect(SURFACES.deep_snow.rollRes).toBeGreaterThan(SURFACES.packed_snow.rollRes);
    expect(SURFACES.gravel.dust).toBeGreaterThan(SURFACES.packed_snow.dust);
  });
});
