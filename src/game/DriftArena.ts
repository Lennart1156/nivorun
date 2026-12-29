import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { clamp, fbm2, Rng, smoothstep, valueNoise2 } from '../core/math';
import type { GroundProvider, GroundSample } from '../physics/Ground';
import { clampSurfaceGlare, GLARE_LIMIT, SNOW_SCATTER, type WorldMaterials } from './Textures';
import { buildMountainsGeometry, buildPineGeometry, colorize, makeBannerTexture } from './Props';
import { attachLakeReflection, LakeReflection } from './LakeReflection';
import { buildContactShadeGeometry, createContactShadeMaterial, type ShadeSpot } from './ContactShade';

export const ARENA_RADIUS = 58;
export const ARENA_ICE_RADIUS = 30;
export const ARENA_PACKED_RADIUS = 50;
const WALL_RADIUS = 59.5;

/** Drift arena: a frozen lake pad ringed by snowbanks, pines and floodlight masts. */
export class DriftArena implements GroundProvider {
  readonly root = new THREE.Group();
  readonly spawn = { x: 0, y: 0.1, z: 34, yaw: Math.PI };

  private readonly scene: THREE.Scene;
  private readonly rapierWorld: RAPIER.World;
  private readonly mats: WorldMaterials;
  private mountains!: THREE.Mesh;
  private apronTextures: THREE.Texture[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly colliders: RAPIER.Collider[] = [];
  private readonly seed = 90210;
  private readonly shadeMat: THREE.MeshBasicMaterial;
  private lakeReflection: LakeReflection | null = null;
  private disposed = false;

  constructor(scene: THREE.Scene, rapierWorld: RAPIER.World, mats: WorldMaterials) {
    this.scene = scene;
    this.rapierWorld = rapierWorld;
    this.mats = mats;
    this.shadeMat = createContactShadeMaterial();
    this.root.name = 'drift-arena';
    scene.add(this.root);

    this.buildPad();
    this.buildBanks();
    this.buildProps();
    this.buildMountains();

    // Perimeter tire-wall colliders (invisible barriers just outside the pad).
    const segments = 36;
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const aNext = ((i + 1) / segments) * Math.PI * 2;
      const mx = Math.sin(a) * WALL_RADIUS;
      const mz = Math.cos(a) * WALL_RADIUS;
      const chord = 2 * WALL_RADIUS * Math.sin(Math.PI / segments);
      const yaw = Math.atan2(Math.cos(aNext) - Math.cos(a), -(Math.sin(aNext) - Math.sin(a)));
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      const desc = RAPIER.ColliderDesc.cuboid(0.45, 1.05, chord / 2 + 0.15)
        .setTranslation(mx, 0.75, mz)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setFriction(0.35).setRestitution(0.2);
      this.colliders.push(this.rapierWorld.createCollider(desc));
    }
  }

  private makePadTexture(): THREE.CanvasTexture {
    const S = 2048;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const g = c.getContext('2d')!;
    const cx = S / 2, cy = S / 2;
    const R = S / 2;
    const rng = new Rng(4411);
    // Packed snow outer surface
    g.fillStyle = '#dfe8f0';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 1400; i++) {
      const x = rng.range(0, S), y = rng.range(0, S), r = rng.range(8, 90);
      g.fillStyle = rng.next() > 0.5 ? `rgba(255,255,255,${rng.range(0.03, 0.1)})` : `rgba(150,175,198,${rng.range(0.03, 0.09)})`;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // Outer snow bank shading
    const edge = g.createRadialGradient(cx, cy, R * 0.86, cx, cy, R);
    edge.addColorStop(0, 'rgba(160,180,200,0)');
    edge.addColorStop(0.7, 'rgba(160,180,200,0.32)');
    edge.addColorStop(1, 'rgba(240,246,252,0.9)');
    g.fillStyle = edge;
    g.fillRect(0, 0, S, S);

    // Ice sheet in the middle
    const iceR = R * (ARENA_ICE_RADIUS / ARENA_RADIUS);
    const iceGrad = g.createRadialGradient(cx - iceR * 0.2, cy - iceR * 0.25, iceR * 0.1, cx, cy, iceR);
    iceGrad.addColorStop(0, '#b9d6ea');
    iceGrad.addColorStop(0.55, '#9dc2dd');
    iceGrad.addColorStop(1, '#86aeca');
    g.save();
    g.beginPath();
    // slightly irregular edge for a natural frozen lake look
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      const rr = iceR * (1 + 0.035 * Math.sin(a * 3 + 1.3) + 0.02 * Math.sin(a * 7 + 0.4));
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
    g.clip();
    g.fillStyle = iceGrad;
    g.fillRect(0, 0, S, S);
    // Ice streaks
    for (let i = 0; i < 260; i++) {
      const x = cx + rng.range(-iceR, iceR), y = cy + rng.range(-iceR, iceR);
      const len = rng.range(30, 220), ang = rng.range(-0.5, 0.5) + (rng.next() > 0.5 ? 0 : Math.PI);
      g.strokeStyle = rng.next() > 0.45 ? `rgba(235,245,252,${rng.range(0.04, 0.16)})` : `rgba(70,110,145,${rng.range(0.04, 0.13)})`;
      g.lineWidth = rng.range(1, 5);
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); g.stroke();
    }
    // Cracks
    g.strokeStyle = 'rgba(240,250,255,0.5)';
    for (let i = 0; i < 26; i++) {
      let x = cx + rng.range(-iceR, iceR) * 0.8, y = cy + rng.range(-iceR, iceR) * 0.8;
      let ang = rng.range(0, Math.PI * 2);
      g.lineWidth = rng.range(0.8, 2.2);
      g.beginPath(); g.moveTo(x, y);
      const segs = rng.int(4, 10);
      for (let s = 0; s < segs; s++) {
        ang += rng.range(-0.7, 0.7);
        x += Math.cos(ang) * rng.range(14, 42);
        y += Math.sin(ang) * rng.range(14, 42);
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // Snow dust blown onto the ice
    for (let i = 0; i < 180; i++) {
      const a = rng.range(0, Math.PI * 2), rr = rng.range(iceR * 0.45, iceR);
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      const rad = rng.range(20, 90);
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(232,241,249,${rng.range(0.08, 0.26)})`);
      gr.addColorStop(1, 'rgba(232,241,249,0)');
      g.fillStyle = gr;
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
    g.restore();

    // ---------------------------------------------------------------- painted layout
    const mToPx = R / ARENA_RADIUS;
    const ring = (r: number, width: number, color: string, dash?: number[]) => {
      g.save();
      g.strokeStyle = color;
      g.lineWidth = width;
      if (dash) g.setLineDash(dash);
      g.beginPath(); g.arc(cx, cy, r * mToPx, 0, Math.PI * 2); g.stroke();
      g.restore();
    };
    ring(ARENA_ICE_RADIUS, 16, 'rgba(240,246,251,0.88)');
    ring(12, 10, 'rgba(240,90,28,0.9)');
    ring(21, 14, 'rgba(240,246,251,0.8)', [46, 30]);
    ring(38, 12, 'rgba(240,90,28,0.82)', [70, 36]);
    ring(52, 10, 'rgba(120,150,178,0.65)', [30, 26]);

    // Crosshair and start box
    g.strokeStyle = 'rgba(240,246,251,0.8)';
    g.lineWidth = 10;
    g.beginPath(); g.moveTo(cx - 70, cy); g.lineTo(cx + 70, cy); g.moveTo(cx, cy - 70); g.lineTo(cx, cy + 70); g.stroke();
    g.strokeStyle = 'rgba(240,90,28,0.92)';
    g.lineWidth = 14;
    g.strokeRect(cx - 46, cy - 64, 92, 128);

    // Tick marks around the outer circle
    g.strokeStyle = 'rgba(240,246,251,0.75)';
    g.lineWidth = 8;
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const r0 = 52 * mToPx, r1 = (i % 3 === 0 ? 56.5 : 54.5) * mToPx;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      g.stroke();
    }

    // Big typography
    g.save();
    g.translate(cx, cy);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(18,36,54,0.2)';
    g.font = 'italic 900 170px "Arial Black", Impact, sans-serif';
    g.fillText('NIVORUN', 0, -560);
    g.font = 'italic 900 96px "Arial Black", Impact, sans-serif';
    g.fillStyle = 'rgba(240,90,28,0.55)';
    g.fillText('DRIFT ARENA', 0, 590);
    g.font = '700 46px Arial, sans-serif';
    g.fillStyle = 'rgba(240,246,251,0.62)';
    g.fillText('KALDVIK FROZEN LAKE  ·  SECTOR 04', 0, 670);
    // Rotated stencil labels along the ring
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      g.save();
      g.rotate(a);
      g.fillStyle = 'rgba(240,90,28,0.7)';
      g.font = 'italic 900 44px "Arial Black", Impact, sans-serif';
      g.fillText(`D${i + 1}`, 0, -R * 0.78);
      g.restore();
    }
    g.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.mats.anisotropy;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  private buildPad(): void {
    const padGeo = new THREE.CircleGeometry(ARENA_RADIUS + 3, 128);
    padGeo.rotateX(-Math.PI / 2);
    const tex = this.makePadTexture();
    const padMat = new THREE.MeshPhysicalMaterial({
      map: tex, color: 0xffffff, roughness: 0.3, metalness: 0.04, clearcoat: 0.9, clearcoatRoughness: 0.12,
      envMapIntensity: 1.2,
    });
    // Planar mirror across the frozen lake (the ice circle around the world origin).
    const padY = 0.012;
    const lake = new LakeReflection({ planeY: padY, radius: ARENA_ICE_RADIUS });
    this.lakeReflection = lake;
    attachLakeReflection(padMat, lake);
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.y = padY;
    pad.receiveShadow = true;
    pad.name = 'drift-pad';
    // The pad renders its own mirrored view just before the main camera draws it. Car mirror
    // cameras only have layer 0; the main camera also has layer 1 (live mirror glass).
    pad.onBeforeRender = (renderer, scene, camera) => {
      const cam = camera as THREE.PerspectiveCamera;
      if (!pad.visible || !cam.isPerspectiveCamera) return;
      if ((cam.layers.mask & 2) === 0) return;
      lake.render(renderer, scene, cam, pad);
    };
    this.root.add(pad);
    this.geometries.push(padGeo);
    this.materials.push(padMat);
  }

  private buildBanks(): void {
    // Snowfield apron (vertex-displaced ring around the pad)
    const apronGeo = new THREE.RingGeometry(ARENA_RADIUS + 2.5, 240, 96, 10);
    apronGeo.rotateX(-Math.PI / 2);
    const pos = apronGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const r = Math.hypot(x, z);
      const h = smoothstep(ARENA_RADIUS + 2.5, ARENA_RADIUS + 8, r) * (0.35 + 0.5 * valueNoise2(x * 0.05, z * 0.05, this.seed))
        + smoothstep(ARENA_RADIUS + 10, 220, r) * (fbm2(x * 0.012, z * 0.012, 3, this.seed + 4) * 14 + (r - 80) * 0.09);
      pos.setY(i, h - 0.02);
    }
    apronGeo.computeVertexNormals();
    const map = this.mats.snow.map.clone();
    map.repeat.set(44, 44); map.needsUpdate = true;
    const nmap = this.mats.snow.normalMap.clone();
    nmap.repeat.set(44, 44); nmap.needsUpdate = true;
    const apronMat = new THREE.MeshStandardMaterial({
      map, normalMap: nmap, normalScale: new THREE.Vector2(0.9, 0.9), color: 0xe6eff8, roughness: 0.93, metalness: 0, envMapIntensity: 0.45,
    });
    clampSurfaceGlare(apronMat, GLARE_LIMIT, SNOW_SCATTER);
    this.apronTextures.push(map, nmap);
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.receiveShadow = true;
    apron.name = 'arena-apron';
    this.root.add(apron);
    this.geometries.push(apronGeo);
    this.materials.push(apronMat);

    // Ploughed snowbank ring
    const rng = new Rng(this.seed + 12);
    const bankGeo = new THREE.IcosahedronGeometry(1, 1);
    const bankMat = new THREE.MeshStandardMaterial({ color: 0xe9f1f8, roughness: 0.9, metalness: 0, flatShading: true, envMapIntensity: 0.5 });
    clampSurfaceGlare(bankMat, GLARE_LIMIT, SNOW_SCATTER);
    const count = 96;
    const inst = new THREE.InstancedMesh(bankGeo, bankMat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rng.range(-0.02, 0.02);
      const r = WALL_RADIUS + rng.range(1.4, 3.4);
      p.set(Math.sin(a) * r, rng.range(0.1, 0.45), Math.cos(a) * r);
      q.setFromEuler(new THREE.Euler(rng.range(-0.2, 0.2), rng.range(0, 6.28), rng.range(-0.2, 0.2)));
      s.set(rng.range(3.4, 5.6), rng.range(1.1, 2.1), rng.range(2.6, 4.2));
      m.compose(p, q, s);
      inst.setMatrixAt(i, m);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    this.root.add(inst);
    this.geometries.push(bankGeo);
    this.materials.push(bankMat);
  }

  private buildProps(): void {
    // Floodlight masts
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x4a545e, roughness: 0.45, metalness: 0.8, envMapIntensity: 0.8 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, emissive: 0xe8f2ff, emissiveIntensity: 2.4, roughness: 0.3 });
    const poleGeo = new THREE.CylinderGeometry(0.12, 0.2, 10, 10);
    const headGeo = new THREE.BoxGeometry(1.9, 0.22, 0.9);
    const lampGeo = new THREE.BoxGeometry(1.62, 0.08, 0.7);
    this.geometries.push(poleGeo, headGeo, lampGeo);
    this.materials.push(poleMat, lampMat);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const r = 55.5;
      const g = new THREE.Group();
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 5;
      pole.castShadow = true;
      const head = new THREE.Mesh(headGeo, poleMat);
      head.position.set(0, 10.05, 0);
      head.rotation.x = 0.5;
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(0, 9.92, 0.08);
      lamp.rotation.x = 0.5;
      g.add(pole, head, lamp);
      g.position.set(Math.sin(a) * r, 0.3, Math.cos(a) * r);
      g.rotation.y = a + Math.PI; // lamp local +Z faces the arena centre
      this.root.add(g);
    }

    // Perimeter banners between masts
    const bannerTex = makeBannerTexture('NIVORUN DRIFT', 'KALDVIK LAKE · SECTOR 04', '#f05a1c', 'DRIFT CHALLENGE');
    const bannerTex2 = makeBannerTexture('KALDVIK PASS', 'WINTER RALLY SIMULATOR', '#59b7e8', 'NIVORUN');
    const bannerMatA = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.7, metalness: 0.0, emissive: 0x111111, side: THREE.DoubleSide });
    const bannerMatB = new THREE.MeshStandardMaterial({ map: bannerTex2, roughness: 0.7, metalness: 0.0, side: THREE.DoubleSide });
    const bannerGeo = new THREE.PlaneGeometry(11.5, 1.9);
    this.geometries.push(bannerGeo);
    this.materials.push(bannerMatA, bannerMatB);
    for (let i = 0; i < 6; i++) {
      const a = ((i + 0.5) / 6) * Math.PI * 2 + 0.3;
      const r = 57.2;
      const b = new THREE.Mesh(bannerGeo, i % 2 === 0 ? bannerMatA : bannerMatB);
      b.position.set(Math.sin(a) * r, 2.3, Math.cos(a) * r);
      b.rotation.y = a + Math.PI;
      b.rotation.x = -0.04;
      this.root.add(b);
    }

    // Snow poles marking scoring rings
    const poleGeo2 = new THREE.CylinderGeometry(0.035, 0.035, 1.5, 6);
    const poleMat2 = new THREE.MeshStandardMaterial({ color: 0xf05a1c, roughness: 0.5, emissive: 0x421204, emissiveIntensity: 0.4 });
    this.geometries.push(poleGeo2);
    this.materials.push(poleMat2);
    const markerCount = 24;
    const markers = new THREE.InstancedMesh(poleGeo2, poleMat2, markerCount);
    const mm = new THREE.Matrix4();
    for (let i = 0; i < markerCount; i++) {
      const a = (i / markerCount) * Math.PI * 2;
      mm.makeTranslation(Math.sin(a) * 51.5, 0.75, Math.cos(a) * 51.5);
      markers.setMatrixAt(i, mm);
    }
    markers.instanceMatrix.needsUpdate = true;
    markers.computeBoundingSphere();
    this.root.add(markers);

    // Pines ring (two LOD instanced meshes)
    const rng = new Rng(this.seed + 77);
    const nearGeo = colorize(buildPineGeometry('near'), 0x2f4a3c, { vary: 0.12, seed: 3 });
    const farGeo = buildPineGeometry('far');
    const nearMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, envMapIntensity: 0.3, side: THREE.DoubleSide });
    const farMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, envMapIntensity: 0.24, side: THREE.DoubleSide });
    this.geometries.push(nearGeo, farGeo);
    this.materials.push(nearMat, farMat);
    const nearCount = 150, farCount = 190;
    const near = new THREE.InstancedMesh(nearGeo, nearMat, nearCount);
    const far = new THREE.InstancedMesh(farGeo, farMat, farCount);
    const tmpQ = new THREE.Quaternion();
    const tmpP = new THREE.Vector3();
    const tmpS = new THREE.Vector3();
    const shadeSpots: ShadeSpot[] = [];
    const arenaGround = (x: number, z: number): number => clamp((Math.hypot(x, z) - 63) * 0.18, 0, 8);
    const placeTree = (inst: THREE.InstancedMesh, idx: number, rMin: number, rMax: number) => {
      const a = rng.range(0, Math.PI * 2);
      const rr = rMin + Math.pow(rng.next(), 1.2) * (rMax - rMin);
      const x = Math.sin(a) * rr, z = Math.cos(a) * rr;
      const ground = clamp((rr - 63) * 0.18, 0, 8);
      const sc = rng.range(0.8, 1.55);
      tmpP.set(x, ground - 0.3, z);
      tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(0, 6.28));
      tmpS.set(sc, sc * rng.range(0.9, 1.2), sc);
      const mtx = new THREE.Matrix4().compose(tmpP, tmpQ, tmpS);
      inst.setMatrixAt(idx, mtx);
      // Ambient occlusion: soft shade on the snow under the nearer pines.
      if (rr < 125) shadeSpots.push({ x, z, radius: Math.max(1.2, 2.0 * sc), groundAt: arenaGround });
    };
    for (let i = 0; i < nearCount; i++) placeTree(near, i, 66, 125);
    for (let i = 0; i < farCount; i++) placeTree(far, i, 100, 200);
    near.instanceMatrix.needsUpdate = true;
    far.instanceMatrix.needsUpdate = true;
    near.castShadow = true;
    near.receiveShadow = true;
    near.computeBoundingSphere();
    far.computeBoundingSphere();
    this.root.add(near, far);
    const shadeGeo = buildContactShadeGeometry(shadeSpots, 8);
    if (shadeGeo) {
      const shade = new THREE.Mesh(shadeGeo, this.shadeMat);
      shade.name = 'arena-tree-shade';
      shade.renderOrder = 1;
      this.root.add(shade);
      this.geometries.push(shadeGeo);
    }
  }

  private buildMountains(): void {
    const geo = buildMountainsGeometry(11);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, flatShading: true, envMapIntensity: 0.55, emissive: 0x0a1628, emissiveIntensity: 0.28 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.name = 'arena-mountains';
    this.scene.add(mesh);
    this.mountains = mesh;
  }

  // ---------------------------------------------------------------- GroundProvider

  query(x: number, z: number, out: GroundSample, _hint: number): number {
    const r = Math.hypot(x, z);
    out.nx = 0; out.ny = 1; out.nz = 0;
    out.lateral = r;
    out.s = 0;
    out.pathIndex = 0;
    if (r <= ARENA_RADIUS + 1) {
      out.height = 0;
      out.onRoad = true;
      out.surface = r <= ARENA_ICE_RADIUS ? 'ice' : r <= ARENA_PACKED_RADIUS ? 'packed_snow' : 'loose_snow';
    } else {
      const bank = 0.7 * smoothstep(ARENA_RADIUS + 1, ARENA_RADIUS + 5, r) + 0.12 * (r - ARENA_RADIUS - 1);
      const hills = (fbm2(x * 0.02, z * 0.02, 3, this.seed) - 0.5) * 2 * smoothstep(ARENA_RADIUS + 6, ARENA_RADIUS + 30, r) * 3.5;
      out.height = bank + hills;
      out.onRoad = false;
      out.surface = 'deep_snow';
    }
    return 0;
  }

  update(cameraPos: THREE.Vector3): void {
    if (this.mountains) this.mountains.position.set(cameraPos.x, 0, cameraPos.z);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const c of this.colliders) this.rapierWorld.removeCollider(c, false);
    this.scene.remove(this.root);
    this.scene.remove(this.mountains);
    const padMat = this.materials.find((m) => (m as THREE.MeshPhysicalMaterial).map !== undefined) as THREE.MeshPhysicalMaterial | undefined;
    if (padMat?.map) padMat.map.dispose();
    for (const t of this.apronTextures) t.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of new Set(this.materials)) m.dispose();
    this.lakeReflection?.dispose();
    this.lakeReflection = null;
    this.shadeMat.map?.dispose();
    this.shadeMat.dispose();
    this.mountains.geometry.dispose();
    (this.mountains.material as THREE.Material).dispose();
  }
}
