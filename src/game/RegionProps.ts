/**
 * NIVORUN 7.0 region scenery: broadleaf and palm trees, city towers with lit windows and neon,
 * port container stacks, warehouses and gantry cranes, road tunnels and the coastal sea.
 *
 * Every builder is original and procedural. Structures and instanced scenery stay outside the
 * drivable corridor (>= halfWidth + 4 m) and use instancing to keep draw calls low.
 */
import * as THREE from 'three';
import { Rng, clamp } from '../core/math';
import { createRoadFrame, type RoadPath } from './RoadPath';
import { inTunnel, type RegionDef } from '../config/regions';

type RGB = [number, number, number];

const part = (geo: THREE.BufferGeometry, color: RGB, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry => {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  geo.dispose();
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
  g.applyMatrix4(m);
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = color[0]; col[i * 3 + 1] = color[1]; col[i * 3 + 2] = color[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  return g;
};

const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  let total = 0;
  for (const p of parts) total += p.getAttribute('position').count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const p of parts) {
    const pa = p.getAttribute('position');
    const na = p.getAttribute('normal');
    const ca = p.getAttribute('color');
    for (let i = 0; i < pa.count; i++) {
      pos[o * 3] = pa.getX(i); pos[o * 3 + 1] = pa.getY(i); pos[o * 3 + 2] = pa.getZ(i);
      nor[o * 3] = na.getX(i); nor[o * 3 + 1] = na.getY(i); nor[o * 3 + 2] = na.getZ(i);
      col[o * 3] = ca.getX(i); col[o * 3 + 1] = ca.getY(i); col[o * 3 + 2] = ca.getZ(i);
      o++;
    }
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
};

// ---------------------------------------------------------------------------- new tree species

/** Broadleaf tree variants (near and far LOD). Canopy base colour is neutral so instance tints work. */
export const buildBroadleafGeometry = (lod: 'near' | 'far', variant: number): THREE.BufferGeometry => {
  const near = lod === 'near';
  const trunk: RGB = [0.33, 0.25, 0.18];
  const leaf: RGB = [0.7, 0.78, 0.6];
  const parts: THREE.BufferGeometry[] = [];
  const h = 3.1 + (variant % 2) * 0.4;
  parts.push(part(new THREE.CylinderGeometry(0.15, 0.27, h, near ? 6 : 4), trunk, 0, h / 2, 0));
  const blobs: [number, number, number, number][] = variant === 1
    ? [[0, 4.6, 0, 1.75], [0.55, 5.6, 0.2, 1.35], [-0.4, 5.2, -0.45, 1.25], [0.1, 6.5, 0.1, 1.05]]
    : variant === 2
      ? [[0, 4.3, 0.1, 2.05], [-0.9, 4.8, 0.3, 1.4], [0.85, 4.7, -0.3, 1.35], [0, 5.5, -0.1, 1.45]]
      : [[0.1, 4.4, 0, 1.85], [-0.65, 5.1, 0.35, 1.35], [0.6, 5.2, -0.4, 1.3], [0.15, 6.0, 0.1, 1.05]];
  for (const [x, y, z, r] of blobs) {
    const shade = 0.86 + ((x * 7 + y * 3 + z * 5) % 0.24);
    parts.push(part(new THREE.IcosahedronGeometry(r, near ? 1 : 0), [leaf[0] * shade, leaf[1] * shade, leaf[2] * shade], x, y, z, 0, x, 0, 1, 0.82, 1));
  }
  return merge(parts);
};

/** Palm tree (coastal region): leaning trunk and drooping fronds. */
export const buildPalmGeometry = (lod: 'near' | 'far'): THREE.BufferGeometry => {
  const near = lod === 'near';
  const trunk: RGB = [0.42, 0.34, 0.24];
  const frond: RGB = [0.78, 0.86, 0.62];
  const parts: THREE.BufferGeometry[] = [];
  const segs = near ? 5 : 2;
  const segH = 4.8 / segs;
  for (let i = 0; i < segs; i++) {
    const lean = 0.12 * i;
    parts.push(part(new THREE.CylinderGeometry(0.17 - i * 0.012, 0.22 - i * 0.012, segH, near ? 6 : 4), trunk, lean * i * 0.55, segH * (i + 0.5), lean * i * 0.35, 0, 0, -0.06 * i));
  }
  const topX = 0.12 * segs * 0.55;
  const topZ = 0.12 * segs * 0.35;
  const fronds = near ? 7 : 5;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + 0.3;
    const blade = new THREE.ConeGeometry(0.34, 2.7, near ? 4 : 3, 1, true);
    parts.push(part(blade, frond, topX + Math.cos(a) * 1.05, 4.85, topZ + Math.sin(a) * 1.05, Math.PI / 2 - 0.35, 0, -a, 0.55, 1, 1));
  }
  return merge(parts);
};

export const buildCraneGeometry = (): THREE.BufferGeometry => {
  const steel: RGB = [0.62, 0.5, 0.22];
  const dark: RGB = [0.3, 0.32, 0.35];
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, c: RGB): THREE.BufferGeometry =>
    part(new THREE.BoxGeometry(sx, sy, sz), c, x, y, z);
  return merge([
    box(-5.2, 4.5, 0, 0.9, 9, 0.9, steel), box(5.2, 4.5, 0, 0.9, 9, 0.9, steel),
    box(0, 9.2, 0, 13, 0.9, 1.0, steel), box(0, 12.4, 0, 11, 0.6, 0.8, steel),
    box(-3.8, 10.8, 0, 0.45, 2.6, 0.45, steel), box(3.8, 10.8, 0, 0.45, 2.6, 0.45, steel),
    box(0, 10.85, 0, 7.6, 0.3, 0.5, steel), box(7.4, 14.4, 0, 0.5, 10.4, 0.5, steel),
    box(-2.5, 14.8, 0, 2.6, 2.2, 2.4, dark), box(0, 14.4, 0, 13, 0.45, 0.6, steel),
    box(7.4, 8.8, 0, 0.25, 2.2, 0.25, dark),
  ]);
};

const neonTexture = (): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0d1118';
  ctx.fillRect(0, 0, c.width, c.height);
  let s = 1337;
  const rnd = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 6; x++) {
      const on = rnd() < 0.46;
      const warm = rnd();
      ctx.fillStyle = on ? (warm < 0.55 ? '#ffd9a0' : warm < 0.8 ? '#ffe9c8' : '#a8d8ff') : '#151c26';
      ctx.fillRect(4 + x * 20 + 2, 5 + y * 15 + 3, 15, 9);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 3);
  return t;
};

/** Shared geometry / material pool for one RoadWorld instance (disposed with it). */
export class RegionAssets {
  readonly broadleafNear: THREE.BufferGeometry[];
  readonly broadleafFar: THREE.BufferGeometry[];
  readonly palmNear: THREE.BufferGeometry;
  readonly palmFar: THREE.BufferGeometry;
  readonly treeMat: THREE.MeshStandardMaterial;
  readonly craneGeo: THREE.BufferGeometry;
  readonly boxGeo: THREE.BoxGeometry;
  private readonly buildingMat: THREE.MeshStandardMaterial;
  private readonly neonMat: THREE.MeshBasicMaterial;
  private readonly containerMat: THREE.MeshStandardMaterial;
  private readonly warehouseMat: THREE.MeshStandardMaterial;
  private readonly steelMat: THREE.MeshStandardMaterial;
  private readonly tunnelMat: THREE.MeshStandardMaterial;
  private readonly tunnelLightMat: THREE.MeshStandardMaterial;
  private readonly portalMat: THREE.MeshStandardMaterial;
  private readonly windowTex: THREE.CanvasTexture | null;

  constructor() {
    this.broadleafNear = [0, 1, 2].map((v) => buildBroadleafGeometry('near', v));
    this.broadleafFar = [0, 1, 2].map((v) => buildBroadleafGeometry('far', v));
    this.palmNear = buildPalmGeometry('near');
    this.palmFar = buildPalmGeometry('far');
    this.treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, envMapIntensity: 0.3, side: THREE.DoubleSide });
    this.craneGeo = buildCraneGeometry();
    this.boxGeo = new THREE.BoxGeometry(1, 1, 1);
    // City window texture is only created when a city region is actually built.
    const city = typeof document !== 'undefined' && typeof localStorage !== 'undefined';
    const hasCity = typeof document !== 'undefined' && document.createElement !== undefined;
    void city;
    this.windowTex = hasCity ? neonTexture() : null;
    this.buildingMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.82, metalness: 0.08,
      ...(this.windowTex ? { map: this.windowTex, emissiveMap: this.windowTex, emissive: new THREE.Color(1, 0.86, 0.66), emissiveIntensity: 1.25 } : {}),
    });
    this.neonMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.containerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.35, envMapIntensity: 0.6 });
    this.warehouseMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.25, envMapIntensity: 0.5 });
    this.steelMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.55, metalness: 0.55, envMapIntensity: 0.6 });
    this.tunnelMat = new THREE.MeshStandardMaterial({ color: 0x565b61, roughness: 0.88, metalness: 0.04, envMapIntensity: 0.25, side: THREE.DoubleSide });
    this.tunnelLightMat = new THREE.MeshStandardMaterial({ color: 0xfff4dc, emissive: 0xffdf9e, emissiveIntensity: 2.6, roughness: 0.3 });
    this.portalMat = new THREE.MeshStandardMaterial({ color: 0x8d9298, roughness: 0.8, metalness: 0.08 });
  }

  dispose(): void {
    for (const g of [...this.broadleafNear, ...this.broadleafFar, this.palmNear, this.palmFar, this.craneGeo, this.boxGeo]) g.dispose();
    this.treeMat.dispose();
    this.buildingMat.dispose();
    this.neonMat.dispose();
    this.containerMat.dispose();
    this.warehouseMat.dispose();
    this.steelMat.dispose();
    this.tunnelMat.dispose();
    this.tunnelLightMat.dispose();
    this.portalMat.dispose();
    this.windowTex?.dispose();
  }

  /**
   * Add region structures for one chunk. Buildings/containers/cranes stay clear of the carriageway
   * (lateral offset >= halfWidth + 4.5 m) and are instanced (one draw call per structure type).
   */
  buildStructures(region: RegionDef, path: RoadPath, hw: number, index: number, s0: number, s1: number, heightAt: (s: number, d: number) => number, group: THREE.Group): void {
    if (region.structures === 'none') return;
    const rng = new Rng(region.seed + index * 7919 + 9001);
    const frame = createRoadFrame();
    const up = new THREE.Vector3(0, 1, 0);
    const place = (s: number, d: number, y: number, heading: number, sx: number, sy: number, sz: number): THREE.Matrix4 => {
      path.frameAt(s, frame);
      const q = new THREE.Quaternion().setFromAxisAngle(up, heading);
      return new THREE.Matrix4().compose(
        new THREE.Vector3(frame.x + frame.rx * d, y, frame.z + frame.rz * d), q, new THREE.Vector3(sx, sy, sz),
      );
    };
    if (region.structures === 'city') {
      const mats: THREE.Matrix4[] = [];
      const cols: THREE.Color[] = [];
      const neons: THREE.Matrix4[] = [];
      const neonCols: THREE.Color[] = [];
      const facade = [0x6f7b8c, 0x4b5563, 0x8b8178, 0x59636e, 0x7b8794, 0x3f4a58, 0x8f8a96];
      const neon = [0xff4fa3, 0x4fe3ff, 0xffc14f, 0xa66bff, 0x59ffa8, 0xff5c4f];
      for (let s = Math.ceil((s0 + 6) / 15) * 15; s < s1 - 6; s += 15) {
        if (inTunnel(region, s)) continue;
        for (const side of [-1, 1] as (-1 | 1)[]) {
          if (!rng.chance(0.84)) continue;
          const w = rng.range(8, 15);
          const depth = rng.range(9, 18);
          const h = rng.range(10, 46) + (rng.chance(0.18) ? 18 : 0);
          const d = side * (hw + 4.5 + w / 2 + rng.next() * 9);
          const gy = heightAt(s, d);
          const jitterS = s + rng.range(-4, 4);
          mats.push(place(jitterS, d, gy + h / 2 - 0.8, frame.heading, w, h, depth));
          const c = new THREE.Color(facade[rng.int(0, facade.length - 1)]);
          c.multiplyScalar(rng.range(0.75, 1.1));
          cols.push(c);
          // Neon sign facing the road at street level.
          const nd = side * (hw + 4.2);
          neons.push(place(jitterS, nd, gy + rng.range(5.5, 9.5), frame.heading, 0.22, rng.range(0.6, 1.3), rng.range(4, 8)));
          neonCols.push(new THREE.Color(neon[rng.int(0, neon.length - 1)]));
        }
      }
      const addInst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], colors: THREE.Color[]): void => {
        if (!list.length) return;
        const inst = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach((m, i) => { inst.setMatrixAt(i, m); inst.setColorAt(i, colors[i]); });
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        group.add(inst);
      };
      addInst(this.boxGeo, this.buildingMat, mats, cols);
      addInst(this.boxGeo, this.neonMat, neons, neonCols);
      return;
    }
    // Port: container stacks, warehouses and gantry cranes.
    const containMats: THREE.Matrix4[] = [];
    const containCols: THREE.Color[] = [];
    const palette = [0xc23b2e, 0x2f6e9e, 0x2f8f5b, 0xd1a12a, 0x8a4fa8, 0xc9c5bb, 0x3a4550, 0xb85c25];
    for (let s = Math.ceil((s0 + 6) / 13) * 13; s < s1 - 6; s += 13) {
      for (const side of [-1, 1] as (-1 | 1)[]) {
        if (!rng.chance(0.7)) continue;
        const d = side * (hw + 7.5 + rng.next() * 22);
        const gy = heightAt(s, d);
        const stack = rng.int(1, 3);
        for (let k = 0; k < stack; k++) {
          containMats.push(place(s + rng.range(-2, 2), d + rng.range(-0.6, 0.6), gy + 1.3 + k * 2.62, frame.heading + rng.range(-0.06, 0.06), 2.44, 2.58, 6.05));
          containCols.push(new THREE.Color(palette[rng.int(0, palette.length - 1)]));
        }
      }
    }
    if (containMats.length) {
      const inst = new THREE.InstancedMesh(this.boxGeo, this.containerMat, containMats.length);
      containMats.forEach((m, i) => { inst.setMatrixAt(i, m); inst.setColorAt(i, containCols[i]); });
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.castShadow = true; inst.receiveShadow = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }
    const whMats: THREE.Matrix4[] = [];
    const whCols: THREE.Color[] = [];
    for (let s = Math.ceil((s0 + 40) / 120) * 120; s < s1 - 10; s += 120) {
      if (!rng.chance(0.75)) continue;
      const side: -1 | 1 = rng.chance(0.5) ? 1 : -1;
      const d = side * (hw + 21 + rng.next() * 7);
      const gy = heightAt(s, d);
      whMats.push(place(s, d, gy + 3.7, frame.heading, 13, 7.6, 26));
      whCols.push(new THREE.Color(rng.chance(0.5) ? 0x7f8a94 : 0x9a8f7d));
    }
    if (whMats.length) {
      const inst = new THREE.InstancedMesh(this.boxGeo, this.warehouseMat, whMats.length);
      whMats.forEach((m, i) => { inst.setMatrixAt(i, m); inst.setColorAt(i, whCols[i]); });
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.castShadow = true; inst.receiveShadow = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }
    const craneMats: THREE.Matrix4[] = [];
    for (let s = Math.ceil((s0 + 90) / 230) * 230; s < s1 - 20; s += 230) {
      const side: -1 | 1 = rng.chance(0.5) ? 1 : -1;
      const d = side * (hw + 12);
      craneMats.push(place(s, d, heightAt(s, d) - 0.2, frame.heading + (side < 0 ? Math.PI : 0), 1, 1, 1));
    }
    if (craneMats.length) {
      const inst = new THREE.InstancedMesh(this.craneGeo, this.steelMat, craneMats.length);
      craneMats.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }
  }

  /** Build tunnel shell, ceiling lights and portal frames for the part of a tunnel inside [s0, s1]. */
  buildTunnel(path: RoadPath, hw: number, start: number, end: number, s0: number, s1: number, group: THREE.Group): void {
    const a = Math.max(s0, start);
    const b = Math.min(s1, end);
    if (b - a < 2) return;
    const frame = createRoadFrame();
    const step = 4;
    const rows = Math.max(2, Math.ceil((b - a) / step) + 1);
    const wallX = hw + 1.2;
    const profile: [number, number][] = [];
    profile.push([-wallX, 0], [-wallX, 2.2]);
    const arch = 8;
    for (let i = 0; i <= arch; i++) {
      const th = Math.PI - (i / arch) * Math.PI;
      profile.push([Math.cos(th) * wallX, 2.2 + Math.sin(th) * wallX * 0.62]);
    }
    profile.push([wallX, 2.2], [wallX, 0]);
    const cols = profile.length;
    const pos = new Float32Array(rows * cols * 3);
    const idx: number[] = [];
    for (let r = 0; r < rows; r++) {
      const s = Math.min(b, a + r * step);
      path.frameAt(s, frame);
      for (let c = 0; c < cols; c++) {
        const [d, y] = profile[c];
        const o = (r * cols + c) * 3;
        pos[o] = frame.x + frame.rx * d;
        pos[o + 1] = frame.y + y;
        pos[o + 2] = frame.z + frame.rz * d;
      }
      if (r > 0) {
        for (let c = 0; c < cols - 1; c++) {
          const a0 = (r - 1) * cols + c, a1 = a0 + 1, b0 = r * cols + c, b1 = b0 + 1;
          idx.push(a0, a1, b0, a1, b1, b0);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const shell = new THREE.Mesh(g, this.tunnelMat);
    shell.name = 'tunnel-shell';
    group.add(shell);

    // Ceiling light strips every 10 m.
    const lightMats: THREE.Matrix4[] = [];
    const ceilingY = 2.2 + wallX * 0.62 - 0.18;
    for (let s = Math.ceil(a / 10) * 10; s <= b; s += 10) {
      if (s < a + 1) s += 1;
      path.frameAt(Math.min(s, b), frame);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), frame.heading);
      lightMats.push(new THREE.Matrix4().compose(new THREE.Vector3(frame.x, frame.y + ceilingY, frame.z), q, new THREE.Vector3(0.55, 0.09, 2.4)));
    }
    if (lightMats.length) {
      const lg = new THREE.BoxGeometry(1, 1, 1);
      const inst = new THREE.InstancedMesh(lg, this.tunnelLightMat, lightMats.length);
      lightMats.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }
    // Portal frames at the open ends inside this chunk.
    for (const ps of [start, end]) {
      if (ps < s0 - 1 || ps > s1 + 1) continue;
      path.frameAt(clamp(ps, 0, path.length - 0.01), frame);
      const portal = new THREE.Group();
      const pillarGeo = new THREE.BoxGeometry(0.9, 4.3, 1.1);
      const beamGeo = new THREE.BoxGeometry(wallX * 2 + 1.9, 1.1, 1.1);
      const l = new THREE.Mesh(pillarGeo, this.portalMat); l.position.set(-(wallX + 0.45), 2.15, 0);
      const r = new THREE.Mesh(pillarGeo, this.portalMat); r.position.set(wallX + 0.45, 2.15, 0);
      const top = new THREE.Mesh(beamGeo, this.portalMat); top.position.set(0, 4.2, 0);
      portal.add(l, r, top);
      portal.position.set(frame.x, frame.y, frame.z);
      portal.rotation.y = frame.heading;
      group.add(portal);
    }
  }
}
