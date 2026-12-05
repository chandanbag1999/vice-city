import { MissionContactDefinition, MissionDefinition } from "./MissionTypes";
import { CONTACT_LEO, MISSION_COASTAL_DELIVERY } from "./definitions/CoastalDelivery";
import { CONTACT_TESS, MISSION_AGAINST_THE_CLOCK } from "./definitions/AgainstTheClock";
import { CONTACT_EVAN, CONTACT_MIRA, MISSION_NEIGHBORHOOD_CONTACT } from "./definitions/NeighborhoodContact";

export const ALL_MISSION_CONTACTS: readonly MissionContactDefinition[] = [
  CONTACT_LEO,
  CONTACT_TESS,
  CONTACT_MIRA,
  CONTACT_EVAN,
];

export const ALL_MISSION_DEFINITIONS: readonly MissionDefinition[] = [
  MISSION_COASTAL_DELIVERY,
  MISSION_AGAINST_THE_CLOCK,
  MISSION_NEIGHBORHOOD_CONTACT,
];

/**
 * Immutable catalog mapping mission IDs and persistent contact definitions.
 * Completely independent of Babylon scene objects.
 */
export class MissionRegistry {
  private readonly _missionsById = new Map<string, MissionDefinition>();
  private readonly _contactsById = new Map<string, MissionContactDefinition>();
  private readonly _starterMissionByContactId = new Map<string, MissionDefinition>();

  constructor(
    missions: readonly MissionDefinition[] = ALL_MISSION_DEFINITIONS,
    contacts: readonly MissionContactDefinition[] = ALL_MISSION_CONTACTS
  ) {
    for (const c of contacts) {
      this._contactsById.set(c.id, c);
    }
    for (const m of missions) {
      this._missionsById.set(m.id, m);
      this._starterMissionByContactId.set(m.contactId, m);
    }
  }

  public getMission(id: string): MissionDefinition | undefined {
    return this._missionsById.get(id);
  }

  public getContact(id: string): MissionContactDefinition | undefined {
    return this._contactsById.get(id);
  }

  public getMissionForStarterContact(contactId: string): MissionDefinition | undefined {
    return this._starterMissionByContactId.get(contactId);
  }

  public getAllMissions(): readonly MissionDefinition[] {
    return ALL_MISSION_DEFINITIONS;
  }

  public getAllContacts(): readonly MissionContactDefinition[] {
    return ALL_MISSION_CONTACTS;
  }
}
