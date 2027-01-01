import type { AudioEngine } from '../audio/AudioEngine';
import type { CameraRig } from '../cameras/CameraRig';
import type { Effects } from '../game/Effects';
import type { GameSession, RunResult, SessionEvent } from '../game/GameSession';
import type { UI } from '../ui/UI';
import type { InputManager } from './Input';
import { formatNumber, formatTime } from './math';
import type { GameStats } from './Settings';

export interface EventHost {
  audio: AudioEngine;
  rig: CameraRig;
  input: InputManager;
  ui: UI;
  /** Called when the session reports that a run is over. */
  finishRun(result: RunResult): void;
}

/** React to gameplay events (checkpoints, drift banks, resets, collisions, finish). */
export const dispatchSessionEvent = (host: EventHost, effects: Effects, ev: SessionEvent, s: GameSession): void => {
  switch (ev.type) {
    case 'collision': {
      const amt = ev.amount ?? 0.2;
      host.audio.collision(amt);
      host.rig.addShake(0.2 + amt * 0.55);
      host.input.vibrate(Math.max(0.15, Math.min(1, amt)));
      break;
    }
    case 'checkpoint': {
      host.audio.chime(false);
      if (s.mode === 'sprint') {
        host.ui.banner(`SPLIT ${(ev.index ?? 0) + 1}`, formatTime(ev.time ?? 0), 'checkpoint');
      } else if (s.mode === 'checkpoint') {
        host.ui.banner(`+${s.checkpointTimeLeft.toFixed(1)}S`, `GATE ${(ev.index ?? 0) + 1} CLEARED`, 'checkpoint');
      } else {
        host.ui.banner(`${formatNumber(ev.amount ?? 0)} M`, 'GATE CLEARED', 'checkpoint');
      }
      break;
    }
    case 'driftBank': {
      const amt = ev.amount ?? 0;
      if (s.mode === 'drift') {
        host.ui.showBank(amt);
        if (amt > 250) host.audio.chime(false);
      } else if (amt >= 60) {
        host.ui.toast(`DRIFT +${formatNumber(amt)}`);
      }
      break;
    }
    case 'reset': {
      host.rig.snap(s.vehicle);
      effects.resetTracks();
      host.ui.toast('CAR RESET TO ROAD');
      break;
    }
    case 'offroadReset': {
      host.rig.snap(s.vehicle);
      effects.resetTracks();
      host.ui.toast('RECOVERED · OFF-ROAD RESET');
      break;
    }
    case 'lap': {
      host.rig.snap(s.vehicle);
      effects.resetTracks();
      host.ui.banner('LOOP COMPLETE', 'KALDVIK PASS · LAP 2', 'info');
      break;
    }
    case 'go': {
      host.audio.chime(false);
      host.ui.banner('GO', '', 'go');
      break;
    }
    case 'finish': {
      if (ev.result) host.finishRun(ev.result);
      break;
    }
    default:
      break;
  }
};

/** Fold a finished run into the persistent stats. Returns whether a record was set and the previous best. */
export const applyRunResult = (st: GameStats, result: RunResult): { record: boolean; prev: number | null } => {
  let record = false;
  let prev: number | null = null;
  const sprintValid = result.mode === 'sprint' && !result.race && result.finished && result.reason === 'finish';
  const trialValid = result.mode === 'timetrial' && result.finished && result.reason === 'finish';
  st.runs += 1;
  st.totalDistanceKm += result.distanceM / 1000;
  st.topSpeedKmh = Math.max(st.topSpeedKmh, result.topSpeedKmh);
  if (result.mode === 'drift') st.totalDrifts += result.driftCount;
  if (sprintValid) {
    prev = st.sprintBest;
    if (st.sprintBest === null || result.time < st.sprintBest) {
      st.sprintBest = result.time;
      st.sprintBestWeather = result.weather;
      record = true;
    }
  } else if (trialValid) {
    prev = st.timetrialBest;
    if (st.timetrialBest === null || result.time < st.timetrialBest) {
      st.timetrialBest = result.time;
      record = true;
    }
  } else if (result.mode === 'checkpoint') {
    prev = st.checkpointBest > 0 ? st.checkpointBest : null;
    if (result.gates > st.checkpointBest) {
      st.checkpointBest = result.gates;
      record = true;
    }
  } else if (result.mode === 'endless' && !result.race) {
    prev = st.endlessBest;
    if (result.distanceM > st.endlessBest) {
      st.endlessBest = result.distanceM;
      record = true;
    }
  } else if (result.mode === 'drift') {
    prev = st.driftBest;
    if (result.score > st.driftBest) {
      st.driftBest = result.score;
      record = true;
    }
  }
  return { record, prev };
};
