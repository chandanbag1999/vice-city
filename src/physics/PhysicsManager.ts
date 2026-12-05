import HavokPhysics from "@babylonjs/havok";
import wasmUrl from "@babylonjs/havok/lib/esm/HavokPhysics.wasm?url";
import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { PhysicsEngine } from "@babylonjs/core/Physics/v2/physicsEngine";
import { PhysicsMotionType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import "@babylonjs/core/Physics/physicsEngineComponent";
import { DEFAULT_PHYSICS_CONFIG } from "./PhysicsConfig";

let runtimePromise: ReturnType<typeof HavokPhysics> | undefined;

export const PHYSICS_STEP = DEFAULT_PHYSICS_CONFIG.fixedTimeStep;

export interface PhysicsBodyCounts {
  total: number;
  staticCount: number;
  dynamicCount: number;
  animatedCount: number;
}

/**
 * Owns Havok WASM initialization, fixed 60 Hz simulation stepping, and lifecycle disposal.
 * Babylon's automatic per-render-frame physics stepping is disabled (`scene.physicsEnabled = false`)
 * so `advance()` is the single deterministic step owner without double-stepping.
 */
export class PhysicsManager {
  readonly gravity = new Vector3(0, DEFAULT_PHYSICS_CONFIG.gravityY, 0);
  private accumulator = 0;
  steps = 0;
  stepMilliseconds = 0;
  totalSubstepMilliseconds = 0;
  droppedSeconds = 0;
  private disposed = false;

  private readonly _bodyCounts: PhysicsBodyCounts = {
    total: 0,
    staticCount: 0,
    dynamicCount: 0,
    animatedCount: 0,
  };

  private constructor(
    readonly scene: Scene,
    readonly plugin: HavokPlugin,
    readonly engine: PhysicsEngine,
    private readonly _havokInstance: unknown
  ) {}

  static async create(scene: Scene): Promise<PhysicsManager> {
    if (scene.getPhysicsEngine()) {
      throw new Error("Scene physics already initialized");
    }

    runtimePromise ??= HavokPhysics({ locateFile: () => wasmUrl }).catch((error: unknown) => {
      runtimePromise = undefined;
      throw error;
    });

    const havokInstance = await runtimePromise;
    const plugin = new HavokPlugin(true, havokInstance);

    try {
      const gravity = new Vector3(0, DEFAULT_PHYSICS_CONFIG.gravityY, 0);
      if (!scene.enablePhysics(gravity, plugin)) {
        throw new Error("Havok physics engine failed to attach to scene");
      }

      const engine = scene.getPhysicsEngine();
      if (!(engine instanceof PhysicsEngine)) {
        throw new Error("Babylon Physics V2 engine is required");
      }

      engine.setTimeStep(PHYSICS_STEP);
      // Disable automatic scene stepping inside scene.render() to avoid double-stepping.
      scene.physicsEnabled = false;

      return new PhysicsManager(scene, plugin, engine, havokInstance);
    } catch (error) {
      if (scene.getPhysicsEngine()) {
        scene.disablePhysicsEngine();
      } else {
        plugin.dispose();
      }
      throw error;
    }
  }

  /**
   * Advances the fixed-timestep accumulator with bounded catch-up substeps.
   * Update order per fixed substep: `beforeStep(dt)` (player controller) -> `plugin.executeStep(dt)`.
   */
  advance(dt: number, beforeStep: (dt: number) => void): void {
    if (this.disposed) return;

    const maxFrameTime = PHYSICS_STEP * DEFAULT_PHYSICS_CONFIG.maxSubStepsPerFrame;
    const rawDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const bounded = Math.min(rawDt, maxFrameTime);
    this.droppedSeconds += Math.max(0, rawDt - bounded);
    this.accumulator += bounded;

    let count = 0;
    while (
      this.accumulator + 1e-9 >= PHYSICS_STEP &&
      count < DEFAULT_PHYSICS_CONFIG.maxSubStepsPerFrame
    ) {
      const substepStart = performance.now();
      beforeStep(PHYSICS_STEP);
      const havokStart = performance.now();
      this.plugin.executeStep(PHYSICS_STEP, this.engine.getBodies());
      const now = performance.now();
      this.stepMilliseconds = now - havokStart;
      this.totalSubstepMilliseconds = now - substepStart;
      this.accumulator -= PHYSICS_STEP;
      this.steps++;
      count++;
    }
  }

  /**
   * Clears pending accumulated time on tab suspension or GPU context loss to prevent catch-up bursts.
   */
  suspend(): void {
    this.accumulator = 0;
  }

  /**
   * Counts physics bodies by motion type without heap allocations.
   */
  getBodyCounts(): Readonly<PhysicsBodyCounts> {
    const bodies = this.engine.getBodies();
    let staticCount = 0;
    let dynamicCount = 0;
    let animatedCount = 0;

    for (let i = 0; i < bodies.length; i++) {
      const motionType = bodies[i]!.motionType;
      if (motionType === PhysicsMotionType.STATIC) {
        staticCount++;
      } else if (motionType === PhysicsMotionType.DYNAMIC) {
        dynamicCount++;
      } else if (motionType === PhysicsMotionType.ANIMATED) {
        animatedCount++;
      }
    }

    this._bodyCounts.total = bodies.length;
    this._bodyCounts.staticCount = staticCount;
    this._bodyCounts.dynamicCount = dynamicCount;
    this._bodyCounts.animatedCount = animatedCount;
    return this._bodyCounts;
  }

  /**
   * Returns current Havok Emscripten WASM linear memory size in bytes when exposed, or null.
   */
  getWasmHeapBytes(): number | null {
    const inst = this._havokInstance as { HEAPU8?: Uint8Array } | null | undefined;
    return inst?.HEAPU8 ? inst.HEAPU8.byteLength : null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.accumulator = 0;
    this.scene.disablePhysicsEngine();
  }
}
