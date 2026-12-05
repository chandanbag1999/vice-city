import { ControlMode } from "../gameplay/ControlMode";

export interface VirtualJoystickConfig {
  maxRadius: number;
  lookSensitivity: number;
  autoDetectTouch: boolean;
}

export const DEFAULT_JOYSTICK_CONFIG: VirtualJoystickConfig = {
  maxRadius: 48,
  lookSensitivity: 0.004,
  autoDetectTouch: true,
};

/**
 * Responsive multi-touch HUD featuring:
 * - On-foot mode: Left floating thumbstick, right camera swipe region, Sprint/Jump/Drive buttons
 * - Driving mode: Left/Right steer buttons, Gas/Brake/Handbrake/Exit buttons, right camera swipe region
 *
 * Uses Pointer Events with independent pointerId tracking, pointer capture where supported,
 * and window blur/visibilitychange resets to prevent stuck throttle or steering.
 */
export class VirtualJoystick {
  private readonly _container: HTMLElement;
  private readonly _config: VirtualJoystickConfig;

  private _overlayEl: HTMLElement | null = null;
  private _joystickBaseEl: HTMLElement | null = null;
  private _joystickKnobEl: HTMLElement | null = null;
  private _onFootLeftEl: HTMLElement | null = null;
  private _onFootButtonsEl: HTMLElement | null = null;
  private _driveEnterBtnEl: HTMLButtonElement | null = null;
  private _actFootBtnEl: HTMLButtonElement | null = null;
  private _actDriveBtnEl: HTMLButtonElement | null = null;
  private _drivingLeftEl: HTMLElement | null = null;
  private _drivingButtonsEl: HTMLElement | null = null;

  private _movePointerId: number | null = null;
  private _lookPointerId: number | null = null;
  private _controlMode: ControlMode = "ON_FOOT";

  private _joystickStartX = 0;
  private _joystickStartY = 0;
  private _lookLastX = 0;
  private _lookLastY = 0;

  private _moveX = 0;
  private _moveY = 0;
  private _lookDeltaX = 0;
  private _lookDeltaY = 0;
  private _sprint = false;
  private _jump = false;
  private _interact = false;
  private _interactVehicle = false;
  private _steerLeft = false;
  private _steerRight = false;
  private _throttle = 0;
  private _brake = 0;
  private _handbrake = false;
  private _isVisible = false;

  private readonly _buttonPointers = new Map<HTMLElement, Set<number>>();
  private readonly _buttonCleanup: (() => void)[] = [];

  private readonly _onLeftPointerDown: (e: PointerEvent) => void;
  private readonly _onRightPointerDown: (e: PointerEvent) => void;
  private readonly _onWindowPointerMove: (e: PointerEvent) => void;
  private readonly _onWindowPointerUp: (e: PointerEvent) => void;
  private readonly _onWindowPointerCancel: (e: PointerEvent) => void;
  private readonly _onWindowBlur: () => void;
  private readonly _onVisibilityChange: () => void;

  constructor(parentContainer: HTMLElement, config: Partial<VirtualJoystickConfig> = {}) {
    this._container = parentContainer;
    this._config = { ...DEFAULT_JOYSTICK_CONFIG, ...config };

    this._onLeftPointerDown = this.handleLeftPointerDown.bind(this);
    this._onRightPointerDown = this.handleRightPointerDown.bind(this);
    this._onWindowPointerMove = this.handlePointerMove.bind(this);
    this._onWindowPointerUp = this.handlePointerUp.bind(this);
    this._onWindowPointerCancel = this.handlePointerCancel.bind(this);
    this._onWindowBlur = (): void => this.reset();
    this._onVisibilityChange = (): void => {
      if (document.hidden) this.reset();
    };

    this.createUI();
  }

  private isTouchDevice(): boolean {
    if (typeof window === "undefined") return false;
    return "ontouchstart" in window || (typeof navigator !== "undefined" && navigator.maxTouchPoints > 0);
  }

  private bindHoldButton(btn: HTMLButtonElement, onChange: (active: boolean) => void): void {
    const pointers = new Set<number>();
    this._buttonPointers.set(btn, pointers);

    const release = (pointerId: number): void => {
      if (!pointers.delete(pointerId)) return;
      const active = pointers.size > 0;
      btn.classList.toggle("active", active);
      onChange(active);
    };

    const onDown = (e: PointerEvent): void => {
      e.stopPropagation();
      pointers.add(e.pointerId);
      btn.classList.add("active");
      onChange(true);
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // Optional in synthetic tests
      }
    };
    const onUp = (e: PointerEvent): void => {
      e.stopPropagation();
      release(e.pointerId);
    };

    btn.addEventListener("pointerdown", onDown);
    btn.addEventListener("pointerup", onUp);
    btn.addEventListener("pointercancel", onUp);
    btn.addEventListener("lostpointercapture", onUp);

    this._buttonCleanup.push(() => {
      btn.removeEventListener("pointerdown", onDown);
      btn.removeEventListener("pointerup", onUp);
      btn.removeEventListener("pointercancel", onUp);
      btn.removeEventListener("lostpointercapture", onUp);
    });
  }

  private createUI(): void {
    const isTouch = this.isTouchDevice();
    this._isVisible = !this._config.autoDetectTouch || isTouch;

    const overlay = document.createElement("div");
    overlay.className = "touch-controls-overlay";
    overlay.style.display = this._isVisible ? "block" : "none";

    // 1. On-Foot Left Zone: Locomotion Joystick
    const leftZone = document.createElement("div");
    leftZone.className = "touch-zone-left";

    const joyBase = document.createElement("div");
    joyBase.className = "touch-joystick-base";

    const joyKnob = document.createElement("div");
    joyKnob.className = "touch-joystick-knob";

    joyBase.appendChild(joyKnob);
    leftZone.appendChild(joyBase);
    overlay.appendChild(leftZone);

    this._onFootLeftEl = leftZone;
    this._joystickBaseEl = joyBase;
    this._joystickKnobEl = joyKnob;

    // 2. Driving Left Zone: Steering Buttons
    const driveLeftZone = document.createElement("div");
    driveLeftZone.className = "touch-driving-left";
    driveLeftZone.style.display = "none";

    const leftSteerBtn = document.createElement("button");
    leftSteerBtn.className = "touch-btn touch-btn-steer-left";
    leftSteerBtn.textContent = "LEFT";
    leftSteerBtn.type = "button";
    this.bindHoldButton(leftSteerBtn, (active) => {
      this._steerLeft = active;
    });

    const rightSteerBtn = document.createElement("button");
    rightSteerBtn.className = "touch-btn touch-btn-steer-right";
    rightSteerBtn.textContent = "RIGHT";
    rightSteerBtn.type = "button";
    this.bindHoldButton(rightSteerBtn, (active) => {
      this._steerRight = active;
    });

    driveLeftZone.append(leftSteerBtn, rightSteerBtn);
    overlay.appendChild(driveLeftZone);
    this._drivingLeftEl = driveLeftZone;

    // 3. Right Zone: Camera Look & Mode-Aware Action Buttons
    const rightZone = document.createElement("div");
    rightZone.className = "touch-zone-right";

    // On-Foot Buttons
    const onFootBtnContainer = document.createElement("div");
    onFootBtnContainer.className = "touch-buttons-container";

    const driveEnterBtn = document.createElement("button");
    driveEnterBtn.className = "touch-btn touch-btn-drive";
    driveEnterBtn.textContent = "DRIVE";
    driveEnterBtn.type = "button";
    driveEnterBtn.style.display = "none";
    this.bindHoldButton(driveEnterBtn, (active) => {
      this._interactVehicle = active;
    });

    const sprintBtn = document.createElement("button");
    sprintBtn.className = "touch-btn touch-btn-sprint";
    sprintBtn.textContent = "RUN";
    sprintBtn.type = "button";
    const onSprintDown = (e: PointerEvent): void => {
      e.stopPropagation();
      this._sprint = !this._sprint;
      sprintBtn.classList.toggle("active", this._sprint);
    };
    sprintBtn.addEventListener("pointerdown", onSprintDown);
    this._buttonCleanup.push(() => sprintBtn.removeEventListener("pointerdown", onSprintDown));

    const jumpBtn = document.createElement("button");
    jumpBtn.className = "touch-btn touch-btn-jump";
    jumpBtn.textContent = "JUMP";
    jumpBtn.type = "button";
    this.bindHoldButton(jumpBtn, (active) => {
      this._jump = active;
    });

    const actFootBtn = document.createElement("button");
    actFootBtn.className = "touch-btn touch-btn-interact";
    actFootBtn.textContent = "ACT";
    actFootBtn.type = "button";
    actFootBtn.style.display = "none";
    this.bindHoldButton(actFootBtn, (active) => {
      this._interact = active;
    });

    onFootBtnContainer.append(actFootBtn, driveEnterBtn, sprintBtn, jumpBtn);
    rightZone.appendChild(onFootBtnContainer);
    this._onFootButtonsEl = onFootBtnContainer;
    this._driveEnterBtnEl = driveEnterBtn;
    this._actFootBtnEl = actFootBtn;

    // Driving Buttons
    const drivingBtnContainer = document.createElement("div");
    drivingBtnContainer.className = "touch-buttons-container touch-driving-buttons";
    drivingBtnContainer.style.display = "none";

    const exitBtn = document.createElement("button");
    exitBtn.className = "touch-btn touch-btn-exit";
    exitBtn.textContent = "EXIT";
    exitBtn.type = "button";
    this.bindHoldButton(exitBtn, (active) => {
      this._interactVehicle = active;
    });

    const hbkBtn = document.createElement("button");
    hbkBtn.className = "touch-btn touch-btn-handbrake";
    hbkBtn.textContent = "HBK";
    hbkBtn.type = "button";
    this.bindHoldButton(hbkBtn, (active) => {
      this._handbrake = active;
    });

    const brakeBtn = document.createElement("button");
    brakeBtn.className = "touch-btn touch-btn-brake";
    brakeBtn.textContent = "BRAKE";
    brakeBtn.type = "button";
    this.bindHoldButton(brakeBtn, (active) => {
      this._brake = active ? 1 : 0;
    });

    const gasBtn = document.createElement("button");
    gasBtn.className = "touch-btn touch-btn-gas";
    gasBtn.textContent = "GAS";
    gasBtn.type = "button";
    this.bindHoldButton(gasBtn, (active) => {
      this._throttle = active ? 1 : 0;
    });

    const actDriveBtn = document.createElement("button");
    actDriveBtn.className = "touch-btn touch-btn-interact";
    actDriveBtn.textContent = "ACT";
    actDriveBtn.type = "button";
    actDriveBtn.style.display = "none";
    this.bindHoldButton(actDriveBtn, (active) => {
      this._interact = active;
    });

    drivingBtnContainer.append(actDriveBtn, exitBtn, hbkBtn, brakeBtn, gasBtn);
    rightZone.appendChild(drivingBtnContainer);
    this._drivingButtonsEl = drivingBtnContainer;
    this._actDriveBtnEl = actDriveBtn;

    overlay.appendChild(rightZone);
    this._container.appendChild(overlay);
    this._overlayEl = overlay;

    leftZone.addEventListener("pointerdown", this._onLeftPointerDown);
    rightZone.addEventListener("pointerdown", this._onRightPointerDown);
    window.addEventListener("pointermove", this._onWindowPointerMove);
    window.addEventListener("pointerup", this._onWindowPointerUp);
    window.addEventListener("pointercancel", this._onWindowPointerCancel);
    window.addEventListener("blur", this._onWindowBlur);
    document.addEventListener("visibilitychange", this._onVisibilityChange);
  }

  public setControlMode(mode: ControlMode): void {
    if (this._controlMode === mode) return;
    this._controlMode = mode;
    this.resetMotionInputs();

    const driving = mode === "DRIVING" || mode === "ENTERING_VEHICLE";
    if (this._onFootLeftEl) this._onFootLeftEl.style.display = driving ? "none" : "block";
    if (this._onFootButtonsEl) this._onFootButtonsEl.style.display = driving ? "none" : "flex";
    if (this._drivingLeftEl) this._drivingLeftEl.style.display = driving ? "flex" : "none";
    if (this._drivingButtonsEl) this._drivingButtonsEl.style.display = driving ? "flex" : "none";
  }

  public setVehiclePromptVisible(visible: boolean): void {
    if (this._driveEnterBtnEl) {
      this._driveEnterBtnEl.style.display = visible ? "flex" : "none";
    }
  }

  public setMissionPromptVisible(visible: boolean): void {
    const disp = visible ? "flex" : "none";
    if (this._actFootBtnEl) this._actFootBtnEl.style.display = disp;
    if (this._actDriveBtnEl) this._actDriveBtnEl.style.display = disp;
  }

  private handleLeftPointerDown(e: PointerEvent): void {
    if (this._movePointerId !== null) return;
    this._movePointerId = e.pointerId;

    const rect = this._container.getBoundingClientRect();
    this._joystickStartX = e.clientX - rect.left;
    this._joystickStartY = e.clientY - rect.top;

    if (this._joystickBaseEl) {
      this._joystickBaseEl.style.display = "block";
      this._joystickBaseEl.style.left = `${this._joystickStartX}px`;
      this._joystickBaseEl.style.top = `${this._joystickStartY}px`;
    }
    if (this._joystickKnobEl) {
      this._joystickKnobEl.style.transform = `translate(0px, 0px)`;
    }

    this._moveX = 0;
    this._moveY = 0;
  }

  private handleRightPointerDown(e: PointerEvent): void {
    if (this._lookPointerId !== null) return;
    this._lookPointerId = e.pointerId;
    this._lookLastX = e.clientX;
    this._lookLastY = e.clientY;
  }

  private handlePointerMove(e: PointerEvent): void {
    if (e.pointerId === this._movePointerId) {
      const rect = this._container.getBoundingClientRect();
      const currentX = e.clientX - rect.left;
      const currentY = e.clientY - rect.top;

      let dx = currentX - this._joystickStartX;
      let dy = currentY - this._joystickStartY;
      const dist = Math.hypot(dx, dy);

      if (dist > this._config.maxRadius) {
        dx = (dx / dist) * this._config.maxRadius;
        dy = (dy / dist) * this._config.maxRadius;
      }

      if (this._joystickKnobEl) {
        this._joystickKnobEl.style.transform = `translate(${dx}px, ${dy}px)`;
      }

      this._moveX = dx / this._config.maxRadius;
      this._moveY = -dy / this._config.maxRadius;
    } else if (e.pointerId === this._lookPointerId) {
      const dx = e.clientX - this._lookLastX;
      const dy = e.clientY - this._lookLastY;
      this._lookLastX = e.clientX;
      this._lookLastY = e.clientY;

      this._lookDeltaX += dx * this._config.lookSensitivity;
      this._lookDeltaY += dy * this._config.lookSensitivity;
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (e.pointerId === this._movePointerId) {
      this._movePointerId = null;
      this._moveX = 0;
      this._moveY = 0;
      if (this._joystickBaseEl) {
        this._joystickBaseEl.style.display = "none";
      }
      if (this._joystickKnobEl) {
        this._joystickKnobEl.style.transform = `translate(0px, 0px)`;
      }
    } else if (e.pointerId === this._lookPointerId) {
      this._lookPointerId = null;
    }
  }

  private handlePointerCancel(e: PointerEvent): void {
    this.handlePointerUp(e);
  }

  public get moveX(): number {
    return this._moveX;
  }

  public get moveY(): number {
    return this._moveY;
  }

  public get lookX(): number {
    return this._lookDeltaX;
  }

  public get lookY(): number {
    return this._lookDeltaY;
  }

  public get sprint(): boolean {
    return this._sprint;
  }

  public get jump(): boolean {
    return this._jump;
  }

  public get interact(): boolean {
    return this._interact;
  }

  public get interactVehicle(): boolean {
    return this._interactVehicle;
  }

  public get throttle(): number {
    return this._throttle;
  }

  public get brake(): number {
    return this._brake;
  }

  public get steer(): number {
    return (this._steerRight ? 1 : 0) - (this._steerLeft ? 1 : 0);
  }

  public get handbrake(): boolean {
    return this._handbrake;
  }

  public update(): void {
    this._lookDeltaX = 0;
    this._lookDeltaY = 0;
  }

  private resetMotionInputs(): void {
    this._movePointerId = null;
    this._moveX = 0;
    this._moveY = 0;
    this._jump = false;
    this._interact = false;
    this._interactVehicle = false;
    this._steerLeft = false;
    this._steerRight = false;
    this._throttle = 0;
    this._brake = 0;
    this._handbrake = false;

    for (const [el, ptrs] of this._buttonPointers) {
      ptrs.clear();
      el.classList.remove("active");
    }
    if (this._joystickBaseEl) {
      this._joystickBaseEl.style.display = "none";
    }
    if (this._joystickKnobEl) {
      this._joystickKnobEl.style.transform = `translate(0px, 0px)`;
    }
  }

  public reset(): void {
    this._lookPointerId = null;
    this._lookDeltaX = 0;
    this._lookDeltaY = 0;
    this.resetMotionInputs();
  }

  public setVisible(visible: boolean): void {
    this._isVisible = visible;
    if (this._overlayEl) {
      this._overlayEl.style.display = visible ? "block" : "none";
    }
  }

  public dispose(): void {
    window.removeEventListener("pointermove", this._onWindowPointerMove);
    window.removeEventListener("pointerup", this._onWindowPointerUp);
    window.removeEventListener("pointercancel", this._onWindowPointerCancel);
    window.removeEventListener("blur", this._onWindowBlur);
    document.removeEventListener("visibilitychange", this._onVisibilityChange);
    for (const cleanup of this._buttonCleanup) cleanup();
    this._buttonCleanup.length = 0;
    this._buttonPointers.clear();
    if (this._overlayEl) {
      this._overlayEl.remove();
      this._overlayEl = null;
    }
    this.reset();
  }
}
