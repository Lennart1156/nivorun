import * as THREE from 'three';
import { Rng } from '../core/math';
import type { WorldMaterials } from './Textures';
import { box, cloneMat, colorize, merge, makeSignTexture, type SignKind } from './PropKit';

export { colorize, box, makeBannerTexture, makeSignTexture } from './PropKit';
export type { SignKind } from './PropKit';
export { buildGantry, buildBridge, buildMountainsGeometry, type GantryOptions } from './PropsWorld';

const _v = new THREE.Vector3();

/** Add a triangle directly into flat arrays (used by the pine generator). */
const pushTri = (
  pos: number[], col: number[], nrm: number[],
  ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number,
  r: number, g: number, b: number,
): void => {
  pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  _v.set(bx - ax, by - ay, bz - az);
  const ux = bx - ax, uy = by - ay, uz = bz - az;
  const vx = cx - ax, vy = cy - ay, vz = cz - az;
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  nx /= l; ny /= l; nz /= l;
  for (let k = 0; k < 3; k++) nrm.push(nx, ny, nz);
  for (let k = 0; k < 3; k++) col.push(r, g, b);
};

/** Builds an original snow-laden pine. `near` has many layered boughs, `far` is a low-poly silhouette. */
export const buildPineGeometry = (detail: 'near' | 'far'): THREE.BufferGeometry => {
  const pos: number[] = [];
  const col: number[] = [];
  const nrm: number[] = [];
  const near = detail === 'near';
  const tiers = near ? 7 : 3;
  const segs = near ? 10 : 6;

  // Trunk
  const tr = near ? 0.2 : 0.18;
  const th = near ? 4.6 : 6.0;
  const tsegs = near ? 6 : 4;
  const brown = [0.16, 0.105, 0.07];
  for (let i = 0; i < tsegs; i++) {
    const a0 = (i / tsegs) * Math.PI * 2;
    const a1 = ((i + 1) / tsegs) * Math.PI * 2;
    const x0 = Math.cos(a0) * tr, z0 = Math.sin(a0) * tr;
    const x1 = Math.cos(a1) * tr, z1 = Math.sin(a1) * tr;
    const x0b = x0 * 1.35, z0b = z0 * 1.35, x1b = x1 * 1.35, z1b = z1 * 1.35;
    pushTri(pos, col, nrm, x0, 0, z0, x0b, th * 0.05, z0b, x1, 0, z1, brown[0], brown[1], brown[2]);
    pushTri(pos, col, nrm, x1, 0, z1, x0b, th * 0.05, z0b, x1b, th * 0.05, z1b, brown[0], brown[1], brown[2]);
    pushTri(pos, col, nrm, x0b, th * 0.05, z0b, x0, th, z0, x1b, th * 0.05, z1b, brown[0] * 1.1, brown[1] * 1.1, brown[2] * 1.1);
    pushTri(pos, col, nrm, x1b, th * 0.05, z1b, x0, th, z0, x1, th, z1, brown[0] * 1.1, brown[1] * 1.1, brown[2] * 1.1);
  }

  // Bough tiers, bottom to top. Each tier is a jagged conical skirt with a snow layer on top.
  const baseY = near ? 1.85 : 2.2;
  const totalH = near ? 11.2 : 11.0;
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers;
    const yB = baseY + (t / tiers) * (totalH - baseY - 2.2);
    const tierH = (totalH - baseY) / tiers * (near ? 1.55 : 1.9);
    const yT = yB + tierH;
    const rB = (near ? 2.75 : 2.85) * (1 - f * 0.86) + 0.16;
    const rT = 0.12;
    const dark = 0.72 + 0.28 * (1 - f);
    const cr = 0.085 * dark, cg = 0.24 * dark, cb = 0.165 * dark;
    // Green boughs
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const jag = i % 2 === 0 ? 1.12 : 0.86;
      const dr0 = rB * jag * (0.94 + 0.12 * Math.sin(t * 3.1 + i * 2.2));
      const dr1 = rB * (i % 2 === 0 ? 0.86 : 1.12) * (0.94 + 0.12 * Math.sin(t * 2.3 + i * 1.9 + 1));
      const yb0 = yB - (i % 2 === 0 ? 0.22 : -0.08) - 0.12 * Math.sin(i * 1.7 + t);
      const yb1 = yB - (i % 2 === 0 ? -0.08 : 0.2) - 0.12 * Math.sin((i + 1) * 1.7 + t);
      const x0 = Math.cos(a0) * dr0, z0 = Math.sin(a0) * dr0;
      const x1 = Math.cos(a1) * dr1, z1 = Math.sin(a1) * dr1;
      const xT = Math.cos(a0) * rT, zT = Math.sin(a0) * rT;
      const xT1 = Math.cos(a1) * rT, zT1 = Math.sin(a1) * rT;
      pushTri(pos, col, nrm, xT, yT, zT, x0, yb0, z0, x1, yb1, z1, cr * 1.15, cg * 1.15, cb * 1.15);
      pushTri(pos, col, nrm, xT, yT, zT, x1, yb1, z1, xT1, yT, zT1, cr * 1.05, cg * 1.05, cb * 1.05);
    }
    // Snow sitting on the upper half of the tier
    const snowSegs = near ? 8 : 5;
    const yS = yT + 0.1;
    const ySB = yB + tierH * 0.44;
    const rSB = rB * 0.78;
    for (let i = 0; i < snowSegs; i++) {
      const a0 = (i / snowSegs) * Math.PI * 2;
      const a1 = ((i + 1) / snowSegs) * Math.PI * 2;
      const jagg0 = (i % 2 === 0 ? 1.08 : 0.9);
      const jagg1 = (i % 2 === 0 ? 0.9 : 1.08);
      const x0 = Math.cos(a0) * rSB * jagg0, z0 = Math.sin(a0) * rSB * jagg0;
      const x1 = Math.cos(a1) * rSB * jagg1, z1 = Math.sin(a1) * rSB * jagg1;
      const xT = Math.cos(a0) * 0.05, zT = Math.sin(a0) * 0.05;
      const xT1 = Math.cos(a1) * 0.05, zT1 = Math.sin(a1) * 0.05;
      const sr = 0.78 + f * 0.08, sg = 0.84 + f * 0.06, sb = 0.93;
      pushTri(pos, col, nrm, xT, yS, zT, x0, ySB - 0.1 * (i % 2), z0, x1, ySB - 0.1 * ((i + 1) % 2), z1, sr, sg, sb);
      pushTri(pos, col, nrm, xT, yS, zT, x1, ySB - 0.1 * ((i + 1) % 2), z1, xT1, yS, zT1, sr * 0.94, sg * 0.96, sb);
    }
  }
  // Tip
  pushTri(pos, col, nrm, 0, totalH + 0.25, 0, 0.22, totalH - 0.55, 0.06, -0.2, totalH - 0.6, 0.1, 0.86, 0.9, 0.96);
  pushTri(pos, col, nrm, 0, totalH + 0.25, 0, -0.2, totalH - 0.6, 0.1, 0.02, totalH - 0.6, -0.22, 0.86, 0.9, 0.96);
  pushTri(pos, col, nrm, 0, totalH + 0.25, 0, 0.02, totalH - 0.6, -0.22, 0.22, totalH - 0.55, 0.06, 0.86, 0.9, 0.96);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
};

/** Irregular boulder with snow on its upward-facing polygons. */
export const buildRockGeometry = (seed = 1): THREE.BufferGeometry => {
  const base = new THREE.IcosahedronGeometry(1, 1).toNonIndexed();
  const pos = base.getAttribute('position');
  const rng = new Rng(seed * 7919 + 13);
  const jitter = new Map<string, number[]>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    if (!jitter.has(key)) {
      const k = 0.74 + rng.next() * 0.5;
      jitter.set(key, [x * k + rng.signed() * 0.12, y * k * 0.72 + rng.signed() * 0.08, z * k + rng.signed() * 0.12]);
    }
    const p = jitter.get(key)!;
    pos.setXYZ(i, p[0], p[1] + 0.32, p[2]);
  }
  base.computeVertexNormals();
  const nrm = base.getAttribute('normal');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    // Use the face normal (first vertex of the triangle)
    const ny = nrm.getY(i);
    const up = Math.max(0, Math.min(1, (ny - 0.28) / 0.42));
    const shade = 0.82 + 0.28 * Math.abs(Math.sin(i * 0.73 + seed));
    for (let k = 0; k < 3; k++) {
      const rock = [0.2 * shade, 0.22 * shade, 0.25 * shade];
      const snow = [0.82, 0.88, 0.95];
      colors[(i + k) * 3] = rock[0] + (snow[0] - rock[0]) * up;
      colors[(i + k) * 3 + 1] = rock[1] + (snow[1] - rock[1]) * up;
      colors[(i + k) * 3 + 2] = rock[2] + (snow[2] - rock[2]) * up;
    }
  }
  base.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  base.computeBoundingSphere();
  return base;
};

/** Snow marker pole (orange tip) for the road edges. */
export const buildSnowPoleGeometry = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [];
  const pole = new THREE.CylinderGeometry(0.035, 0.045, 1.25, 5, 1, true).toNonIndexed();
  pole.translate(0, 0.625, 0);
  parts.push(colorize(pole, 0xdfe6ec, { vary: 0.06 }));
  const tip = new THREE.CylinderGeometry(0.04, 0.04, 0.32, 5, 1, true).toNonIndexed();
  tip.translate(0, 1.34, 0);
  parts.push(colorize(tip, 0xf05a1c));
  const band = new THREE.CylinderGeometry(0.038, 0.038, 0.1, 5, 1, true).toNonIndexed();
  band.translate(0, 1.06, 0);
  parts.push(colorize(band, 0x15181c));
  return merge(parts);
};

/** Builds an original alpine timber cabin. Origin at ground level, entrance faces +Z. */
export const buildCabin = (mats: WorldMaterials): THREE.Group => {
  const group = new THREE.Group();
  const w = 4.7, d = 6.3, found = 0.55, wallH = 2.5, roofH = 1.5;
  const wood: THREE.BufferGeometry[] = [];
  const woodDark: THREE.BufferGeometry[] = [];
  const stone: THREE.BufferGeometry[] = [];
  const snow: THREE.BufferGeometry[] = [];
  const windowG: THREE.BufferGeometry[] = [];
  const metal: THREE.BufferGeometry[] = [];

  stone.push(box(w + 0.3, found, d + 0.3, 0, found / 2, 0));
  wood.push(box(w, wallH, d, 0, found + wallH / 2, 0));
  // Corner posts + horizontal log bands
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      woodDark.push(box(0.2, wallH + 0.1, 0.2, sx * (w / 2), found + wallH / 2, sz * (d / 2)));
    }
  }
  for (let i = 1; i < 4; i++) {
    woodDark.push(box(w + 0.04, 0.05, 0.06, 0, found + (wallH * i) / 4, d / 2 + 0.01));
    woodDark.push(box(0.06, 0.05, d + 0.04, w / 2 + 0.01, found + (wallH * i) / 4, 0));
    woodDark.push(box(0.06, 0.05, d + 0.04, -w / 2 - 0.01, found + (wallH * i) / 4, 0));
  }
  // Gables
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(0, roofH); shape.closePath();
  for (const sz of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false });
    g.translate(0, found + wallH, sz * (d / 2) - (sz > 0 ? 0.2 : 0));
    wood.push(g);
  }
  // Roof slabs + snow
  const overhang = 0.5;
  const halfW = w / 2 + overhang;
  const eaveY = found + wallH - 0.04;
  const ridgeY = found + wallH + roofH;
  const rise = ridgeY - eaveY;
  const angle = Math.atan2(rise, halfW);
  const slabLen = Math.hypot(halfW, rise) + 0.18;
  for (const s of [-1, 1]) {
    const cx = (s * halfW) / 2;
    const cy = eaveY + rise / 2;
    const rz = s > 0 ? -angle : angle;
    woodDark.push(box(slabLen, 0.16, d + 1.0, cx, cy, 0, 0, 0, rz));
    const nx = s * Math.sin(angle);
    const ny = Math.cos(angle);
    snow.push(box(slabLen * 0.97, 0.24, d + 1.06, cx + nx * 0.2, cy + ny * 0.2, 0, 0, 0, rz));
  }
  snow.push(box(0.42, 0.2, d + 1.06, 0, ridgeY + 0.24, 0));
  // Chimney
  const chimX = w * 0.24, chimZ = -d * 0.2;
  const chimTop = ridgeY + 0.85;
  stone.push(box(0.62, 2.1, 0.62, chimX, chimTop - 1.05, chimZ));
  snow.push(box(0.76, 0.16, 0.76, chimX, chimTop + 0.08, chimZ));
  metal.push(box(0.8, 0.07, 0.8, chimX, chimTop + 0.2, chimZ));
  // Front door + window frames
  const doorZ = d / 2 + 0.04;
  woodDark.push(box(1.0, 1.98, 0.1, 0, found + 0.99, doorZ));
  woodDark.push(box(0.12, 1.98, 0.14, -0.5, found + 0.99, doorZ));
  woodDark.push(box(0.12, 1.98, 0.14, 0.5, found + 0.99, doorZ));
  metal.push(new THREE.SphereGeometry(0.055, 8, 6).translate(0.32, found + 1.0, doorZ + 0.08));
  stone.push(box(1.3, 0.2, 0.7, 0, 0.12, d / 2 + 0.5));

  const addWindowFront = (x: number, y: number): void => {
    woodDark.push(box(1.06, 1.14, 0.12, x, y, doorZ - 0.02));
    windowG.push(box(0.86, 0.94, 0.06, x, y, doorZ + 0.03));
    woodDark.push(box(0.055, 0.98, 0.08, x, y, doorZ + 0.07));
    woodDark.push(box(0.9, 0.055, 0.08, x, y, doorZ + 0.07));
    snow.push(box(1.14, 0.09, 0.2, x, y - 0.62, doorZ + 0.05));
  };
  addWindowFront(-w * 0.3, found + wallH * 0.58);
  addWindowFront(w * 0.3, found + wallH * 0.58);
  // Side windows
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 + 0.03);
    const y = found + wallH * 0.58;
    woodDark.push(box(0.12, 1.1, 1.0, x, y, 0.5));
    windowG.push(box(0.06, 0.9, 0.8, x + sx * 0.04, y, 0.5));
    woodDark.push(box(0.08, 0.05, 0.84, x + sx * 0.08, y, 0.5));
    woodDark.push(box(0.08, 0.94, 0.05, x + sx * 0.08, y, 0.5));
    woodDark.push(box(0.12, 1.1, 1.0, x, y, -1.6));
    windowG.push(box(0.06, 0.9, 0.8, x + sx * 0.04, y, -1.6));
    woodDark.push(box(0.08, 0.05, 0.84, x + sx * 0.08, y, -1.6));
    woodDark.push(box(0.08, 0.94, 0.05, x + sx * 0.08, y, -1.6));
  }
  // Small porch canopy over the door
  const porY = found + 2.22;
  woodDark.push(box(1.9, 0.12, 0.95, 0, porY, d / 2 + 0.52, 0.18, 0, 0));
  snow.push(box(1.92, 0.13, 0.96, 0, porY + 0.13, d / 2 + 0.52, 0.18, 0, 0));
  for (const px of [-0.82, 0.82]) {
    woodDark.push(box(0.12, 1.75, 0.12, px, found + 0.88, d / 2 + 0.9));
  }

  const woodMap = cloneMat(mats.wood.map, 2, 1.4);
  const woodNrm = cloneMat(mats.wood.normalMap, 2, 1.4);
  const woodRgh = cloneMat(mats.wood.roughnessMap!, 2, 1.4);
  const stoneMap = cloneMat(mats.stone.map, 2, 2);
  const stoneNrm = cloneMat(mats.stone.normalMap, 2, 2);
  const stoneRgh = cloneMat(mats.stone.roughnessMap!, 2, 2);

  const buckets: [THREE.BufferGeometry[], THREE.Material][] = [
    [wood, new THREE.MeshStandardMaterial({ map: woodMap, normalMap: woodNrm, roughnessMap: woodRgh, roughness: 0.95, envMapIntensity: 0.5 })],
    [woodDark, new THREE.MeshStandardMaterial({ color: 0x33231a, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.4 })],
    [stone, new THREE.MeshStandardMaterial({ map: stoneMap, normalMap: stoneNrm, roughnessMap: stoneRgh, roughness: 0.95, envMapIntensity: 0.45 })],
    [snow, new THREE.MeshStandardMaterial({ color: 0xe8f1fa, roughness: 0.84, metalness: 0.0, envMapIntensity: 0.6 })],
    [windowG, new THREE.MeshStandardMaterial({ color: 0x2a1a0a, emissive: 0xffb55a, emissiveIntensity: 2.1, roughness: 0.25 })],
    [metal, new THREE.MeshStandardMaterial({ color: 0x24282d, roughness: 0.42, metalness: 0.8 })],
  ];
  for (const [geoms, mat] of buckets) {
    if (!geoms.length) continue;
    const mesh = new THREE.Mesh(merge(geoms.map((g) => {
      // Normalise attribute sets: merged geometries need identical attributes.
      const ng = g.index ? g.toNonIndexed() : g;
      if (!ng.getAttribute('uv')) {
        const count = ng.getAttribute('position').count;
        ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
      }
      if (!ng.getAttribute('normal')) ng.computeVertexNormals();
      return ng;
    })), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
};

/** Roadside sign: two galvanised posts and a square board. Origin at ground, board faces +Z. */
export const buildRoadSign = (kind: SignKind, text: string, sub = '', height = 2.5, size = 1.15): THREE.Group => {
  const g = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: 0x7d8892, roughness: 0.45, metalness: 0.8, envMapIntensity: 0.8 });
  const postGeo = new THREE.CylinderGeometry(0.045, 0.055, height, 6);
  for (const x of [-size * 0.28, size * 0.28]) {
    const p = new THREE.Mesh(postGeo, postMat);
    p.position.set(x, height / 2, -0.03);
    p.castShadow = true;
    g.add(p);
  }
  const tex = makeSignTexture(kind, text, sub);
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: kind === 'chevron_left' || kind === 'chevron_right' || kind === 'caution', alphaTest: 0.4, roughness: 0.55, metalness: 0.15, envMapIntensity: 0.5, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12 });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  board.position.set(0, height - size * 0.48, 0.02);
  board.castShadow = true;
  g.add(board);
  const back = new THREE.Mesh(new THREE.BoxGeometry(size * 0.92, size * 0.92, 0.035), new THREE.MeshStandardMaterial({ color: 0x4b5560, roughness: 0.5, metalness: 0.6 }));
  back.position.set(0, height - size * 0.48, -0.02);
  g.add(back);
  return g;
};
