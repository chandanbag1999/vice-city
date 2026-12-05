import { DEFAULT_WORLD_CONFIG, WorldConfig } from "./WorldConfig";
import { chunkIdFromCoord, getChunkBounds, hashChunkSeed, isChunkInWorldGrid } from "./ChunkCoordinates";
import { ChunkCoordinate, DistrictTheme, RoadArmsMask } from "./WorldTypes";

export interface DistrictPaletteMeta {
  readonly theme: DistrictTheme;
  readonly label: string;
  readonly facadeKeys: readonly string[];
  readonly trimKeys: readonly string[];
  readonly storiesMin: number;
  readonly storiesMax: number;
}

const DISTRICT_METADATA: Record<DistrictTheme, DistrictPaletteMeta> = {
  coastal: {
    theme: "coastal",
    label: "Coastal Promenade",
    facadeKeys: ["plasterWarm", "coastalMint", "facadeSandstone"],
    trimKeys: ["trimStone", "coastalMint"],
    storiesMin: 2,
    storiesMax: 4,
  },
  downtown: {
    theme: "downtown",
    label: "Downtown Avenue",
    facadeKeys: ["modernConcrete", "brickTerracotta", "facadeSandstone"],
    trimKeys: ["trimStone", "trimDark"],
    storiesMin: 3,
    storiesMax: 5,
  },
  market: {
    theme: "market",
    label: "Midtown Market",
    facadeKeys: ["brickTerracotta", "plasterWarm", "facadeSandstone"],
    trimKeys: ["trimDark", "trimStone"],
    storiesMin: 2,
    storiesMax: 3,
  },
  residential: {
    theme: "residential",
    label: "Palm Residences",
    facadeKeys: ["coastalMint", "plasterWarm", "modernConcrete"],
    trimKeys: ["coastalMint", "trimStone"],
    storiesMin: 2,
    storiesMax: 4,
  },
  tech: {
    theme: "tech",
    label: "Eastgate Quarter",
    facadeKeys: ["modernConcrete", "coastalMint", "facadeSandstone"],
    trimKeys: ["trimDark", "trimStone"],
    storiesMin: 3,
    storiesMax: 5,
  },
};

export function getDistrictTheme(cx: number, cz: number): DistrictPaletteMeta {
  if (cx === 0 && cz === 0) return DISTRICT_METADATA.coastal;
  if (cx === -2 || cz === -1) return DISTRICT_METADATA.coastal;
  if (cx === 1 && (cz === 0 || cz === 1)) return DISTRICT_METADATA.downtown;
  if (cx >= 2) return DISTRICT_METADATA.tech;
  if (cz >= 1 && cx <= 0) return DISTRICT_METADATA.residential;
  return DISTRICT_METADATA.market;
}

/**
 * Determines which road arms (N/S/E/W) connect out of chunk (cx, cz) across the finite city grid.
 * Perimeter chunks omit outbound arms pointing past world bounds so every street forms a closed loop.
 */
export function computeRoadArms(
  cx: number,
  cz: number,
  config: WorldConfig = DEFAULT_WORLD_CONFIG
): RoadArmsMask {
  return {
    north: isChunkInWorldGrid(cx, cz + 1, config),
    south: isChunkInWorldGrid(cx, cz - 1, config),
    east: isChunkInWorldGrid(cx + 1, cz, config),
    west: isChunkInWorldGrid(cx - 1, cz, config),
  };
}

/**
 * Enumerates every chunk coordinate in the finite connected city grid in deterministic row-major order.
 */
export function enumerateWorldChunks(
  config: WorldConfig = DEFAULT_WORLD_CONFIG
): ChunkCoordinate[] {
  const coords: ChunkCoordinate[] = [];
  for (let cz = config.minChunkZ; cz <= config.maxChunkZ; cz++) {
    for (let cx = config.minChunkX; cx <= config.maxChunkX; cx++) {
      coords.push({ x: cx, z: cz });
    }
  }
  return coords;
}

export function getWorldWorldBounds(config: WorldConfig = DEFAULT_WORLD_CONFIG): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  widthMeters: number;
  depthMeters: number;
  blockCount: number;
} {
  const bMin = getChunkBounds(config.minChunkX, config.minChunkZ, config.chunkSize);
  const bMax = getChunkBounds(config.maxChunkX, config.maxChunkZ, config.chunkSize);
  const cols = config.maxChunkX - config.minChunkX + 1;
  const rows = config.maxChunkZ - config.minChunkZ + 1;
  return {
    minX: bMin.minX,
    maxX: bMax.maxX,
    minZ: bMin.minZ,
    maxZ: bMax.maxZ,
    widthMeters: bMax.maxX - bMin.minX,
    depthMeters: bMax.maxZ - bMin.minZ,
    blockCount: cols * rows,
  };
}

export function getWorldLayoutSummary(config: WorldConfig = DEFAULT_WORLD_CONFIG): {
  totalChunks: number;
  chunkIds: string[];
  seedsSample: number[];
} {
  const coords = enumerateWorldChunks(config);
  return {
    totalChunks: coords.length,
    chunkIds: coords.map((c) => chunkIdFromCoord(c.x, c.z)),
    seedsSample: coords.slice(0, 6).map((c) => hashChunkSeed(config.seed, c.x, c.z)),
  };
}
