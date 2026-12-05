import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/instancedMesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { PEDESTRIAN_PANTS_HEXES, PEDESTRIAN_SHIRT_HEXES } from "./PedestrianConfig";
import { PedestrianState } from "./PedestrianState";

/**
 * Shared procedural pedestrian geometry templates & material palette so all pooled pedestrians
 * reuse a single set of vertex buffers and materials without per-agent GPU allocations.
 */
export class PedestrianVisualTemplates {
  private readonly _materials: PBRMaterial[] = [];
  private readonly _torsoTemplates: Mesh[] = [];
  private readonly _legsTemplates: Mesh[] = [];
  private readonly _headTemplate: Mesh;
  private readonly _hairTemplate: Mesh;
  private readonly _armTemplate: Mesh;
  private readonly _shoeTemplate: Mesh;

  constructor(scene: Scene) {
    const skinMat = this.makeMat(scene, "ped_skin", "#cfa080", 0.72, 0.0);
    const hairMat = this.makeMat(scene, "ped_hair", "#26201a", 0.82, 0.0);
    const shoeMat = this.makeMat(scene, "ped_shoe", "#e2e8f0", 0.50, 0.08);
    const shirtMats = PEDESTRIAN_SHIRT_HEXES.map((hex, i) =>
      this.makeMat(scene, `ped_shirt_${i}`, hex, 0.68, 0.04)
    );
    const pantsMats = PEDESTRIAN_PANTS_HEXES.map((hex, i) =>
      this.makeMat(scene, `ped_pants_${i}`, hex, 0.76, 0.04)
    );

    const baseTorso = MeshBuilder.CreateCylinder(
      "ped_tpl_torso",
      { height: 0.52, diameterTop: 0.44, diameterBottom: 0.36, tessellation: 8 },
      scene
    );
    baseTorso.scaling.set(1.02, 1.0, 0.56);
    baseTorso.isVisible = false;
    baseTorso.isPickable = false;
    for (let i = 0; i < shirtMats.length; i++) {
      const m = i === 0 ? baseTorso : baseTorso.clone(`ped_tpl_torso_${i}`);
      m.material = shirtMats[i]!;
      m.isVisible = false;
      m.isPickable = false;
      this._torsoTemplates.push(m);
    }

    const baseLeg = MeshBuilder.CreateCylinder(
      "ped_tpl_leg",
      { height: 0.58, diameterTop: 0.16, diameterBottom: 0.13, tessellation: 8 },
      scene
    );
    baseLeg.isVisible = false;
    baseLeg.isPickable = false;
    for (let i = 0; i < pantsMats.length; i++) {
      const m = i === 0 ? baseLeg : baseLeg.clone(`ped_tpl_leg_${i}`);
      m.material = pantsMats[i]!;
      m.isVisible = false;
      m.isPickable = false;
      this._legsTemplates.push(m);
    }

    this._headTemplate = MeshBuilder.CreateCylinder(
      "ped_tpl_head",
      { height: 0.25, diameterTop: 0.24, diameterBottom: 0.19, tessellation: 8 },
      scene
    );
    this._headTemplate.material = skinMat;
    this._headTemplate.isVisible = false;
    this._headTemplate.isPickable = false;

    this._hairTemplate = MeshBuilder.CreateSphere(
      "ped_tpl_hair",
      { diameter: 0.25, segments: 5 },
      scene
    );
    this._hairTemplate.scaling.set(0.95, 0.70, 1.05);
    this._hairTemplate.material = hairMat;
    this._hairTemplate.isVisible = false;
    this._hairTemplate.isPickable = false;

    this._armTemplate = MeshBuilder.CreateCylinder(
      "ped_tpl_arm",
      { height: 0.48, diameterTop: 0.125, diameterBottom: 0.095, tessellation: 7 },
      scene
    );
    this._armTemplate.material = skinMat;
    this._armTemplate.isVisible = false;
    this._armTemplate.isPickable = false;

    this._shoeTemplate = MeshBuilder.CreateBox(
      "ped_tpl_shoe",
      { width: 0.13, height: 0.09, depth: 0.22 },
      scene
    );
    this._shoeTemplate.material = shoeMat;
    this._shoeTemplate.isVisible = false;
    this._shoeTemplate.isPickable = false;
  }

  private makeMat(
    scene: Scene,
    name: string,
    hex: string,
    roughness: number,
    metallic: number
  ): PBRMaterial {
    const mat = new PBRMaterial(`mat_${name}`, scene);
    mat.albedoColor = Color3.FromHexString(hex);
    mat.roughness = roughness;
    mat.metallic = metallic;
    mat.maxSimultaneousLights = 6;
    this._materials.push(mat);
    return mat;
  }

  public createInstanceSet(
    variantIndex: number,
    parent: TransformNode
  ): {
    leftArmPivot: TransformNode;
    rightArmPivot: TransformNode;
    leftLegPivot: TransformNode;
    rightLegPivot: TransformNode;
    instances: InstancedMesh[];
  } {
    const scene = parent.getScene();
    const shirtTpl = this._torsoTemplates[variantIndex % this._torsoTemplates.length]!;
    const pantsTpl = this._legsTemplates[variantIndex % this._legsTemplates.length]!;

    const torso = shirtTpl.createInstance(`ped_torso_${variantIndex}`);
    torso.position.set(0, 0.99, 0);
    torso.parent = parent;
    torso.isPickable = false;

    const head = this._headTemplate.createInstance(`ped_head_${variantIndex}`);
    head.position.set(0, 1.43, 0);
    head.parent = parent;
    head.isPickable = false;

    const hair = this._hairTemplate.createInstance(`ped_hair_${variantIndex}`);
    hair.position.set(0, 1.56, -0.01);
    hair.parent = parent;
    hair.isPickable = false;

    const leftArmPivot = new TransformNode(`ped_la_piv_${variantIndex}`, scene);
    leftArmPivot.position.set(-0.30, 1.24, 0);
    leftArmPivot.parent = parent;
    const leftArm = this._armTemplate.createInstance(`ped_la_${variantIndex}`);
    leftArm.position.set(0, -0.23, 0);
    leftArm.parent = leftArmPivot;
    leftArm.isPickable = false;

    const rightArmPivot = new TransformNode(`ped_ra_piv_${variantIndex}`, scene);
    rightArmPivot.position.set(0.30, 1.24, 0);
    rightArmPivot.parent = parent;
    const rightArm = this._armTemplate.createInstance(`ped_ra_${variantIndex}`);
    rightArm.position.set(0, -0.23, 0);
    rightArm.parent = rightArmPivot;
    rightArm.isPickable = false;

    const leftLegPivot = new TransformNode(`ped_ll_piv_${variantIndex}`, scene);
    leftLegPivot.position.set(-0.11, 0.66, 0);
    leftLegPivot.parent = parent;
    const leftLeg = pantsTpl.createInstance(`ped_ll_${variantIndex}`);
    leftLeg.position.set(0, -0.29, 0);
    leftLeg.parent = leftLegPivot;
    leftLeg.isPickable = false;
    const leftShoe = this._shoeTemplate.createInstance(`ped_ls_${variantIndex}`);
    leftShoe.position.set(0, -0.61, 0.04);
    leftShoe.parent = leftLegPivot;
    leftShoe.isPickable = false;

    const rightLegPivot = new TransformNode(`ped_rl_piv_${variantIndex}`, scene);
    rightLegPivot.position.set(0.11, 0.66, 0);
    rightLegPivot.parent = parent;
    const rightLeg = pantsTpl.createInstance(`ped_rl_${variantIndex}`);
    rightLeg.position.set(0, -0.29, 0);
    rightLeg.parent = rightLegPivot;
    rightLeg.isPickable = false;
    const rightShoe = this._shoeTemplate.createInstance(`ped_rs_${variantIndex}`);
    rightShoe.position.set(0, -0.61, 0.04);
    rightShoe.parent = rightLegPivot;
    rightShoe.isPickable = false;

    return {
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot,
      instances: [torso, head, hair, leftArm, rightArm, leftLeg, leftShoe, rightLeg, rightShoe],
    };
  }

  public dispose(): void {
    for (const m of this._torsoTemplates) m.dispose(false, true);
    this._torsoTemplates.length = 0;
    for (const m of this._legsTemplates) m.dispose(false, true);
    this._legsTemplates.length = 0;
    this._headTemplate.dispose(false, true);
    this._hairTemplate.dispose(false, true);
    this._armTemplate.dispose(false, true);
    this._shoeTemplate.dispose(false, true);
    for (const mat of this._materials) mat.dispose();
    this._materials.length = 0;
  }
}

/**
 * Animated limb rig for one pooled procedural pedestrian.
 */
export class PedestrianModel {
  readonly visualNode: TransformNode;
  private readonly _leftArmPivot: TransformNode;
  private readonly _rightArmPivot: TransformNode;
  private readonly _leftLegPivot: TransformNode;
  private readonly _rightLegPivot: TransformNode;
  private readonly _instances: InstancedMesh[];
  private _walkPhase = 0;

  constructor(
    scene: Scene,
    parent: TransformNode,
    templates: PedestrianVisualTemplates,
    variantIndex: number,
    heightScale: number
  ) {
    this.visualNode = new TransformNode(`ped_visual_${variantIndex}`, scene);
    this.visualNode.parent = parent;
    this.visualNode.scaling.set(heightScale, heightScale, heightScale);

    const rig = templates.createInstanceSet(variantIndex, this.visualNode);
    this._leftArmPivot = rig.leftArmPivot;
    this._rightArmPivot = rig.rightArmPivot;
    this._leftLegPivot = rig.leftLegPivot;
    this._rightLegPivot = rig.rightLegPivot;
    this._instances = rig.instances;
  }

  public updateAnimation(state: PedestrianState, speed: number, dt: number): void {
    if (state === "WALKING" || state === "CROSSING" || state === "AVOIDING_OBSTACLE") {
      this._walkPhase += dt * Math.max(0.8, speed) * 4.2;
      const swing = Math.sin(this._walkPhase) * 0.48;
      this._leftArmPivot.rotation.x = swing;
      this._rightArmPivot.rotation.x = -swing;
      this._leftLegPivot.rotation.x = -swing;
      this._rightLegPivot.rotation.x = swing;
    } else {
      const blend = Math.min(1, dt * 10);
      this._leftArmPivot.rotation.x += (0 - this._leftArmPivot.rotation.x) * blend;
      this._rightArmPivot.rotation.x += (0 - this._rightArmPivot.rotation.x) * blend;
      this._leftLegPivot.rotation.x += (0 - this._leftLegPivot.rotation.x) * blend;
      this._rightLegPivot.rotation.x += (0 - this._rightLegPivot.rotation.x) * blend;
    }
  }

  public dispose(): void {
    for (const inst of this._instances) inst.dispose();
    this._instances.length = 0;
    this._leftArmPivot.dispose();
    this._rightArmPivot.dispose();
    this._leftLegPivot.dispose();
    this._rightLegPivot.dispose();
    this.visualNode.dispose();
  }
}
