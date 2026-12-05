import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { PlayerMovementState } from "./PlayerState";

/**
 * Stylized low-poly original retro-coastal hero character (100% Original IP):
 * - Proportioned athletic silhouette with tapered chest, rolled linen sleeves, open resort collar,
 *   fitted belt, contoured chinos, two-tone sneakers, sculpted jaw/hair, and aviator sunglasses (+Z)
 * - Strictly preserves the 1.80m collider alignment, shoulder/hip pivots, and contra-lateral swing
 */
export class PlayerCharacter {
  private readonly _scene: Scene;
  private readonly _rootNode: TransformNode;
  private readonly _visualNode: TransformNode;

  private readonly _leftArmPivot: TransformNode;
  private readonly _rightArmPivot: TransformNode;
  private readonly _leftLegPivot: TransformNode;
  private readonly _rightLegPivot: TransformNode;

  private readonly _meshes: Mesh[] = [];
  private readonly _materials: PBRMaterial[] = [];

  private _walkCycle = 0;

  constructor(scene: Scene) {
    this._scene = scene;

    this._rootNode = new TransformNode("player_root", this._scene);
    this._visualNode = new TransformNode("player_visual", this._scene);
    this._visualNode.parent = this._rootNode;

    // Cohesive retro-coastal material palette (supports up to 6 scene lights)
    const shirtMat = this.createMaterial("char_shirt", "#1ba39c", 0.62, 0.04); // Coastal teal linen shirt
    const collarMat = this.createMaterial("char_collar", "#f4f1ea", 0.60, 0.02); // Crisp cream tee & trim
    const pantsMat = this.createMaterial("char_pants", "#232e3f", 0.74, 0.05); // Deep navy tailored trousers
    const beltMat = this.createMaterial("char_belt", "#3b2314", 0.45, 0.15); // Leather belt
    const buckleMat = this.createMaterial("char_buckle", "#eab308", 0.22, 0.88); // Gold buckle
    const skinMat = this.createMaterial("char_skin", "#db9e7a", 0.68, 0.0);
    const hairMat = this.createMaterial("char_hair", "#2b1d14", 0.78, 0.05);
    const visorMat = this.createMaterial("char_visor", "#10161e", 0.10, 0.92);
    const shoeMat = this.createMaterial("char_shoes", "#f8fafc", 0.45, 0.08);
    const soleMat = this.createMaterial("char_sole", "#94a3b8", 0.70, 0.05);

    // 1. Sculpted Upper Torso & Tapered Waist
    const chest = MeshBuilder.CreateCylinder(
      "char_chest",
      { height: 0.36, diameterTop: 0.50, diameterBottom: 0.42, tessellation: 10 },
      this._scene
    );
    chest.scaling.set(1.06, 1.0, 0.56);
    chest.position.set(0, 1.24, 0);
    chest.material = shirtMat;
    chest.parent = this._visualNode;
    this._meshes.push(chest);

    const waist = MeshBuilder.CreateCylinder(
      "char_waist",
      { height: 0.24, diameterTop: 0.42, diameterBottom: 0.38, tessellation: 10 },
      this._scene
    );
    waist.scaling.set(1.02, 1.0, 0.56);
    waist.position.set(0, 0.96, 0);
    waist.material = shirtMat;
    waist.parent = this._visualNode;
    this._meshes.push(waist);

    // Open V-collar & cream undershirt insert (+Z chest front)
    const undershirt = MeshBuilder.CreateBox(
      "char_undershirt",
      { width: 0.14, height: 0.26, depth: 0.04 },
      this._scene
    );
    undershirt.position.set(0, 1.28, 0.125);
    undershirt.material = collarMat;
    undershirt.parent = this._visualNode;
    this._meshes.push(undershirt);

    for (const side of [-1, 1]) {
      const lapel = MeshBuilder.CreateBox(
        `char_lapel_${side}`,
        { width: 0.09, height: 0.24, depth: 0.05 },
        this._scene
      );
      lapel.position.set(side * 0.10, 1.29, 0.125);
      lapel.rotation.z = side * -0.18;
      lapel.material = shirtMat;
      lapel.parent = this._visualNode;
      this._meshes.push(lapel);
    }

    // Belt + Gold Buckle + Pelvis
    const belt = MeshBuilder.CreateCylinder(
      "char_belt",
      { height: 0.07, diameter: 0.41, tessellation: 10 },
      this._scene
    );
    belt.scaling.set(1.02, 1.0, 0.60);
    belt.position.set(0, 0.85, 0);
    belt.material = beltMat;
    belt.parent = this._visualNode;
    this._meshes.push(belt);

    const buckle = MeshBuilder.CreateBox(
      "char_buckle",
      { width: 0.08, height: 0.06, depth: 0.03 },
      this._scene
    );
    buckle.position.set(0, 0.85, 0.128);
    buckle.material = buckleMat;
    buckle.parent = this._visualNode;
    this._meshes.push(buckle);

    const hips = MeshBuilder.CreateCylinder(
      "char_hips",
      { height: 0.16, diameterTop: 0.40, diameterBottom: 0.42, tessellation: 10 },
      this._scene
    );
    hips.scaling.set(1.02, 1.0, 0.60);
    hips.position.set(0, 0.76, 0);
    hips.material = pantsMat;
    hips.parent = this._visualNode;
    this._meshes.push(hips);

    // 2. Neck, Contoured Head, Styled Hair & Retro Aviators
    const neck = MeshBuilder.CreateCylinder(
      "char_neck",
      { height: 0.12, diameterTop: 0.13, diameterBottom: 0.15, tessellation: 10 },
      this._scene
    );
    neck.position.set(0, 1.47, 0);
    neck.material = skinMat;
    neck.parent = this._visualNode;
    this._meshes.push(neck);

    const head = MeshBuilder.CreateCylinder(
      "char_head",
      { height: 0.25, diameterTop: 0.25, diameterBottom: 0.20, tessellation: 10 },
      this._scene
    );
    head.scaling.set(0.92, 1.0, 1.05);
    head.position.set(0, 1.63, 0.01);
    head.material = skinMat;
    head.parent = this._visualNode;
    this._meshes.push(head);

    const cranium = MeshBuilder.CreateSphere(
      "char_cranium",
      { diameter: 0.24, segments: 6 },
      this._scene
    );
    cranium.scaling.set(0.95, 0.72, 1.06);
    cranium.position.set(0, 1.72, 0.0);
    cranium.material = hairMat;
    cranium.parent = this._visualNode;
    this._meshes.push(cranium);

    const pompadour = MeshBuilder.CreateBox(
      "char_hair_crest",
      { width: 0.20, height: 0.08, depth: 0.22 },
      this._scene
    );
    pompadour.position.set(0, 1.77, 0.03);
    pompadour.rotation.x = -0.14;
    pompadour.material = hairMat;
    pompadour.parent = this._visualNode;
    this._meshes.push(pompadour);

    const visor = MeshBuilder.CreateBox(
      "char_visor",
      { width: 0.21, height: 0.06, depth: 0.05 },
      this._scene
    );
    visor.position.set(0, 1.66, 0.12);
    visor.material = visorMat;
    visor.parent = this._visualNode;
    this._meshes.push(visor);

    const frameBar = MeshBuilder.CreateBox(
      "char_visor_bar",
      { width: 0.22, height: 0.02, depth: 0.03 },
      this._scene
    );
    frameBar.position.set(0, 1.685, 0.13);
    frameBar.material = buckleMat;
    frameBar.parent = this._visualNode;
    this._meshes.push(frameBar);

    // 3. Articulated Shoulders, Rolled Sleeves & Tapered Arms + Hands
    this._leftArmPivot = this.buildArm("left", -0.29, shirtMat, skinMat, collarMat);
    this._rightArmPivot = this.buildArm("right", 0.29, shirtMat, skinMat, collarMat);

    // 4. Articulated Tapered Trousers & Two-Tone Sneakers
    this._leftLegPivot = this.buildLeg("left", -0.115, pantsMat, shoeMat, soleMat);
    this._rightLegPivot = this.buildLeg("right", 0.115, pantsMat, shoeMat, soleMat);
  }

  private buildArm(
    sideTag: string,
    offsetX: number,
    shirtMat: PBRMaterial,
    skinMat: PBRMaterial,
    trimMat: PBRMaterial
  ): TransformNode {
    const pivot = new TransformNode(`char_${sideTag}_arm_pivot`, this._scene);
    pivot.position.set(offsetX, 1.37, 0);
    pivot.parent = this._visualNode;

    const shoulderCap = MeshBuilder.CreateSphere(
      `char_${sideTag}_shoulder`,
      { diameter: 0.15, segments: 5 },
      this._scene
    );
    shoulderCap.material = shirtMat;
    shoulderCap.parent = pivot;
    this._meshes.push(shoulderCap);

    const sleeve = MeshBuilder.CreateCylinder(
      `char_${sideTag}_sleeve`,
      { height: 0.22, diameterTop: 0.15, diameterBottom: 0.14, tessellation: 8 },
      this._scene
    );
    sleeve.position.set(0, -0.10, 0);
    sleeve.material = shirtMat;
    sleeve.parent = pivot;
    this._meshes.push(sleeve);

    const cuff = MeshBuilder.CreateCylinder(
      `char_${sideTag}_cuff`,
      { height: 0.03, diameter: 0.145, tessellation: 8 },
      this._scene
    );
    cuff.position.set(0, -0.21, 0);
    cuff.material = trimMat;
    cuff.parent = pivot;
    this._meshes.push(cuff);

    const forearm = MeshBuilder.CreateCylinder(
      `char_${sideTag}_forearm`,
      { height: 0.30, diameterTop: 0.115, diameterBottom: 0.09, tessellation: 8 },
      this._scene
    );
    forearm.position.set(0, -0.36, 0);
    forearm.material = skinMat;
    forearm.parent = pivot;
    this._meshes.push(forearm);

    const hand = MeshBuilder.CreateSphere(
      `char_${sideTag}_hand`,
      { diameter: 0.10, segments: 5 },
      this._scene
    );
    hand.position.set(0, -0.52, 0.01);
    hand.material = skinMat;
    hand.parent = pivot;
    this._meshes.push(hand);

    return pivot;
  }

  private buildLeg(
    sideTag: string,
    offsetX: number,
    pantsMat: PBRMaterial,
    shoeMat: PBRMaterial,
    soleMat: PBRMaterial
  ): TransformNode {
    const pivot = new TransformNode(`char_${sideTag}_leg_pivot`, this._scene);
    pivot.position.set(offsetX, 0.70, 0);
    pivot.parent = this._visualNode;

    const trouser = MeshBuilder.CreateCylinder(
      `char_${sideTag}_leg`,
      { height: 0.59, diameterTop: 0.18, diameterBottom: 0.14, tessellation: 8 },
      this._scene
    );
    trouser.position.set(0, -0.295, 0);
    trouser.material = pantsMat;
    trouser.parent = pivot;
    this._meshes.push(trouser);

    const shoeUpper = MeshBuilder.CreateBox(
      `char_${sideTag}_shoe`,
      { width: 0.14, height: 0.08, depth: 0.25 },
      this._scene
    );
    shoeUpper.position.set(0, -0.625, 0.045);
    shoeUpper.material = shoeMat;
    shoeUpper.parent = pivot;
    this._meshes.push(shoeUpper);

    const shoeSole = MeshBuilder.CreateBox(
      `char_${sideTag}_sole`,
      { width: 0.15, height: 0.035, depth: 0.265 },
      this._scene
    );
    shoeSole.position.set(0, -0.68, 0.045);
    shoeSole.material = soleMat;
    shoeSole.parent = pivot;
    this._meshes.push(shoeSole);

    return pivot;
  }

  private createMaterial(
    name: string,
    albedoHex: string,
    roughness: number,
    metallic: number
  ): PBRMaterial {
    const mat = new PBRMaterial(`mat_${name}`, this._scene);
    mat.albedoColor = Color3.FromHexString(albedoHex);
    mat.roughness = roughness;
    mat.metallic = metallic;
    mat.maxSimultaneousLights = 6;
    this._materials.push(mat);
    return mat;
  }

  public get rootNode(): TransformNode {
    return this._rootNode;
  }

  public get visualNode(): TransformNode {
    return this._visualNode;
  }

  public getShadowCasterMeshes(): readonly Mesh[] {
    return this._meshes;
  }

  public setVisible(visible: boolean): void {
    this._rootNode.setEnabled(visible);
  }

  public updateAnimation(state: PlayerMovementState, speed: number, deltaTime: number): void {
    if (
      state === PlayerMovementState.WALK ||
      state === PlayerMovementState.RUN ||
      state === PlayerMovementState.SPRINT
    ) {
      const cadence = state === PlayerMovementState.SPRINT ? 3.2 : 2.5;
      this._walkCycle += deltaTime * Math.max(1.0, speed) * cadence;

      const maxArmSwing = state === PlayerMovementState.SPRINT ? 0.75 : 0.50;
      const maxLegSwing = state === PlayerMovementState.SPRINT ? 0.85 : 0.60;

      const armSwing = Math.sin(this._walkCycle) * maxArmSwing;
      const legSwing = Math.sin(this._walkCycle) * maxLegSwing;

      this._leftArmPivot.rotation.x = armSwing;
      this._rightArmPivot.rotation.x = -armSwing;
      this._leftLegPivot.rotation.x = -legSwing;
      this._rightLegPivot.rotation.x = legSwing;
    } else if (state === PlayerMovementState.JUMP || state === PlayerMovementState.FALL) {
      const blend = Math.min(1.0, deltaTime * 10.0);
      this._leftArmPivot.rotation.x += (-0.6 - this._leftArmPivot.rotation.x) * blend;
      this._rightArmPivot.rotation.x += (-0.6 - this._rightArmPivot.rotation.x) * blend;
      this._leftLegPivot.rotation.x += (0.35 - this._leftLegPivot.rotation.x) * blend;
      this._rightLegPivot.rotation.x += (0.35 - this._rightLegPivot.rotation.x) * blend;
    } else {
      const blend = Math.min(1.0, deltaTime * 12.0);
      this._leftArmPivot.rotation.x += (0 - this._leftArmPivot.rotation.x) * blend;
      this._rightArmPivot.rotation.x += (0 - this._rightArmPivot.rotation.x) * blend;
      this._leftLegPivot.rotation.x += (0 - this._leftLegPivot.rotation.x) * blend;
      this._rightLegPivot.rotation.x += (0 - this._rightLegPivot.rotation.x) * blend;
    }
  }

  public dispose(): void {
    for (const mesh of this._meshes) {
      mesh.dispose(false, true);
    }
    this._meshes.length = 0;

    for (const mat of this._materials) {
      mat.dispose();
    }
    this._materials.length = 0;

    this._leftArmPivot.dispose();
    this._rightArmPivot.dispose();
    this._leftLegPivot.dispose();
    this._rightLegPivot.dispose();
    this._visualNode.dispose();
    this._rootNode.dispose();
  }
}
