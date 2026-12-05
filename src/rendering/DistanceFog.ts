import { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { DEFAULT_WORLD_CONFIG } from "../world/WorldConfig";

/**
 * Configures lightweight coastal linear distance fog aligned with LOD 2 and streaming radii.
 * Works identically on WebGPU and WebGL 2 with zero extra shader passes.
 */
export class DistanceFog {
  private _enabled = false;

  constructor(
    private readonly scene: Scene,
    private startMeters = DEFAULT_WORLD_CONFIG.fogStartMeters,
    private endMeters = DEFAULT_WORLD_CONFIG.fogEndMeters
  ) {
    this.enable();
  }

  public enable(): void {
    this._enabled = true;
    this.scene.fogEnabled = true;
    this.scene.fogMode = Scene.FOGMODE_LINEAR;
    this.scene.fogColor = new Color3(0.65, 0.78, 0.92);
    this.scene.fogStart = this.startMeters;
    this.scene.fogEnd = this.endMeters;
  }

  public setRange(startMeters: number, endMeters: number): void {
    this.startMeters = startMeters;
    this.endMeters = endMeters;
    if (this._enabled) {
      this.scene.fogStart = startMeters;
      this.scene.fogEnd = endMeters;
    }
  }

  public disable(): void {
    this._enabled = false;
    this.scene.fogEnabled = false;
    this.scene.fogMode = Scene.FOGMODE_NONE;
  }

  public get isEnabled(): boolean {
    return this._enabled;
  }

  public dispose(): void {
    this.disable();
  }
}
