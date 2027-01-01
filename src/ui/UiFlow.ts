import type { RunResult } from '../game/GameSession';
import { CHECKPOINT_COUNT, MODE_INFO } from '../game/GameSession';
import { REGIONS } from '../config/regions';
import { WEATHER_PRESETS, type WeatherId } from '../config/weather';
import { getVehicle } from '../config/vehicles';
import { type ActionName, type GameStats } from '../core/Settings';
import type { CareerOutcome } from '../game/Career';
import type { RaceEventDef } from '../game/Events';
import { formatNumber, formatTime } from '../core/math';
import { UI, esc } from './UI';
import type { HudData } from './UI';

declare module './UI' {
  interface UI {
    buildSkeleton(): void;
    updateHud(h: HudData): void;
    renderSplitTicks(done: number): void;
    openPause(): void;
    refreshPause(): void;
    renderPause(): void;
    closeOverlays(): void;
    hideResults(): void;
    showResults(result: RunResult, record: boolean, prev: number | null, stats: GameStats, careerOutcome?: CareerOutcome | null, eventDef?: RaceEventDef | null): void;
    renderResults(): void;
    openSettingsFromPause(): void;
    backFromSettings(): void;
    handleEscape(): boolean;
    bindEvents(): void;
    readPath(path: string): { obj: Record<string, unknown>; key: string };
    setPath(path: string, value: unknown): void;
    startBinding(act: ActionName): void;
    cancelBinding(): void;
    pushTouch(): void;
  }
}

/** Installs the UI methods declared in this module on the UI prototype. */
export const installUiFlow = (): void => {
  UI.prototype.buildSkeleton = function (this: UI): void {
    this.root.innerHTML = `
      <div id="hud" class="hud hidden" data-mode="sprint" data-state="running">
        <div class="hud-top-left">
          <div class="hud-mode"><span class="hud-accent"></span><div><b id="hud-mode-name">KALDVIK SPRINT</b><small id="hud-mode-tag">STAGE SS1</small></div></div>
          <div class="hud-loc" id="hud-location">KALDVIK PASS, NORDLAND</div>
          <div class="hud-race-pos hidden" id="hud-race-pos">
            <small>POSITION</small>
            <b><span id="hud-pos">1</span><em>/<span id="hud-total">6</span></em></b>
            <span class="hud-race-name" id="hud-race-name"></span>
          </div>
        </div>
        <div class="hud-top-center">
          <div class="hud-timer"><span class="hud-label" id="hud-timer-label">TIME</span><b id="hud-timer">00:00.00</b></div>
          <div class="hud-race-row hidden" id="hud-race-row">
            <span>CP <b id="hud-race-cp">0/6</b></span>
            <span>TO GO <b id="hud-race-remain">0 M</b></span>
            <span>RECORD <b id="hud-race-best">—</b></span>
          </div>
          <div id="hud-lights" class="starting-lights hidden" aria-hidden="true">
            <div class="lamp-row"><i></i><i></i><i></i></div>
            <span id="hud-lights-label">START LIGHTS</span>
          </div>
          <div class="hud-progress" id="hud-progress-wrap">
            <div class="hud-progress-track"><div class="hud-progress-fill" id="hud-progress-fill"></div><div class="hud-splits" id="hud-splits"></div></div>
            <div class="hud-progress-labels"><span id="hud-progress-left">START</span><span id="hud-progress-right">SPLIT 0/6</span></div>
          </div>
          <div class="hud-drift-timer hidden" id="hud-drift-timer">
            <div class="hud-progress-labels"><span id="hud-drift-timer-label">DRIFT CHALLENGE</span><span id="hud-drift-time">90.0</span></div>
            <div class="hud-progress-track"><div class="hud-progress-fill gold" id="hud-drift-time-fill"></div></div>
          </div>
        </div>
        <div class="hud-top-right">
          <div class="hud-chips"><span class="chip ghost-chip hidden" id="hud-ghost-delta">GHOST —</span><span class="chip" id="hud-weather">OVERCAST</span><span class="chip" id="hud-cam">CHASE</span><span class="chip" id="hud-driver">DRIVER</span></div>
          <pre id="hud-diag" class="diag hidden"></pre>
        </div>
        <div class="hud-bottom-left">
          <div class="surface-row"><span class="surface-chip" id="hud-surface" data-surface="packed_snow">PACKED SNOW</span><span class="offroad-chip hidden" id="hud-offroad">OFF ROAD</span></div>
          <div class="drift-meter" id="hud-drift-meter">
            <span class="hud-label">SLIP ANGLE</span>
            <div class="drift-bar"><i id="hud-drift-marker"></i></div>
            <b id="hud-drift-angle">0°</b>
          </div>
          <div class="hud-hints" id="hud-hints"></div>
        </div>
        <div class="hud-bottom-right">
          <div class="hud-drift" id="hud-drift-panel">
            <div class="drift-score"><small>DRIFT SCORE</small><b id="hud-score">0</b></div>
            <div class="drift-meta"><span>BEST COMBO <b id="hud-combo">0</b></span><span>CHAIN <b id="hud-chain">0</b></span><span>SLIDE <b id="hud-drift-dist">0 M</b></span><span class="drift-mult" id="hud-mult">×1</span></div>
            <div class="drift-pending" id="hud-pending"></div>
          </div>
          <div class="cluster">
            <svg class="gauge" viewBox="0 0 220 132" aria-hidden="true">
              <path class="gauge-track" d="M 26 106 A 88 88 0 1 1 194 106" pathLength="100"/>
              <path class="gauge-fill" id="gauge-fill" d="M 26 106 A 88 88 0 1 1 194 106" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/>
              <path class="gauge-ticks" d="M 110 30 L 110 40 M 57 44 L 64 52 M 163 44 L 156 52 M 24 96 L 34 96 M 196 96 L 186 96" />
            </svg>
            <div class="speedo"><b id="hud-speed">0</b><small>KM/H</small></div>
            <div class="cluster-side">
              <div class="gear"><small>GEAR</small><b id="hud-gear">1</b></div>
              <div class="cluster-bars">
                <div class="cbar rpm"><i id="hud-rpm-fill"></i></div>
                <div class="cbar boost" id="hud-boost-wrap"><i id="hud-boost-fill"></i></div>
                <div class="cbar nitro" id="hud-nitro-wrap"><i id="hud-nitro-fill"></i></div>
                <div class="cbar pedals"><i id="hud-throttle-fill"></i><i id="hud-brake-fill"></i></div>
              </div>
            </div>
          </div>
          <div class="hud-best" id="hud-best"></div>
        </div>
        <div id="hud-countdown" class="countdown hidden">3</div>
        <div id="hud-banner" class="banner"><b id="hud-banner-title"></b><span id="hud-banner-sub"></span></div>
        <div id="hud-toast" class="toast"></div>
        <div class="touch-controls hidden" id="touch-controls">
          <div class="touch-steer">
            <button data-touch="left" aria-label="Steer left">◀</button>
            <button data-touch="right" aria-label="Steer right">▶</button>
          </div>
          <div class="touch-pedals">
            <div class="touch-small"><button data-action="hud-camera">CAM</button><button data-action="hud-reset">RESET</button><button class="t-nitro" data-touch="nitro">NITRO</button></div>
            <button class="t-brake" data-touch="brake">BRAKE</button>
            <button class="t-gas" data-touch="gas">GAS</button>
            <button class="t-hb" data-touch="handbrake">HANDBRAKE</button>
          </div>
        </div>
      </div>
      <section id="screen-menu" class="screen hidden"></section>
      <section id="screen-modes" class="screen hidden"></section>
      <section id="screen-events" class="screen hidden"></section>
      <section id="screen-garage" class="screen hidden"></section>
      <section id="screen-settings" class="screen hidden"></section>
      <section id="screen-stats" class="screen hidden"></section>
      <section id="screen-credits" class="screen hidden"></section>
      <div id="pause-layer" class="overlay hidden"></div>
      <div id="results-layer" class="overlay hidden"></div>
      <div id="loading" class="loading">
        <div class="loading-inner">
          <div class="loading-brand"><span class="brand-glyph">N</span><span>NIVORUN</span></div>
          <div class="loading-sub" id="loading-title">WINTER RALLY SIMULATOR</div>
          <div class="loading-bar"><i id="loading-bar-fill"></i></div>
          <div class="loading-row"><span id="loading-text">BOOTING</span><span id="loading-pct">0%</span></div>
        </div>
      </div>
    `;
  };

  UI.prototype.updateHud = function (this: UI, h: HudData): void {
    const hud = this.$('hud');
    if (hud.dataset.mode !== h.mode) {
      hud.dataset.mode = h.mode;
      this.lastText.delete('chips');
    }
    if (hud.dataset.state !== h.state) hud.dataset.state = h.state;
    hud.classList.toggle('race-mode', h.raceActive);
    // Cockpit mode uses a slim HUD: the dashboard cluster carries the instruments.
    hud.classList.toggle('minimal', h.camLabel === 'COCKPIT');
    this.setText('hud-mode-name', h.modeName.toUpperCase());
    this.setText('hud-mode-tag', h.modeTag);
    this.setText('hud-location', h.location.toUpperCase());
    this.setText('hud-weather', h.weatherName.toUpperCase());
    this.setText('hud-cam', h.camLabel);
    this.setText('hud-driver', h.driver.toUpperCase());

    // 6.0 competitive race HUD
    const racePos = this.$('hud-race-pos');
    racePos.classList.toggle('hidden', !h.raceActive);
    const raceRow = this.$('hud-race-row');
    raceRow.classList.toggle('hidden', !h.raceActive);
    if (h.raceActive) {
      this.setText('hud-pos', String(h.racePosition));
      this.setText('hud-total', String(h.totalRacers));
      this.setText('hud-race-name', h.raceName.toUpperCase());
      this.setText('hud-race-cp', `${h.checkpointIndex}/${h.checkpointCount}`);
      this.setText('hud-race-remain', h.remainingM >= 1000 ? `${(h.remainingM / 1000).toFixed(2)} KM` : `${Math.round(h.remainingM)} M`);
      this.setText('hud-race-best', h.recordTime !== null ? formatTime(h.recordTime) : '—');
      racePos.classList.toggle('podium', h.racePosition <= 3);
    }

    // Timer / distance readout
    if (h.raceActive) {
      this.setText('hud-timer-label', h.mode === 'endless' ? 'RACE TIME · DISTANCE' : 'RACE TIME');
      this.setText('hud-timer', formatTime(h.timer));
    } else if (h.mode === 'free') {
      this.setText('hud-timer-label', 'DISTANCE');
      this.setText('hud-timer', `${(h.distanceM / 1000).toFixed(2)} KM`);
    } else if (h.mode === 'checkpoint') {
      this.setText('hud-timer-label', 'GATES');
      this.setText('hud-timer', `${h.splitIndex} / ${h.splitCount}`);
    } else {
      this.setText('hud-timer-label', 'TIME');
      this.setText('hud-timer', formatTime(h.timer));
    }

    // Top-centre progress / timer barrier bar (drift + checkpoint share the countdown bar).
    const progWrap = this.$('hud-progress-wrap');
    const driftWrap = this.$('hud-drift-timer');
    if (h.mode === 'drift' || h.mode === 'checkpoint') {
      progWrap.classList.add('hidden');
      driftWrap.classList.remove('hidden');
      const frac = Math.max(0, h.timeLeft / h.timeTotal);
      const w = Math.round(frac * 1000) / 10;
      if (w !== this.driftTimeWidth) { this.$('hud-drift-time-fill').style.width = `${w}%`; this.driftTimeWidth = w; }
      this.setText('hud-drift-time', `${h.timeLeft.toFixed(1)}S`);
      this.setText('hud-drift-timer-label', h.mode === 'checkpoint' ? 'CHECKPOINT CLOCK' : 'DRIFT CHALLENGE');
    } else {
      driftWrap.classList.add('hidden');
      progWrap.classList.remove('hidden');
      let frac = h.progress;
      let left = 'START';
      let right = 'FINISH';
      if (h.raceActive) {
        frac = h.progress;
        left = h.mode === 'endless' ? `${(h.distanceM / 1000).toFixed(2)} KM` : h.raceName.toUpperCase();
        right = h.mode === 'endless' ? `CP ${h.checkpointIndex}/${h.checkpointCount}` : `CP ${h.checkpointIndex}/${h.checkpointCount}`;
        if (h.mode === 'sprint') this.renderSplitTicks(h.checkpointIndex); else this.renderSplitTicks(0);
      } else if (h.mode === 'sprint') {
        right = `SPLIT ${h.splitIndex}/6`;
        this.renderSplitTicks(h.splits.length);
      } else if (h.mode === 'endless') {
        frac = (h.distanceM % 500) / 500;
        left = `NEXT GATE ${Math.max(0, Math.round(500 - (h.distanceM % 500)))} M`;
        right = `${(h.distanceM / 1000).toFixed(2)} KM`;
        this.renderSplitTicks(0);
      } else {
        left = 'KALDVIK PASS';
        right = `${(h.distanceM / 1000).toFixed(2)} KM`;
        this.renderSplitTicks(0);
      }
      const pw = Math.round(Math.max(0, Math.min(1, frac)) * 1000) / 10;
      if (pw !== this.progWidth) { this.$('hud-progress-fill').style.width = `${pw}%`; this.progWidth = pw; }
      this.setText('hud-progress-left', left);
      this.setText('hud-progress-right', right);
    }

    // Speedometer
    const speed = Math.round(h.speedKmh);
    this.setText('hud-speed', String(speed));
    const offset = Math.round((100 - Math.min(1, speed / 220) * 100) * 10) / 10;
    if (offset !== this.speedArcOffset) {
      this.$('gauge-fill').setAttribute('stroke-dashoffset', String(offset));
      this.speedArcOffset = offset;
    }
    this.setText('hud-gear', h.gearLabel);
    const gearEl = this.$('hud-gear');
    const gearCls = h.gear < 0 ? 'reverse' : '';
    if (gearEl.className !== gearCls) gearEl.className = gearCls;
    const rpmW = Math.round(Math.max(0, Math.min(1.05, h.rpm / h.redline)) * 1000) / 10;
    if (rpmW !== this.rpmWidth) { this.$('hud-rpm-fill').style.width = `${Math.min(100, rpmW)}%`; this.rpmWidth = rpmW; }
    const cluster = hud.querySelector('.cluster') as HTMLElement;
    cluster.classList.toggle('redline', h.rpm > h.redline * 0.96);
    const bw = Math.round(Math.max(0, Math.min(1, h.boost)) * 1000) / 10;
    if (bw !== this.boostWidth) { this.$('hud-boost-fill').style.width = `${bw}%`; this.boostWidth = bw; }
    this.$('hud-boost-wrap').classList.toggle('hidden', !h.hasTurbo);
    const nw = Math.round(Math.max(0, Math.min(1, h.nitro)) * 1000) / 10;
    if (nw !== this.nitroWidth) { this.$('hud-nitro-fill').style.width = `${nw}%`; this.nitroWidth = nw; }
    // Track both classes every frame: the old cache only refreshed them when active flipped, so the
    // empty warning never lit while the tank drained past 15 % and stayed lit after a recharge.
    const nKey = `${h.nitroActive ? 1 : 0}${h.nitro <= 0.15 ? 1 : 0}${h.nitroEmpty ? 1 : 0}`;
    if (nKey !== this.nitroState) {
      const wrap = this.$('hud-nitro-wrap');
      wrap.classList.toggle('active', h.nitroActive);
      wrap.classList.toggle('empty', h.nitro <= 0.15 || h.nitroEmpty);
      wrap.classList.toggle('denied', h.nitroEmpty);
      this.nitroState = nKey;
      this.nitroActive = h.nitroActive;
    }
    const tw = Math.round(h.throttle * 100);
    if (tw !== this.thrWidth) { this.$('hud-throttle-fill').style.width = `${tw}%`; this.thrWidth = tw; }
    const bw2 = Math.round(h.brake * 100);
    if (bw2 !== this.brkWidth) { this.$('hud-brake-fill').style.width = `${bw2}%`; this.brkWidth = bw2; }

    // Surface + slip
    this.setText('hud-surface', h.surfaceName.toUpperCase());
    const surfEl = this.$('hud-surface');
    if (surfEl.dataset.surface !== h.surfaceId) surfEl.dataset.surface = h.surfaceId;
    this.$('hud-offroad').classList.toggle('hidden', !h.offroad);
    const angle = Math.round(Math.abs(h.driftAngleDeg));
    this.setText('hud-drift-angle', `${angle}°`);
    const meter = this.$('hud-drift-meter');
    meter.classList.toggle('active', Math.abs(h.driftAngleDeg) > 8);
    const marker = Math.round(50 + Math.max(-1, Math.min(1, h.driftAngleDeg / 55)) * 50);
    if (marker !== this.driftMarker) { this.$('hud-drift-marker').style.left = `${marker}%`; this.driftMarker = marker; }

    // 5.1 drift scoring + live feedback in every mode (panel opens while sliding or when a score exists).
    const driftLive = h.mode === 'drift' || h.drifting || h.pending > 0 || h.score > 0;
    const driftPanel = this.$('hud-drift-panel');
    driftPanel.classList.toggle('live', driftLive);
    driftPanel.classList.toggle('hot', h.multiplier >= 2 || h.pending > 0);
    if (driftLive) {
      this.setText('hud-score', formatNumber(h.score));
      this.setText('hud-mult', `×${h.multiplier}`);
      this.setText('hud-combo', formatNumber(Math.max(h.combo, h.pending)));
      this.setText('hud-chain', String(h.chain));
      this.setText('hud-drift-dist', `${Math.round(h.driftDistance)} M`);
      const ptext = h.pending >= 1 ? `+${formatNumber(h.pending)} IN THE SLIDE` : '';
      this.setText('hud-pending', ptext);
    }
    if (h.raceActive) {
      this.setText('hud-best', h.recordTime !== null ? `EVENT RECORD ${formatTime(h.recordTime)}` : 'EVENT RECORD —');
    } else if (h.mode === 'drift') {
      this.setText('hud-best', `BEST ${formatNumber(h.bestDrift)}`);
    } else if (h.mode === 'sprint') {
      this.setText('hud-best', h.bestSprint !== null ? `BEST ${formatTime(h.bestSprint)}` : 'NO TIME SET');
    } else if (h.mode === 'timetrial') {
      this.setText('hud-best', h.bestTimetrial !== null ? `LAP RECORD ${formatTime(h.bestTimetrial)}` : 'NO LAP RECORD');
    } else if (h.mode === 'checkpoint') {
      this.setText('hud-best', `BEST ${h.bestCheckpoint} / ${CHECKPOINT_COUNT} GATES`);
    } else if (h.mode === 'endless') {
      this.setText('hud-best', `LONGEST RUN ${formatNumber(h.bestEndless)} M`);
    } else if (h.drifting || h.score > 0) {
      this.setText('hud-best', `DRIFT ${formatNumber(h.score)} PTS`);
    } else {
      this.setText('hud-best', `${h.carLabel.toUpperCase()} · ${h.transmission.toUpperCase()}`);
    }

    // Hints line (contextual)
    const hints = document.querySelector('.hud-hints') as HTMLElement;
    const touchNow = h.touch;
    hints.classList.toggle('hidden', touchNow);
    const hintText = h.mode === 'drift'
      ? 'HOLD A SLIDE · GRACE 0.85S · C CAMERA · L LIGHTS · R RESET · ESC PAUSE'
      : 'W/S THROTTLE · BRAKE   A/D STEER   SPACE HANDBRAKE   N NITRO   C CAMERA   L LIGHTS   J FOG   V WIPERS   R RESET   ESC PAUSE';
    this.setText('hud-hints', hintText);

    // 6.0 ghost delta chip (time trial with ghosts enabled)
    const ghostChip = this.$('hud-ghost-delta');
    const ghostShow = h.mode === 'timetrial' && h.ghostEnabled;
    ghostChip.classList.toggle('hidden', !ghostShow);
    if (ghostShow) {
      const live = h.ghostActive && h.ghostDelta !== null && Number.isFinite(h.ghostDelta);
      const delta = live ? (h.ghostDelta as number) : 0;
      this.setText('hud-ghost-delta', live ? `GHOST ${delta <= 0 ? '−' : '+'}${Math.abs(delta).toFixed(2)}S` : 'GHOST —');
      ghostChip.classList.toggle('ahead', live && delta < -0.005);
      ghostChip.classList.toggle('behind', live && delta > 0.005);
    }

    // 6.0 starting lights: three red lamps during the countdown, green at GO.
    const lights = this.$('hud-lights');
    const showLights = h.raceActive && (h.state === 'countdown' || (h.state === 'running' && h.timer < 0.9));
    lights.classList.toggle('hidden', !showLights);
    if (showLights) {
      const go = h.state === 'running';
      const lit = go ? 3 : Math.min(3, Math.max(1, Math.ceil(h.countdown / 0.8)));
      const key = `${go ? 1 : 0}-${lit}`;
      if (this.lightsState !== key) {
        this.lightsState = key;
        lights.classList.toggle('go', go);
        lights.querySelectorAll('.lamp-row i').forEach((lamp, i) => lamp.classList.toggle('lit', i < lit));
        this.setText('hud-lights-label', go ? 'GO' : 'START LIGHTS');
      }
    } else if (this.lightsState !== '') {
      this.lightsState = '';
      lights.classList.remove('go');
    }

    // Countdown
    const cd = this.$('hud-countdown');
    if (h.state === 'countdown' && h.countdown > 0) {
      const num = String(Math.min(3, Math.max(1, Math.ceil(h.countdown / 0.8))));
      if (this.countdownValue !== num) {
        this.countdownValue = num;
        cd.textContent = num;
        cd.classList.remove('hidden', 'pop');
        void cd.offsetWidth;
        cd.classList.add('pop');
      }
    } else if (this.countdownValue !== '') {
      this.countdownValue = '';
      cd.classList.add('hidden');
      cd.classList.remove('pop');
    }
  };

  UI.prototype.renderSplitTicks = function (this: UI, done: number): void {
    const key = `ticks-${done}`;
    if (this.lastText.get('splitTicks') === key) return;
    this.lastText.set('splitTicks', key);
    const ticks = [0, 1, 2, 3, 4, 5].map((i) => {
      const frac = (280 + i * 240 - 48) / (1748 - 48);
      return `<i style="left:${(frac * 100).toFixed(1)}%" class="${i < done ? 'done' : ''}"></i>`;
    }).join('');
    this.$('hud-splits').innerHTML = ticks;
  };

  UI.prototype.openPause = function (this: UI): void {
    this.pauseOpen = true;
    this.resultsOpen = false;
    this.settingsFromPause = false;
    this.$('results-layer').classList.add('hidden');
    this.$('screen-settings').classList.add('hidden');
    this.$('pause-layer').classList.remove('hidden');
    this.renderPause();
    this.root.classList.add('overlay-open');
  };

  UI.prototype.refreshPause = function (this: UI): void {
    if (this.pauseOpen) this.renderPause();
  };

  UI.prototype.renderPause = function (this: UI): void {
    const e = this.engine;
    const s = e.session;
    if (!s) return;
    this.pauseMode = s.mode;
    const info = { name: s.modeName, location: s.modeLocation, tag: s.modeTag };
    const time = formatTime(s.timer);
    const meta = s.mode === 'drift' ? `${Math.max(0, s.driftTimeLeft).toFixed(1)}s left · ${formatNumber(Math.round(s.score + s.pending))} pts`
      : s.mode === 'sprint' || s.mode === 'timetrial' ? `Time ${time} · ${Math.round(s.progress * 100)}% of the stage`
      : s.mode === 'checkpoint' ? `Gate ${s.checkpointGates} · ${Math.max(0, s.checkpointTimeLeft).toFixed(1)}s left`
      : s.mode === 'endless' ? `${formatNumber(s.distanceM)} m driven`
      : `${(s.distanceM / 1000).toFixed(2)} km driven`;
    const endLabel = s.mode === 'endless' ? 'FINISH RUN' : s.mode === 'free' ? '' : 'END RUN';
    this.$('pause-layer').innerHTML = `
      <div class="overlay-card pause-card">
        <div class="overlay-kicker">${esc(info.location.toUpperCase())}</div>
        <h2>PAUSED</h2>
        <div class="pause-meta"><b>${esc(info.name.toUpperCase())}</b><span>${meta}</span></div>
        <div class="pause-weather">
          <div class="opt-head"><span>WEATHER</span><small>Changes live · grip ${Math.round(e.weather.grip * 100)}%</small></div>
          <div class="weather-strip compact">${this.weatherStrip('game')}</div>
        </div>
        <div class="pause-actions">
          <button class="btn-primary" data-action="resume">RESUME <span>›</span></button>
          <button class="btn-secondary" data-action="restart">RESTART RUN</button>
          ${endLabel ? `<button class="btn-secondary" data-action="end-run">${endLabel}</button>` : ''}
          <button class="btn-secondary" data-action="pause-settings">SETTINGS</button>
          <button class="btn-ghost" data-action="quit-menu">QUIT TO MENU</button>
        </div>
        <div class="controls-mini">
          <span><kbd>W</kbd><kbd>S</kbd> THROTTLE · BRAKE</span><span><kbd>A</kbd><kbd>D</kbd> STEER</span><span><kbd>SPACE</kbd> HANDBRAKE</span>
          <span><kbd>SHIFT</kbd><kbd>CTRL</kbd> GEARS</span><span><kbd>C</kbd> CAMERA</span><span><kbd>R</kbd> RESET CAR</span><span><kbd>ESC</kbd> RESUME</span>
        </div>
      </div>`;
  };

  UI.prototype.closeOverlays = function (this: UI): void {
    this.pauseOpen = false;
    this.resultsOpen = false;
    this.settingsFromPause = false;
    this.$('pause-layer').classList.add('hidden');
    this.$('results-layer').classList.add('hidden');
    this.$('screen-settings').classList.add('hidden');
    this.root.classList.remove('overlay-open');
  };

  UI.prototype.hideResults = function (this: UI): void {
    this.resultsOpen = false;
    this.$('results-layer').classList.add('hidden');
    this.root.classList.remove('overlay-open');
  };

  UI.prototype.showResults = function (this: UI, result: RunResult, record: boolean, prev: number | null, stats: GameStats, careerOutcome: CareerOutcome | null = null, eventDef: RaceEventDef | null = null): void {
    this.lastResult = result;
    this.lastResultRecord = record;
    this.lastResultPrev = prev;
    this.lastResultStats = stats;
    this.lastCareerOutcome = careerOutcome;
    this.lastEventDef = eventDef;
    this.resultsOpen = true;
    this.pauseOpen = false;
    this.renderResults();
    this.$('results-layer').classList.remove('hidden');
    this.root.classList.add('overlay-open');
  };

  UI.prototype.renderResults = function (this: UI): void {
    const r = this.lastResult;
    if (!r) return;
    const record = this.lastResultRecord;
    const prev = this.lastResultPrev;
    const info = MODE_INFO[r.mode];
    const eventDef = this.lastEventDef;
    const evRegion = eventDef ? REGIONS[eventDef.region] : null;
    const place = evRegion ? evRegion.name.toUpperCase() : 'KALDVIK PASS';
    let kicker = 'RUN COMPLETE';
    let title = 'STAGE CLEAR';
    let mainLabel = 'STAGE TIME';
    let mainVal = formatTime(r.time);
    let mainUnit = '';
    let secondary: { label: string; value: string }[] = [];
    let extraHtml = '';

    if (r.mode === 'sprint') {
      if (r.finished && r.reason === 'finish') {
        kicker = evRegion && evRegion.id !== 'kaldvik' ? `${place} · STAGE` : 'KALDVIK PASS · SS1'; title = 'STAGE CLEAR'; mainLabel = 'STAGE TIME'; mainVal = formatTime(r.time);
      } else {
        kicker = evRegion && evRegion.id !== 'kaldvik' ? `${place} · STAGE` : 'KALDVIK PASS · SS1'; title = 'RUN ENDED EARLY'; mainLabel = 'TIME DRIVEN'; mainVal = formatTime(r.time);
      }
      secondary = [
        { label: 'TOP SPEED', value: `${Math.round(r.topSpeedKmh)} KM/H` },
        { label: 'DISTANCE', value: `${formatNumber(r.distanceM)} M` },
        { label: 'SPLITS', value: `${r.splits.length} / 6` },
      ];
      extraHtml = `<div class="split-table">
        <div class="split-head"><span>SPLIT</span><span>TIME</span><span>STATUS</span></div>
        ${[280, 520, 760, 1000, 1240, 1500].map((_, i) => `<div class="split-row"><span>SPLIT ${i + 1}</span><span>${r.splits[i] !== undefined ? formatTime(r.splits[i]) : '—'}</span><span class="${r.splits[i] !== undefined ? 'ok' : 'miss'}">${r.splits[i] !== undefined ? 'CLEARED' : 'MISSED'}</span></div>`).join('')}
        <div class="split-row finish"><span>FINISH</span><span>${r.finished && r.reason === 'finish' ? formatTime(r.time) : '—'}</span><span class="${r.finished && r.reason === 'finish' ? 'ok' : 'miss'}">${r.finished && r.reason === 'finish' ? 'FINISHED' : 'DNF'}</span></div>
      </div>`;
    } else if (r.mode === 'timetrial') {
      const done = r.finished && r.reason === 'finish';
      kicker = evRegion && evRegion.id !== 'kaldvik' ? `${place} · TIME ATTACK` : 'KALDVIK PASS · TIME ATTACK';
      title = done ? 'LAP COMPLETE' : 'LAP ENDED EARLY';
      mainLabel = done ? 'LAP TIME' : 'TIME DRIVEN';
      mainVal = formatTime(r.time);
      secondary = [
        { label: 'TOP SPEED', value: `${Math.round(r.topSpeedKmh)} KM/H` },
        { label: 'DISTANCE', value: `${formatNumber(r.distanceM)} M` },
        { label: 'AVG SPEED', value: `${Math.round((r.distanceM / Math.max(1, r.time)) * 3.6)} KM/H` },
      ];
    } else if (r.mode === 'checkpoint') {
      const done = r.finished && r.reason === 'finish';
      kicker = 'KALDVIK PASS · CHECKPOINT CHALLENGE';
      title = done ? 'RUN COMPLETE' : 'TIME UP';
      mainLabel = 'GATES CLEARED';
      mainVal = String(r.gates);
      mainUnit = ` / ${CHECKPOINT_COUNT}`;
      secondary = [
        { label: 'TIME DRIVEN', value: formatTime(r.time) },
        { label: 'DRIFT SCORE', value: `${formatNumber(r.score)} PTS` },
        { label: 'DISTANCE', value: `${formatNumber(r.distanceM)} M` },
      ];
    } else if (r.mode === 'endless') {
      kicker = evRegion && evRegion.id !== 'kaldvik' ? `${place} · ENDURANCE` : 'DISTANCE CHALLENGE'; title = 'RUN COMPLETE'; mainLabel = 'DISTANCE'; mainVal = formatNumber(r.distanceM); mainUnit = 'M';
      secondary = [
        { label: 'TOP SPEED', value: `${Math.round(r.topSpeedKmh)} KM/H` },
        { label: 'TIME DRIVEN', value: formatTime(r.time) },
        { label: 'GATES CLEARED', value: String(Math.floor((r.distanceM + 250) / 500)) },
      ];
    } else if (r.mode === 'drift') {
      kicker = 'KALDVIK LAKE · SECTOR 04'; title = 'TIME UP'; mainLabel = 'DRIFT SCORE'; mainVal = formatNumber(r.score); mainUnit = 'PTS';
      secondary = [
        { label: 'BEST COMBO', value: `${formatNumber(r.bestCombo)} PTS` },
        { label: 'DRIFT DISTANCE', value: `${formatNumber(r.driftDistance)} M` },
        { label: 'LONGEST CHAIN', value: String(r.bestChain) },
        { label: 'TOP SPEED', value: `${Math.round(r.topSpeedKmh)} KM/H` },
      ];
    } else {
      kicker = 'FREE DRIVE'; title = 'SESSION COMPLETE'; mainLabel = 'DISTANCE'; mainVal = (r.distanceM / 1000).toFixed(2); mainUnit = 'KM';
      secondary = [
        { label: 'TIME DRIVEN', value: formatTime(r.time) },
        { label: 'TOP SPEED', value: `${Math.round(r.topSpeedKmh)} KM/H` },
        { label: 'WEATHER', value: (WEATHER_PRESETS[r.weather as WeatherId]?.name ?? r.weather).toUpperCase() },
      ];
    }
    const careerOutcome = this.lastCareerOutcome;
    if (r.race && r.raceEntries && r.raceEntries.length > 0) {
      const entries = r.raceEntries;
      const total = r.totalRacers ?? entries.length;
      const pos = r.position ?? total;
      const finished = r.finished && r.reason === 'finish';
      kicker = `${eventDef ? eventDef.name.toUpperCase() : 'COMPETITIVE RACE'} · ${total} CARS`;
      title = finished ? (pos === 1 ? 'VICTORY' : pos <= 3 ? 'PODIUM FINISH' : 'RACE COMPLETE') : 'RACE ENDED EARLY';
      mainLabel = 'RACE POSITION';
      mainVal = `P${pos}`;
      mainUnit = ` / ${total}`;
      secondary = [
        { label: 'RACE TIME', value: formatTime(r.time) },
        { label: 'TOP SPEED', value: `${Math.round(r.topSpeedKmh)} KM/H` },
        { label: 'CHECKPOINTS', value: `${r.splits.length} / ${Math.max(r.splits.length, eventDef?.mode === 'endless' ? Math.floor((eventDef.distanceM || 3000) / 500) : 6)}` },
      ];
      const rows = entries.map((e) => {
        const car = getVehicle(e.vehicleId);
        const timeStr = e.finished && e.time !== null
          ? formatTime(e.time)
          : `+${e.gapM >= 1000 ? `${(e.gapM / 1000).toFixed(2)} KM` : `${Math.round(e.gapM)} M`}`;
        return `<div class="cls-row${e.isPlayer ? ' player' : ''}">
          <span class="cls-pos">P${e.position}</span>
          <span class="cls-name">${esc(e.name)}<small>${esc(car.brand)} ${esc(car.name)}${e.personality ? ` · ${esc(e.personality.toUpperCase())}` : ''}</small></span>
          <span class="cls-time${e.finished ? ' done' : ''}">${timeStr}</span>
        </div>`;
      }).join('');
      let careerHtml = '';
      if (careerOutcome && eventDef) {
        const status = careerOutcome.completed ? (careerOutcome.firstCompletion ? 'FIRST COMPLETE' : 'COMPLETED') : 'OBJECTIVE NOT MET';
        careerHtml = `<div class="career-result ${careerOutcome.completed ? 'done' : 'missed'}">
          <div class="cr-head"><small>EVENT OBJECTIVE</small><b>${esc(eventDef.objective.toUpperCase())}</b><span>${status}</span></div>
          <div class="cr-rewards">
            <span class="cr-xp">+${careerOutcome.xpGained} XP</span>
            <span>DRIVER LEVEL ${careerOutcome.levelAfter}${careerOutcome.leveledUp ? ' · LEVEL UP!' : ''}</span>
            ${careerOutcome.newRecord ? '<span class="cr-record">★ EVENT RECORD</span>' : ''}
          </div>
        </div>`;
      }
      extraHtml = `<div class="cls-head"><span>POS</span><span>DRIVER</span><span>TIME / GAP</span></div>
        <div class="cls-table">${rows}</div>${careerHtml}`;
    }

    let prevLine = '';
    const fmtPrev = (v: number): string => (r.mode === 'sprint' || r.mode === 'timetrial' ? formatTime(v) : r.mode === 'checkpoint' ? `${v} GATES` : r.mode === 'endless' ? `${formatNumber(v)} M` : `${formatNumber(v)} PTS`);
    const timedMode = r.mode === 'sprint' || r.mode === 'timetrial';
    const validRun = !timedMode || (r.finished && r.reason === 'finish');
    if (!r.race) {
      if (record && prev !== null) prevLine = `PREVIOUS BEST ${fmtPrev(prev)}`;
      else if (record) prevLine = 'FIRST RESULT RECORDED';
      else if (prev !== null && r.mode !== 'free' && validRun) prevLine = `PERSONAL BEST ${fmtPrev(prev)}`;
    }

    const car = getVehicle(r.vehicleId);
    this.$('results-layer').innerHTML = `
      <div class="overlay-card results-card">
        <div class="overlay-kicker">${esc(kicker)} · ${esc(car.brand)} ${esc(car.name)} · ${esc((WEATHER_PRESETS[r.weather as WeatherId]?.name ?? r.weather).toUpperCase())}</div>
        <h2>${esc(title)}</h2>
        <div class="res-main">
          <div class="res-main-label">${mainLabel}</div>
          <div class="res-main-value">${mainVal}<em>${mainUnit}</em></div>
          ${record ? `<div class="res-record">★ NEW RECORD</div>` : ''}
          ${prevLine ? `<div class="res-prev">${prevLine}</div>` : ''}
        </div>
        <div class="res-grid">
          ${secondary.map((s) => `<div class="res-stat"><small>${s.label}</small><b>${s.value}</b></div>`).join('')}
        </div>
        ${extraHtml}
        <div class="res-actions">
          <button class="btn-primary" data-action="retry">RETRY ${esc((eventDef ? eventDef.name : info.name).toUpperCase())} <span>›</span></button>
          ${eventDef
            ? '<button class="btn-secondary" data-action="events-results">RACE EVENTS</button>'
            : '<button class="btn-secondary" data-action="modes-results">CHANGE MODE</button>'}
          <button class="btn-ghost" data-action="quit-menu">MENU</button>
        </div>
      </div>`;
  };

  UI.prototype.openSettingsFromPause = function (this: UI): void {
    this.settingsFromPause = true;
    this.pauseOpen = false;
    this.$('pause-layer').classList.add('hidden');
    this.$('screen-settings').classList.remove('hidden');
    this.renderSettings();
  };

  UI.prototype.backFromSettings = function (this: UI): void {
    if (this.settingsFromPause) {
      this.cancelBinding();
      this.settingsFromPause = false;
      this.engine.onSettingsBack();
    } else {
      this.cancelBinding();
      this.showScreen('menu');
    }
  };

  UI.prototype.handleEscape = function (this: UI): boolean {
    if (this.bindingCapture) { this.cancelBinding(); return true; }
    if (this.pauseOpen) return false; // Engine closes the pause menu
    if (this.settingsFromPause) { this.backFromSettings(); return true; }
    if (this.resultsOpen) return true;
    if (this.currentScreen !== 'menu' && this.currentScreen !== 'none') {
      this.cancelBinding();
      this.showScreen('menu');
      return true;
    }
    return false;
  };

  UI.prototype.bindEvents = function (this: UI): void {
    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('input', this.onInput);
    this.root.addEventListener('change', this.onChange);
    this.root.addEventListener('pointerdown', this.onPointerDown);
    this.root.addEventListener('pointerup', this.onPointerUp);
    this.root.addEventListener('pointercancel', this.onPointerUp);
    this.root.addEventListener('contextmenu', (e) => { if ((e.target as HTMLElement).closest('.touch-controls')) e.preventDefault(); });
  };

  UI.prototype.readPath = function (this: UI, path: string): { obj: Record<string, unknown>; key: string } {
    const parts = path.split('.');
    let obj = this.engine.settings as unknown as Record<string, unknown>;
    for (let i = 0; i < parts.length - 1; i++) obj = obj[parts[i]] as Record<string, unknown>;
    return { obj, key: parts[parts.length - 1] };
  };

  UI.prototype.setPath = function (this: UI, path: string, value: unknown): void {
    const { obj, key } = this.readPath(path);
    obj[key] = value;
  };

  UI.prototype.startBinding = function (this: UI, act: ActionName): void {
    this.cancelBinding();
    this.bindingCapture = act;
    this.renderSettings();
    const handler = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') { this.cancelBinding(); this.renderSettings(); return; }
      if (!this.bindingCapture) return;
      this.engine.settings.controls.bindings[this.bindingCapture] = e.code;
      this.engine.onSettingsChanged({ textureChanged: false });
      this.cancelBinding();
      this.renderSettings();
    };
    this.keyCaptureHandler = handler;
    window.addEventListener('keydown', handler, true);
  };

  UI.prototype.cancelBinding = function (this: UI): void {
    if (this.keyCaptureHandler) {
      window.removeEventListener('keydown', this.keyCaptureHandler, true);
      this.keyCaptureHandler = null;
    }
    this.bindingCapture = null;
  };

  UI.prototype.pushTouch = function (this: UI): void {
    const t = this.activeTouches;
    this.touchState = {
      throttle: t.has('gas') ? 1 : 0,
      brake: t.has('brake') ? 1 : 0,
      steer: (t.has('left') ? 1 : 0) - (t.has('right') ? 1 : 0),
      handbrake: t.has('handbrake') ? 1 : 0,
      nitro: t.has('nitro') ? 1 : 0,
    };
    this.engine.onTouch({ ...this.touchState });
  };
};
