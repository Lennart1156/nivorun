import * as THREE from 'three';
import type { VehicleSpec } from '../config/vehicles';
import { bx, cyl, place, prep, rb, torus, type BodyKey, type Bucket, type CabinDef } from './CarBodyKit';

export interface ExteriorCtx {
  spec: VehicleSpec;
  cabin: CabinDef;
  Lh: number;
  halfW: number;
  kAt: (z: number) => BodyKey;
  paint: Bucket; black: Bucket; trim: Bucket; chrome: Bucket; housing: Bucket;
  head: Bucket; tail: Bucket; reverse: Bucket; amber: Bucket; exhaust: Bucket;
}

/** Style-specific bumpers, lights, wings, vents and exhausts. */
export const buildStyleExterior = (ctx: ExteriorCtx): void => {
  const { spec, cabin, Lh, halfW, kAt, paint, black, trim, chrome, housing, head, tail, reverse, amber, exhaust } = ctx;
  const frontTip = -Lh, rearTip = Lh;

    if (spec.id === 'vargen-r7') {
      // Front
      rb(paint, 1.74, 0.37, 0.36, 0, 0.6, frontTip + 0.12, 0.1, 0, 0, 0, 3);
      rb(black, 1.78, 0.075, 0.44, 0, 0.255, frontTip + 0.09, 0.03, 0, 0, 0, 2);
      rb(black, 1.1, 0.165, 0.09, 0, 0.43, frontTip - 0.06, 0.04, 0, 0, 0, 2);
      for (const sx of [-1, 1]) {
        rb(black, 0.21, 0.155, 0.08, sx * 0.67, 0.44, frontTip - 0.05, 0.035, 0, 0, 0, 2);
        rb(head, 0.025, 0.115, 0.025, sx * 0.765, 0.47, frontTip - 0.09, 0.008, 0, 0, 0, 1);
        // headlights
        const ry = -sx * 0.24;
        rb(housing, 0.37, 0.13, 0.1, sx * 0.63, 0.8, frontTip + 0.09, 0.035, 0, ry, 0, 2);
        rb(head, 0.28, 0.034, 0.022, sx * 0.62, 0.835, frontTip + 0.035, 0.008, 0, ry, 0, 1);
        rb(head, 0.20, 0.026, 0.022, sx * 0.6, 0.79, frontTip + 0.03, 0.008, 0, ry, 0, 1);
        cyl(head, 0.042, 0.042, 0.03, 14, sx * 0.69, 0.775, frontTip + 0.028, Math.PI / 2, 0, 0);
        // amber side marker
        rb(amber, 0.07, 0.022, 0.03, sx * 0.81, 0.74, frontTip + 0.13, 0.008, 0, ry, 0, 1);
        // wing struts + wing
        rb(black, 0.05, 0.27, 0.17, sx * 0.56, 1.2, rearTip - 0.22, 0.016, 0.08, 0, 0, 2);
        rb(paint, 0.04, 0.19, 0.42, sx * 0.76, 1.35, rearTip - 0.18, 0.018, -0.1, 0, 0, 2);
        // side vents on front fender
        rb(black, 0.03, 0.07, 0.26, sx * (halfW * 0.99 + 0.016), 0.7, -0.86, 0.02, 0, 0, 0, 2);
      }
      // grille
      rb(housing, 0.8, 0.17, 0.08, 0, 0.7, frontTip + 0.0, 0.035, 0, 0, 0, 2);
      for (let i = -1; i <= 1; i++) bx(trim, 0.72, 0.018, 0.02, 0, 0.7 + i * 0.045, frontTip - 0.045);
      bx(paint, 0.032, 0.075, 0.022, 0.28, 0.7, frontTip - 0.05);
      // rally lamp pod
      rb(black, 1.24, 0.055, 0.11, 0, 0.885, frontTip + 0.07, 0.02, 0, 0, 0, 2);
      for (const lx of [-0.49, -0.165, 0.165, 0.49]) {
        const lz = frontTip + 0.025;
        const h = new THREE.CylinderGeometry(0.108, 0.095, 0.14, 20);
        place(h, lx, 0.965, lz, Math.PI / 2, 0, 0);
        housing.push(prep(h));
        torus(chrome, 0.1, 0.014, lx, 0.965, lz - 0.072, 'z', 22, 7);
        const lens = new THREE.CylinderGeometry(0.088, 0.088, 0.02, 20);
        place(lens, lx, 0.965, lz - 0.068, Math.PI / 2, 0, 0);
        head.push(prep(lens));
        rb(black, 0.06, 0.09, 0.08, lx, 0.91, lz + 0.02, 0.015, 0, 0, 0, 1);
      }
      // hood vents
      for (const sx of [-1, 1]) {
        const hz = -1.47;
        const hy = kAt(hz).yt + kAt(hz).cr * 0.86 + 0.006;
        rb(black, 0.26, 0.022, 0.42, sx * 0.36, hy, hz, 0.01, 0, 0, sx * -0.05, 2);
        for (let i = -1; i <= 1; i++) bx(trim, 0.2, 0.022, 0.04, sx * 0.36, hy + 0.012, hz + i * 0.11);
      }
      // roof vent + antenna
      rb(black, 0.32, 0.045, 0.2, 0, cabin.roofH + 0.07, cabin.zRoofFront + 0.28, 0.018, 0, 0, 0, 2);
      cyl(black, 0.008, 0.012, 0.34, 6, 0, cabin.roofH + 0.22, cabin.zRoofRear - 0.1, 0.35, 0, 0);
      // rear wing blade
      rb(paint, 1.52, 0.055, 0.37, 0, 1.365, rearTip - 0.18, 0.026, -0.16, 0, 0, 3);
      // rear
      rb(paint, 1.74, 0.38, 0.34, 0, 0.59, rearTip - 0.1, 0.1, 0, 0, 0, 3);
      rb(black, 1.28, 0.145, 0.1, 0, 0.325, rearTip + 0.06, 0.035, 0, 0, 0, 2);
      for (const fx of [-0.48, -0.16, 0.16, 0.48]) bx(black, 0.028, 0.14, 0.17, fx, 0.31, rearTip + 0.075);
      for (const sx of [-1, 1]) {
        rb(black, 0.52, 0.16, 0.08, sx * 0.53, 0.8, rearTip - 0.055, 0.035, 0, sx * 0.1, 0, 2);
        rb(tail, 0.41, 0.052, 0.03, sx * 0.52, 0.84, rearTip + 0.0, 0.012, 0, sx * 0.1, 0, 1);
        rb(tail, 0.06, 0.115, 0.03, sx * 0.335, 0.795, rearTip + 0.0, 0.014, 0, sx * 0.1, 0, 1);
        rb(reverse, 0.09, 0.036, 0.028, sx * 0.68, 0.758, rearTip + 0.0, 0.01, 0, sx * 0.1, 0, 1);
        rb(tail, 0.045, 0.15, 0.03, sx * 0.8, 0.52, rearTip + 0.07, 0.012, 0, 0, 0, 1);
        // exhaust tips
        cyl(exhaust, 0.052, 0.056, 0.18, 16, sx * 0.4, 0.305, rearTip + 0.07, Math.PI / 2, 0, 0, true);
        cyl(black, 0.044, 0.044, 0.17, 12, sx * 0.4, 0.305, rearTip + 0.065, Math.PI / 2, 0, 0, true);
      }
    } else if (spec.id === 'fjelldal-240') {
      // Front chrome bumper + guards
      rb(paint, 1.64, 0.24, 0.26, 0, 0.36, frontTip + 0.06, 0.07, 0, 0, 0, 2);
      rb(chrome, 1.74, 0.135, 0.19, 0, 0.48, frontTip - 0.01, 0.055, 0, 0, 0, 3);
      for (const sx of [-1, 1]) rb(chrome, 0.085, 0.24, 0.11, sx * 0.42, 0.48, frontTip - 0.1, 0.03, 0, 0, 0, 2);
      // grille
      rb(housing, 0.74, 0.2, 0.08, 0, 0.715, frontTip + 0.07, 0.03, 0, 0, 0, 2);
      for (let i = -3; i <= 3; i++) bx(chrome, 0.02, 0.165, 0.02, i * 0.096, 0.715, frontTip + 0.02);
      bx(chrome, 0.76, 0.026, 0.03, 0, 0.825, frontTip + 0.03);
      bx(chrome, 0.76, 0.026, 0.03, 0, 0.605, frontTip + 0.03);
      for (const sx of [-1, 1]) {
        // round headlights
        const hx = sx * 0.61, hy = 0.765, hz = frontTip + 0.095;
        const hs = new THREE.CylinderGeometry(0.115, 0.105, 0.11, 22);
        place(hs, hx, hy, hz, Math.PI / 2, 0, 0);
        housing.push(prep(hs));
        torus(chrome, 0.108, 0.017, hx, hy, hz - 0.058, 'z', 24, 8);
        const lens = new THREE.CylinderGeometry(0.092, 0.092, 0.022, 22);
        place(lens, hx, hy, hz - 0.052, Math.PI / 2, 0, 0);
        head.push(prep(lens));
        rb(amber, 0.11, 0.052, 0.03, sx * 0.61, 0.615, frontTip + 0.035, 0.012, 0, 0, 0, 1);
        // chrome side trim
        bx(chrome, 0.012, 0.032, 2.5, sx * (halfW * 0.995 + 0.012), 0.6, 0.2);
        // rear lights: two round per side
        for (const lz of [0.47, 0.68]) {
          const hs2 = new THREE.CylinderGeometry(0.088, 0.082, 0.07, 20);
          place(hs2, sx * lz, 0.78, rearTip + 0.035, Math.PI / 2, 0, 0);
          housing.push(prep(hs2));
          torus(chrome, 0.084, 0.013, sx * lz, 0.78, rearTip + 0.075, 'z', 22, 7);
          const tl = new THREE.CylinderGeometry(0.07, 0.07, 0.02, 20);
          place(tl, sx * lz, 0.78, rearTip + 0.072, Math.PI / 2, 0, 0);
          tail.push(prep(tl));
        }
        rb(reverse, 0.08, 0.04, 0.03, sx * 0.57, 0.625, rearTip + 0.055, 0.01, 0, 0, 0, 1);
        // rear bumper guards
        rb(chrome, 0.085, 0.24, 0.11, sx * 0.42, 0.49, rearTip + 0.06, 0.03, 0, 0, 0, 2);
      }
      // hood chrome strip
      const hy = kAt(-1.5).yt + kAt(-1.5).cr + 0.008;
      bx(chrome, 0.035, 0.016, 0.52, 0, hy, -1.5);
      // ducktail
      rb(paint, 1.28, 0.06, 0.26, 0, 0.985, rearTip - 0.19, 0.028, 0.36, 0, 0, 2);
      // rear panel + bumper
      rb(housing, 1.34, 0.18, 0.06, 0, 0.79, rearTip + 0.025, 0.025, 0, 0, 0, 2);
      rb(paint, 1.64, 0.25, 0.26, 0, 0.36, rearTip - 0.06, 0.07, 0, 0, 0, 2);
      rb(chrome, 1.74, 0.135, 0.19, 0, 0.49, rearTip + 0.01, 0.055, 0, 0, 0, 3);
      // single exhaust
      cyl(exhaust, 0.048, 0.052, 0.18, 16, -0.44, 0.285, rearTip + 0.12, Math.PI / 2, 0, 0, true);
      cyl(black, 0.04, 0.04, 0.17, 12, -0.44, 0.285, rearTip + 0.115, Math.PI / 2, 0, 0, true);
      // hood vents (subtle)
      for (const sx of [-1, 1]) bx(black, 0.03, 0.014, 0.3, sx * 0.34, kAt(-1.2).yt + 0.022, -1.2);
    } else {
      // Nordkapp S — modern hot hatch
      rb(paint, 1.68, 0.35, 0.34, 0, 0.59, frontTip + 0.12, 0.095, 0, 0, 0, 3);
      rb(black, 1.7, 0.07, 0.4, 0, 0.265, frontTip + 0.1, 0.028, 0, 0, 0, 2);
      rb(black, 1.08, 0.17, 0.09, 0, 0.425, frontTip - 0.045, 0.04, 0, 0, 0, 2);
      for (const sx of [-1, 1]) {
        rb(black, 0.18, 0.14, 0.075, sx * 0.66, 0.43, frontTip - 0.035, 0.03, 0, 0, 0, 2);
        cyl(head, 0.036, 0.036, 0.03, 14, sx * 0.66, 0.43, frontTip - 0.08, Math.PI / 2, 0, 0);
        const ry = -sx * 0.22;
        rb(housing, 0.43, 0.1, 0.09, sx * 0.59, 0.795, frontTip + 0.105, 0.03, 0, ry, 0, 2);
        rb(head, 0.35, 0.028, 0.022, sx * 0.58, 0.812, frontTip + 0.055, 0.008, 0, ry, 0, 1);
        rb(head, 0.18, 0.026, 0.022, sx * 0.52, 0.775, frontTip + 0.05, 0.008, 0, ry, 0, 1);
        cyl(head, 0.038, 0.038, 0.03, 14, sx * 0.655, 0.775, frontTip + 0.048, Math.PI / 2, 0, 0);
        // black side blade and fog accent
        rb(black, 0.022, 0.09, 0.34, sx * (halfW * 0.992 + 0.013), 0.63, -0.86, 0.02, 0, 0, 0, 2);
        // rear
        rb(housing, 0.47, 0.145, 0.08, sx * 0.5, 0.87, rearTip - 0.04, 0.032, 0, sx * 0.08, 0, 2);
        rb(tail, 0.37, 0.046, 0.028, sx * 0.5, 0.892, rearTip + 0.012, 0.012, 0, sx * 0.08, 0, 1);
        rb(tail, 0.058, 0.11, 0.028, sx * 0.69, 0.852, rearTip + 0.012, 0.012, 0, sx * 0.08, 0, 1);
        rb(reverse, 0.09, 0.032, 0.026, sx * 0.35, 0.84, rearTip + 0.012, 0.01, 0, sx * 0.08, 0, 1);
        // roof spoiler end plates
        rb(paint, 0.045, 0.13, 0.27, sx * 0.6, cabin.roofH + 0.02, cabin.zRoofRear - 0.02, 0.02, 0.15, 0, 0, 2);
        // exhaust tips
        cyl(exhaust, 0.046, 0.05, 0.15, 16, sx * 0.44, 0.3, rearTip + 0.06, Math.PI / 2, 0, 0, true);
        cyl(black, 0.039, 0.039, 0.14, 12, sx * 0.44, 0.3, rearTip + 0.055, Math.PI / 2, 0, 0, true);
      }
      // slim upper grille + orange accent
      rb(housing, 0.86, 0.095, 0.075, 0, 0.735, frontTip + 0.02, 0.03, 0, 0, 0, 2);
      bx(paint, 0.24, 0.022, 0.02, 0, 0.7, frontTip - 0.023);
      bx(trim, 0.8, 0.014, 0.02, 0, 0.755, frontTip - 0.02);
      // hood black trim
      const hy = kAt(-1.3).yt + kAt(-1.3).cr + 0.008;
      rb(black, 0.84, 0.018, 0.22, 0, hy, -1.32, 0.012, 0, 0, 0, 2);
      // roof spoiler blade
      rb(paint, 1.18, 0.05, 0.28, 0, cabin.roofH + 0.065, cabin.zRoofRear - 0.02, 0.025, 0.18, 0, 0, 3);
      bx(tail, 0.42, 0.026, 0.02, 0, cabin.roofH + 0.075, cabin.zRoofRear + 0.115);
      // rear bumper + diffuser
      rb(paint, 1.68, 0.36, 0.32, 0, 0.59, rearTip - 0.1, 0.095, 0, 0, 0, 3);
      rb(black, 1.18, 0.135, 0.095, 0, 0.325, rearTip + 0.055, 0.032, 0, 0, 0, 2);
      for (const fx of [-0.42, -0.14, 0.14, 0.42]) bx(black, 0.026, 0.13, 0.16, fx, 0.31, rearTip + 0.07);
    }
};
