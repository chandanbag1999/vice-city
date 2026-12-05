import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { MissionContactDefinition } from "../missions/MissionTypes";

/**
 * Manages lightweight stylized persistent NPC contact visuals anchored to their chunk.
 * Logical contacts persist independently of chunk residency; meshes spawn when their chunk
 * becomes ready and dispose cleanly when unloaded or on scene teardown.
 */
export class MissionContactVisual {
  readonly definition: MissionContactDefinition;
  private _root: TransformNode | null = null;
  private _indicatorMat: StandardMaterial | null = null;
  private _resident = false;
  private _pulseTime = 0;
  private _haloNode: TransformNode | null = null;

  constructor(private readonly scene: Scene, definition: MissionContactDefinition) {
    this.definition = definition;
  }

  public get isResident(): boolean {
    return this._resident;
  }

  public mount(): void {
    if (this._resident) return;
    this._resident = true;

    const d = this.definition;
    const root = new TransformNode(`mission_contact_${d.id}`, this.scene);
    root.position.set(d.position.x, d.position.y, d.position.z);
    root.rotation.y = d.yaw;

    const shirtMat = new StandardMaterial(`mc_shirt_${d.id}`, this.scene);
    shirtMat.diffuseColor = Color3.FromHexString(d.shirtColorHex);
    shirtMat.specularColor = new Color3(0.08, 0.08, 0.08);

    const skinMat = new StandardMaterial(`mc_skin_${d.id}`, this.scene);
    skinMat.diffuseColor = new Color3(0.84, 0.68, 0.56);
    skinMat.specularColor = new Color3(0.05, 0.05, 0.05);

    const pantsMat = new StandardMaterial(`mc_pants_${d.id}`, this.scene);
    pantsMat.diffuseColor = new Color3(0.18, 0.22, 0.28);
    pantsMat.specularColor = new Color3(0.05, 0.05, 0.05);

    const haloMat = new StandardMaterial(`mc_halo_${d.id}`, this.scene);
    haloMat.diffuseColor = new Color3(0.15, 0.85, 1.0);
    haloMat.emissiveColor = new Color3(0.12, 0.72, 0.95);
    haloMat.alpha = 0.55;
    haloMat.disableLighting = true;
    this._indicatorMat = haloMat;

    const legs = MeshBuilder.CreateBox(`mc_legs_${d.id}`, { width: 0.36, height: 0.78, depth: 0.22 }, this.scene);
    legs.position.set(0, 0.39, 0);
    legs.material = pantsMat;
    legs.isPickable = false;
    legs.parent = root;

    const torso = MeshBuilder.CreateBox(`mc_torso_${d.id}`, { width: 0.44, height: 0.58, depth: 0.25 }, this.scene);
    torso.position.set(0, 1.07, 0);
    torso.material = shirtMat;
    torso.isPickable = false;
    torso.parent = root;

    const head = MeshBuilder.CreateBox(`mc_head_${d.id}`, { width: 0.28, height: 0.3, depth: 0.28 }, this.scene);
    head.position.set(0, 1.54, 0);
    head.material = skinMat;
    head.isPickable = false;
    head.parent = root;

    const halo = MeshBuilder.CreateTorus(
      `mc_ring_${d.id}`,
      { diameter: 1.5, thickness: 0.07, tessellation: 18 },
      this.scene
    );
    halo.position.set(0, 0.06, 0);
    halo.material = haloMat;
    halo.isPickable = false;
    halo.parent = root;

    const beacon = MeshBuilder.CreateBox(`mc_beacon_${d.id}`, { width: 0.16, height: 0.16, depth: 0.16 }, this.scene);
    beacon.position.set(0, 2.15, 0);
    beacon.material = haloMat;
    beacon.isPickable = false;
    beacon.parent = root;
    this._haloNode = beacon;

    this._root = root;
  }

  public setHighlight(isObjectiveTarget: boolean, dt: number): void {
    if (!this._resident || !this._indicatorMat) return;
    this._pulseTime += dt;
    if (isObjectiveTarget) {
      this._indicatorMat.emissiveColor.set(1.0, 0.78, 0.18);
      this._indicatorMat.diffuseColor.set(1.0, 0.78, 0.18);
    } else {
      this._indicatorMat.emissiveColor.set(0.12, 0.72, 0.95);
      this._indicatorMat.diffuseColor.set(0.15, 0.85, 1.0);
    }
    if (this._haloNode) {
      this._haloNode.position.y = 2.15 + Math.sin(this._pulseTime * 3.0) * 0.12;
      this._haloNode.rotation.y += dt * 1.8;
    }
  }

  public unmount(): void {
    if (!this._resident) return;
    this._resident = false;
    this._root?.dispose(false, true);
    this._root = null;
    this._haloNode = null;
    this._indicatorMat = null;
  }

  public dispose(): void {
    this.unmount();
  }
}
