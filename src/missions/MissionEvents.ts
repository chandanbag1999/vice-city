import { MissionLifecycleState } from "./MissionTypes";

export type MissionEvent =
  | { readonly type: "MissionStarted"; readonly missionId: string; readonly title: string }
  | { readonly type: "ObjectiveActivated"; readonly missionId: string; readonly objectiveId: string; readonly index: number }
  | { readonly type: "ObjectiveCompleted"; readonly missionId: string; readonly objectiveId: string; readonly index: number }
  | { readonly type: "CheckpointEntered"; readonly missionId: string; readonly checkpointIndex: number; readonly objectiveId: string }
  | { readonly type: "ContactInteracted"; readonly contactId: string; readonly missionId: string | null }
  | { readonly type: "VehicleEntered"; readonly missionId: string | null }
  | { readonly type: "VehicleExited"; readonly missionId: string | null }
  | { readonly type: "MissionFailed"; readonly missionId: string; readonly reason: string; readonly state: MissionLifecycleState }
  | { readonly type: "MissionCompleted"; readonly missionId: string; readonly rewardCredits: number }
  | { readonly type: "RewardGranted"; readonly missionId: string; readonly credits: number; readonly totalCredits: number };

export type MissionEventListener = (event: MissionEvent) => void;

/**
 * Lightweight typed mission event emitter with recursion depth guard
 * and explicit `.clear()` teardown to avoid stale listeners across scene recreations.
 */
export class MissionEventEmitter {
  private readonly _listeners = new Set<MissionEventListener>();
  private _emitDepth = 0;

  public on(listener: MissionEventListener): () => void {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  }

  public emit(event: MissionEvent): void {
    if (this._emitDepth >= 8) {
      console.warn(`[MissionEventEmitter] Prevented excessive recursion on ${event.type}`);
      return;
    }
    this._emitDepth++;
    try {
      for (const listener of this._listeners) {
        listener(event);
      }
    } finally {
      this._emitDepth--;
    }
  }

  public get listenerCount(): number {
    return this._listeners.size;
  }

  public clear(): void {
    this._listeners.clear();
    this._emitDepth = 0;
  }
}
