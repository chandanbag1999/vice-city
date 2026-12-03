import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { ShapeCastResult } from "@babylonjs/core/Physics/shapeCastResult";
import { type IPhysicsShapeCastQuery } from "@babylonjs/core/Physics/physicsShapeCastQuery";
import { PhysicsCharacterController } from "@babylonjs/core/Physics/v2/characterController";
import { PhysicsMotionType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { CollisionLayers } from "./CollisionLayers";

/**
 * Native short step sweeps reject rounded curb-edge normals.
 * Validates a walkable static landing ahead with full capsule sweeps, then lifts vertically only
 * (no horizontal teleport) so the character smoothly traverses curbs up to `maxStepHeight`.
 */
export class CharacterStep {
  private readonly query: IPhysicsShapeCastQuery;
  private readonly input = new ShapeCastResult();
  private readonly hit = new ShapeCastResult();
  private readonly elevated = new Vector3();

  constructor(
    private readonly controller: PhysicsCharacterController,
    private readonly plugin: HavokPlugin,
    private readonly forwardProbeDistance = 0.55
  ) {
    this.query = {
      shape: controller.shape,
      rotation: Quaternion.Identity(),
      startPosition: new Vector3(),
      endPosition: new Vector3(),
      shouldHitTriggers: false,
    };
  }

  private cast(): boolean {
    this.input.reset();
    this.hit.reset();
    this.plugin.shapeCast(this.query, this.input, this.hit);
    return this.hit.hasHit;
  }

  tryLift(vx: number, vz: number, height: number): boolean {
    const speed = Math.hypot(vx, vz);
    if (speed < 0.05) return false;

    const start = this.controller.getPosition();

    // 1. Verify headroom above current capsule position.
    this.query.startPosition.copyFrom(start);
    this.query.endPosition.copyFrom(start);
    this.query.endPosition.y += height;
    if (this.cast()) return false;

    // 2. Sweep forward at the elevated height to confirm no wall blocks the step.
    this.elevated.copyFrom(this.query.endPosition);
    this.query.startPosition.copyFrom(this.elevated);
    this.query.endPosition.x += (vx / speed) * this.forwardProbeDistance;
    this.query.endPosition.z += (vz / speed) * this.forwardProbeDistance;
    if (this.cast()) return false;

    // 3. Sweep down to locate a static world landing surface within step height.
    this.query.startPosition.copyFrom(this.query.endPosition);
    this.query.endPosition.y -= height + 0.04;
    if (!this.cast()) return false;

    // HavokPlugin.shapeCast populates hit.body reliably even when hit.shape is undefined.
    const hitBody = this.hit.body;
    const hitShape = this.hit.shape ?? hitBody?.shape;
    if (
      hitBody?.motionType !== PhysicsMotionType.STATIC ||
      hitShape?.filterMembershipMask !== CollisionLayers.world ||
      this.hit.hitNormal.y < this.controller.maxSlopeCosine
    ) {
      return false;
    }

    const landingY = this.query.startPosition.y - (height + 0.04) * this.hit.hitFraction + 0.003;
    const rise = landingY - start.y;
    if (rise <= 0.02 || rise > height) return false;

    this.elevated.copyFrom(start);
    this.elevated.y = landingY;
    this.controller.setPosition(this.elevated);
    return true;
  }
}
