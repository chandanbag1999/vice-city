export type GraphicsPreset = "low" | "balanced" | "high" | "auto";
export type ShadowQualityMode = "off" | "standard" | "cascaded";

export interface GraphicsSettingsState {
  preset: GraphicsPreset;
  renderScale: number;
  shadows: ShadowQualityMode;
  bloomEnabled: boolean;
  localLightsEnabled: boolean;
  lodScale: number;
  dayNightCycleEnabled: boolean;
}

export interface ResolvedGraphicsQuality {
  readonly effectivePreset: "low" | "balanced" | "high";
  readonly renderScale: number;
  readonly shadows: ShadowQualityMode;
  readonly shadowMapSize: number;
  readonly shadowDistanceMeters: number;
  readonly bloomEnabled: boolean;
  readonly maxLocalLights: number;
  readonly lodScale: number;
  readonly dayNightCycleEnabled: boolean;
}

const STORAGE_KEY = "vice_city_graphics_v1";

export const PRESET_DEFAULTS: Record<"low" | "balanced" | "high", ResolvedGraphicsQuality> = {
  low: {
    effectivePreset: "low",
    renderScale: 0.85,
    shadows: "off",
    shadowMapSize: 512,
    shadowDistanceMeters: 0,
    bloomEnabled: false,
    maxLocalLights: 0,
    lodScale: 0.78,
    dayNightCycleEnabled: true,
  },
  balanced: {
    effectivePreset: "balanced",
    renderScale: 1.0,
    shadows: "standard",
    shadowMapSize: 1024,
    shadowDistanceMeters: 52,
    bloomEnabled: false,
    maxLocalLights: 3,
    lodScale: 1.0,
    dayNightCycleEnabled: true,
  },
  high: {
    effectivePreset: "high",
    renderScale: 1.0,
    shadows: "cascaded",
    shadowMapSize: 1536,
    shadowDistanceMeters: 78,
    bloomEnabled: true,
    maxLocalLights: 4,
    lodScale: 1.25,
    dayNightCycleEnabled: true,
  },
};

export function createSettingsForPreset(preset: GraphicsPreset): GraphicsSettingsState {
  const baseKey = preset === "auto" ? "balanced" : preset;
  const p = PRESET_DEFAULTS[baseKey];
  return {
    preset,
    renderScale: p.renderScale,
    shadows: p.shadows,
    bloomEnabled: p.bloomEnabled,
    localLightsEnabled: p.maxLocalLights > 0,
    lodScale: p.lodScale,
    dayNightCycleEnabled: p.dayNightCycleEnabled,
  };
}

export function resolveQualitySettings(
  settings: Readonly<GraphicsSettingsState>,
  adaptiveTierOverride?: "low" | "balanced"
): ResolvedGraphicsQuality {
  const effectivePreset: "low" | "balanced" | "high" =
    adaptiveTierOverride ??
    (settings.preset === "auto" ? "balanced" : settings.preset);
  const template = PRESET_DEFAULTS[effectivePreset];

  const renderScale = clampRenderScale(
    adaptiveTierOverride === "low"
      ? Math.min(settings.renderScale, PRESET_DEFAULTS.low.renderScale)
      : settings.renderScale
  );
  const shadows: ShadowQualityMode =
    adaptiveTierOverride === "low" ? "off" : settings.shadows;
  const bloomEnabled =
    adaptiveTierOverride === "low" ? false : settings.bloomEnabled;
  const maxLocalLights =
    adaptiveTierOverride === "low"
      ? 0
      : settings.localLightsEnabled
        ? Math.max(template.maxLocalLights, 3)
        : 0;
  const lodScale =
    adaptiveTierOverride === "low"
      ? Math.min(settings.lodScale, PRESET_DEFAULTS.low.lodScale)
      : clampLodScale(settings.lodScale);

  return {
    effectivePreset,
    renderScale,
    shadows,
    shadowMapSize: template.shadowMapSize,
    shadowDistanceMeters: template.shadowDistanceMeters,
    bloomEnabled,
    maxLocalLights,
    lodScale,
    dayNightCycleEnabled: settings.dayNightCycleEnabled,
  };
}

export function clampRenderScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1.0;
  return Math.max(0.65, Math.min(1.0, Math.round(scale * 20) / 20));
}

export function clampLodScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1.0;
  return Math.max(0.65, Math.min(1.4, Math.round(scale * 20) / 20));
}

export function loadPersistedGraphicsSettings(): {
  settings: GraphicsSettingsState;
  recoveredFromCorruption: boolean;
} {
  const defaults = createSettingsForPreset("balanced");
  if (typeof localStorage === "undefined") {
    return { settings: defaults, recoveredFromCorruption: false };
  }
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return { settings: defaults, recoveredFromCorruption: false };
  }
  if (!raw) {
    return { settings: defaults, recoveredFromCorruption: false };
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Invalid graphics config object");
    }
    const obj = parsed as Record<string, unknown>;
    if (obj.version !== 1) {
      throw new Error("Unsupported graphics config version");
    }

    const preset: GraphicsPreset =
      obj.preset === "low" ||
      obj.preset === "balanced" ||
      obj.preset === "high" ||
      obj.preset === "auto"
        ? obj.preset
        : defaults.preset;
    const shadows: ShadowQualityMode =
      obj.shadows === "off" || obj.shadows === "standard" || obj.shadows === "cascaded"
        ? obj.shadows
        : createSettingsForPreset(preset).shadows;
    const renderScale =
      typeof obj.renderScale === "number" ? clampRenderScale(obj.renderScale) : defaults.renderScale;
    const lodScale =
      typeof obj.lodScale === "number" ? clampLodScale(obj.lodScale) : defaults.lodScale;
    const bloomEnabled =
      typeof obj.bloomEnabled === "boolean" ? obj.bloomEnabled : defaults.bloomEnabled;
    const localLightsEnabled =
      typeof obj.localLightsEnabled === "boolean"
        ? obj.localLightsEnabled
        : defaults.localLightsEnabled;
    const dayNightCycleEnabled =
      typeof obj.dayNightCycleEnabled === "boolean"
        ? obj.dayNightCycleEnabled
        : defaults.dayNightCycleEnabled;

    return {
      settings: {
        preset,
        renderScale,
        shadows,
        bloomEnabled,
        localLightsEnabled,
        lodScale,
        dayNightCycleEnabled,
      },
      recoveredFromCorruption: false,
    };
  } catch {
    // Discard corrupted storage payload cleanly
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore removal error
    }
    return { settings: defaults, recoveredFromCorruption: true };
  }
}

export function savePersistedGraphicsSettings(settings: Readonly<GraphicsSettingsState>): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        preset: settings.preset,
        renderScale: settings.renderScale,
        shadows: settings.shadows,
        bloomEnabled: settings.bloomEnabled,
        localLightsEnabled: settings.localLightsEnabled,
        lodScale: settings.lodScale,
        dayNightCycleEnabled: settings.dayNightCycleEnabled,
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function clearPersistedGraphicsSettings(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage block
  }
}
