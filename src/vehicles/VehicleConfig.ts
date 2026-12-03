import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VehicleConfig } from "./VehicleTypes";

/**
 * Calibrated for:
 * - World gravity = -14.0 m/s^2 (DEFAULT_PHYSICS_CONFIG.gravityY)
 * - Chassis mass = 1,200 kg -> 16,800 N total weight (4,200 N per corner)
 * - Static sag = 0.13 m at stiffness 32,500 N/m (32,500 * 0.1292 = 4,200 N)
 * - Damping ratio ~0.61 -> c = 3,800 N*s/m
 */
export const DEFAULT_VEHICLE_CONFIG: VehicleConfig = {
  spawnPose: {
    position: new Vector3(2.1, 0.62, -4.0),
    yaw: 0,
  },
  length: 4.2,
  width: 1.8,
  height: 1.42,
  mass: 1200,
  centerOfMassOffset: new Vector3(0, -0.16, 0.05),
  // Havok's HP_Body_SetMassProperties expects inertia normalized per 1 kg of mass ("Inertia for mass of 1").
  // Effective world inertia = inertia * mass -> (1824, 2088, 696) kg*m^2.
  inertia: new Vector3(1.52, 1.74, 0.58),
  linearDamping: 0.05,
  angularDamping: 0.85,
  wheelRadius: 0.34,
  wheelWidth: 0.24,
  suspensionRestLength: 0.36,
  suspensionStiffness: 32500,
  suspensionDamping: 3800,
  maxSuspensionForce: 25000,
  minGroundNormalY: 0.55,
  maxForwardSpeed: 20.0, // 72 km/h target inside compact city district
  maxReverseSpeed: 8.0, // ~28.8 km/h
  maxDriveForce: 10200,
  maxReverseForce: 6200,
  serviceBrakeForce: 13500,
  handbrakeForce: 16000,
  rollingResistance: 110,
  aeroDrag: 4.5,
  tireFrictionMu: 1.65,
  lateralGripFront: 0.78,
  lateralGripRear: 0.72,
  handbrakeRearGrip: 0.25,
  maxSteerLowSpeed: 0.50,
  maxSteerHighSpeed: 0.22,
  steerRate: 4.0,
  entryMaxDistance: 2.8,
  maxEntrySpeed: 2.0,
  maxExitSpeed: 2.5,
  driverDoorOffset: new Vector3(-1.15, 0, 0.15),
  wheels: [
    {
      id: "FL",
      localAnchor: new Vector3(-0.78, -0.05, 1.32),
      isFront: true,
      isSteerable: true,
      isDriven: true,
    },
    {
      id: "FR",
      localAnchor: new Vector3(0.78, -0.05, 1.32),
      isFront: true,
      isSteerable: true,
      isDriven: true,
    },
    {
      id: "RL",
      localAnchor: new Vector3(-0.78, -0.05, -1.32),
      isFront: false,
      isSteerable: false,
      isDriven: true,
    },
    {
      id: "RR",
      localAnchor: new Vector3(0.78, -0.05, -1.32),
      isFront: false,
      isSteerable: false,
      isDriven: true,
    },
  ],
};
