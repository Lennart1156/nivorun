import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PHYSICS } from '../config/physics';
import { clamp, fbm2, lerp, smoothstep, valueNoise2 } from '../core/math';
import type { GroundProvider, GroundSample } from '../physics/Ground';
import {
  KALDVIK_FEATURES, KALDVIK_SEGMENTS, ROAD_HALF_WIDTH, RoadPath, createRoadFrame, type RoadFrame, type RoadProjection,
} from './RoadPath';
import { clampSurfaceGlare, GLARE_LIMIT, SNOW_SCATTER, type WorldMaterials } from './Textures';
import { buildContactShadeGeometry, createContactShadeMaterial, type ShadeSpot } from './ContactShade';
import {
  buildBridge, buildBushGeometry, buildCabin, buildGantry, buildMountainsGeometry, buildPineGeometry, buildRoadSign, buildRockGeometry,
  buildSnowPoleGeometry,
} from './Props';
import { buildRoadMesh, buildTerrainMesh, railActive } from './RoadChunks';
import {
  PINE_VARIANTS, generateBushPlacements, generateRockPlacements, generateTreePlacements, type PineVariantId,
} from './Vegetation';
import { ROAD_CORRIDOR } from '../config/environment';
import { regionFor, stageSplitsFor, inTunnel, type RegionDef, type RegionId } from '../config/regions';
import { RegionAssets } from './RegionProps';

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

export type WorldMode = 'kaldvik' | 'endless' | 'stage';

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
  /** NIVORUN 7.0: region definition and world-specific road half width. */
  readonly region: RegionDef;
  readonly halfWidth: number;
  private readonly legacy: boolean;
  private readonly assets: RegionAssets | null = null;
  private water: THREE.Mesh | null = null;
  private readonly waterY: number;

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
  private readonly markerGeo: THREE.BoxGeometry;
  private readonly lampPoleGeo: THREE.CylinderGeometry;
  private readonly lampHeadGeo: THREE.BoxGeometry;
  private readonly markerMat: THREE.MeshStandardMaterial;
  private readonly lampPoleMat: THREE.MeshStandardMaterial;
  private readonly lampHeadMat: THREE.MeshStandardMaterial;
  private readonly treeMat: THREE.MeshStandardMaterial;
  private readonly farTreeMat: THREE.MeshStandardMaterial;
  private readonly bushMat: THREE.MeshStandardMaterial;
  private readonly rockMat: THREE.MeshStandardMaterial;
  private readonly poleMat: THREE.MeshStandardMaterial;
  private readonly steelMat: THREE.MeshStandardMaterial;
  private readonly postMat: THREE.MeshStandardMaterial;
  private readonly postGeo: THREE.BoxGeometry;
  private readonly shadeMat: THREE.MeshBasicMaterial;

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

  constructor(scene: THREE.Scene, path: RoadPath, mats: WorldMaterials, rapierWorld: RAPIER.World, mode: WorldMode, seed = 20261228, regionId: RegionId = 'kaldvik') {
    this.scene = scene;
    this.path = path;
    this.mats = mats;
    this.rapierWorld = rapierWorld;
    this.mode = mode;
    this.seed = seed;
    this.region = regionFor(regionId);
    this.legacy = this.region.id === 'kaldvik';
    this.halfWidth = this.legacy ? ROAD_HALF_WIDTH : this.region.halfWidth;
    this.features = mode === 'kaldvik' ? path.feature ?? KALDVIK_FEATURES : path.feature;

    this.root.name = 'road-world';
    scene.add(this.root);

    // Shared instanced geometry and materials
    this.treeNearGeos = PINE_VARIANTS.map((v) => buildPineGeometry('near', v));
    this.treeFarGeos = PINE_VARIANTS.map((v) => buildPineGeometry('far', v));
    this.bushGeo = buildBushGeometry();
    this.rockGeo = buildRockGeometry(7);
    this.poleGeo = buildSnowPoleGeometry();
    // 5.1 roadside furniture: reflective markers and lamp heads (positions always outside ROAD_HALF_WIDTH).
    this.markerGeo = new THREE.BoxGeometry(0.07, 0.8, 0.07);
    this.markerMat = new THREE.MeshStandardMaterial({ color: 0xeef5ff, emissive: 0xcfe2ff, emissiveIntensity: 0.65, roughness: 0.32, metalness: 0.2 });
    this.lampPoleGeo = new THREE.CylinderGeometry(0.05, 0.075, 5.0, 8);
    this.lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x2b323c, roughness: 0.5, metalness: 0.6 });
    this.lampHeadGeo = new THREE.BoxGeometry(0.36, 0.12, 0.52);
    this.lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xfff0cc, emissive: 0xffcf8a, emissiveIntensity: 1.9, roughness: 0.3, metalness: 0.1 });
    this.treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, envMapIntensity: 0.32, side: THREE.DoubleSide });
    this.farTreeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMapIntensity: 0.22, side: THREE.DoubleSide });
    this.bushMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMapIntensity: 0.3, side: THREE.DoubleSide });
    this.rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true, envMapIntensity: 0.35 });
    this.poleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1, envMapIntensity: 0.5 });
    this.steelMat = new THREE.MeshStandardMaterial({ color: 0x9aa5ae, roughness: 0.34, metalness: 0.88, side: THREE.DoubleSide, envMapIntensity: 1.0 });
    this.postMat = new THREE.MeshStandardMaterial({ color: 0x6f7a84, roughness: 0.5, metalness: 0.75, envMapIntensity: 0.7 });
    this.postGeo = new THREE.BoxGeometry(0.11, 0.92, 0.16);
    this.railSnowMat = new THREE.MeshStandardMaterial({ color: 0xe8f1fa, roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.5 });
    this.shadeMat = createContactShadeMaterial();
    // Close-range headlight pools on snow, rails and roadside props must not bloom into a white
    // glare (see clampSurfaceGlare): the rail, snow strip, bank snow and props stay bright but
    // below the bloom threshold. Snow-bearing materials also get the soft subsurface glow.
    const surfaceMats: [THREE.MeshStandardMaterial, number][] = [
      [this.treeMat, SNOW_SCATTER * 0.35], [this.farTreeMat, SNOW_SCATTER * 0.35], [this.bushMat, SNOW_SCATTER * 0.35],
      [this.rockMat, SNOW_SCATTER * 0.5], [this.poleMat, 0], [this.steelMat, 0], [this.postMat, 0], [this.railSnowMat, SNOW_SCATTER],
    ];
    for (const [m, scatter] of surfaceMats) clampSurfaceGlare(m, GLARE_LIMIT, scatter);

    // Distant mountains (camera-following backdrop): smooth vertex normals so the ranges read as
    // lit snowfields and rock faces, not as flat-shaded polygons.
    const mGeo = buildMountainsGeometry(5);
    const mMat = new THREE.MeshStandardMaterial({ vertexColors: !this.legacy, roughness: 0.96, metalness: 0, envMapIntensity: 0.55, emissive: 0x0a1628, emissiveIntensity: 0.2 });
    if (!this.legacy) {
      mMat.color.setHex(this.region.terrain.mountainColor);
      mMat.vertexColors = false;
      mMat.emissiveIntensity = 0.06;
      mMat.envMapIntensity = 0.3;
    }
    this.mountains = new THREE.Mesh(mGeo, mMat);
    this.mountains.name = 'mountains';
    this.mountains.scale.setScalar(this.legacy ? 1 : this.region.terrain.mountainScale);
    this.mountains.frustumCulled = false;
    this.mountains.matrixAutoUpdate = true;
    scene.add(this.mountains);

    // NIVORUN 7.0: region scenery assets, coastal sea plane and region-specific static props.
    if (!this.legacy) this.assets = new RegionAssets();
    let minY = Infinity;
    for (const sm of path.samples) if (sm.y < minY) minY = sm.y;
    this.waterY = Number.isFinite(minY) ? minY - 14 : -14;
    if (!this.legacy && this.region.coastal) {
      const wg = new THREE.PlaneGeometry(3200, 3200, 1, 1);
      const wm = new THREE.MeshStandardMaterial({ color: 0x17405a, roughness: 0.16, metalness: 0.4, envMapIntensity: 1.25 });
      this.water = new THREE.Mesh(wg, wm);
      this.water.name = 'sea';
      this.water.rotation.x = -Math.PI / 2;
      this.water.position.set(0, this.waterY, 0);
      scene.add(this.water);
    }

    if (this.features) {
      const f = this.path.frameAt(this.features.bridgeStart, createRoadFrame());
      this.riverY = f.y - 6.7;
      this.root.add(buildBridge(this.path, this.features.bridgeStart, this.features.bridgeEnd, this.riverY, this.mats));
    }

    // Clearings around cabins and special areas (must exist before trees are generated)
    if (mode === 'kaldvik' && this.legacy) {
      for (const c of KALDVIK_CABINS) this.clearings.push({ s: c.s, d: c.d, r: 8.5 });
      this.clearings.push({ s: KALDVIK_START_S, d: 0, r: 16 }, { s: KALDVIK_FINISH_S, d: 0, r: 16 });
    }
    if (mode === 'stage' && !this.legacy) {
      this.clearings.push({ s: this.region.startS, d: 0, r: 14 }, { s: Math.max(this.region.startS + 200, path.length - 46), d: 0, r: 14 });
    }

    // Initial chunks
    if (mode === 'endless') {
      this.path.extendEndless(ENDLESS_INITIAL_PATH);
      this.syncEndless(8);
    } else {
      this.buildStaticChunks();
    }
    if (mode === 'kaldvik' && this.legacy) this.addStaticProps();
    // Gantry banners and signs need a 2D canvas for their textures; headless tests skip them.
    if (mode === 'stage' && !this.legacy && typeof document !== 'undefined') this.addRegionProps();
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
    const hw = this.halfWidth;
    const dAbs = Math.abs(d);
    if (dAbs <= hw) {
      const t = d / hw;
      return f.y + 0.026 * (1 - t * t);
    }
    const u = dAbs - hw;
    // Ploughed snowbank on Kaldvik; a lower kerb / earth shoulder on the new regions.
    const bank = this.legacy
      ? 0.46 * smoothstep(0, 0.62, u) * (1 - smoothstep(0.95, 3.3, u))
      : this.region.bankHeight * smoothstep(0, 0.45, u) * (1 - smoothstep(0.75, 2.4, u));
    let h = f.y + bank + this.offRoadRelief(s, d) * (this.legacy ? 1 : this.region.reliefScale);
    if (!this.legacy) {
      const r = this.region;
      // Dockyard / city apron: mostly flat ground around the road.
      if (r.flatten > 0) {
        const flat = f.y - 0.04;
        h = lerp(h, flat, r.flatten * smoothstep(0.4, 2.2, u));
      }
      // Coastal cliff: the seaward (right) side falls away to the water.
      if (r.coastal && d > 0) h -= smoothstep(8, 75, d) * 70;
    }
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
    const hw = this.halfWidth;
    out.height = h;
    out.nx = nx; out.ny = ny; out.nz = nz;
    out.s = sH;
    out.lateral = lat;
    out.pathIndex = pr.index;

    out.onRoad = dAbs <= hw;
    if (out.onRoad) {
      out.surface = fSurface;
    } else {
      const u = dAbs - hw;
      if (this.legacy) {
        out.surface = u < 2.3 ? 'loose_snow' : 'deep_snow';
        // Nothing solid beyond the bridge rails: falling into the ravine counts as deep snow/off-road.
        if (this.features && u > 0.4 && this.ravineAt(sH) > 0.5) out.surface = 'deep_snow';
      } else {
        out.surface = u < 2.3 ? this.region.offroadSurface : this.region.farOffroadSurface;
      }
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

  /** NIVORUN 7.0: start / finish / split gantries and roadside signs for a region stage. */
  private addRegionProps(): void {
    const r = this.region;
    const finishS = Math.max(r.startS + 200, this.path.length - 46);
    const gantryWidth = Math.max(12.6, this.halfWidth * 2 + 3.4);
    const label = r.name.toUpperCase();
    const sub = (r.tagline.split('·')[0] ?? r.tagline).trim().toUpperCase().slice(0, 22);
    this.addGantry(r.startS, { title: label, sub, accent: r.accent, tertiary: 'START', width: gantryWidth });
    this.addGantry(finishS, { title: label, sub: 'STAGE FINISH', accent: r.accent, tertiary: 'FLYING FINISH', width: gantryWidth });
    stageSplitsFor(r, this.path.length).forEach((s, i) => {
      this.addGantry(s, {
        title: `SPLIT ${i + 1}`, sub: `${Math.round(s - r.startS)} M`, accent: i % 2 === 0 ? r.accent : '#7bb7ff',
        tertiary: 'INTERMEDIATE', height: 5.0, width: gantryWidth,
      });
    });
    const warn: Record<string, string> = {
      touge: 'HAIRPINS', autobahn: '70', port: 'DOCKS', forest: 'GRAVEL', coast: 'CROSSWIND', city: 'WET', kaldvik: 'ICE',
    };
    const speed: Record<string, string> = { touge: '50', autobahn: '100', port: '40', forest: '70', coast: '80', city: '50', kaldvik: '60' };
    const s0 = r.startS;
    this.addSign(s0 + 70, -1, 'speed', speed[r.id] ?? '80', '', 2.25, 0.95);
    this.addSign(s0 + 150, 1, 'caution', warn[r.id] ?? 'CAUTION', '', 2.4, 1.1);
    this.addSign(s0 + 300, -1, 'stage', label, r.country.toUpperCase(), 2.75, 1.5);
    if (this.features) this.addSign(Math.max(s0 + 40, this.features.bridgeStart - 30), 1, 'bridge', 'BRIDGE', label, 2.6, 1.45);
    const len = this.path.length;
    for (const s of [s0 + 470, s0 + 840]) {
      if (s < len - 90) {
        this.addSign(s, 1, 'chevron_right', '', '', 1.8, 1.05);
        this.addSign(s + 22, 1, 'chevron_right', '', '', 1.8, 1.05);
      }
    }
  }

  private addSign(s: number, side: -1 | 1, kind: Parameters<typeof buildRoadSign>[0], text: string, sub: string, height: number, size: number): void {
    const d = side * (this.halfWidth + 2.35);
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
   *  3. Chunks are unloaded only when they end CHUNK_UNLOAD_BEHIND metres behind the car.
   */
  private syncEndless(carStation: number): void {
    const path = this.path;
    let extensions = 0;
    while (path.length - carStation < ENDLESS_PATH_LOOKAHEAD && extensions++ < 1000) path.extendEndless(ENDLESS_EXTEND_STEP);
    const maxFull = Math.floor((path.length + 1e-6) / CHUNK_LENGTH) - 1;
    const firstNeeded = Math.max(0, Math.floor((carStation - CHUNK_UNLOAD_BEHIND) / CHUNK_LENGTH));
    if (maxFull >= firstNeeded) {
      const guaranteed = Math.min(maxFull, Math.floor((carStation + CHUNK_BUILD_AHEAD) / CHUNK_LENGTH));
      const buildUntil = Math.min(maxFull, Math.floor((carStation + ENDLESS_PATH_LOOKAHEAD) / CHUNK_LENGTH));
      const t0 = perfNow();
      for (let idx = firstNeeded; idx <= buildUntil; idx++) {
        if (this.chunks.has(idx)) continue;
        this.buildChunk(idx, idx * CHUNK_LENGTH, (idx + 1) * CHUNK_LENGTH);
        // Everything up to `guaranteed` is built unconditionally; beyond that, respect the budget.
        if (idx >= guaranteed && perfNow() - t0 > CHUNK_BUILD_BUDGET_MS) break;
      }
    }
    for (const [idx, chunk] of [...this.chunks.entries()]) {
      // Unload chunks behind the car, and (after a big backward jump) chunks far ahead of it, so
      // the loaded range always stays one contiguous block around the car.
      if (chunk.s1 < carStation - CHUNK_UNLOAD_BEHIND || chunk.s0 > carStation + ENDLESS_PATH_LOOKAHEAD + CHUNK_LENGTH) {
        this.removeChunk(idx, chunk);
      }
    }
    // Cursor diagnostics: first chunk of the guaranteed range that is not built yet.
    let cursor = firstNeeded;
    const cursorEnd = Math.max(firstNeeded, Math.min(maxFull, Math.floor((carStation + CHUNK_BUILD_AHEAD) / CHUNK_LENGTH)));
    while (cursor <= cursorEnd && this.chunks.has(cursor)) cursor++;
    this.nextChunkToBuild = cursor;
  }

  private buildChunk(index: number, s0: number, s1: number): void {
    if (s1 - s0 < 4 || this.chunks.has(index)) return;
    const group = new THREE.Group();
    group.name = `chunk-${index}`;
    this.root.add(group);
    const colliders: RAPIER.Collider[] = [];
    const chunk: Chunk = {
      index, s0, s1, group, nearTrees: [], farTrees: [], centerX: 0, centerZ: 0, colliders, boundsRadius: 90,
    };
    this.chunks.set(index, chunk);
    // Midpoint for LOD
    const fm = this.path.frameAt((s0 + s1) / 2, createRoadFrame());
    chunk.centerX = fm.x;
    chunk.centerZ = fm.z;
    chunk.boundsRadius = (s1 - s0) / 2 + 30;

    buildRoadMesh(this.path, this.mats, index, s0, s1, group, this.halfWidth);
    buildTerrainMesh(this.path, this.seed, (s, d) => this.heightAtSDWithNormal(s, d), this.mats, index, s0, s1, group, this.halfWidth, this.region.terrain);
    this.buildRails(index, s0, s1, group, colliders);
    this.buildTrees(index, s0, s1, group);
    this.buildBushes(index, s0, s1, group);
    this.buildRocks(index, s0, s1, group, colliders);
    this.buildPoles(index, s0, s1, group);
    this.buildMarkersAndLamps(index, s0, s1, group);
    if (!this.legacy && this.assets) {
      this.assets.buildStructures(this.region, this.path, this.halfWidth, index, s0, s1, (s, d) => this.heightAtSD(s, d), group);
      for (const t of this.region.tunnels) this.assets.buildTunnel(this.path, this.halfWidth, t.start, t.end, s0, s1, group);
    }
  }

  /** 5.1: instanced reflective road markers and roadside lamp posts, kept clear of the drivable lane. */
  private buildMarkersAndLamps(index: number, s0: number, s1: number, group: THREE.Group): void {
    const frame = this.frameTmp2;
    const up = new THREE.Vector3(0, 1, 0);
    const markers: THREE.Matrix4[] = [];
    const poles: THREE.Matrix4[] = [];
    const heads: THREE.Matrix4[] = [];
    const hw = this.halfWidth;
    const lampSpacing = this.legacy ? 64 : this.region.lampSpacing;
    for (let s = Math.ceil(s0 / 24) * 24; s < s1; s += 24) {
      for (const side of [-1, 1] as (-1 | 1)[]) {
        const d = side * (hw + 0.5);
        this.path.frameAt(s, frame);
        this.tempPos.set(frame.x + frame.rx * d, this.heightAtSD(s, d) + 0.3, frame.z + frame.rz * d);
        this.tempQuat.setFromAxisAngle(up, frame.heading);
        this.tempScale.set(1, 1, 1);
        markers.push(new THREE.Matrix4().compose(this.tempPos, this.tempQuat, this.tempScale));
      }
    }
    for (let s = Math.ceil(s0 / lampSpacing) * lampSpacing; s < s1; s += lampSpacing) {
      if (this.features && s > this.features.bridgeStart - 6 && s < this.features.bridgeEnd + 6) continue;
      if (inTunnel(this.region, s)) continue;
      const side: -1 | 1 = (Math.round(s / lampSpacing) + index) % 2 === 0 ? 1 : -1;
      const d = side * (hw + 0.9);
      this.path.frameAt(s, frame);
      const gy = this.heightAtSD(s, d);
      this.tempQuat.setFromAxisAngle(up, frame.heading);
      this.tempScale.set(1, 1, 1);
      this.tempPos.set(frame.x + frame.rx * d, gy + 2.5, frame.z + frame.rz * d);
      poles.push(new THREE.Matrix4().compose(this.tempPos, this.tempQuat, this.tempScale));
      const hd = side * (hw + 0.28);
      this.tempPos.set(frame.x + frame.rx * hd, gy + 5.0, frame.z + frame.rz * hd);
      heads.push(new THREE.Matrix4().compose(this.tempPos, this.tempQuat, this.tempScale));
    }
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, arr: THREE.Matrix4[], shadow: boolean): void => {
      if (!arr.length) return;
      const inst = new THREE.InstancedMesh(geo, mat, arr.length);
      arr.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.instanceMatrix.needsUpdate = true;
      if (shadow) inst.castShadow = true;
      inst.computeBoundingSphere();
      group.add(inst);
    };
    add(this.markerGeo, this.markerMat, markers, false);
    add(this.lampPoleGeo, this.lampPoleMat, poles, true);
    add(this.lampHeadGeo, this.lampHeadMat, heads, false);
  }

  /** Guardrail rule for this world: Kaldvik's fixed rails, bend-outer rails or both sides. */
  private railActiveAt(side: -1 | 1, s: number): boolean {
    if (this.legacy) return railActive(this.mode === 'kaldvik' ? 'kaldvik' : 'endless', this.path, side, s);
    if (this.region.railMode === 'both') return true;
    if (this.region.railMode === 'curves') return railActive('endless', this.path, side, s);
    return false;
  }

  private buildRails(index: number, s0: number, s1: number, group: THREE.Group, colliders: RAPIER.Collider[]): void {
    const postMatrices: THREE.Matrix4[] = [];
    const step = 2;
    for (const side of [-1, 1] as (-1 | 1)[]) {
      let s = Math.ceil(s0 / step) * step;
      while (s < s1 - 0.5) {
        // find contiguous active run
        if (!this.railActiveAt(side, s) || !this.railActiveAt(side, Math.min(s + step, s1))) {
          s += step;
          continue;
        }
        const runStart = s;
        while (s < s1 - 0.5 && this.railActiveAt(side, s) && this.railActiveAt(side, Math.min(s + step, s1))) s += step;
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
    const hw = this.halfWidth;
    const dRail = side * (hw + 0.86);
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
      void baseY;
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
    if (this.legacy || this.region.terrain.snow) {
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
      sg.setIndex(sIdx);
      sg.computeVertexNormals();
      const snowMesh = new THREE.Mesh(sg, this.railSnowMat);
      group.add(snowMesh);
    }

    // Posts every 4 m
    for (let s = start; s <= end + 0.01; s += 4) {
      this.path.frameAt(Math.min(end, s), frame);
      const baseY = this.path.frameAt(Math.min(end, s), this.frameTmp).y;
      const d = side * (hw + 1.0);
      const wx = frame.x + frame.rx * d;
      const wz = frame.z + frame.rz * d;
      this.tempPos.set(wx, baseY + 0.36, wz);
      this.tempQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), frame.heading);
      this.tempScale.set(1, 1, 1);
      postMatrices.push(new THREE.Matrix4().compose(this.tempPos, this.tempQuat, this.tempScale));
    }

    // Continuous barrier colliders in 4 m segments
    const dCol = side * (hw + 0.86);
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

  /** Tree, rock and bush placement rules live in Vegetation.ts (road-corridor safe, unit tested). */
  private vegetationContext(index: number, s0: number, s1: number) {
    const base = ROAD_CORRIDOR;
    const cfg = this.legacy ? base : {
      ...base,
      roadHalfWidth: this.halfWidth,
      treeTargetPerChunk: Math.max(5, Math.round(base.treeTargetPerChunk * this.region.treeDensity)),
      bushTargetPerChunk: Math.max(2, Math.round(base.bushTargetPerChunk * Math.min(1.15, this.region.treeDensity))),
      rockMinPerChunk: this.region.structures === 'none' ? base.rockMinPerChunk : 0,
      rockMaxPerChunk: this.region.structures === 'none' ? base.rockMaxPerChunk : 1,
    };
    return {
      path: this.path, mode: (this.mode === 'kaldvik' ? 'kaldvik' : 'endless') as 'kaldvik' | 'endless', seed: this.seed, chunkIndex: index, s0, s1,
      clearings: this.clearings, features: this.features, config: cfg,
      heightAt: (s: number, d: number): number => this.heightAtSD(s, d),
    };
  }

  /** NIVORUN 7.0: region trees (broadleaf, palm, mixed or pine) with per-region tints. */
  private buildRegionTrees(index: number, s0: number, s1: number, group: THREE.Group): void {
    const assets = this.assets;
    if (!assets) return;
    const trees = generateTreePlacements(this.vegetationContext(index, s0, s1));
    if (!trees.length) return;
    interface Bucket {
      near: THREE.BufferGeometry; far: THREE.BufferGeometry; mat: THREE.Material;
      mats: THREE.Matrix4[]; tints: [number, number, number][];
    }
    const buckets = new Map<string, Bucket>();
    const axis = new THREE.Vector3(0, 1, 0);
    const rt = this.region.treeTint;
    const add = (key: string, near: THREE.BufferGeometry, far: THREE.BufferGeometry, mat: THREE.Material): Bucket => {
      let b = buckets.get(key);
      if (!b) { b = { near, far, mat, mats: [], tints: [] }; buckets.set(key, b); }
      return b;
    };
    for (const t of trees) {
      const vi = Math.max(0, PINE_VARIANTS.indexOf(t.variant));
      let bucket: Bucket;
      let size = t.scale;
      if (this.region.trees === 'pine') {
        bucket = add(`pine-${vi}`, this.treeNearGeos[vi], this.treeFarGeos[vi], this.treeMat);
      } else if (this.region.trees === 'palm') {
        bucket = add('palm', assets.palmNear, assets.palmFar, assets.treeMat);
        size *= 0.92;
      } else if (this.region.trees === 'mixed' && vi === 2) {
        bucket = add('pine-2', this.treeNearGeos[2], this.treeFarGeos[2], this.treeMat);
      } else {
        bucket = add(`broad-${vi}`, assets.broadleafNear[vi], assets.broadleafFar[vi], assets.treeMat);
        size *= 0.84;
      }
      this.tempPos.set(t.x, this.heightAtSD(t.s, t.d) - 0.2, t.z);
      this.tempQuat.setFromAxisAngle(axis, t.yaw);
      this.tempScale.set(size * t.xz, size, size * t.xz);
      bucket.mats.push(new THREE.Matrix4().compose(this.tempPos, this.tempQuat, this.tempScale));
      bucket.tints.push([t.tint[0] * rt[0], t.tint[1] * rt[1], t.tint[2] * rt[2]]);
    }
    for (const [key, b] of buckets) {
      const near = new THREE.InstancedMesh(b.near, b.mat, b.mats.length);
      b.mats.forEach((m, i) => near.setMatrixAt(i, m));
      b.tints.forEach((c, i) => near.setColorAt(i, this.tintColor.setRGB(c[0], c[1], c[2])));
      if (near.instanceColor) near.instanceColor.needsUpdate = true;
      near.instanceMatrix.needsUpdate = true;
      near.castShadow = true;
      near.receiveShadow = true;
      near.computeBoundingSphere();
      near.name = `region-trees-near-${key}-${index}`;
      const far = new THREE.InstancedMesh(b.far, b.mat, b.mats.length);
      b.mats.forEach((m, i) => far.setMatrixAt(i, m));
      b.tints.forEach((c, i) => far.setColorAt(i, this.tintColor.setRGB(c[0], c[1], c[2])));
      if (far.instanceColor) far.instanceColor.needsUpdate = true;
      far.instanceMatrix.needsUpdate = true;
      far.computeBoundingSphere();
      far.name = `region-trees-far-${key}-${index}`;
      group.add(near, far);
      const chunk = this.chunks.get(index);
      if (chunk) { chunk.nearTrees.push(near); chunk.farTrees.push(far); }
    }
  }

  private buildTrees(index: number, s0: number, s1: number, group: THREE.Group): void {
    if (!this.legacy) { this.buildRegionTrees(index, s0, s1, group); return; }
    const trees = generateTreePlacements(this.vegetationContext(index, s0, s1));
    if (!trees.length) return;
    const perVariant = new Map<PineVariantId, { mats: THREE.Matrix4[]; tints: [number, number, number][] }>();
    const axis = new THREE.Vector3(0, 1, 0);
    const shadeSpots: ShadeSpot[] = [];
    const shadeFrame = createRoadFrame();
    for (const t of trees) {
      const y = this.heightAtSD(t.s, t.d) - 0.2;
      this.tempPos.set(t.x, y, t.z);
      this.tempQuat.setFromAxisAngle(axis, t.yaw);
      this.tempScale.set(t.scale * t.xz, t.scale, t.scale * t.xz);
      const m = new THREE.Matrix4().compose(this.tempPos, this.tempQuat, this.tempScale);
      let bucket = perVariant.get(t.variant);
      if (!bucket) { bucket = { mats: [], tints: [] }; perVariant.set(t.variant, bucket); }
      bucket.mats.push(m);
      bucket.tints.push(t.tint);
      // Ambient occlusion: soft shade on the snow under the canopy, conforming to the ground.
      this.path.frameAt(t.s, shadeFrame);
      const ts = t.s, td = t.d, tx = t.x, tz = t.z;
      const ftx = shadeFrame.tx, ftz = shadeFrame.tz, frx = shadeFrame.rx, frz = shadeFrame.rz;
      shadeSpots.push({
        x: tx, z: tz, radius: Math.max(1.0, t.canopy * 0.78),
        groundAt: (x: number, z: number): number => {
          const ox = x - tx, oz = z - tz;
          return this.heightAtSD(ts + ox * ftx + oz * ftz, td + ox * frx + oz * frz);
        },
      });
    }
    const chunk = this.chunks.get(index);
    PINE_VARIANTS.forEach((variant, vi) => {
      const bucket = perVariant.get(variant);
      if (!bucket || bucket.mats.length === 0) return;
      const near = new THREE.InstancedMesh(this.treeNearGeos[vi], this.treeMat, bucket.mats.length);
      bucket.mats.forEach((m, i) => near.setMatrixAt(i, m));
      bucket.tints.forEach((c, i) => near.setColorAt(i, this.tintColor.setRGB(c[0], c[1], c[2])));
      if (near.instanceColor) near.instanceColor.needsUpdate = true;
      near.instanceMatrix.needsUpdate = true;
      near.castShadow = true;
      near.receiveShadow = true;
      near.computeBoundingSphere();
      near.name = `trees-near-${variant}-${index}`;
      const far = new THREE.InstancedMesh(this.treeFarGeos[vi], this.farTreeMat, bucket.mats.length);
      bucket.mats.forEach((m, i) => far.setMatrixAt(i, m));
      far.instanceMatrix.needsUpdate = true;
      far.castShadow = false;
      far.receiveShadow = false;
      far.computeBoundingSphere();
      far.name = `trees-far-${variant}-${index}`;
      group.add(near, far);
      if (chunk) { chunk.nearTrees.push(near); chunk.farTrees.push(far); }
    });
    const shadeGeo = buildContactShadeGeometry(shadeSpots, 8);
    if (shadeGeo) {
      const shade = new THREE.Mesh(shadeGeo, this.shadeMat);
      shade.name = `tree-shade-${index}`;
      shade.renderOrder = 1;
      group.add(shade);
    }
  }

  /** Low roadside shrubs outside the corridor: soft transition between snowbank and forest. */
  private buildBushes(index: number, s0: number, s1: number, group: THREE.Group): void {
    const bushes = generateBushPlacements(this.vegetationContext(index, s0, s1));
    if (!bushes.length) return;
    const inst = new THREE.InstancedMesh(this.bushGeo, this.bushMat, bushes.length);
    const axis = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < bushes.length; i++) {
      const b = bushes[i];
      this.tempPos.set(b.x, this.heightAtSD(b.s, b.d) - 0.04, b.z);
      this.tempQuat.setFromAxisAngle(axis, b.yaw);
      this.tempScale.set(b.scale, b.scale * 0.95, b.scale);
      inst.setMatrixAt(i, this.tempMat.compose(this.tempPos, this.tempQuat, this.tempScale));
      inst.setColorAt(i, this.tintColor.setRGB(b.tint[0], b.tint[1], b.tint[2]));
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = false;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    inst.name = `bushes-${index}`;
    group.add(inst);
  }

  private buildRocks(index: number, s0: number, s1: number, group: THREE.Group, colliders: RAPIER.Collider[]): void {
    const rocks = generateRockPlacements(this.vegetationContext(index, s0, s1));
    if (!rocks.length) return;
    const mats: THREE.Matrix4[] = [];
    for (const r of rocks) {
      const baseY = this.heightAtSD(r.s, r.d);
      this.tempPos.set(r.x, baseY - 0.12 * r.scale, r.z);
      this.tempQuat.setFromEuler(new THREE.Euler(r.rotX, r.rotY, r.rotZ));
      this.tempScale.set(r.sx, r.sy, r.sz);
      mats.push(new THREE.Matrix4().compose(this.tempPos, this.tempQuat, this.tempScale));
      if (r.solid) {
        const desc = RAPIER.ColliderDesc.ball(r.scale * 0.72)
          .setTranslation(this.tempPos.x, this.tempPos.y + r.scale * 0.35, this.tempPos.z)
          .setFriction(0.7).setRestitution(0.08);
        colliders.push(this.addCollider(desc));
      }
    }
    const inst = new THREE.InstancedMesh(this.rockGeo, this.rockMat, mats.length);
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    group.add(inst);
  }

  private buildPoles(index: number, s0: number, s1: number, group: THREE.Group): void {
    if (!this.legacy && !this.region.snowPoles) return;
    const mats: THREE.Matrix4[] = [];
    const frame = this.frameTmp2;
    let k = 0;
    for (let s = Math.ceil(s0 / 12) * 12; s < s1; s += 12, k++) {
      const side: -1 | 1 = (Math.round(s / 12) + index) % 2 === 0 ? 1 : -1;
      // Keep poles clear of bridge trusses
      if (this.features && s > this.features.bridgeStart - 4 && s < this.features.bridgeEnd + 4) continue;
      const d = side * (this.halfWidth + 0.55);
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

  /**
   * Extend the endless path (not the visual chunks) until it reaches `lookahead` metres past the
   * car. Used by race sessions during fast-forward simulation when render frames are skipped.
   */
  ensurePathAhead(carStation: number, lookahead = ENDLESS_PATH_LOOKAHEAD): void {
    if (this.mode !== 'endless') return;
    let n = 0;
    while (this.path.length - carStation < lookahead && n++ < 1000) this.path.extendEndless(ENDLESS_EXTEND_STEP);
  }

  update(cameraPos: THREE.Vector3, carS: number, viewDistance = 1): void {
    if (this.disposed) return;
    this.mountains.position.set(cameraPos.x, this.legacy ? 0 : this.region.terrain.mountainY, cameraPos.z);
    if (this.water) this.water.position.set(cameraPos.x, this.waterY, cameraPos.z);

    if (this.mode === 'endless') {
      const carStation = Number.isFinite(carS) ? Math.max(0, carS) : 0;
      this.syncEndless(carStation);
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
      for (const m of chunk.nearTrees) m.visible = dist < nearDist;
      for (const m of chunk.farTrees) m.visible = dist >= nearDist * 0.94 && dist < farDist;
    }
  }

  private removeChunk(idx: number, chunk: Chunk): void {
    for (const c of chunk.colliders) {
      this.rapierWorld.removeCollider(c, false);
    }
    chunk.colliders.length = 0;
    this.root.remove(chunk.group);
    const shared: THREE.BufferGeometry[] = [
      ...this.treeNearGeos, ...this.treeFarGeos, this.bushGeo, this.rockGeo, this.poleGeo, this.postGeo, this.markerGeo,
      this.lampPoleGeo, this.lampHeadGeo,
      ...(this.assets ? [...this.assets.broadleafNear, ...this.assets.broadleafFar, this.assets.palmNear, this.assets.palmFar, this.assets.craneGeo, this.assets.boxGeo] : []),
    ];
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

  /** Sorted indices of the loaded chunks. */
  get loadedChunkIndices(): number[] {
    return [...this.chunks.keys()].sort((a, b) => a - b);
  }

  /** Cursor diagnostics: first chunk of the guaranteed range that is not built yet. */
  get chunkCursor(): number {
    return this.nextChunkToBuild;
  }

  /** Number of missing chunk indices or coverage gaps inside the loaded chunk range. */
  chunkGaps(): number {
    const idxs = this.loadedChunkIndices;
    let gaps = 0;
    for (let k = 1; k < idxs.length; k++) {
      if (idxs[k] !== idxs[k - 1] + 1) { gaps++; continue; }
      const a = this.chunks.get(idxs[k - 1])!;
      const b = this.chunks.get(idxs[k])!;
      if (Math.abs(a.s1 - b.s0) > 0.05) gaps++;
    }
    return gaps;
  }

  get stats(): { chunks: number; pathLength: number; colliders: number; firstChunk: number; lastChunk: number; nextChunk: number } {
    let colliders = 0;
    for (const c of this.chunks.values()) colliders += c.colliders.length;
    const idxs = this.loadedChunkIndices;
    return {
      chunks: this.chunks.size, pathLength: this.path.length, colliders,
      firstChunk: idxs.length ? idxs[0] : -1, lastChunk: idxs.length ? idxs[idxs.length - 1] : -1,
      nextChunk: this.nextChunkToBuild,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const [idx, chunk] of [...this.chunks.entries()]) this.removeChunk(idx, chunk);
    this.scene.remove(this.root);
    this.scene.remove(this.mountains);
    this.mountains.geometry.dispose();
    (this.mountains.material as THREE.Material).dispose();
    if (this.water) {
      this.scene.remove(this.water);
      this.water.geometry.dispose();
      (this.water.material as THREE.Material).dispose();
      this.water = null;
    }
    this.assets?.dispose();
    for (const g of [...this.treeNearGeos, ...this.treeFarGeos, this.bushGeo, this.rockGeo, this.poleGeo, this.postGeo, this.markerGeo, this.lampPoleGeo, this.lampHeadGeo]) g.dispose();
    this.treeMat.dispose(); this.farTreeMat.dispose(); this.bushMat.dispose(); this.rockMat.dispose(); this.poleMat.dispose(); this.steelMat.dispose(); this.postMat.dispose(); this.railSnowMat.dispose();
    this.markerMat.dispose(); this.lampPoleMat.dispose(); this.lampHeadMat.dispose();
    this.shadeMat.map?.dispose();
    this.shadeMat.dispose();
  }
}

/** Build a fresh Kaldvik Pass path (used by sprint and free drive). */
export const buildKaldvikPath = (): RoadPath => RoadPath.fromSegments(KALDVIK_SEGMENTS, 1, KALDVIK_FEATURES);

/** Build a fresh Endless Rally path with a fixed, seed-derived initial section. */
export const buildEndlessPath = (seed: number, regionId?: RegionId): RoadPath => {
  const region = regionId ? regionFor(regionId) : null;
  return new RoadPath(seed, region?.endlessSurfaces);
};

/** Build a fresh authored stage path for a region (NIVORUN 7.0). */
export const buildRegionPath = (regionId: RegionId): RoadPath => {
  const region = regionFor(regionId);
  return RoadPath.fromSegments(region.segments, region.seed, region.features);
};

export { PHYSICS };
