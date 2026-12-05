import { chunkIdFromCoord, isChunkInWorldGrid, worldToChunkCoord } from "../world/ChunkCoordinates";
import { DEFAULT_WORLD_CONFIG, WorldConfig } from "../world/WorldConfig";
import { computeRoadArms } from "../world/WorldLayout";

export interface RouteWaypoint2D {
  x: number;
  z: number;
}

export interface NavigationGuidance {
  readonly distanceMeters: number;
  readonly worldBearingRad: number;
  readonly relativeBearingRad: number;
  readonly waypoints: readonly RouteWaypoint2D[];
  readonly waypointCount: number;
  readonly routeComputeMs: number;
  readonly mode: "road_grid" | "direct_fallback";
}

/**
 * Pure world-descriptor route planner across the 24-block road lattice.
 * Computes road-aligned guidance even when destination chunks are UNLOADED,
 * never forces chunk loads, and caches waypoints until chunk or target changes.
 */
export class ObjectiveNavigation {
  private readonly _waypoints: RouteWaypoint2D[] = Array.from({ length: 32 }, () => ({ x: 0, z: 0 }));
  private _waypointCount = 0;

  private _lastFromCx = Number.NaN;
  private _lastFromCz = Number.NaN;
  private _lastTargetX = Number.NaN;
  private _lastTargetZ = Number.NaN;
  private _routeComputeMs = 0;
  private _routeMode: "road_grid" | "direct_fallback" = "road_grid";

  private readonly _scratchFrom = { x: 0, z: 0 };
  private readonly _scratchTo = { x: 0, z: 0 };
  private readonly _queueX = new Int32Array(32);
  private readonly _queueZ = new Int32Array(32);
  private readonly _parentIdx = new Int32Array(32);
  private readonly _visited = new Uint8Array(32);

  readonly guidance: NavigationGuidance = {
    distanceMeters: 0,
    worldBearingRad: 0,
    relativeBearingRad: 0,
    waypoints: this._waypoints,
    waypointCount: 0,
    routeComputeMs: 0,
    mode: "road_grid",
  };

  constructor(private readonly worldConfig: WorldConfig = DEFAULT_WORLD_CONFIG) {}

  public reset(): void {
    this._lastFromCx = Number.NaN;
    this._lastFromCz = Number.NaN;
    this._lastTargetX = Number.NaN;
    this._lastTargetZ = Number.NaN;
    this._waypointCount = 0;
    this._routeComputeMs = 0;
  }

  public update(
    entityX: number,
    entityZ: number,
    cameraYawRad: number,
    targetX: number,
    targetZ: number
  ): Readonly<NavigationGuidance> {
    const dx = targetX - entityX;
    const dz = targetZ - entityZ;
    const distanceMeters = Math.hypot(dx, dz);
    const worldBearingRad = distanceMeters > 0.001 ? Math.atan2(dx, dz) : 0;

    let rel = worldBearingRad - cameraYawRad;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;

    const fromC = worldToChunkCoord(entityX, entityZ, this.worldConfig.chunkSize, this._scratchFrom);
    if (
      fromC.x !== this._lastFromCx ||
      fromC.z !== this._lastFromCz ||
      Math.abs(targetX - this._lastTargetX) > 0.25 ||
      Math.abs(targetZ - this._lastTargetZ) > 0.25
    ) {
      this.recomputeRoute(entityX, entityZ, fromC.x, fromC.z, targetX, targetZ);
    }

    const g = this.guidance as {
      distanceMeters: number;
      worldBearingRad: number;
      relativeBearingRad: number;
      waypointCount: number;
      routeComputeMs: number;
      mode: "road_grid" | "direct_fallback";
    };
    g.distanceMeters = distanceMeters;
    g.worldBearingRad = worldBearingRad;
    g.relativeBearingRad = rel;
    g.waypointCount = this._waypointCount;
    g.routeComputeMs = this._routeComputeMs;
    g.mode = this._routeMode;
    return this.guidance;
  }

  private recomputeRoute(
    entityX: number,
    entityZ: number,
    fromCx: number,
    fromCz: number,
    targetX: number,
    targetZ: number
  ): void {
    const t0 = performance.now();
    this._lastFromCx = fromCx;
    this._lastFromCz = fromCz;
    this._lastTargetX = targetX;
    this._lastTargetZ = targetZ;

    const toC = worldToChunkCoord(targetX, targetZ, this.worldConfig.chunkSize, this._scratchTo);
    const cols = this.worldConfig.maxChunkX - this.worldConfig.minChunkX + 1;
    const rows = this.worldConfig.maxChunkZ - this.worldConfig.minChunkZ + 1;
    const total = cols * rows;

    if (
      !isChunkInWorldGrid(fromCx, fromCz, this.worldConfig) ||
      !isChunkInWorldGrid(toC.x, toC.z, this.worldConfig) ||
      total > 32
    ) {
      this._routeMode = "direct_fallback";
      this._waypoints[0]!.x = entityX;
      this._waypoints[0]!.z = entityZ;
      this._waypoints[1]!.x = targetX;
      this._waypoints[1]!.z = targetZ;
      this._waypointCount = 2;
      this._routeComputeMs = performance.now() - t0;
      return;
    }

    const toIdx = (cx: number, cz: number): number =>
      (cz - this.worldConfig.minChunkZ) * cols + (cx - this.worldConfig.minChunkX);

    this._visited.fill(0);
    this._parentIdx.fill(-1);

    const startIdx = toIdx(fromCx, fromCz);
    const goalIdx = toIdx(toC.x, toC.z);
    let head = 0;
    let tail = 0;
    this._visited[startIdx] = 1;
    this._queueX[tail] = fromCx;
    this._queueZ[tail] = fromCz;
    tail++;

    let found = startIdx === goalIdx;
    const dirs: readonly [number, number][] = [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ];

    while (head < tail && !found) {
      const cx = this._queueX[head]!;
      const cz = this._queueZ[head]!;
      const cIdx = toIdx(cx, cz);
      head++;

      const arms = computeRoadArms(cx, cz, this.worldConfig);
      for (let d = 0; d < dirs.length; d++) {
        const [dx, dz] = dirs[d]!;
        const armOpen =
          (dx === 0 && dz === 1 && arms.north) ||
          (dx === 0 && dz === -1 && arms.south) ||
          (dx === 1 && dz === 0 && arms.east) ||
          (dx === -1 && dz === 0 && arms.west);
        if (!armOpen) continue;

        const nx = cx + dx;
        const nz = cz + dz;
        if (!isChunkInWorldGrid(nx, nz, this.worldConfig)) continue;
        const nIdx = toIdx(nx, nz);
        if (this._visited[nIdx]) continue;

        this._visited[nIdx] = 1;
        this._parentIdx[nIdx] = cIdx;
        this._queueX[tail] = nx;
        this._queueZ[tail] = nz;
        tail++;
        if (nIdx === goalIdx) {
          found = true;
          break;
        }
      }
    }

    if (!found) {
      this._routeMode = "direct_fallback";
      this._waypoints[0]!.x = entityX;
      this._waypoints[0]!.z = entityZ;
      this._waypoints[1]!.x = targetX;
      this._waypoints[1]!.z = targetZ;
      this._waypointCount = 2;
      this._routeComputeMs = performance.now() - t0;
      return;
    }

    // Reconstruct chunk chain in reverse, then emit road-centerline intersection points
    const chain: number[] = [];
    let walk = goalIdx;
    while (walk !== -1) {
      chain.push(walk);
      if (walk === startIdx) break;
      walk = this._parentIdx[walk]!;
    }
    chain.reverse();

    this._routeMode = "road_grid";
    let count = 0;
    this._waypoints[count]!.x = entityX;
    this._waypoints[count]!.z = entityZ;
    count++;

    const cs = this.worldConfig.chunkSize;
    for (let i = 0; i < chain.length && count < this._waypoints.length - 1; i++) {
      const idx = chain[i]!;
      const rCz = Math.floor(idx / cols) + this.worldConfig.minChunkZ;
      const rCx = (idx % cols) + this.worldConfig.minChunkX;
      const wx = rCx * cs;
      const wz = rCz * cs;
      // Avoid backtracking slightly behind entity on its current block center when target is ahead
      if (i === 0 && chain.length > 1) {
        const nextIdx = chain[1]!;
        const nCz = Math.floor(nextIdx / cols) + this.worldConfig.minChunkZ;
        const nCx = (nextIdx % cols) + this.worldConfig.minChunkX;
        const nxWorld = nCx * cs;
        const nzWorld = nCz * cs;
        if (Math.hypot(targetX - nxWorld, targetZ - nzWorld) < Math.hypot(targetX - wx, targetZ - wz)) {
          continue;
        }
      }
      this._waypoints[count]!.x = wx;
      this._waypoints[count]!.z = wz;
      count++;
    }

    this._waypoints[count]!.x = targetX;
    this._waypoints[count]!.z = targetZ;
    count++;

    this._waypointCount = count;
    this._routeComputeMs = performance.now() - t0;
  }

  public static chunkIdAt(x: number, z: number, config: WorldConfig = DEFAULT_WORLD_CONFIG): string {
    const cx = Math.floor((x + config.chunkHalfSize) / config.chunkSize);
    const cz = Math.floor((z + config.chunkHalfSize) / config.chunkSize);
    return chunkIdFromCoord(cx, cz);
  }
}
