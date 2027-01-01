/**
 * Translucent ghost vehicle. Reuses the full procedural CarVisual model, replaces its materials
 * with a single cold-blue translucent hologram set and disables lights / shadows / nitro. It has
 * no physics body and is moved only by recorded ghost poses.
 */
import * as THREE from 'three';
import type { VehicleSpec } from '../config/vehicles';
import type { CarConfig } from '../core/Settings';
import { CarVisual } from './CarModel';
import type { GhostPose } from '../game/Ghost';

export class GhostVisual {
  readonly visual: CarVisual;
  readonly root: THREE.Group;
  private spin = 0;

  constructor(spec: VehicleSpec, config: CarConfig) {
    this.visual = new CarVisual(spec, config, { shadows: false, spotlights: false });
    this.root = this.visual.root;
    this.root.name = `ghost-${spec.id}`;
    // Hologram look: cache one translucent material per original material.
    const cache = new Map<THREE.Material, THREE.Material>();
    const ice = new THREE.Color(0x8fdcff);
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 4;
      const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!src) return;
      let ghostMat = cache.get(src);
      if (!ghostMat) {
        const m = new THREE.MeshStandardMaterial({
          color: ice.clone(),
          emissive: 0x2f9fe0,
          emissiveIntensity: 0.55,
          roughness: 0.35,
          metalness: 0.1,
          transparent: true,
          opacity: 0.27,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        // Keep the glass a little more transparent than the body so the shape reads clearly.
        const srcAny = src as THREE.Material & { transparent?: boolean; opacity?: number };
        if (srcAny.transparent && (srcAny.opacity ?? 1) < 0.8) m.opacity = 0.14;
        cache.set(src, m);
        ghostMat = m;
      }
      mesh.material = ghostMat;
    });
    // Hide components that should not glow on the ghost.
    this.visual.nitroFx.group.visible = false;
    if (this.visual.underglowMesh) this.visual.underglowMesh.visible = false;
    for (const l of this.visual.underglowLights) l.visible = false;
    for (const b of this.visual.beams) b.visible = false;
    // The original materials are no longer referenced by the meshes, but dispose() walks the
    // scene tree, so it will free the hologram materials and the shared geometries correctly.
  }

  /** Apply an interpolated recorded pose. Wheel spin is cosmetic (driven by the recorded speed). */
  applyPose(pose: GhostPose, dt: number): void {
    this.root.position.set(pose.x, pose.y, pose.z);
    this.root.quaternion.set(pose.qx, pose.qy, pose.qz, pose.qw);
    this.spin = (this.spin + (pose.speed / Math.max(0.1, this.visual.spec.wheelRadius)) * dt) % (Math.PI * 2);
    for (const w of this.visual.wheels) w.spin.rotation.x = -this.spin;
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
  }

  dispose(): void {
    const mats = new Set<THREE.Material>();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        const mm = m.material;
        if (Array.isArray(mm)) mm.forEach((x) => mats.add(x)); else if (mm) mats.add(mm);
      }
    });
    this.visual.dispose();
    mats.forEach((m) => m.dispose());
    if (this.root.parent) this.root.parent.remove(this.root);
  }
}
