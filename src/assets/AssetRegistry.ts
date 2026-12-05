export interface GlbAssetDefinition {
  readonly id: string;
  readonly rootUrl: string;
  readonly filename: string;
  readonly format: "glb";
}

/**
 * Registry of clean-room original glTF 2.0 / GLB assets served from `/public/assets/`.
 * Production external assets use locally hosted `.glb` containers loaded via `@babylonjs/loaders`.
 */
export const ASSET_REGISTRY: Record<string, GlbAssetDefinition> = {
  coastal_kiosk: {
    id: "coastal_kiosk",
    rootUrl: "/assets/props/",
    filename: "coastal_kiosk.glb",
    format: "glb",
  },
};

export function getAssetDefinition(assetId: string): GlbAssetDefinition | undefined {
  return ASSET_REGISTRY[assetId];
}
