import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PhysicsBody } from "@babylonjs/core/Physics/v2/physicsBody";
import { PhysicsShapeCapsule } from "@babylonjs/core/Physics/v2/physicsShape";
import { PhysicsMotionType, PhysicsPrestepType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { CollisionLayers, NPC_MASK } from "../physics/CollisionLayers";
import { PhysicsManager } from "../physics/PhysicsManager";
import { PedestrianConfig } from "./PedestrianConfig";
import { PedestrianModel, PedestrianVisualTemplates } from "./PedestrianModel";

export interface PooledPedestrianSlot {
  readonly index: number;
  readonly id: string;
  readonly root: TransformNode;
  body: PhysicsBody | null;
  readonly model: PedestrianModel;
  readonly heightScale: number;
}

/**
 * Bounded pool of lightweight kinematic procedural pedestrians with active-only
 * Havok capsule collision proxies (CollisionLayers.npc).
 */
export class PedestrianPool {
  readonly slots: PooledPedestrianSlot[] = [];
  private readonly _scene: Scene;
  private readonly _templates: PedestrianVisualTemplates;
  private readonly _sharedCapsule: PhysicsShapeCapsule;

  constructor(
    scene: Scene,
    private readonly physics: PhysicsManager,
    config: PedestrianConfig
  ) {
    this._scene = scene;
    this._templates = new PedestrianVisualTemplates(scene);

    // Capsule centered from foot height +0.25 to +1.45 (total height ~1.70m, radius 0.25m)
    this._sharedCapsule = new PhysicsShapeCapsule(
      new Vector3(0, 0.25, 0),
      new Vector3(0, 1.45, 0),
      0.25,
      scene
    );
    this._sharedCapsule.filterMembershipMask = CollisionLayers.npc;
    this._sharedCapsule.filterCollideMask = NPC_MASK;
    this._sharedCapsule.material = { friction: 0.1, restitution: 0.0 };

    for (let i = 0; i < config.maxPoolCapacity; i++) {
      const root = new TransformNode(`ped_npc_${i}`, scene);
      const parkY = -160 - i * 3;
      root.position.set(0, parkY, 0);
      root.rotationQuaternion = Quaternion.Identity();
      root.setEnabled(false);

      const heightScale = 0.94 + ((i % 5) * 0.03);
      const model = new PedestrianModel(scene, root, this._templates, i, heightScale);

      this.slots.push({
        index: i,
        id: `ped_${i}`,
        root,
        body: null,
        model,
        heightScale,
      });
    }
  }

  public activateSlot(slot: PooledPedestrianSlot, pos: Vector3, yaw: number): void {
    slot.root.setEnabled(true);
    if (!slot.body || slot.body.isDisposed) {
      slot.root.position.copyFrom(pos);
      if (!slot.root.rotationQuaternion) {
        slot.root.rotationQuaternion = Quaternion.Identity();
      }
      Quaternion.FromEulerAnglesToRef(0, yaw, 0, slot.root.rotationQuaternion);
      slot.root.computeWorldMatrix(true);

      const body = new PhysicsBody(slot.root, PhysicsMotionType.ANIMATED, false, this._scene);
      body.shape = this._sharedCapsule;
      body.setPrestepType(PhysicsPrestepType.ACTION);
      body.disablePreStep = true;
      slot.body = body;
      return;
    }
    this.teleportSlot(slot, pos, yaw);
  }

  public deactivateSlot(slot: PooledPedestrianSlot): void {
    if (slot.body && !slot.body.isDisposed) {
      slot.body.dispose();
    }
    slot.body = null;
    slot.root.setEnabled(false);
    slot.root.position.set(0, -160 - slot.index * 3, 0);
    if (!slot.root.rotationQuaternion) {
      slot.root.rotationQuaternion = Quaternion.Identity();
    } else {
      slot.root.rotationQuaternion.set(0, 0, 0, 1);
    }
  }

  public teleportSlot(slot: PooledPedestrianSlot, pos: Vector3, yaw: number): void {
    slot.root.position.copyFrom(pos);
    if (!slot.root.rotationQuaternion) {
      slot.root.rotationQuaternion = Quaternion.Identity();
    }
    Quaternion.FromEulerAnglesToRef(0, yaw, 0, slot.root.rotationQuaternion);
    this.syncBodyTeleport(slot);
  }

  private syncBodyTeleport(slot: PooledPedestrianSlot): void {
    if (!slot.body || slot.body.isDisposed) return;
    slot.root.computeWorldMatrix(true);
    slot.body.setPrestepType(PhysicsPrestepType.TELEPORT);
    slot.body.disablePreStep = false;
    (this.physics.plugin as HavokPlugin).setPhysicsBodyTransformation(slot.body, slot.root);
    slot.body.disablePreStep = true;
    slot.body.setPrestepType(PhysicsPrestepType.ACTION);
  }

  public updateTransformKinematic(slot: PooledPedestrianSlot, pos: Vector3, yaw: number): void {
    slot.root.position.copyFrom(pos);
    if (!slot.root.rotationQuaternion) {
      slot.root.rotationQuaternion = Quaternion.Identity();
    }
    Quaternion.FromEulerAnglesToRef(0, yaw, 0, slot.root.rotationQuaternion);
    if (slot.body && !slot.body.isDisposed) {
      slot.body.setTargetTransform(slot.root.position, slot.root.rotationQuaternion);
    }
  }

  public dispose(): void {
    for (const slot of this.slots) {
      if (slot.body && !slot.body.isDisposed) {
        slot.body.dispose();
      }
      slot.body = null;
      slot.model.dispose();
      slot.root.dispose();
    }
    this.slots.length = 0;
    this._sharedCapsule.dispose();
    this._templates.dispose();
  }
}
