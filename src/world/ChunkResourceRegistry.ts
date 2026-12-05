import { Scene } from "@babylonjs/core/scene";
import { AssetLoader } from "../assets/AssetLoader";
import { MaterialLibrary } from "../environment/materials/MaterialLibrary";

/**
 * Single authoritative owner of shared GPU materials and loaded GLB AssetContainers
 * across all streamed world chunks, player entities, and vehicles.
 * Prevents chunk unloading from accidentally disposing shared PBR shaders or asset templates.
 */
export class ChunkResourceRegistry {
  readonly materials: MaterialLibrary;
  readonly assetLoader: AssetLoader;
  private _disposed = false;

  constructor(scene: Scene, sharedMaterials?: MaterialLibrary) {
    this.materials = sharedMaterials ?? new MaterialLibrary(scene);
    this.assetLoader = new AssetLoader(scene);
  }

  public dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this.assetLoader.dispose();
    this.materials.dispose();
  }
}
