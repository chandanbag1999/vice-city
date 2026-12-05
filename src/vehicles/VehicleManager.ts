import { Scene } from "@babylonjs/core/scene";
import { MaterialLibrary } from "../environment/materials/MaterialLibrary";
import { InputState } from "../input/InputTypes";
import { PhysicsManager } from "../physics/PhysicsManager";
import { DEFAULT_VEHICLE_CONFIG } from "./VehicleConfig";
import { VehicleConfig, VehicleRuntimeState } from "./VehicleTypes";
import { VehicleEntity } from "./VehicleEntity";
import { RaycastSuspension } from "./RaycastSuspension";
import { VehicleController } from "./VehicleController";

/**
 * Coordinates vehicle creation, fixed-step physics updates, visual synchronization,
 * spawn/out-of-world reset, and full resource disposal.
 */
export class VehicleManager {
  readonly vehicle: VehicleEntity;
  readonly suspension: RaycastSuspension;
  readonly controller: VehicleController;

  private _lastBrakeInput = false;
  private _lastOccupied = false;

  constructor(
    scene: Scene,
    physics: PhysicsManager,
    materials: MaterialLibrary,
    config: VehicleConfig = DEFAULT_VEHICLE_CONFIG
  ) {
    this.vehicle = new VehicleEntity(scene, physics, materials, config);
    this.suspension = new RaycastSuspension(physics);
    this.controller = new VehicleController(this.suspension);
  }

  public get runtimeState(): Readonly<VehicleRuntimeState> {
    return this.controller.runtimeState;
  }

  public step(dt: number, input: InputState | null, isOccupied: boolean): void {
    this._lastOccupied = isOccupied;
    this._lastBrakeInput = Boolean(
      isOccupied && input && (input.brake > 0.1 || input.handbrake)
    );
    this.controller.step(this.vehicle, dt, input, isOccupied);

    // Explicit out-of-world safety recovery (never forces upright during normal driving)
    if (this.vehicle.position.y < -20) {
      this.resetVehicle();
    }
  }

  public syncVisuals(): void {
    this.vehicle.model.syncWheels(this.vehicle.wheelStates);
  }

  public syncLights(headlightsOn: boolean): void {
    const isReversing = this._lastOccupied && this.runtimeState.isReversing;
    const isBraking =
      this._lastBrakeInput ||
      (this._lastOccupied && this.runtimeState.isHandbraking);
    this.vehicle.model.updateLights(headlightsOn, isBraking, isReversing);
  }

  public resetVehicle(): void {
    this.vehicle.resetPose(this.vehicle.config.spawnPose);
    this.controller.resetState();
  }

  public dispose(): void {
    this.vehicle.dispose();
  }
}
