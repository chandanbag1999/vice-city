import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PhysicsRaycastResult, type IRaycastQuery } from "@babylonjs/core/Physics/physicsRaycastResult";
import { CollisionLayers, VEHICLE_SUSPENSION_MASK } from "../physics/CollisionLayers";
import { PhysicsManager } from "../physics/PhysicsManager";
import { VehicleEntity } from "./VehicleEntity";

/**
 * Four-wheel raycast spring-damper suspension solver.
 * Reuses all raycast queries and scratch vectors to minimize per-step allocations.
 */
export class RaycastSuspension {
  private readonly _rayResult = new PhysicsRaycastResult();
  private readonly _rayQuery: IRaycastQuery;

  private readonly _chassisUp = new Vector3();
  private readonly _linVel = new Vector3();
  private readonly _angVel = new Vector3();
  private readonly _comWorld = new Vector3();
  private readonly _r = new Vector3();
  private readonly _angCrossR = new Vector3();
  private readonly _pointVel = new Vector3();
  private readonly _impulse = new Vector3();

  constructor(private readonly physics: PhysicsManager) {
    this._rayQuery = {
      membership: CollisionLayers.vehicle,
      collideWith: VEHICLE_SUSPENSION_MASK,
      shouldHitTriggers: false,
    };
  }

  /**
   * Casts 4 wheel rays against supporting surfaces and applies bounded spring-damper support impulses.
   * Returns the number of grounded wheels [0..4].
   */
  public step(vehicle: VehicleEntity, dt: number): number {
    const cfg = vehicle.config;
    const body = vehicle.body;
    const worldMatrix = vehicle.chassisNode.computeWorldMatrix(true);

    // Local +Y axis of chassis in world space
    Vector3.TransformNormalFromFloatsToRef(0, 1, 0, worldMatrix, this._chassisUp);
    this._chassisUp.normalize();

    Vector3.TransformCoordinatesToRef(cfg.centerOfMassOffset, worldMatrix, this._comWorld);
    body.getLinearVelocityToRef(this._linVel);
    body.getAngularVelocityToRef(this._angVel);

    this._rayQuery.ignoreBody = body;
    const maxRayLength = cfg.suspensionRestLength + cfg.wheelRadius;
    let groundedCount = 0;

    for (let i = 0; i < cfg.wheels.length; i++) {
      const wheelCfg = cfg.wheels[i]!;
      const wheelState = vehicle.wheelStates[i]!;

      Vector3.TransformCoordinatesToRef(
        wheelCfg.localAnchor,
        worldMatrix,
        wheelState.rayOriginWorld
      );
      wheelState.rayEndWorld.set(
        wheelState.rayOriginWorld.x - this._chassisUp.x * maxRayLength,
        wheelState.rayOriginWorld.y - this._chassisUp.y * maxRayLength,
        wheelState.rayOriginWorld.z - this._chassisUp.z * maxRayLength
      );

      this._rayResult.reset(wheelState.rayOriginWorld, wheelState.rayEndWorld);
      this.physics.engine.raycastToRef(
        wheelState.rayOriginWorld,
        wheelState.rayEndWorld,
        this._rayResult,
        this._rayQuery
      );

      if (
        this._rayResult.hasHit &&
        this._rayResult.hitNormalWorld.dot(this._chassisUp) >= cfg.minGroundNormalY
      ) {
        const hitDist = this._rayResult.hitDistance;
        const hubDist = Math.max(0, hitDist - cfg.wheelRadius);
        const compression = Math.max(
          0,
          Math.min(cfg.suspensionRestLength, cfg.suspensionRestLength - hubDist)
        );

        wheelState.isGrounded = true;
        wheelState.hitDistance = hitDist;
        wheelState.compression = compression;
        wheelState.suspensionLength = Math.max(0, Math.min(cfg.suspensionRestLength, hubDist));
        wheelState.hitPointWorld.copyFrom(this._rayResult.hitPointWorld);
        wheelState.hitNormalWorld.copyFrom(this._rayResult.hitNormalWorld);

        // Point velocity at suspension hardpoint: v_p = v + omega x r
        wheelState.rayOriginWorld.subtractToRef(this._comWorld, this._r);
        Vector3.CrossToRef(this._angVel, this._r, this._angCrossR);
        this._linVel.addToRef(this._angCrossR, this._pointVel);
        const suspensionVel = this._pointVel.dot(this._chassisUp);

        const rawForce =
          cfg.suspensionStiffness * compression - cfg.suspensionDamping * suspensionVel;
        const clampedForce = Math.max(0, Math.min(cfg.maxSuspensionForce, rawForce));
        wheelState.suspensionForce = clampedForce;

        if (clampedForce > 0) {
          this._chassisUp.scaleToRef(clampedForce * dt, this._impulse);
          body.applyImpulse(this._impulse, wheelState.rayOriginWorld);
        }

        groundedCount++;
      } else {
        wheelState.isGrounded = false;
        wheelState.hitDistance = maxRayLength;
        wheelState.compression = 0;
        wheelState.suspensionLength = cfg.suspensionRestLength;
        wheelState.suspensionForce = 0;
        wheelState.hitNormalWorld.copyFrom(this._chassisUp);
      }
    }

    return groundedCount;
  }
}
