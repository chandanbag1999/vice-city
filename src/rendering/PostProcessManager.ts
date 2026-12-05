import { Scene } from "@babylonjs/core/scene";
import { Camera } from "@babylonjs/core/Cameras/camera";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { WebGPUCacheBindGroups } from "@babylonjs/core/Engines/WebGPU/webgpuCacheBindGroups";

/**
 * Manages optional lightweight tone-mapping, restrained bloom for nighttime neon/lamps,
 * and FXAA cleanly across WebGPU and WebGL 2. Completely disposed when disabled (Low preset).
 */
export class PostProcessManager {
  private _pipeline: DefaultRenderingPipeline | null = null;
  private _enabled = false;
  private _bloomEnabled = false;
  private _disposed = false;

  constructor(
    private readonly scene: Scene,
    private readonly cameras: Camera[]
  ) {}

  public get isActive(): boolean {
    return this._pipeline !== null && this._enabled;
  }

  public get bloomEnabled(): boolean {
    return this._bloomEnabled && this.isActive;
  }

  public configure(enabled: boolean, bloomEnabled: boolean): void {
    if (this._disposed) return;
    if (!enabled) {
      this.disposePipeline();
      this._enabled = false;
      this._bloomEnabled = false;
      return;
    }

    if (!this._pipeline) {
      this._pipeline = new DefaultRenderingPipeline(
        "vice_city_post_pipeline",
        false,
        this.scene,
        this.cameras
      );
      this._pipeline.fxaaEnabled = true;
      this._pipeline.imageProcessingEnabled = true;
      this._pipeline.imageProcessing.toneMappingEnabled = true;
      this._pipeline.imageProcessing.toneMappingType = 1; // ACES
      this._pipeline.imageProcessing.exposure = 1.04;
      this._pipeline.imageProcessing.contrast = 1.06;
    }

    this._enabled = true;
    this._bloomEnabled = bloomEnabled;
    this._pipeline.bloomEnabled = bloomEnabled;
    this._pipeline.bloomThreshold = 0.78;
    this._pipeline.bloomWeight = 0.28;
    this._pipeline.bloomKernel = 32;
    this._pipeline.bloomScale = 0.5;
  }

  private disposePipeline(): void {
    if (this._pipeline) {
      this._pipeline.dispose();
      this._pipeline = null;
      if (this.scene.getEngine().name === "WebGPU") {
        WebGPUCacheBindGroups.ResetCache();
      }
    }
  }

  public dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this._enabled = false;
    this._bloomEnabled = false;
    this.disposePipeline();
  }
}
