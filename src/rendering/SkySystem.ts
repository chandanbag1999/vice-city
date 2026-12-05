import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { AtmosphereController } from "./AtmosphereController";

/**
 * Lightweight atmospheric sky dome using a 1x64 RawTexture gradient + solar/lunar disc
 * and thin-instanced star field. Works identically on WebGPU & WebGL 2 with zero custom shader risk.
 */
export class SkySystem {
  private readonly _root: TransformNode;
  private readonly _domeMesh: Mesh;
  private readonly _domeMat: StandardMaterial;
  private readonly _gradientTex: RawTexture;
  private readonly _pixels = new Uint8Array(64 * 4);
  private readonly _sunDisc: Mesh;
  private readonly _sunMat: StandardMaterial;
  private readonly _starMesh: Mesh;
  private readonly _starMat: StandardMaterial;

  private _lastHash = "";
  private _disposed = false;

  constructor(scene: Scene) {
    this._root = new TransformNode("sky_system_root", scene);

    this._gradientTex = new RawTexture(
      this._pixels,
      1,
      64,
      Constants.TEXTUREFORMAT_RGBA,
      scene,
      false,
      false,
      Texture.BILINEAR_SAMPLINGMODE
    );
    this._gradientTex.wrapU = Texture.CLAMP_ADDRESSMODE;
    this._gradientTex.wrapV = Texture.CLAMP_ADDRESSMODE;

    this._domeMat = new StandardMaterial("sky_dome_mat", scene);
    this._domeMat.disableLighting = true;
    this._domeMat.emissiveTexture = this._gradientTex;
    this._domeMat.emissiveColor = Color3.Black();
    this._domeMat.diffuseColor = Color3.Black();
    this._domeMat.specularColor = Color3.Black();
    this._domeMat.backFaceCulling = false;
    this._domeMat.fogEnabled = false;

    this._domeMesh = MeshBuilder.CreateSphere(
      "sky_dome_mesh",
      { diameter: 280, segments: 12, sideOrientation: Mesh.BACKSIDE },
      scene
    );
    this._domeMesh.material = this._domeMat;
    this._domeMesh.isPickable = false;
    this._domeMesh.applyFog = false;
    this._domeMesh.infiniteDistance = true;
    this._domeMesh.parent = this._root;

    // Soft glowing sun / moon disc aligned with skySunDirection
    this._sunMat = new StandardMaterial("sky_disc_mat", scene);
    this._sunMat.disableLighting = true;
    this._sunMat.emissiveColor = new Color3(1.0, 0.94, 0.80);
    this._sunMat.fogEnabled = false;

    this._sunDisc = MeshBuilder.CreateDisc(
      "sky_solar_disc",
      { radius: 7.5, tessellation: 16 },
      scene
    );
    this._sunDisc.material = this._sunMat;
    this._sunDisc.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this._sunDisc.isPickable = false;
    this._sunDisc.applyFog = false;
    this._sunDisc.infiniteDistance = true;
    this._sunDisc.parent = this._root;

    // Thin-instanced lightweight star field (1 draw call, visible only dusk..night)
    this._starMat = new StandardMaterial("sky_star_mat", scene);
    this._starMat.disableLighting = true;
    this._starMat.emissiveColor = new Color3(0.88, 0.93, 1.0);
    this._starMat.fogEnabled = false;
    this._starMat.alpha = 0;

    this._starMesh = MeshBuilder.CreateBox("sky_stars", { size: 0.95 }, scene);
    this._starMesh.material = this._starMat;
    this._starMesh.isPickable = false;
    this._starMesh.applyFog = false;
    this._starMesh.infiniteDistance = true;
    this._starMesh.isVisible = false;
    this._starMesh.parent = this._root;
    this.populateStars();
  }

  private populateStars(): void {
    const count = 64;
    const buffer = new Float32Array(count * 16);
    const pos = new Vector3();
    const scale = new Vector3(1, 1, 1);
    const rot = Quaternion.Identity();
    const mat = new Matrix();
    let seed = 13379;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      const theta = rand() * Math.PI * 2;
      const elev = 0.22 + rand() * 0.72; // Keep stars comfortably above horizon
      const cosE = Math.cos(elev * Math.PI * 0.5);
      const sinE = Math.sin(elev * Math.PI * 0.5);
      const r = 132;
      pos.set(Math.cos(theta) * cosE * r, sinE * r, Math.sin(theta) * cosE * r);
      const s = 0.48 + rand() * 0.55;
      scale.set(s, s, s);
      Matrix.ComposeToRef(scale, rot, pos, mat);
      mat.copyToArray(buffer, i * 16);
    }
    this._starMesh.thinInstanceSetBuffer("matrix", buffer, 16, true);
    this._starMesh.thinInstanceRefreshBoundingInfo();
  }

  public update(atmo: AtmosphereController, skySunDir: Vector3, force = false): void {
    if (this._disposed) return;

    this._sunDisc.isVisible = skySunDir.y > -0.10;
    this._sunDisc.position.copyFrom(skySunDir).scaleInPlace(125);
    this._sunMat.emissiveColor.copyFrom(atmo.sunDiscColor);

    const starVis = atmo.starIntensity > 0.04;
    this._starMesh.isVisible = starVis;
    if (starVis) {
      this._starMat.alpha = Math.min(0.95, atmo.starIntensity);
    }

    // Re-upload 256-byte RawTexture only when sky color changes quantifiably (~0.015 steps)
    const hash =
      `${Math.round(atmo.skyZenith.r * 64)},${Math.round(atmo.skyZenith.g * 64)},` +
      `${Math.round(atmo.skyHorizon.r * 64)},${Math.round(atmo.skyHorizon.g * 64)},` +
      `${Math.round(atmo.skyHorizon.b * 64)},${Math.round(atmo.skyMid.r * 64)}`;
    if (!force && hash === this._lastHash) return;
    this._lastHash = hash;

    const zen = atmo.skyZenith;
    const mid = atmo.skyMid;
    const hor = atmo.skyHorizon;
    const px = this._pixels;

    for (let y = 0; y < 64; y++) {
      // RawTexture invertY=false + CreateSphere V: y=0 sits at south pole (-Y), y=63 at zenith (+Y)
      const vNorm = 1 - y / 63;
      let r = hor.r;
      let g = hor.g;
      let b = hor.b;

      if (vNorm < 0.25) {
        const k = vNorm / 0.25;
        r = zen.r + (mid.r - zen.r) * k;
        g = zen.g + (mid.g - zen.g) * k;
        b = zen.b + (mid.b - zen.b) * k;
      } else if (vNorm < 0.50) {
        const k = (vNorm - 0.25) / 0.25;
        r = mid.r + (hor.r - mid.r) * k;
        g = mid.g + (hor.g - mid.g) * k;
        b = mid.b + (hor.b - mid.b) * k;
      } else {
        // Below horizon mirrors horizon darkened smoothly to prevent bottom seams
        const k = Math.min(1, (vNorm - 0.50) / 0.50);
        const shade = 1 - k * 0.55;
        r = hor.r * shade;
        g = hor.g * shade;
        b = hor.b * shade;
      }

      const idx = y * 4;
      px[idx] = Math.max(0, Math.min(255, Math.round(r * 255)));
      px[idx + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
      px[idx + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
      px[idx + 3] = 255;
    }

    this._gradientTex.update(this._pixels);
  }

  public dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this._starMesh.dispose(false, true);
    this._starMat.dispose();
    this._sunDisc.dispose(false, true);
    this._sunMat.dispose();
    this._domeMesh.dispose(false, true);
    this._domeMat.dispose();
    this._gradientTex.dispose();
    this._root.dispose();
  }
}
