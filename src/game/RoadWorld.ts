import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PHYSICS } from '../config/physics';
import { clamp, fbm2, lerp, Rng, smoothstep, valueNoise2 } from '../core/math';
import type { GroundProvider, GroundSample } from '../physics/Ground';
import {
  KALDVIK_FEATURES, KALDVIK_SEGMENTS, ROAD_HALF_WIDTH, RoadPath, createRoadFrame, type RoadFrame,
} from './RoadPath';
import type { WorldMaterials } from './Textures';
import {
  buildBridge, buildCabin, buildGantry, buildMountainsGeometry, buildPineGeometry, buildRoadSign, buildRockGeometry,
  buildSnowPoleGeometry,
} from './Props';
import { buildRoadMesh, buildTerrainMesh, railActive } from './RoadChunks';

export const CHUNK_LENGTH = 160;
export const KALDVIK_START_S = 48;
export const KALDVIK_FINISH_S = 1748;
export const KALDVIK_SPLITS = [280, 520, 760, 1000, 1240, 1500];

export type WorldMode = 'kaldvik' | 'endless';

interface Chunk {
  index: number;
  s0: number;
  s1: number;
  group: THREE.Group;
  nearTrees: THREE.InstancedMesh | null;
  farTrees: THREE.InstancedMesh | null;
  centerX: number;
  centerZ: number;
  colliders: RAPIER.Collider[];
  boundsRadius: number;
}

const KALDVIK_CABINS: { s: number; d: number; yawOffset?: number; scale?: number }[] = [
  { s: 196, d: 25, yawOffset: 0.25, scale: 1.0 },
  { s: 605, d: -27, yawOffset: -0.3, scale: 1.05 },
  { s: 846, d: 23, yawOffset: 0.15, scale: 0.92 },
  { s: 1368, d: -25, yawOffset: 0.35, scale: 1.0 },
  { s: 1532, d: 27, yawOffset: -0.2, scale: 0.9 },
];

interface Clearing { s: number; d: number; r: number }

/** Kaldvik Pass / Endless world: analytic ground, streaming chunks, scenery and colliders. */
export class RoadWorld implements GroundProvider {
  readonly path: RoadPath;
  readonly mode: WorldMode;
  readonly mats: WorldMaterials;
  readonly seed: number;

  private readonly scene: THREE.Scene;
  private readonly rapierWorld: RAPIER.World;
  private readonly root = new THREE.Group();
  private readonly mountains: THREE.Mesh;
  private readonly chunks = new Map<number, Chunk>();
  private readonly frameTmp: RoadFrame = createRoadFrame();
  private readonly frameTmp2: RoadFrame = createRoadFrame();

  // Instanced geometry sources
  private readonly treeNearGeo: THREE.BufferGeometry;
  private readonly treeFarGeo: THREE.BufferGeometry;
  private readonly rockGeo: THREE.BufferGeometry;
  private readonly poleGeo: THREE.BufferGeometry;
  private readonly treeMat: THREE.MeshStandardMaterial;
  private readonly farTreeMat: THREE.MeshStandardMaterial;
  private readonly rockMat: THREE.MeshStandardMaterial;
  private readonly poleMat: THREE.MeshStandardMaterial;
  private readonly steelMat: THREE.MeshStandardMaterial;
  private readonly postMat: THREE.MeshStandardMaterial;
  private readonly postGeo: THREE.BoxGeometry;

  private readonly features: typeof KALDVIK_FEATURES | null;
  private readonly clearings: Clearing[] = [];
  private nextChunkToBuild = 0;
  private riverY = 0;
  private disposed = false;
  private readonly tempPos = new THREE.Vector3();
  private readonly tintColor = new THREE.Color();
  private readonly tempQuat = new THREE.Quaternion();
  private readonly tempScale = new THREE.Vector3();
  private readonly tempMat = new THREE.Matrix4();

  constructor(scene: THREE.Scene, path: RoadPath, mats: WorldMaterials, rapierWorld: RAPIER.World, mode: WorldMode, seed = 20261228) {
    this.scene = scene;
    this.path = path;
    this.mats = mats;
    this.rapierWorld = rapierWorld;
    this.mode = mode;
    this.seed = seed;
    this.features = mode === 'kaldvik' ? path.feature ?? KALDVIK_FEATURES : null;

    this.root.name = 'road-world';
    scene.add(this.root);

    // Shared instanced geometry and materials
    this.treeNearGeo = buildPineGeometry('near');
    this.treeFarGeo = buildPineGeometry('far');
    this.rockGeo = buildRockGeometry(7);
    this.poleGeo = buildSnowPoleGeometry();
    this.treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, envMapIntensity: 0.32, side: THREE.DoubleSide });
    this.farTreeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMapIntensity: 0.22, side: THREE.DoubleSide });
    this.rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true, envMapIntensity: 0.35 });
    this.poleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1, envMapIntensity: 0.5 });
    this.steelMat = new THREE.MeshStandardMaterial({ color: 0x9aa5ae, roughness: 0.34, metalness: 0.88, side: THREE.DoubleSide, envMapIntensity: 1.0 });
    this.postMat = new THREE.MeshStandardMaterial({ color: 0x6f7a84, roughness: 0.5, metalness: 0.75, envMapIntensity: 0.7 });
    this.postGeo = new THREE.BoxGeometry(0.11, 0.92, 0.16);

    // Distant mountains (camera-following backdrop)
    const mGeo = buildMountainsGeometry(5);
    const mMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0, flatShading: true, envMapIntensity: 0.55 });
    this.mountains = new THREE.Mesh(mGeo, mMat);
    this.mountains.name = 'mountains';
    this.mountains.frustumCulled = false;
    this.mountains.matrixAutoUpdate = true;
    scene.add(this.mountains);

    if (this.features) {
      const f = this.path.frameAt(this.features.bridgeStart, createRoadFrame());
      this.riverY = f.y - 6.7;
      this.root.add(buildBridge(this.path, this.features.bridgeStart, this.features.bridgeEnd, this.riverY, this.mats));
    }

    // Clearings around cabins and special areas (must exist before trees are generated)
    if (mode === 'kaldvik') {
      for (const c of KALDVIK_CABINS) this.clearings.push({ s: c.s, d: c.d, r: 8.5 });
      this.clearings.push({ s: KALDVIK_START_S, d: 0, r: 16 }, { s: KALDVIK_FINISH_S, d: 0, r: 16 });
    }

    // Initial chunks
    if (mode === 'endless') {
      this.path.extendEndless(1000);
      this.ensureChunks(0, 1, 1000);
    } else {
      this.ensureChunks(0, 9999, this.path.length);
    }
    if (mode === 'kaldvik') this.addStaticProps();
  }

  private addStaticProps(): void {
    this.addGantry(KALDVIK_START_S, { title: 'KALDVIK PASS', sub: 'SS1 · 1.80 KM', accent: '#f05a1c', tertiary: 'START' });
    this.addGantry(KALDVIK_FINISH_S, { title: 'KALDVIK PASS', sub: 'SS1 · FINISH', accent: '#f05a1c', tertiary: 'FLYING FINISH' });
    KALDVIK_SPLITS.forEach((s, i) => {
      this.addGantry(s, { title: `SPLIT ${i + 1}`, sub: `${Math.round(s - KALDVIK_START_S)} M`, accent: i % 2 === 0 ? '#f05a1c' : '#59b7e8', tertiary: 'INTERMEDIATE', height: 5.0, width: 12.1 });
    });
    for (const c of KALDVIK_CABINS) this.addCabin(c.s, c.d, c.yawOffset ?? 0, c.scale ?? 1);
    this.addSign(18, 1, 'stage', 'KALDVIK\nPASS', '1420 M · WINTER STAGE', 2.75, 1.5);
    this.addSign(150, -1, 'speed', '60', '', 2.25, 0.95);
    this.addSign(300, 1, 'caution', 'ICE', '', 2.4, 1.1);
    this.addSign(556, -1, 'chevron_right', '', '', 1.8, 1.05);
    this.addSign(576, -1, 'chevron_right', '', '', 1.8, 1.05);
    this.addSign(596, -1, 'chevron_right', '', '', 1.8, 1.05);
    this.addSign(690, 1, 'caution', 'LOOSE', '', 2.4, 1.1);
    this.addSign(996, 1, 'bridge', 'FROZEN\nBRIDGE', 'KALDVIK ELV', 2.6, 1.45);
    this.addSign(1118, 1, 'speed', '40', '', 2.25, 0.95);
    this.addSign(1186, 1, 'chevron_left', '', '', 1.8, 1.05);
    this.addSign(1206, 1, 'chevron_left', '', '', 1.8, 1.05);
    this.addSign(1226, 1, 'chevron_left', '', '', 1.8, 1.05);
    this.addSign(1580, -1, 'service', 'NIVORUN\nRALLY', 'KALDVIK PASS · SS1', 2.45, 1.35);
  }

  // ------------------------------------------------------------------ ground model

  private ravineAt(s: number): number {
    if (!this.features) return 0;
    const { bridgeStart: bs, bridgeEnd: be } = this.features;
    return smoothstep(bs - 16, bs + 5, s) * (1 - smoothstep(be - 5, be + 16, s));
  }

  private offRoadRelief(s: number, d: number): number {
    const a = Math.abs(d);
    const side = d >= 0 ? 1 : -1;
    const seed = this.seed;
    const slopeBase = lerp(-0.085, 0.15, valueNoise2(s * 0.0045 + (side > 0 ? 0 : 41.7), 3.1, seed));
    const macro = valueNoise2(s * 0.0032 + (side > 0 ? 11.3 : 62.5), side > 0 ? 4.2 : 9.6, seed + 11) - 0.5;
    const sideSlope = (slopeBase + macro * 0.1) * (a - 2.0) * smoothstep(1.2, 9, a);
    const hills = (fbm2(s * 0.011 + (side > 0 ? 0 : 23.7), d * 0.018 + 7.1, 4, seed + 3) - 0.5) * 2 * (2.0 + 0.07 * a) * smoothstep(2.4, 26, a);
    const bumps = (valueNoise2(s * 0.075 + 3.3, d * 0.1 + (side > 0 ? 5 : 17), seed + 5) - 0.5) * 0.42 * smoothstep(1.6, 6.5, a);
    return sideSlope + hills + bumps;
  }

  /** Ground height (world Y) for road-space coordinates (s, lateral). */
  heightAtSD(s: number, d: number): number {
    const f = this.path.frameAt(clamp(s, 0, this.path.length - 0.001), this.frameTmp);
    const dAbs = Math.abs(d);
    if (dAbs <= ROAD_HALF_WIDTH) {
      const t = d / ROAD_HALF_WIDTH;
      return f.y + 0.026 * (1 - t * t);
    }
    const u = dAbs - ROAD_HALF_WIDTH;
    // Ploughed snowbank: rises to ~0.45 m just off the tarmac, then falls back into the terrain.
    const bank = 0.46 * smoothstep(0, 0.62, u) * (1 - smoothstep(0.95, 3.3, u));
    let h = f.y + bank + this.offRoadRelief(s, d);
    if (this.features) {
      const rv = this.ravineAt(s);
      if (rv > 0.001) {
        const drop = 9.6 * smoothstep(0.2, 5.5, u) + 3.0 * smoothstep(8, 28, u);
        h = h * (1 - rv * 0.92) - rv * drop + bank * (1 - rv * 0.6);
      }
    }
    return h;
  }

  private heightAtSDWithNormal(s: number, d: number): { h: number; dhds: number; dhdd: number } {
    const eps = 0.35;
    const h = this.heightAtSD(s, d);
    const hs1 = this.heightAtSD(s + eps, d);
    const hs0 = this.heightAtSD(s - eps, d);
    const hd1 = this.heightAtSD(s, d + eps);
    const hd0 = this.heightAtSD(s, d - eps);
    return { h, dhds: (hs1 - hs0) / (2 * eps), dhdd: (hd1 - hd0) / (2 * eps) };
  }

  /** GroundProvider implementation used by the vehicle physics. */
  query(x: number, z: number, out: GroundSample, hint: number): number {
    const idx = this.path.nearestIndex(x, z, hint);
    const sm = this.path.samples[idx];
    const tx = -Math.sin(sm.heading);
    const tz = -Math.cos(sm.heading);
    const dx = x - sm.x;
    const dz = z - sm.z;
    const s = clamp(sm.s + dx * tx + dz * tz, 0, this.path.length - 0.001);
    const f = this.path.frameAt(s, this.frameTmp);
    const frx = f.rx, frz = f.rz, ftx = f.tx, ftz = f.tz, fSurface = f.surface;
    const lat = dx * frx + dz * frz;
    const dAbs = Math.abs(lat);
    const g = this.heightAtSDWithNormal(s, lat);
    let nx = -g.dhds * ftx - g.dhdd * frx;
    let ny = 1;
    let nz = -g.dhds * ftz - g.dhdd * frz;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    out.height = g.h;
    out.nx = nx; out.ny = ny; out.nz = nz;
    out.s = s;
    out.lateral = lat;
    out.onRoad = dAbs <= ROAD_HALF_WIDTH;
    if (out.onRoad) {
      out.surface = fSurface;
    } else {
      const u = dAbs - ROAD_HALF_WIDTH;
      out.surface = u < 2.3 ? 'loose_snow' : 'deep_snow';
      // Nothing solid beyond the bridge rails: falling into the ravine counts as deep snow/off-road.
      if (this.features && u > 0.4 && this.ravineAt(s) > 0.5) out.surface = 'deep_snow';
    }
    return idx;
  }

  /** World position for road-space coordinates. */
  worldPoint(s: number, d: number, out = this.tempPos): THREE.Vector3 {
    const f = this.path.frameAt(clamp(s, 0, this.path.length - 0.001), this.frameTmp2);
    return out.set(f.x + f.rx * d, this.heightAtSD(s, d), f.z + f.rz * d);
  }

  // ------------------------------------------------------------------ props with colliders

  private addCollider(desc: RAPIER.ColliderDesc): RAPIER.Collider {
    const col = this.rapierWorld.createCollider(desc);
    return col;
  }

  private chunkIndexForS(s: number): number {
    const last = Math.max(0, Math.floor((this.path.length - 1) / CHUNK_LENGTH));
    return clamp(Math.floor(s / CHUNK_LENGTH), 0, last);
  }

  private addGantry(s: number, opts: Parameters<typeof buildGantry>[1]): void {
    const f = this.path.frameAt(s, createRoadFrame());
    const g = buildGantry(this.mats, opts);
    g.position.set(f.x, f.y + 0.025, f.z);
    g.rotation.y = f.heading;
    const chunkIdx = this.chunkIndexForS(s);
    g.userData.chunk = chunkIdx;
    this.root.add(g);
    // Tower colliders
    const hw = (opts.width ?? 12.6) / 2;
    for (const sx of [-1, 1]) {
      const lx = sx * hw;
      const wx = f.x + f.rx * lx;
      const wz = f.z + f.rz * lx;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.heading);
      const desc = RAPIER.ColliderDesc.cuboid(0.36, 3.0, 0.36)
        .setTranslation(wx, f.y + 3.0, wz)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setFriction(0.3).setRestitution(0.15);
      const col = this.addCollider(desc);
      this.chunks.get(chunkIdx)?.colliders.push(col);
    }
  }

  private addSign(s: number, side: -1 | 1, kind: Parameters<typeof buildRoadSign>[0], text: string, sub: string, height: number, size: number): void {
    const d = side * (ROAD_HALF_WIDTH + 2.35);
    const f = this.path.frameAt(s, createRoadFrame());
    const g = buildRoadSign(kind, text, sub, height, size);
    g.position.set(f.x + f.rx * d, this.heightAtSD(s, d) - 0.05, f.z + f.rz * d);
    g.rotation.y = f.heading;
    this.root.add(g);
  }

  private addCabin(s: number, d: number, yawOffset = 0, scale = 1): void {
    const f = this.path.frameAt(s, createRoadFrame());
    const g = buildCabin(this.mats);
    g.scale.setScalar(scale);
    const side = Math.sign(d);
    // Local +Z faces the road.
    const yaw = Math.atan2(-side * f.rx, -side * f.rz) + yawOffset;
    g.position.set(f.x + f.rx * d, this.heightAtSD(s, d) - 0.25, f.z + f.rz * d);
    g.rotation.y = yaw;
    const chunkIdx = this.chunkIndexForS(s);
    g.userData.chunk = chunkIdx;
    this.root.add(g);
    // Collider (stone base + walls)
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const desc = RAPIER.ColliderDesc.cuboid(2.55 * scale, 2.3 * scale, 3.4 * scale)
      .setTranslation(g.position.x, g.position.y + 2.1 * scale, g.position.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setFriction(0.4).setRestitution(0.1);
    const col = this.addCollider(desc);
    this.chunks.get(chunkIdx)?.colliders.push(col);
  }

  // ------------------------------------------------------------------ chunk construction

  private ensureChunks(fromIndex: number, maxChunks: number, upToS: number): void {
    let built = 0;
    let idx = fromIndex;
    while (built < maxChunks) {
      const s0 = idx * CHUNK_LENGTH;
      if (s0 >= upToS - 2) break;
      if (!this.chunks.has(idx)) this.buildChunk(idx);
      built++;
      idx++;
      if (idx > 400) break;
    }
    this.nextChunkToBuild = Math.max(this.nextChunkToBuild, idx);
  }

  private buildChunk(index: number): void {
    const s0 = index * CHUNK_LENGTH;
    const s1 = Math.min(s0 + CHUNK_LENGTH, this.path.length - 0.01);
    if (s1 - s0 < 4) return;
    const group = new THREE.Group();
    group.name = `chunk-${index}`;
    this.root.add(group);
    const colliders: RAPIER.Collider[] = [];
    const chunk: Chunk = {
      index, s0, s1, group, nearTrees: null, farTrees: null, centerX: 0, centerZ: 0, colliders, boundsRadius: 90,
    };
    this.chunks.set(index, chunk);
    // Midpoint for LOD
    const fm = this.path.frameAt((s0 + s1) / 2, createRoadFrame());
    chunk.centerX = fm.x;
    chunk.centerZ = fm.z;
    chunk.boundsRadius = (s1 - s0) / 2 + 30;

    buildRoadMesh(this.path, this.mats, index, s0, s1, group);
    buildTerrainMesh(this.path, this.seed, (s, d) => this.heightAtSDWithNormal(s, d), this.mats, index, s0, s1, group);
    this.buildRails(index, s0, s1, group, colliders);
    this.buildTrees(index, s0, s1, group);
    this.buildRocks(index, s0, s1, group, colliders);
    this.buildPoles(index, s0, s1, group);
  }

  private buildRails(index: number, s0: number, s1: number, group: THREE.Group, colliders: RAPIER.Collider[]): void {
    const postMatrices: THREE.Matrix4[] = [];
    const step = 2;
    for (const side of [-1, 1] as (-1 | 1)[]) {
      let s = Math.ceil(s0 / step) * step;
      while (s < s1 - 0.5) {
        // find contiguous active run
        if (!railActive(this.mode, this.path, side, s) || !railActive(this.mode, this.path, side, Math.min(s + step, s1))) {
          s += step;
          continue;
        }
        const runStart = s;
        while (s < s1 - 0.5 && railActive(this.mode, this.path, side, s) && railActive(this.mode, this.path, side, Math.min(s + step, s1))) s += step;
        const runEnd = Math.min(s, s1);
        if (runEnd - runStart < 4) continue;
        this.buildRailRun(side, runStart, runEnd, group, colliders, postMatrices);
      }
    }
    if (postMatrices.length) {
      const inst = new THREE.InstancedMesh(this.postGeo, this.postMat, postMatrices.length);
      postMatrices.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }
  }

  private buildRailRun(side: -1 | 1, start: number, end: number, group: THREE.Group, colliders: RAPIER.Collider[], postMatrices: THREE.Matrix4[]): void {
    const step = 2;
    const n = Math.max(2, Math.round((end - start) / step) + 1);
    const dRail = side * (ROAD_HALF_WIDTH + 0.86);
    const profile: [number, number][] = [
      [0.44, 0.0], [0.52, 0.035], [0.62, -0.01], [0.72, 0.035], [0.80, 0.0],
    ];
    const rowsP = profile.length;
    const pos = new Float32Array(n * rowsP * 3);
    const idx: number[] = [];
    // Snow strip on top of the rail
    const sPos = new Float32Array(n * 2 * 3);
    const sIdx: number[] = [];
    const frame = this.frameTmp2;
    for (let i = 0; i < n; i++) {
      const s = Math.min(end, start + i * step);
      this.path.frameAt(s, frame);
      const baseY = this.path.frameAt(s, this.frameTmp).y;
      for (let k = 0; k < rowsP; k++) {
        const [yOff, push] = profile[k];
        const d = dRail + push * side;
        const o = (i * rowsP + k) * 3;
        pos[o] = frame.x + frame.rx * d;
        pos[o + 1] = baseY + yOff;
        pos[o + 2] = frame.z + frame.rz * d;
      }
      for (let k = 0; k < 2; k++) {
        const dd = dRail + (k === 0 ? -0.11 : 0.11);
        const o = (i * 2 + k) * 3;
        sPos[o] = frame.x + frame.rx * dd;
        sPos[o + 1] = baseY + 0.86;
        sPos[o + 2] = frame.z + frame.rz * dd;
      }
      if (i > 0) {
        for (let k = 0; k < rowsP - 1; k++) {
          const a = (i - 1) * rowsP + k;
          const b = i * rowsP + k;
          idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
        const a = (i - 1) * 2;
        const b = i * 2;
        sIdx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.steelMat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    sg.setIndex(sIdx);
    sg.computeVertexNormals();
    const snowMesh = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ color: 0xe8f1fa, roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.5 }));
    group.add(snowMesh);

    // Posts every 4 m
    for (let s = start; s <= end + 0.01; s += 4) {
      this.path.frameAt(Math.min(end, s), frame);
      const baseY = this.path.frameAt(Math.min(end, s), this.frameTmp).y;
      const d = side * (ROAD_HALF_WIDTH + 1.0);
      const wx = frame.x + frame.rx * d;
      const wz = frame.z + frame.rz * d;
      this.tempPos.set(wx, baseY + 0.36, wz);
      this.tempQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), frame.heading);
      this.tempScale.set(1, 1, 1);
      postMatrices.push(new THREE.Matrix4().compose(this.tempPos, this.tempQuat, this.tempScale));
    }

    // Continuous barrier colliders in 4 m segments
    const dCol = side * (ROAD_HALF_WIDTH + 0.86);
    for (let s = start; s < end - 0.1; s += 4) {
      const sMid = Math.min(end, s + 2);
      this.path.frameAt(sMid, frame);
      const cx = frame.x + frame.rx * dCol;
      const cz = frame.z + frame.rz * dCol;
      const q = this.tempQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), frame.heading);
      const len = Math.min(4, end - s) / 2 + 0.08;
      const desc = RAPIER.ColliderDesc.cuboid(0.16, 0.48, len)
        .setTranslation(cx, frame.y + 0.66, cz)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setFriction(0.25).setRestitution(0.12);
      colliders.push(this.addCollider(desc));
    }
  }

  private isCleared(s: number, d: number, extra = 0): boolean {
    for (const c of this.clearings) {
      const ds = Math.abs(s - c.s);
      const dd = Math.abs(d - c.d);
      if (ds * ds + dd * dd < (c.r + extra) * (c.r + extra)) return true;
    }
    return false;
  }

  private buildTrees(index: number, s0: number, s1: number, group: THREE.Group): void {
    const rng = new Rng(this.seed + index * 7919 + 101);
    const nearMats: THREE.Matrix4[] = [];
    const farMats: THREE.Matrix4[] = [];
    const treeTints: [number, number, number][] = [];
    const target = 118;
    const frame = this.frameTmp2;
    const ravine = (s: number) => (this.features ? (s > this.features.bridgeStart - 22 && s < this.features.bridgeEnd + 22) : false);
    let attempts = 0;
    while (nearMats.length < target && attempts < target * 4) {
      attempts++;
      const s = rng.range(s0 + 1, s1 - 1);
      const side = rng.chance(0.5) ? 1 : -1;
      const mag = 9.5 + Math.pow(rng.next(), 1.35) * 72;
      const d = side * mag;
      if (!this.railSafe(s, d)) continue;
      if (this.isCleared(s, d, 1.5)) continue;
      if (ravine(s) && mag < 30) continue;
      // forest density noise makes clearings and thick stands
      const density = valueNoise2(s * 0.024 + 3.1, d * 0.03 + 5.2, this.seed + 222);
      if (rng.next() > 0.2 + 0.8 * density) continue;
      const hs1 = this.heightAtSD(s, d + 1.2);
      const hs0 = this.heightAtSD(s, d - 1.2);
      const ht1 = this.heightAtSD(s + 1.2, d);
      const ht0 = this.heightAtSD(s - 1.2, d);
      const slope = Math.hypot((hs1 - hs0) / 2.4, (ht1 - ht0) / 2.4);
      if (slope > 0.72) continue;
      // avoid spawning on the paved road or right on the snowbank crest
      if (Math.abs(d) < 8.2) continue;
      this.path.frameAt(s, frame);
      const y = this.heightAtSD(s, d) - 0.2;
      const scale = rng.range(0.62, 1.32) * (mag < 16 ? 0.86 : 1);
      this.tempPos.set(frame.x + frame.rx * d, y, frame.z + frame.rz * d);
      this.tempQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(0, Math.PI * 2));
      this.tempScale.set(scale * rng.range(0.86, 1.1), scale, scale * rng.range(0.86, 1.1));
      const m = new THREE.Matrix4().compose(this.tempPos, this.tempQuat, this.tempScale);
      nearMats.push(m);
      farMats.push(m.clone());
      // Subtle per-tree tint/height variation so the forest does not look cloned.
      treeTints.push([0.82 + rng.next() * 0.3, 0.86 + rng.next() * 0.24, 0.86 + rng.next() * 0.24]);
    }
    if (nearMats.length === 0) return;
    const near = new THREE.InstancedMesh(this.treeNearGeo, this.treeMat, nearMats.length);
    nearMats.forEach((m, i) => near.setMatrixAt(i, m));
    treeTints.forEach((c, i) => near.setColorAt(i, this.tintColor.setRGB(c[0], c[1], c[2])));
    if (near.instanceColor) near.instanceColor.needsUpdate = true;
    near.instanceMatrix.needsUpdate = true;
    near.castShadow = true;
    near.receiveShadow = true;
    near.computeBoundingSphere();
    near.name = `trees-near-${index}`;
    const far = new THREE.InstancedMesh(this.treeFarGeo, this.farTreeMat, farMats.length);
    farMats.forEach((m, i) => far.setMatrixAt(i, m));
    far.instanceMatrix.needsUpdate = true;
    far.castShadow = false;
    far.receiveShadow = false;
    far.computeBoundingSphere();
    far.name = `trees-far-${index}`;
    group.add(near, far);
    const chunk = this.chunks.get(index);
    if (chunk) { chunk.nearTrees = near; chunk.farTrees = far; }
  }

  /** Trees should not grow inside the narrow strip directly behind the guardrail. */
  private railSafe(s: number, d: number): boolean {
    const side: -1 | 1 = d >= 0 ? 1 : -1;
    if (Math.abs(d) > 13) return true;
    return !railActive(this.mode, this.path, side, s) ? Math.abs(d) > 8.2 : Math.abs(d) > 10.5;
  }

  private buildRocks(index: number, s0: number, s1: number, group: THREE.Group, colliders: RAPIER.Collider[]): void {
    const rng = new Rng(this.seed + index * 3571 + 202);
    const mats: THREE.Matrix4[] = [];
    const frame = this.frameTmp2;
    const count = rng.int(9, 15);
    let attempts = 0;
    while (mats.length < count && attempts < count * 6) {
      attempts++;
      const s = rng.range(s0 + 2, s1 - 2);
      const side = rng.chance(0.5) ? 1 : -1;
      const mag = 7.0 + Math.pow(rng.next(), 1.2) * 40;
      const d = side * mag;
      if (this.isCleared(s, d, 2)) continue;
      if (this.features && s > this.features.bridgeStart - 10 && s < this.features.bridgeEnd + 10 && mag < 26) continue;
      const scale = rng.range(0.45, 1.9);
      this.path.frameAt(s, frame);
      const baseY = this.heightAtSD(s, d);
      const sx = scale * rng.range(0.75, 1.35);
      const sy = scale * rng.range(0.55, 0.95);
      const sz = scale * rng.range(0.75, 1.3);
      this.tempPos.set(frame.x + frame.rx * d, baseY - 0.12 * scale, frame.z + frame.rz * d);
      this.tempQuat.setFromEuler(new THREE.Euler(rng.range(-0.2, 0.2), rng.range(0, 6.28), rng.range(-0.2, 0.2)));
      this.tempScale.set(sx, sy, sz);
      mats.push(new THREE.Matrix4().compose(this.tempPos, this.tempQuat, this.tempScale));
      if (scale > 0.95 && mag < 11) {
        const desc = RAPIER.ColliderDesc.ball(scale * 0.72)
          .setTranslation(this.tempPos.x, this.tempPos.y + scale * 0.35, this.tempPos.z)
          .setFriction(0.7).setRestitution(0.08);
        colliders.push(this.addCollider(desc));
      }
    }
    if (!mats.length) return;
    const inst = new THREE.InstancedMesh(this.rockGeo, this.rockMat, mats.length);
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    group.add(inst);
  }

  private buildPoles(index: number, s0: number, s1: number, group: THREE.Group): void {
    const mats: THREE.Matrix4[] = [];
    const frame = this.frameTmp2;
    let k = 0;
    for (let s = Math.ceil(s0 / 12) * 12; s < s1; s += 12, k++) {
      const side: -1 | 1 = (Math.round(s / 12) + index) % 2 === 0 ? 1 : -1;
      // Keep poles clear of bridge trusses
      if (this.features && s > this.features.bridgeStart - 4 && s < this.features.bridgeEnd + 4) continue;
      const d = side * (ROAD_HALF_WIDTH + 0.55);
      this.path.frameAt(s, frame);
      this.tempPos.set(frame.x + frame.rx * d, this.heightAtSD(s, d) - 0.06, frame.z + frame.rz * d);
      this.tempQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), frame.heading + (side > 0 ? 0.15 : -0.15));
      this.tempScale.set(1, 1, 1);
      mats.push(new THREE.Matrix4().compose(this.tempPos, this.tempQuat, this.tempScale));
    }
    if (!mats.length) return;
    const inst = new THREE.InstancedMesh(this.poleGeo, this.poleMat, mats.length);
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = true;
    inst.computeBoundingSphere();
    group.add(inst);
  }

  // ------------------------------------------------------------------ lifecycle per frame

  update(cameraPos: THREE.Vector3, carS: number, viewDistance = 1): void {
    if (this.disposed) return;
    this.mountains.position.set(cameraPos.x, 0, cameraPos.z);

    if (this.mode === 'endless') {
      // Extend the road ahead and stream chunks.
      if (this.path.length - carS < 700) this.path.extendEndless(520);
      const maxChunk = Math.ceil(this.path.length / CHUNK_LENGTH) - 1;
      let builtThisFrame = 0;
      while (this.nextChunkToBuild <= maxChunk && builtThisFrame < 1) {
        const s0 = this.nextChunkToBuild * CHUNK_LENGTH;
        if (s0 >= this.path.length - 4) break;
        if (!this.chunks.has(this.nextChunkToBuild)) {
          this.buildChunk(this.nextChunkToBuild);
          builtThisFrame++;
        }
        this.nextChunkToBuild++;
      }
      // Unload chunks far behind.
      for (const [idx, chunk] of [...this.chunks.entries()]) {
        if (chunk.s1 < carS - 300) {
          this.removeChunk(idx, chunk);
        }
      }
    }

    const nearDist = 82 * viewDistance;
    const farDist = 370 * viewDistance;
    for (const chunk of this.chunks.values()) {
      // Distance from camera to the chunk's road segment (approx. via endpoints)
      const f0 = this.path.frameAt(chunk.s0, this.frameTmp);
      const x0 = f0.x, z0 = f0.z;
      const f1s = Math.min(chunk.s1, this.path.length - 0.01);
      const f1 = this.path.frameAt(f1s, this.frameTmp2);
      const x1 = f1.x, z1 = f1.z;
      const dx = x1 - x0, dz = z1 - z0;
      const l2 = dx * dx + dz * dz || 1;
      let t = ((cameraPos.x - x0) * dx + (cameraPos.z - z0) * dz) / l2;
      t = clamp(t, 0, 1);
      const px = x0 + dx * t, pz = z0 + dz * t;
      const dist = Math.hypot(cameraPos.x - px, cameraPos.z - pz);
      if (chunk.nearTrees) chunk.nearTrees.visible = dist < nearDist;
      if (chunk.farTrees) chunk.farTrees.visible = dist >= nearDist * 0.94 && dist < farDist;
    }
  }

  private removeChunk(idx: number, chunk: Chunk): void {
    for (const c of chunk.colliders) {
      this.rapierWorld.removeCollider(c, false);
    }
    chunk.colliders.length = 0;
    this.root.remove(chunk.group);
    const shared: THREE.BufferGeometry[] = [this.treeNearGeo, this.treeFarGeo, this.rockGeo, this.poleGeo, this.postGeo];
    chunk.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry && !shared.includes(mesh.geometry)) mesh.geometry.dispose();
    });
    this.chunks.delete(idx);
  }

  /** Number of loaded chunks (used by diagnostics / tests). */
  get chunkCount(): number {
    return this.chunks.size;
  }

  get stats(): { chunks: number; pathLength: number; colliders: number } {
    let colliders = 0;
    for (const c of this.chunks.values()) colliders += c.colliders.length;
    return { chunks: this.chunks.size, pathLength: this.path.length, colliders };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const [idx, chunk] of [...this.chunks.entries()]) this.removeChunk(idx, chunk);
    this.scene.remove(this.root);
    this.scene.remove(this.mountains);
    this.mountains.geometry.dispose();
    (this.mountains.material as THREE.Material).dispose();
    this.treeNearGeo.dispose(); this.treeFarGeo.dispose(); this.rockGeo.dispose(); this.poleGeo.dispose(); this.postGeo.dispose();
    this.treeMat.dispose(); this.farTreeMat.dispose(); this.rockMat.dispose(); this.poleMat.dispose(); this.steelMat.dispose(); this.postMat.dispose();
  }
}

/** Build a fresh Kaldvik Pass path (used by sprint and free drive). */
export const buildKaldvikPath = (): RoadPath => RoadPath.fromSegments(KALDVIK_SEGMENTS, 1, KALDVIK_FEATURES);

/** Build a fresh Endless Rally path with a fixed, seed-derived initial section. */
export const buildEndlessPath = (seed: number): RoadPath => new RoadPath(seed);

export { PHYSICS };
