/**
 * NIVORUN 6.0 AI difficulty profiles.
 *
 * Difficulty changes driving BEHAVIOUR only: how early the driver plans for a corner, how accurate
 * the steering is, how often a mistake happens and how well nearby cars are avoided. No vehicle
 * physics parameter (mass, torque, grip, brakes) is changed by difficulty.
 */
export type DifficultyId = 'easy' | 'medium' | 'hard';

export interface DifficultyProfile {
  id: DifficultyId;
  name: string;
  /** Fraction of the behaviour target speed the driver aims for. */
  pace: number;
  /** Quality of speed planning / braking point accuracy (0..1). */
  planning: number;
  /** How much of the available tyre grip the driver dares to use in corners (0..1). */
  cornerUse: number;
  /** Multiplier on the driver's mistake probability. */
  mistakes: number;
  /** How reliably the driver reacts to nearby cars and picks a free lane (0..1). */
  avoidance: number;
  /** Multiplier on reaction distance. */
  reaction: number;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyProfile> = {
  easy: {
    id: 'easy', name: 'Easy', pace: 0.87, planning: 0.76, cornerUse: 0.72, mistakes: 1.7, avoidance: 0.62, reaction: 0.72,
  },
  medium: {
    id: 'medium', name: 'Medium', pace: 0.94, planning: 0.9, cornerUse: 0.86, mistakes: 0.8, avoidance: 0.86, reaction: 0.9,
  },
  hard: {
    id: 'hard', name: 'Hard', pace: 1.0, planning: 1.0, cornerUse: 0.98, mistakes: 0.22, avoidance: 1.0, reaction: 1.08,
  },
};

export const DIFFICULTY_ORDER: DifficultyId[] = ['easy', 'medium', 'hard'];

export const isDifficultyId = (v: unknown): v is DifficultyId => v === 'easy' || v === 'medium' || v === 'hard';

export const difficultyProfile = (id: DifficultyId): DifficultyProfile => DIFFICULTIES[id] ?? DIFFICULTIES.medium;
