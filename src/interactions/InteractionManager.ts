import { InputState } from "../input/InputTypes";
import { InteractionCandidate } from "./InteractionTypes";

/**
 * Edge-triggered interaction coordinator for mission contacts, package pickups,
 * delivery zones, and modal dialogue confirmation.
 * Guarantees held-key presses never trigger multiple consecutive objectives or missions.
 */
export class InteractionManager {
  private _wasInteractPressed = false;
  private _pendingInteract = false;
  private _activeCandidate: InteractionCandidate | null = null;
  private _dialogueOpen = false;

  public get isDialogueOpen(): boolean {
    return this._dialogueOpen;
  }

  public setDialogueOpen(open: boolean): void {
    this._dialogueOpen = open;
    this._pendingInteract = false;
  }

  public get activeCandidate(): InteractionCandidate | null {
    return this._activeCandidate;
  }

  public setActiveCandidate(candidate: InteractionCandidate | null): void {
    this._activeCandidate = candidate;
  }

  public captureFrameInput(input: InputState): void {
    const pressed = input.interact;
    if (pressed && !this._wasInteractPressed && !this._dialogueOpen) {
      this._pendingInteract = true;
    }
    this._wasInteractPressed = pressed;
  }

  public consumePendingInteract(): boolean {
    if (!this._pendingInteract || this._dialogueOpen) {
      return false;
    }
    this._pendingInteract = false;
    return true;
  }

  public reset(): void {
    this._wasInteractPressed = false;
    this._pendingInteract = false;
    this._activeCandidate = null;
    this._dialogueOpen = false;
  }
}
