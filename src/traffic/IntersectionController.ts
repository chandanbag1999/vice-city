import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CROSSWALK_ZONES, CrosswalkId, RoadLaneId } from "../navigation/NavigationTypes";

interface VehicleReservation {
  readonly vehicleId: string;
  readonly laneId: RoadLaneId;
  ageSeconds: number;
}

interface PedestrianOccupancy {
  readonly pedId: string;
  ageSeconds: number;
}

const MAX_INTERSECTION_HOLD_SECONDS = 5.0;
const MAX_CROSSWALK_HOLD_SECONDS = 8.0;
const MIN_EXPIRY_COOLDOWN_SECONDS = 0.6;

/**
 * Coordinates T-intersection right-of-way reservations and crosswalk occupancy between
 * ambient traffic vehicles and crossing pedestrians.
 * Includes monotonic age tracking and expiration limits to prevent permanent deadlocks.
 */
export class IntersectionController {
  private readonly _activeHolders = new Map<string, VehicleReservation>();
  private readonly _waitQueue: string[] = [];
  private readonly _expiredCooldowns = new Map<string, number>();

  private readonly _pedsInCrosswalk = new Map<CrosswalkId, Map<string, PedestrianOccupancy>>();
  private readonly _vehiclesInCrosswalk = new Map<CrosswalkId, Set<string>>();
  private readonly _approachingVehiclePos: { id: string; x: number; z: number; speed: number }[] = [];

  constructor() {
    for (const cw of CROSSWALK_ZONES) {
      this._pedsInCrosswalk.set(cw.id, new Map());
      this._vehiclesInCrosswalk.set(cw.id, new Set());
    }
  }

  public step(dt: number): void {
    // Age active intersection reservations and expel stalled holders to avoid gridlock
    for (const [vehId, res] of this._activeHolders) {
      res.ageSeconds += dt;
      if (res.ageSeconds >= MAX_INTERSECTION_HOLD_SECONDS) {
        this._activeHolders.delete(vehId);
        this._expiredCooldowns.set(vehId, MIN_EXPIRY_COOLDOWN_SECONDS);
      }
    }

    for (const [vehId, rem] of this._expiredCooldowns) {
      const next = rem - dt;
      if (next <= 0) this._expiredCooldowns.delete(vehId);
      else this._expiredCooldowns.set(vehId, next);
    }

    // Expire stale pedestrian crosswalk occupancy if an agent is recycled or removed mid-crossing
    for (const pedMap of this._pedsInCrosswalk.values()) {
      for (const [pedId, occ] of pedMap) {
        occ.ageSeconds += dt;
        if (occ.ageSeconds >= MAX_CROSSWALK_HOLD_SECONDS) {
          pedMap.delete(pedId);
        }
      }
    }
  }

  public resetFrameApproaches(): void {
    this._approachingVehiclePos.length = 0;
  }

  public reportActiveVehiclePosition(id: string, x: number, z: number, speed: number): void {
    this._approachingVehiclePos.push({ id, x, z, speed });
  }

  private lanesConflict(a: RoadLaneId, b: RoadLaneId): boolean {
    if (a === b) return false;
    // Opposing straight through-traffic on Main Avenue does not intersect
    if (
      (a === "AVENUE_NORTH" && b === "AVENUE_SOUTH") ||
      (a === "AVENUE_SOUTH" && b === "AVENUE_NORTH")
    ) {
      return false;
    }
    return true;
  }

  public requestIntersectionAccess(
    vehicleId: string,
    intendedLane: RoadLaneId,
    guardCrosswalkId: CrosswalkId | null
  ): boolean {
    // 1. Always yield if pedestrians currently occupy the guarded crosswalk
    if (guardCrosswalkId && this.hasPedestrianInCrosswalk(guardCrosswalkId)) {
      this.enqueueWaiter(vehicleId);
      return false;
    }

    // 2. If already holding an active reservation, allow continuing through
    if (this._activeHolders.has(vehicleId)) {
      this.removeWaiter(vehicleId);
      return true;
    }

    // 3. Respect post-timeout cooldown briefly so another blocked branch can drain
    if (this._expiredCooldowns.has(vehicleId)) {
      return false;
    }

    // 4. FIFO fairness: if another waiter arrived earlier, let head try first unless it conflicts anyway
    this.enqueueWaiter(vehicleId);
    if (this._waitQueue.length > 0 && this._waitQueue[0] !== vehicleId) {
      // Allow non-conflicting straight traffic past while waiting vehicle is blocked only if needed
      const headConflict = this.hasActiveConflict(intendedLane);
      if (headConflict || this._waitQueue.length > 1) {
        return false;
      }
    }

    if (this.hasActiveConflict(intendedLane)) {
      return false;
    }

    this.removeWaiter(vehicleId);
    this._activeHolders.set(vehicleId, {
      vehicleId,
      laneId: intendedLane,
      ageSeconds: 0,
    });
    return true;
  }

  private hasActiveConflict(lane: RoadLaneId): boolean {
    for (const holder of this._activeHolders.values()) {
      if (this.lanesConflict(holder.laneId, lane)) {
        return true;
      }
    }
    return false;
  }

  public releaseVehicle(vehicleId: string): void {
    this._activeHolders.delete(vehicleId);
    this.removeWaiter(vehicleId);
    for (const vehSet of this._vehiclesInCrosswalk.values()) {
      vehSet.delete(vehicleId);
    }
  }

  public markVehicleInCrosswalk(cwId: CrosswalkId | null, vehicleId: string): void {
    for (const [id, set] of this._vehiclesInCrosswalk) {
      if (id === cwId) set.add(vehicleId);
      else set.delete(vehicleId);
    }
  }

  public hasPedestrianInCrosswalk(cwId: CrosswalkId): boolean {
    const map = this._pedsInCrosswalk.get(cwId);
    return map ? map.size > 0 : false;
  }

  public canPedestrianCross(
    cwId: CrosswalkId,
    playerVehPos: Vector3,
    playerVehSpeed: number
  ): boolean {
    const vehInCw = this._vehiclesInCrosswalk.get(cwId);
    if (vehInCw && vehInCw.size > 0) return false;

    const zone = CROSSWALK_ZONES.find((c) => c.id === cwId);
    if (!zone) return true;

    // Check player vehicle proximity/speed near this crosswalk
    const pMinX = zone.minX - 2.5;
    const pMaxX = zone.maxX + 2.5;
    const pMinZ = zone.minZ - 2.5;
    const pMaxZ = zone.maxZ + 2.5;
    if (
      playerVehPos.x >= pMinX &&
      playerVehPos.x <= pMaxX &&
      playerVehPos.z >= pMinZ &&
      playerVehPos.z <= pMaxZ
    ) {
      return false;
    }
    const playerDist = Math.hypot(playerVehPos.x - zone.centerX, playerVehPos.z - zone.centerZ);
    if (playerDist < 8.5 && playerVehSpeed > 2.2) {
      return false;
    }

    // Check all active ambient vehicles approaching fast near this crosswalk
    for (let i = 0; i < this._approachingVehiclePos.length; i++) {
      const av = this._approachingVehiclePos[i]!;
      const dx = Math.abs(av.x - zone.centerX);
      const dz = Math.abs(av.z - zone.centerZ);
      const nearZone =
        av.x >= zone.minX - 2.5 &&
        av.x <= zone.maxX + 2.5 &&
        av.z >= zone.minZ - 2.5 &&
        av.z <= zone.maxZ + 2.5;
      if (nearZone) return false;
      if (dx < 5.0 && dz < 5.0 && av.speed > 1.5) return false;
    }

    return true;
  }

  public markPedestrianInCrosswalk(cwId: CrosswalkId | null, pedId: string): void {
    for (const [id, map] of this._pedsInCrosswalk) {
      if (id === cwId) {
        if (!map.has(pedId)) {
          map.set(pedId, { pedId, ageSeconds: 0 });
        }
      } else {
        map.delete(pedId);
      }
    }
  }

  public releasePedestrian(pedId: string): void {
    for (const map of this._pedsInCrosswalk.values()) {
      map.delete(pedId);
    }
  }

  public get activeHolderIds(): string[] {
    return Array.from(this._activeHolders.keys());
  }

  public getOccupiedCrosswalks(): CrosswalkId[] {
    const res: CrosswalkId[] = [];
    for (const [id, map] of this._pedsInCrosswalk) {
      if (map.size > 0) res.push(id);
    }
    return res;
  }

  public clear(): void {
    this._activeHolders.clear();
    this._waitQueue.length = 0;
    this._expiredCooldowns.clear();
    this._approachingVehiclePos.length = 0;
    for (const map of this._pedsInCrosswalk.values()) map.clear();
    for (const set of this._vehiclesInCrosswalk.values()) set.clear();
  }

  private enqueueWaiter(vehicleId: string): void {
    if (!this._waitQueue.includes(vehicleId)) {
      this._waitQueue.push(vehicleId);
    }
  }

  private removeWaiter(vehicleId: string): void {
    const idx = this._waitQueue.indexOf(vehicleId);
    if (idx !== -1) this._waitQueue.splice(idx, 1);
  }
}
