import { CharacterStep } from "../physics/CharacterStep";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import {
  PhysicsCharacterController,
  CharacterSupportedState,
  type CharacterSurfaceInfo,
} from "@babylonjs/core/Physics/v2/characterController";
import { CollisionLayers, PLAYER_MASK } from "../physics/CollisionLayers";

import { InputState } from "../input/InputTypes";
import { PlayerCharacter } from "./PlayerCharacter";
import { PlayerConfig, DEFAULT_PLAYER_CONFIG } from "./PlayerConfig";
import { PlayerMovementState, PlayerRuntimeState } from "./PlayerState";

/**
 * Havok capsule-backed player controller; visual presentation remains decoupled for glTF replacement.
 * Features:
 * - Camera-relative directional movement with diagonal normalization
 * - Smooth acceleration / deceleration
 * - Stepping over 0.18m curbs (up to stepUpHeight: 0.25m)
 * - 30-degree walkable slope support and steep-slope rejection
 * - Horizontal wall collision, corner handling, and wall sliding
 * - Jump, gravity, and out-of-world respawn
 * - Reused application scratch state; native controller allocations are not profiled
 */
export class PlayerController {
  private readonly stepAssist: CharacterStep;
  readonly controller: PhysicsCharacterController;
  private readonly down = new Vector3(0, -1, 0);
  private readonly gravity: Vector3;
  private readonly center = new Vector3();
  private readonly spawn: Vector3;
  private jumpHeld = false;
  private isJumping = false;
  private readonly runtime: PlayerRuntimeState = {
    state: PlayerMovementState.IDLE,
    speed: 0,
    isGrounded: false,
    timeInState: 0,
  };
  private readonly support: CharacterSurfaceInfo = {
    supportedState: CharacterSupportedState.UNSUPPORTED,
    isSurfaceDynamic: false,
    averageSurfaceNormal: new Vector3(0, 1, 0),
    averageSurfaceVelocity: new Vector3(),
    averageAngularSurfaceVelocity: new Vector3(),
  };
  private readonly _character: PlayerCharacter;
  private readonly _config: PlayerConfig;

  private readonly _position: Vector3;
  private readonly _velocity: Vector3 = new Vector3(0, 0, 0);
  private _isGrounded = false;
  private _currentState: PlayerMovementState = PlayerMovementState.IDLE;
  private _timeInState = 0;
  private _landTimer = 0;

  private readonly _scratchTargetVel = new Vector3();

  constructor(
    scene: Scene,
    character: PlayerCharacter,
    spawnPosition: Vector3,
    config: Partial<PlayerConfig> = {}
  ) {
    this.spawn = spawnPosition.clone();
    this._character = character;
    this._config = { ...DEFAULT_PLAYER_CONFIG, ...config };
    this.gravity = new Vector3(0, -this._config.gravity, 0);

    this._position = spawnPosition.clone();
    this._character.rootNode.position.copyFrom(this._position);

    this.center.copyFrom(spawnPosition);
    this.center.y += this._config.characterHeight / 2;
    this.controller = new PhysicsCharacterController(
      this.center,
      {
        capsuleHeight: this._config.characterHeight,
        capsuleRadius: this._config.characterRadius,
      },
      scene
    );
    this.controller.maxSlopeCosine = Math.cos(this._config.maxWalkableSlopeAngle + 0.001);
    this.controller.maxStepHeight = this._config.stepUpHeight;
    this.controller.keepDistance = 0.002;
    this.controller.keepContactTolerance = 0.02;
    this.controller.characterMass = 70;
    this.controller.characterStrength = 500;
    this.controller.shape.filterMembershipMask = CollisionLayers.player;
    this.controller.shape.filterCollideMask = PLAYER_MASK;

    const physicsEngine = scene.getPhysicsEngine();
    if (!physicsEngine) {
      throw new Error("Physics engine must be initialized before creating PlayerController");
    }
    this.stepAssist = new CharacterStep(
      this.controller,
      physicsEngine.getPhysicsPlugin() as HavokPlugin,
      this._config.characterRadius + 0.3
    );
  }

  public get position(): Readonly<Vector3> {
    return this._position;
  }

  public get velocity(): Readonly<Vector3> {
    return this._velocity;
  }

  public get state(): PlayerMovementState {
    return this._currentState;
  }

  public get isGrounded(): boolean {
    return this._isGrounded;
  }

  public get character(): PlayerCharacter {
    return this._character;
  }

  public getRuntimeState(): Readonly<PlayerRuntimeState> {
    this.runtime.state = this._currentState;
    this.runtime.speed = Math.hypot(this._velocity.x, this._velocity.z);
    this.runtime.isGrounded = this._isGrounded;
    this.runtime.timeInState = this._timeInState;
    return this.runtime;
  }

  /**
   * Teleports player directly to coordinate (e.g. for spawn points or out-of-world respawn).
   */
  public setPosition(pos: Vector3): void {
    this.center.copyFrom(pos);
    this.center.y += this._config.characterHeight / 2;
    this.controller.setPosition(this.center);
    this._isGrounded = false;
    this.isJumping = false;
    this._landTimer = 0;
    this._position.copyFrom(pos);
    this._velocity.set(0, 0, 0);
    this.controller.setVelocity(this._velocity);
    this._character.rootNode.position.copyFrom(pos);
  }

  /**
   * Fixed-step locomotion update driven by PhysicsManager.
   */
  public update(deltaTime: number, input: InputState, cameraYaw: number): void {
    const dt = Math.min(deltaTime, 0.1);
    this._timeInState += dt;

    // 1. Camera-relative desired movement vector
    const camSin = Math.sin(cameraYaw);
    const camCos = Math.cos(cameraYaw);

    let desiredDirX = camCos * input.moveX + camSin * input.moveY;
    let desiredDirZ = -camSin * input.moveX + camCos * input.moveY;

    const inputMag = Math.hypot(desiredDirX, desiredDirZ);
    if (inputMag > 1.0) {
      desiredDirX /= inputMag;
      desiredDirZ /= inputMag;
    }

    // 2. Target horizontal speed
    let targetSpeed = 0;
    if (inputMag > 0.05) {
      if (input.sprint) {
        targetSpeed = this._config.sprintSpeed;
      } else if (inputMag > 0.6) {
        targetSpeed = this._config.runSpeed;
      } else {
        targetSpeed = this._config.walkSpeed;
      }
    }

    this._scratchTargetVel.set(desiredDirX * targetSpeed, 0, desiredDirZ * targetSpeed);

    // 3. Smooth horizontal acceleration / deceleration
    const accelRate = targetSpeed > 0 ? this._config.acceleration : this._config.deceleration;
    const maxSpeedDelta = accelRate * dt;

    const diffX = this._scratchTargetVel.x - this._velocity.x;
    const diffZ = this._scratchTargetVel.z - this._velocity.z;
    const diffLen = Math.hypot(diffX, diffZ);

    if (diffLen > 0.001) {
      const step = Math.min(diffLen, maxSpeedDelta);
      this._velocity.x += (diffX / diffLen) * step;
      this._velocity.z += (diffZ / diffLen) * step;
    } else {
      this._velocity.x = this._scratchTargetVel.x;
      this._velocity.z = this._scratchTargetVel.z;
    }

    // 4. Ground support query and jump/gravity handling
    const wasGrounded = this._isGrounded;
    this.controller.checkSupportToRef(dt, this.down, this.support);

    if (this.isJumping && this.controller.getVelocity().y <= 0.1) {
      this.isJumping = false;
    }

    this._isGrounded =
      this.support.supportedState === CharacterSupportedState.SUPPORTED && !this.isJumping;

    const jumpPressed = input.jump && !this.jumpHeld;
    this.jumpHeld = input.jump;

    if (jumpPressed && this._isGrounded) {
      this._velocity.y = this._config.jumpVelocity;
      this._isGrounded = false;
      this.isJumping = true;
    } else if (this._isGrounded) {
      // Tangential velocity follows walkable slopes; small downward bias preserves contact.
      const n = this.support.averageSurfaceNormal;
      this._velocity.y =
        n.y > 0.5 ? -(n.x * this._velocity.x + n.z * this._velocity.z) / n.y - 0.1 : -0.1;
    } else {
      this._velocity.y = Math.max(-22, this._velocity.y - this._config.gravity * dt);
    }

    // 5. Integrate Havok capsule controller and step-assist over low curbs
    this.controller.setVelocity(this._velocity);
    this.controller.integrate(dt, this.support, this.gravity);

    const desiredHorizSq = this._velocity.x * this._velocity.x + this._velocity.z * this._velocity.z;
    if (this._isGrounded && desiredHorizSq > 0.01) {
      const nativeVel = this.controller.getVelocity();
      const progress = nativeVel.x * this._velocity.x + nativeVel.z * this._velocity.z;
      if (progress < desiredHorizSq * 0.65) {
        this.stepAssist.tryLift(this._velocity.x, this._velocity.z, this._config.stepUpHeight);
      }
    }

    this._velocity.y = this.controller.getVelocity().y;
    this._position.copyFrom(this.controller.getPosition());
    this._position.y -= this._config.characterHeight / 2;

    if (!wasGrounded && this._isGrounded) {
      this._landTimer = 0.12;
      this.transitionToState(PlayerMovementState.LAND);
    }

    // Out-of-world safety respawn (never masks normal ground failures above Y = -20)
    if (this._position.y < -20) {
      this.setPosition(this.spawn);
    }

    // 6. Sync visual root transform
    this._character.rootNode.position.copyFrom(this._position);

    // 7. Rotate visual mesh toward movement heading
    const horizontalSpeed = Math.hypot(this._velocity.x, this._velocity.z);
    if (horizontalSpeed > 0.15) {
      const targetAngle = Math.atan2(this._velocity.x, this._velocity.z);
      const currentAngle = this._character.visualNode.rotation.y;

      let angleDiff = targetAngle - currentAngle;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

      const maxTurn = this._config.turnSpeed * dt;
      const turnStep = Math.max(-maxTurn, Math.min(maxTurn, angleDiff));
      this._character.visualNode.rotation.y = currentAngle + turnStep;
    }

    // 8. State machine & procedural animation
    this.updateStateMachine(dt, horizontalSpeed);
    this._character.updateAnimation(this._currentState, horizontalSpeed, dt);
  }

  private updateStateMachine(dt: number, speed: number): void {
    if (this._landTimer > 0) {
      this._landTimer -= dt;
      if (this._landTimer <= 0 && this._isGrounded) {
        this.transitionToState(speed > 0.1 ? PlayerMovementState.WALK : PlayerMovementState.IDLE);
      }
      return;
    }

    if (!this._isGrounded) {
      if (this._velocity.y > 0.5) {
        this.transitionToState(PlayerMovementState.JUMP);
      } else {
        this.transitionToState(PlayerMovementState.FALL);
      }
      return;
    }

    if (speed < 0.15) {
      this.transitionToState(PlayerMovementState.IDLE);
    } else if (speed > this._config.runSpeed + 0.5) {
      this.transitionToState(PlayerMovementState.SPRINT);
    } else if (speed > this._config.walkSpeed + 0.4) {
      this.transitionToState(PlayerMovementState.RUN);
    } else {
      this.transitionToState(PlayerMovementState.WALK);
    }
  }

  private transitionToState(newState: PlayerMovementState): void {
    if (this._currentState !== newState) {
      this._currentState = newState;
      this._timeInState = 0;
    }
  }

  public dispose(): void {
    this.controller.dispose();
    this._character.dispose();
  }
}
