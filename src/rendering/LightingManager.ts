import { Scene } from "@babylonjs/core/scene";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { SpotLight } from "@babylonjs/core/Lights/spotLight";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { AtmosphereController } from "./AtmosphereController";
import { DEFAULT_GRAPHICS_CONFIG } from "./GraphicsConfig";

export interface LocalLightCandidate {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly range: number;
  readonly intensityScale: number;
}

/**
 * Coordinates scene sunlight/moonlight, hemispheric sky fill, a bounded pooled set
 * of nearby streetlamp/neon PointLights (zero unbounded lights), and the player vehicle
 * SpotLight headlight cone with automatic chunk cleanup.
 */
export class LightingManager {
  readonly sunLight: DirectionalLight;
  readonly ambientLight: HemisphericLight;

  private readonly _pointPool: PointLight[] = [];
  private readonly _headlightSpot: SpotLight;
  private readonly _chunkLights = new Map<string, LocalLightCandidate[]>();
  private readonly _nearestScores: number[] = [];
  private readonly _nearestIndices: number[] = [];
  private readonly _allCandidates: LocalLightCandidate[] = [];

  private _maxActiveLocalLights = 3;
  private _activeLocalCount = 0;
  private _headlightsActive = false;
  private _headlightOverride: boolean | null = null;
  private _lastPoolRefreshMs = -1000;
  private _disposed = false;

  constructor(
    scene: Scene,
    private readonly maxPoolSize = DEFAULT_GRAPHICS_CONFIG.maxPooledStreetLights
  ) {
    this.ambientLight = new HemisphericLight("ambientDaylight", new Vector3(0, 1, 0), scene);
    this.ambientLight.diffuse = new Color3(0.76, 0.84, 0.96);
    this.ambientLight.groundColor = new Color3(0.22, 0.20, 0.18);
    this.ambientLight.intensity = 0.50;

    this.sunLight = new DirectionalLight(
      "sunLight",
      new Vector3(-0.65, -0.85, -0.45).normalize(),
      scene
    );
    this.sunLight.diffuse = new Color3(1.0, 0.95, 0.86);
    this.sunLight.specular = new Color3(0.32, 0.32, 0.32);
    this.sunLight.intensity = 1.05;
    this.sunLight.shadowMinZ = 1;
    this.sunLight.shadowMaxZ = 140;

    for (let i = 0; i < this.maxPoolSize; i++) {
      const pl = new PointLight(`pool_street_pl_${i}`, new Vector3(0, -100, 0), scene);
      pl.diffuse = new Color3(1.0, 0.84, 0.56);
      pl.specular = new Color3(0.25, 0.22, 0.16);
      pl.range = 20;
      pl.intensity = 0;
      pl.setEnabled(true);
      this._pointPool.push(pl);
    }

    this._headlightSpot = new SpotLight(
      "player_vehicle_headlight_spot",
      new Vector3(0, 0.8, 0),
      new Vector3(0, -0.18, 1).normalize(),
      Math.PI * 0.42,
      2.2,
      scene
    );
    this._headlightSpot.diffuse = new Color3(1.0, 0.96, 0.84);
    this._headlightSpot.specular = new Color3(0.35, 0.35, 0.30);
    this._headlightSpot.range = 48;
    this._headlightSpot.intensity = 0;
    this._headlightSpot.setEnabled(true);
  }

  public get activeLocalLightCount(): number {
    return this._activeLocalCount + (this._headlightsActive ? 1 : 0);
  }

  public get headlightsActive(): boolean {
    return this._headlightsActive;
  }

  public setHeadlightManualOverride(enabled: boolean | null): void {
    this._headlightOverride = enabled;
  }

  public toggleHeadlights(_currentNightFactor?: number): boolean {
    const next = !this._headlightsActive;
    this._headlightOverride = next;
    return next;
  }

  public setMaxLocalLights(count: number): void {
    this._maxActiveLocalLights = Math.max(0, Math.min(this.maxPoolSize, Math.floor(count)));
    // Set enabled state ONLY on preset transition (never per chunk unload / per frame) to avoid PBR shader recompilation spikes
    for (let i = 0; i < this._pointPool.length; i++) {
      const enabled = this._maxActiveLocalLights > 0;
      this._pointPool[i]!.setEnabled(enabled);
      if (!enabled) this._pointPool[i]!.intensity = 0;
    }
    this._headlightSpot.setEnabled(this._maxActiveLocalLights > 0 || this._headlightsActive);
    this._lastPoolRefreshMs = -1000;
  }

  public invalidatePool(): void {
    this._lastPoolRefreshMs = -1000;
  }

  public registerChunkLights(chunkId: string, candidates: LocalLightCandidate[]): void {
    this._chunkLights.set(chunkId, candidates);
    this.rebuildFlatCandidateList();
    this._lastPoolRefreshMs = -1000;
  }

  public unregisterChunkLights(chunkId: string): void {
    if (!this._chunkLights.delete(chunkId)) return;
    this.rebuildFlatCandidateList();
    // Zero unused pool intensities without calling setEnabled(false) so Babylon keeps compiled shader permutations warm
    for (let i = 0; i < this._pointPool.length; i++) {
      this._pointPool[i]!.intensity = 0;
    }
    this._activeLocalCount = 0;
    this._lastPoolRefreshMs = -1000;
  }

  private rebuildFlatCandidateList(): void {
    this._allCandidates.length = 0;
    for (const list of this._chunkLights.values()) {
      for (let i = 0; i < list.length; i++) {
        this._allCandidates.push(list[i]!);
      }
    }
  }

  public update(
    atmo: AtmosphereController,
    sunDir: Vector3,
    nightFactor: number,
    focusX: number,
    focusY: number,
    focusZ: number,
    isDriving: boolean,
    vehiclePos: Vector3,
    vehicleFwd: Vector3,
    forcePoolRefresh = false
  ): void {
    if (this._disposed) return;

    this.sunLight.direction.copyFrom(sunDir);
    // Keep DirectionalLight positioned opposite sun direction near player for crisp local shadow frustum
    this.sunLight.position.set(
      focusX - sunDir.x * 58,
      Math.max(18, -sunDir.y * 58),
      focusZ - sunDir.z * 58
    );
    this.sunLight.diffuse.copyFrom(atmo.sunDiffuse);
    this.sunLight.intensity = atmo.sunIntensity;

    this.ambientLight.diffuse.copyFrom(atmo.ambientSky);
    this.ambientLight.groundColor.copyFrom(atmo.ambientGround);
    this.ambientLight.intensity = atmo.ambientIntensity;

    // Headlight SpotLight active automatically while driving at dusk/night, or whenever manually overridden with [L]
    const wantHeadlights =
      this._headlightOverride !== null ? this._headlightOverride : isDriving && nightFactor > 0.25;
    this._headlightsActive = wantHeadlights;
    if (wantHeadlights) {
      if (!this._headlightSpot.isEnabled()) {
        this._headlightSpot.setEnabled(true);
      }
      this._headlightSpot.position.set(
        vehiclePos.x + vehicleFwd.x * 2.15,
        vehiclePos.y + 0.62,
        vehiclePos.z + vehicleFwd.z * 2.15
      );
      this._headlightSpot.direction
        .set(vehicleFwd.x, -0.22, vehicleFwd.z)
        .normalize();
      this._headlightSpot.intensity = 9.0 + nightFactor * 16.0;
    } else {
      this._headlightSpot.intensity = 0;
    }

    // Re-assign closest local PointLights ~10 Hz when nightFactor > 0.05 & local lights allowed
    const now = performance.now();
    if (!forcePoolRefresh && now - this._lastPoolRefreshMs < 100) {
      return;
    }
    this._lastPoolRefreshMs = now;

    // Reserve 1 light slot for headlight spot so PBR maxSimultaneousLights=6 never overflows
    const budget = Math.max(
      0,
      Math.min(
        this._maxActiveLocalLights,
        wantHeadlights ? this.maxPoolSize - 1 : this.maxPoolSize
      )
    );

    if (nightFactor <= 0.04 || budget === 0 || this._allCandidates.length === 0) {
      for (let i = 0; i < this._pointPool.length; i++) {
        this._pointPool[i]!.intensity = 0;
      }
      this._activeLocalCount = 0;
      return;
    }

    const maxDistSq =
      DEFAULT_GRAPHICS_CONFIG.localLightRadiusMeters *
      DEFAULT_GRAPHICS_CONFIG.localLightRadiusMeters;

    this._nearestScores.length = 0;
    this._nearestIndices.length = 0;
    for (let k = 0; k < budget; k++) {
      this._nearestScores.push(Infinity);
      this._nearestIndices.push(-1);
    }

    for (let i = 0; i < this._allCandidates.length; i++) {
      const c = this._allCandidates[i]!;
      const dx = c.x - focusX;
      const dy = c.y - focusY;
      const dz = c.z - focusZ;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > maxDistSq) continue;

      for (let slot = 0; slot < budget; slot++) {
        if (dSq < this._nearestScores[slot]!) {
          for (let shift = budget - 1; shift > slot; shift--) {
            this._nearestScores[shift] = this._nearestScores[shift - 1]!;
            this._nearestIndices[shift] = this._nearestIndices[shift - 1]!;
          }
          this._nearestScores[slot] = dSq;
          this._nearestIndices[slot] = i;
          break;
        }
      }
    }

    let enabledCount = 0;
    for (let i = 0; i < this._pointPool.length; i++) {
      const pl = this._pointPool[i]!;
      const idx = i < budget ? this._nearestIndices[i]! : -1;
      if (idx >= 0) {
        const c = this._allCandidates[idx]!;
        pl.position.set(c.x, c.y, c.z);
        pl.diffuse.set(c.r, c.g, c.b);
        pl.range = c.range;
        pl.intensity = nightFactor * c.intensityScale;
        enabledCount++;
      } else {
        pl.intensity = 0;
      }
    }
    this._activeLocalCount = enabledCount;
  }

  public dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this._chunkLights.clear();
    this._allCandidates.length = 0;
    for (const pl of this._pointPool) {
      pl.dispose();
    }
    this._pointPool.length = 0;
    this._headlightSpot.dispose();
    this.sunLight.dispose();
    this.ambientLight.dispose();
  }
}
