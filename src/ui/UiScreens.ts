import type { GameMode } from '../game/GameSession';
import { MODE_INFO } from '../game/GameSession';
import { WEATHER_ORDER, WEATHER_PRESETS, type WeatherId } from '../config/weather';
import { VEHICLES, getVehicle, vehiclePeakTorque, vehiclePowerHp } from '../config/vehicles';
import { type ActionName } from '../core/Settings';
import {
  CUSTOM_PAINTS, SPOILER_OPTIONS, SPLITTER_OPTIONS, SKIRT_OPTIONS, DIFFUSER_OPTIONS, EXHAUST_OPTIONS,
  TINT_OPTIONS, HEADLIGHT_OPTIONS, UNDERGLOW_OPTIONS, PLATE_OPTIONS, configStats, type CustomizationState,
} from '../config/customization';
import { EVENTS, EVENT_ORDER, eventUnlocked } from '../game/Events';
import { eventRecordFor, isVehicleUnlocked, levelForXp, vehicleUnlockLevel, xpProgress } from '../game/Career';
import { REGIONS } from '../config/regions';
import {
  BRAKE_BALANCE_STEPS, DIFF_OPTIONS, FINAL_DRIVE_OPTIONS, STEERING_OPTIONS, SUSPENSION_OPTIONS, TYRE_OPTIONS,
  defaultSetup, setupSummary, type CarSetup as CarSetupState,
} from '../config/tuning';
import { DIFFICULTY_ORDER, DIFFICULTIES } from '../game/Difficulty';
import { formatNumber, formatTime } from '../core/math';
import { NIVORUN_VERSION } from '../version';
import { UI, ACTION_LABELS, keyLabel, esc, fmtPct, fmtNum2, QUALITY_LABELS, FINISH_LABELS, WEATHER_GLYPHS, MODE_ORDER } from './UI';

declare module './UI' {
  interface UI {
    screenHead(kicker: string, title: string, right?: string): string;
    renderMenu(): void;
    weatherStrip(ctx: 'menu' | 'game'): string;
    renderModes(): void;
    renderEvents(): void;
    renderGarage(): void;
    settingRow(label: string, control: string, hint?: string): string;
    range(path: string, min: number, max: number, step: number, value: number, fmt: (v: number) => string): string;
    toggle(path: string, value: boolean): string;
    select(path: string, value: string, options: { v: string; l: string }[]): string;
    fmtValue(path: string, v: number): string;
    renderSettings(): void;
    renderStats(): void;
    setCareerBackupStatus(text: string): void;
    renderCredits(): void;
  }
}

/** Installs the UI methods declared in this module on the UI prototype. */
export const installUiScreens = (): void => {
  UI.prototype.screenHead = function (this: UI, kicker: string, title: string, right = ''): string {
    return `
      <header class="screen-head">
        <button class="btn-back" data-action="screen" data-screen="menu">‹ BACK</button>
        <div class="screen-title"><small>${esc(kicker)}</small><h2>${esc(title)}</h2></div>
        <div class="screen-head-right">${right}</div>
      </header>`;
  };

  UI.prototype.renderMenu = function (this: UI): void {
    const e = this.engine;
    const car = getVehicle(e.activeCarId);
    const cfg = e.carConfigs[car.id];
    const color = car.paints.find((p) => p.id === cfg.color) ?? car.paints[0];
    const best = e.stats;
    const el = this.$('screen-menu');
    el.innerHTML = `
      <div class="menu-layout">
        <div class="menu-top">
          <div class="brand"><span class="brand-glyph">N</span><div class="brand-text"><b>NIVORUN</b><small>WINTER RALLY SIMULATOR</small></div></div>
          <div class="menu-top-right">
            <span class="chip">${esc(e.weather.name.toUpperCase())}</span>
            <span class="chip">${esc(e.settings.graphics.preset.toUpperCase())} GRAPHICS</span>
            <span class="chip">V${esc(NIVORUN_VERSION)}</span>
          </div>
        </div>
        <div class="menu-main">
          <div class="kicker">POLAR RALLY · KALDVIK PASS · EST. 2026</div>
          <h1 class="menu-title">OWN THE<br><em>FROZEN</em> LINE.</h1>
          <p class="menu-sub">Four original machines. Seven driving worlds — from a frozen mountain pass to a touge tunnel, an autobahn and a neon city at night. A browser rally simulator with raycast suspension, real race setups and a road that fights back.</p>
          <nav class="menu-nav">
            <button class="nav-btn primary" data-action="screen" data-screen="modes"><span>01</span><b>RALLY</b><i>SPRINT · TIME TRIAL · CHECKPOINT · DRIFT · FREE</i></button>
            <button class="nav-btn" data-action="screen" data-screen="events"><span>02</span><b>RACE EVENTS</b><i>12 EVENTS · 7 REGIONS · AI RIVALS · GHOST · LV ${levelForXp(e.career.xp)}</i></button>
            <button class="nav-btn" data-action="screen" data-screen="garage"><span>03</span><b>GARAGE</b><i>${esc(car.brand)} ${esc(car.name)} · CUSTOMISE</i></button>
            <button class="nav-btn" data-action="screen" data-screen="settings"><span>04</span><b>SETTINGS</b><i>GRAPHICS · AUDIO · CONTROLS</i></button>
            <button class="nav-btn" data-action="screen" data-screen="stats"><span>05</span><b>STATISTICS</b><i>${best.sprintBest !== null ? `SPRINT BEST ${formatTime(best.sprintBest)}` : 'NO RUNS RECORDED YET'}</i></button>
            <button class="nav-btn" data-action="screen" data-screen="credits"><span>06</span><b>CREDITS</b><i>ASSETS · LICENCES · TECHNOLOGY</i></button>
          </nav>
        </div>
        <div class="menu-foot">
          <div class="menu-car-card">
            <span class="paint-dot" style="background:#${color.hex.toString(16).padStart(6, '0')}"></span>
            <div><small>ACTIVE MACHINE · ${esc(car.year)}</small><b>${esc(car.brand)} ${esc(car.name)}</b><span>${esc(car.tagline)} · ${vehiclePowerHp(car)} HP · ${car.drivetrain}</span></div>
          </div>
          <div class="menu-hints">W/S THROTTLE &amp; BRAKE · A/D STEER · SPACE HANDBRAKE · SHIFT/CTRL GEARS · N NITRO · C CAMERAS · L LIGHTS · J FOG · V WIPERS · R RESET · ESC PAUSE</div>
        </div>
      </div>`;
  };

  UI.prototype.weatherStrip = function (this: UI, ctx: 'menu' | 'game'): string {
    const cur = this.engine.weather.id;
    return WEATHER_ORDER.map((id) => {
      const w = WEATHER_PRESETS[id];
      return `<button class="weather-btn ${id === cur ? 'active' : ''}" data-action="weather" data-weather="${id}" data-ctx="${ctx}" title="${esc(w.tagline)}">
        <span class="w-glyph">${WEATHER_GLYPHS[id]}</span><span class="w-name">${esc(w.name.toUpperCase())}</span><span class="w-grip">GRIP ${Math.round(w.grip * 100)}%</span>
      </button>`;
    }).join('');
  };

  UI.prototype.renderModes = function (this: UI): void {
    const e = this.engine;
    const st = e.stats;
    const car = getVehicle(e.activeCarId);
    const bestFor = (m: GameMode): string => {
      if (m === 'sprint') return st.sprintBest !== null ? formatTime(st.sprintBest) : '— — —';
      if (m === 'timetrial') return st.timetrialBest !== null ? formatTime(st.timetrialBest) : '— — —';
      if (m === 'checkpoint') return st.checkpointBest > 0 ? `${st.checkpointBest} GATES` : '— — —';
      if (m === 'endless') return st.endlessBest > 0 ? `${formatNumber(st.endlessBest)} M` : '— — —';
      if (m === 'drift') return st.driftBest > 0 ? `${formatNumber(st.driftBest)} PTS` : '— — —';
      return 'NO CLOCK';
    };
    const cards = MODE_ORDER.map((m, i) => {
      const info = MODE_INFO[m];
      return `<article class="mode-card" style="--accent:${info.accent}" data-mode="${m}">
        <div class="mode-card-top"><span class="mode-num">0${i + 1}</span><span class="mode-tag">${esc(info.tag)}</span></div>
        <h3>${esc(info.name.toUpperCase())}</h3>
        <p>${esc(info.description)}</p>
        <div class="mode-loc"><small>LOCATION</small><span>${esc(info.location)}</span></div>
        <div class="mode-best"><small>PERSONAL BEST</small><b>${bestFor(m)}</b></div>
        <button class="btn-primary mode-start" data-action="start" data-mode="${m}">START ${m === 'free' ? 'DRIVING' : m === 'timetrial' ? 'TIME ATTACK' : 'RUN'} <span>›</span></button>
      </article>`;
    }).join('');
    this.$('screen-modes').innerHTML = `
      ${this.screenHead('RALLY', 'SELECT MODE', `<div class="head-car"><small>MACHINE</small><b>${esc(car.brand)} ${esc(car.name)}</b><span>${vehiclePowerHp(car)} HP · ${car.drivetrain} · ${esc(e.settings.controls.transmission.toUpperCase())}</span></div>`)}
      <div class="modes-layout">
        <div class="modes-grid">${cards}</div>
        <div class="modes-options">
          <div class="opt-block">
            <div class="opt-head"><span>WEATHER</span><small>Sets visibility, snowfall and surface grip</small></div>
            <div class="weather-strip">${this.weatherStrip('menu')}</div>
          </div>
          <div class="opt-block compact">
            <div class="opt-head"><span>GEARBOX</span><small>SHIFT / CTRL to change gear in manual</small></div>
            <div class="seg-toggle">
              <button class="${e.settings.controls.transmission === 'auto' ? 'active' : ''}" data-action="set-transmission" data-value="auto">AUTOMATIC</button>
              <button class="${e.settings.controls.transmission === 'manual' ? 'active' : ''}" data-action="set-transmission" data-value="manual">MANUAL</button>
            </div>
          </div>
          <div class="opt-block compact">
            <div class="opt-head"><span>RACE EVENTS</span><small>12 competitive challenges across 7 regions · AI rivals · ghost car</small></div>
            <button class="btn-primary" data-action="screen" data-screen="events">OPEN RACE EVENTS <span>›</span></button>
          </div>
        </div>
      </div>`;
  };

  UI.prototype.renderEvents = function (this: UI): void {
    const e = this.engine;
    const career = e.career;
    const level = levelForXp(career.xp);
    const prog = xpProgress(career.xp);
    const curDiff = e.settings.game.difficulty;
    const diffBtns = DIFFICULTY_ORDER.map((id) => {
      const d = DIFFICULTIES[id];
      return `<button class="diff-btn ${id === curDiff ? 'active' : ''}" data-action="set-difficulty" data-value="${id}">
        <b>${d.name.toUpperCase()}</b><small>PACE ${Math.round(d.pace * 100)}% · MISTAKES ${d.mistakes.toFixed(1)}×</small>
      </button>`;
    }).join('');
    const cards = EVENT_ORDER.map((id, i) => {
      const ev = EVENTS[id];
      const rec = eventRecordFor(career, id);
      const unlocked = eventUnlocked(ev, career);
      let recordText = '— — —';
      if (ev.mode === 'drift') recordText = rec.bestScore > 0 ? `${formatNumber(rec.bestScore)} PTS` : '— — —';
      else if (rec.bestPosition !== null && rec.bestTime !== null) recordText = `P${rec.bestPosition} · ${formatTime(rec.bestTime)}`;
      else if (rec.bestPosition !== null) recordText = `P${rec.bestPosition}`;
      else if (rec.bestTime !== null) recordText = formatTime(rec.bestTime);
      const recTag = ev.mode === 'drift' ? 'BEST SCORE' : ev.mode === 'timetrial' ? 'LAP RECORD' : 'BEST FINISH';
      const status = rec.completed ? 'COMPLETED' : unlocked ? 'OPEN' : `LOCKED · LV ${ev.unlockLevel}`;
      return `<article class="event-card ${unlocked ? '' : 'locked'} ${rec.completed ? 'done' : ''}" style="--accent:${ev.accent}" data-event="${id}">
        <div class="event-top"><span class="event-num">E${i + 1}</span><span class="event-tag">${esc(ev.tagline)}</span></div>
        <h3>${esc(ev.name.toUpperCase())}</h3>
        <p>${esc(ev.description)}</p>
        <div class="event-objective"><small>OBJECTIVE</small><b>${esc(ev.objective)}</b></div>
        <div class="event-meta">
          <div><small>REGION</small><b>${esc(REGIONS[ev.region].name.toUpperCase())}</b></div>
          <div><small>AI DIFFICULTY</small><b>${DIFFICULTIES[curDiff].name.toUpperCase()}</b></div>
          <div><small>${recTag}</small><b>${recordText}</b></div>
          <div><small>REWARD</small><b>+${ev.xp} XP</b></div>
        </div>
        <div class="event-foot">
          <span class="event-status">${status}</span>
          <button class="btn-primary event-start" data-action="start-event" data-event="${id}" ${unlocked ? '' : 'disabled'}>${unlocked ? 'START EVENT' : `UNLOCK AT LEVEL ${ev.unlockLevel}`} <span>›</span></button>
        </div>
      </article>`;
    }).join('');
    this.$('screen-events').innerHTML = `
      ${this.screenHead('COMPETITIVE', 'RACE EVENTS', `<div class="head-car"><small>DRIVER LEVEL ${level}</small><b>${career.xp} XP</b><span>${prog.into} / ${prog.need} XP to next level</span></div>`)}
      <div class="events-layout">
        <div class="events-top">
          <div class="opt-block">
            <div class="opt-head"><span>AI DIFFICULTY</span><small>Changes driver behaviour only — planning, corner use, mistakes and avoidance. Never vehicle physics.</small></div>
            <div class="diff-row">${diffBtns}</div>
          </div>
          <div class="events-career-mini">
            <small>DRIVER PROGRESS</small>
            <div class="xp-bar"><i style="width:${Math.max(2, Math.round((prog.into / Math.max(1, prog.need)) * 100))}%"></i></div>
            <span>LEVEL ${level} · ${Math.round((prog.into / Math.max(1, prog.need)) * 100)}%</span>
            <span>RACES ${career.stats.finishes} · WINS ${career.stats.wins} · PODIUMS ${career.stats.podiums}</span>
          </div>
        </div>
        <div class="events-grid">${cards}</div>
      </div>`;
  };

  UI.prototype.renderGarage = function (this: UI): void {
    const e = this.engine;
    const car = getVehicle(e.activeCarId);
    const cfg = e.carConfigs[car.id];
    const paint = car.paints.find((p) => p.id === cfg.color) ?? car.paints[0];
    const wheelColor = car.wheelColors.find((c) => c.id === cfg.wheelColor) ?? car.wheelColors[0];
    const cs = configStats(car, cfg);
    const customHex = cfg.customColor ? cfg.customColor.toLowerCase() : null;
    const optGroup = (label: string, key: keyof CustomizationState, options: { id: string; name: string }[], current: string): string => {
      const cur = options.find((o) => o.id === current)?.name ?? current;
      return `<div class="custom-group"><div class="custom-label"><span>${label}</span><b>${esc(cur)}</b></div><div class="chips-row">${options.map((o) => `<button class="chip-btn ${o.id === current ? 'active' : ''}" data-action="custom-option" data-key="${key}" data-id="${o.id}">${esc(o.name.toUpperCase())}</button>`).join('')}</div></div>`;
    };
    const statRow = (label: string, v: number): string => `<div class="stat-row"><span>${label}</span><div class="stat-bar"><i style="width:${Math.round(v * 100)}%"></i></div></div>`;
    const list = VEHICLES.map((v) => {
      const active = v.id === car.id;
      const unlocked = isVehicleUnlocked(v.unlockLevel, e.career);
      const c = e.carConfigs[v.id];
      const p = v.paints.find((x) => x.id === c.color) ?? v.paints[0];
      return `<button class="car-item ${active ? 'active' : ''} ${unlocked ? '' : 'locked'}" data-action="garage-car" data-car="${v.id}">
        <span class="paint-dot" style="background:#${p.hex.toString(16).padStart(6, '0')}"></span>
        <span class="car-item-text"><small>${esc(v.brand)} · ${esc(v.year)} · ${v.drivetrain}</small><b>${esc(v.name)}</b><i>${unlocked ? esc(v.tagline) : `LOCKED · REACH DRIVER LEVEL ${vehicleUnlockLevel(v)}`}</i></span>
        <span class="drivetrain-tag dt-${v.drivetrain}">${unlocked ? v.drivetrain : '🔒'}</span>
      </button>`;
    }).join('');
    const setup: CarSetupState = e.carSetups[car.id] ?? defaultSetup();
    const sum = setupSummary(car, setup);
    const curSetup = (key: 'suspension' | 'steering' | 'differential' | 'tyres' | 'finalDrive'): string => setup[key];
    const setupChips = (label: string, key: 'suspension' | 'steering' | 'differential' | 'tyres' | 'finalDrive', options: { id: string; name: string; detail: string }[], current: string): string => {
      const cur = options.find((o) => o.id === current);
      return `<div class="custom-group setup-group"><div class="custom-label"><span>${label}</span><b>${esc(cur?.name.toUpperCase() ?? current)}</b></div>
        <div class="chips-row">${options.map((o) => `<button class="chip-btn ${o.id === current ? 'active' : ''}" data-action="setup-option" data-key="${key}" data-id="${o.id}" title="${esc(o.detail)}">${esc(o.name.toUpperCase())}</button>`).join('')}</div>
        <p class="setup-detail">${esc(cur?.detail ?? '')}</p></div>`;
    };
    const brakeLabel = (v: number): string => v === 50 ? 'STOCK' : v < 50 ? `${50 - v}% REAR` : `${v - 50}% FRONT`;
    const brakeRow = `<div class="custom-group setup-group"><div class="custom-label"><span>BRAKE BALANCE</span><b>FRONT ${Math.round(sum.frontBrakeShare * 100)}% · REAR ${Math.round((1 - sum.frontBrakeShare) * 100)}%</b></div>
      <div class="chips-row">${BRAKE_BALANCE_STEPS.map((v) => `<button class="chip-btn ${setup.brakeBalance === v ? 'active' : ''}" data-action="setup-option" data-key="brakeBalance" data-id="${v}" title="Front brake torque share ${Math.round((car.brakeTorqueFront + (v - 50) * 0.012 * (car.brakeTorqueFront + car.brakeTorqueRear)) / (car.brakeTorqueFront + car.brakeTorqueRear) * 100)}%">${brakeLabel(v)}</button>`).join('')}</div>
      <p class="setup-detail">Moves brake torque between the front and rear axle (base split ${Math.round(car.brakeTorqueFront / (car.brakeTorqueFront + car.brakeTorqueRear) * 100)}:${Math.round(car.brakeTorqueRear / (car.brakeTorqueFront + car.brakeTorqueRear) * 100)}).</p></div>`;
    this.$('screen-garage').innerHTML = `
      ${this.screenHead('GARAGE', 'SHOWROOM', `<div class="head-car"><small>LIVE 3D PREVIEW</small><b>CUSTOMISE · ENGINEER · DRIVE</b><span>Changes apply instantly</span></div>`)}
      <div class="garage-layout">
        <aside class="garage-panel garage-left">
          <h3 class="panel-title">MACHINES</h3>
          <div class="car-list">${list}</div>
          <div class="spec-sheet">
            <h3 class="panel-title">SPECIFICATION</h3>
            <dl>
              <div><dt>Engine</dt><dd>${car.engine.turbo ? 'Turbo' : 'N/A'} ${car.engine.cylinders}-cyl · ${Math.round(car.engine.redlineRpm / 1000 * 10) / 10}k rpm</dd></div>
              <div><dt>Power</dt><dd>${vehiclePowerHp(car)} hp</dd></div>
              <div><dt>Torque</dt><dd>${vehiclePeakTorque(car)} Nm</dd></div>
              <div><dt>Mass</dt><dd>${formatNumber(car.mass)} kg</dd></div>
              <div><dt>Drivetrain</dt><dd>${car.drivetrain}${car.drivetrain === 'AWD' ? ` · ${Math.round(car.awdFrontSplit * 100)}:${Math.round((1 - car.awdFrontSplit) * 100)}` : ''}</dd></div>
              <div><dt>Gearbox</dt><dd>${car.gearRatios.length}-speed · ${Math.round(car.finalDrive * 100) / 100} final</dd></div>
              <div><dt>Tyres</dt><dd>${esc(TYRE_OPTIONS.find((t) => t.id === setup.tyres)?.name ?? 'All-season')} compound · ${Math.round(car.wheelRadius * 2 * 1000)} mm</dd></div>
              <div><dt>Origin</dt><dd>${esc(car.country)}</dd></div>
            </dl>
          </div>
        </aside>
        <div class="garage-space">
          <div class="garage-cam-bar">
            <button data-action="garage-cam" data-dir="-1" aria-label="Previous camera angle">‹ ANGLE</button>
            <span>SHOWROOM ORBIT</span>
            <button data-action="garage-cam" data-dir="1" aria-label="Next camera angle">ANGLE ›</button>
          </div>
          <div class="garage-floor-tag">${esc(car.brand)} ${esc(car.name)} <span>·</span> ${esc(customHex ? 'CUSTOM PAINT' : paint.name.toUpperCase())} <span>·</span> ${esc(FINISH_LABELS[cfg.finish].toUpperCase())}</div>
        </div>
        <aside class="garage-panel garage-right">
          <div class="garage-panel-body">
          <div class="car-headline"><small>${esc(car.brand)} · ${esc(car.year)}</small><h2>${esc(car.name)}</h2><p>${esc(car.description)}</p></div>
          <div class="custom-group">
            <div class="custom-label"><span>PAINT</span><b>${esc(paint.name)}</b></div>
            <div class="swatches">${car.paints.map((p) => `<button class="swatch ${!customHex && p.id === cfg.color ? 'active' : ''}" style="--c:#${p.hex.toString(16).padStart(6, '0')}" data-action="paint" data-id="${p.id}" title="${esc(p.name)}" aria-label="${esc(p.name)}"></button>`).join('')}</div>
            <div class="swatches custom-paints">${CUSTOM_PAINTS.map((p) => `<button class="swatch ${customHex === p.hex ? 'active' : ''}" style="--c:${p.hex}" data-action="custom-paint" data-id="${p.hex}" title="${esc(p.name)}" aria-label="${esc(p.name)}"></button>`).join('')}
              <label class="swatch swatch-picker" style="--c:${customHex ?? '#c8b18a'}" title="Custom colour picker"><input type="color" data-action="custom-color-input" value="${customHex ?? '#c8b18a'}" aria-label="Custom paint colour"></label>
              ${customHex ? `<button class="chip-btn" data-action="custom-paint" data-id="default">FACTORY</button>` : ''}
            </div>
          </div>
          <div class="custom-group">
            <div class="custom-label"><span>FINISH</span><b>${esc(FINISH_LABELS[cfg.finish])}</b></div>
            <div class="chips-row">${car.finishes.map((f) => `<button class="chip-btn ${f === cfg.finish ? 'active' : ''}" data-action="finish" data-id="${f}">${esc(FINISH_LABELS[f].toUpperCase())}</button>`).join('')}</div>
          </div>
          <div class="custom-group">
            <div class="custom-label"><span>WHEELS</span><b>${esc(car.wheelStyles.find((w) => w.id === cfg.wheelStyle)?.name ?? '')}</b></div>
            <div class="chips-row">${car.wheelStyles.map((w) => `<button class="chip-btn ${w.id === cfg.wheelStyle ? 'active' : ''}" data-action="wheel-style" data-id="${w.id}">${esc(w.name.toUpperCase())}</button>`).join('')}</div>
          </div>
          <div class="custom-group">
            <div class="custom-label"><span>WHEEL FINISH</span><b>${esc(wheelColor.name)}</b></div>
            <div class="swatches">${car.wheelColors.map((w) => `<button class="swatch ${w.id === cfg.wheelColor ? 'active' : ''}" style="--c:#${w.hex.toString(16).padStart(6, '0')}" data-action="wheel-color" data-id="${w.id}" title="${esc(w.name)}" aria-label="${esc(w.name)}"></button>`).join('')}</div>
          </div>
          <div class="custom-grid">
            ${optGroup('SPOILER', 'spoiler', SPOILER_OPTIONS, cfg.spoiler)}
            ${optGroup('FRONT SPLITTER', 'splitter', SPLITTER_OPTIONS, cfg.splitter)}
            ${optGroup('SIDE SKIRTS', 'skirts', SKIRT_OPTIONS, cfg.skirts)}
            ${optGroup('REAR DIFFUSER', 'diffuser', DIFFUSER_OPTIONS, cfg.diffuser)}
            ${optGroup('EXHAUST', 'exhaust', EXHAUST_OPTIONS, cfg.exhaust)}
            ${optGroup('WINDOW TINT', 'tint', TINT_OPTIONS, cfg.tint)}
            ${optGroup('HEADLIGHTS', 'headlights', HEADLIGHT_OPTIONS, cfg.headlights)}
            ${optGroup('UNDERGLOW', 'underglow', UNDERGLOW_OPTIONS, cfg.underglow)}
            ${optGroup('LICENCE PLATE', 'plate', PLATE_OPTIONS, cfg.plate)}
          </div>
          <div class="custom-group">
            <div class="custom-label"><span>TUNING PREVIEW · EST.</span><b>${car.drivetrain} · +${cs.downforcePct}% AERO</b></div>
            <div class="stat-bars">
              ${statRow('POWER', cs.power)}${statRow('GRIP', cs.grip)}${statRow('DRIFT', cs.drift)}${statRow('STABILITY', cs.stability)}
            </div>
            <p class="tune-note">Aero parts change the look and the estimated downforce / grip figures. Engine output stays stock.</p>
          </div>
          <div class="setup-panel">
            <div class="custom-label setup-head"><span>RACE SETUP · LIVE PHYSICS</span><b>${setup.suspension === 'stock' && setup.brakeBalance === 50 && setup.steering === 'stock' && setup.differential === 'limited' && setup.tyres === 'allseason' && setup.finalDrive === 'stock' ? 'FACTORY STOCK' : 'CUSTOM'}</b></div>
            <p class="setup-summary">FINAL DRIVE ${sum.finalDrive.toFixed(2)} · SPRING ×${sum.springMul.toFixed(2)} · DIFF ${Math.round(sum.diffTransfer * 100)}% · TYRES ${(TYRE_OPTIONS.find((t) => t.id === sum.tyreCompound)?.name ?? sum.tyreCompound).toUpperCase()}</p>
            ${setupChips('SUSPENSION', 'suspension', SUSPENSION_OPTIONS, curSetup('suspension'))}
            ${brakeRow}
            ${setupChips('STEERING', 'steering', STEERING_OPTIONS, curSetup('steering'))}
            ${setupChips('DIFFERENTIAL', 'differential', DIFF_OPTIONS, curSetup('differential'))}
            ${setupChips('TYRES', 'tyres', TYRE_OPTIONS, curSetup('tyres'))}
            ${setupChips('FINAL DRIVE', 'finalDrive', FINAL_DRIVE_OPTIONS, curSetup('finalDrive'))}
            <p class="tune-note">Each setup option changes the Rapier vehicle simulation directly (spring/damper rates, brake split, steering rate and lock, differential transfer, surface grip and gear ratio). AI cars always run the factory setup.</p>
          </div>
          </div>
          <div class="garage-actions">
            <button class="btn-primary" data-action="screen" data-screen="modes">TAKE IT TO THE PASS <span>›</span></button>
          </div>
        </aside>
      </div>`;
  };

  UI.prototype.settingRow = function (this: UI, label: string, control: string, hint = ''): string {
    return `<div class="set-row"><div class="set-label"><span>${label}</span>${hint ? `<small>${hint}</small>` : ''}</div><div class="set-control">${control}</div></div>`;
  };

  UI.prototype.range = function (this: UI, path: string, min: number, max: number, step: number, value: number, fmt: (v: number) => string): string {
    return `<div class="range-wrap"><input type="range" data-path="${path}" data-kind="range" data-fmt="${path}" min="${min}" max="${max}" step="${step}" value="${value}"><output data-out="${path}">${fmt(value)}</output></div>`;
  };

  UI.prototype.toggle = function (this: UI, path: string, value: boolean): string {
    return `<label class="switch"><input type="checkbox" data-path="${path}" data-kind="bool" ${value ? 'checked' : ''}><span></span></label>`;
  };

  UI.prototype.select = function (this: UI, path: string, value: string, options: { v: string; l: string }[]): string {
    return `<select data-path="${path}" data-kind="select">${options.map((o) => `<option value="${o.v}" ${o.v === value ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select>`;
  };

  UI.prototype.fmtValue = function (this: UI, path: string, v: number): string {
    if (path === 'graphics.renderScale') return fmtPct(v);
    if (path === 'graphics.pixelRatioCap') return `${v.toFixed(2)}×`;
    if (path === 'graphics.reflections') return fmtPct(v);
    if (path === 'graphics.viewDistance') return `${v.toFixed(2)}×`;
    if (path === 'graphics.effects') return fmtPct(v);
    if (path === 'camera.distance') return `${v.toFixed(2)}×`;
    if (path === 'camera.height') return `${v.toFixed(2)}×`;
    if (path === 'camera.fov') return `${v.toFixed(2)}×`;
    if (path === 'camera.shake') return `${Math.round(v * 100)}%`;
    if (path === 'camera.focalMm') return `${v.toFixed(0)} mm · ${(2 * Math.atan(12 / v) * 180 / Math.PI).toFixed(0)}°`;
    if (path === 'camera.seatX' || path === 'camera.seatY' || path === 'camera.seatZ') return `${v >= 0 ? '+' : ''}${Math.round(v * 100)} cm`;
    if (path === 'camera.tilt') return `${v >= 0 ? '+' : ''}${((v * 180) / Math.PI).toFixed(1)}°`;
    if (path === 'camera.distortion') return `${Math.round(v * 100)}%`;
    if (path === 'camera.vignette') return fmtPct(v);
    if (path === 'camera.chromatic') return v <= 0.00001 ? 'OFF' : `${(v * 10000).toFixed(0)} ×10⁻³`;
    if (path === 'controls.steeringSensitivity') return `${v.toFixed(2)}×`;
    if (path === 'controls.steeringDeadzone') return `${Math.round(v * 100)}%`;
    if (path.startsWith('audio.')) return fmtPct(v);
    return fmtNum2(v);
  };

  UI.prototype.renderSettings = function (this: UI): void {
    const e = this.engine;
    const g = e.settings.graphics;
    const c = e.settings.camera;
    const a = e.settings.audio;
    const ctrl = e.settings.controls;
    const tabs: { id: string; label: string }[] = [
      { id: 'graphics', label: 'GRAPHICS' }, { id: 'camera', label: 'CAMERA' }, { id: 'audio', label: 'AUDIO' },
      { id: 'controls', label: 'CONTROLS' }, { id: 'game', label: 'GAME' },
    ];
    const tab = this.settingsTab;
    let body = '';

    if (tab === 'graphics') {
      const presetBtns = [{ id: 'low', label: 'LOW' }, { id: 'medium', label: 'MEDIUM' }, { id: 'high', label: 'HIGH' }, { id: 'ultra', label: 'ULTRA' }]
        .map((p) => `<button class="preset-btn ${g.preset === p.id ? 'active' : ''}" data-action="preset" data-preset="${p.id}">${p.label}</button>`).join('');
      body = `
        <div class="settings-group">
          <h3>QUALITY PRESET</h3>
          <div class="preset-grid">${presetBtns}<div class="preset-note">${g.preset === 'custom' ? 'CUSTOM — individual overrides active' : (QUALITY_LABELS.find((q) => q.id === g.preset)?.note ?? '')}</div></div>
          <div class="set-grid">
            ${this.settingRow('Shadows', this.toggle('graphics.shadows', g.shadows), 'Sun shadow map around the car')}
            ${this.settingRow('Shadow resolution', this.select('graphics.shadowSize', String(g.shadowSize), [512, 1024, 2048, 4096].map((s) => ({ v: String(s), l: `${s} × ${s}` }))))}
            ${this.settingRow('Anti-aliasing', this.toggle('graphics.antialias', g.antialias), 'SMAA post-process')}
            ${this.settingRow('Bloom', this.toggle('graphics.bloom', g.bloom), 'HDR glow on lights and snow')}
            ${this.settingRow('Motion blur', this.toggle('graphics.motionBlur', g.motionBlur), 'Radial speed blur')}
            ${this.settingRow('Colour grading', this.toggle('graphics.colorGrading', g.colorGrading), 'Filmic grade and vignette')}
            ${this.settingRow('Adaptive quality', this.toggle('graphics.adaptiveQuality', g.adaptiveQuality), 'Lowers render resolution if FPS drops')}
            ${this.settingRow('Show FPS diagnostics', this.toggle('graphics.showFps', g.showFps), 'Also toggled with F3')}
            ${this.settingRow('Render scale', this.range('graphics.renderScale', 0.5, 1, 0.05, g.renderScale, (v) => fmtPct(v)))}
            ${this.settingRow('Resolution cap', this.range('graphics.pixelRatioCap', 0.75, 2, 0.05, g.pixelRatioCap, (v) => `${v.toFixed(2)}×`), 'Maximum device pixel ratio')}
            ${this.settingRow('Effects density', this.range('graphics.effects', 0, 1, 0.05, g.effects, (v) => fmtPct(v)), 'Snowfall, spray, bloom mix')}
            ${this.settingRow('View distance', this.range('graphics.viewDistance', 0.5, 1.4, 0.05, g.viewDistance, (v) => `${v.toFixed(2)}×`), 'Tree LOD and draw distance')}
            ${this.settingRow('Texture quality', this.select('graphics.textureQuality', g.textureQuality, [{ v: 'low', l: 'Low · 128 px' }, { v: 'medium', l: 'Medium · 256 px' }, { v: 'high', l: 'High · 512 px' }]), 'Applies immediately in menus, on next run while driving')}
          </div>
        </div>`;
    } else if (tab === 'camera') {
      const cf = (p: string) => (v: number): string => this.fmtValue(p, v);
      body = `
        <div class="settings-group">
          <h3>COCKPIT &amp; LENS</h3>
          <div class="set-grid">
            ${this.settingRow('Lens focal length', this.range('camera.focalMm', 14, 40, 1, c.focalMm, cf('camera.focalMm')), '35 mm full-frame equivalent for the cockpit view')}
            ${this.settingRow('Seat height', this.range('camera.seatY', -0.08, 0.16, 0.01, c.seatY, cf('camera.seatY')))}
            ${this.settingRow('Seat forward / back', this.range('camera.seatZ', -0.22, 0.22, 0.01, c.seatZ, cf('camera.seatZ')))}
            ${this.settingRow('Seat lateral', this.range('camera.seatX', -0.12, 0.12, 0.01, c.seatX, cf('camera.seatX')))}
            ${this.settingRow('View tilt', this.range('camera.tilt', -0.14, 0.14, 0.01, c.tilt, cf('camera.tilt')))}
            ${this.settingRow('Lens distortion', this.range('camera.distortion', 0, 0.5, 0.01, c.distortion, cf('camera.distortion')), 'Barrel distortion of the lens model')}
            ${this.settingRow('Vignette', this.range('camera.vignette', 0, 0.85, 0.05, c.vignette, cf('camera.vignette')))}
            ${this.settingRow('Chromatic aberration', this.range('camera.chromatic', 0, 0.004, 0.0002, c.chromatic, cf('camera.chromatic')), 'Off by default')}
            ${this.settingRow('Live mirrors', this.toggle('camera.mirrors', c.mirrors), 'Side and rear-view mirror render targets')}
          </div>
        </div>
        <div class="settings-group">
          <h3>CHASE CAMERA</h3>
          <div class="set-grid">
            ${this.settingRow('Camera distance', this.range('camera.distance', 0.7, 1.4, 0.02, c.distance, (v) => `${v.toFixed(2)}×`))}
            ${this.settingRow('Camera height', this.range('camera.height', 0.6, 1.6, 0.02, c.height, (v) => `${v.toFixed(2)}×`))}
            ${this.settingRow('Field of view', this.range('camera.fov', 0.8, 1.3, 0.02, c.fov, (v) => `${v.toFixed(2)}×`))}
            ${this.settingRow('Camera shake', this.range('camera.shake', 0, 1.5, 0.05, c.shake, (v) => `${Math.round(v * 100)}%`), 'Impacts, slides and rough surfaces')}
          </div>
          <p class="settings-note">Every run starts in the cockpit. Cycle cameras with <b>C</b> or the gamepad Y / Triangle button: Chase, Cockpit, Hood, Bumper and Orbit. In Orbit drag with the mouse and use the wheel to zoom. Cockpit keys: <b>L</b> headlights (off / low / high), <b>J</b> fog lights, <b>V</b> wipers.</p>
        </div>`;
    } else if (tab === 'audio') {
      body = `
        <div class="settings-group">
          <h3>MIX</h3>
          <div class="set-grid">
            ${this.settingRow('Master volume', this.range('audio.master', 0, 1, 0.02, a.master, (v) => fmtPct(v)))}
            ${this.settingRow('Engine', this.range('audio.engine', 0, 1, 0.02, a.engine, (v) => fmtPct(v)))}
            ${this.settingRow('Tyres', this.range('audio.tires', 0, 1, 0.02, a.tires, (v) => fmtPct(v)))}
            ${this.settingRow('Wind', this.range('audio.wind', 0, 1, 0.02, a.wind, (v) => fmtPct(v)))}
            ${this.settingRow('Ambience', this.range('audio.ambience', 0, 1, 0.02, a.ambience, (v) => fmtPct(v)))}
            ${this.settingRow('Effects', this.range('audio.sfx', 0, 1, 0.02, a.sfx, (v) => fmtPct(v)), 'Impacts, checkpoints, chimes')}
            ${this.settingRow('Mute all audio', this.toggle('audio.muted', a.muted))}
          </div>
          <p class="settings-note">Every sound is synthesised live with the Web Audio API: engine firing pulses, turbo spool, tyre roar, wind and impacts. No audio samples are loaded.</p>
        </div>`;
    } else if (tab === 'controls') {
      const binds = (Object.keys(ACTION_LABELS) as ActionName[]).map((a2) => {
        const capturing = this.bindingCapture === a2;
        return `<button class="bind-btn ${capturing ? 'capturing' : ''}" data-action="bind" data-bind="${a2}"><span>${ACTION_LABELS[a2]}</span><kbd>${capturing ? 'PRESS A KEY…' : esc(keyLabel(ctrl.bindings[a2] ?? ''))}</kbd></button>`;
      }).join('');
      body = `
        <div class="settings-group">
          <h3>KEYBOARD BINDINGS</h3>
          <div class="bind-grid">${binds}</div>
          <p class="settings-note">Click a binding, then press a key. Escape cancels. Arrow keys always work as secondary driving controls, and R / C / Esc stay available on their defaults.</p>
        </div>
        <div class="settings-group">
          <h3>DRIVING</h3>
          <div class="set-grid">
            ${this.settingRow('Gearbox', `<div class="seg-toggle small"><button class="${ctrl.transmission === 'auto' ? 'active' : ''}" data-action="set-transmission" data-value="auto">AUTO</button><button class="${ctrl.transmission === 'manual' ? 'active' : ''}" data-action="set-transmission" data-value="manual">MANUAL</button></div>`, 'In manual use Shift / Ctrl to change gear; hold brake at standstill to reverse.')}
            ${this.settingRow('Steering sensitivity', this.range('controls.steeringSensitivity', 0.5, 1.6, 0.05, ctrl.steeringSensitivity, (v) => `${v.toFixed(2)}×`))}
            ${this.settingRow('Stick deadzone', this.range('controls.steeringDeadzone', 0, 0.3, 0.01, ctrl.steeringDeadzone, (v) => `${Math.round(v * 100)}%`), 'Gamepad and touch')}
            ${this.settingRow('Touch controls', this.select('controls.touchControls', ctrl.touchControls, [{ v: 'auto', l: 'Auto (touch devices)' }, { v: 'on', l: 'Always on' }, { v: 'off', l: 'Off' }]))}
            ${this.settingRow('Gamepad vibration', this.toggle('controls.vibration', ctrl.vibration), 'Impacts on supported controllers')}
          </div>
        </div>`;
    } else {
      body = `
        <div class="settings-group">
          <h3>DRIVER &amp; WEATHER</h3>
          <div class="set-grid">
            ${this.settingRow('Driver name', `<input type="text" class="text-input" data-path="game.driverName" data-kind="text" maxlength="14" value="${esc(e.settings.game.driverName)}" spellcheck="false">`, 'Shown on the HUD')}
            ${this.settingRow('Default weather', this.select('game.weather', e.settings.game.weather, WEATHER_ORDER.map((id) => ({ v: id, l: WEATHER_PRESETS[id].name }))), 'Can also be switched live from the pause menu')}
            ${this.settingRow('AI difficulty', this.select('game.difficulty', e.settings.game.difficulty, DIFFICULTY_ORDER.map((id) => ({ v: id, l: `${DIFFICULTIES[id].name} · pace ${Math.round(DIFFICULTIES[id].pace * 100)}%` }))), 'AI race opponents: behaviour, not physics')}
            ${this.settingRow('Ghost car', this.toggle('game.ghosts', e.settings.game.ghosts), 'Show your best clean lap ghost in time trial')}
          </div>
          <p class="settings-note">Weather changes grip, fog, cloud cover, snowfall density and lighting. Heavy snow cuts grip to 82% and fills the air with snow; polar clear restores full grip with crisp low-sun shadows. AI difficulty changes how drivers plan corners, use grip, make mistakes and avoid traffic — never their car's power or grip.</p>
        </div>`;
    }

    const fromPause = this.settingsFromPause;
    this.$('screen-settings').innerHTML = `
      <header class="screen-head">
        <button class="btn-back" data-action="settings-back">‹ BACK</button>
        <div class="screen-title"><small>${fromPause ? 'PAUSED SESSION' : 'CONFIGURATION'}</small><h2>SETTINGS</h2></div>
        <div class="screen-head-right"><button class="btn-ghost" data-action="settings-reset">RESET TO DEFAULTS</button></div>
      </header>
      <div class="settings-layout">
        <nav class="settings-tabs">${tabs.map((t) => `<button class="settings-tab ${t.id === tab ? 'active' : ''}" data-action="settings-tab" data-tab="${t.id}">${t.label}</button>`).join('')}</nav>
        <div class="settings-body" id="settings-body">${body}</div>
      </div>`;
  };

  UI.prototype.renderStats = function (this: UI): void {
    const st = this.engine.stats;
    const career = this.engine.career;
    const prog = xpProgress(career.xp);
    const fmtSprint = st.sprintBest !== null ? formatTime(st.sprintBest) : '— — —';
    const rs = career.stats;
    const history = Array.isArray(career.history) ? career.history : [];
    const eventCards = EVENT_ORDER.map((id) => {
      const ev = EVENTS[id];
      const rec = eventRecordFor(career, id);
      const unlocked = eventUnlocked(ev, career);
      let best = '— — —';
      if (ev.mode === 'drift') best = rec.bestScore > 0 ? `${formatNumber(rec.bestScore)} PTS` : '— — —';
      else if (rec.bestPosition !== null && rec.bestTime !== null) best = `P${rec.bestPosition} · ${formatTime(rec.bestTime)}`;
      else if (rec.bestTime !== null) best = formatTime(rec.bestTime);
      else if (rec.bestPosition !== null) best = `P${rec.bestPosition}`;
      return `<div class="career-event ${rec.completed ? 'done' : ''} ${unlocked ? '' : 'locked'}" style="--accent:${ev.accent}">
        <span class="ce-state">${rec.completed ? '✓ COMPLETED' : unlocked ? 'OPEN' : `LOCKED LV ${ev.unlockLevel}`}</span>
        <b>${esc(ev.name.toUpperCase())}</b>
        <small>${esc(ev.objective)}</small>
        <div class="ce-foot"><span>${best}</span><span>${rec.runs} RUN${rec.runs === 1 ? '' : 'S'}</span></div>
      </div>`;
    }).join('');
    const backupStatus = document.getElementById('career-backup-status')?.textContent ?? '';
    const lastBackup = this.lastBackupStatus ?? backupStatus;
    this.$('screen-stats').innerHTML = `
      ${this.screenHead('CAREER', 'STATISTICS', `<div class="career-actions"><button class="btn-ghost" data-action="career-export">EXPORT BACKUP</button><button class="btn-ghost" data-action="career-import">IMPORT BACKUP</button><button class="btn-ghost" data-action="stats-reset">RESET STATISTICS</button></div>`)}
      <div class="stats-layout">
        <div class="career-panel">
          <div class="career-level">
            <div class="cl-badge"><small>DRIVER LEVEL</small><b>${levelForXp(career.xp)}</b></div>
            <div class="cl-bar"><div class="cl-line"><b>${career.xp} XP TOTAL</b><span>${prog.into} / ${prog.need} XP TO LEVEL ${prog.level + 1}</span></div><div class="xp-bar"><i style="width:${Math.max(2, Math.round((prog.into / Math.max(1, prog.need)) * 100))}%"></i></div></div>
          </div>
          <div class="career-stats">
            <div><small>RACE STARTS</small><b>${rs.starts}</b></div>
            <div><small>FINISHES</small><b>${rs.finishes}</b></div>
            <div><small>WINS</small><b>${rs.wins}</b></div>
            <div><small>PODIUMS</small><b>${rs.podiums}</b></div>
            <div><small>BEST FINISH</small><b>${rs.bestPosition !== null ? `P${rs.bestPosition}` : '— — —'}</b></div>
          </div>
          <div class="career-events">${eventCards}</div>
          <div class="career-history">
            <h3 class="panel-title">RECENT RUNS</h3>
            ${history.length === 0 ? '<p class="stats-note">No completed event runs yet. Finish an event to record it here.</p>' : `<ul class="history-list">${history.slice(0, 12).map((h) => {
              const ev = EVENTS[h.eventId as keyof typeof EVENTS];
              const result = ev && ev.mode === 'drift' ? `${formatNumber(h.score)} PTS` : h.position !== null ? `P${h.position}${h.time > 0 ? ` · ${formatTime(h.time)}` : ''}` : h.time > 0 ? formatTime(h.time) : '—';
              return `<li class="history-item ${h.completed ? 'done' : ''}"><span class="hi-badge">${h.completed ? '✓' : '·'}</span><b>${esc(ev?.name.toUpperCase() ?? h.eventId)}</b><span>${result}</span><span>+${h.xpGained} XP</span><small>${new Date(h.at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</small></li>`;
            }).join('')}</ul>`}
          </div>
          <div class="career-unlocks">
            <h3 class="panel-title">MACHINE UNLOCKS</h3>
            <div class="unlock-list">${VEHICLES.map((v) => {
              const lv = vehicleUnlockLevel(v);
              const ok = isVehicleUnlocked(v.unlockLevel, career);
              return `<div class="unlock-item ${ok ? 'ok' : 'locked'}"><span class="paint-dot" style="background:#${v.paints[0].hex.toString(16).padStart(6, '0')}"></span><b>${esc(v.brand)} ${esc(v.name)}</b><small>${ok ? 'UNLOCKED' : `DRIVER LEVEL ${lv}`}</small></div>`;
            }).join('')}</div>
          </div>
        </div>
        <div class="stats-hero">
          <div class="stat-card big"><small>KALDVIK SPRINT · PERSONAL BEST</small><b>${fmtSprint}</b><span>${st.sprintBest !== null ? `${esc(WEATHER_PRESETS[st.sprintBestWeather as WeatherId]?.name ?? st.sprintBestWeather ?? '')} · 1.70 km stage` : 'Complete a clean sprint to set a time'}</span></div>
          <div class="stat-card big"><small>DISTANCE CHALLENGE · LONGEST RUN</small><b>${st.endlessBest > 0 ? `${formatNumber(st.endlessBest)} <em>M</em>` : '— — —'}</b><span>${st.endlessBest > 0 ? `${(st.endlessBest / 1000).toFixed(2)} km of procedurally built road` : 'No run recorded yet'}</span></div>
          <div class="stat-card big"><small>DRIFT CHALLENGE · HIGH SCORE</small><b>${st.driftBest > 0 ? `${formatNumber(st.driftBest)} <em>PTS</em>` : '— — —'}</b><span>${st.driftBest > 0 ? '90 seconds on the frozen lake' : 'Bank a combo on the lake pad'}</span></div>
          <div class="stat-card big"><small>TIME TRIAL · LAP RECORD</small><b>${st.timetrialBest !== null ? formatTime(st.timetrialBest) : '— — —'}</b><span>${st.timetrialBest !== null ? 'Fastest clean lap of Kaldvik Pass' : 'Finish a clean lap against the clock'}</span></div>
          <div class="stat-card big"><small>CHECKPOINT CHALLENGE · BEST GATES</small><b>${st.checkpointBest > 0 ? `${st.checkpointBest} <em>GATES</em>` : '— — —'}</b><span>${st.checkpointBest > 0 ? 'Most gates cleared before the clock expired' : 'Clear gates to buy more time'}</span></div>
        </div>
        <div class="stats-grid">
          <div class="stat-card"><small>TOTAL DISTANCE</small><b>${(st.totalDistanceKm).toFixed(2)} <em>KM</em></b></div>
          <div class="stat-card"><small>TOP SPEED</small><b>${st.topSpeedKmh > 0 ? `${Math.round(st.topSpeedKmh)} <em>KM/H</em>` : '— — —'}</b></div>
          <div class="stat-card"><small>DRIFTS BANKED</small><b>${formatNumber(st.totalDrifts)}</b></div>
          <div class="stat-card"><small>RUNS COMPLETED</small><b>${formatNumber(st.runs)}</b></div>
          <div class="stat-card"><small>ACTIVE MACHINE</small><b class="small-b">${esc(getVehicle(this.engine.activeCarId).brand)} ${esc(getVehicle(this.engine.activeCarId).name)}</b></div>
          <div class="stat-card"><small>LAST SESSION</small><b class="small-b">${st.lastUpdated ? new Date(st.lastUpdated).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</b></div>
        </div>
        <p class="stats-note">Progress, settings and records are stored locally in this browser (localStorage). Nothing is uploaded. <b>EXPORT BACKUP</b> downloads a JSON copy of your career, settings and records; <b>IMPORT BACKUP</b> checks a backup file first and then restores it. If a file is damaged or from a newer version, your current save stays unchanged.</p>
        <input type="file" id="career-import-file" hidden accept="application/json,.json" data-action="career-import-file" aria-label="Import career backup file">
        <p class="career-backup-status" id="career-backup-status" role="status" aria-live="polite">${esc(lastBackup)}</p>
      </div>`;
  };
  UI.prototype.setCareerBackupStatus = function (this: UI, text: string): void {
    this.lastBackupStatus = text;
    const el = document.getElementById('career-backup-status');
    if (el) el.textContent = text;
  };

  UI.prototype.renderCredits = function (this: UI): void {
    this.$('screen-credits').innerHTML = `
      ${this.screenHead('NIVORUN', 'CREDITS & LICENCES', '')}
      <div class="credits-layout">
        <div class="credit-card wide">
          <small>AN ORIGINAL BROWSER RALLY SIMULATOR · VERSION ${esc(NIVORUN_VERSION)}</small>
          <h3>NIVORUN — WINTER RALLY SIMULATOR</h3>
          <p>Every vehicle, road, texture, sound and interface element in NIVORUN was built from scratch for this project. The three cars — Vargen R-7, Fjelldal 240 RS and Nordkapp S — are fictional designs. Kaldvik Pass is a fictional mountain stage. No real-world logos, car designs, photographs, sound recordings or third-party game assets are included or imitated.</p>
        </div>
        <div class="credit-card">
          <h4>SIMULATION</h4>
          <ul>
            <li>Rapier 3D rigid-body physics (Apache-2.0)</li>
            <li>Four-wheel raycast suspension with spring/damper and anti-roll bars</li>
            <li>Pacejka-style combined-slip tyre model with friction circle</li>
            <li>Surfaces: dry & wet asphalt, packed, loose and deep snow, ice, gravel</li>
            <li>AWD, RWD and FWD drivetrains · automatic and manual gearboxes</li>
          </ul>
        </div>
        <div class="credit-card">
          <h4>GRAPHICS &amp; AUDIO</h4>
          <ul>
            <li>Three.js WebGL2 renderer with HDR bloom, SMAA and filmic grading</li>
            <li>Procedural PBR textures generated on canvas at start-up</li>
            <li>Instanced forests, LOD switching, streaming road chunks</li>
            <li>Web Audio synthesis — engine, turbo, tyres, wind, impacts (no samples)</li>
            <li>TypeScript · Vite · Vitest · Playwright</li>
          </ul>
        </div>
        <div class="credit-card">
          <h4>ASSET LICENCES</h4>
          <ul>
            <li><b>Code:</b> original, MIT licensed</li>
            <li><b>3D models &amp; textures:</b> original procedural work, CC0-1.0</li>
            <li><b>Audio:</b> original real-time synthesis, CC0-1.0</li>
            <li><b>Fonts:</b> system UI fonts only — no bundled font files</li>
            <li>Full register: <code>public/ASSET_LICENSES.md</code></li>
          </ul>
        </div>
      </div>`;
  };
};
