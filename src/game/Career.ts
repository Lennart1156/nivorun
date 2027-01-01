/**
 * NIVORUN 6.0 career progression foundation.
 *
 * Versioned save data with explicit migration:
 *  - v1 is the current `nivorun.career.v1` document.
 *  - v0 (a raw `{ xp, events }` document) is migrated field by field.
 *  - A missing career file is seeded from the legacy 5.1 `nivorun.stats.v1` records so an existing
 *    player keeps a sensible driver level and XP history.
 * XP is earned by finishing events; there is no currency and no purchasable progress.
 */
export const CAREER_VERSION = 2;
export const CAREER_STORAGE_KEY = 'nivorun.career.v1';
export const LEGACY_STATS_KEY = 'nivorun.stats.v1';
/** Career save history is capped so the save stays small. */
export const CAREER_HISTORY_MAX = 40;

/** Cumulative XP needed to reach each driver level (index 0 = level 1). */
export const LEVEL_XP = [0, 250, 550, 950, 1500, 2200] as const;
/** XP step for levels above the table. */
export const LEVEL_XP_STEP = 900;

export interface EventRecord {
  runs: number;
  completed: boolean;
  /** Best race / time trial time (s), null when not set. */
  bestTime: number | null;
  /** Best finishing position (1 = win), null for non-race events. */
  bestPosition: number | null;
  /** Best drift / score result. */
  bestScore: number;
  /** Highest XP earned in one run. */
  bestXp: number;
  lastPlayed: number;
}

export interface RaceStats {
  starts: number;
  finishes: number;
  wins: number;
  podiums: number;
  /** Best finishing position across all races (null = no race yet). */
  bestPosition: number | null;
}

/** One completed run in the career history (NIVORUN 7.0, career v2). */
export interface CareerHistoryEntry {
  eventId: string;
  at: number;
  completed: boolean;
  /** Finishing position for races, null for solo runs. */
  position: number | null;
  time: number;
  score: number;
  vehicleId: string;
  xpGained: number;
}

export interface CareerData {
  version: 2;
  xp: number;
  level: number;
  stats: RaceStats;
  events: Record<string, EventRecord>;
  /** Newest first; capped at CAREER_HISTORY_MAX. Added in career v2 (migrated from v1). */
  history: CareerHistoryEntry[];
  updatedAt: number;
  migratedFrom?: string;
}

export interface CareerResultInput {
  mode: string;
  race?: boolean;
  finished: boolean;
  reason: string;
  time: number;
  score: number;
  position?: number;
  totalRacers?: number;
  clean?: boolean;
}

export interface EventEvaluation {
  /** A result that counts (finish or completed objective). */
  valid: boolean;
  /** The event objective was met. */
  completed: boolean;
  /** Base XP for this event before first/repeat scaling. */
  xpBase: number;
}

export interface CareerOutcome {
  xpGained: number;
  levelBefore: number;
  levelAfter: number;
  leveledUp: boolean;
  firstCompletion: boolean;
  completed: boolean;
  newRecord: boolean;
  prevBestTime: number | null;
  prevBestPosition: number | null;
  prevBestScore: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback = 0, min = 0): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min ? v : fallback;
const nullableTime = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
const nullablePos = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.round(v) : null;

export const emptyEventRecord = (): EventRecord => ({
  runs: 0, completed: false, bestTime: null, bestPosition: null, bestScore: 0, bestXp: 0, lastPlayed: 0,
});

export const defaultCareer = (): CareerData => ({
  version: CAREER_VERSION,
  xp: 0,
  level: 1,
  stats: { starts: 0, finishes: 0, wins: 0, podiums: 0, bestPosition: null },
  events: {},
  history: [],
  updatedAt: 0,
});

/** One history entry derived from a run (validated on load). */
const sanitizeHistory = (raw: unknown): CareerHistoryEntry[] => {
  if (!Array.isArray(raw)) return [];
  const out: CareerHistoryEntry[] = [];
  for (const e of raw) {
    if (!isRecord(e)) continue;
    const eventId = typeof e.eventId === 'string' && e.eventId.length > 0 && e.eventId.length <= 40 ? e.eventId : null;
    if (!eventId) continue;
    out.push({
      eventId,
      at: Math.max(0, num(e.at)),
      completed: e.completed === true,
      position: nullablePos(e.position),
      time: Math.max(0, num(e.time)),
      score: Math.max(0, num(e.score)),
      vehicleId: typeof e.vehicleId === 'string' ? e.vehicleId.slice(0, 40) : '',
      xpGained: Math.max(0, num(e.xpGained)),
    });
    if (out.length >= CAREER_HISTORY_MAX) break;
  }
  return out;
};

/** Driver level for a total XP amount. */
export function levelForXp(xp: number): number {
  const total = Math.max(0, Math.floor(xp));
  let level = 1;
  for (let i = 1; i < LEVEL_XP.length; i++) {
    if (total >= LEVEL_XP[i]) level = i + 1; else break;
  }
  if (total >= LEVEL_XP[LEVEL_XP.length - 1]) {
    const over = total - LEVEL_XP[LEVEL_XP.length - 1];
    level = LEVEL_XP.length + Math.floor(over / LEVEL_XP_STEP);
  }
  return level;
}

/** XP progress inside the current level for the HUD / career screen. */
export function xpProgress(xp: number): { level: number; into: number; need: number; nextAt: number } {
  const total = Math.max(0, Math.floor(xp));
  const level = levelForXp(total);
  let cur: number;
  let next: number;
  if (level < LEVEL_XP.length) {
    cur = LEVEL_XP[level - 1];
    next = LEVEL_XP[level];
  } else {
    cur = LEVEL_XP[LEVEL_XP.length - 1] + (level - LEVEL_XP.length) * LEVEL_XP_STEP;
    next = cur + LEVEL_XP_STEP;
  }
  return { level, into: total - cur, need: next - cur, nextAt: next };
}

export const eventRecordFor = (career: CareerData, eventId: string): EventRecord => career.events[eventId] ?? emptyEventRecord();

/**
 * Fold one event run into the career save. Deterministic and pure (mutates `career`).
 * First completion pays full event XP, later completions pay 35 %, and a valid finish that misses
 * the objective pays 25 %. Incomplete / DNF runs pay nothing.
 */
export function applyCareerResult(
  career: CareerData,
  eventId: string,
  result: CareerResultInput,
  evaluation: EventEvaluation,
  now = Date.now(),
  vehicleId = '',
): CareerOutcome {
  const levelBefore = levelForXp(career.xp);
  const rec = career.events[eventId] ?? emptyEventRecord();
  const prevBestTime = rec.bestTime;
  const prevBestPosition = rec.bestPosition;
  const prevBestScore = rec.bestScore;
  let xpGained = 0;
  let firstCompletion = false;
  let newRecord = false;

  const positionOk = typeof result.position === 'number' && Number.isFinite(result.position) && result.position >= 1;
  const raceFinished = !!result.race && result.finished && result.reason === 'finish';

  if (evaluation.valid) {
    rec.runs += 1;
    if (evaluation.completed && !rec.completed) {
      firstCompletion = true;
      rec.completed = true;
    }
    const time = result.time > 0 ? result.time : null;
    const timeEligible = result.race || (result.mode === 'timetrial' && result.clean !== false);
    if (timeEligible && time !== null && (rec.bestTime === null || time < rec.bestTime)) {
      rec.bestTime = time;
      newRecord = true;
    }
    if (positionOk && (rec.bestPosition === null || result.position! < rec.bestPosition)) {
      rec.bestPosition = Math.round(result.position!);
    }
    if (result.score > rec.bestScore) rec.bestScore = Math.round(result.score);

    const scale = evaluation.completed ? (firstCompletion ? 1 : 0.35) : 0.25;
    xpGained = Math.max(0, Math.round(evaluation.xpBase * scale));
    rec.bestXp = Math.max(rec.bestXp, xpGained);
    rec.lastPlayed = now;
    career.events[eventId] = rec;
    career.xp += xpGained;
    if (!Array.isArray(career.history)) career.history = [];
    career.history.unshift({
      eventId, at: now, completed: evaluation.completed,
      position: positionOk ? Math.round(result.position!) : null,
      time: result.time > 0 ? result.time : 0, score: Math.max(0, Math.round(result.score || 0)),
      vehicleId, xpGained,
    });
    if (career.history.length > CAREER_HISTORY_MAX) career.history.length = CAREER_HISTORY_MAX;

    if (raceFinished) {
      career.stats.finishes += 1;
      if (positionOk) {
        const p = Math.round(result.position!);
        if (p === 1) career.stats.wins += 1;
        if (p <= 3) career.stats.podiums += 1;
        if (career.stats.bestPosition === null || p < career.stats.bestPosition) career.stats.bestPosition = p;
      }
    }
  }
  career.level = levelForXp(career.xp);
  career.updatedAt = now;
  const levelAfter = career.level;
  return {
    xpGained, levelBefore, levelAfter, leveledUp: levelAfter > levelBefore,
    firstCompletion, completed: evaluation.completed, newRecord, prevBestTime, prevBestPosition, prevBestScore,
  };
}

/** Count the start of a race once per session (called when the session is created). */
export function recordRaceStart(career: CareerData, now = Date.now()): void {
  career.stats.starts += 1;
  career.updatedAt = now;
}

/** Migrate any stored career / legacy stats document to the current v1 shape. */
export function migrateCareer(raw: unknown, legacyStats?: unknown): CareerData {
  const base = defaultCareer();
  if (isRecord(raw)) {
    // Current or future-compatible shape: read known fields defensively.
    const xp = num(raw.xp, 0, 0);
    base.xp = Math.floor(xp);
    if (isRecord(raw.stats)) {
      const st = raw.stats;
      base.stats = {
        starts: Math.floor(num(st.starts)),
        finishes: Math.floor(num(st.finishes)),
        wins: Math.floor(num(st.wins)),
        podiums: Math.floor(num(st.podiums)),
        bestPosition: nullablePos(st.bestPosition),
      };
    }
    if (isRecord(raw.events)) {
      for (const [id, ev] of Object.entries(raw.events)) {
        // Never accept prototype-polluting keys from an untrusted file.
        if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
        if (!isRecord(ev)) continue;
        base.events[id] = {
          runs: Math.floor(num(ev.runs)),
          completed: ev.completed === true,
          bestTime: nullableTime(ev.bestTime),
          bestPosition: nullablePos(ev.bestPosition),
          bestScore: Math.max(0, num(ev.bestScore)),
          bestXp: Math.max(0, num(ev.bestXp)),
          lastPlayed: Math.max(0, num(ev.lastPlayed)),
        };
      }
    }
    base.history = sanitizeHistory(raw.history);
    base.updatedAt = Math.max(0, num(raw.updatedAt));
    base.level = levelForXp(base.xp);
    if (raw.version !== CAREER_VERSION) base.migratedFrom = `career.v${typeof raw.version === 'number' ? raw.version : 0}`;
    return base;
  }
  // No career yet: seed from the legacy statistics document when it exists.
  if (isRecord(legacyStats) && raw === null) {
    const runs = Math.floor(num(legacyStats.runs));
    const migrated = runs > 0 || nullableTime(legacyStats.sprintBest) !== null || nullableTime(legacyStats.timetrialBest) !== null;
    if (migrated) {
      let xp = Math.min(600, runs * 25);
      if (nullableTime(legacyStats.sprintBest) !== null) xp += 80;
      if (nullableTime(legacyStats.timetrialBest) !== null) xp += 100;
      if (num(legacyStats.driftBest) > 0) xp += 40;
      base.xp = xp;
      base.level = levelForXp(xp);
      base.migratedFrom = 'stats.v1';
      base.updatedAt = Math.max(0, num(legacyStats.lastUpdated));
    }
  }
  return base;
}

export const loadCareer = (): CareerData => {
  let raw: unknown = null;
  let legacy: unknown = null;
  try {
    if (typeof localStorage === 'undefined') return defaultCareer();
    const c = localStorage.getItem(CAREER_STORAGE_KEY);
    raw = c ? JSON.parse(c) : null;
    if (raw === null) {
      const s = localStorage.getItem(LEGACY_STATS_KEY);
      legacy = s ? JSON.parse(s) : null;
    }
  } catch {
    raw = null;
    legacy = null;
  }
  return migrateCareer(raw, legacy);
};

export const saveCareer = (career: CareerData): void => {
  try {
    if (typeof localStorage === 'undefined') return;
    career.version = CAREER_VERSION;
    career.level = levelForXp(career.xp);
    localStorage.setItem(CAREER_STORAGE_KEY, JSON.stringify(career));
  } catch {
    // Storage unavailable: career stays in memory for this session.
  }
};

export const resetCareer = (): CareerData => defaultCareer();

/** NIVORUN 7.0: car unlocks by driver level (stock cars are level 1). */
export const vehicleUnlockLevel = (spec: { unlockLevel?: number }): number => spec.unlockLevel ?? 1;
export const isVehicleUnlocked = (unlockLevel: number | undefined, career: CareerData): boolean => levelForXp(career.xp) >= (unlockLevel ?? 1);
