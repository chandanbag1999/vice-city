import { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { EngineFactory } from "./core/EngineFactory";
import { createCityScene } from "./scene/createCityScene";
import { Telemetry } from "./ui/Telemetry";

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
      const inputState = current.input.getState() as Parameters<
        typeof current.interaction.stepSubstep
      >[1];
      current.interaction.stepSubstep(dt, inputState);
      current.ambient.step(
        dt,
        current.player.position,
        !current.interaction.isDriving,
        current.vehicles.vehicle.position,
        current.vehicles.runtimeState.speedMetersPerSec
      );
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

      current.input.update(Math.min(dt, 0.1));
      const inputState = current.input.getState();
      current.interaction.captureFrameInput(inputState);

      current.physics.advance(dt, stepSimulation);

      current.interaction.updateVisualsAndCamera(dt, inputState);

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

      current.scene.render();
    });

    window.addEventListener("resize", resize);
    window.addEventListener("beforeunload", cleanup);
    document.addEventListener("visibilitychange", visibility);

    if (new URLSearchParams(location.search).has("test")) {
      const recreateScene = async () => createCityScene(engine!, canvas, appContainer);
      Object.assign(window, { __game: { ...current, backend: result.backend, cleanup, recreateScene } });
    }
  } catch (error) {
    cleanup();
    displayFatalError(appContainer, error instanceof Error ? error.message : String(error));
  }
}

void bootstrap();
