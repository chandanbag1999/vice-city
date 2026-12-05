import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CROSSWALK_ZONES, CrosswalkId, RoadLaneId } from "../navigation/NavigationTypes";

interface VehicleReservation {
  readonly vehicleId: string;
  readonly scopeId: string;
  readonly laneId: RoadLaneId;
  ageSeconds: number;
}

interface PedestrianOccupancy {
  readonly pedId: string;
  ageSeconds: number;
}

interface ApproachingVehicleRecord {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly speed: number;
}

interface IntersectionScope {
  readonly activeHolders: Map<string, VehicleReservation>;
  readonly waitQueue: string[];
  readonly expiredCooldowns: Map<string, number>;
  readonly pedsInCrosswalk: Map<CrosswalkId, Map<string, PedestrianOccupancy>>;
  readonly vehiclesInCrosswalk: Map<CrosswalkId, Set<string>>;
  originX: number;
  originZ: number;
}

const MAX_INTERSECTION_HOLD_SECONDS = 5.0;
const MAX_CROSSWALK_HOLD_SECONDS = 8.0;
const MIN_EXPIRY_COOLDOWN_SECONDS = 0.6;
const ALL_CROSSWALK_IDS: readonly CrosswalkId[] = [
  "CROSSWALK_SOUTH",
  "CROSSWALK_NORTH",
  "CROSSWALK_SIDE",
  "CROSSWALK_WEST",
  "CROSSWALK_EAST",
];

function computeCrosswalkBounds(
  cwId: CrosswalkId,
  originX: number,
  originZ: number
): { minX: number; maxX: number; minZ: number; maxZ: number; centerX: number; centerZ: number } {
  if (originX === 0 && originZ === 0) {
    const legacy = CROSSWALK_ZONES.find((c) => c.id === cwId);
    if (legacy) return legacy;
  }
  switch (cwId) {
    case "CROSSWALK_SOUTH":
      return {
        minX: originX - 4.4,
        maxX: originX + 4.4,
        minZ: originZ - 7.3,
        maxZ: originZ - 4.7,
        centerX: originX,
        centerZ: originZ - 6.0,
      };
    case "CROSSWALK_NORTH":
      return {
        minX: originX - 4.4,
        maxX: originX + 4.4,
        minZ: originZ + 4.7,
        maxZ: originZ + 7.3,
        centerX: originX,
        centerZ: originZ + 6.0,
      };
    case "CROSSWALK_WEST":
      return {
        minX: originX - 7.3,
        maxX: originX - 4.7,
        minZ: originZ - 4.4,
        maxZ: originZ + 4.4,
        centerX: originX - 6.0,
        centerZ: originZ,
      };
    case "CROSSWALK_EAST":
    case "CROSSWALK_SIDE":
      return {
        minX: originX + 4.7,
        maxX: originX + 7.3,
        minZ: originZ - 4.4,
        maxZ: originZ + 4.4,
        centerX: originX + 6.0,
        centerZ: originZ,
      };
  }
}

/**
 * Coordinates intersection right-of-way reservations and crosswalk occupancy between
 * ambient traffic vehicles and crossing pedestrians, scoped per district/chunk intersection.
 */
export class IntersectionController {
  private readonly _scopes = new Map<string, IntersectionScope>();
  private readonly _approachingVehiclePos: ApproachingVehicleRecord[] = [];
  private readonly _activeHolderIdsScratch: string[] = [];
  private readonly _occupiedCrosswalksScratch: CrosswalkId[] = [];

  constructor() {
    this.getOrCreateScope("district", 0, 0);
  }

  private getOrCreateScope(scopeId: string, originX = 0, originZ = 0): IntersectionScope {
    let scope = this._scopes.get(scopeId);
    if (!scope) {
      const pedsInCrosswalk = new Map<CrosswalkId, Map<string, PedestrianOccupancy>>();
      const vehiclesInCrosswalk = new Map<CrosswalkId, Set<string>>();
      for (const cwId of ALL_CROSSWALK_IDS) {
        pedsInCrosswalk.set(cwId, new Map());
        vehiclesInCrosswalk.set(cwId, new Set());
      }
      scope = {
        activeHolders: new Map(),
        waitQueue: [],
        expiredCooldowns: new Map(),
        pedsInCrosswalk,
        vehiclesInCrosswalk,
        originX,
        originZ,
      };
      this._scopes.set(scopeId, scope);
    } else if (originX !== 0 || originZ !== 0) {
      scope.originX = originX;
      scope.originZ = originZ;
    }
    return scope;
  }

  public registerScopeOrigin(scopeId: string, originX: number, originZ: number): void {
    this.getOrCreateScope(scopeId, originX, originZ);
  }

  public clearScope(scopeId: string): void {
    this._scopes.delete(scopeId);
  }

  public step(dt: number): void {
    for (const scope of this._scopes.values()) {
      for (const [vehId, res] of scope.activeHolders) {
        res.ageSeconds += dt;
        if (res.ageSeconds >= MAX_INTERSECTION_HOLD_SECONDS) {
          scope.activeHolders.delete(vehId);
          scope.expiredCooldowns.set(vehId, MIN_EXPIRY_COOLDOWN_SECONDS);
        }
      }

      for (const [vehId, rem] of scope.expiredCooldowns) {
        const next = rem - dt;
        if (next <= 0) scope.expiredCooldowns.delete(vehId);
        else scope.expiredCooldowns.set(vehId, next);
      }

      for (const pedMap of scope.pedsInCrosswalk.values()) {
        for (const [pedId, occ] of pedMap) {
          occ.ageSeconds += dt;
          if (occ.ageSeconds >= MAX_CROSSWALK_HOLD_SECONDS) {
            pedMap.delete(pedId);
          }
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
    if (
      (a === "AVENUE_NORTH" && b === "AVENUE_SOUTH") ||
      (a === "AVENUE_SOUTH" && b === "AVENUE_NORTH") ||
      (a === "SIDE_EAST" && b === "SIDE_WEST") ||
      (a === "SIDE_WEST" && b === "SIDE_EAST")
    ) {
      return false;
    }
    return true;
  }

  public requestIntersectionAccess(
    vehicleId: string,
    intendedLane: RoadLaneId,
    guardCrosswalkId: CrosswalkId | null,
    scopeId = "district"
  ): boolean {
    const scope = this.getOrCreateScope(scopeId);

    if (guardCrosswalkId && this.hasPedestrianInCrosswalk(guardCrosswalkId, scopeId)) {
      this.enqueueWaiter(scope, vehicleId);
      return false;
    }

    if (scope.activeHolders.has(vehicleId)) {
      this.removeWaiter(scope, vehicleId);
      return true;
    }

    if (scope.expiredCooldowns.has(vehicleId)) {
      return false;
    }

    this.enqueueWaiter(scope, vehicleId);
    if (scope.waitQueue.length > 0 && scope.waitQueue[0] !== vehicleId) {
      const headConflict = this.hasActiveConflict(scope, intendedLane);
      if (headConflict || scope.waitQueue.length > 1) {
        return false;
      }
    }

    if (this.hasActiveConflict(scope, intendedLane)) {
      return false;
    }

    this.removeWaiter(scope, vehicleId);
    scope.activeHolders.set(vehicleId, {
      vehicleId,
      scopeId,
      laneId: intendedLane,
      ageSeconds: 0,
    });
    return true;
  }

  private hasActiveConflict(scope: IntersectionScope, lane: RoadLaneId): boolean {
    for (const holder of scope.activeHolders.values()) {
      if (this.lanesConflict(holder.laneId, lane)) {
        return true;
      }
    }
    return false;
  }

  public releaseVehicle(vehicleId: string): void {
    for (const scope of this._scopes.values()) {
      scope.activeHolders.delete(vehicleId);
      this.removeWaiter(scope, vehicleId);
      for (const vehSet of scope.vehiclesInCrosswalk.values()) {
        vehSet.delete(vehicleId);
      }
    }
  }

  public markVehicleInCrosswalk(
    cwId: CrosswalkId | null,
    vehicleId: string,
    scopeId = "district"
  ): void {
    const scope = this.getOrCreateScope(scopeId);
    for (const [id, set] of scope.vehiclesInCrosswalk) {
      if (id === cwId) set.add(vehicleId);
      else set.delete(vehicleId);
    }
  }

  public hasPedestrianInCrosswalk(cwId: CrosswalkId, scopeId = "district"): boolean {
    const scope = this._scopes.get(scopeId);
    if (!scope) return false;
    const map = scope.pedsInCrosswalk.get(cwId);
    return map ? map.size > 0 : false;
  }

  public canPedestrianCross(
    cwId: CrosswalkId,
    playerVehPos: Vector3,
    playerVehSpeed: number,
    scopeId = "district"
  ): boolean {
    const scope = this.getOrCreateScope(scopeId);
    const vehInCw = scope.vehiclesInCrosswalk.get(cwId);
    if (vehInCw && vehInCw.size > 0) return false;

    const zone = computeCrosswalkBounds(cwId, scope.originX, scope.originZ);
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

  public markPedestrianInCrosswalk(
    cwId: CrosswalkId | null,
    pedId: string,
    scopeId = "district"
  ): void {
    if (!cwId) {
      this.releasePedestrian(pedId);
      return;
    }
    const scope = this.getOrCreateScope(scopeId);
    for (const [id, map] of scope.pedsInCrosswalk) {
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
    for (const scope of this._scopes.values()) {
      for (const map of scope.pedsInCrosswalk.values()) {
        map.delete(pedId);
      }
    }
  }

  public get activeHolderIds(): readonly string[] {
    this._activeHolderIdsScratch.length = 0;
    for (const scope of this._scopes.values()) {
      for (const id of scope.activeHolders.keys()) {
        this._activeHolderIdsScratch.push(id);
      }
    }
    return this._activeHolderIdsScratch;
  }

  public getOccupiedCrosswalks(): readonly CrosswalkId[] {
    this._occupiedCrosswalksScratch.length = 0;
    for (const scope of this._scopes.values()) {
      for (const [id, map] of scope.pedsInCrosswalk) {
        if (map.size > 0 && !this._occupiedCrosswalksScratch.includes(id)) {
          this._occupiedCrosswalksScratch.push(id);
        }
      }
    }
    return this._occupiedCrosswalksScratch;
  }

  public clear(): void {
    this._approachingVehiclePos.length = 0;
    for (const scope of this._scopes.values()) {
      scope.activeHolders.clear();
      scope.waitQueue.length = 0;
      scope.expiredCooldowns.clear();
      for (const map of scope.pedsInCrosswalk.values()) map.clear();
      for (const set of scope.vehiclesInCrosswalk.values()) set.clear();
    }
  }

  private enqueueWaiter(scope: IntersectionScope, vehicleId: string): void {
    if (!scope.waitQueue.includes(vehicleId)) {
      scope.waitQueue.push(vehicleId);
    }
  }

  private removeWaiter(scope: IntersectionScope, vehicleId: string): void {
    const idx = scope.waitQueue.indexOf(vehicleId);
    if (idx !== -1) scope.waitQueue.splice(idx, 1);
  }
}
