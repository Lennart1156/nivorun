import type { Engine, MenuScreen } from '../core/Engine';
import type { GameMode, RunResult } from '../game/GameSession';
import { type WeatherId } from '../config/weather';
import { type PaintFinish } from '../config/vehicles';
import { applyPreset, type ActionName, type CarConfig, type GameStats, type QualityPreset } from '../core/Settings';
import { formatNumber } from '../core/math';
import type { SessionState } from '../game/GameSession';
import type { CareerOutcome } from '../game/Career';
import type { RaceEventDef } from '../game/Events';
import type { CarSetup } from '../config/tuning';
import { backupFilename } from '../game/Backup';
import { installUiFlow } from './UiFlow';
import { installUiScreens } from './UiScreens';

export interface HudData {
  mode: GameMode;
  modeName: string;
  modeTag: string;
  location: string;
  state: SessionState;
  countdown: number;
  timer: number;
  speedKmh: number;
  gearLabel: string;
  gear: number;
  rpm: number;
  redline: number;
  maxRpm: number;
  throttle: number;
  brake: number;
  handbrake: number;
  boost: number;
  hasTurbo: boolean;
  /** Nitro tank 0..1 and whether the boost is burning. */
  nitro: number;
  nitroActive: boolean;
  /** Driver holds nitro, but the tank is below the minimum engage level. */
  nitroEmpty: boolean;
  surfaceName: string;
  surfaceId: string;
  drifting: boolean;
  driftAngleDeg: number;
  slip: number;
  onRoad: boolean;
  airborne: boolean;
  offroad: boolean;
  progress: number;
  distanceM: number;
  splitIndex: number;
  splitCount: number;
  splits: number[];
  score: number;
  bankedScore: number;
  pending: number;
  combo: number;
  multiplier: number;
  driftCount: number;
  driftDistance: number;
  bestChain: number;
  chain: number;
  timeLeft: number;
  timeTotal: number;
  camLabel: string;
  weatherName: string;
  driver: string;
  carLabel: string;
  touch: boolean;
  gamepad: boolean;
  bestSprint: number | null;
  bestTimetrial: number | null;
  bestCheckpoint: number;
  bestEndless: number;
  bestDrift: number;
  transmission: 'auto' | 'manual';
  topSpeedKmh: number;
  /** 6.0 competitive race fields. */
  raceActive: boolean;
  racePosition: number;
  totalRacers: number;
  raceName: string;
  checkpointIndex: number;
  checkpointCount: number;
  remainingM: number;
  recordTime: number | null;
  /** 6.0 ghost system fields. */
  ghostActive: boolean;
  ghostEnabled: boolean;
  ghostDelta: number | null;
}

export interface DiagData {
  fps: number;
  ms: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  points: number;
  scale: number;
  autoScale: number;
  preset: string;
  chunks: number;
  state: string;
  showFps: boolean;
  viewDistance: number;
}

export const ACTION_LABELS: Record<ActionName, string> = {
  throttle: 'Throttle', brake: 'Brake / Reverse', left: 'Steer Left', right: 'Steer Right', handbrake: 'Handbrake',
  shiftUp: 'Shift Up', shiftDown: 'Shift Down', camera: 'Camera', reset: 'Reset Car', pause: 'Pause',
  lights: 'Headlights', fogLights: 'Fog Lights', wipers: 'Wipers', nitro: 'Nitro Boost',
};

export const KEY_NAMES: Record<string, string> = {
  Space: 'SPACE', ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT', ControlLeft: 'L-CTRL', ControlRight: 'R-CTRL',
  Escape: 'ESC', Enter: 'ENTER', Tab: 'TAB', Backspace: 'BACKSPACE', CapsLock: 'CAPS',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Comma: ',', Period: '.', Slash: '/',
  Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=',
};

export const keyLabel = (code: string): string => {
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `NUM ${code.slice(6)}`;
  return code.toUpperCase();
};

export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export const fmtPct = (v: number): string => `${Math.round(v * 100)}%`;
export const fmtNum2 = (v: number): string => v.toFixed(2);

export const QUALITY_LABELS: { id: QualityPreset; label: string; note: string }[] = [
  { id: 'low', label: 'LOW', note: 'Integrated GPUs · 60 fps target' },
  { id: 'medium', label: 'MEDIUM', note: 'Laptops · balanced' },
  { id: 'high', label: 'HIGH', note: 'Discrete GPUs · recommended' },
  { id: 'ultra', label: 'ULTRA', note: 'High-end GPUs · 4K shadows' },
];

export const FINISH_LABELS: Record<PaintFinish, string> = { metallic: 'Metallic', gloss: 'Gloss', pearl: 'Pearl', matte: 'Matte' };

export const WEATHER_GLYPHS: Record<WeatherId, string> = {
  after_dark: '✧', winter_day: '☀', clear: '◐', overcast: '☁', snowfall: '❄', heavy_snow: '❆', fog: '≋', night: '☾', rain: '☂', golden_hour: '◒',
};

export const MODE_ORDER: GameMode[] = ['sprint', 'timetrial', 'checkpoint', 'endless', 'drift', 'free'];

export class UI {
  readonly engine: Engine;
  readonly root: HTMLElement;
  currentScreen: MenuScreen = 'none';
  /** Last career backup export / import status line (kept across screen re-renders). */
  lastBackupStatus = '';
  hudVisible = false;
  pauseOpen = false;
  resultsOpen = false;
  settingsFromPause = false;
  settingsTab = 'graphics';
  lastResult: RunResult | null = null;
  lastResultRecord = false;
  lastResultPrev: number | null = null;
  lastResultStats: GameStats | null = null;
  lastCareerOutcome: CareerOutcome | null = null;
  lastEventDef: RaceEventDef | null = null;
  lastText = new Map<string, string>();
  lastClass = new Map<string, string>();
  bannerTimer = 0;
  toastTimer = 0;
  countdownValue = '';
  hudWantTouch = false;
  bindingCapture: ActionName | null = null;
  keyCaptureHandler: ((e: KeyboardEvent) => void) | null = null;
  pauseMode: GameMode = 'free';
  lastDiag = '';
  speedArcOffset = -1;
  rpmWidth = -1;
  boostWidth = -1;
  nitroWidth = -1;
  nitroActive = false;
  nitroState = '';
  thrWidth = -1;
  brkWidth = -1;
  driftMarker = -1;
  progWidth = -1;
  driftTimeWidth = -1;
  touchState = { throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 0 };
  lightsState = '';
  activeTouches = new Set<string>();

  constructor(engine: Engine) {
    this.engine = engine;
    this.root = document.getElementById('ui-root') as HTMLElement;
    this.buildSkeleton();
    this.bindEvents();
  }

  // ================================================================== skeleton

  // ------------------------------------------------------------------ event handlers (bound once in bindEvents)
  $(id: string): HTMLElement {
    return document.getElementById(id) as HTMLElement;
  }

  // ================================================================== loading

  setLoading(progress: number, text: string): void {
    const el = this.$('loading');
    if (el.classList.contains('hidden')) el.classList.remove('hidden');
    const fill = this.$('loading-bar-fill');
    fill.style.width = `${Math.round(progress * 100)}%`;
    this.$('loading-text').textContent = text;
    this.$('loading-pct').textContent = `${Math.round(progress * 100)}%`;
    this.$('loading-title').textContent = 'WINTER RALLY SIMULATOR';
  }

  showLoading(title: string, sub: string): void {
    const el = this.$('loading');
    el.classList.remove('hidden', 'done');
    this.$('loading-title').textContent = title;
    this.$('loading-text').textContent = sub.toUpperCase();
    this.$('loading-pct').textContent = '';
    this.$('loading-bar-fill').style.width = '12%';
  }

  setLoadingProgress(progress: number, text: string): void {
    this.$('loading-bar-fill').style.width = `${Math.round(progress * 100)}%`;
    if (text) this.$('loading-text').textContent = text;
  }

  hideLoading(): void {
    const el = this.$('loading');
    el.classList.add('done');
    window.setTimeout(() => {
      if (el.classList.contains('done')) el.classList.add('hidden');
    }, 420);
  }

  // ================================================================== HUD

  setHudVisible(v: boolean): void {
    this.hudVisible = v;
    this.$('hud').classList.toggle('hidden', !v);
    this.$('touch-controls').classList.toggle('hidden', !(v && this.hudWantTouch));
    if (!v) {
      this.$('hud-banner').classList.remove('show');
      this.$('hud-toast').classList.remove('show');
      this.$('hud-countdown').classList.add('hidden');
    }
  }

  setTouchVisible(v: boolean): void {
    this.hudWantTouch = v;
    this.$('touch-controls').classList.toggle('hidden', !(v && this.hudVisible));
  }
  /** Release every touch button (pause, app switch, session start) so none can stick. */
  resetTouch(): void {
    if (this.activeTouches.size === 0 && this.touchState.throttle === 0 && this.touchState.brake === 0 && this.touchState.steer === 0 && this.touchState.handbrake === 0 && this.touchState.nitro === 0) return;
    this.activeTouches.clear();
    this.touchState = { throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 0 };
    this.engine.onTouch({ ...this.touchState });
  }
  setText(id: string, value: string): void {
    const prev = this.lastText.get(id);
    if (prev === value) return;
    this.lastText.set(id, value);
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  banner(title: string, sub = '', kind: 'countdown' | 'go' | 'checkpoint' | 'drift' | 'info' = 'info'): void {
    const el = this.$('hud-banner');
    this.$('hud-banner-title').textContent = title;
    this.$('hud-banner-sub').textContent = sub;
    el.className = `banner show ${kind}`;
    window.clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => el.classList.remove('show'), kind === 'go' ? 1100 : 1900);
  }

  showBank(amount: number): void {
    if (amount <= 0) return;
    this.banner(`+${formatNumber(amount)}`, 'DRIFT BANKED', 'drift');
  }

  toast(text: string): void {
    const el = this.$('hud-toast');
    el.textContent = text;
    el.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.remove('show'), 2100);
  }

  setDiagnostics(d: DiagData): void {
    const el = this.$('hud-diag');
    if (!d.showFps) {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');
    const txt =
      `FPS ${d.fps.toFixed(0)}  ·  ${d.ms.toFixed(1)} MS\n` +
      `CALLS ${d.calls}  ·  TRIS ${(d.triangles / 1000).toFixed(1)}K\n` +
      `GEO ${d.geometries}  ·  TEX ${d.textures}  ·  PTS ${d.points}\n` +
      `RES ${d.scale.toFixed(2)}x (AUTO ${d.autoScale.toFixed(2)})  ·  ${String(d.preset).toUpperCase()}\n` +
      `CHUNKS ${d.chunks}  ·  VIEW ${d.viewDistance.toFixed(2)}  ·  ${d.state.toUpperCase()}`;
    if (txt !== this.lastDiag) {
      this.lastDiag = txt;
      el.textContent = txt;
    }
  }

  // ================================================================== screens

  showScreen(name: MenuScreen): void {
    this.currentScreen = name;
    for (const id of ['menu', 'modes', 'events', 'garage', 'settings', 'stats', 'credits']) {
      this.$(`screen-${id}`).classList.toggle('hidden', id !== name);
    }
    if (name === 'none') return;
    this.settingsFromPause = false;
    this.renderScreen(name);
    this.engine.onScreenChange(name);
  }

  renderScreen(name: Exclude<MenuScreen, 'none'>): void {
    switch (name) {
      case 'menu': this.renderMenu(); break;
      case 'modes': this.renderModes(); break;
      case 'events': this.renderEvents(); break;
      case 'garage': this.renderGarage(); break;
      case 'settings': this.renderSettings(); break;
      case 'stats': this.renderStats(); break;
      case 'credits': this.renderCredits(); break;
    }
  }

  refreshPanel(): void {
    if (this.pauseOpen) { this.renderPause(); return; }
    if (this.currentScreen !== 'none' && !this.settingsFromPause) this.renderScreen(this.currentScreen);
  }
  onClick = (e: MouseEvent): void => {
    const target = (e.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!target) return;
    if (target.hasAttribute('data-touch')) return;
    const action = target.dataset.action;
    const engine = this.engine;
    engine.onUnlockAudio();
    // 5.1 UI sound layer: short synthesised blips for menu navigation and customisation.
    if (action && ['screen', 'settings-back', 'settings-tab', 'preset', 'start', 'weather', 'set-transmission', 'garage-car', 'paint', 'finish', 'wheel-style', 'wheel-color', 'custom-option', 'custom-paint', 'setup-option', 'garage-cam', 'stats-reset', 'career-export', 'career-import', 'pause-settings', 'start-event', 'set-difficulty'].includes(action)) engine.audio.ui(action === 'start' || action === 'start-event' ? 'toggle' : 'click');
    else if (action && ['quit-menu', 'modes-results', 'events-results', 'back'].includes(action)) engine.audio.ui('back');
    switch (action) {
      case 'screen': {
        const name = target.dataset.screen as MenuScreen;
        if (name) this.showScreen(name);
        break;
      }
      case 'settings-back': this.backFromSettings(); break;
      case 'settings-reset': engine.onResetSettings(); break;
      case 'settings-tab': {
        const tab = target.dataset.tab;
        if (tab) { this.settingsTab = tab; this.renderSettings(); }
        break;
      }
      case 'preset': {
        const preset = target.dataset.preset as Exclude<QualityPreset, 'custom'>;
        if (preset) {
          const oldTex = engine.settings.graphics.textureQuality;
          applyPreset(engine.settings, preset);
          engine.onSettingsChanged({ textureChanged: engine.settings.graphics.textureQuality !== oldTex });
          this.renderSettings();
          this.toast(`GRAPHICS PRESET · ${preset.toUpperCase()}`);
        }
        break;
      }
      case 'start': {
        const mode = target.dataset.mode as GameMode;
        if (mode) engine.onStartMode(mode);
        break;
      }
      case 'start-event': {
        const id = target.dataset.event;
        if (id) engine.onStartEvent(id as never);
        break;
      }
      case 'set-difficulty': {
        const val = target.dataset.value;
        if (val === 'easy' || val === 'medium' || val === 'hard') {
          engine.settings.game.difficulty = val;
          engine.onSettingsChanged({ textureChanged: false });
          if (this.currentScreen === 'events') this.renderEvents();
          else if (this.currentScreen === 'settings') this.renderSettings();
          this.toast(`AI DIFFICULTY · ${val.toUpperCase()}`);
        }
        break;
      }
      case 'weather': {
        const id = target.dataset.weather as WeatherId;
        const ctx = target.dataset.ctx === 'game' ? 'game' : 'menu';
        if (id) {
          engine.onWeatherSelect(id, ctx);
          if (ctx === 'game') this.refreshPause();
          else if (this.currentScreen === 'modes') this.renderModes();
          else if (this.currentScreen === 'menu') this.renderMenu();
        }
        break;
      }
      case 'set-transmission': {
        const val = target.dataset.value;
        if (val === 'auto' || val === 'manual') {
          engine.settings.controls.transmission = val;
          engine.onSettingsChanged({ textureChanged: false });
          if (this.currentScreen === 'modes') this.renderModes();
          else if (this.currentScreen === 'settings') this.renderSettings();
          this.toast(`GEARBOX · ${val.toUpperCase()}`);
        }
        break;
      }
      case 'garage-car': {
        const id = target.dataset.car;
        if (id) { engine.onGarageCarSelected(id); this.renderGarage(); }
        break;
      }
      case 'setup-option': {
        const key = target.dataset.key as keyof CarSetup | undefined;
        const raw = target.dataset.id ?? '';
        if (!key) break;
        const value = key === 'brakeBalance' ? Number(raw) : raw;
        if (key === 'brakeBalance' && !Number.isFinite(value)) break;
        engine.onCarSetupChange(engine.activeCarId, { [key]: value } as Partial<CarSetup>);
        this.renderGarage();
        break;
      }
      case 'garage-cam': {
        engine.onGarageCam(Number(target.dataset.dir ?? '1') || 1);
        break;
      }
      case 'custom-paint': {
        const id = target.dataset.id;
        if (!id) break;
        const carId = engine.activeCarId;
        engine.onCarConfigChange(carId, { customColor: id === 'default' ? null : id });
        this.renderGarage();
        break;
      }
      case 'custom-option': {
        const key = target.dataset.key;
        const id = target.dataset.id;
        if (!key || id === undefined) break;
        const carId = engine.activeCarId;
        engine.onCarConfigChange(carId, { [key]: id } as Partial<CarConfig>);
        this.renderGarage();
        break;
      }
      case 'paint': case 'finish': case 'wheel-style': case 'wheel-color': {
        const id = target.dataset.id;
        if (!id) break;
        const carId = engine.activeCarId;
        const cfg = { ...engine.carConfigs[carId] };
        if (action === 'paint') cfg.color = id;
        else if (action === 'finish') cfg.finish = id as PaintFinish;
        else if (action === 'wheel-style') cfg.wheelStyle = id;
        else if (action === 'wheel-color') cfg.wheelColor = id;
        engine.onCarConfigChange(carId, cfg);
        this.renderGarage();
        break;
      }
      case 'resume': engine.onResume(); break;
      case 'restart': engine.onRestart(); break;
      case 'end-run': engine.onEndRun(); break;
      case 'quit-menu': engine.onQuitToMenu(); break;
      case 'retry': engine.onRetry(); break;
      case 'modes-results': engine.onModesFromResults(); break;
      case 'events-results': engine.onEventsFromResults(); break;
      case 'pause-settings': this.openSettingsFromPause(); break;
      case 'stats-reset': engine.onResetStats(); this.setCareerBackupStatus(''); this.toast('STATISTICS RESET'); break;
      case 'career-export': {
        try {
          const text = engine.exportCareerBackup();
          const name = backupFilename();
          const blob = new Blob([text], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url; a.download = name; a.rel = 'noopener';
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          const kb = Math.max(1, Math.round(text.length / 1024));
          this.setCareerBackupStatus(`BACKUP EXPORTED ✓ · ${name} · ${kb} KB`);
          this.toast('CAREER BACKUP EXPORTED');
        } catch {
          this.setCareerBackupStatus('EXPORT FAILED · THE BROWSER BLOCKED THE DOWNLOAD');
          this.toast('EXPORT FAILED');
        }
        break;
      }
      case 'career-import': {
        const input = document.getElementById('career-import-file') as HTMLInputElement | null;
        if (input) { input.value = ''; input.click(); }
        break;
      }
      case 'bind': {
        const act = target.dataset.bind as ActionName;
        if (act) this.startBinding(act);
        break;
      }
      case 'hud-camera': engine.onCameraCycle(); break;
      case 'hud-reset': engine.onResetCar(); break;
      default: break;
    }
  };
  onInput = (e: Event): void => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.kind === 'range' && el.dataset.path) {
      const path = el.dataset.path;
      const value = Number(el.value);
      this.setPath(path, value);
      const out = this.root.querySelector(`output[data-out="${path}"]`) as HTMLOutputElement | null;
      if (out) out.textContent = this.fmtValue(path, value);
      if (path.startsWith('graphics.') && this.engine.settings.graphics.preset !== 'custom') {
        this.engine.settings.graphics.preset = 'custom';
        const note = this.root.querySelector('.preset-note');
        if (note) note.textContent = 'CUSTOM — individual overrides active';
        this.root.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
      }
      this.engine.onSettingsChanged({ textureChanged: false });
    } else if (el.dataset.kind === 'text' && el.dataset.path) {
      this.setPath(el.dataset.path, el.value.slice(0, 14));
      this.engine.onSettingsChanged({ textureChanged: false });
    }
  };
  onChange = (e: Event): void => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    if (el.dataset.action === 'career-import-file') {
      const input = el as HTMLInputElement;
      const file = input.files && input.files[0];
      if (!file) return;
      const finish = (ok: boolean, message: string): void => {
        if (this.currentScreen === 'stats') this.renderStats();
        this.setCareerBackupStatus(`${ok ? 'BACKUP IMPORTED ✓' : 'IMPORT FAILED'} · ${message.toUpperCase()}`);
        this.toast(ok ? 'CAREER BACKUP RESTORED' : 'IMPORT FAILED');
      };
      if (file.size > 512 * 1024) { finish(false, 'the file is too large to be a NIVORUN backup'); input.value = ''; return; }
      void file.text().then((text) => {
        const res = this.engine.importCareerBackup(text);
        finish(res.ok, res.message);
        input.value = '';
      }).catch(() => {
        finish(false, 'the file could not be read');
        input.value = '';
      });
      return;
    }
    if (el.dataset.action === 'custom-color-input') {
      const carId = this.engine.activeCarId;
      this.engine.onCarConfigChange(carId, { customColor: (el as HTMLInputElement).value });
      this.engine.audio.ui('toggle');
      this.renderGarage();
      return;
    }
    if (!el.dataset.kind || el.dataset.kind === 'range' || el.dataset.kind === 'text') return;
    const path = el.dataset.path;
    if (!path) return;
    let value: unknown;
    let textureChanged = false;
    if (el.dataset.kind === 'bool') value = (el as HTMLInputElement).checked;
    else if (el.dataset.kind === 'select') value = Number.isFinite(Number(el.value)) && path === 'graphics.shadowSize' ? Number(el.value) : el.value;
    if (path === 'game.weather') {
      this.engine.onWeatherSelect(String(value) as WeatherId, 'menu');
    } else {
      this.setPath(path, value);
      if (path.startsWith('graphics.') && path !== 'graphics.showFps' && path !== 'graphics.adaptiveQuality') {
        if (this.engine.settings.graphics.preset !== 'custom') {
          this.engine.settings.graphics.preset = 'custom';
        }
      }
      if (path === 'graphics.textureQuality') textureChanged = true;
      this.engine.onSettingsChanged({ textureChanged });
    }
    if (this.currentScreen === 'settings') {
      const scroll = (document.getElementById('settings-body')?.parentElement as HTMLElement | null)?.scrollTop ?? 0;
      this.renderSettings();
      const body = document.getElementById('settings-body');
      if (body && scroll) body.scrollTop = 0;
    }
    if (path === 'controls.touchControls' && this.engine.state === 'playing') {
      this.setTouchVisible(this.engine.settings.controls.touchControls === 'on' || (this.engine.settings.controls.touchControls === 'auto' && this.engine.session !== null && this.hudWantTouch));
    }
  };
  onPointerDown = (e: PointerEvent): void => {
    const el = (e.target as HTMLElement).closest('[data-touch]') as HTMLElement | null;
    if (!el) return;
    e.preventDefault();
    const code = el.dataset.touch as string;
    this.activeTouches.add(code);
    try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    this.pushTouch();
  };
  onPointerUp = (e: PointerEvent): void => {
    const el = (e.target as HTMLElement).closest('[data-touch]') as HTMLElement | null;
    if (!el) return;
    const code = el.dataset.touch as string;
    this.activeTouches.delete(code);
    this.pushTouch();
  };
}

installUiFlow();
installUiScreens();
