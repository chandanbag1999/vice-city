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
 * Original retro-inspired coastal passenger coupe built with lightweight procedural geometry.
 * Uses shared materials from MaterialLibrary where possible and keeps visuals replaceable by GLB assets.
 * Coordinate convention: +Y Up, +Z Forward, +X Right.
 */
export class VehicleModel {
  readonly visualRoot: TransformNode;
  readonly wheels: WheelVisualNode[] = [];
  private readonly _meshes: Mesh[] = [];
  private readonly _ownedMaterials: PBRMaterial[] = [];

  constructor(
    scene: Scene,
    parent: TransformNode,
    materials: MaterialLibrary,
    config: VehicleConfig
  ) {
    this.visualRoot = new TransformNode("vehicle_visual_root", scene);
    this.visualRoot.parent = parent;

    const paintMat = this.createOwnedMaterial(scene, "veh_paint_coral", "#d94e41", 0.28, 0.35);
    const tireMat = this.createOwnedMaterial(scene, "veh_tire_rubber", "#16181c", 0.88, 0.02);
    const headlightMat = this.createOwnedMaterial(
      scene,
      "veh_headlight",
      "#fff8dc",
      0.15,
      0.1,
      "#fff1b8",
      2.2
    );
    const taillightMat = this.createOwnedMaterial(
      scene,
      "veh_taillight",
      "#b91c1c",
      0.2,
      0.1,
      "#ef4444",
      1.6
    );

    const chromeMat = materials.get("metalChrome");
    const darkMetalMat = materials.get("metalDark");
    const glassMat = materials.get("glass");
    const trimDarkMat = materials.get("trimDark");

    const bodyMeshes: Mesh[] = [];
    const darkTrimMeshes: Mesh[] = [];
    const chromeMeshes: Mesh[] = [];
    const glassMeshes: Mesh[] = [];

    // 1. Lower Main Body & Hood/Trunk Profile (+Z forward)
    const lowerBody = MeshBuilder.CreateBox(
      "veh_lower_body",
      { width: 1.78, height: 0.48, depth: 4.12 },
      scene
    );
    lowerBody.position.set(0, 0.05, 0);
    bodyMeshes.push(lowerBody);

    // Subtle hood power bulge
    const hoodCap = MeshBuilder.CreateBox(
      "veh_hood_cap",
      { width: 1.48, height: 0.08, depth: 1.32 },
      scene
    );
    hoodCap.position.set(0, 0.30, 1.32);
    bodyMeshes.push(hoodCap);

    // Subtle rear deck lid
    const trunkDeck = MeshBuilder.CreateBox(
      "veh_trunk_deck",
      { width: 1.56, height: 0.06, depth: 0.92 },
      scene
    );
    trunkDeck.position.set(0, 0.29, -1.52);
    bodyMeshes.push(trunkDeck);

    // 2. Passenger Cabin Roof & Pillars
    const cabinRoof = MeshBuilder.CreateBox(
      "veh_cabin",
      { width: 1.50, height: 0.44, depth: 1.98 },
      scene
    );
    cabinRoof.position.set(0, 0.50, -0.15);
    bodyMeshes.push(cabinRoof);

    // 3. Windshield (+Z), Rear Window (-Z), and Side Windows
    const windshield = MeshBuilder.CreateBox(
      "veh_windshield",
      { width: 1.40, height: 0.34, depth: 0.08 },
      scene
    );
    windshield.position.set(0, 0.47, 0.84);
    windshield.rotation.x = -0.35;
    glassMeshes.push(windshield);

    const rearWindow = MeshBuilder.CreateBox(
      "veh_rear_window",
      { width: 1.38, height: 0.32, depth: 0.08 },
      scene
    );
    rearWindow.position.set(0, 0.48, -1.14);
    rearWindow.rotation.x = 0.38;
    glassMeshes.push(rearWindow);

    const leftWindow = MeshBuilder.CreateBox(
      "veh_side_win_l",
      { width: 0.06, height: 0.30, depth: 1.66 },
      scene
    );
    leftWindow.position.set(-0.74, 0.49, -0.15);
    glassMeshes.push(leftWindow);

    const rightWindow = MeshBuilder.CreateBox(
      "veh_side_win_r",
      { width: 0.06, height: 0.30, depth: 1.66 },
      scene
    );
    rightWindow.position.set(0.74, 0.49, -0.15);
    glassMeshes.push(rightWindow);

    // 4. Front & Rear Chrome Bumpers + Front Grille
    const frontBumper = MeshBuilder.CreateBox(
      "veh_bumper_f",
      { width: 1.82, height: 0.14, depth: 0.14 },
      scene
    );
    frontBumper.position.set(0, -0.12, 2.09);
    chromeMeshes.push(frontBumper);

    const rearBumper = MeshBuilder.CreateBox(
      "veh_bumper_r",
      { width: 1.82, height: 0.14, depth: 0.14 },
      scene
    );
    rearBumper.position.set(0, -0.12, -2.09);
    chromeMeshes.push(rearBumper);

    const grille = MeshBuilder.CreateBox(
      "veh_grille",
      { width: 0.92, height: 0.18, depth: 0.05 },
      scene
    );
    grille.position.set(0, 0.06, 2.06);
    darkTrimMeshes.push(grille);

    // 5. Simple Wheel Arch Flares + Side Rub Strips
    for (const w of config.wheels) {
      const signX = Math.sign(w.localAnchor.x);
      const archTop = MeshBuilder.CreateBox(
        `veh_arch_${w.id}`,
        { width: 0.10, height: 0.08, depth: 0.78 },
        scene
      );
      archTop.position.set(signX * 0.88, 0.22, w.localAnchor.z);
      darkTrimMeshes.push(archTop);
    }

    const leftStrip = MeshBuilder.CreateBox(
      "veh_strip_l",
      { width: 0.04, height: 0.06, depth: 1.80 },
      scene
    );
    leftStrip.position.set(-0.90, 0.02, 0);
    darkTrimMeshes.push(leftStrip);

    const rightStrip = MeshBuilder.CreateBox(
      "veh_strip_r",
      { width: 0.04, height: 0.06, depth: 1.80 },
      scene
    );
    rightStrip.position.set(0.90, 0.02, 0);
    darkTrimMeshes.push(rightStrip);

    // Merge static sub-parts by shared material to keep vehicle draw calls minimal (6 meshes for body)
    this.mergeAndAttach(bodyMeshes, "veh_body_merged", paintMat);
    this.mergeAndAttach(darkTrimMeshes, "veh_trim_merged", trimDarkMat);
    this.mergeAndAttach(chromeMeshes, "veh_chrome_merged", chromeMat);
    this.mergeAndAttach(glassMeshes, "veh_glass_merged", glassMat);

    // 6. Headlights (+Z) and Tail lights (-Z)
    const hlMeshes: Mesh[] = [];
    const tlMeshes: Mesh[] = [];
    for (const sideX of [-0.66, 0.66]) {
      const hl = MeshBuilder.CreateBox(
        `veh_hl_${sideX}`,
        { width: 0.26, height: 0.14, depth: 0.06 },
        scene
      );
      hl.position.set(sideX, 0.10, 2.06);
      hlMeshes.push(hl);

      const tl = MeshBuilder.CreateBox(
        `veh_tl_${sideX}`,
        { width: 0.30, height: 0.12, depth: 0.06 },
        scene
      );
      tl.position.set(sideX, 0.12, -2.06);
      tlMeshes.push(tl);
    }
    this.mergeAndAttach(hlMeshes, "veh_headlights_merged", headlightMat);
    this.mergeAndAttach(tlMeshes, "veh_taillights_merged", taillightMat);

    // 7. Four Visual Wheels (SteerPivot -> SpinNode -> Tire + Alloy Rim)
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
          tessellation: 16,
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
          diameter: config.wheelRadius * 1.15,
          tessellation: 12,
        },
        scene
      );
      rim.rotation.z = Math.PI / 2;
      rim.material = w.isDriven ? chromeMat : darkMetalMat;
      rim.parent = spinNode;
      this._meshes.push(rim);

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
