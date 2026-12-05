import { ObjectiveVehicleRule } from "../missions/MissionTypes";

/**
 * Pure geometric spatial overlap & swept XZ segment-to-circle test
 * preventing high-speed vehicle checkpoint tunneling without allocating Havok triggers.
 */
export function segmentIntersectsCircleXZ(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  radius: number
): boolean {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = cx - ax;
  const wz = cz - az;
  const lenSq = vx * vx + vz * vz;

  let closestX = ax;
  let closestZ = az;
  if (lenSq > 1e-8) {
    const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq));
    closestX = ax + vx * t;
    closestZ = az + vz * t;
  }

  const dx = closestX - cx;
  const dz = closestZ - cz;
  return dx * dx + dz * dz <= radius * radius;
}

export function isVehicleRuleSatisfied(rule: ObjectiveVehicleRule, isDriving: boolean): boolean {
  if (rule === "any") return true;
  if (rule === "in_vehicle") return isDriving;
  return !isDriving;
}

export interface SpatialTriggerEvalParams {
  readonly prevX: number;
  readonly prevZ: number;
  readonly curX: number;
  readonly curY: number;
  readonly curZ: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly radius: number;
  readonly isDriving: boolean;
  readonly vehicleRule: ObjectiveVehicleRule;
  readonly speedMetersPerSec: number;
  readonly maxSpeedMetersPerSec?: number;
}

export function evaluateSweptCheckpointTrigger(p: SpatialTriggerEvalParams): boolean {
  if (!isVehicleRuleSatisfied(p.vehicleRule, p.isDriving)) {
    return false;
  }
  if (p.maxSpeedMetersPerSec !== undefined && p.speedMetersPerSec > p.maxSpeedMetersPerSec) {
    return false;
  }
  if (Math.abs(p.curY - p.targetY) > 4.5) {
    return false;
  }
  return segmentIntersectsCircleXZ(
    p.prevX,
    p.prevZ,
    p.curX,
    p.curZ,
    p.targetX,
    p.targetZ,
    p.radius
  );
}
