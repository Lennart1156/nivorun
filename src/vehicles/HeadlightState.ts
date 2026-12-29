/**
 * Pure headlight / fog-lamp beam table (NIVORUN 3.1).
 * Kept free of THREE so the switching behaviour (low -> high -> off, fog lamp override) can be
 * unit tested without a WebGL context. CarVisual applies these values to real SpotLights, the
 * emissive lamp lenses and the soft additive fog cones every frame.
 */
export interface HeadlightBeam {
  /** Any lamp emitting light. */
  on: boolean;
  /** SpotLight intensity in candela (0 when off). */
  intensity: number;
  /** SpotLight range in metres. */
  distance: number;
  /** Outer cone half-angle in radians. */
  angle: number;
  /** 0 = hard edge, 1 = fully soft edge. */
  penumbra: number;
  colorHex: number;
  /** Aim point of the spot target relative to the lamp (x is mirrored per lamp). */
  targetY: number;
  targetZ: number;
  /** Additive fog-cone strength before atmosphere scaling. */
  conePower: number;
  coneYScale: number;
  /** Emissive intensity of the headlight lenses (HDR: only the high beam blooms). */
  lensEmissive: number;
  /** Emissive intensity of the tail lamps while not braking. */
  tailIdle: number;
  /** Emissive intensity of the tail lamps while braking. */
  tailBrake: number;
  /** Emissive intensity of the reversing lamps in reverse gear. */
  reverseOn: number;
}

export const headlightBeam = (mode: 0 | 1 | 2, fog: boolean): HeadlightBeam => {
  const on = mode > 0 || fog;
  const lensEmissive = mode === 0 ? 0.03 : mode === 2 ? 4.6 : 1.9;
  // Low beam is a short, wide pool; high beam reaches far with a tighter penumbra;
  // fog lamps widen the beam and pull the range in.
  let angle = mode === 2 ? 0.4 : 0.5;
  let distance = mode === 2 ? 140 : 85;
  let intensity = mode === 2 ? 360 : 165;
  let penumbra = mode === 2 ? 0.5 : 0.58;
  if (fog) {
    angle = Math.max(angle, 0.86);
    distance = Math.min(distance, 64);
    intensity *= 0.8;
    penumbra = 0.8;
  }
  if (mode === 0 && fog) {
    intensity = 120;
    distance = 48;
    angle = 0.9;
    penumbra = 0.85;
  }
  if (!on) intensity = 0;
  return {
    on,
    intensity,
    distance,
    angle,
    penumbra,
    colorHex: mode === 2 ? 0xfff6e6 : 0xfff0d2,
    targetY: mode === 2 ? -0.12 : fog ? -0.7 : -0.42,
    targetZ: mode === 2 ? 60 : fog ? 14 : 28,
    conePower: on ? (mode === 2 ? 0.36 : 0.23) * (fog ? 1.3 : 1) : 0,
    coneYScale: mode === 2 ? 1.06 : fog ? 1.12 : 0.92,
    lensEmissive,
    tailIdle: 0.8,
    tailBrake: 3.4,
    reverseOn: 2.8,
  };
};
