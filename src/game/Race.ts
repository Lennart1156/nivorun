/**
 * Pure race helpers: starting grid placement and real race-position ranking.
 *
 * Positions are always derived from the actual road progress of every racer (and finishing
 * times once they cross the line). Nothing here displays a pre-baked or random position.
 */
export interface GridSlot {
  /** Zero-based slot on the grid (row-major, left then right). */
  slot: number;
  row: number;
  col: number;
  /** Road station (arc length) and lateral offset (m, positive = right). */
  s: number;
  lateral: number;
}

export interface GridLayout {
  player: GridSlot;
  opponents: GridSlot[];
  slots: GridSlot[];
}

export const GRID_ROW_SPACING = 7.5;
export const GRID_LANE_OFFSET = 1.65;
export const RACE_OPPONENTS = 5;
export const PLAYER_GRID_SLOT = 2;

/**
 * Build a staggered two-wide starting grid behind the start line. Slot 0/1 are the front row at
 * `startS` (on the line), every following row is GRID_ROW_SPACING metres further back.
 */
export function buildGridLayout(
  startS: number,
  totalRacers: number,
  playerSlot = PLAYER_GRID_SLOT,
  rowSpacing = GRID_ROW_SPACING,
  laneOffset = GRID_LANE_OFFSET,
): GridLayout {
  const total = Math.max(2, totalRacers);
  const pSlot = Math.max(0, Math.min(total - 1, playerSlot));
  const slots: GridSlot[] = [];
  for (let i = 0; i < total; i++) {
    const row = Math.floor(i / 2);
    const col = i % 2;
    slots.push({
      slot: i, row, col,
      s: Math.max(2, startS - row * rowSpacing),
      lateral: col === 0 ? -laneOffset : laneOffset,
    });
  }
  const opponents = slots.filter((g) => g.slot !== pSlot);
  return { player: slots[pSlot], opponents, slots };
}

export interface RaceProgressState {
  id: string;
  /** Current road station (arc length, m). */
  s: number;
  finished: boolean;
  finishTime: number | null;
}

export interface RankedRacer extends RaceProgressState {
  position: number;
}

/**
 * Rank racers: finishers first in finishing-time order, then everyone still on the road by road
 * progress (higher station first). Ties are broken by id so the order is deterministic.
 */
export function rankRacers(racers: RaceProgressState[]): RankedRacer[] {
  const sorted = [...racers].sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished && b.finished) {
      const ta = a.finishTime ?? Infinity;
      const tb = b.finishTime ?? Infinity;
      if (ta !== tb) return ta - tb;
    } else if (b.s !== a.s) {
      return b.s - a.s;
    }
    return a.id.localeCompare(b.id);
  });
  return sorted.map((r, i) => ({ ...r, position: i + 1 }));
}

/** Position (1-based) and total racer count for one racer. */
export function racePositionFor(racers: RaceProgressState[], id: string): { position: number; total: number } {
  const ranked = rankRacers(racers);
  const found = ranked.find((r) => r.id === id);
  return { position: found ? found.position : ranked.length, total: racers.length };
}

/** Gap in metres from a racer to the race finish station (never negative while unfinished). */
export function distanceRemaining(s: number, finishS: number): number {
  return Math.max(0, finishS - s);
}
