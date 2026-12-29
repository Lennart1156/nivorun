import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PHYSICS } from '../config/physics';
import { clamp, fbm2, lerp, smoothstep, valueNoise2 } from '../core/math';
import type { GroundProvider, GroundSample } from '../physics/Ground';
import {
  KALDVIK_FEATURES, KALDVIK_SEGMENTS, ROAD_HALF_WIDTH, RoadPath, createRoadFrame, type RoadFrame, type RoadProjection,
} from './RoadPath';
import type { WorldMaterials } from './Textures';
import {
  buildBridge, buildBushGeometry, buildCabin, buildGantry, buildMountainsGeometry, buildPineGeometry, buildRoadSign, buildRockGeometry,
  buildSnowPoleGeometry,
} from './Props';
import { buildRoadMesh, buildTerrainMesh, railActive } from './RoadChunks';
import {
  PINE_VARIANTS, generateBushPlacements, generateRockPlacements, generateTreePlacements, type PineVariantId,
} from './Vegetation';

export const CHUNK_LENGTH = 160;
/** Endless Rally: path generated at start (m). */
export const ENDLESS_INITIAL_PATH = 1600;
/** Endless Rally: metres of road added per extension call. */
export const ENDLESS_EXTEND_STEP = 520;
/** Endless Rally: the generated path always stays this far ahead of the car (m). */
export const ENDLESS_PATH_LOOKAHEAD = 1500;
/** Chunks are always loaded at least this far ahead of the car (m). */
export const CHUNK_BUILD_AHEAD = 700;
/** Chunks are unloaded only when they end this far behind the car (m). */
export const CHUNK_UNLOAD_BEHIND = 420;
/** Extra chunks beyond CHUNK_BUILD_AHEAD are built within this per-frame time budget (ms). */
const CHUNK_BUILD_BUDGET_MS = 4;
const perfNow = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
export const KALDVIK_START_S = 48;
export const KALDVIK_FINISH_S = 1748;
export const KALDVIK_SPLITS = [280, 520, 760, 1000, 1240, 1500];

export type WorldMode = 'kaldvik' | 'endless';

interface Chunk {
  index: number;
  s0: number;
  s1: number;
  group: THREE.Group;
  nearTrees: THREE.InstancedMesh[];
  farTrees: THREE.InstancedMesh[];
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

  // Instanced geometry sources (one pine archetype per variant, far LOD included)
  private readonly treeNearGeos: THREE.BufferGeometry[];
  private readonly treeFarGeos: THREE.BufferGeometry[];
  private readonly bushGeo: THREE.BufferGeometry;
  private readonly rockGeo: THREE.BufferGeometry;
  private readonly poleGeo: THREE.BufferGeometry;
  private readonly treeMat: THREE.MeshStandardMaterial;
  private readonly farTreeMat: THREE.MeshStandardMaterial;
  private readonly bushMat: THREE.MeshStandardMaterial;
  private readonly rockMat: THREE.MeshStandardMaterial;
  private readonly poleMat: THREE.MeshStandardMaterial;
  private readonly steelMat: THREE.MeshStandardMaterial;
  private readonly postMat: THREE.MeshStandardMaterial;
  private readonly postGeo: THREE.BoxGeometry;

  private readonly features: typeof KALDVIK_FEATURES | null;
  private readonly clearings: Clearing[] = [];
  /** Cursor diagnostics: first chunk of the loaded range that still has to be built. */
  private nextChunkToBuild = 0;
  private readonly projection: RoadProjection = { index: 0, s: 0, lateral: 0, distance: 0 };
  private readonly railSnowMat: THREE.MeshStandardMaterial;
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
    this.treeNearGeos = PINE_VARIANTS.map((v) => buildPineGeometry('near', v));
    this.treeFarGeos = PINE_VARIANTS.map((v) => buildPineGeometry('far', v));
    this.bushGeo = buildBushGeometry();
    this.rockGeo = buildRockGeometry(7);
    this.poleGeo = buildSnowPoleGeometry();
    this.treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, envMapIntensity: 0.32, side: THREE.DoubleSide });
    this.farTreeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMapIntensity: 0.22, side: THREE.DoubleSide });
    this.bushMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMapIntensity: 0.3, side: THREE.DoubleSide });
    this.rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true, envMapIntensity: 0.35 });
    this.poleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1, envMapIntensity: 0.5 });
    this.steelMat = new THREE.MeshStandardMaterial({ color: 0x9aa5ae, roughness: 0.34, metalness: 0.88, side: THREE.DoubleSide, envMapIntensity: 1.0 });
    this.postMat = new THREE.MeshStandardMaterial({ color: 0x6f7a84, roughness: 0.5, metalness: 0.75, envMapIntensity: 0.7 });
    this.postGeo = new THREE.BoxGeometry(0.11, 0.92, 0.16);
    this.railSnowMat = new THREE.MeshStandardMaterial({ color: 0xe8f1fa, roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.5 });

    // Distant mountains (camera-following backdrop)
    const mGeo = buildMountainsGeometry(5);
    const mMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0, flatShading: true, envMapIntensity: 0.55, emissive: 0x0a1628, emissiveIntensity: 0.28 });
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
      this.path.extendEndless(ENDLESS_INITIAL_PATH);
      this.syncEndless(8);
    } else {
      this.buildStaticChunks();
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

  /**
   * GroundProvider implementation used by the vehicle physics.
   *
   * `hint` is the tracked road station (metres) from the previous query. The point is projected
   * with RoadPath.project(), which searches around that station first and stays on the same road
   * section; the returned value is the new station hint. Height, normal and lateral offset always
   * come from the same exact station, so neighbouring wheels, frames and chunks agree. Results are
   * always finite: a non-finite height can never reach the suspension forces.
   */
  query(x: number, z: number, out: GroundSample, hint: number): number {
    const path = this.path;
    const pr = path.project(x, z, hint, this.projection);
    const s = clamp(pr.s, 0, path.length);
    const sH = Math.min(s, path.length - 0.001);
    const lat = Number.isFinite(pr.lateral) ? pr.lateral : 0;
    const f = path.frameAt(sH, this.frameTmp);
    const frx = f.rx, frz = f.rz, ftx = f.tx, ftz = f.tz, fSurface = f.surface, fy = f.y;
    const g = this.heightAtSDWithNormal(sH, lat);
    let h = g.h;
    let dhds = g.dhds;
    let dhdd = g.dhdd;
    if (!Number.isFinite(h) || !Number.isFinite(dhds) || !Number.isFinite(dhdd)) {
      h = Number.isFinite(fy) ? fy : 0;
      dhds = 0;
      dhdd = 0;
    }
    let nx = -dhds * ftx - dhdd * frx;
    let ny = 1;
    let nz = -dhds * ftz - dhdd * frz;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const dAbs = Math.abs(lat);
    out.height = h;
    out.nx = nx; out.ny = ny; out.nz = nz;
    out.s = sH;
    out.lateral = lat;
    out.pathIndex = pr.index;
    out.onRoad = dAbs <= ROAD_HALF_WIDTH;
    if (out.onRoad) {
      out.surface = fSurface;
    } else {
      const u = dAbs - ROAD_HALF_WIDTH;
      out.surface = u < 2.3 ? 'loose_snow' : 'deep_snow';
      // Nothing solid beyond the bridge rails: falling into the ravine counts as deep snow/off-road.
      if (this.features && u > 0.4 && this.ravineAt(sH) > 0.5) out.surface = 'deep_snow';
    }
    return s;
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

  /** Build every chunk of a fixed stage (Kaldvik Pass), including the shortened final chunk. */
  private buildStaticChunks(): void {
    const last = Math.max(0, Math.ceil(this.path.length / CHUNK_LENGTH) - 1);
    for (let idx = 0; idx <= last; idx++) {
      const s0 = idx * CHUNK_LENGTH;
      const s1 = Math.min(s0 + CHUNK_LENGTH, this.path.length - 0.01);
      if (s1 - s0 < 4) continue;
      this.buildChunk(idx, s0, s1);
    }
    this.nextChunkToBuild = last + 1;
  }

  /**
   * Endless streaming (NIVORUN 3.2). There is no maximum chunk index.
   *  1. The path is extended until it is at least ENDLESS_PATH_LOOKAHEAD metres ahead of the car.
   *  2. Only COMPLETE CHUNK_LENGTH chunks are built, so a chunk is never cut at the current path end
   *     and no gap can open when the path grows later. All chunks covering
   *     [car - CHUNK_UNLOAD_BEHIND, car + CHUNK_BUILD_AHEAD] are built in the same update (also
   *     after a frame-rate drop or a jump); further chunks up to the generated path end are filled
   *     within a small per-frame time budget.
   *  3. Chunks are 