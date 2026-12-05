export type InteractionTargetKind =
  | "mission_contact"
  | "mission_package"
  | "mission_delivery";

export interface InteractionCandidate {
  readonly id: string;
  readonly kind: InteractionTargetKind;
  readonly promptText: string;
  readonly distanceMeters: number;
  readonly contactId?: string;
}

export interface MissionVisualTarget {
  readonly kind: "checkpoint" | "destination" | "package" | "delivery" | "contact_return";
  readonly chunkId: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
}
