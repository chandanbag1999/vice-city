# Technology Stack Reference — Vice-City Engine

> **Document Type:** Technical Stack Specification & Evaluation  
> **Status:** `[VERIFIED]` / Project Standard Baseline  
> **Architecture Level:** Non-Negotiable Core Stack  
> **Last Verified Date:** 2026-12-05  

---

## 1. Stack Overview & Classification

The technology stack is divided strictly into **Confirmed Core Technologies** (approved and mandated) and **Optional Candidate Libraries** (under evaluation).

```mermaid
graph TD
    subgraph Build & Core
        TS[TypeScript 5.x/7.x]
        Vite[Vite 8.x]
    end

    subgraph 3D & Graphics
        Babylon["Babylon.js 9.x (@babylonjs/core)"]
        WebGPU[WebGPU Primary API]
        WebGL2[WebGL 2 Fallback API]
    end

    subgraph Physics & Simulation
        Havok["Havok Physics V2 (@babylonjs/havok)"]
    end

    subgraph Content & Pipeline
        Blender[Blender 4.x DCC]
        glTF[glTF 2.0 / GLB Container]
        KTX2[KTX2 / Basis Universal]
        Meshopt[EXT_meshopt_compression]
    end

    Vite --> TS
    Babylon --> WebGPU
    Babylon --> WebGL2
    Babylon --> Havok
    Babylon --> glTF
    glTF --> KTX2
    glTF --> Meshopt
```

---

## 2. Confirmed Core Technologies

### 2.1 TypeScript
- **Purpose:** Primary application programming language.
- **Selection Rationale:** Static type verification, zero-overhead compile step, comprehensive IDE autocompletion, refactoring safety for complex 3D math and physics systems.
- **Key Capabilities:** Strict null checking, discriminated unions, generic constraints, ES module output.
- **Limitations:** Compiles down to JavaScript; no runtime performance advantages over raw hand-optimized JS.
- **Browser Compatibility:** Transpiled to ES2022+ targeting all modern browsers.
- **License:** Apache License 2.0.
- **Official Documentation:** [typescriptlang.org](https://www.typescriptlang.org/)
- **Selected Version:** `7.0.2` (Pinned stable in `package.json`).
- **Installed Status:** `[VERIFIED]` Installed in Phase 1 (Task 002).
- **Known Integration Risks:** Heavy typings in `@babylonjs/core` can increase compile times if not configured with `skipLibCheck: true`.

---

### 2.2 Babylon.js (`@babylonjs/core`)
- **Purpose:** Complete 3D web rendering engine, scene graph, asset loading, and physics plugin abstraction.
- **Selection Rationale:** Industry-standard 3D web engine with first-class native WebGPU support, built-in Havok physics plugin, complete glTF 2.0 loader ecosystem, active Microsoft backing, and zero external runtime dependencies.
- **Key Capabilities:**
  - `WebGPUEngine` / `Engine` automatic selection via custom async factory.
  - Granular ES6 module packaging enabling strict tree-shaking.
  - Thin instancing and hardware mesh instancing.
  - Dynamic cascaded shadow maps (CSM) and PBR materials.
  - Built-in `PhysicsCharacterController` and Physics V2 architecture.
- **Limitations:** Larger footprint than minimalist libraries (e.g., Three.js) if entire monolithic bundle is imported. Requires disciplined modular imports (`@babylonjs/core/...`).
- **Browser Compatibility:** All WebGPU and WebGL 2 capable browsers on Windows, macOS, Linux, Android, and iOS.
- **License:** Apache License 2.0.
- **Official Documentation:** [doc.babylonjs.com](https://doc.babylonjs.com/)
- **Selected Version:** `9.35.0` (`@babylonjs/core` & `@babylonjs/loaders` both pinned at `9.35.0` in `package.json` & `pnpm-lock.yaml`).
- **Installed Status:** `[VERIFIED]` `@babylonjs/core` installed in Phase 1 (Task 002); `@babylonjs/loaders@9.35.0` installed and verified for glTF 2.0 / GLB `AssetContainer` streaming in Phase 7 (Task 008).
- **Known Integration Risks:** WebGPU compute pipeline shader compilation stutters on first render if materials are not pre-warmed.

---

### 2.3 Vite
- **Purpose:** Development server, build bundler, and asset management toolchain.
- **Selection Rationale:** Near-instant hot module replacement (HMR), native ES module support in development, highly optimized Rollup-based production builds, minimal configuration overhead compared to Webpack.
- **Key Capabilities:** Built-in static asset handling, WebAssembly import support, fast production minification via esbuild/Rollup.
- **Limitations:** Requires specific plugin configuration (`vite-plugin-wasm` or static asset serving) for future WASM binaries.
- **Browser Compatibility:** Development requires modern browser with native ESM; production outputs standard browser bundles.
- **License:** MIT License.
- **Official Documentation:** [vite.dev](https://vite.dev/)
- **Selected Version:** `8.3.7` (Pinned stable in `package.json`).
- **Installed Status:** `[VERIFIED]` Installed in Phase 1 (Task 002).
- **Known Integration Risks:** Large WASM assets must be excluded from inlining or served with proper `application/wasm` MIME type.

---

### 2.4 WebGPU (Primary Rendering Backend)
- **Purpose:** Next-generation browser graphics and compute pipeline.
- **Selection Rationale:** Direct low-level access to modern GPU hardware, drastically lower CPU driver overhead compared to WebGL, compute shader capabilities, predictable multi-draw operations.
- **Key Capabilities:** Native bind groups, render bundles, compute shaders, modern shader language (WGSL).
- **Limitations:** **Not yet supported across all mobile hardware or legacy browsers.** Android requires Android 12+ and compatible Vulkan drivers (Chrome 121+); iOS Safari requires recent iOS versions with Metal WebGPU support; Linux support varies by distro and GPU driver. Requires asynchronous engine initialization.
- **Browser Compatibility:** Chrome/Edge (Windows/macOS/ChromeOS 113+), Safari (iOS/macOS 16.4+ on compatible hardware), Firefox (Windows 141+ stable, macOS/Linux expanding).
- **Specification:** [W3C WebGPU Candidate Recommendation](https://www.w3.org/TR/webgpu/)
- **License:** Open W3C / Khronos Standard.
- **Proposed Version:** W3C Standard.
- **Installed Status:** Browser-native API (tested at runtime in Phase 1).
- **Known Integration Risks:** GPU device loss (`device.lost`) must be caught to prevent permanent render freeze.

---

### 2.5 WebGL 2 (Fallback Rendering Backend)
- **Purpose:** Guaranteed rendering compatibility fallback when WebGPU is unavailable, unsupported, or fails to initialize.
- **Selection Rationale:** Ubiquitously supported across 99%+ of all active desktop and mobile web browsers. Essential for broad device coverage.
- **Key Capabilities:** 3D textures, uniform buffer objects, transform feedback, instanced rendering.
- **Limitations:** Higher CPU driver overhead, synchronous shader compilation bottlenecks, no compute shader support.
- **Browser Compatibility:** 99%+ global support across all desktop and mobile browsers.
- **Specification:** [Khronos WebGL 2.0 Specification](https://www.khronos.org/registry/webgl/specs/latest/2.0/)
- **License:** Open Khronos Standard.
- **Proposed Version:** WebGL 2.0.
- **Installed Status:** Browser-native API.
- **Known Integration Risks:** Higher draw-call sensitivity on integrated GPUs like Intel UHD Graphics G1.

---

### 2.6 Havok Physics V2 (`@babylonjs/havok`)
- **Purpose:** Core physics engine: rigid-body dynamics, vehicle suspension forces, character controller movement, collision detection.
- **Selection Rationale:** Industry-standard AAA physics solver compiled to high-speed WebAssembly; fully integrated with Babylon.js Physics V2 architecture (`HavokPlugin`); delivered under a permissive free-to-use MIT license.
- **Key Capabilities:** Sub-step determinism, continuous collision detection (CCD), specialized `PhysicsCharacterController`, compound shapes, raycast vehicle queries, 6DoF constraints.
- **Limitations:** Runs on WebAssembly (CPU thread); complex multi-body piles will stress 2-core laptop CPUs if not sleep-optimized.
- **Browser Compatibility:** All browsers supporting WebAssembly (WASM).
- **License:** **MIT License** (verified from `@babylonjs/havok` npm package and GitHub repository `BabylonJS/havok`).
- **Official Documentation:** [doc.babylonjs.com/features/featuresDeepDive/physics/havokPlugin](https://doc.babylonjs.com/)
- **Selected Version:** `1.3.14` (Pinned in `package.json` & `pnpm-lock.yaml`, compatible with `@babylonjs/core` `9.35.0`).
- **Installed Status:** `[VERIFIED]` Installed and integrated in Phase 4 (Task 005). Production WASM asset `HavokPhysics-BqNY-4N9.wasm` (`2,094,563` bytes, `668.98 kB` gzip) served with `application/wasm` MIME type via Vite `?url` asset import.
- **Known Integration Risks:** Must ensure `HavokPhysics()` async initialization resolves before enabling physics on the scene; `PhysicsManager.create()` catches WASM/init failures, clears the cached promise, and surfaces a fatal `.error-card` without entering the render loop.

---

### 2.7 Blender 4.x
- **Purpose:** Digital content creation (DCC) for 3D environment blocks, vehicle meshes, character modeling, and animation rigging.
- **Selection Rationale:** Industry-standard, fully open-source 3D production suite with native, robust Khronos glTF 2.0 export capabilities.
- **License:** GNU General Public License (GPL v3+). (Note: Art assets exported from Blender are owned 100% by the creator and are NOT subject to GPL).
- **Official Documentation:** [blender.org](https://www.blender.org/)
- **Proposed Version:** Blender 4.2 LTS / 4.3+.

---

### 2.8 glTF 2.0 / GLB Format with Offline KTX2 & Meshopt Decoders
- **Purpose:** Runtime 3D asset delivery container with geometry & GPU texture compression.
- **Selection Rationale:** "The JPEG of 3D"; native web format supported directly by `@babylonjs/loaders` 9.35.0 (`EXT_meshopt_compression` & `KHR_texture_basisu`).
- **Offline Bundle (`public/decoders/`, `697.6 KB` total):** `babylon.ktx2Decoder.js` (IIFE via `rolldown`), `meshopt_decoder.js` (`meshoptimizer@1.3.0`), `msc_basis_transcoder.js/wasm`, `uastc_*.wasm`, and `zstddec.wasm`, configured locally in `src/assets/CompressedAssetConfig.ts` with zero remote CDN fetches (`dist/` total `20.24 MB` with sourcemaps / `6.65 MB` without sourcemaps).
- **Verified Assets:** `coastal_kiosk.glb` (`7,560 B`), `coastal_planter_meshopt.glb` (`4,212 B`, Meshopt), `coastal_signage.ktx2` (`4,256 B`, UASTC 4×4), and `coastal_signage_ktx2.glb` (`9,088 B`, embedded KTX2). Note: Blender CLI DCC authoring remains `[BLOCKED]`/`[UNVERIFIED]`.
- **License:** Open Khronos Standard / MIT (`meshoptimizer`).
- **Official Specification:** [Khronos glTF 2.0 Specification](https://www.khronos.org/gltf/)

---

## 3. Optional & Candidate Libraries (Evaluation Matrix)

| Candidate Library | Purpose | License | Pros | Cons / Risks | Status |
|---|---|---|---|---|---|
| `@babylonjs/gui` | 2D / 3D In-Scene UI | Apache 2.0 | Integrated into scene graph, supports billboard 3D tags. | Adds bundle weight; redraws trigger GPU uploads. | `[PROPOSED]` Evaluate vs HTML/CSS DOM HUD in Phase 1. |
| `gl-matrix` | Standalone SIMD Math | MIT | Extremely fast raw array math. | Redundant with Babylon's optimized `Vector3` and `Matrix`. | `[DEPRECATED]` Do not add; use Babylon math. |
| `cannon.js` / `ammo.js` | Legacy Physics | MIT / zlib | Pure JS or older Bullet port. | Replaced by Havok V2; far worse performance. | `[DEPRECATED]` Forbidden in this project. |
| `gltf-validator` | Asset CI Validation | Apache 2.0 | Validates glTF compliance in build pipelines. | CLI tool, not bundled in runtime client. | `[PROPOSED]` Recommended for asset validation. |

---

## 4. Empirical Baseline Performance Benchmark Table

> **Benchmark Protocol:** Measured via automated Chrome DevTools Protocol test harness on the development workstation. Values not yet measured on physical devices are marked **TBD**.

| Test Run ID | Rendering Backend | Browser & Version | Device Platform | Canvas Buffer | DPR | Instant FPS | Avg FPS (Rolling 60) | Active Meshes | Draw Calls | Verification Status | Notes / Limitations |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **BM-001** | **WebGPU** (WebGPU1 engine) | Chrome 156.0.8078.80 | Lenovo IdeaPad Slim 3i (Core i3-1005G1, UHD G1, Win11) | 762 × 484 | 1.00 | **60 FPS** | **53–60 FPS** | 5 | N/A | `[VERIFIED]` | Phase 1 baseline; drawCalls counter not exposed on WebGPUEngine. |
| **BM-002** | **WebGL 2** (Parallel shaders) | Chrome 156.0.8078.80 (WebGPU disabled simulation) | Lenovo IdeaPad Slim 3i (Core i3-1005G1, UHD G1, Win11) | 762 × 484 | 1.00 | **60 FPS** | **59 FPS** | 5 | N/A | `[VERIFIED]` | Phase 1 automatic fallback verified. |
| **BM-003** | **WebGPU** + Havok `1.3.14` | Headless Chrome CDP | Core i3-1005G1 (4 logical CPUs, 7.75 GB RAM, Win11) | 762 × 428 | 1.00 | **60 FPS** | **60 FPS** | 76 | N/A | `[VERIFIED]` | Phase 4 (22 static / 9 dynamic / 1 animated body); Havok step 0.10–0.40 ms; 50-box stress active peak 1.20 ms, settled 0.30–0.40 ms. |
| **BM-004** | **WebGL 2** + Havok `1.3.14` | Headless Chrome CDP (WebGPU disabled) | Core i3-1005G1 (4 logical CPUs, 7.75 GB RAM, Win11) | 762 × 428 | 1.00 | **60 FPS** | **60 FPS** | 76 | N/A | `[VERIFIED]` | Phase 4 WebGL 2 fallback; Havok step 0.20–0.40 ms; JS Heap 24.8–27.5 MB. |
| **BM-007** | **WebGPU** Open-World (`test:world`) | Headless Chrome CDP | Core i3-1005G1 (4 logical CPUs, 8 GB RAM, Win11) | 1280 × 720 | 1.00 | **60 FPS** | **60.6 FPS** | 157 | N/A | `[VERIFIED]` | Phase 7 `9` active / `6` cached chunks (`LOD 5/6/4`, `53,094` tris, `2.95 MB` geo); `16.51 ms` avg (`20.2 ms` p95); `0.30 ms` Havok; `52.4 MB` JS heap. |
| **BM-008** | **WebGL 2** Open-World (`test:world`) | Headless Chrome CDP (WebGPU disabled) | Core i3-1005G1 (4 logical CPUs, 8 GB RAM, Win11) | 1280 × 720 | 1.00 | **60 FPS** | **60.6 FPS** | 157 | N/A | `[VERIFIED]` | Phase 7 fallback parity (`16.50 ms` avg, `19.0 ms` p95, `0.40 ms` Havok, `89.6 MB` JS heap); 600s soak held `60 FPS` (`58.6 -> 60.5 MB` heap, `393 loads / 378 unloads`). |
| **BM-009** | **WebGPU** Atmosphere & Graphics (`test:graphics` / `test:sustained`) | Headless Chrome CDP | Core i3-1005G1 (4 logical CPUs, 8 GB RAM, Win11) | 1280 × 720 | 1.00 | **58–60 FPS** | **57.6–60 FPS** (`Day` 43 / `High` 40.6 burst) | ~192–270 | N/A | `[VERIFIED]` | Phase 9 `Low` `60 FPS` (`0.85x`), `Night Balanced` `58.8 FPS`, `Night Stress` `57.6 FPS`; 600s `Day` (`58–60 FPS`, Post-GC `66.1 -> 59.2 MB` `-6.9 MB`) & 600s `Night` (`59–61 FPS`, `L:4`, Post-GC `67.2 -> 65.8 MB` `-1.4 MB`). |
| **BM-010** | **WebGL 2** Atmosphere & Graphics (`test:graphics`) | Headless Chrome CDP (WebGPU disabled) | Core i3-1005G1 (4 logical CPUs, 8 GB RAM, Win11) | 1280 × 720 | 1.00 | **60 FPS** | **59.5–60.1 FPS** | ~241 | N/A | `[VERIFIED]` | Phase 9 `Day Low` `60.1 FPS`, `Day Balanced` `59.5 FPS`, `Night Balanced` `60 FPS` (`L:3` local lights, offline KTX2/Meshopt `0` external reqs). |
| **BM-005** | WebGPU / WebGL 2 | Safari (iOS 17+) | iPhone 11 / A13 Bionic | TBD | TBD | TBD | TBD | TBD | TBD | `[UNVERIFIED]` | Pending physical device test. |
| **BM-006** | WebGPU / WebGL 2 | Chrome (Android 12+) | Mid-tier Snapdragon / Dimensity | TBD | TBD | TBD | TBD | TBD | TBD | `[UNVERIFIED]` | Pending physical device test. |
