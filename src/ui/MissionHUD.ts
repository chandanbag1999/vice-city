import { MissionRuntimeMetrics } from "../missions/MissionTypes";

export interface MissionHUDCallbacks {
  onCancelMission(): void;
  onRestartMission(): void;
  onToggleDevPanels?(): boolean;
  onOpenGraphicsSettings?(): void;
}

/**
 * Lightweight throttled gameplay HUD showing active mission title, current objective,
 * step/checkpoint progress, remaining countdown time, credit balance, contextual prompt,
 * and mission result banner without overflowing into telemetry or touch zones.
 */
export class MissionHUD {
  private readonly _panelEl: HTMLElement;
  private readonly _headerEl: HTMLElement;
  private readonly _titleEl: HTMLElement;
  private readonly _creditsEl: HTMLElement;
  private readonly _objEl: HTMLElement;
  private readonly _metaRowEl: HTMLElement;
  private readonly _progressEl: HTMLElement;
  private readonly _timerEl: HTMLElement;
  private readonly _actionsEl: HTMLElement;
  private readonly _cancelBtn: HTMLButtonElement;
  private readonly _retryBtn: HTMLButtonElement;
  private readonly _devToggleBtn: HTMLButtonElement;
  private readonly _gfxSettingsBtn: HTMLButtonElement;
  private readonly _bannerEl: HTMLElement;

  private _lastTitle = "";
  private _lastCredits = "";
  private _lastObj = "";
  private _lastProg = "";
  private _lastTimer = "";
  private _lastBanner = "";
  private _lastBannerKind = "";
  private _lastState = "";
  private _lastSampleMs = -1000;

  constructor(
    parentContainer: HTMLElement,
    private readonly callbacks: MissionHUDCallbacks
  ) {
    this._panelEl = document.createElement("div");
    this._panelEl.className = "mission-hud";
    this._panelEl.id = "missionHud";

    this._headerEl = document.createElement("div");
    this._headerEl.className = "mission-hud-header";

    this._titleEl = document.createElement("span");
    this._titleEl.className = "mission-hud-title";
    this._titleEl.textContent = "COASTAL FREE ROAM";

    this._creditsEl = document.createElement("span");
    this._creditsEl.className = "mission-hud-credits";
    this._creditsEl.id = "missionCredits";
    this._creditsEl.textContent = "CR 0";

    this._headerEl.append(this._titleEl, this._creditsEl);

    this._objEl = document.createElement("div");
    this._objEl.className = "mission-hud-objective";
    this._objEl.id = "missionObjective";
    this._objEl.textContent = "Approach a glowing contact and press [E] to start a mission";

    this._metaRowEl = document.createElement("div");
    this._metaRowEl.className = "mission-hud-meta";

    this._progressEl = document.createElement("span");
    this._progressEl.id = "missionProgress";
    this._progressEl.textContent = "Free Roam";

    this._timerEl = document.createElement("span");
    this._timerEl.className = "mission-hud-timer";
    this._timerEl.id = "missionTimer";
    this._timerEl.style.display = "none";

    this._metaRowEl.append(this._progressEl, this._timerEl);

    this._actionsEl = document.createElement("div");
    this._actionsEl.className = "mission-hud-actions";

    this._cancelBtn = document.createElement("button");
    this._cancelBtn.type = "button";
    this._cancelBtn.textContent = "Cancel";
    this._cancelBtn.style.display = "none";
    this._cancelBtn.onclick = () => this.callbacks.onCancelMission();

    this._retryBtn = document.createElement("button");
    this._retryBtn.type = "button";
    this._retryBtn.textContent = "Retry";
    this._retryBtn.style.display = "none";
    this._retryBtn.onclick = () => this.callbacks.onRestartMission();

    this._devToggleBtn = document.createElement("button");
    this._devToggleBtn.type = "button";
    this._devToggleBtn.textContent = "Dev UI: ON";
    this._devToggleBtn.onclick = () => {
      if (this.callbacks.onToggleDevPanels) {
        const visible = this.callbacks.onToggleDevPanels();
        this._devToggleBtn.textContent = visible ? "Dev UI: ON" : "Dev UI: OFF";
      }
    };

    this._gfxSettingsBtn = document.createElement("button");
    this._gfxSettingsBtn.type = "button";
    this._gfxSettingsBtn.id = "hudGraphicsBtn";
    this._gfxSettingsBtn.textContent = "Graphics [G]";
    this._gfxSettingsBtn.onclick = () => {
      this.callbacks.onOpenGraphicsSettings?.();
    };

    this._actionsEl.append(this._cancelBtn, this._retryBtn, this._devToggleBtn, this._gfxSettingsBtn);
    this._panelEl.append(this._headerEl, this._objEl, this._metaRowEl, this._actionsEl);

    this._bannerEl = document.createElement("div");
    this._bannerEl.className = "mission-banner";
    this._bannerEl.id = "missionBanner";
    this._bannerEl.style.display = "none";

    parentContainer.append(this._panelEl, this._bannerEl);
  }

  public setDevPanelsVisibleLabel(visible: boolean): void {
    this._devToggleBtn.textContent = visible ? "Dev UI: ON" : "Dev UI: OFF";
  }

  public update(metrics: Readonly<MissionRuntimeMetrics>, force = false): void {
    const now = performance.now();
    const stateChanged = metrics.lifecycleState !== this._lastState;
    if (!force && !stateChanged && now - this._lastSampleMs < 100) {
      return;
    }
    this._lastSampleMs = now;
    this._lastState = metrics.lifecycleState;

    const titleText = metrics.activeMissionTitle
      ? metrics.activeMissionTitle.toUpperCase()
      : metrics.lifecycleState === "FAILED"
        ? "MISSION FAILED"
        : metrics.lifecycleState === "COMPLETED"
          ? "MISSION COMPLETE"
          : "COASTAL FREE ROAM";
    if (titleText !== this._lastTitle) {
      this._lastTitle = titleText;
      this._titleEl.textContent = titleText;
    }

    const creditsText = `CR ${metrics.credits}`;
    if (creditsText !== this._lastCredits) {
      this._lastCredits = creditsText;
      this._creditsEl.textContent = creditsText;
    }

    if (metrics.objectiveInstruction !== this._lastObj) {
      this._lastObj = metrics.objectiveInstruction;
      this._objEl.textContent = metrics.objectiveInstruction;
    }

    const distSuffix =
      metrics.activeMissionId && metrics.objectiveDistanceMeters > 0.5
        ? ` • ${Math.round(metrics.objectiveDistanceMeters)} m`
        : "";
    const progText = `${metrics.objectiveProgressLabel}${distSuffix}`;
    if (progText !== this._lastProg) {
      this._lastProg = progText;
      this._progressEl.textContent = progText;
    }

    if (metrics.remainingSeconds !== null && (metrics.timerActive || metrics.lifecycleState === "ACTIVE")) {
      const secs = Math.max(0, Math.ceil(metrics.remainingSeconds));
      const mm = Math.floor(secs / 60);
      const ss = secs % 60;
      const tStr = `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
      if (tStr !== this._lastTimer) {
        this._lastTimer = tStr;
        this._timerEl.textContent = tStr;
      }
      this._timerEl.style.display = "inline-block";
      this._timerEl.classList.toggle("urgent", secs <= 15);
    } else {
      this._timerEl.style.display = "none";
      this._lastTimer = "";
    }

    const isActive = metrics.lifecycleState === "ACTIVE";
    const canRetry = metrics.lifecycleState === "FAILED" || metrics.lifecycleState === "CANCELLED";
    this._cancelBtn.style.display = isActive ? "inline-block" : "none";
    this._retryBtn.style.display = canRetry || isActive ? "inline-block" : "none";

    const nextBanner = metrics.bannerText ?? "";
    const nextKind = metrics.bannerKind ?? "info";
    if (nextBanner !== this._lastBanner || nextKind !== this._lastBannerKind) {
      this._lastBanner = nextBanner;
      this._lastBannerKind = nextKind;
      if (nextBanner.length === 0) {
        this._bannerEl.style.display = "none";
        this._bannerEl.textContent = "";
      } else {
        this._bannerEl.textContent = nextBanner;
        this._bannerEl.className = `mission-banner mission-banner-${nextKind}`;
        this._bannerEl.style.display = "block";
      }
    }
  }

  public dispose(): void {
    this._panelEl.remove();
    this._bannerEl.remove();
  }
}
