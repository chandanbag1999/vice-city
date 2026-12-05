import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/instancedMesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PhysicsBody } from "@babylonjs/core/Physics/v2/physicsBody";
import { PhysicsShapeBox } from "@babylonjs/core/Physics/v2/physicsShape";
import { PhysicsMotionType, PhysicsPrestepType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { AMBIENT_TRAFFIC_MASK, CollisionLayers } from "../physics/CollisionLayers";
import { PhysicsManager } from "../physics/PhysicsManager";
import { TRAFFIC_PAINT_HEXES, TrafficConfig } from "./TrafficConfig";

export interface PooledTrafficSlot {
  readonly index: number;
  readonly id: string;
  readonly root: TransformNode;
  body: PhysicsBody | null;
  readonly instances: InstancedMesh[];
}

/**
 * Bounded pre-allocated object pool for ambient kinematic vehicles.
 * Visual template geometry and shared materials are reused across all pool slots,
 * while Havok PhysicsBody instances exist ONLY while slots are active in simulation.
 */
export class TrafficVehiclePool {
  readonly slots: PooledTrafficSlot[] = [];
  private readonly _scene: Scene;
  private readonly _sharedShape: PhysicsShapeBox;
  private readonly _basePaintMeshes: Mesh[] = [];
  private readonly _baseTrimMesh: Mesh;
  private readonly _baseGlassMesh: Mesh;
  private readonly _materials: PBRMaterial[] = [];

  constructor(
    scene: Scene,
    private readonly physics: PhysicsManager,
    config: TrafficConfig
  ) {
    this._scene = scene;
    // Shared materials (created once for entire pool)
    const tireMat = this.makeMat(scene, "trf_tire", "#14161a", 0.88, 0.04);
    const glassMat = this.makeMat(scene, "trf_glass", "#1e293b", 0.14, 0.72);
    const paintMats = TRAFFIC_PAINT_HEXES.map((hex, i) =>
      this.makeMat(scene, `trf_paint_${i}`, hex, 0.30, 0.32)
    );

    // Build shared template geometry (disabled template meshes instanced per pool slot)
    const paintLower = MeshBuilder.CreateBox("trf_tpl_lower", { width: 1.72, height: 0.48, depth: 3.96 }, scene);
    paintLower.position.set(0, 0.50, 0);
    const paintCabin = MeshBuilder.CreateBox("trf_tpl_cabin", { width: 1.48, height: 0.44, depth: 1.88 }, scene);
    paintCabin.position.set(0, 0.96, -0.14);
    const mergedPaintTemplate = Mesh.MergeMeshes([paintLower, paintCabin], true, true, undefined, false, false)!;
    mergedPaintTemplate.isVisible = false;
    mergedPaintTemplate.isPickable = false;

    // One template mesh per color variant so instances share vertex buffers without per-car materials
    for (let i = 0; i < paintMats.length; i++) {
      const variant = i === 0 ? mergedPaintTemplate : mergedPaintTemplate.clone(`trf_tpl_paint_${i}`);
      variant.name = `trf_tpl_paint_${i}`;
      variant.material = paintMats[i]!;
      variant.isVisible = false;
      variant.isPickable = false;
      this._basePaintMeshes.push(variant);
    }

    // Shared dark trim (bumpers + 4 wheels)
    const trimParts: Mesh[] = [];
    const frontBumper = MeshBuilder.CreateBox("trf_tpl_fb", { width: 1.76, height: 0.14, depth: 0.16 }, scene);
    frontBumper.position.set(0, 0.34, 1.98);
    trimParts.push(frontBumper);
    const rearBumper = MeshBuilder.CreateBox("trf_tpl_rb", { width: 1.76, height: 0.14, depth: 0.16 }, scene);
    rearBumper.position.set(0, 0.34, -1.98);
    trimParts.push(rearBumper);

    const wheelCoords: [number, number][] = [
      [-0.78, 1.24],
      [0.78, 1.24],
      [-0.78, -1.24],
      [0.78, -1.24],
    ];
    for (let w = 0; w < wheelCoords.length; w++) {
      const [wx, wz] = wheelCoords[w]!;
      const wheel = MeshBuilder.CreateCylinder(
        `trf_tpl_w_${w}`,
        { diameter: 0.64, height: 0.22, tessellation: 12 },
        scene
      );
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.32, wz);
      trimParts.push(wheel);
    }
    this._baseTrimMesh = Mesh.MergeMeshes(trimParts, true, true, undefined, false, false)!;
    this._baseTrimMesh.name = "trf_tpl_trim";
    this._baseTrimMesh.material = tireMat;
    this._baseTrimMesh.isVisible = false;
    this._baseTrimMesh.isPickable = false;

    // Shared cabin window block
    this._baseGlassMesh = MeshBuilder.CreateBox(
      "trf_tpl_glass",
      { width: 1.52, height: 0.28, depth: 1.62 },
      scene
    );
    this._baseGlassMesh.position.set(0, 0.94, -0.14);
    this._baseGlassMesh.material = glassMat;
    this._baseGlassMesh.isVisible = false;
    this._baseGlassMesh.isPickable = false;

    // Shared Havok collision shape (single box per pooled car)
    this._sharedShape = new PhysicsShapeBox(
      new Vector3(0, 0.68, 0),
      Quaternion.Identity(),
      new Vector3(config.vehicleWidth, config.vehicleHeight * 0.72, config.vehicleLength),
      scene
    );
    this._sharedShape.filterMembershipMask = CollisionLayers.vehicle;
    this._sharedShape.filterCollideMask = AMBIENT_TRAFFIC_MASK;
    this._sharedShape.material = { friction: 0.2, restitution: 0.05 };

    // Allocate pool slots once
    for (let i = 0; i < config.maxPoolCapacity; i++) {
      const root = new TransformNode(`traffic_car_${i}`, scene);
      const parkY = -120 - i * 4;
      root.position.set(0, parkY, 0);
      root.rotationQuaternion = Quaternion.Identity();
      root.setEnabled(false);

      const paintTpl = this._basePaintMeshes[i % this._basePaintMeshes.length]!;
      const paintInst = paintTpl.createInstance(`traffic_paint_${i}`);
      const trimInst = this._baseTrimMesh.createInstance(`traffic_trim_${i}`);
      const glassInst = this._baseGlassMesh.createInstance(`traffic_glass_${i}`);
      paintInst.parent = root;
      trimInst.parent = root;
      glassInst.parent = root;
      paintInst.isPickable = false;
      trimInst.isPickable = false;
      glassInst.isPickable = false;

      this.slots.push({
        index: i,
        id: `trf_${i}`,
        root,
        body: null,
        instances: [paintInst, trimInst, glassInst],
      });
    }
  }

  private makeMat(
    scene: Scene,
    name: string,
    hex: string,
    roughness: number,
    metallic: number
  ): PBRMaterial {
    const mat = new PBRMaterial(`mat_${name}`, scene);
    mat.albedoColor = Color3.FromHexString(hex);
    mat.roughness = roughness;
    mat.metallic = metallic;
    this._materials.push(mat);
    return mat;
  }

  public activateSlot(slot: PooledTrafficSlot, pos: Vector3, yaw: number): void {
    slot.root.setEnabled(true);
    if (!slot.body || slot.body.isDisposed) {
      slot.root.position.copyFrom(pos);
      if (!slot.root.rotationQuaternion) {
        slot.root.rotationQuaternion = Quaternion.Identity();
      }
      Quaternion.FromEulerAnglesToRef(0, yaw, 0, slot.root.rotationQuaternion);
      slot.root.computeWorldMatrix(true);

      const body = new PhysicsBody(slot.root, PhysicsMotionType.ANIMATED, false, this._scene);
      body.shape = this._sharedShape;
      body.setPrestepType(PhysicsPrestepType.ACTION);
      body.disablePreStep = true;
      slot.body = body;
      return;
    }
    this.teleportSlot(slot, pos, yaw);
  }

  public deactivateSlot(slot: PooledTrafficSlot): void {
    if (slot.body && !slot.body.isDisposed) {
      slot.body.dispose();
    }
    slot.body = null;
    slot.root.setEnabled(false);
    slot.root.position.set(0, -120 - slot.index * 4, 0);
    if (!slot.root.rotationQuaternion) {
      slot.root.rotationQuaternion = Quaternion.Identity();
    } else {
      slot.root.rotationQuaternion.set(0, 0, 0, 1);
    }
  }

  public teleportSlot(slot: PooledTrafficSlot, pos: Vector3, yaw: number): void {
    slot.root.position.copyFrom(pos);
    if (!slot.root.rotationQuaternion) {
      slot.root.rotationQuaternion = Quaternion.Identity();
    }
    Quaternion.FromEulerAnglesToRef(0, yaw, 0, slot.root.rotationQuaternion);
    this.syncBodyTeleport(slot);
  }

  private syncBodyTeleport(slot: PooledTrafficSlot): void {
    if (!slot.body || slot.body.isDisposed) return;
    slot.root.computeWorldMatrix(true);
    slot.body.setPrestepType(PhysicsPrestepType.TELEPORT);
    slot.body.disablePreStep = false;
    (this.physics.plugin as HavokPlugin).setPhysicsBodyTransformation(slot.body, slot.root);
    slot.body.disablePreStep = true;
    slot.body.setPrestepType(PhysicsPrestepType.ACTION);
  }

  public updateTransformKinematic(slot: PooledTrafficSlot, pos: Vector3, yaw: number): void {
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
      for (const inst of slot.instances) {
        inst.dispose();
      }
      slot.root.dispose();
    }
    this.slots.length = 0;

    this._sharedShape.dispose();
    for (const m of this._basePaintMeshes) m.dispose(false, true);
    this._basePaintMeshes.length = 0;
    this._baseTrimMesh.dispose(false, true);
    this._baseGlassMesh.dispose(false, true);
    for (const mat of this._materials) mat.dispose();
    this._materials.length = 0;
  }
}
