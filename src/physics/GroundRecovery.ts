/**
 * Ground-support recovery rule (NIVORUN 3.2).
 *
 * A car counts as "below the world" only when it is more than `GROUND_FALL_DEPTH` metres under the
 * local ground surface at its position. There is deliberately NO absolute world-altitude floor:
 * Endless Rally keeps generating road at any altitude (it can descend far below the start height),
 * and the ground is valid there. A fixed `y < -30` style limit caused endless reset loops.
 */
export const GROUND_FALL_DEPTH = 9;

/** True when the vehicle is under the local ground surface (or its height became non-finite). */
export const isBelowGroundRecovery = (vehicleY: number, groundHeight: number, fallDepth = GROUND_FALL_DEPTH): boolean => {
  if (!Number.isFinite(vehicleY)) return true;
  if (!Number.isFinite(groundHeight)) return false;
  return vehicleY < groundHeight - fallDepth;
};
