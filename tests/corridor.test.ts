import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { KALDVIK_FEATURES, KALDVIK_SEGMENTS, ROAD_HALF_WIDTH, RoadPath, createRoadFrame } from '../src/game/RoadPath';
import { ROAD_CORRIDOR, corridorClearance } from '../src/config/environment';
import { PINE_SPECIES, PINE_VARIANTS, distanceToRoadCentre, generateBushPlacements, generateRockPlacements, generateTreePlacements, pineCanopyRadius } from '../src/game/Vegetation';
import { buildBushGeometry, buildPineGeometry } from '../src/game/Props';

// Chunk length is 160 m in RoadWorld; tests do not import the renderer to stay fast and DOM-free.
const CHUNK = 160;
const cfg = ROAD_CORRIDOR;
const START_CLEARINGS = [{ s: 48, d: 0, r: 16 }, { s: 1748, d: 0, r: 16 }];

/** Max horizontal vertex distance of a normalised geometry (scale 1) from its trunk/base axis. */
const geomMaxRadiusXZ = (g: THREE.BufferGeometry, scale = 1): number => {
  const pos = g.getAttribute('position');
  let max = 0;
  for (let i = 0; i < pos.count; i++) {
    max = Math.max(max, Math.hypot(pos.getX(i) * scale, pos.getZ(i) * scale));
  }
  return max;
};

const ctxFor = (path: RoadPath, seed: number, index: number, s0: number, s1: number, mode: 'kaldvik' | 'endless', features = mode === 'kaldvik' ? KALDVIK_FEATURES : null) => ({
  path, mode, seed, chunkIndex: index, s0, s1, clearings: mode === 'kaldvik' ? START_CLEARINGS : [], features,
});

describe('Road corridor: vegetation never enters the carriageway or its shoulder', () => {
  const path = RoadPath.fromSegments(KALDVIK_SEGMENTS, 1, KALDVIK_FEATURES);

  it('geometry bounds match the corridor constants (all pine variants and the bush)', () => {
    // Worst case in the world: geometry radius * variant bough factor * max tree scale * max XZ stretch.
    const worstStretch = cfg.treeScaleMax * 1.1;
    for (const v of PINE_VARIANTS) {
      const species = PINE_SPECIES[v];
      const bound = cfg.pineCanopyBase * species.bough + cfg.pineStemOffset;
      for (const detail of ['near', 'far'] as const) {
        const geom = buildPineGeometry(detail, v);
        const r = geomMaxRadiusXZ(geom);
        // The real modelled bough reach equals the canopy bound (+-0.5 %).
        expect(r).toBeLessThanOrEqual(bound * 1.005 + 1e-6);
        expect(r).toBeGreaterThan(bound * 0.82);
        expect(pineCanopyRadius(v, worstStretch, 1)).toBeGreaterThanOrEqual(r * worstStretch - 1e-9);
      }
    }
    const bush = geomMaxRadiusXZ(buildBushGeometry());
    expect(bush).toBeLessThanOrEqual(cfg.bushBodyBase + 1e-6);
  });

  it('places trees along the whole Kaldvik stage with full canopy clearance', () => {
    let total = 0;
    const variants = new Set<string>();
    const last = Math.floor((path.length - 1) / CHUNK);
    for (let idx = 0; idx <= last; idx++) {
      const s0 = idx * CHUNK;
      const s1 = Math.min(s0 + CHUNK, path.length - 0.01);
      if (s1 - s0 < 4) continue;
      const trees = generateTreePlacements(ctxFor(path, 20261228, idx, s0, s1, 'kaldvik'));
      total += trees.length;
      expect(trees.length, `chunk ${idx} has trees`).toBeGreaterThan(25);
      for (const t of trees) {
        variants.add(t.variant);
        expect(t.s).toBeGreaterThanOrEqual(s0);
        expect(t.s).toBeLessThanOrEqual(s1);
        // 1) Generator's own measurement and the corridor rule.
        const need = corridorClearance(cfg, t.canopy);
        expect(t.clearance).toBeGreaterThanOrEqual(need - 1e-6);
        expect(t.clearance).toBeGreaterThanOrEqual(t.canopy + ROAD_HALF_WIDTH + cfg.shoulderBuffer - 1e-6);
        // 2) Independent re-measurement on the real road centreline (not trusting the hint path).
        const measured = distanceToRoadCentre(path, t.x, t.z);
        expect(Math.abs(measured - t.clearance)).toBeLessThan(1e-6);
        expect(measured).toBeGreaterThanOrEqual(need - 1e-6);
        // 3) No part of the canopy even reaches the asphalt edge.
        expect(measured - t.canopy).toBeGreaterThan(ROAD_HALF_WIDTH + 1.0);
        // 4) Canopy radius matches the instance's real scale.
        expect(t.canopy).toBeCloseTo(pineCanopyRadius(t.variant, t.scale, t.xz), 9);
      }
    }
    expect(total).toBeGreaterThan(600);
    expect([...variants].sort()).toEqual(['bushy', 'classic', 'slim']);
  });

  it('rejects trees inside the corridor at curves, crests and bridge approaches', () => {
    // Sample road stations across every tight bend, crest and the bridge approach of Kaldvik.
    const stations: number[] = [];
    for (let s = 20; s < path.length - 20; s += 23) stations.push(s);
    const f = createRoadFrame();
    let rejected = 0;
    let accepted = 0;
    for (const s of stations) {
      path.frameAt(s, f);
      // A full-size bushy tree at the old 9.5 m minimum offset.
      const big = pineCanopyRadius('bushy', cfg.treeScaleMax * 1.1, 1.0);
      const bigNeed = corridorClearance(cfg, big);
      expect(bigNeed).toBeGreaterThan(11); // old placement could put a canopy edge 4.4 m from the centre
      for (const side of [-1, 1]) {
        const at = (d: number): { x: number; z: number } => ({ x: f.x + f.rx * d, z: f.z + f.rz * d });
        const inside = at(side * (ROAD_HALF_WIDTH + 1.0));
        expect(distanceToRoadCentre(path, inside.x, inside.z)).toBeLessThan(bigNeed);
        rejected++;
        const oldMin = at(side * 9.5);
        expect(distanceToRoadCentre(path, oldMin.x, oldMin.z)).toBeLessThan(bigNeed);
        rejected++;
        const outside = at(side * (bigNeed + 1.5));
        expect(distanceToRoadCentre(path, outside.x, outside.z)).toBeGreaterThan(bigNeed);
        accepted++;
      }
    }
    expect(rejected).toBeGreaterThan(200);
    expect(accepted).toBe(stations.length * 2);
    // A classic tree at scale 1 must also keep the full shoulder margin.
    const classicNeed = corridorClearance(cfg, pineCanopyRadius('classic', 1, 1));
    expect(classicNeed).toBeCloseTo(ROAD_HALF_WIDTH + cfg.shoulderBuffer + cfg.pineCanopyBase + cfg.pineStemOffset, 6);
  });

  it('keeps every tree, rock and bush outside the corridor in endless mode (several seeds)', () => {
    for (const seed of [20261228, 7, 99, 4711]) {
      const p = new RoadPath(seed);
      p.extendEndless(2600);
      let trees = 0;
      let rocks = 0;
      let bushes = 0;
      const last = Math.floor((p.length - 1) / CHUNK);
      for (let idx = 0; idx <= last; idx++) {
        const s0 = idx * CHUNK;
        const s1 = Math.min(s0 + CHUNK, p.length - 0.01);
        if (s1 - s0 < 4) continue;
        const ctx = ctxFor(p, seed, idx, s0, s1, 'endless');
        for (const t of generateTreePlacements(ctx)) {
          trees++;
          const need = corridorClearance(cfg, t.canopy);
          expect(t.clearance).toBeGreaterThanOrEqual(need - 1e-6);
          const measured = distanceToRoadCentre(p, t.x, t.z);
          expect(Math.abs(measured - t.clearance)).toBeLessThan(1e-6);
          expect(measured - t.canopy).toBeGreaterThan(ROAD_HALF_WIDTH + cfg.shoulderBuffer - 1e-6);
        }
        for (const r of generateRockPlacements(ctx)) {
          rocks++;
          const need = corridorClearance(cfg, r.radius);
          expect(r.clearance).toBeGreaterThanOrEqual(need - 1e-6);
          const measured = distanceToRoadCentre(p, r.x, r.z);
          expect(Math.abs(measured - r.clearance)).toBeLessThan(1e-6);
          expect(measured - r.radius).toBeGreaterThan(ROAD_HALF_WIDTH + cfg.shoulderBuffer - 1e-6);
        }
        for (const b of generateBushPlacements(ctx)) {
          bushes++;
          const need = ROAD_HALF_WIDTH + cfg.bushShoulderBuffer + b.radius;
          expect(b.clearance).toBeGreaterThanOrEqual(need - 1e-6);
          const measured = distanceToRoadCentre(p, b.x, b.z);
          expect(Math.abs(measured - b.clearance)).toBeLessThan(1e-6);
          expect(measured - b.radius).toBeGreaterThan(ROAD_HALF_WIDTH + cfg.bushShoulderBuffer - 1e-6);
        }
      }
      expect(trees, `seed ${seed} trees`).toBeGreaterThan(150);
      expect(rocks, `seed ${seed} rocks`).toBeGreaterThan(20);
      expect(bushes, `seed ${seed} bushes`).toBeGreaterThan(30);
    }
  });

  it('keeps rocks and roadside bushes out of the corridor on Kaldvik Pass', () => {
    let rocks = 0;
    let solid = 0;
    let bushes = 0;
    const last = Math.floor((path.length - 1) / CHUNK);
    for (let idx = 0; idx <= last; idx++) {
      const s0 = idx * CHUNK;
      const s1 = Math.min(s0 + CHUNK, path.length - 0.01);
      if (s1 - s0 < 4) continue;
      const ctx = ctxFor(path, 20261228, idx, s0, s1, 'kaldvik');
      for (const r of generateRockPlacements(ctx)) {
        rocks++;
        if (r.solid) solid++;
        const need = corridorClearance(cfg, r.radius);
        expect(r.clearance).toBeGreaterThanOrEqual(need - 1e-6);
        expect(distanceToRoadCentre(path, r.x, r.z)).toBeGreaterThanOrEqual(need - 1e-6);
        expect(r.radius).toBeCloseTo(cfg.rockBodyBase * Math.max(r.sx, r.sz), 9);
      }
      for (const b of generateBushPlacements(ctx)) {
        bushes++;
        const need = ROAD_HALF_WIDTH + cfg.bushShoulderBuffer + b.radius;
        expect(b.clearance).toBeGreaterThanOrEqual(need - 1e-6);
        expect(distanceToRoadCentre(path, b.x, b.z)).toBeGreaterThanOrEqual(need - 1e-6);
        expect(Math.abs(b.d)).toBeGreaterThan(ROAD_HALF_WIDTH + cfg.bushShoulderBuffer);
      }
    }
    expect(rocks).toBeGreaterThan(80);
    expect(solid).toBeGreaterThan(0);
    expect(bushes).toBeGreaterThan(150);
  });

  it('supports a wider corridor through configuration without touching the generators', () => {
    const wide = { ...ROAD_CORRIDOR, shoulderBuffer: ROAD_CORRIDOR.shoulderBuffer + 3 };
    const ctx = { ...ctxFor(path, 20261228, 2, 320, 480, 'kaldvik'), config: wide };
    const trees = generateTreePlacements(ctx);
    expect(trees.length).toBeGreaterThan(20);
    for (const t of trees) {
      expect(t.clearance - t.canopy).toBeGreaterThan(ROAD_HALF_WIDTH + wide.shoulderBuffer - 1e-6);
    }
  });
});
