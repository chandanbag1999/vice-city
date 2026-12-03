import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { RoadNode } from "../navigation/NavigationTypes";
import { TrafficAgentState } from "./TrafficConfig";
import { PooledTrafficSlot } from "./TrafficVehiclePool";

export interface TrafficAgentDebugSnapshot {
  readonly id: string;
  readonly state: TrafficAgentState;
  readonly position: Vector3;
  readonly forward: Vector3;
  readonly speed: number;
  readonly obstacleDistance: number | null;
  readonly active: boolean;
}

/**
 * Runtime navigation and longitudinal speed state for one pooled ambient vehicle.
 */
export class TrafficAgent {
  active = false;
  state: TrafficAgentState = "STOPPED";
  currentNode: RoadNode | null = null;
  targetNode: RoadNode | null = null;
  queuedNextNode: RoadNode | null = null;

  readonly position = new Vector3();
  readonly forward = new Vector3(0, 0, 1);
  yaw = 0;
  speed = 0;
  targetSpeed = 0;

  obstacleDistance: number | null = null;
  cachedRayObstacleDistance: number | null = null;
  blockedReason: string | null = null;
  waitSeconds = 0;
  recoverSeconds = 0;
  completedRoutes = 0;

  constructor(readonly slot: PooledTrafficSlot) {}

  public resetRuntime(): void {
    this.active = false;
    this.state = "STOPPED";
    this.currentNode = null;
    this.targetNode = null;
    this.queuedNextNode = null;
    this.speed = 0;
    this.targetSpeed = 0;
    this.obstacleDistance = null;
    this.cachedRayObstacleDistance = null;
    this.blockedReason = null;
    this.waitSeconds = 0;
    this.recoverSeconds = 0;
  }
}
