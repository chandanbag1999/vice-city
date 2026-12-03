import { Vector3, Quaternion } from "@babylonjs/core/Maths/math.vector";
import { PhysicsShapeSphere } from "@babylonjs/core/Physics/v2/physicsShape";
import { ShapeCastResult } from "@babylonjs/core/Physics/shapeCastResult";
import { type IPhysicsShapeCastQuery } from "@babylonjs/core/Physics/physicsShapeCastQuery";
import { PhysicsManager } from "./PhysicsManager";
import { CAMERA_MASK, CollisionLayers } from "./CollisionLayers";
import { DEFAULT_PHYSICS_CONFIG } from "./PhysicsConfig";

/**
 * Volumetric sphere-cast probe for third-person camera obstruction handling.
 * Sweeps a 0.25m sphere against static world colliders while ignoring the player and dynamic props.
 */
export class CameraProbe {
  private readonly shape: PhysicsShapeSphere;
  private readonly query: IPhysicsShapeCastQuery;
  private readonly inputResult = new ShapeCastResult();
  private readonly hit = new ShapeCastResult();

  constructor(private readonly physics: PhysicsManager) {
    this.shape = new PhysicsShapeSphere(
      Vector3.Zero(),
      DEFAULT_PHYSICS_CONFIG.cameraProbeRadius,
      physics.scene
    );
    this.shape.filterMembershipMask = CollisionLayers.camera;
    this.shape.filterCollideMask = CAMERA_MASK;
    this.query = {
      shape: this.shape,
      rotation: Quaternion.Identity(),
      startPosition: new Vector3(),
      endPosition: new Vector3(),
      shouldHitTriggers: false,
    };
  }

  /**
   * Constrains `end` in place along `[start, end]` when a static world collider blocks the sweep.
   * Returns the resulting normalized fraction in `[0, 1]`.
   */
  constrain(start: Vector3, end: Vector3): number {
    this.query.startPosition.copyFrom(start);
    this.query.endPosition.copyFrom(end);
    this.inputResult.reset();
    this.hit.reset();
    this.physics.plugin.shapeCast(this.query, this.inputResult, this.hit);
    const fraction = this.hit.hasHit ? Math.max(0, this.hit.hitFraction - 0.01) : 1;
    Vector3.LerpToRef(start, end, fraction, end);
    return fraction;
  }

  dispose(): void {
    this.shape.dispose();
  }
}
