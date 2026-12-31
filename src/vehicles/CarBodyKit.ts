import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { VehicleSpec } from '../config/vehicles';
import { lerp, smoothstep } from '../core/math';

export interface BodyKey {
  z: number;
  yb: number;
  yt: number;
  ws: number;
  bs: number;
  ti: number;
  cr: number;
}

export interface CabinDef {
  zWsBase: number;
  zRoofFront: number;
  zRoofRear: number;
  zRwBase: number;
  roofH: number;
  roofHalfFactor: number;
  bPillars: number[];
  cPillarWidth: number;
  aPillarWidth: number;
  mirrorZ: number;
  seatZ: number;
}

export interface StyleDef {
  keys: BodyKey[];
  flares: 'paint' | 'plastic';
  cabin: CabinDef;
  doorSeams: number[];
  handles: number[];
  accentHex: number;
}

export const K = (z: number, yb: number, yt: number, ws: number, bs: number, ti: number, cr: number): BodyKey => ({ z, yb, yt, ws, bs, ti, cr });

export const STYLES: Record<string, StyleDef> = {
  rally_sedan: {
    keys: [
      K(-2.28, 0.34, 0.66, 0.74, 0.88, 0.84, 0.012),
      K(-2.14, 0.28, 0.82, 0.9, 0.9, 0.86, 0.018),
      K(-1.86, 0.24, 0.93, 0.98, 0.9, 0.88, 0.022),
      K(-1.55, 0.23, 0.975, 1.0, 0.9, 0.88, 0.024),
      K(-1.32, 0.23, 0.995, 1.0, 0.9, 0.88, 0.026),
      K(-0.82, 0.23, 1.02, 0.975, 0.91, 0.88, 0.026),
      K(-0.45, 0.23, 1.03, 0.985, 0.91, 0.87, 0.026),
      K(0.25, 0.23, 1.03, 1.0, 0.91, 0.87, 0.026),
      K(0.85, 0.23, 1.03, 1.0, 0.91, 0.87, 0.026),
      K(1.32, 0.24, 1.035, 1.01, 0.91, 0.87, 0.028),
      K(1.82, 0.27, 1.01, 0.985, 0.92, 0.88, 0.026),
      K(2.12, 0.31, 0.94, 0.94, 0.92, 0.86, 0.02),
      K(2.28, 0.37, 0.82, 0.8, 0.9, 0.84, 0.012),
    ],
    flares: 'paint',
    cabin: {
      zWsBase: -0.8, zRoofFront: 0.04, zRoofRear: 1.04, zRwBase: 1.72, roofH: 1.42,
      roofHalfFactor: 0.655, bPillars: [0.38], cPillarWidth: 0.16, aPillarWidth: 0.085, mirrorZ: -0.52, seatZ: 0.54,
    },
    doorSeams: [-0.6, 0.38, 1.02],
    handles: [0.2, 0.86],
    accentHex: 0xd6541b,
  },
  coupe: {
    keys: [
      K(-2.17, 0.32, 0.68, 0.8, 0.9, 0.9, 0.012),
      K(-2.02, 0.26, 0.82, 0.94, 0.92, 0.91, 0.016),
      K(-1.72, 0.23, 0.9, 1.0, 0.93, 0.92, 0.018),
      K(-1.27, 0.22, 0.925, 1.0, 0.93, 0.92, 0.02),
      K(-0.7, 0.22, 0.94, 0.97, 0.93, 0.91, 0.022),
      K(-0.48, 0.22, 0.95, 0.98, 0.93, 0.91, 0.022),
      K(0.35, 0.22, 0.955, 1.0, 0.93, 0.91, 0.022),
      K(1.02, 0.22, 0.96, 1.0, 0.93, 0.91, 0.022),
      K(1.27, 0.23, 0.965, 1.005, 0.93, 0.91, 0.022),
      K(1.86, 0.25, 0.95, 0.98, 0.93, 0.91, 0.02),
      K(2.06, 0.28, 0.9, 0.95, 0.93, 0.9, 0.016),
      K(2.17, 0.34, 0.8, 0.84, 0.92, 0.88, 0.01),
    ],
    flares: 'plastic',
    cabin: {
      zWsBase: -0.5, zRoofFront: 0.22, zRoofRear: 0.88, zRwBase: 1.48, roofH: 1.33,
      roofHalfFactor: 0.69, bPillars: [0.5], cPillarWidth: 0.21, aPillarWidth: 0.08, mirrorZ: -0.24, seatZ: 0.64,
    },
    doorSeams: [-0.36, 0.62],
    handles: [0.44],
    accentHex: 0xb08a55,
  },
  hatch: {
    keys: [
      K(-2.03, 0.33, 0.68, 0.78, 0.89, 0.86, 0.012),
      K(-1.9, 0.27, 0.82, 0.93, 0.9, 0.87, 0.018),
      K(-1.62, 0.24, 0.92, 0.99, 0.9, 0.88, 0.022),
      K(-1.28, 0.23, 0.965, 1.0, 0.9, 0.88, 0.024),
      K(-0.86, 0.23, 0.995, 0.98, 0.91, 0.88, 0.024),
      K(-0.7, 0.23, 1.005, 0.985, 0.91, 0.88, 0.025),
      K(0.2, 0.23, 1.01, 1.0, 0.91, 0.88, 0.025),
      K(0.8, 0.23, 1.015, 1.0, 0.91, 0.88, 0.025),
      K(1.28, 0.24, 1.025, 1.005, 0.91, 0.88, 0.026),
      K(1.72, 0.26, 1.02, 0.99, 0.92, 0.88, 0.022),
      K(1.93, 0.3, 0.94, 0.93, 0.92, 0.86, 0.016),
      K(2.03, 0.35, 0.82, 0.82, 0.9, 0.84, 0.012),
    ],
    flares: 'paint',
    cabin: {
      zWsBase: -0.72, zRoofFront: -0.02, zRoofRear: 0.98, zRwBase: 1.8, roofH: 1.45,
      roofHalfFactor: 0.665, bPillars: [0.28], cPillarWidth: 0.17, aPillarWidth: 0.08, mirrorZ: -0.44, seatZ: 0.5,
    },
    doorSeams: [-0.56, 0.28, 0.96],
    handles: [0.12, 0.82],
    accentHex: 0xd9dde2,
  },
};

export const styleOf = (spec: VehicleSpec): StyleDef => STYLES[spec.bodyStyle] ?? STYLES.rally_sedan;

export const keyAt = (keys: BodyKey[], z: number): BodyKey => {
  if (z <= keys[0].z) return keys[0];
  const last = keys[keys.length - 1];
  if (z >= last.z) return last;
  for (let i = 1; i < keys.length; i++) {
    if (z <= keys[i].z) {
      const a = keys[i - 1];
      const b = keys[i];
      const t = smoothstep(a.z, b.z, z);
      return {
        z, yb: lerp(a.yb, b.yb, t), yt: lerp(a.yt, b.yt, t), ws: lerp(a.ws, b.ws, t),
        bs: lerp(a.bs, b.bs, t), ti: lerp(a.ti, b.ti, t), cr: lerp(a.cr, b.cr, t),
      };
    }
  }
  return last;
};

// ---------------------------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------------------------

export type Bucket = THREE.BufferGeometry[];
export const _m4 = new THREE.Matrix4();
export const _e = new THREE.Euler();
export const _q = new THREE.Quaternion();
export const _v = new THREE.Vector3();

export const prep = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
  const ng = g.index ? g.toNonIndexed() : g;
  if (!ng.getAttribute('normal')) ng.computeVertexNormals();
  const count = ng.getAttribute('position').count;
  if (!ng.getAttribute('uv')) ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  for (const key of Object.keys(ng.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') ng.deleteAttribute(key);
  }
  return ng;
};

export const place = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry => {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _m4.compose(_v.set(x, y, z), _q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(_m4);
  return g;
};

export const rb = (b: Bucket, w: number, h: number, d: number, x: number, y: number, z: number, rad = 0.04, rx = 0, ry = 0, rz = 0, seg = 2): void => {
  const r = Math.max(0.002, Math.min(rad, Math.min(w, h, d) / 2 - 0.002));
  const g = new RoundedBoxGeometry(w, h, d, seg, r);
  b.push(prep(place(g, x, y, z, rx, ry, rz)));
};

export const bx = (b: Bucket, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void => {
  const g = new THREE.BoxGeometry(w, h, d);
  b.push(prep(place(g, x, y, z, rx, ry, rz)));
};

export const cyl = (b: Bucket, rTop: number, rBot: number, h: number, seg: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, open = false): void => {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
  b.push(prep(place(g, x, y, z, rx, ry, rz)));
};

export const beam = (b: Bucket, ax: number, ay: number, az: number, px: number, py: number, pz: number, w: number, h: number): void => {
  const dir = new THREE.Vector3(px - ax, py - ay, pz - az);
  const len = dir.length();
  const g = new THREE.BoxGeometry(w, h, len);
  _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
  _m4.compose(new THREE.Vector3((ax + px) / 2, (ay + py) / 2, (az + pz) / 2), _q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(_m4);
  b.push(prep(g));
};

export const torus = (b: Bucket, R: number, tube: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z', seg = 24, tubeSeg = 8, rx = 0, ry = 0, rz = 0): void => {
  const g = new THREE.TorusGeometry(R, tube, tubeSeg, seg);
  if (axis === 'x') g.rotateY(Math.PI / 2);
  else if (axis === 'y') g.rotateX(Math.PI / 2);
  b.push(prep(place(g, x, y, z, rx, ry, rz)));
};

export const finish = (geos: Bucket, mat: THREE.Material, parent: THREE.Object3D, cast = true, receive = true, name = ''): THREE.Mesh | null => {
  if (!geos.length) return null;
  const merged = mergeGeometries(geos, false);
  if (!merged) return null;
  merged.computeBoundingSphere();
  const mesh = new THREE.Mesh(merged, mat);
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
};

// ---------------------------------------------------------------------------------------------
// Shared canvas textures (plates, sidewall lettering, tire tread bump)
// ---------------------------------------------------------------------------------------------

export const makePlate = (text: string): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 56;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#eef0f1'; ctx.fillRect(0, 0, 256, 56);
  ctx.strokeStyle = '#171a1e'; ctx.lineWidth = 5; ctx.strokeRect(4, 4, 248, 48);
  ctx.fillStyle = '#171a1e'; ctx.fillRect(0, 0, 26, 56);
  ctx.fillStyle = '#f05a1c'; ctx.fillRect(26, 0, 7, 56);
  ctx.fillStyle = '#14181c';
  ctx.font = '900 32px "Arial Black", Impact, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 144, 30);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
};

let tireBumpTex: THREE.CanvasTexture | null = null;
/** Directional winter tire tread: circumferential grooves, staggered blocks and sipes. */
export const getTireBump = (): THREE.CanvasTexture => {
  if (tireBumpTex) return tireBumpTex;
  const W = 512, H = 128;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  // Sidewall baseline (v near 0 and 1) with faint radial ribs.
  ctx.fillStyle = '#787878'; ctx.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 6) { ctx.fillStyle = '#6a6a6a'; ctx.fillRect(x, 0, 2, 24); ctx.fillRect(x, H - 24, 2, 24); }
  // Tread band (v 0.2..0.8) with a 4-rib block pattern.
  const top = 26, bot = H - 26;
  ctx.fillStyle = '#9a9a9a'; ctx.fillRect(0, top, W, bot - top);
  // Circumferential grooves.
  ctx.fillStyle = '#1e1e1e';
  for (const gy of [top + 4, 48, 64, 80, bot - 8]) ctx.fillRect(0, gy, W, 4);
  // Staggered tread blocks and lateral sipes.
  const block = 16;
  for (let row = 0; row < 4; row++) {
    const y0 = top + 10 + row * 16;
    ctx.fillStyle = row % 2 === 0 ? '#c2c2c2' : '#b0b0b0';
    ctx.fillRect(0, y0, W, 12);
    ctx.fillStyle = '#242424';
    const off = row % 2 === 0 ? 0 : block / 2;
    for (let x = off; x < W; x += block) {
      ctx.fillRect(x, y0, 4, 12);
      if (row === 1 || row === 2) ctx.fillRect(x + 8, y0, 2, 12);
    }
  }
  // Stud pins on the shoulder blocks.
  ctx.fillStyle = '#f0f0f0';
  for (let x = 6; x < W; x += 32) { ctx.fillRect(x, top + 1, 3, 3); ctx.fillRect(x + 16, bot - 4, 3, 3); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  tireBumpTex = t;
  return t;
};

let rotorBumpTex: THREE.CanvasTexture | null = null;
/** Drilled and slotted brake rotor face (greyscale height map for the spinning disc). */
export const getRotorBump = (): THREE.CanvasTexture => {
  if (rotorBumpTex) return rotorBumpTex;
  const n = 256;
  const c = document.createElement('canvas');
  c.width = n; c.height = n;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#b4b4b4'; ctx.fillRect(0, 0, n, n);
  // Faint concentric machining lines.
  for (let r = 18; r < 124; r += 3) {
    ctx.strokeStyle = r % 6 === 0 ? 'rgba(70,70,70,0.35)' : 'rgba(235,235,235,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(n / 2, n / 2, r, 0, Math.PI * 2); ctx.stroke();
  }
  // Curved cooling slots.
  ctx.strokeStyle = '#2a2a2a';
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2;
    for (const r0 of [56, 86]) {
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let k = 0; k <= 10; k++) {
        const a = a0 + k * 0.035;
        const r = r0 + k * 1.8;
        const x = n / 2 + Math.cos(a) * r, y = n / 2 + Math.sin(a) * r;
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  // Cross-drilled holes between the slots.
  ctx.fillStyle = '#1c1c1c';
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) / 24) * Math.PI * 2;
    for (const r of [70, 100]) {
      ctx.beginPath();
      ctx.arc(n / 2 + Math.cos(a) * r, n / 2 + Math.sin(a) * r, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  rotorBumpTex = t;
  return t;
};

let sidewallTexCache: { key: string; tex: THREE.CanvasTexture } | null = null;
export const getSidewallTex = (brand: string, radius: number): THREE.CanvasTexture => {
  const key = `${brand}-${radius}`;
  if (sidewallTexCache && sidewallTexCache.key === key) return sidewallTexCache.tex;
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 48;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 1024, 48);
  ctx.fillStyle = 'rgba(225,230,235,0.62)';
  ctx.font = 'italic 700 19px Arial, sans-serif';
  ctx.textBaseline = 'middle';
  const txt = `${brand}  ·  WINTER RALLY  ·  `;
  ctx.fillText(txt, 6, 25);
  ctx.fillText(txt, 518, 25);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.wrapS = THREE.RepeatWrapping;
  if (sidewallTexCache) sidewallTexCache.tex.dispose();
  sidewallTexCache = { key, tex: t };
  return t;
};

// ---------------------------------------------------------------------------------------------
// Wheel builder
// ---------------------------------------------------------------------------------------------

export interface WheelBuild {
  pivot: THREE.Group;
  spin: THREE.Group;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  /** Brake disc material (NIVORUN 5.1: emissive glow under sustained hard braking). */
  discMat: THREE.MeshStandardMaterial;
}

export const SIGNATURE_TEXT: Record<string, string> = { 'vargen-r7': 'VARGEN', 'fjelldal-240': 'FJELLDAL', 'nordkapp-s': 'NORDKAPP' };

export const buildWheel = (
  spec: VehicleSpec, styleId: string, colorHex: number, metalness: number, roughness: number, side: number, caliperColor: number,
): WheelBuild => {
  const pivot = new THREE.Group();
  const spin = new THREE.Group();
  pivot.add(spin);
  const R = spec.wheelRadius, rimR = spec.rimRadius, w = spec.tireWidth;
  const out = side;
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x121315, roughness: 0.84, metalness: 0.0, bumpMap: getTireBump(), bumpScale: 0.045, envMapIntensity: 0.42,
  });
  materials.push(tireMat);
  const rimMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness, metalness, envMapIntensity: 1.45 });
  materials.push(rimMat);
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0x16191d, roughness: 0.42, metalness: 0.85, envMapIntensity: 0.8, side: THREE.DoubleSide });
  materials.push(barrelMat);
  const discMat = new THREE.MeshStandardMaterial({
    color: 0x9aa1a8, roughness: 0.3, metalness: 0.95, envMapIntensity: 1.2,
    bumpMap: getRotorBump(), bumpScale: 1.4,
  });
  materials.push(discMat);
  const caliperMat = new THREE.MeshStandardMaterial({ color: caliperColor, roughness: 0.4, metalness: 0.3, envMapIntensity: 0.7 });
  materials.push(caliperMat);
  const boltMat = new THREE.MeshStandardMaterial({ color: 0xc6ccd2, roughness: 0.18, metalness: 1.0, envMapIntensity: 1.6 });
  materials.push(boltMat);

  // --- tire: lathe profile around the X axis with rounded shoulders and a sidewall bulge
  const sidewallH = R - rimR;
  const profile: [number, number][] = [
    [rimR + 0.004, -w * 0.43], [rimR + 0.012, -w * 0.47], [rimR + sidewallH * 0.38, -w * 0.505],
    [rimR + sidewallH * 0.74, -w * 0.5], [R - 0.03, -w * 0.475], [R - 0.009, -w * 0.41],
    [R, -w * 0.3], [R + 0.001, -w * 0.08], [R + 0.001, w * 0.08], [R, w * 0.3],
    [R - 0.009, w * 0.41], [R - 0.03, w * 0.475], [rimR + sidewallH * 0.74, w * 0.5],
    [rimR + sidewallH * 0.38, w * 0.505], [rimR + 0.012, w * 0.47], [rimR + 0.004, w * 0.43],
  ];
  const tireGeo = new THREE.LatheGeometry(profile.map(([r, a]) => new THREE.Vector2(r, a)), 44);
  tireGeo.rotateZ(Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spin.add(tireMesh);
  geometries.push(tireGeo);

  // --- sidewall lettering ring (outer face only)
  {
    const inner = rimR + sidewallH * 0.34, outer = rimR + sidewallH * 0.66;
    const xoff = out * (w * 0.502);
    const n = 48;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      pos.push(xoff, ca * inner, sa * inner, xoff, ca * outer, sa * outer);
      uv.push((i / n) * 2, 0, (i / n) * 2, 1);
      if (i > 0) {
        const b = (i - 1) * 2;
        idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    sg.setIndex(idx);
    sg.computeVertexNormals();
    const st = new THREE.MeshStandardMaterial({
      map: getSidewallTex(SIGNATURE_TEXT[spec.id] ?? 'NIVORUN', R), transparent: true, depthWrite: false,
      roughness: 0.85, metalness: 0.0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2,
    });
    materials.push(st);
    geometries.push(sg);
    spin.add(new THREE.Mesh(sg, st));
  }

  // --- rim barrel + outer lip
  const barrel = new THREE.CylinderGeometry(rimR - 0.004, rimR - 0.004, w * 0.84, 32, 1, true);
  barrel.rotateZ(Math.PI / 2);
  const barrelMesh = new THREE.Mesh(barrel, barrelMat);
  barrelMesh.castShadow = false;
  spin.add(barrelMesh);
  geometries.push(barrel);

  const style = spec.wheelStyles.some((s) => s.id === styleId) ? styleId : spec.wheelStyles[0].id;
  const rim: Bucket = [];
  const faceX = out * (w * 0.3);
  torus(rim, rimR - 0.006, style === 'dish' ? 0.024 : 0.017, out * (w * 0.43), 0, 0, 'x', 36, 8);

  // Hub + lug nuts shared by every style.
  const addHub = (x: number): void => {
    cyl(rim, 0.065, 0.072, 0.055, 22, x, 0, 0, 0, 0, Math.PI / 2);
    // Five lug nuts on the hub flange.
    const nuts: Bucket = [];
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + 0.31;
      const nb = new THREE.CylinderGeometry(0.011, 0.011, 0.02, 6);
      place(nb, x + out * 0.034, Math.cos(ang) * 0.052, Math.sin(ang) * 0.052, 0, 0, Math.PI / 2);
      nuts.push(prep(nb));
    }
    finish(nuts, boltMat, spin, false, false, 'lug-nuts');
  };

  if (style === 'five') {
    // Five tapered twin spokes.
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      for (const spread of [-0.13, 0.13]) {
        const len = rimR * 0.9;
        const g = new RoundedBoxGeometry(0.046, len, 0.072, 2, 0.018);
        place(g, faceX + out * 0.012, Math.cos(ang + spread) * (rimR * 0.46), Math.sin(ang + spread) * (rimR * 0.46), ang + spread, 0, 0);
        rim.push(prep(g));
      }
    }
    addHub(faceX + out * 0.022);
    cyl(rim, 0.03, 0.034, 0.03, 18, faceX + out * 0.055, 0, 0, 0, 0, Math.PI / 2);
  } else if (style === 'mesh') {
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      for (const off of [-0.11, 0.11]) {
        const len = rimR * 0.94;
        const g = new THREE.BoxGeometry(0.032, len, 0.045, 1, 2, 1);
        place(g, faceX, Math.cos(ang + off) * (rimR * 0.47), Math.sin(ang + off) * (rimR * 0.47), ang + off, 0, 0);
        rim.push(prep(g));
      }
    }
    addHub(faceX + out * 0.018);
    cyl(rim, 0.034, 0.038, 0.028, 18, faceX + out * 0.05, 0, 0, 0, 0, Math.PI / 2);
  } else if (style === 'aero') {
    // Turbofan aero wheel: dished cover with five swept blades.
    const disc = new THREE.CylinderGeometry(rimR * 0.88, rimR * 0.8, 0.022, 36);
    place(disc, faceX - out * 0.006, 0, 0, 0, 0, Math.PI / 2);
    rim.push(prep(disc));
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + 0.2;
      const g = new RoundedBoxGeometry(0.04, rimR * 0.78, 0.085, 2, 0.02);
      place(g, faceX + out * 0.03, Math.cos(ang + 0.16) * (rimR * 0.47), Math.sin(ang + 0.16) * (rimR * 0.47), ang + 0.16, 0, 0);
      rim.push(prep(g));
    }
    addHub(faceX + out * 0.014);
    torus(rim, 0.072, 0.01, faceX + out * 0.034, 0, 0, 'x', 24, 6);
    cyl(rim, 0.026, 0.03, 0.028, 16, faceX + out * 0.046, 0, 0, 0, 0, Math.PI / 2);
  } else if (style === 'dish') {
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const len = rimR * 1.08;
      const g = new RoundedBoxGeometry(0.07, len, 0.1, 2, 0.022);
      place(g, out * (w * 0.06), Math.cos(ang) * (rimR * 0.34), Math.sin(ang) * (rimR * 0.34), ang, 0, 0);
      rim.push(prep(g));
    }
    torus(rim, rimR * 0.9, 0.022, out * (w * 0.37), 0, 0, 'x', 36, 8);
    addHub(faceX + out * 0.02);
    cyl(rim, 0.034, 0.038, 0.03, 18, faceX + out * 0.05, 0, 0, 0, 0, Math.PI / 2);
  } else {
    // Classic pressed steel wheel with cooling slots.
    const disc = new THREE.CylinderGeometry(rimR * 0.9, rimR * 0.86, 0.04, 32);
    place(disc, faceX - out * 0.004, 0, 0, 0, 0, Math.PI / 2);
    rim.push(prep(disc));
    const holes: Bucket = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const h = new THREE.CylinderGeometry(0.022, 0.022, 0.05, 12);
      place(h, faceX + out * 0.022, Math.cos(ang) * rimR * 0.58, Math.sin(ang) * rimR * 0.58, 0, 0, Math.PI / 2);
      holes.push(prep(h));
    }
    finish(holes, barrelMat, spin, false, false, 'steel-holes');
    addHub(faceX + out * 0.02);
    const cap = new THREE.CylinderGeometry(0.066, 0.074, 0.035, 22);
    place(cap, faceX + out * 0.045, 0, 0, 0, 0, Math.PI / 2);
    finish([prep(cap)], boltMat, spin, false, false, 'center-cap');
  }
  const rimMesh = finish(rim, rimMat, spin, true, true, 'rim');
  if (rimMesh) rimMesh.castShadow = true;

  // --- brake disc spins with the wheel; caliper stays on the upright
  const disc: Bucket = [];
  cyl(disc, rimR * 0.7, rimR * 0.7, 0.022, 32, out * (w * 0.03), 0, 0, 0, 0, Math.PI / 2);
  cyl(disc, rimR * 0.3, rimR * 0.34, 0.05, 20, out * (w * 0.03), 0, 0, 0, 0, Math.PI / 2);
  finish(disc, discMat, spin, false, false, 'brake-disc');
  const caliperGeo = new RoundedBoxGeometry(0.07, 0.17, 0.14, 2, 0.03);
  place(caliperGeo, out * (w * 0.09), rimR * 0.48, -rimR * 0.38, 0.6, 0, 0);
  const caliper = new THREE.Mesh(prep(caliperGeo), caliperMat);
  caliper.castShadow = false;
  pivot.add(caliper);
  geometries.push(caliperGeo);

  return { pivot, spin, geometries, materials, discMat };
};
