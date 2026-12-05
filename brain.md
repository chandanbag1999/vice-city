# PROJECT MEMORY & CENTRAL BRAIN: VICE-CITY (OPEN-WORLD 3D BROWSER ENGINE)

> **Document Type:** Persistent Agentic Memory & Central Navigation Hub  
> **Status:** Active & Authoritative  
> **Repository Location:** Project Root (`/brain.md`)  
> **Operating Protocol:** See [AGENTS.md](AGENTS.md)  
> **Last Verification Date:** 2026-12-05 (Phase 9 Atmospheric Graphics & Advanced Optimization: WebGPU/WebGL 2 `test:graphics` + 10-config benchmark, offline KTX2 & Meshopt `/decoders/`, 24h day-night sky/lighting/shadows/bloom, adaptive resolution hysteresis, `[G]` settings modal, `600s` Day `58–60 FPS` & `600s` Night `59–61 FPS` soaks verified; Blender DCC `[BLOCKED]`/`[UNVERIFIED]`; `< 900 MB` OS process target & physical mobile testing `[UNVERIFIED]`)  

---

## 1. Project Identity and Vision

- **Project Codename:** Vice-City / Web Open World 3D (Original Intellectual Property)
- **Genre:** 3D Open-World Action-Adventure / Urban Exploration Sandbox
- **Core Vision:** An ambitious, highly optimized, browser-native 3D open-world game delivering responsive character locomotion, drivable vehicles, dynamic pedestrian/traffic simulation, missions, and atmospheric urban environments across desktop and mobile web browsers without plugins or downloads.
- **Originality Mandate:** 100% original IP. Clean-room development. Zero copyrighted assets, textures, character models, maps, dialogue, or audio from commercial games (e.g., Grand Theft Auto, Rockstar Games, Mafia, etc.).

---

## 2. Main Objective

To establish a production-grade, highly performant browser 3D engine foundation and vertical-slice open-world prototype capable of running at stable frame rates (target 60 FPS desktop / 30-60 FPS mobile, pending empirical benchmark calibration) on modest hardware, maintaining clean architecture, zero memory leaks, and continuous verification.

---

## 3. Non-Negotiable Technical Decisions

The following technical selections are established project decisions (see [docs/DECISIONS.md](docs/DECISIONS.md) for ADRs):

| Layer | Selected Technology | Rationale & Status |
|---|---|---|
| **Programming Language** | **TypeScript (Strict Mode)** | Enterprise type safety, zero `any`, compile-time validation. `[VERIFIED]` |
| **3D Engine** | **Babylon.js (`@babylonjs/core`)** | Industry-standard web engine with native WebGPU, complete physics abstraction, active maintenance. `[VERIFIED]` |
| **Build Toolchain** | **Vite** | Ultra-fast HMR, lightweight ES module bundling, minimal overhead. `[VERIFIED]` |
| **Primary Rendering** | **WebGPU** | Modern low-overhead graphics API, compute shaders, reduced CPU driver overhead where supported. `[VERIFIED]` |
| **Fallback Rendering** | **WebGL 2** | Universal compatibility for older browsers/hardware and devices lacking WebGPU support. `[VERIFIED]` |
| **Physics Engine** | **Havok Physics V2 (`@babylonjs/havok`)** | High-performance WASM rigid body simulation, native character controller, MIT licensed. `[VERIFIED]` |
| **DCC & 3D Modeling** | **Blender 4.x+** | Industry-standard open-source 3D suite, native glTF 2.0 exporter. `[VERIFIED]` |
| **3D Asset Format** | **glTF 2.0 / GLB** | Standard format with KTX2 Basis Universal textures and Meshopt geometry compression. `[VERIFIED]` |
| **Target Platform** | **Desktop & Mobile Browsers** | Cross-platform web targeting Chromium, WebKit (Safari), and Gecko (Firefox). `[VERIFIED]` |

> [!WARNING]
> Do NOT replace this stack with Three.js, React Three Fiber, PlayCanvas, Unity WebGL, or Unreal Engine.

---

## 4. Hardware Constraints & Operational Realities

### Primary Workstation Profile
- **Model:** Lenovo IdeaPad Slim 3i
- **CPU:** Intel Core i3-1005G1 (10th Gen Ice Lake, 2 cores / 4 threads, 1.20 GHz base, 3.40 GHz turbo)
- **GPU:** Integrated Intel UHD Graphics G1 (32 Execution Units, shared system memory, zero dedicated VRAM)
- **RAM:** 8 GB DDR4 total (~3.5 GB consumed by Windows 11 26H2 background services; ~3.5 to 4.0 GB free for IDE, browser tab, and OS cache)
- **Storage:** 128 GB NVMe SSD (~80 GB free disk space)
- **OS:** Windows 11 Home 26H2

### Engineering Hypotheses & Resource Budgets (To Be Empirically Measured)
> [!NOTE]
> All numerical limits below are **design hypotheses `[PROPOSED]`** established for planning purposes. None represent measured constraints or guaranteed browser allocations until empirical benchmarks are completed on target hardware.

- **CPU Budget Hypothesis:** 2 physical cores means physics, animation, and JS gameplay loops share CPU time. Physics is proposed to tick at a 60 Hz target (`[PROPOSED]`), with sub-4ms tick time hypothesis.
- **RAM / VRAM Ceiling Hypothesis:** Proposed active browser tab memory target of **sub-1.0 GB `[PROPOSED]`** to prevent tab discards under Windows memory pressure (actual threshold is browser/OS-dependent, not guaranteed).
- **Draw Call Hypothesis:** Integrated Intel GPU fill-rate and draw-call bottleneck requires aggressive mesh merging, thin instancing, frustum culling, and LOD. Proposed planning target: **< 150 draw calls per frame `[PROPOSED]`** in the viewport.
- **Spatial Chunk Architecture:** Measured Phase 7 baseline: **24 blocks (`6 × 4`) of 64m × 64m = 384m × 256m** streamed around active entity with radius-1 active zone (`<= 9` active) + bounded outer cache (`<= 6` cached -> `<= 15` resident total), 2.0 ms scheduler frame budget, 3 visual LOD tiers, and coastal linear distance fog `[VERIFIED - DESKTOP]`.
- **Traffic & Crowd Simulation Hypothesis:** Measured Phase 6 baseline: 5 active vehicles / 10 active pedestrians default (stress benchmark verified at 10 active vehicles / 20 active pedestrians inside a 12-vehicle / 24-pedestrian pre-allocated pool) `[VERIFIED - DESKTOP]`.
- **Thermal Throttling:** Prolonged 100% CPU/GPU loads cause aggressive CPU clock throttling on slim chassis. Code must maintain low idle overhead.

---

## 5. High-Level Architecture Summary

The application architecture follows a decoupled, composition-based service topology:

```mermaid
graph TD
    A[index.html / Canvas Mount] --> B[Application Bootstrapper]
    B --> C[EngineFactory / WebGPUEngine or WebGL 2 Engine]
    C --> D[Scene Lifecycle Manager]
    D --> E[Game Loop: Render Tick & Fixed Physics Tick]
    
    subgraph Core Subsystems
        E --> F[Input Abstraction Service: Keyboard, Mouse, Touch, Gamepad]
        E --> G[Camera Controller: Third-Person Follow & Vehicle Orbit]
        E --> H[Physics Manager: Havok Physics V2]
        E --> I[World & Streaming Manager: Grid Spatial Chunks]
        E --> J[Entity Manager: Player, Vehicles, NPCs]
        E --> K[UI & Overlay Layer: Responsive HTML5/Babylon GUI]
        E --> L[Audio Service: Spatial Audio & Sound Groups]
    end
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for comprehensive structural specifications.

---

## 6. Master Documentation Index

All technical documents are stored in `/docs` and maintained under strict versioning:

1. [AGENTS.md](AGENTS.md) — Mandatory AI coding agent operating protocol, startup checklist, and rules.
2. [README.md](README.md) — Public repository overview, getting started guide, and project summary.
3. [docs/PRD.md](docs/PRD.md) — Product Requirements Document: gameplay, platform targets, acceptance criteria.
4. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Software architecture, subsystem topology, lifecycle, and memory management.
5. [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md) — Detailed design for locomotion, vehicles, traffic, AI, missions, and world streaming.
6. [docs/TECH_STACK.md](docs/TECH_STACK.md) — In-depth evaluation, version records, and licensing for all dependencies.
7. [docs/ROADMAP.md](docs/ROADMAP.md) — Multi-phase milestones from Phase 0 foundation to Phase 10 release.
8. [docs/DECISIONS.md](docs/DECISIONS.md) — Architectural Decision Records (ADRs) with rationale and trade-offs.
9. [docs/RESEARCH_SOURCES.md](docs/RESEARCH_SOURCES.md) — Verified library of authoritative documentation and specifications.
10. [docs/RISKS.md](docs/RISKS.md) — Technical and project risk register with mitigation strategies.
11. [docs/DEVELOPMENT_WORKFLOW.md](docs/DEVELOPMENT_WORKFLOW.md) — 10-step development protocol, code quality, testing standards.
12. [docs/ASSET_PIPELINE.md](docs/ASSET_PIPELINE.md) — Blender-to-glTF standards, texture budgets, LOD, and licensing governance.

---

## 7. Current Verified Implementation Status

| Component | Status | Codebase Verification Details |
|---|---|---|
| Project Git Repository | `[VERIFIED]` | Local branch `feature/task-010-atmospheric-graphics-optimization` branched from verified `feature/task-009-missions-interactions-objectives` (`1a55a18`); connected to remote `origin` (https://github.com/chandanbag1999/vice-city.git). |
| Project Memory System | `[VERIFIED]` | Complete documentation suite established in root and `docs/` with portable relative Markdown links. |
| Build Toolchain (`package.json`, Vite, TS) | `[VERIFIED]` | `package.json`, `pnpm-lock.yaml`, strict `tsconfig.json`, and `vite.config.ts` pinned (`@babylonjs/core` 9.35.0, `@babylonjs/loaders` 9.35.0, `@babylonjs/havok` 1.3.14, `typescript` 7.0.2, `vite` 8.3.7). |
| Engine Bootstrapper | `[VERIFIED]` | `src/core/EngineFactory.ts` with asynchronous WebGPU probing, WebGPUEngine init, explicit partial-failure disposal, and WebGL 2 fallback. |
| Scene & Canvas Mount | `[VERIFIED]` | `index.html`, `styles/main.css`, `src/scene/createCityScene.ts`, and `src/main.ts` running at 60 FPS in headless Chrome with `"openworld"` default + `?world=district` fixture, context loss/restore handlers, and Havok init error handling. |
| Telemetry & Debug Overlays | `[VERIFIED]` | `src/ui/Telemetry.ts` (`WASM Heap` `16.1 MB`, Chromium JS heap, lighting/shadow/texture-est rows), `src/ui/WorldDebug.ts` (`F7`), `src/ui/AmbientDebug.ts` (`F6`), `src/physics/PhysicsDebug.ts` (`F4`), `src/ui/MissionDebug.ts` (`F8`), `src/ui/GraphicsDebug.ts` (`F9`), and `src/ui/GraphicsSettings.ts` (`[G]`). |
| Modular City, Streaming & Compressed Assets | `[VERIFIED]` | `src/world/` (`ChunkManager` with active preemption, `drivingUrgentFlushes === 0`, and `WebGPUCacheBindGroups.ResetCache()` every 4 unloads), `src/assets/` (`AssetLoader`, `AssetRegistry`, `CompressedAssetConfig`), offline `public/decoders/` (`697.6 KB`, zero CDNs), `coastal_kiosk.glb` (`7,560 B`), `coastal_planter_meshopt.glb` (`4,212 B`, `EXT_meshopt_compression`), and `coastal_signage_ktx2.glb` (`9,088 B`, `KHR_texture_basisu` UASTC). |
| Atmospheric Graphics, Lighting & Adaptive Quality | `[VERIFIED]` | `src/rendering/` (`DayNightCycle`, `AtmosphereController`, unlit LUT `SkySystem`, invariant-enabled `LightingManager` streetlamp pool & `[L]` headlights, chunk-scoped `ShadowManager` `standard`/`cascaded`, `high`-only `PostProcessManager` Bloom, hysteresis `AdaptiveQualityController`, `LODManager`, `GraphicsManager`). |
| Missions, Interactions & Progression | `[VERIFIED]` | `src/missions/` (`MissionManager`, `MissionRegistry`, `MissionEvents`, `CoastalDelivery`, `AgainstTheClock`, `NeighborhoodContact`), `src/interactions/` (`InteractionManager`, swept XZ `CheckpointTrigger`, `MissionContact`, `MissionMarkerVisual`), `src/navigation/ObjectiveNavigation.ts`, `src/progression/ProgressionState.ts` (`vice_city_progression_v1`), plus `MissionHUD`, `ObjectiveCompass`, Canvas 2D `Minimap`, and blocking `DialoguePanel`. |
| Player Locomotion & Character Controller | `[VERIFIED]` | `src/player/PlayerController.ts` + `src/physics/CharacterStep.ts` using Havok `PhysicsCharacterController` capsule (`height: 1.80m`, `radius: 0.25m`), cleanly disposed when driving (`animatedCount -> 36`) and recreated on validated exit (`animatedCount -> 37`). |
| Cameras (`ThirdPersonCamera`, `VehicleCamera`) | `[VERIFIED]` | `src/camera/ThirdPersonCamera.ts` + `src/camera/VehicleCamera.ts` (`maxZ: 750m` for atmospheric sky dome framing) sharing `CameraProbe` (`0.25m` sphere `shapeCast` against `CollisionLayers.world` post-damping), with smooth mode handoff and speed-responsive follow distance & FOV. |
| Unified Input & Mode-Aware Touch Controls | `[VERIFIED]` | `src/input/` + `src/ui/VirtualJoystick.ts` supporting Keyboard/Mouse, Gamepad, and mode-aware multi-touch overlays (`ON_FOOT` thumbstick/buttons + contextual `DRIVE`; `DRIVING` `LEFT`/`RIGHT`/`GAS`/`BRAKE`/`HBK`/`EXIT`) without diagonal nerf on driving inputs. |
| Havok Physics V2 Subsystem | `[VERIFIED]` | `src/physics/` running at 60 Hz (`1/60s`, max 4 substeps) across streamed static chunk colliders (`~247–412` static in open world; `52` in `?world=district`), 10 dynamic (9 props + 1 vehicle), and active-only animated bodies (`1` player + active traffic/peds; `0` dormant Havok bodies), plus `F4` debug viewer and `F7` chunk-border debug viewer. |
| Vehicle Simulation & Interaction | `[VERIFIED]` | `src/vehicles/` + `src/gameplay/PlayerVehicleInteraction.ts` + `src/ui/VehicleHUD.ts`: 1,200 kg compound-box chassis, `-14 m/s²` calibrated 4-wheel raycast suspension, speed-tapered steering, traction-circle grip, `4`-offset capsule-cleared exit sweep, `0.0 km/h` horizontal idle deadband, and synchronized speedometer HUD. |
| Traffic & NPC Simulation | `[VERIFIED]` | `src/navigation/`, `src/world/WorldNavigation.ts`, `src/traffic/`, `src/pedestrians/`, `src/simulation/AmbientSimulation.ts`, and `src/ui/AmbientDebug.ts` (`F6` dynamic `"Navigation Debug"` overlay): chunk-stitched multi-block road & sidewalk graphs, scope-isolated intersections, active-only Havok body lifecycle on slot activation/deactivation, zero-allocation pre-allocated metrics objects, and automatic re-despawn/refill on chunk unload (`0.10–0.40 ms` AI step). |
| Mobile Physical & Process RAM Ceiling | `[UNVERIFIED]` | Responsive `< 900px` touch layout & `ACT` interaction verified in CDP (`762x428`); physical iOS/Android benchmark and full `< 900 MB` OS process RAM audit remain `[UNVERIFIED]`. |

---

## 8. Development State

- **Current Development Phase:** **Phase 9: Atmospheric Graphics & Advanced Optimization `[VERIFIED - DESKTOP]`**
- **Last Completed Task:** `TASK 010: Atmospheric Graphics & Advanced Optimization (Phase 9) [VERIFIED - DESKTOP]` (2026-12-05): implemented `src/rendering/` (`DayNightCycle`, `AtmosphereController`, unlit 64px LUT `SkySystem`, invariant-enabled `LightingManager` streetlamp `PointLight` pool + toggleable `[L]` vehicle `SpotLight`, chunk-scoped `ShadowManager` `standard`/`cascaded` + `WebGPUCacheBindGroups.ResetCache()`, `high`-only `PostProcessManager` Bloom, cooldown-guarded `AdaptiveQualityController`, `LODManager`, `GraphicsManager`), offline local `/decoders/` (`697.6 KB`, zero external CDN fetches) + `CompressedAssetConfig.ts`, genuine `EXT_meshopt_compression` (`coastal_planter_meshopt.glb`, `4,212 B`) and `KHR_texture_basisu` UASTC KTX2 (`coastal_signage_ktx2.glb`, `9,088 B` + `coastal_signage.ktx2`, `4,256 B`), `GraphicsSettings` (`[G]`, `vice_city_graphics_v1`), `GraphicsDebug` (`[F9]`), baked thin-instance orientations in `ChunkFactory`, and synced headlight visuals in `VehicleModel`. Verified post-final-edit with `tsc --noEmit` & `vite build` (`dist/`: `406` files, `20.24 MB` with maps / `6.65 MB` without maps), `pnpm run test:graphics` (WebGPU + WebGL 2 core suite, offline KTX2/Meshopt loading, 21 `screenshots/gfx-*.png`, 10-config benchmark matrix: `Night Balanced` WebGPU `58.8 FPS`, `Low` `60 FPS`, `Mobile 390x844` `60.1 FPS`, `WebGL 2` `59.5–60.1 FPS`), full Phase 1–8 regression suite (`test:browser`, `test:physics`, `test:vehicle`, `test:traffic`, `test:pedestrians`, `test:world`, `test:missions`), and `test:sustained` (`1280×720`: 600s Day `58–60 FPS`, Post-GC `66.1 -> 59.2 MB` `-6.9 MB`; 600s Night `L:4` `59–61 FPS`, Post-GC `67.2 -> 65.8 MB` `-1.4 MB`; 60s Cycle `59–60 FPS`, Post-GC `+3.2 MB`).
- **Previous Implementation Task (Phase 8):** `TASK 009: Missions, Interactions & Game Objectives (Phase 8) + Task 008 Hardening Gate [VERIFIED - DESKTOP]` (2026-12-05): closed Task 008 hardening gaps (`drivingUrgentFlushes: 0` across uninterrupted `312.5 m` 6-block steering drive, synced Telemetry/VehicleHUD speeds, `World Debug: OFF/ON (F7)`, `WASM Heap` telemetry row `16.1 MB`, and `WebGPUCacheBindGroups.ResetCache()` pruning on chunk unload); implemented `src/missions/`, `src/interactions/` (swept XZ triggers & persistent contacts), `src/navigation/ObjectiveNavigation.ts`, `src/progression/ProgressionState.ts`, `MissionHUD`, `ObjectiveCompass`, Canvas 2D `Minimap`, blocking `DialoguePanel`, `MissionDebug` (`F8`), mobile `ACT` control + `< 900px` layout, and 3 playable missions (**Coastal Delivery** `+250 CR`, **Against the Clock** `75s` `+400 CR`, **Neighborhood Contact** `+300 CR`). Verified with `pnpm run test:missions` (`9` x 2 + 5 benchmarks `57.9–59.6 FPS`, `0.00–0.10 ms` mission step), full regression suite (`test:browser`, `test:physics`, `test:vehicle` `75x2`, `test:traffic` `14x2`, `test:pedestrians` `10x2`, `test:world` `13x2`), and 60s + 600s (`1280x720`, `59–60 FPS`, `502 loads / 487 unloads`, `19` completions / `4,000 CR`, post-GC JS heap `38.0 -> 51.4 MB` `+13.4 MB`).
- **Previous Implementation Task (Phase 7):** `TASK 008: Spatial World Streaming & LOD Management (Phase 7) [VERIFIED - DESKTOP]` (2026-12-05): expanded the urban scene into a `6 × 4` (`24`-block, `384m × 256m`) streamed city (`src/world/`, `src/rendering/`, `src/assets/`, `src/ui/WorldDebug.ts` `F7`) with budgeted incremental builds (`ChunkScheduler` 2.0 ms slice budget, `ChunkFactory` multi-stage slicing), bounded active/cached pools (`<= 9` active + `<= 6` cached = `<= 15` resident), genuine 3-tier LOD (`LOD 0` `9,572` tris / `LOD 1` `1,332` tris / `LOD 2` `50` tris per baseline block) decoupled from static Havok colliders, coastal `FOGMODE_LINEAR` fog (`135m..245m`), runtime GLB loading via `@babylonjs/loaders@9.35.0` (`public/assets/props/coastal_kiosk.glb`, `7,560 bytes`), dynamic cross-chunk navigation, legacy `?world=district`, `test:world` (`13/13` x 2 + 4 benchmarks `59.7–60.6 FPS`), and 60s + 600s soak tests.
- **Previous Implementation Task (Phase 6):** `TASK 007: Ambient Traffic & Pedestrian AI (Phase 6) [VERIFIED - DESKTOP]` (2026-12-04): implemented right-hand `38`-node road & `24`-node sidewalk/crosswalk graphs (`src/navigation/`), `IntersectionController` T-junction & zebra crosswalk yield handshake, `12`-slot pooled kinematic traffic (`src/traffic/` with `ANIMATED` colliders, staggered Havok obstacle raycasts, and 12s non-player stall recovery), `24`-slot pooled articulated pedestrians (`src/pedestrians/`), `F6` navigation debug overlay (`src/ui/AmbientDebug.ts`), Telemetry cleanup (removed duplicate FPS row & fixed parked `0.0 km/h` horizontal velocity deadband), `test:traffic` (`14/14` x 2), `test:pedestrians` (`10/10` x 2 + 12-config benchmark matrix at `60.0–60.4 FPS`), and 60s + 600s (`1280x720`, `60 FPS`, `159` recycles) sustained soak runs.  
- **Previous Implementation Task (Phase 5):** `TASK 006: Drivable Vehicle Simulation (Phase 5) [VERIFIED - DESKTOP]` (2026-12-03): implemented the single-body 4-wheel raycast suspension vehicle (`src/vehicles/`), original procedural retro coupe visuals, 30 static colliders for major roadside props (lamps, trees, planters -> 52 static bodies total), edge-triggered enter/exit interaction (`src/gameplay/PlayerVehicleInteraction.ts`) with full character capsule teardown & 4-offset exit-clearance sweeps, dedicated speed-adaptive `VehicleCamera`, `VehicleHUD` speedometer/gear/prompts, mode-aware `VirtualJoystick` driving controls, `F4` suspension/contact/COM debug overlays, `KeyR` reset, `test:vehicle` (75 assertions x 2 backends), and 60s + 600s (`1280x720`) sustained driving soak tests.
- **Previous Implementation Task (Phase 4):** `TASK 005: Havok Physics V2 & Interactive Objects (Phase 4) [VERIFIED - DESKTOP]` (2026-12-03): integrated `@babylonjs/havok` `1.3.14` (`HavokPhysics-BqNY-4N9.wasm`), fixed 60 Hz `PhysicsManager` stepping, `CollisionLayers`, `StaticColliderFactory`, `PhysicsCharacterController` + `CharacterStep` curb/ramp locomotion, `CameraProbe` post-damping camera hardening, `DynamicPropFactory` interactive area + 50-box stress mode, `PhysicsDebug` (`F4`, off by default), and extended `Telemetry` + CDP/physics/600s sustained regression suites.
- **Previous Implementation Task:** `TASK 004: Player Movement, Camera & Input Abstraction (Phase 3) [VERIFIED]`
  - Resolved 5 audit findings from Task 003: strict `material: Material | null` typing in `BuildingGenerator.ts`, reconciled material count to 32, empirical flat heap sustained test wording, portable OS temp directories and Chrome path fallbacks, and exposed `npm run test:sustained` and `npm run test:cdp`.
  - Built unified input abstraction layer (`src/input/`) with `InputTypes.ts`, `KeyboardMouseInput.ts` (WASD, sprint, jump, pointer lock, stuck-key mitigation on window blur/visibilitychange), `GamepadInput.ts` (deadzones, normalized axes), `TouchInput.ts`, and `InputService.ts` enforcing diagonal vector clamping ($\le 1.0$).
  - Implemented responsive multi-touch HUD (`src/ui/VirtualJoystick.ts`, `styles/main.css`) with pointer-tracked floating thumbstick, right swipe look area, jump & sprint buttons with `touch-action: none`.
  - Implemented procedural retro character model (`src/player/PlayerCharacter.ts`) with stylized Cuban shirt, trousers, head with forward sunglasses visor (+Z indicator), articulated shoulder/hip pivot nodes, and contra-lateral limb swing animation, decoupled from controller for seamless future glTF skeletal mesh replacement.
  - Implemented kinematic player controller (`src/player/PlayerController.ts`) featuring camera-relative locomotion, curb step-up (0.18m curbs), 30° slope testing, wall sliding with tangent velocity projection, jump & gravity, and 7-state finite state machine (IDLE, WALK, RUN, SPRINT, JUMP, FALL, LAND) with zero in-loop memory allocations.
  - Implemented dedicated third-person follow camera (`src/camera/ThirdPersonCamera.ts`) with spherical orbit, mouse/gamepad/touch look integration, spring-arm wall obstruction raycast probe against buildings, rapid pull-in, smooth distance recovery, and pitch clamping.
  - Built 30° test ramp (`ramp_slope_30deg`) and platform in `src/environment/roads/RoadSystem.ts` for empirical slope climbing and normal validation.
  - Enhanced telemetry overlay (`src/ui/Telemetry.ts`) displaying real-time player state, speed, and 3D coordinates.
  - Verified in headless Chrome CDP tests (`scripts/test-cdp.mjs`) on both WebGPU (60 FPS) and WebGL 2 (60 FPS) with automated player locomotion, sprint, jump, camera orbit, and touch control simulation, capturing screenshots `screenshot-player-webgpu.png` and `screenshot-player-webgl2.png`.
  - Executed 60-second sustained stress test (`scripts/test-sustained.mjs`) with continuous active player movement and camera orbiting, demonstrating a solid 60 FPS and a stable flat JS heap (15.7 MB to 14.3 MB, delta -1.4 MB) with zero upward memory drift.
- **Current Active Task:** `None (Awaiting Phase 9 Review & Phase 10 Approval)`
- **Next Approved Task:** `Phase 10: Content Polish, Release Packaging & Distribution [PROPOSED]` (awaiting explicit user review of Task 010).

---

## 9. Known Bugs, Technical Blockers & Limitations

1. **Hardware Limitation:** Intel Core i3-1005G1 has only 2 physical cores and integrated UHD G1 graphics. Heavy shader compilation causes brief frame drops unless precached.
2. **WebGPU Platform Variance:** WebGPU is supported natively on modern Windows Chrome/Edge/Firefox and macOS/iOS Safari, but Linux and certain older mobile devices require WebGL 2 fallback.
3. **WebGPU Telemetry Metric:** Babylon.js `WebGPUEngine` does not currently expose a single scalar `drawCalls` property; telemetry correctly displays `"N/A"` rather than inventing an unverified count.
4. **Context Dependency:** WebGPU requires a secure context (`https://` or `localhost`). In insecure HTTP contexts, the engine automatically falls back to WebGL 2.
5. **Mobile Physical Verification:** Responsive `< 900px` touch layout & `ACT` interaction are CDP-verified; physical iOS/Android latency and thermals remain `[UNVERIFIED]`.
6. **Total Browser Process Memory Budget:** JS heap, estimated scene geometry, and WASM heap (`16.1 MB`) are directly instrumented; full OS multi-process `< 900 MB` Chrome working-set verification remains `[UNVERIFIED]`.
7. **Blender DCC Authoring Blocked:** Because `blender` is unavailable on the development workstation PATH, Blender-authored character/vehicle swaps remain `[BLOCKED]`/`[UNVERIFIED]`; however, offline runtime decoding of clean-room KTX2 (`KHR_texture_basisu`) and Meshopt (`EXT_meshopt_compression`) GLB assets via local `/decoders/` IS `[VERIFIED - DESKTOP]` in Phase 9 (`0` external CDN requests).

---

## 10. Unresolved Technical Decisions (Open Questions)

- **UQ-001 (Physics Character Controller vs Kinematic Collider):** `[RESOLVED — ADR-011]` Adopted Babylon `PhysicsCharacterController` with `CharacterStep` vertical curb-assist and `CameraProbe`.
- **UQ-002 (Vehicle Architecture: Raycast Suspension vs 6DoF Havok Rig):** `[RESOLVED — ADR-012]` Adopted single-body compound chassis (`1,200 kg`, unit-mass inertia `(1.52, 1.74, 0.58)`) with 4-wheel `-14 m/s²`-calibrated raycast spring-damper suspension (`0.10–0.40 ms` CPU physics step, locking `60 FPS` across WebGPU & WebGL 2).
- **UQ-003 (UI Framework Selection):** Evaluate lightweight HTML/CSS DOM overlays versus `@babylonjs/gui` for mobile touch buttons and HUD performance.

---

## 11. Critical Warnings & Agent Guardrails

1. **NEVER hallucinate code status:** If a file does not exist on disk, do not tell the user it is working.
2. **NEVER add commercial GTA assets:** Do not import models, names, audio, or textures from Grand Theft Auto or other commercial IPs.
3. **NEVER introduce heavy dependencies casually:** Every npm package must be justified, checked for bundle size, and verified for licensing.
4. **NEVER skip disposal logic:** Any entity or mesh created must be cleanly disposed of when destroyed or streamed out.

---

## 12. Verification & Audit Trail

- **Document Version:** 2.1.0
- **Audited By:** Senior Browser Game Engineer & Software Architect
- **Audit Timestamp:** 2026-12-05T24:20:00+05:30
- **Integrity Status:** `[VERIFIED - DESKTOP]` Task 010 Phase 9 Atmospheric Graphics & Advanced Optimization implemented and verified post-final-edit in headless Chrome (`pnpm run test:graphics` WebGPU + WebGL 2 core suite, offline `/decoders/` KTX2/Meshopt decode, `21` `screenshots/gfx-*.png`, `10`-config benchmark `57.6–60.1 FPS` balanced/night/low/mobile & `40.6 FPS` High CSM+Bloom; `test:browser`, `test:physics`, `test:vehicle`, `test:traffic`, `test:pedestrians`, `test:world`, `test:missions` exited `0`; `test:sustained` 600s Day `58–60 FPS` Post-GC `-6.9 MB`, 600s Night `L:4` `59–61 FPS` Post-GC `-1.4 MB`, 60s Cycle `59–60 FPS`; `dist/` `20.24 MB` with `.map` / `6.65 MB` without `.map`). Blender DCC authoring (`[BLOCKED]`), `< 900 MB` OS process budget (`[UNVERIFIED]`), and physical mobile device testing (`[UNVERIFIED]`) remain open.

- **Document Version:** 2.0.0
- **Audited By:** Senior Browser Game Engineer & Software Architect
- **Audit Timestamp:** 2026-12-05T19:00:00+05:30
- **Integrity Status:** `[VERIFIED - DESKTOP]` Task 009 Phase 8 Missions, Interactions & Game Objectives (+ Task 008 Hardening Gate & WebGPU bind-group cache pruning) implemented and verified in headless Chrome (`test:missions` `9` x 2 + 5 benchmarks `57.9–59.6 FPS`, `0.00–0.10 ms` mission step; `test:world` `13` x 2 + uninterrupted 6-block drive `312.5 m` with `drivingUrgentFlushes: 0` + 4 benchmarks `58.5–60.5 FPS`; `test:traffic` `14` x 2; `test:pedestrians` `10` x 2; `test:vehicle` `75` x 2; `test:physics`; `test:browser`; `test:sustained` 60s `60 FPS` and 600s @ `1280x720` `59–60 FPS` across `502 loads / 487 unloads`, `19` completions / `4,000 CR`, post-GC JS heap `38.0 -> 51.4 MB` `+13.4 MB`, `16.1 MB` WASM heap, zero listener leaks). Total `< 900 MB` process budget, Blender/KTX2/Meshopt, and physical mobile devices remain `[UNVERIFIED]`.

- **Document Version:** 1.9.0
- **Audited By:** Senior Browser Game Engineer & Software Architect
- **Audit Timestamp:** 2026-12-05T16:15:00+05:30
- **Integrity Status:** `[VERIFIED - DESKTOP]` Task 008 Phase 7 Spatial World Streaming & LOD Management implemented and verified in headless Chrome (`test:world` `13` assertions x 2 backends + 4 benchmarks at `59.7–60.6 FPS`, `test:traffic` `14` x 2, `test:pedestrians` `10` x 2 + 12-config benchmark, `test:vehicle` `75` x 2, `test:physics` WebGPU/WebGL 2, `test:browser` settled `60 FPS` WebGPU/WebGL 2, `test:sustained` 60s `60 FPS` and 600s @ `1280x720` `60 FPS` with `393 loads / 378 unloads`, `0.00–0.50 ms` steady streaming step, and `58.6 -> 60.5 MB` JS heap). Blender DCC, KTX2/Meshopt transcoding, and physical mobile devices remain `[UNVERIFIED]`.

- **Document Version:** 1.8.0
- **Audited By:** Senior Browser Game Engineer & Software Architect
- **Audit Timestamp:** 2026-12-04T00:33:00+05:30
- **Integrity Status:** `[VERIFIED - DESKTOP]` Task 007 Phase 6 Ambient Traffic & Pedestrian AI implemented and verified in headless Chrome (`test:traffic` 14 assertions x 2 backends, `test:pedestrians` 10 assertions x 2 backends + 12-config benchmark `60.0–60.4 FPS`, `test:vehicle` 75 assertions x 2, `test:physics` WebGPU/WebGL 2, `test:browser` 60 FPS WebGPU/WebGL 2, `test:sustained` 60s @ 762x428 and 600s @ 1280x720 locked at `60 FPS` across all samples with `159` traffic recycles and `24.2 -> 28.2 MB` cycling JS heap). Physical mobile devices remain `[UNVERIFIED]`.

- **Document Version:** 1.7.0
- **Audited By:** Senior Browser Game Engineer & Software Architect
- **Audit Timestamp:** 2026-12-03T23:41:00+05:30
- **Integrity Status:** `[VERIFIED - DESKTOP]` Task 006 Phase 5 Drivable Vehicle Simulation implemented and verified in headless Chrome (`test:vehicle` 75 assertions x 2 backends, `test:physics` 31 assertions x 2 backends, `test:browser` 60 FPS WebGPU & WebGL 2, `test:sustained` 60s @ 762x428 and 600s @ 1280x720 locked 59–60 FPS with `24.1 -> 18.9 MB` JS heap). Physical mobile devices remain `[UNVERIFIED]`.

- **Document Version:** 1.6.0
- **Audited By:** Senior Browser Game Engineer & Software Architect
- **Audit Timestamp:** 2026-12-02T22:48:00+05:30
- **Integrity Status:** `[VERIFIED - DESKTOP]` Task 005 Phase 4 Havok Physics V2 & Interactive Objects implemented and verified in headless Chrome (`test:physics` 30 assertions x 2 backends, `test:browser` 60 FPS WebGPU & WebGL 2, `test:sustained` 60s and 600s @ 60 FPS with 28.2 -> 17.6 MB JS heap). Physical mobile devices remain `[UNVERIFIED]`.

- **Document Version:** 1.5.0
- **Audited By:** Senior Browser Game Engineer & Software Architect
- **Audit Timestamp:** 2026-11-18T23:45:00+05:30
- **Integrity Status:** `[VERIFIED]` Task 004 Phase 3 Player Movement, Camera & Input Abstraction completed, verified in headless Chrome CDP tests for WebGPU and WebGL 2 at locked 60 FPS, 60s sustained test confirmed flat heap (15.7 MB to 14.3 MB, delta -1.4 MB) with active player locomotion and camera orbiting.

- **Document Version:** 1.4.0
- **Audited By:** Senior Browser Game Engineer & Software Architect
- **Audit Timestamp:** 2026-11-18T22:30:00+05:30
- **Integrity Status:** `[VERIFIED]` Task 003 Phase 2 Modular City Block completed, verified in headless Chrome CDP tests for WebGPU and WebGL 2 at locked 60 FPS, 60s sustained test confirmed stable flat heap with no upward drift observed.

- **Document Version:** 1.3.0
- **Audited By:** Senior Browser Game Engineer & Software Architect
- **Audit Timestamp:** 2026-11-18T20:55:00+05:30
- **Integrity Status:** `[VERIFIED]` Task 002.2 hardening completed, lifecycle idempotence verified, CDP browser tests passed at 60 FPS on both WebGPU and WebGL 2 backends.

- **Document Version:** 1.2.0
- **Audited By:** Senior Browser Game Engineer & Software Architect
- **Audit Timestamp:** 2026-11-18T20:35:00+05:30
- **Integrity Status:** `[VERIFIED]` complete foundation audit and empirical browser tests passed.

- **Document Version:** 1.1.0
- **Audited By:** Senior TypeScript & Babylon.js Rendering Engineer / Software Architect
- **Audit Timestamp:** 2026-11-11T00:58:00+05:30
- **Integrity Status:** `[VERIFIED]` consistent with working implementation on disk.

- **Document Version:** 1.0.0
- **Audited By:** Principal Software Architect & AI Agent
- **Audit Timestamp:** 2026-11-11T00:00:00+05:30
- **Integrity Status:** `[VERIFIED]` consistent with repository files on disk.

### Source review corrections & Phase 4 resolutions — 2026-12-02

- `[VERIFIED]` **Resolved in Task 005:** `InputService.update` now reads `TouchInput` look deltas before calling `this._touch.update(deltaTime)`, verified by `touch look` assertion in `test:physics`.
- `[VERIFIED]` **Resolved in Task 005:** `PlayerController.getRuntimeState()` now reuses a pre-allocated `PlayerRuntimeState` instance; native Babylon `PhysicsCharacterController` and `HavokPlugin.shapeCast` still allocate internally (not zero-engine-allocation profiled).
- `[VERIFIED]` **Resolved in Task 005:** `scripts/test-physics.mjs` and `scripts/test-cdp.mjs` now assert movement, diagonal normalization, sprint, jump/landing, building collision & wall sliding, orthogonal & diagonal curb traversal, 30° ramp traversal, camera wall/ground obstruction & recovery, dynamic prop settling/sleeping, player pushing crates, mouse-drag look, touch look, blur reset, WASM MIME/failure handling, and repeated init/disposal.
- `[VERIFIED]` **Resolved in Task 005:** Synchronized `README.md`, `ROADMAP.md`, `ARCHITECTURE.md`, `SYSTEM_DESIGN.md`, `TECH_STACK.md`, `DECISIONS.md`, and `RISKS.md` with source configuration and Task 005 branch (`feature/task-005-havok-physics`).
- `[VERIFIED]` **Havok Unit-Mass Inertia & Prop Colliders (Phase 5 — 2026-12-03):** `@babylonjs/havok` `HP_Body_SetMassProperties` scales `inertia` by `mass` (`"Inertia for mass of 1"`), so `VehicleConfig.inertia` is `(1.52, 1.74, 0.58)`; 30 major thin-instanced props (lamps, trees, planters) now register static box colliders; production JS main chunk is `1,816.14 kB` (`456.64 kB` gzip; Vite 500 kB warning) alongside `HavokPhysics-BqNY-4N9.wasm` (`2,094.56 kB`, `668.98 kB` gzip). WebGPU `drawCalls` remains `"N/A"`, and physical mobile compatibility remains `[UNVERIFIED]`.
