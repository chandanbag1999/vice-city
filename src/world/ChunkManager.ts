import { Scene } from "@babylonjs/core/scene";
import { WebGPUCacheBindGroups } from "@babylonjs/core/Engines/WebGPU/webgpuCacheBindGroups";
import { LODManager } from "../rendering/LODManager";
import { DistanceFog } from "../rendering/DistanceFog";
import {
  chebyshevChunkDistance,
  chunkCenterDistanceSq,
  chunkIdFromCoord,
  worldToChunkCoord,
} from "./ChunkCoordinates";
import { buildChunkDescriptor } from "./ChunkDescriptor";
import { ChunkFactory } from "./ChunkFactory";
import { ChunkResourceRegistry } from "./ChunkResourceRegistry";
import { ChunkScheduler } from "./ChunkScheduler";
import { WorldBoundary } from "./WorldBoundary";
import { DEFAULT_WORLD_CONFIG, WorldConfig } from "./WorldConfig";
import { enumerateWorldChunks, getWorldWorldBounds } from "./WorldLayout";
import { ChunkLODLevel, WorldStreamingMetrics } from "./WorldTypes";
import { WorldChunk } from "./WorldChunk";

export interface ChunkNavigationHooks {
  onChunkActivate(chunk: WorldChunk): void;
  onChunkDeactivate(chunk: WorldChunk): void;
  onChunkResidentReady?(chunk: WorldChunk): void;
  onChunkWillUnload?(chunk: WorldChunk): void;
}

/**
 * Top-level spatial chunk streaming manager tracking the controlled entity (player or vehicle),
 * managing active/cached/unloaded rings with hysteresis, bounded LRU eviction, LOD selection,
 * and safe physics readiness guarantees across the connected multi-block city.
 */
export class ChunkManager {
  readonly chunksById = new Map<string, WorldChunk>();
  readonly factory: ChunkFactory;
  readonly scheduler: ChunkScheduler;
  readonly lodManager: LODManager;
  readonly boundary: WorldBoundary;
  readonly fog: DistanceFog;

  private readonly _visitedIds = new Set<string>();
  private readonly _cacheRingCandidates: WorldChunk[] = [];
  private readonly _scratchCoord = { x: 0, z: 0 };
  private _lastFocusX = 0;
  private _lastFocusZ = 0;
  private _unloadPruneCounter = 0;
  private _disposed = false;
  private _navHooks: ChunkNavigationHooks | null = null;
  private _drivingUrgentFlushes = 0;
  private _lastNavMs = 0;

  readonly metrics: WorldStreamingMetrics = {
    currentChunkId: "chunk_0_0",
    currentChunkX: 0,
    currentChunkZ: 0,
    currentDistrict: "Coastal Promenade",
    totalDefinedChunks: 0,
    loadedCount: 0,
    activeCount: 0,
    cachedCount: 0,
    queuedCount: 0,
    loadingCount: 0,
    failedCount: 0,
    totalLoads: 0,
    totalUnloads: 0,
    uniqueVisitedCount: 0,
    lod0Count: 0,
    lod1Count: 0,
    lod2Count: 0,
    lastGenerationMs: 0,
    lastAssetLoadMs: 0,
    lastActivationMs: 0,
    lastDisposalMs: 0,
    lastStreamStepMs: 0,
    lastFlushUrgentMs: 0,
    lastNavMs: 0,
    urgentFlushCount: 0,
    drivingUrgentFlushes: 0,
    residentStaticBodies: 0,
    estimatedGeometryKb: 0,
    activeTrianglesApprox: 0,
  };

  constructor(
    private readonly _scene: Scene,
    private readonly resources: ChunkResourceRegistry,
    readonly config: WorldConfig = DEFAULT_WORLD_CONFIG,
    initialFocusX = 0,
    initialFocusZ = -10.0
  ) {
    const genStart = performance.now();
    const coords = enumerateWorldChunks(config);
    for (const coord of coords) {
      const desc = buildChunkDescriptor(coord.x, coord.z, config);
      this.chunksById.set(desc.id, new WorldChunk(desc));
    }
    this.metrics.totalDefinedChunks = this.chunksById.size;
    this.metrics.lastGenerationMs = performance.now() - genStart;

    this.factory = new ChunkFactory(this._scene, resources, config);
    this.lodManager = new LODManager(config);
    this.boundary = new WorldBoundary(config);
    this.fog = new DistanceFog(this._scene, config.fogStartMeters, config.fogEndMeters);

    this.scheduler = new ChunkScheduler(
      this.factory,
      config,
      (chunk) => this.handleChunkReady(chunk),
      (chunk) => this.handleChunkUnloading(chunk)
    );

    // Synchronously hydrate the starting 3x3 active neighborhood + immediate LOD state
    this.ensureImmediateNeighborhood(initialFocusX, initialFocusZ, true);
  }

  public setNavigationHooks(hooks: ChunkNavigationHooks | null): void {
    this._navHooks = hooks;
    if (hooks) {
      for (const chunk of this.chunksById.values()) {
        if (chunk.state === "ACTIVE" && !chunk.navRegistered) {
          hooks.onChunkActivate(chunk);
          chunk.navRegistered = true;
        }
      }
    }
  }

  public setLodDistanceScale(scale: number): void {
    this.lodManager.setLodDistanceScale(scale);
  }

  /**
   * Immediately loads the local chunk and 3x3 active neighborhood around a spawn or teleport target.
   */
  public ensureImmediateNeighborhood(focusX: number, focusZ: number, warmCacheRing = false): void {
    if (this._disposed) return;
    const center = worldToChunkCoord(focusX, focusZ, this.config.chunkSize, this._scratchCoord);
    for (const chunk of this.chunksById.values()) {
      const dist = chebyshevChunkDistance(
        chunk.descriptor.coord.x,
        chunk.descriptor.coord.z,
        center.x,
        center.z
      );
      if (dist <= this.config.activeRadiusChunks) {
        this.scheduler.flushUrgent(chunk);
        this.activateChunk(chunk, 0);
      } else if (warmCacheRing && dist <= this.config.cacheRadiusChunks && this._cacheRingCandidates.length < this.config.maxCachedChunks) {
        this._cacheRingCandidates.push(chunk);
        this.scheduler.enqueueLoad(chunk, 1);
      }
    }
    this._cacheRingCandidates.length = 0;
    this._lastFocusX = focusX;
    this._lastFocusZ = focusZ;
    // Immediately ensure LOD selection matches the hydrated neighborhood
    this.lodManager.update(this.chunksById.values(), focusX, focusZ);
    this.refreshMetrics(center.x, center.z, focusX, focusZ, 0);
  }

  public update(focusX: number, focusZ: number, dt: number): void {
    if (this._disposed) return;
    const stepStart = performance.now();

    const jumpDist = Math.hypot(focusX - this._lastFocusX, focusZ - this._lastFocusZ);
    if (jumpDist > this.config.chunkSize * 0.75) {
      // Handle explicit teleports or spawn resets seamlessly before computing hysteresis rings
      this.ensureImmediateNeighborhood(focusX, focusZ, false);
    }

    const invDt = dt > 0.001 ? 1 / dt : 0;
    const vx = (focusX - this._lastFocusX) * invDt;
    const vz = (focusZ - this._lastFocusZ) * invDt;
    const speed = Math.hypot(vx, vz);
    const headingX = speed > 0.5 ? vx / speed : 0;
    const headingZ = speed > 0.5 ? vz / speed : 0;
    this._lastFocusX = focusX;
    this._lastFocusZ = focusZ;

    const center = worldToChunkCoord(focusX, focusZ, this.config.chunkSize, this._scratchCoord);
    const activeCutoffDist = (this.config.activeRadiusChunks + 0.5) * this.config.chunkSize + this.config.hysteresisMeters;
    const unloadCutoffCheb = this.config.cacheRadiusChunks;

    this._cacheRingCandidates.length = 0;
    let activeBorderHysteresisCount = 0;

    for (const chunk of this.chunksById.values()) {
      const cc = chunk.descriptor.coord;
      const cheb = chebyshevChunkDistance(cc.x, cc.z, center.x, center.z);
      const euclid = Math.hypot(
        chunk.descriptor.bounds.originX - focusX,
        chunk.descriptor.bounds.originZ - focusZ
      );

      // Cancel pending loads that fell outside cache radius
      if ((chunk.state === "QUEUED" || chunk.state === "LOADING") && cheb > unloadCutoffCheb) {
        this.scheduler.cancelLoad(chunk);
        continue;
      }

      if (cheb <= this.config.activeRadiusChunks) {
        if (chunk.state === "UNLOADED") {
          this.scheduler.enqueueLoad(chunk, 0);
        } else if (chunk.state === "READY" || chunk.state === "CACHED") {
          this.activateChunk(chunk, chunk.activeLod);
        } else if (chunk.state === "UNLOADING") {
          this.scheduler.enqueueLoad(chunk, 0);
        } else if (chunk.state === "QUEUED" || chunk.state === "LOADING") {
          chunk.priorityTier = 0;
        }
      } else if (cheb <= this.config.cacheRadiusChunks) {
        if (chunk.state === "ACTIVE") {
          // Apply hysteresis before demoting an active border chunk back to CACHED
          if (euclid > activeCutoffDist) {
            this.demoteChunkToCache(chunk);
          } else {
            activeBorderHysteresisCount++;
          }
        } else if (chunk.state === "READY") {
          this.demoteChunkToCache(chunk);
        }

        if (chunk.state !== "ACTIVE" && chunk.state !== "FAILED") {
          this._cacheRingCandidates.push(chunk);
        }
      } else {
        // Beyond outer streaming ring: unload resident chunks cleanly (respecting edge hysteresis)
        const unloadEuclidMin = (this.config.cacheRadiusChunks + 0.45) * this.config.chunkSize + this.config.hysteresisMeters;
        if (chunk.isResident && euclid > unloadEuclidMin) {
          this.scheduler.enqueueUnload(chunk);
        } else if (chunk.state === "FAILED") {
          this.scheduler.enqueueUnload(chunk);
        }
      }
    }

    // Bounded predictive cache-ring selection: keep only top K closest/retained slots so evicted
    // outer-ring chunks are NEVER immediately re-queued on the following frame.
    const cacheTargetCount = Math.max(0, this.config.maxCachedChunks - activeBorderHysteresisCount);
    const lookX = focusX + headingX * 12.0;
    const lookZ = focusZ + headingZ * 12.0;
    const retainBonusSq = 16000.0; // Strongly retain resident/loading chunks to prevent heading-flip thrashing

    this._cacheRingCandidates.sort((a, b) => {
      const ca = a.descriptor.coord;
      const cb = b.descriptor.coord;
      const da =
        chunkCenterDistanceSq(ca.x, ca.z, lookX, lookZ, this.config.chunkSize) -
        (a.isResident || a.state === "LOADING" ? retainBonusSq : 0);
      const db =
        chunkCenterDistanceSq(cb.x, cb.z, lookX, lookZ, this.config.chunkSize) -
        (b.isResident || b.state === "LOADING" ? retainBonusSq : 0);
      return da - db;
    });

    for (let i = 0; i < this._cacheRingCandidates.length; i++) {
      const c = this._cacheRingCandidates[i]!;
      if (i < cacheTargetCount) {
        if (c.state === "UNLOADED" || c.state === "UNLOADING") {
          this.scheduler.enqueueLoad(c, 1);
        }
      } else {
        if (c.state === "CACHED") {
          this.scheduler.enqueueUnload(c);
        } else if (c.state === "QUEUED" || c.state === "LOADING") {
          this.scheduler.cancelLoad(c);
        }
      }
    }

    // Emergency safety fallback only if vehicle nears an unready neighbor border (< 3.8m before crossing)
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nb = this.chunksById.get(chunkIdFromCoord(center.x + dx, center.z + dz));
        if (!nb) continue;
        if (!nb.hasPhysicsReady) {
          const edgeDist = Math.hypot(nb.descriptor.bounds.originX - focusX, nb.descriptor.bounds.originZ - focusZ);
          if (edgeDist < this.config.chunkSize * 0.56) {
            this.scheduler.flushUrgent(nb);
            this.activateChunk(nb, 0);
            this._drivingUrgentFlushes++;
          }
        }
      }
    }

    const schedStats = this.scheduler.step(focusX, focusZ, headingX, headingZ, false);
    this.lodManager.update(this.chunksById.values(), focusX, focusZ);
    this.refreshMetrics(center.x, center.z, focusX, focusZ, performance.now() - stepStart, schedStats.lastStepMs);
  }

  private handleChunkReady(chunk: WorldChunk): void {
    this._navHooks?.onChunkResidentReady?.(chunk);
    const center = this._scratchCoord;
    const cheb = chebyshevChunkDistance(chunk.descriptor.coord.x, chunk.descriptor.coord.z, center.x, center.z);
    if (cheb <= this.config.activeRadiusChunks) {
      this.activateChunk(chunk, 0);
    } else {
      this.demoteChunkToCache(chunk);
    }
  }

  private activateChunk(chunk: WorldChunk, initialLod: ChunkLODLevel): void {
    if (!chunk.hasPhysicsReady || !chunk.hasRenderReady) return;
    chunk.state = "ACTIVE";
    chunk.lastTouchedMs = performance.now();
    chunk.applyLod(initialLod);
    if (this._navHooks && !chunk.navRegistered) {
      const t0 = performance.now();
      this._navHooks.onChunkActivate(chunk);
      this._lastNavMs = performance.now() - t0;
      chunk.navRegistered = true;
    }
  }

  private demoteChunkToCache(chunk: WorldChunk): void {
    if (!chunk.isResident) return;
    chunk.state = "CACHED";
    chunk.lastTouchedMs = performance.now();
    chunk.applyLod(2);
    if (this._navHooks && chunk.navRegistered) {
      const t0 = performance.now();
      this._navHooks.onChunkDeactivate(chunk);
      this._lastNavMs = performance.now() - t0;
      chunk.navRegistered = false;
    }
  }

  private handleChunkUnloading(chunk: WorldChunk): void {
    this._navHooks?.onChunkWillUnload?.(chunk);
    if (this._navHooks && chunk.navRegistered) {
      const t0 = performance.now();
      this._navHooks.onChunkDeactivate(chunk);
      this._lastNavMs = performance.now() - t0;
      chunk.navRegistered = false;
    }
    this._unloadPruneCounter++;
    if (this._unloadPruneCounter >= 4) {
      this._unloadPruneCounter = 0;
      if (this._scene.getEngine().name === "WebGPU") {
        // Babylon WebGPU static bind-group cache retains disposed chunk UBO IDs unless reset periodically
        WebGPUCacheBindGroups.ResetCache();
      }
    }
  }

  private refreshMetrics(
    cx: number,
    cz: number,
    _fx: number,
    _fz: number,
    totalMs: number,
    streamWorkMs = 0
  ): void {
    const curId = chunkIdFromCoord(cx, cz);
    const curChunk = this.chunksById.get(curId);
    if (curChunk) {
      this._visitedIds.add(curId);
      this.metrics.currentDistrict = curChunk.descriptor.districtLabel;
    }

    let activeCount = 0;
    let cachedCount = 0;
    let queuedCount = 0;
    let loadingCount = 0;
    let failedCount = 0;
    let staticBodies = 0;

    for (const ch of this.chunksById.values()) {
      if (ch.state === "ACTIVE") activeCount++;
      else if (ch.state === "CACHED") cachedCount++;
      else if (ch.state === "QUEUED") queuedCount++;
      else if (ch.state === "LOADING") loadingCount++;
      else if (ch.state === "FAILED") failedCount++;

      if (ch.colliders) {
        staticBodies += ch.colliders.bodies.length;
      }
    }

    const assetStats = this.resources.assetLoader.getStats();
    const lodStats = this.lodManager.stats;
    const schedStats = this.scheduler.stats;

    this.metrics.currentChunkId = curId;
    this.metrics.currentChunkX = cx;
    this.metrics.currentChunkZ = cz;
    this.metrics.activeCount = activeCount;
    this.metrics.cachedCount = cachedCount;
    this.metrics.loadedCount = activeCount + cachedCount;
    this.metrics.queuedCount = queuedCount;
    this.metrics.loadingCount = loadingCount;
    this.metrics.failedCount = failedCount;
    this.metrics.totalLoads = schedStats.loadsCompleted;
    this.metrics.totalUnloads = schedStats.unloadsCompleted;
    this.metrics.uniqueVisitedCount = this._visitedIds.size;
    this.metrics.lod0Count = lodStats.lod0Count;
    this.metrics.lod1Count = lodStats.lod1Count;
    this.metrics.lod2Count = lodStats.lod2Count;
    this.metrics.lastAssetLoadMs = assetStats.lastLoadMs;
    this.metrics.lastActivationMs = schedStats.lastActivationMs;
    this.metrics.lastDisposalMs = schedStats.lastDisposalMs;
    this.metrics.lastStreamStepMs = streamWorkMs > 0 ? streamWorkMs : totalMs;
    this.metrics.lastFlushUrgentMs = schedStats.lastFlushMs;
    this.metrics.lastNavMs = this._lastNavMs;
    this.metrics.urgentFlushCount = schedStats.urgentFlushes;
    this.metrics.drivingUrgentFlushes = this._drivingUrgentFlushes;
    this.metrics.residentStaticBodies = staticBodies;
    this.metrics.estimatedGeometryKb = lodStats.estimatedGeometryKb;
    this.metrics.activeTrianglesApprox = lodStats.activeTrianglesApprox;
  }

  public getWorldBoundsSummary(): ReturnType<typeof getWorldWorldBounds> {
    return getWorldWorldBounds(this.config);
  }

  public dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this.scheduler.dispose();
    for (const chunk of this.chunksById.values()) {
      this.handleChunkUnloading(chunk);
      chunk.disposeResources();
      chunk.state = "UNLOADED";
    }
    this.chunksById.clear();
    this.fog.dispose();
    if (this._scene.getEngine().name === "WebGPU") {
      WebGPUCacheBindGroups.ResetCache();
    }
  }
}
