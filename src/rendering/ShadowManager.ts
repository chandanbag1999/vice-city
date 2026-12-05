import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { CascadedShadowGenerator } from "@babylonjs/core/Lights/Shadows/cascadedShadowGenerator";
import { WebGPUCacheBindGroups } from "@babylonjs/core/Engines/WebGPU/webgpuCacheBindGroups";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { ShadowQualityMode } from "./GraphicsQuality";

interface ChunkShadowRecord {
  readonly originX: number;
  readonly originZ: number;
  readonly meshes: AbstractMesh[];
}

/**
 * Manages configurable directional & cascaded shadows scoped strictly to dynamic hero entities
 * (player, player car) and nearby chunk buildings (`<= distanceMeters`), preventing full-world
 * shadow draw calls and stale caster references when chunks unload.
 */
export class ShadowManager {
  private _generator: ShadowGenerator | null = null;
  private _mode: ShadowQualityMode = "off";
  private _mapSize = 1024;
  private _shadowDistance = 52;
  private _isCascadedActive = false;

  private readonly _persistentCasters = new Set<AbstractMesh>();
  private readonly _chunkRecords = new Map<string, ChunkShadowRecord>();
  private readonly _attachedCasters = new Set<AbstractMesh>();
  private _lastRefreshMs = -1000;
  private _disposed = false;

  constructor(private readonly sunLight: DirectionalLight) {}

  public get mode(): ShadowQualityMode {
    return this._mode;
  }

  public get isCascadedActive(): boolean {
    return this._isCascadedActive;
  }

  public get casterCount(): number {
    return this._attachedCasters.size;
  }

  public configure(mode: ShadowQualityMode, mapSize: number, shadowDistanceMeters: number): void {
    if (this._disposed) return;
    if (
      this._mode === mode &&
      this._mapSize === mapSize &&
      this._shadowDistance === shadowDistanceMeters
    ) {
      return;
    }

    this.disposeGenerator();
    this._mode = mode;
    this._mapSize = mapSize;
    this._shadowDistance = shadowDistanceMeters;
    this._isCascadedActive = false;

    if (mode === "off") return;

    if (mode === "cascaded") {
      try {
        const csm = new CascadedShadowGenerator(mapSize, this.sunLight);
        csm.numCascades = 2;
        csm.stabilizeCascades = true;
        csm.lambda = 0.7;
        csm.cascadeBlendPercentage = 0.06;
        csm.shadowMaxZ = shadowDistanceMeters;
        csm.bias = 0.004;
        csm.normalBias = 0.02;
        csm.usePercentageCloserFiltering = true;
        csm.filteringQuality = ShadowGenerator.QUALITY_LOW;
        this._generator = csm;
        this._isCascadedActive = true;
      } catch {
        // Fallback gracefully to standard single-map ShadowGenerator if CSM fails
        this._generator = null;
        this._isCascadedActive = false;
      }
    }

    if (!this._generator) {
      const sg = new ShadowGenerator(mapSize, this.sunLight);
      sg.usePercentageCloserFiltering = true;
      sg.filteringQuality = ShadowGenerator.QUALITY_LOW;
      sg.bias = 0.005;
      sg.normalBias = 0.025;
      this.sunLight.shadowMinZ = 2;
      this.sunLight.shadowMaxZ = Math.max(80, shadowDistanceMeters * 2.2);
      this._generator = sg;
    }

    this._lastRefreshMs = -1000;
  }

  public registerPersistentCasters(meshes: readonly AbstractMesh[]): void {
    for (let i = 0; i < meshes.length; i++) {
      this._persistentCasters.add(meshes[i]!);
    }
    this._lastRefreshMs = -1000;
  }

  public unregisterPersistentCasters(meshes: readonly AbstractMesh[]): void {
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i]!;
      this._persistentCasters.delete(m);
      this.detachCaster(m);
    }
  }

  public registerChunkCasters(
    chunkId: string,
    originX: number,
    originZ: number,
    meshes: AbstractMesh[]
  ): void {
    this._chunkRecords.set(chunkId, { originX, originZ, meshes });
    this._lastRefreshMs = -1000;
  }

  public unregisterChunkCasters(chunkId: string): void {
    const rec = this._chunkRecords.get(chunkId);
    if (!rec) return;
    for (let i = 0; i < rec.meshes.length; i++) {
      this.detachCaster(rec.meshes[i]!);
    }
    this._chunkRecords.delete(chunkId);
  }

  private detachCaster(mesh: AbstractMesh): void {
    if (!this._attachedCasters.delete(mesh)) return;
    if (this._generator && !mesh.isDisposed()) {
      this._generator.removeShadowCaster(mesh, false);
    }
  }

  public update(focusX: number, focusZ: number, nightFactor: number, force = false): void {
    if (this._disposed || !this._generator || this._mode === "off") return;

    // Fade shadow intensity subtly near midnight moon transitions while keeping shadows visible
    this._generator.darkness = 0.25 + nightFactor * 0.28;

    const now = performance.now();
    if (!force && now - this._lastRefreshMs < 200) return;
    this._lastRefreshMs = now;

    // 1. Always keep persistent non-disposed hero meshes attached
    for (const m of this._persistentCasters) {
      if (m.isDisposed() || !m.isEnabled()) {
        this.detachCaster(m);
      } else if (!this._attachedCasters.has(m)) {
        this._generator.addShadowCaster(m, false);
        this._attachedCasters.add(m);
      }
    }

    // 2. Attach only chunks within shadowDistance so distant blocks don't burn shadow pass draw calls
    const cutoff = this._shadowDistance + 4;
    const cutoffSq = cutoff * cutoff;

    for (const rec of this._chunkRecords.values()) {
      const dx = rec.originX - focusX;
      const dz = rec.originZ - focusZ;
      const within = dx * dx + dz * dz <= cutoffSq;
      for (let i = 0; i < rec.meshes.length; i++) {
        const m = rec.meshes[i]!;
        if (m.isDisposed()) {
          this.detachCaster(m);
          continue;
        }
        if (within && m.isEnabled(false)) {
          if (!this._attachedCasters.has(m)) {
            this._generator.addShadowCaster(m, false);
            this._attachedCasters.add(m);
          }
        } else if (this._attachedCasters.has(m)) {
          this.detachCaster(m);
        }
      }
    }
  }

  private disposeGenerator(): void {
    this._attachedCasters.clear();
    if (this._generator) {
      const shadowMap = this._generator.getShadowMap();
      if (shadowMap) {
        shadowMap.renderList = null;
      }
      this._generator.dispose();
      this._generator = null;
      if (this.sunLight.getScene().getEngine().name === "WebGPU") {
        WebGPUCacheBindGroups.ResetCache();
      }
    }
    this._isCascadedActive = false;
  }

  public dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this._persistentCasters.clear();
    this._chunkRecords.clear();
    this.disposeGenerator();
  }
}
