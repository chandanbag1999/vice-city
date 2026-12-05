import { MissionContactDefinition, MissionDefinition } from "../MissionTypes";

export const CONTACT_LEO: MissionContactDefinition = {
  id: "contact_leo",
  name: "Leo — Harbor Dispatch",
  role: "Cargo Dispatcher",
  chunkId: "chunk_0_0",
  position: { x: -7.2, y: 0.18, z: -9.8 },
  yaw: Math.PI * 0.45,
  interactionRadius: 2.8,
  shirtColorHex: "#1e90ff",
  greeting: "Need a quick run out toward Eastgate?",
};

export const MISSION_COASTAL_DELIVERY: MissionDefinition = {
  id: "mission_coastal_delivery",
  title: "Coastal Delivery",
  description: "Pick up the dock manifest parcel at Coastal Promenade and deliver it east to Eastgate Freight Bay.",
  districtLabel: "Coastal Promenade -> Eastgate Quarter",
  contactId: CONTACT_LEO.id,
  contactName: CONTACT_LEO.name,
  introDialogue:
    "Grab the weatherproof sample crate across the intersection on the northwest plaza, hop in your coupe, and bring it cleanly to Eastgate Freight Bay. Come to a full stop inside the bay before handing it off.",
  completionDialogue: "Right on schedule. Dispatch logged your manifest—here are your credits.",
  rewardCredits: 250,
  timeLimitSeconds: null,
  objectives: [
    {
      kind: "collect_package",
      id: "cd_collect_parcel",
      instruction: "Collect the dispatch parcel on the NW Promenade corner",
      locationLabel: "NW Promenade Plaza",
      itemLabel: "Harbor Telemetry Parcel",
      position: { x: -7.8, y: 0.18, z: 10.2 },
      radius: 2.4,
      vehicleRule: "on_foot",
    },
    {
      kind: "enter_vehicle",
      id: "cd_enter_car",
      instruction: "Enter your vehicle to transport the parcel",
      locationLabel: "Coastal Vehicle",
    },
    {
      kind: "deliver_package",
      id: "cd_deliver_east",
      instruction: "Drive East across 2 blocks to Eastgate Bay, come to a full stop & press [E]",
      locationLabel: "Eastgate Freight Bay",
      position: { x: 128.0, y: 0.0, z: -2.15 },
      radius: 4.8,
      vehicleRule: "in_vehicle",
      maxSpeedMetersPerSec: 0.55,
      requireInteract: true,
    },
  ],
};
