import * as THREE from 'three';
import type { VehiclePhysics } from '../physics/VehiclePhysics';

/**
 * Soft ambient-occlusion shadow on the ground under the car (NIVORUN 4.1).
 *
 * A small conforming decal (3 columns x 5 rows) that follows the vehicle pose and bends to the
 * ground height under each vertex, so it also works on banked roads, crests and snowbanks.
 * It darkens the snow under the body where the sky is blocked by the car, independent of the
 * sun direction, and complements the cascaded sun shadow.
 */

const COLS = 3;
const ROWS = 5;
const HALF_W = 1.55;
const HALF_L = 2.95;
const LIFT = 0.035;

const _v = new THREE.Vector3();

const makeBlobTexture = (): THREE.CanvasTexture => {
  const n = 128;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, n, n);
  const g = ctx.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,0.60)');
  g.addColorStop(0.38, 'rgba(255,255,255,0.50)');
  g.addColorStop(0.68, 'rgba(255,255,255,0.22)');
  g.addColorStop(0.88, 'rgba(255,255,255,0.06)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, n, n);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return t;
};

export class CarContactShadow {
  readonly mesh: THREE.Mesh;
  private readonly scene: THREE.Scene;
  private readonly geo: THREE.PlaneGeometry;
  private readonly pos: Float32Array;
  private readonly local: Float32Array;
  private readonly tex: THREE.CanvasTexture;
  private readonly mat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const geo = new THREE.PlaneGeometry(HALF_W * 2, HALF_L * 2, COLS - 1, ROWS - 1);
    geo.rotateX(-Math.PI / 2);
    this.geo = geo;
    const attr = geo.getAttribute('position') as THREE.BufferAttribute;
    this.pos = attr.array as Float32Array;
    this.local = new Float32Array(this.pos.length);
    for (let i = 0; i < this.pos.length; i += 3) {
      this.local[i] = this.pos[i];
      this.local[i + 1] = this.pos[i + 2];
    }
    this.tex = makeBlobTexture();
    this.mat = new THREE.MeshBasicMaterial({
      map: this.tex, color: 0x0b1524, transparent: true, opacity: 0.78, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: true, fog: true,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.name = 'contact-shadow-decal';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.matrixAutoUpdate = false;
    scene.add(this.mesh);
  }

  /** Place the decal under the vehicle, conforming to the ground height under each vertex. */
  update(v: VehiclePhysics, groundAt: (x: number, z: number) => number): void {
    const q = v.quaternion;
    const cx = v.position.x, cz = v.position.z;
    const p = this.pos, l = this.local;
    for (let i = 0; i < p.length; i += 3) {
      _v.set(l[i], 0, l[i + 1]).applyQuaternion(q);
      const wx = cx + _v.x;
      const wz = cz + _v.z;
      p[i] = wx;
      p[i + 1] = groundAt(wx, wz) + LIFT;
      p[i + 2] = wz;
    }
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.geo.dispose();
    this.mat.dispose();
    this.tex.dispose();
  }
}
