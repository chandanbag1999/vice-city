export interface GlbAssetDefinition {
  readonly id: string;
  readonly rootUrl: string;
  readonly filename: string;
  readonly format: "glb";
  readonly compression?: "none" | "meshopt" | "ktx2";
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
    compression: "none",
  },
  coastal_planter_meshopt: {
    id: "coastal_planter_meshopt",
    rootUrl: "/assets/props/",
    filename: "coastal_planter_meshopt.glb",
    format: "glb",
    compression: "meshopt",
  },
  coastal_signage_ktx2: {
    id: "coastal_signage_ktx2",
    rootUrl: "/assets/props/",
    filename: "coastal_signage_ktx2.glb",
    format: "glb",
    compression: "ktx2",
  },
};

export function getAssetDefinition(assetId: string): GlbAssetDefinition | undefined {
  return ASSET_REGISTRY[assetId];
}
