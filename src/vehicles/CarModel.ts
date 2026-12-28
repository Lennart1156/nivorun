import * as THREE from 'three';

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { VehicleSpec, PaintFinish } from '../config/vehicles';
import type { CarConfig } from '../core/Settings';
import { PHYSICS } from '../config/physics';

import { lerp, smoothstep } from '../core/math';
import { BodyKey, styleOf, keyAt, Bucket, _m4, _e, _q, _v, prep, place, rb, bx, cyl, beam, finish, makePlate, buildWheel } from './CarBodyKit';
import { buildStyleExterior } from './CarStyleExterior';
import { installCarVisualParts } from './CarVisualParts';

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
  readonly tailMat: THREE.MeshStandardMaterial;
  readonly reverseMat: THREE.MeshStandardMaterial;
  readonly headMat: THREE.MeshStandardMaterial;
  readonly spots: THREE.SpotLight[] = [];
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
    this.visualWheelX = spec.trackWidth / 2 + 0.06;
    this.bodyOffsetZ = (spec.frontWeightBias - 0.5) * spec.wheelbase;
    this.root.name = `car-${spec.id}`;
    this.root.add(this.body);
    this.body.position.set(0, -PHYSICS.comHeight, this.bodyOffsetZ);

    // -------------------------------------------------------------- materials
    const colorEntry = spec.paints.find((p) => p.id === config.color) ?? spec.paints[0];
    const wheelColor = spec.wheelColors.find((c) => c.id === config.wheelColor) ?? spec.wheelColors[0];
    const finishDefs: Record<PaintFinish, { metalness: number; roughness: number; clearcoat: number; clearcoatRoughness: number }> = {
      metallic: { metalness: 0.78, roughness: 0.34, clearcoat: 1.0, clearcoatRoughness: 0.06 },
      gloss: { metalness: 0.28, roughness: 0.2, clearcoat: 1.0, clearcoatRoughness: 0.035 },
      matte: { metalness: 0.35, roughness: 0.62, clearcoat: 0.12, clearcoatRoughness: 0.5 },
    };
    const fp = finishDefs[config.finish] ?? finishDefs.metallic;
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: colorEntry.hex, metalness: fp.metalness, roughness: fp.roughness, clearcoat: fp.clearcoat,
      clearcoatRoughness: fp.clearcoatRoughness, envMapIntensity: 1.25,
    });
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x121519, roughness: 0.68, metalness: 0.08, envMapIntensity: 0.5 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.42, metalness: 0.65, envMapIntensity: 0.8 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd4dae0, roughness: 0.1, metalness: 1.0, envMapIntensity: 1.3 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0e1a25, roughness: 0.04, metalness: 0.25, transparent: true, opacity: 0.7, clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 2.1, side: THREE.DoubleSide, depthWrite: false });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x0c0f13, roughness: 0.32, metalness: 0.55, envMapIntensity: 0.7 });
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xdfe9ff, emissive: 0xcfe0ff, emissiveIntensity: 3.2, roughness: 0.15, metalness: 0.1, toneMapped: true });
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x3a0606, emissive: 0xff1c1c, emissiveIntensity: 5.0, roughness: 0.25 });
    this.reverseMat = new THREE.MeshStandardMaterial({ color: 0x2a2c2b, emissive: 0xfff4dc, emissiveIntensity: 0.05, roughness: 0.3 });
    const amberMat = new THREE.MeshStandardMaterial({ color: 0x3a2403, emissive: 0xff8a1a, emissiveIntensity: 3.0, roughness: 0.3 });
    const mirrorMat = new THREE.MeshStandardMaterial({ color: 0xa9c2d6, roughness: 0.04, metalness: 1.0, envMapIntensity: 1.6 });
    const interiorMat = new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.86, metalness: 0.04, envMapIntensity: 0.25, side: THREE.DoubleSide });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x212428, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.2, side: THREE.DoubleSide });
    const seatAccentMat = new THREE.MeshStandardMaterial({ color: style.accentHex, roughness: 0.85, metalness: 0.0, envMapIntensity: 0.2, side: THREE.DoubleSide });
    const aluMat = new THREE.MeshStandardMaterial({ color: 0x8d969f, roughness: 0.3, metalness: 0.9, envMapIntensity: 0.9 });
    const exhaustMat = new THREE.MeshStandardMaterial({ color: 0x555b61, roughness: 0.3, metalness: 0.92, envMapIntensity: 1.0 });
    this.materials.push(paintMat, blackMat, trimMat, chromeMat, glassMat, housingMat, this.headMat, this.tailMat, this.reverseMat, amberMat, mirrorMat, interiorMat, seatMat, seatAccentMat, aluMat, exhaustMat);

    // -------------------------------------------------------------- geometry buckets
    const paint: Bucket = [], black: Bucket = [], trim: Bucket = [], chrome: Bucket = [], glass: Bucket = [];
    const housing: Bucket = [], head: Bucket = [], tail: Bucket = [], reverse: Bucket = [], amber: Bucket = [];
    const mirrorB: Bucket = [], interior: Bucket = [], seats: Bucket = [], seatAccent: Bucket = [], alu: Bucket = [], exhaust: Bucket = [], wellB: Bucket = [];

    const kAt = (z: number): BodyKey => keyAt(keys, z);
    const roofHalf = halfW * cabin.roofHalfFactor;

    // -------------------------------------------------------------- body shell loft
    {
      const rowsN = 58;
      const z0 = keys[0].z, z1 = keys[keys.length - 1].z;
      const cols = 16;
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let r = 0; r < rowsN; r++) {
        const z = lerp(z0, z1, r / (rowsN - 1));
        const k = kAt(z);
        const hw = halfW * k.ws;
        const sideH = Math.max(0.06, k.yt - k.yb);
        const xb = hw * k.bs;
        const xt = hw * k.ti;
        const pts: [number, number][] = [
          [0, k.yb],
          [xb * 0.68, k.yb],
          [xb, k.yb + 0.055 * sideH + 0.015],
          [hw * 0.985, k.yb + 0.3 * sideH],
          [hw, k.yb + 0.58 * sideH],
          [hw * 0.975, k.yt - 0.075],
          [xt, k.yt],
          [xt * 0.55, k.yt + k.cr * 0.82],
          [0, k.yt + k.cr],
          [-xt * 0.55, k.yt + k.cr * 0.82],
          [-xt, k.yt],
          [-hw * 0.975, k.yt - 0.075],
          [-hw, k.yb + 0.58 * sideH],
          [-hw * 0.985, k.yb + 0.3 * sideH],
          [-xb, k.yb + 0.055 * sideH + 0.015],
          [-xb * 0.68, k.yb],
        ];
        for (let c = 0; c < cols; c++) {
          pos.push(pts[c][0], pts[c][1], z);
          uv.push(c / cols, r / (rowsN - 1));
        }
        if (r > 0) {
          for (let c = 0; c < cols; c++) {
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
      const ng = g.toNonIndexed();
      ng.computeVertexNormals();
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
      overlay(cabin.zRoofFront - 0.035, cabin.zRoofRear + 0.035, (tx, ty) => [
        [tx + 0.045, ty - 0.025], [tx * 0.56 + 0.028, ty + 0.03], [0, ty + 0.052], [-tx * 0.56 - 0.028, ty + 0.03], [-tx - 0.045, ty - 0.025],
      ], paint, 10);
      overlay(cabin.zRoofFront + 0.08, cabin.zRoofRear - 0.05, (tx, ty) => [
        [tx * 0.92, ty - 0.07], [0, ty - 0.025], [-tx * 0.92, ty - 0.07],
      ], interior, 8);
    }

    // -------------------------------------------------------------- pillars, window trim, door seams, mirrors
    const baseWs = baseAtZ(cabin.zWsBase + 0.05);
    const baseRw = baseAtZ(cabin.zRwBase - 0.05);
    const aBot = cabinAt(cabin.zWsBase + 0.05), aTop = cabinAt(cabin.zRoofFront + 0.03);
    const cBot = cabinAt(cabin.zRwBase - 0.05), cTop = cabinAt(cabin.zRoofRear - 0.03);
    for (const side of [-1, 1]) {
      // A pillar
      beam(paint, side * aBot.bx * 0.97, aBot.by + 0.035, cabin.zWsBase + 0.05, side * Math.abs(aTop.tx) * 0.99, aTop.ty - 0.015, cabin.zRoofFront + 0.03, cabin.aPillarWidth, 0.07);
      // C pillar
      beam(paint, side * cBot.bx * 0.97, cBot.by + 0.035, cabin.zRwBase - 0.05, side * Math.abs(cTop.tx) * 0.99, cTop.ty - 0.02, cabin.zRoofRear - 0.03, cabin.cPillarWidth, 0.085);
      // B pillars
      for (const bz of cabin.bPillars) {
        const cb = cabinAt(bz);
        beam(black, side * (cb.bx * 1.012 + 0.004), cb.by + 0.02, bz, side * (Math.abs(cb.tx) * 1.008 + 0.006), cb.ty - 0.055, bz, 0.082, 0.04);
      }
      // beltline trim
      beam(black, side * (baseWs.x + 0.006), baseWs.y + 0.035, cabin.zWsBase + 0.02, side * (baseRw.x + 0.006), baseRw.y + 0.035, cabin.zRwBase - 0.02, 0.028, 0.034);
      // roof edge drip rail
      beam(black, side * (roofHalf + 0.03), cabin.roofH + 0.0, cabin.zRoofFront + 0.05, side * (roofHalf + 0.03), cabin.roofH + 0.0, cabin.zRoofRear - 0.05, 0.028, 0.03);
      // door seams
      for (const dz of style.doorSeams) {
        const k = kAt(dz);
        const hw = halfW * k.ws;
        const yTop = k.yt - 0.04;
        const yBot = 0.37;
        bx(black, 0.012, yTop - yBot, 0.018, side * (hw + 0.003), (yTop + yBot) / 2, dz);
      }
      // handles
      for (const hz of style.handles) {
        const k = kAt(hz);
        const hw = halfW * k.ws;
        rb(paint, 0.035, 0.036, 0.155, side * (hw + 0.012), k.yt - 0.16, hz, 0.014, 0, 0, 0, 2);
      }
      // mirrors
      {
        const mz = cabin.mirrorZ;
        const k = kAt(mz);
        const bxw = halfW * k.ws * k.ti;
        const my = k.yt + 0.085;
        bx(black, 0.12, 0.03, 0.06, side * (bxw + 0.055), my - 0.03, mz, 0, 0, side * 0.2);
        const housingStyle = spec.bodyStyle === 'coupe' ? chrome : spec.id === 'nordkapp-s' ? black : paint;
        rb(housingStyle, 0.2, 0.115, 0.105, side * (bxw + 0.15), my + 0.025, mz - 0.025, 0.042, 0, 0, 0, 2);
        // mirror glass facing rear (+Z)
        const mg = new THREE.PlaneGeometry(0.155, 0.08);
        mg.rotateY(0); // faces +Z
        mirrorB.push(prep(place(mg, side * (bxw + 0.15), my + 0.025, mz + 0.031, 0, side * -0.12, 0)));
      }
      // side skirts
      rb(black, 0.065, 0.11, spec.wheelbase * 0.9, side * (halfW * 0.985), 0.255, 0.02, 0.028, 0, 0, 0, 2);
    }

    // -------------------------------------------------------------- wheel arches, wheel-well backing discs
    {
      const flareBucket = style.flares === 'paint' ? paint : black;
      const axF = -spec.wheelbase / 2, axR = spec.wheelbase / 2;
      for (const ax of [axF, axR]) {
        const k = kAt(ax);
        const hw = halfW * k.ws;
        const outerX = this.visualWheelX + spec.tireWidth / 2 + 0.018;
        const innerX = hw - 0.015;
        const rIn = spec.wheelRadius + 0.028;
        const rOut = spec.wheelRadius + 0.098;
        for (const side of [-1, 1]) {
          // arch ring extruded in X
          const shape = new THREE.Shape();
          const a0 = -0.22, a1 = Math.PI + 0.22, N = 20;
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
          // wheel-well backing disc (black, sits behind/around the wheel)
          const wd = new THREE.CircleGeometry(spec.wheelRadius + 0.064, 26);
          wd.rotateY(side > 0 ? Math.PI / 2 : -Math.PI / 2);
          wellB.push(prep(place(wd, side * (hw + 0.006), spec.wheelRadius, ax)));
          // small mud flap behind each wheel (rally style)
          if (spec.bodyStyle !== 'coupe') {
            const mf = new RoundedBoxGeometry(0.03, 0.18, 0.22, 1, 0.012);
            place(mf, side * (this.visualWheelX - 0.02), 0.22, ax + spec.wheelRadius + 0.15);
            black.push(prep(mf));
          }
        }
      }
    }

    // -------------------------------------------------------------- style-specific exterior
    const frontTip = -Lh, rearTip = Lh;
    const frontPlateText = spec.id === 'vargen-r7' ? 'NVR 07' : spec.id === 'fjelldal-240' ? 'FJ 240' : 'NK 25';
    const rearPlateText = spec.id === 'vargen-r7' ? 'NVR 07' : spec.id === 'fjelldal-240' ? 'FJ 240' : 'NK 25';
    buildStyleExterior({ spec, cabin, Lh, halfW, kAt, paint, black, trim, chrome, housing, head, tail, reverse, amber, exhaust });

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
    if (spec.id === 'vargen-r7') { addPlate(plateMatF, 0, 0.335, frontTip - 0.112, 'front'); addPlate(plateMatR, 0, 0.52, rearTip + 0.085, 'rear'); }
    else if (spec.id === 'fjelldal-240') { addPlate(plateMatF, 0, 0.48, frontTip - 0.11, 'front'); addPlate(plateMatR, 0, 0.79, rearTip + 0.06, 'rear'); }
    else { addPlate(plateMatF, 0, 0.33, frontTip - 0.1, 'front'); addPlate(plateMatR, 0, 0.62, rearTip + 0.072, 'rear'); }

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
      for (const sx of [-1, 1]) {
        rb(interior, 0.035, 0.52, cabLen * 0.82, sx * (cabMidBase.x * 0.93), floorY + 0.27, (cabin.zWsBase + cabin.zRwBase) / 2 + 0.05, 0.012, 0, 0, 0, 1);
        bx(alu, 0.02, 0.022, cabLen * 0.52, sx * (cabMidBase.x * 0.915), belt - 0.02, (cabin.zWsBase + cabin.zRwBase) / 2 + 0.1);
      }
      // dashboard (upper face sits just above the beltline, lower stack fills down to the floor)
      rb(interior, cabMidBase.x * 1.86, 0.24, 0.42, 0, belt - 0.055, dashZ, 0.07, 0, 0, 0, 3);
      rb(interior, cabMidBase.x * 1.8, 0.44, 0.3, 0, floorY + 0.24, dashZ - 0.05, 0.04, 0, 0, 0, 2);
      rb(interior, cabMidBase.x * 1.8, 0.04, 0.34, 0, belt + 0.075, dashZ - 0.025, 0.03, -0.05, 0, 0, 2);
      bx(alu, cabMidBase.x * 1.5, 0.018, 0.022, 0, belt + 0.0, dashZ + 0.205);
      // instrument binnacle
      rb(interior, 0.46, 0.1, 0.2, driverX, belt + 0.135, dashZ + 0.09, 0.035, 0, 0, 0, 2);
      // center console + shifter + handbrake
      rb(interior, 0.24, 0.34, cabLen * 0.52, 0, floorY + 0.19, dashZ + 0.5, 0.05, 0, 0, 0, 2);
      cyl(alu, 0.017, 0.022, 0.11, 10, 0, floorY + 0.41, dashZ + 0.34, 0, 0, 0);
      const knob = new THREE.SphereGeometry(0.036, 14, 10);
      alu.push(prep(place(knob, 0, floorY + 0.48, dashZ + 0.34)));
      beam(interior, 0.06, floorY + 0.33, dashZ + 0.58, 0.06, floorY + 0.37, dashZ + 0.86, 0.035, 0.035);
      // dash vents
      for (const vx of [-0.7, 0.7, -0.1, 0.16]) rb(black, 0.17, 0.05, 0.03, vx, belt + 0.015, dashZ + 0.213, 0.012, 0, 0, 0, 1);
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
      // rear-view mirror
      rb(black, 0.27, 0.075, 0.045, 0, cabin.roofH - 0.13, cabin.zRoofFront + 0.12, 0.02, 0, 0, 0, 2);
      const rmg = new THREE.PlaneGeometry(0.22, 0.055);
      mirrorB.push(prep(place(rmg, 0, cabin.roofH - 0.13, cabin.zRoofFront + 0.145)));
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
      pivot.position.set(driverX, belt + 0.025, dashZ + 0.37);
      pivot.rotation.x = -0.38;
      const spin = new THREE.Group();
      pivot.add(spin);
      const swMat = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.72, metalness: 0.04 });
      this.materials.push(swMat);
      const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.021, 10, 30), swMat);
      swRim.castShadow = false;
      spin.add(swRim);
      const spokeGeo = new THREE.BoxGeometry(0.135, 0.028, 0.03);
      for (const sx of [-1, 1]) {
        const sp = new THREE.Mesh(spokeGeo, aluMat);
        sp.position.set(sx * 0.075, -0.012, 0);
        spin.add(sp);
      }
      const spB = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.125, 0.03), aluMat);
      spB.position.set(0, -0.075, 0);
      spin.add(spB);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.045, 18), swMat);
      hub.rotation.x = Math.PI / 2;
      spin.add(hub);
      const marker = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.034, 0.028), seatAccentMat);
      marker.position.set(0, 0.16, 0.014);
      spin.add(marker);
      this.body.add(pivot);
      this.steeringSpin = spin;
      // stash pivot reference for animation
      (this as unknown as { steeringPivot?: THREE.Group }).steeringPivot = pivot;
    }

    // -------------------------------------------------------------- dashboard cluster screen
    {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 96;
      const ctx = c.getContext('2d')!;
      this.dashCtx = ctx;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      this.dashTex = tex;
      this.disposables.push(tex);
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
      this.materials.push(mat);
      const sg = new THREE.PlaneGeometry(0.3, 0.112);
      const screen = new THREE.Mesh(sg, mat);
      screen.position.set(driverX, belt + 0.125, dashZ + 0.197);
      screen.rotation.x = -0.2;
      this.body.add(screen);
      this.geometries.push(sg);
      this.drawDash(0, 950, 0, 'N', 0, 7000);
    }

    // -------------------------------------------------------------- wipers
    {
      const phi = Math.atan2(cabinAt(cabin.zRoofFront + 0.05).ty - baseAtZ(cabin.zWsBase).y, cabin.zRoofFront - cabin.zWsBase);
      for (const [wx, wz] of [[-0.3, cabin.zWsBase + 0.05], [0.12, cabin.zWsBase + 0.045]] as [number, number][]) {
        const sweep = new THREE.Group();
        sweep.position.set(wx, baseAtZ(wz).y + 0.025, wz);
        const armMat = blackMat;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.016, 0.62), armMat);
        arm.position.set(0, 0, -0.31);
        const slope = new THREE.Group();
        slope.rotation.x = -phi;
        slope.add(arm);
        sweep.add(slope);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.42), armMat);
        blade.position.set(0.08, 0.0, -0.5);
        slope.add(blade);
        sweep.rotation.y = 0.15;
        sweep.userData.baseRot = 0.15;
        this.body.add(sweep);
        this.wiperSweeps.push(sweep);
      }
    }

    // -------------------------------------------------------------- merge buckets into meshes
    finish(paint, paintMat, this.body, true, true, 'paint');
    finish(black, blackMat, this.body, true, true, 'black');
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
    finish(wellB, new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide }), this.body, false, false, 'wheelWells');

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
    }

    // -------------------------------------------------------------- headlights
    if (opts.spotlights) {
      for (const sx of [-1, 1]) {
        const spot = new THREE.SpotLight(0xfff1dc, 165, 58, 0.52, 0.65, 1.5);
        spot.position.set(sx * 0.55, 0.82, frontTip - 0.12);
        spot.target.position.set(sx * 0.8, 0.15, frontTip - 24);
        spot.castShadow = false;
        this.body.add(spot);
        this.body.add(spot.target);
        this.spots.push(spot);
      }
    }
    // Dashboard may be updated at runtime via drawDash; render once so the texture has content.
    if (this.dashTex) this.dashTex.needsUpdate = true;
  }

}



installCarVisualParts();
