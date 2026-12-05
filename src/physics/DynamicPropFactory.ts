import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import type { HavokPhysicsWithBindings, HP_BodyId } from "@babylonjs/havok";
import { MaterialLibrary } from "../environment/materials/MaterialLibrary";
import { PhysicsManager } from "./PhysicsManager";
import { CollisionLayers, DYNAMIC_MASK } from "./CollisionLayers";
import { DEFAULT_PHYSICS_CONFIG, DYNAMIC_PROP_CONFIGS } from "./PhysicsConfig";

interface HavokBodyPluginData {
  hpBodyId?: HP_BodyId;
}

interface HavokPluginInternals {
  _hknp?: HavokPhysicsWithBindings;
}

export interface DynamicPropEntry {
  readonly kind: "crate" | "barrel" | "cone";
  readonly mesh: Mesh;
  readonly aggregate: PhysicsAggregate;
}

/**
 * Spawns and manages interactive dynamic rigid-body props (crates, barrels, traffic cones)
 * and the 50-box stress-test population in the north avenue physics test area.
 */
export class DynamicPropFactory {
  readonly objects: DynamicPropEntry[] = [];
  readonly velocity = new Vector3();
  readonly angularVelocity = new Vector3();

  constructor(
    private readonly physics: PhysicsManager,
    private readonly materials: MaterialLibrary,
    private readonly plazaOrigin: Vector3 = new Vector3(0, 0, 28.0)
  ) {
    this.reset(false);
  }

  reset(stress = false): void {
    this.clear();
    const count = stress
      ? DEFAULT_PHYSICS_CONFIG.stressBoxCount
      : DEFAULT_PHYSICS_CONFIG.defaultPropCount;

    for (let i = 0; i < count; i++) {
      const cfg = stress
        ? DYNAMIC_PROP_CONFIGS[0]!
        : DYNAMIC_PROP_CONFIGS[i % DYNAMIC_PROP_CONFIGS.length]!;

      let mesh: Mesh;
      let shapeType: PhysicsShapeType;

      if (cfg.kind === "crate") {
        mesh = MeshBuilder.CreateBox("physics_crate", { size: 0.8 }, this.physics.scene);
        shapeType = PhysicsShapeType.BOX;
      } else if (cfg.kind === "barrel") {
        mesh = MeshBuilder.CreateCylinder(
          "physics_barrel",
          { height: 0.9, diameterBottom: 0.65, diameterTop: 0.65, tessellation: 12 },
          this.physics.scene
        );
        shapeType = PhysicsShapeType.CYLINDER;
      } else {
        mesh = MeshBuilder.CreateCylinder(
          "physics_cone",
          { height: 0.9, diameterBottom: 0.65, diameterTop: 0.08, tessellation: 12 },
          this.physics.scene
        );
        shapeType = PhysicsShapeType.CONVEX_HULL;
      }

      if (stress) {
        // 5x5x2 grid anchored near plazaOrigin
        const col = i % 5;
        const row = Math.floor(i / 5) % 5;
        const layer = Math.floor(i / 25);
        mesh.position.set(
          this.plazaOrigin.x - 3.0 + col * 1.3,
          this.plazaOrigin.y + 2.0 + layer * 1.2,
          this.plazaOrigin.z - 2.0 + row * 1.3
        );
      } else {
        const col = i % 3;
        const row = Math.floor(i / 3);
        mesh.position.set(
          this.plazaOrigin.x - 2.2 + col * 2.2,
          this.plazaOrigin.y + 1.5,
          this.plazaOrigin.z + row * 1.8
        );
      }

      mesh.material = this.materials.get(cfg.materialKey);
      const aggregate = new PhysicsAggregate(
        mesh,
        shapeType,
        {
          mass: cfg.mass,
          friction: cfg.friction,
          restitution: cfg.restitution,
        },
        this.physics.scene
      );
      aggregate.shape.filterMembershipMask = CollisionLayers.dynamic;
      aggregate.shape.filterCollideMask = DYNAMIC_MASK;
      this.objects.push({ kind: cfg.kind, mesh, aggregate });
    }
  }

  /**
   * Counts dynamic props below linear and angular rest thresholds.
   */
  settledCount(): number {
    let count = 0;
    for (let i = 0; i < this.objects.length; i++) {
      const body = this.objects[i]!.aggregate.body;
      body.getLinearVelocityToRef(this.velocity);
      body.getAngularVelocityToRef(this.angularVelocity);
      if (this.velocity.lengthSquared() < 0.0025 && this.angularVelocity.lengthSquared() < 0.01) {
        count++;
      }
    }
    return count;
  }

  /**
   * Queries native Havok activation state to count sleeping (INACTIVE) dynamic bodies.
   */
  sleepingCount(): number {
    const hknp = (this.physics.plugin as unknown as HavokPluginInternals)._hknp;
    if (!hknp) return 0;

    let count = 0;
    const inactiveValue = hknp.ActivationState.INACTIVE;
    for (let i = 0; i < this.objects.length; i++) {
      const pluginData = this.objects[i]!.aggregate.body._pluginData as
        | HavokBodyPluginData
        | undefined;
      if (!pluginData?.hpBodyId) continue;
      const [result, state] = hknp.HP_Body_GetActivationState(pluginData.hpBodyId);
      if (result === hknp.Result.RESULT_OK && state === inactiveValue) {
        count++;
      }
    }
    return count;
  }

  clear(): void {
    for (const obj of this.objects) {
      obj.aggregate.dispose();
      obj.mesh.dispose();
    }
    this.objects.length = 0;
  }

  dispose(): void {
    this.clear();
  }
}
