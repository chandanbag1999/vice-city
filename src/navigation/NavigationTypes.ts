import { Vector3 } from "@babylonjs/core/Maths/math.vector";

export type RoadLaneId =
  | "AVENUE_NORTH"
  | "AVENUE_SOUTH"
  | "SIDE_EAST"
  | "SIDE_WEST"
  | "TURN_N_TO_E"
  | "TURN_S_TO_E"
  | "TURN_W_TO_N"
  | "TURN_W_TO_S"
  | "TURN_GEN";

export type CrosswalkId =
  | "CROSSWALK_SOUTH"
  | "CROSSWALK_NORTH"
  | "CROSSWALK_SIDE"
  | "CROSSWALK_WEST"
  | "CROSSWALK_EAST";

export type SidewalkZone =
  | "WEST"
  | "EAST_SOUTH"
  | "EAST_NORTH"
  | "SIDE_SOUTH"
  | "SIDE_NORTH"
  | "QUADRANT"
  | "CROSSWALK";

export interface RoadNode {
  readonly id: string;
  readonly chunkId?: string;
  readonly position: Vector3;
  readonly tangent: Vector3;
  readonly laneId: RoadLaneId;
  readonly nextNodeIds: string[];
  readonly targetSpeed: number;
  readonly isSpawn: boolean;
  readonly isTerminal: boolean;
  readonly isIntersectionApproach: boolean;
  readonly isIntersectionInterior: boolean;
  readonly crosswalkGuardId: CrosswalkId | null;
  readonly insideCrosswalkId: CrosswalkId | null;
}

export interface CrosswalkZone {
  readonly id: CrosswalkId;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly centerX: number;
  readonly centerZ: number;
}

export interface SidewalkNode {
  readonly id: string;
  readonly chunkId?: string;
  readonly position: Vector3;
  readonly zone: SidewalkZone;
  readonly neighborIds: string[];
  readonly crosswalkId: CrosswalkId | null;
  readonly isSpawn: boolean;
}

export interface IRoadGraph {
  readonly nodes: readonly RoadNode[];
  readonly spawnNodes: readonly RoadNode[];
  getNode(id: string): RoadNode | undefined;
  pickNextNode(current: RoadNode, rng: () => number): RoadNode | null;
}

export interface ISidewalkGraph {
  readonly nodes: readonly SidewalkNode[];
  readonly spawnNodes: readonly SidewalkNode[];
  readonly obstacles: readonly StaticObstacleFootprint[];
  getNode(id: string): SidewalkNode | undefined;
  pickNeighbor(current: SidewalkNode, excludeId: string | null, rng: () => number): SidewalkNode | null;
  isInsideStaticObstacle?(x: number, z: number, margin?: number): boolean;
  getElevationAt?(x: number, z: number): number;
  clampToSafeSidewalk?(pos: Vector3): void;
}

export interface StaticObstacleFootprint {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * Geometric constants matching RoadSystem.ts (Right-Hand Traffic):
 * - Main avenue asphalt: X in [-4.5, +4.5], Z in [-36, +36]
 * - Side street asphalt: X in [+4.5, +24.5], Z in [+4.0, +12.0]
 * - 30-degree test ramp starts at X = 19.49 on side street -> traffic ends safely at X = 17.5
 * - Dynamic physics props spawn at Z in [26.0, 32.0] -> northbound traffic ends at Z = 24.5
 */
export const DISTRICT_ROAD_METRICS = {
  mainHalfWidth: 4.5,
  avenueMinZ: -36.0,
  avenueMaxZ: 36.0,
  northboundLaneX: 2.15,
  southboundLaneX: -2.15,
  sideStreetCenterZ: 8.0,
  sideEastboundZ: 6.0,
  sideWestboundZ: 10.0,
  sideStreetWestX: 4.5,
  sideStreetTrafficEndX: 17.5,
  northTrafficEndZ: 24.5,
  southTrafficStartZ: 24.0,
  southTrafficEndZ: -33.0,
  northTrafficStartZ: -33.0,
  stopSouthZ: 0.8,
  stopNorthZ: 15.2,
  stopSideWestX: 8.0,
  sidewalkElevation: 0.18,
  westSidewalkCenterX: -5.8,
  eastSidewalkCenterX: 5.8,
  sideSouthSidewalkZ: 2.75,
  sideNorthSidewalkZ: 13.7,
} as const;

export const CROSSWALK_ZONES: readonly CrosswalkZone[] = [
  {
    id: "CROSSWALK_SOUTH",
    minX: -4.4,
    maxX: 4.4,
    minZ: 1.15,
    maxZ: 3.85,
    centerX: 0,
    centerZ: 2.5,
  },
  {
    id: "CROSSWALK_NORTH",
    minX: -4.4,
    maxX: 4.4,
    minZ: 12.15,
    maxZ: 14.85,
    centerX: 0,
    centerZ: 13.5,
  },
  {
    id: "CROSSWALK_SIDE",
    minX: 4.65,
    maxX: 7.35,
    minZ: 4.1,
    maxZ: 11.9,
    centerX: 6.0,
    centerZ: 8.0,
  },
] as const;

/**
 * Deterministic 32-bit PRNG (Mulberry32) so automated traffic & pedestrian suites stay reproducible.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
