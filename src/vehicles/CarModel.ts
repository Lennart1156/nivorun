import * as THREE from 'three';

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { VehicleSpec } from '../config/vehicles';
import type { CarConfig } from '../core/Settings';
import {
  HEADLIGHT_PROFILE, PLATE_TEXTS, UNDERGLOW_HEX, sanitizeCustomization, type CustomizationState,
} from '../config/customization';
import { PHYSICS } from '../config/physics';

import { lerp, smoothstep } from '../core/math';
import { BodyKey, styleOf, keyAt, Bucket, _m4, _e, _q, _v, prep, place, rb, bx, cyl, beam, finish, makePlate, buildWheel } from './CarBodyKit';
import { buildStyleExterior } from './CarStyleExterior';
import { installCarVisualParts } from './CarVisualParts';
import { createCarMaterials } from './CarMaterials';
import { createCarDirt, sideSurfaceX } from './CarDirt';
import { buildScratchGeometry, getScratchDecalTexture } from './CarCondition';
import { NitroFX } from './NitroFX';

export interface CarVisualOptions {
  shadows?: boolean;
  spotlights?: boolean;
  /** Build the additive headlight cones without real SpotLights (used by AI traffic). */
  beamsOnly?: boolean;
}

export class CarVisual {
  readonly spec: VehicleSpec;
  readonly config: CarConfig;
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly wheels: { pivot: THREE.Group; spin: THREE.Group; side: number }[] = [];
  readonly visualWheelX: number;
  readonly bodyOffsetZ: number;

  readonly steeringSpin: THREE.Group | null = null;
  steeringPivot: THREE.Group | null = null;
  readonly tailMat: THREE.MeshStandardMaterial;
  readonly reverseMat: THREE.MeshStandardMaterial;
  readonly headMat: THREE.MeshStandardMaterial;
  /** Cool white LED daytime running light strips (NIVORUN 5.0). */
  readonly drlMat: THREE.MeshStandardMaterial;
  /** 5.1 customisation snapshot used by the live visual layer (glow, headlights, condition). */
  readonly customization: CustomizationState;
  readonly headProfile: { name: string; lens: number; beam: number; power: number };
  readonly discMats: THREE.MeshStandardMaterial[] = [];
  readonly underglowLights: THREE.PointLight[] = [];
  underglowMesh: THREE.Mesh | null = null;
  dirtMat: THREE.MeshStandardMaterial | null = null;
  scratchMat: THREE.MeshStandardMaterial | null = null;
  dirtLevel = 0.08;
  damageLevel = 0;
  /** Front-left / front-right headlight damage, 0..1. */
  headDamage: [number, number] = [0, 0];
  impactKick = 0;
  vibrationTime = 0;
  brakeHeat = 0;
  wheelTime = 0;
  /** Physical glass material (windscreen, side and rear glass) exposed for QA checks. */
  readonly glassMat: THREE.MeshPhysicalMaterial;
  readonly spots: THREE.SpotLight[] = [];
  /** Additive headlight cones, visible in snow and fog. */
  readonly beams: THREE.Mesh[] = [];
  /** 3D nitro exhaust flames, glow, boost light and world-space embers. */
  readonly nitroFx: NitroFX;
  /** Live mirror glass materials, filled with render-target textures by the engine. */
  readonly mirrorMats: Record<'left' | 'right' | 'center', THREE.MeshBasicMaterial> = {
    left: new THREE.MeshBasicMaterial({ color: 0x0b0f15 }),
    right: new THREE.MeshBasicMaterial({ color: 0x0b0f15 }),
    center: new THREE.MeshBasicMaterial({ color: 0x0b0f15 }),
  };
  /** Mirror glass meshes (world poses are read by the engine mirror cameras). */
  readonly mirrorMeshes: Record<'left' | 'right' | 'center', THREE.Mesh | null> = { left: null, right: null, center: null };
  /** 0 = off, 1 = low beam, 2 = high beam. */
  headMode: 0 | 1 | 2 = 1;
  fogOn = false;
  /** How strongly the air scatters light (snow / fog). Drives light-cone visibility. */
  beamAtmo = 0.8;
  readonly wiperSweeps: THREE.Group[] = [];
  readonly wiperTime = { t: 0 };
  wipersOn = false;
  dashCtx: CanvasRenderingContext2D | null = null;
  dashTex: THREE.CanvasTexture | null = null;
  dashTimer = 0;
  lastGear = '';
  geometries: THREE.BufferGeometry[] = [];
  materials: THREE.Material[] = [];
  disposables: { dispose: () => void }[] = [];

  constructor(spec: VehicleSpec, config: CarConfig, opts: CarVisualOptions = {}) {
    this.spec = spec;
    this.config = config;
    const cust = sanitizeCustomization(config);
    this.customization = cust;
    this.headProfile = HEADLIGHT_PROFILE[cust.headlights] ?? HEADLIGHT_PROFILE.stock;
    const style = styleOf(spec);
    const halfW = spec.model.width / 2;
    const Lh = spec.model.length / 2;
    const keys = style.keys;
    const { cabin } = style;
    this.visualWheelX = spec.trackWidth / 2 + 0.015;
    this.bodyOffsetZ = (spec.frontWeightBias - 0.5) * spec.wheelbase;
    this.root.name = `car-${spec.id}`;
    this.root.add(this.body);
    this.body.position.set(0, -PHYSICS.comHeight, this.bodyOffsetZ);

    // -------------------------------------------------------------- materials
    const wheelColor = spec.wheelColors.find((c) => c.id === config.wheelColor) ?? spec.wheelColors[0];
    const mats = createCarMaterials(spec, config, style.accentHex);
    const paintMat = mats.paint, blackMat = mats.black, glossMat = mats.gloss, trimMat = mats.trim, chromeMat = mats.chrome;
    const glassMat = mats.glass, housingMat = mats.housing, amberMat = mats.amber, mirrorMat = mats.mirror;
    const interiorMat = mats.interior, seatMat = mats.seat, seatAccentMat = mats.seatAccent, aluMat = mats.alu, exhaustMat = mats.exhaust;
    const accentPaintMat = mats.accentPaint, drlMat = mats.drl;
    this.headMat = mats.head;
    this.tailMat = mats.tail;
    this.reverseMat = mats.reverse;
    this.drlMat = drlMat;
    this.glassMat = glassMat;
    this.materials.push(...Object.values(mats));
    this.materials.push(this.mirrorMats.left, this.mirrorMats.right, this.mirrorMats.center);

    // -------------------------------------------------------------- geometry buckets
    const paint: Bucket = [], black: Bucket = [], gloss: Bucket = [], trim: Bucket = [], chrome: Bucket = [], glass: Bucket = [];
    const housing: Bucket = [], head: Bucket = [], tail: Bucket = [], reverse: Bucket = [], amber: Bucket = [];
    const mirrorB: Bucket = [], interior: Bucket = [], seats: Bucket = [], seatAccent: Bucket = [], alu: Bucket = [], exhaust: Bucket = [], wellB: Bucket = [], backlight: Bucket = [];
    const drl: Bucket = [], accent: Bucket = [];
    const backlightMat = mats.backlight;

    const kAt = (z: number): BodyKey => keyAt(keys, z);
    const roofHalf = halfW * cabin.roofHalfFactor;

    // -------------------------------------------------------------- body shell loft
    {
      const rowsN = 112;
      const z0 = keys[0].z, z1 = keys[keys.length - 1].z;
      const cols = 16;
      const axF = -spec.wheelbase / 2, axR = spec.wheelbase / 2;
      const archR = spec.wheelRadius + 0.05;
      const wheelY = spec.wheelRadius;
      const archAt = (z: number): number => {
        let y = -Infinity;
        for (const ax of [axF, axR]) {
          const dz = Math.abs(z - ax);
          if (dz < archR) y = Math.max(y, wheelY + Math.sqrt(archR * archR - dz * dz));
        }
        return y;
      };
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let r = 0; r < rowsN; r++) {
        const z = lerp(z0, z1, r / (rowsN - 1));
        const k = kAt(z);
        const hw = halfW * k.ws;
        // Real wheel-arch cut-out: inside an arch the floor of the shell follows the wheel circle,
        // so the wheels sit in open arches instead of behind a flat slab side.
        const archY = archAt(z);
        const cut = archY > k.yb + 0.005;
        const yb = cut ? Math.min(archY, k.yt - 0.2) : k.yb;
        const sideH = Math.max(0.1, k.yt - yb);
        const xb = hw * k.bs;
        const xt = hw * k.ti;
        const tuck = cut ? 0.9 : 1;
        const pts: [number, number][] = [
          [0, yb],
          [xb * 0.66, yb],
          [xb * tuck, yb + 0.045 * sideH + 0.012],
          [hw * 0.985, yb + 0.3 * sideH],
          [hw, yb + 0.58 * sideH],
          [hw * 0.975, k.yt - 0.075],
          [xt, k.yt],
          [xt * 0.55, k.yt + k.cr * 0.82],
          [0, k.yt + k.cr],
          [-xt * 0.55, k.yt + k.cr * 0.82],
          [-xt, k.yt],
          [-hw * 0.975, k.yt - 0.075],
          [-hw, yb + 0.58 * sideH],
          [-hw * 0.985, yb + 0.3 * sideH],
          [-xb * tuck, yb + 0.045 * sideH + 0.012],
          [-xb * 0.66, yb],
        ];
        for (let c = 0; c < cols; c++) {
          pos.push(pts[c][0], pts[c][1], z);
          uv.push(c / cols, r / (rowsN - 1));
        }
        if (r > 0) {
          const dzRow = (z1 - z0) / (rowsN - 1);
          const zMid = z - dzRow * 0.5;
          // The shell is open across the cabin (top deck columns 6..9) so the interior, dashboard and
          // seats are not hidden under a flat paint deck; the glasshouse and roof cover the opening.
          const openCabin = zMid > cabin.zWsBase + 0.02 && zMid < cabin.zRwBase + 0.02;
          for (let c = 0; c < cols; c++) {
            if (openCabin && c >= 6 && c <= 9) continue;
            const c1 = (c + 1) % cols;
            const a = (r - 1) * cols + c, a1 = (r - 1) * cols + c1;
            const b = r * cols + c, b1 = r * cols + c1;
            idx.push(a, a1, b, a1, b1, b);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      // Convert after computing normals on the indexed mesh: toNonIndexed() keeps the smooth normals.
      const ng = g.toNonIndexed();
      paint.push(ng);
      this.geometries.push(g, ng);
    }

    // -------------------------------------------------------------- cabin helpers
    const attr = (i: number, a: number): number => i + (a - i) * 0.0; // (kept for readability)
    void attr;
    const baseAtZ = (z: number): { x: number; y: number } => {
      const k = kAt(z);
      return { x: halfW * k.ws * k.ti * 0.985, y: k.yt + 0.002 };
    };
    const cabinAt = (z: number): { bx: number; by: number; tx: number; ty: number } => {
      const base = baseAtZ(z);
      if (z <= cabin.zRoofFront) {
        const p = Math.pow(smoothstep(cabin.zWsBase, cabin.zRoofFront, z), 0.92);
        const f = baseAtZ(cabin.zWsBase);
        return { bx: base.x, by: base.y, tx: lerp(f.x * 0.93, roofHalf, p), ty: lerp(f.y + 0.015, cabin.roofH, p) };
      }
      if (z >= cabin.zRoofRear) {
        const q = Math.pow(smoothstep(cabin.zRoofRear, cabin.zRwBase, z), 0.88);
        const r = baseAtZ(cabin.zRwBase);
        return { bx: base.x, by: base.y, tx: lerp(roofHalf, r.x * 0.92, q), ty: lerp(cabin.roofH, r.y + 0.015, q) };
      }
      const t = (z - cabin.zRoofFront) / (cabin.zRoofRear - cabin.zRoofFront);
      const s = Math.sin(Math.PI * t);
      return { bx: base.x, by: base.y, tx: roofHalf + 0.018 * s, ty: cabin.roofH + 0.038 * s };
    };

    // -------------------------------------------------------------- glass greenhouse loft
    {
      const rowsN = 24;
      const cols = 11;
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let r = 0; r < rowsN; r++) {
        const z = lerp(cabin.zWsBase, cabin.zRwBase, r / (rowsN - 1));
        const c = cabinAt(z);
        const m1x = lerp(c.bx, c.tx, 0.38) * 1.025, m1y = lerp(c.by, c.ty, 0.38) - 0.01;
        const m2x = lerp(c.bx, c.tx, 0.75) * 1.02, m2y = lerp(c.by, c.ty, 0.75) - 0.006;
        const pts: [number, number][] = [
          // The glass canopy stays below the painted roof panel so the two never share depth.
          [c.bx, c.by], [m1x, m1y], [m2x, m2y], [c.tx, c.ty - 0.052], [c.tx * 0.52, c.ty - 0.066], [0, c.ty - 0.072],
          [-c.tx * 0.52, c.ty - 0.066], [-c.tx, c.ty - 0.052], [-m2x, m2y], [-m1x, m1y], [-c.bx, c.by],
        ];
        for (let col = 0; col < cols; col++) {
          pos.push(pts[col][0], pts[col][1], z);
          uv.push(col / (cols - 1), r / (rowsN - 1));
        }
        if (r > 0) {
          for (let col = 0; col < cols - 1; col++) {
            const a = (r - 1) * cols + col, a1 = a + 1, b = r * cols + col, b1 = b + 1;
            idx.push(a, a1, b, a1, b1, b);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      glass.push(prep(g));
      this.geometries.push(g);
    }

    // -------------------------------------------------------------- roof panel + headliner
    {
      const overlay = (zA: number, zB: number, cols: (tx: number, ty: number) => [number, number][], bucket: Bucket, rowsN: number): void => {
        const pos: number[] = [], uv: number[] = [], idx: number[] = [];
        const m = cols(0, 0).length;
        for (let r = 0; r < rowsN; r++) {
          const z = lerp(zA, zB, r / (rowsN - 1));
          const c = cabinAt(z);
          const pts = cols(c.tx, c.ty);
          for (let col = 0; col < m; col++) { pos.push(pts[col][0], pts[col][1], z); uv.push(col / (m - 1), r / (rowsN - 1)); }
          if (r > 0) {
            for (let col = 0; col < m - 1; col++) {
              const a = (r - 1) * m + col, a1 = a + 1, b = r * m + col, b1 = b + 1;
              idx.push(a, a1, b, a1, b1, b);
            }
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(idx);
        g.computeVertexNormals();
        bucket.push(prep(g));
        this.geometries.push(g);
      };
      overlay(cabin.zRoofFront - 0.04, cabin.zRoofRear + 0.04, (tx, ty) => [
        [tx + 0.032, ty - 0.05], [tx * 0.56 + 0.018, ty + 0.03], [0, ty + 0.056], [-tx * 0.56 - 0.018, ty + 0.03], [-tx - 0.032, ty - 0.05],
      ], paint, 10);
      // Headliner sits well below the roof skin: a 10-12 cm gap keeps the roof in front of it even
      // with 16-bit depth buffers, so the cabin never shows through the roof.
      overlay(cabin.zRoofFront + 0.08, cabin.zRoofRear - 0.05, (tx, ty) => [
        [tx * 0.9, ty - 0.122], [0, ty - 0.07], [-tx * 0.9, ty - 0.122],
      ], interior, 8);
    }

    // -------------------------------------------------------------- pillars, window trim, door seams, mirrors
    const baseWs = baseAtZ(cabin.zWsBase + 0.05);
    const baseRw = baseAtZ(cabin.zRwBase - 0.05);
    const aBot = cabinAt(cabin.zWsBase + 0.05);
    const cBot = cabinAt(cabin.zRwBase - 0.05);
    for (const side of [-1, 1]) {
      // A pillar: slim body-colour strip hugging the windscreen edge
      beam(paint, side * (aBot.bx * 0.955), aBot.by + 0.01, cabin.zWsBase + 0.04, side * (roofHalf + 0.018), cabin.roofH - 0.03, cabin.zRoofFront + 0.04, Math.min(0.07, cabin.aPillarWidth * 0.62), 0.05);
      // C pillar: sail panel (wide on the coupe, slimmer on the saloon and hatch)
      const cpw = spec.bodyStyle === 'coupe' ? cabin.cPillarWidth * 0.84 : Math.min(0.085, cabin.cPillarWidth * 0.52);
      beam(paint, side * (cBot.bx * 0.955), cBot.by + 0.01, cabin.zRwBase - 0.04, side * (roofHalf + 0.018), cabin.roofH - 0.03, cabin.zRoofRear - 0.04, cpw, spec.bodyStyle === 'coupe' ? 0.07 : 0.05);
      // B pillars (piano black)
      for (const bz of cabin.bPillars) {
        const cb = cabinAt(bz);
        beam(gloss, side * (cb.bx * 1.008 + 0.002), cb.by + 0.015, bz, side * (Math.abs(cb.tx) * 1.004 + 0.003), cb.ty - 0.05, bz, 0.072, 0.034);
      }
      // beltline trim
      beam(gloss, side * (baseWs.x + 0.004), baseWs.y + 0.03, cabin.zWsBase + 0.02, side * (baseRw.x + 0.004), baseRw.y + 0.03, cabin.zRwBase - 0.02, 0.022, 0.026);
      // roof edge drip rail
      beam(gloss, side * (roofHalf + 0.022), cabin.roofH - 0.012, cabin.zRoofFront + 0.07, side * (roofHalf + 0.022), cabin.roofH - 0.012, cabin.zRoofRear - 0.07, 0.018, 0.018);
      // door seams: thin, flush dark lines
      for (const dz of style.doorSeams) {
        const k = kAt(dz);
        const hw = halfW * k.ws;
        const yTop = k.yt - 0.045;
        const yBot = Math.max(0.3, k.yb + 0.04);
        bx(black, 0.004, yTop - yBot, 0.009, side * (hw - 0.001), (yTop + yBot) / 2, dz);
      }
      // handles: body-colour pull with a dark recess behind
      for (const hz of style.handles) {
        const k = kAt(hz);
        const hw = halfW * k.ws;
        rb(black, 0.008, 0.036, 0.16, side * (hw - 0.001), k.yt - 0.17, hz, 0.004, 0, 0, 0, 1);
        rb(paint, 0.02, 0.028, 0.14, side * (hw + 0.005), k.yt - 0.17, hz, 0.01, 0, 0, 0, 2);
      }
      // mirrors: sculpted housing on a short arm
      {
        const mz = cabin.mirrorZ;
        const k = kAt(mz);
        const bxw = halfW * k.ws * k.ti;
        const my = k.yt + 0.075;
        rb(black, 0.07, 0.024, 0.05, side * (bxw + 0.022), my - 0.03, mz, 0.01, 0, 0, side * 0.3);
        const housingStyle = spec.bodyStyle === 'coupe' ? chrome : spec.id === 'nordkapp-s' ? gloss : paint;
        // Sculpted mirror housing: painted/gloss cap, dark lower shell and a thin turn-signal LED.
        rb(housingStyle, 0.17, 0.088, 0.075, side * (bxw + 0.08), my + 0.016, mz - 0.02, 0.022, 0, 0, side * 0.1, 3);
        rb(black, 0.16, 0.026, 0.07, side * (bxw + 0.078), my - 0.034, mz - 0.02, 0.01, 0.004, 0, 0, 2);
        rb(amber, 0.012, 0.018, 0.05, side * (bxw + 0.166), my + 0.014, mz - 0.02, 0.004, 0, 0, 0, 1);
        // live mirror glass facing rear (+Z); layer 1 so the mirror cameras skip it
        const mg = new THREE.PlaneGeometry(0.14, 0.058);
        const mm = new THREE.Mesh(mg, this.mirrorMats[side < 0 ? 'left' : 'right']);
        mm.position.set(side * (bxw + 0.08), my + 0.016, mz + 0.02);
        mm.rotation.y = side * -0.06;
        mm.layers.set(1);
        this.body.add(mm);
        this.mirrorMeshes[side < 0 ? 'left' : 'right'] = mm;
        this.geometries.push(mg);
      }
      // side skirts below the doors
      rb(black, 0.028, 0.055, spec.wheelbase * 0.8, side * (halfW * 0.992), 0.3, 0.02, 0.012, 0, 0, 0, 1);
    }

    // -------------------------------------------------------------- wheel arches, liners and mud flaps
    {
      const flareBucket = style.flares === 'paint' ? paint : black;
      const axF = -spec.wheelbase / 2, axR = spec.wheelbase / 2;
      for (const ax of [axF, axR]) {
        const k = kAt(ax);
        const hw = halfW * k.ws;
        const outerX = this.visualWheelX + spec.tireWidth / 2 + 0.02;
        const innerX = hw - 0.02;
        const rIn = spec.wheelRadius + 0.02;
        const rOut = spec.wheelRadius + 0.078;
        for (const side of [-1, 1]) {
          // arch ring extruded in X
          const shape = new THREE.Shape();
          const a0 = 0, a1 = Math.PI, N = 28;
          for (let i = 0; i <= N; i++) {
            const a = lerp(a0, a1, i / N);
            const px = Math.cos(a) * rOut, py = Math.sin(a) * rOut;
            if (i === 0) shape.moveTo(px, py); else shape.lineTo(px, py);
          }
          for (let i = N; i >= 0; i--) {
            const a = lerp(a0, a1, i / N);
            shape.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
          }
          shape.closePath();
          const depth = outerX - innerX;
          const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 4 });
          // Shape XY → car ZY, extrude Z → car X
          g.rotateY(Math.PI / 2);
          g.translate(side > 0 ? innerX : -outerX, spec.wheelRadius, ax);
          flareBucket.push(prep(g));
          this.geometries.push(g);
          // dark inner wheel-arch liner (open tube just outside the tyre)
          const liner = new THREE.CylinderGeometry(spec.wheelRadius + 0.038, spec.wheelRadius + 0.038, 0.34, 28, 1, true);
          liner.rotateZ(Math.PI / 2);
          wellB.push(prep(place(liner, side * (hw * 0.74), spec.wheelRadius, ax)));
          // rubber mud flap behind each wheel (all three cars, with a small accent tab)
          const mf = new RoundedBoxGeometry(0.03, 0.17, 0.2, 1, 0.012);
          place(mf, side * (this.visualWheelX - 0.03), 0.24, ax + spec.wheelRadius + 0.2);
          black.push(prep(mf));
          const tab = new RoundedBoxGeometry(0.034, 0.035, 0.06, 1, 0.008);
          place(tab, side * (this.visualWheelX - 0.032), 0.3, ax + spec.wheelRadius + 0.2);
          accent.push(prep(tab));
        }
      }
    }

    // -------------------------------------------------------------- style-specific exterior
    const frontTip = -Lh, rearTip = Lh;
    const plateText = PLATE_TEXTS[cust.plate] ?? 'NVR 50';
    const frontPlateText = plateText;
    const rearPlateText = plateText;
    buildStyleExterior({ spec, cabin, Lh, halfW, kAt, paint, black, trim, chrome, housing, head, tail, reverse, amber, exhaust, drl, accent });

    // -------------------------------------------------------------- 5.1 custom body kit geometry
    {
      const rearK = kAt(Lh - 0.16);
      const deckY = rearK.yt;
      const sw = halfW * 1.28;
      // Rear spoilers: bolt-on lip, track wing or tall rally wing with end plates.
      if (cust.spoiler === 'lip') {
        rb(paint, sw * 0.82, 0.035, 0.14, 0, deckY + 0.035, Lh - 0.12, 0.02, -0.18, 0, 0, 2);
      } else if (cust.spoiler === 'wing') {
        for (const sx of [-1, 1]) bx(black, 0.045, 0.22, 0.09, sx * sw * 0.32, deckY + 0.11, Lh - 0.14);
        rb(paint, sw, 0.045, 0.20, 0, deckY + 0.24, Lh - 0.08, 0.02, -0.10, 0, 0, 2);
        rb(black, sw * 1.02, 0.016, 0.05, 0, deckY + 0.205, Lh + 0.015, 0.01);
      } else if (cust.spoiler === 'rally') {
        for (const sx of [-1, 1]) bx(black, 0.05, 0.34, 0.10, sx * sw * 0.34, deckY + 0.17, Lh - 0.14);
        rb(paint, sw * 1.04, 0.05, 0.24, 0, deckY + 0.38, Lh - 0.06, 0.025, -0.12, 0, 0, 2);
        for (const sx of [-1, 1]) rb(accent, 0.025, 0.20, 0.28, sx * sw * 0.53, deckY + 0.36, Lh - 0.06, 0.012);
        rb(black, sw * 1.04, 0.016, 0.055, 0, deckY + 0.41, Lh + 0.045, 0.01, 0.2, 0, 0, 2);
      }
      // Front splitter: street lip or deeper rally blade with accent edge + support rods.
      if (cust.splitter !== 'stock') {
        const depth = cust.splitter === 'rally' ? 0.26 : 0.16;
        const lipW = halfW * (cust.splitter === 'rally' ? 1.72 : 1.55);
        rb(black, lipW, 0.035, depth, 0, 0.172, -Lh - depth * 0.32, 0.014);
        if (cust.splitter === 'rally') {
          rb(accent, lipW * 0.96, 0.012, 0.035, 0, 0.168, -Lh - depth * 0.78, 0.008);
          for (const sx of [-1, 1]) bx(trim, 0.026, 0.17, 0.026, sx * halfW * 0.58, 0.255, -Lh - 0.015);
        }
      }
      // Side skirts: aero blades or rally sills with an accent top strip.
      if (cust.skirts !== 'stock') {
        const len = spec.wheelbase * (cust.skirts === 'rally' ? 0.8 : 0.72);
        const h = cust.skirts === 'rally' ? 0.105 : 0.065;
        for (const sx of [-1, 1]) {
          rb(black, 0.075, h, len, sx * (halfW + 0.006), 0.18, 0, 0.014);
          if (cust.skirts === 'rally') rb(accent, 0.02, 0.02, len * 0.9, sx * (halfW + 0.045), 0.232, 0, 0.008);
        }
      }
      // Rear diffuser: slatted undertray between the rear wheels.
      if (cust.diffuser !== 'stock') {
        const dw = halfW * (cust.diffuser === 'rally' ? 1.32 : 1.14);
        const depth = cust.diffuser === 'rally' ? 0.24 : 0.15;
        rb(black, dw, 0.06, depth, 0, 0.168, Lh + depth * 0.22, 0.014);
        const fins = cust.diffuser === 'rally' ? 6 : 4;
        for (let i = 0; i < fins; i++) {
          const fx = (-(fins - 1) / 2 + i) * (dw * 0.82 / Math.max(1, fins - 1));
          rb(cust.diffuser === 'rally' ? accent : black, 0.022, cust.diffuser === 'rally' ? 0.13 : 0.09, depth * 0.9, fx, 0.152, Lh + depth * 0.27, 0.008);
        }
      }
      // Exhaust layouts (single, twin, quad, centre exit) rendered as real tips.
      const tipXs = cust.exhaust === 'quad' ? [-halfW * 0.58, -halfW * 0.38, halfW * 0.38, halfW * 0.58]
        : cust.exhaust === 'twin' ? [-halfW * 0.48, halfW * 0.48]
        : cust.exhaust === 'center' ? [-0.095, 0.095]
        : [-halfW * 0.46];
      for (const tx of tipXs) {
        cyl(exhaust, 0.052, 0.06, 0.19, 16, tx, 0.255, Lh + 0.035, Math.PI / 2, 0, 0, true);
        cyl(black, 0.062, 0.062, 0.02, 16, tx, 0.255, Lh + 0.03, Math.PI / 2, 0, 0, false);
      }
    }

    // Common plate, badging, interior handles etc.
    const plateMatF = new THREE.MeshBasicMaterial({ map: makePlate(frontPlateText), toneMapped: true });
    const plateMatR = new THREE.MeshBasicMaterial({ map: makePlate(rearPlateText), toneMapped: true });
    this.materials.push(plateMatF, plateMatR);
    const addPlate = (mat: THREE.Material, x: number, y: number, z: number, facing: 'front' | 'rear'): void => {
      const pg = new THREE.PlaneGeometry(0.5, 0.108);
      const m = new THREE.Mesh(pg, mat);
      m.position.set(x, y, z);
      if (facing === 'front') m.rotation.y = Math.PI;
      this.body.add(m);
      this.geometries.push(pg);
    };
    if (spec.id === 'vargen-r7' || spec.id === 'nordlys-gt6') { addPlate(plateMatF, 0, 0.52, frontTip - 0.014, 'front'); addPlate(plateMatR, 0, 0.52, rearTip + 0.016, 'rear'); }
    else if (spec.id === 'fjelldal-240') { addPlate(plateMatF, 0, 0.478, frontTip - 0.066, 'front'); addPlate(plateMatR, 0, 0.625, rearTip + 0.062, 'rear'); }
    else { addPlate(plateMatF, 0, 0.5, frontTip - 0.014, 'front'); addPlate(plateMatR, 0, 0.52, rearTip + 0.018, 'rear'); }

    // Rally door number roundels (NIVORUN 5.0): curved to the door skin with a small polygon offset.
    {
      const zDoor = (style.doorSeams[0] + style.doorSeams[1]) / 2 + 0.05;
      const kDoor = kAt(zDoor);
      const yNum = kDoor.yt - 0.275;
      const numTex = makeDoorNumber(spec, style.accentHex);
      const numMat = new THREE.MeshStandardMaterial({
        map: numTex, transparent: true, alphaTest: 0.12, roughness: 0.46, metalness: 0.05,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      });
      const numGeo = new THREE.PlaneGeometry(0.31, 0.31);
      for (const side of [-1, 1]) {
        const m = new THREE.Mesh(numGeo, numMat);
        const xs = sideSurfaceX(spec, kDoor, halfW, zDoor, yNum) + 0.007;
        m.position.set(side * xs, yNum, zDoor);
        m.rotation.y = side * Math.PI / 2;
        m.renderOrder = 2;
        this.body.add(m);
      }
      this.materials.push(numMat);
      this.disposables.push(numTex);
      this.geometries.push(numGeo);
    }

    // Fuel filler flap on the rear right quarter.
    {
      const zFuel = (cabin.zRoofRear + cabin.zRwBase) / 2;
      const kF = kAt(zFuel);
      const yFuel = kF.yt - 0.16;
      const xFuel = sideSurfaceX(spec, kF, halfW, zFuel, yFuel) + 0.005;
      const capGeo = new THREE.CylinderGeometry(0.056, 0.06, 0.016, 20);
      const ringGeo = new THREE.TorusGeometry(0.057, 0.006, 8, 24);
      const cap = new THREE.Mesh(capGeo, spec.bodyStyle === 'coupe' ? chromeMat : paintMat);
      cap.rotation.z = Math.PI / 2;
      cap.position.set(xFuel, yFuel, zFuel);
      const ring = new THREE.Mesh(ringGeo, blackMat);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(xFuel + 0.004, yFuel, zFuel);
      this.body.add(cap, ring);
      this.geometries.push(capGeo, ringGeo);
    }

    // -------------------------------------------------------------- interior
    const belt = kAt(0.2).yt;
    const floorY = kAt(0.2).yb + 0.06;
    const cushionY = belt - 0.19;
    const cushionTop = cushionY + 0.065;
    const seatBackH = 0.34;
    const seatBackY = cushionTop - 0.035 + seatBackH / 2;
    const headrestY = cushionTop + seatBackH + 0.045;
    const cabMidBase = baseAtZ((cabin.zWsBase + cabin.zRwBase) / 2);
    const cabLen = cabin.zRwBase - cabin.zWsBase;
    const driverX = -0.36;
    const dashZ = cabin.zWsBase + 0.26;
    {
      // floor + door cards + rear bulk
      rb(interior, cabMidBase.x * 1.7, 0.035, cabLen * 0.95, 0, floorY, (cabin.zWsBase + cabin.zRwBase) / 2, 0.015, 0, 0, 0, 1);
      // Door cards sit on the glass base line: the shell narrows toward the roof, so a card at the
      // full half-width would pierce the paint shoulder; from the floor to the glass they close the
      // whole side of the cabin so no sight line can pass through the doors.
      const doorOuter = cabMidBase.x;
      const doorTop = belt - 0.015;
      const doorBot = floorY - 0.04;
      for (const sx of [-1, 1]) {
        rb(interior, 0.05, doorTop - doorBot, cabLen * 0.955, sx * (doorOuter - 0.025), (doorTop + doorBot) / 2, (cabin.zWsBase + cabin.zRwBase) / 2, 0.014, 0, 0, 0, 2);
        bx(alu, 0.02, 0.022, cabLen * 0.52, sx * (doorOuter - 0.045), belt - 0.02, (cabin.zWsBase + cabin.zRwBase) / 2 + 0.1);
      }
      // dashboard: a solid knee panel runs from the floor up into the top roll so no sight line can
      // pass through the car to the road; the top roll sits below the driver's sightline so the
      // steering wheel and the cluster stay clear of it.
      rb(interior, cabMidBase.x * 1.86, 0.2, 0.46, 0, belt - 0.085, dashZ, 0.055, 0, 0, 0, 3);
      rb(interior, halfW * 1.9, 0.6, 0.36, 0, floorY + 0.32, dashZ - 0.02, 0.04, 0, 0, 0, 2);
      bx(alu, cabMidBase.x * 1.5, 0.014, 0.02, 0, belt - 0.045, dashZ + 0.203);
      // instrument binnacle: eyebrow hood, side cheeks and a dark recessed back plate
      rb(interior, 0.46, 0.045, 0.26, driverX, belt + 0.17, dashZ + 0.055, 0.02, 0.05, 0, 0, 2);
      for (const sx of [-1, 1]) rb(interior, 0.032, 0.17, 0.23, driverX + sx * 0.228, belt + 0.08, dashZ + 0.06, 0.012, 0, 0, 0, 1);
      rb(black, 0.45, 0.25, 0.03, driverX, belt + 0.05, dashZ - 0.045, 0.012, -0.12, 0, 0, 1);
      // steering column shroud
      rb(black, 0.085, 0.085, 0.32, driverX, belt - 0.075, dashZ + 0.26, 0.035, 0, 0, 0, 2);
      // center console + shifter + handbrake
      rb(interior, 0.24, 0.34, cabLen * 0.52, 0, floorY + 0.19, dashZ + 0.5, 0.05, 0, 0, 0, 2);
      cyl(alu, 0.017, 0.022, 0.11, 10, 0, floorY + 0.41, dashZ + 0.34, 0, 0, 0);
      const knob = new THREE.SphereGeometry(0.036, 14, 10);
      alu.push(prep(place(knob, 0, floorY + 0.48, dashZ + 0.34)));
      beam(interior, 0.06, floorY + 0.33, dashZ + 0.58, 0.06, floorY + 0.37, dashZ + 0.86, 0.035, 0.035);
      // dash vents
      for (const vx of [-0.7, 0.7, -0.1, 0.16]) rb(black, 0.17, 0.05, 0.03, vx, belt - 0.085, dashZ + 0.203, 0.012, 0, 0, 0, 1);
      // glovebox seam, centre stack fascia and climate knobs
      bx(black, 0.5, 0.012, 0.02, 0.24, belt - 0.125, dashZ + 0.207);
      rb(gloss, 0.22, 0.07, 0.02, 0, belt - 0.085, dashZ + 0.206, 0.012, 0, 0, 0, 1);
      for (const kx of [-0.06, 0.0, 0.06]) cyl(alu, 0.014, 0.014, 0.016, 12, kx, belt - 0.085, dashZ + 0.217, Math.PI / 2, 0, 0);
      // warm night backlight strips under the climate knobs and above the centre stack
      rb(backlight, 0.2, 0.006, 0.008, 0, belt - 0.108, dashZ + 0.211, 0.002, 0, 0, 0, 1);
      rb(backlight, 0.008, 0.05, 0.008, -0.128, belt - 0.085, dashZ + 0.21, 0.002, 0, 0, 0, 1);
      rb(backlight, 0.008, 0.05, 0.008, 0.128, belt - 0.085, dashZ + 0.21, 0.002, 0, 0, 0, 1);
      // pedals in the footwell
      for (const [px2, py2] of [[-0.48, floorY + 0.16], [-0.33, floorY + 0.13], [-0.2, floorY + 0.12]] as [number, number][]) {
        rb(alu, 0.055, 0.085, 0.014, px2, py2, dashZ - 0.16, 0.01, -0.35, 0, 0, 1);
      }
      // door armrests, pulls and speaker rings
      for (const sx of [-1, 1]) {
        rb(interior, 0.055, 0.055, cabLen * 0.56, sx * (cabMidBase.x * 0.86), cushionY + 0.035, dashZ + cabLen * 0.42, 0.022, 0, 0, 0, 2);
        rb(alu, 0.022, 0.03, 0.11, sx * (cabMidBase.x * 0.885), cushionY + 0.09, dashZ + cabLen * 0.66, 0.012, 0, 0, 0, 1);
        // window-switch backlight on the armrest
        rb(backlight, 0.014, 0.006, 0.068, sx * (cabMidBase.x * 0.885), cushionY + 0.064, dashZ + cabLen * 0.58, 0.002, 0, 0, 0, 1);
        const spk = new THREE.CylinderGeometry(0.07, 0.07, 0.015, 16);
        place(spk, sx * (cabMidBase.x * 0.905), floorY + 0.14, dashZ + 0.16, 0, 0, Math.PI / 2);
        black.push(prep(spk));
      }
      // interior A-pillars, roof header and sun visors: the cabin reads as a closed shell
      const aTop = cabinAt(cabin.zRoofFront + 0.06);
      const aBaseI = baseAtZ(cabin.zWsBase + 0.06);
      for (const sx of [-1, 1]) {
        beam(interior, sx * (aBaseI.x * 0.9), aBaseI.y + 0.03, cabin.zWsBase + 0.08, sx * (roofHalf * 0.92), aTop.ty - 0.09, cabin.zRoofFront + 0.07, 0.078, 0.05);
        rb(interior, 0.3, 0.022, 0.13, sx * roofHalf * 0.45, aTop.ty - 0.118, cabin.zRoofFront + 0.14, 0.01, -0.12, 0, 0, 1);
      }
      beam(interior, -(roofHalf * 0.93), aTop.ty - 0.12, cabin.zRoofFront + 0.06, roofHalf * 0.93, aTop.ty - 0.12, cabin.zRoofFront + 0.06, 0.12, 0.07);
      // seats
      const seatX = 0.37;
      for (const sx of [-1, 1]) {
        const px = sx * seatX;
        rb(interior, 0.46, 0.13, 0.5, px, cushionY, cabin.seatZ, 0.05, 0, 0, 0, 2);
        rb(seats, 0.46, seatBackH, 0.15, px, seatBackY, cabin.seatZ + 0.27, 0.055, 0.17, 0, 0, 2);
        rb(seats, 0.25, 0.16, 0.13, px, headrestY, cabin.seatZ + 0.35, 0.045, 0.17, 0, 0, 2);
        rb(seatAccent, 0.1, 0.26, 0.022, px, seatBackY, cabin.seatZ + 0.345, 0.01, 0.17, 0, 0, 1);
        rb(seatAccent, 0.1, 0.02, 0.44, px, cushionTop + 0.004, cabin.seatZ, 0.008, 0, 0, 0, 1);
        // side bolsters
        rb(seats, 0.07, 0.3, 0.16, px + sx * 0.215, seatBackY, cabin.seatZ + 0.265, 0.03, 0.17, 0, 0, 1);
      }
      // rear bench
      const rz = cabin.zRwBase - 0.42;
      rb(interior, 1.08, 0.13, 0.48, 0, cushionY - 0.01, rz, 0.05, 0, 0, 0, 2);
      rb(seats, 1.06, 0.32, 0.14, 0, cushionTop - 0.04 + 0.16, rz + 0.23, 0.05, 0.2, 0, 0, 2);
      for (const sx of [-0.34, 0.34]) rb(seatAccent, 0.1, 0.22, 0.02, sx, cushionTop - 0.04 + 0.16, rz + 0.302, 0.01, 0.2, 0, 0, 1);
      // parcel shelf behind the rear bench (fills the dark space under the rear glass)
      {
        const shelfD = Math.max(0.1, cabin.zRwBase - rz - 0.42);
        rb(interior, 1.04, 0.03, shelfD, 0, cushionTop + 0.05, rz + 0.31 + shelfD / 2, 0.012, 0, 0, 0, 1);
      }
      // rear-view mirror housing + live mirror glass (layer 1: skipped by the mirror cameras)
      rb(black, 0.23, 0.062, 0.035, 0.02, cabin.roofH - 0.155, cabin.zRoofFront - 0.055, 0.016, 0, 0, 0, 2);
      rb(black, 0.02, 0.05, 0.02, 0.02, cabin.roofH - 0.12, cabin.zRoofFront - 0.06, 0.008, 0, 0, 0, 1);
      const rmg = new THREE.PlaneGeometry(0.19, 0.047);
      const rmm = new THREE.Mesh(rmg, this.mirrorMats.center);
      rmm.position.set(0.02, cabin.roofH - 0.155, cabin.zRoofFront - 0.036);
      rmm.rotation.y = 0.1;
      rmm.layers.set(1);
      this.body.add(rmm);
      this.mirrorMeshes.center = rmm;
      this.geometries.push(rmg);
      // roll cage for the rally car
      if (spec.id === 'vargen-r7') {
        const hz = cabin.seatZ + 0.5;
        const cx = cabMidBase.x * 0.72;
        for (const sx of [-1, 1]) {
          beam(trim, sx * cx, floorY + 0.1, hz, sx * cx * 0.9, cabin.roofH - 0.1, hz - 0.14, 0.05, 0.05);
          beam(trim, sx * cx * 0.9, cabin.roofH - 0.11, hz - 0.14, sx * cx * 0.8, floorY + 0.3, cabin.zRwBase - 0.14, 0.045, 0.045);
        }
        beam(trim, -cx * 0.9, cabin.roofH - 0.12, hz - 0.14, cx * 0.9, cabin.roofH - 0.12, hz - 0.14, 0.048, 0.048);
        beam(trim, -cx, floorY + 0.12, hz, cx, floorY + 0.12, hz, 0.045, 0.045);
        beam(trim, cx * 0.88, cabin.roofH - 0.13, hz - 0.12, -cx * 0.92, floorY + 0.2, hz - 0.03, 0.042, 0.042);
      }
    }

    // -------------------------------------------------------------- steering wheel (separate moving group)
    {
      const pivot = new THREE.Group();
      pivot.position.set(driverX, belt - 0.07, dashZ + 0.42);
      pivot.rotation.x = -0.42;
      const spin = new THREE.Group();
      pivot.add(spin);
      const swMat = new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.62, metalness: 0.05 });
      this.materials.push(swMat);
      const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.021, 14, 40), swMat);
      swRim.castShadow = false;
      spin.add(swRim);
      const spokeGeo = new THREE.BoxGeometry(0.13, 0.026, 0.022);
      for (const sx of [-1, 1]) {
        const sp = new THREE.Mesh(spokeGeo, aluMat);
        sp.position.set(sx * 0.078, -0.014, -0.004);
        sp.rotation.z = sx * 0.08;
        spin.add(sp);
      }
      const spB = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.125, 0.022), aluMat);
      spB.position.set(0, -0.08, -0.004);
      spin.add(spB);
      // illuminated spoke buttons (warm amber at night, like the instrument backlight)
      const btnGeo = new RoundedBoxGeometry(0.036, 0.013, 0.01, 1, 0.004);
      this.geometries.push(btnGeo);
      for (const sx of [-1, 1]) {
        for (const by of [-0.01, 0.014]) {
          const btn = new THREE.Mesh(btnGeo, backlightMat);
          btn.position.set(sx * 0.086, by, 0.012);
          spin.add(btn);
        }
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.06, 0.05, 20), swMat);
      hub.rotation.x = Math.PI / 2;
      spin.add(hub);
      const pad = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.06, 0.03, 2, 0.02), swMat);
      pad.position.set(0, 0, 0.026);
      spin.add(pad);
      const marker = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.036, 0.03), seatAccentMat);
      marker.position.set(0, 0.152, 0.02);
      spin.add(marker);
      this.body.add(pivot);
      this.steeringSpin = spin;
      this.steeringPivot = pivot;
    }

    // -------------------------------------------------------------- dashboard instrument cluster (two analogue dials + warning lamps)
    {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 188;
      const ctx = c.getContext('2d')!;
      this.dashCtx = ctx;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      this.dashTex = tex;
      this.disposables.push(tex);
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
      this.materials.push(mat);
      const sg = new THREE.PlaneGeometry(0.33, 0.121);
      const screen = new THREE.Mesh(sg, mat);
      screen.position.set(driverX, belt + 0.075, dashZ + 0.068);
      screen.rotation.x = -0.14;
      this.body.add(screen);
      this.geometries.push(sg);
      this.drawDash(0, 950, 0, 'N', 0, 7000);
    }

    // -------------------------------------------------------------- centre infotainment display (NIVORUN 5.0)
    {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 128;
      const ctx = c.getContext('2d')!;
      const grad = ctx.createLinearGradient(0, 0, 256, 128);
      grad.addColorStop(0, '#06111d'); grad.addColorStop(1, '#0d1e30');
      ctx.fillStyle = grad; ctx.fillRect(0, 0, 256, 128);
      ctx.fillStyle = '#e9f1f8'; ctx.font = '700 18px Arial'; ctx.textBaseline = 'alphabetic';
      ctx.fillText('NIVORUN', 14, 27);
      ctx.fillStyle = '#ff9448'; ctx.font = '600 9px Arial';
      ctx.fillText('RALLY OS 5.0', 132, 26);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(14, 36, 228, 1);
      // Route preview: stylised stage map with the next split highlighted.
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = '#33485c'; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(24, 108); ctx.bezierCurveTo(46, 62, 72, 92, 94, 70); ctx.bezierCurveTo(112, 52, 126, 82, 148, 60); ctx.stroke();
      ctx.strokeStyle = '#ffad62'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(24, 108); ctx.bezierCurveTo(44, 66, 68, 92, 86, 73); ctx.stroke();
      ctx.fillStyle = '#ff7a2a'; ctx.beginPath(); ctx.arc(86, 73, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d7e3ee'; ctx.beginPath(); ctx.arc(152, 57, 4, 0, Math.PI * 2); ctx.fill();
      // Right column: stage info and boost gauge.
      ctx.fillStyle = '#7d93a8'; ctx.font = '600 9px Arial'; ctx.fillText('STAGE', 172, 56);
      ctx.fillStyle = '#e9f1f8'; ctx.font = '700 20px Arial'; ctx.fillText('SS1', 172, 78);
      ctx.fillStyle = '#7d93a8'; ctx.font = '600 9px Arial'; ctx.fillText('BOOST', 172, 96);
      ctx.fillStyle = '#182a3b'; ctx.fillRect(172, 102, 68, 8);
      ctx.fillStyle = '#ff9448'; ctx.fillRect(172, 102, 50, 8);
      ctx.fillStyle = '#9fb4c8'; ctx.fillRect(224, 102, 3, 8); ctx.fillRect(230, 102, 3, 8);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      this.disposables.push(tex);
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
      this.materials.push(mat);
      const geo = new THREE.PlaneGeometry(0.19, 0.095);
      const display = new THREE.Mesh(geo, mat);
      display.position.set(0.02, belt + 0.04, dashZ + 0.203);
      display.rotation.x = -0.16;
      this.body.add(display);
      this.geometries.push(geo);
      const bezel = new RoundedBoxGeometry(0.215, 0.12, 0.022, 1, 0.008);
      place(bezel, 0.02, belt + 0.037, dashZ + 0.19, -0.16, 0, 0);
      black.push(prep(bezel));
    }

    // -------------------------------------------------------------- wipers (parked along the cowl, sweeping up the windscreen)
    {
      const phi = Math.atan2(cabinAt(cabin.zRoofFront + 0.05).ty - baseAtZ(cabin.zWsBase).y, cabin.zRoofFront - cabin.zWsBase);
      const wiperMat = blackMat;
      const armGeo = new THREE.BoxGeometry(0.018, 0.014, 0.5);
      const bladeGeo = new THREE.BoxGeometry(0.026, 0.02, 0.4);
      const hookGeo = new THREE.BoxGeometry(0.032, 0.022, 0.05);
      this.geometries.push(armGeo, bladeGeo, hookGeo);
      for (const [wx, wz] of [[-0.32, cabin.zWsBase + 0.07], [0.14, cabin.zWsBase + 0.065]] as [number, number][]) {
        // The pivot group tilts with the glass; the inner spin group rotates about the glass normal.
        const sweep = new THREE.Group();
        sweep.position.set(wx, baseAtZ(wz).y + 0.03, wz);
        sweep.rotation.x = -phi;
        const spin = new THREE.Group();
        spin.rotation.y = 1.28; // parked: arm lies along the cowl toward the driver side
        spin.userData.baseRot = 1.28;
        const arm = new THREE.Mesh(armGeo, wiperMat);
        arm.position.set(0, 0, 0.25);
        spin.add(arm);
        const hook = new THREE.Mesh(hookGeo, wiperMat);
        hook.position.set(0, 0.006, 0.4);
        spin.add(hook);
        const blade = new THREE.Mesh(bladeGeo, wiperMat);
        blade.position.set(0.07, 0.012, 0.44);
        spin.add(blade);
        sweep.add(spin);
        this.body.add(sweep);
        this.wiperSweeps.push(spin);
      }
    }

    // -------------------------------------------------------------- rally dirt, snow and damage decals
    {
      const dirt = createCarDirt(spec);
      this.dirtMat = dirt.material as THREE.MeshStandardMaterial;
      // 5.1 condition system: start clean-ish and accumulate dirt / snow / mud while driving.
      this.dirtMat.opacity = this.dirtLevel;
      this.body.add(dirt);
      this.geometries.push(dirt.geometry);
      this.materials.push(dirt.material as THREE.Material);
      // Scratch overlay follows the door surfaces between the wheel arches.
      const sg = buildScratchGeometry(spec);
      const sm = new THREE.MeshStandardMaterial({
        map: getScratchDecalTexture(), transparent: true, opacity: 0, depthWrite: false, roughness: 0.55, metalness: 0.25,
        envMapIntensity: 0.8, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      const scratch = new THREE.Mesh(sg, sm);
      scratch.name = `scratches-${spec.id}`;
      scratch.renderOrder = 2;
      this.body.add(scratch);
      this.scratchMat = sm;
      this.geometries.push(sg);
      this.materials.push(sm);
    }

    // -------------------------------------------------------------- merge buckets into meshes
    finish(paint, paintMat, this.body, true, true, 'paint');
    finish(black, blackMat, this.body, true, true, 'black');
    finish(gloss, glossMat, this.body, true, true, 'gloss');
    finish(trim, trimMat, this.body, true, true, 'trim');
    finish(chrome, chromeMat, this.body, true, true, 'chrome');
    const glassMesh = finish(glass, glassMat, this.body, false, false, 'glass');
    if (glassMesh) glassMesh.renderOrder = 3;
    finish(housing, housingMat, this.body, true, true, 'housings');
    finish(head, this.headMat, this.body, false, false, 'headlights');
    finish(tail, this.tailMat, this.body, false, false, 'taillights');
    finish(reverse, this.reverseMat, this.body, false, false, 'reverselights');
    finish(amber, amberMat, this.body, false, false, 'markers');
    finish(mirrorB, mirrorMat, this.body, false, false, 'mirrors');
    finish(interior, interiorMat, this.body, false, true, 'interior');
    finish(seats, seatMat, this.body, false, true, 'seats');
    finish(seatAccent, seatAccentMat, this.body, false, true, 'seatAccent');
    finish(alu, aluMat, this.body, false, true, 'aluTrim');
    finish(exhaust, exhaustMat, this.body, false, true, 'exhaust');
    finish(wellB, mats.well, this.body, false, true, 'wheelWells');
    finish(backlight, backlightMat, this.body, false, false, 'backlights');
    finish(drl, drlMat, this.body, false, false, 'drl');
    finish(accent, accentPaintMat, this.body, true, true, 'accentPaint');

    // -------------------------------------------------------------- wheels
    const axlesZ = [-spec.wheelbase / 2, spec.wheelbase / 2];
    for (let i = 0; i < 4; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const wb = buildWheel(spec, config.wheelStyle, wheelColor.hex, wheelColor.metalness, wheelColor.roughness, side, style.accentHex);
      wb.pivot.position.set(side * this.visualWheelX, -PHYSICS.comHeight + spec.wheelRadius, axlesZ[Math.floor(i / 2)]);
      const matNames: THREE.BufferGeometry[] = [];
      void matNames;
      this.root.add(wb.pivot);
      this.wheels.push({ pivot: wb.pivot, spin: wb.spin, side });
      this.discMats.push(wb.discMat);
    }

    // -------------------------------------------------------------- 5.1 underglow kit
    const glowHex = UNDERGLOW_HEX[cust.underglow] ?? 0;
    if (glowHex && cust.underglow !== 'off') {
      const glowGeo = new THREE.PlaneGeometry(spec.model.width * 1.55, spec.model.length * 1.06);
      glowGeo.rotateX(-Math.PI / 2);
      const glowMat = new THREE.MeshBasicMaterial({
        color: glowHex, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const glow = new THREE.Mesh(glowGeo, glowMat);
      glow.position.set(0, -PHYSICS.comHeight + 0.045, this.bodyOffsetZ);
      glow.renderOrder = 2;
      this.root.add(glow);
      this.underglowMesh = glow;
      this.geometries.push(glowGeo);
      this.materials.push(glowMat);
      for (const z of [-spec.wheelbase * 0.3, spec.wheelbase * 0.3]) {
        const l = new THREE.PointLight(glowHex, 2.6, 6.5, 2);
        l.position.set(0, -PHYSICS.comHeight + 0.2, z);
        l.castShadow = false;
        this.root.add(l);
        this.underglowLights.push(l);
      }
    }

    // -------------------------------------------------------------- nitro exhaust FX
    this.nitroFx = new NitroFX(spec);
    this.body.add(this.nitroFx.group);

    // -------------------------------------------------------------- headlights + additive light cones
    if (opts.spotlights || opts.beamsOnly) {
      if (opts.spotlights) {
        for (const sx of [-1, 1]) {
          const spot = new THREE.SpotLight(0xfff0d2, 150, 85, 0.5, 0.58, 1.5);
          spot.position.set(sx * 0.55, 0.78, frontTip - 0.06);
          spot.target.position.set(sx * 0.62, -0.38, frontTip - 28);
          spot.castShadow = false;
          this.body.add(spot);
          this.body.add(spot.target);
          this.spots.push(spot);
        }
      }
      // Soft additive cones: light scattered by falling snow and fog. Hidden in clear air.
      // The fragment shader fades the cone towards its silhouette (view-angle facing term) so the
      // volumetric shaft has no hard geometric edge where it meets the snow or the fog.
      const beamGeo = new THREE.CylinderGeometry(0.075, 3.4, 26, 24, 8, true);
      beamGeo.rotateX(Math.PI / 2);
      beamGeo.translate(0, 0, -13);
      this.geometries.push(beamGeo);
      for (const sx of [-1, 1]) {
        const bm = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
          uniforms: { uColor: { value: new THREE.Color(0xffe8c4) }, uPower: { value: 0.0 }, uTime: { value: 0 } },
          vertexShader: `varying float vT; varying vec3 vLocal; varying vec3 vNormalV; varying vec3 vViewV;\nvoid main(){ vLocal = position; vT = clamp(-position.z / 26.0, 0.0, 1.0); vec4 mv = modelViewMatrix * vec4(position, 1.0); vNormalV = normalize(normalMatrix * normal); vViewV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
          fragmentShader: `precision highp float; uniform vec3 uColor; uniform float uPower; uniform float uTime; varying float vT; varying vec3 vLocal; varying vec3 vNormalV; varying vec3 vViewV;\nfloat hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\nfloat vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }\nvoid main(){ float facing = abs(dot(normalize(vNormalV), normalize(vViewV))); float edge = smoothstep(0.0, 0.62, facing); float lengthFade = smoothstep(0.0, 0.07, vT) * pow(1.0 - vT, 2.6); float ang = atan(vLocal.x, -vLocal.z); float rays = 0.62 + 0.38 * vnoise(vec2(ang * 2.6, vT * 9.0 - uTime * 0.8)); float flakes = 0.82 + 0.18 * vnoise(vec2(ang * 22.0, vT * 60.0 - uTime * 5.0)); gl_FragColor = vec4(uColor, edge * edge * lengthFade * rays * flakes * uPower); }`,
        });
        const beam = new THREE.Mesh(beamGeo, bm);
        beam.position.set(sx * 0.5, 0.74, frontTip - 0.06);
        beam.rotation.x = -0.055;
        beam.renderOrder = 5;
        beam.frustumCulled = false;
        this.body.add(beam);
        this.beams.push(beam);
      }
    }
    // Dashboard may be updated at runtime via drawDash; render once so the texture has content.
    if (this.dashTex) this.dashTex.needsUpdate = true;
  }

}



installCarVisualParts();

/** Rally door number roundel (white disc, accent ring, race number, marque and event lettering). */
const makeDoorNumber = (spec: VehicleSpec, accentHex: number): THREE.CanvasTexture => {
  const n = 256;
  const c = document.createElement('canvas');
  c.width = n; c.height = n;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, n, n);
  const accent = `#${accentHex.toString(16).padStart(6, '0')}`;
  ctx.beginPath(); ctx.arc(128, 128, 118, 0, Math.PI * 2); ctx.fillStyle = '#f2f3ee'; ctx.fill();
  ctx.lineWidth = 12; ctx.strokeStyle = accent; ctx.beginPath(); ctx.arc(128, 128, 109, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 3; ctx.strokeStyle = '#101418'; ctx.beginPath(); ctx.arc(128, 128, 121, 0, Math.PI * 2); ctx.stroke();
  const number = spec.id === 'vargen-r7' ? '07' : spec.id === 'fjelldal-240' ? '240' : spec.id === 'nordlys-gt6' ? '88' : '25';
  ctx.fillStyle = '#0e1216';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `900 ${number.length > 2 ? 84 : 112}px Arial`;
  ctx.fillText(number, 128, 126);
  ctx.fillStyle = accent;
  ctx.font = '700 12px Arial';
  ctx.fillText(spec.brand.toUpperCase(), 128, 62);
  ctx.fillStyle = '#2a3038';
  ctx.font = '700 10px Arial';
  ctx.fillText('NIVORUN RALLY', 128, 196);
  ctx.font = '600 9px Arial';
  ctx.fillText('KALDVIK 2026', 128, 210);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
};
