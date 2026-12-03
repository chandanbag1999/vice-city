export interface PedestrianConfig {
  readonly defaultActiveCount: number;
  readonly benchmarkActiveCount: number;
  readonly maxPoolCapacity: number;
  readonly minWalkSpeed: number;
  readonly maxWalkSpeed: number;
  readonly crossingSpeedMultiplier: number;
  readonly separationRadius: number;
  readonly playerAvoidRadius: number;
  readonly vehicleAvoidRadius: number;
  readonly maxCrosswalkWaitSeconds: number;
}

export const DEFAULT_PEDESTRIAN_CONFIG: PedestrianConfig = {
  defaultActiveCount: 10,
  benchmarkActiveCount: 20,
  maxPoolCapacity: 24,
  minWalkSpeed: 1.15,
  maxWalkSpeed: 1.65,
  crossingSpeedMultiplier: 1.25,
  separationRadius: 0.85,
  playerAvoidRadius: 0.95,
  vehicleAvoidRadius: 2.35,
  maxCrosswalkWaitSeconds: 7.5,
};

export const PEDESTRIAN_SHIRT_HEXES: readonly string[] = [
  "#e07a5f",
  "#3d5a80",
  "#f2cc8f",
  "#81b29a",
  "#7b6d8d",
] as const;

export const PEDESTRIAN_PANTS_HEXES: readonly string[] = [
  "#1f2937",
  "#475569",
  "#5c4b3b",
] as const;
