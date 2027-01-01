/**
 * NIVORUN 6.1 AI roster selection.
 *
 * The roster is chosen for the event surface so a rear-driven car is not used as a snow filler:
 * on snow / night events the grid is AWD Vargen R-7 and FWD Nordkapp S cars; mixed-surface events
 * (Long Distance on the endless backroads) also field the RWD Fjelldal 240 RS with the Technical
 * personality, which suits its smooth inputs. Every personality is always represented.
 * Nothing here changes vehicle physics: each driver still uses the real car model.
 */
import type { AIPersonalityId } from './AIDriver';
import type { WeatherId } from '../config/weather';

export interface AIRosterEntry {
  name: string;
  personality: AIPersonalityId;
  vehicleId: 'vargen-r7' | 'fjelldal-240' | 'nordkapp-s';
}

/** Mixed / dry / all-surface roster (5 drivers, all four personalities). */
export const AI_ROSTER_MIXED: AIRosterEntry[] = [
  { name: 'A. HOLM', personality: 'balanced', vehicleId: 'vargen-r7' },
  { name: 'M. VINTER', personality: 'aggressive', vehicleId: 'nordkapp-s' },
  { name: 'S. DAHL', personality: 'technical', vehicleId: 'fjelldal-240' },
  { name: 'E. LUND', personality: 'beginner', vehicleId: 'nordkapp-s' },
  { name: 'K. SOREN', personality: 'balanced', vehicleId: 'vargen-r7' },
];

/** Snow / night roster: AWD and FWD only, no rear-driven car on a low-grip surface. */
export const AI_ROSTER_SNOW: AIRosterEntry[] = [
  { name: 'A. HOLM', personality: 'balanced', vehicleId: 'vargen-r7' },
  { name: 'M. VINTER', personality: 'aggressive', vehicleId: 'nordkapp-s' },
  { name: 'S. DAHL', personality: 'technical', vehicleId: 'vargen-r7' },
  { name: 'E. LUND', personality: 'beginner', vehicleId: 'nordkapp-s' },
  { name: 'K. SOREN', personality: 'balanced', vehicleId: 'vargen-r7' },
];

const SNOW_WEATHERS: ReadonlySet<string> = new Set(['winter_day', 'snowfall', 'heavy_snow', 'night', 'after_dark', 'fog']);
const SNOW_SURFACE_EVENTS: ReadonlySet<string> = new Set(['short_sprint', 'technical_mountain', 'night_race']);

/** True when the event / weather combination is predominantly snow or ice. */
export function isSnowEvent(weatherId: WeatherId | string, eventId?: string | null): boolean {
  if (eventId && SNOW_SURFACE_EVENTS.has(eventId)) return true;
  if (eventId === 'long_distance') return false; // mixed backroad surfaces
  return SNOW_WEATHERS.has(weatherId);
}

/** Deterministic grid roster for a race: the list repeats when more than five opponents are requested. */
export function selectAIRoster(weatherId: WeatherId | string, count: number, eventId?: string | null): AIRosterEntry[] {
  const base = isSnowEvent(weatherId, eventId) ? AI_ROSTER_SNOW : AI_ROSTER_MIXED;
  const n = Math.max(1, Math.floor(count));
  const out: AIRosterEntry[] = [];
  for (let i = 0; i < n; i++) out.push(base[i % base.length]);
  return out;
}

/** Human-readable roster summary for diagnostics and tests. */
export function rosterSummary(roster: AIRosterEntry[]): string {
  return roster.map((r) => `${r.name}:${r.personality}/${r.vehicleId}`).join(', ');
}
