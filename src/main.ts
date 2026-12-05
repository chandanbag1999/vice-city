import { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { EngineFactory } from "./core/EngineFactory";
import { InputState } from "./input/InputTypes";
import { createCityScene } from "./scene/createCityScene";
import { Telemetry } from "./ui/Telemetry";

const DIALOGUE_IDLE_INPUT: Readonly<InputState> = {
  moveX: 0,
  moveY: 0,
  lookX: 0,
  lookY: 0,
  sprint: false,
  jump: false,
  interact: false,
  interactVehicle: false,
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
};

/**
 * Safely constructs a DOM error card using textContent to prevent XSS / HTML injection.
 */
function displayFatalError(appContainer: HTMLElement, errorMsg: string): void {
  const existingCard = appContainer.querySelector(".error-card");
  if (existingCard) {
    existingCard.remove();
  }

  const errorCard = document.createElement("div");
  errorCard.className = "error-card";
  errorCard.setAttribute("role", "alert");
  errorCard.setAttribute("aria-live", "assertive");

  const errorTitle = document.createElement("div");
  errorTitle.className = "error-title";
  errorTitle.textContent = "Game Initialization Failed";

  const errorMessage = document.createElement("div");
  errorMessage.className = "error-message";

  const techDetail = document.createElement("p");
  techDetail.textContent = errorMsg;

  const guidance = document.createElement("p");
  guidance.style.marginTop = "12px";
  guidance.textContent =
    "Reload to retry. Graphics and Havok physics must both initialize before gameplay can start.";

  errorMessage.appendChild(techDetail);
  errorMessage.appendChild(guidance);
  errorCard.appendChild(errorTitle);
  errorCard.appendChild(errorMessage);
  appContainer.appendChild(errorCard);
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement | null;
  const telemetryContainer = document.getElementById("telemetryOverlay") as HTMLElement | null;
  const appContainer = document.getElementById("app");

  if (!canvas || !appContainer) {
    console.error("[Bootstrap] Canvas '#renderCanvas' or container '#app' not found in DOM.");
    return;
  }

  let engine: AbstractEngine | null = null;
  let city: Awaited<ReturnType<typeof createCityScene>> | null = null;
  let telemetry: Telemetry | null = null;
  let disposed = false;
  let suspended = document.hidden;

  const resize = (): void => {
    engine?.resize();
  };
  const visibility = (): void => {
    suspended = document.hidden;
    city?.input.reset();
    city?.physics.suspend();
  };
  const cleanup = (): void => {
    if (disposed) return;
    disposed = true;
    window.removeEventListener("resize", resize);
    window.removeEventListener("beforeunload", cleanup);
    document.removeEventListener("visibilitychange", visibility);
    engine?.stopRenderLoop();
    telemetry?.dispose();
    city?.dispose();
    engine?.dispose();
  };

  try {
    const result = await EngineFactory.create(canvas, {
      antialias: true,
      powerPreference: "high-performance",
    });
    engine = result.engine;
    city = await createCityScene(engine, canvas, appContainer);
    if (telemetryContainer) {
      telemetry = new Telemetry(telemetryContainer, engine, city.scene, result.backend, canvas);
    }

    const current = city;
    const stepSimulation = (dt: number): void => {
      const modalOpen = current.dialoguePanel.isOpen || current.graphicsSettings.isOpen;
      const inputState = modalOpen
        ? DIALOGUE_IDLE_INPUT
        : (current.input.getState() as Parameters<typeof current.interaction.stepSubstep>[1]);
      current.interaction.stepSubstep(dt, inputState as Parameters<typeof current.interaction.stepSubstep>[1]);

      if (current.chunkManager) {
        if (current.interaction.isDriving) {
          current.chunkManager.boundary.clampToWorldBounds(current.vehicles.vehicle.position);
        } else {
          current.chunkManager.boundary.clampToWorldBounds(current.player.position);
        }
      }

      current.ambient.step(
        dt,
        current.player.position,
        !current.interaction.isDriving,
        current.vehicles.vehicle.position,
        current.vehicles.runtimeState.speedMetersPerSec
      );

      current.stepMissionsSubstep(dt, suspended);
    };

    engine.onContextLostObservable.add(() => {
      suspended = true;
      current.input.reset();
      current.physics.suspend();
      telemetry?.setStatus("Context Lost");
    });
    engine.onContextRestoredObservable.add(() => {
      suspended = document.hidden;
      current.physics.suspend();
      telemetry?.setStatus("Running");
    });

    engine.runRenderLoop(() => {
      if (!engine || suspended || disposed) return;
      const dt = engine.getDeltaTime() / 1000;

      // 1. Sample normalized input & latch discrete edge actions (frozen while modal is open)
      const modalOpen = current.dialoguePanel.isOpen || current.graphicsSettings.isOpen;
      if (modalOpen) {
        current.input.reset();
      } else {
        current.input.update(Math.min(dt, 0.1));
      }
      const inputState = modalOpen ? DIALOGUE_IDLE_INPUT : current.input.getState();
      current.interaction.captureFrameInput(inputState);
      current.missions.interactions.captureFrameInput(inputState);

      // 2. Update spatial streaming & LODs outside active Havok step based on actual controlled entity
      if (current.chunkManager) {
        const focusPos = current.interaction.isDriving
          ? current.vehicles.vehicle.position
          : current.player.position;
        current.chunkManager.update(focusPos.x, focusPos.z, dt);
      }

      // 3. Advance single-owner fixed 60 Hz simulation (Player/Vehicle, Ambient AI, Missions, Havok step)
      current.physics.advance(dt, stepSimulation);

      // 4. Synchronize visual transforms, active camera rig, day/night atmosphere, and mission HUD
      current.interaction.updateVisualsAndCamera(dt, inputState);
      current.updateGraphicsFrame(dt, suspended);
      current.updateMissionPresentation();

      // 5. Update throttled telemetry metrics without allocations
      const playerState = current.player.getRuntimeState();
      const vehicleState = current.vehicles.runtimeState;
      const bodyCounts = current.physics.getBodyCounts();
      const ambientMetrics = current.ambient.getMetrics();

      telemetry?.updatePlayer(
        playerState.state,
        playerState.speed,
        current.player.position.x,
        current.player.position.y,
        current.player.position.z
      );
      telemetry?.updateVehicle(
        current.interaction.mode,
        vehicleState.speedKmh,
        vehicleState.groundedWheels
      );
      telemetry?.updatePhysics(
        bodyCounts.staticCount,
        bodyCounts.dynamicCount,
        bodyCounts.animatedCount,
        current.physics.stepMilliseconds,
        vehicleState.controllerUpdateMs,
        current.physics.totalSubstepMilliseconds
      );
      telemetry?.updateAmbient(
        ambientMetrics.trafficActive,
        ambientMetrics.trafficCapacity,
        ambientMetrics.pedActive,
        ambientMetrics.pedCapacity,
        ambientMetrics.trafficMs,
        ambientMetrics.pedMs,
        ambientMetrics.combinedMs
      );
      const wasmBytes = current.physics.getWasmHeapBytes();
      const wasmMb = wasmBytes !== null ? wasmBytes / 1048576 : null;
      if (current.chunkManager) {
        const sm = current.chunkManager.metrics;
        telemetry?.updateStreaming(
          `(${sm.currentChunkX},${sm.currentChunkZ}) A:${sm.activeCount} C:${sm.cachedCount} Q:${sm.queuedCount} LOD:${sm.lod0Count}/${sm.lod1Count}/${sm.lod2Count}`,
          `${sm.lastStreamStepMs.toFixed(2)}ms | ${sm.uniqueVisitedCount}/${sm.totalDefinedChunks}`,
          `${(sm.estimatedGeometryKb / 1024).toFixed(1)} MB | ${sm.activeTrianglesApprox} tris`,
          wasmMb
        );
      } else {
        telemetry?.updateStreaming("Legacy District", "N/A", "Fixed District", wasmMb);
      }

      const gm = current.graphics.metrics;
      const texEstKb = current.resources.materials.getEstimatedTextureMemoryBytes() / 1024;
      telemetry?.updateGraphics(
        `${gm.effectivePreset.toUpperCase()} (${gm.formattedTime} ${gm.phase})`,
        `${Math.round(gm.renderScale * 100)}%`,
        `P:${gm.activeLocalLights} H:${gm.headlightsActive ? "ON" : "OFF"}`,
        `${gm.shadowsMode}${gm.cascadedActive ? "(CSM)" : ""} ${gm.shadowCasters}c`,
        `${texEstKb.toFixed(0)} KB`,
        current.missions.metrics.stepMs
      );

      current.scene.render();
    });

    window.addEventListener("resize", resize);
    window.addEventListener("beforeunload", cleanup);
    document.addEventListener("visibilitychange", visibility);

    if (new URLSearchParams(location.search).has("test")) {
      const recreateScene = async () => createCityScene(engine!, canvas, appContainer);
      Object.assign(window, { __game: { ...current, telemetry, backend: result.backend, cleanup, recreateScene } });
    }
  } catch (error) {
    cleanup();
    displayFatalError(appContainer, error instanceof Error ? error.message : String(error));
  }
}

void bootstrap();
