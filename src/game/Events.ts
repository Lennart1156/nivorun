/**
 * NIVORUN 6.0 race events and challenges. Every event reuses an existing game mode plus the 6.0
 * AI race layer, checkpoints and ghost system:
 *   Short Sprint      — sprint with AI (easy)
 *   Time Trial        — time trial against the clock and your saved ghost
 *   Drift Competition — drift challenge with a target score
 *   Long Distance     — 3.0 km endless road race with AI
 *   Technical Mountain— sprint race in falling snow, tight podium objective
 *   Night Race        — sprint race at Polar Night with headlights
 */
import type { GameMode } from './GameSession';
import type { WeatherId } from '../config/weather';
import type { DifficultyId } from './Difficulty';
import type { CareerData, EventEvaluation } from './Career';
import { levelForXp } from './Career';

export type EventId = 'short_sprint' | 'time_trial' | 'drift_competition' | 'long_distance' | 'technical_mountain' | 'night_race';

export interface RaceEventDef {
  id: EventId;
  name: string;
  tagline: string;
  description: string;
  /** Existing game mode the event runs on. */
  mode: GameMode;
  /** Fixed event weather (locks grip, visibility and lighting). */
  weather: WeatherId;
  /** Number of AI opponents (0 = solo event). */
  opponents: number;
  /** Race distance in metres for an endless-road race (0 = use the stage finish line). */
  distanceM: number;
  /** Recommended AI difficulty; the Events screen can override it via the saved setting. */
  difficulty: DifficultyId;
  /** Driver level needed to unlock the event. */
  unlockLevel: number;
  /** XP for the first completion (full), repeats pay 35 %. */
  xp: number;
  /** Objective text. */
  objective: string;
  /** Podium finish required for race events (1 = win, 3 = top three). */
  podium: number;
  /** Target drift score for the drift competition. */
  targetScore: number;
  accent: string;
}

export const EVENT_ORDER: EventId[] = [
  'short_sprint', 'time_trial', 'drift_competition', 'long_distance', 'technical_mountain', 'night_race',
];

export const EVENTS: Record<EventId, RaceEventDef> = {
  short_sprint: {
    id: 'short_sprint', name: 'Kaldvik Short Sprint', tagline: '5 RIVALS · 1.70 KM · GRID START',
    description: 'Lights out on Kaldvik Pass. Six cars, one grid, six splits and a flying finish. Beat five AI drivers over the mountain.',
    mode: 'sprint', weather: 'winter_day', opponents: 5, distanceM: 0, difficulty: 'easy', unlockLevel: 1, xp: 220,
    objective: 'Finish on the podium (top 3)', podium: 3, targetScore: 0, accent: '#f05a1c',
  },
  time_trial: {
    id: 'time_trial', name: 'Pass Time Attack', tagline: 'SOLO · GHOST REPLAY · CLEAN LAP',
    description: 'One clean lap of Kaldvik Pass. Your fastest clean lap is saved as a translucent ghost you can race against next time.',
    mode: 'timetrial', weather: 'winter_day', opponents: 0, distanceM: 0, difficulty: 'medium', unlockLevel: 1, xp: 160,
    objective: 'Set a clean lap with no resets', podium: 0, targetScore: 0, accent: '#7bb7ff',
  },
  drift_competition: {
    id: 'drift_competition', name: 'Lake Drift Competition', tagline: '90 SECONDS · TARGET 15,000 PTS',
    description: 'The frozen lake pad, floodlights on. Chain controlled slides, build the multiplier and bank 15,000 points before the clock runs out.',
    mode: 'drift', weather: 'clear', opponents: 0, distanceM: 0, difficulty: 'medium', unlockLevel: 2, xp: 220,
    objective: 'Score 15,000 drift points', podium: 0, targetScore: 15000, accent: '#e8b13a',
  },
  long_distance: {
    id: 'long_distance', name: 'Nordland Long Distance', tagline: '5 RIVALS · 3.0 KM OPEN ROAD',
    description: 'A three-kilometre duel on the endless Nordland backroad. Read the changing surfaces, manage your pace and hold your position to the line.',
    mode: 'endless', weather: 'overcast', opponents: 5, distanceM: 3000, difficulty: 'medium', unlockLevel: 3, xp: 320,
    objective: 'Finish on the podium over 3.0 km', podium: 3, targetScore: 0, accent: '#59b7e8',
  },
  technical_mountain: {
    id: 'technical_mountain', name: 'Technical Mountain Race', tagline: '5 RIVALS · SNOWFALL · TOP 2',
    description: 'Falling snow, low grip and a technical mountain pass. Smooth steering, early braking and a top-two finish are required.',
    mode: 'sprint', weather: 'snowfall', opponents: 5, distanceM: 0, difficulty: 'hard', unlockLevel: 4, xp: 400,
    objective: 'Finish in the top 2 in snowfall', podium: 2, targetScore: 0, accent: '#b48cff',
  },
  night_race: {
    id: 'night_race', name: 'Polar Night Race', tagline: '5 RIVALS · POLAR NIGHT · TOP 3',
    description: 'Aurora overhead, headlights through the dark. Race five rivals up the pass in near-zero visibility and reach the podium.',
    mode: 'sprint', weather: 'night', opponents: 5, distanceM: 0, difficulty: 'hard', unlockLevel: 5, xp: 500,
    objective: 'Finish on the podium under Polar Night', podium: 3, targetScore: 0, accent: '#7ed6a6',
  },
};

export const isEventId = (v: unknown): v is EventId => typeof v === 'string' && v in EVENTS;

export const eventUnlocked = (event: RaceEventDef, career: CareerData): boolean => levelForXp(career.xp) >= event.unlockLevel;

export interface EventResultLike {
  mode: string;
  finished: boolean;
  reason: string;
  time: number;
  score: number;
  position?: number;
  clean?: boolean;
}

/**
 * Completion conditions for one event. Uses the real run result: race events need a finish at or
 * above the podium target with a valid race position; the time trial needs a clean finish;
 * the drift competition needs the target score.
 */
export function evaluateEvent(event: RaceEventDef, result: EventResultLike): EventEvaluation {
  if (event.mode === 'drift') {
    const score = Math.max(0, result.score);
    const completed = result.finished && result.reason === 'time' && score >= event.targetScore;
    return { valid: result.finished && score > 0, completed, xpBase: event.xp };
  }
  if (event.mode === 'timetrial') {
    const clean = result.clean !== false;
    const completed = result.finished && result.reason === 'finish' && clean;
    return { valid: result.finished && result.reason === 'finish', completed, xpBase: event.xp };
  }
  if (event.opponents > 0) {
    const finished = result.finished && result.reason === 'finish';
    const pos = typeof result.position === 'number' && Number.isFinite(result.position) ? result.position : null;
    const completed = finished && pos !== null && pos <= event.podium;
    return { valid: finished && pos !== null, completed, xpBase: event.xp };
  }
  // Solo distance / stage events without opponents: finish counts as complete.
  const completed = result.finished && result.reason === 'finish';
  return { valid: completed, completed, xpBase: event.xp };
}
