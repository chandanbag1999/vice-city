import { Scene } from "@babylonjs/core/scene";
import { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Camera } from "@babylonjs/core/Cameras/camera";
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MaterialLibrary } from "../environment/materials/MaterialLibrary";
import { WorldConfig, DEFAULT_WORLD_CONFIG } from "../world/WorldConfig";
import { DistanceFog } from "./DistanceFog";
import { DEFAULT_GRAPHICS_CONFIG } from "./GraphicsConfig";
import {
  GraphicsPreset,
  GraphicsSettingsState,
  ResolvedGraphicsQuality,
  clearPersistedGraphicsSettings,
  createSettingsForPreset,
  loadPersistedGraphicsSettings,
  resolveQualitySettings,
  savePersistedGraphicsSettings,
} from "./GraphicsQuality";
import { DayNightCycle, TimePresetName } from "./DayNightCycle";
import { AtmosphereController } from "./AtmosphereController";
import { SkySystem } from "./SkySystem";
import { LightingManager, LocalLightCandidate } from "./LightingManager";
import { ShadowManager } from "./ShadowManager";
import { PostProcessManager } from "./PostProcessManager";
import { AdaptiveQualityController } from "./AdaptiveQualityController";

export interface GraphicsFrameContext {
  readonly dt: number;
  readonly isPaused: boolean;
  readonly focusX: number;
  readonly focusY: number;
  readonly focusZ: number;
  readonly isDriving: boolean;
  readonly vehiclePos: Vector3;
  readonly vehicleForward: Vector3;
}

export interface GraphicsRuntimeMetrics {
  timeHours: number;
  formattedTime: string;
  phase: string;
  nightFactor: number;
  preset: GraphicsPreset;
  effectivePreset: "low" | "balanced" | "high";
  renderScale: number;
  shadowsMode: string;
  cascadedActive: boolean;
  shadowCasters: number;
  bloomEnabled: boolean;
  activeLocalLights: number;
  headlightsActive: boolean;
  recoveredCorruptedSettings: boolean;
}

/**
 * Central orchestrator for retro-coastal atmosphere, 24h simulation day/night cycle,
 * sky/fog synchronization, bounded streetlamps/headlights, configurable shadows,
 * optional post-processing, preset persistence, and hysteresis adaptive resolution scaling.
 */
export class GraphicsManager {
  readonly dayNight: DayNightCycle;
  readonly atmosphere: AtmosphereController;
  readonly sky: SkySystem;
  readonly lighting: LightingManager;
  readonly shadows: ShadowManager;
  readonly postProcess: PostProcessManager;
  readonly adaptive: AdaptiveQualityController;

  private _settings: GraphicsSettingsState;
  private _resolved: ResolvedGraphicsQuality;
  private _recoveredFromCorruption = false;
  private _lastFogUpdateMs = -1000;
  private _lastNightMatFactor = -1;
  private _disposed = false;

  readonly metrics: GraphicsRuntimeMetrics = {
    timeHours: DEFAULT_GRAPHICS_CONFIG.initialTimeHours,
    formattedTime: "10:30",
    phase: "day",
    nightFactor: 0,
    preset: "balanced",
    effectivePreset: "balanced",
    renderScale: 1.0,
    shadowsMode: "standard",
    cascadedActive: false,
    shadowCasters: 0,
    bloomEnabled: false,
    activeLocalLights: 0,
    headlightsActive: false,
    recoveredCorruptedSettings: false,
  };

  constructor(
    engine: AbstractEngine,
    private readonly scene: Scene,
    private readonly materials: MaterialLibrary,
    cameras: Camera[],
    private readonly fog: DistanceFog | null,
    worldConfig: WorldConfig = DEFAULT_WORLD_CONFIG
  ) {
    const loaded = loadPersistedGraphicsSettings();
    this._settings = loaded.settings;
    this._recoveredFromCorruption = loaded.recoveredFromCorruption;
    this._resolved = resolveQualitySettings(this._settings);

    this.dayNight = new DayNightCycle(
      DEFAULT_GRAPHICS_CONFIG.initialTimeHours,
      DEFAULT_GRAPHICS_CONFIG.dayDurationSeconds
    );
    this.dayNight.setEnabled(this._settings.dayNightCycleEnabled);

    this.atmosphere = new AtmosphereController();
    this.sky = new SkySystem(scene);
    this.lighting = new LightingManager(scene, DEFAULT_GRAPHICS_CONFIG.maxPooledStreetLights);
    this.shadows = new ShadowManager(this.lighting.sunLight);
    this.postProcess = new PostProcessManager(scene, cameras);
    this.adaptive = new AdaptiveQualityController(engine);

    this.applySettings(this._settings, false);
    this.syncEnvironmentImmediate(worldConfig);
  }

  public get settings(): Readonly<GraphicsSettingsState> {
    return this._settings;
  }

  public get resolved(): Readonly<ResolvedGraphicsQuality> {
    return this._resolved;
  }

  public get lodDistanceScale(): number {
    return this._resolved.lodScale;
  }

  public get recoveredFromCorruption(): boolean {
    return this._recoveredFromCorruption;
  }

  public setPreset(preset: GraphicsPreset, persist = true): void {
    const next = createSettingsForPreset(preset);
    this.applySettings(next, persist);
  }

  public applySettings(next: GraphicsSettingsState, persist = true): void {
    this._settings = { ...next };
    this.dayNight.setEnabled(next.dayNightCycleEnabled);
    this.adaptive.setEnabled(next.preset === "auto", next.renderScale);

    const tierOverride =
      next.preset === "auto" ? this.adaptive.currentTier : undefined;
    this._resolved = resolveQualitySettings(this._settings, tierOverride);

    this.adaptive.applyHardwareScaling(this._resolved.renderScale);
    this.shadows.configure(
      this._resolved.shadows,
      this._resolved.shadowMapSize,
      this._resolved.shadowDistanceMeters
    );
    this.lighting.setMaxLocalLights(this._resolved.maxLocalLights);

    // Enable pipeline only when bloom is enabled (or on high preset) so low/balanced pay 0 pass cost
    const usePipeline = this._resolved.bloomEnabled;
    this.postProcess.configure(usePipeline, this._resolved.bloomEnabled);

    if (persist) {
      savePersistedGraphicsSettings(this._settings);
    }
    this.syncMetrics();
  }

  public resetToDefaultSettings(): void {
    clearPersistedGraphicsSettings();
    this.applySettings(createSettingsForPreset("balanced"), true);
  }

  public setTimePreset(preset: TimePresetName): void {
    this.dayNight.setPreset(preset);
    this.syncEnvironmentImmediate();
  }

  public setTimeOfDay(hours: number): void {
    this.dayNight.setTimeOfDay(hours);
    this.syncEnvironmentImmediate();
  }

  public toggleHeadlights(): boolean {
    return this.lighting.toggleHeadlights(this.dayNight.nightFactor);
  }

  public registerPersistentShadowCasters(meshes: readonly AbstractMesh[]): void {
    this.shadows.registerPersistentCasters(meshes);
  }

  public unregisterPersistentShadowCasters(meshes: readonly AbstractMesh[]): void {
    this.shadows.unregisterPersistentCasters(meshes);
  }

  public registerChunkGraphics(
    chunkId: string,
    originX: number,
    originZ: number,
    shadowMeshes: AbstractMesh[],
    lightCandidates: LocalLightCandidate[]
  ): void {
    this.shadows.registerChunkCasters(chunkId, originX, originZ, shadowMeshes);
    this.lighting.registerChunkLights(chunkId, lightCandidates);
  }

  public unregisterChunkGraphics(chunkId: string): void {
    this.shadows.unregisterChunkCasters(chunkId);
    this.lighting.unregisterChunkLights(chunkId);
  }

  private syncEnvironmentImmediate(_worldConfig?: WorldConfig): void {
    this.atmosphere.evaluate(this.dayNight.hours);
    this.lighting.invalidatePool();
    this.scene.clearColor.set(
      this.atmosphere.fogColor.r,
      this.atmosphere.fogColor.g,
      this.atmosphere.fogColor.b,
      1.0
    );
    if (this.fog && this.fog.isEnabled) {
      this.scene.fogColor.copyFrom(this.atmosphere.fogColor);
    }
    this.sky.update(this.atmosphere, this.dayNight.skySunDirection, true);
    this.materials.setNightFactor(this.dayNight.nightFactor);
    this._lastNightMatFactor = this.dayNight.nightFactor;
    this.syncMetrics();
  }

  public update(ctx: GraphicsFrameContext): void {
    if (this._disposed) return;

    this.dayNight.advance(ctx.dt, ctx.isPaused);
    this.atmosphere.evaluate(this.dayNight.hours);

    // Update hardware scaling & adaptive tier if AUTO preset is active
    const decision = this.adaptive.recordFrame(ctx.dt, this._settings.renderScale);
    if (decision.changed && this._settings.preset === "auto") {
      this._resolved = resolveQualitySettings(this._settings, decision.tier);
      this.shadows.configure(
        this._resolved.shadows,
        this._resolved.shadowMapSize,
        this._resolved.shadowDistanceMeters
      );
      this.lighting.setMaxLocalLights(this._resolved.maxLocalLights);
      this.postProcess.configure(this._resolved.bloomEnabled, this._resolved.bloomEnabled);
    }

    const nightFactor = this.dayNight.nightFactor;
    this.lighting.update(
      this.atmosphere,
      this.dayNight.sunDirection,
      nightFactor,
      ctx.focusX,
      ctx.focusY,
      ctx.focusZ,
      ctx.isDriving,
      ctx.vehiclePos,
      ctx.vehicleForward
    );

    this.shadows.update(ctx.focusX, ctx.focusZ, nightFactor);

    // Throttled sky gradient, fog & shared night emissive ramp updates
    const now = performance.now();
    if (
      now - this._lastFogUpdateMs > 120 ||
      Math.abs(nightFactor - this._lastNightMatFactor) > 0.025
    ) {
      this._lastFogUpdateMs = now;
      this.scene.clearColor.set(
        this.atmosphere.fogColor.r,
        this.atmosphere.fogColor.g,
        this.atmosphere.fogColor.b,
        1.0
      );
      if (this.fog && this.fog.isEnabled) {
        this.scene.fogColor.copyFrom(this.atmosphere.fogColor);
      }
      this.sky.update(this.atmosphere, this.dayNight.skySunDirection);
      this.materials.setNightFactor(nightFactor);
      this._lastNightMatFactor = nightFactor;
    }

    this.syncMetrics();
  }

  private syncMetrics(): void {
    const m = this.metrics;
    m.timeHours = this.dayNight.hours;
    m.formattedTime = this.dayNight.getFormattedTime();
    m.phase = this.dayNight.phase;
    m.nightFactor = this.dayNight.nightFactor;
    m.preset = this._settings.preset;
    m.effectivePreset = this._resolved.effectivePreset;
    m.renderScale = this.adaptive.currentScale;
    m.shadowsMode = this._resolved.shadows;
    m.cascadedActive = this.shadows.isCascadedActive;
    m.shadowCasters = this.shadows.casterCount;
    m.bloomEnabled = this.postProcess.bloomEnabled;
    m.activeLocalLights = this.lighting.activeLocalLightCount;
    m.headlightsActive = this.lighting.headlightsActive;
    m.recoveredCorruptedSettings = this._recoveredFromCorruption;
  }

  public dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this.adaptive.dispose();
    this.postProcess.dispose();
    this.shadows.dispose();
    this.lighting.dispose();
    this.sky.dispose();
  }
}
