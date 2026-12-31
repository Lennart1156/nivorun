import * as THREE from 'three';
import type { VehicleSpec } from '../config/vehicles';
import { keyAt, styleOf } from './CarBodyKit';
import { sideSurfaceX } from './CarDirt';

/** NIVORUN 5.1 — scratch / scuff decals used by the vehicle condition system (original canvas work, CC0). */
let scratchTex: THREE.CanvasTexture | null = null;

export const getScratchDecalTexture = (): THREE.CanvasTexture => {
  if (scratchTex) return scratchTex;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    g.clearRect(0, 0, c.width, c.height);
    // Deterministic LCG so the pattern is stable between rebuilds and screenshots.
    let seed = 20260501;
    const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    g.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const x = 14 + rnd() * 228;
      const y = 18 + rnd() * 92;
      const len = 8 + rnd() * 30;
      const ang = (rnd() - 0.5) * 0.9 + (rnd() > 0.5 ? 0.35 : -0.35);
      g.strokeStyle = rnd() > 0.35 ? 'rgba(225,232,238,0.85)' : 'rgba(28,32,38,0.75)';
      g.lineWidth = 0.7 + rnd() * 1.3;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      g.stroke();
    }
    for (let i = 0; i < 10; i++) {
      const x = 20 + rnd() * 216;
      const y = 20 + rnd() * 88;
      g.fillStyle = 'rgba(60,64,70,0.45)';
      g.beginPath();
      g.ellipse(x, y, 3 + rnd() * 6, 1.5 + rnd() * 2.5, rnd() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  scratchTex = tex;
  return tex;
};

/** Thin two-sided ribbon that follows the door skin between the wheel arches (body frame). */
export const buildScratchGeometry = (spec: VehicleSpec): THREE.BufferGeometry => {
  const style = styleOf(spec);
  const halfW = spec.model.width / 2;
  const z0 = -spec.wheelbase / 2 + spec.wheelRadius + 0.22;
  const z1 = spec.wheelbase / 2 - spec.wheelRadius - 0.22;
  const ys = [0.44, 0.53, 0.62, 0.7];
  const rows = 12;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const side of [-1, 1]) {
    const base = pos.length / 3;
    for (let r = 0; r <= rows; r++) {
      const z = z0 + ((z1 - z0) * r) / rows;
      const k = keyAt(style.keys, z);
      for (let j = 0; j < ys.length; j++) {
        const y = ys[j];
        const x = side * (sideSurfaceX(spec, k, halfW, z, y) + 0.008);
        pos.push(x, y, z);
        uv.push(r / rows, j / (ys.length - 1));
      }
    }
    for (let r = 0; r < rows; r++) {
      for (let j = 0; j < ys.length - 1; j++) {
        const a = base + r * ys.length + j;
        const b = a + ys.length;
        if (side > 0) idx.push(a, b, a + 1, b, b + 1, a + 1);
        else idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
};
