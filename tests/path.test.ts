import { describe, it, expect } from 'vitest';
import { KALDVIK_FEATURES, KALDVIK_SEGMENTS, RoadPath } from '../src/game/RoadPath';

describe('Road path', () => {
  it('builds the Kaldvik Pass stage without self-intersection', () => {
    const path = RoadPath.fromSegments(KALDVIK_SEGMENTS, 1, KALDVIK_FEATURES);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const s of path.samples) {
      minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
      minZ = Math.min(minZ, s.z); maxZ = Math.max(maxZ, s.z);
      minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
    }
     
    console.log(`Kaldvik length ${path.length.toFixed(0)}m bbox X[${minX.toFixed(0)}, ${maxX.toFixed(0)}] Z[${minZ.toFixed(0)}, ${maxZ.toFixed(0)}] Y[${minY.toFixed(1)}, ${maxY.toFixed(1)}] min self dist ${path.minSelfDistance(90).toFixed(1)}m`);
    expect(path.length).toBeGreaterThan(1700);
    expect(path.length).toBeLessThan(2000);
    expect(path.minSelfDistance(90)).toBeGreaterThan(45);
    // Continuous steps of ~2 m between samples.
    for (let i = 1; i < path.samples.length; i++) {
      const a = path.samples[i - 1];
      const b = path.samples[i];
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      expect(d).toBeGreaterThan(1.7);
      expect(d).toBeLessThan(2.05);
    }
  });

  it('extends endlessly with plausible geometry', () => {
    const path = new RoadPath(42);
    path.extendEndless(600);
    path.extendEndless(600);
    const startLen = path.length;
    expect(startLen).toBeGreaterThan(900);
    for (let i = 1; i < path.samples.length; i++) {
      const a = path.samples[i - 1];
      const b = path.samples[i];
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1.7);
    }
    // Curvature blends over 8–22 m at every segment joint, so even a 27 m radius bend reversed
    // straight after another curve changes by at most ~0.023 over 4 m (smooth heading, no kinks)
    // and never exceeds the tightest designed radius.
    for (let i = 2; i < path.samples.length; i++) {
      expect(Math.abs(path.samples[i].curvature - path.samples[i - 2].curvature)).toBeLessThan(0.024);
      expect(Math.abs(path.samples[i].curvature)).toBeLessThanOrEqual(1 / 26);
    }
  });

  it('projects points onto the road and interpolates frames', () => {
    const path = RoadPath.fromSegments(KALDVIK_SEGMENTS, 1, KALDVIK_FEATURES);
    const frame = path.frameAt(250, { x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0, surface: 'packed_snow', s: 0, tx: 0, tz: -1, rx: 1, rz: 0 });
    const p = path.project(frame.x + frame.rx * 3, frame.z + frame.rz * 3);
    expect(Math.abs(p.s - 250)).toBeLessThan(5);
    expect(p.lateral).toBeCloseTo(3, 0);
  });
});
