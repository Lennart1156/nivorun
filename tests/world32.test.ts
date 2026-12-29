import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { initRapier } from '../src/physics/rapier';
import { KALDVIK_FEATURES, KALDVIK_SEGMENTS, RoadPath, createRoadFrame, ROAD_SELF_SKIP_ALONG } from '../src/game/RoadPath';
import {
  RoadWorld, CHUNK_LENGTH, ENDLESS_PATH_LOOKAHEAD, CHUNK_BUILD_AHEAD, CHUNK_UNLOAD_BEHIND,
} from '../src/game/RoadWorld';
import { ROAD_CORRIDOR, corridorClearance } from '../src/config/environment';
import { ROAD_HALF_WIDTH } from '../src/game/RoadPath';
import { distanceToRoadCentre, generateTreePlacements, pineCanopyRadius, type PineVariantId } from '../src/game/Vegetation';
import { createGroundSample } from '../src/physics/Ground';

// RoadWorld needs THREE materials for meshes; these tests never render, so a tiny mock is enough.
const mockMats = (): never => {
  const m = new THREE.MeshBasicMaterial();
  return { snowRunoffMat: m, roadMats: new Proxy({}, { get: () => m }) } as never;
};

interface Rig { path: RoadPath; rw: RoadWorld; scene: THREE.Scene; world: RAPIER.World }
const makeRoad = (seed: number): Rig => {
  const path = new RoadPath(seed);
  const scene = new THREE.Scene();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const rw = new RoadWorld(scene, path, mockMats(), world, 'endless', seed);
  return { path, rw, scene, world };
};
const freeRig = (r: Rig): void => {
  r.rw.dispose();
  r.world.free();
};
const camTmp = { x: 0, y: 0, z: 0 };
const updateAt = (rw: RoadWorld, s: number): void => {
  camTmp.x = 0; camTmp.y = 2; camTmp.z = 0;
  rw.update(camTmp as unknown as THREE.Vector3, s, 1);
};
const loaded = (rw: RoadWorld): number[] => rw.loadedChunkIndices;

/** Smallest distance between road samples that lie at least `skipAlong` metres apart along the road. */
const minSelfDistanceAlong = (path: RoadPath, skipAlong: number): { d: number; a: number; b: number } => {
  const S = path.samples;
  let min = Infinity;
  let atA = 0;
  let atB = 0;
  for (let i = 0; i < S.length; i += 2) {
    for (let j = i + 4; j < S.length; j += 2) {
      if (S[j].s - S[i].s < skipAlong) continue;
      const dx = S[i].x - S[j].x;
      const dz = S[i].z - S[j].z;
      const d2 = dx * dx + dz * dz;
      if (d2 < min) { min = d2; atA = S[i].s; atB = S[j].s; }
    }
  }
  return { d: Math.sqrt(min), a: atA, b: atB };
};

describe('NIVORUN 3.2 — endless world streaming (no distance limit)', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it('streams a complete, gap-free world past 5,500 m, 10,000 m and 20,000 m (default seed and seed 7)', () => {
    for (const seed of [20261228, 7]) {
      const rig = makeRoad(seed);
      const { path, rw } = rig;
      try {
        let rebuilds = 0;
        for (let s = 8; s <= 21000; s += 4) {
          const before = rw.chunkCount;
          updateAt(rw, s);
          if (rw.chunkCount < before) rebuilds++;
          // 1) The generated path is always ahead of the car.
          expect(path.length - s, `path ahead at s=${s}`).toBeGreaterThanOrEqual(ENDLESS_PATH_LOOKAHEAD - 4);
          // 2) Every loaded chunk is a complete 160 m chunk inside the generated path, with no gaps.
          const idxs = loaded(rw);
          expect(idxs.length, `chunks loaded at s=${s}`).toBeGreaterThan(2);
          expect(rw.chunkGaps(), `chunk gaps at s=${s}`).toBe(0);
          expect(idxs[idxs.length - 1] - idxs[0] + 1, `contiguous chunk indices at s=${s}`).toBe(idxs.length);
          const first = idxs[0];
          const last = idxs[idxs.length - 1];
          expect(first * CHUNK_LENGTH).toBeLessThanOrEqual(Math.max(0, s - CHUNK_UNLOAD_BEHIND + CHUNK_LENGTH));
          expect((last + 1) * CHUNK_LENGTH, `chunks built ahead at s=${s}`).toBeGreaterThanOrEqual(Math.min(path.length, s + CHUNK_BUILD_AHEAD));
          expect((last + 1) * CHUNK_LENGTH).toBeLessThanOrEqual(path.length + 1e-6);
          if (s % 800 === 0) {
            expect(idxs.length, `bounded chunk count at s=${s}`).toBeLessThan(24);
            // No chunk stays loaded far behind the car.
            expect((first + 1) * CHUNK_LENGTH).toBeGreaterThanOrEqual(Math.max(0, s - CHUNK_UNLOAD_BEHIND - CHUNK_LENGTH));
          }
          // 3) The ground at the car station is valid and matches the analytic height model exactly.
          if (s % 400 === 0) {
            const f = path.frameAt(s, createRoadFrame());
            const gs = createGroundSample();
            const hint = rw.query(f.x, f.z, gs, s);
            expect(hint).toBeCloseTo(s, 3);
            expect(gs.onRoad).toBe(true);
            expect(Math.abs(gs.lateral)).toBeLessThan(0.01);
            for (const k of ['height', 'nx', 'ny', 'nz', 's', 'lateral'] as const) expect(Number.isFinite(gs[k])).toBe(true);
            expect(gs.height).toBeCloseTo(rw.heightAtSD(s, 0), 6);
            expect(gs.pathIndex).toBe(path.indexAt(s));
          }
        }
        expect(path.length).toBeGreaterThan(21000);
        expect(rebuilds).toBeGreaterThan(0);
      } finally {
        freeRig(rig);
      }
    }
  }, 180000);

  it('catches up with complete chunks after a forward jump and after reversing far behind', () => {
    const rig = makeRoad(20261228);
    const { path, rw } = rig;
    try {
      updateAt(rw, 9_000);
      expect(rw.chunkGaps()).toBe(0);
      const idxs = loaded(rw);
      expect(idxs.length * CHUNK_LENGTH).toBeGreaterThanOrEqual(CHUNK_BUILD_AHEAD);
      expect(idxs[0] * CHUNK_LENGTH).toBeLessThanOrEqual(9000 - CHUNK_UNLOAD_BEHIND + CHUNK_LENGTH);
      expect((idxs[idxs.length - 1] + 1) * CHUNK_LENGTH).toBeGreaterThanOrEqual(9000 + CHUNK_BUILD_AHEAD);
      expect(path.length).toBeGreaterThanOrEqual(9000 + ENDLESS_PATH_LOOKAHEAD);
      expect(path.length).toBeLessThan(100_000);
      // Reverse far behind the unload horizon: the unreloaded range is rebuilt without gaps.
      updateAt(rw, 4_500);
      expect(rw.chunkGaps()).toBe(0);
      const back = loaded(rw);
      expect(back[0] * CHUNK_LENGTH).toBeLessThanOrEqual(4500 - CHUNK_UNLOAD_BEHIND + CHUNK_LENGTH);
      expect((Math.floor(4500 / CHUNK_LENGTH) * CHUNK_LENGTH)).toBeGreaterThanOrEqual(back[0] * CHUNK_LENGTH);
      expect(back.includes(Math.floor(4500 / CHUNK_LENGTH))).toBe(true);
      expect(back.filter((i) => i * CHUNK_LENGTH <= 4500 + CHUNK_BUILD_AHEAD).length).toBeGreaterThan(3);
      for (const i of back) expect(i).toBeGreaterThanOrEqual(0);
    } finally {
      freeRig(rig);
    }
  }, 120000);

  it('maps stations to samples exactly (no cumulative drift on Kaldvik or Endless)', () => {
    const kaldvik = RoadPath.fromSegments(KALDVIK_SEGMENTS, 1, KALDVIK_FEATURES);
    const endless = new RoadPath(20261228);
    while (endless.length < 8000) endless.extendEndless(520);
    for (const path of [kaldvik, endless]) {
      const n = path.samples.length;
      for (let i = 0; i < n - 1; i += 7) {
        expect(path.indexAt(path.samples[i].s)).toBe(i);
      }
      const f = createRoadFrame();
      const g = createRoadFrame();
      for (let s = 0; s < path.length - 2; s += 37) {
        path.frameAt(s, f);
        path.frameAt(s + 2, g);
        const step = Math.hypot(g.x - f.x, g.z - f.z);
        expect(step).toBeGreaterThan(1.6);
        expect(step).toBeLessThan(2.3);
        // The geometric point at station s projects back to exactly s with zero lateral offset.
        const pr = path.projectGlobal(f.x, f.z);
        expect(Math.abs(pr.s - s), `station mismatch at s=${s}`).toBeLessThan(0.01);
        expect(Math.abs(pr.lateral)).toBeLessThan(0.01);
        expect(pr.distance).toBeLessThan(0.01);
        // A point 4 m to the right projects to the same station with lateral +4.
        const q = path.projectGlobal(f.x + f.rx * 4, f.z + f.rz * 4);
        expect(Math.abs(q.s - s)).toBeLessThan(0.25);
        expect(q.lateral).toBeCloseTo(4, 1);
      }
    }
  });

  it('generates deterministically for a seed, independent of extension granularity', () => {
    const a = new RoadPath(4242);
    const b = new RoadPath(4242);
    while (a.length < 6000) a.extendEndless(520);
    while (b.length < 6000) b.extendEndless(340);
    const n = Math.min(a.samples.length, b.samples.length);
    expect(n).toBeGreaterThan(2500);
    for (let i = 0; i < n - 80; i += 11) {
      expect(b.samples[i].x).toBe(a.samples[i].x);
      expect(b.samples[i].y).toBe(a.samples[i].y);
      expect(b.samples[i].z).toBe(a.samples[i].z);
      expect(b.samples[i].s).toBe(a.samples[i].s);
    }
    // Same seed, same call sizes -> identical path.
    const c = new RoadPath(4242);
    while (c.length < 6000) c.extendEndless(520);
    expect(c.samples.length).toBe(a.samples.length);
    expect(c.length).toBe(a.length);
  }, 60000);

  it('avoids self-overlap and keeps altitude in a band (default seeds to 24 km, more seeds to 6 km)', () => {
    for (const seed of [20261228, 7]) {
      const p = new RoadPath(seed);
      while (p.length < 24000) p.extendEndless(520);
      expect(p.selfOverlapFallbacks, `seed ${seed} fallbacks`).toBe(0);
      const near = minSelfDistanceAlong(p, ROAD_SELF_SKIP_ALONG);
      expect(near.d, `seed ${seed} min self distance at ${near.a.toFixed(0)}~${near.b.toFixed(0)}`).toBeGreaterThan(40);
      let minY = Infinity;
      let maxY = -Infinity;
      for (const sm of p.samples) { minY = Math.min(minY, sm.y); maxY = Math.max(maxY, sm.y); }
      expect(minY).toBeGreaterThan(-120);
      expect(maxY).toBeLessThan(120);
    }
    for (const seed of [99, 4711, 12345, 31337]) {
      const p = new RoadPath(seed);
      while (p.length < 6000) p.extendEndless(520);
      expect(p.selfOverlapFallbacks, `seed ${seed} fallbacks`).toBe(0);
      expect(minSelfDistanceAlong(p, ROAD_SELF_SKIP_ALONG).d, `seed ${seed}`).toBeGreaterThan(40);
    }
  }, 180000);
});

describe('NIVORUN 3.2 — ground projection and sampling', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it('stays on the tracked road section where two sections pass close (continuity tracking)', () => {
    // U-turn of radius 7 m: the two legs are 14 m apart. A point 10 m inside leg 1 is closer to
    // leg 2 (4 m) than to leg 1 (10 m), so a global nearest-point search flips to the other leg.
    const pxBuild = Math.PI * 7;
    const u = RoadPath.fromSegments([
      { length: 140, curvature: 0, grade: 0, surface: 'packed_snow', blend: 0 },
      { length: pxBuild, curvature: 1 / 7, grade: 0, surface: 'packed_snow', blend: 0.001 },
      { length: 260, curvature: 0, grade: 0, surface: 'packed_snow', blend: 0.001 },
    ], 3);
    expect(u.length).toBeCloseTo(140 + pxBuild + 260, 1);
    const f = u.frameAt(70, createRoadFrame());
    const ix = f.x - f.rx * 10; // 10 m to the left of leg 1, toward leg 2
    const iz = f.z - f.rz * 10;
    const global = u.projectGlobal(ix, iz);
    expect(global.s, 'global search finds the other leg').toBeGreaterThan(200);
    expect(global.distance).toBeCloseTo(4, 0);
    const tracked = u.project(ix, iz, 70);
    expect(tracked.s, 'tracked search stays on leg 1').toBeCloseTo(70, 0);
    expect(tracked.distance).toBeCloseTo(10, 0);
    expect(tracked.lateral).toBeCloseTo(-10, 1);
    expect(tracked.index === 0 || u.samples[tracked.index].s <= tracked.s + 1e-6).toBe(true);
    expect(u.samples[tracked.index + 1].s).toBeGreaterThanOrEqual(tracked.s - 1e-6);

    // Ground provider: the same point keeps leg 1's ground, not the low terrain at leg 2.
    const scene = new THREE.Scene();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const rw = new RoadWorld(scene, u, mockMats(), world, 'endless', 1);
    try {
      const gs = createGroundSample();
      const c = u.frameAt(70, createRoadFrame());
      const hint = rw.query(c.x, c.z, gs, -1);
      expect(Math.abs(gs.s - 70)).toBeLessThan(1.5);
      expect(hint).toBeCloseTo(70, 0);
      const h2 = rw.query(ix, iz, gs, hint);
      expect(Math.abs(gs.s - 70), 'ground query stays on leg 1').toBeLessThan(2);
      expect(gs.lateral).toBeCloseTo(-10, 0);
      expect(gs.onRoad).toBe(false);
      expect(Number.isFinite(gs.height) && Number.isFinite(gs.nx) && Number.isFinite(gs.ny) && Number.isFinite(gs.nz)).toBe(true);
      expect(gs.height).toBeCloseTo(rw.heightAtSD(gs.s, gs.lateral), 5);
      expect(Math.abs(u.samples[gs.pathIndex].s - gs.s)).toBeLessThanOrEqual(2.2);
      expect(h2).toBeCloseTo(gs.s, 5);
      // One small step further: still tracked, no jump to the other leg.
      const gs2 = createGroundSample();
      const h3 = rw.query(ix - 0.5, iz, gs2, h2);
      expect(Math.abs(gs2.s - gs.s)).toBeLessThan(1);
      expect(Math.abs(h3 - gs2.s)).toBeLessThan(1e-6);
    } finally {
      rw.dispose();
      world.free();
    }
  });

  it('tracks a continuous drive around the close-section U-turn without any station jump', () => {
    const u = RoadPath.fromSegments([
      { length: 140, curvature: 0, grade: 0, surface: 'packed_snow', blend: 0 },
      { length: Math.PI * 7, curvature: 1 / 7, grade: 0, surface: 'packed_snow', blend: 0.001 },
      { length: 260, curvature: 0, grade: 0, surface: 'packed_snow', blend: 0.001 },
    ], 3);
    const f = createRoadFrame();
    let hint = -1;
    let prevS = -1;
    for (let s = 4; s < 400; s += 0.5) {
      u.frameAt(s, f);
      const off = -3;
      const res = u.project(f.x + f.rx * off, f.z + f.rz * off, hint);
      hint = res.s;
      if (prevS < 0) { prevS = res.s; continue; }
      expect(Math.abs(res.s - s), `tracked station at s=${s}`).toBeLessThan(1.5);
      expect(res.lateral, `lateral at s=${s}`).toBeCloseTo(off, 1);
      expect(res.s - prevS, `no jump between steps at s=${s}`).toBeGreaterThanOrEqual(-0.2);
      expect(res.s - prevS).toBeLessThan(1.2);
      prevS = res.s;
    }
  });

  it('samples continuous, finite ground across every chunk boundary (two Endless seeds)', () => {
    // Kaldvik world meshes need a canvas (DOM) for signs, so world-level ground checks run on the
    // endless world; the Kaldvik stage is covered by the browser tests.
    for (const seed of [20261228, 7]) {
      const rig = makeRoad(seed);
      try {
        const { path, rw } = rig;
        while (path.length < 4200) path.extendEndless(520);
        const f = createRoadFrame();
        const boundaries: number[] = [];
        for (let b = CHUNK_LENGTH; b < path.length - 3; b += CHUNK_LENGTH) boundaries.push(b);
        expect(boundaries.length).toBeGreaterThan(24);
        for (const b of boundaries) {
          for (const lat of [-4.5, 0, 4.5, 6, 12]) {
            const gs = createGroundSample();
            let hint = -1;
            let prevH = 0;
            let prevS = 0;
            let first = true;
            for (const ds of [-1.2, -0.4, -0.05, 0.05, 0.4, 1.2]) {
              path.frameAt(b + ds, f);
              const x = f.x + f.rx * lat;
              const z = f.z + f.rz * lat;
              hint = rw.query(x, z, gs, hint);
              expect(Number.isFinite(gs.height), `height at ${b}+${ds}`).toBe(true);
              expect(Number.isFinite(gs.nx) && Number.isFinite(gs.ny) && Number.isFinite(gs.nz)).toBe(true);
              expect(gs.ny).toBeGreaterThan(0.2);
              const sTol = Math.abs(lat) <= 4.5 ? 0.2 : 0.45;
              expect(Math.abs(gs.s - (b + ds)), `station at ${b}+${ds} lat ${lat}`).toBeLessThan(sTol);
              expect(Math.abs(gs.lateral - lat), `lateral at ${b}+${ds} lat ${lat}`).toBeLessThan(0.2);
              if (!first) {
                const jump = Math.abs(gs.height - prevH);
                expect(jump, `height step at ${b}+${ds} lat ${lat}`).toBeLessThan(1.6 * Math.abs(gs.s - prevS) + 0.05);
              }
              prevH = gs.height;
              prevS = gs.s;
              first = false;
            }
          }
        }
      } finally {
        freeRig(rig);
      }
    }
  }, 120000);

  it('four wheels get valid ground on sharp curves and at extreme stations', () => {
    // Tight endless curves: sample four wheel-like offsets around car stations along 6 km.
    const rig = makeRoad(12345);
    const { path, rw } = rig;
    try {
      while (path.length < 6500) path.extendEndless(520);
      const f = createRoadFrame();
      const gs = createGroundSample();
      for (let s = 20; s < 6200; s += 3) {
        path.frameAt(s, f);
        const hints = [s, s, s, s];
        for (const [dx, dz] of [[-0.78, -1.3], [0.78, -1.3], [-0.78, 1.3], [0.78, 1.3]] as const) {
          // Wheel mount positions roughly relative to the heading (left/right x, front/back z).
          const wx = f.x + f.rx * dx + f.tx * dz;
          const wz = f.z + f.rz * dx + f.tz * dz;
          const hintOut = rw.query(wx, wz, gs, hints[0]);
          expect(Number.isFinite(gs.height) && Number.isFinite(gs.nx) && Number.isFinite(gs.ny) && Number.isFinite(gs.nz)).toBe(true);
          expect(Math.abs(gs.s - s), `wheel station near s=${s}`).toBeLessThan(3.5);
          expect(gs.onRoad, `wheel on road at s=${s}`).toBe(true);
          expect(Math.abs(gs.lateral - dx), `wheel lateral at s=${s}`).toBeLessThan(0.15);
          expect(Number.isFinite(hintOut)).toBe(true);
        }
      }
      // Out-of-range stations clamp to finite values at both ends of the road.
      for (const s of [0, path.length - 0.01, path.length - 0.001]) {
        path.frameAt(s, f);
        const h = rw.query(f.x, f.z, gs, -1);
        expect(Number.isFinite(gs.height) && Number.isFinite(h) && Number.isFinite(gs.s)).toBe(true);
      }
    } finally {
      freeRig(rig);
    }
  }, 120000);

  it('built endless chunks place trees outside the corridor in both LODs (whole-road clearance)', () => {
    const rig = makeRoad(20261228);
    const { path, rw } = rig;
    try {
      for (let s = 10; s <= 3600; s += 40) updateAt(rw, s);
      const chunkMap = (rw as unknown as { chunks: Map<number, { group: THREE.Group }> }).chunks;
      const idx = Math.floor(3400 / CHUNK_LENGTH);
      const chunk = chunkMap.get(idx);
      expect(chunk, `chunk ${idx} loaded`).toBeTruthy();
      const group = chunk!.group;
      const counts = new Map<string, { near: number; far: number }>();
      const m = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const scl = new THREE.Vector3();
      let nearMeshes = 0;
      let treesChecked = 0;
      for (const obj of group.children) {
        const mesh = obj as THREE.InstancedMesh;
        if (!mesh.isInstancedMesh) continue;
        const match = /^trees-(near|far)-(\w+)-(\d+)$/.exec(mesh.name);
        if (!match) continue;
        const lod = match[1] as 'near' | 'far';
        const variant = match[2] as PineVariantId;
        const key = variant;
        const entry = counts.get(key) ?? { near: 0, far: 0 };
        entry[lod] = mesh.count;
        counts.set(key, entry);
        if (lod !== 'near') continue;
        nearMeshes++;
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, m);
          m.decompose(pos, quat, scl);
          const canopy = pineCanopyRadius(variant, scl.y, scl.x / scl.y);
          const clearance = distanceToRoadCentre(path, pos.x, pos.z);
          const need = corridorClearance(ROAD_CORRIDOR, canopy);
          expect(clearance, `tree ${i} (${variant}) in chunk ${idx}`).toBeGreaterThanOrEqual(need - 1e-3);
          expect(clearance - canopy).toBeGreaterThan(ROAD_HALF_WIDTH + 1);
          treesChecked++;
        }
      }
      expect(nearMeshes).toBeGreaterThan(0);
      expect(treesChecked).toBeGreaterThan(40);
      for (const [variant, c] of counts) {
        expect(c.near, `near/far LOD counts ${variant}`).toBe(c.far);
        expect(c.near).toBeGreaterThan(0);
      }
    } finally {
      freeRig(rig);
    }
  }, 120000);
});

describe('NIVORUN 3.2 — corridor rules on straight roads, sharp corners and chunk boundaries', () => {
  const cfg = ROAD_CORRIDOR;
  const expectSafe = (path: RoadPath, trees: ReturnType<typeof import('../src/game/Vegetation').generateTreePlacements>, label: string): void => {
    for (const t of trees) {
      const need = corridorClearance(cfg, t.canopy);
      const measured = distanceToRoadCentre(path, t.x, t.z);
      expect(measured, `${label}: clearance`).toBeGreaterThanOrEqual(need - 1e-6);
      expect(measured - t.canopy, `${label}: canopy edge beyond shoulder`).toBeGreaterThan(ROAD_HALF_WIDTH + cfg.shoulderBuffer - 1e-6);
      expect(t.clearance).toBeLessThanOrEqual(measured + 1e-6);
      expect(t.clearance).toBeGreaterThanOrEqual(measured - 1e-6);
    }
  };

  it('keeps every tree outside the corridor on a straight road and on both shoulders', () => {
    const straight = RoadPath.fromSegments([{ length: 760, curvature: 0, grade: 0.01, surface: 'packed_snow', blend: 0 }], 5);
    for (let idx = 0; idx < 5; idx++) {
      const s0 = idx * CHUNK_LENGTH;
      const s1 = Math.min(s0 + CHUNK_LENGTH, straight.length - 0.01);
      const trees = generateTreePlacements({ path: straight, mode: 'endless', seed: 5, chunkIndex: idx, s0, s1, clearings: [], features: null });
      expect(trees.length).toBeGreaterThan(25);
      for (const t of trees) {
        expect(t.s).toBeGreaterThanOrEqual(s0);
        expect(t.s).toBeLessThanOrEqual(s1);
        // On a straight road the whole-road distance equals the lateral offset.
        expect(Math.abs(t.d)).toBeCloseTo(t.clearance, 3);
      }
      expectSafe(straight, trees, `straight chunk ${idx}`);
    }
  });

  it('keeps trees out of the corridor around a sharp 27 m hairpin corner (inside and outside)', () => {
    const corner = RoadPath.fromSegments([
      { length: 120, curvature: 0, grade: 0, surface: 'packed_snow', blend: 0 },
      { length: 86, curvature: 1 / 27, grade: 0, surface: 'packed_snow', blend: 6 },
      { length: 160, curvature: 0, grade: 0, surface: 'packed_snow', blend: 6 },
    ], 9);
    let total = 0;
    let inside = 0;
    for (let idx = 0; idx < 3; idx++) {
      const s0 = idx * CHUNK_LENGTH;
      const s1 = Math.min(s0 + CHUNK_LENGTH, corner.length - 0.01);
      const trees = generateTreePlacements({ path: corner, mode: 'endless', seed: 9, chunkIndex: idx, s0, s1, clearings: [], features: null });
      total += trees.length;
      for (const t of trees) {
        // Left of travel in the corner is the inside of the hairpin: the road folds around it.
        if (t.s > 115 && t.s < 210 && t.d < 0) inside++;
        expect(Math.abs(t.d)).toBeGreaterThan(corridorClearance(cfg, t.canopy));
      }
      expectSafe(corner, trees, `corner chunk ${idx}`);
    }
    expect(total).toBeGreaterThan(60);
    expect(inside).toBeGreaterThan(0);
  });

  it('uses the same exclusion rules at chunk boundaries and for far endless chunks across seeds', () => {
    for (const seed of [20261228, 7, 99, 4711, 31337]) {
      const path = new RoadPath(seed);
      while (path.length < 4200) path.extendEndless(520);
      const last = Math.floor((path.length - 1) / CHUNK_LENGTH);
      const chunks = [0, 1, last - 1, last];
      for (const idx of chunks) {
        const s0 = idx * CHUNK_LENGTH;
        const s1 = Math.min(s0 + CHUNK_LENGTH, path.length - 0.01);
        if (s1 - s0 < 4) continue;
        const ctx = { path, mode: 'endless' as const, seed, chunkIndex: idx, s0, s1, clearings: [], features: null };
        const trees = generateTreePlacements(ctx);
        expect(trees.length, `seed ${seed} chunk ${idx}`).toBeGreaterThan(20);
        for (const t of trees) {
          expect(t.s).toBeGreaterThanOrEqual(s0);
          expect(t.s).toBeLessThanOrEqual(s1);
        }
        expectSafe(path, trees, `seed ${seed} chunk ${idx}`);
      }
    }
  }, 120000);
});
