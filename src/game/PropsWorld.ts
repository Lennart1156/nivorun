import * as THREE from 'three';
import { lerp } from '../core/math';
import type { RoadPath } from './RoadPath';
import { clampSurfaceGlare, GLARE_LIMIT, SNOW_SCATTER, type WorldMaterials } from './Textures';
import { box, makeBannerTexture, merge } from './PropKit';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();

export interface GantryOptions {
  title: string;
  sub: string;
  accent: string;
  tertiary?: string;
  height?: number;
  width?: number;
}

/** Start / finish / checkpoint arch with original NIVORUN banners. Local +Z is the approach side. */
export const buildGantry = (mats: WorldMaterials, opts: GantryOptions): THREE.Group => {
  const group = new THREE.Group();
  const H = opts.height ?? 5.8;
  const W = opts.width ?? 12.6;
  const halfW = W / 2;
  const steel: THREE.BufferGeometry[] = [];
  const accent: THREE.BufferGeometry[] = [];
  const snow: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  const orangeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(opts.accent), roughness: 0.45, metalness: 0.25, emissive: new THREE.Color(opts.accent), emissiveIntensity: 0.18 });
  for (const sx of [-1, 1]) {
    const x = sx * halfW;
    for (const lx of [-0.18, 0.18]) {
      for (const lz of [-0.18, 0.18]) {
        steel.push(box(0.07, H + 0.5, 0.07, x + lx, (H + 0.5) / 2, lz));
      }
    }
    const rungs = Math.floor((H + 0.3) / 0.75);
    for (let i = 1; i <= rungs; i++) {
      const y = (i / (rungs + 1)) * (H + 0.3);
      steel.push(box(0.36, 0.05, 0.05, x, y, 0.18));
      steel.push(box(0.36, 0.05, 0.05, x, y, -0.18));
      steel.push(box(0.05, 0.05, 0.36, x - 0.18, y, 0));
      steel.push(box(0.05, 0.05, 0.36, x + 0.18, y, 0));
    }
    accent.push(box(0.56, 1.0, 0.56, x, 0.5, 0));
    dark.push(box(0.9, 0.22, 0.9, x, 0.11, 0));
    snow.push(box(0.62, 0.07, 0.62, x, H + 0.55, 0));
  }
  // Crossbeam
  steel.push(box(W + 0.7, 0.2, 0.22, 0, H + 0.32, 0.15));
  steel.push(box(W + 0.7, 0.2, 0.22, 0, H + 0.32, -0.15));
  steel.push(box(W + 0.7, 0.2, 0.22, 0, H - 0.3, 0.15));
  steel.push(box(W + 0.7, 0.2, 0.22, 0, H - 0.3, -0.15));
  for (let i = -5; i <= 5; i++) {
    const x = (i / 5) * (halfW - 0.4);
    steel.push(box(0.07, 0.62, 0.07, x, H + 0.01, 0.17));
    steel.push(box(0.07, 0.62, 0.07, x, H + 0.01, -0.17));
  }
  dark.push(box(W - 0.5, 0.6, 0.12, 0, H + 0.01, 0));
  snow.push(box(W + 0.4, 0.09, 0.42, 0, H + 0.46, 0));

  const steelMat = new THREE.MeshStandardMaterial({ color: 0x2d353d, roughness: 0.5, metalness: 0.8, envMapIntensity: 0.8 });
  clampSurfaceGlare(steelMat);
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0e1216, roughness: 0.55, metalness: 0.45 });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xe9f2fa, roughness: 0.84, envMapIntensity: 0.5 });
  clampSurfaceGlare(snowMat, GLARE_LIMIT, SNOW_SCATTER);
  const mk = (geoms: THREE.BufferGeometry[], mat: THREE.Material, shadow = true): void => {
    if (!geoms.length) return;
    const mesh = new THREE.Mesh(merge(geoms.map((g) => (g.index ? g.toNonIndexed() : g))), mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  mk(steel, steelMat);
  mk(accent, orangeMat);
  mk(dark, darkMat);
  mk(snow, snowMat);

  // Banner planes on both sides
  const tex = makeBannerTexture(opts.title, opts.sub, opts.accent, opts.tertiary);
  const bmat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.05, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.28, envMapIntensity: 0.4 });
  const bg = new THREE.PlaneGeometry(W - 1.3, (W - 1.3) * (80 / 1024));
  const front = new THREE.Mesh(bg, bmat);
  front.position.set(0, H + 0.01, 0.13);
  group.add(front);
  const back = new THREE.Mesh(bg, bmat);
  back.position.set(0, H + 0.01, -0.1);
  back.rotation.y = Math.PI;
  group.add(back);

  // Timing light strip (emissive orange) under the banner
  const lightBar = new THREE.Mesh(new THREE.BoxGeometry(W - 2.4, 0.06, 0.08), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0xff7a2a, emissiveIntensity: 1.8 }));
  lightBar.position.set(0, H - 0.2, 0.2);
  group.add(lightBar);
  return group;
};

/** Beam between two 3D points, used for bridge trusses. */
const beam = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, h: number): THREE.BufferGeometry => {
  const dir = new THREE.Vector3(bx - ax, by - ay, bz - az);
  const len = dir.length();
  const g = new THREE.BoxGeometry(w, h, len);
  _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
  _m.compose(new THREE.Vector3((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), _q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(_m);
  return g;
};

/** Steel pony-truss bridge, piers and the frozen stream underneath. Coordinates are world-space. */
export const buildBridge = (path: RoadPath, start: number, end: number, riverY: number, mats: WorldMaterials): THREE.Group => {
  const group = new THREE.Group();
  const steel: THREE.BufferGeometry[] = [];
  const snow: THREE.BufferGeometry[] = [];
  const stone: THREE.BufferGeometry[] = [];
  const frame = { x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0, surface: 'packed_snow' as const, s: 0, tx: 0, tz: -1, rx: 1, rz: 0 };
  const pt = (s: number, d: number, yOff: number): [number, number, number] => {
    path.frameAt(Math.max(0, Math.min(path.length - 0.01, s)), frame);
    return [frame.x + frame.rx * d, frame.y + yOff, frame.z + frame.rz * d];
  };
  const step = 4;
  const railD = 5.75;
  const topOff = 2.25;
  const side = 1;
  for (const sgn of [-1, 1]) {
    const d = sgn * railD;
    for (let s = start; s < end - 0.5; s += step) {
      const s2 = Math.min(end, s + step);
      const [ax, ay, az] = pt(s, d, 0.35);
      const [bx, by, bz] = pt(s2, d, 0.35);
      steel.push(beam(ax, ay, az, bx, by, bz, 0.16 * side + 0.06, 0.2));
      const [tx, ty, tz] = pt(s, d, topOff);
      const [tx2, ty2, tz2] = pt(s2, d, topOff);
      steel.push(beam(tx, ty, tz, tx2, ty2, tz2, 0.2, 0.2));
      snow.push(beam(tx, ty + 0.13, tz, tx2, ty2 + 0.13, tz2, 0.24, 0.08));
      const [mx, my, mz] = pt(s, d, 1.25);
      steel.push(beam(mx, my, mz, tx2, ty2, tz2, 0.09, 0.09));
      const [mx2, my2, mz2] = pt(s2, d, 1.25);
      steel.push(beam(mx2, my2, mz2, tx, ty, tz, 0.09, 0.09));
      const [px, py, pz] = pt(s, d, 0.3);
      steel.push(box(0.2, topOff + 0.1, 0.2, px, py + topOff / 2 + 0.05, pz));
    }
    const last = pt(end, d, 0.3);
    steel.push(box(0.2, topOff + 0.1, 0.2, last[0], last[1] + topOff / 2 + 0.05, last[2]));
  }
  // Cross-bracing under the deck edges
  for (let s = start; s < end - 0.5; s += step * 2) {
    const s2 = Math.min(end, s + step * 2);
    for (const sgn of [-1, 1]) {
      const [ax, ay, az] = pt(s, sgn * railD, -0.25);
      const [bx, by, bz] = pt(s2, -sgn * railD * 0.9, -0.25);
      steel.push(beam(ax, ay, az, bx, by, bz, 0.1, 0.14));
    }
  }
  // Piers down to the frozen stream
  for (let s = start + 14; s < end - 6; s += 18) {
    for (const sgn of [-1, 1]) {
      const [px, py, pz] = pt(s, sgn * 4.0, 0);
      const bottom = riverY - 1.5;
      const h = Math.max(1.5, py - 0.45 - bottom);
      stone.push(box(1.15, h, 1.2, px, bottom + h / 2, pz));
      const [sx, sy, sz] = pt(s, sgn * 4.0, -0.25);
      steel.push(box(1.8, 0.22, 1.8, sx, sy, sz));
    }
    // Horizontal tie between piers
    const [p1x, , p1z] = pt(s, -4.0, 0);
    const [p2x, , p2z] = pt(s, 4.0, 0);
    steel.push(beam(p1x, riverY + 1.4, p1z, p2x, riverY + 1.4, p2z, 0.35, 0.42));
  }

  const steelMat = new THREE.MeshStandardMaterial({ color: 0x4a5a55, roughness: 0.55, metalness: 0.72, envMapIntensity: 0.7 });
  clampSurfaceGlare(steelMat);
  const steelMesh = new THREE.Mesh(merge(steel.map((g) => (g.index ? g.toNonIndexed() : g))), steelMat);
  steelMesh.castShadow = true; steelMesh.receiveShadow = true;
  group.add(steelMesh);
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xe9f2fa, roughness: 0.85, envMapIntensity: 0.5 });
  clampSurfaceGlare(snowMat, GLARE_LIMIT, SNOW_SCATTER);
  const snowMesh = new THREE.Mesh(merge(snow.map((g) => (g.index ? g.toNonIndexed() : g))), snowMat);
  snowMesh.castShadow = false;
  group.add(snowMesh);
  const stoneMesh = new THREE.Mesh(merge(stone.map((g) => (g.index ? g.toNonIndexed() : g))), new THREE.MeshStandardMaterial({ color: 0x646a70, roughness: 0.95, envMapIntensity: 0.4 }));
  stoneMesh.castShadow = true; stoneMesh.receiveShadow = true;
  group.add(stoneMesh);

  // Frozen stream surface under the bridge
  const riverPos: number[] = [];
  const riverUv: number[] = [];
  const riverIdx: number[] = [];
  const halfW = 17;
  const rows: number[] = [];
  for (let s = start - 55; s <= end + 55; s += 5) rows.push(s);
  rows.forEach((s, row) => {
    path.frameAt(Math.max(0, Math.min(path.length - 0.01, s)), frame);
    for (let k = 0; k < 5; k++) {
      const d = -halfW + (k / 4) * halfW * 2;
      riverPos.push(frame.x + frame.rx * d, riverY, frame.z + frame.rz * d);
      riverUv.push((d + halfW) / (halfW * 2) * 2.2, s / 7);
    }
    if (row > 0) {
      for (let k = 0; k < 4; k++) {
        const a = (row - 1) * 5 + k;
        const b = row * 5 + k;
        riverIdx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  });
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(riverPos, 3));
  rg.setAttribute('uv', new THREE.Float32BufferAttribute(riverUv, 2));
  rg.setIndex(riverIdx);
  rg.computeVertexNormals();
  const river = new THREE.Mesh(rg, mats.roadMats.ice);
  river.receiveShadow = true;
  group.add(river);
  return group;
};

// ---------------------------------------------------------------------------------------------
// Distant mountain backdrop (follows the camera; radial geometry gives alpine ridges on all sides)
// ---------------------------------------------------------------------------------------------

const ringNoise = (a: number, seed: number): number => {
  return (
    0.5 +
    0.24 * Math.sin(a * 3 + seed * 0.7) +
    0.15 * Math.sin(a * 7 + seed * 2.1 + 0.8) +
    0.08 * Math.sin(a * 13 + seed * 3.3 + 2.2) +
    0.04 * Math.sin(a * 23 + seed * 1.9 + 0.3) +
    0.02 * Math.sin(a * 37 + seed * 4.4)
  );
};

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const buildMountainsGeometry = (seed = 5): THREE.BufferGeometry => {
  const angSegs = 260;
  // Rings start beyond the playable terrain and widen to the horizon; the summit ridge sits at
  // roughly 900-1400 m, so the peaks stay a backdrop instead of filling the sky.
  const radii = [240, 360, 500, 660, 850, 1070, 1330, 1640, 2000, 2430, 2940, 3540];
  const rings = radii.length;
  const pos: number[] = [];
  const idx: number[] = [];
  const heights: number[][] = [];
  for (let r = 0; r < rings; r++) {
    heights.push([]);
    const t = r / (rings - 1);
    // Rise from the valley floor to a broad mid-distance summit ridge, then fall away to the horizon.
    const profile = t < 0.04 ? -35 : (() => {
      const peakPos = 0.44;
      const rise = smooth(0.02, peakPos, t);
      const fall = 1 - smooth(peakPos, 1, t) * 0.82;
      return -30 + rise * fall * 290;
    })();
    for (let a = 0; a <= angSegs; a++) {
      const ang = (a / angSegs) * Math.PI * 2;
      const n = ringNoise(ang, seed + 1);
      const n2 = ringNoise(ang + r * 0.13, seed + 9);
      const ridge = Math.pow(Math.max(0.05, n), 1.5);
      // Secondary chains, serrated ridgelines and gullies give overlapping rows of peaks
      // instead of one even wall.
      const spur = Math.sin(ang * 17 + r * 0.9 + n2 * 4) * 11 * smooth(0.18, 0.62, t);
      const crag = (ringNoise(ang * 2 + r * 0.31, seed + 21) - 0.5) * 40 * smooth(0.2, 0.55, t) * (1 - smooth(0.75, 1, t));
      const serr = (ringNoise(ang * 4 + r * 0.7, seed + 51) - 0.5) * 46 * smooth(0.16, 0.55, t) * (1 - smooth(0.72, 1, t));
      // Fine crags and fluted gullies (NIVORUN 5.0): breaks the smooth ridge silhouette into rock faces.
      const flutes = Math.sin(ang * 46 + n2 * 9 + r * 0.5) * 6 * smooth(0.28, 0.58, t) * (1 - smooth(0.7, 1, t));
      const fine = (ringNoise(ang * 9 + r * 1.7, seed + 77) - 0.5) * 22 * smooth(0.22, 0.56, t) * (1 - smooth(0.74, 1, t));
      const h = profile * (0.34 + ridge * 1.12) + spur + crag + serr + flutes + fine;
      const rr = radii[r] * (1 + 0.05 * Math.sin(ang * 5 + r * 0.7 + seed) + 0.018 * Math.sin(ang * 11 + r * 1.3));
      pos.push(Math.cos(ang) * rr, h, Math.sin(ang) * rr);
      heights[r].push(h);
    }
  }
  for (let r = 0; r < rings - 1; r++) {
    for (let a = 0; a < angSegs; a++) {
      const i0 = r * (angSegs + 1) + a;
      const i1 = i0 + 1;
      const i2 = (r + 1) * (angSegs + 1) + a;
      const i3 = i2 + 1;
      idx.push(i0, i2, i1, i1, i2, i3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Colours from the real surface slope, altitude and ridge noise: bright snowfields, blue-grey
  // rock on steep faces, a dark conifer belt on the lower slopes, and a deep blue far rim that
  // reads as a silhouette at night. (The old flat colour bands ignored the actual slope.)
  const nrm = g.getAttribute('normal');
  const col: number[] = [];
  for (let r = 0; r < rings; r++) {
    const t = r / (rings - 1);
    for (let a = 0; a <= angSegs; a++) {
      const i = r * (angSegs + 1) + a;
      const ang = (a / angSegs) * Math.PI * 2;
      const y = heights[r][a];
      const ny = nrm.getY(i);
      const n2 = ringNoise(ang + r * 0.13, seed + 9);
      const n3 = ringNoise(ang * 3 + r * 0.21, seed + 33);
      const tone = 0.92 + 0.18 * (n3 - 0.5);
      // Snow: bright cold white.
      let cr = 0.91 * tone, cg = 0.94 * tone, cb = 0.98 * tone;
      // Steep faces shed snow and show banded blue-grey rock; most summits stay white.
      const steep = smooth(0.8, 0.36, ny);
      const rockAmt = Math.max(0, Math.min(1, steep * 1.22 + (n2 - 0.5) * 0.4));
      if (rockAmt > 0.001) {
        // Horizontal strata bands with a warm sunlit edge and cool shadowed seams.
        const band = 0.84 + 0.16 * Math.sin(y * 0.24 + n3 * 5.0 + n2 * 2.0);
        const warm = smooth(0.35, 0.75, n3);
        const rt = (0.34 + 0.14 * n2) * tone * band;
        cr = lerp(cr, rt * (1.04 + warm * 0.14), rockAmt);
        cg = lerp(cg, rt * (1.06 + warm * 0.04), rockAmt);
        cb = lerp(cb, rt * (1.2 - warm * 0.08), rockAmt);
      }
      // Dark conifer belt on the lower slopes (fades out with altitude).
      const low = smooth(85, 25, y) * smooth(0.06, 0.2, t) * (1 - rockAmt * 0.7);
      const belt = Math.max(0, Math.min(1, low * (0.45 + 0.75 * n3)));
      if (belt > 0.001) {
        const ft = 0.75 + 0.5 * n2;
        cr = lerp(cr, 0.1 * ft, belt);
        cg = lerp(cg, 0.145 * ft, belt);
        cb = lerp(cb, 0.125 * ft, belt);
      }
      // The farthest rim sinks into a deep blue silhouette so the ridge line reads at night.
      const rim = smooth(0.8, 1.0, t);
      if (rim > 0.001) {
        cr = lerp(cr, 0.07, rim * 0.72);
        cg = lerp(cg, 0.1, rim * 0.72);
        cb = lerp(cb, 0.16, rim * 0.72);
      }
      col.push(cr, cg, cb);
    }
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
};
