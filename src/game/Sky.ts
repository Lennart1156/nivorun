import * as THREE from 'three';
import { WEATHER_PRESETS, type WeatherId, type WeatherPreset } from '../config/weather';
import { clamp, damp, lerp } from '../core/math';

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
  // Two soft curtains warped by low-frequency noise, with vertical field-line rays. Every term
  // fades to zero at the band and height limits, so the curtains never end in a hard edge.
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
    // A second, fainter ribbon higher up, also fully soft-edged.
    float bandB = sin(d.x * 3.4 - d.z * 4.8 + warp2 * 6.0 - uTime * 0.03) * 0.5 + 0.5;
    float curtainB = smoothstep(0.5, 1.0, bandB);
    float hMaskB = smoothstep(0.2, 0.42, h) * (1.0 - smoothstep(0.62, 0.95, h));
    col += mix(teal, violet, 0.5) * curtainB * curtainB * hMaskB * (0.5 + 0.5 * rays) * uAurora * 0.22;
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

const _c1 = new THREE.Color();
const _c2 = new THREE.Color();

/** Sum of linear RGB channel differences between a live colour and a weather preset hex. */
const colorDelta = (live: THREE.Color, hex: number): number => {
  _c1.set(hex);
  return Math.abs(live.r - _c1.r) + Math.abs(live.g - _c1.g) + Math.abs(live.b - _c1.b);
};

export class Sky {
  readonly sunDir = new THREE.Vector3(0.3, 0.5, -0.8);
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly ambient: THREE.AmbientLight;
  readonly fog: THREE.FogExp2;
  readonly dome: THREE.Mesh;
  readonly wind = new THREE.Vector3(1, 0, 0.3);

  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly material: THREE.ShaderMaterial;
  private readonly envScene = new THREE.Scene();
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envDirty = false;
  private envTimer = 0;

  private readonly cur = {
    zenith: new THREE.Color(), horizon: new THREE.Color(), ground: new THREE.Color(),
    sunColor: new THREE.Color(), sunIntensity: 3, sunDir: new THREE.Vector3(0.3, 0.5, -0.8),
    hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), hemiIntensity: 1, ambientIntensity: 0.4,
    fogColor: new THREE.Color(), fogDensity: 0.002, cloudCover: 0.5, cloudSoftness: 0.5,
    exposure: 1, envIntensity: 1, aurora: 0, sunElevation: 20, sunAzimuth: 45,
  };
  private target: WeatherPreset;
  private weatherId: WeatherId;
  private time = 0;
  private envIntensity = 1;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, weather: WeatherId) {
    this.scene = scene;
    this.renderer = renderer;
    this.target = WEATHER_PRESETS[weather];
    this.weatherId = weather;
    scene.fog = this.fog = new THREE.FogExp2(0xbfc9d3, 0.002);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 260;
    this.sun.shadow.camera.left = -46;
    this.sun.shadow.camera.right = 46;
    this.sun.shadow.camera.top = 46;
    this.sun.shadow.camera.bottom = -46;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.035;
    // PCF shadows take a 5-tap Vogel disk per pixel; a 2.2-texel radius softens the shadow edge
    // without the cost of a second shadow pass.
    this.sun.shadow.radius = 2.2;
    scene.add(this.sun.target);
    scene.add(this.sun);
    this.hemi = new THREE.HemisphereLight(0xcfe0ff, 0x7d8fa8, 1.0);
    scene.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0x9fb6cc, 0.35);
    scene.add(this.ambient);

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

  get weather(): WeatherId {
    return this.weatherId;
  }

  private computeSunDir(elDeg: number, azDeg: number, out: THREE.Vector3): THREE.Vector3 {
    const el = (elDeg * Math.PI) / 180;
    const az = (azDeg * Math.PI) / 180;
    return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  }

  private snap(weather: WeatherId): void {
    const p = WEATHER_PRESETS[weather];
    const c = this.cur;
    c.zenith.set(p.zenith); c.horizon.set(p.horizon); c.ground.set(p.ground);
    c.sunColor.set(p.sunColor); c.sunIntensity = p.sunIntensity;
    c.hemiSky.set(p.hemiSky); c.hemiGround.set(p.hemiGround); c.hemiIntensity = p.hemiIntensity;
    c.ambientIntensity = p.ambientIntensity; c.fogColor.set(p.fogColor); c.fogDensity = p.fogDensity;
    c.cloudCover = p.cloudCover; c.cloudSoftness = p.cloudSoftness; c.exposure = p.exposure;
    c.envIntensity = p.envIntensity; c.aurora = p.aurora;
    c.sunElevation = p.sunElevationDeg; c.sunAzimuth = p.sunAzimuthDeg;
    this.computeSunDir(c.sunElevation, c.sunAzimuth, c.sunDir);
    this.apply();
    this.envDirty = true;
    this.envTimer = 0;
  }

  setWeather(weather: WeatherId, instant = false): void {
    this.weatherId = weather;
    this.target = WEATHER_PRESETS[weather];
    if (instant) this.snap(weather);
  }

  /** Call after quality changes so shadow resolution follows settings. */
  setShadowSize(size: number): void {
    if (this.sun.shadow.mapSize.x === size) return;
    this.sun.shadow.mapSize.set(size, size);
    if (this.sun.shadow.map) {
      this.sun.shadow.map.dispose();
      this.sun.shadow.map = null;
    }
  }

  setShadowsEnabled(enabled: boolean): void {
    this.sun.castShadow = enabled;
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

    this.sun.color.copy(c.sunColor);
    this.sun.intensity = c.sunIntensity;
    this.hemi.color.copy(c.hemiSky);
    this.hemi.groundColor.copy(c.hemiGround);
    this.hemi.intensity = c.hemiIntensity;
    this.ambient.intensity = c.ambientIntensity;
    this.fog.color.copy(c.fogColor);
    this.fog.density = c.fogDensity;
    this.scene.environmentIntensity = c.envIntensity;
    this.scene.background = null;
    this.renderer.toneMappingExposure = c.exposure;
    const ws = this.target.windStrength;
    this.wind.set(0.85 + ws * 1.3, 0, 0.35 + ws * 0.5);
  }

  private rebuildEnv(): void {
    if (!this.envDirty) return;
    this.envDirty = false;
    try {
      if (this.envRT) this.envRT.dispose();
      this.envRT = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 100);
      this.scene.environment = this.envRT.texture;
    } catch {
      // If PMREM fails on an exotic context the analytic lights still work.
    }
  }

  /** Advance transitions and follow the focus point with the shadow frustum. */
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
    c.cloudCover = lerp(c.cloudCover, t.cloudCover, k);
    c.cloudSoftness = lerp(c.cloudSoftness, t.cloudSoftness, k);
    c.exposure = lerp(c.exposure, t.exposure, k);
    c.envIntensity = lerp(c.envIntensity, t.envIntensity, k);
    c.aurora = lerp(c.aurora, t.aurora, k);
    c.sunElevation = lerp(c.sunElevation, t.sunElevationDeg, k);
    c.sunAzimuth = lerp(c.sunAzimuth, t.sunAzimuthDeg, k);
    this.computeSunDir(c.sunElevation, c.sunAzimuth, c.sunDir);
    this.apply();

    // Keep the dome near the camera and the shadow frustum on the car.
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(c.sunDir, 110);
    this.sun.target.updateMatrixWorld();

    // While the weather transitions, keep the image-based sky lighting in step with the sky itself.
    const unsettled =
      colorDelta(c.zenith, t.zenith) > 0.02 ||
      colorDelta(c.horizon, t.horizon) > 0.02 ||
      colorDelta(c.sunColor, t.sunColor) > 0.02 ||
      Math.abs(c.sunIntensity - t.sunIntensity) > 0.03 ||
      Math.abs(c.hemiIntensity - t.hemiIntensity) > 0.02 ||
      Math.abs(c.exposure - t.exposure) > 0.006 ||
      Math.abs(c.cloudCover - t.cloudCover) > 0.01;
    if (unsettled) this.envDirty = true;
    this.envTimer += dt;
    if (this.envDirty && this.envTimer > 0.12) {
      this.rebuildEnv();
      this.envTimer = 0;
    }
    void cameraPosition;
    void _c2;
    void damp;
  }

  dispose(): void {
    this.scene.remove(this.dome);
    this.scene.remove(this.sun);
    this.scene.remove(this.sun.target);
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
    this.pmrem.dispose();
  }
}
