/**
 * Centralized Havok Physics V2 collision category bitmasks and interaction masks.
 *
 * Interaction matrix:
 * - world (1): collides with player, dynamic, camera, and reserved vehicle/npc categories
 * - player (2): collides with world and dynamic (never collides with self or camera)
 * - dynamic (4): collides with world, player, dynamic, and reserved vehicle
 * - vehicle (8): reserved for Phase 5 drivable vehicles
 * - npc (16): reserved for Phase 6 pedestrian NPCs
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

export const PLAYER_MASK = CollisionLayers.world | CollisionLayers.dynamic;

export const DYNAMIC_MASK =
  CollisionLayers.world |
  CollisionLayers.player |
  CollisionLayers.dynamic |
  CollisionLayers.vehicle;

export const CAMERA_MASK = CollisionLayers.world;
