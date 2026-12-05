import { Scene } from "@babylonjs/core/scene";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PhysicsShapeCapsule } from "@babylonjs/core/Physics/v2/physicsShape";
import { PhysicsRaycastResult, type IRaycastQuery } from "@babylonjs/core/Physics/physicsRaycastResult";
import { ProximityCastResult } from "@babylonjs/core/Physics/proximityCastResult";
import { type IPhysicsShapeProximityCastQuery } from "@babylonjs/core/Physics/physicsShapeProximityCastQuery";
import { InputState } from "../input/InputTypes";
import { InputService } from "../input/InputService";
import { CollisionLayers } from "../physics/CollisionLayers";
import { PhysicsManager } from "../physics/PhysicsManager";
import { PlayerController } from "../player/PlayerController";
import { ThirdPersonCamera } from "../camera/ThirdPersonCamera";
import { VehicleCamera } from "../camera/VehicleCamera";
import { VehicleManager } from "../vehicles/VehicleManager";
import { VehicleHUD } from "../ui/VehicleHUD";
import { ControlMode } from "./ControlMode";

/**
 * Coordinates safe, edge-triggered control transfers between ON_FOOT and DRIVING modes.
 * Validates proximity/speed on entry, removes character capsule from Havok while driving,
 * and sweeps full-capsule clearance across candidate sides before permitting exit.
 */
export class PlayerVehicleInteraction {
  private _mode: ControlMode = "ON_FOOT";
  private _wasInteractPressed = false;
  private _pendingInteract = false;
  private _pendingJump = false;
  private _statusBannerTimer = 0;
  private _statusBannerText: string | null = null;
  private _canEnter = false;
  private _onBeforeReset?: (x: number, z: number) => void;

  private readonly _exitCapsuleShape: PhysicsShapeCapsule;
  private readonly _proximityQuery: IPhysicsShapeProximityCastQuery;
  private readonly _inputProxResult = new ProximityCastResult();
  private readonly _hitProxResult = new ProximityCastResult();
  private readonly _groundRay = new PhysicsRaycastResult();
  private readonly _groundRayQuery: IRaycastQuery;

  private readonly _doorPos = new Vector3();
  private readonly _candWorld = new Vector3();
  private readonly _rayFrom = new Vector3();
  private readonly _rayTo = new Vector3();
  private readonly _capsuleCenter = new Vector3();
  private readonly _exitPos = new Vector3();

  private readonly _exitOffsets: readonly Vector3[] = [
    new Vector3(-1.55, 0, 0.15), // Preferred: driver left side
    new Vector3(1.55, 0, 0.15),  // Alternative: passenger right side
    new Vector3(0, 0, -2.90),    // Fallback: rear
    new Vector3(0, 0, 2.90),     // Fallback: front
  ];

  constructor(
    private readonly scene: Scene,
    private readonly physics: PhysicsManager,
    private readonly player: PlayerController,
    private readonly vehicles: VehicleManager,
    private readonly onFootCamera: ThirdPersonCamera,
    private readonly vehicleCamera: VehicleCamera,
    private readonly inputService: InputService,
    private readonly hud: VehicleHUD
  ) {
    const r = player.config.characterRadius;
    const h = player.config.characterHeight;
    this._exitCapsuleShape = new PhysicsShapeCapsule(
      new Vector3(0, h * 0.5 - r, 0),
      new Vector3(0, -h * 0.5 + r, 0),
      r,
      scene
    );
    this._exitCapsuleShape.filterMembershipMask = CollisionLayers.player;
    this._exitCapsuleShape.filterCollideMask =
      CollisionLayers.world | CollisionLayers.dynamic | CollisionLayers.vehicle;

    this._proximityQuery = {
      shape: this._exitCapsuleShape,
      position: new Vector3(),
      rotation: Quaternion.Identity(),
      maxDistance: 0.02,
      shouldHitTriggers: false,
    };

    this._groundRayQuery = {
      membership: CollisionLayers.player,
      collideWith: CollisionLayers.world,
      shouldHitTriggers: false,
    };
  }

  public get mode(): ControlMode {
    return this._mode;
  }

  public get isDriving(): boolean {
    return this._mode === "DRIVING";
  }

  public get canEnterNearbyVehicle(): boolean {
    return this._canEnter;
  }

  public get activeCamera() {
    return this.isDriving ? this.vehicleCamera : this.onFootCamera;
  }

  /**
   * Latches short edge-triggered vehicle interact and jump presses at render-frame rate so
   * presses are never lost on frames with 0 physics substeps and never fire multiple times across >1 substeps.
   */
  public captureFrameInput(input: InputState): void {
    const pressed = input.interactVehicle;
    if (pressed && !this._wasInteractPressed) {
      this._pendingInteract = true;
    }
    this._wasInteractPressed = pressed;

    if (input.jump && this._mode === "ON_FOOT") {
      this._pendingJump = true;
    }
  }

  public stepSubstep(dt: number, input: InputState): void {
    if (this._statusBannerTimer > 0) {
      this._statusBannerTimer = Math.max(0, this._statusBannerTimer - dt);
      if (this._statusBannerTimer === 0) {
        this._statusBannerText = null;
      }
    }

    const vehicle = this.vehicles.vehicle;
    const vehState = this.vehicles.runtimeState;

    if (this._mode === "ON_FOOT") {
      vehicle.getDriverDoorWorldPositionToRef(this._doorPos);
      const distToDoor = Vector3.Distance(this.player.position, this._doorPos);
      const distToChassis = Vector3.Distance(this.player.position, vehicle.position);
      const inRange =
        distToDoor <= vehicle.config.entryMaxDistance ||
        distToChassis <= vehicle.config.entryMaxDistance + 0.6;
      const speedOk = vehicle.getSpeedMetersPerSec() <= vehicle.config.maxEntrySpeed;
      const uprightOk = !vehState.isOverturned;
      this._canEnter = inRange && speedOk && uprightOk;

      if (this._pendingInteract) {
        this._pendingInteract = false;
        if (inRange) {
          if (!uprightOk) {
            this.showStatusBanner("Vehicle overturned", 1.5);
          } else if (!speedOk) {
            this.showStatusBanner("Vehicle moving too fast", 1.5);
          } else {
            this.enterVehicle();
          }
        }
      }

      if (this._mode === "ON_FOOT") {
        const hadJump = input.jump;
        if (this._pendingJump) {
          (input as { jump: boolean }).jump = true;
          this._pendingJump = false;
        }
        this.player.update(dt, input, this.onFootCamera.yaw);
        (input as { jump: boolean }).jump = hadJump;
        this.vehicles.step(dt, input, false);
      }
    } else if (this._mode === "DRIVING") {
      this._canEnter = false;
      if (this._pendingInteract) {
        this._pendingInteract = false;
        this.tryExitVehicle();
      }

      if (this._mode === "DRIVING") {
        this.vehicles.step(dt, input, true);
      }
    }
  }

  private enterVehicle(): void {
    this._mode = "ENTERING_VEHICLE";
    this.player.setCollisionActive(false);
    this.inputService.setControlMode("DRIVING");
    this.inputService.setVehiclePromptVisible(false);

    this.vehicleCamera.syncFromCamera(
      this.onFootCamera.camera,
      this.vehicles.vehicle.chassisNode,
      this.onFootCamera.yaw
    );
    this.scene.activeCamera = this.vehicleCamera.camera;

    this._mode = "DRIVING";
    this._statusBannerText = null;
    this._statusBannerTimer = 0;
  }

  private tryExitVehicle(): boolean {
    const vehicle = this.vehicles.vehicle;
    if (vehicle.getSpeedMetersPerSec() > vehicle.config.maxExitSpeed) {
      this.showStatusBanner("Slow down to exit", 1.5);
      return false;
    }

    if (!this.findSafeExitPosition(this._exitPos)) {
      this.showStatusBanner("Exit blocked", 1.5);
      return false;
    }

    this._mode = "EXITING_VEHICLE";
    this.player.setCollisionActive(true, this._exitPos);
    this.inputService.setControlMode("ON_FOOT");

    this.onFootCamera.syncFromCamera(
      this.vehicleCamera.camera,
      this.vehicleCamera.yaw,
      this.vehicleCamera.pitch
    );
    this.scene.activeCamera = this.onFootCamera.camera;

    this._mode = "ON_FOOT";
    this._statusBannerText = null;
    this._statusBannerTimer = 0;
    return true;
  }

  private findSafeExitPosition(outPos: Vector3): boolean {
    const vehicle = this.vehicles.vehicle;
    const worldMatrix = vehicle.chassisNode.computeWorldMatrix(false);
    const halfHeight = this.player.config.characterHeight / 2;

    for (let i = 0; i < this._exitOffsets.length; i++) {
      const localOffset = this._exitOffsets[i]!;
      Vector3.TransformCoordinatesToRef(localOffset, worldMatrix, this._candWorld);

      // 1. Validate walkable ground under the candidate exit spot
      this._rayFrom.set(this._candWorld.x, vehicle.position.y + 1.2, this._candWorld.z);
      this._rayTo.set(this._candWorld.x, vehicle.position.y - 2.5, this._candWorld.z);
      this._groundRay.reset(this._rayFrom, this._rayTo);
      this.physics.engine.raycastToRef(
        this._rayFrom,
        this._rayTo,
        this._groundRay,
        this._groundRayQuery
      );

      if (!this._groundRay.hasHit || this._groundRay.hitNormalWorld.y < 0.8) {
        continue;
      }

      const groundY = this._groundRay.hitPointWorld.y;
      // Check full player capsule clearance above ground (+0.08m margin avoids floor contact flag)
      this._capsuleCenter.set(this._candWorld.x, groundY + halfHeight + 0.08, this._candWorld.z);
      this._proximityQuery.position.copyFrom(this._capsuleCenter);
      this._inputProxResult.reset();
      this._hitProxResult.reset();
      this.physics.plugin.shapeProximity(
        this._proximityQuery,
        this._inputProxResult,
        this._hitProxResult
      );

      if (!this._hitProxResult.hasHit) {
        outPos.set(this._candWorld.x, groundY + 0.02, this._candWorld.z);
        return true;
      }
    }

    return false;
  }

  private showStatusBanner(message: string, durationSec: number): void {
    this._statusBannerText = message;
    this._statusBannerTimer = durationSec;
  }

  public setBeforeResetCallback(cb: (x: number, z: number) => void): void {
    this._onBeforeReset = cb;
  }

  public resetVehicleAndMode(placePlayerOnFoot = false): void {
    const vPos = this.vehicles.vehicle.config.spawnPose.position;
    this._onBeforeReset?.(vPos.x, vPos.z);
    if (placePlayerOnFoot && this._mode === "DRIVING") {
      this._mode = "EXITING_VEHICLE";
      this.player.setCollisionActive(true, new Vector3(vPos.x - 2.1, 0.2, vPos.z));
      this.inputService.setControlMode("ON_FOOT");
      this.onFootCamera.resetToAnchor(this.player.position, 0, 0.28);
      this.scene.activeCamera = this.onFootCamera.camera;
      this._mode = "ON_FOOT";
    }
    this.vehicles.resetVehicle();
    if (this._mode === "DRIVING") {
      this.vehicleCamera.resetToVehicle(this.vehicles.vehicle.chassisNode);
    }
    this._pendingInteract = false;
    this._statusBannerText = null;
    this._statusBannerTimer = 0;
  }

  public updateVisualsAndCamera(dt: number, input: InputState): void {
    this.vehicles.syncVisuals();

    if (this._mode === "DRIVING") {
      const state = this.vehicles.runtimeState;
      this.vehicleCamera.update(
        dt,
        this.vehicles.vehicle.chassisNode,
        state.forwardSpeed,
        input
      );
      this.hud.setDrivingState(
        true,
        state.speedKmh,
        state.forwardSpeed,
        state.groundedWheels,
        state.isHandbraking,
        state.isOverturned
      );
      this.hud.setPrompt(this._statusBannerText);
    } else {
      this.onFootCamera.update(dt, this.player.position, input);
      this.hud.setDrivingState(false, 0, 0, 0, false, false);
      this.inputService.setVehiclePromptVisible(this._canEnter);

      if (this._statusBannerText) {
        this.hud.setPrompt(this._statusBannerText);
      } else if (this._canEnter) {
        this.hud.setPrompt("Press [F] or Tap DRIVE to Enter Vehicle");
      } else {
        this.hud.setPrompt(null);
      }
    }
  }

  public dispose(): void {
    this._exitCapsuleShape.dispose();
  }
}
