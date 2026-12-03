/**
 * Centralized Havok Physics V2 configuration constants.
 * Keeps simulation parameters, gravity, and prop physics properties decoupled from runtime logic.
 */
export interface DynamicPropTypeConfig {
  readonly kind: "crate" | "barrel" | "cone";
  readonly mass: number;
  readonly friction: number;
  readonly restitution: number;
  readonly materialKey: "woodBench" | "metalGalvanized" | "awningCoral";
}

export interface PhysicsConfig {
  /** Fixed physics simulation step in seconds (60 Hz target). */
  readonly fixedTimeStep: number;
  /** Maximum catch-up physics substeps allowed per rendered frame. */
  readonly maxSubStepsPerFrame: number;
  /** World gravity along Y in meters per second squared. */
  readonly gravityY: number;
  /** Default surface friction for static environment colliders. */
  readonly staticFriction: number;
  /** Default restitution for static environment colliders. */
  readonly staticRestitution: number;
  /** Volumetric sphere-cast radius for third-person camera obstruction probing (meters). */
  readonly cameraProbeRadius: number;
  /** Number of interactive dynamic props spawned in the test area by default. */
  readonly defaultPropCount: number;
  /** Number of dynamic boxes spawned during the physics stress benchmark. */
  readonly stressBoxCount: number;
}

export const DEFAULT_PHYSICS_CONFIG: PhysicsConfig = {
  fixedTimeStep: 1 / 60,
  maxSubStepsPerFrame: 4,
  gravityY: -14.0,
  staticFriction: 0.7,
  staticRestitution: 0.0,
  cameraProbeRadius: 0.25,
  defaultPropCount: 9,
  stressBoxCount: 50,
};

export const DYNAMIC_PROP_CONFIGS: readonly DynamicPropTypeConfig[] = [
  {
    kind: "crate",
    mass: 8.0,
    friction: 0.65,
    restitution: 0.05,
    materialKey: "woodBench",
  },
  {
    kind: "barrel",
    mass: 8.0,
    friction: 0.65,
    restitution: 0.05,
    materialKey: "metalGalvanized",
  },
  {
    kind: "cone",
    mass: 2.0,
    friction: 0.65,
    restitution: 0.05,
    materialKey: "awningCoral",
  },
] as const;
