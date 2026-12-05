import { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { MaterialLibrary } from "../environment/materials/MaterialLibrary";
import { GraphicsManager } from "../rendering/GraphicsManager";
import { GraphicsPreset } from "../rendering/GraphicsQuality";
import { TimePresetName } from "../rendering/DayNightCycle";
import { getCompressedDecoderStatus } from "../assets/CompressedAssetConfig";
import { ChunkManager } from "../world/ChunkManager";

/**
 * Optional F9 Graphics & Atmosphere Debug inspector (OFF by default).
 * Displays live time-of-day, lighting pool stats, shadow mode & casters,
 * hardware render scale, adaptive preset, texture estimate & KTX2/Meshopt readiness,
 * plus quick buttons for Morning/Midday/Sunset/Midnight, Headlight test, and Presets.
 */
export class GraphicsDebug {
  private _enabled = false;
  private readonly _btn = document.createElement("button");
  private readonly _panelEl = document.createElement("div");
  private readonly _statusEl = document.createElement("div");
  private readonly _interval: number;
  private readonly _onKeyDown: (e: KeyboardEvent) => void;

  constructor(
    private readonly engine: AbstractEngine,
    private readonly canvas: HTMLCanvasElement,
    private readonly graphics: GraphicsManager,
    private readonly materials: MaterialLibrary,
    private readonly chunkManager: ChunkManager | null,
    controlsParent: HTMLElement,
    private readonly onOpenSettings?: () => void
  ) {
    this._btn.type = "button";
    this._btn.id = "graphicsDebugBtn";
    this._btn.textContent = "Graphics Debug: OFF (F9)";
    this._btn.onclick = () => this.toggle();

    this._panelEl.className = "graphics-debug-panel";
    this._panelEl.id = "graphicsDebugPanel";
    this._panelEl.style.display = "none";

    this._statusEl.className = "physics-debug-status";

    const timeActions = document.createElement("div");
    timeActions.className = "graphics-debug-actions";
    for (const [preset, label] of [
      ["morning", "Morning"],
      ["midday", "Midday"],
      ["sunset", "Sunset"],
      ["midnight", "Midnight"],
    ] as const) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.onclick = () => {
        this.graphics.setTimePreset(preset as TimePresetName);
        this.refresh();
      };
      timeActions.appendChild(b);
    }

    const presetActions = document.createElement("div");
    presetActions.className = "graphics-debug-actions";
    for (const preset of ["low", "balanced", "high", "auto"] as const) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = preset.toUpperCase();
      b.onclick = () => {
        this.graphics.setPreset(preset as GraphicsPreset, true);
        if (this.chunkManager) {
          this.chunkManager.setLodDistanceScale(this.graphics.lodDistanceScale);
        }
        this.refresh();
      };
      presetActions.appendChild(b);
    }

    const toggleRow = document.createElement("div");
    toggleRow.className = "graphics-debug-actions";
    const headBtn = document.createElement("button");
    headBtn.type = "button";
    headBtn.textContent = "Headlights [L]";
    headBtn.onclick = () => {
      this.graphics.toggleHeadlights();
      this.refresh();
    };
    const settingsBtn = document.createElement("button");
    settingsBtn.type = "button";
    settingsBtn.textContent = "Settings [G]";
    settingsBtn.onclick = () => this.onOpenSettings?.();
    toggleRow.append(headBtn, settingsBtn);

    this._panelEl.append(this._statusEl, timeActions, presetActions, toggleRow);

    const targetPanel = controlsParent.querySelector(".physics-controls") ?? controlsParent;
    targetPanel.append(this._btn, this._panelEl);

    this._onKeyDown = (e: KeyboardEvent): void => {
      if (e.code === "F9") {
        e.preventDefault();
        this.toggle();
      }
    };
    window.addEventListener("keydown", this._onKeyDown);

    this._interval = window.setInterval(() => {
      if (this._enabled) this.refresh();
    }, 220);
  }

  public get enabled(): boolean {
    return this._enabled;
  }

  public toggle(): void {
    this._enabled = !this._enabled;
    this._btn.textContent = this._enabled ? "Graphics Debug: ON (F9)" : "Graphics Debug: OFF (F9)";
    this._panelEl.style.display = this._enabled ? "block" : "none";
    this.refresh();
  }

  public refresh(): void {
    if (!this._enabled) return;
    const m = this.graphics.metrics;
    const dec = getCompressedDecoderStatus();
    const texKb = (this.materials.getEstimatedTextureMemoryBytes() / 1024).toFixed(0);
    const texCount = this.materials.getLoadedTextureCount();
    const sm = this.chunkManager?.metrics;
    const lodStr = sm ? `L0:${sm.lod0Count} L1:${sm.lod1Count} L2:${sm.lod2Count}` : "District";

    this._statusEl.textContent = [
      `Time: ${m.formattedTime} (${m.phase}) | Night: ${(m.nightFactor * 100).toFixed(0)}%`,
      `Preset: ${m.preset.toUpperCase()} (${m.effectivePreset.toUpperCase()}) | Scale: ${Math.round(m.renderScale * 100)}% (Level ${this.engine.getHardwareScalingLevel().toFixed(2)})`,
      `Buffer: ${this.canvas.width}x${this.canvas.height} | Bloom: ${m.bloomEnabled ? "ON" : "OFF"}`,
      `Lights: Pool ${m.activeLocalLights} | Headlights: ${m.headlightsActive ? "ON" : "OFF"}`,
      `Shadows: ${m.shadowsMode} (CSM:${m.cascadedActive ? "ON" : "OFF"}) | Casters: ${m.shadowCasters}`,
      `Textures: ${texCount} (~${texKb} KB est) | ${lodStr}`,
      `Decoders (Offline:${dec.offlineOnly ? "YES" : "NO"}): KTX2=${dec.ktx2DecodedCount} Meshopt=${dec.meshoptDecodedCount}`,
    ].join("\n");
  }

  public dispose(): void {
    window.clearInterval(this._interval);
    window.removeEventListener("keydown", this._onKeyDown);
    this._btn.remove();
    this._panelEl.remove();
  }
}
