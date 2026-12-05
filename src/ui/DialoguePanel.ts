import { MissionDefinition } from "../missions/MissionTypes";

export interface DialogueDecisionCallbacks {
  onOpen(): void;
  onAccept(missionId: string): void;
  onDecline(missionId: string): void;
}

/**
 * Lightweight static mission acceptance dialogue overlay.
 * Supports desktop keyboard (Enter/E accept, Esc/X decline), controller, and touch taps,
 * calling onOpen() to reset motion/throttle inputs so nothing sticks during dialogue.
 */
export class DialoguePanel {
  private readonly _overlayEl: HTMLElement;
  private readonly _contactEl: HTMLElement;
  private readonly _titleEl: HTMLElement;
  private readonly _dialogueEl: HTMLElement;
  private readonly _descEl: HTMLElement;
  private readonly _rewardEl: HTMLElement;
  private readonly _acceptBtn: HTMLButtonElement;
  private readonly _declineBtn: HTMLButtonElement;

  private _isOpen = false;
  private _currentMission: MissionDefinition | null = null;
  private readonly _onKeyDown: (e: KeyboardEvent) => void;

  constructor(
    parentContainer: HTMLElement,
    private readonly callbacks: DialogueDecisionCallbacks
  ) {
    this._overlayEl = document.createElement("div");
    this._overlayEl.className = "mission-dialogue-overlay";
    this._overlayEl.id = "dialoguePanel";
    this._overlayEl.style.display = "none";

    const card = document.createElement("div");
    card.className = "mission-dialogue-card";

    this._contactEl = document.createElement("div");
    this._contactEl.className = "mission-dialogue-contact";

    this._titleEl = document.createElement("div");
    this._titleEl.className = "mission-dialogue-title";

    this._dialogueEl = document.createElement("p");
    this._dialogueEl.className = "mission-dialogue-body";

    this._descEl = document.createElement("p");
    this._descEl.className = "mission-dialogue-desc";

    this._rewardEl = document.createElement("div");
    this._rewardEl.className = "mission-dialogue-reward";

    const btns = document.createElement("div");
    btns.className = "mission-dialogue-actions";

    this._acceptBtn = document.createElement("button");
    this._acceptBtn.type = "button";
    this._acceptBtn.id = "dialogueAcceptBtn";
    this._acceptBtn.className = "mission-btn-accept";
    this._acceptBtn.textContent = "Accept Mission [Enter / E]";
    this._acceptBtn.onclick = () => this.accept();

    this._declineBtn = document.createElement("button");
    this._declineBtn.type = "button";
    this._declineBtn.id = "dialogueDeclineBtn";
    this._declineBtn.className = "mission-btn-decline";
    this._declineBtn.textContent = "Decline [Esc / X]";
    this._declineBtn.onclick = () => this.decline();

    btns.append(this._acceptBtn, this._declineBtn);
    card.append(this._contactEl, this._titleEl, this._dialogueEl, this._descEl, this._rewardEl, btns);
    this._overlayEl.appendChild(card);
    parentContainer.appendChild(this._overlayEl);

    this._onKeyDown = (e: KeyboardEvent): void => {
      if (!this._isOpen) return;
      if (e.code === "Enter" || e.code === "KeyE") {
        e.preventDefault();
        this.accept();
      } else if (e.code === "Escape" || e.code === "KeyX" || e.code === "Backspace") {
        e.preventDefault();
        this.decline();
      }
    };
    window.addEventListener("keydown", this._onKeyDown);
  }

  public get isOpen(): boolean {
    return this._isOpen;
  }

  public open(mission: MissionDefinition, contactName: string): void {
    if (this._isOpen && this._currentMission?.id === mission.id) return;
    this._currentMission = mission;
    this._isOpen = true;
    this._contactEl.textContent = contactName;
    this._titleEl.textContent = mission.title;
    this._dialogueEl.textContent = `"${mission.introDialogue}"`;
    this._descEl.textContent = `${mission.districtLabel} — ${mission.description}`;
    const timerNote = mission.timeLimitSeconds !== null ? ` • Time Limit: ${mission.timeLimitSeconds}s` : "";
    this._rewardEl.textContent = `Reward: +${mission.rewardCredits} CR${timerNote}`;
    this._overlayEl.style.display = "flex";
    this.callbacks.onOpen();
  }

  public accept(): void {
    if (!this._isOpen || !this._currentMission) return;
    const id = this._currentMission.id;
    this.close();
    this.callbacks.onAccept(id);
  }

  public decline(): void {
    if (!this._isOpen || !this._currentMission) return;
    const id = this._currentMission.id;
    this.close();
    this.callbacks.onDecline(id);
  }

  public close(): void {
    this._isOpen = false;
    this._currentMission = null;
    this._overlayEl.style.display = "none";
  }

  public dispose(): void {
    window.removeEventListener("keydown", this._onKeyDown);
    this.close();
    this._overlayEl.remove();
  }
}
