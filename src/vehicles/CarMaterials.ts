import * as THREE from 'three';
import type { VehicleSpec, PaintFinish } from '../config/vehicles';
import type { CarConfig } from '../core/Settings';
import { getTireBump } from './CarBodyKit';

/** Small tileable normal map that fakes metallic paint flakes under clearcoat. */
let flakeTex: THREE.CanvasTexture | null = null;
export const getFlakeNormal = (): THREE.CanvasTexture => {
  if (flakeTex) return flakeTex;
  const n = 128;
  const c = document.createElement('canvas');
  c.width = n; c.height = n;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  let s = 1337;
  const rnd = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < n * n; i++) {
    const nx = (rnd() - 0.5) * 0.9;
    const ny = (rnd() - 0.5) * 0.9;
    const nz = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny));
    img.data[i * 4] = Math.round((nx * 0.5 + 0.5) * 255);
    img.data[i * 4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    img.data[i * 4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(5, 5);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  flakeTex = t;
  return t;
};

/** Tileable soft micro-noise normal map for plastic / rubber trim. */
let grainTex: THREE.CanvasTexture | null = null;
export const getGrainNormal = (): THREE.CanvasTexture => {
  if (grainTex) return grainTex;
  const n = 128;
  const c = document.createElement('canvas');
  c.width = n; c.height = n;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  let s = 4242;
  const rnd = (): number => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  for (let i = 0; i < n * n; i++) {
    const nx = (rnd() - 0.5) * 0.35;
    const ny = (rnd() - 0.5) * 0.35;
    img.data[i * 4] = Math.round((nx * 0.5 + 0.5) * 255);
    img.data[i * 4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    img.data[i * 4 + 2] = Math.round((Math.sqrt(1 - nx * nx - ny * ny) * 0.5 + 0.5) * 255);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 8);
  t.colorSpace = THREE.NoColorSpace;
  grainTex = t;
  return t;
};

export interface CarMaterials {
  paint: THREE.MeshPhysicalMaterial;
  black: THREE.MeshStandardMaterial;
  gloss: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  housing: THREE.MeshStandardMaterial;
  head: THREE.MeshStandardMaterial;
  tail: THREE.MeshStandardMaterial;
  reverse: THREE.MeshStandardMaterial;
  amber: THREE.MeshStandardMaterial;
  mirror: THREE.MeshStandardMaterial;
  interior: THREE.MeshStandardMaterial;
  seat: THREE.MeshStandardMaterial;
  seatAccent: THREE.MeshStandardMaterial;
  alu: THREE.MeshStandardMaterial;
  exhaust: THREE.MeshStandardMaterial;
  well: THREE.MeshStandardMaterial;
  tire: THREE.MeshStandardMaterial;
  lens: THREE.MeshPhysicalMaterial;
}

/**
 * Builds the full PBR material set for a car. Paint finish changes base roughness,
 * metalness, clearcoat and flake response; glass, rubber, plastics, chrome, leather and
 * lamp lenses each get their own physically plausible response.
 */
export const createCarMaterials = (spec: VehicleSpec, config: CarConfig, accentHex: number): CarMaterials => {
  const colorEntry = spec.paints.find((p) => p.id === config.color) ?? spec.paints[0];
  const finishDefs: Record<PaintFinish, { metalness: number; roughness: number; clearcoat: number; clearcoatRoughness: number; flake: number }> = {
    metallic: { metalness: 0.78, roughness: 0.34, clearcoat: 1.0, clearcoatRoughness: 0.04, flake: 0.09 },
    gloss: { metalness: 0.22, roughness: 0.16, clearcoat: 1.0, clearcoatRoughness: 0.028, flake: 0.02 },
    matte: { metalness: 0.2, roughness: 0.58, clearcoat: 0.18, clearcoatRoughness: 0.48, flake: 0.015 },
  };
  const fp = finishDefs[config.finish] ?? finishDefs.metallic;

  const paint = new THREE.MeshPhysicalMaterial({
    color: colorEntry.hex, metalness: fp.metalness, roughness: fp.roughness,
    clearcoat: fp.clearcoat, clearcoatRoughness: fp.clearcoatRoughness,
    normalMap: getFlakeNormal(), normalScale: new THREE.Vector2(fp.flake, fp.flake),
    clearcoatNormalMap: getFlakeNormal(), clearcoatNormalScale: new THREE.Vector2(fp.flake * 0.3, fp.flake * 0.3),
    envMapIntensity: config.finish === 'matte' ? 0.9 : 1.35, reflectivity: 0.62,
  });

  const grain = getGrainNormal();
  const black = new THREE.MeshStandardMaterial({
    color: 0x15181c, roughness: 0.52, metalness: 0.12, normalMap: grain, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 0.55,
  });
  const gloss = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.09, metalness: 0.25, envMapIntensity: 1.35 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x2b3037, roughness: 0.34, metalness: 0.78, envMapIntensity: 0.95 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe5ea, roughness: 0.06, metalness: 1.0, envMapIntensity: 1.8 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x0a1218, roughness: 0.06, metalness: 0.0, transparent: true, opacity: 0.34,
    clearcoat: 0.6, clearcoatRoughness: 0.08, envMapIntensity: 0.5, ior: 1.52, reflectivity: 0.55,
    specularIntensity: 1.0, side: THREE.DoubleSide, depthWrite: false,
  });
  const housing = new THREE.MeshStandardMaterial({ color: 0x0b0e12, roughness: 0.28, metalness: 0.6, envMapIntensity: 0.85 });
  const head = new THREE.MeshStandardMaterial({ color: 0xe8f1ff, emissive: 0xd6e6ff, emissiveIntensity: 3.4, roughness: 0.1, metalness: 0.1, toneMapped: true });
  const tail = new THREE.MeshStandardMaterial({ color: 0x420607, emissive: 0xff1a14, emissiveIntensity: 3.2, roughness: 0.18, metalness: 0.1 });
  const reverse = new THREE.MeshStandardMaterial({ color: 0x2a2c2b, emissive: 0xfff4dc, emissiveIntensity: 0.05, roughness: 0.25 });
  const amber = new THREE.MeshStandardMaterial({ color: 0x3a2403, emissive: 0xff8a1a, emissiveIntensity: 2.6, roughness: 0.25 });
  const mirror = new THREE.MeshStandardMaterial({ color: 0xb6c8d8, roughness: 0.025, metalness: 1.0, envMapIntensity: 2.0 });
  const leather = getGrainNormal();
  // A very faint emissive floor keeps the dashboard and wheel silhouette readable at night without
  // making the trim glow.
  const interior = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.92, metalness: 0.02, normalMap: leather, normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 0.07, emissive: 0x1a222c, emissiveIntensity: 0.5, side: THREE.DoubleSide });
  const seat = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.9, metalness: 0.0, normalMap: leather, normalScale: new THREE.Vector2(0.65, 0.65), envMapIntensity: 0.25, emissive: 0x1a2028, emissiveIntensity: 0.4, side: THREE.DoubleSide });
  const seatAccent = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.8, metalness: 0.0, normalMap: leather, normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 0.25, side: THREE.DoubleSide });
  const alu = new THREE.MeshStandardMaterial({ color: 0x9aa3ac, roughness: 0.24, metalness: 0.94, envMapIntensity: 1.25 });
  const exhaust = new THREE.MeshStandardMaterial({ color: 0x62686e, roughness: 0.24, metalness: 0.96, envMapIntensity: 1.4 });
  const well = new THREE.MeshStandardMaterial({ color: 0x060708, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide });
  const tire = new THREE.MeshStandardMaterial({
    color: 0x121315, roughness: 0.84, metalness: 0.0, bumpMap: getTireBump(), bumpScale: 0.035,
    normalMap: getGrainNormal(), normalScale: new THREE.Vector2(0.25, 0.25), envMapIntensity: 0.45,
  });
  const lens = new THREE.MeshPhysicalMaterial({
    color: 0xf2f7ff, roughness: 0.04, metalness: 0.0, transparent: true, opacity: 0.32, clearcoat: 1.0,
    clearcoatRoughness: 0.02, envMapIntensity: 2.2, depthWrite: false, side: THREE.DoubleSide,
  });
  return {
    paint, black, gloss, trim, chrome, glass, housing, head, tail, reverse, amber, mirror,
    interior, seat, seatAccent, alu, exhaust, well, tire, lens,
  };
};
