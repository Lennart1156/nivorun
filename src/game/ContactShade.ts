import * as THREE from 'three';

/** Height above the ground at which the contact shade decal sits (avoids z-fighting). */
export const CONTACT_SHADE_LIFT = 0.045;

const SHADE_SIZE = 64;

/**
 * Soft radial RGBA texture (DataTexture, so it also builds without a DOM): dark cold blue at the
 * trunk, transparent at the rim. This is the ambient-occlusion footprint that sits on the snow
 * under a tree where the boughs block the sky.
 */
export const createContactShadeTexture = (): THREE.DataTexture => {
  const data = new Uint8Array(SHADE_SIZE * SHADE_SIZE * 4);
  // A few offset lobes keep the footprint from looking like a perfect circle.
  const lobes: [number, number, number, number][] = [[-0.28, 0.34, 0.5, 0.3], [0.36, -0.22, 0.46, 0.28], [0.2, 0.36, 0.4, 0.24]];
  let o = 0;
  for (let y = 0; y < SHADE_SIZE; y++) {
    for (let x = 0; x < SHADE_SIZE; x++) {
      const u = ((x + 0.5) / SHADE_SIZE) * 2 - 1;
      const v = ((y + 0.5) / SHADE_SIZE) * 2 - 1;
      const d2 = u * u + v * v;
      const core = d2 < 1 ? Math.pow(1 - d2, 1.6) : 0;
      let lobesA = 0;
      for (const [lx, ly, lr, la] of lobes) {
        const ld = Math.hypot(u - lx, v - ly) / lr;
        if (ld < 1) lobesA += la * Math.pow(1 - ld * ld, 1.5);
      }
      const alpha = Math.min(0.9, 0.86 * core + lobesA * (d2 < 1 ? 1 : 0));
      data[o++] = 7;
      data[o++] = 15;
      data[o++] = 30;
      data[o++] = Math.round(alpha * 255);
    }
  }
  const tex = new THREE.DataTexture(data, SHADE_SIZE, SHADE_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
};

/** Transparent dark decal material used for the contact shade (ambient occlusion) under trees. */
export const createContactShadeMaterial = (): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({
  map: createContactShadeTexture(), transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: true, toneMapped: true,
});

export interface ShadeSpot {
  x: number;
  z: number;
  radius: number;
  /** Ground height under a world-space XZ point (the decal conforms to slopes). */
  groundAt: (x: number, z: number) => number;
}

/**
 * Builds one merged triangle-fan decal per tree, conforming to the ground under the canopy.
 * These soft dark patches fake ambient occlusion below the boughs where the sky is blocked.
 */
export const buildContactShadeGeometry = (spots: readonly ShadeSpot[], segments = 8): THREE.BufferGeometry | null => {
  const valid = spots.filter((s) => s.radius > 0.05 && Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.radius));
  if (valid.length === 0) return null;
  const seg = Math.max(6, Math.min(24, Math.floor(segments)));
  const per = seg + 1;
  const pos = new Float32Array(valid.length * per * 3);
  const uv = new Float32Array(valid.length * per * 2);
  const idx: number[] = [];
  let v = 0;
  for (const s of valid) {
    const base = v;
    pos[v * 3] = s.x;
    pos[v * 3 + 1] = s.groundAt(s.x, s.z) + CONTACT_SHADE_LIFT;
    pos[v * 3 + 2] = s.z;
    uv[v * 2] = 0.5;
    uv[v * 2 + 1] = 0.5;
    v++;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const x = s.x + Math.cos(a) * s.radius;
      const z = s.z + Math.sin(a) * s.radius;
      pos[v * 3] = x;
      pos[v * 3 + 1] = s.groundAt(x, z) + CONTACT_SHADE_LIFT;
      pos[v * 3 + 2] = z;
      uv[v * 2] = 0.5 + 0.5 * Math.cos(a);
      uv[v * 2 + 1] = 0.5 + 0.5 * Math.sin(a);
      v++;
    }
    for (let i = 0; i < seg; i++) {
      const a = base + 1 + i;
      const b = base + 1 + ((i + 1) % seg);
      idx.push(base, b, a);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
};
