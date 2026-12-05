import { chunkCenterDistanceSq } from "./ChunkCoordinates";
import { ChunkFactory } from "./ChunkFactory";
import { WorldConfig } from "./WorldConfig";
import { WorldChunk } from "./WorldChunk";

export interface SchedulerStepStats {
  workedSteps: number;
  lastStepMs: number;
  lastActivationMs: number;
  lastDisposalMs: number;
  lastFlushMs: number;
  queuedCount: number;
  loadingCount: number;
  loadsCompleted: number;
  unloadsCompleted: number;
  urgentFlushes: number;
}

/**
 * Bounded frame-budgeted streaming scheduler executing incremental chunk build stages
 * and clean disposal without stalling the main render/physics thread.
 */
export class ChunkScheduler {
  private readonly _loadQueue: WorldChunk[] = [];
  private readonly _activeLoads: WorldChunk[] = [];
  private readonly _unloadQueue: WorldChunk[] = [];
  private _disposed = false;

  readonly stats: SchedulerStepStats = {
    workedSteps: 0,
    lastStepMs: 0,
    lastActivationMs: 0,
    lastDisposalMs: 0,
    lastFlushMs: 0,
    queuedCount: 0,
    loadingCount: 0,
    loadsCompleted: 0,
    unloadsCompleted: 0,
    urgentFlushes: 0,
  };

  constructor(
    private readonly factory: ChunkFactory,
    private readonly config: WorldConfig,
    private readonly onChunkReady: (chunk: WorldChunk) => void,
    private readonly onChunkUnloading: (chunk: WorldChunk) => void
  ) {}

  public enqueueLoad(chunk: WorldChunk, priorityTier = 1): void {
    if (this._disposed) return;
    chunk.priorityTier = Math.min(chunk.priorityTier, priorityTier);
    if (chunk.state === "FAILED" && chunk.retries >= this.config.maxRetries) {
      return;
    }
    if (
      chunk.state === "QUEUED" ||
      chunk.state === "LOADING" ||
      chunk.isResident
    ) {
      if (priorityTier < chunk.priorityTier) chunk.priorityTier = priorityTier;
      return;
    }

    // Remove from unload queue if player returned before disposal ran
    const uIdx = this._unloadQueue.indexOf(chunk);
    if (uIdx !== -1) {
      this._unloadQueue.splice(uIdx, 1);
      if (chunk.hasPhysicsReady && chunk.hasRenderReady) {
        chunk.state = "READY";
        this.onChunkReady(chunk);
        return;
      }
    }

    chunk.priorityTier = priorityTier;
    chunk.state = "QUEUED";
    chunk.lastError = null;
    if (!this._loadQueue.includes(chunk)) {
      this._loadQueue.push(chunk);
    }
  }

  public cancelLoad(chunk: WorldChunk): void {
    const qIdx = this._loadQueue.indexOf(chunk);
    if (qIdx !== -1) {
      this._loadQueue.splice(qIdx, 1);
    }
    const lIdx = this._activeLoads.indexOf(chunk);
    if (lIdx !== -1) {
      this._activeLoads.splice(lIdx, 1);
    }
    if (chunk.state === "QUEUED" || chunk.state === "LOADING") {
      chunk.disposeResources();
      chunk.state = "UNLOADED";
    }
  }

  public enqueueUnload(chunk: WorldChunk): void {
    if (chunk.state === "UNLOADED" || chunk.state === "UNLOADING") return;
    if (chunk.state === "QUEUED" || chunk.state === "LOADING") {
      this.cancelLoad(chunk);
      return;
    }
    if (chunk.state === "FAILED") {
      chunk.disposeResources();
      chunk.state = "UNLOADED";
      return;
    }
    chunk.state = "UNLOADING";
    if (!this._unloadQueue.includes(chunk)) {
      this._unloadQueue.push(chunk);
    }
  }

  /**
   * Executes incremental load/build/unload slices within the configured per-frame budget.
   * Passing `ignoreBudget = true` allows deterministic immediate hydration (e.g. startup or teleport).
   */
  public step(
    focusX: number,
    focusZ: number,
    headingX: number,
    headingZ: number,
    ignoreBudget = false
  ): Readonly<SchedulerStepStats> {
    if (this._disposed) return this.stats;

    const frameStart = performance.now();
    const deadline = ignoreBudget
      ? Infinity
      : frameStart + this.config.schedulerFrameBudgetMs;

    this.stats.workedSteps = 0;

    // 1. Prioritize pending load queue by active tier first, then predicted lookahead distance
    const lookX = focusX + headingX * 16.0;
    const lookZ = focusZ + headingZ * 16.0;
    const comparePriority = (a: WorldChunk, b: WorldChunk): number => {
      if (a.priorityTier !== b.priorityTier) {
        return a.priorityTier - b.priorityTier;
      }
      const da = chunkCenterDistanceSq(a.descriptor.coord.x, a.descriptor.coord.z, lookX, lookZ, this.config.chunkSize);
      const db = chunkCenterDistanceSq(b.descriptor.coord.x, b.descriptor.coord.z, lookX, lookZ, this.config.chunkSize);
      return da - db;
    };
    if (this._loadQueue.length > 1) {
      this._loadQueue.sort(comparePriority);
    }

    // 2. Promote queued chunks into active loading slots (preempt outer-ring cache loads if an active chunk needs a slot)
    if (this._loadQueue.length > 0 && this._loadQueue[0]!.priorityTier === 0 && this._activeLoads.length >= this.config.maxConcurrentLoads) {
      const preemptIdx = this._activeLoads.findIndex((c) => c.priorityTier > 0);
      if (preemptIdx !== -1) {
        const preempted = this._activeLoads.splice(preemptIdx, 1)[0]!;
        preempted.state = "QUEUED";
        this._loadQueue.push(preempted);
        this._loadQueue.sort(comparePriority);
      }
    }
    while (
      this._activeLoads.length < this.config.maxConcurrentLoads &&
      this._loadQueue.length > 0
    ) {
      const next = this._loadQueue.shift()!;
      if (next.state !== "QUEUED") continue;
      if (next.state === "QUEUED") {
        // Keep existing partial buildCursor when resuming a preempted chunk
        next.state = "LOADING";
      }
      this._activeLoads.push(next);
    }
    if (this._activeLoads.length > 1) {
      this._activeLoads.sort(comparePriority);
    }

    // 3. Process unloading queue first to free GPU/Havok slots safely
    if (this._unloadQueue.length > 0) {
      const dispStart = performance.now();
      while (this._unloadQueue.length > 0 && (this.stats.workedSteps === 0 || performance.now() < deadline)) {
        const chunk = this._unloadQueue.shift()!;
        if (chunk.state !== "UNLOADING") continue;
        this.onChunkUnloading(chunk);
        chunk.disposeResources();
        chunk.state = "UNLOADED";
        this.stats.unloadsCompleted++;
        this.stats.workedSteps++;
      }
      this.stats.lastDisposalMs = performance.now() - dispStart;
    }

    // 4. Advance incremental chunk builds inside budget (guarantee at least 1 step so loads always progress)
    let actMs = 0;
    while (this._activeLoads.length > 0 && (this.stats.workedSteps === 0 || performance.now() < deadline)) {
      // Promote another if a slot freed up during ignoreBudget batching
      const chunk = this._activeLoads[0]!;
      if (chunk.state !== "LOADING") {
        this._activeLoads.shift();
        continue;
      }

      try {
        const done = this.factory.advanceBuildStep(chunk);
        this.stats.workedSteps++;

        if (done) {
          this._activeLoads.shift();
          const actStart = performance.now();
          chunk.state = "READY";
          this.onChunkReady(chunk);
          actMs += performance.now() - actStart;
          this.stats.loadsCompleted++;

          if (this._loadQueue.length > 0 && this._activeLoads.length < this.config.maxConcurrentLoads) {
            const promoted = this._loadQueue.shift()!;
            if (promoted.state === "QUEUED") {
              promoted.state = "LOADING";
              this._activeLoads.push(promoted);
            }
          }
        }
      } catch (err: unknown) {
        this._activeLoads.shift();
        chunk.disposeResources();
        chunk.retries++;
        chunk.lastError = err instanceof Error ? err.message : String(err);
        chunk.state = "FAILED";
        if (chunk.retries < this.config.maxRetries) {
          this.enqueueLoad(chunk);
        }
      }

      if (!ignoreBudget && performance.now() >= deadline) {
        break;
      }
    }

    if (actMs > 0) {
      this.stats.lastActivationMs = actMs;
    }
    this.stats.lastStepMs = performance.now() - frameStart;
    this.stats.queuedCount = this._loadQueue.length;
    this.stats.loadingCount = this._activeLoads.length;
    return this.stats;
  }

  public flushUrgent(chunk: WorldChunk): void {
    if (this._disposed || chunk.isResident) return;
    const flushStart = performance.now();
    if (chunk.state === "UNLOADED") {
      chunk.state = "LOADING";
      chunk.buildCursor = 0;
    } else if (chunk.state === "QUEUED") {
      const qIdx = this._loadQueue.indexOf(chunk);
      if (qIdx !== -1) this._loadQueue.splice(qIdx, 1);
      chunk.state = "LOADING";
    }
    if (chunk.state === "LOADING") {
      while (!this.factory.advanceBuildStep(chunk)) {
        // Finish all remaining stages synchronously for immediate traversal safety
      }
      const lIdx = this._activeLoads.indexOf(chunk);
      if (lIdx !== -1) this._activeLoads.splice(lIdx, 1);
      chunk.state = "READY";
      this.onChunkReady(chunk);
      this.stats.loadsCompleted++;
      this.stats.urgentFlushes++;
      this.stats.lastFlushMs = performance.now() - flushStart;
    }
  }

  public dispose(): void {
    this._disposed = true;
    this._loadQueue.length = 0;
    this._activeLoads.length = 0;
    this._unloadQueue.length = 0;
  }
}
