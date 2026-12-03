import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PhysicsBody } from "@babylonjs/core/Physics/v2/physicsBody";
import { PhysicsShapeBox, PhysicsShapeContainer } from "@babylonjs/core/Physics/v2/physicsShape";
import { PhysicsMotionType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { MaterialLibrary } from "../environment/materials/MaterialLibrary";
import { CollisionLayers, VEHICLE_MASK } from "../physics/CollisionLayers";
import { PhysicsManager } from "../physics/PhysicsManager";
import { VehicleModel } from "./VehicleModel";
import { VehicleConfig, VehicleSpawnPose, WheelRuntimeState } from "./VehicleTypes";

/**
 * Owns the vehicle's dynamic Havok chassis PhysicsBody, compound collision shapes,
 * root TransformNode, and replaceable VehicleModel visual presentation.
 */
export class VehicleEntity {
  readonly chassisNode: TransformNode;
  readonly body: PhysicsBody;
  readonly shapeContainer: PhysicsShapeContainer;
  private readonly lowerShape: PhysicsShapeBox;
  private readonly cabinShape: PhysicsShapeBox;
  readonly model: VehicleModel;
  readonly wheelStates: WheelRuntimeState[];

  private readonly _zero = new Vector3(0, 0, 0);
  private readonly _tmpPos = new Vector3();

  constructor(
    scene: Scene,
    private readonly physics: PhysicsManager,
    materials: MaterialLibrary,
    readonly config: VehicleConfig
  ) {
    this.chassisNode = new TransformNode("vehicle_chassis", scene);
    this.chassisNode.position.copyFrom(config.spawnPose.position);
    this.chassisNode.rotationQuaternion = Quaternion.FromEulerAngles(0, config.spawnPose.yaw, 0);

    this.shapeContainer = new PhysicsShapeContainer(scene);
    this.lowerShape = new PhysicsShapeBox(
      new Vector3(0, 0.04, 0),
      Quaternion.Identity(),
      new Vector3(1.78, 0.50, 4.16),
      scene
    );
    this.cabinShape = new PhysicsShapeBox(
      new Vector3(0, 0.48, -0.15),
      Quaternion.Identity(),
      new Vector3(1.54, 0.46, 2.05),
      scene
    );

    this.shapeContainer.addChild(this.lowerShape);
    this.shapeContainer.addChild(this.cabinShape);
    this.shapeContainer.filterMembershipMask = CollisionLayers.vehicle;
    this.shapeContainer.filterCollideMask = VEHICLE_MASK;
    this.shapeContainer.material = { friction: 0.25, restitution: 0.08 };

    this.body = new PhysicsBody(this.chassisNode, PhysicsMotionType.DYNAMIC, false, scene);
    this.body.shape = this.shapeContainer;
    this.body.setMassProperties({
      mass: config.mass,
      centerOfMass: config.centerOfMassOffset.clone(),
      inertia: config.inertia.clone(),
    });
    this.body.setLinearDamping(config.linearDamping);
    this.body.setAngularDamping(config.angularDamping);

    this.model = new VehicleModel(scene, this.chassisNode, materials, config);

    this.wheelStates = config.wheels.map((w) => ({
      id: w.id,
      rayOriginWorld: new Vector3(),
      rayEndWorld: new Vector3(),
      hitPointWorld: new Vector3(),
      hitNormalWorld: new Vector3(0, 1, 0),
      isGrounded: false,
      hitDistance: config.suspensionRestLength + config.wheelRadius,
      compression: 0,
      suspensionLength: config.suspensionRestLength,
      suspensionForce: 0,
      steerAngle: 0,
      spinAngle: 0,
    }));
  }

  public get position(): Readonly<Vector3> {
    return this.chassisNode.position;
  }

  public getDriverDoorWorldPositionToRef(out: Vector3): Vector3 {
    Vector3.TransformCoordinatesFromFloatsToRef(
      this.config.driverDoorOffset.x,
      this.config.driverDoorOffset.y,
      this.config.driverDoorOffset.z,
      this.chassisNode.computeWorldMatrix(false),
      out
    );
    return out;
  }

  public getSpeedMetersPerSec(): number {
    this.body.getLinearVelocityToRef(this._tmpPos);
    return this._tmpPos.length();
  }

  public resetPose(pose: VehicleSpawnPose = this.config.spawnPose): void {
    this.chassisNode.position.copyFrom(pose.position);
    if (!this.chassisNode.rotationQuaternion) {
      this.chassisNode.rotationQuaternion = Quaternion.Identity();
    }
    Quaternion.FromEulerAnglesToRef(0, pose.yaw, 0, this.chassisNode.rotationQuaternion);
    this.chassisNode.computeWorldMatrix(true);

    // Synchronize Havok body transform immediately via TELEPORT prestep mode.
    this.body.disablePreStep = false;
    (this.physics.plugin as HavokPlugin).setPhysicsBodyTransformation(this.body, this.chassisNode);
    this.body.disablePreStep = true;

    this.body.setLinearVelocity(this._zero);
    this.body.setAngularVelocity(this._zero);

    for (const w of this.wheelStates) {
      w.isGrounded = false;
      w.hitDistance = this.config.suspensionRestLength + this.config.wheelRadius;
      w.compression = 0;
      w.suspensionLength = this.config.suspensionRestLength;
      w.suspensionForce = 0;
      w.steerAngle = 0;
      w.spinAngle = 0;
    }
    this.model.syncWheels(this.wheelStates);
  }

  public dispose(): void {
    this.model.dispose();
    this.body.dispose();
    this.shapeContainer.dispose();
    this.lowerShape.dispose();
    this.cabinShape.dispose();
    this.chassisNode.dispose();
  }
}
