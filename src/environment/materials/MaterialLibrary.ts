import { Scene } from "@babylonjs/core/scene";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";

/**
 * Centralized, shared PBR Material Library for the retro-coastal urban environment.
 * Owns lightweight procedural micro-detail textures, night-reactive emissive materials
 * (streetlamps, neon storefronts, shop windows), and strict material reuse without duplicates.
 */
export class MaterialLibrary {
  private readonly _scene: Scene;
  private readonly _materials: Map<string, PBRMaterial> = new Map();
  private readonly _textures: Texture[] = [];
  private _estimatedTextureBytes = 0;

  private _lampGlowMat: PBRMaterial | null = null;
  private _lampGroundPoolMat: PBRMaterial | null = null;
  private _neonCyanMat: PBRMaterial | null = null;
  private _neonMagentaMat: PBRMaterial | null = null;
  private _neonAmberMat: PBRMaterial | null = null;
  private _glassStorefrontMat: PBRMaterial | null = null;
  private _glassWindowMat: PBRMaterial | null = null;
  private _nightFactor = -1;

  constructor(scene: Scene) {
    this._scene = scene;
    this.createAllMaterials();
    this.setNightFactor(0);
  }

  private createTileGrainTexture(
    name: string,
    baseR: number,
    baseG: number,
    baseB: number,
    amplitude: number,
    uScale: number,
    vScale: number
  ): RawTexture {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    let seed = 202610 ^ (name.length * 7919);
    for (let i = 0; i < size * size; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const noise = ((seed & 0xff) / 255 - 0.5) * 2 * amplitude;
      const idx = i * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(baseR + noise)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(baseG + noise)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(baseB + noise)));
      data[idx + 3] = 255;
    }
    const tex = new RawTexture(
      data,
      size,
      size,
      Constants.TEXTUREFORMAT_RGBA,
      this._scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE
    );
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.uScale = uScale;
    tex.vScale = vScale;
    tex.anisotropicFilteringLevel = 2;
    this._textures.push(tex);
    // Account RGBA mipmapped estimate (~1.33 * 64*64*4 = ~21.8 KB per shared 64x64 pattern)
    this._estimatedTextureBytes += Math.round(size * size * 4 * 1.33);
    return tex;
  }

  private createPbr(
    name: string,
    albedoHex: string,
    roughness: number,
    metallic: number,
    emissiveHex?: string,
    emissiveIntensity = 0,
    albedoTex?: RawTexture
  ): PBRMaterial {
    const mat = new PBRMaterial(`mat_${name}`, this._scene);
    mat.albedoColor = Color3.FromHexString(albedoHex);
    mat.roughness = roughness;
    mat.metallic = metallic;
    mat.maxSimultaneousLights = 6;
    if (albedoTex) {
      mat.albedoTexture = albedoTex;
    }

    if (emissiveHex && emissiveIntensity > 0) {
      mat.emissiveColor = Color3.FromHexString(emissiveHex);
      mat.emissiveIntensity = emissiveIntensity;
    }

    this._materials.set(name, mat);
    return mat;
  }

  private createAllMaterials(): void {
    const asphaltGrain = this.createTileGrainTexture("tex_asphalt_grain", 225, 228, 232, 16, 12, 12);
    const concreteGrain = this.createTileGrainTexture("tex_concrete_grain", 242, 238, 230, 12, 8, 8);
    const stuccoGrain = this.createTileGrainTexture("tex_stucco_grain", 246, 242, 236, 9, 4, 4);

    // 1. Road & Ground Infrastructure (Cohesive retro-coastal asphalt & sun-bleached concrete)
    this.createPbr("asphalt", "#262a30", 0.86, 0.04, undefined, 0, asphaltGrain);
    this.createPbr("concrete", "#aca595", 0.80, 0.02, undefined, 0, concreteGrain);
    this.createPbr("sidewalk", "#cfc6b5", 0.74, 0.02, undefined, 0, concreteGrain);
    this.createPbr("curb", "#8a8376", 0.78, 0.04);
    this.createPbr("roadMarkingWhite", "#f1f5f9", 0.42, 0.0);
    this.createPbr("roadMarkingYellow", "#f5b700", 0.42, 0.0);

    // 2. Retro-Coastal Building Facades (Vibrant sun-washed pastel palette)
    this.createPbr("plasterWarm", "#efe3cc", 0.72, 0.0, undefined, 0, stuccoGrain);
    this.createPbr("brickTerracotta", "#cb6d58", 0.80, 0.0, undefined, 0, stuccoGrain);
    this.createPbr("modernConcrete", "#83a6c2", 0.64, 0.03, undefined, 0, stuccoGrain);
    this.createPbr("coastalMint", "#74c2b6", 0.62, 0.0, undefined, 0, stuccoGrain);
    this.createPbr("facadeSandstone", "#e0cb9f", 0.76, 0.0, undefined, 0, stuccoGrain);

    // 3. Architectural Trim & Art Deco Details
    this.createPbr("trimStone", "#eae3d5", 0.66, 0.02);
    this.createPbr("trimDark", "#252932", 0.46, 0.18);
    this.createPbr("shopfrontWood", "#543422", 0.52, 0.05);
    this.createPbr("awningCoral", "#e85d48", 0.62, 0.0);
    this.createPbr("awningCream", "#f5efe0", 0.62, 0.0);
    this.createPbr("roofTar", "#2c3038", 0.90, 0.02);

    // 4. Glazing & Night-Lit Storefront Windows
    this._glassWindowMat = this.createPbr("glass", "#182838", 0.08, 0.35);
    this._glassStorefrontMat = this.createPbr("glassStorefront", "#1e3242", 0.06, 0.38);

    // 5. Metals
    this.createPbr("metalDark", "#22262e", 0.34, 0.85);
    this.createPbr("metalChrome", "#d2d8e0", 0.16, 0.96);
    this.createPbr("metalGalvanized", "#7c8591", 0.42, 0.72);
    this.createPbr("metalCopper", "#b36b48", 0.32, 0.82);

    // 6. Street Props & Coastal Palm Vegetation
    this.createPbr("woodBench", "#96602d", 0.56, 0.0);
    this.createPbr("treeBark", "#664934", 0.86, 0.0);
    this.createPbr("foliage", "#2f7a44", 0.74, 0.0);
    this.createPbr("foliageDark", "#205832", 0.76, 0.0);
    this.createPbr("planterSoil", "#3b2c1e", 0.94, 0.0);

    // 7. Signs, Lamps & Neon Accents (Dynamically modulated by nightFactor)
    this._lampGlowMat = this.createPbr("lampGlow", "#fff2cc", 0.22, 0.1, "#ffdc8a", 0.2);

    this._lampGroundPoolMat = new PBRMaterial("mat_lampGroundPool", this._scene);
    this._lampGroundPoolMat.albedoColor = Color3.FromHexString("#ffe6aa");
    this._lampGroundPoolMat.emissiveColor = Color3.FromHexString("#ffcf70");
    this._lampGroundPoolMat.emissiveIntensity = 1.1;
    this._lampGroundPoolMat.roughness = 0.9;
    this._lampGroundPoolMat.metallic = 0.0;
    this._lampGroundPoolMat.alpha = 0.0;
    this._lampGroundPoolMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    this._lampGroundPoolMat.maxSimultaneousLights = 4;
    this._materials.set("lampGroundPool", this._lampGroundPoolMat);

    this._neonCyanMat = this.createPbr("neonCyan", "#22d3ee", 0.20, 0.1, "#22d3ee", 0.2);
    this._neonMagentaMat = this.createPbr("neonMagenta", "#f43f8e", 0.20, 0.1, "#f43f8e", 0.2);
    this._neonAmberMat = this.createPbr("neonAmber", "#fbbf24", 0.20, 0.1, "#fbbf24", 0.2);

    this.createPbr("signRed", "#cf3038", 0.42, 0.1);
    this.createPbr("signBlue", "#1f6fb8", 0.42, 0.1);
    this.createPbr("signYellow", "#e8a800", 0.42, 0.1);
  }

  /**
   * Scales shared emissive intensities smoothly across sunset & night without creating materials.
   */
  public setNightFactor(nightFactor: number): void {
    const f = Math.max(0, Math.min(1, nightFactor));
    if (Math.abs(f - this._nightFactor) < 0.01) return;
    this._nightFactor = f;

    if (this._lampGlowMat) {
      this._lampGlowMat.emissiveColor.set(1.0, 0.87, 0.56);
      this._lampGlowMat.emissiveIntensity = 0.15 + f * 3.1;
    }
    if (this._lampGroundPoolMat) {
      this._lampGroundPoolMat.alpha = f * 0.22;
      this._lampGroundPoolMat.emissiveIntensity = 0.4 + f * 1.4;
    }
    if (this._neonCyanMat) {
      this._neonCyanMat.emissiveIntensity = 0.25 + f * 2.55;
    }
    if (this._neonMagentaMat) {
      this._neonMagentaMat.emissiveIntensity = 0.25 + f * 2.55;
    }
    if (this._neonAmberMat) {
      this._neonAmberMat.emissiveIntensity = 0.25 + f * 2.35;
    }
    if (this._glassStorefrontMat) {
      this._glassStorefrontMat.emissiveColor.set(0.32, 0.24, 0.14);
      this._glassStorefrontMat.emissiveIntensity = f * 0.72;
    }
    if (this._glassWindowMat) {
      this._glassWindowMat.emissiveColor.set(0.24, 0.20, 0.15);
      this._glassWindowMat.emissiveIntensity = f * 0.42;
    }
  }

  public getEstimatedTextureMemoryBytes(): number {
    return this._estimatedTextureBytes;
  }

  public getLoadedTextureCount(): number {
    return this._textures.length;
  }

  public get(name: string): PBRMaterial {
    const mat = this._materials.get(name);
    if (!mat) {
      console.warn(`[MaterialLibrary] Material '${name}' not found. Falling back to 'concrete'.`);
      return this._materials.get("concrete")!;
    }
    return mat;
  }

  public dispose(): void {
    for (const tex of this._textures) {
      tex.dispose();
    }
    this._textures.length = 0;
    this._estimatedTextureBytes = 0;
    for (const mat of this._materials.values()) {
      mat.dispose();
    }
    this._materials.clear();
  }
}
