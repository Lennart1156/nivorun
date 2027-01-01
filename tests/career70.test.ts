import { describe, it, expect, vi } from 'vitest';
import {
  CAREER_HISTORY_MAX, CAREER_VERSION, applyCareerResult, defaultCareer, isVehicleUnlocked, levelForXp, migrateCareer,
  saveCareer, loadCareer, vehicleUnlockLevel,
} from '../src/game/Career';
import { EVENTS, EVENT_ORDER, evaluateEvent, eventUnlocked } from '../src/game/Events';
import { VEHICLES, getVehicle } from '../src/config/vehicles';
import { REGIONS } from '../src/config/regions';
import { createBackup, importBackup, parseBackup, serializeBackup, BACKUP_VERSION } from '../src/game/Backup';
import { SETUPS_KEY, defaultSetups, defaultSetup, type CarSetup } from '../src/config/tuning';

const setupWith = (patch: Partial<CarSetup>): CarSetup => ({ ...defaultSetup(), ...patch });

const memoryStorage = (): Storage => {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; }, clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null), key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => { map.delete(k); }, setItem: (k: string, v: string) => { map.set(k, String(v)); },
  } as Storage;
};

describe('NIVORUN 7.0 World Tour events', () => {
  it('adds six World Tour events, one per new region, with real unlock levels and rewards', () => {
    const tour = EVENT_ORDER.slice(6);
    expect(tour).toHaveLength(6);
    expect(new Set(tour.map((id) => EVENTS[id].region))).toEqual(new Set(['touge', 'autobahn', 'port', 'forest', 'coast', 'city']));
    for (const id of EVENT_ORDER) {
      const ev = EVENTS[id];
      expect(ev.xp).toBeGreaterThan(0);
      expect(ev.objective.length).toBeGreaterThan(5);
      expect(() => REGIONS[ev.region]).not.toThrow();
      expect(REGIONS[ev.region]).toBeTruthy();
    }
    expect(EVENTS.touge_sprint.region).toBe('touge');
    expect(EVENTS.touge_sprint.weather).toBe('golden_hour');
    expect(EVENTS.coast_storm.weather).toBe('rain');
    expect(EVENTS.city_night.weather).toBe('night');
    expect(EVENTS.forest_endurance.mode).toBe('endless');
    expect(EVENTS.forest_endurance.distanceM).toBe(4500);
    expect(EVENTS.autobahn_attack.mode).toBe('timetrial');
    expect(EVENTS.short_sprint.region).toBe('kaldvik');
  });

  it('unlocks events by driver level and pays out through applyCareerResult', () => {
    const career = defaultCareer();
    expect(eventUnlocked(EVENTS.short_sprint, career)).toBe(true);
    expect(eventUnlocked(EVENTS.touge_sprint, career)).toBe(false);
    career.xp = 1500; // level 5
    expect(eventUnlocked(EVENTS.touge_sprint, career)).toBe(true);
    expect(eventUnlocked(EVENTS.city_night, career)).toBe(true);
    const ev = EVENTS.port_sprint;
    const result = { mode: 'sprint', vehicleId: 'vargen-r7', weather: 'overcast', time: 70, splits: [], distanceM: 1000, topSpeedKmh: 160, score: 0, bestCombo: 0, driftCount: 0, driftDistance: 0, bestChain: 0, gates: 0, timeLeft: 0, finished: true, reason: 'finish' as const, race: true, eventId: ev.id, position: 2, totalRacers: 6 };
    const evaluation = evaluateEvent(ev, result);
    expect(evaluation.completed).toBe(true);
    const out = applyCareerResult(career, ev.id, result, evaluation, 1_700_000_000_000, 'vargen-r7');
    expect(out.completed).toBe(true);
    expect(out.xpGained).toBe(ev.xp);
    expect(career.history[0]).toMatchObject({ eventId: ev.id, completed: true, position: 2, vehicleId: 'vargen-r7', xpGained: ev.xp });
  });

  it('records event history newest-first and caps it at CAREER_HISTORY_MAX', () => {
    const career = defaultCareer();
    const result = { mode: 'sprint', vehicleId: 'vargen-r7', weather: 'overcast', time: 70, splits: [], distanceM: 1000, topSpeedKmh: 160, score: 0, bestCombo: 0, driftCount: 0, driftDistance: 0, bestChain: 0, gates: 0, timeLeft: 0, finished: true, reason: 'finish' as const, race: true, eventId: 'short_sprint', position: 3, totalRacers: 6 };
    for (let i = 0; i < CAREER_HISTORY_MAX + 5; i++) {
      applyCareerResult(career, 'short_sprint', { ...result, time: 70 + i }, evaluateEvent(EVENTS.short_sprint, result), 1000 + i, 'vargen-r7');
    }
    expect(career.history).toHaveLength(CAREER_HISTORY_MAX);
    expect(career.history[0].at).toBe(1000 + CAREER_HISTORY_MAX + 4);
    expect(career.history[0].time).toBe(70 + CAREER_HISTORY_MAX + 4);
    expect(career.history[CAREER_HISTORY_MAX - 1].at).toBe(1005);
    // Invalid runs never enter the history.
    const before = career.history.length;
    applyCareerResult(career, 'short_sprint', { ...result, finished: false, reason: 'ended' }, evaluateEvent(EVENTS.short_sprint, result), 9999, 'vargen-r7');
    expect(career.history.length).toBe(before);
    expect(career.history.length).toBe(CAREER_HISTORY_MAX);
  });

  it('migrates career v1 saves to v2 with an empty history and keeps all progress', () => {
    const v1 = {
      version: 1, xp: 1650, level: 5,
      stats: { starts: 12, finishes: 9, wins: 2, podiums: 5, bestPosition: 1 },
      events: { short_sprint: { runs: 4, completed: true, bestTime: 95.42, bestPosition: 1, bestScore: 0, bestXp: 220, lastPlayed: 1700000000000 } },
      updatedAt: 1700000700000,
    };
    const migrated = migrateCareer(v1);
    expect(migrated.version).toBe(CAREER_VERSION);
    expect(migrated.xp).toBe(1650);
    expect(migrated.level).toBe(levelForXp(1650));
    expect(migrated.migratedFrom).toBe('career.v1');
    expect(migrated.history).toEqual([]);
    expect(migrated.events.short_sprint.completed).toBe(true);
    expect(migrated.stats.finishes).toBe(9);
    // Sanitising corrupted history entries: unknown fields are ignored, bad rows dropped.
    const dirty = migrateCareer({
      version: 2, xp: 500, events: {},
      history: [
        { eventId: 'short_sprint', at: 2000, completed: true, position: 1, time: 90, score: 0, vehicleId: 'vargen-r7', xpGained: 220, evil: 'x' },
        { eventId: '', at: 1000 }, 'garbage', { at: 5 }, { eventId: 'night_race', at: -5, position: 'first', time: -3, score: -4, xpGained: -10 },
      ],
    });
    expect(dirty.history).toHaveLength(2);
    expect(dirty.history[0]).not.toHaveProperty('evil');
    expect(dirty.history[1]).toMatchObject({ eventId: 'night_race', at: 0, position: null, time: 0, score: 0, xpGained: 0, completed: false });
    expect(migrateCareer({ version: 2, xp: 100, events: {}, history: 'oops' }).history).toEqual([]);
  });

  it('unlocks cars by driver level without changing stock cars', () => {
    expect(VEHICLES).toHaveLength(4);
    expect(VEHICLES.slice(0, 3).every((v) => vehicleUnlockLevel(v) === 1)).toBe(true);
    const gt = getVehicle('nordlys-gt6');
    expect(gt.unlockLevel).toBe(5);
    expect(gt.drivetrain).toBe('AWD');
    const career = defaultCareer();
    expect(isVehicleUnlocked(gt.unlockLevel, career)).toBe(false);
    expect(isVehicleUnlocked(getVehicle('vargen-r7').unlockLevel, career)).toBe(true);
    career.xp = 1500;
    expect(isVehicleUnlocked(gt.unlockLevel, career)).toBe(true);
    const c = defaultCareer();
    c.xp = 1500;
    expect(eventUnlocked(EVENTS.city_night, c)).toBe(true);
  });

  it('round-trips v2 career history through save and backup including setups', () => {
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);
    const c = defaultCareer();
    const result = { mode: 'drift', vehicleId: 'nordkapp-s', weather: 'clear', time: 90, splits: [], distanceM: 0, topSpeedKmh: 80, score: 16250, bestCombo: 3000, driftCount: 4, driftDistance: 900, bestChain: 5, gates: 0, timeLeft: 0, finished: true, reason: 'time' as const };
    applyCareerResult(c, 'drift_competition', result, evaluateEvent(EVENTS.drift_competition, result), 123456789, 'nordkapp-s');
    saveCareer(c);
    expect(loadCareer().history).toHaveLength(1);
    expect(loadCareer().history[0]).toMatchObject({ eventId: 'drift_competition', score: 16250, completed: true });

    const setups = defaultSetups();
    setups['nordkapp-s'] = setupWith({ tyres: 'sport', finalDrive: 'short' });
    const doc = createBackup({ career: c, setups, now: 1700000000000 });
    expect(doc.version).toBe(BACKUP_VERSION);
    expect(doc.setups?.['nordkapp-s'].tyres).toBe('sport');
    const text = serializeBackup(doc);
    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.summary.historyRuns).toBe(1);
      expect(parsed.summary.hasSetups).toBe(true);
      expect(parsed.backup.setups?.['nordkapp-s'].finalDrive).toBe('short');
    }
    const res = importBackup(text, store);
    expect(res.ok).toBe(true);
    expect(store.getItem(SETUPS_KEY)).toContain('short');
    expect(loadCareer().history[0].score).toBe(16250);
    // Format 1 backups from 6.1 still import and migrate.
    const old = { app: 'NIVORUN', kind: 'career-backup', version: 1, career: { version: 1, xp: 600, level: 3, stats: { starts: 2, finishes: 2, wins: 1, podiums: 2, bestPosition: 1 }, events: { short_sprint: { runs: 1, completed: true, bestTime: 88, bestPosition: 1, bestScore: 0, bestXp: 220, lastPlayed: 1 } }, updatedAt: 1 } };
    const parsedOld = parseBackup(JSON.stringify(old));
    expect(parsedOld.ok).toBe(true);
    if (parsedOld.ok) {
      expect(parsedOld.backup.career.version).toBe(2);
      expect(parsedOld.backup.career.history).toEqual([]);
      expect(parsedOld.warnings.length).toBeGreaterThan(0);
    }
    // Damaged setups section is rejected before anything is written.
    const damaged = JSON.parse(text);
    damaged.setups = 'nope';
    const bad = importBackup(JSON.stringify(damaged), store);
    expect(bad.ok).toBe(false);
    expect(loadCareer().history[0].score).toBe(16250);
    vi.unstubAllGlobals();
  });
});
