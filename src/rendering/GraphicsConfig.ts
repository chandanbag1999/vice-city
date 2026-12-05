export interface GraphicsRuntimeConfig {
  /** Real-time duration (in simulation seconds) of one full 24h day cycle (default 24 min). */
  readonly dayDurationSeconds: number;
  /** Default starting time of day in hours [0, 24). */
  readonly initialTimeHours: number;
  /** Maximum active real-time PointLights pooled near the controlled entity. */
  readonly maxPooledStreetLights: number;
  /** Maximum distance (m) for nearby streetlamp PointLights & shadow-casting buildings. */
  readonly localLightRadiusMeters: number;
  /** Startup warmup grace window before AdaptiveQualityController can downgrade. */
  readonly adaptiveGraceSeconds: number;
  /** Minimum cooldown between consecutive adaptive quality changes. */
  readonly adaptiveCooldownSeconds: number;
}

export const DEFAULT_GRAPHICS_CONFIG: GraphicsRuntimeConfig = {
  dayDurationSeconds: 1440, // 24 real-time minutes per game day
  initialTimeHours: 10.5, // Crisp late-morning coastal sunlight on boot
  maxPooledStreetLights: 4,
  localLightRadiusMeters: 68,
  adaptiveGraceSeconds: 4.0,
  adaptiveCooldownSeconds: 8.0,
};

/**
 * Stylized Retro-Coastal Palette constants (original IP visual direction).
 */
export const RETRO_COASTAL_PALETTE = {
  buildingStuccoCream: "#efe4cf",
  buildingPastelCoral: "#e48c7c",
  buildingCoastalTeal: "#63b3ac",
  buildingAzureMuted: "#749ec2",
  buildingSandstoneWarm: "#dec9a4",
  neonCyan: "#22d3ee",
  neonMagenta: "#f43f8e",
  neonAmber: "#fbbf24",
  lampWarm: "#ffdf9e",
  headlightWarm: "#fff4d2",
} as const;
