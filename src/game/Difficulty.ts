/**
 * NIVORUN AI difficulty profiles (6.1 balance pass).
 *
 * Difficulty changes driving BEHAVIOUR only: how early the driver plans for a corner, how accurate
 * the steering is, how much of the available grip the driver dares to use, how often a mistake
 * happens and how well nearby cars are avoided. No vehicle physics parameter (mass, torque, grip,
 * brakes) is changed by difficulty, and no hidden speed multiplier is applied.
 *
 * 6.1 note: the 6.0 Easy / Medium values used so little of the available grip that opponents lost
 * 15-30 % of their pace on snow. The spread is now produced mainly by corner commitment, planning
 * and mistakes (see docs/VISUAL_QA_REPORT.md Part I for the measured benchmark).
 */
export type DifficultyId = 'easy' | 'medium' | 'hard';

export interface DifficultyProfile {
  id: DifficultyId;
  name: string;
  /** Fraction of the behaviour straight-line target the driver aims for. */
  pace: number;
  /** Quality of speed planning / braking point accuracy (0..1). */
  planning: number;
  /** How much of the available tyre grip the driver dares to use in corners (0..1). */
  cornerUse: number;
  /** Multiplier on the driver's mistake probability. */
  mistakes: number;
  /** How reliably the driver reacts to nearby cars and picks a free lane (0..1). */
  avoidance: number;
  /** Multiplier on reaction distance and safe following gap. */
  reaction: number;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyProfile> = {
  easy: {
    id: 'easy', name: 'Easy', pace: 0.87, planning: 0.78, cornerUse: 0.78, mistakes: 1.6, avoidance: 0.64, reaction: 0.8,
  },
  medium: {
    id: 'medium', name: 'Medium', pace: 0.95, planning: 0.93, cornerUse: 0.9, mistakes: 0.65, avoidance: 0.88, reaction: 0.96,
  },
  hard: {
    id: 'hard', name: 'Hard', pace: 1.03, planning: 1.0, cornerUse: 0.98, mistakes: 0.15, avoidance: 1.0, reaction: 1.06,
  },
};

export const DIFFICULTY_ORDER: DifficultyId[] = ['easy', 'medium', 'hard'];

export const isDifficultyId = (v: unknown): v is DifficultyId => v === 'easy' || v === 'medium' || v === 'hard';

export const difficultyProfile = (id: DifficultyId): DifficultyProfile => DIFFICULTIES[id] ?? DIFFICULTIES.medium;
