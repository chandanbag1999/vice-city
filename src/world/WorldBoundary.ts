import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { chunkIdFromCoord, worldToChunkCoord } from "./ChunkCoordinates";
import { DEFAULT_WORLD_CONFIG, WorldConfig } from "./WorldConfig";
import { WorldChunk } from "./WorldChunk";

/**
 * Safety guard ensuring controlled entities never walk or drive onto an unfinished or
 * unloaded chunk lacking physics support, and clamping within finite city borders.
 */
export class WorldBoundary {
  private readonly _minX: number;
  private readonly _maxX: number;
  private readonly _minZ: number;
  private readonly _maxZ: number;
  private readonly _scratchCoord = { x: 0, z: 0 };

  constructor(private readonly config: WorldConfig = DEFAULT_WORLD_CONFIG) {
    const half = config.chunkHalfSize;
    this._minX = config.minChunkX * config.chunkSize - half + 1.4;
    this._maxX = config.maxChunkX * config.chunkSize + half - 1.4;
    this._minZ = config.minChunkZ * config.chunkSize - half + 1.4;
    this._maxZ = config.maxChunkZ * config.chunkSize + half - 1.4;
  }

  public clampToWorldBounds(pos: Vector3): boolean {
    let clamped = false;
    if (pos.x < this._minX) {
      pos.x = this._minX;
      clamped = true;
    } else if (pos.x > this._maxX) {
      pos.x = this._maxX;
      clamped = true;
    }
    if (pos.z < this._minZ) {
      pos.z = this._minZ;
      clamped = true;
    } else if (pos.z > this._maxZ) {
      pos.z = this._maxZ;
      clamped = true;
    }
    return clamped;
  }

  /**
   * Returns true if the world XZ coordinate resides inside an active/ready chunk whose static
   * Havok ground & obstacle colliders are guaranteed attached.
   */
  public hasPhysicsCoverage(
    chunksById: ReadonlyMap<string, WorldChunk>,
    worldX: number,
    worldZ: number
  ): boolean {
    const c = worldToChunkCoord(worldX, worldZ, this.config.chunkSize, this._scratchCoord);
    const chunk = chunksById.get(chunkIdFromCoord(c.x, c.z));
    return Boolean(chunk && chunk.hasPhysicsReady && (chunk.state === "ACTIVE" || chunk.state === "READY"));
  }
}
