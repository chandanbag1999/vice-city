import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { MissionVisualTarget } from "../interactions/InteractionTypes";

/**
 * Renders lightweight single-objective procedural visual markers (beacon ring, translucent column,
 * and floating cargo box for pickups) tied cleanly to chunk residency without excessive overdraw.
 */
export class MissionMarkerVisual {
  private _root: TransformNode | null = null;
  private _propNode: TransformNode | null = null;
  private _currentKey = "";
  private _target: MissionVisualTarget | null = null;
  private _time = 0;

  constructor(private readonly scene: Scene) {}

  public setTarget(target: MissionVisualTarget | null, chunkIsResident: boolean): void {
    this._target = target;
    if (!target || !chunkIsResident) {
      this.clearVisual();
      return;
    }

    const nextKey = `${target.kind}:${target.chunkId}:${target.x.toFixed(1)}:${target.z.toFixed(1)}:${target.radius.toFixed(1)}`;
    if (nextKey === this._currentKey && this._root) {
      return;
    }

    this.clearVisual();
    this._currentKey = nextKey;

    const root = new TransformNode("mission_objective_marker", this.scene);
    root.position.set(target.x, target.y, target.z);

    const ringMat = new StandardMaterial("mission_marker_ring_mat", this.scene);
    const colMat = new StandardMaterial("mission_marker_col_mat", this.scene);
    ringMat.disableLighting = true;
    colMat.disableLighting = true;

    if (target.kind === "checkpoint") {
      ringMat.diffuseColor = new Color3(1.0, 0.72, 0.1);
      ringMat.emissiveColor = new Color3(1.0, 0.72, 0.1);
      colMat.diffuseColor = new Color3(1.0, 0.72, 0.1);
      colMat.emissiveColor = new Color3(0.9, 0.62, 0.08);
    } else if (target.kind === "delivery") {
      ringMat.diffuseColor = new Color3(0.16, 0.9, 0.45);
      ringMat.emissiveColor = new Color3(0.16, 0.9, 0.45);
      colMat.diffuseColor = new Color3(0.16, 0.9, 0.45);
      colMat.emissiveColor = new Color3(0.12, 0.75, 0.35);
    } else if (target.kind === "package") {
      ringMat.diffuseColor = new Color3(0.22, 0.85, 1.0);
      ringMat.emissiveColor = new Color3(0.22, 0.85, 1.0);
      colMat.diffuseColor = new Color3(0.22, 0.85, 1.0);
      colMat.emissiveColor = new Color3(0.15, 0.72, 0.95);
    } else {
      ringMat.diffuseColor = new Color3(0.95, 0.85, 0.25);
      ringMat.emissiveColor = new Color3(0.95, 0.85, 0.25);
      colMat.diffuseColor = new Color3(0.95, 0.85, 0.25);
      colMat.emissiveColor = new Color3(0.85, 0.75, 0.2);
    }
    ringMat.alpha = 0.82;
    colMat.alpha = 0.24;

    const ringDia = Math.max(1.6, Math.min(8.5, target.radius * 1.45));
    const ring = MeshBuilder.CreateTorus(
      "mission_marker_ring",
      { diameter: ringDia, thickness: 0.16, tessellation: 24 },
      this.scene
    );
    ring.position.set(0, 0.1, 0);
    ring.material = ringMat;
    ring.isPickable = false;
    ring.parent = root;

    const pillar = MeshBuilder.CreateCylinder(
      "mission_marker_pillar",
      { height: 6.5, diameterTop: ringDia * 0.42, diameterBottom: ringDia * 0.56, tessellation: 16 },
      this.scene
    );
    pillar.position.set(0, 3.25, 0);
    pillar.material = colMat;
    pillar.isPickable = false;
    pillar.parent = root;

    if (target.kind === "package") {
      const boxRoot = new TransformNode("mission_package_prop", this.scene);
      boxRoot.position.set(0, 0.75, 0);
      boxRoot.parent = root;

      const crateMat = new StandardMaterial("mission_pkg_mat", this.scene);
      crateMat.diffuseColor = new Color3(0.95, 0.52, 0.15);
      crateMat.emissiveColor = new Color3(0.25, 0.12, 0.02);
      const crate = MeshBuilder.CreateBox("mission_pkg_box", { width: 0.6, height: 0.45, depth: 0.6 }, this.scene);
      crate.material = crateMat;
      crate.isPickable = false;
      crate.parent = boxRoot;
      this._propNode = boxRoot;
    }

    this._root = root;
  }

  public syncChunkResidency(isResident: (chunkId: string) => boolean): void {
    if (!this._target) return;
    this.setTarget(this._target, isResident(this._target.chunkId));
  }

  public updateVisual(dt: number): void {
    this._time += dt;
    if (this._propNode) {
      this._propNode.rotation.y += dt * 1.8;
      this._propNode.position.y = 0.75 + Math.sin(this._time * 3.2) * 0.12;
    }
  }

  public clearVisual(): void {
    if (this._root) {
      this._root.dispose(false, true);
      this._root = null;
    }
    this._propNode = null;
    this._currentKey = "";
  }

  public dispose(): void {
    this._target = null;
    this.clearVisual();
  }
}
