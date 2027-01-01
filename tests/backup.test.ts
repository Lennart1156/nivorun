import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  BACKUP_APP, BACKUP_KIND, BACKUP_VERSION, BACKUP_MAX_CHARS, backupFilename, createBackup, importBackup, parseBackup,
  serializeBackup, summarizeBackup,
} from '../src/game/Backup';
import { CAREER_STORAGE_KEY, defaultCareer, type CareerData } from '../src/game/Career';
import { SETTINGS_KEY, STATS_KEY, defaultSettings, defaultStats } from '../src/core/Settings';

afterEach(() => vi.unstubAllGlobals());

const memoryStorage = (): Storage => {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
  } as Storage;
};

const sampleCareer = (): CareerData => ({
  version: 2,
  xp: 1650,
  level: 5,
  stats: { starts: 12, finishes: 9, wins: 2, podiums: 5, bestPosition: 1 },
  events: {
    short_sprint: { runs: 4, completed: true, bestTime: 95.42, bestPosition: 1, bestScore: 0, bestXp: 220, lastPlayed: 1700000000000 },
    long_distance: { runs: 2, completed: true, bestTime: 181.9, bestPosition: 2, bestScore: 0, bestXp: 320, lastPlayed: 1700000500000 },
    drift_competition: { runs: 1, completed: false, bestTime: null, bestPosition: null, bestScore: 8200, bestXp: 0, lastPlayed: 1700000600000 },
  },
  history: [],
  updatedAt: 1700000700000,
});

const sampleBackupText = (): string => {
  const settings = defaultSettings();
  settings.game.driverName = 'BIRGER';
  settings.game.difficulty = 'hard';
  settings.audio.master = 0.42;
  const stats = { ...defaultStats(), sprintBest: 95.42, sprintBestWeather: 'winter_day', endlessBest: 3120, runs: 17 };
  return serializeBackup(createBackup({ career: sampleCareer(), settings, stats, now: Date.UTC(2027, 0, 1, 12, 0, 0) }));
};

describe('career backup export', () => {
  it('creates a versioned, readable JSON backup with career, settings and stats', () => {
    const text = sampleBackupText();
    const doc = JSON.parse(text);
    expect(doc.app).toBe(BACKUP_APP);
    expect(doc.kind).toBe(BACKUP_KIND);
    expect(doc.version).toBe(BACKUP_VERSION);
    expect(doc.exportedAt).toBe('2027-01-01T12:00:00.000Z');
    expect(doc.gameVersion).toBe('7.0.0');
    expect(doc.career.xp).toBe(1650);
    expect(doc.settings.game.driverName).toBe('BIRGER');
    expect(doc.stats.sprintBest).toBe(95.42);
    // Round-trips through the parser.
    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.legacy).toBe(false);
    expect(parsed.summary.level).toBe(5);
    expect(parsed.summary.eventsCompleted).toBe(2);
    expect(parsed.summary.eventsPlayed).toBe(3);
    expect(parsed.summary.raceStarts).toBe(12);
    expect(parsed.summary.hasSettings).toBe(true);
    expect(parsed.summary.hasStats).toBe(true);
    expect(parsed.backup.career.events.short_sprint.bestTime).toBe(95.42);
  });

  it('builds a timestamped file name', () => {
    expect(backupFilename(Date.UTC(2027, 0, 2, 3, 4, 5))).toBe('nivorun-backup-20270102-030405.json');
  });

  it('summary counts only completed events', () => {
    const b = createBackup({ career: sampleCareer() });
    const s = summarizeBackup(b);
    expect(s.eventsCompleted).toBe(2);
    expect(s.eventsPlayed).toBe(3);
    expect(s.hasSettings).toBe(false);
    expect(s.hasStats).toBe(false);
  });
});

describe('career backup validation', () => {
  const invalidCases: Array<[string, string, RegExp]> = [
    ['empty file', '   ', /empty/i],
    ['invalid JSON', '{"app": "NIVORUN", ', /not valid JSON/i],
    ['JSON array', '[1,2,3]', /JSON object/i],
    ['unrelated JSON', '{"hello":"world"}', /not a NIVORUN backup/i],
    ['wrong app', '{"app":"OTHER","kind":"career-backup","version":1,"career":{"xp":0,"events":{}}}', /not a NIVORUN backup/i],
    ['future format', JSON.stringify({ app: BACKUP_APP, kind: BACKUP_KIND, version: 3, career: { xp: 0, events: {} } }), /newer version/i],
    ['missing version', JSON.stringify({ app: BACKUP_APP, kind: BACKUP_KIND, career: { xp: 0, events: {} } }), /version is missing/i],
    ['missing career', JSON.stringify({ app: BACKUP_APP, kind: BACKUP_KIND, version: 1 }), /does not contain career/i],
    ['career is a string', JSON.stringify({ app: BACKUP_APP, kind: BACKUP_KIND, version: 1, career: 'oops' }), /does not contain career/i],
    ['negative XP', JSON.stringify({ app: BACKUP_APP, kind: BACKUP_KIND, version: 1, career: { xp: -5, events: {} } }), /XP value is invalid/i],
    ['text XP', JSON.stringify({ app: BACKUP_APP, kind: BACKUP_KIND, version: 1, career: { xp: 'lots', events: {} } }), /XP value is invalid/i],
    ['missing events', JSON.stringify({ app: BACKUP_APP, kind: BACKUP_KIND, version: 1, career: { xp: 10 } }), /event list is damaged/i],
    ['events array', JSON.stringify({ app: BACKUP_APP, kind: BACKUP_KIND, version: 1, career: { xp: 10, events: [] } }), /event list is damaged/i],
    ['career stats string', JSON.stringify({ app: BACKUP_APP, kind: BACKUP_KIND, version: 1, career: { xp: 10, events: {}, stats: 3 } }), /statistics are damaged/i],
    ['settings string', JSON.stringify({ app: BACKUP_APP, kind: BACKUP_KIND, version: 1, career: { xp: 10, events: {} }, settings: 'x' }), /settings section/i],
    ['stats array', JSON.stringify({ app: BACKUP_APP, kind: BACKUP_KIND, version: 1, career: { xp: 10, events: {} }, stats: [] }), /statistics section/i],
  ];
  for (const [name, text, pattern] of invalidCases) {
    it(`rejects ${name}`, () => {
      const res = parseBackup(text);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toMatch(pattern);
    });
  }

  it('rejects oversized files before parsing', () => {
    const huge = '{' + 'x'.repeat(BACKUP_MAX_CHARS);
    const res = parseBackup(huge);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/too large/i);
  });

  it('migrates a legacy 6.0 career document without the backup wrapper', () => {
    const legacy = JSON.parse(sampleBackupText()).career;
    const res = parseBackup(JSON.stringify(legacy));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.legacy).toBe(true);
    expect(res.warnings.join(' ')).toMatch(/legacy/i);
    expect(res.backup.career.xp).toBe(1650);
    expect(res.summary.eventsCompleted).toBe(2);
  });

  it('migrates the older v0 { xp, events } career shape', () => {
    const res = parseBackup(JSON.stringify({ version: 0, xp: 400, events: { short_sprint: { runs: 2, completed: true, bestTime: 101.2, bestPosition: 3 } } }));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.backup.career.xp).toBe(400);
    expect(res.backup.career.events.short_sprint.bestTime).toBe(101.2);
    expect(res.backup.career.level).toBe(2); // 400 XP reaches level 2 (250 XP) but not level 3 (550 XP)
    expect(res.warnings.join(' ')).toMatch(/legacy/i);
  });

  it('sanitises out-of-range settings and damaged statistics in a backup', () => {
    const doc = JSON.parse(sampleBackupText());
    doc.settings.audio.master = 42;
    doc.settings.graphics.shadowSize = 999;
    doc.settings.game.difficulty = 'nightmare';
    doc.settings.game.weather = 'lava';
    doc.stats.runs = -10;
    doc.stats.topSpeedKmh = 'fast';
    const res = parseBackup(JSON.stringify(doc));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const s = res.backup.settings!;
    expect(s.audio.master).toBe(1);
    expect([512, 1024, 2048, 4096]).toContain(s.graphics.shadowSize);
    expect(s.game.difficulty).toBe('medium');
    expect(s.game.weather).toBe('winter_day');
    const st = res.backup.stats!;
    expect(st.runs).toBe(0);
    expect(st.topSpeedKmh).toBe(0);
    expect(st.sprintBest).toBe(95.42);
  });

  it('ignores prototype-polluting event keys and never runs code', () => {
    const evil = '{"version":1,"xp":10,"events":{"__proto__":{"completed":true,"runs":99},"constructor":{"runs":1},"short_sprint":{"runs":1,"completed":true,"bestTime":90}}}';
    const res = parseBackup(evil);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(Object.getPrototypeOf(res.backup.career.events)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).runs).toBeUndefined();
    expect(Object.keys(res.backup.career.events)).toEqual(['short_sprint']);
  });

  it('does not accept a settings string containing code as anything but text', () => {
    const doc = JSON.parse(sampleBackupText());
    doc.settings.game.driverName = '(()=>{globalThis.__pwned=true})()';
    const res = parseBackup(JSON.stringify(doc));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect((globalThis as { __pwned?: boolean }).__pwned).toBeUndefined();
    expect(res.backup.settings!.game.driverName.length).toBeLessThanOrEqual(14);
  });
});

describe('career backup import', () => {
  it('writes the validated career, settings and stats to storage', () => {
    const storage = memoryStorage();
    storage.setItem(CAREER_STORAGE_KEY, JSON.stringify(defaultCareer()));
    const res = importBackup(sampleBackupText(), storage);
    expect(res.ok).toBe(true);
    expect(res.message).toMatch(/Backup restored: Level 5/);
    expect(res.message).toMatch(/1650 XP/);
    expect(res.message).toMatch(/Settings restored/);
    const career = JSON.parse(storage.getItem(CAREER_STORAGE_KEY)!);
    expect(career.xp).toBe(1650);
    expect(career.level).toBe(5);
    expect(career.events.long_distance.bestPosition).toBe(2);
    const settings = JSON.parse(storage.getItem(SETTINGS_KEY)!);
    expect(settings.game.driverName).toBe('BIRGER');
    expect(settings.game.difficulty).toBe('hard');
    const stats = JSON.parse(storage.getItem(STATS_KEY)!);
    expect(stats.sprintBest).toBe(95.42);
  });

  it('keeps the existing save when the file is invalid', () => {
    const storage = memoryStorage();
    const before = JSON.stringify(sampleCareer());
    storage.setItem(CAREER_STORAGE_KEY, before);
    storage.setItem(SETTINGS_KEY, '{"keep":true}');
    const res = importBackup('{"app":"NIVORUN","kind":"career-backup","version":1,"career":{"xp":-1,"events":{}}}', storage);
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/XP value is invalid/i);
    expect(storage.getItem(CAREER_STORAGE_KEY)).toBe(before);
    expect(storage.getItem(SETTINGS_KEY)).toBe('{"keep":true}');
    expect(storage.getItem(STATS_KEY)).toBeNull();
  });

  it('restores the previous save if a storage write fails part-way', () => {
    const base = memoryStorage();
    const beforeCareer = JSON.stringify(defaultCareer());
    base.setItem(CAREER_STORAGE_KEY, beforeCareer);
    base.setItem(SETTINGS_KEY, '{"old":1}');
    let writes = 0;
    const flaky = {
      get length() { return base.length; },
      clear: () => base.clear(),
      getItem: (k: string) => base.getItem(k),
      key: (i: number) => base.key(i),
      removeItem: (k: string) => base.removeItem(k),
      setItem: (k: string, v: string) => {
        writes += 1;
        if (writes === 2) throw new Error('QuotaExceededError');
        base.setItem(k, v);
      },
    } as Storage;
    const res = importBackup(sampleBackupText(), flaky);
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/existing save was kept/i);
    expect(base.getItem(CAREER_STORAGE_KEY)).toBe(beforeCareer);
    expect(base.getItem(SETTINGS_KEY)).toBe('{"old":1}');
    expect(base.getItem(STATS_KEY)).toBeNull();
  });

  it('imports a career-only backup without touching settings or stats', () => {
    const storage = memoryStorage();
    storage.setItem(SETTINGS_KEY, '{"keep":true}');
    storage.setItem(STATS_KEY, '{"runs":99}');
    const doc = createBackup({ career: sampleCareer() });
    const res = importBackup(serializeBackup(doc), storage);
    expect(res.ok).toBe(true);
    expect(storage.getItem(SETTINGS_KEY)).toBe('{"keep":true}');
    expect(storage.getItem(STATS_KEY)).toBe('{"runs":99}');
    expect(JSON.parse(storage.getItem(CAREER_STORAGE_KEY)!).xp).toBe(1650);
  });

  it('fails safely when storage is unavailable', () => {
    const res = importBackup(sampleBackupText(), null);
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/storage is not available/i);
  });
});
