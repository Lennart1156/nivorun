import * as THREE from 'three';
import type { SurfaceId } from '../config/physics';
import { clamp, fbm2, lerp, smoothstep, valueNoise2 } from '../core/math';
import { ROAD_HALF_WIDTH, createRoadFrame, type RoadPath } from './RoadPath';
import type { WorldMaterials } from './Textures';
import type { RegionTerrain } from '../config/regions';

const TERRAIN_OFFSETS = [
  -98, -82, -68, -56, -46, -38, -31, -25, -20, -16, -13, -10.5, -8.6, -7.2, -6.1, -5.4, -4.95, -4.6,
  4.6, 4.95, 5.4, 6.1, 7.2, 8.6, 10.5, 13, 16, 20, 25, 31, 38, 46, 56, 68, 82, 98,
];

const ROAD_LATERALS = [-4.6, -2.3, 0, 2.3, 4.6];

interface RailRange {
  side: -1 | 1;
  start: number;
  end: number;
}

const KALDVIK_RAILS: RailRange[] = [
  { side: 1, start: 18, end: 178 },
  { side: 1, start: 288, end: 528 },
  { side: -1, start: 530, end: 724 },
  { side: 1, start: 742, end: 1014 },
  { side: -1, start: 1010, end: 1108 },
  { side: 1, start: 1014, end: 1108 },
  { side: 1, start: 1108, end: 1384 },
  { side: -1, start: 1202, end: 1298 },
  { side: -1, start: 1384, end: 1528 },
  { side: 1, start: 1558, end: 1782 },
];

export type GroundNormalFn = (s: number, d: number) => { h: number; dhds: number; dhdd: number };

/** Whether a guardrail runs along `side` at road distance `s`. */
export const railActive = (mode: 'kaldvik' | 'endless', path: RoadPath, side: -1 | 1, s: number): boolean => {
  if (mode === 'kaldvik') {
    for (const r of KALDVIK_RAILS) {
      if (r.side === side && s >= r.start && s <= r.end) return true;
    }
    return false;
  }
  const idx = path.indexAt(clamp(s, 0, path.length));
  const sm = path.samples[idx];
  const k = sm.curvature;
  // Outer side of curves gets a guardrail.
  const outer = k > 0.012 ? 1 : k < -0.012 ? -1 : 0;
  return outer === side;
};

/** Road ribbon mesh for one chunk, split into runs of equal surface. */
export const buildRoadMesh = (path: RoadPath, mats: WorldMaterials, index: number, s0: number, s1: number, group: THREE.Group, halfWidth = ROAD_HALF_WIDTH): void => {
  const last = path.samples.length - 1;
  if (last < 1) return;
  // Station -> sample mapping uses the exact sample arc lengths (samples are not exactly `step` apart).
  const i0 = clamp(path.indexAt(s0), 0, last - 1);
  const i1 = clamp(path.indexAt(s1), i0 + 1, last);
  const lat = halfWidth === ROAD_HALF_WIDTH
    ? ROAD_LATERALS
    : [-halfWidth, -halfWidth * 0.5, 0, halfWidth * 0.5, halfWidth];
  let runStart = i0;
  const flush = (a: number, b: number, surface: SurfaceId): void => {
    if (b - a < 1) return;
    const rows = b - a + 1;
    const cols = lat.length;
    const pos = new Float32Array(rows * cols * 3);
    const uv = new Float32Array(rows * cols * 2);
    const idx: number[] = [];
    for (let r = 0; r < rows; r++) {
      const sm = path.samples[a + r];
      const rx = Math.cos(sm.heading);
      const rz = -Math.sin(sm.heading);
      for (let c = 0; c < cols; c++) {
        const d = lat[c];
        const t = d / halfWidth;
        const o = (r * cols + c) * 3;
        pos[o] = sm.x + rx * d;
        pos[o + 1] = sm.y + 0.026 * (1 - t * t) + 0.008;
        pos[o + 2] = sm.z + rz * d;
        const uo = (r * cols + c) * 2;
        uv[uo] = (d + halfWidth) / (2 * halfWidth);
        uv[uo + 1] = sm.s;
      }
      if (r > 0) {
        for (let c = 0; c < cols - 1; c++) {
          const a0 = (r - 1) * cols + c;
          const a1 = a0 + 1;
          const b0 = r * cols + c;
          const b1 = b0 + 1;
          idx.push(a0, a1, b0, a1, b1, b0);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mats.roadMats[surface]);
    mesh.receiveShadow = true;
    mesh.name = `road-${index}-${surface}`;
    group.add(mesh);
  };
  for (let i = i0 + 1; i <= i1; i++) {
    if (path.samples[i].surface !== path.samples[runStart].surface) {
      flush(runStart, i - 1, path.samples[runStart].surface as SurfaceId);
      runStart = i;
    }
  }
  flush(runStart, i1, path.samples[runStart].surface);
};

/** Vertex colour of the terrain at road-space coordinates (snow by default, region palette when given). */
export const terrainColor = (seed: number, s: number, d: number, rel: number, dhds: number, dhdd: number, out: THREE.Color, palette?: RegionTerrain, halfWidth = ROAD_HALF_WIDTH): void => {
  const a = Math.abs(d);
  const u = a - halfWidth;
  const slope = Math.hypot(dhds, dhdd);
  const n = fbm2(s * 0.045 + 2.1, d * 0.05 + 4.7, 3, seed + 61);
  const fine = valueNoise2(s * 0.22, d * 0.3, seed + 67);
  if (palette && !palette.snow) {
    // Region terrain: base ground colour with noise, a shoulder band and rock on steep slopes.
    const b = palette.base;
    const v = palette.variation;
    let r = b[0] + (n - 0.5) * v * 2 + (fine - 0.5) * v * 0.4;
    let g = b[1] + (n - 0.5) * v * 1.8 + (fine - 0.5) * v * 0.4;
    let bl = b[2] + (n - 0.5) * v * 1.3 + (fine - 0.5) * v * 0.3;
    const bank = smoothstep(0, 0.7, u) * (1 - smoothstep(1.0, 3.6, u));
    r = lerp(r, palette.bank[0], bank * palette.bankStrength);
    g = lerp(g, palette.bank[1], bank * palette.bankStrength);
    bl = lerp(bl, palette.bank[2], bank * palette.bankStrength);
    const rockNoise = valueNoise2(s * 0.085 + 6.3, d * 0.09 + 1.9, seed + 71);
    const rock = smoothstep(0.55, 1.05, slope + (rockNoise - 0.5) * 0.4) * smoothstep(5, 13, a);
    if (rock > 0.001) {
      r = lerp(r, palette.rock[0] + rockNoise * 0.08, rock);
      g = lerp(g, palette.rock[1] + rockNoise * 0.08, rock);
      bl = lerp(bl, palette.rock[2] + rockNoise * 0.08, rock);
    }
    const brush = smoothstep(0.62, 0.84, valueNoise2(s * 0.12 + 9.1, d * 0.14 + 3.3, seed + 73)) * smoothstep(8, 22, a) * (1 - rock * 0.7);
    if (brush > 0.002) {
      const k = brush * 0.62;
      r = lerp(r, palette.brush[0], k);
      g = lerp(g, palette.brush[1], k);
      bl = lerp(bl, palette.brush[2], k);
    }
    out.setRGB(clamp(r, 0, 1.3), clamp(g, 0, 1.3), clamp(bl, 0, 1.3));
    void rel;
    return;
  }
  // Clean cold snow: bright near-white with gentle cool variation. The old base colour was
  // strongly blue and dark, so every shaded facet read as a navy blotch in low sun.
  let r = 0.88 + (n - 0.5) * 0.07 + (fine - 0.5) * 0.025;
  let g = 0.905 + (n - 0.5) * 0.06 + (fine - 0.5) * 0.02;
  let b = 0.95 + (n - 0.5) * 0.04;
  // Ploughed snowbank is slightly greyer and denser near the road
  const bank = smoothstep(0, 0.7, u) * (1 - smoothstep(1.0, 3.4, u));
  r = lerp(r, 0.8, bank * 0.3);
  g = lerp(g, 0.84, bank * 0.3);
  b = lerp(b, 0.89, bank * 0.3);
  // Exposed rock on steep slopes
  const rockNoise = valueNoise2(s * 0.085 + 6.3, d * 0.09 + 1.9, seed + 71);
  const rock = smoothstep(0.55, 1.05, slope + (rockNoise - 0.5) * 0.4) * smoothstep(6, 14, a);
  if (rock > 0.001) {
    const rk = 0.36 + rockNoise * 0.1;
    r = lerp(r, rk * 1.08, rock);
    g = lerp(g, rk * 1.11, rock);
    b = lerp(b, rk * 1.2, rock);
  }
  // Small frozen brush / gravel patches away from the road (kept subtle and small-scale).
  const brush = smoothstep(0.68, 0.86, valueNoise2(s * 0.12 + 9.1, d * 0.14 + 3.3, seed + 73)) * smoothstep(10, 24, a) * (1 - rock * 0.6);
  if (brush > 0.002) {
    const k = brush * 0.5;
    r = lerp(r, 0.58, k);
    g = lerp(g, 0.56, k);
    b = lerp(b, 0.55, k);
  }
  // Under the trees the snow sits a little cooler against the sun.
  const forest = smoothstep(12, 34, a) * smoothstep(0.35, 0.65, valueNoise2(s * 0.025, d * 0.03, seed + 75));
  r *= 1 - forest * 0.07;
  g *= 1 - forest * 0.05;
  b *= 1 - forest * 0.02;
  out.setRGB(clamp(r, 0, 1.3), clamp(g, 0, 1.3), clamp(b, 0, 1.3));
  void rel;
};

/** Snow terrain mesh for one chunk. */
export const buildTerrainMesh = (
  path: RoadPath, seed: number, normalAt: GroundNormalFn, mats: WorldMaterials, index: number, s0: number, s1: number, group: THREE.Group,
  halfWidth = ROAD_HALF_WIDTH, palette?: RegionTerrain,
): void => {
  const rowStep = 3;
  const rows = Math.max(2, Math.ceil((s1 - s0) / rowStep) + 1);
  const cols = TERRAIN_OFFSETS.length;
  const shift = halfWidth - ROAD_HALF_WIDTH;
  // Inner terrain rings follow the region road edge; outer rings stay at their absolute offsets.
  const offsets = shift === 0 ? TERRAIN_OFFSETS : TERRAIN_OFFSETS.map((o) => (Math.abs(o) <= 6.2 ? o + Math.sign(o) * shift : o));
  const pos = new Float32Array(rows * cols * 3);
  const uv = new Float32Array(rows * cols * 2);
  const col = new Float32Array(rows * cols * 3);
  const idx: number[] = [];
  const color = new THREE.Color();
  const frame = createRoadFrame();
  for (let r = 0; r < rows; r++) {
    const s = Math.min(s1, s0 + r * rowStep);
    path.frameAt(s, frame);
    for (let c = 0; c < cols; c++) {
      const d = offsets[c];
      const gn = normalAt(s, d);
      const o = (r * cols + c) * 3;
      pos[o] = frame.x + frame.rx * d;
      pos[o + 1] = gn.h;
      pos[o + 2] = frame.z + frame.rz * d;
      const uo = (r * cols + c) * 2;
      uv[uo] = d * 0.115;
      uv[uo + 1] = s * 0.115;
      terrainColor(seed, s, d, gn.h - frame.y, gn.dhds, gn.dhdd, color, palette, halfWidth);
      col[o] = color.r; col[o + 1] = color.g; col[o + 2] = color.b;
    }
    if (r > 0) {
      for (let c = 0; c < cols - 1; c++) {
        const a0 = (r - 1) * cols + c;
        const a1 = a0 + 1;
        const b0 = r * cols + c;
        const b1 = b0 + 1;
        idx.push(a0, a1, b0, a1, b1, b0);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, mats.snowRunoffMat);
  mesh.receiveShadow = true;
  mesh.name = `terrain-${index}`;
  group.add(mesh);
};
