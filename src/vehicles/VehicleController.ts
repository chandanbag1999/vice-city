import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { InputState } from "../input/InputTypes";
import { RaycastSuspension } from "./RaycastSuspension";
import { VehicleEntity } from "./VehicleEntity";
import { VehicleRuntimeState } from "./VehicleTypes";

/**
 * Arcade-stable, physically grounded 4-wheel tire and chassis force controller.
 * Applies bounded longitudinal traction, braking, handbrake, and lateral grip impulses via Havok.
 */
export class VehicleController {
  private _steerAngle = 0;

  private readonly _runtime: VehicleRuntimeState = {
    speedMetersPerSec: 0,
    speedKmh: 0,
    forwardSpeed: 0,
    groundedWheels: 0,
    steerAngle: 0,
    isReversing: false,
    isHandbraking: false,
    isOverturned: false,
    suspensionQueryMs: 0,
    controllerUpdateMs: 0,
  };

  private readonly _chassisForward = new Vector3();
  private readonly _chassisRight = new Vector3();
  private readonly _chassisUp = new Vector3();
  private readonly _comWorld = new Vector3();
  private readonly _linVel = new Vector3();
  private readonly _angVel = new Vector3();
  private readonly _wheelFwd = new Vector3();
  private readonly _fwdPlane = new Vector3();
  private readonly _rightPlane = new Vector3();
  private readonly _normalProj = new Vector3();
  private readonly _tireApplyPoint = new Vector3();
  private readonly _r = new Vector3();
  private readonly _angCrossR = new Vector3();
  private readonly _tireVel = new Vector3();
  private readonly _impulse = new Vector3();

  constructor(private readonly suspension: RaycastSuspension) {}

  public get runtimeState(): Readonly<VehicleRuntimeState> {
    return this._runtime;
  }

  public resetState(): void {
    this._steerAngle = 0;
    this._runtime.speedMetersPerSec = 0;
    this._runtime.speedKmh = 0;
    this._runtime.forwardSpeed = 0;
    this._runtime.groundedWheels = 0;
    this._runtime.steerAngle = 0;
    this._runtime.isReversing = false;
    this._runtime.isHandbraking = false;
    this._runtime.isOverturned = false;
  }

  public step(
    vehicle: VehicleEntity,
    dt: number,
    input: InputState | null,
    isOccupied: boolean
  ): void {
    const totalStart = performance.now();
    const cfg = vehicle.config;
    const body = vehicle.body;

    // 1. Raycast suspension support step
    const suspStart = performance.now();
    const groundedWheels = this.suspension.step(vehicle, dt);
    const suspEnd = performance.now();

    // 2. Extract chassis basis and velocities
    const worldMatrix = vehicle.chassisNode.computeWorldMatrix(false);
    Vector3.TransformNormalFromFloatsToRef(0, 0, 1, worldMatrix, this._chassisForward);
    Vector3.TransformNormalFromFloatsToRef(1, 0, 0, worldMatrix, this._chassisRight);
    Vector3.TransformNormalFromFloatsToRef(0, 1, 0, worldMatrix, this._chassisUp);
    this._chassisForward.normalize();
    this._chassisRight.normalize();
    this._chassisUp.normalize();

    Vector3.TransformCoordinatesToRef(cfg.centerOfMassOffset, worldMatrix, this._comWorld);
    body.getLinearVelocityToRef(this._linVel);
    body.getAngularVelocityToRef(this._angVel);

    const horizSpeed = Math.hypot(this._linVel.x, this._linVel.z);
    const speed = groundedWheels > 0 ? horizSpeed : this._linVel.length();
    const forwardSpeed = this._linVel.dot(this._chassisForward);

    // 3. Control inputs (neutral parked idle when unoccupied)
    const throttle = isOccupied && input ? Math.max(0, Math.min(1, input.throttle)) : 0;
    const brake = isOccupied && input ? Math.max(0, Math.min(1, input.brake)) : 0;
    const steerInput = isOccupied && input ? Math.max(-1, Math.min(1, input.steer)) : 0;
    const handbrake = isOccupied && input ? input.handbrake : false;

    // Speed-dependent steering authority
    const speedRatio = Math.min(1, Math.abs(forwardSpeed) / cfg.maxForwardSpeed);
    const maxSteer =
      cfg.maxSteerLowSpeed + (cfg.maxSteerHighSpeed - cfg.maxSteerLowSpeed) * speedRatio;
    const targetSteer = steerInput * maxSteer;
    const steerStep = cfg.steerRate * dt;
    const steerDelta = targetSteer - this._steerAngle;
    if (Math.abs(steerDelta) <= steerStep) {
      this._steerAngle = targetSteer;
    } else {
      this._steerAngle += Math.sign(steerDelta) * steerStep;
    }

    // 4. Per-wheel tire traction, braking, and lateral grip forces (grounded wheels only)
    const cornerMass = cfg.mass / cfg.wheels.length;
    let drivenCount = 0;
    for (let i = 0; i < cfg.wheels.length; i++) {
      if (cfg.wheels[i]!.isDriven) drivenCount++;
    }
    const perDrivenShare = drivenCount > 0 ? 1 / drivenCount : 0;
    const perWheelShare = 1 / cfg.wheels.length;

    const isReversing = brake > 0.05 && forwardSpeed <= 0.35;

    for (let i = 0; i < cfg.wheels.length; i++) {
      const wheelCfg = cfg.wheels[i]!;
      const wheelState = vehicle.wheelStates[i]!;
      wheelState.steerAngle = wheelCfg.isSteerable ? this._steerAngle : 0;

      if (!wheelState.isGrounded || wheelState.suspensionForce <= 0) {
        // Free-spin decay while airborne (no grounded acceleration or support)
        wheelState.spinAngle += (forwardSpeed / cfg.wheelRadius) * dt * 0.5;
        continue;
      }

      // Compute steered wheel forward in world space (rotate around chassisUp)
      if (wheelState.steerAngle !== 0) {
        const c = Math.cos(wheelState.steerAngle);
        const s = Math.sin(wheelState.steerAngle);
        this._wheelFwd.set(
          this._chassisForward.x * c + this._chassisRight.x * s,
          this._chassisForward.y * c + this._chassisRight.y * s,
          this._chassisForward.z * c + this._chassisRight.z * s
        );
      } else {
        this._wheelFwd.copyFrom(this._chassisForward);
      }

      // Project onto contact plane
      const n = wheelState.hitNormalWorld;
      const fwdDotN = this._wheelFwd.dot(n);
      n.scaleToRef(fwdDotN, this._normalProj);
      this._wheelFwd.subtractToRef(this._normalProj, this._fwdPlane);
      const fwdLen = this._fwdPlane.length();
      if (fwdLen > 1e-4) {
        this._fwdPlane.scaleInPlace(1 / fwdLen);
      } else {
        this._fwdPlane.copyFrom(this._chassisForward);
      }

      Vector3.CrossToRef(n, this._fwdPlane, this._rightPlane);
      const rightLen = this._rightPlane.length();
      if (rightLen > 1e-4) {
        this._rightPlane.scaleInPlace(1 / rightLen);
      } else {
        this._rightPlane.copyFrom(this._chassisRight);
      }

      // Apply horizontal tire forces near COM height (-0.06m lever) for controlled arcade lean
      this._tireApplyPoint.set(
        wheelState.rayOriginWorld.x,
        this._comWorld.y - 0.06,
        wheelState.rayOriginWorld.z
      );

      this._tireApplyPoint.subtractToRef(this._comWorld, this._r);
      Vector3.CrossToRef(this._angVel, this._r, this._angCrossR);
      this._linVel.addToRef(this._angCrossR, this._tireVel);

      const vLong = this._tireVel.dot(this._fwdPlane);
      const vLat = this._tireVel.dot(this._rightPlane);

      // Longitudinal force calculation
      let fLong = 0;

      if (handbrake) {
        // Strong braking force opposing longitudinal velocity without reversing sign
        const stopForce = (-vLong * cornerMass) / dt;
        const maxHbk = cfg.handbrakeForce * perWheelShare;
        fLong = Math.max(-maxHbk, Math.min(maxHbk, stopForce));
      } else if (throttle > 0.05) {
        if (forwardSpeed < -0.5) {
          // Braking out of reverse
          const brakeMag = Math.min(
            cfg.serviceBrakeForce * perWheelShare,
            (Math.abs(vLong) * cornerMass) / dt
          );
          fLong = brakeMag;
        } else if (wheelCfg.isDriven) {
          const driveTaper = Math.max(0, 1 - Math.max(0, forwardSpeed) / cfg.maxForwardSpeed);
          fLong = cfg.maxDriveForce * perDrivenShare * throttle * (0.35 + 0.65 * driveTaper);
          if (forwardSpeed >= cfg.maxForwardSpeed) {
            fLong = 0;
          }
        }
      } else if (brake > 0.05) {
        if (forwardSpeed > 0.35) {
          // Service braking opposing forward motion
          const maxBrake = cfg.serviceBrakeForce * perWheelShare * brake;
          const stopForce = (Math.abs(vLong) * cornerMass) / dt;
          fLong = -Math.min(maxBrake, stopForce);
        } else if (wheelCfg.isDriven) {
          const revTaper = Math.max(0, 1 - Math.max(0, -forwardSpeed) / cfg.maxReverseSpeed);
          fLong = -cfg.maxReverseForce * perDrivenShare * brake * (0.4 + 0.6 * revTaper);
          if (forwardSpeed <= -cfg.maxReverseSpeed) {
            fLong = 0;
          }
        }
      } else {
        // Coasting rolling resistance + aero drag + idle hold at very low speed
        if (!isOccupied && Math.abs(vLong) < 0.35) {
          fLong = (-vLong * cornerMass * 0.9) / dt;
        } else {
          fLong =
            -cfg.rollingResistance * perWheelShare * vLong -
            cfg.aeroDrag * perWheelShare * vLong * Math.abs(vLong);
        }
      }

      // Lateral grip force calculation
      const baseGrip = wheelCfg.isFront
        ? cfg.lateralGripFront
        : handbrake
          ? cfg.handbrakeRearGrip
          : cfg.lateralGripRear;
      const idleGripBoost = !isOccupied && Math.abs(vLat) < 0.35 ? 0.95 : baseGrip;
      let fLat = (-vLat * cornerMass * idleGripBoost) / dt;

      // Traction circle limit bounded by normal suspension force
      const maxTireForce = cfg.tireFrictionMu * wheelState.suspensionForce;
      const horizMag = Math.hypot(fLong, fLat);
      if (horizMag > maxTireForce && horizMag > 1e-4) {
        const scale = maxTireForce / horizMag;
        fLong *= scale;
        fLat *= scale;
      }

      this._impulse.set(
        (this._fwdPlane.x * fLong + this._rightPlane.x * fLat) * dt,
        (this._fwdPlane.y * fLong + this._rightPlane.y * fLat) * dt,
        (this._fwdPlane.z * fLong + this._rightPlane.z * fLat) * dt
      );
      body.applyImpulse(this._impulse, this._tireApplyPoint);

      // Update wheel spin angle
      wheelState.spinAngle += (vLong / cfg.wheelRadius) * dt;
    }

    const totalEnd = performance.now();

    const isDeadbandIdle =
      groundedWheels >= 3 &&
      speed < 0.08 &&
      Math.abs(forwardSpeed) < 0.08 &&
      (!isOccupied || (throttle < 0.05 && brake < 0.05));
    const displaySpeed = isDeadbandIdle ? 0 : speed;
    const displayForward = isDeadbandIdle ? 0 : forwardSpeed;

    this._runtime.speedMetersPerSec = displaySpeed;
    this._runtime.speedKmh = displaySpeed * 3.6;
    this._runtime.forwardSpeed = displayForward;
    this._runtime.groundedWheels = groundedWheels;
    this._runtime.steerAngle = this._steerAngle;
    this._runtime.isReversing = isReversing;
    this._runtime.isHandbraking = handbrake;
    this._runtime.isOverturned = this._chassisUp.y < 0.35;
    this._runtime.suspensionQueryMs = suspEnd - suspStart;
    this._runtime.controllerUpdateMs = totalEnd - totalStart;
  }
}
