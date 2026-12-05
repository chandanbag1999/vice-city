export type MissionLifecycleState =
  | "AVAILABLE"
  | "ACTIVE"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type ObjectiveVehicleRule = "on_foot" | "in_vehicle" | "any";

export interface WorldPoint3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type MissionObjectiveDefinition =
  | {
      readonly kind: "reach_location";
      readonly id: string;
      readonly instruction: string;
      readonly locationLabel: string;
      readonly position: WorldPoint3;
      readonly radius: number;
      readonly vehicleRule: ObjectiveVehicleRule;
      readonly maxSpeedMetersPerSec?: number;
      readonly startsTimer?: boolean;
    }
  | {
      readonly kind: "interact_contact";
      readonly id: string;
      readonly instruction: string;
      readonly locationLabel: string;
      readonly contactId: string;
      readonly position: WorldPoint3;
      readonly radius: number;
      readonly dialogueLine: string;
    }
  | {
      readonly kind: "collect_package";
      readonly id: string;
      readonly instruction: string;
      readonly locationLabel: string;
      readonly itemLabel: string;
      readonly position: WorldPoint3;
      readonly radius: number;
      readonly vehicleRule: ObjectiveVehicleRule;
    }
  | {
      readonly kind: "deliver_package";
      readonly id: string;
      readonly instruction: string;
      readonly locationLabel: string;
      readonly position: WorldPoint3;
      readonly radius: number;
      readonly vehicleRule: ObjectiveVehicleRule;
      readonly maxSpeedMetersPerSec: number;
      readonly requireInteract: boolean;
    }
  | {
      readonly kind: "enter_vehicle";
      readonly id: string;
      readonly instruction: string;
      readonly locationLabel: string;
    }
  | {
      readonly kind: "drive_checkpoint";
      readonly id: string;
      readonly instruction: string;
      readonly locationLabel: string;
      readonly position: WorldPoint3;
      readonly radius: number;
      readonly checkpointIndex: number;
      readonly checkpointTotal: number;
      readonly startsTimer?: boolean;
    }
  | {
      readonly kind: "return_to_contact";
      readonly id: string;
      readonly instruction: string;
      readonly locationLabel: string;
      readonly contactId: string;
      readonly position: WorldPoint3;
      readonly radius: number;
      readonly dialogueLine: string;
    };

export interface MissionContactDefinition {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly chunkId: string;
  readonly position: WorldPoint3;
  readonly yaw: number;
  readonly interactionRadius: number;
  readonly shirtColorHex: string;
  readonly greeting: string;
}

export interface MissionDefinition {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly districtLabel: string;
  readonly contactId: string;
  readonly contactName: string;
  readonly introDialogue: string;
  readonly completionDialogue: string;
  readonly rewardCredits: number;
  readonly timeLimitSeconds: number | null;
  readonly objectives: readonly MissionObjectiveDefinition[];
}

export interface MissionRuntimeMetrics {
  activeMissionId: string | null;
  activeMissionTitle: string | null;
  lifecycleState: MissionLifecycleState;
  objectiveIndex: number;
  objectiveCount: number;
  objectiveId: string | null;
  objectiveInstruction: string;
  objectiveProgressLabel: string;
  objectiveDistanceMeters: number;
  objectiveBearingRad: number;
  timerActive: boolean;
  remainingSeconds: number | null;
  hasPackage: boolean;
  triggerEligible: boolean;
  credits: number;
  rewardCount: number;
  stepMs: number;
  routeComputeMs: number;
  routeWaypointsCount: number;
  nearbyInteractPrompt: string | null;
  nearbyContactId: string | null;
  bannerText: string | null;
  bannerKind: "info" | "success" | "fail" | null;
}
