import { ROAD_HALF_WIDTH } from '../game/RoadPath';

/**
 * Road-corridor and roadside-vegetation rules (NIVORUN 3.1).
 *
 * Every tree, rock and bush is placed only when its WHOLE footprint (trunk + boughs / rock body /
 * twig reach) keeps this clearance from the road centreline:
 *
 *   clearance >= roadHalfWidth + shoulderBuffer + objectRadius
 *
 * `shoulderBuffer` covers the ploughed snowbank, marker poles, guardrail and a safety margin, so
 * no branch, root flare or rock can reach the carriageway even on tight curves, crests or where
 * another part of the road passes nearby. `objectRadius` is calculated per instance from its
 * actual scale and geometry bound (see src/game/Vegetation.ts).
 */
export interface RoadCorridorConfig {
  /** Drivable asphalt / snow / ice half width in metres (single source of truth). */
  roadHalfWidth: number;
  /** Extra margin beyond the carriageway edge for snowbank, poles, guardrail and safety. */
  shoulderBuffer: number;
  /** Margin for low roadside bushes (they may sit closer to the snowbank than trees). */
  bushShoulderBuffer: number;
  /** Bough reach factor: 2.5 m bough radius * 1.11 per-segment droop jitter (metres). */
  pineCanopyBase: number;
  /** Short bough-stem term (0.1 m * 1.11 jitter), not scaled by the species bough factor. */
  pineStemOffset: number;
  /** Worst-case body reach of the rock geometry at scale 1 (metres). */
  rockBodyBase: number;
  /** Worst-case twig reach of the roadside bush geometry at scale 1 (metres). */
  bushBodyBase: number;
  /** Height used for the trunk flare / root zone (metres, for diagnostics). */
  rootZone: number;
  /** Target number of near-LOD trees and far-LOD trees per 160 m chunk. */
  treeTargetPerChunk: number;
  /** Largest lateral offset from the road centreline used for trees and rocks. */
  treeMaxLateral: number;
  rockMaxLateral: number;
  bushMaxLateral: number;
  /** Per-tree uniform scale range. */
  treeScaleMin: number;
  treeScaleMax: number;
  /** Number of rocks / bushes per chunk. */
  rockMinPerChunk: number;
  rockMaxPerChunk: number;
  bushTargetPerChunk: number;
}

export const ROAD_CORRIDOR: RoadCorridorConfig = {
  roadHalfWidth: ROAD_HALF_WIDTH,
  shoulderBuffer: 2.2,
  bushShoulderBuffer: 1.5,
  pineCanopyBase: 2.5 * 1.11,
  pineStemOffset: 0.1 * 1.11,
  rockBodyBase: 1.36,
  bushBodyBase: 0.85,
  rootZone: 0.6,
  treeTargetPerChunk: 150,
  treeMaxLateral: 88,
  rockMaxLateral: 46,
  bushMaxLateral: 22,
  treeScaleMin: 0.62,
  treeScaleMax: 1.28,
  rockMinPerChunk: 10,
  rockMaxPerChunk: 16,
  bushTargetPerChunk: 30,
};

/** Minimum allowed distance from the road centreline to the outer edge of an object. */
export const corridorClearance = (cfg: RoadCorridorConfig, objectRadius: number): number =>
  cfg.roadHalfWidth + cfg.shoulderBuffer + objectRadius;
