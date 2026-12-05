import { InputState } from "./InputTypes";
import { KeyboardMouseInput } from "./KeyboardMouseInput";
import { GamepadInput } from "./GamepadInput";
import { TouchInput } from "./TouchInput";
import { ControlMode } from "../gameplay/ControlMode";

/**
 * Unified Input Service aggregating Keyboard/Mouse, Gamepad, and Touch devices.
 * Normalizes on-foot movement vectors while keeping driving throttle and steering independent.
 */
export class InputService {
  private readonly _keyboardMouse: KeyboardMouseInput;
  private readonly _gamepad: GamepadInput;
  private readonly _touch: TouchInput;

  private readonly _state: InputState = {
    moveX: 0,
    moveY: 0,
    lookX: 0,
    lookY: 0,
    sprint: false,
    jump: false,
    interact: false,
    interactVehicle: false,
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
  };

  constructor(canvas: HTMLCanvasElement, appContainer: HTMLElement) {
    this._keyboardMouse = new KeyboardMouseInput(canvas);
    this._gamepad = new GamepadInput();
    this._touch = new TouchInput(appContainer);
  }

  public getState(): Readonly<InputState> {
    return this._state;
  }

  public get keyboardMouse(): KeyboardMouseInput {
    return this._keyboardMouse;
  }

  public get gamepad(): GamepadInput {
    return this._gamepad;
  }

  public get touch(): TouchInput {
    return this._touch;
  }

  public setControlMode(mode: ControlMode): void {
    this._touch.setControlMode(mode);
  }

  public setVehiclePromptVisible(visible: boolean): void {
    this._touch.setVehiclePromptVisible(visible);
  }

  public setMissionPromptVisible(visible: boolean): void {
    this._touch.setMissionPromptVisible(visible);
  }

  public update(deltaTime: number): void {
    this._keyboardMouse.update(deltaTime);
    this._gamepad.update(deltaTime);

    // 1. On-foot movement axes with diagonal normalization (|v| <= 1.0)
    let rawX = this._keyboardMouse.moveX + this._gamepad.moveX + this._touch.moveX;
    let rawY = this._keyboardMouse.moveY + this._gamepad.moveY + this._touch.moveY;

    rawX = Math.max(-1, Math.min(1, rawX));
    rawY = Math.max(-1, Math.min(1, rawY));

    const magnitude = Math.hypot(rawX, rawY);
    if (magnitude > 1.0) {
      rawX /= magnitude;
      rawY /= magnitude;
    }

    this._state.moveX = rawX;
    this._state.moveY = rawY;

    // 2. Look rotation deltas (read touch look before TouchInput.update clears accumulators)
    this._state.lookX = this._keyboardMouse.lookX + this._gamepad.lookX + this._touch.lookX;
    this._state.lookY = this._keyboardMouse.lookY + this._gamepad.lookY + this._touch.lookY;

    // 3. Independent driving axes (never diagonally normalized together)
    this._state.throttle = Math.max(
      0,
      Math.min(1, this._keyboardMouse.throttle + this._gamepad.throttle + this._touch.throttle)
    );
    this._state.brake = Math.max(
      0,
      Math.min(1, this._keyboardMouse.brake + this._gamepad.brake + this._touch.brake)
    );
    this._state.steer = Math.max(
      -1,
      Math.min(1, this._keyboardMouse.steer + this._gamepad.steer + this._touch.steer)
    );

    // 4. Discrete actions
    this._state.sprint =
      this._keyboardMouse.sprint || this._gamepad.sprint || this._touch.sprint;
    this._state.jump = this._keyboardMouse.jump || this._gamepad.jump || this._touch.jump;
    this._state.interact =
      this._keyboardMouse.interact || this._gamepad.interact || this._touch.interact;
    this._state.interactVehicle =
      this._keyboardMouse.interactVehicle ||
      this._gamepad.interactVehicle ||
      this._touch.interactVehicle;
    this._state.handbrake =
      this._keyboardMouse.handbrake || this._gamepad.handbrake || this._touch.handbrake;

    this._touch.update(deltaTime);
  }

  public reset(): void {
    this._keyboardMouse.reset();
    this._gamepad.reset();
    this._touch.reset();
    this._state.moveX = 0;
    this._state.moveY = 0;
    this._state.lookX = 0;
    this._state.lookY = 0;
    this._state.sprint = false;
    this._state.jump = false;
    this._state.interact = false;
    this._state.interactVehicle = false;
    this._state.throttle = 0;
    this._state.brake = 0;
    this._state.steer = 0;
    this._state.handbrake = false;
  }

  public dispose(): void {
    this._keyboardMouse.dispose();
    this._gamepad.dispose();
    this._touch.dispose();
  }
}
