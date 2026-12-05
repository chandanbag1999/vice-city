import { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Scene } from "@babylonjs/core/scene";
import { type Observer } from "@babylonjs/core/Misc/observable";
import { RenderingBackend } from "../core/EngineFactory";

interface PerformanceWithMemory extends Performance {
  readonly memory?: {
    readonly usedJSHeapSize: number;
  };
}

export class Telemetry {
  private readonly _container: HTMLElement;
  private readonly _engine: AbstractEngine;
  private readonly _scene: Scene;
  private readonly _backend: RenderingBackend;
  private readonly _canvas: HTMLCanvasElement;

  private _intervalId: number | null = null;
  private _renderObserver: Observer<Scene> | null = null;
  private _status = "Initializing";

  // Genuine frame-based rolling window (last 60 rendered frames)
  private readonly _historySize = 60;
  private readonly _frameTimeHistory: Float32Array;
  private _frameIndex = 0;
  private _frameCount = 0;
  private _rollingDeltaSum = 0;

  // Runtime player telemetry
  private _playerState = "IDLE";
  private _playerSpeed = 0;
  private _playerPosX = 0;
  private _playerPosY = 0;
  private _playerPosZ = 0;

  // Runtime vehicle & control mode telemetry
  private _controlMode = "ON_FOOT";
  private _vehicleSpeedKmh = 0;
  private _groundedWheels = 0;
  private _lastDomVehicleMode = "";
  private _lastDomVehicleSpeedKmh = -1;
  private _lastDomGroundedWheels = -1;
  private _controlModeEl: HTMLElement | null = null;
  private _vehicleEl: HTMLElement | null = null;

  // Runtime physics & ambient telemetry
  private _physicsStaticBodies = 0;
  private _physicsDynamicBodies = 0;
  private _physicsAnimatedBodies = 0;
  private _physicsStepMs = 0;
  private _vehicleUpdateMs = 0;
  private _totalSubstepMs = 0;
  private _trafficActive = 0;
  private _trafficCapacity = 0;
  private _pedActive = 0;
  private _pedCapacity = 0;
  private _trafficAiMs = 0;
  private _pedAiMs = 0;
  private _ambientTotalMs = 0;

  // World streaming & LOD telemetry
  private _streamSummary = "Legacy District";
  private _streamTiming = "--";
  private _geomMemorySummary = "--";
  private _wasmHeapMb: number | null = null;

  // Graphics, lighting, shadows & mission timing telemetry
  private _graphicsSummary = "--";
  private _renderScaleSummary = "100%";
  private _lightsSummary = "--";
  private _shadowsSummary = "--";
  private _texEstSummary = "--";
  private _missionStepMs = 0;

  constructor(
    container: HTMLElement,
    engine: AbstractEngine,
    scene: Scene,
    backend: RenderingBackend,
    canvas: HTMLCanvasElement
  ) {
    this._container = container;
    this._engine = engine;
    this._scene = scene;
    this._backend = backend;
    this._canvas = canvas;
    this._frameTimeHistory = new Float32Array(this._historySize);

    this.renderInitialUI();
    this._controlModeEl = document.getElementById("telemControlMode");
    this._vehicleEl = document.getElementById("telemVehicle");
    this.attachRenderObserver();
    this.startUpdating(150);
  }

  private renderInitialUI(): void {
    const badgeClass = this._backend === "WebGPU" ? "badge-webgpu" : "badge-webgl2";

    this._container.innerHTML = `
      <div class="telemetry-title">Vice-City Telemetry</div>
      <div class="telemetry-row">
        <span class="telemetry-label">Backend:</span>
        <span class="telemetry-value ${badgeClass}">${this._backend}</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Status:</span>
        <span class="telemetry-value" id="telemStatus">Initializing</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Control Mode:</span>
        <span class="telemetry-value" id="telemControlMode">ON_FOOT</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">FPS (Instant):</span>
        <span class="telemetry-value" id="telemFpsCurrent">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">FPS (60-Frame Avg):</span>
        <span class="telemetry-value" id="telemFpsAvg">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Frame Time (Avg / Max):</span>
        <span class="telemetry-value" id="telemFrameTime">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Active Meshes:</span>
        <span class="telemetry-value" id="telemMeshes">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Draw Calls:</span>
        <span class="telemetry-value" id="telemDrawCalls">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Bodies (S / D / A):</span>
        <span class="telemetry-value" id="telemPhysicsBodies">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Physics Step (Havok):</span>
        <span class="telemetry-value" id="telemPhysicsStep">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Sim (Veh / Step):</span>
        <span class="telemetry-value" id="telemSimTiming">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Traffic (Act / Pool):</span>
        <span class="telemetry-value" id="telemTrafficCount">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Pedestrians (Act / Pool):</span>
        <span class="telemetry-value" id="telemPedCount">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">AI Sim (Trf / Ped / Tot):</span>
        <span class="telemetry-value" id="telemAmbientTiming">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">World / Chunks:</span>
        <span class="telemetry-value" id="telemStreaming">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Stream (Step / Vis):</span>
        <span class="telemetry-value" id="telemStreamTiming">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Est. Geo / Tris:</span>
        <span class="telemetry-value" id="telemGeomMem">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Graphics / Time:</span>
        <span class="telemetry-value" id="telemGraphics">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Scale / Lights / Shd:</span>
        <span class="telemetry-value" id="telemLightingShadows">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Est. Tex / Mission:</span>
        <span class="telemetry-value" id="telemTexMission">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">WASM Heap:</span>
        <span class="telemetry-value" id="telemWasmHeap">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">JS Heap:</span>
        <span class="telemetry-value" id="telemJsHeap">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Vehicle Speed / Wh:</span>
        <span class="telemetry-value" id="telemVehicle">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Player State:</span>
        <span class="telemetry-value" id="telemPlayerState">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Player Speed:</span>
        <span class="telemetry-value" id="telemPlayerSpeed">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Player Pos:</span>
        <span class="telemetry-value" id="telemPlayerPos">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Canvas Buffer:</span>
        <span class="telemetry-value" id="telemResolution">--</span>
      </div>
      <div class="telemetry-row">
        <span class="telemetry-label">Device Pixel Ratio:</span>
        <span class="telemetry-value" id="telemDpr">${window.devicePixelRatio.toFixed(2)}</span>
      </div>
    `;
  }

  private attachRenderObserver(): void {
    this._renderObserver = this._scene.onAfterRenderObservable.add(() => {
      const dt = this._engine.getDeltaTime();
      if (dt > 0 && Number.isFinite(dt)) {
        const oldDt = this._frameTimeHistory[this._frameIndex] ?? 0;
        this._frameTimeHistory[this._frameIndex] = dt;
        this._rollingDeltaSum = this._rollingDeltaSum - oldDt + dt;
        this._frameIndex = (this._frameIndex + 1) % this._historySize;
        if (this._frameCount < this._historySize) {
          this._frameCount++;
        }

        if (this._frameIndex === 0) {
          let sum = 0;
          for (let i = 0; i < this._frameCount; i++) {
            sum += this._frameTimeHistory[i] ?? 0;
          }
          this._rollingDeltaSum = sum;
        }
      }
    });
  }

  private startUpdating(intervalMs: number): void {
    this._intervalId = window.setInterval(() => {
      this.refreshNow();
    }, intervalMs);
  }

  public refreshNow(): void {
    const statusEl = document.getElementById("telemStatus");
    const controlModeEl = document.getElementById("telemControlMode");
    const fpsCurrentEl = document.getElementById("telemFpsCurrent");
    const fpsAvgEl = document.getElementById("telemFpsAvg");
    const frameTimeEl = document.getElementById("telemFrameTime");
    const meshesEl = document.getElementById("telemMeshes");
    const drawCallsEl = document.getElementById("telemDrawCalls");
    const physicsBodiesEl = document.getElementById("telemPhysicsBodies");
    const physicsStepEl = document.getElementById("telemPhysicsStep");
    const simTimingEl = document.getElementById("telemSimTiming");
    const trafficCountEl = document.getElementById("telemTrafficCount");
    const pedCountEl = document.getElementById("telemPedCount");
    const ambientTimingEl = document.getElementById("telemAmbientTiming");
    const streamingEl = document.getElementById("telemStreaming");
    const streamTimingEl = document.getElementById("telemStreamTiming");
    const geomMemEl = document.getElementById("telemGeomMem");
    const graphicsEl = document.getElementById("telemGraphics");
    const lightingShadowsEl = document.getElementById("telemLightingShadows");
    const texMissionEl = document.getElementById("telemTexMission");
    const wasmHeapEl = document.getElementById("telemWasmHeap");
    const jsHeapEl = document.getElementById("telemJsHeap");
    const vehicleEl = document.getElementById("telemVehicle");
    const resolutionEl = document.getElementById("telemResolution");
    const dprEl = document.getElementById("telemDpr");
    const playerStateEl = document.getElementById("telemPlayerState");
    const playerSpeedEl = document.getElementById("telemPlayerSpeed");
    const playerPosEl = document.getElementById("telemPlayerPos");

    const currentFps = this._engine.getFps();

    let avgFps = 0;
    let avgDeltaMs = 0;
    let maxDeltaMs = 0;
    if (this._frameCount > 0 && this._rollingDeltaSum > 0) {
      avgDeltaMs = this._rollingDeltaSum / this._frameCount;
      if (avgDeltaMs > 0) {
        avgFps = 1000 / avgDeltaMs;
      }
      for (let i = 0; i < this._frameCount; i++) {
        const sample = this._frameTimeHistory[i] ?? 0;
        if (sample > maxDeltaMs) maxDeltaMs = sample;
      }
    }

    const engineAny = this._engine as unknown as { drawCalls?: number };
    const drawCallsValue = typeof engineAny.drawCalls === "number" ? engineAny.drawCalls : "N/A";

    const perfMem = (performance as PerformanceWithMemory).memory;
    const jsHeapText =
      perfMem && typeof perfMem.usedJSHeapSize === "number"
        ? `${(perfMem.usedJSHeapSize / 1048576).toFixed(1)} MB`
        : "N/A";

    if (this._status === "Initializing") {
      this._status = "Running";
    }

    const instFpsRounded = Math.round(Number.isFinite(currentFps) ? currentFps : 0);
    const avgFpsRounded = Math.round(Number.isFinite(avgFps) ? avgFps : 0);

    if (statusEl) statusEl.textContent = this._status;
    if (controlModeEl) controlModeEl.textContent = this._controlMode;
    if (fpsCurrentEl) fpsCurrentEl.textContent = instFpsRounded.toString();
    if (fpsAvgEl) fpsAvgEl.textContent = avgFpsRounded.toString();
    if (frameTimeEl) {
      frameTimeEl.textContent =
        this._frameCount > 0
          ? `${avgDeltaMs.toFixed(1)} / ${maxDeltaMs.toFixed(1)} ms`
          : "--";
    }
    if (meshesEl) meshesEl.textContent = this._scene.getActiveMeshes().length.toString();
    if (drawCallsEl) drawCallsEl.textContent = drawCallsValue.toString();
    if (physicsBodiesEl) {
      physicsBodiesEl.textContent = `${this._physicsStaticBodies} / ${this._physicsDynamicBodies} / ${this._physicsAnimatedBodies}`;
    }
    if (physicsStepEl) physicsStepEl.textContent = `${this._physicsStepMs.toFixed(2)} ms`;
    if (simTimingEl) {
      simTimingEl.textContent = `${this._vehicleUpdateMs.toFixed(2)} / ${this._totalSubstepMs.toFixed(2)} ms`;
    }
    if (trafficCountEl) trafficCountEl.textContent = `${this._trafficActive} / ${this._trafficCapacity}`;
    if (pedCountEl) pedCountEl.textContent = `${this._pedActive} / ${this._pedCapacity}`;
    if (ambientTimingEl) {
      ambientTimingEl.textContent = `${this._trafficAiMs.toFixed(2)} / ${this._pedAiMs.toFixed(2)} / ${this._ambientTotalMs.toFixed(2)} ms`;
    }
    if (streamingEl) streamingEl.textContent = this._streamSummary;
    if (streamTimingEl) streamTimingEl.textContent = this._streamTiming;
    if (geomMemEl) geomMemEl.textContent = this._geomMemorySummary;
    if (graphicsEl) graphicsEl.textContent = this._graphicsSummary;
    if (lightingShadowsEl) {
      lightingShadowsEl.textContent = `${this._renderScaleSummary} | ${this._lightsSummary} | ${this._shadowsSummary}`;
    }
    if (texMissionEl) {
      texMissionEl.textContent = `${this._texEstSummary} | ${this._missionStepMs.toFixed(2)} ms`;
    }
    if (wasmHeapEl) {
      wasmHeapEl.textContent = this._wasmHeapMb !== null ? `${this._wasmHeapMb.toFixed(1)} MB` : "N/A";
    }
    if (jsHeapEl) jsHeapEl.textContent = jsHeapText;
    if (vehicleEl) {
      this.syncVehicleDom(controlModeEl, vehicleEl);
    }
    if (resolutionEl) resolutionEl.textContent = `${this._canvas.width}×${this._canvas.height}`;
    if (dprEl) dprEl.textContent = window.devicePixelRatio.toFixed(2);
    if (playerStateEl) playerStateEl.textContent = this._playerState;
    if (playerSpeedEl) playerSpeedEl.textContent = `${this._playerSpeed.toFixed(1)} m/s`;
    if (playerPosEl) {
      playerPosEl.textContent = `${this._playerPosX.toFixed(1)}, ${this._playerPosY.toFixed(1)}, ${this._playerPosZ.toFixed(1)}`;
    }
  }

  public updatePlayer(state: string, speed: number, x: number, y: number, z: number): void {
    this._playerState = state;
    this._playerSpeed = speed;
    this._playerPosX = x;
    this._playerPosY = y;
    this._playerPosZ = z;
  }

  public updateVehicle(mode: string, speedKmh: number, groundedWheels: number): void {
    this._controlMode = mode;
    this._vehicleSpeedKmh = speedKmh;
    this._groundedWheels = groundedWheels;
    if (
      mode !== this._lastDomVehicleMode ||
      groundedWheels !== this._lastDomGroundedWheels ||
      Math.abs(speedKmh - this._lastDomVehicleSpeedKmh) >= 0.5 ||
      (speedKmh === 0 && this._lastDomVehicleSpeedKmh !== 0)
    ) {
      this.syncVehicleDom(this._controlModeEl, this._vehicleEl);
    }
  }

  private syncVehicleDom(modeEl: HTMLElement | null, vehicleEl: HTMLElement | null): void {
    if (modeEl && this._controlMode !== this._lastDomVehicleMode) {
      modeEl.textContent = this._controlMode;
    }
    if (vehicleEl) {
      vehicleEl.textContent = `${Math.max(0, this._vehicleSpeedKmh).toFixed(1)} km/h | ${this._groundedWheels}/4`;
    }
    this._lastDomVehicleMode = this._controlMode;
    this._lastDomVehicleSpeedKmh = this._vehicleSpeedKmh;
    this._lastDomGroundedWheels = this._groundedWheels;
  }

  public updatePhysics(
    staticCount: number,
    dynamicCount: number,
    animatedCount: number,
    havokStepMs: number,
    vehicleUpdateMs: number,
    totalSubstepMs: number
  ): void {
    this._physicsStaticBodies = staticCount;
    this._physicsDynamicBodies = dynamicCount;
    this._physicsAnimatedBodies = animatedCount;
    this._physicsStepMs = havokStepMs;
    this._vehicleUpdateMs = vehicleUpdateMs;
    this._totalSubstepMs = totalSubstepMs;
  }

  public updateAmbient(
    trafficActive: number,
    trafficCapacity: number,
    pedActive: number,
    pedCapacity: number,
    trafficAiMs: number,
    pedAiMs: number,
    ambientTotalMs: number
  ): void {
    this._trafficActive = trafficActive;
    this._trafficCapacity = trafficCapacity;
    this._pedActive = pedActive;
    this._pedCapacity = pedCapacity;
    this._trafficAiMs = trafficAiMs;
    this._pedAiMs = pedAiMs;
    this._ambientTotalMs = ambientTotalMs;
  }

  public updateStreaming(
    summary: string,
    timing: string,
    geomMemSummary: string,
    wasmHeapMb: number | null = null
  ): void {
    this._streamSummary = summary;
    this._streamTiming = timing;
    this._geomMemorySummary = geomMemSummary;
    this._wasmHeapMb = wasmHeapMb;
  }

  public updateGraphics(
    presetSummary: string,
    renderScaleSummary: string,
    lightsSummary: string,
    shadowsSummary: string,
    texEstSummary: string,
    missionStepMs: number
  ): void {
    this._graphicsSummary = presetSummary;
    this._renderScaleSummary = renderScaleSummary;
    this._lightsSummary = lightsSummary;
    this._shadowsSummary = shadowsSummary;
    this._texEstSummary = texEstSummary;
    this._missionStepMs = missionStepMs;
  }

  public setStatus(status: string): void {
    this._status = status;
    const statusEl = document.getElementById("telemStatus");
    if (statusEl) {
      statusEl.textContent = this._status;
    }
  }

  public dispose(): void {
    if (this._intervalId !== null) {
      clearInterval(this._intervalId);
      this._intervalId = null;
    }
    if (this._renderObserver !== null) {
      this._scene.onAfterRenderObservable.remove(this._renderObserver);
      this._renderObserver = null;
    }
    this._container.innerHTML = "";
  }
}
