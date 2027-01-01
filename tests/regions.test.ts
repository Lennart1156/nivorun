import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { initRapier } from '../src/physics/rapier';
import {
  REGIONS, REGION_ORDER, WORLD_TOUR_ORDER, STAGE_START_S, regionFor, stageFinishS, stageSplitsFor, inTunnel, isRegionId,
} from '../src/config/regions';
import { KALDVIK_SEGMENTS, ROAD_HALF_WIDTH, RoadPath, createRoadFrame } from '../src/game/RoadPath';
import { RoadWorld, buildRegionPath, buildEndlessPath, buildKaldvikPath, CHUNK_LENGTH } from '../src/game/RoadWorld';
import { RegionAssets } from '../src/game/RegionProps';
import { createGroundSample } from '../src/physics/Ground';
import { WEATHER_GRIP, SURFACES } from '../src/config/physics';
import { WEATHER_PRESETS, WEATHER_ORDER } from '../src/config/weather';

const mockMats = (): never => {
  const m = new THREE.MeshBasicMaterial();
  return { snowRunoffMat: m, roadMats: new Proxy({}, { get: () => m }) } as never;
};

describe('NIVORUN 7.0 regions and weather', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it('defines seven regions with distinct road widths, seeds and visual identities', () => {
    expect(REGION_ORDER).toEqual(['kaldvik', 'touge', 'autobahn', 'port', 'forest', 'coast', 'city']);
    expect(WORLD_TOUR_ORDER).toEqual(['touge', 'autobahn', 'port', 'forest', 'coast', 'city']);
    const widths = new Set(REGION_ORDER.map((id) => REGIONS[id].halfWidth));
    expect(widths.size).toBeGreaterThanOrEqual(5);
    const accents = new Set(REGION_ORDER.map((id) => REGIONS[id].accent));
    expect(accents.size).toBe(REGION_ORDER.length);
    expect(isRegionId('touge')).toBe(true);
    expect(isRegionId('mars')).toBe(false);
    expect(regionFor('nope' as never).id).toBe('kaldvik');
    expect(REGIONS.kaldvik.segments).toBe(KALDVIK_SEGMENTS);
    expect(REGIONS.touge.tunnels.length).toBeGreaterThan(0);
    expect(REGIONS.coast.coastal).toBe(true);
    expect(REGIONS.city.treeDensity).toBeLessThan(0.3);
    expect(REGIONS.forest.segments.length).toBe(0);
    expect(REGIONS.forest.endlessSurfaces).toBeTruthy();
    expect(REGIONS.touge.halfWidth).toBeLessThan(ROAD_HALF_WIDTH);
    expect(REGIONS.autobahn.halfWidth).toBeGreaterThan(ROAD_HALF_WIDTH);
  });

  it('adds rain and golden hour weather with real grip values', () => {
    expect(WEATHER_ORDER).toEqual(['after_dark', 'winter_day', 'clear', 'overcast', 'snowfall', 'heavy_snow', 'fog', 'night', 'rain', 'golden_hour']);
    expect(WEATHER_GRIP.rain).toBeCloseTo(WEATHER_PRESETS.rain.grip, 6);
    expect(WEATHER_PRESETS.rain.rainRate).toBeGreaterThan(0.5);
    expect(WEATHER_PRESETS.rain.snowRate).toBe(0);
    expect(WEATHER_GRIP.golden_hour).toBe(WEATHER_PRESETS.golden_hour.grip);
    for (const id of WEATHER_ORDER) expect(typeof WEATHER_GRIP[id]).toBe('number');
    expect(WEATHER_GRIP.rain).toBeLessThan(WEATHER_GRIP.clear);
  });

  it('gives each stage a valid start, finish and six splits fully inside its road', () => {
    for (const id of WORLD_TOUR_ORDER.filter((x) => x !== 'forest')) {
      const r = REGIONS[id];
      const path = buildRegionPath(r.id);
      expect(path.length, `${id} length`).toBeGreaterThanOrEqual(r.startS + 400);
      const finish = stageFinishS(r, path.length);
      expect(finish).toBeGreaterThan(r.startS + 300);
      expect(finish).toBeLessThanOrEqual(path.length - 14);
      const splits = stageSplitsFor(r, path.length);
      expect(splits).toHaveLength(6);
      let prev = r.startS + 10;
      for (const s of splits) { expect(s).toBeGreaterThan(prev); expect(s).toBeLessThan(finish); prev = s; }
      const tun = r.tunnels[0];
      if (tun) {
        expect(tun.start).toBeLessThan(tun.end);
        expect(tun.end).toBeLessThan(path.length);
        expect(inTunnel(r, (tun.start + tun.end) / 2)).toBe(true);
        expect(inTunnel(r, tun.start - 1)).toBe(false);
      }
      // Kaldvik stage finish and splits stay unchanged from 6.x.
    }
    const k = REGIONS.kaldvik;
    expect(stageFinishS(k, buildKaldvikPath().length)).toBe(1748);
    expect(stageSplitsFor(k, buildKaldvikPath().length)).toEqual([280, 520, 760, 1000, 1240, 1500]);
    expect(STAGE_START_S).toBe(48);
  });

  it('builds every new region world with complete chunks, region-width road and correct ground surface', () => {
    for (const id of WORLD_TOUR_ORDER) {
      const region = REGIONS[id];
      const path = id === 'forest' ? buildEndlessPath(region.seed, 'forest') : buildRegionPath(id);
      if (id === 'forest') path.extendEndless(1500);
      const scene = new THREE.Scene();
      const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
      const rw = new RoadWorld(scene, path, mockMats(), world, id === 'forest' ? 'endless' : 'stage', region.seed, id);
      try {
        expect(rw.region.id).toBe(id);
        expect(rw.halfWidth).toBe(region.halfWidth);
        expect(rw.chunkGaps()).toBe(0);
        const g = createGroundSample();
        const frame = createRoadFrame();
        const probe = (sAt: number, lat: number) => {
          const f = path.frameAt(sAt, frame);
          rw.query(f.x + f.rx * lat, f.z + f.rz * lat, g, sAt);
          return g;
        };
        let s = 20;
        let checked = 0;
        const cam = { x: 0, y: 0, z: 0 } as unknown as THREE.Vector3;
        const stageLen = path.length;
        while (s < stageLen - CHUNK_LENGTH) {
          rw.update(cam, s, 1);
          expect(rw.chunkGaps(), `${id} gaps at ${s}`).toBe(0);
          const idxs = rw.loadedChunkIndices;
          expect(idxs[idxs.length - 1] - idxs[0] + 1).toBe(idxs.length);
          const f = probe(s, 0);
          expect(f.onRoad, `${id} onRoad at ${s}`).toBe(true);
          expect(['dry_asphalt', 'wet_asphalt', 'gravel']).toContain(f.surface);
          expect(f.nx * f.nx + f.ny * f.ny + f.nz * f.nz).toBeCloseTo(1, 3);
          // On the tarmac at half width less a little, still on road; outside the edge is off road.
          const inner = probe(s, region.halfWidth - 0.2);
          expect(inner.onRoad, `${id} inner edge at ${s}`).toBe(true);
          const outer = probe(s, region.halfWidth + 0.5);
          expect(outer.onRoad).toBe(false);
          expect(SURFACES[outer.surface]).toBeTruthy();
          // Ground height is finite and continuous across the road edge (except on bridges, where
          // the terrain opens into a ravine below the deck).
          const onEdge = rw.heightAtSD(s, region.halfWidth - 0.05);
          const offEdge = rw.heightAtSD(s, region.halfWidth + 0.05);
          expect(Number.isFinite(onEdge) && Number.isFinite(offEdge)).toBe(true);
          const onBridge = !!region.features && s > region.features.bridgeStart - 12 && s < region.features.bridgeEnd + 12;
          if (!onBridge) expect(Math.abs(onEdge - offEdge)).toBeLessThan(0.6);
          s += 40;
          checked++;
        }
        expect(checked).toBeGreaterThan(15);
        rw.update(cam, path.length - 20, 1);
        expect(rw.chunkGaps()).toBe(0);
      } finally {
        rw.dispose();
        world.free();
      }
    }
  });

  it('uses region off-road surfaces (gravel) and sharp 90° corners on the port stage', () => {
    const check = (id: 'touge' | 'coast', expected: string): void => {
      const region = REGIONS[id];
      const path = buildRegionPath(id);
      const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
      const rw = new RoadWorld(new THREE.Scene(), path, mockMats(), world, 'stage', region.seed, id);
      try {
        const g = createGroundSample();
        rw.update({ x: 0, y: 0, z: 0 } as unknown as THREE.Vector3, 200, 1);
        const f = path.frameAt(210, createRoadFrame());
        const gx = f.x + f.rx * (region.halfWidth + 1.0);
        const gz = f.z + f.rz * (region.halfWidth + 1.0);
        rw.query(gx, gz, g, 210);
        const hit = g;
        expect(hit.onRoad).toBe(false);
        expect(hit.surface).toBe(expected);
      } finally { rw.dispose(); world.free(); }
    };
    check('touge', 'gravel');
    check('coast', 'gravel');
    expect(REGIONS.touge.offroadSurface).toBe('gravel');
    expect(REGIONS.coast.offroadSurface).toBe('gravel');
    // The port stage is built from sharp 90-degree corners (tight curvature).
    const segs = REGIONS.port.segments;
    const portMax = Math.max(...segs.map((s) => Math.abs(s.curvature)));
    const autobahnMax = Math.max(...REGIONS.autobahn.segments.map((s) => Math.abs(s.curvature)));
    expect(portMax).toBeGreaterThan(0.02);
    expect(portMax).toBeGreaterThan(autobahnMax * 4);
    expect(segs.filter((s) => Math.abs(s.curvature) >= 0.02).length).toBeGreaterThanOrEqual(4);
  });

  it('coastal cliff drops away to the seaward side and the world keeps the car above ground', () => {
    const region = REGIONS.coast;
    const path = buildRegionPath('coast');
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const rw = new RoadWorld(new THREE.Scene(), path, mockMats(), world, 'stage', region.seed, 'coast');
    try {
      const s = 300;
      const left = rw.heightAtSD(s, -30);
      const right = rw.heightAtSD(s, 60);
      expect(right).toBeLessThan(left - 10);
      const road = rw.heightAtSD(s, 0);
      expect(Math.abs(road - path.frameAt(s, createRoadFrame()).y)).toBeLessThan(0.1);
    } finally { rw.dispose(); world.free(); }
  });

  it('streams a full stage past every chunk boundary with no gaps and disposes cleanly', () => {
    for (const id of ['touge', 'autobahn'] as const) {
      const region = REGIONS[id];
      const path = buildRegionPath(id);
      const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
      const rw = new RoadWorld(new THREE.Scene(), path, mockMats(), world, 'stage', region.seed, id);
      try {
        const initialChunks = rw.chunkCount;
        expect(initialChunks).toBeGreaterThan(4);
        for (let s = 8; s < path.length; s += 8) {
          rw.update({ x: 0, y: 0, z: 0 } as unknown as THREE.Vector3, s, 1);
          expect(rw.chunkGaps(), `${id} gaps at ${s}`).toBe(0);
        }
        const idxs = rw.loadedChunkIndices;
        expect(idxs.length).toBeGreaterThan(1);
        expect(Math.max(...idxs)).toBeGreaterThanOrEqual(Math.floor((path.length - 1) / CHUNK_LENGTH));
        // Reuse the same chunks again (loop back to the start): no crash, still gap-free.
        rw.update({ x: 0, y: 0, z: 0 } as unknown as THREE.Vector3, 8, 1);
        expect(rw.chunkGaps()).toBe(0);
      } finally { rw.dispose(); world.free(); }
    }
  });

  it('endless forest profile mixes tarmac, wet tarmac and gravel deterministically', () => {
    const a = buildEndlessPath(4242, 'forest');
    const b = buildEndlessPath(4242, 'forest');
    a.extendEndless(3600);
    b.extendEndless(3600);
    const surfaces = new Set(a.samples.map((s) => s.surface));
    expect(surfaces.has('dry_asphalt')).toBe(true);
    expect(surfaces.has('gravel') || surfaces.has('wet_asphalt')).toBe(true);
    expect(surfaces.has('loose_snow')).toBe(false);
    expect(a.samples.map((s) => `${s.s}-${s.surface}`)).toEqual(b.samples.map((s) => `${s.s}-${s.surface}`));
    // Without a region the default endless path is unchanged (same first sample as 6.x).
    const plain = new RoadPath(4242);
    plain.extendEndless(600);
    const def = buildEndlessPath(4242, 'kaldvik');
    def.extendEndless(600);
    expect(plain.samples.map((x) => x.surface)).toEqual(def.samples.map((x) => x.surface));
  });

  it('region scenery assets build structures, tunnels and city buildings in a headless environment', () => {
    const assets = new RegionAssets();
    try {
      const touge = REGIONS.touge;
      const path = buildRegionPath('touge');
      const g = new THREE.Group();
      const fr = createRoadFrame();
      const h = (s: number, d: number): number => path.frameAt(s, fr).y + (Math.abs(d) > 4 ? 0.4 : 0);
      assets.buildStructures(touge, path, touge.halfWidth, 0, 0, 170, h, g);
      const tun = touge.tunnels[0];
      assets.buildTunnel(path, touge.halfWidth, tun.start, tun.end, 160, 640, g);
      expect(g.children.length).toBeGreaterThan(0);
      let meshes = 0;
      g.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; });
      expect(meshes).toBeGreaterThan(2);
      const city = REGIONS.city;
      const cpath = buildRegionPath('city');
      const cg = new THREE.Group();
      assets.buildStructures(city, cpath, city.halfWidth, 1, 160, 330, h, cg);
      let cityInstanced = 0;
      cg.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) cityInstanced++; });
      expect(cityInstanced).toBeGreaterThan(1);
    } finally {
      assets.dispose();
    }
  });
});
