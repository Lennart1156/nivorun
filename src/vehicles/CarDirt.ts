import * as THREE from 'three';
import type { VehicleSpec } from '../config/vehicles';
import { keyAt, styleOf, type BodyKey } from './CarBodyKit';

/**
 * Rally dirt and snow decals for the car body (NIVORUN 4.0, stage 5).
 *
 * Three thin, semi-transparent ribbons per car side hug the lofted body shell 8 mm outside it:
 * slush spray behind each wheel (rear axle and front axle) and a low grime / salt band along the
 * sill between the wheels. Every ribbon samples one cell of a 512 x 512 RGBA canvas atlas that is
 * painted procedurally at first use (original work, CC0). All ribbons are merged into one mesh
 * (one draw call per car), depth-sorted after the opaque body and before the glass.
 *
 * The ribbons are cut out of the wheel-arch zones (at least wheelRadius + 0.10 m clear of every
 * axle) and never leave the body bounds, so no decal can float over a wheel or in the air.
 */

/** 512 x 512 RGBA atlas: 2 x 2 cells of 256 px (three used). */
export const DIRT_ATLAS_SIZE = 512;
const CELL = 256;
/** Bleed inside each cell (~3 px) so bilinear filtering never picks up the neighbour cell. */
const PAD = 0.012;

/** Spray reaches this far past the tyre of an axle (metres): keeps every patch clear of the arch. */
export const DIRT_AXLE_MARGIN = 0.10;

/** Overall strength of the decal layer (0 = off, 1 = full texture alpha). */
export const DIRT_DECAL_OPACITY = 1;

/** Decal positions in the body frame (front = -Z, rear = +Z, y = height above the ground). */
export interface DirtPatchSpec {
  z0: number;
  z1: number;
  y0: number;
  y1: number;
  /** Atlas cell: 0 = rear-wheel spray, 1 = front-wheel spray, 2 = sill grime band. */
  cell: 0 | 1 | 2;
}

const COLS = 18;
const ROWS = 7;
const LIFT = 0.008;

/** Lower edge of the lofted shell at z (wheel-arch cut-outs included), same rule as CarModel. */
export const shellLowY = (spec: VehicleSpec, k: BodyKey, z: number): number => {
  const archR = spec.wheelRadius + 0.05;
  const wheelY = spec.wheelRadius;
  let archY = -Infinity;
  for (const ax of [-spec.wheelbase / 2, spec.wheelbase / 2]) {
    const dz = Math.abs(z - ax);
    if (dz < archR) archY = Math.max(archY, wheelY + Math.sqrt(archR * archR - dz * dz));
  }
  return archY > k.yb + 0.005 ? Math.min(archY, k.yt - 0.2) : k.yb;
};

/**
 * Half-width of the body shell at height y (mirrors the side profile of the body loft in
 * CarModel.ts: tucked sill, widest shoulder, rolled top edge).
 */
export const sideSurfaceX = (spec: VehicleSpec, k: BodyKey, halfW: number, z: number, y: number): number => {
  const hw = halfW * k.ws;
  const yb = shellLowY(spec, k, z);
  const sideH = Math.max(0.1, k.yt - yb);
  const xb = hw * k.bs;
  const xt = hw * k.ti;
  const cut = yb > k.yb + 0.0005;
  const tuck = cut ? 0.9 : 1;
  const pts: [number, number][] = [
    [yb, xb * tuck],
    [yb + 0.045 * sideH + 0.012, xb * tuck],
    [yb + 0.3 * sideH, hw * 0.985],
    [yb + 0.58 * sideH, hw],
    [k.yt - 0.075, hw * 0.975],
    [k.yt, xt],
  ];
  if (y <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (y <= pts[i][0]) {
      const t = (y - pts[i - 1][0]) / Math.max(1e-6, pts[i][0] - pts[i - 1][0]);
      return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
    }
  }
  return pts[pts.length - 1][1];
};

/** Patches per side for a vehicle (kept clear of the wheel arches and inside the body length). */
export function dirtPatches(spec: VehicleSpec): DirtPatchSpec[] {
  const axF = -spec.wheelbase / 2;
  const axR = spec.wheelbase / 2;
  const halfL = spec.model.length / 2;
  const r = spec.wheelRadius;
  const clear = r + 0.12;
  const zF0 = axF + clear;
  const zF1 = Math.min(zF0 + 0.6, axR - clear - 0.02);
  const zR0 = axR + clear;
  const zR1 = Math.min(halfL - 0.015, zR0 + 0.58);
  return [
    { z0: zF0, z1: zF1, y0: 0.245, y1: 0.64, cell: 1 },
    { z0: zR0, z1: zR1, y0: 0.265, y1: 0.7, cell: 0 },
    { z0: axF + clear + 0.05, z1: axR - clear - 0.05, y0: 0.24, y1: 0.43, cell: 2 },
  ];
}

/** One merged geometry for both car sides, with UVs into the dirt atlas. */
export function buildDirtGeometry(spec: VehicleSpec): THREE.BufferGeometry {
  const style = styleOf(spec);
  const halfW = spec.model.width / 2;
  const patches = dirtPatches(spec);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const side of [-1, 1]) {
    for (const patch of patches) {
      const base = pos.length / 3;
      const c = patch.cell % 2;
      const r = Math.floor(patch.cell / 2);
      const u0 = c * 0.5 + PAD;
      const u1 = (c + 1) * 0.5 - PAD;
      const v1 = 1 - r * 0.5 - PAD;
      const v0 = 1 - (r + 1) * 0.5 + PAD;
      for (let i = 0; i < COLS; i++) {
        const tz = i / (COLS - 1);
        const z = patch.z0 + (patch.z1 - patch.z0) * tz;
        const k = keyAt(style.keys, z);
        const low = shellLowY(spec, k, z) + 0.02;
        const yA = Math.max(patch.y0, low);
        const yB = Math.max(patch.y1, yA + 0.04);
        for (let j = 0; j < ROWS; j++) {
          const ty = j / (ROWS - 1);
          const y = yA + (yB - yA) * ty;
          const x = sideSurfaceX(spec, k, halfW, z, y) + LIFT;
          pos.push(side * x, y, z);
          nor.push(side * 0.96, 0.26, 0);
          uv.push(u0 + (u1 - u0) * tz, v0 + (v1 - v0) * ty);
        }
      }
      for (let i = 0; i < COLS - 1; i++) {
        for (let j = 0; j < ROWS - 1; j++) {
          const a = base + i * ROWS + j;
          const b = a + ROWS;
          const c2 = a + 1;
          const d = b + 1;
          idx.push(a, b, c2, b, d, c2);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------------------------------------
// Procedural dirt atlas (canvas 2D, original work)
// ---------------------------------------------------------------------------------------------

const mulberry32 = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

type RGB = readonly [number, number, number];
/** Road slush, dried salt and packed snow flecks. */
const SLUSH: RGB = [62, 52, 42];
const SALT: RGB = [152, 154, 154];
const SNOW: RGB = [236, 240, 244];
const PALETTE: RGB[] = [SLUSH, SALT, SNOW];

const smooth01 = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const blob = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: RGB, a: number): void => {
  if (a <= 0.004 || r <= 0.2) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a.toFixed(3)})`);
  g.addColorStop(0.55, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(a * 0.55).toFixed(3)})`);
  g.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
};

/** Fade the outer strip of a cell so neighbouring cells never bleed and patch edges stay soft. */
const fadeEdge = (ctx: CanvasRenderingContext2D, x0: number, x1: number, fadeIn: number, fadeOut: number): void => {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  if (fadeIn > 0) {
    const g = ctx.createLinearGradient(x0, 0, x0 + fadeIn, 0);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x0, 0, fadeIn, CELL);
  }
  if (fadeOut > 0) {
    const g = ctx.createLinearGradient(x1 - fadeOut, 0, x1, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = g;
    ctx.fillRect(x1 - fadeOut, 0, fadeOut, CELL);
  }
  ctx.restore();
};

/**
 * Spray fan thrown up behind a wheel: dense at the wheel side (u = 0), rising and thinning
 * toward the rear (u = 1). `lift` shifts the plume centre line up the panel; `snow` scales the
 * snow/slush clump on the sill right behind the tyre.
 */
const paintSpray = (ctx: CanvasRenderingContext2D, rnd: () => number, lift: number, snow: number, seed: number): void => {
  const r = mulberry32(seed);
  // Soft slush film: large blobs along the plume axis so the fan reads as a film, not as dots.
  for (let i = 0; i < 22; i++) {
    const x = 14 + r() * 140;
    const y = 160 - lift * x * 0.32 + (r() - 0.5) * 44;
    blob(ctx, x, y, 32 + r() * 32, r() < 0.78 ? SLUSH : SALT, 0.3 + r() * 0.16);
  }
  // Droplets: dense near the wheel, sparse and smaller toward the end of the plume.
  for (let i = 0; i < 520; i++) {
    const t = Math.pow(rnd(), 1.6);
    const x = 8 + t * 236;
    const spread = 18 + t * 64;
    const yc = 170 - lift * x * 0.34;
    const y = yc + (rnd() + rnd() + rnd() - 1.5) * spread;
    const size = (3 + rnd() * 8) * (1 - 0.36 * t);
    const pick = rnd();
    const rgb = pick < 0.42 ? SLUSH : pick < 0.66 ? SALT : SNOW;
    const base = rgb === SLUSH ? 0.85 : rgb === SALT ? 0.72 : 0.92;
    blob(ctx, x, y, size, rgb, base * (1 - 0.35 * t) * (0.6 + 0.4 * rnd()));
  }
  // Dense pack right behind the tyre.
  for (let i = 0; i < 180; i++) {
    const x = 4 + rnd() * 84;
    const y = 168 + (rnd() + rnd() - 1) * 52;
    const pick = rnd();
    const rgb = pick < 0.4 ? SLUSH : pick < 0.66 ? SALT : SNOW;
    const base = rgb === SLUSH ? 0.8 : rgb === SALT ? 0.72 : 0.95;
    blob(ctx, x, y, 3.6 + rnd() * 7.6, rgb, base * (0.7 + 0.3 * rnd()));
  }
  // Radial streaks (water and slush thrown along the airflow).
  ctx.lineCap = 'round';
  for (let i = 0; i < 30; i++) {
    const t = rnd();
    const x0 = 12 + t * 150;
    const yc = 166 - lift * x0 * 0.34 + (rnd() - 0.5) * 54;
    const len = 10 + rnd() * 28;
    const rise = (8 + rnd() * 14) * (0.4 + lift);
    const rgb = rnd() < 0.6 ? SLUSH : SALT;
    ctx.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.42 + rnd() * 0.24).toFixed(3)})`;
    ctx.lineWidth = 0.9 + rnd() * 2;
    ctx.beginPath();
    ctx.moveTo(x0, yc);
    ctx.lineTo(x0 + len, yc - rise);
    ctx.stroke();
  }
  // Snow / slush clump packed on the sill right behind the wheel.
  for (let i = 0; i < 40; i++) {
    const x = 8 + rnd() * 104;
    const y = 224 + (rnd() - 0.5) * 28;
    const pick = rnd();
    const rgb = pick < 0.55 ? SNOW : pick < 0.8 ? SALT : SLUSH;
    blob(ctx, x, y, 6 + rnd() * 12, rgb, (0.64 + rnd() * 0.32) * snow);
  }
};

/** Low grime, salt and snow film that runs along the sill between the wheels. */
const paintSill = (ctx: CanvasRenderingContext2D, rnd: () => number): void => {
  // Continuous slush film along the bottom edge (fades out toward the top and both ends).
  const film = ctx.createLinearGradient(0, CELL - 86, 0, CELL);
  film.addColorStop(0, `rgba(${SLUSH[0]},${SLUSH[1]},${SLUSH[2]},0)`);
  film.addColorStop(0.55, `rgba(${SLUSH[0]},${SLUSH[1]},${SLUSH[2]},0.32)`);
  film.addColorStop(1, `rgba(${SLUSH[0]},${SLUSH[1]},${SLUSH[2]},0.58)`);
  ctx.fillStyle = film;
  ctx.fillRect(18, CELL - 86, CELL - 36, 86);
  for (let i = 0; i < 22; i++) {
    const x = 22 + rnd() * 212;
    blob(ctx, x, 228 + rnd() * 20, 30 + rnd() * 24, SLUSH, 0.24 + rnd() * 0.14);
  }
  for (let i = 0; i < 640; i++) {
    const x = 8 + rnd() * 240;
    const edge = smooth01(0, 26, x) * smooth01(0, 26, CELL - x);
    const depth = Math.pow(rnd(), 1.45);
    const y = CELL - 10 - depth * 108;
    const size = 2.2 + rnd() * 6.8;
    const pick = rnd();
    const rgb = pick < 0.44 ? SLUSH : pick < 0.68 ? SALT : SNOW;
    const base = rgb === SLUSH ? 0.74 : rgb === SALT ? 0.64 : 0.86;
    blob(ctx, x, y, size, rgb, base * edge * (1 - 0.38 * depth) * (0.6 + 0.4 * rnd()));
  }
  // Snow line where the film meets the ground side of the panel.
  for (let i = 0; i < 48; i++) {
    const x = 12 + rnd() * 232;
    const edge = smooth01(0, 22, x) * smooth01(0, 22, CELL - x);
    blob(ctx, x, CELL - 9 + (rnd() - 0.5) * 10, 7 + rnd() * 10, SNOW, 0.72 * edge * (0.65 + 0.35 * rnd()));
  }
};

let dirtAtlas: THREE.CanvasTexture | null = null;

/** Lazily painted 512 x 512 RGBA dirt atlas (cached and shared by all cars). */
export const getDirtAtlas = (): THREE.CanvasTexture => {
  if (dirtAtlas) return dirtAtlas;
  const canvas = document.createElement('canvas');
  canvas.width = DIRT_ATLAS_SIZE;
  canvas.height = DIRT_ATLAS_SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, DIRT_ATLAS_SIZE, DIRT_ATLAS_SIZE);
  const seed = 0x5eed1;
  // Cell 0 (top-left): rear-wheel spray, higher plume, heavier snow clump. Cell 1 (top-right):
  // front-wheel spray, lower and tighter. Cell 2 (bottom-left): sill grime band.
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, CELL, CELL); ctx.clip();
  paintSpray(ctx, mulberry32(seed + 11), 1.0, 1.0, seed + 21);
  fadeEdge(ctx, 0, CELL, 6, 30);
  ctx.restore();
  ctx.save(); ctx.translate(CELL, 0); ctx.beginPath(); ctx.rect(0, 0, CELL, CELL); ctx.clip();
  paintSpray(ctx, mulberry32(seed + 31), 0.62, 0.8, seed + 41);
  fadeEdge(ctx, 0, CELL, 6, 30);
  ctx.restore();
  ctx.save(); ctx.translate(0, CELL); ctx.beginPath(); ctx.rect(0, 0, CELL, CELL); ctx.clip();
  paintSill(ctx, mulberry32(seed + 51));
  ctx.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  dirtAtlas = tex;
  return tex;
};

export const createDirtMaterial = (): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({
    map: getDirtAtlas(),
    transparent: true,
    opacity: DIRT_DECAL_OPACITY,
    depthWrite: false,
    roughness: 0.9,
    metalness: 0,
    envMapIntensity: 0.35,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

/** Builds the dirt decal mesh for a car (ground frame, added to the body group). */
export const createCarDirt = (spec: VehicleSpec): THREE.Mesh => {
  const mesh = new THREE.Mesh(buildDirtGeometry(spec), createDirtMaterial());
  mesh.name = `dirt-decals-${spec.id}`;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  mesh.userData.palette = PALETTE;
  return mesh;
};
