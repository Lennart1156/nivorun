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
import { UI, type DiagData, type HudData } from '../ui/UI';

import { GRADE_SHADER } from './GradeShader';
import { buildDebugState, buildDiagData, buildHudData } from './Telemetry';
import { applyRunResult, dispatchSessionEvent } from './EngineEvents';

// Scratch vectors reused by the live mirror pass (no per-frame allocations).
const _mirrorPos = new THREE.Vector3();
const _mirrorLook = new THREE.Vector3();
const _mirrorTmp = new THREE.Vector3();

export type EngineState = 'boot' | 'menu' | 'loading' | 'playing' | 'paused' | 'results';
export type MenuScreen = 'menu' | 'modes' | 'garage' | 'settings' | 'stats' | 'credits' | 'none';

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
  carConfigs: CarConfigs;
  activeCarId: string;

  state: EngineState = 'boot';
  menuScreen: MenuScreen = 'menu';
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
    this.carConfigs = loadCarConfigs();
    this.activeCarId = loadActiveCar();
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
    this.sky = new Sky(this.scene, this.renderer, this.weather.id);
    this.sky.setShadowSize(this.settings.graphics.shadowSize);
    this.sky.setShadowsEnabled(this.settings.graphics.shadows);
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
      transmission: 'auto', countdown: false,
    });
    this.session.settleForPreview();
    this.orbitAngle = screen === 'garage' ? 2.2 : 0.62;
    this.previewCarAngle = 0;
    this.previewPose = { x: this.session.vehicle.position.x, y: this.session.vehicle.position.y, z: this.session.vehicle.position.z };
    this.rig.camera.fov = screen === 'garage' ? 34 : 40;
    this.rig.camera.updateProjectionMatrix();
  }

  /** Rebuild the menu/showroom car after a config change (no scene reload). */
  private refreshPreviewCar(): void {
    const s = this.session;
    if (!s || (this.state !== 'menu')) return;
    s.replaceCar(this.carConfigs[this.activeCarId]);
    // The garage showcases paint and wheels in even overcast light.
    s.setWeather(this.currentOrbitFor === 'garage' ? WEATHER_PRESETS.overcast : this.weather);
    s.settleForPreview();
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

  private updatePreviewCamera(dt: number): void {
    const s = this.session;
    if (!s) return;
    const cam = this.rig.camera;
    const garage = this.currentOrbitFor === 'garage';
    const centre = s.vehicle.position;
    this.orbitAngle += dt * (garage ? 0.22 : 0.085);
    const radius = garage ? 7.6 : 8.8;
    const height = garage ? 1.55 : 1.9;
    const a = this.orbitAngle;
    const px = centre.x + Math.sin(a) * radius;
    const pz = centre.z + Math.cos(a) * radius;
    let py = centre.y + height + Math.sin(a * 0.6) * 0.18;
    const gh = s.groundHeightAt(px, pz) + 0.55;
    if (py < gh) py = gh;
    cam.position.set(px, py, pz);
    cam.up.set(0, 1, 0);
    cam.lookAt(centre.x, centre.y + (garage ? 0.42 : 0.62), centre.z);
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
    this.gradePass.uniforms.uSaturation.value = 1.08;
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
    if (this.session) this.session.setTransmission(this.settings.controls.transmission);
    if (opts.textureChanged || this.pendingMatsQuality) {
      this.pendingMatsQuality = this.settings.graphics.textureQuality;
      if (this.state === 'menu') {
        void this.rebuildPreviewForMaterials();
      }
    }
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
    this.audio.setSettings(this.settings.audio);
    this.sky.setWeather(this.settings.game.weather, false);
    this.applyGraphics();
    if (this.session) this.session.setTransmission(this.settings.controls.transmission);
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
    } else if (screen === 'menu' || screen === 'modes' || screen === 'credits' || screen === 'stats' || screen === 'settings') {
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
    if (!VEHICLES.some((v) => v.id === id)) return;
    this.activeCarId = id;
    saveActiveCar(id);
    if (this.state === 'menu') {
      // A different machine needs its own physics + visual build, so rebuild the preview session.
      void this.buildPreview(this.menuScreen === 'garage' ? 'garage' : this.menuScreen);
      this.orbitAngle = 2.3;
      if (this.session) this.session.setWeather(this.menuScreen === 'garage' ? WEATHER_PRESETS.overcast : this.weather);
    }
  }

  onCarConfigChange(id: string, config: CarConfig): void {
    this.carConfigs[id] = { ...config };
    saveCarConfigs(this.carConfigs);
    if (id === this.activeCarId) this.refreshPreviewCar();
  }

  onWeatherSelect(id: WeatherId, ctx: 'menu' | 'game'): void {
    this.weather = WEATHER_PRESETS[id];
    this.settings.game.weather = id;
    saveSettings(this.settings);
    this.sky.setWeather(id, false);
    this.applyGraphics();
    if (ctx === 'menu') {
      if (this.session) {
        this.session.setWeather(this.currentOrbitFor === 'garage' ? WEATHER_PRESETS.overcast : this.weather);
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
    void this.startMode(mode);
  }

  async startMode(mode: GameMode): Promise<void> {
    const token = ++this.loadToken;
    this.audio.unlock();
    this.state = 'loading';
    this.input.setEnabled(false);
    this.ui.closeOverlays();
    this.ui.setHudVisible(false);
    this.ui.showScreen('none');
    const info = MODE_INFO[mode];
    this.ui.showLoading(info.name.toUpperCase(), info.location);
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    if (token !== this.loadToken) return;
    try {
      if (this.settings.graphics.textureQuality !== this.mats.quality) {
        await this.ensureMaterials();
      } else {
        this.disposeSession();
      }
      this.ui.setLoadingProgress(0.55, 'STAGING THE STAGE');
      const car = this.activeCarId;
      const session = new GameSession({
        scene: this.scene, mats: this.mats, mode, vehicleId: car, carConfig: this.carConfigs[car], weather: this.weather,
        shadows: this.settings.graphics.shadows, spotlights: true, transmission: this.settings.controls.transmission,
        countdown: true,
      });
      this.session = session;
      this.mode = mode;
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
      this.ui.toast('FAILED TO LOAD STAGE — TRY A LOWER QUALITY PRESET')