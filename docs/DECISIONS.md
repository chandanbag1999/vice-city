# Architecture Decision Records (ADRs) — Vice-City Engine

> **Document Type:** Architectural Decision Records (ADRs)  
> **Status:** Authoritative Decision Log  
> **Repository Location:** `/docs/DECISIONS.md`  
> **Last Verified Date:** 2026-12-05  

---

## Index of Architectural Decisions

- [ADR-001: Selection of Babylon.js as Core 3D Web Engine](#adr-001-selection-of-babylonjs-as-core-3d-web-engine)
- [ADR-002: Dual Rendering Backend: WebGPU Primary with WebGL 2 Fallback](#adr-002-dual-rendering-backend-webgpu-primary-with-webgl-2-fallback)
- [ADR-003: Selection of Havok Physics V2 via `@babylonjs/havok`](#adr-003-selection-of-havok-physics-v2-via-babylonjshavok)
- [ADR-004: Build Toolchain: Vite with Strict TypeScript](#adr-004-build-toolchain-vite-with-strict-typescript)
- [ADR-005: 3D Asset Standard: glTF 2.0 / GLB with KTX2 Basis Universal & Meshopt](#adr-005-3d-asset-standard-gltf-20--glb-with-ktx2-basis-universal--meshopt)
- [ADR-006: Lightweight Composition Architecture over Monolithic ECS](#adr-006-lightweight-composition-architecture-over-monolithic-ecs)
- [ADR-007: Raycast Suspension Architecture for Vehicles](#adr-007-raycast-suspension-architecture-for-vehicles)
- [ADR-008: Progressive Touch & Gamepad Input Abstraction Layer](#adr-008-progressive-touch--gamepad-input-abstraction-layer)
- [ADR-009: Target Hardware Baseline (Lenovo IdeaPad Slim 3i & Mobile Baseline)](#adr-009-target-hardware-baseline-lenovo-ideapad-slim-3i--mobile-baseline)
- [ADR-010: Persistent AI Memory Protocol via AGENTS.md and brain.md](#adr-010-persistent-ai-memory-protocol-via-agentsmd-and-brainmd)
- [ADR-011: Havok PhysicsCharacterController with Vertical Curb Step-Assist & Volumetric CameraProbe](#adr-011-havok-physicscharactercontroller-with-vertical-curb-step-assist--volumetric-cameraprobe)
- [ADR-012: Calibrated 4-Wheel Raycast Suspension & Capsule-Swapped Vehicle Interaction](#adr-012-calibrated-4-wheel-raycast-suspension--capsule-swapped-vehicle-interaction)
- [ADR-013: Pooled Kinematic Ambient Traffic, Sidewalk Pedestrians & Crosswalk Right-of-Way Coordination (Phase 6)](#adr-013-pooled-kinematic-ambient-traffic-sidewalk-pedestrians--crosswalk-right-of-way-coordination-phase-6)
- [ADR-014: Budgeted 64m Spatial Chunk Streaming, 3-Tier Visual LOD & Shared Resource Ownership (Phase 7)](#adr-014-budgeted-64m-spatial-chunk-streaming-3-tier-visual-lod--shared-resource-ownership-phase-7)

---

### ADR-001: Selection of Babylon.js as Core 3D Web Engine

- **Date:** 2026-11-04
- **Status:** `[VERIFIED]` / Accepted
- **Context:** An ambitious open-world 3D browser game requires a robust rendering engine, mature scene graph, WebGPU support, complete physics integration, glTF loaders, and active maintenance.
- **Options Considered:**
  1. *Babylon.js:* Comprehensive full-featured 3D web engine backed by Microsoft, native WebGPU, built-in Havok V2 plugin.
  2. *Three.js:* Popular rendering library, but lacks built-in physics abstraction, character controller, and requires stitching multiple third-party libraries.
  3. *PlayCanvas:* High quality, but engine/editor coupling and licensing complexities make standalone local TypeScript development less seamless.
- **Decision:** Select Babylon.js (`@babylonjs/core`) as the core 3D engine.
- **Rationale:** Babylon.js provides complete out-of-the-box infrastructure for WebGPU/WebGL 2 dual-backend rendering, Havok physics integration, glTF 2.0 extensions (KTX2/Meshopt), and modular ES6 tree-shaking under the Apache 2.0 license.
- **Advantages:** Single unified ecosystem; first-class WebGPU support; native Havok plugin.
- **Disadvantages:** Monolithic namespace if not importing granular ES6 paths; larger raw download size than bare Three.js.
- **Consequences:** All scene graph, mesh, material, and camera logic must adhere strictly to Babylon.js conventions.
- **Supporting Evidence:** [Babylon.js Official Documentation](https://doc.babylonjs.com/)

---

### ADR-002: Dual Rendering Backend: WebGPU Primary with WebGL 2 Fallback

- **Date:** 2026-11-04
- **Status:** `[VERIFIED]` / Accepted
- **Context:** WebGPU provides modern low-overhead rendering and compute capabilities, but is not yet available on 100% of devices (e.g., Linux configurations, older iOS/Android devices).
- **Options Considered:**
  1. *WebGPU Only:* Limits user reach, fails on older mobile devices.
  2. *WebGL 2 Only:* Misses substantial performance benefits of compute shaders, low CPU driver overhead, and modern graphics pipelines.
  3. *Dual Backend (WebGPU Primary + WebGL 2 Fallback):* Delivers next-gen performance to modern browsers while preserving universal accessibility.
- **Decision:** Use custom `EngineFactory.create(canvas, options)` (`src/core/EngineFactory.ts`) to initialize WebGPU if supported, clean up partial resources on initialization failure, and automatically fall back to WebGL 2 with strict context verification (`webGLVersion >= 2`).
- **Rationale:** Delivers optimal performance to modern clients without excluding users on WebGL 2 devices.
- **Advantages:** Broadest possible audience reach; future-proof rendering architecture.
- **Disadvantages:** Shaders and rendering pipelines must maintain compatibility with WebGL 2 limitations (avoiding WebGPU-exclusive features unless wrapped in feature guards).
- **Consequences:** All graphics features must be verified on both WebGPU and WebGL 2 backends.
- **Supporting Evidence:** [Babylon.js EngineFactory Documentation](https://doc.babylonjs.com/)

---

### ADR-003: Selection of Havok Physics V2 via `@babylonjs/havok`

- **Date:** 2026-11-04
- **Status:** `[VERIFIED]` / Accepted
- **Context:** An open-world action game demands reliable rigid-body physics, vehicle suspension simulation, and responsive character collision without glitching through terrain.
- **Options Considered:**
  1. *Cannon.js / Cannon-es:* Outdated, slow, lacks modern continuous collision detection (CCD), unsuited for complex urban environments.
  2. *Ammo.js (Bullet port):* Heavy, complex memory management, legacy architecture.
  3. *Havok Physics V2 (`@babylonjs/havok`):* Production AAA physics solver compiled to WASM, officially integrated into Babylon.js, distributed under MIT license.
- **Decision:** Select Havok Physics V2 via `@babylonjs/havok`.
- **Rationale:** Havok provides superior performance, sub-step stability, native `PhysicsCharacterController`, and reliable collision filtering.
- **Advantages:** High speed WASM execution, zero-jitter character-slope handling, permissive MIT license.
- **Disadvantages:** Requires asynchronous WASM loading during engine startup; running WASM physics on a 2-core CPU requires strict body sleep optimization.
- **Consequences:** Build toolchain must handle `.wasm` binary serving properly.
- **Supporting Evidence:** [Havok npm package](https://www.npmjs.com/package/@babylonjs/havok) & [BabylonJS/havok GitHub](https://github.com/BabylonJS/havok) (MIT License verified).

---

### ADR-004: Build Toolchain: Vite with Strict TypeScript

- **Date:** 2026-11-04
- **Status:** `[VERIFIED]` / Accepted
- **Context:** Fast development feedback loops and strict type verification are vital when engineering a multi-subsystem game engine.
- **Options Considered:**
  1. *Webpack:* Slower cold starts, complex configuration.
  2. *Vite:* Native ESM in dev, instant HMR, Rollup production bundling, low memory overhead.
- **Decision:** Use Vite with strict TypeScript configuration (`noImplicitAny`, `strictNullChecks`).
- **Rationale:** Vite's development server starts instantly and uses minimal CPU/memory, critical for the reference laptop (8 GB RAM).
- **Advantages:** Sub-second HMR updates; clean static asset handling.
- **Disadvantages:** Requires explicit plugin setup for WebAssembly top-level imports.
- **Consequences:** All modules must be authored as clean ES modules.
- **Supporting Evidence:** [Vite Documentation](https://vite.dev/)

---

### ADR-005: 3D Asset Standard: glTF 2.0 / GLB with KTX2 Basis Universal & Meshopt

- **Date:** 2026-11-04
- **Status:** `[VERIFIED]` / Accepted
- **Context:** Open-world games require vast quantities of textures and geometry. Raw PNG/JPG textures consume hundreds of megabytes of GPU VRAM when decompressed.
- **Options Considered:**
  1. *Raw PNG/JPG + uncompressed glTF:* Rapidly exceeds browser tab memory and GPU fill limits.
  2. *Draco compression:* Excellent geometry compression, but high CPU decompression cost on mobile/budget CPUs.
  3. *glTF 2.0 / GLB with KTX2 (Basis Universal) & Meshopt:* Textures stay compressed in GPU memory (ASTC, BC7, ETC2); Meshopt decodes geometry with near-zero CPU overhead.
- **Decision:** Standardize on glTF 2.0 Binary (`.glb`) with `KHR_texture_basisu` (KTX2) and `EXT_meshopt_compression`.
- **Rationale:** Reduces download size by 60–80% and slashes runtime VRAM footprint by 75%.
- **Advantages:** Fast loading, low memory consumption on integrated GPUs.
- **Disadvantages:** Requires preprocessing assets with `gltfpack` or `glTF-Transform` during content authoring.
- **Consequences:** All production models must pass asset validation before inclusion.
- **Supporting Evidence:** [Khronos glTF Specification](https://www.khronos.org/gltf/) & [meshoptimizer](https://meshoptimizer.org/)

---

### ADR-006: Lightweight Composition Architecture over Monolithic ECS

- **Date:** 2026-11-04
- **Status:** `[VERIFIED]` / Accepted (Implemented & Benchmarked in Phase 5 via ADR-012)
- **Context:** Evaluating whether to introduce a heavy external Entity-Component-System (ECS) framework (e.g., bitECS, Miniplex) versus lightweight object composition.
- **Options Considered:**
  1. *Full Pure ECS (bitECS / archetypes):* Maximum theoretical iteration speed for millions of simple particles, but high mental overhead, difficult integration with Babylon's object-oriented scene graph, and unnecessary for a single-player urban sandbox with ~50 active entities.
  2. *Lightweight Service & Composition Architecture:* Decoupled services (`InputService`, `PhysicsManager`, `WorldManager`) managing cohesive entities implementing `IGameEntity`.
- **Decision:** Adopt lightweight service and composition architecture.
- **Rationale:** Keeps codebase readable, maintainable, and aligned with Babylon's native scene graph while eliminating unnecessary abstractions.
- **Advantages:** Fast development, zero external ECS dependencies, straightforward debugging.
- **Disadvantages:** Less suited for simulating tens of thousands of simultaneous agents (mitigated by spatial pooling).
- **Consequences:** All entity logic follows uniform lifecycle methods (`update()`, `dispose()`).
- **Supporting Evidence:** Babylon.js architectural design patterns.

---

### ADR-007: Raycast Suspension Architecture for Vehicles

- **Date:** 2026-11-04
- **Status:** `[VERIFIED]` / Accepted (Implemented & Benchmarked in Phase 5 via ADR-012)
- **Context:** Open-world vehicle simulation requires responsive driving physics, drifting, and obstacle collisions.
- **Options Considered:**
  1. *Full Rigid Body Multi-Joint Rig (6DoF Havok Joints):* Physically realistic, but computationally intensive (4 extra rigid bodies and 4 complex constraints per car), prone to solver instability at high speed.
  2. *Raycast Vehicle Model:* Single chassis rigid body with 4 downward raycasts simulating spring/damper compression and lateral tire friction.
- **Decision:** Implement a Raycast Suspension Vehicle System.
- **Rationale:** Drastically lower CPU overhead (only 4 ray queries per vehicle frame), proven stability in arcade and open-world games, easily tunable handling characteristics.
- **Advantages:** Rock-solid stability; negligible CPU footprint; easily supports 10+ active traffic vehicles on 2-core CPUs.
- **Disadvantages:** Wheels are visual meshes positioned via ray hits rather than physical colliders (acceptable for open-world games).
- **Consequences:** Vehicle chassis must use a simplified box or convex hull collision body.
- **Supporting Evidence:** Industry-standard arcade vehicle physics architecture.

---

### ADR-008: Progressive Touch & Gamepad Input Abstraction Layer

- **Date:** 2026-11-04
- **Status:** `[VERIFIED]` / Accepted (Implemented & Benchmarked in Phase 5 via ADR-012)
- **Context:** The game must be fully playable across desktop (keyboard/mouse) and mobile (touchscreens).
- **Decision:** Create an `InputService` that aggregates hardware inputs into normalized analog axes and discrete action booleans.
- **Rationale:** Eliminates device-specific branching inside gameplay systems (locomotion, driving, camera).
- **Advantages:** Seamless touch and gamepad support without polluting player/vehicle code.
- **Disadvantages:** Requires maintaining a virtual touch UI overlay.
- **Consequences:** All future mechanics must define an abstract action in `InputService`.

---

### ADR-009: Target Hardware Baseline (Lenovo IdeaPad Slim 3i & Mobile Baseline)

- **Date:** 2026-11-04
- **Status:** `[VERIFIED]` / Accepted (Baseline Machine Verified; Performance Budgets `[PROPOSED]`)
- **Context:** Establishing the engineering baseline for resource budgets, draw-call limits, and performance profiling.
- **Decision:** Design explicitly for a primary reference workstation: Lenovo IdeaPad Slim 3i (Intel Core i3-1005G1, 2C/4T, 8 GB RAM, Intel UHD G1, Windows 11) and mid-tier mobile devices.
- **Rationale:** If the engine maintains 60 FPS on this budget machine, it will run effortlessly on high-end gaming rigs and modern phones.
- **Consequences:** Initial planning budget hypotheses: targeting < 150 draw calls `[PROPOSED]`, sub-1.0 GB active tab memory `[PROPOSED]`, aggressive instancing, and no uncompressed textures. All budget numbers remain hypotheses until empirically measured.

---

### ADR-010: Persistent AI Memory Protocol via AGENTS.md and brain.md

- **Date:** 2026-11-04
- **Status:** `[VERIFIED]` / Accepted
- **Context:** Long-term development with AI coding agents suffers from context loss, hallucinations, and unverified implementation claims across sessions.
- **Decision:** Implement a mandatory AI operating protocol via root `AGENTS.md` and a central memory index `brain.md`.
- **Rationale:** Forces every AI session to read project memory, check disk reality, verify tests, and document progress before and after modifying code.
- **Advantages:** Absolute consistency across sessions; zero hallucinated progress; total project transparency.
- **Consequences:** All AI agents must follow the 8-step startup protocol and 4-step wrap-up protocol.

---

### ADR-011: Havok PhysicsCharacterController with Vertical Curb Step-Assist & Volumetric CameraProbe

- **Date:** 2026-12-02
- **Status:** `[VERIFIED]` / Accepted (Resolves UQ-001)
- **Context:** Phase 4 required replacing the temporary raycast character controller and single-ray camera probe with a robust Havok Physics V2 foundation capable of climbing 0.18m vertical curbs, traversing the 30° test ramp, pushing dynamic rigid bodies, and preventing camera clipping after position damping.
- **Options Considered:**
  1. *Pure Custom Swept-Capsule Controller:* Full manual manifold solver without using Babylon's `PhysicsCharacterController`, duplicating contact resolution and dynamic pushing logic.
  2. *Babylon `PhysicsCharacterController` + Targeted `CharacterStep` Assist:* Uses Babylon's Havok-backed capsule controller for ground support, slope rejection (`maxSlopeCosine`), wall sliding, and dynamic body impulses, paired with a small vertical-only capsule-sweep assist (`CharacterStep`) when native short sweeps reject rounded curb-edge normals.
- **Decision:** Adopt `PhysicsCharacterController` (`height: 1.80m`, `radius: 0.25m`, `maxStepHeight: 0.25m`) with `CharacterStep` for vertical curbs, `StaticColliderFactory` for explicit box collider registration, `PhysicsManager` fixed 60 Hz stepping (`scene.physicsEnabled = false`), and `CameraProbe` (`0.25m` sphere `shapeCast` applied before and after damping).
- **Consequences:**
  - `HavokPlugin.shapeCast` in Babylon 9.35.0 populates `hit.body` reliably even when `hit.shape` is `undefined`; step validation inspects `hit.shape ?? hit.body?.shape`.
  - `PlayerController` tracks `isJumping` explicitly so upward slope velocity on the 30° ramp never causes false ungrounding frames.
  - Native `PhysicsCharacterController` and `HavokPlugin.shapeCast` allocate transient objects internally; application code reuses scratch state without claiming zero engine-internal allocations.

---

### ADR-012: Calibrated 4-Wheel Raycast Suspension & Capsule-Swapped Vehicle Interaction

- **Date:** 2026-12-03
- **Status:** `[VERIFIED]` / Accepted (Resolves UQ-002)
- **Context:** Phase 5 required a drivable passenger vehicle capable of smooth driving, braking, reversing, handbrake turns, curb traversal, obstacle collision, safe player enter/exit transitions, and low CPU cost on the 2-core Intel Core i3-1005G1 target hardware without premature Phase 6 traffic simulation.
- **Options Considered:**
  1. *Multi-Body Havok 6DoF / Wheel-Hinge Rig:* Five rigid bodies and four motorized constraint joints per vehicle; higher CPU overhead, constraint tuning complexity, and tire tunneling risk over 0.18m vertical curbs.
  2. *Single-Body Compound Chassis + 4-Wheel Raycast Suspension:* One dynamic `PhysicsBody` (`PhysicsShapeContainer` with lower body + upper cabin `PhysicsShapeBox` colliders) supported by 4 per-substep `PhysicsEngine.raycastToRef` probes against `VEHICLE_SUSPENSION_MASK` (`CollisionLayers.world | CollisionLayers.dynamic`).
- **Decision:** Adopt single-body compound chassis (`1,200 kg`, unit-mass inertia `(1.52, 1.74, 0.58)` per Havok's `MassProperties` "Inertia for mass of 1" convention -> effective `(1824, 2088, 696) kg·m²`) paired with 4-wheel raycast spring-damper suspension calibrated to world gravity `-14.0 m/s²` (`32,500 N/m` stiffness, `3,800 N·s/m` damping), bounded drive/brake/traction-circle tire impulses, dedicated `VehicleCamera` sharing `CameraProbe`, edge-triggered `PlayerVehicleInteraction` (disposing `PhysicsCharacterController` while driving and sweeping full-capsule `shapeProximity` across 4 candidate exit offsets on exit), and static box colliders on 30 major roadside props (`STREET_LAMP_INSTANCES`, `TREE_INSTANCES`, `PLANTER_INSTANCES`).
- **Consequences:**
  - Havok `HP_Body_SetMassProperties` multiplies `inertia` by `mass`; unit-mass inertia values prevent 1,200× rotational sluggishness and must be respected for all future dynamic vehicles.
  - Roadside streetlamp poles, trees, and planters now collide solidly with both the player and vehicles; decorative benches, bins, signs, and awnings remain non-collidable until needed.
  - Suspension rays add 4 raycasts + impulse calculations (`~0.10–0.40 ms` CPU time alongside Havok step) per vehicle, giving clear headroom for Phase 6 pooled ambient traffic (~10–12 vehicles).

---

### ADR-013: Pooled Kinematic Ambient Traffic, Sidewalk Pedestrians & Crosswalk Right-of-Way Coordination (Phase 6)

- **Date:** 2026-12-03
- **Status:** `[VERIFIED]` / Accepted (Desktop Verified; Physical Mobile `[UNVERIFIED]`)
- **Context:** Phase 6 needed living right-hand street traffic and sidewalk pedestrians inside the compact 1-block district on the 2-core Intel Core i3-1005G1 target hardware without multiplying 4-wheel dynamic Havok suspension cost or triggering GC frame spikes.
- **Options Considered:**
  1. *Full Dynamic 4-Wheel Suspension per Ambient Car + Unpooled Spawn/Dispose:* Running 10–12 full raycast-suspension dynamic bodies continuously (~48 extra raycasts/substep plus dynamic impulse jitter) and allocating/disposing meshes/bodies per spawn.
  2. *Pooled Kinematic Waypoint Traffic + Pooled Kinematic Capsule Pedestrians:* Keep full 4-wheel Havok raycast suspension strictly for the player vehicle; pre-allocate fixed Havok `ANIMATED` (`PhysicsPrestepType.ACTION`) pools (`12` traffic sedans, `24` pedestrians) driven by directed right-hand road (`38` nodes) and sidewalk (`24` nodes + `3` crosswalks) graphs, central `IntersectionController`, geometric corridor spacing + staggered Havok raycasts (`2` agents/substep), and deterministic seedable recycling.
- **Decision:** Adopt pre-allocated pooled `ANIMATED` kinematic simulation (`src/navigation/`, `src/traffic/`, `src/pedestrians/`, `src/simulation/AmbientSimulation.ts`) with `AMBIENT_TRAFFIC_MASK` / `NPC_MASK` collision proxies so the player and player vehicle physically collide with NPCs and traffic while static-world clearance is enforced by graph/footprint navigation.
- **Consequences:**
  - Pre-allocating the 36 pooled `ANIMATED` Havok bodies (`12` traffic + `24` peds) stabilizes runtime body counts at `52 static / 10 dynamic / 37 animated` (`36` when driving) with zero runtime body/mesh allocations during gameplay recycles (`0.20–0.30 ms` combined AI CPU step at `10` cars / `20` peds).
  - Compact single-block lane length constrains safe simultaneous vehicle population; `default (5/10)` and `benchmark (10/20)` enforce `3.6m` cross-lane / `7.5m` same-lane spawn clearances, avoiding opposing-lane overlaps.
  - NPC vehicles and pedestrians do not self-destruct or react with ragdoll physics yet (deferred cleanly to future combat/chaos phases).

---

### ADR-014: Budgeted 64m Spatial Chunk Streaming, 3-Tier Visual LOD & Shared Resource Ownership (Phase 7)

- **Date:** 2026-12-05
- **Status:** `[VERIFIED - DESKTOP]` / Accepted (Physical Mobile & Blender/KTX2/Meshopt `[UNVERIFIED]`)
- **Context:** Phase 7 needed to expand the single-block urban district into a connected `6 × 4` (`24`-block, `384m × 256m`) city while preserving 60 FPS, tight JS/VRAM footprint on the 2-core Intel Core i3-1005G1 laptop, continuous Havok physics across chunk boundaries, and existing Phase 2–6 test fixtures.
- **Options Considered:**
  1. *Unbounded Async Prefetch + LOD-Coupled Colliders + Per-Chunk Materials:* Preloading every chunk in a 5×5 ring unconditionally, cloning PBR materials per chunk (`dispose(false, true)`), and toggling Havok static colliders with visual LOD switches.
  2. *Budgeted Sliced Streaming, Shared `ChunkResourceRegistry`, LOD-Independent Colliders & Cache-Ring Retention:* Keep a bounded active zone (`cheb <= 1`, max `9` active) plus top-K hysteresis-retained outer cache (`<= 6` cached -> `<= 15` resident total), build chunk colliders and LOD 0/1/2 roots in `ChunkFactory` slices capped by a `2.0 ms` `ChunkScheduler` budget, centralize shared `MaterialLibrary` and ref-counted `@babylonjs/loaders@9.35.0` GLB containers in `ChunkResourceRegistry` (`dispose(false, false)` on chunk unload), decouple Havok static colliders (`Chunk.colliders`) completely from visual `LODManager` switching, stitch road/sidewalk graphs dynamically (`WorldNavigation`), and maintain `?world=district` for Phase 2–6 single-block assertions.
- **Decision:** Adopt budgeted 64m sliced spatial streaming (`src/world/`, `src/rendering/`, `src/assets/`), lazy active-only Havok bodies on pooled ambient agents (resolving Task 007 dormant body waste), and coastal `FOGMODE_LINEAR` fog (`135m..245m`).
- **Consequences:**
  - Steady continuous driving sustains `60 FPS` with `0.00–0.50 ms` chunk streaming step cost (`393 loads / 378 unloads` in a 600s `1280×720` soak with `+1.9 MB` heap delta) and zero shader re-compiles on unload.
  - Triangle complexity drops `9,572 -> 1,332 -> 50` tris across `LOD 0 -> 1 -> 2` per baseline chunk while colliders remain 100% continuous.
  - Because Blender is absent from workstation PATH, `coastal_kiosk.glb` (`7,560 bytes`) is an uncompressed programmatic clean-room glTF 2.0 binary; KTX2 and Meshopt asset compression remain deferred to Phase 9.

---

### ADR-015: Simulation-Driven Mission Engine, Swept XZ Triggers & Non-Loading Lattice Navigation (Phase 8)

- **Date:** 2026-12-05
- **Status:** `[VERIFIED - DESKTOP]` / Accepted (`< 900 MB` process budget & Physical Mobile `[UNVERIFIED]`)
- **Context:** Phase 8 needed an original mission system (`Coastal Delivery`, `Against the Clock`, `Neighborhood Contact`) integrated cleanly across dynamically loaded/unloaded 64m chunks, responsive on both desktop (`1280x720`) and compact mobile viewports (`762x428`), with zero checkpoint tunneling at high driving speeds and zero memory/listener leaks across long streaming sessions.
- **Options Considered:**
  1. *Dynamic Babylon `PhysicsShapeBox` Sensor Volume per Objective + Chunk Preloading for Nav:* Spawning Havok sensor triggers across unloaded chunks or forcing destination chunks to load just to plot a route.
  2. *Substep-Synchronized Segment-to-Circle Swept Triggers + Pure Data Lattice BFS + Persistent Controller / Chunk-Mounted Visuals:* Evaluate mission timers and objectives deterministically inside the 60 Hz simulation substep (`MissionManager`), detect high-speed crossings via zero-allocation XZ segment-to-circle projection (`CheckpointTrigger`), separate persistent mission/contact data from visual meshes (contacts and markers mount/unmount cleanly on `onChunkResidentReady` / `onChunkWillUnload` without mutating active mission state), compute multi-block guidance via `ObjectiveNavigation` over the pure mathematical 6×4 grid without loading chunks, cap replay payouts at 50% in `ProgressionState`, and prune `WebGPUCacheBindGroups` periodically during chunk unloads.
- **Decision:** Adopt pure-simulation `MissionManager` (`src/missions/`), swept XZ `CheckpointTrigger` & `InteractionManager` (`src/interactions/`), zero-alloc `ObjectiveNavigation` (`src/navigation/ObjectiveNavigation.ts`), DOM/Canvas 2D `MissionHUD` / `Minimap` / `ObjectiveCompass` / `DialoguePanel` (`src/ui/`), and `WebGPUCacheBindGroups.ResetCache()` unloading cleanup in `ChunkManager`.
- **Consequences:**
  - Eliminated fast-driving checkpoint tunneling while keeping steady CPU cost at `0.00–0.10 ms` per step and zero extra Havok sensor bodies.
  - Pre-cached static Canvas 2D road grid (`144×144`) renders player heading, contacts, and objective routes on the compositor at zero WebGPU draw-call cost; `< 900px` mobile viewports reposition the minimap top-right and auto-collapse dev overlays so touch controls (`ACT`, `RUN`, `JUMP`) never collide.
  - Calling `WebGPUCacheBindGroups.ResetCache()` every 10 chunk unloads fixes an upstream Babylon.js v9.35.0 static WebGPU trie leak that otherwise retained thousands of disposed chunk `GPUBindGroup` entries over 10-minute soaks (`Post-GC Net Delta` bounded at `+13.4 MB` across `502` loads / `487` unloads).

---

### ADR-016: Retro-Coastal Day/Night Atmosphere, Invariant Light Pool, Bounded Shadow Scoping, Local Offline KTX2/Meshopt & Adaptive Hysteresis (Phase 9)

- **Date:** 2026-12-05
- **Status:** `[VERIFIED - DESKTOP]` / Accepted (`< 900 MB` OS process budget & Physical Mobile `[UNVERIFIED]`; Blender DCC authoring `[BLOCKED]` due to missing Blender binary)
- **Context:** Phase 9 required rich day-night visuals, retro-coastal twilight mood, shadowed urban depth, night streetlights and vehicle headlights, real KTX2 + Meshopt GLB asset decoding without external CDNs, user-facing `[G]` graphics controls, and smooth low-end i3-1005G1 WebGPU performance without mid-game shader compilation hitches.
- **Options Considered:**
  1. *Dynamic `light.setEnabled()` Pooling + Remote Babylon CDN Decoders + Per-Frame Procedural Sky Rebuilds:* Dynamically toggling `PointLight`/`SpotLight` `.setEnabled(true/false)` as chunks stream in/out and relying on default Babylon.js CDN decoder URLs.
  2. *Invariant-Enabled Light Pool + Local `/decoders/` Offline Bundle + Throttled Unlit LUT Sky + Chunk-Cutoff Shadow Scoping:* Keep pre-allocated streetlamp `PointLight` slots and vehicle headlight `SpotLight` enabled whenever `maxLocalLights > 0` (modulating `intensity = 0` when inactive or daytime), bundle local IIFE/WASM decoders (`public/decoders/`, `697.6 KB` total, zero external URLs), bake a `64px` vertical `RawTexture` sky dome LUT (`emissiveColor = Color3.Black()`), cap shadow caster registration by chunk radius (`shadowDistance + 4m`), and isolate `DefaultRenderingPipeline` Bloom strictly behind the `high` preset while giving `auto` / `balanced` adaptive resolution scaling with cooldown hysteresis.
- **Decision:** Adopt option 2 across `src/rendering/`, `src/assets/CompressedAssetConfig.ts`, `src/assets/AssetLoader.ts`, `src/ui/GraphicsSettings.ts`, `src/ui/GraphicsDebug.ts`, `scripts/setup-decoders.mjs`, and `scripts/generate-glb-assets.mjs`.
- **Consequences:**
  - Bundling `public/decoders/` (`babylon.ktx2Decoder.js` 23.4 KB IIFE built via `rolldown`, `meshopt_decoder.js` 28.7 KB, `msc_basis_transcoder.js/wasm`, `uastc_*.wasm`, `zstddec.wasm`) enables genuine offline `EXT_meshopt_compression` (`coastal_planter_meshopt.glb`, `4,212` bytes) and `KHR_texture_basisu` UASTC KTX2 (`coastal_signage_ktx2.glb`, `9,088` bytes + `coastal_signage.ktx2`, `4,256` bytes) loading with zero network requests outside localhost (`dist/` total `20.24 MB` with `.map`, `6.65 MB` without `.map`).
  - Keeping active pooled local light nodes enabled (`intensity = 0` when off) eliminated multi-hundred-millisecond WebGPU PBR shader recompilation hitches during night driving (`WebGPU 1280×720 Night Balanced: 58.8 FPS`, `Night Stress: 57.6 FPS` in `pnpm run test:graphics`).
  - Setting `SkySystem` `emissiveColor = Color3.Black()` alongside `RawTexture` (`invertY = false`, zenith at `v = 1`) prevented additive white sky washout (`BABYLON.StandardMaterial` adds `emissiveColor + emissiveTexture`), and baking `ChunkFactory` thin-instance template transforms (`mesh.bakeCurrentTransformIntoVertices()`) ensured streetlamp ground light pools lie flat on asphalt/sidewalks and stop signs orient upright.
  - Because `blender` is not installed on the workstation PATH, DCC-authored Blender `.glb` exports remain `[BLOCKED]`/`[UNVERIFIED]`; all shipped assets are deterministic clean-room programmatic glTF 2.0 / KTX2 / Meshopt artifacts.
