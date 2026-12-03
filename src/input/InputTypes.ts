export interface InputState {
  /** Lateral movement axis on foot [-1.0 (left) to +1.0 (right)] */
  moveX: number;
  /** Longitudinal movement axis on foot [-1.0 (backward) to +1.0 (forward)] */
  moveY: number;
  /** Horizontal camera look delta for this frame (radians) */
  lookX: number;
  /** Vertical camera look delta for this frame (radians) */
  lookY: number;
  /** Sprint modifier active (on foot) */
  sprint: boolean;
  /** Jump trigger active (on foot) */
  jump: boolean;
  /** General interact trigger active (E key) */
  interact: boolean;
  /** Vehicle enter/exit trigger active (F key / Gamepad Y / Touch Drive/Exit) */
  interactVehicle: boolean;
  /** Independent vehicle throttle axis [0.0 to 1.0] */
  throttle: number;
  /** Independent vehicle brake/reverse axis [0.0 to 1.0] */
  brake: number;
  /** Independent vehicle steering axis [-1.0 (left) to +1.0 (right)] */
  steer: number;
  /** Vehicle handbrake active (Space / Gamepad A/B / Touch HBK) */
  handbrake: boolean;
}

export interface IInputDevice {
  readonly moveX: number;
  readonly moveY: number;
  readonly lookX: number;
  readonly lookY: number;
  readonly sprint: boolean;
  readonly jump: boolean;
  readonly interact: boolean;
  readonly interactVehicle: boolean;
  readonly throttle: number;
  readonly brake: number;
  readonly steer: number;
  readonly handbrake: boolean;
  update(deltaTime: number): void;
  reset(): void;
  dispose(): void;
}
