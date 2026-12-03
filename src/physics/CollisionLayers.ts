/**
 * Centralized Havok Physics V2 collision category bitmasks and interaction masks.
 *
 * Interaction matrix:
 * - world (1): collides with player, dynamic, vehicle, reserved npc, and camera
 * - player (2): collides with world, dynamic, vehicle, and npc (removed from world when inside vehicle)
 * - dynamic (4): collides with world, player, dynamic, and vehicle
 * - vehicle (8): collides with world, dynamic, player, vehicle, and npc
 * - npc (16): pedestrian NPC collision proxies (collides with player, vehicle, dynamic)
 * - trigger (32): reserved for future mission/interaction triggers
 * - camera (64): volumetric camera probe; collides strictly with static world geometry
 */
export const CollisionLayers = {
  world: 1 << 0,
  player: 1 << 1,
  dynamic: 1 << 2,
  vehicle: 1 << 3,
  npc: 1 << 4,
  trigger: 1 << 5,
  camera: 1 << 6,
} as const;

export const WORLD_MASK =
  CollisionLayers.player |
  CollisionLayers.dynamic |
  CollisionLayers.vehicle |
  CollisionLayers.npc |
  CollisionLayers.camera;

export const PLAYER_MASK =
  CollisionLayers.world |
  CollisionLayers.dynamic |
  CollisionLayers.vehicle |
  CollisionLayers.npc;

export const DYNAMIC_MASK =
  CollisionLayers.world |
  CollisionLayers.player |
  CollisionLayers.dynamic |
  CollisionLayers.vehicle |
  CollisionLayers.npc;

export const VEHICLE_MASK =
  CollisionLayers.world |
  CollisionLayers.dynamic |
  CollisionLayers.player |
  CollisionLayers.vehicle |
  CollisionLayers.npc;

export const AMBIENT_TRAFFIC_MASK =
  CollisionLayers.player |
  CollisionLayers.dynamic |
  CollisionLayers.vehicle |
  CollisionLayers.npc;

export const NPC_MASK =
  CollisionLayers.player |
  CollisionLayers.vehicle |
  CollisionLayers.dynamic;

export const VEHICLE_SUSPENSION_MASK =
  CollisionLayers.world |
  CollisionLayers.dynamic;

export const CAMERA_MASK = CollisionLayers.world;
