// Shared plain-data types for the vehicle simulation (input, wheel telemetry, spawn pose).

export interface VehicleInput {
  /** -1..1, positive = left */
  steer: number;
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** 0..1 */
  handbrake: number;
  /** Optional manual gearbox request this step (edge-triggered by the input layer). */
  shiftUp?: boolean;
  shiftDown?: boolean;
}

export function neutralInput(): VehicleInput {
  return { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
}

export interface WheelState {
  /** World position of the wheel centre. */
  x: number;
  y: number;
  z: number;
  /** Suspension compression relative to the rest length, metres (positive = compressed). */
  compression: number;
  /** 1 when the tire touches a surface, 0 when airborne. */
  grounded: number;
  /** Rotational speed, rad/s (positive = rolling forward). */
  spin: number;
  /** Normalized slip ratio (positive under acceleration, negative under braking). */
  slipRatio: number;
  /** Slip angle, radians. */
  slipAngle: number;
  /** Vertical load on the contact patch, newtons. */
  load: number;
  /** Peak available friction force this step, newtons. */
  grip: number;
  /** Longitudinal tire force (forward positive), newtons. */
  fx: number;
  /** Lateral tire force (left positive), newtons. */
  fy: number;
  /** Visual steering angle of this wheel, radians (0 for the rear axle). */
  steerAngle: number;
  /** Contact patch height under the wheel centre, metres. */
  surfaceY: number;
  /** World forward direction of the wheel, x/z components. */
  fxDir: number;
  fzDir: number;
}

export interface SpawnPose {
  x: number;
  y: number;
  z: number;
  /** Heading around +Y in radians. */
  heading: number;
}
