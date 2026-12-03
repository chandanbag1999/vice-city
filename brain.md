# PROJECT MEMORY & CENTRAL BRAIN: VICE-CITY (OPEN-WORLD 3D BROWSER ENGINE)

> **Document Type:** Persistent Agentic Memory & Central Navigation Hub  
> **Status:** Active & Authoritative  
> **Repository Location:** Project Root (`/brain.md`)  
> **Operating Protocol:** See [AGENTS.md](AGENTS.md)  
> **Last Verification Date:** 2026-12-03 (Phase 4 Havok Physics V2 desktop, simulated touch, and 600s sustained stress test verified; physical mobile testing `[UNVERIFIED]`)  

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
- **Spatial Chunk Hypothesis:** World grid chunk size of **64m × 64m `[PROPOSED]`** is an initial spatial hypothesis subject to chunk streaming benchmarks.
- **Traffic & Crowd Simulation Hypothesis:** Max 12 active vehicles and 20 pedestrians `[PROPOSED]` are initial scaling hypotheses to be validated through CPU profiling.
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
| Project Git Repository | `[VERIFIED]` | Local branch `feature/task-005-havok-physics` branched from `feature/task-004-player-movement-camera-input` (`f297060`); connected to remote `origin` (https://github.com/chandanbag1999/vice-city.git). |
| Project Memory System | `[VERIFIED]` | Complete documentation suite established in root and `docs/` with portable relative Markdown links. |
| Build Toolchain (`package.json`, Vite, TS) | `[VERIFIED]` | `package.json`, `pnpm-lock.yaml`, strict `tsconfig.json`, and `vite.config.ts` pinned (`@babylonjs/core` 9.35.0, `@babylonjs/havok` 1.3.14, `typescript` 7.0.2, `vite` 8.3.7). |
| Engine Bootstrapper | `[VERIFIED]` | `src/core/EngineFactory.ts` with asynchronous WebGPU probing, WebGPUEngine init, explicit partial-failure disposal, and WebGL 2 fallback. |
| Scene & Canvas Mount | `[VERIFIED]` | `index.html`, `styles/main.css`, `src/scene/createCityScene.ts`, and `src/main.ts` running at 60 FPS in headless Chrome with context loss/restore handlers and Havok init error handling. |
| Telemetry Overlay | `[VERIFIED]` | `src/ui/Telemetry.ts` displaying live backend, instant/60-avg FPS, avg/max frame time, active meshes, static/dynamic physics body counts, physics step ms, JS heap (Chromium), player metrics, buffer resolution, and DPR. |
| Modular City Block Environment | `[VERIFIED]` | `src/environment/` subsystem registering 22 simplified static box colliders via `StaticColliderFactory` (15 road/terrain/curb/ramp + 7 building shells), keeping decorative trims, markings, and 48 thin-instanced props non-collidable. |
| Player Locomotion & Character Controller | `[VERIFIED]` | `src/player/PlayerController.ts` + `src/physics/CharacterStep.ts` using Havok `PhysicsCharacterController` capsule (`height: 1.80m`, `radius: 0.25m`), 0.18m curb step-up, 30° slope climbing with `isJumping` grounding, wall sliding, dynamic prop pushing, and procedural limb swing. |
| Third-Person Follow Camera | `[VERIFIED]` | `src/camera/ThirdPersonCamera.ts` + `src/physics/CameraProbe.ts` using volumetric `0.25m` sphere `shapeCast` against `CollisionLayers.world` applied before and after position damping, with consistent `_lookTarget` reset. |
| Unified Input Abstraction & Touch Controls | `[VERIFIED]` | `src/input/` and `src/ui/VirtualJoystick.ts` supporting Keyboard/Mouse, Gamepad API, and responsive multi-touch floating joystick and right-zone swipe look (`InputService` reads touch look deltas before clearing). |
| Havok Physics V2 Subsystem | `[VERIFIED]` | `src/physics/` (`PhysicsManager`, `PhysicsConfig`, `CollisionLayers`, `StaticColliderFactory`, `DynamicPropFactory`, `CameraProbe`, `CharacterStep`, `PhysicsDebug`) running at 60 Hz (`1/60s`, max 4 substeps) with 9 interactive props, 50-box stress mode, native sleeping, and `F4` debug viewer (`OFF` by default). |
| Vehicle Simulation | `[PROPOSED]` | Architectural design documented; no code written yet. |
| Traffic & NPC Simulation | `[PROPOSED]` | Architectural design documented; no code written yet. |
| Mobile Physical Compatibility | `[UNVERIFIED]` | Browser touch viewport meta configured; simulated in CDP test; physical mobile device benchmark pending. |

---

## 8. Development State

- **Current Development Phase:** **Phase 4: Havok Physics V2 & Interactive Objects `[VERIFIED - DESKTOP]`**
- **Last Completed Task:** `TASK 005: Havok Physics V2 & Interactive Objects (Phase 4) [VERIFIED - DESKTOP]` (2026-12-03): integrated `@babylonjs/havok` `1.3.14` (`HavokPhysics-BqNY-4N9.wasm`), fixed 60 Hz `PhysicsManager` stepping, `CollisionLayers`, `StaticColliderFactory`, `PhysicsCharacterController` + `CharacterStep` curb/ramp locomotion, `CameraProbe` post-damping camera hardening, `DynamicPropFactory` interactive area + 50-box stress mode, `PhysicsDebug` (`F4`, off by default), and extended `Telemetry` + CDP/physics/600s sustained regression suites.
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
- **Current Active Task:** `None (Awaiting Phase 5 Review & Approval)`
- **Next Approved Task:** `Phase 5: Drivable Vehicle Simulation [PROPOSED]` (awaiting explicit user review of Task 005).

---

## 9. Known Bugs, Technical Blockers & Limitations

1. **Hardware Limitation:** Intel Core i3-1005G1 has only 2 physical cores and integrated UHD G1 graphics. Heavy shader compilation causes brief frame drops unless precached.
2. **WebGPU Platform Variance:** WebGPU is supported natively on modern Windows Chrome/Edge/Firefox and macOS/iOS Safari, but Linux and certain older mobile devices require WebGL 2 fallback.
3. **WebGPU Telemetry Metric:** Babylon.js `WebGPUEngine` does not currently expose a single scalar `drawCalls` property; telemetry correctly displays `"N/A"` rather than inventing an unverified count.
4. **Context Dependency:** WebGPU requires a secure context (`https://` or `localhost`). In insecure HTTP contexts, the engine automatically falls back to WebGL 2.
5. **Mobile Physical Verification:** Mobile browser touch and GPU compatibility remains `[UNVERIFIED]` until physical iOS/Android device testing is conducted.
6. **Blender DCC & GLB Loading Pipeline Deferred:** Because Blender is not installed in the system PATH and `@babylonjs/loaders` is not yet installed in `package.json`, 3D environment geometry is procedurally assembled via modular Babylon.js primitives. glTF/GLB loading will be integrated in Phase 7.

---

## 10. Unresolved Technical Decisions (Open Questions)

- **UQ-001 (Physics Character Controller vs Kinematic Collider):** `[RESOLVED — ADR-011]` Adopted Babylon `PhysicsCharacterController` with `CharacterStep` vertical curb-assist and `CameraProbe`.
- **UQ-002 (Vehicle Architecture: Raycast Suspension vs 6DoF Havok Rig):** Benchmark raycast spring suspension (low CPU, high stability) versus full Havok 6DoF rigid-body constraints on target hardware.
- **UQ-003 (UI Framework Selection):** Evaluate lightweight HTML/CSS DOM overlays versus `@babylonjs/gui` for mobile touch buttons and HUD performance.

---

## 11. Critical Warnings & Agent Guardrails

1. **NEVER hallucinate code status:** If a file does not exist on disk, do not tell the user it is working.
2. **NEVER add commercial GTA assets:** Do not import models, names, audio, or textures from Grand Theft Auto or other commercial IPs.
3. **NEVER introduce heavy dependencies casually:** Every npm package must be justified, checked for bundle size, and verified for licensing.
4. **NEVER skip disposal logic:** Any entity or mesh created must be cleanly disposed of when destroyed or streamed out.

---

## 12. Verification & Audit Trail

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
- `[VERIFIED]` Production build passes; Vite warns about a `1,775.43 kB` minified main chunk (`446.76 kB` gzip) and bundles `HavokPhysics-BqNY-4N9.wasm` (`2,094.56 kB`, `668.98 kB` gzip). Physical mobile compatibility remains `[UNVERIFIED]`.
