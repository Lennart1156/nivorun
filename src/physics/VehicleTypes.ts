import type { SurfaceId } from '../config/physics';

export interface VehicleInput {
  throttle: number;
  brake: number;
  steer: number; // +1 = left, -1 = right
  handbrake: number;
  /** 0..1 nitro request (optional so existing drivers stay valid). */
  nitro?: number;
}

export const neutralInput = (): VehicleInput => ({ throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 0 });

export interface WheelState {
  index: number;
  front: boolean;
  left: boolean;
  side: number;
  localX: number;
  localZ: number;
  grounded: boolean;
  compression: number;
  suspensionLength: number;
  /** Normal load used for tire grip (N). */
  load: number;
  springForce: number;
  /** Wheel angular velocity, rad/s, positive = rolling forward. */
  omega: number;
  spinAngle: number;
  steerAngle: number;
  slipRatio: number;
  slipAngle: number;
  slipSpeed: number;
  wheelspin: number;
  locked: boolean;
  surface: SurfaceId;
  onRoad: boolean;
  centerX: number;
  centerY: number;
  centerZ: number;
  contactX: number;
  contactY: number;
  contactZ: number;
  contactNX: number;
  contactNY: number;
  contactNZ: number;
}

export interface SpawnPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}
