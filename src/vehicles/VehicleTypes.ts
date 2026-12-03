import { Vector3 } from "@babylonjs/core/Maths/math.vector";

export interface WheelConfig {
  readonly id: "FL" | "FR" | "RL" | "RR";
  readonly localAnchor: Vector3;
  readonly isFront: boolean;
  readonly isSteerable: boolean;
  readonly isDriven: boolean;
}

export interface VehicleSpawnPose {
  readonly position: Vector3;
  readonly yaw: number;
}

export interface VehicleConfig {
  readonly spawnPose: VehicleSpawnPose;
  readonly length: number;
  readonly width: number;
  readonly height: number;
  readonly mass: number;
  readonly centerOfMassOffset: Vector3;
  readonly inertia: Vector3;
  readonly linearDamping: number;
  readonly angularDamping: number;
  readonly wheelRadius: number;
  readonly wheelWidth: number;
  readonly suspensionRestLength: number;
  readonly suspensionStiffness: number;
  readonly suspensionDamping: number;
  readonly maxSuspensionForce: number;
  readonly minGroundNormalY: number;
  readonly maxForwardSpeed: number;
  readonly maxReverseSpeed: number;
  readonly maxDriveForce: number;
  readonly maxReverseForce: number;
  readonly serviceBrakeForce: number;
  readonly handbrakeForce: number;
  readonly rollingResistance: number;
  readonly aeroDrag: number;
  readonly tireFrictionMu: number;
  readonly lateralGripFront: number;
  readonly lateralGripRear: number;
  readonly handbrakeRearGrip: number;
  readonly maxSteerLowSpeed: number;
  readonly maxSteerHighSpeed: number;
  readonly steerRate: number;
  readonly entryMaxDistance: number;
  readonly maxEntrySpeed: number;
  readonly maxExitSpeed: number;
  readonly driverDoorOffset: Vector3;
  readonly wheels: readonly WheelConfig[];
}

export interface WheelRuntimeState {
  readonly id: "FL" | "FR" | "RL" | "RR";
  readonly rayOriginWorld: Vector3;
  readonly rayEndWorld: Vector3;
  readonly hitPointWorld: Vector3;
  readonly hitNormalWorld: Vector3;
  isGrounded: boolean;
  hitDistance: number;
  compression: number;
  suspensionLength: number;
  suspensionForce: number;
  steerAngle: number;
  spinAngle: number;
}

export interface VehicleRuntimeState {
  speedMetersPerSec: number;
  speedKmh: number;
  forwardSpeed: number;
  groundedWheels: number;
  steerAngle: number;
  isReversing: boolean;
  isHandbraking: boolean;
  isOverturned: boolean;
  suspensionQueryMs: number;
  controllerUpdateMs: number;
}
