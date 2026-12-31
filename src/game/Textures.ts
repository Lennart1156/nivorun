import * as THREE from 'three';
import type { SurfaceId } from '../config/physics';

/** Fast integer lattice hash in [0, 1). */
const hash = (x: number, y: number, seed: number): number => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

/** Tileable value noise on a lattice of `period` cells. */
const tileValue = (u: number, v: number, period: number, seed: number): number => {
  const x = u * period;
  const y = v * period;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const m = (n: number) => ((n % period) + period) % period;
  const a = hash(m(xi), m(yi), seed);
  const b = hash(m(xi + 1), m(yi), seed);
  const c = hash(m(xi), m(yi + 1), seed);
  const d = hash(m(xi + 1), m(yi + 1), seed);
  const top = a + (b - a) * sx;
  const bot = c + (d - c) * sx;
  return top + (bot - top) * sy;
};

/** Tileable fractal noise in [0, 1]. */
const tileFbm = (u: number, v: number, basePeriod: number, octaves: number, seed: number): number => {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += amp * tileValue(u, v, p, seed + o * 79);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
};

interface TexOpts {
  size: number;
  albedo: (u: number, v: number, px: number, py: number) => [number, number, number];
  /** Height function for the normal map, in [0, 1]. */
  height: (u: number, v: number) => number;
  roughness?: (u: number, v: number) => number;
  normalStrength?: number;
  repeatX?: number;
  repeatY?: number;
  anisotropy: number;
  transparent?: boolean;
}

const makeTexture = (canvas: HTMLCanvasElement, srgb: boolean, repeatX: number, repeatY: number, anisotropy: number): THREE.CanvasTexture => {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
};

export interface ProceduralSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
  dispose: () => void;
}

/** Builds a tileable albedo + normal + roughness texture set on the CPU. */
export const proceduralSet = (o: TexOpts): ProceduralSet => {
  const n = o.size;
  const albedoCanvas = document.createElement('canvas');
  const normalCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albedoCanvas.width = albedoCanvas.height = n;
  normalCanvas.width = normalCanvas.height = n;
  roughCanvas.width = roughCanvas.height = n;
  const actx = albedoCanvas.getContext('2d')!;
  const nctx = normalCanvas.getContext('2d')!;
  const rctx = roughCanvas.getContext('2d')!;
  const aimg = actx.createImageData(n, n);
  const nimg = nctx.createImageData(n, n);
  const rimg = rctx.createImageData(n, n);
  const strength = o.normalStrength ?? 2.0;
  const eps = 1 / n;
  for (let y = 0; y < n; y++) {
    const v = y / n;
    for (let x = 0; x < n; x++) {
      const u = x / n;
      const i = (y * n + x) * 4;
      const [r, g, b] = o.albedo(u, v, x, y);
      aimg.data[i] = r; aimg.data[i + 1] = g; aimg.data[i + 2] = b; aimg.data[i + 3] = 255;
      // normal from height derivatives
      const hL = o.height((u - eps + 1) % 1, v);
      const hR = o.height((u + eps) % 1, v);
      const hD = o.height(u, (v - eps + 1) % 1);
      const hU = o.height(u, (v + eps) % 1);
      const dx = (hR - hL) * strength * n * 0.05;
      const dy = (hU - hD) * strength * n * 0.05;
      let nx = -dx, ny = -dy, nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      nimg.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      nimg.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nimg.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nimg.data[i + 3] = 255;
      const ro = o.roughness ? Math.max(0, Math.min(1, o.roughness(u, v))) : 0.85;
      const rb = Math.round(ro * 255);
      rimg.data[i] = rb; rimg.data[i + 1] = rb; rimg.data[i + 2] = rb; rimg.data[i + 3] = 255;
    }
  }
  actx.putImageData(aimg, 0, 0);
  nctx.putImageData(nimg, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  const map = makeTexture(albedoCanvas, true, o.repeatX ?? 1, o.repeatY ?? 1, o.anisotropy);
  const normalMap = makeTexture(normalCanvas, false, o.repeatX ?? 1, o.repeatY ?? 1, o.anisotropy);
  const roughnessMap = makeTexture(roughCanvas, false, o.repeatX ?? 1, o.repeatY ?? 1, o.anisotropy);
  return {
    map, normalMap, roughnessMap,
    dispose: () => { map.dispose(); normalMap.dispose(); roughnessMap.dispose(); },
  };
};

/** Draws crack lines into an existing canvas to add frozen-lake detail. */
const addIceCracks = (canvas: HTMLCanvasElement, seed: number, scale = 1): void => {
  const ctx = canvas.getContext('2d')!;
  const n = canvas.width;
  let s = seed >>> 0;
  const rnd = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  ctx.lineCap = 'round';
  for (let c = 0; c < 26; c++) {
    let x = rnd() * n;
    let y = rnd() * n;
    let ang = rnd() * Math.PI * 2;
    ctx.strokeStyle = `rgba(245, 252, 255, ${0.16 + rnd() * 0.24})`;
    ctx.lineWidth = (0.6 + rnd() * 1.3) * scale;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const segs = 4 + Math.floor(rnd() * 9);
    for (let k = 0; k < segs; k++) {
      ang += (rnd() - 0.5) * 1.15;
      const len = (8 + rnd() * 26) * scale;
      x += Math.cos(ang) * len;
      y += Math.sin(ang) * len;
      ctx.lineTo(x, y);
      if (rnd() < 0.22) {
        // small branch
        const bx = x + Math.cos(ang + 0.9) * len * 0.5;
        const by = y + Math.sin(ang + 0.9) * len * 0.5;
        ctx.moveTo(x, y);
        ctx.lineTo(bx, by);
        ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }
};

/** Draws tar-sealed seams, hairline cracks and pale aggregate specks into the asphalt albedo canvas. */
const addAsphaltCracks = (canvas: HTMLCanvasElement, seed: number, scale = 1): void => {
  const ctx = canvas.getContext('2d')!;
  const n = canvas.width;
  let s = seed >>> 0;
  const rnd = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  ctx.lineCap = 'round';
  // Repaired seams: slightly darker, wider wandering bands.
  for (let c = 0; c < 5; c++) {
    let x = rnd() * n, y = rnd() * n, ang = rnd() * Math.PI * 2;
    ctx.strokeStyle = `rgba(18,20,24,${0.18 + rnd() * 0.12})`;
    ctx.lineWidth = (1.4 + rnd() * 1.6) * scale;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 14; k++) {
      ang += (rnd() - 0.5) * 0.7;
      x += Math.cos(ang) * (14 + rnd() * 22) * scale;
      y += Math.sin(ang) * (14 + rnd() * 22) * scale;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // Fine cracks, some with a side branch.
  for (let c = 0; c < 22; c++) {
    let x = rnd() * n, y = rnd() * n, ang = rnd() * Math.PI * 2;
    ctx.strokeStyle = `rgba(13,15,19,${0.3 + rnd() * 0.3})`;
    ctx.lineWidth = (0.5 + rnd() * 0.9) * scale;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const segs = 5 + Math.floor(rnd() * 9);
    for (let k = 0; k < segs; k++) {
      ang += (rnd() - 0.5) * 0.9;
      const len = (4 + rnd() * 13) * scale;
      x += Math.cos(ang) * len;
      y += Math.sin(ang) * len;
      ctx.lineTo(x, y);
      if (k === Math.floor(segs / 2) && rnd() < 0.75) {
        const bx = x + Math.cos(ang + 0.8) * len * 0.9;
        const by = y + Math.sin(ang + 0.8) * len * 0.9;
        ctx.moveTo(x, y);
        ctx.lineTo(bx, by);
        ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }
  // Pale aggregate / salt flecks that catch low light.
  ctx.fillStyle = 'rgba(188,194,203,0.32)';
  for (let i = 0; i < Math.round(130 * scale); i++) {
    const x = rnd() * n, y = rnd() * n;
    ctx.beginPath();
    ctx.arc(x, y, (0.45 + rnd() * 0.95) * Math.max(0.5, scale), 0, Math.PI * 2);
    ctx.fill();
  }
};

export const ROAD_REPEAT_V = 1 / 7; // one texture tile every 7 m along the road

/**
 * Radiance limit (linear HDR, before tone mapping) for snow, rail and roadside surfaces.
 * The composer renders to a linear buffer and the bloom pass keeps everything above its 2.35
 * threshold, so a headlight pool on a snowbank or guardrail 1–2 m ahead of the car would
 * otherwise over-expose into a large white glow. Clamping these surfaces just below the
 * threshold keeps the beam pool bright white on screen without feeding the bloom.
 */
export const GLARE_LIMIT = 1.9;

/** Radiance below which clampSurfaceGlare leaves a surface untouched (start of the soft knee). */
export const GLARE_KNEE = 0.8;

/** Snow subsurface-scattering glow strength shared by all snow surfaces (0..1). */
export const SNOW_SCATTER = 0.16;

/**
 * Radiance cap for car paint (linear HDR, before tone mapping). In low winter sun the clearcoat
 * reflection of the sun peaked far above the bloom threshold (2.35) and smeared a large white
 * blob over the bonnet. Capping paint just below that threshold keeps a crisp highlight without
 * a bloom halo.
 */
export const PAINT_HIGHLIGHT_LIMIT = 2.2;

/**
 * Adds a highlight roll-off to a lit surface material (snow, rails, roadside props). Radiance
 * above `max` is compressed smoothly into [GLARE_KNEE, max] instead of clipping, so a headlight
 * pool on a surface 1–2 m ahead of the car stays bright white with soft gradation and never
 * reaches the bloom pass threshold (2.35, see Engine.applyGraphics). Everything below the knee
 * is unchanged. `max` must be above the knee.
 *
 * `scatter` (0..1, optional) adds a snow subsurface-scattering glow: direct sunlight wraps past
 * the shading terminator and shines through the snow when the sun is behind it, so the snow
 * glows softly instead of ending in a hard shaded edge. 0 keeps the material to the glare
 * roll-off only.
 */
export const clampSurfaceGlare = (mat: THREE.MeshStandardMaterial, max = GLARE_LIMIT, scatter = 0): void => {
  if (!(max > GLARE_KNEE)) throw new RangeError(`clampSurfaceGlare: max ${max} must be above the knee ${GLARE_KNEE}`);
  const limit = max.toFixed(2);
  const knee = GLARE_KNEE.toFixed(2);
  const rawScatter = Number.isFinite(scatter) ? Math.min(1, Math.max(0, scatter)) : 0;
  const sss = rawScatter < 0.001 ? 0 : rawScatter;
  const sssAmount = sss.toFixed(3);
  mat.onBeforeCompile = (shader) => {
    if (sss > 0) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSnowGlowView;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvSnowGlowView = - mvPosition.xyz;');
    }
    let injection = '';
    if (sss > 0) {
      injection +=
        `#if NUM_DIR_LIGHTS > 0\n` +
        // With cascaded shadows the one sun is present as several directional lights (one per
        // cascade), so the glow is shared between them instead of adding up once per cascade.
        `  #ifdef USE_CSM\n` +
        `  float snowWeight = 1.0 / float(NUM_DIR_LIGHTS);\n` +
        `  #else\n` +
        `  float snowWeight = 1.0;\n` +
        `  #endif\n` +
        `  vec3 snowGlowV = normalize(vSnowGlowView);\n` +
        `  for (int i = 0; i < NUM_DIR_LIGHTS; i++) {\n` +
        `    vec3 snowGlowL = directionalLights[i].direction;\n` +
        `    float snowWrap = clamp(dot(normal, snowGlowL) * 0.5 + 0.5, 0.0, 1.0);\n` +
        `    float snowBack = pow(clamp(dot(snowGlowV, -snowGlowL), 0.0, 1.0), 3.0);\n` +
        `    outgoingLight += directionalLights[i].color * snowWeight * (snowWrap * snowWrap * 0.35 + snowBack * 0.6) * ${sssAmount};\n` +
        `  }\n` +
        `#endif\n`;
    }
    injection +=
      `float glareMax = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));\n` +
      `if (glareMax > ${knee}) { float span = ${limit} - ${knee}; float over = glareMax - ${knee};\n` +
      `  outgoingLight *= (${knee} + span * over / (over + span)) / glareMax; }\n`;
    if (sss > 0) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSnowGlowView;');
    }
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', injection + '#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => (sss > 0 ? `glareClamp:${limit}:snow${sssAmount}` : `glareClamp:${limit}`);
};

export class WorldMaterials {
  readonly quality: 'low' | 'medium' | 'high';
  readonly anisotropy: number;
  private readonly owned: ProceduralSet[] = [];
  private readonly textures: THREE.Texture[] = [];

  readonly snow: ProceduralSet;
  readonly asphalt: ProceduralSet;
  readonly packedSnow: ProceduralSet;
  readonly looseSnow: ProceduralSet;
  readonly gravel: ProceduralSet;
  readonly ice: ProceduralSet;
  readonly iceCracked: ProceduralSet;
  readonly wood: ProceduralSet;
  readonly stone: ProceduralSet;

  readonly roadMats: Record<SurfaceId, THREE.MeshStandardMaterial>;
  readonly snowRunoffMat: THREE.MeshStandardMaterial;

  constructor(anisotropy: number, quality: 'low' | 'medium' | 'high') {
    this.anisotropy = Math.min(8, Math.max(1, anisotropy));
    this.quality = quality;
    const size = quality === 'low' ? 128 : quality === 'medium' ? 256 : 512;
    const an = this.anisotropy;
    const track = (set: ProceduralSet) => { this.owned.push(set); return set; };

    // PBR snow: bright neutral albedo, gentle low-frequency relief (a strong high-frequency bump
    // broke the sunlit snow into dark blue facets) and a roughness map with cold ice-crystal
    // sparkle points that catch the low sun.
    this.snow = track(proceduralSet({
      size, anisotropy: an, repeatX: 1, repeatY: 1, normalStrength: 0.14,
      albedo: (u, v) => {
        const n = tileFbm(u, v, 5, 4, 11);
        const fine = tileValue(u, v, 64, 23);
        const sparkle = fine > 0.975 ? 6 : 0;
        const base = 226 + (n - 0.5) * 20 + (fine - 0.5) * 4 + sparkle;
        return [base + 2, base + 4, base + 8];
      },
      height: (u, v) => tileFbm(u, v, 4, 3, 31) * 0.8 + tileValue(u, v, 14, 7) * 0.2,
      roughness: (u, v) => {
        const fine = tileValue(u, v, 64, 23);
        return 0.8 + tileFbm(u, v, 10, 3, 41) * 0.14 - (fine > 0.975 ? 0.14 : 0);
      },
    }));

    this.asphalt = track(proceduralSet({
      size, anisotropy: an, normalStrength: 1.9,
      albedo: (u, v) => {
        const big = tileFbm(u, v, 4, 3, 51);
        const fine = hash(Math.floor(u * size), Math.floor(v * size), 9);
        const g = 50 + (big - 0.5) * 16 + (fine - 0.5) * 26;
        return [g + 2, g + 2, g + 5];
      },
      height: (u, v) => hash(Math.floor(u * 256), Math.floor(v * 256), 17) * 0.6 + tileFbm(u, v, 26, 3, 71) * 0.4,
      roughness: (u, v) => 0.78 + tileFbm(u, v, 20, 3, 81) * 0.14,
    }));
    // Cracks, sealed seams and aggregate break up the repeating tarmac pattern (dry + wet asphalt
    // share this procedural set; the wet material adds its own low roughness for a rain sheen).
    addAsphaltCracks(this.asphalt.map.image as HTMLCanvasElement, 53, Math.max(0.5, size / 512));
    this.asphalt.map.needsUpdate = true;

    // Ploughed packed snow: clean white surface, two compacted grey-blue wheel ruts with a snowy
    // centre ridge and plough edge, polished (low roughness) inside the ruts.
    this.packedSnow = track(proceduralSet({
      size, anisotropy: an, normalStrength: 0.7,
      albedo: (u, v) => {
        const n = tileFbm(u, v, 5, 4, 101);
        const streak = tileValue(u, v, 60, 0);
        // Two wheel ruts polished into the packed snow, with a wavy periodic centre.
        const wave = 0.022 * Math.sin(v * Math.PI * 4 + 0.7) + 0.01 * Math.sin(v * Math.PI * 10 + 1.3);
        const l1 = Math.exp(-Math.pow((u - 0.405 - wave) / 0.052, 2));
        const l2 = Math.exp(-Math.pow((u - 0.595 + wave) / 0.052, 2));
        const lane = Math.min(1, l1 + l2);
        const icePatch = tileFbm(u, v, 4, 3, 131) > 0.68 ? 0.28 : 0;
        let r = 230 + (n - 0.5) * 16;
        let g = 234 + (n - 0.5) * 14;
        let b = 240 + (n - 0.5) * 10;
        const d = Math.min(1, lane * (0.34 + streak * 0.26) + icePatch * 0.22);
        r = r + (196 - r) * d;
        g = g + (207 - g) * d;
        b = b + (220 - b) * d;
        return [r, g, b];
      },
      height: (u, v) => {
        const wave = 0.022 * Math.sin(v * Math.PI * 4 + 0.7);
        const lane = Math.exp(-Math.pow((u - 0.405 - wave) / 0.06, 2)) + Math.exp(-Math.pow((u - 0.595 + wave) / 0.06, 2));
        return tileFbm(u, v, 12, 4, 141) * 0.6 + tileValue(u, v, 44, 151) * 0.18 - Math.min(1, lane) * 0.24;
      },
      roughness: (u, v) => {
        const wave = 0.022 * Math.sin(v * Math.PI * 4 + 0.7);
        const lane = Math.exp(-Math.pow((u - 0.405 - wave) / 0.055, 2)) + Math.exp(-Math.pow((u - 0.595 + wave) / 0.055, 2));
        const icePatch = tileFbm(u, v, 4, 3, 131) > 0.68 ? 0.1 : 0;
        // Matte compacted snow with only a slight sheen in the polished ruts (a glossy rut
        // mirrored the blue sky and turned the whole road into a blue-grey patchwork).
        return 0.86 - Math.min(1, lane) * 0.14 - icePatch;
      },
    }));

    this.looseSnow = track(proceduralSet({
      size, anisotropy: an, normalStrength: 1.1,
      albedo: (u, v) => {
        const n = tileFbm(u, v, 14, 4, 161);
        const clump = tileValue(u, v, 42, 171);
        const wave = 0.02 * Math.sin(v * Math.PI * 6 + 0.4);
        const lane = Math.exp(-Math.pow((u - 0.40 - wave) / 0.07, 2)) + Math.exp(-Math.pow((u - 0.60 + wave) / 0.07, 2));
        let r = 226 + (n - 0.5) * 26 + (clump - 0.5) * 8;
        let g = 232 + (n - 0.5) * 22;
        let b = 240 + (n - 0.5) * 16;
        const d = Math.min(1, lane * (0.4 + n * 0.35));
        r += (162 - r) * d; g += (178 - g) * d; b += (198 - b) * d;
        return [r, g, b];
      },
      height: (u, v) => tileFbm(u, v, 18, 4, 181) * 0.65 + tileValue(u, v, 64, 191) * 0.35,
      roughness: (u, v) => 0.82 + tileFbm(u, v, 20, 2, 201) * 0.12,
    }));

    this.gravel = track(proceduralSet({
      size, anisotropy: an, normalStrength: 2.4,
      albedo: (u, v) => {
        const big = tileFbm(u, v, 5, 3, 211);
        const peb = hash(Math.floor(u * 120), Math.floor(v * 120), 221);
        const peb2 = tileValue(u, v, 38, 231);
        const g = 88 + (big - 0.5) * 34 + (peb - 0.5) * 52 + (peb2 - 0.5) * 28;
        return [g + 10, g + 2, g - 8];
      },
      height: (u, v) => tileFbm(u, v, 36, 3, 241) * 0.4 + hash(Math.floor(u * 150), Math.floor(v * 150), 251) * 0.6,
      roughness: (u, v) => 0.86 + tileFbm(u, v, 24, 2, 261) * 0.1,
    }));

    const iceAlbedo = (u: number, v: number): [number, number, number] => {
      const n = tileFbm(u, v, 4, 4, 271);
      const fine = tileValue(u, v, 50, 281);
      const streak = tileFbm(u, v * 1.0, 3, 2, 291);
      const t = 0.5 + (n - 0.5) * 0.8 + (fine - 0.5) * 0.1 + (streak - 0.5) * 0.3;
      return [150 + t * 62, 186 + t * 52, 218 + t * 32];
    };
    this.ice = track(proceduralSet({
      size, anisotropy: an, normalStrength: 0.9,
      albedo: iceAlbedo,
      height: (u, v) => tileFbm(u, v, 8, 3, 301) * 0.8 + tileValue(u, v, 80, 311) * 0.2,
      roughness: (u, v) => 0.08 + tileFbm(u, v, 6, 3, 321) * 0.2,
    }));

    const cracked = proceduralSet({
      size, anisotropy: an, normalStrength: 1.1,
      albedo: iceAlbedo,
      height: (u, v) => tileFbm(u, v, 10, 3, 331) * 0.7 + tileValue(u, v, 70, 341) * 0.3,
      roughness: (u, v) => 0.07 + tileFbm(u, v, 7, 3, 351) * 0.18,
    });
    addIceCracks(cracked.map.image as HTMLCanvasElement, 77, size / 512);
    cracked.map.needsUpdate = true;
    this.iceCracked = track(cracked);

    this.wood = track(proceduralSet({
      size: quality === 'high' ? 256 : 128, anisotropy: an, normalStrength: 1.6, repeatX: 1, repeatY: 1,
      albedo: (u, v) => {
        const grain = tileFbm(u * 3, v * 0.4, 8, 3, 361);
        const plank = Math.floor(v * 8);
        const seam = Math.abs((v * 8) % 1 - 0.5) > 0.46 ? 0.62 : 1;
        const g = (72 + grain * 56) * seam + (hash(plank, 0, 371) - 0.5) * 16;
        return [g + 20, g - 2, g - 22];
      },
      height: (u, v) => tileFbm(u * 2, v * 2, 12, 3, 381) * 0.6 + (Math.abs((v * 8) % 1 - 0.5) > 0.45 ? 0 : 0.4),
      roughness: () => 0.8,
    }));

    this.stone = track(proceduralSet({
      size: quality === 'high' ? 256 : 128, anisotropy: an, normalStrength: 2.2,
      albedo: (u, v) => {
        const n = tileFbm(u, v, 8, 4, 391);
        const joint = Math.min(Math.abs((u * 4) % 1 - 0.5), Math.abs((v * 3 + Math.floor(u * 4) * 0.5) % 1 - 0.5));
        const dark = joint > 0.44 ? 0.62 : 1;
        const g = (86 + n * 70) * dark;
        return [g + 4, g + 2, g - 2];
      },
      height: (u, v) => tileFbm(u, v, 10, 4, 401),
      roughness: () => 0.9,
    }));

    const mkRoad = (
      set: ProceduralSet, opts: Partial<THREE.MeshStandardMaterialParameters> & { repeatV?: number } = {},
    ): THREE.MeshStandardMaterial => {
      // Clone textures so each surface can have its own V repeat.
      const clone = (t: THREE.Texture) => {
        const c = t.clone();
        c.repeat.set(1, opts.repeatV ?? 1);
        c.needsUpdate = true;
        this.textures.push(c);
        return c;
      };
      const { repeatV: rv, ...matOpts } = opts;
      void rv;
      const mat = new THREE.MeshStandardMaterial({
        map: clone(set.map),
        normalMap: clone(set.normalMap),
        roughnessMap: clone(set.roughnessMap!),
        metalness: 0.0,
        roughness: 1.0,
        ...matOpts,
      });
      mat.envMapIntensity = 0.75;
      return mat;
    };

    this.roadMats = {
      dry_asphalt: mkRoad(this.asphalt, { normalScale: new THREE.Vector2(0.9, 0.9), repeatV: ROAD_REPEAT_V, roughness: 0.95, envMapIntensity: 0.8 }),
      // Wet asphalt (NIVORUN 5.0): a tighter specular lobe and stronger sky reflection give the
      // rain-soaked sheen without turning the surface chrome. Packed snow keeps its rougher,
      // texture-preserving surface (a lower roughness washed the ruts out under the bright sky).
      wet_asphalt: mkRoad(this.asphalt, { normalScale: new THREE.Vector2(0.78, 0.78), repeatV: ROAD_REPEAT_V, color: new THREE.Color(0x84909c), roughness: 0.29, envMapIntensity: 1.55 }),
      packed_snow: mkRoad(this.packedSnow, { normalScale: new THREE.Vector2(0.35, 0.35), repeatV: ROAD_REPEAT_V, color: new THREE.Color(0xdce5ee), roughness: 1.0, envMapIntensity: 0.65 }),
      loose_snow: mkRoad(this.looseSnow, { normalScale: new THREE.Vector2(0.55, 0.55), repeatV: ROAD_REPEAT_V, color: new THREE.Color(0xe4ebf2), roughness: 1.0, envMapIntensity: 0.7 }),
      gravel: mkRoad(this.gravel, { normalScale: new THREE.Vector2(1.0, 1.0), repeatV: ROAD_REPEAT_V, roughness: 1.0, envMapIntensity: 0.65 }),
      ice: mkRoad(this.iceCracked, { normalScale: new THREE.Vector2(0.3, 0.3), repeatV: ROAD_REPEAT_V, color: new THREE.Color(0xaed0e8), roughness: 0.5, envMapIntensity: 1.25 }),
      deep_snow: mkRoad(this.looseSnow, { normalScale: new THREE.Vector2(0.6, 0.6), repeatV: ROAD_REPEAT_V, color: new THREE.Color(0xd9e2ec), roughness: 1.0, envMapIntensity: 0.65 }),
    };
    // Light snow and ice on the carriageway: no bloom from the near-field headlight pool.
    // The snow surfaces also glow softly in sunlight (subsurface scattering).
    for (const id of ['packed_snow', 'loose_snow', 'deep_snow'] as const) clampSurfaceGlare(this.roadMats[id], GLARE_LIMIT, SNOW_SCATTER);
    clampSurfaceGlare(this.roadMats.ice);

    // Terrain snow: vertex colours carry rock / dirt variation, the texture adds grain and normals.
    const snowMap = this.snow.map.clone(); snowMap.repeat.set(1, 1);
    const snowNrm = this.snow.normalMap.clone(); snowNrm.repeat.set(1, 1);
    const snowRgh = this.snow.roughnessMap!.clone(); snowRgh.repeat.set(1, 1);
    this.textures.push(snowMap, snowNrm, snowRgh);
    this.snowRunoffMat = new THREE.MeshStandardMaterial({
      map: snowMap,
      normalMap: snowNrm,
      roughnessMap: snowRgh,
      vertexColors: true,
      roughness: 1.0,
      metalness: 0.0,
      normalScale: new THREE.Vector2(0.5, 0.5),
      envMapIntensity: 0.45,
    });
    // Snowbanks next to the road must stay bright white, not bloom into a glare when lit closely.
    clampSurfaceGlare(this.snowRunoffMat, GLARE_LIMIT, SNOW_SCATTER);
  }

  /** Apply texture quality scaling to anisotropy (called when settings change). */
  setAnisotropy(aniso: number): void {
    const v = Math.min(8, Math.max(1, aniso));
    const all = [...this.owned.flatMap((s) => [s.map, s.normalMap, s.roughnessMap!]), ...this.textures];
    for (const t of all) t.anisotropy = v;
  }

  dispose(): void {
    for (const s of this.owned) s.dispose();
    for (const t of this.textures) t.dispose();
    for (const m of Object.values(this.roadMats)) m.dispose();
    this.snowRunoffMat.dispose();
  }
}
