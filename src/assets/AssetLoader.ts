import { Scene } from "@babylonjs/core/scene";
import { SceneLoader } from "@babylonjs/core/Loading/sceneLoader";
import { AssetContainer } from "@babylonjs/core/assetContainer";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import "@babylonjs/loaders/glTF/2.0/glTFLoader";
import { getAssetDefinition } from "./AssetRegistry";
import {
  configureCompressedAssetDecoders,
  recordCompressedAssetFailure,
  recordCompressedAssetSuccess,
} from "./CompressedAssetConfig";

interface CachedAssetEntry {
  readonly assetId: string;
  readonly container: AssetContainer;
  refCount: number;
  lastTouchedMs: number;
}

export interface GlbInstanceHandle {
  readonly assetId: string;
  readonly root: TransformNode;
  dispose(): void;
}

/**
 * Asynchronous glTF 2.0 / GLB loader and reference-counted AssetContainer cache.
 * Deduplicates concurrent fetches, supports arbitrary failure testing, and separates
 * template ownership from chunk instances so chunk unloading never destroys shared template data.
 */
export class AssetLoader {
  private readonly _cache = new Map<string, CachedAssetEntry>();
  private readonly _inFlight = new Map<string, Promise<CachedAssetEntry>>();
  private _disposed = false;
  private _totalLoads = 0;
  private _cacheHits = 0;
  private _failedLoads = 0;
  private _lastLoadMs = 0;

  constructor(
    private readonly scene: Scene,
    private readonly maxIdleCachedAssets = 8
  ) {
    configureCompressedAssetDecoders();
  }

  public async loadContainer(assetId: string): Promise<CachedAssetEntry> {
    if (this._disposed) {
      throw new Error(`AssetLoader is disposed (requested '${assetId}')`);
    }

    const existing = this._cache.get(assetId);
    if (existing) {
      this._cacheHits++;
      existing.lastTouchedMs = performance.now();
      return existing;
    }

    const pending = this._inFlight.get(assetId);
    if (pending) {
      return pending;
    }

    const def = getAssetDefinition(assetId);
    const rootUrl = def ? def.rootUrl : "/assets/props/";
    const filename = def ? def.filename : `${assetId}.glb`;

    const start = performance.now();
    const promise = SceneLoader.LoadAssetContainerAsync(rootUrl, filename, this.scene)
      .then((container) => {
        if (this._disposed) {
          container.dispose();
          throw new Error(`AssetLoader disposed while loading '${assetId}'`);
        }

        // Disable template originals inside AssetContainer until instantiated cleanly per chunk
        for (const m of container.meshes) {
          m.isVisible = false;
          m.isPickable = false;
        }

        const entry: CachedAssetEntry = {
          assetId,
          container,
          refCount: 0,
          lastTouchedMs: performance.now(),
        };
        this._cache.set(assetId, entry);
        this._totalLoads++;
        recordCompressedAssetSuccess(assetId);
        this._lastLoadMs = performance.now() - start;
        this._inFlight.delete(assetId);
        this.trimIdleCache();
        return entry;
      })
      .catch((error: unknown) => {
        this._inFlight.delete(assetId);
        this._failedLoads++;
        const msg = error instanceof Error ? error.message : String(error);
        recordCompressedAssetFailure(`${assetId}: ${msg}`);
        throw error;
      });

    this._inFlight.set(assetId, promise);
    return promise;
  }

  /**
   * Acquires an instantiated GLB subtree parented under `parentRoot`.
   * Increments the shared container refCount and disposes ONLY instance nodes on handle.dispose().
   */
  public async instantiateAsset(
    assetId: string,
    instanceName: string,
    position: Vector3,
    rotationY: number,
    scale: number,
    parentRoot: TransformNode
  ): Promise<GlbInstanceHandle> {
    const entry = await this.loadContainer(assetId);
    if (this._disposed) {
      throw new Error(`AssetLoader disposed before instantiating '${assetId}'`);
    }

    entry.refCount++;
    entry.lastTouchedMs = performance.now();

    const instRoot = new TransformNode(instanceName, this.scene);
    instRoot.position.copyFrom(position);
    instRoot.rotation.y = rotationY;
    instRoot.scaling.set(scale, scale, scale);
    instRoot.parent = parentRoot;

    const instantiated = entry.container.instantiateModelsToScene(
      (name) => `${instanceName}_${name}`,
      false,
      { doNotInstantiate: true }
    );
    for (const rootNode of instantiated.rootNodes) {
      rootNode.parent = instRoot;
    }
    // Enable cloned meshes (instantiateModelsToScene copies meshes cleanly preserving shared materials)
    for (const node of instRoot.getChildMeshes(false)) {
      node.isVisible = true;
      node.isPickable = false;
    }

    let released = false;
    return {
      assetId,
      root: instRoot,
      dispose: (): void => {
        if (released) return;
        released = true;
        // Dispose ONLY the cloned node geometry/transforms — never shared container materials
        instRoot.dispose(false, false);
        this.releaseRef(assetId);
      },
    };
  }

  public releaseRef(assetId: string): void {
    const entry = this._cache.get(assetId);
    if (!entry) return;
    entry.refCount = Math.max(0, entry.refCount - 1);
    entry.lastTouchedMs = performance.now();
    this.trimIdleCache();
  }

  private trimIdleCache(): void {
    if (this._cache.size <= this.maxIdleCachedAssets) return;
    const idle: CachedAssetEntry[] = [];
    for (const entry of this._cache.values()) {
      if (entry.refCount === 0) idle.push(entry);
    }
    idle.sort((a, b) => a.lastTouchedMs - b.lastTouchedMs);
    while (this._cache.size > this.maxIdleCachedAssets && idle.length > 0) {
      const victim = idle.shift()!;
      victim.container.dispose();
      this._cache.delete(victim.assetId);
    }
  }

  public evictUnused(): number {
    let evicted = 0;
    for (const [id, entry] of this._cache) {
      if (entry.refCount === 0) {
        entry.container.dispose();
        this._cache.delete(id);
        evicted++;
      }
    }
    return evicted;
  }

  public hasCachedAsset(assetId: string): boolean {
    return this._cache.has(assetId);
  }

  public getRefCount(assetId: string): number {
    return this._cache.get(assetId)?.refCount ?? 0;
  }

  public getStats(): {
    cachedContainers: number;
    inFlightLoads: number;
    totalLoads: number;
    cacheHits: number;
    failedLoads: number;
    lastLoadMs: number;
  } {
    return {
      cachedContainers: this._cache.size,
      inFlightLoads: this._inFlight.size,
      totalLoads: this._totalLoads,
      cacheHits: this._cacheHits,
      failedLoads: this._failedLoads,
      lastLoadMs: this._lastLoadMs,
    };
  }

  public dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this._inFlight.clear();
    for (const entry of this._cache.values()) {
      entry.container.dispose();
    }
    this._cache.clear();
  }
}
