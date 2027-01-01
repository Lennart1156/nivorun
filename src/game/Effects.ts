import * as THREE from 'three';
import type { WeatherPreset } from '../config/weather';
import { SURFACES } from '../config/physics';
import type { VehiclePhysics } from '../physics/VehiclePhysics';
import { clamp, Rng } from '../core/math';

// ---------------------------------------------------------------------------------------------
// Snowfall (GPU wrapped point cloud around the camera)
// ---------------------------------------------------------------------------------------------

const SNOW_VERT = /* glsl */ `
attribute vec3 aSeed;
attribute float aSize;
uniform float uTime;
uniform vec3 uCam;
uniform vec3 uBox;
uniform vec3 uWind;
uniform float uSpeed;
uniform float uPixelRatio;
uniform float uBeam;
uniform float uBeamHi;
uniform vec3 uCarPos;
uniform vec3 uCarRight;
uniform vec3 uCarUp;
uniform vec3 uCarBack;
uniform float uLh;
uniform float uRain;
varying float vFade;
varying float vBeam;
void main() {
  vec3 p = aSeed * uBox;
  // Rain (NIVORUN 7.0): faster fall, strong wind slant, less flutter. Snow keeps its drift.
  p.x += uWind.x * uTime * uSpeed * (1.0 + uRain * 2.4);
  p.z += uWind.z * uTime * uSpeed;
  p.y -= uTime * uSpeed * mix(1.4 + aSeed.x * 0.9, 7.5 + aSeed.x * 4.5, uRain);
  // Gentle flutter
  p.x += sin(uTime * 1.7 + aSeed.y * 31.0) * 0.35 * (1.0 - uRain * 0.85);
  p.z += cos(uTime * 1.3 + aSeed.z * 27.0) * 0.35 * (1.0 - uRain * 0.85);
  p = mod(p, uBox) - uBox * 0.5 + uCam;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = -mv.z;
  // Headlight beams: flakes that pass through a low or high beam light up warmly.
  float beam = 0.0;
  if (uBeam > 0.001) {
    vec3 d = p - uCarPos;
    vec3 b = vec3(dot(d, uCarRight), dot(d, uCarUp) + 0.62, dot(d, uCarBack));
    float ahead = -b.z - (uLh + 0.06);
    float reach = uBeamHi > 0.5 ? 78.0 : 44.0;
    if (ahead > 0.0 && ahead < reach) {
      float cx = b.x < 0.0 ? -0.55 : 0.55;
      float dy = b.y - 0.78 + ahead * (uBeamHi > 0.5 ? 0.02 : 0.045);
      float r = length(vec2(b.x - cx, dy)) / (0.3 + ahead * (uBeamHi > 0.5 ? 0.19 : 0.3));
      float core = 1.0 - smoothstep(0.5, 1.0, r);
      beam = core * exp(-ahead * (uBeamHi > 0.5 ? 0.03 : 0.05)) * smoothstep(0.2, 1.6, ahead) * uBeam;
    }
  }
  vBeam = clamp(beam, 0.0, 1.0);
  gl_PointSize = min(aSize * uPixelRatio * 150.0 / max(dist, 1.2) * (1.0 + vBeam * 0.5) * mix(1.0, 0.62, uRain), 26.0 * uPixelRatio);
  vFade = smoothstep(1.0, 2.8, dist) * (1.0 - smoothstep(uBox.x * 0.36, uBox.x * 0.5, dist));
}
`;

const SNOW_FRAG = /* glsl */ `
precision highp float;
uniform float uOpacity;
uniform float uRain;
uniform vec3 uColor;
uniform vec3 uBeamColor;
varying float vFade;
varying float vBeam;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  // Rain drops are narrow vertical streaks; snow flakes stay soft round dots.
  float d = mix(length(c), length(vec2(c.x * 4.4, c.y * 0.95)), uRain);
  float a = smoothstep(0.5, 0.12, d) * uOpacity * vFade * (1.0 + vBeam * 1.6);
  if (a < 0.01) discard;
  vec3 col = mix(mix(uColor, vec3(0.62, 0.72, 0.84), uRain * 0.75), uBeamColor, clamp(vBeam * 0.9, 0.0, 1.0));
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
}
`;

// ---------------------------------------------------------------------------------------------
// Snow spray / dust particles
// ---------------------------------------------------------------------------------------------

const SPRAY_VERT = /* glsl */ `
attribute float aLife;
attribute float aSize;
attribute float aAlpha;
uniform float uPixelRatio;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 0.5);
  gl_PointSize = aSize * uPixelRatio * 150.0 / dist * (0.65 + 0.35 * aLife);
  vAlpha = aAlpha;
}
`;

const SPRAY_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.05, d) * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor, a);
}
`;

// ---------------------------------------------------------------------------------------------
// Tire tracks / skid marks
// ---------------------------------------------------------------------------------------------

const TRACK_VERT = /* glsl */ `
attribute vec4 aColor;
varying vec4 vColor;
void main() {
  vColor = aColor;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const TRACK_FRAG = /* glsl */ `
precision highp float;
varying vec4 vColor;
void main() {
  if (vColor.a < 0.004) discard;
  gl_FragColor = vec4(vColor.rgb, vColor.a);
}
`;

const MAX_QUADS = 150;
/** Seconds until a laid track has fully faded. */
const TRACK_FADE = 34;

interface TrackSlot {
  verts: Float32Array; // 6 verts * 3
  r: number; g: number; b: number;
  strength: number;
  birth: number;
  active: boolean;
}

class TrackRibbon {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly pos = new Float32Array(MAX_QUADS * 6 * 3);
  private readonly col = new Float32Array(MAX_QUADS * 6 * 4);
  private readonly slots: TrackSlot[] = [];
  private cursor = 0;
  private lastL: [number, number, number] | null = null;
  private lastR: [number, number, number] | null = null;
  private hasLast = false;
  private dirty = false;
  private readonly mat: THREE.ShaderMaterial;

  constructor() {
    for (let i = 0; i < MAX_QUADS; i++) {
      this.slots.push({ verts: new Float32Array(18), r: 0, g: 0, b: 0, strength: 0, birth: 0, active: false });
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: TRACK_VERT, fragmentShader: TRACK_FRAG, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, toneMapped: true,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'tire-tracks';
  }

  reset(): void {
    this.hasLast = false;
    this.lastL = null;
    this.lastR = null;
    for (const s of this.slots) { s.active = false; s.strength = 0; }
    this.geo.setDrawRange(0, 0);
    this.col.fill(0);
    (this.geo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Lay a new quad between the previous edge pair and the current edge pair. */
  lay(lx: number, ly: number, lz: number, rx: number, ry: number, rz: number, color: number, strength: number, now: number): void {
    if (!this.hasLast || !this.lastL || !this.lastR) {
      this.lastL = [lx, ly, lz];
      this.lastR = [rx, ry, rz];
      this.hasLast = true;
      return;
    }
    const a = this.lastL, b = this.lastR;
    const dx = (lx + rx) * 0.5 - (a[0] + b[0]) * 0.5;
    const dz = (lz + rz) * 0.5 - (a[2] + b[2]) * 0.5;
    if (dx * dx + dz * dz < 0.0004) return;
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_QUADS;
    const v = slot.verts;
    // Two triangles: aL, aR, bL | bL, aR, bR
    v[0] = a[0]; v[1] = a[1]; v[2] = a[2];
    v[3] = b[0]; v[4] = b[1]; v[5] = b[2];
    v[6] = lx; v[7] = ly; v[8] = lz;
    v[9] = lx; v[10] = ly; v[11] = lz;
    v[12] = b[0]; v[13] = b[1]; v[14] = b[2];
    v[15] = rx; v[16] = ry; v[17] = rz;
    const c = new THREE.Color(color);
    slot.r = c.r; slot.g = c.g; slot.b = c.b;
    slot.strength = clamp(strength, 0, 1);
    slot.birth = now;
    slot.active = true;
    this.lastL = [lx, ly, lz];
    this.lastR = [rx, ry, rz];
    this.dirty = true;
  }

  break(): void {
    this.hasLast = false;
  }

  update(now: number): void {
    let anyAlphaChange = false;
    for (let q = 0; q < MAX_QUADS; q++) {
      const s = this.slots[q];
      let alpha = 0;
      if (s.active) {
        const age = now - s.birth;
        const life = 1 - age / TRACK_FADE;
        if (life <= 0) { s.active = false; } else alpha = s.strength * life * 0.92;
      }
      const o = q * 24;
      const cr = s.r, cg = s.g, cb = s.b;
      for (let k = 0; k < 6; k++) {
        const co = o + k * 4;
        if (this.col[co + 3] !== alpha) anyAlphaChange = true;
        this.col[co] = cr; this.col[co + 1] = cg; this.col[co + 2] = cb; this.col[co + 3] = alpha;
        this.pos[q * 18 + k * 3] = s.verts[k * 3];
        this.pos[q * 18 + k * 3 + 1] = s.verts[k * 3 + 1];
        this.pos[q * 18 + k * 3 + 2] = s.verts[k * 3 + 2];
      }
    }
    if (this.dirty) {
      this.geo.setDrawRange(0, MAX_QUADS * 6);
      (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      this.dirty = false;
      anyAlphaChange = true;
    }
    if (anyAlphaChange) (this.geo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

// ---------------------------------------------------------------------------------------------
// Effects manager
// ---------------------------------------------------------------------------------------------

const MAX_SPRAY = 900;
/** Sunlit particle tints for bright daylight presets, blended in over the night-tuned base colours. */
const DAY_SPRAY = new THREE.Color(1.05, 1.03, 0.99);
const DAY_DUST = new THREE.Color(0.88, 0.78, 0.66);
const DAY_PLAIN = new THREE.Color(0.96, 0.97, 0.98);
const _bq = new THREE.Vector3();
export interface BeamState { on: boolean; high: boolean; dusk?: number; }

export class Effects {
  readonly root = new THREE.Group();
  private readonly scene: THREE.Scene;
  private snowfall: THREE.Points | null = null;
  private snowMat: THREE.ShaderMaterial;
  private snowGeo: THREE.BufferGeometry;
  private snowCount = 0;

  private sprayGeo = new THREE.BufferGeometry();
  private sprayMat: THREE.ShaderMaterial;
  private sprayPos = new Float32Array(MAX_SPRAY * 3);
  private spraySeed = new Float32Array(MAX_SPRAY * 3);
  private sprayLife = new Float32Array(MAX_SPRAY);
  private spraySize = new Float32Array(MAX_SPRAY);
  private sprayAlpha = new Float32Array(MAX_SPRAY);
  private sprayVel = new Float32Array(MAX_SPRAY * 3);
  private sprayMaxLife = new Float32Array(MAX_SPRAY);
  private sprayCursor = 0;
  private sprayPoints: THREE.Points;
  private sprayColor = new THREE.Color(0.92, 0.96, 1.0);

  private tracks: TrackRibbon[] = [];
  private trackNow = 0;
  private rng = new Rng(7719);
  private emitAcc = [0, 0, 0, 0];
  private effectsQuality = 1;

  constructor(scene: THREE.Scene, effectsQuality: number) {
    this.scene = scene;
    this.root.name = 'effects';
    scene.add(this.root);
    this.effectsQuality = clamp(effectsQuality, 0, 1);

    this.snowMat = new THREE.ShaderMaterial({
      vertexShader: SNOW_VERT, fragmentShader: SNOW_FRAG, transparent: true, depthWrite: false, fog: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(64, 34, 64) },
        uWind: { value: new THREE.Vector3(1, 0, 0.4) }, uSpeed: { value: 1 }, uOpacity: { value: 0 },
        uColor: { value: new THREE.Color(0.95, 0.97, 1.0) }, uPixelRatio: { value: 1 },
        uBeam: { value: 0 }, uBeamHi: { value: 0 }, uLh: { value: 2.2 },
        uCarPos: { value: new THREE.Vector3() }, uCarRight: { value: new THREE.Vector3(1, 0, 0) },
        uCarUp: { value: new THREE.Vector3(0, 1, 0) }, uCarBack: { value: new THREE.Vector3(0, 0, 1) },
        uBeamColor: { value: new THREE.Color(2.7, 2.25, 1.75) }, uRain: { value: 0 },
      },
    });
    this.snowGeo = new THREE.BufferGeometry();
    this.setSnowCount(4200);

    this.sprayGeo.setAttribute('position', new THREE.BufferAttribute(this.sprayPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.sprayGeo.setAttribute('aLife', new THREE.BufferAttribute(this.sprayLife, 1).setUsage(THREE.DynamicDrawUsage));
    this.sprayGeo.setAttribute('aSize', new THREE.BufferAttribute(this.spraySize, 1).setUsage(THREE.DynamicDrawUsage));
    this.sprayGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.sprayAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.sprayMat = new THREE.ShaderMaterial({
      vertexShader: SPRAY_VERT, fragmentShader: SPRAY_FRAG, transparent: true, depthWrite: false, fog: false,
      uniforms: { uColor: { value: this.sprayColor }, uPixelRatio: { value: 1 } },
    });
    this.sprayPoints = new THREE.Points(this.sprayGeo, this.sprayMat);
    this.sprayPoints.frustumCulled = false;
    this.sprayPoints.renderOrder = 4;
    this.root.add(this.sprayPoints);
    for (let i = 0; i < MAX_SPRAY; i++) {
      this.sprayLife[i] = 0;
      this.sprayAlpha[i] = 0;
    }
    this.sprayPoints.visible = false;

    for (let i = 0; i < 4; i++) {
      const t = new TrackRibbon();
      this.tracks.push(t);
      this.root.add(t.mesh);
    }
  }

  private setSnowCount(count: number): void {
    if (count === this.snowCount && this.snowfall) return;
    if (this.snowfall) {
      this.root.remove(this.snowfall);
    }
    this.snowGeo.dispose();
    this.snowGeo = new THREE.BufferGeometry();
    const seeds = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      seeds[i * 3] = this.rng.next();
      seeds[i * 3 + 1] = this.rng.next();
      seeds[i * 3 + 2] = this.rng.next();
      sizes[i] = 0.35 + this.rng.next() * this.rng.next() * 1.5;
    }
    this.snowGeo.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    this.snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    this.snowGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const pts = new THREE.Points(this.snowGeo, this.snowMat);
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    pts.name = 'snowfall';
    this.snowfall = pts;
    this.snowCount = count;
    this.root.add(pts);
  }

  /** Call when graphics settings change. */
  setQuality(effects: number, pixelRatio: number, shadowsOn: boolean): void {
    this.effectsQuality = clamp(effects, 0, 1);
    const target = Math.round(300 + 5200 * this.effectsQuality);
    this.setSnowCount(target);
    this.snowMat.uniforms.uPixelRatio.value = pixelRatio;
    this.sprayMat.uniforms.uPixelRatio.value = pixelRatio;
    for (const t of this.tracks) t.mesh.visible = effects > 0.02;
    void shadowsOn;
  }

  resetTracks(): void {
    for (const t of this.tracks) t.reset();
  }

  private emitSpray(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): void {
    const i = this.sprayCursor;
    this.sprayCursor = (this.sprayCursor + 1) % MAX_SPRAY;
    this.sprayPos[i * 3] = x; this.sprayPos[i * 3 + 1] = y; this.sprayPos[i * 3 + 2] = z;
    this.sprayVel[i * 3] = vx; this.sprayVel[i * 3 + 1] = vy; this.sprayVel[i * 3 + 2] = vz;
    this.spraySize[i] = size;
    this.sprayMaxLife[i] = life;
    this.sprayLife[i] = life;
    this.sprayAlpha[i] = 0.6;
  }

  update(dt: number, cameraPos: THREE.Vector3, weather: WeatherPreset, vehicle: VehiclePhysics | null, time: number, pixelRatio: number, beam?: BeamState): void {
    // --- snowfall / rain (NIVORUN 7.0: the same GPU point cloud renders both precipitation types)
    const rainRate = weather.rainRate ?? 0;
    const isRain = rainRate > 0.01;
    const rate = isRain ? rainRate : weather.snowRate;
    const snowVisible = rate > 0.01;
    // 0 at night / overcast, 1 in full low winter sun: sunlit crystals and snow powder read brighter.
    const day = clamp((weather.sunIntensity - 1.5) / 3, 0, 1);
    // --- headlight beam state for flakes
    const bu = this.snowMat.uniforms;
    const bm = !!(beam && beam.on && vehicle);
    // In daylight the beams barely light flakes; at night they light them fully.
    bu.uBeam.value = bm ? clamp(0.12 + 0.88 * (beam!.dusk ?? 1), 0, 1) : 0;
    bu.uBeamHi.value = bm && beam!.high ? 1 : 0;
    if (bm && vehicle) {
      const q = vehicle.quaternion;
      (bu.uCarBack.value as THREE.Vector3).copy(_bq.set(0, 0, 1).applyQuaternion(q));
      (bu.uCarRight.value as THREE.Vector3).copy(_bq.set(1, 0, 0).applyQuaternion(q));
      (bu.uCarUp.value as THREE.Vector3).copy(_bq.set(0, 1, 0).applyQuaternion(q));
      (bu.uCarPos.value as THREE.Vector3).copy(vehicle.position);
      bu.uLh.value = vehicle.spec.model.length / 2;
    }
    if (this.snowfall) {
      this.snowfall.visible = snowVisible;
      if (snowVisible) {
        const u = this.snowMat.uniforms;
        (u.uCam.value as THREE.Vector3).copy(cameraPos);
        const wind = weather.windStrength;
        (u.uWind.value as THREE.Vector3).set(0.8 + wind * 1.9, 0, 0.35 + wind * 0.8);
        u.uTime.value = time;
        u.uSpeed.value = weather.snowSpeed * (0.7 + rate * 0.8);
        u.uOpacity.value = clamp(weather.snowOpacity * (0.45 + 0.55 * rate), 0, 1);
        u.uRain.value = isRain ? 1 : 0;
        // Daylight: sunlit ice crystals read slightly warm white instead of cool night white.
        (u.uColor.value as THREE.Color).setRGB(0.95 + 0.045 * day, 0.97 + 0.005 * day, 1.0 - 0.06 * day);
        u.uPixelRatio.value = pixelRatio;
        const box = u.uBox.value as THREE.Vector3;
        const boxSide = weather.id === 'heavy_snow' ? 52 : isRain ? 48 : 64;
        box.set(boxSide, isRain ? 26 : 30, boxSide);
      }
    }

    // --- tire tracks + spray
    if (vehicle) {
      this.trackNow = time;
      const vx = vehicle.velocity.x, vz = vehicle.velocity.z;
      const speed = Math.hypot(vx, vz);
      for (let i = 0; i < 4; i++) {
        const w = vehicle.wheels[i];
        const tr = this.tracks[i];
        if (!w.grounded) {
          tr.break();
          continue;
        }
        const surf = SURFACES[w.surface];
        const slide = w.wheelspin;
        // Lay track segments at fixed distance intervals.
        const halfW = w.front ? vehicle.spec.tireWidth * 0.44 : vehicle.spec.tireWidth * 0.46;
        // Contact patch perpendicular to travel direction (fallback to car right axis).
        let px = 0, pz = 0;
        if (speed > 0.8) { px = -vz / speed; pz = vx / speed; } else { px = vehicle.right.x; pz = vehicle.right.z; }
        const nx = w.contactNX, nz = w.contactNZ;
        const cx = w.contactX, cy = w.contactY + 0.02, cz = w.contactZ;
        // Project the edge offset onto the surface plane to avoid clipping into banking.
        const lx = cx - px * halfW, lz = cz - pz * halfW;
        const rx = cx + px * halfW, rz = cz + pz * halfW;
        const ly = cy - (nx * -px * halfW + nz * -pz * halfW) + 0.012;
        const ry = cy - (nx * px * halfW + nz * pz * halfW) + 0.012;
        // Strength: always light track on soft surfaces, heavy when sliding.
        let strength = surf.trackStrength * (0.32 + 0.68 * clamp(slide + (w.slipAngle > 0.12 ? 0.4 : 0), 0, 1));
        if (w.surface === 'ice') strength *= 0.55 + slide * 0.5;
        if (w.surface === 'deep_snow') strength *= 1.0;
        tr.lay(lx, ly, lz, rx, ry, rz, surf.trackColor, strength, time);
        // 5.1 tyre smoke from real slip angle / wheelspin (rear axle, every surface).
        if (i >= 2 && this.effectsQuality > 0.01 && speed > 4) {
          const smoke = clamp((Math.abs(w.slipAngle) - 0.1) * 2.0 + w.wheelspin * 0.45, 0, 1.2) * this.effectsQuality;
          if (smoke > 0.05) {
            this.emitAcc[i] += smoke * dt * 46;
            const n = Math.min(5, Math.floor(this.emitAcc[i]));
            this.emitAcc[i] -= n;
            for (let k = 0; k < n; k++) {
              const lat = (this.rng.next() - 0.5) * 1.6;
              this.emitSpray(cx + px * lat, cy + 0.15 + this.rng.next() * 0.25, cz + pz * lat,
                -vx * 0.08 + (this.rng.next() - 0.5) * 1.4, 0.5 + this.rng.next() * 1.1, -vz * 0.08 + (this.rng.next() - 0.5) * 1.4,
                1.4 + this.rng.next() * 1.6, 0.9 + this.rng.next() * 0.8);
            }
          }
        }
        // Spray emission
        const sprayFactor = this.effectsQuality <= 0.01 ? 0 : surf.spray * clamp(slide * 1.4 + speed / 45, 0, 1.2);
        const dustFactor = surf.dust * clamp(slide + speed / 55, 0, 1) * this.effectsQuality;
        const emit = sprayFactor + dustFactor;
        if (emit > 0.04 && speed > 2.5) {
          this.emitAcc[i] += emit * dt * 72;
          const n = Math.min(7, Math.floor(this.emitAcc[i]));
          this.emitAcc[i] -= n;
          for (let k = 0; k < n; k++) {
            // Spawn behind the wheel, thrown opposite to travel + upward.
            const back = 0.3 + this.rng.next() * 0.5;
            const lat = (this.rng.next() - 0.5) * 2.2;
            const isDust = surf.spray < 0.3 && surf.dust > 0.2;
            const sx = cx - (vx / Math.max(speed, 1)) * back + px * lat;
            const sy = cy + 0.08 + this.rng.next() * 0.15;
            const sz = cz - (vz / Math.max(speed, 1)) * back + pz * lat;
            const up = (isDust ? 1.0 : 1.8) + this.rng.next() * 2.2 * emit;
            const svx = -vx * 0.24 + (this.rng.next() - 0.5) * 2.4 + vehicle.angularVelocity.y * 0.4;
            const svz = -vz * 0.24 + (this.rng.next() - 0.5) * 2.4;
            this.emitSpray(sx, sy, sz, svx, up, svz, (isDust ? 0.85 : 1.15) + this.rng.next() * 1.15, 0.7 + this.rng.next() * 0.6);
          }
        }
      }
      // Pick spray colour from the dominant rear-wheel surface.
      const rs = SURFACES[vehicle.wheels[2].surface];
      if (rs.spray > 0.3) this.sprayColor.setRGB(0.9, 0.95, 1.0);
      else if (rs.dust > 0.3) this.sprayColor.setRGB(0.62, 0.56, 0.5);
      else this.sprayColor.setRGB(0.82, 0.86, 0.9);
      // Bright daylight: powder thrown by the tyres is lit by the sun and reads brighter and warmer.
      if (day > 0.01) this.sprayColor.lerp(rs.spray > 0.3 ? DAY_SPRAY : rs.dust > 0.3 ? DAY_DUST : DAY_PLAIN, day);
      (this.sprayMat.uniforms.uColor.value as THREE.Color).copy(this.sprayColor);
    } else {
      for (const t of this.tracks) t.break();
    }
    for (const t of this.tracks) t.update(time);

    // --- spray particle integration
    let anySpray = false;
    for (let i = 0; i < MAX_SPRAY; i++) {
      if (this.sprayLife[i] > 0) {
        anySpray = true;
        this.sprayLife[i] -= dt;
        const o = i * 3;
        this.sprayVel[o + 1] -= 6.2 * dt;
        const drag = Math.exp(-dt * 1.9);
        this.sprayVel[o] *= drag;
        this.sprayVel[o + 1] *= Math.exp(-dt * 0.8);
        this.sprayVel[o + 2] *= drag;
        this.sprayPos[o] += this.sprayVel[o] * dt;
        this.sprayPos[o + 1] += this.sprayVel[o + 1] * dt;
        this.sprayPos[o + 2] += this.sprayVel[o + 2] * dt;
        // Grow and fade
        this.spraySize[i] += dt * 1.9;
        const k = clamp(this.sprayLife[i] / this.sprayMaxLife[i], 0, 1);
        this.sprayAlpha[i] = Math.pow(k, 0.85) * 0.5;
      } else if (this.sprayAlpha[i] !== 0) {
        this.sprayAlpha[i] = 0;
      }
    }
    this.sprayPoints.visible = anySpray;
    if (anySpray) {
      (this.sprayGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.sprayGeo.getAttribute('aLife') as THREE.BufferAttribute).needsUpdate = true;
      (this.sprayGeo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
      (this.sprayGeo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    }
    this.sprayMat.uniforms.uPixelRatio.value = pixelRatio;
  }

  dispose(): void {
    this.scene.remove(this.root);
    this.snowGeo.dispose();
    this.snowMat.dispose();
    this.sprayGeo.dispose();
    this.sprayMat.dispose();
    for (const t of this.tracks) t.dispose();
  }
}
