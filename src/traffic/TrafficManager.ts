import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PhysicsRaycastResult, type IRaycastQuery } from "@babylonjs/core/Physics/physicsRaycastResult";
import { createSeededRng, IRoadGraph, RoadNode } from "../navigation/NavigationTypes";
import { CollisionLayers } from "../physics/CollisionLayers";
import { PhysicsManager } from "../physics/PhysicsManager";
import { IntersectionController } from "./IntersectionController";
import { TrafficAgent } from "./TrafficAgent";
import { DEFAULT_TRAFFIC_CONFIG, TrafficConfig } from "./TrafficConfig";
import { TrafficVehiclePool } from "./TrafficVehiclePool";

export interface PedestrianObstacleQuery {
  readonly id: string;
  readonly active: boolean;
  readonly position: Vector3;
}

export interface TrafficRuntimeMetrics {
  activeCount: number;
  desiredCount: number;
  poolCapacity: number;
  recycleCount: number;
  lastUpdateMs: number;
  lastDecisionMs: number;
}

/**
 * Coordinates kinematic waypoint traffic agents across pooled vehicles.
 * Integrates smooth lane/curve motion every physics substep while staggering Havok
 * forward obstacle raycasts and coordinating T-intersection / crosswalk right-of-way.
 */
export class TrafficManager {
  readonly pool: TrafficVehiclePool;
  readonly agents: TrafficAgent[] = [];
  readonly config: TrafficConfig;

  private _rng: () => number;
  private _desiredActiveCount: number;
  private _recycleCount = 0;
  private _rayCursor = 0;
  private _lastUpdateMs = 0;
  private _lastDecisionMs = 0;
  private _respawnCooldown = 0;

  private readonly _rayResult = new PhysicsRaycastResult();
  private readonly _rayQuery: IRaycastQuery;
  private readonly _rayOrigin = new Vector3();
  private readonly _rayEnd = new Vector3();
  private readonly _toTarget = new Vector3();
  private readonly _deltaPos = new Vector3();
  private readonly _scratchRight = new Vector3();
  private readonly _metrics: TrafficRuntimeMetrics = {
    activeCount: 0,
    desiredCount: 0,
    poolCapacity: 0,
    recycleCount: 0,
    lastUpdateMs: 0,
    lastDecisionMs: 0,
  };

  private readonly _seedNodesOrder: readonly string[] = [
    "av_s_start",
    "side_w_start",
    "av_n_start",
    "av_s_mid_1",
    "side_e_mid",
    "av_n_south_mid",
    "av_s_stop",
    "side_w_stop",
    "av_n_north_mid",
    "av_s_mid_2",
    "av_s_int_center",
    "av_n_cw_north",
  ];

  constructor(
    scene: Scene,
    private readonly physics: PhysicsManager,
    private readonly roadGraph: IRoadGraph,
    private readonly intersection: IntersectionController,
    config: Partial<TrafficConfig> = {},
    seed = 20260701
  ) {
    this.config = { ...DEFAULT_TRAFFIC_CONFIG, ...config };
    this._desiredActiveCount = Math.min(this.config.defaultActiveCount, this.config.maxPoolCapacity);
    this._rng = createSeededRng(seed);

    this.pool = new TrafficVehiclePool(scene, physics, this.config);
    for (const slot of this.pool.slots) {
      this.agents.push(new TrafficAgent(slot));
    }

    this._rayQuery = {
      membership: CollisionLayers.vehicle,
      collideWith: CollisionLayers.dynamic | CollisionLayers.world,
      shouldHitTriggers: false,
    };

    this.reset(this._desiredActiveCount, seed);
  }

  public get desiredActiveCount(): number {
    return this._desiredActiveCount;
  }

  public setDesiredActiveCount(count: number): void {
    const clamped = Math.max(0, Math.min(this.config.maxPoolCapacity, Math.floor(count)));
    this._desiredActiveCount = clamped;

    let active = 0;
    for (const a of this.agents) {
      if (a.active) active++;
    }

    // Deactivate excess active cars immediately
    if (active > clamped) {
      for (let i = this.agents.length - 1; i >= 0 && active > clamped; i--) {
        const a = this.agents[i]!;
        if (a.active) {
          this.deactivateAgent(a);
          active--;
        }
      }
    }
  }

  public reset(activeCount = this._desiredActiveCount, seed = 20260701): void {
    this._rng = createSeededRng(seed);
    this._desiredActiveCount = Math.max(
      0,
      Math.min(this.config.maxPoolCapacity, Math.floor(activeCount))
    );
    this._recycleCount = 0;
    this._rayCursor = 0;
    this._respawnCooldown = 0;
    this.intersection.clear();

    for (const agent of this.agents) {
      this.deactivateAgent(agent);
    }

    let spawned = 0;
    const defaultPlayerVeh = new Vector3(2.1, 0, -4.0);
    for (let i = 0; i < this._seedNodesOrder.length && spawned < this._desiredActiveCount; i++) {
      const node = this.roadGraph.getNode(this._seedNodesOrder[i]!);
      if (!node || node.isTerminal) continue;
      if (!this.isNodeAreaClear(node, null, defaultPlayerVeh, null, 6.2)) continue;

      const agent = this.agents[spawned]!;
      if (this.spawnAgentAtNode(agent, node, 0)) {
        spawned++;
      }
    }

    // Open-world / dynamic chunk fallback: fill remaining slots from available graph spawns near origin
    if (spawned < this._desiredActiveCount && this.roadGraph.spawnNodes.length > 0) {
      const spawns = this.roadGraph.spawnNodes;
      const stride = Math.max(1, Math.floor(spawns.length / Math.max(1, this._desiredActiveCount)));
      for (let i = 0; i < spawns.length && spawned < this._desiredActiveCount; i++) {
        const node = spawns[(i * stride) % spawns.length]!;
        if (node.isTerminal) continue;
        if (!this.isNodeAreaClear(node, null, defaultPlayerVeh, null, 6.2)) continue;
        const agent = this.agents[spawned]!;
        if (this.spawnAgentAtNode(agent, node, 0)) {
          spawned++;
        }
      }
    }
  }

  public handleChunkUnloaded(chunkId: string): void {
    for (let i = 0; i < this.agents.length; i++) {
      const agent = this.agents[i]!;
      if (!agent.active) continue;
      if (
        agent.currentNode?.chunkId === chunkId ||
        agent.targetNode?.chunkId === chunkId ||
        agent.queuedNextNode?.chunkId === chunkId
      ) {
        this.deactivateAgent(agent);
      }
    }
  }

  private deactivateAgent(agent: TrafficAgent): void {
    if (agent.active) {
      this.intersection.releaseVehicle(agent.slot.id);
    }
    agent.resetRuntime();
    this.pool.deactivateSlot(agent.slot);
  }

  private spawnAgentAtNode(agent: TrafficAgent, node: RoadNode, initialSpeed: number): boolean {
    const next = this.roadGraph.pickNextNode(node, this._rng);
    if (!next) return false;

    agent.resetRuntime();
    agent.active = true;
    agent.currentNode = node;
    agent.targetNode = next;
    agent.queuedNextNode = this.roadGraph.pickNextNode(next, this._rng);
    agent.position.copyFrom(node.position);
    agent.forward.copyFrom(node.tangent);
    agent.yaw = Math.atan2(agent.forward.x, agent.forward.z);
    agent.speed = initialSpeed;
    agent.targetSpeed = next.targetSpeed;
    agent.state = next.laneId.startsWith("TURN_") ? "TURNING" : "CRUISING";

    this.pool.activateSlot(agent.slot, agent.position, agent.yaw);
    return true;
  }

  private isPointBlockingCorridor(
    node: RoadNode,
    px: number,
    pz: number,
    sameLaneClearance: number
  ): boolean {
    const dx = px - node.position.x;
    const dz = pz - node.position.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < 3.6 * 3.6) return true;
    const tx = node.tangent.x;
    const tz = node.tangent.z;
    const fwd = dx * tx + dz * tz;
    const lat = Math.abs(dx * tz - dz * tx);
    return lat < 2.25 && Math.abs(fwd) < sameLaneClearance;
  }

  private isNodeAreaClear(
    node: RoadNode,
    playerPos: Vector3 | null,
    playerVehPos: Vector3 | null,
    self: TrafficAgent | null,
    minClearance: number
  ): boolean {
    if (playerPos && this.isPointBlockingCorridor(node, playerPos.x, playerPos.z, 5.0)) {
      return false;
    }
    if (playerVehPos && this.isPointBlockingCorridor(node, playerVehPos.x, playerVehPos.z, minClearance)) {
      return false;
    }

    for (let i = 0; i < this.agents.length; i++) {
      const other = this.agents[i]!;
      if (!other.active || other === self) continue;
      if (this.isPointBlockingCorridor(node, other.position.x, other.position.z, minClearance)) {
        return false;
      }
    }

    return true;
  }

  public step(
    dt: number,
    playerPos: Vector3,
    isPlayerOnFoot: boolean,
    playerVehPos: Vector3,
    pedestrians: readonly PedestrianObstacleQuery[]
  ): void {
    const totalStart = performance.now();
    this.intersection.resetFrameApproaches();

    // Report active vehicle positions cleanly for crosswalk safety checks
    let activeCount = 0;
    for (let i = 0; i < this.agents.length; i++) {
      const agent = this.agents[i]!;
      if (!agent.active) continue;
      activeCount++;
      this.intersection.reportActiveVehiclePosition(
        agent.slot.id,
        agent.position.x,
        agent.position.z,
        agent.speed
      );
    }

    // Staggered Havok raycast refresh (round-robin across active agents)
    const aiStart = performance.now();
    this.refreshStaggeredRaycasts(activeCount);

    // Try spawning up to desired population safely on unobstructed spawn points near active focus
    this._respawnCooldown = Math.max(0, this._respawnCooldown - dt);
    const focus = isPlayerOnFoot ? playerPos : playerVehPos;
    if (activeCount < this._desiredActiveCount && this._respawnCooldown <= 0) {
      this.tryFillMissingAgents(focus, playerVehPos);
      this._respawnCooldown = 0.25;
    }

    for (let i = 0; i < this.agents.length; i++) {
      const agent = this.agents[i]!;
      if (!agent.active) continue;

      this.stepSingleAgent(
        agent,
        dt,
        playerPos,
        isPlayerOnFoot,
        playerVehPos,
        pedestrians,
        playerVehPos
      );
    }
    const aiEnd = performance.now();

    this._lastDecisionMs = aiEnd - aiStart;
    this._lastUpdateMs = performance.now() - totalStart;
  }

  private refreshStaggeredRaycasts(activeCount: number): void {
    if (activeCount === 0) return;

    let checks = 0;
    const totalSlots = this.agents.length;
    const limit = Math.min(this.config.raycastAgentsPerStep, activeCount);

    for (let tries = 0; tries < totalSlots && checks < limit; tries++) {
      const idx = (this._rayCursor + tries) % totalSlots;
      const agent = this.agents[idx]!;
      if (!agent.active) continue;

      const startOffset = this.config.vehicleLength * 0.5 + 0.12;
      this._rayOrigin.set(
        agent.position.x + agent.forward.x * startOffset,
        0.65,
        agent.position.z + agent.forward.z * startOffset
      );
      this._rayEnd.set(
        this._rayOrigin.x + agent.forward.x * this.config.obstacleQueryRange,
        0.65,
        this._rayOrigin.z + agent.forward.z * this.config.obstacleQueryRange
      );

      this._rayQuery.ignoreBody = agent.slot.body ?? undefined;
      this._rayResult.reset(this._rayOrigin, this._rayEnd);
      this.physics.engine.raycastToRef(
        this._rayOrigin,
        this._rayEnd,
        this._rayResult,
        this._rayQuery
      );

      agent.cachedRayObstacleDistance = this._rayResult.hasHit
        ? this._rayResult.hitDistance
        : null;
      checks++;
    }

    this._rayCursor = (this._rayCursor + 1) % totalSlots;
  }

  private tryFillMissingAgents(playerPos: Vector3, playerVehPos: Vector3): void {
    const spawns = this.roadGraph.spawnNodes;
    if (spawns.length === 0) return;

    const freeAgent = this.agents.find((a) => !a.active);
    if (!freeAgent) return;

    const startIdx = Math.floor(this._rng() * spawns.length);
    // Prefer spawns within 90m of controlled focus when world has multi-chunk spawn nodes
    for (let pass = 0; pass < 2; pass++) {
      const maxDistSq = pass === 0 ? 90 * 90 : Infinity;
      for (let s = 0; s < spawns.length; s++) {
        const node = spawns[(startIdx + s) % spawns.length]!;
        const dSq =
          (node.position.x - playerPos.x) * (node.position.x - playerPos.x) +
          (node.position.z - playerPos.z) * (node.position.z - playerPos.z);
        if (dSq > maxDistSq) continue;
        if (this.isNodeAreaClear(node, playerPos, playerVehPos, null, this.config.minSpawnClearance)) {
          if (this.spawnAgentAtNode(freeAgent, node, 2.5)) {
            return;
          }
        }
      }
    }
  }

  private stepSingleAgent(
    agent: TrafficAgent,
    dt: number,
    playerPos: Vector3,
    isPlayerOnFoot: boolean,
    playerVehPos: Vector3,
    pedestrians: readonly PedestrianObstacleQuery[],
    _pVehRef: Vector3
  ): void {
    if (!agent.targetNode) {
      this.recycleAgent(agent, playerPos, playerVehPos);
      return;
    }

    // Compute forward & right directions from current yaw
    agent.forward.set(Math.sin(agent.yaw), 0, Math.cos(agent.yaw));
    this._scratchRight.set(agent.forward.z, 0, -agent.forward.x);

    // 1. Evaluate geometric corridor obstacles + cached Havok raycast obstacle
    let nearestDist: number | null = agent.cachedRayObstacleDistance;
    let reason: string | null = nearestDist !== null ? "dynamic" : null;

    const halfLen = this.config.vehicleLength * 0.5;
    const corridorW = this.config.obstacleCorridorHalfWidth;
    const range = this.config.obstacleQueryRange;

    // 1a. Other traffic cars ahead
    for (let j = 0; j < this.agents.length; j++) {
      const other = this.agents[j]!;
      if (!other.active || other === agent) continue;
      this._deltaPos.set(other.position.x - agent.position.x, 0, other.position.z - agent.position.z);
      const fwdDist = this._deltaPos.dot(agent.forward);
      if (fwdDist < 0.5 || fwdDist > range + halfLen * 2) continue;
      const latDist = Math.abs(this._deltaPos.dot(this._scratchRight));
      if (latDist <= corridorW + 0.55) {
        const bumperGap = Math.max(0, fwdDist - this.config.vehicleLength);
        if (nearestDist === null || bumperGap < nearestDist) {
          nearestDist = bumperGap;
          reason = "traffic";
        }
      }
    }

    // 1b. Player vehicle (parked or driven: both forward corridor and direct proximity safety pause)
    this._deltaPos.set(playerVehPos.x - agent.position.x, 0, playerVehPos.z - agent.position.z);
    const pVehSq = this._deltaPos.x * this._deltaPos.x + this._deltaPos.z * this._deltaPos.z;
    if (pVehSq < 2.4 * 2.4) {
      nearestDist = 0;
      reason = "player_vehicle";
    } else {
      const pVehFwd = this._deltaPos.dot(agent.forward);
      if (pVehFwd >= 0.4 && pVehFwd <= range + 4.4) {
        const pVehLat = Math.abs(this._deltaPos.dot(this._scratchRight));
        if (pVehLat <= corridorW + 0.65) {
          const gap = Math.max(0, pVehFwd - (halfLen + 2.1));
          if (nearestDist === null || gap < nearestDist) {
            nearestDist = gap;
            reason = "player_vehicle";
          }
        }
      }
    }

    // 1c. On-foot player
    if (isPlayerOnFoot) {
      this._deltaPos.set(playerPos.x - agent.position.x, 0, playerPos.z - agent.position.z);
      const pFwd = this._deltaPos.dot(agent.forward);
      if (pFwd >= 0.3 && pFwd <= range + 2.2) {
        const pLat = Math.abs(this._deltaPos.dot(this._scratchRight));
        if (pLat <= corridorW + 0.25) {
          const gap = Math.max(0, pFwd - (halfLen + 0.45));
          if (nearestDist === null || gap < nearestDist) {
            nearestDist = gap;
            reason = "player";
          }
        }
      }
    }

    // 1d. Active pedestrians near or in lane
    for (let k = 0; k < pedestrians.length; k++) {
      const ped = pedestrians[k]!;
      if (!ped.active) continue;
      this._deltaPos.set(ped.position.x - agent.position.x, 0, ped.position.z - agent.position.z);
      const pedFwd = this._deltaPos.dot(agent.forward);
      if (pedFwd < 0.3 || pedFwd > range + 2.2) continue;
      const pedLat = Math.abs(this._deltaPos.dot(this._scratchRight));
      if (pedLat <= corridorW + 0.20) {
        const gap = Math.max(0, pedFwd - (halfLen + 0.45));
        if (nearestDist === null || gap < nearestDist) {
          nearestDist = gap;
          reason = "pedestrian";
        }
      }
    }

    agent.obstacleDistance = nearestDist;
    agent.blockedReason = reason;

    // 2. Waypoint & intersection right-of-way evaluation
    const target = agent.targetNode;
    const scopeId = target.chunkId ?? agent.currentNode?.chunkId ?? "district";
    this._toTarget.set(target.position.x - agent.position.x, 0, target.position.z - agent.position.z);
    const distToTarget = this._toTarget.length();

    let desiredSpeed = Math.min(this.config.cruiseSpeed, target.targetSpeed);
    let waitingForIntersection = false;

    if (target.isIntersectionApproach && distToTarget < 6.0) {
      const nextAfterStop = agent.queuedNextNode ?? this.roadGraph.pickNextNode(target, this._rng);
      agent.queuedNextNode = nextAfterStop;
      const intendedLane = nextAfterStop ? nextAfterStop.laneId : target.laneId;
      const granted = this.intersection.requestIntersectionAccess(
        agent.slot.id,
        intendedLane,
        target.crosswalkGuardId,
        scopeId
      );
      if (!granted) {
        waitingForIntersection = true;
        // Decelerate smoothly to stop just before the approach waypoint / stop line
        const stopCap = Math.max(0, (distToTarget - 0.8) * 1.4);
        desiredSpeed = Math.min(desiredSpeed, distToTarget <= 0.9 ? 0 : stopCap);
      }
    }

    if (target.crosswalkGuardId && this.intersection.hasPedestrianInCrosswalk(target.crosswalkGuardId, scopeId)) {
      if (distToTarget < 7.0) {
        waitingForIntersection = true;
        desiredSpeed = distToTarget <= 1.0 ? 0 : Math.min(desiredSpeed, (distToTarget - 0.9) * 1.3);
      }
    }

    // Release intersection reservation once clear onto an exterior post-intersection node
    if (
      agent.currentNode?.isIntersectionInterior &&
      !target.isIntersectionInterior &&
      !target.isIntersectionApproach
    ) {
      this.intersection.releaseVehicle(agent.slot.id);
    }

    // Track current crosswalk occupancy cleanly while crossing stripes
    const cwId = agent.currentNode?.insideCrosswalkId ?? (distToTarget < 2.2 ? target.insideCrosswalkId : null);
    this.intersection.markVehicleInCrosswalk(cwId, agent.slot.id, scopeId);

    // 3. Apply obstacle following / braking policy
    let brakingForObstacle = false;
    if (nearestDist !== null) {
      const dynamicStopDist =
        this.config.safeFollowGap + (agent.speed * agent.speed) / (2 * this.config.brakeDeceleration * 0.7);
      if (nearestDist <= 1.6) {
        desiredSpeed = 0;
        brakingForObstacle = true;
      } else if (nearestDist <= dynamicStopDist) {
        const ratio = Math.max(0, (nearestDist - 1.6) / Math.max(0.5, dynamicStopDist - 1.6));
        desiredSpeed = Math.min(desiredSpeed, this.config.cruiseSpeed * ratio * 0.75);
        brakingForObstacle = true;
      }
    }

    // 4. Deadlock / stall recovery check (if waiting too long without progress, recover or recycle cleanly)
    if (desiredSpeed < 0.05 && agent.speed < 0.15) {
      agent.waitSeconds += dt;
      if (agent.waitSeconds > 12.0 && reason !== "player_vehicle" && reason !== "player") {
        // Relocate persistently gridlocked or fallen-prop-blocked traffic to a clear spawn
        this.recycleAgent(agent, playerPos, playerVehPos);
        return;
      }
      if (agent.waitSeconds > 8.0 && !reason) {
        agent.recoverSeconds = 0.4;
        this.intersection.releaseVehicle(agent.slot.id);
      }
    } else {
      agent.waitSeconds = 0;
    }

    if (agent.recoverSeconds > 0) {
      agent.recoverSeconds = Math.max(0, agent.recoverSeconds - dt);
      desiredSpeed = 0;
    }

    // 5. Longitudinal velocity update
    if (agent.speed < desiredSpeed) {
      agent.speed = Math.min(desiredSpeed, agent.speed + this.config.acceleration * dt);
    } else if (agent.speed > desiredSpeed) {
      const decel =
        nearestDist !== null && nearestDist < 2.0
          ? this.config.emergencyDeceleration
          : this.config.brakeDeceleration;
      agent.speed = Math.max(desiredSpeed, agent.speed - decel * dt);
    }

    // 6. Advance position and smooth yaw steering
    if (distToTarget > 0.05 && agent.speed > 0.01) {
      const desiredYaw = Math.atan2(this._toTarget.x, this._toTarget.z);
      let yawDiff = desiredYaw - agent.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      const maxYawStep = (target.laneId.startsWith("TURN_") ? 4.8 : 3.2) * dt;
      agent.yaw += Math.max(-maxYawStep, Math.min(maxYawStep, yawDiff));

      agent.forward.set(Math.sin(agent.yaw), 0, Math.cos(agent.yaw));
      const moveStep = Math.min(agent.speed * dt, distToTarget + 0.15);
      agent.position.x += agent.forward.x * moveStep;
      agent.position.z += agent.forward.z * moveStep;
    }

    // 7. Update agent state classification
    if (agent.recoverSeconds > 0) {
      agent.state = "RECOVERING";
    } else if (waitingForIntersection && agent.speed < 0.35) {
      agent.state = "WAITING_INTERSECTION";
    } else if (agent.speed < 0.15) {
      agent.state = "STOPPED";
    } else if (brakingForObstacle && agent.speed < desiredSpeed + 1.5) {
      agent.state = reason === "traffic" && agent.speed > 1.0 ? "FOLLOWING" : "BRAKING";
    } else if (target.laneId.startsWith("TURN_")) {
      agent.state = "TURNING";
    } else {
      agent.state = "CRUISING";
    }

    // 8. Sync kinematic mesh + Havok ANIMATED body transform
    this.pool.updateTransformKinematic(agent.slot, agent.position, agent.yaw);

    // 9. Check waypoint arrival -> advance or recycle at route terminus
    const remainSq =
      (target.position.x - agent.position.x) * (target.position.x - agent.position.x) +
      (target.position.z - agent.position.z) * (target.position.z - agent.position.z);
    if (remainSq <= 0.85 * 0.85) {
      if (target.isTerminal) {
        this.recycleAgent(agent, playerPos, playerVehPos);
        return;
      }

      agent.currentNode = target;
      const next = agent.queuedNextNode ?? this.roadGraph.pickNextNode(target, this._rng);
      agent.queuedNextNode = null;
      agent.targetNode = next;
      if (!next) {
        this.recycleAgent(agent, playerPos, playerVehPos);
      }
    }
  }

  private recycleAgent(agent: TrafficAgent, playerPos: Vector3, playerVehPos: Vector3): void {
    this.intersection.releaseVehicle(agent.slot.id);
    agent.completedRoutes++;
    this._recycleCount++;

    const spawns = this.roadGraph.spawnNodes;
    if (spawns.length > 0) {
      const startIdx = Math.floor(this._rng() * spawns.length);
      for (let pass = 0; pass < 2; pass++) {
        const maxDistSq = pass === 0 ? 96 * 96 : Infinity;
        for (let i = 0; i < spawns.length; i++) {
          const spawn = spawns[(startIdx + i) % spawns.length]!;
          const dSq =
            (spawn.position.x - playerPos.x) * (spawn.position.x - playerPos.x) +
            (spawn.position.z - playerPos.z) * (spawn.position.z - playerPos.z);
          if (dSq > maxDistSq) continue;
          if (
            this.isNodeAreaClear(
              spawn,
              playerPos,
              playerVehPos,
              agent,
              this.config.minSpawnClearance
            )
          ) {
            if (this.spawnAgentAtNode(agent, spawn, 3.0)) {
              return;
            }
          }
        }
      }
    }

    // All spawn points busy right now -> return cleanly to pool until a slot opens
    this.deactivateAgent(agent);
  }

  public getMetrics(): Readonly<TrafficRuntimeMetrics> {
    let activeCount = 0;
    for (let i = 0; i < this.agents.length; i++) {
      if (this.agents[i]!.active) activeCount++;
    }
    this._metrics.activeCount = activeCount;
    this._metrics.desiredCount = this._desiredActiveCount;
    this._metrics.poolCapacity = this.pool.slots.length;
    this._metrics.recycleCount = this._recycleCount;
    this._metrics.lastUpdateMs = this._lastUpdateMs;
    this._metrics.lastDecisionMs = this._lastDecisionMs;
    return this._metrics;
  }

  public dispose(): void {
    this.pool.dispose();
    this.agents.length = 0;
  }
}
