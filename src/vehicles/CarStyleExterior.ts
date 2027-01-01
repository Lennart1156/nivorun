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
  /** Cool white DRL strips and satin accent paint details (NIVORUN 5.0). */
  drl: Bucket; accent: Bucket;
}

/** Style-specific bumpers, lights, wings, vents and exhausts. */
export const buildStyleExterior = (ctx: ExteriorCtx): void => {
  const { spec, cabin, Lh, halfW, kAt, paint, black, trim, chrome, housing, head, tail, reverse, amber, exhaust, drl, accent } = ctx;
  const frontTip = -Lh, rearTip = Lh;

  if (spec.id === 'vargen-r7' || spec.id === 'nordlys-gt6') {
    // ---------------------------------------------------------------- front end
    // Sculpted bumper that follows the nose taper (no slab bolted across the front).
    const fbW = halfW * 2 * 0.86;
    rb(paint, fbW, 0.34, 0.26, 0, 0.575, frontTip + 0.14, 0.09, 0, 0, 0, 3);
    // Low splitter lip + lower intake.
    rb(black, fbW * 0.86, 0.035, 0.15, 0, 0.25, frontTip + 0.085, 0.015, 0, 0, 0, 2);
    rb(black, fbW * 0.66, 0.15, 0.07, 0, 0.39, frontTip - 0.022, 0.032, 0, 0, 0, 2);
    for (const sx of [-1, 1]) {
      // corner air curtains + fog lamps
      rb(black, 0.17, 0.14, 0.065, sx * fbW * 0.38, 0.39, frontTip - 0.018, 0.026, 0, 0, 0, 2);
      cyl(head, 0.032, 0.032, 0.026, 14, sx * fbW * 0.38, 0.395, frontTip - 0.052, Math.PI / 2, 0, 0);
      // headlight units
      const ry = -sx * 0.22;
      rb(housing, 0.35, 0.115, 0.08, sx * 0.58, 0.79, frontTip + 0.1, 0.03, 0, ry, 0, 2);
      rb(head, 0.26, 0.03, 0.02, sx * 0.57, 0.818, frontTip + 0.055, 0.008, 0, ry, 0, 1);
      rb(head, 0.17, 0.024, 0.02, sx * 0.55, 0.78, frontTip + 0.05, 0.008, 0, ry, 0, 1);
      cyl(head, 0.038, 0.038, 0.028, 14, sx * 0.64, 0.765, frontTip + 0.048, Math.PI / 2, 0, 0);
      // amber side marker
      rb(amber, 0.07, 0.02, 0.028, sx * (halfW * kAt(frontTip + 0.34).ws * 0.99), 0.7, frontTip + 0.34, 0.008, 0, ry, 0, 1);
    }
    // Upper grille with slats, vertical mesh bars and a painted centre emblem.
    rb(housing, fbW * 0.44, 0.105, 0.065, 0, 0.705, frontTip + 0.012, 0.028, 0, 0, 0, 2);
    for (let i = -1; i <= 1; i++) bx(trim, fbW * 0.4, 0.014, 0.016, 0, 0.705 + i * 0.028, frontTip - 0.024);
    for (let i = -3; i <= 3; i++) bx(black, 0.009, 0.086, 0.016, i * 0.055, 0.705, frontTip - 0.031);
    rb(accent, 0.058, 0.036, 0.018, 0, 0.706, frontTip - 0.036, 0.008, 0, 0, 0, 1);
    bx(paint, 0.028, 0.07, 0.02, 0.2, 0.705, frontTip - 0.028);
    // Lower intake slats.
    for (let i = -1; i <= 1; i++) bx(trim, fbW * 0.6, 0.011, 0.018, 0, 0.39 + i * 0.042, frontTip - 0.058);
    // Accent lip along the splitter edge.
    rb(accent, fbW * 0.52, 0.013, 0.02, 0, 0.252, frontTip + 0.002, 0.005, 0, 0, 0, 1);
    // LED daytime running light strips above each headlight cluster with a vertical outer hook.
    for (const sx of [-1, 1]) {
      const ry = -sx * 0.22;
      rb(drl, 0.29, 0.013, 0.016, sx * 0.565, 0.842, frontTip + 0.051, 0.005, 0, ry, 0, 1);
      rb(drl, 0.013, 0.052, 0.016, sx * 0.712, 0.818, frontTip + 0.058, 0.005, 0, ry, 0, 1);
    }
    // Rally lamp pod: four round lamps on a low bar just ahead of the grille.
    rb(black, 1.16, 0.048, 0.085, 0, 0.63, frontTip - 0.045, 0.016, 0, 0, 0, 2);
    for (const lx of [-0.42, -0.14, 0.14, 0.42]) {
      const lz = frontTip - 0.075;
      const h = new THREE.CylinderGeometry(0.083, 0.072, 0.115, 20);
      place(h, lx, 0.705, lz, Math.PI / 2, 0, 0);
      housing.push(prep(h));
      torus(chrome, 0.077, 0.011, lx, 0.705, lz - 0.06, 'z', 22, 7);
      const lens = new THREE.CylinderGeometry(0.068, 0.068, 0.016, 20);
      place(lens, lx, 0.705, lz - 0.058, Math.PI / 2, 0, 0);
      head.push(prep(lens));
      rb(black, 0.05, 0.07, 0.06, lx, 0.648, lz + 0.03, 0.012, 0, 0, 0, 1);
    }
    // Hood vents + roof scoop + antenna.
    for (const sx of [-1, 1]) {
      const hz = -1.5;
      const hy = kAt(hz).yt + kAt(hz).cr * 0.86 + 0.004;
      rb(black, 0.24, 0.02, 0.38, sx * 0.34, hy, hz, 0.009, 0, 0, sx * -0.05, 2);
      for (let i = -1; i <= 1; i++) bx(trim, 0.19, 0.02, 0.032, sx * 0.34, hy + 0.011, hz + i * 0.1);
    }
    rb(black, 0.3, 0.04, 0.18, 0, cabin.roofH + 0.062, cabin.zRoofFront + 0.3, 0.016, 0, 0, 0, 2);
    cyl(black, 0.007, 0.011, 0.32, 6, 0, cabin.roofH + 0.2, cabin.zRoofRear - 0.12, 0.35, 0, 0);

    // ---------------------------------------------------------------- rear end
    const rbW = halfW * 2 * kAt(rearTip - 0.18).ws * 0.96;
    rb(paint, rbW, 0.35, 0.3, 0, 0.575, rearTip - 0.14, 0.09, 0, 0, 0, 3);
    rb(black, rbW * 0.82, 0.12, 0.07, 0, 0.325, rearTip - 0.005, 0.028, 0, 0, 0, 2);
    for (const fx of [-0.36, -0.12, 0.12, 0.36]) bx(black, 0.024, 0.115, 0.13, fx, 0.315, rearTip + 0.005);
    for (const sx of [-1, 1]) {
      // rear light clusters
      rb(housing, 0.47, 0.14, 0.07, sx * 0.5, 0.795, rearTip - 0.06, 0.03, 0, sx * 0.1, 0, 2);
      rb(tail, 0.38, 0.045, 0.026, sx * 0.49, 0.832, rearTip - 0.012, 0.011, 0, sx * 0.1, 0, 1);
      rb(tail, 0.05, 0.1, 0.026, sx * 0.32, 0.79, rearTip - 0.012, 0.012, 0, sx * 0.1, 0, 1);
      rb(reverse, 0.085, 0.032, 0.024, sx * 0.64, 0.76, rearTip - 0.014, 0.009, 0, sx * 0.1, 0, 1);
      // bumper reflectors
      rb(tail, 0.04, 0.09, 0.026, sx * (rbW * 0.4), 0.5, rearTip + 0.016, 0.01, 0, 0, 0, 1);
      // exhaust tips
      cyl(exhaust, 0.05, 0.054, 0.15, 16, sx * 0.38, 0.3, rearTip + 0.0, Math.PI / 2, 0, 0, true);
      cyl(black, 0.042, 0.042, 0.14, 12, sx * 0.38, 0.3, rearTip - 0.005, Math.PI / 2, 0, 0, true);
      // rear wing struts + end plates
      rb(black, 0.04, 0.24, 0.16, sx * 0.5, 1.085, rearTip - 0.24, 0.014, 0.06, 0, 0, 2);
      rb(paint, 0.036, 0.15, 0.38, sx * 0.7, 1.235, rearTip - 0.22, 0.016, -0.1, 0, 0, 2);
    }
    // Rear wing blade, sitting just above the boot lid.
    rb(paint, 1.42, 0.04, 0.25, 0, 1.24, rearTip - 0.23, 0.02, -0.13, 0, 0, 3);
    // Full-width tail light bar linking the clusters + accent line in the bumper.
    rb(tail, 0.62, 0.016, 0.02, 0, 0.832, rearTip - 0.004, 0.006, 0, 0, 0, 1);
    rb(accent, rbW * 0.46, 0.016, 0.02, 0, 0.472, rearTip + 0.008, 0.005, 0, 0, 0, 1);
    // Rear exhaust cut-out trim panel between the twin tips.
    rb(black, 0.62, 0.085, 0.03, 0, 0.308, rearTip + 0.006, 0.02, 0, 0, 0, 1);
  } else if (spec.id === 'fjelldal-240') {
    // ---------------------------------------------------------------- front end (1980s coupe)
    rb(paint, 1.56, 0.22, 0.24, 0, 0.36, frontTip + 0.09, 0.06, 0, 0, 0, 2);
    rb(chrome, 1.62, 0.115, 0.17, 0, 0.475, frontTip + 0.025, 0.045, 0, 0, 0, 3);
    for (const sx of [-1, 1]) {
      // chrome bumper overriders
      rb(chrome, 0.075, 0.2, 0.09, sx * 0.42, 0.48, frontTip - 0.055, 0.026, 0, 0, 0, 2);
      // round headlights in chrome bezels
      const hx = sx * 0.56, hy = 0.765, hz = frontTip + 0.1;
      const hs = new THREE.CylinderGeometry(0.105, 0.095, 0.1, 22);
      place(hs, hx, hy, hz, Math.PI / 2, 0, 0);
      housing.push(prep(hs));
      torus(chrome, 0.1, 0.015, hx, hy, hz - 0.052, 'z', 24, 8);
      const lens = new THREE.CylinderGeometry(0.085, 0.085, 0.02, 22);
      place(lens, hx, hy, hz - 0.047, Math.PI / 2, 0, 0);
      head.push(prep(lens));
      rb(amber, 0.1, 0.048, 0.028, sx * 0.56, 0.62, frontTip + 0.05, 0.011, 0, 0, 0, 1);
      // chrome side trim
      bx(chrome, 0.01, 0.028, 2.4, sx * (halfW * 0.996 + 0.006), 0.6, 0.2);
    }
    // Black egg-crate grille with chrome surround.
    rb(housing, 0.68, 0.19, 0.06, 0, 0.72, frontTip + 0.085, 0.026, 0, 0, 0, 2);
    for (let i = -3; i <= 3; i++) bx(chrome, 0.016, 0.155, 0.018, i * 0.088, 0.72, frontTip + 0.045);
    bx(chrome, 0.7, 0.022, 0.026, 0, 0.82, frontTip + 0.05);
    bx(chrome, 0.7, 0.022, 0.026, 0, 0.62, frontTip + 0.05);
    // Hood centre strip and vents.
    const hy = kAt(-1.5).yt + kAt(-1.5).cr + 0.006;
    bx(chrome, 0.03, 0.014, 0.48, 0, hy, -1.5);
    for (const sx of [-1, 1]) bx(black, 0.026, 0.012, 0.28, sx * 0.34, kAt(-1.2).yt + 0.018, -1.2);

    // ---------------------------------------------------------------- rear end
    rb(housing, 1.26, 0.17, 0.055, 0, 0.79, rearTip + 0.03, 0.022, 0, 0, 0, 2);
    rb(paint, 1.56, 0.23, 0.24, 0, 0.36, rearTip - 0.08, 0.06, 0, 0, 0, 2);
    rb(chrome, 1.62, 0.115, 0.17, 0, 0.48, rearTip + 0.005, 0.045, 0, 0, 0, 3);
    for (const sx of [-1, 1]) {
      // twin round tail lamps per side
      for (const lx of [0.43, 0.62]) {
        const hs2 = new THREE.CylinderGeometry(0.082, 0.076, 0.06, 20);
        place(hs2, sx * lx, 0.785, rearTip + 0.05, Math.PI / 2, 0, 0);
        housing.push(prep(hs2));
        torus(chrome, 0.078, 0.012, sx * lx, 0.785, rearTip + 0.084, 'z', 22, 7);
        const tl = new THREE.CylinderGeometry(0.065, 0.065, 0.018, 20);
        place(tl, sx * lx, 0.785, rearTip + 0.08, Math.PI / 2, 0, 0);
        tail.push(prep(tl));
      }
      rb(reverse, 0.075, 0.036, 0.026, sx * 0.52, 0.63, rearTip + 0.085, 0.009, 0, 0, 0, 1);
      rb(chrome, 0.075, 0.2, 0.09, sx * 0.42, 0.49, rearTip + 0.095, 0.026, 0, 0, 0, 2);
    }
    // Ducktail spoiler lip + chrome boot and bumper trim strips.
    rb(paint, 1.22, 0.055, 0.24, 0, 0.975, rearTip - 0.22, 0.026, 0.34, 0, 0, 2);
    rb(chrome, 1.0, 0.016, 0.03, 0, 0.635, rearTip + 0.01, 0.004, 0, 0, 0, 1);
    bx(chrome, 1.3, 0.014, 0.02, 0, 0.483, rearTip + 0.094);
    // Single exhaust.
    cyl(exhaust, 0.045, 0.05, 0.16, 16, -0.44, 0.285, rearTip + 0.08, Math.PI / 2, 0, 0, true);
    cyl(black, 0.038, 0.038, 0.15, 12, -0.44, 0.285, rearTip + 0.075, Math.PI / 2, 0, 0, true);
  } else {
    // ---------------------------------------------------------------- Nordkapp S — modern hot hatch
    const fbW = halfW * 2 * 0.86;
    rb(paint, fbW, 0.33, 0.26, 0, 0.575, frontTip + 0.14, 0.085, 0, 0, 0, 3);
    rb(black, fbW * 0.86, 0.035, 0.15, 0, 0.25, frontTip + 0.085, 0.015, 0, 0, 0, 2);
    rb(black, fbW * 0.64, 0.15, 0.065, 0, 0.39, frontTip - 0.02, 0.03, 0, 0, 0, 2);
    for (const sx of [-1, 1]) {
      rb(black, 0.16, 0.13, 0.06, sx * fbW * 0.38, 0.395, frontTip - 0.016, 0.024, 0, 0, 0, 2);
      cyl(head, 0.031, 0.031, 0.026, 14, sx * fbW * 0.38, 0.398, frontTip - 0.05, Math.PI / 2, 0, 0);
      const ry = -sx * 0.2;
      rb(housing, 0.4, 0.09, 0.075, sx * 0.55, 0.785, frontTip + 0.105, 0.026, 0, ry, 0, 2);
      rb(head, 0.32, 0.025, 0.02, sx * 0.54, 0.805, frontTip + 0.062, 0.008, 0, ry, 0, 1);
      rb(head, 0.16, 0.023, 0.02, sx * 0.48, 0.77, frontTip + 0.058, 0.008, 0, ry, 0, 1);
      cyl(head, 0.034, 0.034, 0.028, 14, sx * 0.6, 0.762, frontTip + 0.055, Math.PI / 2, 0, 0);
      // roof spoiler end plates
      rb(paint, 0.04, 0.11, 0.24, sx * 0.58, cabin.roofH + 0.02, cabin.zRoofRear - 0.02, 0.018, 0.15, 0, 0, 2);
      // exhaust tips
      cyl(exhaust, 0.044, 0.048, 0.14, 16, sx * 0.4, 0.3, rearTip + 0.0, Math.PI / 2, 0, 0, true);
      cyl(black, 0.037, 0.037, 0.13, 12, sx * 0.4, 0.3, rearTip - 0.005, Math.PI / 2, 0, 0, true);
    }
    // slim upper grille with vertical bars and painted accent
    rb(housing, fbW * 0.5, 0.08, 0.06, 0, 0.705, frontTip + 0.015, 0.026, 0, 0, 0, 2);
    for (let i = -3; i <= 3; i++) bx(black, 0.008, 0.06, 0.014, i * 0.052, 0.705, frontTip - 0.016);
    bx(paint, 0.22, 0.02, 0.018, 0, 0.675, frontTip - 0.024);
    bx(trim, fbW * 0.44, 0.012, 0.018, 0, 0.725, frontTip - 0.022);
    // Lower intake slats + accent splitter lip.
    for (let i = -1; i <= 1; i++) bx(trim, fbW * 0.58, 0.011, 0.016, 0, 0.392 + i * 0.042, frontTip - 0.052);
    rb(accent, fbW * 0.5, 0.013, 0.02, 0, 0.252, frontTip + 0.002, 0.005, 0, 0, 0, 1);
    // LED daytime running light signature: slim strip above each headlight + vertical outer hook.
    for (const sx of [-1, 1]) {
      const ry = -sx * 0.2;
      rb(drl, 0.31, 0.012, 0.016, sx * 0.54, 0.834, frontTip + 0.058, 0.005, 0, ry, 0, 1);
      rb(drl, 0.012, 0.048, 0.016, sx * 0.69, 0.81, frontTip + 0.064, 0.005, 0, ry, 0, 1);
    }
    // Shark-fin roof antenna.
    rb(black, 0.032, 0.085, 0.13, 0, cabin.roofH + 0.085, cabin.zRoofRear - 0.2, 0.012, 0.22, 0, 0, 1);
    // hood black trim
    const hy = kAt(-1.3).yt + kAt(-1.3).cr + 0.005;
    rb(black, 0.78, 0.016, 0.2, 0, hy, -1.32, 0.01, 0, 0, 0, 2);
    // roof spoiler blade
    rb(paint, 1.12, 0.045, 0.26, 0, cabin.roofH + 0.062, cabin.zRoofRear - 0.02, 0.022, 0.18, 0, 0, 3);
    bx(tail, 0.4, 0.024, 0.018, 0, cabin.roofH + 0.07, cabin.zRoofRear + 0.108);

    // ---------------------------------------------------------------- rear end
    const rbW = halfW * 2 * kAt(rearTip - 0.16).ws * 0.96;
    rb(paint, rbW, 0.33, 0.28, 0, 0.575, rearTip - 0.13, 0.085, 0, 0, 0, 3);
    rb(black, rbW * 0.82, 0.115, 0.065, 0, 0.325, rearTip - 0.006, 0.026, 0, 0, 0, 2);
    for (const fx of [-0.32, -0.1, 0.1, 0.32]) bx(black, 0.022, 0.11, 0.12, fx, 0.318, rearTip + 0.004);
    for (const sx of [-1, 1]) {
      rb(housing, 0.44, 0.13, 0.07, sx * 0.47, 0.84, rearTip - 0.055, 0.028, 0, sx * 0.08, 0, 2);
      rb(tail, 0.35, 0.04, 0.026, sx * 0.47, 0.865, rearTip - 0.01, 0.011, 0, sx * 0.08, 0, 1);
      rb(tail, 0.052, 0.095, 0.026, sx * 0.655, 0.825, rearTip - 0.01, 0.011, 0, sx * 0.08, 0, 1);
      rb(reverse, 0.085, 0.03, 0.024, sx * 0.33, 0.815, rearTip - 0.012, 0.009, 0, sx * 0.08, 0, 1);
      rb(tail, 0.04, 0.085, 0.024, sx * (rbW * 0.4), 0.5, rearTip + 0.012, 0.009, 0, 0, 0, 1);
    }
    // Light bar across the hatch + accent strip in the rear bumper.
    rb(tail, 0.6, 0.015, 0.02, 0, 0.865, rearTip - 0.004, 0.006, 0, 0, 0, 1);
    rb(accent, rbW * 0.44, 0.015, 0.02, 0, 0.472, rearTip + 0.01, 0.005, 0, 0, 0, 1);
  }
};
