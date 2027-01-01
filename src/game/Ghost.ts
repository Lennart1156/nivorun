/**
 * NIVORUN 6.0 Time Trial ghost system.
 *
 * A ghost is a timestamped trajectory recorded from the real player physics body. Playback is
 * deterministic: poses at any time are interpolated between the two recorded samples that bracket
 * that timestamp (linear position / speed, spherical quaternion interpolation). The ghost is a
 * visual object only and never enters the physics world.
 */
import type { Quaternion, Vector3 } from 'three';

export const GHOST_VERSION = 1;
export const GHOST_RECORD_HZ = 20;
export const GHOST_SAMPLE_INTERVAL = 1 / GHOST_RECORD_HZ;
/** 5 minutes at 20 Hz — far longer than any clean Kaldvik Pass lap. */
export const MAX_GHOST_SAMPLES = 6000;
export const GHOST_STORAGE_KEY = 'nivorun.ghosts.v1';

export interface GhostSample {
  /** Timestamp since GO (s). */
  t: number;
  x: number; y: number; z: number;
  qx: number; qy: number; qz: number; qw: number;
  /** Signed forward speed (m/s). */
  speed: number;
  /** Road station at the sample (m), used for the time delta against the player. */
  s: number;
}

export interface GhostRun {
  version: 1;
  vehicleId: string;
  /** Total time of the recorded run (s). */
  time: number;
  recordedAt: number;
  samples: GhostSample[];
}

export interface GhostStore {
  version: 1;
  best: Record<string, GhostRun | null>;
}

export interface GhostPose {
  x: number; y: number; z: number;
  qx: number; qy: number; qz: number; qw: number;
  speed: number;
  s: number;
  /** True once playback time is at or beyond the last recorded sample. */
  done: boolean;
}

export const emptyGhostStore = (): GhostStore => ({ version: 1, best: {} });

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Validate and normalise one sample list (drops malformed samples, enforces monotonic time). */
export function sanitizeGhostSamples(input: unknown): GhostSample[] {
  if (!Array.isArray(input)) return [];
  const out: GhostSample[] = [];
  let lastT = -Infinity;
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    if (![r.t, r.x, r.y, r.z, r.qx, r.qy, r.qz, r.qw, r.speed, r.s].every(finite)) continue;
    if (out.length >= MAX_GHOST_SAMPLES) break;
    let t = r.t as number;
    if (t < lastT) continue;
    if (out.length > 0 && t <= lastT) t = lastT + 1e-4;
    let qx = r.qx as number, qy = r.qy as number, qz = r.qz as number, qw = r.qw as number;
    const ql = Math.hypot(qx, qy, qz, qw);
    if (ql < 1e-6) { qx = 0; qy = 0; qz = 0; qw = 1; } else { qx /= ql; qy /= ql; qz /= ql; qw /= ql; }
    out.push({ t, x: r.x as number, y: r.y as number, z: r.z as number, qx, qy, qz, qw, speed: r.speed as number, s: r.s as number });
    lastT = t;
  }
  return out;
}

/** Validate a stored ghost run. Returns null when it has fewer than two usable samples. */
export function sanitizeGhostRun(input: unknown): GhostRun | null {
  if (!input || typeof input !== 'object') return null;
  const r = input as Record<string, unknown>;
  const samples = sanitizeGhostSamples(r.samples);
  if (samples.length < 2) return null;
  const time = finite(r.time) && r.time > 0 ? r.time : samples[samples.length - 1].t;
  const vehicleId = typeof r.vehicleId === 'string' && r.vehicleId.length <= 40 ? r.vehicleId : 'vargen-r7';
  const recordedAt = finite(r.recordedAt) && r.recordedAt >= 0 ? r.recordedAt : 0;
  return { version: GHOST_VERSION, vehicleId, time, recordedAt, samples };
}

/**
 * Recorder driven by the session's physics clock. Samples are taken at 20 Hz; teleports / resets
 * mark the recording dirty so an interrupted or recovered lap is never saved as a clean ghost.
 */
export class GhostRecorder {
  private samples: GhostSample[] = [];
  private nextT = 0;
  private dirty = false;
  private overflow = false;
  private totalT = 0;

  reset(): void {
    this.samples = [];
    this.nextT = 0;
    this.dirty = false;
    this.overflow = false;
    this.totalT = 0;
  }

  /** A reset / recovery teleport happened during the run: this lap is not a clean ghost. */
  markDirty(): void {
    this.dirty = true;
  }

  get sampleCount(): number {
    return this.samples.length;
  }

  get isClean(): boolean {
    return !this.dirty && !this.overflow;
  }

  /** Record a physics pose at session time t (seconds since GO). */
  record(t: number, position: Vector3, quaternion: Quaternion, speed: number, s: number): void {
    this.totalT = t;
    if (!Number.isFinite(t) || t + 1e-6 < this.nextT) return;
    if (this.samples.length >= MAX_GHOST_SAMPLES) {
      this.overflow = true;
      return;
    }
    this.samples.push({
      t, x: position.x, y: position.y, z: position.z,
      qx: quaternion.x, qy: quaternion.y, qz: quaternion.z, qw: quaternion.w,
      speed, s,
    });
    this.nextT = t + GHOST_SAMPLE_INTERVAL - 1e-4;
  }

  /** Add a final sample at the finish timestamp if the last stored sample is older. */
  finish(t: number, position: Vector3, quaternion: Quaternion, speed: number, s: number): void {
    if (this.samples.length === 0) this.record(t, position, quaternion, speed, s);
    else {
      const last = this.samples[this.samples.length - 1];
      if (t > last.t + 1e-4) {
        if (this.samples.length < MAX_GHOST_SAMPLES) {
          this.samples.push({ t, x: position.x, y: position.y, z: position.z, qx: quaternion.x, qy: quaternion.y, qz: quaternion.z, qw: quaternion.w, speed, s });
        } else this.overflow = true;
      }
    }
    this.totalT = t;
  }

  /** Finalise a clean run; returns null for dirty / too-short recordings. */
  finalize(vehicleId: string, clean: boolean, now = Date.now()): GhostRun | null {
    if (!clean || this.dirty || this.overflow || this.samples.length < 2) return null;
    const samples = this.samples.map((p) => ({ ...p }));
    const time = Math.max(this.totalT, samples[samples.length - 1].t);
    return { version: GHOST_VERSION, vehicleId, time, recordedAt: now, samples };
  }

  /** Raw snapshot for diagnostics / tests. */
  peek(): GhostSample[] {
    return this.samples.map((p) => ({ ...p }));
  }
}

// ---------------------------------------------------------------- deterministic playback

const _pose: GhostPose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, speed: 0, s: 0, done: false };

function slerp(qax: number, qay: number, qaz: number, qaw: number, qbx: number, qby: number, qbz: number, qbw: number, t: number): [number, number, number, number] {
  let cos = qax * qbx + qay * qby + qaz * qbz + qaw * qbw;
  let bx = qbx, by = qby, bz = qbz, bw = qbw;
  if (cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  if (cos > 0.9995) {
    const x = qax + (bx - qax) * t, y = qay + (by - qay) * t, z = qaz + (bz - qaz) * t, w = qaw + (bw - qaw) * t;
    const l = Math.hypot(x, y, z, w) || 1;
    return [x / l, y / l, z / l, w / l];
  }
  const theta = Math.acos(cos);
  const sin = Math.sin(theta);
  const s0 = Math.sin((1 - t) * theta) / sin;
  const s1 = Math.sin(t * theta) / sin;
  return [qax * s0 + bx * s1, qay * s0 + by * s1, qaz * s0 + bz * s1, qaw * s0 + bw * s1];
}

/**
 * Interpolated ghost pose at time t. Before the first sample it holds the first sample; at or
 * after the last sample it returns the last sample with done = true. `out` may be reused.
 */
export function ghostPoseAt(run: GhostRun, t: number, out: GhostPose = _pose): GhostPose {
  const S = run.samples;
  const n = S.length;
  if (n === 0) { out.x = 0; out.y = 0; out.z = 0; out.qx = 0; out.qy = 0; out.qz = 0; out.qw = 1; out.speed = 0; out.s = 0; out.done = true; return out; }
  if (n === 1 || t <= S[0].t) {
    const a = S[0];
    out.x = a.x; out.y = a.y; out.z = a.z; out.qx = a.qx; out.qy = a.qy; out.qz = a.qz; out.qw = a.qw; out.speed = a.speed; out.s = a.s; out.done = n === 1 || t >= S[n - 1].t;
    return out;
  }
  if (t >= S[n - 1].t) {
    const a = S[n - 1];
    out.x = a.x; out.y = a.y; out.z = a.z; out.qx = a.qx; out.qy = a.qy; out.qz = a.qz; out.qw = a.qw; out.speed = a.speed; out.s = a.s; out.done = true;
    return out;
  }
  // Binary search for the last sample with t <= time.
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (S[mid].t <= t) lo = mid; else hi = mid;
  }
  const a = S[lo], b = S[hi];
  const span = b.t - a.t;
  const u = span > 1e-9 ? (t - a.t) / span : 0;
  out.x = a.x + (b.x - a.x) * u;
  out.y = a.y + (b.y - a.y) * u;
  out.z = a.z + (b.z - a.z) * u;
  const q = slerp(a.qx, a.qy, a.qz, a.qw, b.qx, b.qy, b.qz, b.qw, u);
  out.qx = q[0]; out.qy = q[1]; out.qz = q[2]; out.qw = q[3];
  out.speed = a.speed + (b.speed - a.speed) * u;
  out.s = a.s + (b.s - a.s) * u;
  out.done = false;
  return out;
}

/**
 * Time difference against the recorded ghost at the player's current road station: negative means
 * the player is ahead of the ghost. Returns null before the ghost has started or on bad data.
 */
export function ghostDeltaAt(run: GhostRun, playerS: number, playerTime: number): number | null {
  const S = run.samples;
  const n = S.length;
  if (n < 2) return null;
  if (playerS <= S[0].s) return playerTime - S[0].t;
  if (playerS >= S[n - 1].s) return playerTime - run.time;
  let lo = 0, hi = n - 1;
  // Road station normally grows with time. If a recorded sample went backwards slightly, scan near.
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (S[mid].s <= playerS) lo = mid; else hi = mid;
  }
  const a = S[lo], b = S[hi];
  const ds = b.s - a.s;
  const u = ds > 1e-6 ? Math.max(0, Math.min(1, (playerS - a.s) / ds)) : 0;
  const ghostTime = a.t + (b.t - a.t) * u;
  return playerTime - ghostTime;
}

// ---------------------------------------------------------------- persistence

/**
 * Migrate any stored ghost data to the current versioned store.
 *  - null / garbage -> empty v1 store
 *  - v1 store -> validated per-entry
 *  - legacy single run (v0: a bare GhostRun with a `samples` array) -> stored in best.timetrial
 */
export function migrateGhostStore(raw: unknown): GhostStore {
  if (!raw || typeof raw !== 'object') return emptyGhostStore();
  const r = raw as Record<string, unknown>;
  if (r.version === 1 && r.best && typeof r.best === 'object') {
    const store = emptyGhostStore();
    for (const [key, val] of Object.entries(r.best as Record<string, unknown>)) {
      const run = sanitizeGhostRun(val);
      if (run) store.best[key] = run;
    }
    return store;
  }
  // Legacy v0 shape: a single run object, or an array of runs (first valid one is used).
  const legacyRun = Array.isArray(raw) ? sanitizeGhostRun(raw[0]) : sanitizeGhostRun(raw);
  if (legacyRun) {
    const store = emptyGhostStore();
    store.best.timetrial = legacyRun;
    return store;
  }
  return emptyGhostStore();
}

const readRaw = (key: string): unknown => {
  try {
    if (typeof localStorage === 'undefined') return null;
    const s = localStorage.getItem(key);
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
};

export const loadGhostStore = (): GhostStore => migrateGhostStore(readRaw(GHOST_STORAGE_KEY));

export const saveGhostStore = (store: GhostStore): void => {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(GHOST_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Storage can be unavailable (private browsing) — the ghost system simply stays session-local.
  }
};

export const loadBestGhost = (modeKey = 'timetrial'): GhostRun | null => loadGhostStore().best[modeKey] ?? null;

/** Save a ghost as the new best for a mode. Ignores non-clean or too-short runs. */
export const saveBestGhost = (run: GhostRun | null, modeKey = 'timetrial'): boolean => {
  if (!run) return false;
  const clean = sanitizeGhostRun(run);
  if (!clean) return false;
  const store = loadGhostStore();
  const prev = store.best[modeKey];
  if (prev && prev.time <= clean.time) return false;
  store.best[modeKey] = clean;
  saveGhostStore(store);
  return true;
};
