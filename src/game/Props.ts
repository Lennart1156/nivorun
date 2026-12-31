import * as THREE from 'three';
import { Rng } from '../core/math';
import { clampSurfaceGlare, GLARE_LIMIT, SNOW_SCATTER, type WorldMaterials } from './Textures';
import { PINE_SPECIES, type PineVariantId } from './Vegetation';
import { box, cloneMat, colorize, merge, makeSignTexture, type SignKind } from './PropKit';

export { colorize, box, makeBannerTexture, makeSignTexture } from './PropKit';
export type { SignKind } from './PropKit';
export { buildGantry, buildBridge, buildMountainsGeometry, type GantryOptions } from './PropsWorld';

/** Add one triangle to flat arrays, winding it so the normal faces `ref` (radial outward or up). */
const pushTri = (
  pos: number[], col: number[], nrm: number[],
  ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number,
  r: number, g: number, b: number, refX = 0, refY = 1, refZ = 0,
  soft: 'radial' | 'up' | 0 = 0,
): void => {
  let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
  let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
  let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (nx * refX + ny * refY + nz * refZ < 0) {
    // Swap B and C so the face points along the reference direction.
    const tx = bx, ty = by, tz = bz;
    bx = cx; by = cy; bz = cz; cx = tx; cy = ty; cz = tz;
    nx = -nx; ny = -ny; nz = -nz;
  }
  const l = Math.hypot(nx, ny, nz) || 1;
  nx /= l; ny /= l; nz /= l;
  pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  if (soft) {
    // Smooth-shaded normals (NIVORUN 5.0): procedural outward/up normals blended with the face
    // normal so adjacent tiers and segments shade continuously instead of as flat facets.
    const verts = [ax, ay, az, bx, by, bz, cx, cy, cz];
    for (let k = 0; k < 3; k++) {
      const vx = verts[k * 3], vz = verts[k * 3 + 2];
      let sx: number, sy: number, sz: number;
      if (soft === 'up') {
        sx = vx * 0.3; sy = 1; sz = vz * 0.3;
      } else {
        const rr = Math.hypot(vx, vz);
        sx = vx; sy = 0.32 + 0.5 * rr; sz = vz;
        if (rr < 1e-4) { sx = refX; sy = 1; sz = refZ; }
      }
      let lx = sx * 0.82 + nx * 0.18, ly = sy * 0.82 + ny * 0.18, lz = sz * 0.82 + nz * 0.18;
      const ll = Math.hypot(lx, ly, lz) || 1;
      lx /= ll; ly /= ll; lz /= ll;
      nrm.push(lx, ly, lz);
    }
  } else {
    for (let k = 0; k < 3; k++) nrm.push(nx, ny, nz);
  }
  for (let k = 0; k < 3; k++) col.push(r, g, b);
};

/**
 * Builds an original snow-laden conifer. `near` has many layered boughs, `far` is a low-poly
 * silhouette. `variant` selects one of three species archetypes (classic pine, slim spruce, bushy
 * fir). The horizontal bough reach never exceeds the bound used by the road-corridor rule
 * (see src/game/Vegetation.ts / src/config/environment.ts).
 */
export const buildPineGeometry = (detail: 'near' | 'far', variant: PineVariantId = 'classic'): THREE.BufferGeometry => {
  const pos: number[] = [];
  const col: number[] = [];
  const nrm: number[] = [];
  const near = detail === 'near';
  const species = PINE_SPECIES[variant];
  const tiers = near ? species.tiersNear : species.tiersFar;
  const segs = near ? 9 : 6;
  const H = species.height;
  const bough = species.bough;
  const snowLoad = species.snow;
  const baseY = near ? 1.65 : 2.1;

  // Tapered trunk with a root flare, dark cold bark.
  const trunkR = (near ? 0.155 : 0.16) * (0.72 + 0.28 * bough);
  const trunkH = H * 0.5;
  const tsegs = near ? 6 : 4;
  const bark = [0.095, 0.075, 0.062];
  for (let i = 0; i < tsegs; i++) {
    const a0 = (i / tsegs) * Math.PI * 2;
    const a1 = ((i + 1) / tsegs) * Math.PI * 2;
    const sh = 0.78 + 0.3 * (0.5 + 0.5 * Math.cos(a0 + 0.7));
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    const r0 = trunkR * 1.55, r1 = trunkR * 0.3;
    const mx = c0 + c1, mz = s0 + s1;
    // root flare
    pushTri(pos, col, nrm, c0 * r0, 0, s0 * r0, c1 * r0, 0, s1 * r0, c1 * trunkR, trunkH * 0.09, s1 * trunkR, bark[0] * sh, bark[1] * sh, bark[2] * sh, mx, 0, mz, 'radial');
    pushTri(pos, col, nrm, c0 * r0, 0, s0 * r0, c1 * trunkR, trunkH * 0.09, s1 * trunkR, c0 * trunkR, trunkH * 0.09, s0 * trunkR, bark[0] * sh, bark[1] * sh, bark[2] * sh, mx, 0, mz, 'radial');
    // trunk
    const sh2 = 0.86 + 0.24 * (0.5 + 0.5 * Math.cos(a0 + 0.7));
    pushTri(pos, col, nrm, c0 * trunkR, trunkH * 0.09, s0 * trunkR, c1 * trunkR, trunkH * 0.09, s1 * trunkR, c1 * r1, trunkH, s1 * r1, bark[0] * sh2, bark[1] * sh2, bark[2] * sh2, mx, 0, mz, 'radial');
    pushTri(pos, col, nrm, c0 * trunkR, trunkH * 0.09, s0 * trunkR, c1 * r1, trunkH, s1 * r1, c0 * r1, trunkH, s0 * r1, bark[0] * sh2, bark[1] * sh2, bark[2] * sh2, mx, 0, mz, 'radial');
  }

  // Bough tiers, bottom to top: drooping jagged skirts with a broken snow load on top.
  for (let t = 0; t < tiers; t++) {
    const f = t / Math.max(1, tiers - 1);
    const yB = baseY + (t / tiers) * (H - baseY - 1.2);
    const tierH = ((H - baseY) / tiers) * (near ? 1.8 : 2.15);
    const yT = yB + tierH;
    const rB = (near ? 2.35 : 2.5) * bough * Math.pow(1 - f * 0.92, 1.1) + 0.1;
    const rT = 0.07;
    const dark = 0.62 + 0.38 * f;
    // Slightly deeper, cleaner conifer green (less blue) so the boughs stay green next to the
    // snow load, the snow subsurface glow and the valley haze.
    const cA = [0.036 * dark, 0.148 * dark, 0.086 * dark];
    const cB = [0.05 * dark, 0.188 * dark, 0.106 * dark];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const r0 = rB * (1 + 0.11 * Math.sin(t * 3.3 + i * 1.9));
      const r1 = rB * (1 + 0.11 * Math.sin(t * 3.3 + (i + 1) * 1.9));
      const x0 = Math.cos(a0) * r0, z0 = Math.sin(a0) * r0;
      const x1 = Math.cos(a1) * r1, z1 = Math.sin(a1) * r1;
      const droop0 = 0.26 + 0.2 * Math.sin(t * 2.7 + i * 2.1);
      const droop1 = 0.26 + 0.2 * Math.sin(t * 2.7 + (i + 1) * 2.1);
      const tipY0 = yB - droop0, tipY1 = yB - droop1;
      const xT0 = Math.cos(a0) * rT, zT0 = Math.sin(a0) * rT;
      const xT1 = Math.cos(a1) * rT, zT1 = Math.sin(a1) * rT;
      const cc = i % 2 ? cA : cB;
      const mx = Math.cos((a0 + a1) / 2), mz = Math.sin((a0 + a1) / 2);
      pushTri(pos, col, nrm, xT0, yT, zT0, x0, tipY0, z0, x1, tipY1, z1, cc[0] * 1.1, cc[1] * 1.1, cc[2] * 1.1, mx, 0.35, mz, 'radial');
      pushTri(pos, col, nrm, xT0, yT, zT0, x1, tipY1, z1, xT1, yT, zT1, cc[0], cc[1], cc[2], mx, 0.35, mz, 'radial');
      if (near) {
        // Dark inner underside, as if shaded by the boughs above.
        const ix0 = Math.cos(a0) * r0 * 0.45, iz0 = Math.sin(a0) * r0 * 0.45;
        const ix1 = Math.cos(a1) * r1 * 0.45, iz1 = Math.sin(a1) * r1 * 0.45;
        const iy = yB + tierH * 0.4;
        pushTri(pos, col, nrm, x0, tipY0 + 0.05, z0, ix0, iy, iz0, ix1, iy, iz1, cc[0] * 0.42, cc[1] * 0.42, cc[2] * 0.42, mx, -1, mz);
        pushTri(pos, col, nrm, x0, tipY0 + 0.05, z0, ix1, iy, iz1, x1, tipY1 + 0.05, z1, cc[0] * 0.42, cc[1] * 0.42, cc[2] * 0.42, mx, -1, mz);
      }
    }
    // Snow load: upper part only, with gaps so green needles show between the snow patches.
    const snowSegs = near ? 7 : 4;
    const rSB = rB * 0.7 * Math.min(1.12, snowLoad);
    const ySnowBase = yB + tierH * (snowLoad > 1.05 ? 0.42 : 0.46);
    for (let i = 0; i < snowSegs; i++) {
      if (near && (i * 2 + t) % 7 === 6) continue;
      const a0 = (i / snowSegs) * Math.PI * 2;
      const a1 = ((i + 1) / snowSegs) * Math.PI * 2;
      const j0 = 0.84 + 0.22 * Math.abs(Math.sin(t * 1.9 + i * 2.3));
      const j1 = 0.84 + 0.22 * Math.abs(Math.sin(t * 1.9 + (i + 1) * 2.3));
      const x0 = Math.cos(a0) * rSB * j0, z0 = Math.sin(a0) * rSB * j0;
      const x1 = Math.cos(a1) * rSB * j1, z1 = Math.sin(a1) * rSB * j1;
      const xT0 = Math.cos(a0) * 0.05, zT0 = Math.sin(a0) * 0.05;
      const xT1 = Math.cos(a1) * 0.05, zT1 = Math.sin(a1) * 0.05;
      const yS = yT + 0.09;
      const sr = 0.78 + 0.09 * f, sg = 0.83 + 0.07 * f, sb = 0.9;
      pushTri(pos, col, nrm, xT0, yS, zT0, x0, ySnowBase + 0.05, z0, x1, ySnowBase + 0.05, z1, sr, sg, sb, 0, 1, 0, 'up');
      pushTri(pos, col, nrm, xT0, yS, zT0, x1, ySnowBase + 0.05, z1, xT1, yS, zT1, sr * 0.9, sg * 0.93, sb, 0, 1, 0, 'up');
    }
  }
  // Snow-capped tip.
  for (let i = 0; i < 4; i++) {
    const a0 = (i / 4) * Math.PI * 2, a1 = ((i + 1) / 4) * Math.PI * 2;
    pushTri(pos, col, nrm, 0, H + 0.35, 0, Math.cos(a0) * 0.2, H - 0.5, Math.sin(a0) * 0.2, Math.cos(a1) * 0.2, H - 0.5, Math.sin(a1) * 0.2, 0.8, 0.85, 0.93, Math.cos((a0 + a1) / 2), 0.3, Math.sin((a0 + a1) / 2), 'radial');
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
};

/** Low roadside dead shrub with snow caps. Origin at ground level; twig reach <= 0.85 m at scale 1. */
export const buildBushGeometry = (): THREE.BufferGeometry => {
  const rng = new Rng(8123);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 11; i++) {
    const h = rng.range(0.5, 1.2);
    const tw = new THREE.CylinderGeometry(0.007, 0.019 * rng.range(0.7, 1.3), h, 5, 1, false);
    tw.translate(0, h / 2, 0);
    tw.rotateZ(rng.range(0.16, 0.6) * (i % 2 === 0 ? 1 : -1));
    tw.rotateY(rng.range(0, Math.PI * 2));
    parts.push(colorize(tw.index ? tw.toNonIndexed() : tw, 0x463a30, { vary: 0.22, seed: i + 3 }));
    if (i % 3 === 0) {
      const tip = new THREE.IcosahedronGeometry(0.11 + rng.next() * 0.05, 0);
      tip.scale(1, 0.62, 1);
      tip.translate(Math.sin(i * 2.1) * 0.26 * h, h * 0.84, Math.cos(i * 1.7) * 0.26 * h);
      parts.push(colorize(tip.index ? tip.toNonIndexed() : tip, 0xe4edf6, { vary: 0.05, seed: i + 11 }));
    }
  }
  const mound = new THREE.IcosahedronGeometry(0.4, 0);
  mound.scale(1.2, 0.42, 1.1);
  mound.translate(0, 0.13, 0);
  parts.push(colorize(mound.index ? mound.toNonIndexed() : mound, 0xdbe6f1, { vary: 0.06, seed: 5 }));
  const g = merge(parts);
  g.computeBoundingSphere();
  return g;
};

/** Irregular boulder with snow on its upward-facing polygons. */
export const buildRockGeometry = (seed = 1): THREE.BufferGeometry => {
  const ico = new THREE.IcosahedronGeometry(1, 1);
  const base = ico.index ? ico.toNonIndexed() : ico;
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

  const snowMat = new THREE.MeshStandardMaterial({ color: 0xe8f1fa, roughness: 0.84, metalness: 0.0, envMapIntensity: 0.6 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x24282d, roughness: 0.42, metalness: 0.8 });
  clampSurfaceGlare(snowMat, GLARE_LIMIT, SNOW_SCATTER);
  clampSurfaceGlare(metalMat);
  const buckets: [THREE.BufferGeometry[], THREE.MeshStandardMaterial][] = [
    [wood, new THREE.MeshStandardMaterial({ map: woodMap, normalMap: woodNrm, roughnessMap: woodRgh, roughness: 0.95, envMapIntensity: 0.5 })],
    [woodDark, new THREE.MeshStandardMaterial({ color: 0x33231a, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.4 })],
    [stone, new THREE.MeshStandardMaterial({ map: stoneMap, normalMap: stoneNrm, roughnessMap: stoneRgh, roughness: 0.95, envMapIntensity: 0.45 })],
    [snow, snowMat],
    [windowG, new THREE.MeshStandardMaterial({ color: 0x2a1a0a, emissive: 0xffb55a, emissiveIntensity: 2.1, roughness: 0.25 })],
    [metal, metalMat],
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
  clampSurfaceGlare(postMat);
  const postGeo = new THREE.CylinderGeometry(0.045, 0.055, height, 6);
  for (const x of [-size * 0.28, size * 0.28]) {
    const p = new THREE.Mesh(postGeo, postMat);
    p.position.set(x, height / 2, -0.03);
    p.castShadow = true;
    g.add(p);
  }
  const tex = makeSignTexture(kind, text, sub);
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: kind === 'chevron_left' || kind === 'chevron_right' || kind === 'caution', alphaTest: 0.4, roughness: 0.55, metalness: 0.15, envMapIntensity: 0.5, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12 });
  clampSurfaceGlare(mat);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  board.position.set(0, height - size * 0.48, 0.02);
  board.castShadow = true;
  g.add(board);
  const backMat = new THREE.MeshStandardMaterial({ color: 0x4b5560, roughness: 0.5, metalness: 0.6 });
  clampSurfaceGlare(backMat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(size * 0.92, size * 0.92, 0.035), backMat);
  back.position.set(0, height - size * 0.48, -0.02);
  g.add(back);
  return g;
};
