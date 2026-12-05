# Project Risk Register & Mitigation Strategy — Vice-City Engine

> **Document Type:** Technical & Operational Risk Register  
> **Status:** Active Project Governance  
> **Repository Location:** `/docs/RISKS.md`  
> **Last Verified Date:** 2026-12-05  

---

## 1. Risk Evaluation Matrix

Risks are categorized by **Severity** (Impact on project viability) and **Likelihood** (Probability of occurrence):

| Risk ID | Risk Category & Description | Severity | Likelihood | Mitigation Strategy | Verification Requirement |
|---|---|---|---|---|---|
| **RSK-001** | **Target Hardware Memory Ceiling (8 GB Shared RAM)**: Windows 11 + IDE + Browser tab causes memory pressure and tab crashing. | High | High | Enforce strict < 1.0 GB tab memory budget; aggressive mesh disposal on chunk unload; zero memory leaks in render loop. | Profiler check: Run 30-min continuous movement test; verify heap remains flat. |
| **RSK-002** | **CPU Throttling on 2-Core / 4-Thread Laptop**: Sustained 100% CPU loads trigger thermal clock drops on slim chassis. | High | Medium | Decouple physics at fixed 60 Hz; raycast vehicle model; cap active traffic to 12 vehicles; clamp maximum delta time to 0.1s. | Measure CPU temperature and frame time stability during prolonged 15-min driving stress test. |
| **RSK-003** | **Integrated GPU Draw Call Bottleneck**: Intel UHD G1 integrated graphics suffers severe fill-rate and draw-call drops above 150 calls. | High | High | Merge static block geometry; utilize Babylon Thin Instances for all trees, street lamps, and barriers; aggressive frustum culling. | Frame debugger inspection: Draw calls must remain < 150 in dense city center. |
| **RSK-004** | **Texture VRAM Exhaustion**: Decompressed raw PNG/JPG textures exhaust shared system memory and crash the graphics driver. | High | High | Mandatory glTF KTX2 / Basis Universal compressed textures (`KHR_texture_basisu`); max texture dimensions 1024×1024 for buildings, 512×512 for props. | Texture memory profiler audit verifying VRAM usage stays < 128 MB. |
| **RSK-005** | **WebGPU Driver & Platform Fragmentation**: Certain Linux distros, older Androids, and older iOS versions fail to initialize WebGPU. | Medium | High | Automatic fallback to WebGL 2 via `EngineFactory.create`; feature-guard any WebGPU-specific compute shaders. | Dual-browser automated test: Verify clean launch in Chrome (WebGPU) and Firefox default (WebGL 2). |
| **RSK-006** | **Browser Context Loss / Tab Suspension**: Mobile OS or desktop sleep triggers WebGL context loss or WebGPU device loss. | Medium | Medium | Register `webglcontextlost` and `device.lost` observers; pause simulation when `document.hidden`; gracefully reload assets on restore. | Simulate context loss via `WEBGL_lose_context` extension; verify clean recovery. |
| **RSK-007** | **Physics Simulation CPU Stutter (Havok WASM)**: Large numbers of dynamic rigid bodies overwhelm single WASM thread. | Medium | Medium | Enable aggressive rigid-body sleeping (`PhysicsMotionType.DYNAMIC` sleeps when kinetic energy < threshold); limit dynamic props to 30. | Havok debug viewer audit verifying 90%+ of resting props enter sleep state within 2.0s. |
| **RSK-008** | **World Streaming Stutter / Hitching**: Loading glTF chunks on the fly creates noticeable frame drops (garbage collection / shader compilation). | High | Medium | Asynchronous chunk fetching; distribute mesh instantiation over multiple frames; pre-warm shared PBR shader materials. | Frame time histogram: 99% of frames must remain under 22ms during high-speed transit. |
| **RSK-009** | **Mobile Touch Latency & High-DPI Overhead**: Rendering at native 3x retina resolution melts mobile batteries and drops FPS to < 20. | High | High | Clamp device pixel ratio (`Math.min(window.devicePixelRatio, 1.5)`); implement dedicated touch virtual stick with pointer events. | Test on iPhone and mid-tier Android; confirm 30–60 FPS with responsive touch steering. |
| **RSK-010** | **Intellectual Property Infringement**: Accidental inclusion of copyrighted names, vehicle models, or audio from commercial franchises (GTA). | Critical | Low | Strict clean-room policy; original IP naming guidelines; all external assets checked against CC0/MIT licenses before inclusion. | Code & asset audit: Scan all strings and assets for trademarked names. |
| **RSK-011** | **Scope Creep & Premature Complexity**: Attempting to implement multiplayer, massive procedural cities, or complex physics prematurely. | High | Medium | Rigid milestone progression (Phases 0–10); strict PRD boundaries; no downstream phase code permitted until current phase passes quality gates. | Milestone review prior to approving each new task. |
| **RSK-012** | **AI Agent Hallucination & Drift**: Coding agents claiming features are implemented when no code exists on disk. | High | High | Mandatory startup protocol in `AGENTS.md`; central persistent memory in `brain.md`; strict verification tags (`[VERIFIED]`, `[PROPOSED]`, `[UNVERIFIED]`). | Mandatory Git status, source inspection, and build checks at the start and end of every task. |

---

## 2. Risk Mitigation Protocols

### 2.1 The "Low-End First" Testing Protocol
No performance feature is accepted based on high-end desktop testing. All frame time and memory validations must be executed on the **Lenovo IdeaPad Slim 3i** baseline machine with background applications running, reflecting real-world player constraints.

### 2.2 Clean-Room Asset Verification Protocol
Before any 3D model, sound sample, or texture is added to the repository:
1. Verify license is CC0, MIT, or commercial-safe CC-BY.
2. Confirm the model does not reproduce real-world automotive trademarks (e.g., Ferrari, Porsche) or copyrighted game designs.
3. Record the license, author, and URL in `docs/ASSET_PIPELINE.md`.

---

## 3. Empirical Risk Validation Milestones

### Phase 2 Validation (Task 003 — 2026-11-18)
- **RSK-001 (Memory Ceiling):** Empirical sustained 60-second headless Chrome stress test demonstrated stable, flat JS heap memory between 12.8 MB and 13.6 MB with no upward memory drift observed during the test window.
- **RSK-003 (Integrated GPU Draw Calls):** Implemented Babylon.js Thin Instances for 48 street props across 6 categories (12 base draw calls) and merged materials across 7 modular buildings and road markings. Total active meshes: 63, keeping draw calls well below the 150-call budget ceiling (~45–55 draw calls).
- **RSK-005 (Rendering Fallback):** Headless Chrome CDP testing verified both WebGPU (`WebGPUEngine`) and WebGL 2 fallback (`Engine` with `webglVersion >= 2`) delivering locked 60 FPS.

### Phase 3 Validation (Task 004 — 2026-11-18)
- **RSK-001 (Memory Stability under Dynamic Locomotion):** Empirical sustained 60-second headless Chrome stress test with continuous simulated character movement and camera orbiting showed a flat JS heap (15.7 MB to 14.3 MB, delta -1.4 MB) and locked 60 FPS.
- **RSK-009 (Input & Mobile Touch Latency):** Decoupled `InputService` with unified diagonal normalization ($\le 1.0$), pointer lock integration, stuck-key mitigation on window blur/visibility loss, and responsive multi-touch `VirtualJoystick` with `touch-action: none` and independent `pointerId` tracking.

### Phase 4 Validation (Task 005 — 2026-12-02)
- **RSK-002 & RSK-007 (Havok WASM 60 Hz & Body Sleeping):** Fixed 60 Hz accumulator in `PhysicsManager` (`maxSubStepsPerFrame = 4`, `scene.physicsEnabled = false`, tab-suspension accumulator reset) runs at 0.10–0.40 ms per step in normal gameplay. Under 50-box dynamic stress testing, active physics step peaked at 1.20 ms and dropped to 0.30–0.40 ms once all 50 bodies settled and entered Havok `ActivationState.INACTIVE` sleep within ~1.8s. Note: spawning 50 un-instanced meshes in a single frame causes a brief ~0.8s startup FPS dip (8–26 FPS) before recovering to 60 FPS.

### Phase 5 Validation (Task 006 — 2026-12-03)
- **RSK-001 & RSK-002 (600-Second Driving Soak at 1280×720):** Continuous 600s driving, braking, resetting, and `ON_FOOT` <-> `DRIVING` capsule cycling ran at `59–60 FPS` across all 120 samples (`16.7–17.0 ms` avg frame time, `0.00–0.40 ms` physics step, JS heap `24.1 -> 18.9 MB`, delta `-5.2 MB`).
- **Havok MassProperties Unit-Inertia Risk (Resolved):** Empirical telemetry revealed `HP_Body_SetMassProperties` scales user `inertia` by `mass` (`"Inertia for mass of 1"`). Calibrating unit-mass inertia `(1.52, 1.74, 0.58)` restored crisp yaw/roll response and prevented cornering understeer.
- **RSK-003 (Static Roadside Colliders):** Registered 30 static `PhysicsShapeBox` colliders for thin-instanced streetlamps, trees, and planters without adding visual draw calls (`52` static bodies total); verified obstacle stops cleanly on both player and vehicle.
- **RSK-001 (Sustained Physics Memory):** 60-second (18.3 MB -> 15.8 MB, delta -2.5 MB) and full 600-second / 10-minute (28.2 MB -> 17.6 MB, delta -10.6 MB, stabilizing at 15.1–18.3 MB) sustained Havok physics + player locomotion runs maintained locked 60 FPS with 0.00–0.30 ms physics step time.
- **RSK-005 (Dual Backend Physics Parity):** `test:physics`, `test:vehicle` (`75` assertions), `test:traffic` (`14` assertions), `test:pedestrians` (`10` assertions), and `test:browser` passed identically on both WebGPU and WebGL 2, plus production WASM MIME verification and WASM load-failure `.error-card` recovery check.
- **Remaining Risks for Phase 5:** Thin-instanced decorative street props (`PropFactory`) currently have no physics colliders; vehicle collision behavior against sidewalk furniture must be evaluated before Phase 5 vehicles drive onto sidewalks. Physical iOS/Android validation remains `[UNVERIFIED]`.

### Phase 6 Validation (Task 007 — 2026-12-04)
- **RSK-001 & RSK-002 (10-Vehicle / 20-Pedestrian Stress & 600s Soak):** Multi-configuration benchmarks (`762x428` & `1280x720`, WebGPU & WebGL 2) ran at `60.0–60.4 FPS` (`<= 21.2 ms` warmed max frame time, `0.20–0.30 ms` combined AI step). Post-fix 600-second sustained driving + ambient run (`1280x720`) held `60 FPS` across all samples (`0.00–0.40 ms` AI step, `159` continuous recycles, JS heap `24.2 -> 28.2 MB` within cyclic GC band).
- **RSK-011 / Gridlock Recovery Risk (Mitigated):** Initial 600s testing revealed traffic halting at 144 recycles when fallen dynamic props or queued cars created long non-player lane blockages; adding a `> 12s` non-player stall recycle guard restored uninterrupted 600s traffic circulation (`159` recycles) without relaxing `player` / `player_vehicle` yielding.
- **Remaining Risks for Phase 6:** Ambient actors use pooled kinematic `ANIMATED` bodies without damage/ragdoll states or global spatial chunk streaming (deferred to Phase 7+); physical iOS/Android browser testing remains `[UNVERIFIED]`.

### Phase 7 Validation (Task 008 — 2026-12-05)
- **RSK-001 & RSK-008 (600-Second Multi-Block Streaming Soak at 1280×720):** Continuous driving, walking, exiting/entering across districts triggered `393` chunk loads and `378` chunk unloads while holding `60 FPS` (`0.00–0.50 ms` steady streaming step, `3.60–15.30 ms` on explicit teleport flush) and bounded JS heap (`58.6 -> 60.5 MB`, `+1.9 MB` net over 10 minutes).
- **RSK-008 Cache-Ring Thrashing & Shared Material Bug (Resolved):** Eliminated outer `cheb == 2` eviction/re-queue thrashing via retention-biased cache-slot selection (`retainBonusSq = 16000`), split `ChunkFactory` build stages inside a `2.0 ms` `ChunkScheduler` budget, switched environment/road/prop/chunk disposal to `.dispose(false, false)` so shared `MaterialLibrary` shaders survive chunk unloads cleanly, and converted pooled ambient Havok bodies to active-only allocation.
- **Remaining Risks for Phase 7:** Because Blender is absent from workstation PATH, loaded GLB assets (`coastal_kiosk.glb`) are clean-room uncompressed binaries; `KHR_texture_basisu` (KTX2) and `EXT_meshopt_compression` remain `[UNVERIFIED]` until Phase 9. Explicit teleport transitions synchronously hydrate neighbor chunks (`3.6–15.3 ms`, ~`70–239 ms` frame spike during teleport). Physical mobile device testing remains `[UNVERIFIED]`.

### Phase 8 Validation & Hardening (Task 009 — 2026-12-05)
- **RSK-001 WebGPU Bind-Group Cache Leak Under Continuous Streaming (Resolved):** V8 heap snapshot diffing across 40–120 rapid chunk/mission cycles revealed Babylon.js `WebGPUCacheBindGroups._Cache` was retaining disposed chunk `GPUBindGroup` & cache-node trie entries (`+6,778 GPUBindGroup`s per 141 loads). Periodically calling `WebGPUCacheBindGroups.ResetCache()` inside `ChunkManager.handleChunkUnloading()` (every 10 unloads + on `dispose()`) eliminated bind-group cache accumulation cleanly while preserving hot `drawContext.bindGroups` paths, bounding 600s (`1280x720`, `502` loads / `487` unloads, `19` mission wins / `4,000 CR`) Post-GC live JS heap delta to `+13.4 MB` (`38.0 -> 51.4 MB`) with flat `16.1 MB` WASM heap at `59–60 FPS`.
- **RSK-008 Continuous Driving Preemption & Urgency Elimination (Resolved):** Active-ring priority preemption in `ChunkScheduler` eliminated emergency synchronous flushes during real uninterrupted 6-block driving (`drivingUrgentFlushes: 0` across `312.5 m` in both WebGPU & WebGL 2).
- **RSK-009 Responsive Mobile Mission HUD & Input Freeze (Verified in CDP Simulation):** Added blocking `DialoguePanel` simulation input freeze (`movedWhileDlgOpen === 0.00 m`), swept XZ `CheckpointTrigger` anti-tunneling, auto-collapsed dev HUD + top-right `104×104` minimap below `900px` width (`screenshots/mission-mobile.png`), and verified `ACT` interact flow cleanly.
- **Remaining Risks for Phase 8:** Full OS multi-process Chrome working-set `< 900 MB` verification, Blender DCC + KTX2/Meshopt asset compression pipeline, and physical Android/iOS touch hardware validation remain `[UNVERIFIED]`.

### Phase 9 Validation (Task 010 — 2026-12-05)
- **RSK-001 & RSK-003 (600-Second Day & Night Soaks + Night Shader Compilation Fix):** Calling `.setEnabled(true/false)` on dynamic night `PointLight` pool slots or vehicle `SpotLight` initially caused `365–1633 ms` WebGPU PBR shader recompilation hitches. Keeping active local light nodes enabled (`intensity = 0` when inactive/daytime whenever `maxLocalLights > 0`) plus chunk-cutoff shadow registration (`shadowDistance + 4m = 56m`, `58` casters at spawn) and `WebGPUCacheBindGroups.ResetCache()` on shadow/pipeline teardown stabilized 600s `1280×720` streaming at `59–61 FPS` steady (`Night` Post-GC heap `67.2 -> 65.8 MB`, `-1.4 MB` delta across `513` loads / `501` unloads; `Day` Post-GC heap `66.1 -> 59.2 MB`, `-6.9 MB` delta across `511` loads / `504` unloads).
- **RSK-004 (Offline KTX2 & Meshopt Bundle Discipline):** `public/decoders/` (`697.6 KB` local IIFE + WASMs) loads `EXT_meshopt_compression` and `KHR_texture_basisu` GLBs cleanly in Chrome (`0` external requests, `0` console errors), while keeping total `dist/` build footprint at `20.24 MB` (`6.65 MB` excluding `.map`).
- **Remaining Hardware / Scope Risks:** On the reference Intel UHD G1 GPU, `High` (`cascaded` CSM + Bloom, `40.6 FPS`) and `1920×1080 Balanced` (`29.9 FPS`) sit below 60 FPS under full shadow/fill-rate load, reinforcing `auto`/`balanced` `1280×720` + hysteresis resolution scaling (`1.0 -> 0.85 -> 0.72 -> 0.65`) as the safe default. Blender CLI DCC authoring (`[BLOCKED]`/`[UNVERIFIED]`), full OS multi-process working-set `< 900 MB` measurement (`[UNVERIFIED]`), and physical iOS/Android Safari/Chrome hardware testing (`[UNVERIFIED]`) remain open.

