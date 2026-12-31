import * as THREE from 'three';
import type { VehicleSpec, PaintFinish } from '../config/vehicles';
import type { CarConfig } from '../core/Settings';
import { getTireBump } from './CarBodyKit';
import { HEADLIGHT_PROFILE, TINT_PROFILE, isValidHexColor } from '../config/customization';
import { clampSurfaceGlare, PAINT_HIGHLIGHT_LIMIT } from '../game/Textures';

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

/** Base grey of the paint roughness map: texel 0.86 turns material roughness into effective roughness. */
export const SCRATCH_BASE = 0.86;

let scratchTex: THREE.CanvasTexture | null = null;
/**
 * Lightly weathered clearcoat: a mostly smooth roughness map with sparse hairline wash swirls and
 * micro scratches (slightly rougher than the surrounding paint). Subtle on purpose; it only shows
 * under direct light and makes the finish read as a real painted panel rather than a mirror.
 */
export const getScratchRoughness = (): THREE.CanvasTexture => {
  if (scratchTex) return scratchTex;
  const n = 256;
  const c = document.createElement('canvas');
  c.width = n; c.height = n;
  const ctx = c.getContext('2d')!;
  const base = Math.round(SCRATCH_BASE * 255);
  ctx.fillStyle = `rgb(${base},${base},${base})`;
  ctx.fillRect(0, 0, n, n);
  let s = 90210;
  const rnd = (): number => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  ctx.lineCap = 'round';
  // Hairline wash swirls.
  for (let i = 0; i < 70; i++) {
    const cx = rnd() * n, cy = rnd() * n;
    const r = 6 + rnd() * 26;
    const a0 = rnd() * Math.PI * 2;
    ctx.strokeStyle = `rgba(255,255,255,${0.10 + rnd() * 0.18})`;
    ctx.lineWidth = 0.5 + rnd() * 0.8;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a0 + 0.5 + rnd() * 1.5);
    ctx.stroke();
    // wrap the swirl so the tile stays seamless at the edges
    if (cx < r) { ctx.beginPath(); ctx.arc(cx + n, cy, r, a0, a0 + 0.9); ctx.stroke(); }
    if (cy < r) { ctx.beginPath(); ctx.arc(cx, cy + n, r, a0, a0 + 0.9); ctx.stroke(); }
  }
  // Short straight stone chips / fine scratches.
  for (let i = 0; i < 46; i++) {
    const x = rnd() * n, y = rnd() * n, a = rnd() * Math.PI * 2, len = 4 + rnd() * 20;
    ctx.strokeStyle = `rgba(255,255,255,${0.12 + rnd() * 0.22})`;
    ctx.lineWidth = 0.5 + rnd() * 0.7;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  scratchTex = t;
  return t;
};

export interface PaintFinishDef {
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  /** Metallic flake normal strength. */
  flake: number;
  envMapIntensity: number;
  /** Thin-film pearl interference (MeshPhysicalMaterial iridescence). */
  iridescence: number;
  iridescenceIOR: number;
  /** Secondary colour shift mixed into the base colour for pearl finishes. */
  pearlTint: number;
}

/**
 * Paint finishes:
 * - metallic: deep flake base under a glossy clearcoat (strong specular reflections)
 * - gloss: solid colour, very smooth clearcoat, low metalness (sharp environment reflections)
 * - pearl: semi-metallic base + iridescent clearcoat that shifts hue at grazing angles
 * - matte: flat diffuse finish, almost no clearcoat and soft reflections
 */
export const FINISH_DEFS: Record<PaintFinish, PaintFinishDef> = {
  // Reflection strength is kept moderate on purpose: with a full-strength snow/sky environment
  // map an up-facing panel (roof, bonnet) mirrored the white snow so strongly that the roof
  // visually vanished against the background. These values keep the body colour readable on
  // every panel while keeping a glossy clearcoat highlight.
  metallic: { metalness: 0.56, roughness: 0.42, clearcoat: 1.0, clearcoatRoughness: 0.06, flake: 0.09, envMapIntensity: 0.9, iridescence: 0, iridescenceIOR: 1.3, pearlTint: 0 },
  gloss: { metalness: 0.2, roughness: 0.2, clearcoat: 1.0, clearcoatRoughness: 0.035, flake: 0.02, envMapIntensity: 1.0, iridescence: 0, iridescenceIOR: 1.3, pearlTint: 0 },
  pearl: { metalness: 0.4, roughness: 0.27, clearcoat: 1.0, clearcoatRoughness: 0.045, flake: 0.055, envMapIntensity: 1.05, iridescence: 0.42, iridescenceIOR: 1.9, pearlTint: 0.1 },
  matte: { metalness: 0.2, roughness: 0.58, clearcoat: 0.16, clearcoatRoughness: 0.48, flake: 0.015, envMapIntensity: 0.8, iridescence: 0, iridescenceIOR: 1.3, pearlTint: 0 },
};

/** Physical glass parameters shared by windscreen, side and rear glass (PBR, not a blue overlay). */
export const GLASS_PBR = {
  color: 0x0e161d,
  roughness: 0.035,
  opacity: 0.28,
  clearcoat: 1.0,
  clearcoatRoughness: 0.03,
  envMapIntensity: 1.35,
  ior: 1.52,
  reflectivity: 0.62,
  specularIntensity: 1.0,
} as const;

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
  /** Warm night backlighting for switches, knobs and steering-wheel buttons. */
  backlight: THREE.MeshStandardMaterial;
  /** Satin body accent paint (rally stripes, mirror accents, calipers / livery details). */
  accentPaint: THREE.MeshPhysicalMaterial;
  /** Daytime running light strips (cool white LED, always faintly lit). */
  drl: THREE.MeshStandardMaterial;
}

/**
 * Builds the full PBR material set for a car. Paint finish changes base roughness,
 * metalness, clearcoat and flake response; glass, rubber, plastics, chrome, leather and
 * lamp lenses each get their own physically plausible response.
 */
export const createCarMaterials = (spec: VehicleSpec, config: CarConfig, accentHex: number): CarMaterials => {
  const colorEntry = spec.paints.find((p) => p.id === config.color) ?? spec.paints[0];
  const fp = FINISH_DEFS[config.finish] ?? FINISH_DEFS.metallic;
  // 5.1 custom paint: a saved #rrggbb overrides the factory colour, finish still applies on top.
  const paintColor = new THREE.Color(isValidHexColor(config.customColor) ? config.customColor : colorEntry.hex);
  if (fp.pearlTint > 0) {
    // Pearl paints get a cool violet-blue flip in the base colour; iridescence adds the angle shift.
    paintColor.lerp(new THREE.Color(0x8fa6d8), fp.pearlTint);
  }

  const paint = new THREE.MeshPhysicalMaterial({
    color: paintColor, metalness: fp.metalness, roughness: fp.roughness / SCRATCH_BASE,
    roughnessMap: getScratchRoughness(),
    clearcoat: fp.clearcoat, clearcoatRoughness: fp.clearcoatRoughness,
    normalMap: getFlakeNormal(), normalScale: new THREE.Vector2(fp.flake, fp.flake),
    clearcoatNormalMap: getFlakeNormal(), clearcoatNormalScale: new THREE.Vector2(fp.flake * 0.3, fp.flake * 0.3),
    envMapIntensity: fp.envMapIntensity, reflectivity: 0.62,
    iridescence: fp.iridescence, iridescenceIOR: fp.iridescenceIOR,
    iridescenceThicknessMinimum: fpHueMin(fp), iridescenceThicknessMaximum: fpHueMax(fp),
  });
  // Roll off the clearcoat sun glint below the bloom threshold: a low sun behind the bonnet
  // otherwise bloomed into a large white patch that hid the paint colour.
  clampSurfaceGlare(paint, PAINT_HIGHLIGHT_LIMIT);

  const grain = getGrainNormal();
  const black = new THREE.MeshStandardMaterial({
    color: 0x15181c, roughness: 0.52, metalness: 0.12, normalMap: grain, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 0.55,
  });
  const gloss = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.09, metalness: 0.25, envMapIntensity: 1.35 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x2b3037, roughness: 0.34, metalness: 0.78, envMapIntensity: 0.95 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe5ea, roughness: 0.06, metalness: 1.0, envMapIntensity: 1.8 });
  const tint = TINT_PROFILE[config.tint] ?? TINT_PROFILE.clear;
  const headProfile = HEADLIGHT_PROFILE[config.headlights] ?? HEADLIGHT_PROFILE.stock;
  const glass = new THREE.MeshPhysicalMaterial({
    color: GLASS_PBR.color, roughness: GLASS_PBR.roughness, metalness: 0.0, transparent: true, opacity: tint.opacity,
    clearcoat: GLASS_PBR.clearcoat, clearcoatRoughness: GLASS_PBR.clearcoatRoughness, envMapIntensity: GLASS_PBR.envMapIntensity,
    ior: GLASS_PBR.ior, reflectivity: GLASS_PBR.reflectivity, specularIntensity: GLASS_PBR.specularIntensity,
    specularColor: new THREE.Color(0xffffff), side: THREE.DoubleSide, depthWrite: false,
  });
  const housing = new THREE.MeshStandardMaterial({ color: 0x0b0e12, roughness: 0.28, metalness: 0.6, envMapIntensity: 0.85 });
  const head = new THREE.MeshStandardMaterial({ color: headProfile.lens, emissive: headProfile.beam, emissiveIntensity: 3.4, roughness: 0.1, metalness: 0.1, toneMapped: true });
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
  // Warm amber switch / knob backlighting: glows softly in the dark, barely visible in daylight.
  const backlight = new THREE.MeshStandardMaterial({
    color: 0x2a1608, emissive: 0xff9448, emissiveIntensity: 0.85, roughness: 0.5, metalness: 0.1,
  });
  // Satin accent paint for livery details: picks up the car's accent colour with a soft clearcoat.
  const accentPaint = new THREE.MeshPhysicalMaterial({
    color: accentHex, metalness: 0.25, roughness: 0.34, clearcoat: 0.8, clearcoatRoughness: 0.12, envMapIntensity: 0.85,
  });
  // Cool white LED daytime running light strips (emissive intensity is driven per frame by CarVisual).
  const drl = new THREE.MeshStandardMaterial({
    color: 0xc8d8ea, emissive: 0xcfe2ff, emissiveIntensity: 0.5, roughness: 0.18, metalness: 0.05, toneMapped: true,
  });
  return {
    paint, black, gloss, trim, chrome, glass, housing, head, tail, reverse, amber, mirror,
    interior, seat, seatAccent, alu, exhaust, well, tire, lens, backlight, accentPaint, drl,
  };
};

function fpHueMin(fp: PaintFinishDef): number {
  return fp.iridescence > 0 ? 220 : 100;
}
function fpHueMax(fp: PaintFinishDef): number {
  return fp.iridescence > 0 ? 560 : 140;
}
