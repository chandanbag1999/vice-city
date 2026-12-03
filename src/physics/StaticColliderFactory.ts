import { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PhysicsBody } from "@babylonjs/core/Physics/v2/physicsBody";
import { PhysicsShapeBox } from "@babylonjs/core/Physics/v2/physicsShape";
import { PhysicsMotionType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { CollisionLayers, WORLD_MASK } from "./CollisionLayers";
import { DEFAULT_PHYSICS_CONFIG } from "./PhysicsConfig";

/**
 * Registers simplified box static colliders explicitly at environment geometry creation time,
 * decoupling collision shapes from render mesh names and decorative sub-meshes.
 */
export class StaticColliderFactory {
  readonly bodies: PhysicsBody[] = [];
  private readonly shapes: PhysicsShapeBox[] = [];
  private readonly nodes: TransformNode[] = [];

  constructor(private readonly scene: Scene) {}

  register(mesh: Mesh): void {
    mesh.computeWorldMatrix(true);
    const box = mesh.getBoundingInfo().boundingBox;
    const size = box.maximum.subtract(box.minimum);
    // Ground planes receive thickness below their visible surface so top faces match Y=0.
    const center = box.center.clone();
    if (size.y < 0.01) {
      size.y = 0.1;
      center.y -= 0.05;
    }

    const position = Vector3.TransformCoordinates(center, mesh.getWorldMatrix());
    const rotation = Quaternion.Identity();
    const scale = Vector3.One();
    mesh.getWorldMatrix().decompose(scale, rotation);
    size.multiplyInPlace(scale);

    this.createBoxCollider(`collider_${mesh.name}`, position, rotation, size);
  }

  /**
   * Registers a simplified static box collider directly from world-space placement parameters
   * (used for thin-instanced solid obstacles like tree planters, lamp posts, and roadside planters).
   */
  registerBox(name: string, position: Vector3, size: Vector3, rotationY = 0): void {
    const rotation = Quaternion.RotationYawPitchRoll(rotationY, 0, 0);
    this.createBoxCollider(`collider_${name}`, position, rotation, size);
  }

  private createBoxCollider(
    nodeName: string,
    position: Vector3,
    rotation: Quaternion,
    size: Vector3
  ): void {
    const node = new TransformNode(nodeName, this.scene);
    node.position.copyFrom(position);
    node.rotationQuaternion = rotation;

    const shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), size, this.scene);
    shape.filterMembershipMask = CollisionLayers.world;
    shape.filterCollideMask = WORLD_MASK;
    shape.material = {
      friction: DEFAULT_PHYSICS_CONFIG.staticFriction,
      restitution: DEFAULT_PHYSICS_CONFIG.staticRestitution,
    };

    const body = new PhysicsBody(node, PhysicsMotionType.STATIC, false, this.scene);
    body.shape = shape;

    this.nodes.push(node);
    this.shapes.push(shape);
    this.bodies.push(body);
  }

  dispose(): void {
    for (const body of this.bodies) body.dispose();
    for (const shape of this.shapes) shape.dispose();
    for (const node of this.nodes) node.dispose();
    this.bodies.length = 0;
    this.shapes.length = 0;
    this.nodes.length = 0;
  }
}
