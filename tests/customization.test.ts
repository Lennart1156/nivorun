import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  DEFAULT_CUSTOMIZATION, CUSTOM_PAINTS, EXHAUST_PROFILE, HEADLIGHT_PROFILE, PLATE_TEXTS, TINT_PROFILE,
  configStats, isValidHexColor, sanitizeCustomization, type CustomizationState,
} from '../src/config/customization';
import { defaultCarConfigs, defaultStats, loadCarConfigs, loadStats, saveCarConfigs, type CarConfigs } from '../src/core/Settings';
import { getVehicle } from '../src/config/vehicles';
import { applyRunResult } from '../src/core/EngineEvents';
import { CHECKPOINT_COUNT, MODE_INFO, type GameMode, type RunResult } from '../src/game/GameSession';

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

afterEach(() => vi.unstubAllGlobals());

const result = (patch: Partial<RunResult>): RunResult => ({
  mode: 'free', vehicleId: 'vargen-r7', weather: 'overcast', time: 100, splits: [], distanceM: 1700, topSpeedKmh: 150,
  score: 0, bestCombo: 0, driftCount: 0, driftDistance: 0, bestChain: 0, gates: 0, timeLeft: 0,
  finished: true, reason: 'ended', ...patch,
});

describe('NIVORUN 5.1 customisation catalogue', () => {
  it('sanitises missing, unknown and malformed fields back to safe defaults', () => {
    expect(sanitizeCustomization(undefined)).toEqual(DEFAULT_CUSTOMIZATION);
    expect(sanitizeCustomization({ spoiler: 'rocket', tint: 42, customColor: '#zzzzzz', exhaust: null })).toEqual(DEFAULT_CUSTOMIZATION);
    expect(sanitizeCustomization({ customColor: '#A1B2C3', spoiler: 'rally', exhaust: 'quad', underglow: 'violet', plate: 'winter' })).toEqual({
      customColor: '#a1b2c3', spoiler: 'rally', splitter: 'stock', skirts: 'stock', diffuser: 'stock',
      exhaust: 'quad', tint: 'clear', headlights: 'stock', underglow: 'violet', plate: 'winter',
    });
    expect(isValidHexColor('#12abEF')).toBe(true);
    expect(isValidHexColor('12abEF')).toBe(false);
    expect(isValidHexColor(null)).toBe(false);
  });

  it('offers real 3D option lines, colour swatches and consistent audio/light/glass/plate profiles', () => {
    expect(CUSTOM_PAINTS.length).toBeGreaterThanOrEqual(8);
    for (const p of CUSTOM_PAINTS) expect(isValidHexColor(p.hex)).toBe(true);
    expect(Object.keys(EXHAUST_PROFILE)).toEqual(['single', 'twin', 'quad', 'center']);
    expect(EXHAUST_PROFILE.quad.tone).toBeGreaterThan(EXHAUST_PROFILE.single.tone);
    expect(EXHAUST_PROFILE.quad.pop).toBeGreaterThan(EXHAUST_PROFILE.single.pop);
    expect(HEADLIGHT_PROFILE.xenon.power).toBeGreaterThan(HEADLIGHT_PROFILE.amber.power);
    expect(TINT_PROFILE.limo.opacity).toBeGreaterThan(TINT_PROFILE.clear.opacity);
    expect(new Set(Object.values(PLATE_TEXTS)).size).toBe(4);
    expect(HEADLIGHT_PROFILE[defaultCarConfigs()['vargen-r7'].headlights].name).toBe('Halogen');
  });

  it('persists every customisation field through localStorage round-trip', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    const cfgs: CarConfigs = defaultCarConfigs();
    const tuned: CustomizationState = {
      customColor: '#1b69c9', spoiler: 'wing', splitter: 'rally', skirts: 'aero', diffuser: 'street',
      exhaust: 'center', tint: 'limo', headlights: 'xenon', underglow: 'ice', plate: 'rally',
    };
    cfgs['vargen-r7'] = { ...cfgs['vargen-r7'], ...tuned };
    saveCarConfigs(cfgs);
    const loaded = loadCarConfigs();
    expect(loaded['vargen-r7']).toMatchObject(tuned);
    expect(loaded['vargen-r7'].color).toBe(cfgs['vargen-r7'].color);
    expect(loaded['fjelldal-240']).toMatchObject(DEFAULT_CUSTOMIZATION);
  });

  it('keeps old stored configs (no 5.1 fields) valid with defaults', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    const base = defaultCarConfigs()['vargen-r7'];
    localStorage.setItem('nivorun.cars.v1', JSON.stringify({
      'vargen-r7': { color: base.color, finish: base.finish, wheelStyle: base.wheelStyle, wheelColor: base.wheelColor },
    }));
    const loaded = loadCarConfigs();
    // Values from older saves survive; every 5.1 field falls back to its default.
    expect(loaded['vargen-r7'].color).toBe(base.color);
    expect(loaded['vargen-r7'].wheelStyle).toBe(base.wheelStyle);
    expect(loaded['vargen-r7']).toMatchObject(DEFAULT_CUSTOMIZATION);
    expect(loaded['fjelldal-240']).toMatchObject(DEFAULT_CUSTOMIZATION);
  });

  it('configStats previews aero grip/stability/downforce without touching engine power', () => {
    const spec = getVehicle('vargen-r7');
    const stock = configStats(spec, DEFAULT_CUSTOMIZATION);
    const full: CustomizationState = {
      ...DEFAULT_CUSTOMIZATION, spoiler: 'rally', splitter: 'rally', skirts: 'rally', diffuser: 'rally',
    };
    const aero = configStats(spec, full);
    expect(aero.power).toBe(stock.power);
    expect(aero.grip).toBeGreaterThanOrEqual(stock.grip);
    expect(aero.stability).toBeGreaterThan(stock.stability);
    expect(aero.downforcePct).toBe(23);
    expect(spec.stats.grip).toBe(stock.grip);
  });

  it('records Time Trial best laps only on clean finishes and keeps the fastest time', () => {
    const st = defaultStats();
    const first = applyRunResult(st, result({ mode: 'timetrial', time: 132.5, reason: 'finish' }));
    expect(first).toEqual({ record: true, prev: null });
    expect(st.timetrialBest).toBeCloseTo(132.5, 6);
    const slower = applyRunResult(st, result({ mode: 'timetrial', time: 140.2, reason: 'finish' }));
    expect(slower.record).toBe(false);
    expect(slower.prev).toBeCloseTo(132.5, 6);
    const aborted = applyRunResult(st, result({ mode: 'timetrial', time: 50, reason: 'ended' }));
    expect(aborted.record).toBe(false);
    expect(st.timetrialBest).toBeCloseTo(132.5, 6);
    const faster = applyRunResult(st, result({ mode: 'timetrial', time: 128.05, reason: 'finish' }));
    expect(faster.record).toBe(true);
    expect(faster.prev).toBeCloseTo(132.5, 6);
    expect(st.timetrialBest).toBeCloseTo(128.05, 6);
  });

  it('records Checkpoint Challenge best gate counts and keeps the old record on weaker runs', () => {
    const st = defaultStats();
    const first = applyRunResult(st, result({ mode: 'checkpoint', gates: 3, reason: 'time' }));
    expect(first.record).toBe(true);
    expect(st.checkpointBest).toBe(3);
    expect(applyRunResult(st, result({ mode: 'checkpoint', gates: 2, reason: 'time' })).record).toBe(false);
    const better = applyRunResult(st, result({ mode: 'checkpoint', gates: 5, reason: 'finish' }));
    expect(better.record).toBe(true);
    expect(better.prev).toBe(3);
    expect(st.checkpointBest).toBe(5);
    expect(st.endlessBest).toBe(0);
  });

  it('lists six working modes with clear objectives and a checkpoint count for the pass', () => {
    const modes: GameMode[] = ['sprint', 'timetrial', 'checkpoint', 'endless', 'drift', 'free'];
    for (const m of modes) {
      expect(MODE_INFO[m]).toBeDefined();
      expect(MODE_INFO[m].id).toBe(m);
      expect(MODE_INFO[m].description.length).toBeGreaterThan(20);
    }
    expect(MODE_INFO.endless.name).toBe('Distance Challenge');
    expect(CHECKPOINT_COUNT).toBeGreaterThanOrEqual(5);
    expect(CHECKPOINT_COUNT).toBeLessThanOrEqual(9);
  });

  it('loads legacy stats files that lack the 5.1 records', () => {
    const storage = memoryStorage();
    storage.setItem('nivorun.stats.v1', JSON.stringify({
      sprintBest: 100.5, sprintBestWeather: 'clear', endlessBest: 4000, driftBest: 900,
      totalDistanceKm: 5, topSpeedKmh: 160, totalDrifts: 2, runs: 4, lastUpdated: 1700000000000,
    }));
    vi.stubGlobal('localStorage', storage);
    const s = loadStats();
    expect(s.timetrialBest).toBeNull();
    expect(s.checkpointBest).toBe(0);
    expect(s.sprintBest).toBeCloseTo(100.5, 6);
  });
});
