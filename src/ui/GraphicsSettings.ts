import { GraphicsManager } from "../rendering/GraphicsManager";
import {
  GraphicsPreset,
  GraphicsSettingsState,
  ShadowQualityMode,
  createSettingsForPreset,
} from "../rendering/GraphicsQuality";
import { TimePresetName } from "../rendering/DayNightCycle";

export interface GraphicsSettingsCallbacks {
  onOpen?(): void;
  onClose?(): void;
  onSettingsChanged?(graphics: GraphicsManager): void;
}

/**
 * Interactive Graphics & Atmosphere Settings modal triggered via `[G]` key
 * or the HUD `Graphics` button. Freezes active gameplay inputs while open,
 * works across desktop and touch viewports, and persists choices locally.
 */
export class GraphicsSettings {
  private readonly _overlayEl: HTMLElement;
  private readonly _cardEl: HTMLElement;
  private readonly _presetSelect: HTMLSelectElement;
  private readonly _scaleRange: HTMLInputElement;
  private readonly _scaleValue: HTMLElement;
  private readonly _shadowsSelect: HTMLSelectElement;
  private readonly _bloomCheck: HTMLInputElement;
  private readonly _lightsCheck: HTMLInputElement;
  private readonly _lodRange: HTMLInputElement;
  private readonly _lodValue: HTMLElement;
  private readonly _dayNightCheck: HTMLInputElement;
  private readonly _statusEl: HTMLElement;
  private readonly _onKeyDown: (e: KeyboardEvent) => void;

  private _isOpen = false;
  private _disposed = false;

  constructor(
    parentContainer: HTMLElement,
    private readonly graphics: GraphicsManager,
    private readonly callbacks: GraphicsSettingsCallbacks = {}
  ) {
    this._overlayEl = document.createElement("div");
    this._overlayEl.className = "graphics-settings-overlay";
    this._overlayEl.id = "graphicsSettingsModal";
    this._overlayEl.style.display = "none";

    this._cardEl = document.createElement("div");
    this._cardEl.className = "graphics-settings-card";
    this._cardEl.setAttribute("role", "dialog");
    this._cardEl.setAttribute("aria-modal", "true");
    this._cardEl.setAttribute("aria-label", "Graphics Settings");

    const title = document.createElement("div");
    title.className = "graphics-settings-title";
    title.textContent = "GRAPHICS & ATMOSPHERE";

    this._statusEl = document.createElement("div");
    this._statusEl.className = "graphics-settings-subtitle";

    const form = document.createElement("div");
    form.className = "graphics-settings-grid";

    // Preset
    this._presetSelect = document.createElement("select");
    this._presetSelect.id = "gfxSettingPreset";
    for (const optVal of ["auto", "low", "balanced", "high"] as const) {
      const opt = document.createElement("option");
      opt.value = optVal;
      opt.textContent = optVal.toUpperCase();
      this._presetSelect.appendChild(opt);
    }
    this._presetSelect.onchange = () => {
      const preset = this._presetSelect.value as GraphicsPreset;
      const defaults = createSettingsForPreset(preset);
      this.syncInputs(defaults);
    };
    form.appendChild(this.makeRow("Quality Preset", this._presetSelect));

    // Resolution scale
    const scaleWrap = document.createElement("div");
    scaleWrap.className = "graphics-range-wrap";
    this._scaleRange = document.createElement("input");
    this._scaleRange.type = "range";
    this._scaleRange.id = "gfxSettingScale";
    this._scaleRange.min = "0.65";
    this._scaleRange.max = "1.00";
    this._scaleRange.step = "0.05";
    this._scaleValue = document.createElement("span");
    this._scaleValue.className = "graphics-range-val";
    this._scaleRange.oninput = () => {
      this._scaleValue.textContent = `${Math.round(Number(this._scaleRange.value) * 100)}%`;
    };
    scaleWrap.append(this._scaleRange, this._scaleValue);
    form.appendChild(this.makeRow("Render Scale", scaleWrap));

    // Shadows
    this._shadowsSelect = document.createElement("select");
    this._shadowsSelect.id = "gfxSettingShadows";
    for (const [val, label] of [
      ["off", "Off (Max FPS)"],
      ["standard", "Standard Soft PCF"],
      ["cascaded", "Cascaded CSM (2-Split)"],
    ] as const) {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = label;
      this._shadowsSelect.appendChild(opt);
    }
    form.appendChild(this.makeRow("Sun Shadows", this._shadowsSelect));

    // Bloom
    this._bloomCheck = document.createElement("input");
    this._bloomCheck.type = "checkbox";
    this._bloomCheck.id = "gfxSettingBloom";
    form.appendChild(this.makeRow("Neon Bloom", this._bloomCheck));

    // Local Lights
    this._lightsCheck = document.createElement("input");
    this._lightsCheck.type = "checkbox";
    this._lightsCheck.id = "gfxSettingLocalLights";
    form.appendChild(this.makeRow("Streetlamp Pools", this._lightsCheck));

    // LOD scale
    const lodWrap = document.createElement("div");
    lodWrap.className = "graphics-range-wrap";
    this._lodRange = document.createElement("input");
    this._lodRange.type = "range";
    this._lodRange.id = "gfxSettingLod";
    this._lodRange.min = "0.65";
    this._lodRange.max = "1.30";
    this._lodRange.step = "0.05";
    this._lodValue = document.createElement("span");
    this._lodValue.className = "graphics-range-val";
    this._lodRange.oninput = () => {
      this._lodValue.textContent = `${Number(this._lodRange.value).toFixed(2)}x`;
    };
    lodWrap.append(this._lodRange, this._lodValue);
    form.appendChild(this.makeRow("LOD Distance", lodWrap));

    // Day/Night clock advance
    this._dayNightCheck = document.createElement("input");
    this._dayNightCheck.type = "checkbox";
    this._dayNightCheck.id = "gfxSettingDayNight";
    form.appendChild(this.makeRow("Day/Night Cycle", this._dayNightCheck));

    // Time presets row
    const timeRow = document.createElement("div");
    timeRow.className = "graphics-time-presets";
    const timeLabel = document.createElement("span");
    timeLabel.className = "graphics-time-label";
    timeLabel.textContent = "Time of Day:";
    timeRow.appendChild(timeLabel);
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
        this.refreshSubtitle();
      };
      timeRow.appendChild(b);
    }

    // Actions row
    const actions = document.createElement("div");
    actions.className = "graphics-settings-actions";

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.id = "gfxResetBtn";
    resetBtn.className = "graphics-btn-secondary";
    resetBtn.textContent = "Reset Default";
    resetBtn.onclick = () => {
      this.graphics.resetToDefaultSettings();
      this.syncFromManager();
      this.callbacks.onSettingsChanged?.(this.graphics);
    };

    const applyBtn = document.createElement("button");
    applyBtn.type = "button";
    applyBtn.id = "gfxApplyBtn";
    applyBtn.className = "graphics-btn-primary";
    applyBtn.textContent = "Apply";
    applyBtn.onclick = () => {
      this.applyFromInputs();
      this.close();
    };

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.id = "gfxCloseBtn";
    closeBtn.className = "graphics-btn-secondary";
    closeBtn.textContent = "Close [G]";
    closeBtn.onclick = () => this.close();

    actions.append(resetBtn, applyBtn, closeBtn);
    this._cardEl.append(title, this._statusEl, form, timeRow, actions);
    this._overlayEl.appendChild(this._cardEl);
    this._overlayEl.onclick = (e) => {
      if (e.target === this._overlayEl) {
        this.close();
      }
    };
    parentContainer.appendChild(this._overlayEl);

    this._onKeyDown = (e: KeyboardEvent): void => {
      if (e.code === "Escape" && this._isOpen) {
        e.preventDefault();
        this.close();
      }
    };
    window.addEventListener("keydown", this._onKeyDown);

    this.syncFromManager();
  }

  public get isOpen(): boolean {
    return this._isOpen;
  }

  public open(): void {
    if (this._disposed || this._isOpen) return;
    this._isOpen = true;
    this.syncFromManager();
    this._overlayEl.style.display = "flex";
    if (typeof document !== "undefined" && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.callbacks.onOpen?.();
  }

  public close(): void {
    if (!this._isOpen) return;
    this._isOpen = false;
    this._overlayEl.style.display = "none";
    this.callbacks.onClose?.();
  }

  public toggle(): void {
    if (this._isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  public syncFromManager(): void {
    this.syncInputs(this.graphics.settings);
    this.refreshSubtitle();
  }

  private refreshSubtitle(): void {
    const m = this.graphics.metrics;
    this._statusEl.textContent = `Time: ${m.formattedTime} (${m.phase}) | Active: ${m.effectivePreset.toUpperCase()} | Headlights [L]: ${m.headlightsActive ? "ON" : "OFF"}`;
  }

  private syncInputs(s: Readonly<GraphicsSettingsState>): void {
    this._presetSelect.value = s.preset;
    this._scaleRange.value = s.renderScale.toFixed(2);
    this._scaleValue.textContent = `${Math.round(s.renderScale * 100)}%`;
    this._shadowsSelect.value = s.shadows;
    this._bloomCheck.checked = s.bloomEnabled;
    this._lightsCheck.checked = s.localLightsEnabled;
    this._lodRange.value = s.lodScale.toFixed(2);
    this._lodValue.textContent = `${s.lodScale.toFixed(2)}x`;
    this._dayNightCheck.checked = s.dayNightCycleEnabled;
  }

  public applyFromInputs(): void {
    const next: GraphicsSettingsState = {
      preset: this._presetSelect.value as GraphicsPreset,
      renderScale: Number(this._scaleRange.value),
      shadows: this._shadowsSelect.value as ShadowQualityMode,
      bloomEnabled: this._bloomCheck.checked,
      localLightsEnabled: this._lightsCheck.checked,
      lodScale: Number(this._lodRange.value),
      dayNightCycleEnabled: this._dayNightCheck.checked,
    };
    this.graphics.applySettings(next, true);
    this.refreshSubtitle();
    this.callbacks.onSettingsChanged?.(this.graphics);
  }

  private makeRow(labelText: string, control: HTMLElement): HTMLElement {
    const row = document.createElement("label");
    row.className = "graphics-setting-row";
    const span = document.createElement("span");
    span.textContent = labelText;
    row.append(span, control);
    return row;
  }

  public dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    window.removeEventListener("keydown", this._onKeyDown);
    this._overlayEl.remove();
  }
}
