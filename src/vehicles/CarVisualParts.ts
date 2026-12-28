import * as THREE from 'three';
import { PHYSICS } from '../config/physics';
import { clamp } from '../core/math';
import type { VehiclePhysics } from '../physics/VehiclePhysics';
import { CarVisual } from './CarModel';

declare module './CarModel' {
  interface CarVisual {
    drawDash(speedKmh: number, rpm: number, boost: number, gear: string, throttle: number, redline: number): void;
    updateFromPhysics(v: VehiclePhysics, dt: number, wipers?: boolean): void;
    updateIdle(dt: number): void;
    setWipers(on: boolean): void;
    dispose(): void;
  }
}

/** Installs runtime update and disposal methods on the CarVisual prototype. */
export const installCarVisualParts = (): void => {
  CarVisual.prototype.drawDash = function (this: CarVisual, speedKmh: number, rpm: number, boost: number, gear: string, throttle: number, redline: number): void {
    const ctx = this.dashCtx;
    if (!ctx) return;
    const W = 256, H = 96;
    ctx.fillStyle = '#06090d';
    ctx.fillRect(0, 0, W, H);
    // gear
    ctx.fillStyle = '#f05a1c';
    ctx.fillRect(10, 12, 58, 70);
    ctx.fillStyle = '#0a0d11';
    ctx.font = 'italic 900 56px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(gear, 39, 51);
    // speed
    ctx.fillStyle = '#f2f7fb';
    ctx.font = '900 52px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(Math.round(speedKmh).toString(), 196, 44);
    ctx.fillStyle = '#8fa3b5';
    ctx.font = '700 15px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('km/h', 202, 56);
    // rpm bar
    const bx0 = 84, bw = 158, by = 72, bh = 10;
    ctx.fillStyle = '#18212b';
    ctx.fillRect(bx0, by, bw, bh);
    const f = clamp(rpm / redline, 0, 1.05);
    const grd = ctx.createLinearGradient(bx0, 0, bx0 + bw, 0);
    grd.addColorStop(0, '#3ea8ff'); grd.addColorStop(0.62, '#e8f2ff'); grd.addColorStop(0.82, '#ff8a2a'); grd.addColorStop(1, '#ff2a2a');
    ctx.fillStyle = grd;
    ctx.fillRect(bx0, by, bw * Math.min(1, f), bh);
    // boost + throttle micro bars
    ctx.fillStyle = '#2b3846';
    ctx.fillRect(bx0, 86, 70, 4);
    ctx.fillStyle = '#63c8ff';
    ctx.fillRect(bx0, 86, 70 * clamp(boost, 0, 1), 4);
    ctx.fillStyle = '#2b3846';
    ctx.fillRect(bx0 + 82, 86, 76, 4);
    ctx.fillStyle = '#f05a1c';
    ctx.fillRect(bx0 + 82, 86, 76 * clamp(throttle, 0, 1), 4);
    if (this.dashTex) this.dashTex.needsUpdate = true;
  };

  CarVisual.prototype.updateFromPhysics = function (this: CarVisual, v: VehiclePhysics, dt: number, wipers = false): void {
    this.root.position.copy(v.position);
    this.root.quaternion.copy(v.quaternion);
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      const rig = this.wheels[i];
      rig.pivot.position.set(rig.side * this.visualWheelX, PHYSICS.mountY - w.suspensionLength, w.localZ);
      rig.pivot.rotation.y = w.steerAngle;
      rig.spin.rotation.x = -w.spinAngle;
    }
    // steering wheel
    const spin = this.steeringSpin as THREE.Group | null;
    if (spin) spin.rotation.z = v.steerAngle * 2.5;
    // lights
    const braking = v.brake > 0.05 || v.handbrake > 0.3;
    this.tailMat.emissiveIntensity = braking ? 3.2 : 0.85;
    this.reverseMat.emissiveIntensity = v.gear === -1 ? 2.6 : 0.04;
    this.headMat.emissiveIntensity = 2.4;
    // wipers
    if (wipers !== this.wipersOn) this.wipersOn = wipers;
    if (this.wipersOn) {
      this.wiperTime.t += dt * 5.2;
      const s = Math.sin(this.wiperTime.t);
      this.wiperSweeps[0].rotation.y = (this.wiperSweeps[0].userData.baseRot as number) + 0.62 * s;
      this.wiperSweeps[1].rotation.y = (this.wiperSweeps[1].userData.baseRot as number) + 0.55 * Math.sin(this.wiperTime.t - 0.25);
    } else {
      for (const w of this.wiperSweeps) w.rotation.y = w.userData.baseRot as number;
    }
    // dash
    this.dashTimer -= dt;
    const gear = v.gearLabel;
    if (this.dashTimer <= 0 || gear !== this.lastGear) {
      this.dashTimer = 0.08;
      this.lastGear = gear;
      this.drawDash(v.speedKmh, v.rpm, v.boost, gear, v.throttle, this.spec.engine.redlineRpm);
    }
  };

  CarVisual.prototype.updateIdle = function (this: CarVisual, dt: number): void {
    if (this.wipersOn) {
      this.wiperTime.t += dt * 5.2;
      const s = Math.sin(this.wiperTime.t);
      this.wiperSweeps[0].rotation.y = (this.wiperSweeps[0].userData.baseRot as number) + 0.62 * s;
      this.wiperSweeps[1].rotation.y = (this.wiperSweeps[1].userData.baseRot as number) + 0.55 * Math.sin(this.wiperTime.t - 0.25);
    }
  };

  CarVisual.prototype.setWipers = function (this: CarVisual, on: boolean): void {
    this.wipersOn = on;
  };

  CarVisual.prototype.dispose = function (this: CarVisual): void {
    for (const w of this.wheels) {
      w.pivot.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          // geometries/materials for wheels are disposed individually below by traversal caches
        }
      });
    }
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
