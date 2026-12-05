import { MissionRuntimeMetrics } from "../missions/MissionTypes";

/**
 * Lightweight top-center directional objective compass showing heading arrow,
 * objective distance in meters, and location label without screen-edge jitter.
 */
export class ObjectiveCompass {
  private readonly _el: HTMLElement;
  private readonly _arrowEl: HTMLElement;
  private readonly _labelEl: HTMLElement;
  private readonly _distEl: HTMLElement;

  private _visible = false;
  private _lastArrow = "";
  private _lastLabel = "";
  private _lastDist = "";
  private _lastUpdateMs = -1000;

  constructor(parentContainer: HTMLElement) {
    this._el = document.createElement("div");
    this._el.className = "objective-compass";
    this._el.id = "objectiveCompass";
    this._el.style.display = "none";

    this._arrowEl = document.createElement("span");
    this._arrowEl.className = "objective-compass-arrow";
    this._arrowEl.textContent = "↑";

    this._labelEl = document.createElement("span");
    this._labelEl.className = "objective-compass-label";
    this._labelEl.textContent = "Objective";

    this._distEl = document.createElement("span");
    this._distEl.className = "objective-compass-dist";
    this._distEl.textContent = "0 m";

    this._el.append(this._arrowEl, this._labelEl, this._distEl);
    parentContainer.appendChild(this._el);
  }

  public update(metrics: Readonly<MissionRuntimeMetrics>, locationLabel: string | null): void {
    const hasTarget =
      metrics.lifecycleState === "ACTIVE" &&
      metrics.activeMissionId !== null &&
      metrics.objectiveId !== null &&
      locationLabel !== null;

    if (hasTarget !== this._visible) {
      this._visible = hasTarget;
      this._el.style.display = hasTarget ? "flex" : "none";
      this._lastUpdateMs = -1000;
    }
    if (!hasTarget) return;

    const now = performance.now();
    if (now - this._lastUpdateMs < 65) return;
    this._lastUpdateMs = now;

    const arrow = ObjectiveCompass.bearingToArrow(metrics.objectiveBearingRad);
    if (arrow !== this._lastArrow) {
      this._lastArrow = arrow;
      this._arrowEl.textContent = arrow;
    }

    const label = locationLabel ?? "Objective";
    if (label !== this._lastLabel) {
      this._lastLabel = label;
      this._labelEl.textContent = label;
    }

    const dist = `${Math.round(metrics.objectiveDistanceMeters)} m`;
    if (dist !== this._lastDist) {
      this._lastDist = dist;
      this._distEl.textContent = dist;
    }
  }

  public static bearingToArrow(relRad: number): string {
    const abs = Math.abs(relRad);
    if (abs <= Math.PI * 0.14) return "↑";
    if (abs >= Math.PI * 0.86) return "↓";
    if (relRad > 0) {
      return abs < Math.PI * 0.42 ? "↗" : abs < Math.PI * 0.68 ? "→" : "↘";
    }
    return abs < Math.PI * 0.42 ? "↖" : abs < Math.PI * 0.68 ? "←" : "↙";
  }

  public dispose(): void {
    this._el.remove();
  }
}
