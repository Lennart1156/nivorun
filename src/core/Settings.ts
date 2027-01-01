import { WEATHER_ORDER, type WeatherId } from '../config/weather';
import { VEHICLES, type PaintFinish } from '../config/vehicles';
import { DEFAULT_CUSTOMIZATION, sanitizeCustomization, type CustomizationState } from '../config/customization';
import { clamp } from './math';
import { isDifficultyId, type DifficultyId } from '../game/Difficulty';

export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra' | 'custom';
export type TextureQuality = 'low' | 'medium' | 'high';

export interface GraphicsSettings {
  preset: QualityPreset;
  shadows: boolean;
  shadowSize: 512 | 1024 | 2048 | 4096;
  reflections: number;
  antialias: boolean;
  renderScale: number;
  pixelRatioCap: number;
  textureQuality: TextureQuality;
  viewDistance: number;
  effects: number;
  bloom: boolean;
  motionBlur: boolean;
  colorGrading: boolean;
  adaptiveQuality: boolean;
  showFps: boolean;
}

export interface CameraSettings {
  distance: number;
  height: number;
  fov: number;
  shake: number;
  /** Cockpit seat offsets in metres (+seatZ moves the eye forward, +seatY up, +seatX right). */
  seatX: number;
  seatY: number;
  seatZ: number;
  /** Cockpit view tilt in radians (positive looks up). */
  tilt: number;
  /** Cockpit lens focal length, 35 mm full-frame equivalent. */
  focalMm: number;
  /** Radial barrel distortion strength (0 = none). */
  distortion: number;
  /** Vignette amount (0 = none). */
  vignette: number;
  /** Chromatic aberration strength (0 = off by default). */
  chromatic: number;
  /** Live side and rear-view mirrors (off saves GPU time). */
  mirrors: boolean;
}

export interface AudioSettings {
  master: number;
  engine: number;
  tires: number;
  wind: number;
  ambience: number;
  sfx: number;
  muted: boolean;
}

export type ActionName =
  | 'throttle'
  | 'brake'
  | 'left'
  | 'right'
  | 'handbrake'
  | 'shiftUp'
  | 'shiftDown'
  | 'camera'
  | 'reset'
  | 'pause'
  | 'lights'
  | 'fogLights'
  | 'wipers'
  | 'nitro';

export interface ControlSettings {
  bindings: Record<ActionName, string>;
  transmission: 'auto' | 'manual';
  steeringSensitivity: number;
  steeringDeadzone: number;
  touchControls: 'auto' | 'on' | 'off';
  vibration: boolean;
}

export interface GameSettings {
  weather: WeatherId;
  driverName: string;
  /** 6.0 AI difficulty: changes driver behaviour, never car physics. */
  difficulty: DifficultyId;
  /** 6.0 time-trial ghost playback toggle. */
  ghosts: boolean;
}

export interface Settings {
  graphics: GraphicsSettings;
  camera: CameraSettings;
  audio: AudioSettings;
  controls: ControlSettings;
  game: GameSettings;
}

export interface CarConfig extends CustomizationState {
  color: string;
  finish: PaintFinish;
  wheelStyle: string;
  wheelColor: string;
}

export type CarConfigs = Record<string, CarConfig>;

export interface GameStats {
  sprintBest: number | null;
  sprintBestWeather: string | null;
  /** Time Trial: fastest clean lap of Kaldvik Pass. */
  timetrialBest: number | null;
  /** Checkpoint Challenge: most gates cleared before the clock expired or the finish line. */
  checkpointBest: number;
  endlessBest: number;
  driftBest: number;
  totalDistanceKm: number;
  topSpeedKmh: number;
  totalDrifts: number;
  runs: number;
  lastUpdated: number;
}

export const QUALITY_PRESETS: Record<Exclude<QualityPreset, 'custom'>, GraphicsSettings> = {
  low: {
    preset: 'low', shadows: false, shadowSize: 512, reflections: 0.4, antialias: false, renderScale: 0.72,
    pixelRatioCap: 1, textureQuality: 'low', viewDistance: 0.62, effects: 0.25, bloom: false,
    motionBlur: false, colorGrading: false, adaptiveQuality: true, showFps: false,
  },
  medium: {
    preset: 'medium', shadows: true, shadowSize: 1024, reflections: 0.65, antialias: true, renderScale: 0.86,
    pixelRatioCap: 1.25, textureQuality: 'medium', viewDistance: 0.84, effects: 0.55, bloom: true,
    motionBlur: false, colorGrading: true, adaptiveQuality: true, showFps: false,
  },
  high: {
    preset: 'high', shadows: true, shadowSize: 2048, reflections: 0.9, antialias: true, renderScale: 1,
    pixelRatioCap: 1.5, textureQuality: 'high', viewDistance: 1.0, effects: 0.85, bloom: true,
    motionBlur: true, colorGrading: true, adaptiveQuality: true, showFps: false,
  },
  ultra: {
    preset: 'ultra', shadows: true, shadowSize: 4096, reflections: 1, antialias: true, renderScale: 1,
    pixelRatioCap: 2, textureQuality: 'high', viewDistance: 1.3, effects: 1, bloom: true,
    motionBlur: true, colorGrading: true, adaptiveQuality: true, showFps: false,
  },
};

const defaultIsMobile = (): boolean =>
  typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

export const defaultSettings = (): Settings => {
  const basePreset = typeof navigator !== 'undefined' && defaultIsMobile() ? 'medium' : 'high';
  return {
    graphics: { ...QUALITY_PRESETS[basePreset] },
    camera: {
      distance: 1.0, height: 1.0, fov: 1.0, shake: 1.0,
      seatX: 0, seatY: 0, seatZ: 0, tilt: 0, focalMm: 21, distortion: 0.12, vignette: 0.5, chromatic: 0, mirrors: true,
    },
    audio: { master: 0.8, engine: 0.8, tires: 0.75, wind: 0.55, ambience: 0.55, sfx: 0.8, muted: false },
    controls: {
      bindings: {
        throttle: 'KeyW', brake: 'KeyS', left: 'KeyA', right: 'KeyD', handbrake: 'Space',
        shiftUp: 'ShiftLeft', shiftDown: 'ControlLeft', camera: 'KeyC', reset: 'KeyR', pause: 'Escape',
        lights: 'KeyL', fogLights: 'KeyJ', wipers: 'KeyV', nitro: 'KeyN',
      },
      transmission: 'auto',
      steeringSensitivity: 1.0,
      steeringDeadzone: 0.08,
      touchControls: 'auto',
      vibration: true,
    },
    game: { weather: 'winter_day', driverName: 'DRIVER', difficulty: 'medium', ghosts: true },
  };
};

export const defaultCarConfigs = (): CarConfigs => {
  const out: CarConfigs = {};
  for (const v of VEHICLES) {
    out[v.id] = {
      color: v.paints[0].id,
      finish: v.finishes[0],
      wheelStyle: v.wheelStyles[0].id,
      wheelColor: v.wheelColors[0].id,
      ...DEFAULT_CUSTOMIZATION,
    };
  }
  return out;
};

export const defaultStats = (): GameStats => ({
  sprintBest: null, sprintBestWeather: null, timetrialBest: null, checkpointBest: 0,
  endlessBest: 0, driftBest: 0, totalDistanceKm: 0, topSpeedKmh: 0, totalDrifts: 0, runs: 0, lastUpdated: 0,
});

export const SETTINGS_KEY = 'nivorun.settings.v1';
export const CARS_KEY = 'nivorun.cars.v1';
export const STATS_KEY = 'nivorun.stats.v1';
export const ACTIVE_CAR_KEY = 'nivorun.activeCar.v1';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Deep merge stored values only over matching keys so old saves stay valid. */
const mergeKnown = <T extends object>(target: T, source: unknown): T => {
  if (!isRecord(source)) return target;
  const out: Record<string, unknown> = { ...(target as Record<string, unknown>) };
  for (const key of Object.keys(out)) {
    const sv = source[key];
    const tv = out[key];
    if (sv === undefined) continue;
    if (isRecord(tv) && isRecord(sv)) out[key] = mergeKnown(tv, sv);
    else if (typeof sv === typeof tv) out[key] = sv;
  }
  return out as T;
};

const readJson = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

const writeJson = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable (private browsing). The game still runs.
  }
};

/** Validate / clamp any settings-shaped value (used by load and by career backup import). */
export const sanitizeSettings = (raw: unknown): Settings => {
  const def = defaultSettings();
  const loaded = mergeKnown(def, isRecord(raw) ? raw : null);
  // Sanitise numeric ranges and enums.
  const g = loaded.graphics;
  g.renderScale = clamp(g.renderScale, 0.5, 1);
  g.reflections = clamp(g.reflections, 0, 1);
  g.viewDistance = clamp(g.viewDistance, 0.5, 1.4);
  g.effects = clamp(g.effects, 0, 1);
  g.pixelRatioCap = clamp(g.pixelRatioCap, 0.75, 2);
  if (![512, 1024, 2048, 4096].includes(g.shadowSize)) g.shadowSize = 2048;
  if (!['low', 'medium', 'high', 'ultra', 'custom'].includes(g.preset)) g.preset = 'high';
  if (!['low', 'medium', 'high'].includes(g.textureQuality)) g.textureQuality = 'high';
  const c = loaded.camera;
  c.distance = clamp(c.distance, 0.7, 1.4);
  c.height = clamp(c.height, 0.6, 1.6);
  c.fov = clamp(c.fov, 0.8, 1.3);
  c.shake = clamp(c.shake, 0, 1.5);
  c.seatX = clamp(c.seatX, -0.12, 0.12);
  c.seatY = clamp(c.seatY, -0.08, 0.16);
  c.seatZ = clamp(c.seatZ, -0.22, 0.22);
  c.tilt = clamp(c.tilt, -0.14, 0.14);
  c.focalMm = clamp(c.focalMm, 14, 40);
  c.distortion = clamp(c.distortion, 0, 0.5);
  c.vignette = clamp(c.vignette, 0, 0.85);
  c.chromatic = clamp(c.chromatic, 0, 0.004);
  if (typeof c.mirrors !== 'boolean') c.mirrors = true;
  const a = loaded.audio;
  for (const k of ['master', 'engine', 'tires', 'wind', 'ambience', 'sfx'] as const) a[k] = clamp(a[k], 0, 1);
  const ctrl = loaded.controls;
  if (ctrl.transmission !== 'manual') ctrl.transmission = 'auto';
  if (!['auto', 'on', 'off'].includes(ctrl.touchControls)) ctrl.touchControls = 'auto';
  ctrl.steeringSensitivity = clamp(ctrl.steeringSensitivity, 0.5, 1.6);
  ctrl.steeringDeadzone = clamp(ctrl.steeringDeadzone, 0, 0.3);
  if (!WEATHER_ORDER.includes(loaded.game.weather)) loaded.game.weather = 'winter_day';
  if (!isDifficultyId(ctrl ? loaded.game.difficulty : null)) loaded.game.difficulty = 'medium';
  if (typeof loaded.game.ghosts !== 'boolean') loaded.game.ghosts = true;
  loaded.game.driverName = String(loaded.game.driverName ?? 'DRIVER').slice(0, 14) || 'DRIVER';
  if (!isRecord(loaded.controls.bindings)) loaded.controls.bindings = def.controls.bindings;
  return loaded;
};

export const loadSettings = (): Settings => sanitizeSettings(readJson<unknown>(SETTINGS_KEY, null));

export const saveSettings = (s: Settings): void => writeJson(SETTINGS_KEY, s);

export const loadCarConfigs = (): CarConfigs => {
  const def = defaultCarConfigs();
  const raw = readJson<unknown>(CARS_KEY, null);
  if (!isRecord(raw)) return def;
  for (const v of VEHICLES) {
    const stored = raw[v.id];
    if (!isRecord(stored)) continue;
    const c = def[v.id];
    if (typeof stored.color === 'string' && v.paints.some((p) => p.id === stored.color)) c.color = stored.color;
    if (typeof stored.finish === 'string' && v.finishes.includes(stored.finish as PaintFinish)) c.finish = stored.finish as PaintFinish;
    if (typeof stored.wheelStyle === 'string' && v.wheelStyles.some((w) => w.id === stored.wheelStyle)) c.wheelStyle = stored.wheelStyle;
    if (typeof stored.wheelColor === 'string' && v.wheelColors.some((w) => w.id === stored.wheelColor)) c.wheelColor = stored.wheelColor;
    // 5.1 customisation fields: validate each option, keep defaults for anything unknown.
    Object.assign(c, sanitizeCustomization(stored));
  }
  return def;
};

export const saveCarConfigs = (c: CarConfigs): void => writeJson(CARS_KEY, c);

export const loadActiveCar = (): string => {
  const stored = readJson<string>(ACTIVE_CAR_KEY, VEHICLES[0].id);
  return VEHICLES.some((v) => v.id === stored) ? stored : VEHICLES[0].id;
};

export const saveActiveCar = (id: string): void => writeJson(ACTIVE_CAR_KEY, id);

/** Validate any statistics-shaped value (used by load and by career backup import). */
export const sanitizeStats = (raw: unknown): GameStats => {
  const def = defaultStats();
  if (!isRecord(raw)) return def;
  // Sprint records start as null, so a plain `typeof v === typeof def[k]` check rejected every
  // stored sprint time and weather (numbers / strings never match typeof null === 'object').
  // Accept finite numbers (or null) for the nullable sprint fields explicitly.
  if (raw.sprintBest === null) def.sprintBest = null;
  else if (typeof raw.sprintBest === 'number' && Number.isFinite(raw.sprintBest) && raw.sprintBest > 0) def.sprintBest = raw.sprintBest;
  if (raw.sprintBestWeather === null) def.sprintBestWeather = null;
  else if (typeof raw.sprintBestWeather === 'string' && raw.sprintBestWeather.length <= 40) def.sprintBestWeather = raw.sprintBestWeather;
  if (raw.timetrialBest === null) def.timetrialBest = null;
  else if (typeof raw.timetrialBest === 'number' && Number.isFinite(raw.timetrialBest) && raw.timetrialBest > 0) def.timetrialBest = raw.timetrialBest;
  for (const k of ['checkpointBest', 'endlessBest', 'driftBest', 'totalDistanceKm', 'topSpeedKmh', 'totalDrifts', 'runs', 'lastUpdated'] as const) {
    const v = raw[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) def[k] = v;
  }
  return def;
};

export const loadStats = (): GameStats => sanitizeStats(readJson<unknown>(STATS_KEY, null));

export const saveStats = (s: GameStats): void => {
  s.lastUpdated = Date.now();
  writeJson(STATS_KEY, s);
};

export const applyPreset = (s: Settings, preset: Exclude<QualityPreset, 'custom'>): void => {
  const keepFps = s.graphics.showFps;
  s.graphics = { ...QUALITY_PRESETS[preset], showFps: keepFps };
};

/** Apply URL overrides for QA / low-power devices (?quality=low). */
export const applyUrlOverrides = (s: Settings): void => {
  try {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('quality');
    if (q === 'low' || q === 'medium' || q === 'high' || q === 'ultra') applyPreset(s, q);
    if (params.get('adaptive') === '0') s.graphics.adaptiveQuality = false;
    if (params.get('fps') === '1') s.graphics.showFps = true;
  } catch {
    // ignore malformed URL
  }
};

export const resetSettings = (): Settings => defaultSettings();
