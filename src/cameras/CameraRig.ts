import * as THREE from 'three';
import type { VehiclePhysics } from '../physics/VehiclePhysics';
import type { CameraSettings } from '../core/Settings';
import { clamp, damp } from '../core/math';

export type CameraMode = 'chase' | 'cockpit' | 'hood' | 'bumper' | 'free';

export const CAMERA_ORDER: CameraMode[] = ['chase', 'cockpit', 'hood', 'bumper', 'free'];
export const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'CHASE', cockpit: 'COCKPIT', hood: 'HOOD', bumper: 'BUMPER', free: 'ORBIT',
};

/** Convert a 35 mm full-frame equivalent focal length to a vertical field of view in degrees (24 mm sensor height). */
export const focalToFov = (mm: number): number => (2 * Math.atan(12 / Math.max(6, mm)) * 180) / Math.PI;

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _target = new THREE.Vector3();
const _off = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode: CameraMode = 'cockpit';
  yaw = 0;
  pitch = 0.3;
  distance = 9;
  shakeImpulse = 0;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private initialized = false;
  private time = 0;
  private speedFov = 0;
  /** Base field of view of the current mode before the speed kick (degrees). */
  private baseFov = 56;
  private freeYaw = 0.6;
  private freePitch = 0.32;
  private freeDist = 9.5;
  /** Orbit-camera look-at height above the car origin (adjustable for close-ups). */
  freeHeight = 0.25;
  private lastMode: CameraMode = 'cockpit';
  private shakeVec = new THREE.Vector3();
  private headSway = 0;
  // Smooth mode transitions (NIVORUN 5.0): blend from the previous pose to the new mode.
  private transActive = false;
  private transT = 1;
  private transDur = 0.32;
  private transPos = new THREE.Vector3();
  private transQuat = new THREE.Quaternion();
  private transFov = 54;
  private transArc = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(54, aspect, 0.08, 1400);
    this.camera.rotation.order = 'YXZ';
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    if (this.initialized && this.camera.position.lengthSq() > 0.0001) {
      const inside = (m: CameraMode): boolean => m === 'cockpit' || m === 'hood' || m === 'bumper';
      this.transPos.copy(this.camera.position);
      this.transQuat.copy(this.camera.quaternion);
      this.transFov = this.camera.fov;
      this.transT = 0;
      this.transActive = true;
      // Cabin <-> cabin moves get a small lift; anything involving the chase / orbit cameras
      // arcs over the roof so the camera never sweeps through the car body.
      this.transArc = inside(mode) && inside(this.mode) ? 0.1 : 0.5;
    }
    this.mode = mode;
    if (mode !== this.lastMode) {
      this.initialized = false;
      this.lastMode = mode;
    }
  }

  cycle(): CameraMode {
    const i = CAMERA_ORDER.indexOf(this.mode);
    this.setMode(CAMERA_ORDER[(i + 1) % CAMERA_ORDER.length]);
    return this.mode;
  }

  snap(vehicle: VehiclePhysics, settings: CameraSettings | null = null): void {
    this.transActive = false;
    this.initialized = false;
    this.speedFov = 0;
    this.yaw = Math.atan2(-vehicle.forward.x, -vehicle.forward.z);
    this.update(0.016, vehicle, settings, undefined, 0, 0, 0);
    // Land on the exact field of view at once, with no damped swing from the preview camera.
    this.camera.fov = (this.baseFov + this.speedFov * 9) * (settings?.fov ?? 1);
    this.camera.updateProjectionMatrix();
  }

  addShake(amount: number): void {
    this.shakeImpulse = Math.min(1.4, this.shakeImpulse + amount);
  }

  orbit(dx: number, dy: number, zoom: number): void {
    this.freeYaw -= dx * 0.006;
    this.freePitch = clamp(this.freePitch + dy * 0.004, 0.04, 1.35);
    this.freeDist = clamp(this.freeDist + zoom * 0.004, 4, 24);
  }

  /**
   * @param groundAt optional height lookup for camera collision with terrain
   * @param slip 0..1 lateral sliding amount for extra shake
   * @param nitro 0..1 nitro strength: small FOV kick, slight pull-back and controlled shake
   */
  update(
    dt: number,
    vehicle: VehiclePhysics,
    settings: CameraSettings | null,
    groundAt: ((x: number, z: number) => number) | undefined,
    speedNorm: number,
    slip: number,
    steerSmooth: number,
    nitro = 0,
  ): void {
    this.time += dt;
    const cam = this.camera;
    const distMul = settings?.distance ?? 1;
    const heightMul = settings?.height ?? 1;
    const fovMul = settings?.fov ?? 1;
    const shakeMul = settings?.shake ?? 1;
    const carPos = vehicle.position;
    const q = vehicle.quaternion;
    const spec = vehicle.spec;
    const bodyOffsetZ = (spec.frontWeightBias - 0.5) * spec.wheelbase;
    const L = spec.model.length;

    const carYaw = Math.atan2(-vehicle.forward.x, -vehicle.forward.z);
    this.speedFov = damp(this.speedFov, clamp(speedNorm, 0, 1.2), 2.2, dt);

    let fovBase = 56;
    // Keep the near plane as far out as the view allows: depth precision scales with near/far.
    let near = 0.2;

    if (this.mode === 'cockpit') {
      near = 0.06;
      // Lens focal length drives the cockpit field of view (21 mm ≈ 60° vertical by default).
      fovBase = focalToFov(settings?.focalMm ?? 21);
      const seatX = settings?.seatX ?? 0;
      const seatY = settings?.seatY ?? 0;
      const seatZ = settings?.seatZ ?? 0;
      const tilt = settings?.tilt ?? 0;
      // Driver eye position in body coordinates (ground origin), left-hand drive.
      const eyeH = spec.bodyStyle === 'coupe' ? 1.12 : spec.bodyStyle === 'hatch' ? 1.24 : 1.2;
      const eyeZ = spec.bodyStyle === 'coupe' ? 0.62 : 0.52;
      // The torso leans outward in a corner (subtle lateral G sway).
      const yawRate = vehicle.angularVelocity ? vehicle.angularVelocity.y : 0;
      const swayTarget = clamp(-yawRate * vehicle.forwardSpeed * 0.0032, -0.03, 0.03);
      this.headSway = damp(this.headSway, swayTarget, 5, dt);
      _off.set(-0.34 + seatX + this.headSway, eyeH - 0.62 + seatY, bodyOffsetZ + eyeZ + seatZ);
      _p.copy(_off).applyQuaternion(q).add(carPos);
      cam.position.copy(_p);
      // Look forward, slightly down toward the road and into turns.
      _v.set(steerSmooth * 0.2, -0.07 + tilt, -6).applyQuaternion(q).add(_p);
      cam.up.set(0, 1, 0).applyQuaternion(q);
      cam.lookAt(_v);
      // Gentle head bob from suspension and acceleration.
      const bob = Math.sin(this.time * 23) * 0.0025 * (1 + speedNorm * 3) + vehicle.accelLong * -0.006;
      cam.position.y += bob;
      cam.rotateZ(vehicle.accelLong * 0.012 - vehicle.driftAngle * 0.04);
    } else if (this.mode === 'hood') {
      near = 0.12;
      fovBase = 58;
      // Mounted just ahead of the windscreen base so the bonnet and lamp pod sit low in frame.
      const wsb = spec.bodyStyle === 'coupe' ? -0.5 : spec.bodyStyle === 'hatch' ? -0.72 : -0.8;
      const wsH = spec.bodyStyle === 'coupe' ? 0.925 : spec.bodyStyle === 'hatch' ? 0.995 : 1.02;
      _off.set(0, wsH + 0.135 - 0.62, bodyOffsetZ + wsb - 0.07);
      _p.copy(_off).applyQuaternion(q).add(carPos);
      cam.position.copy(_p);
      _v.set(0.0, -0.08, -8).applyQuaternion(q).add(_p);
      cam.up.set(0, 1, 0).applyQuaternion(q);
      cam.lookAt(_v);
    } else if (this.mode === 'bumper') {
      near = 0.12;
      fovBase = 64;
      _off.set(0, 0.34 - 0.62, bodyOffsetZ - L * 0.5 - 0.24);
      _p.copy(_off).applyQuaternion(q).add(carPos);
      cam.position.copy(_p);
      _v.set(0.0, -0.03, -8).applyQuaternion(q).add(_p);
      cam.up.set(0, 1, 0).applyQuaternion(q);
      cam.lookAt(_v);
    } else if (this.mode === 'free') {
      near = 0.18;
      fovBase = 46;
      // Orbit around the car. The car keeps driving; the camera stays on it.
      this.freePitch = clamp(this.freePitch, 0.04, 1.35);
      _target.set(carPos.x, carPos.y + this.freeHeight, carPos.z);
      const cp = Math.cos(this.freePitch);
      _p.set(
        _target.x + Math.sin(this.freeYaw) * cp * this.freeDist,
        _target.y + Math.sin(this.freePitch) * this.freeDist,
        _target.z + Math.cos(this.freeYaw) * cp * this.freeDist,
      );
      if (groundAt) {
        const g = groundAt(_p.x, _p.z) + 0.32;
        if (_p.y < g) _p.y = g;
      }
      cam.position.copy(_p);
      cam.up.set(0, 1, 0);
      cam.lookAt(_target);
      cam.rotation.z = 0;
    } else {
      // Chase camera
      if (!this.initialized) this.yaw = carYaw;
      // Follow the car's heading, blending toward the travel direction during a slide so the
      // drift stays in frame instead of snapping sideways with the nose.
      let targetYaw = carYaw;
      const hs = Math.hypot(vehicle.velocity.x, vehicle.velocity.z);
      if (hs > 3 && Math.abs(vehicle.forwardSpeed) > 1) {
        const velYaw = Math.atan2(-vehicle.velocity.x, -vehicle.velocity.z);
        let dv = velYaw - carYaw;
        while (dv > Math.PI) dv -= Math.PI * 2;
        while (dv < -Math.PI) dv += Math.PI * 2;
        const w = clamp(Math.abs(vehicle.driftAngle) * 0.9, 0, 0.52) * clamp(hs / 12, 0, 1);
        targetYaw = carYaw + dv * w;
      }
      let d = targetYaw - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.yaw += d * (1 - Math.exp(-dt * 5.0));
      const speedPull = clamp(speedNorm, 0, 1);
      const dist = (6.7 + speedPull * 1.45 + nitro * 0.55) * distMul;
      const height = (1.78 + speedPull * 0.22) * heightMul + 0.28;
      const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
      // Behind the car: forward = (-sin(yaw), -cos(yaw)), so behind = (+sin, +cos).
      let camY = carPos.y + height;
      if (groundAt) {
        // Boom collision: sample the terrain along the whole chase boom and lift the camera so the
        // sight line from the car to the camera clears banks, drifts and rocks (no clipping).
        for (let i = 1; i <= 5; i++) {
          const f = i / 5;
          const gy = groundAt(carPos.x + sinY * dist * f, carPos.z + cosY * dist * f) + 0.5;
          if (gy > carPos.y + (camY - carPos.y) * f) camY = Math.max(camY, carPos.y + (gy - carPos.y) / f);
        }
        camY = Math.max(camY, groundAt(carPos.x + sinY * dist, carPos.z + cosY * dist) + 0.55);
      }
      _p.set(carPos.x + sinY * dist, camY, carPos.z + cosY * dist);
      // Look at a point well ahead of the car so the road fills the frame and the car sits low.
      _target.set(carPos.x - sinY * 2.2 + vehicle.forward.x * 3.4, carPos.y + 0.62 * heightMul, carPos.z - cosY * 2.2 + vehicle.forward.z * 3.4);
      if (!this.initialized) {
        this.pos.copy(_p);
        this.look.copy(_target);
        this.initialized = true;
      } else {
        const kp = 1 - Math.exp(-dt * 8.5);
        const kl = 1 - Math.exp(-dt * 10);
        this.pos.lerp(_p, kp);
        this.look.lerp(_target, kl);
      }
      // Hard floor after smoothing: the damped camera can never sink into rising terrain.
      if (groundAt) {
        const floorY = groundAt(this.pos.x, this.pos.z) + 0.42;
        if (this.pos.y < floorY) this.pos.y = floorY;
      }
      cam.position.copy(this.pos);
      cam.up.set(0, 1, 0);
      cam.lookAt(this.look);
    }

    // Camera shake: speed rumble, slide, impacts.
    this.shakeImpulse = Math.max(0, this.shakeImpulse - dt * 2.2);
    const nitroShake = nitro * 0.018 * (this.mode === 'cockpit' ? 0.45 : 1);
    const shakeAmt = shakeMul * (this.shakeImpulse * 0.26 + slip * 0.016 * Math.min(1, speedNorm * 2) + nitroShake + (vehicle.surface === 'gravel' ? 0.014 * speedNorm * (vehicle.onRoad ? 1 : 0) : 0));
    if (this.mode !== 'free' && shakeAmt > 0.0005) {
      const t = this.time * 37;
      this.shakeVec.set(Math.sin(t * 1.13) + Math.sin(t * 2.7) * 0.5, Math.sin(t * 1.71 + 1.3) + Math.sin(t * 3.1) * 0.4, 0);
      const right = _v.set(1, 0, 0).applyQuaternion(cam.quaternion);
      cam.position.addScaledVector(right, this.shakeVec.x * shakeAmt);
      cam.position.y += this.shakeVec.y * shakeAmt * 0.7;
    }

    // Speed FOV: widen with velocity; cockpit/hood/bumper get a little extra.
    this.baseFov = fovBase;
    const targetFov = (fovBase + this.speedFov * 9 + nitro * 5.5) * fovMul;
    if (this.transActive) {
      this.transT = Math.min(1, this.transT + dt / this.transDur);
      const e = this.transT * this.transT * (3 - 2 * this.transT);
      cam.position.lerpVectors(this.transPos, cam.position, e);
      cam.position.y += Math.sin(Math.PI * e) * this.transArc;
      cam.quaternion.slerpQuaternions(this.transQuat, cam.quaternion, e);
      cam.fov = this.transFov + (targetFov - this.transFov) * e;
      if (this.transT >= 1) this.transActive = false;
    } else {
      cam.fov = damp(cam.fov, targetFov, 5, dt);
    }
    if (cam.near !== near) { cam.near = near; cam.updateProjectionMatrix(); }
    cam.updateProjectionMatrix();
    void _q;
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  resetOrbit(): void {
    this.freeYaw = 0.6;
    this.freePitch = 0.32;
    this.freeDist = 9.5;
    this.freeHeight = 0.25;
  }

  /** World-space camera transform for saving or testing. */
  get position(): THREE.Vector3 {
    return this.camera.position;
  }
  void(): void { void _up; }
}
