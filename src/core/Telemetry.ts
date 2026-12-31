import { CAMERA_LABELS, type CameraMode } from '../cameras/CameraRig';
import { CHECKPOINT_CAP, CHECKPOINT_COUNT, DRIFT_DURATION, MODE_INFO, type GameSession } from '../game/GameSession';
import type { HudData, DiagData } from '../ui/UI';
import type { InputFrame } from './Input';
import type { GameStats } from './Settings';
import { NITRO } from '../physics/Nitro';

export interface HudContext {
  stats: GameStats;
  cameraMode: CameraMode;
  weatherName: string;
  driver: string;
  touch: boolean;
  transmission: 'auto' | 'manual';
}

/** Collect everything the HUD needs for one frame from the session and vehicle state. */
export const buildHudData = (ctx: HudContext, s: GameSession, f: InputFrame): HudData => {
  const v = s.vehicle;
  const wheels = v.wheels;
  let slip = 0;
  for (const w of wheels) if (w.grounded) slip = Math.max(slip, w.wheelspin);
  const inf = MODE_INFO[s.mode];
  const best = ctx.stats;
  const splitIdx = Math.min(s.nextSplit, 6);
  return {
    mode: s.mode, modeName: inf.name, modeTag: inf.tag, location: inf.location,
    state: s.state, countdown: s.countdown, timer: s.timer,
    speedKmh: v.speedKmh, gearLabel: v.gearLabel, gear: v.gear, rpm: v.rpm, redline: s.spec.engine.redlineRpm, maxRpm: s.spec.engine.maxRpm,
    throttle: v.throttle, brake: v.brake, handbrake: v.handbrake, boost: v.boost, hasTurbo: s.spec.engine.turbo,
    nitro: v.nitroFuel / NITRO.capacity, nitroActive: v.nitroActive, nitroEmpty: v.nitroEmpty,
    surfaceName: s.hudSurfaceName(), surfaceId: v.surface, drifting: v.drifting, driftAngleDeg: (v.driftAngle * 180) / Math.PI,
    slip, onRoad: v.onRoad, airborne: v.airborne, offroad: s.mode !== 'drift' && Math.abs(s.lateral) > 6.2,
    progress: s.progress, distanceM: s.distanceM,
    splitIndex: s.mode === 'checkpoint' ? s.checkpointGates : splitIdx, splitCount: s.mode === 'checkpoint' ? CHECKPOINT_COUNT : 6, splits: s.splits,
    score: Math.round(s.score + s.pending), bankedScore: Math.round(s.score), pending: Math.round(s.pending), combo: s.combo,
    multiplier: s.multiplier, driftCount: s.driftCount,
    driftDistance: s.driftDistance, bestChain: s.bestChain, chain: s.chain,
    timeLeft: s.mode === 'checkpoint' ? s.checkpointTimeLeft : s.driftTimeLeft,
    timeTotal: s.mode === 'checkpoint' ? CHECKPOINT_CAP : DRIFT_DURATION,
    camLabel: CAMERA_LABELS[ctx.cameraMode], weatherName: ctx.weatherName, driver: ctx.driver || 'DRIVER',
    carLabel: `${s.spec.brand} ${s.spec.name}`, touch: ctx.touch, gamepad: f.gamepadConnected,
    bestSprint: best.sprintBest, bestTimetrial: best.timetrialBest, bestCheckpoint: best.checkpointBest,
    bestEndless: best.endlessBest, bestDrift: best.driftBest, transmission: ctx.transmission,
    topSpeedKmh: s.topSpeedKmh,
  };
};

export interface DiagContext {
  fps: number;
  ms: number;
  calls: number;
  triangles: number;
  points: number;
  geometries: number;
  textures: number;
  scale: number;
  autoScale: number;
  preset: string;
  state: string;
  showFps: boolean;
  viewDistance: number;
}

/** Renderer and frame-timing numbers shown in the F3 diagnostics overlay. */
export const buildDiagData = (ctx: DiagContext, s: GameSession | null): DiagData => ({
  fps: ctx.fps, ms: ctx.ms, calls: ctx.calls, triangles: ctx.triangles,
  geometries: ctx.geometries, textures: ctx.textures, points: ctx.points,
  scale: Math.round(ctx.scale * 100) / 100, autoScale: ctx.autoScale, preset: ctx.preset,
  chunks: s?.roadWorld?.chunkCount ?? 0, state: ctx.state, showFps: ctx.showFps,
  viewDistance: ctx.viewDistance,
});

export interface DebugContext {
  state: string;
  screen: string;
  mode: string;
  weatherId: string;
  autoScale: number;
  cameraMode: string;
  fps: number;
  screenW: number;
  screenH: number;
  pixelRatioEff: number;
  drawCalls?: number;
  triangles?: number;
  autoFxReduced?: boolean;
  /** Ground-support diagnostics; only present in dev debug mode (?debug=1). */
  ground?: unknown;
}

/** Screen-space debug info for browser QA. */
export const buildDebugState = (ctx: DebugContext, s: GameSession | null): Record<string, unknown> => ({
  state: ctx.state, screen: ctx.screen, mode: ctx.mode, weather: ctx.weatherId, autoScale: ctx.autoScale,
  car: s ? {
    id: s.spec.id, x: s.vehicle.position.x, y: s.vehicle.position.y, z: s.vehicle.position.z,
    yaw: Math.atan2(-s.vehicle.forward.x, -s.vehicle.forward.z), speedKmh: s.vehicle.speedKmh,
    s: s.s, lateral: s.lateral, sessionState: s.state, timer: s.timer, progress: s.progress,
    gear: s.vehicle.gearLabel, rpm: s.vehicle.rpm, surface: s.vehicle.surface, driftAngleDeg: (s.vehicle.driftAngle * 180) / Math.PI,
    nitroFuel: s.vehicle.nitroFuel, nitroActive: s.vehicle.nitroActive, nitroLevel: s.vehicle.nitroLevel,
    nitroEmpty: s.vehicle.nitroEmpty, nitroRecharging: s.vehicle.nitroRecharging,
    onRoad: s.vehicle.onRoad, score: Math.round(s.score + s.pending), multiplier: s.multiplier, cam: ctx.cameraMode,
  } : null,
  fps: Math.round(ctx.fps), resolution: [ctx.screenW, ctx.screenH], pixelRatio: ctx.pixelRatioEff,
  render: { calls: ctx.drawCalls ?? 0, triangles: ctx.triangles ?? 0, autoEffectsReduced: !!ctx.autoFxReduced },
  ...(ctx.ground !== undefined ? { ground: ctx.ground } : {}),
});
