export type TrafficAgentState =
  | "CRUISING"
  | "FOLLOWING"
  | "BRAKING"
  | "STOPPED"
  | "WAITING_INTERSECTION"
  | "TURNING"
  | "RECOVERING";

export interface TrafficConfig {
  readonly defaultActiveCount: number;
  readonly benchmarkActiveCount: number;
  readonly maxPoolCapacity: number;
  readonly cruiseSpeed: number;
  readonly turnSpeed: number;
  readonly acceleration: number;
  readonly brakeDeceleration: number;
  readonly emergencyDeceleration: number;
  readonly vehicleLength: number;
  readonly vehicleWidth: number;
  readonly vehicleHeight: number;
  readonly safeFollowGap: number;
  readonly obstacleQueryRange: number;
  readonly obstacleCorridorHalfWidth: number;
  readonly minSpawnClearance: number;
  readonly raycastAgentsPerStep: number;
}

export const DEFAULT_TRAFFIC_CONFIG: TrafficConfig = {
  defaultActiveCount: 5,
  benchmarkActiveCount: 10,
  maxPoolCapacity: 12,
  cruiseSpeed: 8.5,
  turnSpeed: 5.5,
  acceleration: 4.8,
  brakeDeceleration: 11.0,
  emergencyDeceleration: 18.0,
  vehicleLength: 4.0,
  vehicleWidth: 1.72,
  vehicleHeight: 1.38,
  safeFollowGap: 3.6,
  obstacleQueryRange: 14.5,
  obstacleCorridorHalfWidth: 1.35,
  minSpawnClearance: 7.5,
  raycastAgentsPerStep: 2,
};

export const TRAFFIC_PAINT_HEXES: readonly string[] = [
  "#2a9d8f", // Coastal seafoam
  "#e9c46a", // Sunlit taxi cab yellow
  "#3d5a80", // Harbor slate navy
  "#6b8f71", // Coastal sage
  "#d4a373", // Warm sand beige
] as const;
