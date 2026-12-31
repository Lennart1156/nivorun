import * as THREE from 'three';
import { PHYSICS } from '../config/physics';
import { clamp } from '../core/math';
import type { VehiclePhysics } from '../physics/VehiclePhysics';
import { headlightBeam } from './HeadlightState';
import { CarVisual } from './CarModel';

export interface DashLamps {
  handbrake: boolean;
  high: boolean;
  lightsOn: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
}

declare module './CarModel' {
  interface CarVisual {
    drawDash(speedKmh: number, rpm: number, boost: number, gear: string, throttle: number, redline: number, lamps?: DashLamps): void;
    updateFromPhysics(v: VehiclePhysics, dt: number, wipers?: boolean): void;
    updateIdle(dt: number): void;
    registerImpact(intensity: number, worldX: number, worldY: number, worldZ: number): void;
    setWipers(on: boolean): void;
    setAtmosphere(a: number): void;
    dispose(): void;
  }
}

const AMBER = '#ff9a52';
const AMBER_HOT = '#ff7a3c';
const IVORY = '#eef3f8';
const RED = '#ff3a24';
const DIM = '#1c232d';

/** Installs runtime update and disposal methods on the CarVisual prototype. */
export const installCarVisualParts = (): void => {
  CarVisual.prototype.drawDash = function (this: CarVisual, speedKmh: number, rpm: number, boost: number, gear: string, throttle: number, redline: number, lamps?: DashLamps): void {
    const ctx = this.dashCtx;
    if (!ctx) return;
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const kx = W / 512, ky = H / 188;
    ctx.setTransform(kx, 0, 0, ky, 0, 0);
    ctx.fillStyle = '#04060a';
    ctx.fillRect(0, 0, 512, 188);
    // faint instrument backlight
    const bg = ctx.createRadialGradient(256, 96, 20, 256, 96, 280);
    bg.addColorStop(0, 'rgba(70, 42, 20, 0.35)');
    bg.addColorStop(1, 'rgba(4, 6, 10, 0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 188);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const START = Math.PI * 0.75;
    const SWEEP = Math.PI * 1.5;
    const angleOf = (f: number): number => START + SWEEP * clamp(f, 0, 1);

    const dial = (cx: number, cy: number, r: number, value: number, max: number, major: number, labelStep: number, redFrom: number, decimals: boolean): void => {
      // bezel ring + track
      ctx.lineWidth = 7;
      ctx.strokeStyle = '#0c1118';
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#232c38';
      ctx.beginPath(); ctx.arc(cx, cy, r - 5, START, START + SWEEP); ctx.stroke();
      // red zone
      if (redFrom < max) {
        ctx.lineWidth = 4;
        ctx.strokeStyle = RED;
        ctx.beginPath(); ctx.arc(cx, cy, r - 9, angleOf(redFrom / max), START + SWEEP); ctx.stroke();
      }
      // ticks + labels
      for (let v = 0; v <= max + 1e-6; v += major) {
        const a = angleOf(v / max);
        const majorTick = Math.abs(v % labelStep) < 1e-6;
        const r0 = r - 12, r1 = r - (majorTick ? 24 : 18);
        ctx.strokeStyle = v >= redFrom ? '#ff6a4a' : majorTick ? IVORY : '#6c7b8c';
        ctx.lineWidth = majorTick ? 2.6 : 1.4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.stroke();
        if (majorTick) {
          const lr = r - 35;
          ctx.fillStyle = '#c9d4de';
          ctx.font = '600 12px Arial, sans-serif';
          ctx.fillText(String(Math.round(v)), cx + Math.cos(a) * lr, cy + Math.sin(a) * lr + 0.5);
        }
        if (major / 2 < labelStep) {
          const am = angleOf((v + major / 2) / max);
          ctx.strokeStyle = '#3c4856';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(am) * (r - 12), cy + Math.sin(am) * (r - 12));
          ctx.lineTo(cx + Math.cos(am) * (r - 18), cy + Math.sin(am) * (r - 18));
          ctx.stroke();
        }
      }
      // needle
      const na = angleOf(clamp(value, 0, max) / max);
      ctx.save();
      ctx.shadowColor = AMBER_HOT;
      ctx.shadowBlur = 8;
      ctx.strokeStyle = AMBER;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(na) * 12, cy - Math.sin(na) * 12);
      ctx.lineTo(cx + Math.cos(na) * (r - 22), cy + Math.sin(na) * (r - 22));
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#0e141c';
      ctx.beginPath(); ctx.arc(cx, cy, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = AMBER;
      ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, Math.PI * 2); ctx.fill();
      void decimals;
    };

    // Left dial: tachometer (x1000 r/min)
    const rpmMax = Math.max(8000, Math.ceil((redline * 1.12) / 1000) * 1000);
    dial(128, 98, 76, rpm, rpmMax, 1000, 2000, redline, false);
    ctx.fillStyle = '#8b98a8';
    ctx.font = '600 10px Arial, sans-serif';
    ctx.fillText('x1000 r/min', 128, 152);

    // Right dial: speedometer (km/h)
    dial(384, 98, 76, Math.abs(speedKmh), 240, 20, 40, 9999, false);
    ctx.fillStyle = '#8b98a8';
    ctx.font = '600 10px Arial, sans-serif';
    ctx.fillText('km/h', 384, 152);

    // Centre: gear, digital speed, lamp row
    ctx.fillStyle = '#6f7d8e';
    ctx.font = '600 9px Arial, sans-serif';
    ctx.fillText('N I V O R U N', 256, 20);
    const gearCol = gear === 'N' || gear === 'P' ? '#9fb0c0' : AMBER;
    ctx.fillStyle = gearCol;
    ctx.font = 'italic 900 56px "Arial Black", Impact, Arial, sans-serif';
    ctx.fillText(gear, 256, 62);
    ctx.fillStyle = IVORY;
    ctx.font = '700 17px Arial, sans-serif';
    ctx.fillText(String(Math.abs(Math.round(speedKmh))), 256, 100);
    ctx.fillStyle = '#6f7d8e';
    ctx.font = '600 8px Arial, sans-serif';
    ctx.fillText('km/h', 256, 113);
    // boost + throttle micro bars
    ctx.fillStyle = DIM; ctx.fillRect(218, 122, 34, 3); ctx.fillRect(260, 122, 34, 3);
    ctx.fillStyle = '#63c8ff'; ctx.fillRect(218, 122, 34 * clamp(boost, 0, 1), 3);
    ctx.fillStyle = AMBER; ctx.fillRect(260, 122, 34 * clamp(throttle, 0, 1), 3);

    const L = lamps ?? { handbrake: false, high: false, lightsOn: false, brake: false, left: false, right: false };
    // turn indicators
    const arrow = (x: number, dir: number, on: boolean): void => {
      ctx.fillStyle = on ? '#ffb020' : '#2b2113';
      ctx.beginPath();
      ctx.moveTo(x + dir * 8, 142);
      ctx.lineTo(x - dir * 5, 142 - 6);
      ctx.lineTo(x - dir * 5, 142 + 6);
      ctx.closePath();
      ctx.fill();
    };
    arrow(220, -1, L.left);
    arrow(292, 1, L.right);
    // handbrake (P)
    ctx.strokeStyle = L.handbrake ? RED : '#2a1917';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(208, 166, 8.5, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = L.handbrake ? RED : '#2a1917';
    ctx.font = '800 11px Arial, sans-serif';
    ctx.fillText('P', 208, 166.5);
    // headlight + high beam
    const lampIcon = (x: number, c: string, high: boolean): void => {
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.ellipse(x + 5, 166, 5, 7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = c; ctx.lineWidth = 2.2;
      for (let j = -1; j <= 1; j++) {
        ctx.beginPath();
        ctx.moveTo(x - 1, 166 + j * 4.5);
        ctx.lineTo(x - (high ? 12 : 8), 166 + j * 6);
        ctx.stroke();
      }
    };
    lampIcon(240, L.lightsOn ? '#5fe08a' : '#16211b', false);
    lampIcon(274, L.high ? '#5aa8ff' : '#141c28', true);
    // engine warning: limiter or overboost
    const engOn = rpm > redline * 0.985 || boost > 0.97;
    ctx.strokeStyle = engOn ? RED : '#2a1917';
    ctx.lineWidth = 2;
    ctx.strokeRect(299, 159, 15, 14);
    ctx.fillStyle = engOn ? RED : '#2a1917';
    ctx.font = '800 11px Arial, sans-serif';
    ctx.fillText('!', 306.5, 166.5);
    if (this.dashTex) this.dashTex.needsUpdate = true;
  };

  CarVisual.prototype.updateFromPhysics = function (this: CarVisual, v: VehiclePhysics, dt: number, wipers = false): void {
    this.root.position.copy(v.position);
    this.root.quaternion.copy(v.quaternion);
    // 5.1 wheels: suspension travel, tyre squash/bulge under load, steering and brake glow.
    this.wheelTime += dt;
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      const rig = this.wheels[i];
      const squash = clamp((w.compression - 0.1) * 0.6, 0, 0.09);
      rig.pivot.position.set(rig.side * (this.visualWheelX + squash * 0.06), PHYSICS.mountY - w.suspensionLength - squash * this.spec.wheelRadius, w.localZ);
      rig.pivot.rotation.y = w.steerAngle;
      rig.spin.rotation.x = -w.spinAngle;
      rig.pivot.scale.set(1 + squash * 0.9, 1 - squash, 1 + squash * 0.5);
    }
    const hardBrake = v.brake > 0.55 && v.speedKmh > 10 ? v.brake : v.handbrake > 0.55 && v.speedKmh > 8 ? 0.4 : 0;
    const targetHeat = clamp((hardBrake - 0.45) * 2.2, 0, 1);
    this.brakeHeat = clamp(this.brakeHeat + (targetHeat > this.brakeHeat ? dt * 0.34 : -dt * 0.16), 0, 1);
    for (const dm of this.discMats) {
      dm.emissive.setHex(0xff3a12);
      dm.emissiveIntensity = this.brakeHeat * 2.6;
    }
    // steering wheel follows the actual front-wheel steering angle ( geared 3:1 )
    const spin = this.steeringSpin as THREE.Group | null;
    if (spin) spin.rotation.z = v.steerAngle * 3.0;
    // lights
    const braking = v.brake > 0.05 || v.handbrake > 0.3;
    const mode = this.headMode, fog = this.fogOn;
    // Pure beam table (src/vehicles/HeadlightState.ts): low beam stays under the bloom threshold so
    // daylight running lights do not veil the view; the high beam is the HDR emitter that blooms.
    const beam = headlightBeam(mode, fog);
    this.tailMat.emissiveIntensity = braking ? beam.tailBrake : beam.tailIdle;
    this.reverseMat.emissiveIntensity = v.gear === -1 ? beam.reverseOn : 0.04;
    const hp = this.headProfile;
    // LED daytime running lights stay faintly lit with the car off and brighten with the lamps.
    this.drlMat.emissiveIntensity = beam.on ? 1.45 : 0.42;
    this.headMat.emissiveIntensity = beam.lensEmissive * this.headProfile.power * (1 - Math.max(this.headDamage[0], this.headDamage[1]) * 0.45);
    const frontTip = -this.spec.model.length / 2;
    for (let i = 0; i < this.spots.length; i++) {
      const sp = this.spots[i];
      const sx = i === 0 ? -1 : 1;
      const dmg = this.headDamage[i] ?? 0;
      const flicker = dmg > 0.5 ? (Math.sin(this.vibrationTime * 43 + i * 2.3) > -0.35 ? 1 : 0.35) : 1;
      sp.intensity = beam.intensity * this.headProfile.power * (1 - dmg * 0.55) * flicker;
      sp.distance = beam.distance;
      sp.angle = beam.angle;
      sp.penumbra = beam.penumbra;
      sp.color.setHex(hp.beam);
      sp.target.position.set(sx * 0.55, beam.targetY, frontTip - beam.targetZ);
      sp.target.updateMatrixWorld();
    }
    // additive light cones: visible only when snow or fog scatters the beam
    const atmo = this.beamAtmo + (fog ? 0.35 : 0);
    for (const b of this.beams) {
      const m = b.material as THREE.ShaderMaterial;
      m.uniforms.uPower.value = beam.conePower * Math.min(1.4, atmo);
      m.uniforms.uTime.value += dt;
      b.visible = beam.on && m.uniforms.uPower.value > 0.01;
      b.scale.set(1, beam.coneYScale, 1);
    }
    // wipers
    if (wipers !== this.wipersOn) this.wipersOn = wipers;
    if (this.wipersOn && this.wiperSweeps.length >= 2) {
      this.wiperTime.t += dt * 5.2;
      const s = Math.sin(this.wiperTime.t);
      // Parked (1.28 rad) -> swept across the glass and back; the second arm trails slightly.
      this.wiperSweeps[0].rotation.y = (this.wiperSweeps[0].userData.baseRot as number) - 1.05 * (0.5 + 0.5 * s);
      this.wiperSweeps[1].rotation.y = (this.wiperSweeps[1].userData.baseRot as number) - 0.95 * (0.5 + 0.5 * Math.sin(this.wiperTime.t - 0.25));
    } else {
      for (const w of this.wiperSweeps) w.rotation.y = w.userData.baseRot as number;
    }
    // dash
    this.dashTimer -= dt;
    const gear = v.gearLabel;
    if (this.dashTimer <= 0 || gear !== this.lastGear) {
      this.dashTimer = 0.08;
      this.lastGear = gear;
      this.drawDash(v.speedKmh, v.rpm, Math.max(v.boost, v.nitroLevel), gear, v.throttle, this.spec.engine.redlineRpm, {
        handbrake: v.handbrake > 0.3, high: mode === 2, lightsOn: beam.on, brake: braking && v.gear !== -1,
        left: v.steerInput > 0.55, right: v.steerInput < -0.55,
      });
    }
    // 5.1 engine vibration, impact kick and vehicle condition layer (dirt, scratches, underglow pulse).
    this.vibrationTime += dt;
    const rpmN = clamp(v.rpm / this.spec.engine.redlineRpm, 0, 1.2);
    const vib = dt > 0 ? 0.0004 + rpmN * 0.0015 + v.throttle * 0.0009 : 0;
    this.body.position.y = -PHYSICS.comHeight + Math.sin(this.vibrationTime * (36 + v.rpm * 0.022)) * vib;
    this.body.position.x = Math.cos(this.vibrationTime * 23 + v.rpm * 0.015) * vib * 0.6;
    this.impactKick = Math.max(0, this.impactKick - dt * 2.4);
    this.body.rotation.z = Math.sin(this.vibrationTime * 39) * this.impactKick * 0.045;
    this.body.rotation.y = Math.cos(this.vibrationTime * 29) * this.impactKick * 0.022;
    if (dt > 0) {
      const speedN = clamp(Math.abs(v.forwardSpeed) / 24, 0, 1);
      const wear = v.onRoad ? speedN * 0.012 : 0.05 + speedN * 0.05;
      const clean = v.onRoad && v.surface === 'packed_snow' ? 0.0035 : 0.001;
      this.dirtLevel = clamp(this.dirtLevel + (wear - clean) * dt, 0.06, 1);
      if (this.dirtMat) this.dirtMat.opacity = this.dirtLevel;
      if (this.scratchMat) this.scratchMat.opacity = clamp((this.damageLevel - 0.03) * 1.15, 0, 0.95);
      if (this.underglowMesh) {
        (this.underglowMesh.material as THREE.MeshBasicMaterial).opacity = 0.24 + 0.06 * Math.sin(this.vibrationTime * 3.1);
      }
    }
    // nitro flames, boost light and world-space embers (after the root pose is current)
    this.nitroFx.update(dt, v.nitroLevel, v.nitroActive, v.quaternion, v.velocity);
  };

  CarVisual.prototype.updateIdle = function (this: CarVisual, dt: number): void {
    if (this.wipersOn && this.wiperSweeps.length >= 2) {
      this.wiperTime.t += dt * 5.2;
      const s = Math.sin(this.wiperTime.t);
      this.wiperSweeps[0].rotation.y = (this.wiperSweeps[0].userData.baseRot as number) - 1.05 * (0.5 + 0.5 * s);
      this.wiperSweeps[1].rotation.y = (this.wiperSweeps[1].userData.baseRot as number) - 0.95 * (0.5 + 0.5 * Math.sin(this.wiperTime.t - 0.25));
    }
  };

  CarVisual.prototype.registerImpact = function (this: CarVisual, intensity: number, worldX: number, worldY: number, worldZ: number): void {
    const dmg = clamp(intensity, 0.05, 1.4);
    this.damageLevel = clamp(this.damageLevel + dmg * 0.22, 0, 1);
    this.impactKick = Math.min(1, Math.max(this.impactKick, dmg * 0.9));
    if (this.scratchMat) this.scratchMat.opacity = clamp((this.damageLevel - 0.03) * 1.15, 0, 0.95);
    const local = new THREE.Vector3(worldX, worldY, worldZ);
    this.body.worldToLocal(local);
    const idx = local.x < 0 ? 0 : 1;
    this.headDamage[idx] = clamp(this.headDamage[idx] + dmg * 0.3, 0, 1);
  };

  CarVisual.prototype.setWipers = function (this: CarVisual, on: boolean): void {
    this.wipersOn = on;
  };

  CarVisual.prototype.setAtmosphere = function (this: CarVisual, a: number): void {
    this.beamAtmo = a;
  };

  CarVisual.prototype.dispose = function (this: CarVisual): void {
    this.nitroFx.dispose();
    // Dispose all geometries and materials in the whole car tree, tracking uniqueness.
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        if (m.geometry) geos.add(m.geometry);
        const mm = m.material;
        if (Array.isArray(mm)) mm.forEach((x) => mats.add(x)); else if (mm) mats.add(mm);
      }
    });
    for (const g of this.geometries) geos.add(g);
    for (const m of this.materials) mats.add(m);
    for (const d of this.disposables) d.dispose();
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    // Do not dispose the cached tire bump / sidewall textures via shared materials' map.
  };
};
