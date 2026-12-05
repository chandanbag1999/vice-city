import { MissionManager } from "../missions/MissionManager";

/**
 * Optional mission state diagnostics & control panel (OFF by default).
 * Toggle via `F8` or debug button without overriding F4/F6/F7 shortcuts.
 */
export class MissionDebug {
  private _enabled = false;
  private readonly _btn = document.createElement("button");
  private readonly _panelEl = document.createElement("div");
  private readonly _statusEl = document.createElement("div");
  private readonly _restartBtn = document.createElement("button");
  private readonly _resetBtn = document.createElement("button");
  private readonly _interval: number;
  private readonly _onKeyDown: (e: KeyboardEvent) => void;

  constructor(
    private readonly missions: MissionManager,
    controlsParent: HTMLElement
  ) {
    this._btn.type = "button";
    this._btn.id = "missionDebugBtn";
    this._btn.textContent = "Mission Debug: OFF (F8)";
    this._btn.onclick = () => this.toggle();

    this._panelEl.className = "mission-debug-panel";
    this._panelEl.style.display = "none";

    this._statusEl.className = "physics-debug-status";

    this._restartBtn.type = "button";
    this._restartBtn.textContent = "Restart Mission";
    this._restartBtn.onclick = () => {
      this.missions.restartMission();
      this.refresh();
    };

    this._resetBtn.type = "button";
    this._resetBtn.textContent = "Reset Progression";
    this._resetBtn.onclick = () => {
      this.missions.resetToAvailable();
      this.missions.progression.reset();
      this.refresh();
    };

    this._panelEl.append(this._statusEl, this._restartBtn, this._resetBtn);

    const targetPanel = controlsParent.querySelector(".physics-controls") ?? controlsParent;
    targetPanel.append(this._btn, this._panelEl);

    this._onKeyDown = (e: KeyboardEvent): void => {
      if (e.code === "F8") {
        e.preventDefault();
        this.toggle();
      }
    };
    window.addEventListener("keydown", this._onKeyDown);

    this._interval = window.setInterval(() => {
      if (this._enabled) this.refresh();
    }, 250);
  }

  public get isEnabled(): boolean {
    return this._enabled;
  }

  public toggle(): void {
    this._enabled = !this._enabled;
    this._btn.textContent = this._enabled ? "Mission Debug: ON (F8)" : "Mission Debug: OFF (F8)";
    this._panelEl.style.display = this._enabled ? "block" : "none";
    if (this._enabled) {
      this.refresh();
    }
  }

  public refresh(): void {
    const m = this.missions.metrics;
    const obj = this.missions.currentObjective;
    const cpLabel =
      obj?.kind === "drive_checkpoint" ? `CP ${obj.checkpointIndex}/${obj.checkpointTotal}` : "-";
    const tLabel = m.remainingSeconds !== null ? `${m.remainingSeconds.toFixed(1)}s` : "N/A";
    this._statusEl.textContent =
      `ID: ${m.activeMissionId ?? "none"} | ${m.lifecycleState} | Obj ${m.objectiveIndex}/${m.objectiveCount} (${cpLabel})\n` +
      `Timer:${m.timerActive ? "ON" : "OFF"} ${tLabel} | Dist:${m.objectiveDistanceMeters.toFixed(1)}m | ` +
      `Trig:${m.triggerEligible ? "YES" : "no"} | CR:${m.credits} (Rwd#${m.rewardCount}) | ${m.stepMs.toFixed(2)}ms`;
  }

  public dispose(): void {
    clearInterval(this._interval);
    window.removeEventListener("keydown", this._onKeyDown);
    this._btn.remove();
    this._panelEl.remove();
  }
}
