import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { MaterialLibrary } from "../environment/materials/MaterialLibrary";
import { VehicleConfig, WheelRuntimeState } from "./VehicleTypes";

export interface WheelVisualNode {
  readonly steerPivot: TransformNode;
  readonly spinNode: TransformNode;
}

/**
 * Original 1980s retro-coastal fastback coupe with sculpted fenders, raked windshield,
 * rear louvres, dual chrome exhausts, quad round headlights, and dynamic brake/reverse/headlight
 * emissive states matching the calibrated Havok chassis and wheel anchors.
 */
export class VehicleModel {
  readonly visualRoot: TransformNode;
  readonly wheels: WheelVisualNode[] = [];
  private readonly _meshes: Mesh[] = [];
  private readonly _ownedMaterials: PBRMaterial[] = [];

  private readonly _headlightMat: PBRMaterial;
  private readonly _taillightMat: PBRMaterial;
  private readonly _reverseLightMat: PBRMaterial;
  private _lastHeadlights = false;
  private _lastBraking = false;
  private _lastReversing = false;

  constructor(
    scene: Scene,
    parent: TransformNode,
    materials: MaterialLibrary,
    config: VehicleConfig
  ) {
    this.visualRoot = new TransformNode("vehicle_visual_root", scene);
    this.visualRoot.parent = parent;

    const paintMat = this.createOwnedMaterial(scene, "veh_paint_coral", "#e05344", 0.24, 0.42);
    const roofStripeMat = this.createOwnedMaterial(scene, "veh_paint_cream", "#f2ead7", 0.26, 0.25);
    const tireMat = this.createOwnedMaterial(scene, "veh_tire_rubber", "#16181c", 0.88, 0.02);
    this._headlightMat = this.createOwnedMaterial(
      scene,
      "veh_headlight",
      "#fff8dc",
      0.12,
      0.1,
      "#fff0b3",
      0.35
    );
    this._taillightMat = this.createOwnedMaterial(
      scene,
      "veh_taillight",
      "#991b1b",
      0.18,
      0.1,
      "#ef4444",
      0.35
    );
    this._reverseLightMat = this.createOwnedMaterial(
      scene,
      "veh_reverselight",
      "#cbd5e1",
      0.18,
      0.1,
      "#ffffff",
      0.05
    );

    const chromeMat = materials.get("metalChrome");
    const darkMetalMat = materials.get("metalDark");
    const glassMat = materials.get("glass");
    const trimDarkMat = materials.get("trimDark");

    const bodyMeshes: Mesh[] = [];
    const stripeMeshes: Mesh[] = [];
    const darkTrimMeshes: Mesh[] = [];
    const chromeMeshes: Mesh[] = [];
    const glassMeshes: Mesh[] = [];

    // 1. Sculpted Main Chassis & Tapered Hood (+Z forward)
    const lowerCore = MeshBuilder.CreateBox(
      "veh_lower_core",
      { width: 1.76, height: 0.44, depth: 3.92 },
      scene
    );
    lowerCore.position.set(0, 0.04, 0);
    bodyMeshes.push(lowerCore);

    // Wedge sloped front nose + dual hood intake vents
    const frontNose = MeshBuilder.CreateBox(
      "veh_front_nose",
      { width: 1.66, height: 0.34, depth: 0.56 },
      scene
    );
    frontNose.position.set(0, -0.02, 1.88);
    frontNose.rotation.x = 0.14;
    bodyMeshes.push(frontNose);

    const hoodSlope = MeshBuilder.CreateBox(
      "veh_hood_slope",
      { width: 1.48, height: 0.09, depth: 1.46 },
      scene
    );
    hoodSlope.position.set(0, 0.26, 1.24);
    hoodSlope.rotation.x = 0.07;
    bodyMeshes.push(hoodSlope);

    const hoodVent = MeshBuilder.CreateBox(
      "veh_hood_vent",
      { width: 0.68, height: 0.05, depth: 0.44 },
      scene
    );
    hoodVent.position.set(0, 0.30, 1.04);
    darkTrimMeshes.push(hoodVent);

    // Sculpted rear quarter shoulders & deck spoiler lip
    const rearDeck = MeshBuilder.CreateBox(
      "veh_rear_deck",
      { width: 1.60, height: 0.09, depth: 0.96 },
      scene
    );
    rearDeck.position.set(0, 0.27, -1.52);
    bodyMeshes.push(rearDeck);

    const ducktailSpoiler = MeshBuilder.CreateBox(
      "veh_spoiler_lip",
      { width: 1.56, height: 0.11, depth: 0.14 },
      scene
    );
    ducktailSpoiler.position.set(0, 0.34, -2.02);
    ducktailSpoiler.rotation.x = -0.35;
    bodyMeshes.push(ducktailSpoiler);

    // Retro racing accent stripe down hood and trunk
    const hoodStripe = MeshBuilder.CreateBox(
      "veh_stripe_hood",
      { width: 0.26, height: 0.02, depth: 1.38 },
      scene
    );
    hoodStripe.position.set(0, 0.305, 1.24);
    hoodStripe.rotation.x = 0.07;
    stripeMeshes.push(hoodStripe);

    const trunkStripe = MeshBuilder.CreateBox(
      "veh_stripe_trunk",
      { width: 0.26, height: 0.02, depth: 0.84 },
      scene
    );
    trunkStripe.position.set(0, 0.32, -1.52);
    stripeMeshes.push(trunkStripe);

    // 2. Fastback Roofline & A/B/C Pillars
    const cabinRoof = MeshBuilder.CreateBox(
      "veh_cabin_roof",
      { width: 1.44, height: 0.12, depth: 1.46 },
      scene
    );
    cabinRoof.position.set(0, 0.68, -0.18);
    bodyMeshes.push(cabinRoof);

    const roofCap = MeshBuilder.CreateBox(
      "veh_roof_stripe",
      { width: 1.34, height: 0.03, depth: 1.36 },
      scene
    );
    roofCap.position.set(0, 0.745, -0.18);
    stripeMeshes.push(roofCap);

    // Raked A-pillars & B-pillars
    for (const sideX of [-0.68, 0.68]) {
      const aPillar = MeshBuilder.CreateBox(
        `veh_apillar_${sideX}`,
        { width: 0.07, height: 0.44, depth: 0.09 },
        scene
      );
      aPillar.position.set(sideX, 0.48, 0.72);
      aPillar.rotation.x = -0.52;
      bodyMeshes.push(aPillar);

      const bPillar = MeshBuilder.CreateBox(
        `veh_bpillar_${sideX}`,
        { width: 0.08, height: 0.42, depth: 0.14 },
        scene
      );
      bPillar.position.set(sideX, 0.48, -0.22);
      bodyMeshes.push(bPillar);

      const cPillar = MeshBuilder.CreateBox(
        `veh_cpillar_${sideX}`,
        { width: 0.09, height: 0.48, depth: 0.16 },
        scene
      );
      cPillar.position.set(sideX, 0.47, -1.16);
      cPillar.rotation.x = 0.76;
      bodyMeshes.push(cPillar);

      // Door handle + Side Mirror
      const mirrorStem = MeshBuilder.CreateBox(
        `veh_mirror_${sideX}`,
        { width: 0.14, height: 0.09, depth: 0.10 },
        scene
      );
      mirrorStem.position.set(Math.sign(sideX) * 0.92, 0.34, 0.48);
      chromeMeshes.push(mirrorStem);
    }

    // 3. Raked Windshield, Fastback Window + Rear Louvres & Side Glass
    const windshield = MeshBuilder.CreateBox(
      "veh_windshield",
      { width: 1.34, height: 0.40, depth: 0.06 },
      scene
    );
    windshield.position.set(0, 0.49, 0.72);
    windshield.rotation.x = -0.54;
    glassMeshes.push(windshield);

    const rearWindow = MeshBuilder.CreateBox(
      "veh_rear_window",
      { width: 1.32, height: 0.44, depth: 0.06 },
      scene
    );
    rearWindow.position.set(0, 0.48, -1.14);
    rearWindow.rotation.x = 0.76;
    glassMeshes.push(rearWindow);

    // Classic 80s rear window louvers
    for (let lv = 0; lv < 3; lv++) {
      const slat = MeshBuilder.CreateBox(
        `veh_louvre_${lv}`,
        { width: 1.24, height: 0.03, depth: 0.11 },
        scene
      );
      slat.position.set(0, 0.60 - lv * 0.10, -0.96 - lv * 0.13);
      darkTrimMeshes.push(slat);
    }

    for (const sideX of [-0.71, 0.71]) {
      const sideGlass = MeshBuilder.CreateBox(
        `veh_side_glass_${sideX}`,
        { width: 0.05, height: 0.34, depth: 1.48 },
        scene
      );
      sideGlass.position.set(sideX, 0.49, -0.18);
      glassMeshes.push(sideGlass);
    }

    // 4. Chrome Bumpers, Recessed Grille, Dual Exhausts & Fender Flares
    const frontBumper = MeshBuilder.CreateBox(
      "veh_bumper_f",
      { width: 1.80, height: 0.12, depth: 0.16 },
      scene
    );
    frontBumper.position.set(0, -0.14, 2.13);
    chromeMeshes.push(frontBumper);

    const rearBumper = MeshBuilder.CreateBox(
      "veh_bumper_r",
      { width: 1.80, height: 0.13, depth: 0.16 },
      scene
    );
    rearBumper.position.set(0, -0.14, -2.11);
    chromeMeshes.push(rearBumper);

    const grille = MeshBuilder.CreateBox(
      "veh_grille",
      { width: 0.88, height: 0.15, depth: 0.06 },
      scene
    );
    grille.position.set(0, 0.02, 2.13);
    darkTrimMeshes.push(grille);

    const rearFasciaPanel = MeshBuilder.CreateBox(
      "veh_rear_fascia",
      { width: 1.66, height: 0.16, depth: 0.06 },
      scene
    );
    rearFasciaPanel.position.set(0, 0.08, -2.02);
    darkTrimMeshes.push(rearFasciaPanel);

    for (const exSide of [-0.52, -0.40, 0.40, 0.52]) {
      const pipe = MeshBuilder.CreateCylinder(
        `veh_exhaust_${exSide}`,
        { height: 0.18, diameter: 0.075, tessellation: 8 },
        scene
      );
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(exSide, -0.20, -2.08);
      chromeMeshes.push(pipe);
    }

    for (const w of config.wheels) {
      const signX = Math.sign(w.localAnchor.x);
      const flare = MeshBuilder.CreateBox(
        `veh_flare_${w.id}`,
        { width: 0.12, height: 0.09, depth: 0.82 },
        scene
      );
      flare.position.set(signX * 0.89, 0.21, w.localAnchor.z);
      bodyMeshes.push(flare);
    }

    for (const sideX of [-0.90, 0.90]) {
      const rubStrip = MeshBuilder.CreateBox(
        `veh_strip_${sideX}`,
        { width: 0.04, height: 0.05, depth: 1.82 },
        scene
      );
      rubStrip.position.set(sideX, 0.0, 0);
      darkTrimMeshes.push(rubStrip);
    }

    this.mergeAndAttach(bodyMeshes, "veh_body_merged", paintMat);
    this.mergeAndAttach(stripeMeshes, "veh_stripe_merged", roofStripeMat);
    this.mergeAndAttach(darkTrimMeshes, "veh_trim_merged", trimDarkMat);
    this.mergeAndAttach(chromeMeshes, "veh_chrome_merged", chromeMat);
    this.mergeAndAttach(glassMeshes, "veh_glass_merged", glassMat);

    // 5. Quad Round Headlights (+Z), Rear Taillight Bars (-Z) & Reverse Lamps
    const hlMeshes: Mesh[] = [];
    for (const hx of [-0.68, -0.52, 0.52, 0.68]) {
      const lamp = MeshBuilder.CreateCylinder(
        `veh_hl_${hx}`,
        { height: 0.06, diameter: 0.125, tessellation: 10 },
        scene
      );
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(hx, 0.04, 2.19);
      hlMeshes.push(lamp);
    }
    this.mergeAndAttach(hlMeshes, "veh_headlights_merged", this._headlightMat);

    const tlMeshes: Mesh[] = [];
    for (const tx of [-0.62, 0.62]) {
      const bar = MeshBuilder.CreateBox(
        `veh_tl_${tx}`,
        { width: 0.36, height: 0.11, depth: 0.05 },
        scene
      );
      bar.position.set(tx, 0.09, -2.07);
      tlMeshes.push(bar);
    }
    this.mergeAndAttach(tlMeshes, "veh_taillights_merged", this._taillightMat);

    const revMeshes: Mesh[] = [];
    for (const rx of [-0.24, 0.24]) {
      const rev = MeshBuilder.CreateBox(
        `veh_rev_${rx}`,
        { width: 0.16, height: 0.08, depth: 0.05 },
        scene
      );
      rev.position.set(rx, 0.09, -2.07);
      revMeshes.push(rev);
    }
    this.mergeAndAttach(revMeshes, "veh_reverselights_merged", this._reverseLightMat);

    // 6. Four Sculpted Wheels & Chrome Alloy Rims
    for (const w of config.wheels) {
      const steerPivot = new TransformNode(`veh_wheel_steer_${w.id}`, scene);
      steerPivot.parent = this.visualRoot;
      steerPivot.position.copyFrom(w.localAnchor);

      const spinNode = new TransformNode(`veh_wheel_spin_${w.id}`, scene);
      spinNode.parent = steerPivot;
      spinNode.position.set(0, -config.suspensionRestLength * 0.65, 0);

      const tire = MeshBuilder.CreateCylinder(
        `veh_tire_${w.id}`,
        {
          height: config.wheelWidth,
          diameter: config.wheelRadius * 2,
          tessellation: 18,
        },
        scene
      );
      tire.rotation.z = Math.PI / 2;
      tire.material = tireMat;
      tire.parent = spinNode;
      this._meshes.push(tire);

      const rim = MeshBuilder.CreateCylinder(
        `veh_rim_${w.id}`,
        {
          height: config.wheelWidth + 0.02,
          diameter: config.wheelRadius * 1.24,
          tessellation: 12,
        },
        scene
      );
      rim.rotation.z = Math.PI / 2;
      rim.material = chromeMat;
      rim.parent = spinNode;
      this._meshes.push(rim);

      const centerCap = MeshBuilder.CreateCylinder(
        `veh_cap_${w.id}`,
        {
          height: config.wheelWidth + 0.04,
          diameter: config.wheelRadius * 0.42,
          tessellation: 10,
        },
        scene
      );
      centerCap.rotation.z = Math.PI / 2;
      centerCap.material = darkMetalMat;
      centerCap.parent = spinNode;
      this._meshes.push(centerCap);

      this.wheels.push({ steerPivot, spinNode });
    }
  }

  private createOwnedMaterial(
    scene: Scene,
    name: string,
    albedoHex: string,
    roughness: number,
    metallic: number,
    emissiveHex?: string,
    emissiveIntensity = 0
  ): PBRMaterial {
    const mat = new PBRMaterial(`mat_${name}`, scene);
    mat.albedoColor = Color3.FromHexString(albedoHex);
    mat.roughness = roughness;
    mat.metallic = metallic;
    mat.maxSimultaneousLights = 6;
    if (emissiveHex && emissiveIntensity > 0) {
      mat.emissiveColor = Color3.FromHexString(emissiveHex);
      mat.emissiveIntensity = emissiveIntensity;
    }
    this._ownedMaterials.push(mat);
    return mat;
  }

  private mergeAndAttach(meshes: Mesh[], name: string, mat: PBRMaterial): void {
    if (meshes.length === 0) return;
    const merged =
      meshes.length === 1
        ? meshes[0]!
        : Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
    if (merged) {
      merged.name = name;
      merged.material = mat;
      merged.parent = this.visualRoot;
      this._meshes.push(merged);
    }
  }

  public getShadowCasterMeshes(): readonly Mesh[] {
    return this._meshes;
  }

  public updateLights(headlightsOn: boolean, isBraking: boolean, isReversing: boolean): void {
    const headlightsChanged = headlightsOn !== this._lastHeadlights;
    if (headlightsChanged) {
      this._lastHeadlights = headlightsOn;
      this._headlightMat.emissiveIntensity = headlightsOn ? 4.8 : 0.25;
    }
    if (isBraking !== this._lastBraking || headlightsChanged) {
      this._lastBraking = isBraking;
      this._taillightMat.emissiveIntensity = isBraking ? 3.8 : headlightsOn ? 1.45 : 0.35;
    }
    if (isReversing !== this._lastReversing) {
      this._lastReversing = isReversing;
      this._reverseLightMat.emissiveIntensity = isReversing ? 3.2 : 0.05;
    }
  }

  public syncWheels(wheelStates: readonly WheelRuntimeState[]): void {
    for (let i = 0; i < this.wheels.length; i++) {
      const visual = this.wheels[i]!;
      const state = wheelStates[i];
      if (!state) continue;
      visual.steerPivot.rotation.y = state.steerAngle;
      visual.spinNode.position.y = -state.suspensionLength;
      visual.spinNode.rotation.x = state.spinAngle;
    }
  }

  public dispose(): void {
    for (const mesh of this._meshes) {
      mesh.dispose(false, true);
    }
    this._meshes.length = 0;

    for (const mat of this._ownedMaterials) {
      mat.dispose();
    }
    this._ownedMaterials.length = 0;

    for (const w of this.wheels) {
      w.spinNode.dispose();
      w.steerPivot.dispose();
    }
    this.wheels.length = 0;

    this.visualRoot.dispose();
  }
}
