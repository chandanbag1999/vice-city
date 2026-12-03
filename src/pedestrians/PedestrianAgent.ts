import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CrosswalkId, SidewalkNode } from "../navigation/NavigationTypes";
import { PooledPedestrianSlot } from "./PedestrianPool";
import { PedestrianState } from "./PedestrianState";

/**
 * Runtime navigation and animation state for one pooled sidewalk pedestrian.
 */
export class PedestrianAgent {
  active = false;
  state: PedestrianState = "IDLE";
  currentNode: SidewalkNode | null = null;
  targetNode: SidewalkNode | null = null;
  previousNodeId: string | null = null;
  activeCrosswalkId: CrosswalkId | null = null;

  readonly position = new Vector3();
  yaw = 0;
  baseSpeed = 1.35;
  currentSpeed = 0;

  idleTimer = 0;
  crosswalkWaitTimer = 0;
  recoverTimer = 0;
  avoidOffsetTimer = 0;
  completedSteps = 0;

  constructor(readonly slot: PooledPedestrianSlot) {}

  public get id(): string {
    return this.slot.id;
  }

  public resetRuntime(): void {
    this.active = false;
    this.state = "IDLE";
    this.currentNode = null;
    this.targetNode = null;
    this.previousNodeId = null;
    this.activeCrosswalkId = null;
    this.currentSpeed = 0;
    this.idleTimer = 0;
    this.crosswalkWaitTimer = 0;
    this.recoverTimer = 0;
    this.avoidOffsetTimer = 0;
  }
}
