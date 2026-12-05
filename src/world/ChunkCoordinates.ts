import { DEFAULT_WORLD_CONFIG, WorldConfig } from "./WorldConfig";
import { ChunkBounds, ChunkCoordinate } from "./WorldTypes";

/**
 * Formats a canonical stable chunk ID from grid coordinates.
 */
export function chunkIdFromCoord(cx: number, cz: number): string {
  return `chunk_${cx}_${cz}`;
}

/**
 * Converts world XZ meters to chunk grid coordinates using floor division so negative coordinates
 * map deterministically without off-by-one distortion around 0.
 * Chunk (0, 0) is centered on (0, 0) spanning [-chunkHalfSize, +chunkHalfSize).
 */
export function worldToChunkCoord(
  worldX: number,
  worldZ: number,
  chunkSize = DEFAULT_WORLD_CONFIG.chunkSize,
  out?: { x: number; z: number }
): ChunkCoordinate {
  const half = chunkSize * 0.5;
  const cx = Math.floor((worldX + half) / chunkSize);
  const cz = Math.floor((worldZ + half) / chunkSize);
  if (out) {
    out.x = cx;
    out.z = cz;
    return out;
  }
  return { x: cx, z: cz };
}

/**
 * Converts chunk grid coordinates back to world-space center origin (originX, originZ).
 */
export function chunkCoordToOrigin(
  cx: number,
  cz: number,
  chunkSize = DEFAULT_WORLD_CONFIG.chunkSize
): { x: number; z: number } {
  return {
    x: cx * chunkSize,
    z: cz * chunkSize,
  };
}

/**
 * Computes exact axis-aligned world bounds for chunk (cx, cz).
 */
export function getChunkBounds(
  cx: number,
  cz: number,
  chunkSize = DEFAULT_WORLD_CONFIG.chunkSize
): ChunkBounds {
  const half = chunkSize * 0.5;
  const originX = cx * chunkSize;
  const originZ = cz * chunkSize;
  return {
    minX: originX - half,
    maxX: originX + half,
    minZ: originZ - half,
    maxZ: originZ + half,
    originX,
    originZ,
  };
}

export function isWithinChunkBounds(worldX: number, worldZ: number, bounds: ChunkBounds): boolean {
  return (
    worldX >= bounds.minX &&
    worldX < bounds.maxX &&
    worldZ >= bounds.minZ &&
    worldZ < bounds.maxZ
  );
}

export function isNearChunkBoundary(
  worldX: number,
  worldZ: number,
  bounds: ChunkBounds,
  marginMeters: number
): boolean {
  return (
    worldX - bounds.minX <= marginMeters ||
    bounds.maxX - worldX <= marginMeters ||
    worldZ - bounds.minZ <= marginMeters ||
    bounds.maxZ - worldZ <= marginMeters
  );
}

export function chebyshevChunkDistance(ax: number, az: number, bx: number, bz: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(az - bz));
}

export function chunkCenterDistanceSq(
  cx: number,
  cz: number,
  worldX: number,
  worldZ: number,
  chunkSize = DEFAULT_WORLD_CONFIG.chunkSize
): number {
  const dx = cx * chunkSize - worldX;
  const dz = cz * chunkSize - worldZ;
  return dx * dx + dz * dz;
}

export function isChunkInWorldGrid(
  cx: number,
  cz: number,
  config: WorldConfig = DEFAULT_WORLD_CONFIG
): boolean {
  return (
    cx >= config.minChunkX &&
    cx <= config.maxChunkX &&
    cz >= config.minChunkZ &&
    cz <= config.maxChunkZ
  );
}

export function getChunkNeighbors(
  cx: number,
  cz: number,
  includeDiagonals = true,
  config?: WorldConfig
): ChunkCoordinate[] {
  const neighbors: ChunkCoordinate[] = [];
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dz === 0) continue;
      if (!includeDiagonals && Math.abs(dx) + Math.abs(dz) > 1) continue;
      const nx = cx + dx;
      const nz = cz + dz;
      if (config && !isChunkInWorldGrid(nx, nz, config)) continue;
      neighbors.push({ x: nx, z: nz });
    }
  }
  return neighbors;
}

/**
 * Deterministic 32-bit coordinate + world seed hash.
 */
export function hashChunkSeed(worldSeed: number, cx: number, cz: number): number {
  let h = (worldSeed ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (cx * 374761393), 668265263) >>> 0;
  h = Math.imul(h ^ (cz * 2147483647), 2246822519) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}
