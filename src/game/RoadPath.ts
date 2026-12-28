import type { SurfaceId } from '../config/physics';
import { clamp, Rng, smoothstep } from '../core/math';

export interface RoadSegment {
  length: number;
  /** Signed curvature in 1/m. Positive = left turn, negative = right turn. */
  curvature: number;
  /** Slope dy/ds; positive = climbing. */
  grade: number;
  surface: SurfaceId;
  /** Over how many metres the curvature/grade blend from the previous segment. */
  blend?: number;
}

export interface RoadSample {
  x: number;
  y: number;
  z: number;
  heading: number;
  curvature: number;
  grade: number;
  surface: SurfaceId;
  s: number;
}

export interface RoadFrame {
  x: number;
  y: number;
  z: number;
  heading: number;
  curvature: number;
  grade: number;
  surface: SurfaceId;
  s: number;
  /** Forward (travel direction) and right vectors in the XZ plane. */
  tx: number;
  tz: number;
  rx: number;
  rz: number;
}

export const createRoadFrame = (): RoadFrame => ({
  x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0, surface: 'packed_snow', s: 0,
  tx: 0, tz: -1, rx: 1, rz: 0,
});

export const ROAD_HALF_WIDTH = 4.6;

/** Kaldvik Pass — hand-authored 1.8 km sprint stage. */
export const KALDVIK_SEGMENTS: RoadSegment[] = [
  { length: 95, curvature: 0.0, grade: 0.008, surface: 'packed_snow', blend: 0 },
  { length: 85, curvature: 0.011, grade: 0.014, surface: 'packed_snow', blend: 14 },
  { length: 55, curvature: 0.0, grade: 0.02, surface: 'dry_asphalt', blend: 10 },
  { length: 72, curvature: 0.022, grade: 0.024, surface: 'dry_asphalt', blend: 12 },
  { length: 58, curvature: -0.018, grade: 0.014, surface: 'dry_asphalt', blend: 10 },
  { length: 52, curvature: 0.0, grade: 0.018, surface: 'wet_asphalt', blend: 8 },
  { length: 52, curvature: 0.036, grade: 0.02, surface: 'wet_asphalt', blend: 10 },
  { length: 70, curvature: -0.014, grade: 0.01, surface: 'packed_snow', blend: 12 },
  { length: 42, curvature: 0.0, grade: 0.024, surface: 'packed_snow', blend: 8 },
  { length: 58, curvature: -0.04, grade: 0.0, surface: 'packed_snow', blend: 10 },
  { length: 44, curvature: 0.0, grade: -0.018, surface: 'packed_snow', blend: 8 },
  { length: 68, curvature: 0.018, grade: -0.024, surface: 'packed_snow', blend: 12 },
  { length: 78, curvature: 0.0, grade: -0.012, surface: 'ice', blend: 6 },
  { length: 52, curvature: -0.028, grade: 0.004, surface: 'packed_snow', blend: 10 },
  { length: 88, curvature: 0.009, grade: 0.014, surface: 'gravel', blend: 12 },
  { length: 52, curvature: -0.024, grade: 0.02, surface: 'gravel', blend: 10 },
  { length: 80, curvature: 0.0, grade: 0.008, surface: 'packed_snow', blend: 8 },
  { length: 60, curvature: 0.03, grade: 0.018, surface: 'loose_snow', blend: 12 },
  { length: 46, curvature: 0.0, grade: 0.02, surface: 'loose_snow', blend: 8 },
  { length: 56, curvature: -0.041, grade: 0.004, surface: 'packed_snow', blend: 10 },
  { length: 50, curvature: 0.0, grade: -0.02, surface: 'packed_snow', blend: 8 },
  { length: 70, curvature: 0.02, grade: -0.024, surface: 'dry_asphalt', blend: 12 },
  { length: 60, curvature: -0.02, grade: -0.018, surface: 'wet_asphalt', blend: 10 },
  { length: 88, curvature: 0.012, grade: -0.008, surface: 'packed_snow', blend: 12 },
  { length: 55, curvature: 0.0, grade: 0.0, surface: 'packed_snow', blend: 8 },
  { length: 52, curvature: -0.03, grade: 0.006, surface: 'packed_snow', blend: 10 },
  { length: 60, curvature: 0.022, grade: 0.008, surface: 'packed_snow', blend: 10 },
  { length: 105, curvature: 0.0, grade: 0.0, surface: 'packed_snow', blend: 8 },
];

export interface StageFeature {
  bridgeStart: number;
  bridgeEnd: number;
}

export const KALDVIK_FEATURES: StageFeature = {
  bridgeStart: 1018,
  bridgeEnd: 1102,
};

/**
 * A road centreline sampled every SAMPLE_STEP metres. Curvature integration
 * produces smooth, continuous geometry and makes endless extension trivial.
 */
export class RoadPath {
  readonly step = 2;
  readonly samples: RoadSample[] = [];
  length = 0;
  feature: StageFeature | null = null;

  private rng: Rng;
  private lastCurvature = 0;
  private lastGrade = 0;
  private pendingBlend = 0;
  private endlessCounter = 0;

  constructor(seed = 20261228) {
    this.rng = new Rng(seed);
    this.samples.push({ x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0, surface: 'packed_snow', s: 0 });
  }

  /** Build a path from a list of segments. */
  static fromSegments(segments: RoadSegment[], seed = 1, feature: StageFeature | null = null): RoadPath {
    const path = new RoadPath(seed);
    path.feature = feature;
    path.appendSegments(segments);
    return path;
  }

  appendSegments(segments: RoadSegment[]): void {
    for (const seg of segments) this.appendSegment(seg);
  }

  appendSegment(seg: RoadSegment): void {
    const prev = this.samples[this.samples.length - 1];
    const steps = Math.max(1, Math.round(seg.length / this.step));
    const ds = seg.length / steps;
    const blend = Math.max(0.001, seg.blend ?? 12);
    let x = prev.x;
    let y = prev.y;
    let z = prev.z;
    let heading = prev.heading;
    const k0 = this.lastCurvature;
    const g0 = this.lastGrade;
    for (let i = 1; i <= steps; i++) {
      const sLocal = i * ds;
      const t = smoothstep(0, blend, sLocal);
      const k = k0 + (seg.curvature - k0) * t;
      const g = g0 + (seg.grade - g0) * t;
      // Midpoint integration keeps the curve smooth and symmetric.
      const hMid = heading + (k * ds) / 2;
      x += -Math.sin(hMid) * ds;
      z += -Math.cos(hMid) * ds;
      y += g * ds;
      heading += k * ds;
      const s = this.length + sLocal;
      this.samples.push({ x, y, z, heading, curvature: k, grade: g, surface: seg.surface, s });
    }
    this.length += steps * ds;
    this.lastCurvature = seg.curvature;
    this.lastGrade = seg.grade;
  }

  /** Grow an endless road with varied curves, gradients and surfaces. */
  extendEndless(metres: number): void {
    const target = this.length + metres;
    const rng = this.rng;
    let guard = 0;
    while (this.length < target && guard++ < 100) {
      this.endlessCounter++;
      // Straight-ish breathing section with a surface change.
      const r = rng.next();
      const surface: SurfaceId =
        r < 0.44 ? 'packed_snow' : r < 0.58 ? 'loose_snow' : r < 0.72 ? 'gravel' : r < 0.84 ? 'dry_asphalt' : r < 0.93 ? 'wet_asphalt' : 'ice';
      const straightLen = rng.range(24, 55);
      const grade = clamp(this.lastGrade + rng.range(-0.03, 0.03), -0.05, 0.055);
      this.appendSegment({ length: straightLen, curvature: 0, grade, surface, blend: 10 });
      if (surface === 'ice') {
        // Keep ice on straights or very gentle bends.
        this.appendSegment({ length: rng.range(35, 55), curvature: 0, grade, surface, blend: 8 });
        continue;
      }
      // 1–3 linked curves, alternating direction so the road keeps winding without looping forever.
      const curves = rng.int(1, 3);
      let dir = rng.chance(0.5) ? 1 : -1;
      if (Math.abs(this.lastCurvature) > 0.004) dir = -Math.sign(this.lastCurvature);
      for (let c = 0; c < curves; c++) {
        const radius = rng.range(27, 95);
        const length = clamp(radius * rng.range(0.55, 1.15), 26, 92);
        const k = dir / radius;
        const g = clamp(this.lastGrade + rng.range(-0.025, 0.025), -0.055, 0.06);
        const cs = rng.next();
        const surf: SurfaceId = cs < 0.58 ? 'packed_snow' : cs < 0.74 ? 'loose_snow' : cs < 0.88 ? 'gravel' : 'dry_asphalt';
        this.appendSegment({ length, curvature: k, grade: g, surface: surf, blend: rng.range(14, 22) });
        dir = -dir;
        if (rng.chance(0.55)) {
          const gl = rng.range(18, 46);
          this.appendSegment({ length: gl, curvature: 0, grade: clamp(g + rng.range(-0.02, 0.02), -0.055, 0.06), surface: surf, blend: 8 });
        }
      }
    }
  }

  /** Fill `out` with an interpolated centreline frame at arc-length s. */
  frameAt(s: number, out: RoadFrame): RoadFrame {
    const clamped = clamp(s, 0, this.length - 0.0001);
    const f = clamped / this.step;
    const i = Math.min(this.samples.length - 2, Math.floor(f));
    const t = f - i;
    const a = this.samples[i];
    const b = this.samples[i + 1];
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    out.z = a.z + (b.z - a.z) * t;
    // Interpolate heading through the shortest arc.
    let dh = b.heading - a.heading;
    if (dh > Math.PI) dh -= Math.PI * 2;
    if (dh < -Math.PI) dh += Math.PI * 2;
    out.heading = a.heading + dh * t;
    out.curvature = a.curvature + (b.curvature - a.curvature) * t;
    out.grade = a.grade + (b.grade - a.grade) * t;
    out.surface = t < 0.5 ? a.surface : b.surface;
    out.s = clamped;
    out.tx = -Math.sin(out.heading);
    out.tz = -Math.cos(out.heading);
    out.rx = Math.cos(out.heading);
    out.rz = -Math.sin(out.heading);
    return out;
  }

  /** Find the sample index closest to (x, z), accelerating with a hint from the previous query. */
  nearestIndex(x: number, z: number, hint: number): number {
    const n = this.samples.length;
    if (n === 0) return 0;
    if (hint >= 0 && hint < n) {
      const W = 14;
      let best = clamp(hint, 0, n - 1);
      let bestD = Infinity;
      const lo = Math.max(0, hint - W);
      const hi = Math.min(n - 1, hint + W);
      for (let i = lo; i <= hi; i++) {
        const sm = this.samples[i];
        const dx = sm.x - x;
        const dz = sm.z - z;
        const d = dx * dx + dz * dz;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      // If the best point sits at the edge of the window, a large jump happened; fall back.
      if (best > lo && best < hi) return best;
    }
    let best = 0;
    let bestD = Infinity;
    const stride = Math.max(1, Math.floor(n / 160));
    for (let i = 0; i < n; i += stride) {
      const sm = this.samples[i];
      const dx = sm.x - x;
      const dz = sm.z - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const lo = Math.max(0, best - stride - 1);
    const hi = Math.min(n - 1, best + stride + 1);
    for (let i = lo; i <= hi; i++) {
      const sm = this.samples[i];
      const dx = sm.x - x;
      const dz = sm.z - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** Closest sample index for a world position, used to reset / respawn the car. */
  project(x: number, z: number): { index: number; s: number; lateral: number; distance: number } {
    const idx = this.nearestIndex(x, z, -1);
    const sm = this.samples[idx];
    const tx = -Math.sin(sm.heading);
    const tz = -Math.cos(sm.heading);
    const rx = Math.cos(sm.heading);
    const rz = -Math.sin(sm.heading);
    const dx = x - sm.x;
    const dz = z - sm.z;
    const along = dx * tx + dz * tz;
    const lateral = dx * rx + dz * rz;
    return { index: idx, s: clamp(sm.s + along, 0, this.length), lateral, distance: Math.hypot(dx, dz) };
  }

  /** Minimum distance between samples that are far apart along the road (QA helper for track layout). */
  minSelfDistance(minSeparationMetres = 80): number {
    let min = Infinity;
    const sepSamples = Math.ceil(minSeparationMetres / this.step);
    for (let i = 0; i < this.samples.length; i += 2) {
      for (let j = i + sepSamples; j < this.samples.length; j += 2) {
        const a = this.samples[i];
        const b = this.samples[j];
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < min) min = d;
      }
    }
    return min;
  }
}
