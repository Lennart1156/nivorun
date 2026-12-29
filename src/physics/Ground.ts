import type { SurfaceId } from '../config/physics';

/** Result of sampling the drivable world at a world-space (x, z) location. */
export interface GroundSample {
  height: number;
  /** Unit surface normal, pointing up. */
  nx: number;
  ny: number;
  nz: number;
  surface: SurfaceId;
  onRoad: boolean;
  /** Distance along the road centreline (m). */
  s: number;
  /** Signed lateral offset from the centreline (m), positive = right. */
  lateral: number;
  /** Index of the road segment that produced this sample (RoadWorld; 0 for flat / arena ground). */
  pathIndex: number;
}

export const createGroundSample = (): GroundSample => ({
  height: 0, nx: 0, ny: 1, nz: 0, surface: 'packed_snow', onRoad: false, s: 0, lateral: 0, pathIndex: 0,
});

export const resetGroundSample = (g: GroundSample): void => {
  g.height = 0; g.nx = 0; g.ny = 1; g.nz = 0; g.surface = 'packed_snow'; g.onRoad = false; g.s = 0; g.lateral = 0; g.pathIndex = 0;
};

/**
 * Anything a vehicle can drive on implements this. The vehicle passes a reusable
 * output object so sampling never allocates during the physics loop.
 * `hint` is an opaque provider-specific cursor (RoadWorld: the tracked arc-length station in
 * metres); pass -1 when the location is unknown (teleport / reset). The return value is the hint
 * for the next query.
 */
export interface GroundProvider {
  query(x: number, z: number, out: GroundSample, hint: number): number;
}

/** Perfectly flat, high-grip test ground used by unit tests. */
export class FlatGround implements GroundProvider {
  constructor(public height = 0, public surface: SurfaceId = 'dry_asphalt') {}
  query(_x: number, _z: number, out: GroundSample, hint: number): number {
    out.height = this.height;
    out.nx = 0; out.ny = 1; out.nz = 0;
    out.surface = this.surface;
    out.onRoad = true;
    out.s = 0; out.lateral = 0;
    out.pathIndex = 0;
    return hint < 0 ? 0 : hint;
  }
}
