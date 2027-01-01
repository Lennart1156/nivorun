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

/** Result of projecting a world (x, z) point onto the road centreline. */
export interface RoadProjection {
  /** Index of the centreline segment start sample ([index] -> [index + 1]). */
  index: number;
  /** Arc length along the road at the perpendicular foot point (m). */
  s: number;
  /** Signed lateral offset from the centreline (m), positive = right of travel direction. */
  lateral: number;
  /** Horizontal distance to the centreline (m). */
  distance: number;
}

/**
 * Continuity-aware projection (NIVORUN 3.2).
 *
 * `project(x, z, hintS)` searches for the nearest centreline point in expanding rings around the
 * previous station `hintS` (metres). It stays on the tracked road section even when another part of
 * the road passes close by, and it only falls back to a global nearest-point search when the car is
 * far from the tracked section (spawn, reset, teleport). `hintS < 0` requests a global search.
 */
export const TRACK_RING_START = 8;
export const TRACK_RING_MAX = 96;
export const TRACK_ACCEPT_DISTANCE = 48;
const TRACK_RADII = [8, 16, 32, 64, 96];

/** Endless generator: road sections further apart than this along the road must stay apart in XZ. */
export const ROAD_SELF_SKIP_ALONG = 160;
const ROAD_MIN_SELF_DISTANCE = 36;

/** Altitude outside this band biases new grades back toward the start altitude (metres). */
const ALTITUDE_GRADE_GAIN = 0.00025;
const ALTITUDE_GRADE_LIMIT = 0.012;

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

interface SegmentHit {
  seg: number;
  t: number;
  s: number;
  d2: number;
}

/**
 * A road centreline sampled roughly every `step` metres. Every sample stores its exact arc length
 * `s`, so the spacing between samples may differ slightly from `step` without breaking any
 * station -> sample mapping (use indexAt() / frameAt() / project()).
 */
export class RoadPath {
  readonly step = 2;
  readonly samples: RoadSample[] = [];
  length = 0;
  feature: StageFeature | null = null;

  private rng: Rng;
  private lastCurvature = 0;
  private lastGrade = 0;
  private endlessCounter = 0;
  /** Optional surface mix for endless roads (undefined = the original Nordic snow/asphalt mix). */
  private readonly endlessWeights: Partial<Record<SurfaceId, number>> | undefined;

  constructor(seed = 20261228, endlessSurfaces?: Partial<Record<SurfaceId, number>>) {
    this.rng = new Rng(seed);
    this.endlessWeights = endlessSurfaces;
    this.samples.push({ x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0, surface: endlessSurfaces ? 'dry_asphalt' : 'packed_snow', s: 0 });
  }

  /** Weighted endless surface pick; returns null when no region mix is set. */
  private pickEndless(r: number, curve: boolean): SurfaceId | null {
    const w = this.endlessWeights;
    if (!w) return null;
    const entries = Object.entries(w).filter(([, v]) => (v ?? 0) > 0) as [SurfaceId, number][];
    let total = 0;
    for (const [, v] of entries) total += v;
    if (total <= 0) return 'gravel';
    let acc = 0;
    const target = r * total;
    for (const [id, v] of entries) {
      acc += v;
      if (target <= acc) {
        // Curves never get the wettest / loosest surfaces on temperate roads.
        if (curve && id === 'wet_asphalt') continue;
        return id;
      }
    }
    return entries[entries.length - 1][0];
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

  /** Sample index i such that samples[i].s <= s <= samples[i + 1].s (clamped to a valid segment). */
  indexAt(s: number): number {
    const S = this.samples;
    const n = S.length;
    if (n < 2) return 0;
    const t = clamp(s, 0, this.length);
    // Fast probe around the nominal (uniform) position; the while loops only correct small drift.
    const i = clamp(Math.floor(t / this.step), 0, n - 2);
    if (S[i].s <= t && S[i + 1].s > t) return i;
    if (S[i + 1].s <= t) {
      let probe = i + 1;
      while (probe < n - 2 && S[probe + 1].s <= t) probe++;
      if (S[probe].s <= t && (probe === n - 2 || S[probe + 1].s > t)) return probe;
    } else if (S[i].s > t) {
      let probe = i - 1;
      while (probe > 0 && S[probe].s > t) probe--;
      if (S[probe].s <= t && S[probe + 1].s > t) return probe;
    }
    // Binary search (samples can be spaced slightly differently from `step`).
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (S[mid].s <= t) lo = mid; else hi = mid;
    }
    return Math.min(lo, n - 2);
  }

  /** Altitude-dependent grade bias: keeps the endless road inside a sane altitude band. */
  private altitudeGradeBias(): number {
    const y = this.samples[this.samples.length - 1].y;
    return clamp(-y * ALTITUDE_GRADE_GAIN, -ALTITUDE_GRADE_LIMIT, ALTITUDE_GRADE_LIMIT);
  }

  /**
   * Minimum XZ distance from the samples appended since `firstNew` to samples that lie more than
   * ROAD_SELF_SKIP_ALONG metres behind them along the road (a cheap self-overlap guard).
   */
  private minEarlierDistance(firstNew: number, oldCount: number): number {
    const S = this.samples;
    const n = S.length;
    let min2 = Infinity;
    // jLimit = number of old samples that lie at least ROAD_SELF_SKIP_ALONG behind the new sample.
    let jLimit = 0;
    for (let i = firstNew; i < n; i++) {
      const a = S[i];
      const limitS = a.s - ROAD_SELF_SKIP_ALONG;
      while (jLimit < oldCount && S[jLimit].s <= limitS) jLimit++;
      for (let j = 0; j < jLimit; j += 2) {
        const b = S[j];
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < min2) min2 = d2;
      }
    }
    return Math.sqrt(min2);
  }

  /**
   * Append one segment, but keep the road from crossing or crowding an earlier section. Candidate
   * variations (same segment, flipped bend, tighter bend, short straight) are deterministic, so a
   * given seed always produces the same road.
   */
  private appendSafe(seg: RoadSegment): void {
    const len0 = this.length;
    const n0 = this.samples.length;
    const k0 = this.lastCurvature;
    const g0 = this.lastGrade;
    const restore = (): void => {
      this.samples.length = n0;
      this.length = len0;
      this.lastCurvature = k0;
      this.lastGrade = g0;
    };
    const candidates: RoadSegment[] = [seg];
    if (seg.curvature !== 0) candidates.push({ ...seg, curvature: -seg.curvature });
    const tight = 1 / 27;
    const tightLen = Math.min(seg.length, 50);
    candidates.push({ ...seg, curvature: tight, length: tightLen, blend: 22, grade: seg.grade });
    candidates.push({ ...seg, curvature: -tight, length: tightLen, blend: 22, grade: seg.grade });
    // A long sharp curl gets the road out of the way when it is heading toward an earlier section.
    candidates.push({ ...seg, curvature: tight, length: 70, blend: 22, grade: seg.grade });
    candidates.push({ ...seg, curvature: -tight, length: 70, blend: 22, grade: seg.grade });
    candidates.push({ ...seg, curvature: 0, length: 22, blend: 12 });
    let best = candidates[0];
    let bestDist = -1;
    for (const c of candidates) {
      restore();
      this.appendSegment(c);
      const d = this.minEarlierDistance(n0, n0);
      if (d >= ROAD_MIN_SELF_DISTANCE) return;
      if (d > bestDist) { bestDist = d; best = c; }
    }
    // No candidate keeps full separation: keep the road connected with the least-overlapping one.
    restore();
    this.appendSegment(best);
    this.selfOverlapFallbacks++;
  }

  /**
   * Look ahead from the current road end: when an earlier section lies ahead within 160 m, return
   * the bend direction (+1 left, -1 right) that turns away from it; 0 when nothing is in the way.
   */
  private selfAvoidDirection(): number {
    const S = this.samples;
    const n = S.length;
    const skip = Math.ceil(ROAD_SELF_SKIP_ALONG / 1.9);
    const lim = n - skip;
    if (lim <= 0) return 0;
    const last = S[n - 1];
    const fx = -Math.sin(last.heading);
    const fz = -Math.cos(last.heading);
    const rx = Math.cos(last.heading);
    const rz = -Math.sin(last.heading);
    let bestD2 = 140 * 140;
    let bx = 0;
    let bz = 0;
    let found = false;
    for (let j = 0; j < lim; j += 2) {
      const dx = S[j].x - last.x;
      const dz = S[j].z - last.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; bx = dx; bz = dz; found = true; }
    }
    if (!found) return 0;
    // React when the earlier section is ahead of the road end and the road is heading at it.
    const dist = Math.sqrt(bestD2);
    const ahead = bx * fx + bz * fz;
    if (ahead < 12 || ahead < 0.42 * dist) return 0;
    const side = bx * rx + bz * rz; // positive = earlier section on the right
    return side >= 0 ? 1 : -1;
  }

  /** Number of times no self-overlap-free candidate existed (diagnostics / tests). */
  selfOverlapFallbacks = 0;

  /** Grow an endless road with varied curves, gradients and surfaces. */
  extendEndless(metres: number): void {
    const target = this.length + metres;
    const rng = this.rng;
    let guard = 0;
    while (this.length < target) {
      // Every iteration appends at least 22 m, so this guard can never be reached in practice.
      if (guard++ > 100000) break;
      this.endlessCounter++;
      // Straight-ish breathing section with a surface change.
      const r = rng.next();
      const surface: SurfaceId = this.pickEndless(r, false) ?? (
        r < 0.44 ? 'packed_snow' : r < 0.58 ? 'loose_snow' : r < 0.72 ? 'gravel' : r < 0.84 ? 'dry_asphalt' : r < 0.93 ? 'wet_asphalt' : 'ice');
      const straightLenRaw = rng.range(24, 55);
      const grade = clamp(this.lastGrade + rng.range(-0.03, 0.03) + this.altitudeGradeBias(), -0.05, 0.055);
      // Check before the straight whether the road is heading toward an earlier section; if so the
      // block starts with a short straight and bends away from it.
      const avoid = this.selfAvoidDirection();
      const straightLen = avoid !== 0 ? Math.min(straightLenRaw, 10) : straightLenRaw;
      this.appendSafe({ length: straightLen, curvature: 0, grade, surface, blend: 10 });
      if (surface === 'ice') {
        // Keep ice on straights or very gentle bends.
        const iceLen = rng.range(35, 55);
        this.appendSafe({ length: avoid !== 0 ? Math.min(iceLen, 14) : iceLen, curvature: 0, grade, surface, blend: 8 });
        continue;
      }
      // 1–3 linked curves, alternating direction so the road keeps winding without looping forever.
      const curves = rng.int(1, 3);
      let dir = rng.chance(0.5) ? 1 : -1;
      if (Math.abs(this.lastCurvature) > 0.004) dir = -Math.sign(this.lastCurvature);
      for (let c = 0; c < curves; c++) {
        const radius = rng.range(27, 95);
        const length = clamp(radius * rng.range(0.55, 1.15), 26, 92);
        const g = clamp(this.lastGrade + rng.range(-0.025, 0.025) + this.altitudeGradeBias(), -0.055, 0.06);
        const cs = rng.next();
        const surf: SurfaceId = this.pickEndless(cs, true) ?? (cs < 0.58 ? 'packed_snow' : cs < 0.74 ? 'loose_snow' : cs < 0.88 ? 'gravel' : 'dry_asphalt');
        // Before every bend: if the road end is heading toward an earlier section, turn away from
        // it (tighter and shorter so the road leaves the area before it gets close).
        const bendAway = this.selfAvoidDirection();
        const curveDir = bendAway !== 0 ? bendAway : dir;
        const curveRadius = bendAway !== 0 ? Math.min(radius, 40) : radius;
        const curveLength = bendAway !== 0 ? Math.min(length, 56) : length;
        this.appendSafe({ length: curveLength, curvature: curveDir / curveRadius, grade: g, surface: surf, blend: rng.range(14, 22) });
        dir = -dir;
        if (rng.chance(0.55)) {
          const gl = rng.range(18, 46);
          const gAvoid = this.selfAvoidDirection();
          this.appendSafe({ length: gAvoid !== 0 ? Math.min(gl, 12) : gl, curvature: 0, grade: clamp(g + rng.range(-0.02, 0.02) + this.altitudeGradeBias(), -0.055, 0.06), surface: surf, blend: 8 });
        }
      }
    }
  }

  /** Fill `out` with an interpolated centreline frame at arc-length s. */
  frameAt(s: number, out: RoadFrame): RoadFrame {
    const n = this.samples.length;
    const clamped = clamp(s, 0, this.length);
    const i = n >= 2 ? this.indexAt(clamped) : 0;
    const a = this.samples[i];
    const b = this.samples[Math.min(i + 1, n - 1)];
    const span = b.s - a.s;
    const t = span > 1e-9 ? clamp((clamped - a.s) / span, 0, 1) : 0;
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

  /** Exact nearest point on the centreline segments [lo, hi] (inclusive). */
  private scanSegments(x: number, z: number, lo: number, hi: number, tieS: number, best: SegmentHit): void {
    const S = this.samples;
    const n = S.length;
    const a0 = Math.max(0, lo);
    const b0 = Math.min(n - 2, hi);
    for (let i = a0; i <= b0; i++) {
      const a = S[i];
      const b = S[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const l2 = abx * abx + abz * abz;
      let t = l2 > 1e-12 ? ((x - a.x) * abx + (z - a.z) * abz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = x - (a.x + abx * t);
      const dz = z - (a.z + abz * t);
      const d2 = dx * dx + dz * dz;
      const s = a.s + (b.s - a.s) * t;
      if (d2 < best.d2 - 1e-9 || (Math.abs(d2 - best.d2) <= 1e-9 && tieS >= 0 && Math.abs(s - tieS) < Math.abs(best.s - tieS))) {
        best.seg = i;
        best.t = t;
        best.s = s;
        best.d2 = d2;
      }
    }
  }

  /**
   * Project a world point onto the road. With `hintS >= 0` the search expands in rings around the
   * previous station and stays on that road section (continuity tracking). With `hintS < 0` (or
   * when the car is far from the tracked section) it falls back to a global nearest-point search.
   */
  project(x: number, z: number, hintS = -1, out?: RoadProjection): RoadProjection {
    const res: RoadProjection = out ?? { index: 0, s: 0, lateral: 0, distance: 0 };
    const n = this.samples.length;
    if (n < 2) {
      const p = this.samples[0];
      res.index = 0;
      res.s = 0;
      res.lateral = 0;
      res.distance = Math.hypot(x - p.x, z - p.z);
      return res;
    }
    const best: SegmentHit = { seg: 0, t: 0, s: 0, d2: Infinity };
    let tracked = false;
    if (Number.isFinite(hintS) && hintS >= 0) {
      const hint = clamp(hintS, 0, this.length);
      for (const R of TRACK_RADII) {
        best.d2 = Infinity;
        best.s = hint;
        this.scanSegments(x, z, this.indexAt(hint - R), this.indexAt(hint + R), hint, best);
        // The nearest tracked point lies inside this ring, so no closer point exists on the
        // tracked section. Roads that fold back nearby are ignored on purpose.
        if (best.d2 <= R * R) {
          tracked = best.d2 <= TRACK_ACCEPT_DISTANCE * TRACK_ACCEPT_DISTANCE;
          break;
        }
      }
    }
    if (!tracked) {
      best.d2 = Infinity;
      best.s = -1;
      const stride = Math.max(1, Math.floor(n / 128));
      let ci = 0;
      let cd2 = Infinity;
      for (let i = 0; i < n; i += stride) {
        const sm = this.samples[i];
        const dx = sm.x - x;
        const dz = sm.z - z;
        const d2 = dx * dx + dz * dz;
        if (d2 < cd2) { cd2 = d2; ci = i; }
      }
      this.scanSegments(x, z, ci - stride - 2, ci + stride + 2, -1, best);
    }
    const a = this.samples[best.seg];
    const b = this.samples[best.seg + 1];
    const t = best.t;
    const qx = a.x + (b.x - a.x) * t;
    const qz = a.z + (b.z - a.z) * t;
    let dh = b.heading - a.heading;
    if (dh > Math.PI) dh -= Math.PI * 2;
    if (dh < -Math.PI) dh += Math.PI * 2;
    const heading = a.heading + dh * t;
    res.index = best.seg;
    res.s = clamp(best.s, 0, this.length);
    res.lateral = (x - qx) * Math.cos(heading) + (z - qz) * -Math.sin(heading);
    res.distance = Math.sqrt(Math.max(0, best.d2));
    if (!Number.isFinite(res.lateral)) res.lateral = 0;
    if (!Number.isFinite(res.distance)) res.distance = 0;
    if (!Number.isFinite(res.s)) res.s = clamp(hintS >= 0 ? hintS : 0, 0, this.length);
    return res;
  }

  /** Index of the centreline segment closest to (x, z). `hintS` is honoured like in project(). */
  nearestIndex(x: number, z: number, hintS = -1): number {
    return this.project(x, z, hintS).index;
  }

  /** Closest point for a world position (global search; used to reset / respawn the car). */
  projectGlobal(x: number, z: number): RoadProjection {
    return this.project(x, z, -1);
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
