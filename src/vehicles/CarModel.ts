import * as THREE from 'three';

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { VehicleSpec } from '../config/vehicles';
import type { CarConfig } from '../core/Settings';
import { PHYSICS } from '../config/physics';

import { lerp, smoothstep } from '../core/math';
import { BodyKey, styleOf, keyAt, Bucket, _m4, _e, _q, _v, prep, place, rb, bx, cyl, beam, finish, makePlate, buildWheel } from './CarBodyKit';
import { buildStyleExterior } from './CarStyleExterior';
import { installCarVisualParts } from './CarVisualParts';
import { createCarMaterials } from './CarMaterials';

export interface CarVisualOptions {
  shadows?: boolean;
  spotlights?: boolean;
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
  /** Physical glass material (windscreen, side and rear glass) exposed for QA checks. */
  readonly glassMat: THREE.MeshPhysicalMaterial;
  readonly spots: THREE.SpotLight[] = [];
  /** Additive headlight cones, visible in snow and fog. */
  readonly beams: THREE.Mesh[] = [];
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
    this.headMat = mats.head;
    this.tailMat = mats.tail;
    this.reverseMat = mats.reverse;
    this.glassMat = glassMat;
    this.materials.push(...Object.values(mats));
    this.materials.push(this.mirrorMats.left, this.mirrorMats.right, this.mirrorMats.center);

    // -------------------------------------------------------------- geometry buckets
    const paint: Bucket = [], black: Bucket = [], gloss: Bucket = [], trim: Bucket = [], chrome: Bucket = [], glass: Bucket = [];
    const housing: Bucket = [], head: Bucket = [], tail: Bucket = [], reverse: Bucket = [], amber: Bucket = [];
    const mirrorB: Bucket = [], interior: Bucket = [], seats: Bucket = [], seatAccent: Bucket = [], alu: Bucket = [], exhaust: Bucket = [], wellB: Bucket = [], backlight: Bucket = [];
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
          [c.bx, c.by], [m1x, m1y], [m2x, m2y], [c.tx, c.ty - 0.035], [c.tx * 0.52, c.ty + 0.006], [0, c.ty + 0.028],
          [-c.tx * 0.52, c.ty + 0.006], [-c.tx, c.ty - 0.035], [-m2x, m2y], [-m1x, m1y], [-c.bx, c.by],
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
        [tx + 0.022, ty - 0.02], [tx * 0.56 + 0.016, ty + 0.032], [0, ty + 0.054], [-tx * 0.56 - 0.016, ty + 0.032], [-tx - 0.022, ty - 0.02],
      ], paint, 10);
      overlay(cabin.zRoofFront + 0.08, cabin.zRoofRear - 0.05, (tx, ty) => [
        [tx * 0.92, ty - 0.07], [0, ty - 0.025], [-tx * 0.92, ty - 0.07],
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
          // small mud flap behind each wheel (rally style)
          if (spec.bodyStyle !== 'coupe') {
            const mf = new RoundedBoxGeometry(0.03, 0.17, 0.2, 1, 0.012);
            place(mf, side * (this.visualWheelX - 0.03), 0.24, ax + spec.wheelRadius + 0.2);
            black.push(prep(mf));
          }
        }
      }
    }

