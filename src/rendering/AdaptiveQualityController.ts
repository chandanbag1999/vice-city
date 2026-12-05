import { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { DEFAULT_GRAPHICS_CONFIG } from "./GraphicsConfig";

export type AdaptiveTier = "low" | "balanced";

export interface AdaptiveStepDecision {
  readonly changed: boolean;
  readonly tier: AdaptiveTier;
  readonly renderScale: number;
}

/**
 * Hysteresis & cooldown-guarded dynamic resolution / preset scaler responding ONLY
 * to sustained frame-time trends (ignoring startup shader compilation spikes).
 * Never mutates fixed 60 Hz Havok physics timesteps.
 */
export class AdaptiveQualityController {
  private readonly _window = new Float32Array(60);
  private _cursor = 0;
  private _filled = 0;
  private _sumMs = 0;

  private _enabled = false;
  private _elapsedSeconds = 0;
  private _lastDecisionSeconds = -100;
  private _currentTier: AdaptiveTier = "balanced";
  private _currentScale = 1.0;

  constructor(
    private readonly engine: AbstractEngine,
    private readonly graceSeconds = DEFAULT_GRAPHICS_CONFIG.adaptiveGraceSeconds,
    private readonly cooldownSeconds = DEFAULT_GRAPHICS_CONFIG.adaptiveCooldownSeconds
  ) {}

  public get enabled(): boolean {
    return this._enabled;
  }

  public get currentTier(): AdaptiveTier {
    return this._currentTier;
  }

  public get currentScale(): number {
    return this._currentScale;
  }

  public get rollingAvgMs(): number {
    return this._filled > 0 ? this._sumMs / this._filled : 16.67;
  }

  public setEnabled(enabled: boolean, manualScale: number): void {
    this._enabled = enabled;
    if (!enabled) {
      this._currentTier = "balanced";
      this.applyHardwareScaling(manualScale);
    }
  }

  public applyHardwareScaling(renderScale: number): void {
    const clamped = Math.max(0.65, Math.min(1.0, renderScale));
    if (Math.abs(clamped - this._currentScale) < 0.005) return;
    this._currentScale = clamped;
    this.engine.setHardwareScalingLevel(1 / clamped);
  }

  public recordFrame(dtSeconds: number, manualScale: number): AdaptiveStepDecision {
    const dtMs = Math.min(120, Math.max(0.1, dtSeconds * 1000));
    this._elapsedSeconds += dtSeconds;

    if (this._filled < this._window.length) {
      this._window[this._cursor] = dtMs;
      this._sumMs += dtMs;
      this._filled++;
    } else {
      const old = this._window[this._cursor]!;
      this._sumMs = this._sumMs - old + dtMs;
      this._window[this._cursor] = dtMs;
    }
    this._cursor = (this._cursor + 1) % this._window.length;

    if (!this._enabled) {
      this.applyHardwareScaling(manualScale);
      return { changed: false, tier: this._currentTier, renderScale: this._currentScale };
    }

    if (
      this._elapsedSeconds < this.graceSeconds ||
      this._filled < 30 ||
      this._elapsedSeconds - this._lastDecisionSeconds < this.cooldownSeconds
    ) {
      return { changed: false, tier: this._currentTier, renderScale: this._currentScale };
    }

    const avgMs = this.rollingAvgMs;
    // Downgrade threshold (> 24.5 ms -> < ~40 FPS sustained); Upgrade threshold (< 17.5 ms -> ~57+ FPS sustained)
    if (avgMs > 24.5) {
      if (this._currentScale > 0.85) {
        this._lastDecisionSeconds = this._elapsedSeconds;
        this.applyHardwareScaling(0.85);
        return { changed: true, tier: this._currentTier, renderScale: this._currentScale };
      }
      if (this._currentTier !== "low") {
        this._lastDecisionSeconds = this._elapsedSeconds;
        this._currentTier = "low";
        this.applyHardwareScaling(0.80);
        return { changed: true, tier: this._currentTier, renderScale: this._currentScale };
      }
    } else if (avgMs < 17.5) {
      if (this._currentTier === "low") {
        this._lastDecisionSeconds = this._elapsedSeconds;
        this._currentTier = "balanced";
        this.applyHardwareScaling(0.90);
        return { changed: true, tier: this._currentTier, renderScale: this._currentScale };
      }
      if (this._currentScale < manualScale - 0.02) {
        this._lastDecisionSeconds = this._elapsedSeconds;
        this.applyHardwareScaling(manualScale);
        return { changed: true, tier: this._currentTier, renderScale: this._currentScale };
      }
    }

    return { changed: false, tier: this._currentTier, renderScale: this._currentScale };
  }

  public dispose(): void {
    this.engine.setHardwareScalingLevel(1);
  }
}
