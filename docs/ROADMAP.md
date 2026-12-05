# Project Development Roadmap — Vice-City Engine

> **Document Type:** Dependency-Aware Milestone & Engineering Roadmap  
> **Status:** Authoritative Multi-Phase Plan  
> **Current Phase:** Phase 7: Spatial World Streaming & LOD Management `[VERIFIED - DESKTOP]` (Desktop WebGPU/WebGL 2, 600s open-world soak verified; Blender/KTX2/Meshopt & physical mobile testing `[UNVERIFIED]`)  
> **Last Verified Date:** 2026-12-05  

---

## 1. Roadmap Architecture & Dependency Graph

Development progresses strictly through sequential technical verification gates. Downstream phases may not begin until upstream gates have satisfied their completion criteria.

```mermaid
flowchart TD
    P0["Phase 0: Engineering Foundation & Memory System [COMPLETED]"] --> P1["Phase 1: Minimal Rendering & Device Compatibility [COMPLETED]"]
    P1 --> P2["Phase 2: Small Optimized 3D Environment [COMPLETED]"]
    P2 --> P3["Phase 3: Player Movement, Camera & Input Abstraction [COMPLETED]"]
    P3 --> P4["Phase 4: Havok Physics V2 & Interactive Objects [COMPLETED - DESKTOP VERIFIED]"]
    P4 --> P5["Phase 5: Drivable Vehicle Simulation [COMPLETED - DESKTOP VERIFIED]"]
    P5 --> P6["Phase 6: Ambient Traffic & Pedestrian AI [COMPLETED - DESKTOP VERIFIED]"]
    P6 --> P7["Phase 7: Spatial World Streaming & LOD [COMPLETED - DESKTOP VERIFIED]"]
    P7 --> P8["Phase 8: Missions, Interactions & Objectives [NEXT APPROVED]"]
    P8 --> P9["Phase 9: Atmospheric Graphics & Advanced Optimization"]
    P9 --> P10["Phase 10: Content Polish, Release & Packaging"]
```

---

## 2. Milestone Phase Breakdown

### Phase 0: Project Foundation & Engineering Memory
- **Status:** `[COMPLETED]` (Verified in Task 001)
- **Objective:** Establish the complete architectural baseline, technical research library, project requirements, risk register, and AI operating protocol (`AGENTS.md` & `brain.md`).
- **Prerequisites:** Clean workspace, Git repository initialized.
- **Expected Deliverables:** Root documentation (`AGENTS.md`, `brain.md`, `README.md`) and complete specification suite in `/docs`.
- **Technical Risks:** Contradictory specifications or unverified technical assumptions.
- **Verification Method:** Manual and automated document audit, link integrity checks, git tracking check.
- **Completion Criteria:** All 12 core documents exist, are fully cross-referenced, and contain zero hallucinated implementation claims.

---

### Phase 1: Minimal Browser Rendering & Device Compatibility
- **Status:** `[COMPLETED]` / `[VERIFIED]` (Verified in Task 002 & Task 002.1 Audit)
- **Objective:** Scaffold the TypeScript + Vite build toolchain, integrate Babylon.js, and establish an asynchronous dual-engine bootstrapper (`WebGPUEngine` with automatic WebGL 2 fallback).
- **Prerequisites:** Phase 0 completion.
- **Completed Deliverables:**
  - `package.json` with pinned stable dependencies (`@babylonjs/core` 9.35.0, `typescript` 7.0.2, `vite` 8.3.7) and `pnpm-lock.yaml`.
  - `tsconfig.json` with strict mode enabled (`strict`, `noImplicitAny`, `strictNullChecks`, `noUncheckedIndexedAccess`).
  - `index.html` with responsive fullscreen canvas container and floating telemetry HUD.
  - `styles/main.css` with responsive full-viewport styles and telemetry overlay theme.
  - `src/core/EngineFactory.ts` with asynchronous WebGPU probing, WebGPUEngine init, error handling, explicit partial-failure resource disposal, and WebGL 2 fallback.
  - `src/scene/createTestScene.ts` with 3D ground plane, rotating hero cube, sphere, cylinder, pillar, and dual lights.
  - `src/ui/Telemetry.ts` displaying live backend, instant/rolling average FPS, active meshes, resolution, DPR, and lifecycle status.
  - `src/main.ts` with graphics context loss and restoration lifecycle observers, duplicate render loop prevention, and graceful teardown.
- **Verification Results:**
  - `pnpm install --frozen-lockfile`: 0 changes, clean lockfile.
  - `pnpm exec tsc --noEmit`: 0 errors.
  - `pnpm run build`: Success in 3.73s.
  - Chrome 157 headless CDP runtime test: **WebGPU engine verified running at 60 FPS (54 FPS rolling average, 5 meshes)**.
  - Chrome 157 simulated fallback test (WebGPU unsupported environment): **WebGL 2 engine verified running at 60 FPS (59 FPS rolling average, 5 meshes)**.
- **Completion Criteria:** Met in full for desktop browser rendering; both WebGPU and WebGL 2 backends empirically verified. Physical mobile-device testing remains `[UNVERIFIED]` pending mobile hardware profiling.

---

### Phase 2: Small Optimized 3D Environment (Test District)
- **Status:** `[COMPLETED]` / `[VERIFIED]` (Verified in Task 003)
- **Objective:** Construct and render a modular single-block urban prototype featuring roads, sidewalks, modular buildings, and instanced street furniture.
- **Prerequisites:** Phase 1 completion.
- **Completed Deliverables:**
  - `src/environment/materials/MaterialLibrary.ts`: Centralized, shared PBR material palette of 32 materials across 7 categories (asphalt, concrete, sidewalks, curbs, markings, plaster, terracotta brick, modern concrete, glass, metals, foliage, wood, and emissive lamp glow).
  - `src/environment/roads/RoadSystem.ts`: 72m × 9m main asphalt avenue, 20m × 8m T-intersection side street, elevated concrete sidewalks and curbs (0.18m), dashed highway yellow centerlines, solid white lane borders, zebra pedestrian crosswalks, and stop lines.
  - `src/environment/buildings/BuildingGenerator.ts` & `buildingPresets.ts`: Procedural generation of 7 distinct modular buildings with commercial ground-floor shopfronts, display glazing, fabric awnings, upper floor cornices, window sills, balconies, and rooftop infrastructure (parapets, elevator penthouses, water towers, and HVAC units). Shared materials are batched and merged per building.
  - `src/environment/props/PropFactory.ts` & `propLayout.ts`: 48 urban street props (street lamps with emissive glow lenses, trees in concrete planters, benches, waste bins, traffic signs, and roadside planters) rendered via Babylon.js Thin Instances in only 12 GPU draw calls.
  - `src/environment/EnvironmentManager.ts`: Top-level orchestrator with complete `.dispose()` lifecycle cleanup.
  - `src/scene/createCityScene.ts`: Natural daylight setup (Directional sunlight + Hemispheric sky fill) and 360-degree ArcRotateCamera orbit controls.
- **Technical Risks & Mitigations:** Avoided excessive draw calls via mesh batching and Thin Instances (~45-55 draw calls, 63 active meshes); prevented VRAM exhaustion via procedural PBR materials; verified GLB pipeline deferred to subsequent external DCC pipeline phase.
- **Verification Results:**
  - `pnpm exec tsc --noEmit`: 0 errors.
  - `pnpm run build`: Success in 1.46s (729 modules).
  - Headless Chrome CDP tests: WebGPU (60 FPS instant, 60 FPS 60-frame rolling average, 63 meshes), WebGL 2 (59-60 FPS instant, 60 FPS 60-frame rolling average, 63 meshes).
  - 60-second sustained stress test: 60 FPS locked, stable 12.8–13.6 MB flat JS heap with no upward memory drift observed during the test window.
- **Completion Criteria:** Met in full. Modular urban district verified in both WebGPU and WebGL 2 backends.

---

### Phase 3: Player Movement, Camera & Input Abstraction
- **Status:** `[VERIFIED]` (Task 004 Completed)
- **Objective:** Implement a responsive third-person character locomotion system with input abstraction supporting keyboard, mouse, gamepad, and mobile touch.
- **Prerequisites:** Phase 2 environment in place.
- **Completed Deliverables:**
  - `src/input/InputTypes.ts`: Strict input contracts (`InputState`, `IInputDevice`).
  - `src/input/KeyboardMouseInput.ts`: WASD locomotion, Shift sprint, Space jump, E interact, Pointer Lock on click, stuck-key prevention on blur/visibilitychange.
  - `src/input/GamepadInput.ts`: HTML5 Gamepad polling with configurable deadzones (0.15) and stick smoothing.
  - `src/input/TouchInput.ts` & `src/ui/VirtualJoystick.ts`: Multi-touch floating virtual thumbstick for left locomotion, right swipe area for camera orbit, dedicated sprint and jump action buttons with `touch-action: none`.
  - `src/input/InputService.ts`: Unified aggregation with diagonal vector normalization ($\le 1.0$) and zero runtime allocations.
  - `src/player/PlayerCharacter.ts`: Stylized procedural retro character with Cuban shirt, trousers, head with sunglasses visor (+Z facing indicator), articulated shoulder/hip pivots, and contra-lateral limb swing animation. Cleanly decoupled from controller for future glTF 2.0 asset swap.
  - `src/player/PlayerController.ts`: Kinematic character controller featuring camera-relative movement, 0.18m curb step-up, 30° slope testing, wall sliding with tangent velocity projection, jump & gravity, and 7-state finite state machine (IDLE, WALK, RUN, SPRINT, JUMP, FALL, LAND).
  - `src/camera/ThirdPersonCamera.ts`: Dedicated third-person follow camera with spherical orbit, pitch clamping ($-20^\circ$ to $+65^\circ$), spring-arm wall obstruction raycast probe against buildings, rapid pull-in, and smooth distance recovery.
  - `src/environment/roads/RoadSystem.ts`: 30° test ramp (`ramp_slope_30deg`) and platform at eastern terminus of side street for empirical slope locomotion testing.
  - `src/ui/Telemetry.ts`: Real-time player state, speed, and 3D coordinate metrics.
- **Technical Risks & Mitigations:** Prevented camera clipping through walls via spring-arm raycast probe; eliminated diagonal speed exploit via vector normalization; prevented stuck keys via window blur/visibilitychange reset handlers.
- **Verification Results:**
  - `pnpm exec tsc --noEmit`: 0 errors.
  - `pnpm run build`: Success in 3.31s (728 modules).
  - Headless Chrome CDP tests: WebGPU (60 FPS instant, 60 FPS 60-frame rolling average, 67 meshes), WebGL 2 (60 FPS instant, 60 FPS 60-frame rolling average, 67 meshes). Full automated locomotion, sprint, jump, mouse look, and touch controls verified.
  - 60-second sustained stress test: 60 FPS locked, stable 15.7 MB to 14.3 MB flat JS heap (delta -1.4 MB) with active locomotion and camera orbiting throughout the test window.
- **Completion Criteria:** Met in full. Character traverses terrain, curbs, and 30° slopes, slides along walls, and orbits camera smoothly without clipping.

---

### Phase 4: Havok Physics V2 & Interactive Objects
- **Status:** `[VERIFIED]` (Desktop WebGPU, WebGL 2, and simulated touch verified; physical mobile device testing `[UNVERIFIED]`)
- **Objective:** Integrate `@babylonjs/havok` WASM, establish scene physics, and migrate character locomotion to `PhysicsCharacterController`.
- **Prerequisites:** Phase 3 locomotion prototype.
- **Completed Deliverables:**
  - `src/physics/PhysicsConfig.ts` & `src/physics/PhysicsManager.ts`: Asynchronous `@babylonjs/havok` (`1.3.14`) WASM initialization (`HavokPhysics-BqNY-4N9.wasm`), fixed 60 Hz (`1/60s`) accumulator with max 4 substeps per frame, `scene.physicsEnabled = false` to prevent double-stepping, tab-suspension/context-loss reset, and fatal `.error-card` failure handling.
  - `src/physics/CollisionLayers.ts`: Centralized bitmask categories (`world`, `player`, `dynamic`, reserved `vehicle`, `npc`, `trigger`, `camera`).
  - `src/physics/StaticColliderFactory.ts`: Explicit static box collider registration at geometry creation (22 static bodies across ground, roads, sidewalks, curbs, 30° ramp, platform, and 7 building shells), leaving decorative trim, markings, and thin-instanced props non-collidable.
  - `src/player/PlayerController.ts` & `src/physics/CharacterStep.ts`: Migrated to Babylon Physics V2 `PhysicsCharacterController` (`0.25m` radius, `1.80m` height, `30°` max slope, `0.25m` step-up assist) with `isJumping` slope-grounding fix and no unconditional floor clamping.
  - `src/physics/CameraProbe.ts` & `src/camera/ThirdPersonCamera.ts`: Volumetric `0.25m` sphere `shapeCast` obstruction probe applied both before and after position damping, plus consistent `_lookTarget` reset.
  - `src/physics/DynamicPropFactory.ts`: Interactive crates (`BOX`), barrels (`CYLINDER`), and traffic cones (`CONVEX_HULL`) plus 50-box stress-test mode with Havok native `ActivationState.INACTIVE` sleeping.
  - `src/physics/PhysicsDebug.ts` & `src/ui/Telemetry.ts`: Optional `F4` `PhysicsViewer` + wireframe player capsule inspector (`OFF` by default) and live telemetry for frame-time stats, static/dynamic body counts, physics step ms, and JS heap.
- **Technical Risks & Mitigations:** Production Vite WASM serving (`application/wasm`, 2.09 MB raw / 669 kB gzip) verified; 50-box stress test settles and sleeps all 50 bodies within ~1.8s (peak active step 1.20 ms, settled 0.30–0.40 ms), though single-frame instantiation of 50 un-instanced meshes causes a brief startup frame drop.
- **Verification Results:**
  - `pnpm install --frozen-lockfile`, `pnpm run typecheck`, `pnpm run build`: 0 errors.
  - `pnpm run test:physics`: 30 assertions passed on WebGPU and 30 on WebGL 2, plus production WASM check and WASM failure-handling check.
  - `pnpm run test:browser`: WebGPU (60 FPS, 0.10 ms physics step) and WebGL 2 (60 FPS, 0.20 ms physics step) passed.
  - `pnpm run test:sustained`: 60s run locked at 60 FPS (JS heap 18.3 -> 15.8 MB, delta -2.5 MB) and full 600s (10-minute) active stress run locked at 60 FPS across all 120 samples (`16.7 ms` avg frame time, `0.00–0.30 ms` physics step, JS heap `28.2 -> 17.6 MB`, delta `-10.6 MB`, stabilizing around `15.1–18.3 MB`).
- **Completion Criteria:** Desktop 60 Hz physics simulation and `< 3.0 ms` physics CPU step target met on the reference Intel Core i3-1005G1 laptop (`0.10–0.40 ms` normal, `<= 1.5 ms` under 50-box stress). Physical mobile-device benchmarks remain `[UNVERIFIED]`.

---

### Phase 5: Drivable Vehicle Simulation
- **Status:** `[VERIFIED]` (Desktop WebGPU/WebGL 2, 1280x720 & 762x428 viewports, simulated touch, and 600s sustained soak verified; physical mobile device testing `[UNVERIFIED]`)
- **Objective:** Implement a responsive, drivable 3D vehicle utilizing raycast suspension physics, steering mechanics, and enter/exit state transitions.
- **Prerequisites:** Phase 4 physics integration.
- **Completed Deliverables:**
  - `src/vehicles/` (`VehicleConfig.ts`, `VehicleTypes.ts`, `VehicleModel.ts`, `VehicleEntity.ts`, `RaycastSuspension.ts`, `VehicleController.ts`, `VehicleManager.ts`): Single compound-box (`lower` + `cabin`) dynamic chassis (`1,200 kg`, Havok unit-mass inertia `(1.52, 1.74, 0.58)`), original retro procedural coupe visuals, and 4-wheel raycast spring-damper suspension calibrated to world gravity `-14.0 m/s²` (`32,500 N/m` stiffness, `3,800 N·s/m` damping).
  - Driving dynamics: Throttle acceleration (to `20 m/s` / `72 km/h`), service braking, reverse, handbrake braking/turn stability, speed-tapered steering, traction-circle-bounded tire impulses, curb climbing, and obstacle collisions.
  - `src/environment/props/PropFactory.ts` & `src/physics/StaticColliderFactory.ts`: Added 30 static box colliders for major roadside props (`STREET_LAMP_INSTANCES`, `TREE_INSTANCES`, `PLANTER_INSTANCES`); total static colliders `52`.
  - `src/gameplay/ControlMode.ts` & `PlayerVehicleInteraction.ts`: Edge-triggered entry/exit (`F` / Gamepad `Y` / Touch `DRIVE`/`EXIT`), full capsule disposal on entry (`animatedCount -> 0`), walkable-ground + 4-offset `PhysicsShapeCapsule` `shapeProximity` sweep on exit (`<= 2.5 m/s`), and speed/blocked banners.
  - `src/camera/VehicleCamera.ts` & `src/ui/VehicleHUD.ts`: Speed-adaptive follow camera sharing `CameraProbe`, `km/h` speedometer, `D`/`N`/`R`/`HBK` gear, `4/4` wheel status, and mode-aware mobile driving controls in `VirtualJoystick.ts` + `PhysicsDebug.ts` (`F4` suspension rays, contact points, COM marker).
- **Technical Risks & Mitigations:** Calibrated Havok `MassProperties.inertia` per unit mass (`1 kg`) per `@babylonjs/havok` spec, preventing 1,200× rotational sluggishness; isolated prop/ramp corridors verified cleanly. Un-instanced `PhysicsDebug` / 50-box spawn and main chunk size (`1,816.14 kB`) remain tracked for later optimization; physical mobile hardware remains `[UNVERIFIED]`.
- **Verification Results:**
  - `pnpm install --frozen-lockfile`, `pnpm run typecheck`, `pnpm run build`: 0 errors (`1,816.14 kB` JS main chunk, `456.64 kB` gzip; `HavokPhysics-BqNY-4N9.wasm` `2,094.56 kB`).
  - `pnpm run test:browser`: Passed on WebGPU and WebGL 2 (`60/60 FPS`, `52 / 10 / 1`).
  - `pnpm run test:physics`: Passed on both backends (31 assertions each including roadside lamp post collider).
  - `pnpm run test:vehicle`: Passed (`75` assertions on WebGPU, `75` on WebGL 2 covering suspension, acceleration, reverse, handbrake, steering, 90° cornering, curbs, building/prop/crate collisions, airborne suspension, exit clearance fallback/refusal, held-`F` edge trigger, mobile driving controls, camera collision/scaling, `KeyR` reset, `F4` debug disposal, and scene recreate parity).
  - `pnpm run test:sustained`: 60s run (`762x428`) locked `60 FPS` (JS heap `24.0 -> 17.1 MB`, delta `-6.9 MB`) and 600s run (`1280x720`) maintained `59–60 FPS` across 120 samples (`0.00–0.40 ms` physics step, JS heap `24.1 -> 18.9 MB`, delta `-5.2 MB`).
- **Completion Criteria:** Met for single-vehicle desktop & simulated touch vertical slice; ready for Phase 6 planning upon user review.

---

### Phase 6: Ambient Traffic & Pedestrian AI
- **Status:** `[VERIFIED - DESKTOP]` (Desktop WebGPU/WebGL 2, `762x428` & `1280x720` multi-config benchmarks, and 600s sustained soak verified; physical mobile device testing `[UNVERIFIED]`)
- **Objective:** Populate the city grid with autonomous ambient vehicles conforming to right-hand road lanes and walking sidewalk pedestrians.
- **Prerequisites:** Phase 5 vehicle system.
- **Completed Deliverables:**
  - `src/navigation/` (`NavigationTypes.ts`, `RoadGraph.ts`, `RoadGraphBuilder.ts`, `SidewalkGraph.ts`): Directed right-hand `38`-node road graph (`3` spawns, `3` terminals, smooth Bezier intersection curves, ramp/prop clearance validation) and `24`-node connected sidewalk/crosswalk graph (`13` spawns) with building/prop footprints derived directly from scene presets.
  - `src/traffic/` (`TrafficConfig.ts`, `IntersectionController.ts`, `TrafficVehiclePool.ts`, `TrafficAgent.ts`, `TrafficManager.ts`): `12`-slot pre-allocated sedan pool (`5` default / `10` benchmark) using Havok `ANIMATED` colliders (`AMBIENT_TRAFFIC_MASK`), staggered forward Havok raycasts (`2` agents/substep) + geometric corridor obstacle braking, T-intersection & crosswalk yielding, deterministic spawn spacing, and `12s` non-player stall recovery.
  - `src/pedestrians/` (`PedestrianConfig.ts`, `PedestrianState.ts`, `PedestrianModel.ts`, `PedestrianPool.ts`, `PedestrianAgent.ts`, `PedestrianManager.ts`): `24`-slot pre-allocated articulated pedestrian pool (`10` default / `20` benchmark) using instanced shared clothing/skin meshes, `0.25m` radius `ANIMATED` capsule proxies (`NPC_MASK`), `0.18m` curb height transitions, crosswalk safety handshake, and obstacle/crowd/vehicle separation.
  - `src/simulation/AmbientSimulation.ts` & `src/ui/AmbientDebug.ts`: Fixed-substep coordinator and optional `F6` navigation debug overlay (`OFF` by default), plus Telemetry integration (`Traffic`, `Pedestrians`, `AI Sim` timings) and Task 006 review fixes (removed duplicate FPS row, horizontal idle velocity deadband eliminating `0.5–0.9 km/h` parked creep).
- **Technical Risks & Mitigations:** Kept full 4-wheel raycast suspension exclusively on the player car while using pooled kinematic `ANIMATED` proxies for ambient actors; pre-allocated 36 pool slots keep runtime `S/D/A` counts constant (`52 / 10 / 37` on foot, `52 / 10 / 36` driving) with zero GC churn during continuous recycles. Physical mobile testing remains `[UNVERIFIED]`.
- **Verification Results:**
  - `pnpm install --frozen-lockfile`, `pnpm run typecheck`, `pnpm run build`: 0 errors (`814` modules, `1,873.19 kB` main chunk, `471.17 kB` gzip).
  - `pnpm run test:browser`: Passed on WebGPU and WebGL 2 (`60/60 FPS`, `52 / 10 / 37`).
  - `pnpm run test:physics` & `pnpm run test:vehicle`: Passed on both backends (`75` vehicle assertions x 2, Havok WASM + `.error-card` verified).
  - `pnpm run test:traffic`: `14` assertions passed on WebGPU and `14` on WebGL 2 (lane following, obstacles, intersection conflict/expiry/release, player collision, `F6` toggle, pool/disposal parity).
  - `pnpm run test:pedestrians`: `10` assertions passed on WebGPU and `10` on WebGL 2 plus 12-run `762x428` & `1280x720` benchmark matrix (`0/0`, `5/10`, `10/20`) all at `60.0–60.4 FPS` (`<= 21.2 ms` warmed max, `0.20–0.30 ms` combined AI step).
  - `pnpm run test:sustained`: 60s (`60 FPS`, `28` recycles, `30.1 -> 23.2 MB`) and post-fix 600s (`1280x720`, `60 FPS` across every sample, `0.00–0.40 ms` AI step, `159` continuous traffic recycles, heap `24.2 -> 28.2 MB` within cyclic band).
- **Completion Criteria:** Exceeded `< 2.0 ms` AI target (`0.20–0.30 ms` measured at 10 vehicles / 20 pedestrians) with zero GC stutter; ready for Phase 7 review upon explicit user approval.

---

### Phase 7: Spatial World Streaming & LOD Management
- **Status:** `[VERIFIED - DESKTOP]` (Desktop WebGPU/WebGL 2, `762x428` & `1280x720`, GLB runtime asset reuse, and 600s open-world soak verified; Blender DCC, KTX2/Meshopt transcoding & physical mobile testing `[UNVERIFIED]`)
- **Objective:** Expand the urban environment beyond a single block into a connected multi-district city using 64m × 64m grid chunks with budgeted streaming, 3-tier LODs, coastal fog, runtime GLB loading, and chunk-aware navigation.
- **Prerequisites:** Phase 6 simulation systems.
- **Completed Deliverables:**
  - `src/world/` (`WorldConfig.ts`, `WorldTypes.ts`, `ChunkCoordinates.ts`, `WorldLayout.ts`, `ChunkDescriptor.ts`, `ChunkResourceRegistry.ts`, `WorldChunk.ts`, `ChunkFactory.ts`, `ChunkScheduler.ts`, `WorldBoundary.ts`, `ChunkManager.ts`, `WorldNavigation.ts`): `6 × 4` (`24`-block, `384m × 256m`) city streamed around active player/vehicle with radius-1 active ring (`<= 9` active), bounded cache (`<= 6` cached, `<= 15` resident), hysteresis retention, 2.0 ms frame-budgeted incremental scheduler with stale cancellation tokens & retry handling, LOD-independent Havok colliders, closed perimeter walls, immediate teleport/reset hydration, and stitched cross-chunk road/sidewalk navigation.
  - `src/rendering/` (`LODManager.ts`, `DistanceFog.ts`): 3 genuine geometric LOD levels (`LOD 0` `9,572` tris / `LOD 1` `1,332` tris / `LOD 2` `50` tris per baseline block) with distance hysteresis and `FOGMODE_LINEAR` fog (`135m..245m`).
  - `src/assets/` (`AssetRegistry.ts`, `AssetLoader.ts`) & `public/assets/props/coastal_kiosk.glb` (`7,560 bytes`, clean-room uncompressed glTF 2.0): `@babylonjs/loaders@9.35.0` ref-counted `AssetContainer` cache with in-flight deduplication and missing-asset failure recovery.
  - `src/ui/WorldDebug.ts` (`F7` chunk-border overlay), extended `Telemetry.ts`, legacy `?world=district` fixture retention, plus resolution of Task 007 review findings (shared `MaterialLibrary` `dispose(false, false)`, active-only Havok bodies for pooled ambient agents, pre-allocated zero-allocation metrics objects, and dynamic `F6` navigation debug reload).
- **Technical Risks & Mitigations:** Eliminated outer-ring eviction thrashing via deterministic cache-ring slot selection + retention bonus (`retainBonusSq = 16000`), and split `ChunkFactory` terrain/LOD/prop slices so steady streaming stays `0.00–0.50 ms` per frame (vs `2.0 ms` target). KTX2 (`KHR_texture_basisu`) and Meshopt (`EXT_meshopt_compression`) transcoding remains `[UNVERIFIED]` as Blender is absent from workstation PATH.
- **Verification Results:**
  - `pnpm install --frozen-lockfile`, `pnpm run typecheck`, `pnpm run build`: 0 errors (`956` modules, `1,593.09 kB` main chunk, `388.68 kB` gzip).
  - `pnpm run test:world`: `13` assertions passed on WebGPU and `13` on WebGL 2, production GLB `7,560 bytes` HTTP verified, plus 4 open-world benchmarks (`59.7–60.6 FPS`, `16.50–16.76 ms` avg, `19.0–20.3 ms` p95, `52.4–89.6 MB` JS heap).
  - `pnpm run test:browser` (`60 FPS` settled WebGPU/WebGL 2), `pnpm run test:physics`, `pnpm run test:vehicle`, `pnpm run test:traffic` (`14/14` x 2), `pnpm run test:pedestrians` (`10/10` x 2 + 12 benchmarks `59.9–60.2 FPS`) all passed cleanly.
  - `pnpm run test:sustained`: 60s (`60 FPS`, `0.00–0.20 ms` steady streaming, `65.5 -> 75.0 MB` heap) and 600s (`1280x720`, `60 FPS`, `393 loads / 378 unloads`, `58.6 -> 60.5 MB` `+1.9 MB` heap).
- **Completion Criteria:** Met for desktop multi-block streaming & LOD prototype; ready for Phase 8 review upon explicit user approval.

---

### Phase 8: Missions, Interactions & Game Objectives
- **Status:** `[VERIFIED - DESKTOP]` (Task 008 Hardening Gate + Phase 8 desktop WebGPU/WebGL 2, `762x428` & `1280x720`, 3 full mission playthroughs, and 600s soak verified; `< 900 MB` total process budget, Blender/KTX2/Meshopt & physical mobile testing `[UNVERIFIED]`)
- **Objective:** Build an event-driven mission system with checkpoints, delivery runs, interactive NPCs, navigation minimap/compass, persistent credit progression, and responsive UX.
- **Prerequisites:** Phase 7 world streaming & Task 008 Hardening Gate (`drivingUrgentFlushes === 0`, uninterrupted 6-block driving verified, synchronized Telemetry/VehicleHUD speeds, `World Debug: OFF/ON (F7)`, `WASM Heap` telemetry instrumentation).
- **Completed Deliverables:**
  - `src/missions/` (`MissionTypes.ts`, `MissionEvents.ts`, `MissionRegistry.ts`, `MissionManager.ts`, `CoastalDelivery.ts`, `AgainstTheClock.ts`, `NeighborhoodContact.ts`): strict finite-state machine (`AVAILABLE`, `ACTIVE`, `COMPLETED`, `FAILED`, `CANCELLED`), single-active-mission guard, recursion-guarded `MissionEventEmitter` with `clear()`, simulation-clock countdown timer paused cleanly during blocking dialogue/suspension, and three original missions (`+250 CR`, `75s` `+400 CR`, `+300 CR`).
  - `src/interactions/` (`InteractionTypes.ts`, `CheckpointTrigger.ts`, `MissionContact.ts`, `MissionMarkerVisual.ts`, `InteractionManager.ts`): swept XZ segment-to-circle overlap (`CheckpointTrigger`) eliminating high-speed checkpoint tunneling, persistent chunk-aware contact NPCs (`Leo`, `Tess`, `Mira`, `Evan`), edge-triggered `[E]` / `ACT` interaction arbiter, and delivery speed verification (`<= 2.0 m/s`).
  - `src/navigation/ObjectiveNavigation.ts`: chunk-unloaded-safe 24-block avenue-lattice BFS router & straight-line compass bearing computing guidance without triggering chunk loads.
  - `src/progression/ProgressionState.ts`: schema-versioned `localStorage` persistence (`vice_city_progression_v1`), `runToken` reward deduplication, `100%` first-completion / `50%` replay credit cap, and zero PII.
  - `src/ui/` (`MissionHUD.ts`, `ObjectiveCompass.ts`, `Minimap.ts`, `DialoguePanel.ts`, `MissionDebug.ts` `F8`, mobile `ACT` integration in `VirtualJoystick.ts`): pre-cached `144×144` Canvas 2D minimap with zoom toggle, blocking dialogue modal freezing player/vehicle controls, responsive `< 900px` top-right minimap / collapsed Dev UI layout, and `[H]` / `[K]` shortcuts.
  - Hardened `src/world/ChunkManager.ts` with periodic `WebGPUCacheBindGroups.ResetCache()` pruning on chunk unload, eliminating Babylon WebGPU static bind-group cache accumulation during 600s streaming soaks.
- **Technical Risks & Mitigations:** Swept XZ segment triggers prevent high-speed driving tunneling across checkpoints; world-lattice BFS prevents unloaded destination chunks from triggering spurious `ChunkManager` hydrations; contact NPCs & objective beacons attach/detach cleanly across chunk unload boundaries while active `MissionManager` state survives `chunk_0_0` unloads intact.
- **Verification Results:**
  - `pnpm install --frozen-lockfile`, `pnpm run typecheck`, `pnpm run build`: 0 errors (`973` modules, `1,647.58 kB` main JS chunk, `403.16 kB` gzip).
  - `pnpm run test:missions`: `9` assertions passed on WebGPU and `9` on WebGL 2 (dialogue input freeze, accept/decline, single-active lock, reward dedup, Playthroughs 1–3 continuous walk/drive completion, timeout fail & restart, wrong-contact rejection, chunk-unload state survival, `F8` toggle, and dispose listener/body parity) + 5 multi-viewport benchmarks (`57.9–59.6 FPS`, `0.00–0.10 ms` mission step, `16.1 MB` WASM heap, `54.0–83.2 MB` JS heap) + visual inspection of 8 captured mission screenshots (`screenshots/mission-*.png`).
  - Full post-edit regression suite: `test:world` (`13` x 2 + uninterrupted 6-block steering drive `312.5 m` with `drivingUrgentFlushes: 0` + 4 benchmarks `58.5–60.5 FPS`), `test:traffic` (`14/14` x 2), `test:pedestrians` (`10/10` x 2), `test:vehicle` (`75/75` x 2), `test:physics`, and `test:browser` all passed.
  - `pnpm run test:sustained`: 60s (`60 FPS`, `9/24` blocks, `48` unloads, `2` mission wins / `600 CR`, post-GC JS heap `38.7 -> 47.9 MB` `+9.2 MB`) and 600s (`1280x720`, `59–60 FPS`, `502 loads / 487 unloads`, `19` mission wins / `4,000 CR`, post-GC live JS heap `38.0 -> 51.4 MB` `+13.4 MB`, `16.1 MB` WASM heap, `0` listener leaks).
- **Completion Criteria:** Exceeded 3 playable missions, gameplay HUD/Minimap/Compass/Dialogue UI, sustained leak stability, and Task 008 hardening gate; ready for Phase 9 review upon explicit user approval.

---

### Phase 9: Atmospheric Graphics & Advanced Optimization
- **Status:** `[VERIFIED - DESKTOP]` (600s Day & 600s Night soak `58–60 FPS`, dual-backend `test:graphics`, offline KTX2/Meshopt decoding, `20.24 MB` dist with maps / `6.65 MB` without maps; Blender DCC export `[BLOCKED]`/`[UNVERIFIED]`; physical mobile hardware & OS multi-process `< 900 MB` budget `[UNVERIFIED]`)
- **Objective:** Polish visual immersion through dynamic day/night cycles, retro-coastal lighting & sky atmosphere, real offline KTX2/Meshopt asset decompression, shadow/bloom tiering, user settings UI, and adaptive resolution scaling.
- **Prerequisites:** Phase 8 gameplay systems.
- **Implemented & Verified Deliverables:**
  - `DayNightCycle.ts`, `AtmosphereController.ts`, and `SkySystem.ts`: 24-hour solar arc, smooth twilight interpolation, unlit 64px LUT sky dome (`emissiveColor = Color3.Black()`), solar disc tracking (`camera.maxZ = 750.0`), and horizon haze fog.
  - `LightingManager.ts` & `ShadowManager.ts`: Invariant-enabled pooled streetlamp `PointLight` slots (`L<=4`, modulating intensity instead of `.setEnabled()` to prevent WebGPU shader stalls), toggleable vehicle headlights (`[L]`), neon storefront emissives, chunk-cutoff standard PCF (`balanced`, `1024px`, `58` casters at spawn) and CSM (`high`, `1536px`) shadows, plus `WebGPUCacheBindGroups.ResetCache()` cleanup.
  - `CompressedAssetConfig.ts`, `AssetLoader.ts`, `scripts/setup-decoders.mjs`, & `scripts/generate-glb-assets.mjs`: Local offline `/decoders/` bundle (`697.6 KB` zero CDN), genuine `EXT_meshopt_compression` (`coastal_planter_meshopt.glb`, `4,212 B`) and `KHR_texture_basisu` UASTC KTX2 (`coastal_signage_ktx2.glb`, `9,088 B` + `coastal_signage.ktx2`, `4,256 B`) asset streaming.
  - `AdaptiveQualityController.ts`, `PostProcessManager.ts`, `LODManager.ts`, `GraphicsSettings.ts` (`[G]`), & `GraphicsDebug.ts` (`[F9]`): Cooldown-guarded hysteresis resolution scaling, `high`-only Bloom, persistent `vice_city_graphics_v1` modal with input freeze and mobile parity.
- **Verification Results (2026-12-05, Post-Final-Edit):**
  - `pnpm run test:graphics`: WebGPU + WebGL 2 core suite, offline KTX2/Meshopt loading (`0` external requests, `0` console errors), 21 `screenshots/gfx-*.png` captures, and 10-config benchmark matrix (`Low` WebGPU/WebGL2 `60 FPS`, `Night Balanced` WebGPU `58.8 FPS`, `Night Stress` `57.6 FPS`, `WebGL 2 Day/Night Balanced` `59.5–60 FPS`, `Mobile 390x844 Balanced` `60.1 FPS`; `Day Balanced` WebGPU burst `43 FPS`, `High` CSM+Bloom `40.6 FPS`, `1080p` `29.9 FPS`).
  - `pnpm run test:sustained` (`1280×720`): 600s Day (`58–60 FPS` steady, `511` loads / `504` unloads, `24` missions / `5000 CR`, Post-GC heap `66.1 -> 59.2 MB`, `-6.9 MB` delta); 600s Night (`L:4` lights, `59–61 FPS` steady, `513` loads / `501` unloads, `25` missions / `5200 CR`, Post-GC heap `67.2 -> 65.8 MB`, `-1.4 MB` delta); 60s Day-to-Night Cycle (`59–60 FPS` steady, Post-GC `+3.2 MB`).
  - Phase 1–8 regression gates (`test:browser`, `test:physics`, `test:vehicle`, `test:traffic`, `test:pedestrians`, `test:world`, `test:missions`) all exited `0`; `dist/` bundle `20.24 MB` with `.map` / `6.65 MB` without `.map` (`< 25 MB` target).
- **Completion Criteria:** Desktop milestone `[VERIFIED - DESKTOP]`; ready for Phase 10 only after formal user approval and Blender DCC / physical device verification scope decisions.

---

### Phase 10: Content Polish, Release Packaging & Distribution
- **Status:** `[NOT_STARTED]`
- **Objective:** Package the engine and vertical slice for public web deployment with cross-device audio, persistence, and automated CI.
- **Prerequisites:** Phase 9 graphical optimization.
- **Expected Deliverables:**
  - Complete Web Audio implementation (engine audio, ambient city noise, original music).
  - IndexedDB save/load system for progress persistence.
  - Mobile touch polish and full-screen PWA support.
  - GitHub Actions CI pipeline running typecheck, build, and automated tests.
  - Production deployment to static web hosting (e.g., Cloudflare Pages / Vercel).
- **Technical Risks:** Audio autoplay blocking on mobile Safari; storage quota restrictions.
- **Verification Method:** Clean run on live URL across desktop (Windows, Mac, Linux) and mobile (iPhone, Android).
- **Completion Criteria:** Publicly accessible URL loading under 5 seconds with zero external dependencies.
