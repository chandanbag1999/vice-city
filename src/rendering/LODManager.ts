import { DEFAULT_WORLD_CONFIG, WorldConfig } from "../world/WorldConfig";
import { WorldChunk } from "../world/WorldChunk";
import { ChunkLODLevel } from "../world/WorldTypes";

export interface LODSummaryStats {
  lod0Count: number;
  lod1Count: number;
  lod2Count: number;
  activeTrianglesApprox: number;
  estimatedGeometryKb: number;
}

/**
 * Selects geometric visual LOD (0 / 1 / 2) for each resident chunk using distance hysteresis.
 * Never mutates physics colliders or activates duplicate LOD hierarchies simultaneously.
 */
export class LODManager {
  readonly stats: LODSummaryStats = {
    lod0Count: 0,
    lod1Count: 0,
    lod2Count: 0,
    activeTrianglesApprox: 0,
    estimatedGeometryKb: 0,
  };

  private _lodDistanceScale = 1.0;

  constructor(private readonly config: WorldConfig = DEFAULT_WORLD_CONFIG) {}

  public setLodDistanceScale(scale: number): void {
    this._lodDistanceScale = Math.max(0.5, Math.min(1.5, scale));
  }

  public update(chunks: Iterable<WorldChunk>, focusX: number, focusZ: number): Readonly<LODSummaryStats> {
    let lod0Count = 0;
    let lod1Count = 0;
    let lod2Count = 0;
    let activeTrianglesApprox = 0;
    let estimatedGeometryKb = 0;
    const invScale = 1 / this._lodDistanceScale;

    for (const chunk of chunks) {
      if (!chunk.isResident) continue;

      const dx = chunk.descriptor.bounds.originX - focusX;
      const dz = chunk.descriptor.bounds.originZ - focusZ;
      const dist = Math.hypot(dx, dz) * invScale;

      const nextLod = this.selectLodWithHysteresis(chunk.activeLod, dist, chunk.state === "CACHED");
      if (!chunk.lodApplied || nextLod !== chunk.activeLod) {
        chunk.applyLod(nextLod);
      }

      if (nextLod === 0) lod0Count++;
      else if (nextLod === 1) lod1Count++;
      else lod2Count++;

      activeTrianglesApprox += chunk.getActiveTriangles();
      estimatedGeometryKb += chunk.estimatedGeometryKb;
    }

    this.stats.lod0Count = lod0Count;
    this.stats.lod1Count = lod1Count;
    this.stats.lod2Count = lod2Count;
    this.stats.activeTrianglesApprox = activeTrianglesApprox;
    this.stats.estimatedGeometryKb = estimatedGeometryKb;
    return this.stats;
  }

  private selectLodWithHysteresis(
    current: ChunkLODLevel,
    distanceMeters: number,
    isCached: boolean
  ): ChunkLODLevel {
    if (isCached && distanceMeters > this.config.lod1InMeters) {
      return 2;
    }

    if (current === 0) {
      if (distanceMeters > this.config.lod1OutMeters) return 2;
      if (distanceMeters > this.config.lod0OutMeters) return 1;
      return 0;
    }

    if (current === 1) {
      if (distanceMeters < this.config.lod0InMeters) return 0;
      if (distanceMeters > this.config.lod1OutMeters) return 2;
      return 1;
    }

    // Current === 2
    if (distanceMeters < this.config.lod0InMeters) return 0;
    if (distanceMeters < this.config.lod1InMeters) return 1;
    return 2;
  }
}
