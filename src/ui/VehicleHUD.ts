/**
 * Lightweight HTML5 overlay for driving speed/gear/hints and contextual enter/exit prompts.
 * Caches last rendered strings so DOM mutations happen only when values change.
 */
export class VehicleHUD {
  private readonly _hudEl: HTMLElement;
  private readonly _speedEl: HTMLElement;
  private readonly _metaEl: HTMLElement;
  private readonly _hintEl: HTMLElement;
  private readonly _promptEl: HTMLElement;

  private _hudVisible = false;
  private _lastSpeedText = "";
  private _lastMetaText = "";
  private _lastHintText = "";
  private _lastPromptText = "";

  constructor(parentContainer: HTMLElement) {
    this._hudEl = document.createElement("div");
    this._hudEl.className = "vehicle-hud";

    this._speedEl = document.createElement("div");
    this._speedEl.className = "vehicle-hud-speed";
    this._speedEl.textContent = "0 km/h";

    this._metaEl = document.createElement("div");
    this._metaEl.className = "vehicle-hud-meta";
    this._metaEl.textContent = "GEAR N | WHEELS 4/4";

    this._hintEl = document.createElement("div");
    this._hintEl.className = "vehicle-hud-hint";
    this._hintEl.textContent = "W/S Gas/Brake | A/D Steer | Space HBK | F Exit | R Reset";

    this._hudEl.append(this._speedEl, this._metaEl, this._hintEl);

    this._promptEl = document.createElement("div");
    this._promptEl.className = "vehicle-prompt";

    parentContainer.append(this._hudEl, this._promptEl);
  }

  public setPrompt(text: string | null): void {
    const next = text ?? "";
    if (next === this._lastPromptText) return;
    this._lastPromptText = next;
    if (next.length === 0) {
      this._promptEl.style.display = "none";
      this._promptEl.textContent = "";
    } else {
      this._promptEl.textContent = next;
      this._promptEl.style.display = "block";
    }
  }

  public setDrivingState(
    active: boolean,
    speedKmh: number,
    forwardSpeed: number,
    groundedWheels: number,
    isHandbraking: boolean,
    isOverturned: boolean
  ): void {
    const modeChanged = active !== this._hudVisible;
    if (modeChanged) {
      this._hudVisible = active;
      this._hudEl.style.display = active ? "block" : "none";
    }
    if (!active) return;

    const roundedSpeed = Math.round(Math.max(0, speedKmh));
    const speedText = `${roundedSpeed} km/h`;
    if (speedText !== this._lastSpeedText) {
      this._lastSpeedText = speedText;
      this._speedEl.textContent = speedText;
    }

    const gear = isHandbraking
      ? "HBK"
      : forwardSpeed < -0.35
        ? "R"
        : forwardSpeed > 0.35
          ? "D"
          : "N";
    const metaText = `GEAR ${gear} | WHEELS ${groundedWheels}/4`;
    if (metaText !== this._lastMetaText) {
      this._lastMetaText = metaText;
      this._metaEl.textContent = metaText;
    }

    const hintText = isOverturned
      ? "Vehicle overturned — Press [R] or Reset Vehicle"
      : "W/S Drive | A/D Steer | Space HBK | F Exit | R Reset";
    if (hintText !== this._lastHintText) {
      this._lastHintText = hintText;
      this._hintEl.textContent = hintText;
    }
  }

  public dispose(): void {
    this._hudEl.remove();
    this._promptEl.remove();
  }
}
