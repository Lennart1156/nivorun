import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { WEATHER_PRESETS, hdriUrlFor, type WeatherId, type WeatherPreset } from '../config/weather';
import { clamp, damp, lerp } from '../core/math';
import { ATMO, applyAtmosphereShader } from './Atmosphere';

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w; // always at far plane
}
`;

const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform float uCloudCover;
uniform float uCloudSoftness;
uniform float uTime;
uniform float uAurora;
uniform sampler2D uHdrMap;
uniform float uHdrMix;
uniform float uHdrIntensity;
uniform vec3 uHdrHaze;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // Sky gradient: horizon haze to zenith.
  float t = pow(clamp(h, 0.0, 1.0), 0.55);
  vec3 col = mix(uHorizon, uZenith, t);
  // Warm scattering toward the sun near the horizon.
  float sunAmount = max(dot(d, uSunDir), 0.0);
  float lowSun = pow(1.0 - clamp(abs(h), 0.0, 1.0), 5.0);
  col += uSunColor * pow(sunAmount, 6.0) * lowSun * 0.32 * clamp(uSunIntensity, 0.0, 4.0);

  // Sun disc + soft halo.
  float disc = smoothstep(0.99955, 0.99985, sunAmount);
  col += uSunColor * disc * 9.0 * clamp(uSunIntensity * 0.5, 0.0, 1.6);
  col += uSunColor * pow(sunAmount, 128.0) * 0.9 * clamp(uSunIntensity * 0.4, 0.0, 1.2);

  // Clouds projected on a virtual dome plane.
  if (h > 0.015) {
    vec2 cp = d.xz / (h + 0.12) * 0.62;
    vec2 wind = vec2(uTime * 0.008, uTime * 0.004);
    float n = fbm(cp * 2.1 + wind);
    float n2 = fbm(cp * 5.6 - wind * 1.7 + 4.2);
    float shape = n * 0.72 + n2 * 0.28;
    float cover = mix(1.0, 0.22, uCloudCover);
    float cloud = smoothstep(cover - 0.18, cover + 0.28 - uCloudSoftness * 0.12, shape);
    cloud *= smoothstep(0.015, 0.16, h);
    // Cloud colour: darker bases, brighter silver edges.
    float lit = smoothstep(0.2, 0.85, shape) * (0.35 + 0.4 * uCloudSoftness);
    vec3 cloudDark = mix(uHorizon, uZenith, 0.25) * 0.72;
    vec3 cloudLight = mix(uHorizon, vec3(1.0), 0.55) + uSunColor * 0.12 * uSunIntensity;
    vec3 ccol = mix(cloudDark, cloudLight, clamp(lit + pow(sunAmount, 4.0) * 0.35, 0.0, 1.0));
    col = mix(col, ccol, cloud * 0.92);
  }

  // Stars: only visible when the zenith is dark (night presets).
  float zenithLum = dot(uZenith, vec3(0.299, 0.587, 0.114));
  float nightF = smoothstep(0.085, 0.018, zenithLum);
  if (nightF > 0.001 && h > 0.0) {
    vec2 sp = d.xz / (h + 0.32) * 150.0;
    vec2 cell = floor(sp);
    float rnd = hash(cell);
    if (rnd > 0.915) {
      vec2 f = fract(sp) - 0.5;
      vec2 jit = (vec2(hash(cell + 7.0), hash(cell + 13.0)) - 0.5) * 0.6;
      float star = smoothstep(0.26, 0.04, length(f + jit));
      float tw = 0.62 + 0.38 * sin(uTime * 2.4 + rnd * 60.0);
      float vis = nightF * smoothstep(0.0, 0.16, h) * (1.0 - clamp(uCloudCover * 1.1, 0.0, 0.85));
      col += vec3(0.86, 0.92, 1.0) * star * tw * vis;
    }
  }

  // Moon: cool disc + soft halo opposite the (dim) night sun, so the night sky has a visible light
  // source that also reflects in the paint, glass and snow environment map.
  if (nightF > 0.001) {
    vec3 moonDir = normalize(vec3(-uSunDir.x, max(0.34, abs(uSunDir.y) * 0.6 + 0.28), -uSunDir.z));
    float md = max(dot(d, moonDir), 0.0);
    float moon = smoothstep(0.99945, 0.9998, md);
    float halo = pow(md, 180.0) * 0.22 + pow(md, 24.0) * 0.05;
    float mvis = nightF * (1.0 - clamp(uCloudCover * 0.6, 0.0, 0.65)) * smoothstep(0.0, 0.08, h);
    col += vec3(0.82, 0.88, 1.0) * (moon * 1.35 + halo) * mvis;
  }

  // Aurora ribbons (optional, enabled only by presets that ask for it).
  if (uAurora > 0.001 && h > 0.01) {
    float az = atan(d.z, d.x);
    float warp = fbm(d.xz * 1.7 + vec2(uTime * 0.012, 0.0));
    float warp2 = fbm(d.xz * 4.3 - vec2(0.0, uTime * 0.018) + 4.7);
    float bandA = sin(d.x * 5.2 + d.z * 3.4 + warp * 5.5 + uTime * 0.045) * 0.5 + 0.5;
    float curtainA = smoothstep(0.35, 0.95, bandA);
    curtainA *= curtainA * (0.35 + 0.65 * smoothstep(0.25, 0.75, warp2));
    float rays = 0.5 + 0.5 * sin(az * 46.0 + warp * 9.0 + uTime * 0.2);
    rays *= 0.55 + 0.45 * fbm(vec2(az * 12.0, warp * 3.0 + uTime * 0.04));
    float hMask = smoothstep(0.02, 0.2, h) * (1.0 - smoothstep(0.34, 0.78, h));
    float k = curtainA * (0.45 + 0.55 * rays) * hMask;
    vec3 green = vec3(0.11, 0.9, 0.5);
    vec3 teal = vec3(0.16, 0.62, 0.72);
    vec3 violet = vec3(0.42, 0.32, 0.92);
    vec3 ac = mix(green, teal, smoothstep(0.08, 0.3, h));
    ac = mix(ac, violet, smoothstep(0.34, 0.72, h));
    col += ac * k * uAurora * 0.62;
    float bandB = sin(d.x * 3.4 - d.z * 4.8 + warp2 * 6.0 - uTime * 0.03) * 0.5 + 0.5;
    float curtainB = smoothstep(0.5, 1.0, bandB);
    float hMaskB = smoothstep(0.2, 0.42, h) * (1.0 - smoothstep(0.62, 0.95, h));
    col += mix(teal, violet, 0.5) * curtainB * curtainB * hMaskB * (0.5 + 0.5 * rays) * uAurora * 0.22;
  }

  // Photographic HDRI sky (CC0, Poly Haven): real cloud, sun and horizon detail above the horizon.
  // Below the horizon line the dome fades into the procedural haze colour so the far ground band of
  // the photo never shows behind the terrain and mountains.
  if (uHdrMix > 0.001) {
    vec2 huv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(h, -1.0, 1.0)) * 0.31830989 + 0.5);
    vec3 hc = texture2D(uHdrMap, huv).rgb * uHdrIntensity;
    float above = smoothstep(0.005, 0.085, h);
    vec3 hdriCol = mix(uHdrHaze, hc, above);
    // Extra horizon haze band: distant ridges melt into the valley air.
    float band = 1.0 - smoothstep(0.0, 0.12, h);
    hdriCol = mix(hdriCol, uHorizon, band * 0.45);
    col = mix(col, hdriCol, uHdrMix);
  }

  // Below the horizon: fade into a dim ground haze so the dome reads as distant terrain.
  if (h < 0.0) {
    float gt = smoothstep(0.0, -0.22, h);
    col = mix(col, mix(uHorizon, uGround, 0.75) * 0.8, gt);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface SkyState {
  preset: WeatherPreset;
  fogDensity: number;
  windStrength: number;
}

interface HdrEntry {
  tex: THREE.DataTexture;
  envRT: THREE.WebGLRenderTarget | null;
}

interface CompileShader {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, { value: unknown }>;
}

const _c1 = new THREE.Color();
const _c2 = new THREE.Color();

/** Sum of linear RGB channel differences between a live colour and a weather preset hex. */
const colorDelta = (live: THREE.Color, hex: number): number => {
  _c1.set(hex);
  return Math.abs(live.r - _c1.r) + Math.abs(live.g - _c1.g) + Math.abs(live.b - _c1.b);
};

/** Shadow distance (CSM maxFar, metres) for each shadow map size setting. */
export const CASCADE_FAR: Record<number, number> = { 512: 70, 1024: 110, 2048: 150, 4096: 200 };
/** Number of cascades. Three: near (crisp around the car), mid, far (long low-sun shadows). */
export const CASCADE_COUNT = 3;

export class Sky {
  readonly sunDir = new THREE.Vector3(0.3, 0.5, -0.8);
  /** First cascade light (kept for diagnostics / older helpers). */
  readonly sun: THREE.DirectionalLight;
  readonly lights: THREE.DirectionalLight[];
  readonly csm: CSM;
  readonly hemi: THREE.HemisphereLight;
  readonly ambient: THREE.AmbientLight;
  readonly fog: THREE.FogExp2;
  readonly dome: THREE.Mesh;
  readonly wind = new THREE.Vector3(1, 0, 0.3);

  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly material: THREE.ShaderMaterial;
  private readonly envScene = new THREE.Scene();
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envDirty = false;
  private envTimer = 0;
  private envMode: 'proc' | 'hdr' = 'proc';
  private envEntry: HdrEntry | null = null;
  private readonly hdri = new Map<string, HdrEntry>();
  private activeHdri: HdrEntry | null = null;
  private textureQuality = 'high';
  private readonly csmMaterials = new WeakSet<THREE.Material>();
  private lastFov = -1;
  private lastAspect = -1;
  private lastNear = -1;
  private shadowsOn = true;

  private readonly cur = {
    zenith: new THREE.Color(), horizon: new THREE.Color(), ground: new THREE.Color(),
    sunColor: new THREE.Color(), sunIntensity: 3, sunDir: new THREE.Vector3(0.3, 0.5, -0.8),
    hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), hemiIntensity: 1, ambientIntensity: 0.4,
    fogColor: new THREE.Color(), fogDensity: 0.002, fogB: 0.02, aerial: 0, cloudCover: 0.5, cloudSoftness: 0.5,
    exposure: 1, envIntensity: 1, aurora: 0, sunElevation: 20, sunAzimuth: 45, hdriMix: 0,
  };
  private target: WeatherPreset;
  private weatherId: WeatherId;
  private time = 0;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, weather: WeatherId, camera: THREE.PerspectiveCamera) {
    this.scene = scene;
    this.renderer = renderer;
    this.camera = camera;
    this.target = WEATHER_PRESETS[weather];
    this.weatherId = weather;
    scene.fog = this.fog = new THREE.FogExp2(0xbfc9d3, 0.002);
    this.hemi = new THREE.HemisphereLight(0xcfe0ff, 0x7d8fa8, 1.0);
    scene.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0x9fb6cc, 0.35);
    scene.add(this.ambient);

    // Cascaded shadow maps: three lights covering near / mid / far distances from the camera.
    // CSM.lightDirection is the travel direction of the light rays (from the sun toward the ground).
    this.csm = new CSM({
      maxFar: CASCADE_FAR[2048], cascades: CASCADE_COUNT, mode: 'practical', parent: scene,
      shadowMapSize: 2048, lightDirection: this.sunDir.clone().negate(), camera, lightIntensity: 3.2,
      lightNear: 0.5, lightFar: 600, lightMargin: 180, shadowBias: -0.00045,
    });
    this.lights = this.csm.lights as THREE.DirectionalLight[];
    this.sun = this.lights[0];
    for (const l of this.lights) {
      l.shadow.radius = 2.4;
      l.shadow.bias = -0.00045;
      l.shadow.normalBias = 0.04;
    }

    this.material = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() },
        uSunIntensity: { value: 1 }, uCloudCover: { value: 0.5 }, uCloudSoftness: { value: 0.5 },
        uTime: { value: 0 }, uAurora: { value: 0 },
        uHdrMap: { value: null }, uHdrMix: { value: 0 }, uHdrIntensity: { value: 1 }, uHdrHaze: { value: new THREE.Color() },
      },
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), this.material);
    this.dome.scale.setScalar(1);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    this.dome.name = 'sky-dome';
    // The dome follows the camera and is drawn as an infinite sphere in view space (see onBeforeRender).
    this.dome.onBeforeRender = (r, _s, camera) => {
      this.dome.matrixWorld.makeScale(50, 50, 50).setPosition(camera.position);
      this.dome.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, this.dome.matrixWorld);
      this.dome.normalMatrix.getNormalMatrix(this.dome.modelViewMatrix);
      void r;
    };
    scene.add(this.dome);

    // Environment source scene uses the same shader but ignores tonemapping/output chunks.
    const envMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false,
      uniforms: this.material.uniforms,
    });
    const envDome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), envMat);
    envDome.frustumCulled = false;
    this.envScene.add(envDome);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();

    this.snap(weather);
  }

  /**
   * Loads the HDRI sky for the active weather at the requested texture quality (from public/,
   * relative path). Only the needed resolution is fetched: the 1k copy on low/medium, the 2k
   * original on high/ultra. A missing file is not fatal: the preset falls back to its procedural
   * sky colours (and to the 2k file when the 1k copy is unavailable).
   */
  async init(textureQuality = 'high'): Promise<void> {
    this.textureQuality = textureQuality;
    await this.ensureHdri(this.target);
  }

  /** Loads the HDRI for one preset (reduced copy first when allowed, 2k fallback). */
  private async ensureHdri(preset: WeatherPreset): Promise<void> {
    if (!preset.hdri) return;
    const url = hdriUrlFor(preset, this.textureQuality);
    if (url && !this.hdri.has(url)) {
      try {
        const tex = await new HDRLoader().loadAsync(`./${url}`);
        tex.mapping = THREE.EquirectangularReflectionMapping;
        this.hdri.set(url, { tex, envRT: null });
      } catch (err) {
        // A missing HDRI is not fatal: the preset falls back to its procedural sky colours.
        console.warn(`HDRI sky not loaded: ${url}`, err);
      }
    }
    if (url !== preset.hdri && !this.hdri.has(preset.hdri)) {
      // Reduced copy missing: try the full-resolution file.
      try {
        const tex = await new HDRLoader().loadAsync(`./${preset.hdri}`);
        tex.mapping = THREE.EquirectangularReflectionMapping;
        this.hdri.set(preset.hdri, { tex, envRT: null });
      } catch (err) {
        console.warn(`HDRI sky not loaded: ${preset.hdri}`, err);
      }
    }
    if (this.target === preset && !this.activeHdri) {
      const entry = this.pickHdri(preset);
      if (entry) {
        this.activeHdri = entry;
        this.cur.hdriMix = 1;
        this.envDirty = true;
        this.apply();
      }
    }
  }

  /** Follows a texture quality change: fetches the other HDRI resolution on demand and swaps it in. */
  async setTextureQuality(textureQuality: string): Promise<void> {
    if (textureQuality === this.textureQuality) return;
    this.textureQuality = textureQuality;
    const preset = this.target;
    await this.ensureHdri(preset);
    const entry = this.pickHdri(preset);
    if (this.target === preset && entry && entry !== this.activeHdri) {
      this.activeHdri = entry;
      this.envDirty = true;
      this.apply();
    }
  }

  get weather(): WeatherId {
    return this.weatherId;
  }

  private computeSunDir(elDeg: number, azDeg: number, out: THREE.Vector3): THREE.Vector3 {
    const el = (elDeg * Math.PI) / 180;
    const az = (azDeg * Math.PI) / 180;
    return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  }

  private pickHdri(preset: WeatherPreset): HdrEntry | null {
    if (!preset.hdri) return null;
    const url = hdriUrlFor(preset, this.textureQuality);
    return (url ? this.hdri.get(url) : undefined) ?? this.hdri.get(preset.hdri) ?? null;
  }

  private snap(weather: WeatherId): void {
    const p = WEATHER_PRESETS[weather];
    const c = this.cur;
    c.zenith.set(p.zenith); c.horizon.set(p.horizon); c.ground.set(p.ground);
    c.sunColor.set(p.sunColor); c.sunIntensity = p.sunIntensity;
    c.hemiSky.set(p.hemiSky); c.hemiGround.set(p.hemiGround); c.hemiIntensity = p.hemiIntensity;
    c.ambientIntensity = p.ambientIntensity; c.fogColor.set(p.fogColor); c.fogDensity = p.fogDensity;
    c.fogB = p.fogHeightFalloff ?? 0.02; c.aerial = p.aerialSun ?? 0;
    c.cloudCover = p.cloudCover; c.cloudSoftness = p.cloudSoftness; c.exposure = p.exposure;
    c.envIntensity = p.envIntensity; c.aurora = p.aurora;
    c.sunElevation = p.sunElevationDeg; c.sunAzimuth = p.sunAzimuthDeg;
    this.activeHdri = this.pickHdri(p);
    c.hdriMix = this.activeHdri ? 1 : 0;
    this.computeSunDir(c.sunElevation, c.sunAzimuth, c.sunDir);
    this.apply();
    this.envDirty = true;
    this.envTimer = 0;
  }

  setWeather(weather: WeatherId, instant = false): void {
    this.weatherId = weather;
    this.target = WEATHER_PRESETS[weather];
    if (this.target.hdri) void this.ensureHdri(this.target);
    if (instant) this.snap(weather);
  }

  /** Call after quality changes so cascade resolution and distance follow the settings. */
  setShadowSize(size: number): void {
    const far = CASCADE_FAR[size] ?? CASCADE_FAR[2048];
    if (this.csm.shadowMapSize === size && this.csm.maxFar === far) return;
    this.csm.shadowMapSize = size;
    this.csm.maxFar = far;
    for (const l of this.lights) {
      l.shadow.mapSize.set(size, size);
      if (l.shadow.map) {
        l.shadow.map.dispose();
        l.shadow.map = null;
      }
    }
    this.lastFov = -1; // force a frustum refresh on the next frame
  }

  setShadowsEnabled(enabled: boolean): void {
    this.shadowsOn = enabled;
    for (const l of this.lights) l.castShadow = enabled;
  }

  /**
   * Registers every lit material in the given subtree with the cascade shader and the height fog.
   * Must be called after a scene subtree with new materials is built (safe to call repeatedly).
   */
  registerMaterials(root: THREE.Object3D): void {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) this.registerMaterial(m);
    });
  }

  registerMaterial(mat: THREE.Material): void {
    if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
    if (this.csmMaterials.has(mat)) return;
    this.csmMaterials.add(mat);
    const prev = mat.onBeforeCompile;
    this.csm.setupMaterial(mat);
    const csmCompile = mat.onBeforeCompile;
    mat.onBeforeCompile = function (shader, renderer) {
      csmCompile.call(this, shader, renderer);
      if (prev) prev.call(this, shader, renderer);
      applyAtmosphereShader(shader as unknown as CompileShader);
    };
    mat.needsUpdate = true;
  }

  private apply(): void {
    const c = this.cur;
    const u = this.material.uniforms;
    (u.uZenith.value as THREE.Color).copy(c.zenith);
    (u.uHorizon.value as THREE.Color).copy(c.horizon);
    (u.uGround.value as THREE.Color).copy(c.ground);
    (u.uSunDir.value as THREE.Vector3).copy(c.sunDir);
    (u.uSunColor.value as THREE.Color).copy(c.sunColor);
    u.uSunIntensity.value = c.sunIntensity;
    u.uCloudCover.value = c.cloudCover;
    u.uCloudSoftness.value = c.cloudSoftness;
    u.uTime.value = this.time;
    u.uAurora.value = c.aurora;
    // HDRI sky: the photo sky is shown above the horizon and fades into the haze colour. The exposure
    // of the HDRI is balanced against the procedural presets with uHdrIntensity.
    const hdr = c.hdriMix > 0.001 && this.activeHdri ? this.activeHdri : null;
    u.uHdrMap.value = hdr ? hdr.tex : null;
    u.uHdrMix.value = hdr ? c.hdriMix : 0;
    u.uHdrIntensity.value = 1.0;
    (u.uHdrHaze.value as THREE.Color).copy(c.fogColor).lerp(c.horizon, 0.35);

    for (const l of this.lights) {
      l.color.copy(c.sunColor);
      l.intensity = c.sunIntensity;
      l.castShadow = this.shadowsOn;
    }
    this.csm.lightDirection.copy(c.sunDir).negate();
    this.csm.lightIntensity = c.sunIntensity;
    this.hemi.color.copy(c.hemiSky);
    this.hemi.groundColor.copy(c.hemiGround);
    this.hemi.intensity = c.hemiIntensity;
    this.ambient.intensity = c.ambientIntensity;
    this.fog.color.copy(c.fogColor);
    this.fog.density = c.fogDensity;

    // Height fog + aerial perspective parameters (shared with every lit material).
    ATMO.heightFalloff.value = c.fogB;
    ATMO.baseHeight.value = 0;
    ATMO.sunDir.value.copy(c.sunDir);
    _c1.copy(c.fogColor).lerp(_c2.copy(c.sunColor), 0.72);
    ATMO.sunHaze.value.copy(_c1);
    ATMO.sunAmount.value = c.aerial;

    this.scene.environmentIntensity = c.envIntensity;
    this.scene.background = null;
    this.renderer.toneMappingExposure = c.exposure;
    const ws = this.target.windStrength;
    this.wind.set(0.85 + ws * 1.3, 0, 0.35 + ws * 0.5);
  }

  private hdrEnv(entry: HdrEntry): THREE.WebGLRenderTarget {
    if (!entry.envRT) entry.envRT = this.pmrem.fromEquirectangular(entry.tex);
    return entry.envRT;
  }

  private rebuildEnv(): void {
    if (!this.envDirty) return;
    this.envDirty = false;
    const hdr = this.cur.hdriMix > 0.5 && this.activeHdri ? this.activeHdri : null;
    const mode: 'proc' | 'hdr' = hdr ? 'hdr' : 'proc';
    // A different HDRI entry (other resolution or other preset) needs its own PMREM environment.
    if (mode === this.envMode && this.scene.environment && (mode !== 'hdr' || this.envEntry === hdr)) return;
    try {
      if (mode === 'hdr' && hdr) {
        this.scene.environment = this.hdrEnv(hdr).texture;
        this.envEntry = hdr;
      } else {
        if (this.envRT) this.envRT.dispose();
        this.envRT = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 100);
        this.scene.environment = this.envRT.texture;
        this.envEntry = null;
      }
      this.envMode = mode;
    } catch {
      // If PMREM fails on an exotic context the analytic lights still work.
    }
  }

  /** Advance transitions and keep the environment in step with the sky. */
  update(dt: number, cameraPosition: THREE.Vector3, focus: THREE.Vector3): void {
    this.time += dt;
    const t = this.target;
    const c = this.cur;
    const k = clamp(dt * 1.1, 0, 1);
    c.zenith.lerp(_c1.set(t.zenith), k);
    c.horizon.lerp(_c1.set(t.horizon), k);
    c.ground.lerp(_c1.set(t.ground), k);
    c.sunColor.lerp(_c1.set(t.sunColor), k);
    c.sunIntensity = lerp(c.sunIntensity, t.sunIntensity, k);
    c.hemiSky.lerp(_c1.set(t.hemiSky), k);
    c.hemiGround.lerp(_c1.set(t.hemiGround), k);
    c.hemiIntensity = lerp(c.hemiIntensity, t.hemiIntensity, k);
    c.ambientIntensity = lerp(c.ambientIntensity, t.ambientIntensity, k);
    c.fogColor.lerp(_c1.set(t.fogColor), k);
    c.fogDensity = lerp(c.fogDensity, t.fogDensity, k);
    c.fogB = lerp(c.fogB, t.fogHeightFalloff ?? 0.02, k);
    c.aerial = lerp(c.aerial, t.aerialSun ?? 0, k);
    c.cloudCover = lerp(c.cloudCover, t.cloudCover, k);
    c.cloudSoftness = lerp(c.cloudSoftness, t.cloudSoftness, k);
    c.exposure = lerp(c.exposure, t.exposure, k);
    c.envIntensity = lerp(c.envIntensity, t.envIntensity, k);
    c.aurora = lerp(c.aurora, t.aurora, k);
    c.sunElevation = lerp(c.sunElevation, t.sunElevationDeg, k);
    c.sunAzimuth = lerp(c.sunAzimuth, t.sunAzimuthDeg, k);
    const targetHdr = this.pickHdri(t);
    if (targetHdr && targetHdr !== this.activeHdri) this.activeHdri = targetHdr;
    c.hdriMix = lerp(c.hdriMix, targetHdr ? 1 : 0, clamp(dt * 5, 0, 1));
    if (c.hdriMix < 0.002) c.hdriMix = 0;
    this.computeSunDir(c.sunElevation, c.sunAzimuth, c.sunDir);
    this.apply();

    // While the weather transitions, keep the image-based sky lighting in step with the sky itself.
    const unsettled =
      colorDelta(c.zenith, t.zenith) > 0.02 ||
      colorDelta(c.horizon, t.horizon) > 0.02 ||
      colorDelta(c.sunColor, t.sunColor) > 0.02 ||
      Math.abs(c.sunIntensity - t.sunIntensity) > 0.03 ||
      Math.abs(c.hemiIntensity - t.hemiIntensity) > 0.02 ||
      Math.abs(c.exposure - t.exposure) > 0.006 ||
      Math.abs(c.cloudCover - t.cloudCover) > 0.01 ||
      Math.abs(c.hdriMix - (targetHdr ? 1 : 0)) > 0.05 ||
      (targetHdr ? 1 : 0) !== (this.envMode === 'hdr' ? 1 : 0);
    if (unsettled) this.envDirty = true;
    this.envTimer += dt;
    if (this.envDirty && this.envTimer > 0.12) {
      this.rebuildEnv();
      this.envTimer = 0;
    }
    void cameraPosition;
    void focus;
    void damp;
  }

  /**
   * Updates the cascade lights for the current camera pose. Call once per rendered frame right
   * before the render, after the camera has its final position and field of view.
   */
  updateCascades(): void {
    const cam = this.camera;
    if (cam.fov !== this.lastFov || cam.aspect !== this.lastAspect || cam.near !== this.lastNear) {
      this.lastFov = cam.fov;
      this.lastAspect = cam.aspect;
      this.lastNear = cam.near;
      cam.updateProjectionMatrix();
      this.csm.updateFrustums();
    }
    cam.updateMatrixWorld();
    this.csm.update();
  }

  dispose(): void {
    this.scene.remove(this.dome);
    for (const l of this.lights) {
      this.scene.remove(l);
      this.scene.remove(l.target);
    }
    this.scene.remove(this.hemi);
    this.scene.remove(this.ambient);
    this.dome.geometry.dispose();
    this.material.dispose();
    this.envScene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    });
    if (this.envRT) this.envRT.dispose();
    for (const e of this.hdri.values()) {
      e.tex.dispose();
      e.envRT?.dispose();
    }
    this.pmrem.dispose();
  }
}
