import { describe, it, expect } from 'vitest';
import { VEHICLES } from '../src/config/vehicles';
import {
  buildDirtGeometry, dirtPatches, shellLowY, sideSurfaceX, DIRT_ATLAS_SIZE, DIRT_AXLE_MARGIN, DIRT_DECAL_OPACITY,
} from '../src/vehicles/CarDirt';
import { keyAt, styleOf } from '../src/vehicles/CarBodyKit';

describe('NIVORUN 4.0 stage 5 rally dirt and snow decals', () => {
  it('keeps every dirt patch clear of the tyre/arch zone and inside the body length', () => {
    for (const v of VEHICLES) {
      const halfL = v.model.length / 2;
      const patches = dirtPatches(v);
      // Front-wheel spray, rear-wheel spray and one sill band per side.
      expect(patches.map((p) => p.cell)).toEqual([1, 0, 2]);
      for (const p of patches) {
        expect(p.z1).toBeGreaterThan(p.z0 + 0.2);
        expect(p.y1).toBeGreaterThan(p.y0 + 0.1);
        expect(p.z0).toBeGreaterThanOrEqual(-halfL);
        expect(p.z1).toBeLessThanOrEqual(halfL);
        for (const ax of [-v.wheelbase / 2, v.wheelbase / 2]) {
          const nearAxle = p.z0 < ax + v.wheelRadius + DIRT_AXLE_MARGIN && p.z1 > ax - v.wheelRadius - DIRT_AXLE_MARGIN;
          expect(nearAxle).toBe(false);
        }
      }
    }
  });

  it('hugs the body surface: decals sit just outside the shell and below the shoulder', () => {
    for (const v of VEHICLES) {
      const style = styleOf(v);
      const halfW = v.model.width / 2;
      for (const p of dirtPatches(v)) {
        for (const z of [p.z0, (p.z0 + p.z1) / 2, p.z1]) {
          const k = keyAt(style.keys, z);
          const low = shellLowY(v, k, z);
          const y = Math.max(p.y0, low + 0.02) + 0.05;
          const x = sideSurfaceX(v, k, halfW, z, y);
          // Outside the tucked sill, inside the widest point of the body, and on the side panel.
          expect(x).toBeGreaterThan(halfW * k.ws * k.bs * 0.85);
          expect(x).toBeLessThanOrEqual(halfW * k.ws + 0.001);
          expect(y).toBeLessThan(k.yt - 0.02);
        }
      }
    }
  });

  it('builds one merged two-sided ribbon mesh with atlas UVs for each car', () => {
    for (const v of VEHICLES) {
      const g = buildDirtGeometry(v);
      const pos = g.getAttribute('position');
      const uv = g.getAttribute('uv');
      const nor = g.getAttribute('normal');
      expect(pos.count).toBe(uv.count);
      expect(pos.count).toBe(nor.count);
      expect(pos.count).toBe(v.model ? 2 * 3 * 18 * 7 : 0);
      expect(g.index?.count).toBe(2 * 3 * 17 * 6 * 6);
      let minX = Infinity, maxX = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        minX = Math.min(minX, pos.getX(i));
        maxX = Math.max(maxX, pos.getX(i));
        expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
        expect(uv.getX(i)).toBeLessThanOrEqual(1);
        expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
        expect(uv.getY(i)).toBeLessThanOrEqual(1);
      }
      // Both body sides are covered.
      expect(minX).toBeLessThan(-v.model.width / 2 * 0.7);
      expect(maxX).toBeGreaterThan(v.model.width / 2 * 0.7);
      // No vertex sits in the upper body (decals stay on the lower panels).
      for (let i = 0; i < pos.count; i++) expect(pos.getY(i)).toBeLessThan(0.75);
    }
  });

  it('pins the decal atlas layout and keeps the layer subtle', () => {
    expect(DIRT_ATLAS_SIZE).toBe(512);
    expect(DIRT_AXLE_MARGIN).toBeGreaterThanOrEqual(0.1);
    expect(DIRT_DECAL_OPACITY).toBeGreaterThan(0.5);
    expect(DIRT_DECAL_OPACITY).toBeLessThanOrEqual(1);
  });
});
