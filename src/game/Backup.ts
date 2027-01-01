/**
 * NIVORUN 6.1 career backup (export / import).
 *
 * A backup is a plain JSON document:
 *   { app: 'NIVORUN', kind: 'career-backup', version: 1, gameVersion, exportedAt, career, settings, stats }
 *
 * Import rules:
 *  - JSON is only parsed as data (never evaluated).
 *  - Every section is validated and sanitised BEFORE anything is written to localStorage.
 *  - Invalid, damaged, oversized or future-format files are rejected with a clear message and the
 *    existing save stays untouched. If a storage write fails part-way, previous values are restored.
 *  - Older formats are accepted: a 6.0 career document (v1) and the legacy v0 `{ xp, events }`
 *    shape are migrated through `migrateCareer`, and a bare career file is accepted as a career
 *    backup without settings/statistics.
 */
import { CAREER_STORAGE_KEY, CAREER_VERSION, levelForXp, migrateCareer, type CareerData } from './Career';
import {
  SETTINGS_KEY, STATS_KEY, sanitizeSettings, sanitizeStats, type GameStats, type Settings,
} from '../core/Settings';
import { SETUPS_KEY, sanitizeSetups, type CarSetups } from '../config/tuning';
import { EVENT_ORDER } from './Events';
import { NIVORUN_VERSION } from '../version';

export const BACKUP_APP = 'NIVORUN';
export const BACKUP_KIND = 'career-backup';
export const BACKUP_VERSION = 2;
/** Backups are small (< 10 KB); anything larger is not a valid NIVORUN backup. */
export const BACKUP_MAX_CHARS = 512 * 1024;

export interface CareerBackup {
  app: typeof BACKUP_APP;
  kind: typeof BACKUP_KIND;
  version: number;
  gameVersion?: string;
  exportedAt: string;
  career: CareerData;
  settings?: Settings;
  stats?: GameStats;
  /** Per-car race setups (NIVORUN 7.0, backup format 2). */
  setups?: CarSetups;
}

export interface BackupSummary {
  level: number;
  xp: number;
  eventsCompleted: number;
  eventsPlayed: number;
  historyRuns: number;
  raceStarts: number;
  raceFinishes: number;
  wins: number;
  bestPosition: number | null;
  hasSettings: boolean;
  hasStats: boolean;
  hasSetups: boolean;
  exportedAt: string;
  gameVersion: string | null;
}

export type BackupParseResult =
  | { ok: true; backup: CareerBackup; summary: BackupSummary; warnings: string[]; legacy: boolean }
  | { ok: false; error: string };

export interface BackupImportResult {
  ok: boolean;
  message: string;
  summary?: BackupSummary;
  warnings?: string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const fail = (error: string): BackupParseResult => ({ ok: false, error });

/** Build a backup object from the live save data. */
export function createBackup(input: { career: CareerData; settings?: Settings; stats?: GameStats; setups?: CarSetups; now?: number }): CareerBackup {
  const now = input.now ?? Date.now();
  const career: CareerData = { ...input.career, version: CAREER_VERSION, level: levelForXp(input.career.xp) };
  return {
    app: BACKUP_APP,
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    gameVersion: NIVORUN_VERSION,
    exportedAt: new Date(now).toISOString(),
    career,
    settings: input.settings ? (JSON.parse(JSON.stringify(input.settings)) as Settings) : undefined,
    stats: input.stats ? (JSON.parse(JSON.stringify(input.stats)) as GameStats) : undefined,
    setups: input.setups ? (JSON.parse(JSON.stringify(input.setups)) as CarSetups) : undefined,
  };
}

export const serializeBackup = (backup: CareerBackup): string => JSON.stringify(backup, null, 2);

/** File name for a downloaded backup, e.g. nivorun-backup-20270101-153000.json (UTC). */
export function backupFilename(now = Date.now()): string {
  const iso = new Date(now).toISOString();
  return `nivorun-backup-${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 19).replace(/:/g, '')}.json`;
}

export function summarizeBackup(backup: Pick<CareerBackup, 'career' | 'settings' | 'stats' | 'setups' | 'exportedAt' | 'gameVersion'>): BackupSummary {
  const c = backup.career;
  const recs = Object.values(c.events);
  return {
    level: levelForXp(c.xp),
    xp: c.xp,
    eventsCompleted: recs.filter((r) => r.completed).length,
    eventsPlayed: recs.filter((r) => r.runs > 0).length,
    historyRuns: Array.isArray(c.history) ? c.history.length : 0,
    raceStarts: c.stats.starts,
    raceFinishes: c.stats.finishes,
    wins: c.stats.wins,
    bestPosition: c.stats.bestPosition,
    hasSettings: !!backup.settings,
    hasStats: !!backup.stats,
    hasSetups: !!backup.setups,
    exportedAt: backup.exportedAt,
    gameVersion: backup.gameVersion ?? null,
  };
}

/**
 * Parse and validate backup text. Pure: touches no storage. Accepts the wrapped 6.1 format and
 * legacy 6.0 career documents; rejects everything else with a human-readable reason.
 */
export function parseBackup(text: string): BackupParseResult {
  if (typeof text !== 'string' || text.trim().length === 0) return fail('The file is empty.');
  if (text.length > BACKUP_MAX_CHARS) return fail('The file is too large to be a NIVORUN backup.');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail('The file is not valid JSON. Choose a NIVORUN backup file.');
  }
  if (!isRecord(raw)) return fail('The backup must be a JSON object.');

  const warnings: string[] = [];
  let legacy = false;
  let careerRaw: unknown;
  let settingsRaw: unknown;
  let statsRaw: unknown;
  let setupsRaw: unknown;
  let exportedAt = '';
  let gameVersion: string | null = null;

  if (raw.app === BACKUP_APP && raw.kind === BACKUP_KIND) {
    const v = raw.version;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) return fail('The backup version is missing or invalid.');
    if (v > BACKUP_VERSION) {
      return fail(`This backup was made by a newer version of NIVORUN (format ${v}). Update the game and try again.`);
    }
    careerRaw = raw.career;
    settingsRaw = raw.settings;
    statsRaw = raw.stats;
    setupsRaw = raw.setups;
    exportedAt = typeof raw.exportedAt === 'string' ? raw.exportedAt.slice(0, 40) : '';
    gameVersion = typeof raw.gameVersion === 'string' ? raw.gameVersion.slice(0, 20) : null;
    if (v < BACKUP_VERSION) warnings.push('Older backup format: mixed in with the current save.');
  } else if ('xp' in raw || 'events' in raw) {
    // 6.0 career document (or older v0 `{ xp, events }` save) saved without the backup wrapper.
    legacy = true;
    careerRaw = raw;
    warnings.push('Legacy career file: only career progress was restored.');
  } else {
    return fail('This file is not a NIVORUN backup.');
  }

  if (!isRecord(careerRaw)) return fail('The backup does not contain career data.');
  if (typeof careerRaw.xp !== 'number' || !Number.isFinite(careerRaw.xp) || careerRaw.xp < 0 || careerRaw.xp > 1e9) {
    return fail('The career XP value is invalid.');
  }
  if (!isRecord(careerRaw.events)) return fail('The career event list is damaged.');
  if (careerRaw.stats !== undefined && !isRecord(careerRaw.stats)) return fail('The career statistics are damaged.');
  if (careerRaw.version !== undefined && (typeof careerRaw.version !== 'number' || !Number.isFinite(careerRaw.version))) {
    warnings.push('Unknown career version: migrated conservatively.');
  }
  const career = migrateCareer(careerRaw);
  if (careerRaw.version !== CAREER_VERSION) warnings.push('Old save format migrated to the current version.');

  let settings: Settings | undefined;
  if (settingsRaw !== undefined) {
    if (!isRecord(settingsRaw)) return fail('The settings section of the backup is damaged.');
    settings = sanitizeSettings(settingsRaw);
  }
  let stats: GameStats | undefined;
  if (statsRaw !== undefined) {
    if (!isRecord(statsRaw)) return fail('The statistics section of the backup is damaged.');
    stats = sanitizeStats(statsRaw);
  }
  let setups: CarSetups | undefined;
  if (setupsRaw !== undefined) {
    if (!isRecord(setupsRaw)) return fail('The car setup section of the backup is damaged.');
    setups = sanitizeSetups(setupsRaw);
  }

  const backup: CareerBackup = {
    app: BACKUP_APP, kind: BACKUP_KIND, version: BACKUP_VERSION,
    gameVersion: gameVersion ?? undefined, exportedAt, career, settings, stats, setups,
  };
  return { ok: true, backup, summary: summarizeBackup(backup), warnings, legacy };
}

const defaultStorage = (): Storage | null => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
};

/**
 * Validate and apply a backup. Writes career (always), settings and statistics (when present) to
 * storage. Existing data is kept unchanged if validation fails or a storage write fails.
 */
export function importBackup(text: string, storage: Storage | null = defaultStorage()): BackupImportResult {
  const parsed = parseBackup(text);
  if (!parsed.ok) return { ok: false, message: parsed.error };
  if (!storage) return { ok: false, message: 'Browser storage is not available. The backup was not imported.' };

  const keys = [CAREER_STORAGE_KEY, SETTINGS_KEY, STATS_KEY, SETUPS_KEY];
  const before = new Map<string, string | null>();
  try {
    for (const k of keys) before.set(k, storage.getItem(k));
  } catch {
    return { ok: false, message: 'Browser storage could not be read. The backup was not imported.' };
  }
  try {
    const career = { ...parsed.backup.career, version: CAREER_VERSION, level: levelForXp(parsed.backup.career.xp) };
    storage.setItem(CAREER_STORAGE_KEY, JSON.stringify(career));
    if (parsed.backup.settings) storage.setItem(SETTINGS_KEY, JSON.stringify(parsed.backup.settings));
    if (parsed.backup.stats) storage.setItem(STATS_KEY, JSON.stringify(parsed.backup.stats));
    if (parsed.backup.setups) storage.setItem(SETUPS_KEY, JSON.stringify(parsed.backup.setups));
  } catch {
    // Roll back whatever was written so the existing save is preserved.
    try {
      for (const k of keys) {
        const prev = before.get(k) ?? null;
        if (prev === null) storage.removeItem(k); else storage.setItem(k, prev);
      }
    } catch {
      // Storage is completely blocked; nothing more can be done here.
    }
    return { ok: false, message: 'Browser storage is full or blocked. Your existing save was kept.' };
  }

  const s = parsed.summary;
  const done = `Level ${s.level} · ${s.xp} XP · ${s.eventsCompleted} of ${EVENT_ORDER.length} events completed`;
  const extra = parsed.backup.settings ? (parsed.backup.setups ? ' Settings and car setups restored.' : ' Settings restored.') : (parsed.backup.setups ? ' Car setups restored.' : '');
  return { ok: true, message: `Backup restored: ${done}.${extra}`, summary: s, warnings: parsed.warnings };
}
