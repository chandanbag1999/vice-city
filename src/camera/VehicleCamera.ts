import { Scene } from "@babylonjs/core/scene";
import { TargetCamera } from "@babylonjs/core/Cameras/targetCamera";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { InputState } from "../input/InputTypes";
import { CameraProbe } from "../physics/CameraProbe";

export interface VehicleCameraConfig {
  readonly baseDistance: number;
  readonly maxSpeedDistance: number;
  readonly minDistance: number;
  readonly anchorHeight: number;
  readonly baseFov: number;
  readonly maxFov: number;
  readonly minPitch: number;
  readonly maxPitch: number;
  readonly positionDamping: number;
  readonly distanceRecoverySpeed: number;
  readonly autoAlignRate: number;
  readonly manualLookHoldSeconds: number;
  readonly maxForwardSpeedRef: number;
}

export const DEFAULT_VEHICLE_CAMERA_CONFIG: VehicleCameraConfig = {
  baseDistance: 5.4,
  maxSpeedDistance: 6.4,
  minDistance: 1.5,
  anchorHeight: 1.35,
  baseFov: 1.08,
  maxFov: 1.24,
  minPitch: -0.08,
  maxPitch: 1.05,
  positionDamping: 10.0,
  distanceRecoverySpeed: 5.5,
  autoAlignRate: 3.2,
  manualLookHoldSeconds: 1.6,
  maxForwardSpeedRef: 20.0,
};

/**
 * Dedicated third-person follow camera for driving mode.
 * Shares CameraProbe against static world geometry, keeps horizontal heading stable without
 * inheriting chassis roll/pitch, and expands follow distance & FOV slightly with speed.
 */
export class VehicleCamera {
  private readonly _camera: TargetCamera;
  private readonly _config: VehicleCameraConfig;
  private _yaw = 0;
  private _yawOffset = 0;
  private _pitch = 0.24;
  private _currentDistance: number;
  private _manualLookTimer = 0;

  private readonly _anchor = new Vector3();
  private readonly _desiredPos = new Vector3();
  private readonly _cameraDir = new Vector3();
  private readonly _lookTarget = new Vector3();
  private readonly _chassisForward = new Vector3();

  constructor(
    scene: Scene,
    private readonly probe: CameraProbe,
    config: Partial<VehicleCameraConfig> = {}
  ) {
    this._config = { ...DEFAULT_VEHICLE_CAMERA_CONFIG, ...config };
    this._currentDistance = this._config.baseDistance;

    this._camera = new TargetCamera("vehicleThirdPersonCamera", new Vector3(0, 3, -6), scene);
    this._camera.fov = this._config.baseFov;
    this._camera.minZ = 0.2;
    this._camera.maxZ = 320.0;
  }

  public get camera(): TargetCamera {
    return this._camera;
  }

  public get yaw(): number {
    return this._yaw;
  }

  public get pitch(): number {
    return this._pitch;
  }

  public get currentDistance(): number {
    return this._currentDistance;
  }

  private extractChassisYaw(chassisNode: TransformNode): number {
    const m = chassisNode.computeWorldMatrix(false);
    Vector3.TransformNormalFromFloatsToRef(0, 0, 1, m, this._chassisForward);
    return Math.atan2(this._chassisForward.x, this._chassisForward.z);
  }

  private normalizeAngle(a: number): number {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  public resetToVehicle(chassisNode: TransformNode, yawOffset = 0, pitch = 0.24): void {
    const chassisYaw = this.extractChassisYaw(chassisNode);
    this._yawOffset = yawOffset;
    this._yaw = this.normalizeAngle(chassisYaw + this._yawOffset);
    this._pitch = Math.max(this._config.minPitch, Math.min(this._config.maxPitch, pitch));
    this._currentDistance = this._config.baseDistance;
    this._manualLookTimer = 0;

    const p = chassisNode.position;
    this._anchor.set(p.x, p.y + this._config.anchorHeight, p.z);

    const cosPitch = Math.cos(this._pitch);
    const sinPitch = Math.sin(this._pitch);
    this._cameraDir.set(
      -Math.sin(this._yaw) * cosPitch,
      sinPitch,
      -Math.cos(this._yaw) * cosPitch
    );
    this._desiredPos.set(
      this._anchor.x + this._cameraDir.x * this._currentDistance,
      this._anchor.y + this._cameraDir.y * this._currentDistance,
      this._anchor.z + this._cameraDir.z * this._currentDistance
    );

    this.probe.constrain(this._anchor, this._desiredPos);
    this._lookTarget.copyFrom(this._anchor);
    this._camera.position.copyFrom(this._desiredPos);
    this._camera.setTarget(this._lookTarget);
    this._camera.fov = this._config.baseFov;
  }

  /**
   * Smooth handoff from the on-foot camera upon entering the vehicle.
   */
  public syncFromCamera(source: TargetCamera, chassisNode: TransformNode, currentYaw: number): void {
    const chassisYaw = this.extractChassisYaw(chassisNode);
    this._yaw = this.normalizeAngle(currentYaw);
    this._yawOffset = this.normalizeAngle(this._yaw - chassisYaw);
    this._pitch = 0.24;
    this._manualLookTimer = 0.35;
    this._camera.position.copyFrom(source.position);
    this._lookTarget.copyFrom(source.getTarget());
    this._camera.setTarget(this._lookTarget);
    this._camera.fov = source.fov;
    this._currentDistance = Math.max(
      this._config.minDistance,
      Math.min(this._config.baseDistance, Vector3.Distance(this._lookTarget, this._camera.position))
    );
  }

  public update(
    deltaTime: number,
    chassisNode: TransformNode,
    forwardSpeed: number,
    input: InputState
  ): void {
    const dt = Math.min(deltaTime, 0.1);
    const chassisYaw = this.extractChassisYaw(chassisNode);

    if (Math.abs(input.lookX) > 1e-4 || Math.abs(input.lookY) > 1e-4) {
      this._yawOffset = this.normalizeAngle(this._yawOffset + input.lookX);
      this._pitch = Math.max(
        this._config.minPitch,
        Math.min(this._config.maxPitch, this._pitch - input.lookY)
      );
      this._manualLookTimer = this._config.manualLookHoldSeconds;
    } else {
      if (this._manualLookTimer > 0) {
        this._manualLookTimer = Math.max(0, this._manualLookTimer - dt);
      } else if (Math.abs(forwardSpeed) > 1.2) {
        const alignBlend = 1 - Math.exp(-dt * this._config.autoAlignRate);
        this._yawOffset *= 1 - alignBlend;
      }
    }

    this._yaw = this.normalizeAngle(chassisYaw + this._yawOffset);

    const p = chassisNode.position;
    this._anchor.set(p.x, p.y + this._config.anchorHeight, p.z);

    const speedRatio = Math.min(1, Math.abs(forwardSpeed) / this._config.maxForwardSpeedRef);
    const desiredArmLength =
      this._config.baseDistance + (this._config.maxSpeedDistance - this._config.baseDistance) * speedRatio;

    const targetFov =
      this._config.baseFov + (this._config.maxFov - this._config.baseFov) * speedRatio;
    this._camera.fov += (targetFov - this._camera.fov) * Math.min(1, dt * 6.0);

    const cosPitch = Math.cos(this._pitch);
    const sinPitch = Math.sin(this._pitch);
    this._cameraDir.set(
      -Math.sin(this._yaw) * cosPitch,
      sinPitch,
      -Math.cos(this._yaw) * cosPitch
    );

    this._desiredPos.copyFrom(this._cameraDir).scaleInPlace(desiredArmLength).addInPlace(this._anchor);
    this.probe.constrain(this._anchor, this._desiredPos);

    const targetDist = Math.max(this._config.minDistance, Vector3.Distance(this._anchor, this._desiredPos));
    this._currentDistance =
      targetDist < this._currentDistance
        ? targetDist
        : this._currentDistance +
          (targetDist - this._currentDistance) *
            (1 - Math.exp(-dt * this._config.distanceRecoverySpeed));

    this._desiredPos.set(
      this._anchor.x + this._cameraDir.x * this._currentDistance,
      this._anchor.y + this._cameraDir.y * this._currentDistance,
      this._anchor.z + this._cameraDir.z * this._currentDistance
    );

    const posBlend = Math.min(1.0, dt * this._config.positionDamping);
    this._camera.position.x += (this._desiredPos.x - this._camera.position.x) * posBlend;
    this._camera.position.y += (this._desiredPos.y - this._camera.position.y) * posBlend;
    this._camera.position.z += (this._desiredPos.z - this._camera.position.z) * posBlend;

    // Revalidate post-damping position so camera never clips into walls or ground
    this.probe.constrain(this._anchor, this._camera.position);

    this._lookTarget.x += (this._anchor.x - this._lookTarget.x) * posBlend;
    this._lookTarget.y += (this._anchor.y - this._lookTarget.y) * posBlend;
    this._lookTarget.z += (this._anchor.z - this._lookTarget.z) * posBlend;

    this._camera.setTarget(this._lookTarget);
  }

  public dispose(): void {
    this._camera.dispose();
  }
}
