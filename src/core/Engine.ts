import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { initRapier } from '../physics/rapier';
import { PHYSICS } from '../config/physics';
import { WEATHER_ORDER, WEATHER_PRESETS, type WeatherId, type WeatherPreset } from '../config/weather';
import { getVehicle, vehiclePeakTorque, vehiclePowerHp, VEHICLES } from '../config/vehicles';
import {
  applyUrlOverrides, defaultSettings, loadActiveCar, loadCarConfigs, loadSettings, loadStats,
  saveActiveCar, saveCarConfigs, saveSettings, saveStats,
  type CarConfig, type CarConfigs, type GameStats, type Settings,
} from './Settings';
import { clamp, damp, formatTime } from './math';
import { InputManager, type InputFrame, type TouchState } from './Input';
import { AudioEngine } from '../audio/AudioEngine';
import { WorldMaterials } from '../game/Textures';
import { Sky } from '../game/Sky';
import { Effects } from '../game/Effects';
import { CameraRig, CAMERA_LABELS, type CameraMode } from '../cameras/CameraRig';
import { GameSession, MODE_INFO, type GameMode, type RunResult, type SessionState } from '../game/GameSession';
import {
  applyCareerResult, eventRecordFor, isVehicleUnlocked, loadCareer, recordRaceStart, resetCareer, saveCareer, vehicleUnlockLevel,
  type CareerData, type CareerOutcome,
} from '../game/Career';
import {
  defaultSetups, loadSetups, sanitizeSetups, saveSetups, type CarSetup, type CarSetups,
} from '../config/tuning';
import { EVENTS, eventUnlocked, evaluateEvent, isEventId, type EventId, type RaceEventDef } from '../game/Events';
import { loadBestGhost, saveBestGhost } from '../game/Ghost';
import { isDifficultyId, type DifficultyId } from '../game/Difficulty';
import { createBackup, importBackup, serializeBackup, type BackupImportResult } from '../game/Backup';
import { UI, type DiagData, type HudData } from '../ui/UI';

import { GRADE_SHADER } from './GradeShader';
import { buildDebugState, buildDiagData, buildHudData } from './Telemetry';
import { applyRunResult, dispatchSessionEvent } from './EngineEvents';

// Scratch vectors reused by the live mirror pass (no per-frame allocations).
const _mirrorPos = new THREE.Vector3();
const _mirrorLook = new THREE.Vector3();
const _mirrorTmp = new THREE.Vector3();

/**
 * Deterministic benchmark / test overrides for `Engine.startBenchmark()`. They only choose which
 * real event and weather to load; physics, AI and rules are unchanged and the run is not recorded
 * in career statistics.
 */
export interface BenchmarkOptions {
  mode: GameMode;
  eventId?: EventId | null;
  weatherId?: WeatherId | null;
  vehicleId?: string | null;
  difficulty?: DifficultyId;
  opponents?: number;
  distanceM?: number;
}

export type EngineState = 'boot' | 'menu' | 'loading' | 'playing' | 'paused' | 'results';
export type MenuScreen = 'menu' | 'modes' | 'events' | 'garage' | 'settings' | 'stats' | 'credits' | 'none';

const _heatProj = new THREE.Vector3();

export class Engine {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly input: InputManager;
  readonly audio: AudioEngine;
  readonly ui: UI;

  settings: Settings;
  stats: GameStats;
  career: CareerData;
  carConfigs: CarConfigs;
  /** 7.0: per-car race setups (persisted under nivorun.setups.v1). */
  carSetups: CarSetups;
  activeCarId: string;
  currentEventId: EventId | null = null;
  lastCareerOutcome: CareerOutcome | null = null;
  lastEventDef: RaceEventDef | null = null;

  state: EngineState = 'boot';
  menuScreen: MenuScreen = 'menu';
  private benchOverride: BenchmarkOptions | null = null;
  session: GameSession | null = null;
  private mode: GameMode = 'free';
  weather: WeatherPreset;
  private sky!: Sky;
  private effects!: Effects;
  private mats!: WorldMaterials;
  private composer!: EffectComposer;
  private renderPass!: RenderPass;
  private bloomPass!: UnrealBloomPass;
  private gradePass!: ShaderPass;
  private outputPass!: OutputPass;
  private smaaPass: SMAAPass | null = null;
  private screenW = 1;
  private screenH = 1;
  private clockLast = 0;
  private elapsed = 0;
  private running = false;
  private orbitAngle = 0.55;
  private orbitTarget: number | null = null;
  private orbitHold = 0;
  private garageView = 0;
  private showroom: THREE.Group | null = null;
  private previewCarAngle = 0;
  private previewPose: { x: number; y: number; z: number } | null = null;

  // diagnostics / adaptive
  private fpsAvg = 60;
  private frameMsAvg = 16.6;
  private diagTimer = 0;
  private adaptTimer = 0;
  private adaptFrames = 0;
  private adaptAccum = 0;
  private adaptGoodStreak = 0;
  private autoScale = 1;
  private pixelRatioEff = 1;
  private lastHud: HudData | null = null;
  private pendingMatsQuality: string | null = null;
  private autoFxReduced = false;
  private matWarm: WorldMaterials | null = null;
  private loadToken = 0;
  private currentOrbitFor: MenuScreen = 'menu';
  private fieldOfViewBase = 54;
  private mirrorRTs: { left: THREE.WebGLRenderTarget; right: THREE.WebGLRenderTarget; center: THREE.WebGLRenderTarget } | null = null;
  private mirrorCams: { left: THREE.PerspectiveCamera; right: THREE.PerspectiveCamera; center: THREE.PerspectiveCamera } | null = null;
  private mirrorFrame = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.settings = loadSettings();
    applyUrlOverrides(this.settings);
    this.stats = loadStats();
    this.career = loadCareer();
    this.carConfigs = loadCarConfigs();
    this.carSetups = loadSetups();
    this.activeCarId = loadActiveCar();
    // A car that is locked at the current driver level must never be the active car.
    {
      const spec = getVehicle(this.activeCarId);
      if (!isVehicleUnlocked(spec.unlockLevel, this.career)) {
        const fallback = VEHICLES.find((v) => isVehicleUnlocked(v.unlockLevel, this.career)) ?? VEHICLES[0];
        this.activeCarId = fallback.id;
      }
    }
    this.weather = WEATHER_PRESETS[this.settings.game.weather] ?? WEATHER_PRESETS.after_dark;

    const renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true, alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    // Soft PCF shadows: no hard shadow edges near the camera (vehicle, props, pines).
    // Three r188 removed PCFSoftShadowMap; PCFShadowMap now carries the soft PCF filter. Keeping
    // the explicit PCF type documents the intent and lets light.shadow.radius soften the edges.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = true;
    renderer.info.autoReset = false;
    this.renderer = renderer;

    this.screenW = window.innerWidth;
    this.screenH = window.innerHeight;
    this.rig = new CameraRig(this.screenW / this.screenH);
    this.rig.camera.fov = 42;
    this.input = new InputManager(() => this.settings.controls);
    this.audio = new AudioEngine(this.settings.audio);
    this.ui = new UI(this);
  }

  async init(): Promise<void> {
    this.ui.setLoading(0.08, 'BOOTING SIMULATION CORE');
    await initRapier();
    this.ui.setLoading(0.2, 'BUILDING WINTER TERRAIN');
    this.sky = new Sky(this.scene, this.renderer, this.weather.id, this.rig.camera);
    this.sky.setShadowSize(this.settings.graphics.shadowSize);
    this.sky.setShadowsEnabled(this.settings.graphics.shadows);
    this.ui.setLoading(0.3, 'LOADING WINTER SKY');
    await this.sky.init(this.settings.graphics.textureQuality);
    this.effects = new Effects(this.scene, this.settings.graphics.effects);
    this.mats = new WorldMaterials(this.renderer.capabilities.getMaxAnisotropy(), this.settings.graphics.textureQuality);
    this.setupComposer();
    this.input.attach(this.canvas);
    // Layer 1 holds live mirror glass: seen by the main camera only, skipped by mirror cameras.
    this.rig.camera.layers.enable(1);
    this.bindGlobalEvents();
    this.ui.setLoading(0.45, 'PREPARING VEHICLE');
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    this.applyGraphics();
    this.ui.setLoading(0.7, 'LOADING KALDVIK PASS');
    await this.buildPreview('menu');
    this.registerMaterials();
    this.ui.setLoading(1, 'READY');
    this.state = 'menu';
    this.menuScreen = 'menu';
    this.audio.setMenuMix(true);
    this.ui.hideLoading();
    this.ui.showScreen('menu');
    this.ui.setHudVisible(false);
    this.startLoop();
  }

  // ------------------------------------------------------------------ composer / sizing

  private setupComposer(): void {
    const composer = new EffectComposer(this.renderer);
    composer.setPixelRatio(1);
    this.renderPass = new RenderPass(this.scene, this.rig.camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(this.screenW, this.screenH), 0.26, 0.32, 2.3);
    this.outputPass = new OutputPass();
    this.gradePass = new ShaderPass(GRADE_SHADER);
    this.smaaPass = new SMAAPass();
    composer.addPass(this.renderPass);
    composer.addPass(this.bloomPass);
    composer.addPass(this.outputPass);
    composer.addPass(this.gradePass);
    composer.addPass(this.smaaPass);
    this.composer = composer;
    this.resize();
  }

  private resize(): void {
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(240, window.innerHeight);
    this.screenW = w;
    this.screenH = h;
    this.rig.setAspect(w / h);
  }

  private applySizes(): void {
    const g = this.settings.graphics;
    const dpr = Math.min(window.devicePixelRatio || 1, g.pixelRatioCap);
    const scale = clamp(g.renderScale * this.autoScale, 0.4, 2);
    const pr = clamp(dpr * scale, 0.4, 2);
    this.pixelRatioEff = pr;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.screenW, this.screenH, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(this.screenW, this.screenH);
    this.smaaPass?.setSize(this.screenW * pr, this.screenH * pr);
    this.bloomPass.resolution.set(Math.max(2, Math.floor(this.screenW * pr * 0.5)), Math.max(2, Math.floor(this.screenH * pr * 0.5)));
  }

  // ------------------------------------------------------------------ preview / menu session

  private disposeSession(): void {
    if (this.session) {
      this.session.dispose();
      this.session = null;
    }
    this.previewPose = null;
  }

  /** Weather that visual systems (sky target, fog, snow, beams, grade) use right now. */
  private get renderWeather(): WeatherPreset {
    return this.state === 'menu' && this.currentOrbitFor === 'garage' ? WEATHER_PRESETS.overcast : this.weather;
  }

  private async buildPreview(screen: MenuScreen): Promise<void> {
    this.currentOrbitFor = screen;
    await this.ensureMaterials();
    this.disposeSession();
    const car = this.activeCarId;
    this.session = new GameSession({
      scene: this.scene, mats: this.mats, mode: 'free', vehicleId: car, carConfig: this.carConfigs[car],
      weather: screen === 'garage' ? WEATHER_PRESETS.overcast : this.weather, shadows: this.settings.graphics.shadows, spotlights: true,
      transmission: 'auto', countdown: false, setup: this.carSetups[car] ?? null,
    });
    this.session.settleForPreview();
    this.orbitAngle = screen === 'garage' ? 2.35 : 0.62;
    this.orbitTarget = null;
    this.orbitHold = 0;
    this.previewCarAngle = 0;
    this.previewPose = { x: this.session.vehicle.position.x, y: this.session.vehicle.position.y, z: this.session.vehicle.position.z };
    this.rig.camera.fov = screen === 'garage' ? 34 : 40;
    this.rig.camera.updateProjectionMatrix();
    this.registerMaterials();
  }

  /** Rebuild the menu/showroom car after a config change (no scene reload). */
  private refreshPreviewCar(): void {
    const s = this.session;
    if (!s || (this.state !== 'menu')) return;
    s.replaceCar(this.carConfigs[this.activeCarId]);
    // The garage showcases paint and wheels in even overcast light.
    s.setWeather(this.currentOrbitFor === 'garage' ? WEATHER_PRESETS.overcast : this.weather);
    s.settleForPreview();
    this.registerMaterials();
  }

  /** Registers the scene and all road surface materials (also surfaces not yet in view) with CSM and fog. */
  private registerMaterials(): void {
    this.sky.registerMaterials(this.scene);
    for (const m of Object.values(this.mats.roadMats)) this.sky.registerMaterial(m);
    this.sky.registerMaterial(this.mats.snowRunoffMat);
  }

  private async ensureMaterials(): Promise<void> {
    const q = this.settings.graphics.textureQuality;
    if (this.mats && this.mats.quality === q) return;
    // Dispose the current session first so no mesh references the old materials.
    this.disposeSession();
    if (this.mats) this.mats.dispose();
    if (this.matWarm) { this.matWarm.dispose(); this.matWarm = null; }
    this.mats = new WorldMaterials(this.renderer.capabilities.getMaxAnisotropy(), q);
    this.pendingMatsQuality = null;
  }

  private syncShowroom(centre: THREE.Vector3, garage: boolean): void {
    if (!this.showroom) {
      const g = new THREE.Group();
      g.name = 'garage-showroom';
      const padMat = new THREE.MeshStandardMaterial({ color: 0x151a21, roughness: 0.32, metalness: 0.75, envMapIntensity: 1.2 });
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(3.7, 3.85, 0.12, 64), padMat);
      pad.position.y = -0.055;
      g.add(pad);
      const ringMat = new THREE.MeshStandardMaterial({ color: 0x0e1218, emissive: 0x6fb6ff, emissiveIntensity: 2.2, roughness: 0.4, metalness: 0.6 });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3.55, 0.035, 10, 96), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.012;
      g.add(ring);
      const key = new THREE.PointLight(0xdfe9ff, 22, 16, 2);
      key.position.set(3.8, 4.2, 3.2);
      g.add(key);
      const fill = new THREE.PointLight(0xffe2c4, 14, 14, 2);
      fill.position.set(-4.2, 3.0, -3.4);
      g.add(fill);
      this.showroom = g;
      this.scene.add(g);
    }
    this.showroom.visible = garage && this.menuScreen === 'garage';
    this.showroom.position.set(centre.x, centre.y, centre.z);
  }

  private updatePreviewCamera(dt: number): void {
    const s = this.session;
    if (!s) return;
    const cam = this.rig.camera;
    const garage = this.currentOrbitFor === 'garage';
    const centre = s.vehicle.position;
    this.syncShowroom(centre, garage);
    if (this.orbitTarget !== null && this.orbitHold > 0) {
      this.orbitHold -= dt;
      this.orbitAngle += (this.orbitTarget - this.orbitAngle) * Math.min(1, dt * 3.5);
      if (this.orbitHold <= 0) this.orbitTarget = null;
    } else {
      this.orbitAngle += dt * (garage ? 0.16 : 0.085);
    }
    const radius = garage ? 7.4 : 8.8;
    // A raised three-quarter showroom angle: the roof, glasshouse and wheel arches read clearly.
    const height = garage ? 2.75 : 2.95;
    const a = this.orbitAngle;
    const px = centre.x + Math.sin(a) * radius;
    const pz = centre.z + Math.cos(a) * radius;
    let py = centre.y + height + Math.sin(a * 0.6) * 0.18;
    const gh = s.groundHeightAt(px, pz) + 0.55;
    if (py < gh) py = gh;
    cam.position.set(px, py, pz);
    cam.up.set(0, 1, 0);
    cam.lookAt(centre.x, centre.y + (garage ? 0.34 : 0.55), centre.z);
    cam.near = 0.15;
    cam.fov = damp(cam.fov, garage ? 34 : 40, 4, dt);
    cam.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ settings application

  applyGraphics(): void {
    const g = this.settings.graphics;
    if (!g.adaptiveQuality) this.autoScale = 1;
    this.autoFxReduced = false;
    this.applySizes();
    this.sky.setShadowSize(g.shadowSize);
    this.sky.setShadowsEnabled(g.shadows);
    this.bloomPass.enabled = g.bloom;
    const baseBloom = this.renderWeather.bloom || 0.24;
    this.bloomPass.strength = baseBloom * 0.85 * (0.55 + 0.45 * g.effects);
    this.bloomPass.radius = 0.32;
    this.bloomPass.threshold = 2.35;
    this.gradePass.enabled = g.colorGrading || g.motionBlur;
    this.gradePass.uniforms.uSaturation.value = this.renderWeather.saturation ?? 1.08;
    this.gradePass.uniforms.uContrast.value = this.renderWeather.contrast ?? 1.045;
    if (this.smaaPass) this.smaaPass.enabled = g.antialias;
    this.effects.setQuality(g.effects, this.pixelRatioEff, g.shadows);
    // Wheels etc. unaffected; shadows toggle on sun only.
  }

  /** Called by the UI whenever a setting changed. */
  onSettingsChanged(opts: { textureChanged: boolean; preset?: string }): void {
    saveSettings(this.settings);
    this.audio.setSettings(this.settings.audio);
    this.input.setEnabled(this.state === 'playing');
    this.applyGraphics();
    if (this.session) {
      this.session.setTransmission(this.settings.controls.transmission);
      this.session.setGhostEnabled(this.settings.game.ghosts);
    }
    if (opts.textureChanged || this.pendingMatsQuality) {
      this.pendingMatsQuality = this.settings.graphics.textureQuality;
      if (this.state === 'menu') {
        void this.rebuildPreviewForMaterials();
      }
    }
    // HDRI skies follow the texture quality (reduced 1k copy on low/medium, 2k on high/ultra).
    if (opts.textureChanged) void this.sky.setTextureQuality(this.settings.graphics.textureQuality);
    // Update modes/weather in UI labels
  }

  private async rebuildPreviewForMaterials(): Promise<void> {
    if (this.state !== 'menu') return;
    await this.ensureMaterials();
    if (this.state !== 'menu') return;
    const screen = this.menuScreen === 'garage' ? 'garage' : 'menu';
    await this.buildPreview(screen);
  }

  onSettingsBack(): void {
    saveSettings(this.settings);
    if (this.state === 'paused') {
      this.ui.openPause();
    } else {
      this.ui.showScreen('menu');
    }
  }

  onResetSettings(): void {
    this.settings = defaultSettings();
    saveSettings(this.settings);
    this.settings = loadSettings();
    // Keep the active weather object in step with the reset default (the old code changed the sky
    // target but left `this.weather` and the session on the old preset).
    this.weather = WEATHER_PRESETS[this.settings.game.weather] ?? WEATHER_PRESETS.after_dark;
    this.audio.setSettings(this.settings.audio);
    const inGarage = this.state === 'menu' && this.currentOrbitFor === 'garage';
    this.sky.setWeather(inGarage ? 'overcast' : this.weather.id, true);
    this.applyGraphics();
    if (this.session) {
      this.session.setTransmission(this.settings.controls.transmission);
      if (this.state === 'menu' || this.state === 'paused') {
        this.session.setWeather(inGarage ? WEATHER_PRESETS.overcast : this.weather);
        if (inGarage) this.session.settleForPreview();
      }
    }
    this.ui.refreshPanel();
    if (this.state === 'menu') void this.rebuildPreviewForMaterials();
  }

  // ------------------------------------------------------------------ menu navigation callbacks

  onScreenChange(screen: MenuScreen): void {
    if (this.state !== 'menu') return;
    this.menuScreen = screen;
    if (screen === 'garage') {
      const changed = this.currentOrbitFor !== 'garage';
      this.currentOrbitFor = 'garage';
      if (changed) {
        this.orbitAngle = 2.35;
        // The garage is a bright, evenly lit paint showroom even when the chosen weather is night.
        this.sky.setWeather('overcast', true);
        if (this.session) {
          this.session.replaceCar(this.carConfigs[this.activeCarId]);
          this.session.setWeather(WEATHER_PRESETS.overcast);
          this.session.settleForPreview();
        }
      }
    } else if (screen === 'menu' || screen === 'modes' || screen === 'events' || screen === 'credits' || screen === 'stats' || screen === 'settings') {
      if (this.currentOrbitFor === 'garage') {
        // Keep garage car if they back out; move the orbit camera back and restore the chosen weather.
        this.currentOrbitFor = screen;
        this.sky.setWeather(this.weather.id, true);
        if (this.session) {
          this.session.setWeather(this.weather);
          this.session.settleForPreview();
        }
      }
    }
  }

  onGarageCarSelected(id: string): void {
    const chosen = VEHICLES.find((v) => v.id === id);
    if (!chosen) return;
    if (!isVehicleUnlocked(chosen.unlockLevel, this.career)) {
      this.ui.toast(`${chosen.brand} ${chosen.name} LOCKED · REACH DRIVER LEVEL ${vehicleUnlockLevel(chosen)}`);
      return;
    }
    this.activeCarId = id;
    saveActiveCar(id);
    if (this.state === 'menu') {
      // A different machine needs its own physics + visual build, so rebuild the preview session.
      // buildPreview() awaits material setup, so set the orbit here and let buildPreview pick the
      // right weather for the screen (the old code touched the previous session after the await).
      this.orbitAngle = 2.3;
      void this.buildPreview(this.menuScreen === 'garage' ? 'garage' : this.menuScreen);
    }
  }

  onCarConfigChange(id: string, config: Partial<CarConfig>): void {
    // 5.1: merge partial updates so existing paint-only callers keep every stored option.
    this.carConfigs[id] = { ...this.carConfigs[id], ...config };
    saveCarConfigs(this.carConfigs);
    if (id === this.activeCarId) {
      this.refreshPreviewCar();
      this.audio.setExhaustStyle(this.carConfigs[id].exhaust);
    }
  }

  /**
   * NIVORUN 7.0: change one race setup field for a car. The setup is saved and used by the next
   * session; every field maps to a real VehiclePhysics tuning value (see config/tuning.ts).
   */
  onCarSetupChange(id: string, partial: Partial<CarSetup>): void {
    if (!VEHICLES.some((v) => v.id === id)) return;
    const base = this.carSetups[id] ?? defaultSetups()[id] ?? defaultSetups()[VEHICLES[0].id];
    const next = sanitizeSetups({ ...this.carSetups, [id]: { ...base, ...partial } });
    this.carSetups = next;
    saveSetups(this.carSetups);
    if (this.state === 'menu' && id === this.activeCarId) {
      // Rebuild the showroom session so the preview uses the same setup as a race.
      void this.buildPreview(this.menuScreen === 'garage' ? 'garage' : this.menuScreen);
    }
    this.ui.refreshPanel();
  }

  /** 5.1 garage: snap the showroom camera to a preset angle (smooth blend, holds for a moment). */
  setGarageView(index: number): void {
    const views = [2.35, 3.65, 5.05, 0.95, 1.45];
    const i = ((index % views.length) + views.length) % views.length;
    this.garageView = i;
    const target = views[i];
    const two = Math.PI * 2;
    let delta = ((target - this.orbitAngle) % two + two) % two;
    if (delta > Math.PI) delta -= two;
    this.orbitTarget = this.orbitAngle + delta;
    this.orbitHold = 8;
  }

  onGarageCam(dir: number): void {
    this.setGarageView(this.garageView + dir);
  }

  onWeatherSelect(id: WeatherId, ctx: 'menu' | 'game'): void {
    this.weather = WEATHER_PRESETS[id];
    this.settings.game.weather = id;
    saveSettings(this.settings);
    const inGarage = ctx === 'menu' && this.state === 'menu' && this.currentOrbitFor === 'garage';
    // The garage is always lit and backed by the overcast showroom sky; the selected menu weather
    // is restored when leaving the garage (onScreenChange). Only the game/menu sky follows the pick.
    this.sky.setWeather(inGarage ? 'overcast' : id, false);
    this.applyGraphics();
    if (ctx === 'menu') {
      if (this.session) {
        this.session.setWeather(inGarage ? WEATHER_PRESETS.overcast : this.weather);
      }
    } else if (this.session) {
      this.session.weather = this.weather;
      this.session.setWeather(this.weather);
      this.ui.toast(`WEATHER · ${this.weather.name.toUpperCase()}`);
    }
  }

  onTransmissionToggle(): void {
    this.settings.controls.transmission = this.settings.controls.transmission === 'auto' ? 'manual' : 'auto';
    saveSettings(this.settings);
    if (this.session && (this.state === 'playing' || this.state === 'paused' || this.state === 'results')) {
      this.session.setTransmission(this.settings.controls.transmission);
    }
    this.ui.toast(`GEARBOX · ${this.settings.controls.transmission === 'auto' ? 'AUTOMATIC' : 'MANUAL'}`);
  }

  // ------------------------------------------------------------------ starting modes

  onStartMode(mode: GameMode): void {
    this.currentEventId = null;
    void this.startMode(mode);
  }

  /** Start one of the six 6.0 race events (if unlocked at the current driver level). */
  onStartEvent(id: EventId): void {
    if (!isEventId(id)) return;
    const event = EVENTS[id];
    if (!eventUnlocked(event, this.career)) {
      this.ui.toast(`EVENT LOCKED · REACH DRIVER LEVEL ${event.unlockLevel}`);
      return;
    }
    this.currentEventId = id;
    void this.startMode(event.mode, id);
  }

  async startMode(mode: GameMode, eventId: EventId | null = null): Promise<void> {
    const token = ++this.loadToken;
    this.audio.unlock();
    this.state = 'loading';
    this.input.setEnabled(false);
    this.ui.closeOverlays();
    this.ui.setHudVisible(false);
    this.ui.showScreen('none');
    const event = eventId ? EVENTS[eventId] ?? null : null;
    const info = event ? { name: event.name, tagline: event.tagline, location: event.tagline } : MODE_INFO[mode];
    this.ui.showLoading(info.name.toUpperCase(), event ? event.tagline : info.location);
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    if (token !== this.loadToken) return;
    try {
      if (this.settings.graphics.textureQuality !== this.mats.quality) {
        await this.ensureMaterials();
      } else {
        this.disposeSession();
      }
      if (token !== this.loadToken) return;
      this.ui.setLoadingProgress(0.55, 'STAGING THE STAGE');
      const bench = this.benchOverride;
      // Events lock their weather; solo modes use the saved default weather. Benchmarks may override.
      const baseWeather = event ? (WEATHER_PRESETS[event.weather] ?? WEATHER_PRESETS.overcast) : (WEATHER_PRESETS[this.settings.game.weather] ?? WEATHER_PRESETS.overcast);
      const modeWeather = bench?.weatherId ? (WEATHER_PRESETS[bench.weatherId] ?? baseWeather) : baseWeather;
      this.weather = modeWeather;
      this.sky.setWeather(modeWeather.id, event || !!bench ? true : false);
      const car = bench?.vehicleId && this.carConfigs[bench.vehicleId] ? bench.vehicleId : this.activeCarId;
      const difficulty: DifficultyId = bench?.difficulty ?? (isDifficultyId(this.settings.game.difficulty) ? this.settings.game.difficulty : 'medium');
      const benchOpponents = bench?.opponents !== undefined ? clamp(Math.round(bench.opponents), 0, 5) : null;
      let race: { opponents: number; difficulty: DifficultyId; distanceM: number; eventId?: string } | null = null;
      if (event && event.opponents > 0) {
        race = {
          opponents: benchOpponents !== null && benchOpponents > 0 ? benchOpponents : event.opponents,
          difficulty, distanceM: bench?.distanceM ?? event.distanceM, eventId: event.id,
        };
      } else if (bench && bench.mode === 'endless' && benchOpponents !== null && benchOpponents > 0) {
        race = { opponents: benchOpponents, difficulty, distanceM: bench.distanceM ?? 1000 };
      }
      const isTrial = mode === 'timetrial';
      let bestRecord: number | null = null;
      if (event) bestRecord = eventRecordFor(this.career, event.id).bestTime;
      else if (mode === 'sprint') bestRecord = this.stats.sprintBest;
      else if (mode === 'timetrial') bestRecord = this.stats.timetrialBest;
      const session = new GameSession({
        scene: this.scene, mats: this.mats, mode, vehicleId: car, carConfig: this.carConfigs[car], weather: modeWeather,
        shadows: this.settings.graphics.shadows, spotlights: true, transmission: this.settings.controls.transmission,
        countdown: true,
        race, ghost: isTrial ? loadBestGhost('timetrial') : null, ghostConfig: this.carConfigs[car],
        ghostsEnabled: this.settings.game.ghosts, bestRecord, eventName: event?.name ?? null,
        region: event?.region ?? 'kaldvik', setup: this.carSetups[car] ?? null,
      });
      this.session = session;
      this.currentEventId = event?.id ?? null;
      if (!bench && event && event.opponents > 0) {
        recordRaceStart(this.career);
        saveCareer(this.career);
      }
      this.registerMaterials();
      this.mode = mode;
      this.audio.startEngine();
      this.audio.setExhaustStyle(this.carConfigs[car].exhaust);
      if (this.showroom) this.showroom.visible = false;
      this.onScreenChangeInternal(mode);
      // Every driving session starts in the cockpit; all five cameras stay available with C.
      this.rig.setMode('cockpit');
      this.rig.resetOrbit();
      this.rig.snap(session.vehicle, this.settings.camera);
      this.mirrorFrame = 0;
      document.getElementById('hud')?.classList.add('minimal');
      session.car.setAtmosphere(this.atmosphereFactor());
      this.input.reset();
      this.input.setEnabled(true);
      this.state = 'playing';
      this.ui.hideLoading();
      this.ui.setHudVisible(true);
      this.ui.hideResults();
      this.audio.setMenuMix(false);
      this.previewPose = null;
      this.adaptTimer = 0;
      this.adaptAccum = 0;
    } catch (err) {
      console.error('Failed to start mode', err);
      this.state = 'menu';
      this.ui.hideLoading();
      this.ui.showScreen('modes');
      this.ui.toast('FAILED TO LOAD STAGE — TRY A LOWER QUALITY PRESET');
      await this.buildPreview('menu');
      this.ui.showScreen('modes');
    }
  }

  private onScreenChangeInternal(mode: GameMode): void {
    if (mode === 'drift' && this.rig.mode === 'free') this.rig.setMode('chase');
    this.ui.setTouchVisible(this.shouldShowTouch());
    this.ui.refreshPause();
  }

  private shouldShowTouch(): boolean {
    const t = this.settings.controls.touchControls;
    if (t === 'on') return true;
    if (t === 'off') return false;
    try {
      return window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    } catch {
      return false;
    }
  }

  onRestart(): void {
    if (!this.session) return;
    if (this.currentEventId) this.onStartEvent(this.currentEventId);
    else void this.startMode(this.mode);
  }

  onEndRun(): void {
    if (!this.session || this.state !== 'playing' && this.state !== 'paused') return;
    this.ui.closeOverlays();
    this.state = 'playing';
    this.input.setEnabled(true);
    this.session.endRun();
  }

  onQuitToMenu(): void {
    void this.quitToMenu();
  }

  private async quitToMenu(): Promise<void> {
    const token = ++this.loadToken;
    this.state = 'loading';
    this.input.setEnabled(false);
    this.ui.closeOverlays();
    this.ui.setHudVisible(false);
    this.ui.showScreen('none');
    this.audio.setMenuMix(true);
    this.audio.stopEngine();
    this.currentEventId = null;
    this.weather = WEATHER_PRESETS[this.settings.game.weather] ?? WEATHER_PRESETS.overcast;
    this.sky.setWeather(this.weather.id, true);
    await this.ensureMaterials().catch(() => undefined);
    if (token !== this.loadToken) return;
    await this.buildPreview('menu');
    if (token !== this.loadToken) return;
    this.state = 'menu';
    this.menuScreen = 'menu';
    this.ui.showScreen('menu');
  }

  onRetry(): void {
    if (!this.session) return;
    if (this.currentEventId) this.onStartEvent(this.currentEventId);
    else void this.startMode(this.mode);
  }

  onModesFromResults(): void {
    void this.quitToMenu().then(() => {
      if (this.state === 'menu') this.ui.showScreen('modes');
    });
  }

  onEventsFromResults(): void {
    void this.quitToMenu().then(() => {
      if (this.state === 'menu') this.ui.showScreen('events');
    });
  }

  onResume(): void {
    this.setPaused(false);
  }

  onPause(): void {
    this.setPaused(true);
  }

  private setPaused(p: boolean): void {
    if (p && this.state === 'playing') {
      this.state = 'paused';
      this.ui.resetTouch();
      this.input.reset();
      this.input.setEnabled(false);
      this.ui.openPause();
      this.audio.setMenuMix(true);
    } else if (!p && this.state === 'paused') {
      this.state = 'playing';
      this.ui.closeOverlays();
      this.input.setEnabled(true);
      this.input.reset();
      this.ui.resetTouch();
      this.audio.setMenuMix(false);
    }
  }

  onResetStats(): void {
    this.stats = {
      sprintBest: null, sprintBestWeather: null, timetrialBest: null, checkpointBest: 0, endlessBest: 0, driftBest: 0,
      totalDistanceKm: 0, topSpeedKmh: 0, totalDrifts: 0, runs: 0, lastUpdated: Date.now(),
    };
    saveStats(this.stats);
    this.career = resetCareer();
    saveCareer(this.career);
    this.ui.refreshPanel();
  }

  /** 6.1: deterministic benchmark entry point used by the automated AI / balance tests. */
  async startBenchmark(opts: BenchmarkOptions): Promise<void> {
    this.benchOverride = opts;
    try {
      await this.startMode(opts.mode, opts.eventId ?? null);
    } finally {
      this.benchOverride = null;
    }
  }

  /** 6.1: JSON text of the local career, settings and statistics (no data leaves the browser). */
  exportCareerBackup(): string {
    return serializeBackup(createBackup({ career: this.career, settings: this.settings, stats: this.stats, setups: this.carSetups }));
  }

  /** 6.1: validate and import a backup file; the live save is only replaced on success. */
  importCareerBackup(text: string): BackupImportResult {
    const result = importBackup(text);
    if (result.ok) {
      this.career = loadCareer();
      this.settings = loadSettings();
      this.stats = loadStats();
      this.carSetups = loadSetups();
      if (!isVehicleUnlocked(getVehicle(this.activeCarId).unlockLevel, this.career)) {
        this.activeCarId = (VEHICLES.find((v) => isVehicleUnlocked(v.unlockLevel, this.career)) ?? VEHICLES[0]).id;
        saveActiveCar(this.activeCarId);
      }
      this.onSettingsChanged({ textureChanged: false });
      this.ui.refreshPanel();
      if (this.state === 'menu') void this.buildPreview(this.menuScreen === 'garage' ? 'garage' : this.menuScreen);
    }
    return result;
  }

  onTouch(t: TouchState): void {
    this.input.setTouch(t, true);
  }

  onCameraCycle(): void {
    if (!this.session || this.state !== 'playing') return;
    // cycle() now blends from the live camera pose over ~0.3 s instead of hard-cutting.
    const mode = this.rig.cycle();
    this.ui.toast(`CAMERA · ${CAMERA_LABELS[mode]}`);
  }

  onResetCar(): void {
    if (!this.session || this.state !== 'playing') return;
    this.session.reset('manual');
  }

  onUnlockAudio(): void {
    this.audio.unlock();
  }

  // ------------------------------------------------------------------ main loop

  private startLoop(): void {
    if (this.running) return;
    this.running = true;
    this.clockLast = performance.now();
    const tick = (now: number): void => {
      if (!this.running) return;
      requestAnimationFrame(tick);
      this.frame(now);
    };
    requestAnimationFrame(tick);
  }

  private frame(now: number): void {
    const rawDt = (now - this.clockLast) / 1000;
    this.clockLast = now;
    const dt = clamp(rawDt, 0.0005, 0.1);
    this.elapsed += dt;

    // ---- input + one-shot actions
    const frame = this.input.update(dt);
    if (this.input.consume('pause')) {
      if (!this.ui.handleEscape()) {
        if (this.state === 'playing') this.setPaused(true);
        else if (this.state === 'paused') this.setPaused(false);
      }
    }

    const session = this.session;
    if (this.state === 'playing' && session) {
      if (this.input.consume('camera')) {
        const m = this.rig.cycle();
        this.ui.toast(`CAMERA · ${CAMERA_LABELS[m]}`);
      }
      if (this.input.consume('reset')) {
        session.reset('manual');
      }
      if (this.input.consume('lights')) {
        const m = ((session.car.headMode + 1) % 3) as 0 | 1 | 2;
        session.car.headMode = m;
        this.ui.toast(`HEADLIGHTS · ${m === 0 ? 'OFF' : m === 1 ? 'LOW BEAM' : 'HIGH BEAM'}`);
      }
      if (this.input.consume('fogLights')) {
        session.car.fogOn = !session.car.fogOn;
        this.ui.toast(`FOG LIGHTS · ${session.car.fogOn ? 'ON' : 'OFF'}`);
      }
      if (this.input.consume('wipers')) {
        const on = session.toggleWipers();
        this.ui.toast(`WIPERS · ${on ? 'ON' : 'OFF'}`);
      }
      if (session.vehicle.autoTransmission === false) {
        const up = this.input.consumeShiftUpEdge();
        const down = this.input.consumeShiftDownEdge();
        if (up || down) session.queueShift(up, down);
      } else {
        this.input.consumeShiftUpEdge();
        this.input.consumeShiftDownEdge();
      }
      // Free camera orbit with mouse drag / wheel (works in all driving modes when camera is ORBIT).
      if (this.rig.mode === 'free') {
        if (frame.pointerDX !== 0 || frame.pointerDY !== 0 || frame.wheel !== 0) {
          this.rig.orbit(frame.pointerDX, frame.pointerDY, frame.wheel);
        }
      }
      session.update(dt, { throttle: frame.throttle, brake: frame.brake, steer: frame.steer, handbrake: frame.handbrake, nitro: frame.nitro });
      this.processEvents();
      if (this.state === 'playing' || this.state === 'results') {
        const slip = clamp(Math.abs(session.vehicle.driftAngle) * 1.4 + session.vehicle.wheels[2].wheelspin * 0.5, 0, 1);
        this.rig.update(dt, session.vehicle, this.settings.camera, (x, z) => session.groundHeightAt(x, z), session.vehicle.speedKmh / 130, slip, session.vehicle.steerInput, session.vehicle.nitroLevel);
      }
    } else if (session) {
      // Menu preview, paused, results: keep visuals alive but do not simulate.
      if (this.state === 'menu') {
        session.car.updateIdle(dt);
        this.updatePreviewCamera(dt);
      } else if (this.state === 'paused' || this.state === 'results') {
        // frozen scene; keep camera still
      }
    }

    // ---- world / sky / effects follow the camera
    const camPos = this.rig.camera.position;
    const focus = session ? session.vehicle.position : camPos;
    this.sky.update(dt, camPos, focus);
    if (session) {
      if (session.roadWorld) {
        session.roadWorld.update(camPos, session.s, this.settings.graphics.viewDistance * (this.autoScale < 0.75 ? 0.8 : 1));
      } else if (session.arena) {
        session.arena.update(camPos);
      }
    }
    const pr = this.pixelRatioEff;
    if (session) session.car.setAtmosphere(this.atmosphereFactor());
    const rw = this.renderWeather;
    const beamState = session ? { on: session.car.headMode > 0 || session.car.fogOn, high: session.car.headMode === 2, dusk: 1 - clamp(rw.sunIntensity / 0.9, 0, 1) } : undefined;
    this.effects.update(dt, camPos, rw, this.state === 'playing' || this.state === 'paused' || this.state === 'results' ? session?.vehicle ?? null : null, this.elapsed, pr, beamState);

    // ---- HUD + diagnostics
    if (session && (this.state === 'playing' || this.state === 'paused' || this.state === 'results')) {
      const hud = buildHudData({
        stats: this.stats, cameraMode: this.rig.mode, weatherName: this.weather.name,
        driver: this.settings.game.driverName, touch: this.shouldShowTouch(), transmission: this.settings.controls.transmission,
      }, session, frame);
      this.lastHud = hud;
      this.ui.updateHud(hud);
    }

    // ---- audio
    const audioVehicle = session && (this.state === 'playing' || this.state === 'paused') ? session.vehicle : null;
    this.audio.update(dt, audioVehicle, this.weather);

    // ---- render
    this.renderFrame(dt, session, frame);

    // ---- adaptive quality + diagnostics
    this.updateAdaptive(rawDt, dt);
    this.diagTimer += dt;
    if (this.diagTimer > 0.25) {
      this.diagTimer = 0;
      this.ui.setDiagnostics(this.buildDiag(session));
    }
    if (this.state === 'menu') {
      // Refresh preview car's grip if weather changed
    }
    void this.fieldOfViewBase;
    void this.previewPose;
    void this.previewCarAngle;
    void formatTime;
  }

  private renderFrame(dt: number, session: GameSession | null, _frame: InputFrame): void {
    const g = this.settings.graphics;
    const cam = this.rig.camera;
    const speedNorm = session && this.state === 'playing' ? clamp(session.vehicle.speedKmh / 150, 0, 1) : 0;
    // Live mirrors: low-resolution rear views, refreshed every few frames (less often on Low).
    if (session && this.state === 'playing') {
      this.mirrorFrame++;
      const every = g.preset === 'low' ? 6 : g.preset === 'medium' ? 4 : 3;
      if (this.mirrorFrame % every === 0) this.renderMirrors(session);
    }
    const gu = this.gradePass.uniforms;
    const cs = this.settings.camera;
    const playing = this.state === 'playing';
    const cockpit = this.rig.mode === 'cockpit';
    gu.uTime.value = this.elapsed;
    const motionOn = g.motionBlur && g.effects > 0.25 && speedNorm > 0.06;
    gu.uMotion.value = motionOn ? speedNorm * (cockpit || this.rig.mode === 'hood' || this.rig.mode === 'bumper' ? 1.35 : 0.85) : 0;
    gu.uVignette.value = clamp(playing ? (cockpit ? 0.3 + 0.4 * cs.vignette : 0.3 + 0.16 * cs.vignette) : 0.28 * (0.5 + cs.vignette), 0, 0.85);
    gu.uGrain.value = g.colorGrading ? 0.022 : 0.008;
    gu.uDistort.value = playing ? cs.distortion : 0;
    gu.uChroma.value = playing ? cs.chromatic : 0;
    const wv = this.renderWeather;
    gu.uSaturation.value = wv.saturation ?? 1.08;
    gu.uContrast.value = wv.contrast ?? 1.045;
    const snowing = wv.snowRate > 0.25;
    gu.uFrost.value = playing && cockpit && snowing ? clamp(0.14 + 0.26 * wv.snowRate + (wv.id === 'heavy_snow' ? 0.16 : 0), 0, 0.5) : 0;
    // Nitro heat haze: project the exhaust plume centre into screen space and warp the scene behind it.
    gu.uAspect.value = this.screenW / Math.max(1, this.screenH);
    gu.uHeatTime.value = this.elapsed;
    let heat = 0;
    if (playing && session) {
      const v = session.vehicle;
      const raw = v.nitroLevel * (v.nitroActive ? 1 : 0.4);
      if (raw > 0.015) {
        cam.updateMatrixWorld();
        session.car.nitroFx.exhaustCenterWorld(_heatProj).project(cam);
        // Points behind the camera (or well off screen) have no visible plume to distort.
        if (_heatProj.z > -1 && _heatProj.z < 1 && Math.abs(_heatProj.x) < 1.35 && Math.abs(_heatProj.y) < 1.45) {
          heat = clamp(raw, 0, 1);
          gu.uHeatPos.value.set(0.5 + 0.5 * _heatProj.x, 0.5 + 0.5 * _heatProj.y);
        }
      }
    }
    gu.uHeat.value = heat;
    if (session) {
      const base = wv.bloom || 0.26;
      this.bloomPass.strength = base * 1.25 * (0.55 + 0.45 * g.effects) * (this.state === 'playing' ? 1 : 0.85);
    }
    void cam;
    void dt;
    this.sky.updateCascades();
    this.renderer.info.reset();
    this.composer.render(dt);
  }

  /** How strongly snow, fog and darkness reveal the headlight cones (0..1.25). */
  private atmosphereFactor(): number {
    const w = this.renderWeather;
    const fogF = clamp(w.fogDensity * 90, 0, 1);
    const dark = 1 - clamp(w.sunIntensity / 0.9, 0, 1);
    return clamp(((w.snowRate + (w.rainRate ?? 0) * 0.75) * 0.85 + fogF + (w.id === 'heavy_snow' ? 0.3 : 0.08)) * (0.15 + 0.85 * dark), 0.05, 1.25);
  }

  /** Create the mirror render targets once and bind them to the active car's mirror glass. */
  private ensureMirrors(session: GameSession): void {
    if (!this.mirrorRTs) {
      const mk = (w: number, h: number): THREE.WebGLRenderTarget => {
        const rt = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
        // Mirror glass shows the rear view flipped left-to-right, like a real mirror.
        rt.texture.wrapS = THREE.RepeatWrapping;
        rt.texture.repeat.x = -1;
        rt.texture.offset.x = 1;
        return rt;
      };
      this.mirrorRTs = { left: mk(192, 96), right: mk(192, 96), center: mk(320, 80) };
      const cam = (fov: number, aspect: number): THREE.PerspectiveCamera => {
        const c = new THREE.PerspectiveCamera(fov, aspect, 0.25, 180);
        c.layers.set(0);
        return c;
      };
      this.mirrorCams = { left: cam(15, 2), right: cam(15, 2), center: cam(17, 4) };
    }
    const mats = session.car.mirrorMats;
    if (mats.left.map !== this.mirrorRTs.left.texture) {
      // White base colour so the render-target image is shown unmodified.
      mats.left.color.setHex(0xffffff); mats.left.map = this.mirrorRTs.left.texture; mats.left.needsUpdate = true;
      mats.right.color.setHex(0xffffff); mats.right.map = this.mirrorRTs.right.texture; mats.right.needsUpdate = true;
      mats.center.color.setHex(0xffffff); mats.center.map = this.mirrorRTs.center.texture; mats.center.needsUpdate = true;
    }
  }

  /** Render the three mirror views from low-resolution cameras placed at the mirror glass. */
  private renderMirrors(session: GameSession): void {
    const mats0 = session.car.mirrorMats;
    if (!this.settings.camera.mirrors) {
      // Mirrors disabled: unbind the live view once so the glass shows dark tinted glass, not a frozen frame.
      if (mats0.left.map) {
        for (const k of ['left', 'right', 'center'] as const) {
          mats0[k].map = null; mats0[k].color.setHex(0x10151d); mats0[k].needsUpdate = true;
        }
      }
      return;
    }
    this.ensureMirrors(session);
    const cams = this.mirrorCams, rts = this.mirrorRTs;
    if (!cams || !rts) return;
    const car = session.car;
    const renderer = this.renderer;
    const prevRT = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.autoUpdate;
    car.root.visible = false;
    renderer.shadowMap.autoUpdate = false;
    const q = session.vehicle.quaternion;
    const pos = _mirrorPos, look = _mirrorLook, tmp = _mirrorTmp;
    const pass = (name: 'left' | 'right' | 'center', dx: number, camera: THREE.PerspectiveCamera, rt: THREE.WebGLRenderTarget): void => {
      const mesh = car.mirrorMeshes[name];
      if (!mesh) return;
      mesh.getWorldPosition(pos);
      // The interior mirror looks back from behind the cabin (otherwise the seats and roof header fill
      // the mirror with the dark interior instead of the road just driven).
      if (name === 'center') pos.addScaledVector(tmp.set(0, 0, 1).applyQuaternion(q), 2.15);
      look.set(dx, -0.03, 1).applyQuaternion(q).add(pos);
      camera.position.copy(pos);
      camera.up.set(0, 1, 0).applyQuaternion(q);
      camera.lookAt(look);
      camera.updateMatrixWorld();
      renderer.setRenderTarget(rt);
      renderer.clear();
      renderer.render(this.scene, camera);
    };
    pass('left', -0.24, cams.left, rts.left);
    pass('right', 0.24, cams.right, rts.right);
    pass('center', 0, cams.center, rts.center);
    car.root.visible = true;
    renderer.shadowMap.autoUpdate = prevShadow;
    renderer.setRenderTarget(prevRT);
  }

  private buildDiag(s: GameSession | null): DiagData {
    const info = this.renderer.info;
    return buildDiagData({
      fps: this.fpsAvg, ms: this.frameMsAvg, calls: info.render.calls, triangles: info.render.triangles,
      points: info.render.points, geometries: info.memory.geometries, textures: info.memory.textures,
      scale: this.pixelRatioEff, autoScale: this.autoScale, preset: this.settings.graphics.preset,
      state: this.state, showFps: this.settings.graphics.showFps || this.diagForced,
      viewDistance: this.settings.graphics.viewDistance,
    }, s);
  }

  private diagForced = false;

  private updateAdaptive(rawDt: number, dt: number): void {
    const ms = rawDt * 1000;
    this.frameMsAvg = this.frameMsAvg * 0.92 + ms * 0.08;
    this.fpsAvg = this.fpsAvg * 0.92 + (1 / Math.max(rawDt, 0.0005)) * 0.08;
    if (!this.settings.graphics.adaptiveQuality) return;
    if (this.state !== 'playing' && this.state !== 'menu') return;
    this.adaptTimer += dt;
    if (this.adaptTimer < 1.1) return;
    const avgFps = 1 / Math.max(this.frameMsAvg / 1000, 0.001);
    const g = this.settings.graphics;
    this.adaptTimer = 0;
    if (avgFps < 40 && this.autoScale > 0.56) {
      this.autoScale = Math.max(0.55, this.autoScale - 0.1);
      this.adaptGoodStreak = 0;
      this.applySizes();
      this.ui.toast(`ADAPTIVE QUALITY · ${Math.round(this.autoScale * 100)}% RESOLUTION`);
    } else if (avgFps < 34 && this.autoScale <= 0.6 && !this.autoFxReduced) {
      // Second fallback stage on very slow devices: fewer snow/spray particles, same geometry.
      this.autoFxReduced = true;
      this.effects.setQuality(Math.max(0.25, g.effects * 0.6), this.pixelRatioEff, g.shadows);
      this.adaptGoodStreak = 0;
      this.ui.toast('ADAPTIVE QUALITY · REDUCED SNOW AND SPRAY');
    } else if (avgFps > 57 && this.autoScale < 1) {
      this.adaptGoodStreak++;
      if (this.adaptGoodStreak >= 3) {
        this.autoScale = Math.min(1, this.autoScale + 0.05);
        this.adaptGoodStreak = 0;
        this.applySizes();
      }
    } else if (avgFps > 52 && this.autoFxReduced) {
      this.adaptGoodStreak++;
      if (this.adaptGoodStreak >= 4) {
        this.autoFxReduced = false;
        this.adaptGoodStreak = 0;
        this.effects.setQuality(g.effects, this.pixelRatioEff, g.shadows);
      }
    } else {
      this.adaptGoodStreak = 0;
    }
    void this.adaptFrames;
    void this.adaptAccum;
  }

  // ------------------------------------------------------------------ events from the session

  private processEvents(): void {
    const s = this.session;
    if (!s) return;
    for (const ev of s.drainEvents()) dispatchSessionEvent(this, this.effects, ev, s);
  }

  /** EventHost hook: the session reported that the run is over. */
  finishRun(result: RunResult): void {
    this.handleFinish(result);
  }

  private handleFinish(result: RunResult): void {
    const outcome = applyRunResult(this.stats, result);
    saveStats(this.stats);
    // Saving the ghost and evaluating the event must happen before the session is disposed.
    if (result.mode === 'timetrial' && result.clean) {
      const run = this.session?.finalizeGhostRun() ?? null;
      if (run) saveBestGhost(run, 'timetrial');
    }
    let careerOutcome: CareerOutcome | null = null;
    let eventDef: RaceEventDef | null = null;
    if (this.currentEventId && isEventId(this.currentEventId)) {
      eventDef = EVENTS[this.currentEventId];
      const evaluation = evaluateEvent(eventDef, result);
      careerOutcome = applyCareerResult(this.career, eventDef.id, result, evaluation, Date.now(), result.vehicleId);
      saveCareer(this.career);
    }
    this.lastCareerOutcome = careerOutcome;
    this.lastEventDef = eventDef;
    this.state = 'results';
    this.input.setEnabled(false);
    this.audio.setMenuMix(true);
    this.audio.chime(true);
    this.ui.setHudVisible(false);
    this.ui.showResults(result, outcome.record, outcome.prev, this.stats, careerOutcome, eventDef);
  }

  // ------------------------------------------------------------------ global events

  private onResize = (): void => {
    this.resize();
    this.applySizes();
  };

  private onVisibility = (): void => {
    if (document.hidden && this.state === 'playing') this.setPaused(true);
  };

  private onKeyGesture = (): void => {
    this.audio.unlock();
  };

  private bindGlobalEvents(): void {
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pointerdown', this.onKeyGesture);
    window.addEventListener('keydown', this.onKeyGesture);
    window.addEventListener('keydown', this.onDiagKey);
    this.canvas.addEventListener('pointerdown', this.onKeyGesture);
  }

  private onDiagKey = (e: KeyboardEvent): void => {
    if (e.code === 'F3') {
      e.preventDefault();
      this.diagForced = !this.diagForced;
      this.ui.setDiagnostics(this.buildDiag(this.session));
    }
  };

  /** Screen-space debug info for browser QA. */
  debugState(): Record<string, unknown> {
    const info = this.renderer.info;
    return buildDebugState({
      state: this.state, screen: this.menuScreen, mode: this.mode, weatherId: this.weather.id, autoScale: this.autoScale,
      cameraMode: this.rig.mode, fps: this.fpsAvg, screenW: this.screenW, screenH: this.screenH, pixelRatioEff: this.pixelRatioEff,
      drawCalls: info.render.calls, triangles: info.render.triangles, autoFxReduced: this.autoFxReduced,
      ground: this.session?.groundDebugEnabled ? this.session.groundDebugReport() : undefined,
    }, this.session);
  }
}

export const createEngine = (canvas: HTMLCanvasElement): Engine => new Engine(canvas);
export { WEATHER_ORDER, WEATHER_PRESETS, VEHICLES, getVehicle, vehiclePowerHp, vehiclePeakTorque, PHYSICS, formatTime };
export type { Settings, GameStats, SessionState, CameraMode, InputFrame };
