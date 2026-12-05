# System Design Specifications — Vice-City Game Systems

> **Document Type:** Detailed System Design  
> **Status:** `[VERIFIED - DESKTOP]` for Phase 1–9 subsystems (desktop WebGPU/WebGL 2 & emulated touch)  
> **Target Subsystems:** Locomotion, Physics, Camera, Vehicles, Traffic, NPC AI, Streaming, Missions, Atmospheric Graphics, Persistence, UI, Audio  
> **Last Verified Date:** 2026-12-05  

---

## 1. Locomotion & Character Controller System (`SYS-LOC`) `[VERIFIED]`

### 1.1 Responsibility
Manages player locomotion, state transitions (idle, walk, run, sprint, jump, fall, land), collision response against 3D urban terrain, curb step-up, walkable slopes, horizontal obstacle wall-sliding, and procedural limb animations.

### 1.2 System Interfaces & Data Flow
- **Inputs:** `InputService.moveX/moveY`, `InputService.sprint`, `InputService.jump`, camera yaw angle, fixed physics `dt` (`1/60s`).
- **Outputs:** Character world position, visual facing rotation, active movement state, speed, ground contact state.
- **Dependencies:** Babylon.js Core (`Scene`, `TransformNode`, `PhysicsCharacterController`), `CharacterStep`, `CollisionLayers`, decoupled procedural or skeletal character model.

### 1.3 Architectural Design
```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Walking: horizontalSpeed in (0.15, 2.9]
    Walking --> Running: horizontalSpeed in (2.9, 6.0]
    Running --> Sprinting: horizontalSpeed > 6.0 (sprint key active)
    Walking --> Idle: horizontalSpeed < 0.15
    Running --> Idle: horizontalSpeed < 0.15
    Sprinting --> Running: sprint released
    
    Idle --> Jumping: jump pressed & grounded
    Walking --> Jumping: jump pressed & grounded
    Running --> Jumping: jump pressed & grounded
    
    Jumping --> InAir: verticalVelocity > 0.5
    InAir --> Falling: verticalVelocity <= 0.5
    Falling --> Landing: groundContact detected & heightDiff < 0.25
    Landing --> Idle: timer expired (0.12s)
```

### 1.4 Implementation Approach (Phase 4 Verified)
- Implemented Havok-backed character controller in `src/player/PlayerController.ts` wrapping `PhysicsCharacterController` (`height: 1.80m`, `radius: 0.25m`, `characterMass: 70`, `characterStrength: 500`) and syncing `PlayerCharacter.rootNode`.
- Uses stylized retro character model in `src/player/PlayerCharacter.ts` (Cuban shirt, trousers, forward sunglasses visor facing +Z, shoulder/hip pivot nodes with contra-lateral oscillation).
- `CharacterStep` (`src/physics/CharacterStep.ts`) performs 3-phase full-capsule sweeps (up, forward, down) when horizontal progress is blocked on grounded approach, validating a static `CollisionLayers.world` landing and lifting vertically over `0.18m`–`0.20m` curbs (up to `stepUpHeight: 0.25m`).
- Slope walkability check sets `controller.maxSlopeCosine = Math.cos(Math.PI / 6 + 0.001)` (`30°`), climbing the 30° ramp cleanly while `isJumping` tracking keeps `isGrounded` true during ascent.
- Speeds (`src/player/PlayerConfig.ts`):
  - Walk: 2.8 m/s
  - Jog / Run: 5.6 m/s
  - Sprint: 8.8 m/s
  - Acceleration / Deceleration: 18.0 / 22.0 m/s²
  - Jump Velocity: 5.8 m/s; Gravity: 14.0 m/s² (matching world gravity in `PhysicsConfig.ts`)
- Rotates visual mesh toward movement heading with shortest angular difference wrapping ($[-\pi, \pi]$) at 14 rad/s.

### 1.5 Performance Concerns & Mitigations
- Application-level scratch vectors (`_scratchTargetVel`, `support`, `runtime`) are reused on every tick; native `PhysicsCharacterController` and Havok query bindings retain internal transient allocations (unprofiled).

### 1.6 Verification & Testing
- Automated tests (`pnpm run test:physics`): Character climbs 30° ramp (`ramp_slope_30deg`) with sustained `isGrounded === true`, traverses 0.18m–0.20m curbs orthogonally and diagonally, collides and slides along building walls (`w1_hotel_azure`), pushes dynamic crates, and respawns only below $Y = -20$.

---

## 2. Camera System (`SYS-CAM`) `[VERIFIED]`

### 2.1 Responsibility
Maintains third-person follow perspective behind the player character, executes spherical orbit look rotations from mouse, touch, or gamepad, and prevents the camera from clipping into walls.

### 2.2 System Interfaces & Data Flow
- **Inputs:** `InputState.lookX/lookY`, player position vector, Havok `CameraProbe` volumetric sphere cast.
- **Outputs:** TargetCamera position, target look vector, yaw and pitch coordinates.
- **Dependencies:** Babylon.js `TargetCamera`, `CameraProbe` (`0.25m` `PhysicsShapeSphere`, `CollisionLayers.camera` colliding strictly with `CollisionLayers.world`).

### 2.3 Volumetric Spring-Arm Collision Avoidance
```mermaid
flowchart LR
    Anchor[Character Focus Anchor Y + 1.45m] --> TargetCam[Desired Camera Position Distance 4.2m]
    Anchor -- CameraProbe 0.25m SphereCast --> Obstacle{Hit World?}
    Obstacle -- Yes --> ClampedCam[Prompt Pull-In + Post-Damping Re-Clamp]
    Obstacle -- No --> SmoothRecover[Smooth Recovery toward 4.2m via Damping]
```

### 2.4 Modes & Parameters (Phase 4 Verified)
- **On-Foot Follow (`src/camera/CameraConfig.ts`):** Default distance 4.2m, min distance 0.7m, max distance 7.0m, anchor height 1.45m, FOV 1.10 rad (~63° vertical).
- **Pitch Clamping:** Clamped between -0.15 rad (~-8.6°, looking slightly up) and +1.35 rad (~+77.3°, looking down).
- **Volumetric Probe Cushion:** `0.25m` sphere radius with 0.01 fraction margin prevents near-plane (`0.15m`) clipping through walls and ground even after position damping.
- **Reset & Scratch Reuse:** `resetToAnchor` initializes `_lookTarget` consistently; application vectors and `ShapeCastResult` instances are pre-allocated.

---

## 3. Vehicle Simulation & Physics System (`SYS-VEH`) `[VERIFIED]`

### 3.1 Responsibility
Simulates motor vehicle dynamics: longitudinal acceleration, braking, reversing, handbrake, speed-dependent steering, 4-wheel raycast suspension spring/dampers, traction-circle-bounded tire impulses, obstacle collisions, and safe player enter/exit transitions.

### 3.2 Implementation Approach: 4-Wheel Raycast Suspension (ADR-012)
> **Implemented `[VERIFIED]`:** Single compound-box chassis rigid body (`VehicleEntity`, `1,200 kg`, unit-mass inertia `(1.52, 1.74, 0.58)` per Havok `MassProperties` specification) with 4 downward raycasts (`RaycastSuspension` against `VEHICLE_SUSPENSION_MASK`), `VehicleController` tire impulses, `VehicleCamera`, `VehicleHUD`, and `PlayerVehicleInteraction`.

```mermaid
graph TD
    Chassis[Chassis RigidBody: Compound Lower + Cabin Box] --> Ray1[Wheel Raycast FL]
    Chassis --> Ray2[Wheel Raycast FR]
    Chassis --> Ray3[Wheel Raycast RL]
    Chassis --> Ray4[Wheel Raycast RR]
    Ray1 --> SpringCalc[Calculate Gravity-Calibrated Spring & Damper]
    Ray2 --> SpringCalc
    Ray3 --> SpringCalc
    Ray4 --> SpringCalc
    SpringCalc --> ApplyForce[Apply Bounded Tire & Support Impulses via Havok]
```

### 3.3 Physics Formulas & Calibrated Constants (`src/vehicles/VehicleConfig.ts`)
- **Gravity Calibration:** Configured against actual world gravity $g = -14.0\text{ m/s}^2$ (`DEFAULT_PHYSICS_CONFIG.gravityY`): $1,200\text{ kg} \times 14.0 = 16,800\text{ N}$ total weight ($4,200\text{ N}$ nominal per corner).
- **Suspension Spring Force:** $F_s = \text{clamp}(K \cdot c - D \cdot V_{\text{susp}}, 0, F_{\max})$
  - $K = 32,500\text{ N/m}$ (`suspensionStiffness`, $\approx 0.13\text{ m}$ static sag across $0.36\text{ m}$ rest length)
  - $D = 3,800\text{ N}\cdot\text{s/m}$ (`suspensionDamping`, damping ratio $\approx 0.61$)
  - $F_{\max} = 25,000\text{ N}$, minimum ground normal $n_y \ge 0.55$, airborne support = $0\text{ N}$
- **Tire Traction & Steering:** `maxForwardSpeed = 20.0 m/s` (`72 km/h`), `maxReverseSpeed = 8.0 m/s`, `maxDriveForce = 10,200 N`, `serviceBrakeForce = 13,500 N`, `handbrakeForce = 16,000 N`, `tireFrictionMu = 1.65`, speed-tapered steering (`0.50` -> `0.22 rad`).

### 3.4 Vehicle Entry / Exit Lifecycle (`src/gameplay/PlayerVehicleInteraction.ts`)
1. **Approach Zone:** When on foot within `2.8m` of the driver door (and chassis speed $\le 2.0\text{ m/s}$, upright), `VehicleHUD` displays `"Press [F] or Tap DRIVE to Enter Vehicle"` and mobile mode reveals the contextual `DRIVE` button.
2. **Entry Transition:** Edge-triggered `interactVehicle` (`F` / Gamepad `Y` / Touch `DRIVE`) removes the player's `PhysicsCharacterController` capsule cleanly from Havok (`animatedCount -> 0`), hides `PlayerCharacter`, swaps input overlay to driving controls, and transfers view smoothly to `VehicleCamera`.
3. **Exit Validation:** Permitted only at speed $\le 2.5\text{ m/s}$; performs walkable-ground raycast + full player-capsule `shapeProximity` sweep across 4 candidate local offsets (driver left -> passenger right -> rear -> front). Recreates `PhysicsCharacterController` (`animatedCount -> 1`) at clear spot or refuses exit with HUD feedback (`"Slow down to exit"` / `"Exit blocked"`).

### 3.5 Performance Validation
- Eliminating extra wheel rigid bodies and multi-axis joint constraints keeps CPU step times flat (`0.10–0.40 ms` per step with 1 active car and 9 dynamic props) and establishes a lightweight base for Phase 6 pooled traffic.

---

## 4. Traffic & Pedestrian Simulation (`SYS-TRF`) `[VERIFIED - DESKTOP]`

### 4.1 Responsibility
Populates urban streets with autonomous ambient vehicles conforming to right-hand road lanes and walking sidewalk pedestrians using deterministic, pre-allocated object pools within tight CPU and heap limits.

### 4.2 Architectural Split: Player Raycast Car vs Pooled Kinematic Ambient Agents
- **Player Vehicle:** Remains the sole full 4-wheel Havok raycast suspension rigid body (`VehicleEntity`).
- **Ambient Traffic (`src/traffic/`):** Pre-allocated **12-slot** pool (`TrafficVehiclePool`) with original multi-color procedural sedans, instanced wheels, and `PhysicsMotionType.ANIMATED` (`PhysicsPrestepType.ACTION`) box colliders on `CollisionLayers.vehicle` (`AMBIENT_TRAFFIC_MASK`), eliminating unnecessary 48-raycast/frame suspension overhead. Default active count: `5` (benchmark stress preset: `10`, zero-ambient flag: `?ambient=0`).
- **Ambient Pedestrians (`src/pedestrians/`):** Pre-allocated **24-slot** pool (`PedestrianPool`) using shared low-poly instanced clothing/skin palette geometry, height scaling (`0.94..1.06`), limb swing animation, and `PhysicsMotionType.ANIMATED` capsule proxies (`0.25m` radius, `CollisionLayers.npc`, `NPC_MASK`) colliding with the player, player vehicle, and dynamic props without triggering recursive NPC-world sweeps. Default active count: `10` (benchmark stress preset: `20`).

### 4.3 Directed Navigation & Coordination (`src/navigation/`, `src/traffic/IntersectionController.ts`)
- **Road Graph (`RoadGraphBuilder`, `RoadGraph`):** `38` directed right-hand nodes (`3` spawns, `3` terminals) with smooth Bezier T-intersection turns connecting `AVENUE_SOUTH`, `AVENUE_NORTH`, and `SIDE_EAST`, positioned cleanly clear of the `30°` test ramp (`X <= 17.5`) and dynamic prop cluster (`Z <= 24.5`). Deterministic recycling swaps finished/out-of-range agents back to clear lane-aware spawns (`3.6m` cross-lane / `7.5m` same-lane check).
- **Intersection & Crosswalk Handshake (`IntersectionController`):** Permits compatible simultaneous straight-through flows (`AVENUE_NORTH` + `AVENUE_SOUTH`), serializes conflicting turning reservations with FIFO order and `5.0s` stall expiry/cooldown, and synchronizes `CROSSWALK_SOUTH` / `CROSSWALK_NORTH` / `CROSSWALK_EAST` pedestrian claims (`8.0s` timeout) so traffic yields before active zebra crossings and waits behind lead/player vehicles using geometric corridor checks + staggered Havok forward raycasts (`2` agents per substep).
- **Sidewalk & Crosswalk Graph (`SidewalkGraph`):** Connected `24`-node pedestrian network (`13` spawns) with static obstacle footprints derived directly from `CITY_BUILDING_PRESETS` and `propLayout.ts`, `0.18m` curb height transitions, crosswalk waiting/crossing state machine (`WALKING`, `AVOIDING_OBSTACLE`, `WAITING_AT_CROSSWALK`, `CROSSING`), and local crowd/vehicle/player separation.

### 4.4 Measured Performance
- Measured at `60.0–60.3 FPS` (`16.60–16.66 ms` avg, `<= 20.3 ms` warmed max frame time) across `762x428` and `1280x720` on both WebGPU and WebGL 2 in the `10` vehicle / `20` pedestrian stress configuration, with combined AI step `0.20–0.30 ms` (`< 1.5 ms` budget) and zero idle pool leak.

---

## 5. Interaction System (`SYS-INT`)

### 5.1 Responsibility
Detects player proximity to interactive entities (vehicles, mission markers, doors, props), presents contextual HUD prompts, and routes activation commands.

### 5.2 System Interfaces
```typescript
export interface IInteractable {
    readonly interactionId: string;
    readonly promptText: string;
    readonly interactionRadius: number;
    canInteract(player: PlayerEntity): boolean;
    onInteract(player: PlayerEntity): void;
}
```

### 5.3 Flow
- Player maintains a trigger zone query (checked at 10 Hz rather than 60 Hz).
- Nearest valid interactable emits an event to the `UIOverlayService` to render a floating or screen prompt.
- Pressing `F` or tapping the screen button calls `onInteract()`.

---

## 6. Mission & Objective System (`SYS-MIS`) `[VERIFIED - DESKTOP]`

### 6.1 Responsibility
Coordinates mission lifecycles, swept checkpoint triggers, timed racing challenges, cargo delivery runs, persistent NPC contacts, non-loading world-lattice objective navigation, and credit progression across streamed 64m chunks.

### 6.2 Implemented Architecture (`src/missions/`, `src/interactions/`, `src/progression/`, `src/navigation/ObjectiveNavigation.ts`)
- **State Machine & Typed Events:** `MissionManager` drives mutually exclusive `AVAILABLE | ACTIVE | COMPLETED | FAILED | CANCELLED` transitions across an ordered objective array (`collect_package`, `enter_vehicle`, `deliver_package`, `reach_location`, `drive_checkpoint`, `interact_contact`, `return_to_contact`), emitting recursion-guarded typed events via `MissionEventEmitter` (cleanly cleared on disposal).
- **Three Original Playable Scenarios:**
  - **Coastal Delivery (`+250 CR`):** Accept at `Leo` (`chunk_0_0`), collect the NW Promenade parcel on foot, enter the car, drive east to Eastgate Bay (`chunk_2_0`), decelerate (`<= 2.0 m/s`), and press `[E]` / `ACT` to deliver.
  - **Against the Clock (`+400 CR`, `75s`):** Accept at `Tess` (`chunk_0_0`), enter the coupe, roll through the Start Gate (starts fixed-timestep countdown paused only when suspended or dialogue-open), and sweep Checkpoint 1/3 -> 2/3 -> 3/3 continuously east into Eastgate Quarter (`chunk_3_1`).
  - **Neighborhood Contact (`+300 CR`):** Accept at `Mira` (`chunk_0_0`), traverse north-west across West Bay to `Evan` (`chunk_-1_1`) while `chunk_0_0` unloads/reloads intact, and return south-east to `Mira` (rejecting non-target contacts cleanly).
- **Anti-Tunneling & Chunk-Safe Routing:** `CheckpointTrigger` tests 2D XZ segment-to-circle closest-point distance (`[prevX, prevZ] -> [currX, currZ]`) each 60 Hz substep. `ObjectiveNavigation` runs pre-allocated BFS over the 24-chunk road grid without forcing any unloaded destination chunks to hydrate.
- **Persistence (`ProgressionState`):** Stores credits, completed IDs, and per-mission counts under `vice_city_progression_v1` in `localStorage` with `runToken` payout deduplication and `100%` first-completion / `50%` replay reward capping (zero PII).

---

## 7. World Streaming & Spatial Chunk Manager (`SYS-WRD`)

### 7.1 Responsibility
Partitions the open-world city into `6 × 4` (**24 × 64m × 64m = 384m × 256m `[VERIFIED - DESKTOP]`**) deterministic spatial chunks, building geometry, LOD hierarchies, and Havok static colliders incrementally inside a `2.0 ms` `ChunkScheduler` budget based on controlled entity coordinates, while unloading distant chunks and re-despawning/refilling ambient AI agents cleanly. Legacy `?world=district` preserves the single-block fixture.

### 7.2 Chunk Lifecycle
```mermaid
stateDiagram-v2
    [*] --> UNLOADED
    UNLOADED --> QUEUED: Inside active or cache ring
    QUEUED --> LOADING: Promoted into active slice slot
    QUEUED --> UNLOADED: Left cache radius (generation++)
    LOADING --> UNLOADED: Left cache radius / cancelled
    LOADING --> FAILED: Build threw error (retried <= maxRetries)
    LOADING --> READY: Sliced ChunkFactory build complete
    READY --> ACTIVE: Within cheb <= 1 (WorldNavigation attached)
    READY --> CACHED: Outer ring (demoted to LOD 2)
    ACTIVE --> CACHED: Hysteresis boundary crossed
    CACHED --> ACTIVE: Re-entered cheb <= 1
    ACTIVE --> UNLOADING: Beyond unload hysteresis
    CACHED --> UNLOADING: Evicted / beyond unload hysteresis
    UNLOADING --> UNLOADED: dispose(false, false) + colliders disposed
```

### 7.3 Memory Conservation
- Cap concurrent resident chunks strictly (`<= 9` active + `<= 6` outer cached = `<= 15` resident total) via predictive retention-biased selection (`retainBonusSq = 16000`).
- Invoke `.dispose(false, false)` on chunk roots so shared `MaterialLibrary` shaders and ref-counted GLB `AssetContainer` templates stored in `ChunkResourceRegistry` are never destroyed when individual chunks unload.

---

## 8. Environmental, Lighting & Day-Night System (`SYS-ENV`) `[VERIFIED - DESKTOP]`

### 8.1 Responsibility
Drives atmospheric immersion across the open-world city: directional 24-hour solar arc, retro-coastal procedural sky dome gradients, distance haze blending, dynamic shadow management, local streetlamp lighting pools, vehicle headlights, optional post-processing bloom, adaptive hardware resolution scaling, and offline KTX2/Meshopt asset decompression (`src/rendering/`, `src/assets/CompressedAssetConfig.ts`, `src/ui/GraphicsSettings.ts`).

### 8.2 Implemented Lighting, Atmosphere & Optimization Topology (`src/rendering/`)
- **Day-Night Cycle (`DayNightCycle.ts`):** Advances a configurable 24h clock (`dayDurationSeconds = 1440s`, initial `10.5h` late-morning coastal sun) with continuous `nightFactor`, smoothstep twilight weights, and instant deterministic debug/preset jumps (`Morning 06:30`, `Midday 12:30`, `Sunset 18:15`, `Midnight 00:00`).
- **Procedural Sky Dome & Fog (`SkySystem.ts`, `AtmosphereController.ts`):** Renders a `280m`-diameter unlit sphere (`emissiveColor = Color3.Black()` + zero-allocation `RawTexture` vertical lookup gradient updated only when `|ΔtimeHours| >= 0.02h` or lighting changes) plus solar disc tracking (`camera.maxZ = 750.0`), paired with linear horizon haze (`Scene.FOGMODE_LINEAR`, `fogStart`/`fogEnd` interpolated by time-of-day & `nightFactor`).
- **Invariant Local Light Pool (`LightingManager.ts`):** Pre-allocates up to 4 pooled `PointLight` instances (`localLightRadiusMeters = 68`) bound to the nearest resident streetlamps plus a toggleable player vehicle `SpotLight` (`[L]` / headlights UI). Active pool slots remain `setEnabled(true)` whenever `maxLocalLights > 0` (modulating `intensity = 0` instead of toggling `.setEnabled()`) to prevent mid-game WebGPU PBR shader recompilation hitches at night.
- **Scoped Shadow Pipeline (`ShadowManager.ts`):** Supports `off` (`low`), `1024×1024` standard PCF `ShadowGenerator` (`balanced`, chunk caster cutoff `shadowDistance + 4m = 56m`, `58` casters at spawn), and `1536×1536` `CascadedShadowGenerator` (`high`, `shadowDistance = 78m`). Disposing/rebuilding shadows clears Babylon `WebGPUCacheBindGroups` safely.
- **Post-Processing & Adaptive Scaling (`PostProcessManager.ts`, `AdaptiveQualityController.ts`):** Enables optional HDR Bloom only on `high`, drives hardware scaling (`1 / renderScale`) with a `4.0s` boot grace period, `8.0s` cooldown, hysteresis step-downs (`1.00 -> 0.85 -> 0.72 -> 0.65`) vs sustained recovery upgrades, and throttled `LODManager.ts` distance-factor updates (`lodScale`).

---

## 9. Save & Persistence System (`SYS-SAV`) `[VERIFIED - DESKTOP]`

### 9.1 Responsibility
Persists user mission progression and graphics configuration locally across sessions via `localStorage` without server dependencies or PII.

### 9.2 Storage Keys
- **`vice_city_progression_v1`:** Credits, completed mission IDs, per-mission completion counts, and bounded `runToken` payout deduplication cache (`src/progression/ProgressionState.ts`).
- **`vice_city_graphics_v1`:** Quality preset (`auto | low | balanced | high`), `renderScale`, `shadows` (`off | standard | cascaded`), `bloomEnabled`, `localLightsEnabled`, `lodScale`, and `dayNightCycleEnabled` with graceful fallback to `balanced` defaults on corrupted JSON (`src/rendering/GraphicsQuality.ts`, `src/ui/GraphicsSettings.ts`).

---

## 10. User Interface & Touch Controls System (`SYS-UI`) `[VERIFIED]`

### 10.1 Responsibility
Provides clean, high-performance visual feedback: HUD, speedometer, mini-map, dialogue/objective prompts, and responsive mobile virtual joysticks.

### 10.2 Architectural Boundary
- Built as a decoupled DOM/HTML5 overlay layered cleanly above `<canvas id="renderCanvas">`.
- Minimizes Babylon.js GUI redraw overhead; standard HTML/CSS hardware-accelerated transforms (`transform: translate3d`) execute on browser compositor threads without taxing the WebGPU render loop.
- **Mode-Aware Mobile Controls & Vehicle HUD:** `VirtualJoystick` switches seamlessly between on-foot controls (floating thumbstick, `RUN`, `JUMP`, contextual `DRIVE`) and driving controls (`LEFT`/`RIGHT` steer, `GAS`, `BRAKE`, `HBK`, `EXIT`), while `VehicleHUD` renders live `km/h` speed, `D`/`N`/`R`/`HBK` gear indicator, grounded wheel count (`X/4`), overturn reset hint, and contextual interaction banners.

---

## 11. Audio Architecture (`SYS-AUD`)

### 11.1 Responsibility
Provides spatial 3D audio for environmental effects, vehicle engine acceleration pitch modulation, tire screeches, ambient city rumble, and radio playback.

### 11.2 Subsystem Design
- Built on standard HTML5 Web Audio API and Babylon.js `AudioEngine`.
- **Sound Groups:** Master (1.0), SFX (0.8), Engine (0.7), Music/Radio (0.6).
- **Engine Sound Synthesis / Pitch Modulation:** Uses a looping engine sample modulated via `sound.setPlaybackRate(0.8 + currentSpeed / maxSpeed * 1.4)`.
- **User Gesture Unlock:** Web Audio context requires an initial user click/touch to unlock; bound to the start screen.
