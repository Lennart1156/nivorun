import * as THREE from 'three';
import type { VehicleSpec } from '../config/vehicles';
import { clamp } from '../core/math';

/**
 * NIVORUN 4.0 — 3D nitro exhaust effects.
 *
 * Every exhaust tip gets a layered additive flame (blue-white core, orange outer plume), a soft
 * glow sprite and a shared point light that lights the road and snow at night. Glowing embers and
 * unburnt gas are simulated as world-space GPU points so they trail behind the car and react to
 * its velocity. All meshes hang off the car body, so flames always start at the real exhaust tips.
 */

/** Exhaust tip positions in body space (must match the pipes built in CarStyleExterior.ts). */
export const exhaustTips = (spec: VehicleSpec): [number, number, number][] => {
  const r = spec.model.length / 2;
  if (spec.id === 'fjelldal-240') return [[-0.44, 0.285, r + 0.16]];
  if (spec.id === 'nordkapp-s') return [[-0.4, 0.3, r + 0.07], [0.4, 0.3, r + 0.07]];
  return [[-0.38, 0.3, r + 0.075], [0.38, 0.3, r + 0.075]];
};

const FLAME_VERT = /* glsl */ `
varying float vAlong;
varying float vFacing;
void main() {
  vAlong = clamp(position.z, 0.0, 1.2);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  vFacing = abs(dot(n, normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}
`;

const FLAME_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uLevel;
uniform float uSeed;
uniform float uGain;
uniform float uDiamond;
uniform vec3 uBase;
uniform vec3 uTip;
varying float vAlong;
varying float vFacing;
void main() {
  float flick = 0.8 + 0.2 * sin(uTime * 43.0 + uSeed * 7.0 + vAlong * 11.0) * sin(uTime * 17.0 - uSeed * 3.0);
  float fade = pow(clamp(1.0 - vAlong, 0.0, 1.0), 1.35);
  float soft = pow(clamp(vFacing, 0.0, 1.0), 1.25);
  float a = fade * soft * flick * uLevel * uGain;
  // Blue core shifting to orange at the plume tip, with a slow hue drift for natural variation.
  float shift = smoothstep(0.04, 0.86, vAlong) + 0.07 * sin(uTime * 23.0 + uSeed * 5.0);
  vec3 col = mix(uBase, uTip, clamp(shift, 0.0, 1.0));
  // Supersonic shock diamonds: bright standing nodes in the first third of the jet.
  float nodes = pow(max(0.0, cos(vAlong * 44.0 - 0.6)), 10.0) * smoothstep(0.42, 0.03, vAlong);
  col += vec3(0.85, 0.92, 1.05) * nodes * uDiamond * (0.35 + 0.65 * uLevel);
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
}
`;

const EMBER_VERT = /* glsl */ `
attribute float aLife;
attribute float aSize;
attribute float aKind;
uniform float uPixelRatio;
varying float vLife;
varying float vKind;
void main() {
  vLife = aLife;
  vKind = aKind;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = min(aSize * uPixelRatio * 520.0 / max(-mv.z, 1.0), 54.0 * uPixelRatio);
  gl_Position = projectionMatrix * mv;
}
`;

const EMBER_FRAG = /* glsl */ `
precision highp float;
varying float vLife;
varying float vKind;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.06, d) * vLife;
  if (a < 0.01) discard;
  vec3 col = mix(vec3(3.0, 1.15, 0.3), vec3(1.3, 2.2, 3.4), vKind);
  gl_FragColor = vec4(col, a);
}
`;

let glowTex: THREE.CanvasTexture | null = null;
const getGlowTexture = (): THREE.CanvasTexture => {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(190,225,255,0.75)');
  g.addColorStop(1, 'rgba(80,140,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  glowTex = t;
  return t;
};

interface TipFx {
  anchor: THREE.Object3D;
  outer: THREE.Mesh;
  core: THREE.Mesh;
  glow: THREE.Sprite;
  outerMat: THREE.ShaderMaterial;
  coreMat: THREE.ShaderMaterial;
  seed: number;
}

const EMBER_COUNT = 72;
const _p = new THREE.Vector3();
const _back = new THREE.Vector3();

export class NitroFX {
  /** Flames, glows and the boost light; parented to the car body. */
  readonly group = new THREE.Group();
  /** Average exhaust tip position; used by the engine to aim the screen-space heat haze. */
  readonly center = new THREE.Object3D();
  private readonly tips: TipFx[] = [];
  private readonly light: THREE.PointLight;
  private readonly points: THREE.Points;
  private readonly emberMat: THREE.ShaderMaterial;
  private readonly ePos = new Float32Array(EMBER_COUNT * 3);
  private readonly eVel = new Float32Array(EMBER_COUNT * 3);
  private readonly eLife = new Float32Array(EMBER_COUNT);
  private readonly eMax = new Float32Array(EMBER_COUNT);
  private readonly eSize = new Float32Array(EMBER_COUNT);
  private readonly eKind = new Float32Array(EMBER_COUNT);
  private readonly aLife: THREE.BufferAttribute;
  private readonly aSize: THREE.BufferAttribute;
  private readonly aPos: THREE.BufferAttribute;
  private readonly aKind: THREE.BufferAttribute;
  private cursor = 0;
  private spawnAcc = 0;
  /** Ignition burst (1 at the moment of engagement, decays quickly) and shut-off afterglow timer. */
  private ignition = 0;
  private afterglow = 0;
  private wasActive = false;
  private time = 0;
  private rngState = 0x51f15e;
  private disposed = false;

  constructor(spec: VehicleSpec) {
    this.group.name = 'nitroFx';
    this.group.visible = true;
    const tips = exhaustTips(spec);
    let tx = 0, ty = 0, tz = 0;
    for (const [x, y, z] of tips) {
      tx += x; ty += y; tz += z;
      const anchor = new THREE.Object3D();
      anchor.position.set(x, y, z);
      const seed = this.tips.length * 3.7 + 1.3;
      const outerGeo = new THREE.ConeGeometry(0.085, 1, 12, 3, true);
      outerGeo.rotateX(Math.PI / 2);
      outerGeo.translate(0, 0, 0.5);
      const coreGeo = new THREE.ConeGeometry(0.045, 1, 10, 2, true);
      coreGeo.rotateX(Math.PI / 2);
      coreGeo.translate(0, 0, 0.5);
      // Gains stay below 1: the bloom pass picks up additive HDR values, and higher gains washed
      // the whole rear of the car white in close-up views.
      const outerMat = this.makeFlameMat(new THREE.Vector3(1.3, 1.9, 2.7), new THREE.Vector3(3.1, 1.1, 0.28), seed, 0.78, 0.42);
      const coreMat = this.makeFlameMat(new THREE.Vector3(3.2, 3.7, 4.4), new THREE.Vector3(0.6, 1.3, 3.0), seed + 0.9, 0.85, 0.95);
      const outer = new THREE.Mesh(outerGeo, outerMat);
      const core = new THREE.Mesh(coreGeo, coreMat);
      outer.frustumCulled = false;
      core.frustumCulled = false;
      outer.renderOrder = 6;
      core.renderOrder = 7;
      outer.visible = false;
      core.visible = false;
      const glowMat = new THREE.SpriteMaterial({
        map: getGlowTexture(), color: 0x6fb4ff, blending: THREE.AdditiveBlending, transparent: true,
        depthWrite: false, opacity: 0, toneMapped: false,
      });
      const glow = new THREE.Sprite(glowMat);
      glow.position.set(0, 0, 0.04);
      glow.renderOrder = 5;
      anchor.add(outer, core, glow);
      this.group.add(anchor);
      this.tips.push({ anchor, outer, core, glow, outerMat, coreMat, seed });
    }
    this.center.position.set(tx / tips.length, ty / tips.length, tz / tips.length + 0.18);
    this.group.add(this.center);
    this.light = new THREE.PointLight(0x86b8ff, 0, 4.6, 2);
    this.light.position.set(tx / tips.length, ty / tips.length, tz / tips.length + 0.22);
    this.group.add(this.light);

    // World-space ember / unburnt gas points.
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.ePos, 3);
    this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aLife = new THREE.BufferAttribute(this.eLife, 1);
    this.aLife.setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.eSize, 1);
    this.aSize.setUsage(THREE.DynamicDrawUsage);
    this.aKind = new THREE.BufferAttribute(this.eKind, 1);
    this.aKind.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aLife', this.aLife);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aKind', this.aKind);
    this.emberMat = new THREE.ShaderMaterial({
      vertexShader: EMBER_VERT, fragmentShader: EMBER_FRAG,
      uniforms: { uPixelRatio: { value: 1 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.emberMat);
    this.points.frustumCulled = false;
    this.points.name = 'nitroEmbers';
    this.points.renderOrder = 8;
  }

  private makeFlameMat(base: THREE.Vector3, tip: THREE.Vector3, seed: number, gain: number, diamond: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG,
      uniforms: {
        uTime: { value: 0 }, uLevel: { value: 0 }, uSeed: { value: seed }, uGain: { value: gain }, uDiamond: { value: diamond },
        uBase: { value: base }, uTip: { value: tip },
      },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
  }

  private rnd(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  /**
   * @param dt seconds
   * @param level 0..1 nitro strength (smoothed in physics)
   * @param active true while the burn is engaged
   * @param quat car world rotation
   * @param vel car world velocity (m/s)
   */
  update(
    dt: number, level: number, active: boolean,
    quat: THREE.Quaternion, vel: THREE.Vector3,
  ): void {
    if (this.disposed) return;
    const pixelRatio = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    this.time += dt;
    const lv = clamp(level, 0, 1);
    // Activation / deactivation envelopes: a sharp ignition kick, then a short glowing afterglow.
    if (active && !this.wasActive) this.ignition = 1;
    if (!active && this.wasActive) this.afterglow = 1;
    this.wasActive = active;
    this.ignition = Math.max(0, this.ignition - dt * 5.5);
    this.afterglow = Math.max(0, this.afterglow - dt * 2.2);
    const kick = 1 + this.ignition * this.ignition * 0.55;
    // Attach the world-space embers to the scene once the car is in the world.
    if (!this.points.parent) {
      let host: THREE.Object3D | null = this.group.parent;
      while (host && host.parent) host = host.parent;
      if (host && host !== this.group) host.add(this.points);
    }
    // Flames
    for (const t of this.tips) {
      const show = lv > 0.02;
      t.outer.visible = show;
      t.core.visible = show && lv > 0.06;
      const flick = 0.86 + 0.14 * Math.sin(this.time * 37 + t.seed * 5) * Math.sin(this.time * 13.7 + t.seed);
      const len = (0.45 + 0.85 * lv) * flick * kick;
      const wid = (0.8 + 0.35 * lv) * (1 + this.ignition * 0.3);
      t.outer.scale.set(wid, wid, len);
      t.core.scale.set(0.85 + 0.2 * lv, 0.85 + 0.2 * lv, len * (0.52 + 0.08 * flick));
      t.outer.rotation.z = Math.sin(this.time * 29 + t.seed) * 0.06;
      t.core.rotation.z = Math.cos(this.time * 31 + t.seed) * 0.05;
      t.outerMat.uniforms.uTime.value = this.time;
      t.coreMat.uniforms.uTime.value = this.time;
      t.outerMat.uniforms.uLevel.value = lv;
      t.coreMat.uniforms.uLevel.value = lv;
      // Small, dim blue halo around the tips: the cone shapes stay readable from close range.
      const gs = (0.22 + 0.16 * lv) * flick * (1 + this.ignition * 1.1);
      t.glow.scale.set(gs, gs, 1);
      (t.glow.material as THREE.SpriteMaterial).opacity = clamp(Math.max(lv * 0.5, this.afterglow * 0.32) * flick, 0, 1);
    }
    const lightOn = lv > 0.02 || this.afterglow > 0.02;
    this.light.intensity = (lv * (2.6 + 0.7 * Math.sin(this.time * 41)) + this.ignition * 2.2 + this.afterglow * 0.9) * (active ? 1 : 0.6);
    this.light.visible = lightOn;

    // Embers: advance existing particles in world space.
    const drag = Math.exp(-dt * 1.9);
    for (let i = 0; i < EMBER_COUNT; i++) {
      if (this.eLife[i] <= 0) continue;
      const i3 = i * 3;
      this.eVel[i3] *= drag;
      this.eVel[i3 + 1] *= drag;
      this.eVel[i3 + 2] *= drag;
      this.eVel[i3 + 1] += 0.9 * dt;
      this.ePos[i3] += this.eVel[i3] * dt;
      this.ePos[i3 + 1] += this.eVel[i3 + 1] * dt;
      this.ePos[i3 + 2] += this.eVel[i3 + 2] * dt;
      this.eLife[i] = Math.max(0, this.eLife[i] - dt / this.eMax[i]);
    }
    // Spawn new ones at the exhaust tips while boosting.
    if (lv > 0.03) {
      this.spawnAcc += dt * (lv * 95 + (active ? 25 : 0));
      _back.set(0, 0, 1).applyQuaternion(quat);
      let guard = 0;
      while (this.spawnAcc >= 1 && guard++ < 8) {
        this.spawnAcc -= 1;
        const tip = this.tips[this.cursor % this.tips.length].anchor;
        tip.getWorldPosition(_p);
        const i = (this.cursor * 7) % EMBER_COUNT;
        this.cursor++;
        const i3 = i * 3;
        const r1 = this.rnd(), r2 = this.rnd(), r3 = this.rnd(), r4 = this.rnd();
        this.ePos[i3] = _p.x + (r1 - 0.5) * 0.05;
        this.ePos[i3 + 1] = _p.y + (r2 - 0.5) * 0.05;
        this.ePos[i3 + 2] = _p.z + (r3 - 0.5) * 0.05;
        const sp = 4.5 + r4 * 5.5 + lv * 3.5;
        this.eVel[i3] = vel.x * 0.55 + _back.x * sp + (r1 - 0.5) * 1.6;
        this.eVel[i3 + 1] = vel.y * 0.55 + _back.y * sp + (r2 - 0.5) * 1.1 + 0.6;
        this.eVel[i3 + 2] = vel.z * 0.55 + _back.z * sp + (r3 - 0.5) * 1.6;
        this.eMax[i] = 0.22 + r1 * 0.34;
        this.eLife[i] = 1;
        this.eSize[i] = 0.045 + r2 * 0.075;
        this.eKind[i] = this.rnd() < 0.55 ? 1 : 0;
      }
    }
    this.emberMat.uniforms.uPixelRatio.value = pixelRatio;
    this.aPos.needsUpdate = true;
    this.aLife.needsUpdate = true;
    this.aSize.needsUpdate = true;
    this.aKind.needsUpdate = true;
  }

  /** World position of the average exhaust tip (centre of the flame plume). */
  exhaustCenterWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.center.getWorldPosition(out);
  }

  dispose(): void {
    this.disposed = true;
    if (this.points.parent) this.points.parent.remove(this.points);
    this.points.geometry.dispose();
    this.emberMat.dispose();
    for (const t of this.tips) {
      t.outer.geometry.dispose();
      t.core.geometry.dispose();
      t.outerMat.dispose();
      t.coreMat.dispose();
      (t.glow.material as THREE.SpriteMaterial).dispose();
    }
    this.light.dispose();
  }
}
