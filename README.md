# Vice-City: Web Open World 3D Game Engine

[![Language](https://img.shields.io/badge/Language-TypeScript%205.x-blue.svg)](https://www.typescriptlang.org/)
[![Engine](https://img.shields.io/badge/3D%20Engine-Babylon.js%209.x-orange.svg)](https://doc.babylonjs.com/)
[![Graphics](https://img.shields.io/badge/Graphics-WebGPU%20%7C%20WebGL%202-green.svg)](https://www.w3.org/TR/webgpu/)
[![Physics](https://img.shields.io/badge/Physics-Havok%20V2-red.svg)](https://github.com/BabylonJS/havok)
[![Build](https://img.shields.io/badge/Bundler-Vite%208.x-purple.svg)](https://vite.dev/)
[![License](https://img.shields.io/badge/License-MIT-brightgreen.svg)](LICENSE)

An ambitious, highly optimized, browser-native 3D open-world action-adventure game engine and vertical slice. Built from the ground up with **TypeScript**, **Babylon.js**, **WebGPU** (with **WebGL 2** graceful fallback), and **Havok Physics V2**, delivering a rich open-world sandbox directly inside modern desktop and mobile web browsers without installations or plugins.

---

## 1. Project Vision & Originality Mandate

Vice-City is an **original intellectual property** inspired by the freedom, exploration, vehicular action, and dynamic gameplay of urban open-world classics. 

> [!IMPORTANT]
> **Strict Original IP Mandate:** Vice-City is developed under clean-room engineering standards. It contains **no** copyrighted maps, characters, dialogue, audio, radio stations, textures, or branding from existing commercial franchises (e.g., Grand Theft Auto / Rockstar Games titles). All environments, vehicles, mechanics, audio, and narratives are original or sourced under commercial open-source licenses.

---

## 2. Core Technology Stack

| Domain | Technology | Rationale |
|---|---|---|
| **Language** | [TypeScript](https://www.typescriptlang.org/) | Strict static typing, compile-time validation, refactoring safety |
| **3D Engine** | [Babylon.js](https://doc.babylonjs.com/) (`@babylonjs/core`) | Production web engine, native WebGPU, complete physics abstraction |
| **Graphics API** | [WebGPU](https://www.w3.org/TR/webgpu/) (Primary) & [WebGL 2](https://www.khronos.org/webgl/) (Fallback) | Next-generation compute/render pipeline with universal fallback |
| **Physics** | [Havok Physics V2](https://github.com/BabylonJS/havok) (`@babylonjs/havok`) | High-performance WASM physics simulation, character controller, MIT license |
| **Bundler** | [Vite](https://vite.dev/) | Instant HMR, lightweight ES modules, rapid development cycle |
| **Asset Pipeline** | [Blender](https://www.blender.org/) + [glTF 2.0 / GLB](https://www.khronos.org/gltf/) | Industry standard, KTX2/Basis Universal textures, Meshopt compression |

---

## 3. Target Hardware Profile

The engine is engineered specifically to run smoothly on constrained consumer hardware:

- **Reference Workstation:** Lenovo IdeaPad Slim 3i
  - **CPU:** Intel Core i3-1005G1 (2 Cores / 4 Threads @ 1.20 GHz – 3.40 GHz)
  - **RAM:** 8 GB DDR4 (shared with GPU; ~3.5 GB available for browser)
  - **GPU:** Integrated Intel UHD Graphics G1 (32 EUs)
  - **Storage:** 128 GB NVMe SSD (~80 GB free)
  - **OS:** Windows 11 Home
- **Mobile Target:** Mid-tier Android (Chrome 121+ / Vulkan) & iOS (Safari 16+ / Metal WebGPU)

---

## 4. Documentation Index

The project maintains comprehensive engineering documentation under the [`docs/`](docs/) directory and the persistent project memory system:

| Document | Description |
|---|---|
| [**brain.md**](brain.md) | **Central Project Memory & Navigation Hub** (Must-read for every session) |
| [**AGENTS.md**](AGENTS.md) | **Mandatory AI Coding Agent Operating Protocol & Rules** |
| [**docs/PRD.md**](docs/PRD.md) | Product Requirements Document: features, scope, acceptance criteria |
| [**docs/ARCHITECTURE.md**](docs/ARCHITECTURE.md) | System architecture, engine lifecycle, loop design, memory management |
| [**docs/SYSTEM_DESIGN.md**](docs/SYSTEM_DESIGN.md) | Detailed specifications for locomotion, vehicles, traffic, AI, audio |
| [**docs/TECH_STACK.md**](docs/TECH_STACK.md) | Dependency matrix, licensing records, versioning, technical rationale |
| [**docs/ROADMAP.md**](docs/ROADMAP.md) | Multi-phase development roadmap from Phase 0 to Phase 10 |
| [**docs/DECISIONS.md**](docs/DECISIONS.md) | Architecture Decision Records (ADRs) tracking all key technical choices |
| [**docs/RESEARCH_SOURCES.md**](docs/RESEARCH_SOURCES.md) | Authoritative technical research bibliography and official links |
| [**docs/RISKS.md**](docs/RISKS.md) | Risk register with severity, likelihood, and mitigation strategies |
| [**docs/DEVELOPMENT_WORKFLOW.md**](docs/DEVELOPMENT_WORKFLOW.md) | 10-step development cycle, code standards, verification procedures |
| [**docs/ASSET_PIPELINE.md**](docs/ASSET_PIPELINE.md) | Blender-to-glTF export rules, texture budgets, LOD standards |

---

## 5. Repository Structure

```text
Vice-City/
│
├── AGENTS.md                  # Mandatory AI Agent instructions & startup checklist
├── brain.md                   # Central persistent memory & current state
├── README.md                  # Project overview and navigation hub
├── index.html                 # Main application entry canvas & telemetry mount
├── package.json               # Pinned dependencies & scripts
├── pnpm-lock.yaml             # Pinned package lockfile
├── tsconfig.json              # Strict TypeScript compiler options
├── vite.config.ts             # Vite development & build configuration
│
├── src/                       # TypeScript engine and gameplay source
│   ├── assets/                # Runtime glTF 2.0 / GLB, KTX2 & Meshopt loader + manifest
│   │   ├── AssetLoader.ts     # Ref-counted AssetContainer cache & deduplicated GLB loads
│   │   ├── AssetRegistry.ts   # Manifest (coastal_kiosk, planter_meshopt, signage_ktx2)
│   │   └── CompressedAssetConfig.ts # Local `/decoders/` URL config & telemetry counters
│   ├── camera/                # Third-person on-foot & vehicle follow cameras
│   │   ├── CameraConfig.ts    # On-foot camera parameters (distance, damping, cushions)
│   │   ├── ThirdPersonCamera.ts # Spherical orbit & post-damping Havok probe clamping
│   │   └── VehicleCamera.ts   # Speed-adaptive vehicle follow camera sharing CameraProbe
│   ├── core/                  # Core engine lifecycle & backends
│   │   └── EngineFactory.ts   # Dual WebGPU / WebGL 2 bootstrapper with fallback
│   ├── environment/           # Modular 3D urban environment subsystem
│   │   ├── buildings/         # Procedural modular buildings & presets
│   │   ├── materials/         # Central shared PBR material library (32 materials)
│   │   ├── props/             # Thin-instanced street furniture + 30 static colliders
│   │   ├── roads/             # Avenue, intersections, sidewalks, curbs, markings & 30° ramp
│   │   ├── EnvironmentManager.ts # Environment orchestrator and lifecycle disposal
│   │   └── types.ts           # Building and prop interface specifications
│   ├── gameplay/              # Mode & interaction coordination
│   │   ├── ControlMode.ts     # ON_FOOT / ENTERING_VEHICLE / DRIVING / EXITING_VEHICLE
│   │   └── PlayerVehicleInteraction.ts # Edge-triggered entry, capsule teardown & exit clearance sweep
│   ├── input/                 # Unified input abstraction subsystem
│   │   ├── GamepadInput.ts    # HTML5 Gamepad API polling & deadzones (foot + vehicle)
│   │   ├── InputService.ts    # Aggregator with radial foot clamp & uncoupled driving axes
│   │   ├── InputTypes.ts      # Normalized InputState contract
│   │   ├── KeyboardMouseInput.ts # WASD, Shift, Space, F, pointer lock & blur protection
│   │   └── TouchInput.ts      # Mode-aware multi-touch joystick & driving action buttons
│   ├── interactions/          # Swept XZ mission triggers, NPC contacts & chunk-synced markers
│   │   ├── CheckpointTrigger.ts # Anti-tunneling segment-to-circle XZ swept overlap test
│   │   ├── InteractionManager.ts# Contact, pickup & delivery prompt arbiter (`[E]` / `ACT`)
│   │   ├── InteractionTypes.ts  # Candidate, target & spatial zone interaction schemas
│   │   ├── MissionContact.ts    # Stylized original NPC giver mesh + proximity ring visual
│   │   └── MissionMarkerVisual.ts# Chunk-aware glowing waypoint beacon & pickup crate visual
│   ├── missions/              # Event-driven mission engine & playable Phase 8 scenarios
│   │   ├── definitions/         # CoastalDelivery, AgainstTheClock, NeighborhoodContact
│   │   ├── MissionEvents.ts     # Typed MissionEventEmitter with recursion guard & clear()
│   │   ├── MissionManager.ts    # Active mission FSM, simulation timer & chunk unload survival
│   │   ├── MissionRegistry.ts   # Original mission & contact definition registry
│   │   └── MissionTypes.ts      # Discriminated union objectives & runtime metrics schemas
│   ├── navigation/            # Road, sidewalk & world-lattice objective routing
│   │   ├── NavigationTypes.ts # Directed waypoint, curve, intersection & crosswalk schemas
│   │   ├── ObjectiveNavigation.ts# Unloaded-chunk-safe BFS avenue router & compass bearing
│   │   ├── RoadGraph.ts       # Right-hand road traversal queries, smooth Bezier paths & RNG
│   │   ├── RoadGraphBuilder.ts# District road topology + graph validation against hazards
│   │   └── SidewalkGraph.ts   # Connected sidewalk loops, crosswalks & obstacle footprint table
│   ├── progression/           # Versioned credit balance & mission completion persistence
│   │   └── ProgressionState.ts  # `vice_city_progression_v1` `localStorage` store & reward cap
│   ├── pedestrians/           # Pooled procedural ambient pedestrian simulation
│   │   ├── PedestrianAgent.ts # Sidewalk wander, crosswalk yield/cross & avoidance steering
│   │   ├── PedestrianConfig.ts# Curbs, avoidance radii, speed & pool capacity constants
│   │   ├── PedestrianManager.ts # Deterministic spawn/recycle & crowd simulation stepping
│   │   ├── PedestrianModel.ts # Pooled low-poly instanced meshes with limb animation
│   │   ├── PedestrianPool.ts  # 24-slot pre-allocated Havok ANIMATED capsule proxy pool
│   │   └── PedestrianState.ts # Pedestrian finite state machine definitions
│   ├── physics/               # Havok Physics V2 subsystem
│   │   ├── CameraProbe.ts     # Volumetric sphere-cast probe for camera obstruction
│   │   ├── CharacterStep.ts   # Curb step-up sweep assist for PhysicsCharacterController
│   │   ├── CollisionLayers.ts # Bitmask collision categories and interaction masks
│   │   ├── DynamicPropFactory.ts # Crates, barrels, cones & 50-box stress benchmark
│   │   ├── PhysicsConfig.ts   # Fixed 60 Hz timestep, gravity, and prop physics defaults
│   │   ├── PhysicsDebug.ts    # Optional F4 PhysicsViewer, capsule, suspension rays & COM inspector
│   │   ├── PhysicsManager.ts  # Async Havok WASM loader, fixed accumulator, disposal
│   │   └── StaticColliderFactory.ts # Explicit static box collider registration
│   ├── player/                # Player character and Havok locomotion
│   │   ├── PlayerCharacter.ts # Stylized procedural 3D character & limb swing
│   │   ├── PlayerConfig.ts    # Character capsule & movement constants
│   │   ├── PlayerController.ts# PhysicsCharacterController wrapper & 7-state FSM
│   │   └── PlayerState.ts     # Movement state enum (IDLE, WALK, RUN, SPRINT, JUMP, FALL, LAND)
│   ├── rendering/             # Day-night atmosphere, shadows, lighting, LOD & adaptive quality
│   │   ├── AdaptiveQualityController.ts # Hysteresis-guarded runtime resolution scaling
│   │   ├── AtmosphereController.ts # Sun/ambient color grading & distance fog curves
│   │   ├── DayNightCycle.ts   # 24-hour solar arc & sunrise/midday/sunset/midnight presets
│   │   ├── DistanceFog.ts     # Coastal linear fog baseline helper
│   │   ├── GraphicsConfig.ts  # Day cycle length, light pool radius & retro-coastal palette
│   │   ├── GraphicsManager.ts # Unified atmosphere, sky, shadow, bloom & scaling facade
│   │   ├── GraphicsQuality.ts # Presets (auto/low/balanced/high) & `vice_city_graphics_v1`
│   │   ├── LightingManager.ts # Invariant-enabled pooled streetlamp PointLights + headlights
│   │   ├── LODManager.ts      # Hysteresis-based LOD 0/1/2 selector (decoupled from colliders)
│   │   ├── PostProcessManager.ts # `high`-tier HDR Bloom pipeline with clean teardown
│   │   ├── ShadowManager.ts   # Standard PCF & Cascaded Shadow Maps + chunk cutoff scoping
│   │   └── SkySystem.ts       # Unlit 64px LUT sky dome & solar disc tracking
│   ├── scene/                 # Scene creation & geometry management
│   │   ├── createCityScene.ts # Controllable city block + Havok physics + vehicle + ambient assembly
│   │   └── createTestScene.ts # 3D geometric test environment & orbit camera
│   ├── simulation/            # Ambient population orchestrator
│   │   └── AmbientSimulation.ts # Unified TrafficManager, PedestrianManager & IntersectionController
│   ├── traffic/               # Pooled kinematic ambient traffic simulation
│   │   ├── IntersectionController.ts # T-intersection reservation & pedestrian crosswalk handshake
│   │   ├── TrafficAgent.ts    # Waypoint following, corridor braking & staggered Havok raycasts
│   │   ├── TrafficConfig.ts   # Speed limits, spacing, pool size (12) & yield constants
│   │   ├── TrafficManager.ts  # Lane-aware spawn/despawn recycling & traffic stepping
│   │   └── TrafficVehiclePool.ts # 12-slot pre-allocated sedan pool with ANIMATED Havok bodies
│   ├── ui/                    # UI & diagnostic telemetry
│   │   ├── AmbientDebug.ts    # Optional F6 navigation debug overlay (dynamically updates on stream)
│   │   ├── DialoguePanel.ts   # Blocking mission briefing card (`Accept` / `Decline`)
│   │   ├── GraphicsDebug.ts   # Optional F9 atmosphere, shadow, light pool & decoder debug panel
│   │   ├── GraphicsSettings.ts # `[G]` Interactive graphics & time-of-day settings modal
│   │   ├── Minimap.ts         # Pre-cached `144×144` Canvas 2D road map, zoom & objective route
│   │   ├── MissionDebug.ts    # Optional F8 mission telemetry, state & quick-restart inspector
│   │   ├── MissionHUD.ts      # Active objective, step progress, credits, `[G]` & Dev UI toggle
│   │   ├── ObjectiveCompass.ts# Viewport-top bearing chevron, target label & meter distance
│   │   ├── Telemetry.ts       # Live performance HUD (FPS, lighting/shadows, WASM & JS heap)
│   │   ├── VehicleHUD.ts      # Synchronized speedometer (`km/h`), gear, grounded wheels & prompts
│   │   ├── VirtualJoystick.ts # Responsive floating thumbstick, `ACT` & driving overlay
│   │   └── WorldDebug.ts      # Optional `World Debug: OFF/ON (F7)` chunk border inspector
│   ├── vehicles/              # Raycast suspension passenger vehicle subsystem
│   │   ├── RaycastSuspension.ts # 4-wheel raycast spring-damper solver (-14 m/s² calibrated)
│   │   ├── VehicleConfig.ts   # Tuned chassis mass, Havok unit-mass inertia, tire & suspension tuning
│   │   ├── VehicleController.ts # Longitudinal traction, service brake, reverse, handbrake & grip
│   │   ├── VehicleEntity.ts   # Compound lower/cabin chassis Havok body & visual root
│   │   ├── VehicleManager.ts  # Substep stepping, visual wheel sync, out-of-world & spawn reset
│   │   ├── VehicleModel.ts    # Original retro procedural passenger coupe with spinning/steering wheels
│   │   └── VehicleTypes.ts    # Vehicle config, wheel & runtime telemetry types
│   ├── world/                 # Budgeted 64m spatial chunk streaming & cross-chunk navigation
│   │   ├── ChunkCoordinates.ts # World <-> 64m grid coordinate & seed hash helpers
│   │   ├── ChunkDescriptor.ts # Deterministic procedural layout descriptors (buildings/props/GLB)
│   │   ├── ChunkFactory.ts    # Sliced multi-stage LOD 0/1/2 builder & Havok static colliders
│   │   ├── ChunkManager.ts    # Active/cached ring orchestration, hysteresis & safety hydration
│   │   ├── ChunkResourceRegistry.ts # Shared MaterialLibrary & AssetLoader lifetime owner
│   │   ├── ChunkScheduler.ts  # 2.0 ms budgeted incremental queue, cancellation & retry handling
│   │   ├── WorldBoundary.ts   # Finite 384m x 256m world clamp helpers
│   │   ├── WorldChunk.ts      # Stateful container (UNLOADED..ACTIVE..UNLOADING) & generation token
│   │   ├── WorldConfig.ts     # 6x4 world grid, LOD distances, cache caps & fog parameters
│   │   ├── WorldLayout.ts     # Connected multi-district layout & road-arm connectivity
│   │   ├── WorldNavigation.ts # Dynamic cross-chunk stitched road & sidewalk graphs
│   │   └── WorldTypes.ts      # World streaming config, state & metrics schemas
│   ├── vite-env.d.ts          # Vite client asset type definitions (WASM ?url imports)
│   └── main.ts                # Application bootstrap & lifecycle handling
│
├── styles/                    # Application styling & HUD overlay CSS
│   └── main.css               # Fullscreen canvas styling & telemetry theme
│
├── screenshots/               # Verified automated test screenshots
│   ├── screenshot-webgpu.png  # WebGPU render capture
│   └── screenshot-webgl2.png  # WebGL 2 render capture
│
└── docs/                      # Core architectural & requirements documentation
    ├── PRD.md                 # Product Requirements Document
    ├── ARCHITECTURE.md        # Global software & engine architecture
    ├── SYSTEM_DESIGN.md       # Individual game system designs
    ├── TECH_STACK.md          # Technical stack evaluations & licenses
    ├── ROADMAP.md             # Dependency-aware development milestones
    ├── DECISIONS.md           # Architecture Decision Records (ADRs)
    ├── RESEARCH_SOURCES.md    # Bibliography of verified technical sources
    ├── RISKS.md               # Technical & project risk register
    ├── DEVELOPMENT_WORKFLOW.md# Step-by-step development process
    └── ASSET_PIPELINE.md      # 3D modeling, texture budgets & glTF export specs
```

---

## 6. Development Workflow & Gameplay Controls

> [!NOTE]
> **Phase 9: Atmospheric Graphics & Advanced Optimization `[VERIFIED - DESKTOP]`** (Desktop WebGPU/WebGL 2, `1280×720` & `390×844`, 600s Day `58–60 FPS` / 600s Night `59–61 FPS`, offline KTX2 & Meshopt decoding, and `20.24 MB` dist with maps / `6.65 MB` without maps verified; Blender DCC export `[BLOCKED]`/`[UNVERIFIED]`; `< 900 MB` OS process RAM & physical mobile devices `[UNVERIFIED]`). Adds a 24h retro-coastal `DayNightCycle`, unlit LUT `SkySystem`, invariant-enabled streetlamp `LightingManager` + vehicle `[L]` headlights, chunk-scoped `ShadowManager` (`standard` & `cascaded` CSM), `high`-tier Bloom, hysteresis `AdaptiveQualityController`, `[G]` `GraphicsSettings` (`vice_city_graphics_v1`), and `[F9]` `GraphicsDebug`.

### Gameplay Controls:
- **Desktop (Keyboard & Mouse):**
  - **Click Canvas:** Acquire Pointer Lock for third-person mouse-look (or hold Left Mouse Button and drag)
  - **On Foot:** `W / A / S / D` move, `Shift` sprint (up to `8.8 m/s`), `Space` jump, `F` enter nearby vehicle
  - **Driving:** `W / S` or `Up / Down` throttle / brake / reverse, `A / D` or `Left / Right` steer, `Space` handbrake, `F` exit vehicle (when speed ≤ 2.5 m/s), `R` reset overturned/stuck vehicle
  - **F4 (or Debug Panel):** Toggle Havok colliders, player capsule, vehicle suspension rays, contact markers, and center-of-mass inspector (`OFF` by default)
  - **F6 (or Debug Panel):** Toggle navigation debug overlay (`OFF` by default; refreshes dynamically across streamed chunks)
  - **Missions & UI Hotkeys:** `E` (or mobile `ACT`) talk to mission contact / deliver cargo, `Enter / E` accept dialogue, `Esc / X` decline dialogue, `K` quick-retry failed mission, `H` toggle Dev Telemetry & Debug panels, `F8` toggle Mission Debug inspector (`OFF` by default)
  - **Graphics & Atmosphere Hotkeys:** `G` (or HUD `Graphics [G]`) open Graphics & Atmosphere Settings modal, `L` toggle vehicle headlights, `F9` toggle Graphics Debug overlay (`OFF` by default)
  - **F7 (or Debug Panel):** `World Debug: OFF/ON (F7)` spatial chunk boundaries & streaming inspector (`OFF` by default)
  - **Mouse / Esc:** Spherical orbit camera look / release pointer lock
- **Mobile Touch (Touchscreen Devices):**
  - **On Foot:** Floating bottom-left thumbstick, right-half swipe camera orbit, `RUN`, `JUMP`, and contextual `ACT` / `DRIVE` buttons
  - **Driving:** Bottom-left `LEFT` / `RIGHT` steer buttons, bottom-right `GAS`, `BRAKE`, `HBK`, and `EXIT` buttons, plus right-half swipe look
- **Gamepad (Controllers):**
  - **On Foot:** Left stick move, Right stick camera orbit, `A` jump, `RT` / `L3` sprint, `Y` enter vehicle
  - **Driving:** `RT` throttle, `LT` brake/reverse, Left stick steer, `A` / `B` handbrake, `Y` exit vehicle

### Standard Developer Commands (pnpm):

```bash
# Install pinned dependencies
pnpm install

# Start local Vite development server with HMR
pnpm run dev

# Strict TypeScript type check (zero emit)
pnpm run typecheck

# Production build (TypeScript check + Vite bundler)
pnpm run build

# Preview production distribution bundle locally
pnpm run preview

# Run automated headless Chrome CDP test suite (WebGPU & WebGL 2 fallback)
pnpm run test:cdp

# Run comprehensive Havok physics V2 regression suite (WebGPU & WebGL 2)
pnpm run test:physics

# Run automated drivable vehicle, interaction, camera & HUD suite (WebGPU & WebGL 2)
pnpm run test:vehicle

# Run automated ambient traffic & intersection coordination suite (WebGPU & WebGL 2)
pnpm run test:traffic

# Run automated pedestrian AI, crosswalk & multi-config benchmark suite (WebGPU & WebGL 2)
pnpm run test:pedestrians

# Run automated spatial world streaming, 3-LOD, fog & GLB suite (WebGPU & WebGL 2 + benchmarks)
pnpm run test:world

# Run automated mission playthroughs, progression, HUD, minimap & 5-config benchmark suite
pnpm run test:missions

# Run atmospheric day/night, lighting, shadow, KTX2/Meshopt offline decoding & 10-config benchmark suite
pnpm run test:graphics

# Run sustained driving, open-world streaming, AI & mission profiling test (default 60s; supports SUSTAINED_SECONDS=600, SUSTAINED_TIME=day|night|cycle)
pnpm run test:sustained
```

---

## 7. License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.  
All third-party libraries (Babylon.js, Havok WASM, Vite) are verified under permissive open-source licenses (Apache 2.0 / MIT).
