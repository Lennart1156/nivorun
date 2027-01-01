import type { AudioSettings } from '../core/Settings';
import type { WeatherPreset } from '../config/weather';
import type { VehiclePhysics } from '../physics/VehiclePhysics';
import { SURFACES } from '../config/physics';
import { EXHAUST_PROFILE, type ExhaustStyle } from '../config/customization';
import { clamp } from '../core/math';

/**
 * Fully synthesised Web Audio soundscape: engine, turbo, tyres, wind, ambience and impacts.
 * No audio files are loaded; every sound is generated procedurally.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private oscA: OscillatorNode | null = null;
  private oscB: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private intakeGain: GainNode | null = null;
  private intakeFilter: BiquadFilterNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private nitroGain: GainNode | null = null;
  private nitroFilter: BiquadFilterNode | null = null;
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private skidGain: GainNode | null = null;
  private skidFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private ambGain: GainNode | null = null;
  private settings: AudioSettings;
  private volume = 1; // menu fade
  private targetVolume = 1;
  private started = false;
  private failed = false;
  private shiftNoiseTimer = 0;
  private nitroWasActive = false;
  private nitroWasEmpty = false;
  // 5.1 lifecycle, gearbox, exhaust style and precipitation state.
  private engineOn = false;
  private engineStartT = 0;
  private lastGear = '';
  private prevThrottle = 0;
  private prevBoost = 0;
  private exhaustStyle: ExhaustStyle = 'single';
  private precipGain: GainNode | null = null;
  private popTimer = 0;

  constructor(settings: AudioSettings) {
    this.settings = { ...settings };
  }

  get isRunning(): boolean {
    return this.started && this.ctx?.state === 'running';
  }

  /** Call from a user gesture (click/keydown). Safe to call repeatedly. */
  unlock(): void {
    if (this.failed) return;
    try {
      if (!this.ctx) this.build();
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.failed = true;
    }
  }

  setSettings(s: AudioSettings): void {
    this.settings = { ...s };
    this.applyVolumes();
  }

  /** Fade the whole mix (e.g. duck in menus). */
  setMenuMix(menu: boolean): void {
    this.targetVolume = menu ? 0.35 : 1;
  }

  private makeNoise(ctx: AudioContext, seconds = 2.5): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Slightly pink-ish noise from a simple one-pole lowpass over white noise.
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      data[i] = clamp((b0 + b1 + b2 + w * 0.1848) * 0.22, -1, 1);
    }
    return buf;
  }

  private loopNoise(): AudioBufferSourceNode | null {
    if (!this.ctx || !this.noiseBuf) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.start();
    return src;
  }

  private build(): void {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) { this.failed = true; return; }
    const ctx = new Ctor();
    this.ctx = ctx;
    this.noiseBuf = this.makeNoise(ctx, 3);

    const master = ctx.createGain();
    master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 20;
    comp.ratio.value = 5;
    comp.attack.value = 0.006;
    comp.release.value = 0.22;
    master.connect(comp);
    comp.connect(ctx.destination);
    this.master = master;

    // ------------------------------------------------------------------ engine core
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 700;
    engineFilter.Q.value = 1.4;
    engineFilter.connect(engineGain);
    engineGain.connect(master);
    this.engineGain = engineGain;
    this.engineFilter = engineFilter;

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 45;
    const aGain = ctx.createGain();
    aGain.gain.value = 0.5;
    oscA.connect(aGain);
    aGain.connect(engineFilter);
    oscA.start();
    this.oscA = oscA;

    const oscB = ctx.createOscillator();
    oscB.type = 'square';
    oscB.frequency.value = 90;
    const bGain = ctx.createGain();
    bGain.gain.value = 0.22;
    oscB.connect(bGain);
    bGain.connect(engineFilter);
    oscB.start();
    this.oscB = oscB;

    const oscSub = ctx.createOscillator();
    oscSub.type = 'sawtooth';
    oscSub.frequency.value = 22;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.42;
    oscSub.connect(subGain);
    subGain.connect(engineFilter);
    oscSub.start();
    this.oscSub = oscSub;
    this.subGain = subGain;

    // Intake / induction noise
    const intakeFilter = ctx.createBiquadFilter();
    intakeFilter.type = 'bandpass';
    intakeFilter.frequency.value = 380;
    intakeFilter.Q.value = 0.9;
    const intakeGain = ctx.createGain();
    intakeGain.gain.value = 0;
    const intakeSrc = this.loopNoise();
    if (intakeSrc) { intakeSrc.connect(intakeFilter); intakeFilter.connect(intakeGain); intakeGain.connect(master); }
    this.intakeGain = intakeGain;
    this.intakeFilter = intakeFilter;

    // Turbo whistle
    const turboOsc = ctx.createOscillator();
    turboOsc.type = 'sine';
    turboOsc.frequency.value = 2400;
    const turboGain = ctx.createGain();
    turboGain.gain.value = 0;
    turboOsc.connect(turboGain);
    turboGain.connect(master);
    turboOsc.start();
    this.turboOsc = turboOsc;
    this.turboGain = turboGain;

    // Nitro roar: resonant bandpass noise that swells while the boost burns
    const nitroFilter = ctx.createBiquadFilter();
    nitroFilter.type = 'bandpass';
    nitroFilter.frequency.value = 620;
    nitroFilter.Q.value = 0.7;
    const nitroGain = ctx.createGain();
    nitroGain.gain.value = 0;
    const nitroSrc = this.loopNoise();
    if (nitroSrc) { nitroSrc.connect(nitroFilter); nitroFilter.connect(nitroGain); nitroGain.connect(master); }
    this.nitroFilter = nitroFilter;
    this.nitroGain = nitroGain;

    // ------------------------------------------------------------------ tyres
    const tireFilter = ctx.createBiquadFilter();
    tireFilter.type = 'bandpass';
    tireFilter.frequency.value = 1100;
    tireFilter.Q.value = 0.8;
    const tireGain = ctx.createGain();
    tireGain.gain.value = 0;
    const tireSrc = this.loopNoise();
    if (tireSrc) { tireSrc.connect(tireFilter); tireFilter.connect(tireGain); tireGain.connect(master); }
    this.tireFilter = tireFilter;
    this.tireGain = tireGain;

    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 520;
    skidFilter.Q.value = 3.2;
    const skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    const skidSrc = this.loopNoise();
    if (skidSrc) {
      const pre = ctx.createBiquadFilter();
      pre.type = 'lowpass';
      pre.frequency.value = 320;
      skidSrc.connect(pre); pre.connect(skidFilter); skidFilter.connect(skidGain); skidGain.connect(master);
    }
    this.skidFilter = skidFilter;
    this.skidGain = skidGain;

    // ------------------------------------------------------------------ wind & ambience
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 700;
    windFilter.Q.value = 0.5;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    const windSrc = this.loopNoise();
    if (windSrc) { windSrc.connect(windFilter); windFilter.connect(windGain); windGain.connect(master); }
    this.windFilter = windFilter;
    this.windGain = windGain;

    const ambFilter = ctx.createBiquadFilter();
    ambFilter.type = 'lowpass';
    ambFilter.frequency.value = 360;
    const ambGain = ctx.createGain();
    ambGain.gain.value = 0;
    const ambSrc = this.loopNoise();
    if (ambSrc) { ambSrc.connect(ambFilter); ambFilter.connect(ambGain); ambGain.connect(master); }
    this.ambGain = ambGain;

    // 5.1 precipitation hiss (snow / sleet on glass and road; driven by weather.snowRate).
    const precipGain = ctx.createGain();
    precipGain.gain.value = 0;
    const precipFilter = ctx.createBiquadFilter();
    precipFilter.type = 'highpass'; precipFilter.frequency.value = 2400; precipFilter.Q.value = 0.4;
    const precipSrc = this.loopNoise();
    if (precipSrc) { precipSrc.connect(precipFilter); precipFilter.connect(precipGain); precipGain.connect(master); }
    this.precipGain = precipGain;

    this.started = true;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.master) return;
    const s = this.settings;
    const v = s.muted ? 0 : s.master * this.volume;
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.06);
  }

  /** Engine pop / shift event. */
  shift(): void {
    if (!this.ctx || !this.isRunning) return;
    this.shiftNoiseTimer = 0.08;
  }

  /** 5.1: start the drivetrain soundscape (starter crank + idle ramp). */
  startEngine(): void {
    this.engineOn = true;
    this.engineStartT = 0;
    this.lastGear = '';
    this.prevThrottle = 0;
    this.prevBoost = 0;
    this.popTimer = 0;
    const ctx = this.ctx;
    if (!ctx || !this.isRunning || !this.master) return;
    const s = this.settings;
    const vol = s.muted ? 0 : s.master * s.engine * 0.45;
    const t = ctx.currentTime;
    // Starter motor whine then a short combustion catch.
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(64, t);
    o.frequency.exponentialRampToValueAtTime(118, t + 0.42);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 420;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.52);
    o.connect(f); f.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + 0.56);
  }

  /** 5.1: fade the engine out (quit to menu / shutdown). */
  stopEngine(): void {
    this.engineOn = false;
    this.lastGear = '';
  }

  setExhaustStyle(style: ExhaustStyle): void {
    this.exhaustStyle = style;
  }

  /** Short synthesised UI blip; used for menu clicks, toggles and backs. */
  ui(kind: 'click' | 'back' | 'toggle' | 'deny' = 'click'): void {
    const ctx = this.ctx;
    if (!ctx || !this.isRunning || !this.master) return;
    const s = this.settings;
    const vol = s.muted ? 0 : s.master * s.sfx * 0.22;
    const t = ctx.currentTime;
    const f0 = kind === 'back' ? 520 : kind === 'toggle' ? 740 : kind === 'deny' ? 210 : 640;
    const f1 = kind === 'back' ? 360 : kind === 'toggle' ? 920 : kind === 'deny' ? 170 : 820;
    const o = ctx.createOscillator();
    o.type = kind === 'deny' ? 'square' : 'triangle';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + 0.055);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + 0.1);
  }

  /** Exhaust crackle / overrun pop (style pop factor scales the burst and count). */
  private exhaustPop(intensity: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.isRunning || !this.master || !this.noiseBuf) return;
    const s = this.settings;
    const vol = s.muted ? 0 : s.master * s.engine * clamp(intensity, 0.2, 1.6) * 0.5;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 150 + Math.random() * 190;
    f.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07 + Math.random() * 0.05);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 2, 0.16);
  }

  /** Turbo blow-off hiss when the throttle lifts under boost. */
  private blowOff(): void {
    const ctx = this.ctx;
    if (!ctx || !this.isRunning || !this.master || !this.noiseBuf) return;
    const s = this.settings;
    const vol = s.muted ? 0 : s.master * s.engine * 0.3;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.setValueAtTime(2400, t); f.frequency.exponentialRampToValueAtTime(5200, t + 0.3); f.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 1.5, 0.4);
  }

  collision(intensity: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.isRunning || !this.master) return;
    const s = this.settings;
    const vol = s.muted ? 0 : s.master * s.sfx * clamp(intensity, 0.1, 1.4);
    const t = ctx.currentTime;
    // Low thump
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55 * vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + 0.34);
    // Crunch burst
    if (this.noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 900; f.Q.value = 0.7;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.32 * vol, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      src.connect(f); f.connect(ng); ng.connect(this.master);
      src.start(t, Math.random() * 2, 0.2);
    }
  }

  /** Nitro ignition thump + crackle when the boost fires (rising edge in update). */
  private nitroIgnite(): void {
    const ctx = this.ctx;
    if (!ctx || !this.isRunning || !this.master) return;
    const s = this.settings;
    const vol = s.muted ? 0 : s.master * s.engine * 0.9;
    const t = ctx.currentTime;
    // Low pressure thump.
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, t);
    osc.frequency.exponentialRampToValueAtTime(44, t + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.42 * vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + 0.28);
    // Ignition crackle burst (band-passed noise).
    if (this.noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.setValueAtTime(1500, t); f.frequency.exponentialRampToValueAtTime(620, t + 0.16); f.Q.value = 1.1;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.exponentialRampToValueAtTime(0.5 * vol, t + 0.008);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
      src.connect(f); f.connect(ng); ng.connect(this.master);
      src.start(t, Math.random() * 2, 0.22);
    }
  }

  /** Short afterburn pop when the boost cuts out. */
  private nitroShutoff(): void {
    const ctx = this.ctx;
    if (!ctx || !this.isRunning || !this.master) return;
    const s = this.settings;
    const vol = s.muted ? 0 : s.master * s.engine * 0.65;
    const t = ctx.currentTime;
    if (this.noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.setValueAtTime(780, t); f.frequency.exponentialRampToValueAtTime(260, t + 0.2); f.Q.value = 0.8;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.34 * vol, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
      src.connect(f); f.connect(ng); ng.connect(this.master);
      src.start(t, Math.random() * 2, 0.28);
    }
  }

  /** Dull double click when boost is requested but the tank is below the minimum level. */
  private nitroDenied(): void {
    const ctx = this.ctx;
    if (!ctx || !this.isRunning || !this.master) return;
    const s = this.settings;
    const vol = s.muted ? 0 : s.master * s.sfx * 0.28;
    const t = ctx.currentTime;
    for (const dt of [0, 0.07]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = dt === 0 ? 190 : 150;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + dt);
      g.gain.exponentialRampToValueAtTime(vol, t + dt + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.055);
      o.connect(g); g.connect(this.master);
      o.start(t + dt); o.stop(t + dt + 0.07);
    }
  }

  /** Short UI/feedback chime (checkpoint, finish). */
  chime(finish = false): void {
    const ctx = this.ctx;
    if (!ctx || !this.isRunning || !this.master) return;
    const s = this.settings;
    const vol = s.muted ? 0 : s.master * s.sfx * 0.5;
    const t = ctx.currentTime;
    const notes = finish ? [523.25, 659.25, 783.99, 1046.5] : [880, 1174.66];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const g = ctx.createGain();
      const st = t + i * (finish ? 0.11 : 0.07);
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(vol * 0.35, st + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.3);
      o.connect(g); g.connect(this.master!);
      o.start(st); o.stop(st + 0.34);
    });
  }

  update(dt: number, vehicle: VehiclePhysics | null, weather: WeatherPreset): void {
    const ctx = this.ctx;
    if (!ctx || !this.started || !this.master) return;
    const now = ctx.currentTime;
    // Menu volume fade
    this.volume += (this.targetVolume - this.volume) * clamp(dt * 3, 0, 1);
    const s = this.settings;
    const masterVol = s.muted ? 0 : s.master * this.volume;
    this.master.gain.setTargetAtTime(masterVol, now, 0.05);
    const smooth = (p: AudioParam, value: number, tc = 0.04): void => { p.setTargetAtTime(value, now, tc); };
    if (!vehicle || !this.engineOn) {
      this.nitroWasActive = false;
      this.nitroWasEmpty = false;
      this.prevThrottle = 0;
      this.prevBoost = 0;
      this.lastGear = '';
      if (this.precipGain) smooth(this.precipGain.gain, 0, 0.2);
      smooth(this.engineGain!.gain, 0, 0.08);
      smooth(this.intakeGain!.gain, 0, 0.08);
      smooth(this.turboGain!.gain, 0, 0.08);
      if (this.nitroGain) smooth(this.nitroGain.gain, 0, 0.08);
      smooth(this.tireGain!.gain, 0, 0.08);
      smooth(this.skidGain!.gain, 0, 0.08);
      smooth(this.windGain!.gain, 0, 0.1);
      smooth(this.ambGain!.gain, 0.09 * s.ambience * (0.7 + 0.5 * weather.windStrength), 0.3);
      return;
    }
    const eng = vehicle.spec.engine;
    const rpm = vehicle.rpm;
    const rpmN = clamp((rpm - eng.idleRpm) / (eng.maxRpm - eng.idleRpm), 0, 1.1);
    const load = vehicle.engineLoad;
    const throttle = vehicle.throttle;
    const speed = Math.abs(vehicle.forwardSpeed);
    const style = EXHAUST_PROFILE[this.exhaustStyle] ?? EXHAUST_PROFILE.single;
    // Realistic startup: the engine catches and ramps from crank speed to idle.
    this.engineStartT += dt;
    const startFactor = clamp(this.engineStartT / 0.7, 0, 1);
    // Gear-change edge detection (calls the existing shift pop only on real shifts).
    const gear = String(vehicle.gearLabel ?? '');
    if (this.lastGear !== '' && gear !== this.lastGear && gear !== 'N' && vehicle.rpm > eng.idleRpm * 0.9) this.shift();
    this.lastGear = gear;
    // Firing frequency for a four-stroke engine (exhaust layout shifts the note).
    const fire = (rpm / 60) * (eng.cylinders / 2) * eng.tone * style.tone;
    smooth(this.oscA!.frequency, fire, 0.025);
    smooth(this.oscB!.frequency, fire * 2.01, 0.025);
    smooth(this.oscSub!.frequency, fire * 0.5, 0.03);
    smooth(this.subGain!.gain, 0.28 + (1 - rpmN) * 0.25, 0.05);
    const cutoff = 280 + throttle * 1500 + rpmN * 1500 + load * 500;
    smooth(this.engineFilter!.frequency, cutoff, 0.04);
    smooth(this.engineFilter!.Q, 1.1 + throttle * 1.6 + rpmN * 0.8, 0.05);
    const engVol = (0.055 + 0.11 * throttle + 0.07 * load + 0.05 * rpmN) * s.engine * style.volume * startFactor * (vehicle.shiftTimer > 0 ? 0.55 : 1);
    smooth(this.engineGain!.gain, engVol * 0.55, 0.035);
    smooth(this.intakeGain!.gain, (0.006 + throttle * 0.075 * (0.4 + rpmN)) * s.engine, 0.04);
    smooth(this.intakeFilter!.frequency, 260 + rpmN * 1500 + throttle * 300, 0.05);

    // Turbo
    if (eng.turbo) {
      smooth(this.turboOsc!.frequency, 1900 + rpmN * 3300 + vehicle.boost * 900, 0.06);
      smooth(this.turboGain!.gain, vehicle.boost * (0.012 + throttle * 0.02) * s.engine, 0.07);
    } else {
      smooth(this.turboGain!.gain, 0, 0.1);
    }

    // Nitro ignition / cut-out / denied feedback (edges only, cheap one-shot nodes).
    if (vehicle.nitroActive && !this.nitroWasActive) this.nitroIgnite();
    else if (!vehicle.nitroActive && this.nitroWasActive) this.nitroShutoff();
    if (vehicle.nitroEmpty && !this.nitroWasEmpty) this.nitroDenied();
    this.nitroWasActive = vehicle.nitroActive;
    this.nitroWasEmpty = vehicle.nitroEmpty;

    // 5.1 overrun pops on throttle lift and turbo blow-off under boost.
    if (this.prevThrottle > 0.55 && throttle < 0.15 && rpm > eng.idleRpm + 1400 && startFactor > 0.9) {
      const popChance = (eng.exhaustPop ? 1 : 0.55) * style.pop;
      this.exhaustPop(popChance);
      if (popChance > 1.05) this.popTimer = 0.11;
    }
    if (this.popTimer > 0) {
      this.popTimer -= dt;
      if (this.popTimer <= 0 && throttle < 0.25) { this.exhaustPop(style.pop * 0.8); this.popTimer = 0; }
    }
    if (eng.turbo && this.prevBoost > 0.35 && vehicle.boost < this.prevBoost - 0.18 && throttle < 0.25) this.blowOff();
    this.prevThrottle = throttle;
    this.prevBoost = vehicle.boost;

    // Nitro roar + hiss: a hard-edged bandpass swell that tracks the boost level
    if (this.nitroGain && this.nitroFilter) {
      const nl = clamp(vehicle.nitroLevel, 0, 1);
      smooth(this.nitroGain.gain, nl * (0.11 + throttle * 0.1) * s.engine, 0.05);
      smooth(this.nitroFilter.frequency, 480 + rpmN * 700 + nl * 1200, 0.06);
      smooth(this.nitroFilter.Q, 0.6 + nl * 1.1, 0.08);
    }

    // Tyres: rolling texture + slide howl
    const surf = SURFACES[vehicle.surface];
    let slip = 0;
    for (const w of vehicle.wheels) if (w.grounded) slip = Math.max(slip, w.wheelspin);
    const rollVol = clamp(speed / 42, 0, 1) * (0.025 + surf.rumble * 0.06) * s.tires;
    smooth(this.tireGain!.gain, rollVol, 0.06);
    smooth(this.tireFilter!.frequency, 500 + speed * 26 + surf.rumble * 350, 0.08);
    smooth(this.tireFilter!.Q, 0.6 + surf.rumble * 0.9, 0.08);
    const skidVol = clamp(slip * 1.3 + Math.abs(vehicle.driftAngle) * 0.9, 0, 1) * surf.skidAudio * (0.02 + clamp(speed / 25, 0, 1) * 0.13) * s.tires;
    smooth(this.skidGain!.gain, skidVol, 0.05);
    smooth(this.skidFilter!.frequency, 380 + speed * 10 + slip * 260, 0.06);

    // Wind & ambience
    const windVol = clamp(speed / 55, 0, 1.2) * (0.06 + weather.windStrength * 0.12) * s.wind;
    smooth(this.windGain!.gain, windVol, 0.12);
    smooth(this.windFilter!.frequency, 380 + weather.windStrength * 500 + speed * 9, 0.2);
    smooth(this.ambGain!.gain, (0.05 + weather.windStrength * 0.05 + weather.snowRate * 0.02 + (weather.rainRate ?? 0) * 0.04) * s.ambience, 0.3);
    // Precipitation hiss rises with snowfall and speed, and stays faint in calm weather.
    if (this.precipGain) {
      const precip = weather.snowRate + (weather.rainRate ?? 0) * 1.15;
      const hiss = clamp(precip * 1.3 + speed * 0.008 * precip, 0, 1.4) * 0.075 * s.ambience * startFactor;
      smooth(this.precipGain.gain, hiss, 0.25);
    }
  }

  dispose(): void {
    try {
      if (this.ctx) void this.ctx.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.started = false;
  }
}
