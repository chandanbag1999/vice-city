export interface WorldConfig {
  readonly seed: number;
  readonly chunkSize: number;
  readonly chunkHalfSize: number;
  readonly minChunkX: number;
  readonly maxChunkX: number;
  readonly minChunkZ: number;
  readonly maxChunkZ: number;
  readonly activeRadiusChunks: number;
  readonly cacheRadiusChunks: number;
  readonly maxCachedChunks: number;
  readonly hysteresisMeters: number;
  readonly schedulerFrameBudgetMs: number;
  readonly maxConcurrentLoads: number;
  readonly maxRetries: number;
  readonly roadWidth: number;
  readonly sidewalkWidth: number;
  readonly sidewalkElevation: number;
  readonly lod0OutMeters: number;
  readonly lod0InMeters: number;
  readonly lod1OutMeters: number;
  readonly lod1InMeters: number;
  readonly fogStartMeters: number;
  readonly fogEndMeters: number;
  readonly boundaryWallHeight: number;
}

/**
 * Spatial world streaming parameters calibrated for the 24-block (384m x 256m)
 * finite connected coastal city on the reference Intel Core i3-1005G1 / 8 GB RAM hardware.
 */
export const DEFAULT_WORLD_CONFIG: WorldConfig = {
  seed: 20260801,
  chunkSize: 64,
  chunkHalfSize: 32,
  minChunkX: -2,
  maxChunkX: 3, // 6 columns: X in [-160, +224] => 384m
  minChunkZ: -1,
  maxChunkZ: 2, // 4 rows: Z in [-96, +160] => 256m (24 connected city blocks)
  activeRadiusChunks: 1, // 3x3 active collision + nav chunks around controlled entity
  cacheRadiusChunks: 2, // Outer visible/cached LOD ring
  maxCachedChunks: 6, // Keeps active (<=9) + cached (<=6) bounded at <=15 resident chunks
  hysteresisMeters: 5.0,
  schedulerFrameBudgetMs: 2.0,
  maxConcurrentLoads: 2,
  maxRetries: 2,
  roadWidth: 9.0,
  sidewalkWidth: 3.5,
  sidewalkElevation: 0.18,
  lod0OutMeters: 74.0,
  lod0InMeters: 66.0,
  lod1OutMeters: 152.0,
  lod1InMeters: 138.0,
  fogStartMeters: 135.0,
  fogEndMeters: 245.0,
  boundaryWallHeight: 2.4,
};
