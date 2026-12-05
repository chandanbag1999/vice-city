import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { createSeededRng, ISidewalkGraph, SidewalkNode } from "../navigation/NavigationTypes";
import { PhysicsManager } from "../physics/PhysicsManager";
import { IntersectionController } from "../traffic/IntersectionController";
import { PedestrianObstacleQuery } from "../traffic/TrafficManager";
import { PedestrianAgent } from "./PedestrianAgent";
import { DEFAULT_PEDESTRIAN_CONFIG, PedestrianConfig } from "./PedestrianConfig";
import { PedestrianPool } from "./PedestrianPool";

export interface PedestrianVehicleQuery {
  readonly position: Vector3;
  readonly speed: number;
}

export interface PedestrianRuntimeMetrics {
  activeCount: number;
  desiredCount: number;
  poolCapacity: number;
  crossingCount: number;
  lastUpdateMs: number;
  lastDecisionMs: number;
}

/**
 * Coordinates pooled sidewalk pedestrians, crosswalk waiting/crossing handshakes,
 * sidewalk clamping, static obstacle sidestepping, and local crowd/player avoidance.
 */
export class PedestrianManager {
  readonly pool: PedestrianPool;
  readonly agents: PedestrianAgent[] = [];
  readonly config: PedestrianConfig;

  private _rng: () => number;
  private _desiredActiveCount: number;
  private _lastUpdateMs = 0;
  private _lastDecisionMs = 0;
  private _decisionCursor = 0;

  private readonly _toTarget = new Vector3();
  private readonly _steerDir = new Vector3();
  private readonly _avoidVec = new Vector3();
  private readonly _obstacleQueries: PedestrianObstacleQuery[] = [];
  private readonly _metrics: PedestrianRuntimeMetrics = {
    activeCount: 0,
    desiredCount: 0,
    poolCapacity: 0,
    crossingCount: 0,
    lastUpdateMs: 0,
    lastDecisionMs: 0,
  };

  constructor(
    scene: Scene,
    physics: PhysicsManager,
    private readonly sidewalkGraph: ISidewalkGraph,
    private readonly intersection: IntersectionController,
    config: Partial<PedestrianConfig> = {},
    seed = 20260702
  ) {
    this.config = { ...DEFAULT_PEDESTRIAN_CONFIG, ...config };
    this._desiredActiveCount = Math.min(
      this.config.defaultActiveCount,
      this.config.maxPoolCapacity
    );
    this._rng = createSeededRng(seed);

    this.pool = new PedestrianPool(scene, physics, this.config);
    for (const slot of this.pool.slots) {
      const agent = new PedestrianAgent(slot);
      this.agents.push(agent);
      this._obstacleQueries.push(agent);
    }

    this.reset(this._desiredActiveCount, seed);
  }

  public get desiredActiveCount(): number {
    return this._desiredActiveCount;
  }

  public get obstacleQueries(): readonly PedestrianObstacleQuery[] {
    return this._obstacleQueries;
  }

  public setDesiredActiveCount(count: number): void {
    const clamped = Math.max(0, Math.min(this.config.maxPoolCapacity, Math.floor(count)));
    this._desiredActiveCount = clamped;

    let active = 0;
    for (const a of this.agents) {
      if (a.active) active++;
    }

    if (active > clamped) {
      for (let i = this.agents.length - 1; i >= 0 && active > clamped; i--) {
        const a = this.agents[i]!;
        if (a.active) {
          this.deactivateAgent(a);
          active--;
        }
      }
    } else if (active < clamped) {
      for (let i = 0; i < this.agents.length && active < clamped; i++) {
        const a = this.agents[i]!;
        if (!a.active) {
          this.spawnAtLeastCrowdedNode(a);
          active++;
        }
      }
    }
  }

  public reset(activeCount = this._desiredActiveCount, seed = 20260702): void {
    this._rng = createSeededRng(seed);
    this._desiredActiveCount = Math.max(
      0,
      Math.min(this.config.maxPoolCapacity, Math.floor(activeCount))
    );
    this._decisionCursor = 0;

    for (const a of this.agents) {
      this.deactivateAgent(a);
    }

    const spawns = this.sidewalkGraph.spawnNodes;
    if (spawns.length === 0) return;

    for (let i = 0; i < this._desiredActiveCount; i++) {
      const agent = this.agents[i]!;
      this.spawnAtLeastCrowdedNode(agent, i);
    }
  }

  private deactivateAgent(agent: PedestrianAgent): void {
    if (agent.active) {
      this.intersection.releasePedestrian(agent.slot.id);
    }
    agent.resetRuntime();
    this.pool.deactivateSlot(agent.slot);
  }

  public handleChunkUnloaded(chunkId: string): void {
    for (let i = 0; i < this.agents.length; i++) {
      const agent = this.agents[i]!;
      if (!agent.active) continue;
      if (agent.currentNode?.chunkId === chunkId || agent.targetNode?.chunkId === chunkId) {
        this.deactivateAgent(agent);
      }
    }
  }

  private spawnAtLeastCrowdedNode(
    agent: PedestrianAgent,
    hintIdx = 0,
    focusX = 0,
    focusZ = 0
  ): void {
    const spawns = this.sidewalkGraph.spawnNodes;
    if (spawns.length === 0) return;

    // Pick candidate node with largest nearest-neighbor gap (biased near active focus when multi-chunk)
    let bestNode = spawns[hintIdx % spawns.length]!;
    let bestScore = -1;

    const maxPreferredSq = 88 * 88;
    for (let pass = 0; pass < 2; pass++) {
      const limitSq = pass === 0 ? maxPreferredSq : Infinity;
      let foundInPass = false;
      for (let i = 0; i < spawns.length; i++) {
        const cand = spawns[(hintIdx + i) % spawns.length]!;
        const fDx = cand.position.x - focusX;
        const fDz = cand.position.z - focusZ;
        if (fDx * fDx + fDz * fDz > limitSq) continue;
        foundInPass = true;

        let minDistSq = 9999;
        for (let j = 0; j < this.agents.length; j++) {
          const other = this.agents[j]!;
          if (!other.active) continue;
          const dx = other.position.x - cand.position.x;
          const dz = other.position.z - cand.position.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < minDistSq) minDistSq = dSq;
        }
        // Small seeded jitter when nodes tie so reuse distributes cleanly
        const score = minDistSq + this._rng() * 0.8;
        if (score > bestScore) {
          bestScore = score;
          bestNode = cand;
        }
      }
      if (foundInPass) break;
    }

    const next = this.sidewalkGraph.pickNeighbor(bestNode, null, this._rng) ?? bestNode;
    agent.resetRuntime();
    agent.active = true;
    agent.currentNode = bestNode;
    agent.targetNode = next;
    agent.previousNodeId = null;

    // Small lateral offset on wider sidewalks to avoid exact line-marching
    const jitterX = (this._rng() - 0.5) * 0.6;
    const jitterZ = (this._rng() - 0.5) * 0.6;
    agent.position.set(bestNode.position.x + jitterX, bestNode.position.y, bestNode.position.z + jitterZ);
    agent.baseSpeed =
      this.config.minWalkSpeed +
      this._rng() * (this.config.maxWalkSpeed - this.config.minWalkSpeed);
    agent.currentSpeed = agent.baseSpeed;
    agent.yaw = Math.atan2(
      next.position.x - agent.position.x,
      next.position.z - agent.position.z
    );
    agent.state = "WALKING";

    this.pool.activateSlot(agent.slot, agent.position, agent.yaw);
  }

  public step(
    dt: number,
    playerPos: Vector3,
    isPlayerOnFoot: boolean,
    playerVehPos: Vector3,
    playerVehSpeed: number,
    trafficVehicles: readonly PedestrianVehicleQuery[]
  ): void {
    const totalStart = performance.now();
    const aiStart = performance.now();

    // Advance cursor for staggered destination / recovery heuristics (~4-5 Hz per agent)
    this._decisionCursor = (this._decisionCursor + 1) % 3;

    // Refill any active slots freed by unloaded chunks around current controlled entity focus
    let activeCount = 0;
    for (let i = 0; i < this.agents.length; i++) {
      if (this.agents[i]!.active) activeCount++;
    }
    if (activeCount < this._desiredActiveCount && this.sidewalkGraph.spawnNodes.length > 0) {
      const focusX = isPlayerOnFoot ? playerPos.x : playerVehPos.x;
      const focusZ = isPlayerOnFoot ? playerPos.z : playerVehPos.z;
      for (let i = 0; i < this.agents.length && activeCount < this._desiredActiveCount; i++) {
        const agent = this.agents[i]!;
        if (!agent.active) {
          this.spawnAtLeastCrowdedNode(agent, i, focusX, focusZ);
          activeCount++;
        }
      }
    }

    for (let i = 0; i < this.agents.length; i++) {
      const agent = this.agents[i]!;
      if (!agent.active) continue;

      const runSlowDecision = i % 3 === this._decisionCursor;
      this.stepSingleAgent(
        agent,
        dt,
        runSlowDecision,
        playerPos,
        isPlayerOnFoot,
        playerVehPos,
        playerVehSpeed,
        trafficVehicles
      );
    }

    const aiEnd = performance.now();
    this._lastDecisionMs = aiEnd - aiStart;
    this._lastUpdateMs = performance.now() - totalStart;
  }

  private stepSingleAgent(
    agent: PedestrianAgent,
    dt: number,
    runSlowDecision: boolean,
    playerPos: Vector3,
    isPlayerOnFoot: boolean,
    playerVehPos: Vector3,
    playerVehSpeed: number,
    trafficVehicles: readonly PedestrianVehicleQuery[]
  ): void {
    if (!agent.targetNode) {
      agent.targetNode = agent.currentNode
        ? this.sidewalkGraph.pickNeighbor(agent.currentNode, agent.previousNodeId, this._rng)
        : null;
      if (!agent.targetNode) {
        this.spawnAtLeastCrowdedNode(agent);
        return;
      }
    }

    // 1. Handle temporary idle / recovery timers
    if (agent.idleTimer > 0) {
      agent.idleTimer = Math.max(0, agent.idleTimer - dt);
      agent.currentSpeed = 0;
      agent.state = "IDLE";
      agent.slot.model.updateAnimation(agent.state, 0, dt);
      this.pool.updateTransformKinematic(agent.slot, agent.position, agent.yaw);
      return;
    }

    if (agent.recoverTimer > 0) {
      agent.recoverTimer = Math.max(0, agent.recoverTimer - dt);
      agent.currentSpeed = 0;
      agent.state = "RECOVERING";
      agent.slot.model.updateAnimation(agent.state, 0, dt);
      this.pool.updateTransformKinematic(agent.slot, agent.position, agent.yaw);
      return;
    }

    const target = agent.targetNode;
    const scopeId = target.chunkId ?? agent.currentNode?.chunkId ?? "district";
    const enteringCrosswalk =
      target.zone === "CROSSWALK" && agent.currentNode?.zone !== "CROSSWALK";
    const currentlyCrossing =
      agent.activeCrosswalkId !== null || agent.currentNode?.zone === "CROSSWALK";

    // 2. Crosswalk handshake before stepping off sidewalk curb
    if (enteringCrosswalk && target.crosswalkId) {
      const distToStart = agent.currentNode
        ? Math.hypot(
            agent.position.x - agent.currentNode.position.x,
            agent.position.z - agent.currentNode.position.z
          )
        : 0;

      if (distToStart <= 1.15) {
        const canCross = this.intersection.canPedestrianCross(
          target.crosswalkId,
          playerVehPos,
          playerVehSpeed,
          scopeId
        );
        if (!canCross) {
          agent.state = "WAITING_AT_CROSSWALK";
          agent.currentSpeed = 0;
          agent.crosswalkWaitTimer += dt;

          // Face crossing while waiting
          const lookYaw = Math.atan2(
            target.position.x - agent.position.x,
            target.position.z - agent.position.z
          );
          agent.yaw = lookYaw;

          // Fairness fallback: if waiting too long, choose another non-crosswalk sidewalk branch
          if (agent.crosswalkWaitTimer >= this.config.maxCrosswalkWaitSeconds && agent.currentNode) {
            const alt = this.pickNonCrosswalkNeighbor(agent.currentNode, target.id);
            if (alt) {
              agent.targetNode = alt;
              agent.crosswalkWaitTimer = 0;
              agent.state = "WALKING";
            } else {
              agent.crosswalkWaitTimer = 0;
            }
          }

          agent.slot.model.updateAnimation(agent.state, 0, dt);
          this.pool.updateTransformKinematic(agent.slot, agent.position, agent.yaw);
          return;
        }

        // Granted! Claim crosswalk occupancy until reaching opposite sidewalk
        agent.crosswalkWaitTimer = 0;
        agent.activeCrosswalkId = target.crosswalkId;
        this.intersection.markPedestrianInCrosswalk(target.crosswalkId, agent.slot.id, scopeId);
      }
    }

    // 3. Compute desired movement vector + local avoidance forces
    this._toTarget.set(
      target.position.x - agent.position.x,
      0,
      target.position.z - agent.position.z
    );
    const distToTarget = this._toTarget.length();
    if (distToTarget > 1e-4) {
      this._steerDir.set(this._toTarget.x / distToTarget, 0, this._toTarget.z / distToTarget);
    } else {
      this._steerDir.set(0, 0, 1);
    }

    this._avoidVec.set(0, 0, 0);
    let avoiding = false;

    // 3a. Local pedestrian separation
    const sepR = this.config.separationRadius;
    const sepRSq = sepR * sepR;
    for (let j = 0; j < this.agents.length; j++) {
      const other = this.agents[j]!;
      if (!other.active || other === agent) continue;
      const dx = agent.position.x - other.position.x;
      const dz = agent.position.z - other.position.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > 1e-5 && dSq < sepRSq) {
        const d = Math.sqrt(dSq);
        const w = (sepR - d) / sepR;
        this._avoidVec.x += (dx / d) * w * 1.4;
        this._avoidVec.z += (dz / d) * w * 1.4;
        avoiding = true;
      }
    }

    // 3b. On-foot player avoidance
    if (isPlayerOnFoot) {
      const dx = agent.position.x - playerPos.x;
      const dz = agent.position.z - playerPos.z;
      const dSq = dx * dx + dz * dz;
      const pR = this.config.playerAvoidRadius;
      if (dSq > 1e-5 && dSq < pR * pR) {
        const d = Math.sqrt(dSq);
        const w = (pR - d) / pR;
        this._avoidVec.x += (dx / d) * w * 2.0;
        this._avoidVec.z += (dz / d) * w * 2.0;
        avoiding = true;
      }
    }

    // 3c. Static obstacle avoidance (buildings, trees, streetlamps, planters)
    for (let o = 0; o < this.sidewalkGraph.obstacles.length; o++) {
      const obs = this.sidewalkGraph.obstacles[o]!;
      const cx = Math.max(obs.minX, Math.min(obs.maxX, agent.position.x));
      const cz = Math.max(obs.minZ, Math.min(obs.maxZ, agent.position.z));
      const dx = agent.position.x - cx;
      const dz = agent.position.z - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq < 0.28 * 0.28) {
        if (dSq > 1e-6) {
          const d = Math.sqrt(dSq);
          this._avoidVec.x += (dx / d) * 1.8;
          this._avoidVec.z += (dz / d) * 1.8;
        } else {
          // Inside footprint box: push out toward sidewalk center corridor
          this._avoidVec.x += agent.position.x < 0 ? 1.5 : -1.5;
        }
        avoiding = true;
      }
    }

    // 3d. Moving vehicle contact / proximity sidestep (player car + active traffic)
    let vehicleSpeedScale = 1.0;
    const vehAvoidR = this.config.vehicleAvoidRadius;
    const pVehDx = agent.position.x - playerVehPos.x;
    const pVehDz = agent.position.z - playerVehPos.z;
    const pVehD = Math.hypot(pVehDx, pVehDz);
    if (pVehD < vehAvoidR && pVehD > 1e-4) {
      if (pVehD < 1.55 && playerVehSpeed > 1.5) {
        // Non-graphic impact yield when struck by driving vehicle
        agent.recoverTimer = 0.75;
        agent.position.x += (pVehDx / pVehD) * 0.45;
        agent.position.z += (pVehDz / pVehD) * 0.45;
        return;
      }
      this._avoidVec.x += (pVehDx / pVehD) * 1.6;
      this._avoidVec.z += (pVehDz / pVehD) * 1.6;
      vehicleSpeedScale = 0.6;
      avoiding = true;
    }

    if (runSlowDecision || currentlyCrossing) {
      for (let t = 0; t < trafficVehicles.length; t++) {
        const tv = trafficVehicles[t]!;
        const dx = agent.position.x - tv.position.x;
        const dz = agent.position.z - tv.position.z;
        const d = Math.hypot(dx, dz);
        if (d < vehAvoidR && d > 1e-4) {
          this._avoidVec.x += (dx / d) * 1.5;
          this._avoidVec.z += (dz / d) * 1.5;
          avoiding = true;
        }
      }
    }

    // Blend steering + avoidance
    this._steerDir.x += this._avoidVec.x;
    this._steerDir.z += this._avoidVec.z;
    const steerLen = Math.hypot(this._steerDir.x, this._steerDir.z);
    if (steerLen > 1e-4) {
      this._steerDir.x /= steerLen;
      this._steerDir.z /= steerLen;
    }

    const desiredSpeed =
      agent.baseSpeed *
      (currentlyCrossing ? this.config.crossingSpeedMultiplier : 1.0) *
      vehicleSpeedScale;
    agent.currentSpeed = desiredSpeed;

    // Smooth yaw turn
    const targetYaw = Math.atan2(this._steerDir.x, this._steerDir.z);
    let yawDiff = targetYaw - agent.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    agent.yaw += Math.max(-6.0 * dt, Math.min(6.0 * dt, yawDiff));

    // Integrate planar movement
    const stepDist = Math.min(desiredSpeed * dt, Math.max(desiredSpeed * dt, distToTarget));
    agent.position.x += this._steerDir.x * Math.min(desiredSpeed * dt, stepDist);
    agent.position.z += this._steerDir.z * Math.min(desiredSpeed * dt, stepDist);

    // Prevent drifting off sidewalks onto arbitrary main avenue traffic lanes when not crossing
    if (!currentlyCrossing) {
      this.clampToSafeSidewalkBounds(agent.position);
    }

    // Smooth vertical sidewalk/curb elevation transition
    const groundY = this.computeGroundElevation(agent.position.x, agent.position.z);
    agent.position.y += (groundY - agent.position.y) * Math.min(1, dt * 12);

    if (avoiding) {
      agent.avoidOffsetTimer = 0.25;
    } else if (agent.avoidOffsetTimer > 0) {
      agent.avoidOffsetTimer = Math.max(0, agent.avoidOffsetTimer - dt);
    }

    agent.state = currentlyCrossing
      ? "CROSSING"
      : agent.avoidOffsetTimer > 0
        ? "AVOIDING_OBSTACLE"
        : "WALKING";

    agent.slot.model.updateAnimation(agent.state, agent.currentSpeed, dt);
    this.pool.updateTransformKinematic(agent.slot, agent.position, agent.yaw);

    // 4. Waypoint arrival -> transition cleanly
    const remain = Math.hypot(target.position.x - agent.position.x, target.position.z - agent.position.z);
    if (remain <= 0.65) {
      agent.previousNodeId = agent.currentNode?.id ?? null;
      agent.currentNode = target;
      agent.completedSteps++;

      // Clear crosswalk occupancy when arriving back onto a sidewalk node
      if (target.zone !== "CROSSWALK" && agent.activeCrosswalkId !== null) {
        agent.activeCrosswalkId = null;
        this.intersection.releasePedestrian(agent.slot.id);
      }

      // Natural brief pause (~15% chance at sidewalk junctions, never mid-crosswalk)
      if (target.zone !== "CROSSWALK" && this._rng() < 0.16) {
        agent.idleTimer = 0.8 + this._rng() * 1.4;
      }

      agent.targetNode =
        this.sidewalkGraph.pickNeighbor(target, agent.previousNodeId, this._rng) ?? target;
    }
  }

  private pickNonCrosswalkNeighbor(node: SidewalkNode, excludedId: string): SidewalkNode | null {
    for (const nid of node.neighborIds) {
      if (nid === excludedId) continue;
      const nb = this.sidewalkGraph.getNode(nid);
      if (nb && nb.zone !== "CROSSWALK") return nb;
    }
    return null;
  }

  private computeGroundElevation(x: number, z: number): number {
    if (this.sidewalkGraph.getElevationAt) {
      return this.sidewalkGraph.getElevationAt(x, z);
    }
    const onWest = x >= -8.5 && x <= -4.5 && z >= -36 && z <= 36;
    const onEastSouth = x >= 4.5 && x <= 8.5 && z >= -36 && z <= 4.0;
    const onEastNorth = x >= 4.5 && x <= 8.5 && z >= 12.0 && z <= 36;
    const onSideSouth = x >= 8.5 && x <= 24.5 && z >= 0.5 && z <= 4.0;
    const onSideNorth = x >= 8.5 && x <= 24.5 && z >= 12.0 && z <= 15.5;
    return onWest || onEastSouth || onEastNorth || onSideSouth || onSideNorth ? 0.18 : 0.0;
  }

  private clampToSafeSidewalkBounds(pos: Vector3): void {
    if (this.sidewalkGraph.clampToSafeSidewalk) {
      this.sidewalkGraph.clampToSafeSidewalk(pos);
      return;
    }
    // Keep sidewalk pedestrians from spilling out onto main avenue asphalt [-4.5, 4.5]
    if (pos.x < -4.4 && pos.x > -4.85) {
      pos.x = -4.85;
    } else if (pos.x > 4.4 && pos.x < 4.85 && (pos.z < 3.9 || pos.z > 12.1)) {
      pos.x = 4.85;
    }
    // Keep off side street asphalt Z in [4.0, 12.0] east of X = 4.9
    if (pos.x > 4.9 && pos.z > 3.7 && pos.z < 12.3) {
      pos.z = pos.z < 8.0 ? 3.7 : 12.3;
    }
  }

  public getMetrics(): Readonly<PedestrianRuntimeMetrics> {
    let activeCount = 0;
    let crossingCount = 0;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i]!;
      if (!a.active) continue;
      activeCount++;
      if (a.state === "CROSSING" || a.activeCrosswalkId !== null) crossingCount++;
    }
    this._metrics.activeCount = activeCount;
    this._metrics.desiredCount = this._desiredActiveCount;
    this._metrics.poolCapacity = this.pool.slots.length;
    this._metrics.crossingCount = crossingCount;
    this._metrics.lastUpdateMs = this._lastUpdateMs;
    this._metrics.lastDecisionMs = this._lastDecisionMs;
    return this._metrics;
  }

  public dispose(): void {
    this.pool.dispose();
    this.agents.length = 0;
    this._obstacleQueries.length = 0;
  }
}
