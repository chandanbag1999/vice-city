import { MissionContactDefinition, MissionDefinition } from "../MissionTypes";

export const CONTACT_MIRA: MissionContactDefinition = {
  id: "contact_mira",
  name: "Mira — Civic Courier",
  role: "District Liaison",
  chunkId: "chunk_0_0",
  position: { x: 7.5, y: 0.18, z: 11.0 },
  yaw: -Math.PI * 0.75,
  interactionRadius: 2.8,
  shirtColorHex: "#10b981",
  greeting: "Hey—could you verify a permit update in Palm Residences?",
};

export const CONTACT_EVAN: MissionContactDefinition = {
  id: "contact_evan",
  name: "Evan — Palm Planner",
  role: "Site Inspector",
  chunkId: "chunk_-1_1",
  position: { x: -56.5, y: 0.18, z: 56.5 },
  yaw: Math.PI * 0.25,
  interactionRadius: 3.0,
  shirtColorHex: "#a855f7",
  greeting: "Glad someone made it up from the waterfront.",
};

export const MISSION_NEIGHBORHOOD_CONTACT: MissionDefinition = {
  id: "mission_neighborhood_contact",
  title: "Neighborhood Contact",
  description: "Travel to Palm Residences to check in with Evan, then return to Mira at Coastal Promenade.",
  districtLabel: "Coastal Promenade <-> Palm Residences",
  contactId: CONTACT_MIRA.id,
  contactName: CONTACT_MIRA.name,
  introDialogue:
    "Evan is holding the new zoning sign-off near the Palm Residences plaza one district northwest. Walk or drive over, speak with him on foot, then report back to me here.",
  completionDialogue: "Perfect—Evan's green light is in the ledger. Much appreciated!",
  rewardCredits: 300,
  timeLimitSeconds: null,
  objectives: [
    {
      kind: "interact_contact",
      id: "nc_meet_evan",
      instruction: "Meet Evan in Palm Residences (-56.5, 56.5) and press [E]",
      locationLabel: "Palm Residences Plaza",
      contactId: CONTACT_EVAN.id,
      position: CONTACT_EVAN.position,
      radius: 3.0,
      dialogueLine: "Evan: Zoning packets signed—head back to Mira at Coastal Promenade.",
    },
    {
      kind: "return_to_contact",
      id: "nc_return_mira",
      instruction: "Return to Mira at Coastal Promenade and press [E]",
      locationLabel: "Coastal Promenade NE",
      contactId: CONTACT_MIRA.id,
      position: CONTACT_MIRA.position,
      radius: 3.0,
      dialogueLine: "Mira: Confirmed!",
    },
  ],
};
