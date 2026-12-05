import { BuildingStyle } from "../environment/types";

export interface ChunkCoordinate {
  readonly x: number;
  readonly z: number;
}

export type ChunkState =
  | "UNLOADED"
  | "QUEUED"
  | "LOADING"
  | "READY"
  | "ACTIVE"
  | "CACHED"
  | "UNLOADING"
  | "FAILED";

export type ChunkLODLevel = 0 | 1 | 2;

export type DistrictTheme = "downtown" | "coastal" | "market" | "residential" | "tech";

export interface ChunkBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly originX: number;
  readonly originZ: number;
}

export interface RoadArmsMask {
  readonly north: boolean;
  readonly south: boolean;
  readonly east: boolean;
  readonly west: boolean;
}

export interface ChunkBuildingPlacement {
  readonly id: string;
  readonly name: string;
  readonly style: BuildingStyle;
  readonly localX: number;
  readonly localZ: number;
  readonly rotationY: number;
  readonly width: number;
  readonly depth: number;
  readonly stories: number;
  readonly floorHeight: number;
  readonly facadeMaterialKey: string;
  readonly trimMaterialKey: string;
  readonly hasShopfront: boolean;
  readonly hasAwning: boolean;
  readonly hasBalconies: boolean;
  readonly rooftopStyle: "water-tower" | "hvac-cluster" | "parapet-only" | "penthouse-hvac";
}

export interface LocalPropPlacement {
  readonly localX: number;
  readonly localY: number;
  readonly localZ: number;
  readonly rotationY: number;
  readonly scale: number;
}

export interface ChunkPropsPlacement {
  readonly lamps: readonly LocalPropPlacement[];
  readonly trees: readonly LocalPropPlacement[];
  readonly benches: readonly LocalPropPlacement[];
  readonly bins: readonly LocalPropPlacement[];
  readonly signs: readonly LocalPropPlacement[];
  readonly planters: readonly LocalPropPlacement[];
}

export interface ChunkGlbPlacement {
  readonly assetId: string;
  readonly localX: number;
  readonly localY: number;
  readonly localZ: number;
  readonly rotationY: number;
  readonly scale: number;
  readonly colliderSizeX: number;
  readonly colliderSizeY: number;
  readonly colliderSizeZ: number;
}

export interface ChunkDescriptor {
  readonly id: string;
  readonly coord: ChunkCoordinate;
  readonly seed: number;
  readonly district: DistrictTheme;
  readonly districtLabel: string;
  readonly bounds: ChunkBounds;
  readonly roadArms: RoadArmsMask;
  readonly hasNorthSouthRoad: boolean;
  readonly hasEastWestRoad: boolean;
  readonly buildings: readonly ChunkBuildingPlacement[];
  readonly props: ChunkPropsPlacement;
  readonly glbAssets: readonly ChunkGlbPlacement[];
}

export interface WorldStreamingMetrics {
  currentChunkId: string;
  currentChunkX: number;
  currentChunkZ: number;
  currentDistrict: string;
  totalDefinedChunks: number;
  loadedCount: number;
  activeCount: number;
  cachedCount: number;
  queuedCount: number;
  loadingCount: number;
  failedCount: number;
  totalLoads: number;
  totalUnloads: number;
  uniqueVisitedCount: number;
  lod0Count: number;
  lod1Count: number;
  lod2Count: number;
  lastGenerationMs: number;
  lastAssetLoadMs: number;
  lastActivationMs: number;
  lastDisposalMs: number;
  lastStreamStepMs: number;
  lastFlushUrgentMs: number;
  lastNavMs: number;
  urgentFlushCount: number;
  drivingUrgentFlushes: number;
  residentStaticBodies: number;
  estimatedGeometryKb: number;
  activeTrianglesApprox: number;
}
