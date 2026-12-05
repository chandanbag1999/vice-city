# System Architecture Specification — Vice-City Engine

> **Document Type:** Software & Engine Architecture  
> **Status:** Phase 1–9 Subsystems (Core, Physics, Vehicles, Ambient AI, Streaming, Missions, Atmospheric Graphics, Offline KTX2/Meshopt) `[VERIFIED - DESKTOP]` / Physical Mobile & Audio (`Phase 10`) `[PROPOSED]`  
> **Target Platform:** Web (Desktop & Mobile)  
> **Primary Technologies:** TypeScript, Babylon.js (`9.35.0`), WebGPU / WebGL 2, Havok Physics V2 (`1.3.14`)  
> **Last Verified Date:** 2026-12-05  

---

## 1. Architectural Philosophy & Principles

The Vice-City game engine architecture is built upon five foundational engineering principles:

1. **Progressive Rendering & Graceful Fallback:** Never hard-code WebGPU as an exclusive requirement. Always initialize via custom `EngineFactory.create` (`src/core/EngineFactory.ts`) with automatic WebGL 2 fallback, partial resource disposal, and strict backend verification.
2. **Explicit Memory & Lifecycle Management:** Browsers do not automatically clean up GPU buffers or WebAssembly memory allocations. Every object created must implement an explicit `dispose()` lifecycle method.
3. **Decoupled Service Composition:** Rather than adopting a complex, boilerplate-heavy Entity-Component-System (ECS) framework or deep inheritance hierarchies, subsystems operate as cohesive, decoupled services coordinated by a central `GameWorld` director.
4. **Platform-Agnostic Input Normalization:** Gameplay systems never listen directly to DOM keyboard or touch events. All hardware inputs feed into an `InputService` that emits standardized directional axes and abstract gameplay actions.
5. **Fixed-Timestep Physics Simulation (Target Hypothesis):** Visual rendering runs variable delta-time (interpolated), while the physics simulation (Havok) is targeted to tick at a proposed fixed rate (60 Hz target hypothesis `[PROPOSED]`) to evaluate simulation stability on low-power CPUs. Actual sub-stepping parameters will be calibrated against empirical CPU profiling.

---

## 2. Global Subsystem Topology

```mermaid
graph TD
    subgraph Browser Layer
        DOM[HTML5 Canvas & UI Container]
        Events[DOM Keyboard / Mouse / Touch / Visibility Events]
    end

    subgraph Core Engine Services
        Boot[Application Bootstrapper] --> EngineMgr[Engine Manager: WebGPU / WebGL 2]
        EngineMgr --> SceneMgr[Scene Lifecycle Manager]
        SceneMgr --> Loop[Game Loop: Render & Fixed Physics]
    end

    subgraph Gameplay & Simulation Subsystems
        Input[Input Abstraction Service]
        Physics[Havok Physics V2 Manager]
        Camera[Camera Controller & Spring Arm]
        Player[Player Character Controller]
        Vehicles[Vehicle Simulation System]
        World[World & Spatial Chunk Streaming]
        AI[Traffic & Pedestrian Manager]
        Audio[Spatial Audio Service]
        UI[UI & HUD Overlay]
    end

    DOM --> Boot
    Events --> Input
    Loop --> Input
    Loop --> Physics
    Loop --> World
    Loop --> Player
    Loop --> Vehicles
    Loop --> AI
    Loop --> Camera
    Loop --> UI
    Loop --> Audio
```

---

## 3. Application Bootstrap & Engine Selection

The application entry point bootstraps asynchronously to probe hardware features and initialize the optimal rendering backend:

```mermaid
sequenceDiagram
    participant App as main.ts (Bootstrapper)
    participant Factory as EngineFactory (src/core/EngineFactory.ts)
    participant GPU as WebGPUEngine
    participant GL as Engine (WebGL 2)
    participant Scene as Babylon Scene

    App->>Factory: create(canvas, engineOptions)
    alt WebGPU Supported by Browser & Hardware
        Factory->>GPU: Initialize WebGPUEngine()
        GPU-->>Factory: Init Success
        Factory-->>App: Return { engine, backend: "WebGPU" }
    else WebGPU Unsupported / Init Failed
        Factory->>GPU: Dispose Partial WebGPU Resources
        Factory->>GL: Fallback to Engine(canvas, true)
        GL-->>Factory: Verify webGLVersion >= 2
        Factory-->>App: Return { engine, backend: "WebGL 2" }
    end
    App->>Scene: new Scene(engine)
    App->>App: Register Scene Observers & Start Render Loop
```

### Technical Implementation Pattern:
```typescript
import { EngineFactory } from "./core/EngineFactory";
import { Scene } from "@babylonjs/core/scene";
import { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";

export class EngineBootstrap {
    public static async initialize(canvas: HTMLCanvasElement): Promise<{ engine: AbstractEngine; scene: Scene; backend: string }> {
        // Automatically probes WebGPU capabilities, falling back to WebGL 2 if unavailable
        const { engine, backend } = await EngineFactory.create(canvas, {
            antialias: true,
            powerPreference: "high-performance",
        });

        const scene = new Scene(engine);
        return { engine, scene, backend };
    }
}
```

---

## 3.1 Modular Environment Architecture (Phase 2 Baseline)

The modular urban environment prototype (`src/environment/`) is decoupled from the application bootstrap and rendering loop:

```mermaid
graph TD
    Scene[Babylon Scene] --> EnvMgr[EnvironmentManager]
    EnvMgr --> MatLib[MaterialLibrary: Shared PBR Palette]
    EnvMgr --> Roads[RoadSystem: Avenue, Intersection, Sidewalks, Curbs, Markings]
    EnvMgr --> BldGen[BuildingGenerator: Modular Facades, Shopfronts, Roofs]
    EnvMgr --> PropFac[PropFactory: Thin-Instanced Street Furniture]
    
    BldGen --> BldPresets[CITY_BUILDING_PRESETS: 7 Distinct Buildings]
    PropFac --> PropLayout[Thin Instance Matrices: Lamps, Trees, Benches, Bins, Signs]
```

- **Material Reuse:** Centralized `MaterialLibrary` instantiates and manages 32 shared `PBRMaterial` instances across 7 functional categories. Meshes with identical materials within each building and road system are merged using `Mesh.MergeMeshes`, keeping scene draw calls under 50.
- **Thin Instancing:** Street props (lamps, trees, benches, trash bins, traffic signs, planters) are rendered via Babylon.js Thin Instances (`@babylonjs/core/Meshes/thinInstanceMesh`). 48 distinct prop instances render in just 12 GPU draw calls.
- **Lifecycle Management:** `EnvironmentManager.dispose()` cleans up all materials, merged meshes, and thin instance buffers on teardown.

---

## 4. Main Game Loop & Execution Order `[VERIFIED]`

To eliminate simulation stuttering and ensure deterministic collision results across varying frame rates, `main.ts` coordinates rendering and fixed-step physics cleanly:

```text
Every Frame (requestAnimationFrame / engine.runRenderLoop):
│
├── 1. Read Raw DOM Inputs & Update InputService (Axes, Buttons, Driving Controls, Touch Look)
├── 2. Capture Edge-Triggered Vehicle Interact / Jump Inputs (PlayerVehicleInteraction.captureFrameInput)
├── 3. Advance PhysicsManager Fixed Accumulator (60 Hz = 1/60 s, max 4 substeps)
│      ├── 3a. PlayerVehicleInteraction.stepSubstep(1/60, inputState) (Player or Vehicle controller)
│      ├── 3b. AmbientSimulation.step(1/60, ...) (Traffic, Pedestrians & IntersectionController)
│      └── 3c. HavokPlugin.executeStep(1/60, physicsEngine.getBodies())
├── 4. Sync Visual Wheels, Ambient Debug Overlay (`F6`) & Active Camera Rig (`ThirdPersonCamera` or `VehicleCamera`)
├── 5. Dispatch Telemetry State (Control mode, FPS, frame time, S/D/A bodies, Havok & AI ms, heap, player/vehicle)
└── 6. Render Babylon.js Scene (scene.render() with scene.physicsEnabled = false)
```

### Fixed-Timestep Physics Stepping:
`PhysicsManager` (`src/physics/PhysicsManager.ts`) disables Babylon's automatic per-frame stepping (`scene.physicsEnabled = false`) to prevent double-stepping and runs a bounded 60 Hz accumulator:
```typescript
engine.setTimeStep(1 / 60);
scene.physicsEnabled = false;
// On each render frame:
physics.advance(dt, (fixedDt) => player.update(fixedDt, input.getState(), camera.yaw));
// On document.hidden or GPU context loss:
physics.suspend(); // zeroes accumulator to prevent catch-up bursts
```

---

## 5. Input Abstraction Architecture (Phase 3 Verified) `[VERIFIED]`

The game decouples raw input devices from game actions. Whether playing via Keyboard, Mouse, Touch, or Gamepad, gameplay code queries the pre-allocated, normalized `InputService` (`src/input/InputService.ts`):

```mermaid
flowchart LR
    KBD[KeyboardMouseInput: WASD, Shift, Space, Mouse Look] --> Normalizer[InputService Normalizer]
    MSE[Pointer Lock: pointerlockchange & Canvas click] --> Normalizer
    TCH[TouchInput / VirtualJoystick: Floating Knob & Action Buttons] --> Normalizer
    PAD[GamepadInput: Standard Gamepad API & Deadzones] --> Normalizer
    Normalizer --> Actions[InputState: moveX/Y, lookX/Y, sprint, jump, interactVehicle, throttle, brake, steer, handbrake]
```

### Verified Implementation:
- **`InputTypes.ts`:** Contract defining `InputState` interface and `IInputDevice` lifecycle, separating on-foot normalized locomotion axes from uncoupled driving `throttle`, `brake`, `steer`, `handbrake`, and `interactVehicle` inputs.
- **`KeyboardMouseInput.ts`:** Handles `WASD` / arrows, `Shift` (sprint), `Space` (jump / handbrake), `E`, and `F` (`interactVehicle`), plus pointer lock and `blur` / `visibilitychange` resets.
- **`GamepadInput.ts`:** Polling HTML5 standard gamepad API with deadzones, mapping analog triggers (`RT`/`LT`) to throttle/brake, `Y` to `interactVehicle`, and `A`/`B` to jump/handbrake.
- **`TouchInput.ts` & `VirtualJoystick.ts`:** Implements mode-aware multi-touch overlays (`ON_FOOT` floating thumbstick + `RUN`/`JUMP`/contextual `DRIVE`; `DRIVING` `LEFT`/`RIGHT` + `GAS`/`BRAKE`/`HBK`/`EXIT`) alongside right-half swipe look with `touch-action: none` and `pointerId` tracking.
- **Diagonal Clamping Without Driving Penalty:** `InputService` clamps radial `moveX/moveY` length to $\le 1.0$ while keeping driving `throttle` and `steer` independent so full cornering throttle works simultaneously.
- **Zero Allocations:** Pre-allocated state objects reused on every frame.

---

## 6. Camera Architecture & Obstacle Avoidance (Phase 4 Verified) `[VERIFIED]`

The camera system uses a dedicated **Volumetric Spring-Arm Third-Person Camera Controller** (`src/camera/ThirdPersonCamera.ts` + `src/physics/CameraProbe.ts`):

1. **Target Attachment:** Binds smoothly to an anchor node (`Vector3`) focused at character eye/chest height ($Y + 1.45m$).
2. **Spherical Coordinate Orbit:** Yaw and pitch are modulated by mouse, gamepad, or touch look inputs, with pitch clamped between $-0.15\text{ rad}$ ($\approx -8.6^\circ$, looking slightly upward) and $+1.35\text{ rad}$ ($\approx +77.3^\circ$, looking downward) and yaw wrapped in $[-\pi, \pi]$.
3. **Volumetric Collision Probe:** `CameraProbe` sweeps a `0.25m` `PhysicsShapeSphere` (`CollisionLayers.camera` colliding only with `CollisionLayers.world`) via `HavokPlugin.shapeCast`, ignoring the player capsule and dynamic props.
4. **Prompt Pull-In & Post-Damping Clamping:** When blocked, target distance pulls in immediately; `probe.constrain(anchor, camera.position)` re-validates the post-damping camera position every frame so smoothing never moves the camera through walls or ground.
5. **Consistent Reset & Smooth Recovery:** `resetToAnchor` initializes `_lookTarget` alongside camera position, and distance recovers via exponential damping when obstructions clear.

---

## 6.1 Havok Physics-Driven Character Controller & Procedural Model (Phase 4 Verified) `[VERIFIED]`

Character locomotion is decoupled into visual presentation and Havok capsule simulation:

```mermaid
graph TD
    Input[InputService State] --> Controller[PlayerController]
    Camera[ThirdPersonCamera Yaw] --> Controller
    Havok[PhysicsCharacterController + CharacterStep] --> Controller
    
    Controller --> MoveCalc[Camera-Relative Velocity Calculation]
    Controller --> Support[checkSupportToRef + isJumping Slope Grounding]
    Controller --> Integrate[Capsule Integrate: Wall Slide, Dynamic Push, 30 deg Slope]
    Controller --> StepAssist[CharacterStep: Vertical Lift over 0.18m Curbs]
    Controller --> FSM[7-State Finite State Machine: IDLE, WALK, RUN, SPRINT, JUMP, FALL, LAND]
    
    Controller --> Character[PlayerCharacter: Procedural Retro Model]
    Character --> VisualNodes[Torso, Head, Sunglasses Visor, Shoulder/Hip Pivots]
    Character --> SwingAnim[Contra-lateral Limb Swing Animation]
```

- **Clean Decoupling:** `PlayerController` drives a `PhysicsCharacterController` capsule (`height: 1.80m`, `radius: 0.25m`, `characterMass: 70`, `characterStrength: 500`) and syncs `PlayerCharacter.rootNode`, keeping visuals replaceable with future glTF 2.0 / GLB skeletal meshes.
- **Curb Traversal:** `CharacterStep` performs 3-phase full-capsule sweeps (up, forward, down) when horizontal progress is impeded on grounded approach, validating a static `CollisionLayers.world` landing surface and lifting vertically over $0.18m$–$0.20m$ curbs.
- **Slope Walkability & Grounding:** `maxSlopeCosine = cos(30° + 0.001 rad)` climbs the 30° test ramp cleanly; explicit `isJumping` tracking prevents positive slope-tangent $V_y$ from falsely ungrounding the character.
- **No Floor Clamping:** Grounding relies strictly on Havok `checkSupportToRef`, with only an emergency out-of-world respawn at $Y < -20$.

---

## 7. Physics Architecture (Havok Physics V2) `[VERIFIED]`

Babylon.js Physics V2 is powered by `@babylonjs/havok` `1.3.14` (`HavokPhysics-BqNY-4N9.wasm`):

```mermaid
graph TD
    HavokWASM["@babylonjs/havok 1.3.14 (WASM)"] --> HavokPlugin["HavokPlugin (Babylon Core 9.35.0)"]
    HavokPlugin --> PhysicsMgr["PhysicsManager (60 Hz Accumulator, Gravity -14 m/s^2)"]
    PhysicsMgr --> StaticBodies["StaticColliderFactory (52 Box Bodies: 22 World + 30 Major Props)"]
    PhysicsMgr --> DynamicBodies["DynamicPropFactory (Crates, Barrels, Cones, 50-Box Stress)"]
    PhysicsMgr --> CharacterCtrl["PhysicsCharacterController (Capsule) + CharacterStep"]
    PhysicsMgr --> CameraProbe["CameraProbe (0.25m Sphere ShapeCast)"]
    PhysicsMgr --> VehicleRig["VehicleEntity + RaycastSuspension (CollisionLayers.vehicle)"]
```

### Collision Filtering Layers (`src/physics/CollisionLayers.ts`):
- `world (1 / 0x0001)`: Static environment colliders (`WORLD_MASK = player | dynamic | vehicle | npc | camera`).
- `player (2 / 0x0002)`: Player capsule (`PLAYER_MASK = world | dynamic | vehicle | npc`). Never collides with self or camera.
- `dynamic (4 / 0x0004)`: Dynamic interactive props (`DYNAMIC_MASK = world | player | dynamic | vehicle | npc`).
- `vehicle (8 / 0x0008)`: Player raycast chassis (`VEHICLE_MASK = world | dynamic | player | vehicle | npc`; suspension rays probe `VEHICLE_SUSPENSION_MASK = world | dynamic`). Pooled ambient cars use `AMBIENT_TRAFFIC_MASK = player | dynamic | vehicle | npc` on `PhysicsMotionType.ANIMATED`.
- `npc (16 / 0x0010)`: Pedestrian NPC `ANIMATED` capsule proxies (`NPC_MASK = player | vehicle | dynamic`).
- `trigger (32 / 0x0020)`: Reserved for future interaction/mission triggers.
- `camera (64 / 0x0040)`: Volumetric camera probe (`CAMERA_MASK = world`).

### Static vs Non-Collidable Geometry:
- **Collidable (`StaticColliderFactory`):** Ground foundation, main road, side street, 5 sidewalks, 5 curbs, 30° ramp, landing platform, 7 building main shells (`22` structural bodies), and `30` major roadside street props (`13` streetlamps, `11` trees, `6` planters) (`52` static `PhysicsShapeBox` bodies total).
- **Non-Collidable:** Road markings, building decorative trims (plinths, shopfront glass, awnings, sills, lintels, cornices, balconies, parapets, rooftop utilities), and minor thin-instanced props (benches, trash bins, traffic signs).

---

## 8. Entity & Component Organization

Instead of a heavy external ECS library, entities are implemented as modular composition units implementing a standardized `IGameEntity` lifecycle:

```typescript
export interface IGameEntity {
    readonly id: string;
    readonly transform: TransformNode;
    update(deltaTime: number): void;
    dispose(): void;
}
```

### Standard Entity Types:
1. `PlayerEntity`: Manages character visual mesh, animation blending, Havok `PhysicsCharacterController`, and input handling.
2. `VehicleEntity`: Manages chassis mesh, 4 wheel meshes, raycast suspension physics, sound pitch, and driver seating state.
3. `PropEntity`: Lightweight dynamic or static interactive world prop with rigid body physics.
4. `TrafficAgentEntity`: Simplified kinematic vehicle conforming to road waypoints with raycast forward avoidance.

---

## 9. World Organization & Spatial Chunk Streaming (`[VERIFIED - DESKTOP]`)

The open-world environment runs as a connected `6 × 4` (`24`-chunk, `384m × 256m`) spatial grid managed by `ChunkManager`, `ChunkScheduler`, `ChunkFactory`, `ChunkResourceRegistry`, and `LODManager` (`?world=district` preserves the Phase 2–6 compact single-block fixture):

```mermaid
graph TD
    PlayerPos["Controlled Entity Coordinates (X, Z)"] --> ChunkCoord["Grid Hash: floor((X + 32) / 64), floor((Z + 32) / 64)"]
    ChunkCoord --> GridMgr[ChunkManager]
    GridMgr --> ActiveRing["Active Ring (Radius 1: up to 9 Chunks ACTIVE + Stitched Nav)"]
    GridMgr --> BufferRing["Cache Ring (Top-6 Retained Outer Slots, Demoted to LOD 2)"]
    GridMgr --> UnloadZone["Distant Ring (Chunks Disposed with dispose(false, false))"]
```

- **Verified Chunk Grid:** **64m × 64m per block `[VERIFIED - DESKTOP]`** with `2.0 ms` `ChunkScheduler` frame budget, stale `generation` token cancellation, and closed perimeter walls.
- **Verified 3-Tier Visual LOD Strategy (`LODManager`):**
  - **LOD 0 (`< 66–74m`):** Modular buildings with shopfronts/awnings/balconies/rooftops, striped crosswalks, lane dashes, benches, bins, signs, planters, thin-instanced trees/lamps, and shared GLB kiosk (`9,572` tris baseline).
  - **LOD 1 (`66–152m`):** Simplified 2-box building shell + cap, merged road/sidewalk slabs, low-poly tree & lamp post thin instances (`1,332` tris baseline — 7.2× reduction).
  - **LOD 2 (`> 138–152m`):** Minimal distant silhouette boxes & ground slab (`50` tris baseline — >190× reduction).
  - **Collider Decoupling:** Havok static colliders live independently on `WorldChunk.colliders` and stay continuously active for the `3×3` local neighborhood regardless of visual LOD transitions.

---

## 10. Resource Lifecycle & Garbage Collection Prevention

WebGPU and WebGL GPU buffers must be explicitly released:

1. **Asset Disposal:** When a chunk is unloaded, chunk-owned nodes dispose mesh geometry ONLY while shared `MaterialLibrary` shaders and cached GLB `AssetContainer`s remain alive on `ChunkResourceRegistry`. Under WebGPU, `ChunkManager` invokes `WebGPUCacheBindGroups.ResetCache()` every 4 chunk unloads (and on disposal), and `ShadowManager`/`PostProcessManager` invoke `WebGPUCacheBindGroups.ResetCache()` whenever shadow generators or bloom pipelines are rebuilt/disposed so Babylon's static bind-group cache does not retain dead UBO trie nodes indefinitely:
   ```typescript
   root.dispose(false, false); // Dispose chunk geometry while preserving shared materials
   ```
2. **Texture Unloading:** Inactive textures call `texture.dispose()` to immediately free GPU memory.
3. **Scratch Vector Allocation:** In-loop allocations are strictly forbidden:
   ```typescript
   // WRONG: Allocates a new heap object every frame (triggers GC pauses)
   const dir = new Vector3(dx, dy, dz);

   // CORRECT: Pre-allocated static scratch instance
   private static readonly _scratchVector = new Vector3();
   ```

---

## 11. Context-Loss Recovery Architecture

Web browsers can terminate the GPU device under severe memory pressure or OS sleep events:

```typescript
export function registerContextLossHandlers(engine: AbstractEngine, scene: Scene): void {
    // WebGL Context Loss Handler
    const canvas = engine.getRenderingCanvas();
    if (canvas) {
        canvas.addEventListener("webglcontextlost", (event) => {
            event.preventDefault();
            console.warn("[Engine] WebGL Context Lost! Pausing simulation...");
            engine.stopRenderLoop();
        });

        canvas.addEventListener("webglcontextrestored", () => {
            console.info("[Engine] WebGL Context Restored! Reinitializing scene assets...");
            // Trigger asset reload sequence
        });
    }
}
```

---

## 12. Performance Telemetry & Instrumentation `[VERIFIED]`

The engine incorporates a non-intrusive runtime telemetry collector (`src/ui/Telemetry.ts`):
- **`engine.getFps()` & 60-Frame Circular Buffer**: Instantaneous FPS, 60-frame rolling average FPS, and avg/max frame time (ms).
- **`scene.getActiveMeshes().length`**: Number of meshes passing frustum culling.
- **`physics.getBodyCounts()` & `physics.stepMilliseconds`**: Static/dynamic Havok body counts and per-step CPU time (ms).
- **`performance.memory?.usedJSHeapSize`**: Active JS heap footprint (Chromium only; never presented as GPU/WASM memory).
- **Draw Calls**: Reported only if exposed by the active engine (`N/A` on WebGPU/current Babylon Engine).
- **Physics Debug Inspector (`src/physics/PhysicsDebug.ts`)**: Optional `F4` toggle for `PhysicsViewer` collider shapes and player capsule wireframe (`OFF` by default).
- **WASM Heap & Synchronized Speedometer (`src/ui/Telemetry.ts` + `src/ui/VehicleHUD.ts`)**: Exposes `PhysicsManager.getWasmHeapBytes()` alongside Chromium `usedJSHeapSize` and scene geometry estimates (retaining `[UNVERIFIED]` for the OS multi-process `< 900 MB` budget), while pushing immediate DOM speed updates from shared `vehicles.runtimeState.speedKmh` without lagging intervals.
- **Mission & Interaction Runtime (`src/missions/`, `src/interactions/`, `src/progression/`, `src/navigation/ObjectiveNavigation.ts`, `src/ui/`):** Fixed-60-Hz simulation-stepped mission FSM (`stepMissionsSubstep`), anti-tunneling swept XZ `CheckpointTrigger` checks, non-loading 24-block road-lattice BFS routing, persistent `localStorage` progression (`vice_city_progression_v1`), pre-cached Canvas 2D `Minimap`, `ObjectiveCompass`, `MissionHUD`, blocking `DialoguePanel` with input freeze, mobile `ACT` prompt, and optional `F8` `MissionDebug`.
- **Atmospheric Graphics, Shadows, Adaptive Quality & Settings (`src/rendering/`, `src/assets/CompressedAssetConfig.ts`, `src/ui/GraphicsSettings.ts`, `src/ui/GraphicsDebug.ts`):** 24h `DayNightCycle`, unlit LUT `SkySystem` + `AtmosphereController` fog, invariant-enabled streetlamp/headlight `LightingManager` pool, chunk-scoped `ShadowManager` (`off | standard | cascaded`), `high`-tier `PostProcessManager` bloom, hysteresis `AdaptiveQualityController`, offline `/decoders/` KTX2 & Meshopt loader status, `[G]` interactive settings modal (`vice_city_graphics_v1`), and optional `F9` `GraphicsDebug` (`OFF` by default).
