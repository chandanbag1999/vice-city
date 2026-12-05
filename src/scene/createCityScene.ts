import { PhysicsDebug } from "../physics/PhysicsDebug";
import { PhysicsManager } from "../physics/PhysicsManager";
import { DynamicPropFactory } from "../physics/DynamicPropFactory";
import { CameraProbe } from "../physics/CameraProbe";
import { Scene } from "@babylonjs/core/scene";
import { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { EnvironmentManager } from "../environment/EnvironmentManager";
import { InputService } from "../input/InputService";
import { PlayerCharacter } from "../player/PlayerCharacter";
import { PlayerController } from "../player/PlayerController";
import { ThirdPersonCamera } from "../camera/ThirdPersonCamera";
import { VehicleCamera } from "../camera/VehicleCamera";
import { DEFAULT_VEHICLE_CONFIG } from "../vehicles/VehicleConfig";
import { VehicleManager } from "../vehicles/VehicleManager";
import { VehicleHUD } from "../ui/VehicleHUD";
import { PlayerVehicleInteraction } from "../gameplay/PlayerVehicleInteraction";
import { AmbientSimulation } from "../simulation/AmbientSimulation";
import { AmbientDebug } from "../ui/AmbientDebug";
import { ChunkResourceRegistry } from "../world/ChunkResourceRegistry";
import { ChunkManager } from "../world/ChunkManager";
import { WorldNavigation } from "../world/WorldNavigation";
import { DEFAULT_WORLD_CONFIG } from "../world/WorldConfig";
import { WorldDebug } from "../ui/WorldDebug";
import { DistanceFog } from "../rendering/DistanceFog";
import { GraphicsManager } from "../rendering/GraphicsManager";
import { GraphicsSettings } from "../ui/GraphicsSettings";
import { GraphicsDebug } from "../ui/GraphicsDebug";
import { MissionManager } from "../missions/MissionManager";
import { MissionHUD } from "../ui/MissionHUD";
import { ObjectiveCompass } from "../ui/ObjectiveCompass";
import { Minimap } from "../ui/Minimap";
import { DialoguePanel } from "../ui/DialoguePanel";
import { MissionDebug } from "../ui/MissionDebug";

export type WorldSceneMode = "openworld" | "district";

export interface CitySceneResult {
  worldMode: WorldSceneMode;
  scene: Scene;
  camera: ThirdPersonCamera;
  vehicleCamera: VehicleCamera;
  resources: ChunkResourceRegistry;
  environment: EnvironmentManager | null;
  chunkManager: ChunkManager | null;
  worldNavigation: WorldNavigation | null;
  player: PlayerController;
  input: InputService;
  physics: PhysicsManager;
  props: DynamicPropFactory;
  vehicles: VehicleManager;
  vehicleHud: VehicleHUD;
  interaction: PlayerVehicleInteraction;
  ambient: AmbientSimulation;
  ambientDebug: AmbientDebug;
  worldDebug: WorldDebug;
  debug: PhysicsDebug;
  missions: MissionManager;
  missionHud: MissionHUD;
  objectiveCompass: ObjectiveCompass;
  minimap: Minimap;
  dialoguePanel: DialoguePanel;
  missionDebug: MissionDebug;
  graphics: GraphicsManager;
  graphicsSettings: GraphicsSettings;
  graphicsDebug: GraphicsDebug;
  stepMissionsSubstep(dt: number, isPaused: boolean): void;
  updateGraphicsFrame(dt: number, isPaused: boolean): void;
  updateMissionPresentation(): void;
  teleportControlled(x: number, z: number): void;
  dispose(): void;
}

/**
 * Creates the Vice-City urban scene in either:
 * - `"openworld"` (default): 24-block (384m x 256m) connected city streamed in 64m x 64m chunks
 *   with 3-tier LODs, coastal distance fog, GLB asset loading, and cross-chunk navigation.
 * - `"district"` (`?world=district`): Legacy Phase 2-6 compact district fixture preserved for
 *   deterministic baseline coordinate assertions.
 */
export async function createCityScene(
  engine: AbstractEngine,
  canvas: HTMLCanvasElement,
  appContainer: HTMLElement
): Promise<CitySceneResult> {
  const scene = new Scene(engine);
  const cleanup: (() => void)[] = [];
  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (let i = cleanup.length - 1; i >= 0; i--) cleanup[i]!();
    scene.dispose();
  };

  try {
    const physics = await PhysicsManager.create(scene);
    cleanup.push(() => physics.dispose());

    const urlParams = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
    const worldMode: WorldSceneMode = urlParams?.get("world") === "district" ? "district" : "openworld";
    const ambientParam = urlParams?.get("ambient");
    const initTraffic = ambientParam === "0" ? 0 : ambientParam === "bench" ? 10 : undefined;
    const initPed = ambientParam === "0" ? 0 : ambientParam === "bench" ? 20 : undefined;

    // Shared GPU materials + GLB AssetLoader owned centrally outside individual chunks
    const resources = new ChunkResourceRegistry(scene);
    cleanup.push(() => resources.dispose());

    let environment: EnvironmentManager | null = null;
    let chunkManager: ChunkManager | null = null;
    let worldNavigation: WorldNavigation | null = null;

    const spawnPosition = new Vector3(0, 0.2, -10.0);

    if (worldMode === "district") {
      environment = new EnvironmentManager(scene, resources.materials);
      cleanup.push(() => environment?.dispose());
    } else {
      worldNavigation = new WorldNavigation(DEFAULT_WORLD_CONFIG);
      chunkManager = new ChunkManager(
        scene,
        resources,
        DEFAULT_WORLD_CONFIG,
        spawnPosition.x,
        spawnPosition.z
      );
      cleanup.push(() => chunkManager?.dispose());
    }

    const propsPlazaOrigin =
      worldMode === "district" ? new Vector3(0, 0, 28.0) : new Vector3(11.0, 0.2, -13.0);
    const props = new DynamicPropFactory(physics, resources.materials, propsPlazaOrigin);
    cleanup.push(() => props.dispose());

    const input = new InputService(canvas, appContainer);
    cleanup.push(() => input.dispose());

    const character = new PlayerCharacter(scene);
    const player = new PlayerController(scene, character, spawnPosition);
    cleanup.push(() => player.dispose());

    const camera = new ThirdPersonCamera(scene, physics, {
      defaultDistance: 4.2,
      minDistance: 0.7,
      anchorHeight: 1.45,
    });
    cleanup.push(() => camera.dispose());
    camera.resetToAnchor(player.position, 0, 0.28);
    scene.activeCamera = camera.camera;

    const vehicleProbe = new CameraProbe(physics);
    cleanup.push(() => vehicleProbe.dispose());

    const vehicleCamera = new VehicleCamera(scene, vehicleProbe);
    cleanup.push(() => vehicleCamera.dispose());

    const vehicleConfig =
      worldMode === "district"
        ? DEFAULT_VEHICLE_CONFIG
        : {
            ...DEFAULT_VEHICLE_CONFIG,
            spawnPose: { position: new Vector3(2.15, 0.62, -13.5), yaw: 0 },
          };
    const vehicles = new VehicleManager(scene, physics, resources.materials, vehicleConfig);
    cleanup.push(() => vehicles.dispose());
    vehicleCamera.resetToVehicle(vehicles.vehicle.chassisNode);

    const vehicleHud = new VehicleHUD(appContainer);
    cleanup.push(() => vehicleHud.dispose());

    const interaction = new PlayerVehicleInteraction(
      scene,
      physics,
      player,
      vehicles,
      camera,
      vehicleCamera,
      input,
      vehicleHud
    );
    cleanup.push(() => interaction.dispose());

    if (chunkManager) {
      interaction.setBeforeResetCallback((rx, rz) => {
        chunkManager!.ensureImmediateNeighborhood(rx, rz, false);
      });
    }

    const ambient = new AmbientSimulation(
      scene,
      physics,
      initTraffic,
      initPed,
      20260701,
      worldNavigation
        ? {
            roadGraph: worldNavigation.roadGraph,
            sidewalkGraph: worldNavigation.sidewalkGraph,
          }
        : undefined
    );
    cleanup.push(() => ambient.dispose());

    if (chunkManager && worldNavigation) {
      chunkManager.setNavigationHooks({
        onChunkActivate: (chunk) => {
          worldNavigation!.registerChunk(chunk);
          ambient.handleChunkActivated(chunk);
        },
        onChunkDeactivate: (chunk) => {
          worldNavigation!.unregisterChunk(chunk.id);
          ambient.handleChunkUnloaded(chunk.id);
        },
      });
      if ((initTraffic ?? ambient.traffic.desiredActiveCount) > 0 || (initPed ?? ambient.pedestrians.desiredActiveCount) > 0) {
        ambient.reset(20260701);
      }
    }

    const districtFog = chunkManager ? null : new DistanceFog(scene);
    if (districtFog) cleanup.push(() => districtFog.dispose());
    const activeFog = chunkManager ? chunkManager.fog : districtFog;

    const graphics = new GraphicsManager(
      engine,
      scene,
      resources.materials,
      [camera.camera, vehicleCamera.camera],
      activeFog,
      DEFAULT_WORLD_CONFIG
    );
    cleanup.push(() => graphics.dispose());

    graphics.registerPersistentShadowCasters(character.getShadowCasterMeshes());
    graphics.registerPersistentShadowCasters(vehicles.vehicle.model.getShadowCasterMeshes());
    if (chunkManager) {
      chunkManager.setLodDistanceScale(graphics.lodDistanceScale);
    }

    const debug = new PhysicsDebug(physics, props, player, vehicles, interaction, appContainer);
    cleanup.push(() => debug.dispose());

    const ambientDebug = new AmbientDebug(scene, ambient, appContainer);
    cleanup.push(() => ambientDebug.dispose());

    const worldDebug = new WorldDebug(scene, chunkManager, appContainer);
    cleanup.push(() => worldDebug.dispose());

    // Missions, contacts, HUD, minimap, compass, dialogue & F8 debug (Phase 8)
    const missions = new MissionManager(scene, DEFAULT_WORLD_CONFIG);
    cleanup.push(() => missions.dispose());

    if (chunkManager && worldNavigation) {
      chunkManager.setNavigationHooks({
        onChunkActivate: (chunk) => {
          worldNavigation!.registerChunk(chunk);
          ambient.handleChunkActivated(chunk);
        },
        onChunkDeactivate: (chunk) => {
          worldNavigation!.unregisterChunk(chunk.id);
          ambient.handleChunkUnloaded(chunk.id);
        },
        onChunkResidentReady: (chunk) => {
          missions.handleChunkResidentReady(chunk.id);
          graphics.registerChunkGraphics(
            chunk.id,
            chunk.descriptor.bounds.originX,
            chunk.descriptor.bounds.originZ,
            chunk.shadowCasters,
            chunk.localLightCandidates
          );
        },
        onChunkWillUnload: (chunk) => {
          missions.handleChunkWillUnload(chunk.id);
          graphics.unregisterChunkGraphics(chunk.id);
        },
      });
      for (const chunk of chunkManager.chunksById.values()) {
        if (chunk.isResident) {
          missions.handleChunkResidentReady(chunk.id);
          graphics.registerChunkGraphics(
            chunk.id,
            chunk.descriptor.bounds.originX,
            chunk.descriptor.bounds.originZ,
            chunk.shadowCasters,
            chunk.localLightCandidates
          );
        }
      }
    } else {
      missions.handleChunkResidentReady("chunk_0_0");
    }

    const missionPromptEl = document.createElement("div");
    missionPromptEl.className = "mission-prompt";
    missionPromptEl.id = "missionPrompt";
    appContainer.appendChild(missionPromptEl);
    cleanup.push(() => missionPromptEl.remove());

    let devPanelsVisible = typeof window !== "undefined" ? window.innerWidth > 900 : true;
    const applyDevPanelsVisibility = (): boolean => {
      appContainer.classList.toggle("dev-ui-hidden", !devPanelsVisible);
      return devPanelsVisible;
    };
    const toggleDevPanels = (): boolean => {
      devPanelsVisible = !devPanelsVisible;
      return applyDevPanelsVisibility();
    };
    applyDevPanelsVisibility();
    cleanup.push(() => appContainer.classList.remove("dev-ui-hidden"));

    const graphicsSettings = new GraphicsSettings(appContainer, graphics, {
      onOpen: () => input.reset(),
      onClose: () => input.reset(),
      onSettingsChanged: (mgr) => {
        if (chunkManager) {
          chunkManager.setLodDistanceScale(mgr.lodDistanceScale);
        }
      },
    });
    cleanup.push(() => graphicsSettings.dispose());

    const graphicsDebug = new GraphicsDebug(
      engine,
      canvas,
      graphics,
      resources.materials,
      chunkManager,
      appContainer,
      () => graphicsSettings.open()
    );
    cleanup.push(() => graphicsDebug.dispose());

    const missionHud = new MissionHUD(appContainer, {
      onCancelMission: () => missions.cancelActiveMission(),
      onRestartMission: () => missions.restartMission(),
      onToggleDevPanels: toggleDevPanels,
      onOpenGraphicsSettings: () => graphicsSettings.toggle(),
    });
    missionHud.setDevPanelsVisibleLabel(devPanelsVisible);
    cleanup.push(() => missionHud.dispose());

    const objectiveCompass = new ObjectiveCompass(appContainer);
    cleanup.push(() => objectiveCompass.dispose());

    const minimap = new Minimap(appContainer, DEFAULT_WORLD_CONFIG);
    cleanup.push(() => minimap.dispose());

    const dialoguePanel = new DialoguePanel(appContainer, {
      onOpen: () => {
        missions.interactions.setDialogueOpen(true);
        input.reset();
        if (typeof document !== "undefined" && document.pointerLockElement) {
          document.exitPointerLock?.();
        }
      },
      onAccept: (missionId) => {
        missions.interactions.setDialogueOpen(false);
        input.reset();
        missions.startMission(missionId);
      },
      onDecline: () => {
        missions.interactions.setDialogueOpen(false);
        input.reset();
      },
    });
    cleanup.push(() => dialoguePanel.dispose());

    missions.setDialogueHandler((req) => {
      dialoguePanel.open(req.mission, req.contactName);
    });

    const missionDebug = new MissionDebug(missions, appContainer);
    cleanup.push(() => missionDebug.dispose());

    const onMissionHotkeys = (e: KeyboardEvent): void => {
      if (e.code === "KeyG" && !dialoguePanel.isOpen) {
        graphicsSettings.toggle();
      } else if (e.code === "KeyL" && !dialoguePanel.isOpen && !graphicsSettings.isOpen) {
        graphics.toggleHeadlights();
      } else if (e.code === "KeyH" && !dialoguePanel.isOpen && !graphicsSettings.isOpen) {
        const visible = toggleDevPanels();
        missionHud.setDevPanelsVisibleLabel(visible);
      } else if (e.code === "KeyK" && !dialoguePanel.isOpen && !graphicsSettings.isOpen && missions.lifecycleState === "FAILED") {
        missions.restartMission();
      }
    };
    window.addEventListener("keydown", onMissionHotkeys);
    cleanup.push(() => window.removeEventListener("keydown", onMissionHotkeys));

    const updateGraphicsFrame = (dt: number, isPaused: boolean): void => {
      const focusPos = interaction.isDriving ? vehicles.vehicle.position : player.position;
      graphics.update({
        dt,
        isPaused,
        focusX: focusPos.x,
        focusY: focusPos.y,
        focusZ: focusPos.z,
        isDriving: interaction.isDriving,
        vehiclePos: vehicles.vehicle.position,
        vehicleForward: vehicles.vehicle.chassisNode.forward,
      });
      if (chunkManager) {
        chunkManager.setLodDistanceScale(graphics.lodDistanceScale);
      }
      ambient.setNightFactor(graphics.metrics.nightFactor);
      vehicles.syncLights(graphics.metrics.headlightsActive);
    };

    const stepMissionsSubstep = (dt: number, isPaused: boolean): void => {
      const entityPos = interaction.isDriving ? vehicles.vehicle.position : player.position;
      const activeCam = interaction.isDriving ? vehicleCamera : camera;
      const speedMs = interaction.isDriving
        ? vehicles.runtimeState.speedMetersPerSec
        : player.getRuntimeState().speed;
      missions.step({
        dt,
        entityX: entityPos.x,
        entityY: entityPos.y,
        entityZ: entityPos.z,
        cameraYawRad: activeCam.yaw,
        isDriving: interaction.isDriving,
        speedMetersPerSec: speedMs,
        isDialogueOpen: dialoguePanel.isOpen,
        isPaused,
      });
    };

    let lastPromptText = "";
    const updateMissionPresentation = (): void => {
      const m = missions.metrics;
      const curObj = missions.currentObjective;
      const label = curObj ? curObj.locationLabel : null;

      missionHud.update(m);
      objectiveCompass.update(m, label);

      const nextPrompt = !dialoguePanel.isOpen ? (m.nearbyInteractPrompt ?? "") : "";
      if (nextPrompt !== lastPromptText) {
        lastPromptText = nextPrompt;
        if (nextPrompt.length === 0) {
          missionPromptEl.style.display = "none";
          missionPromptEl.textContent = "";
        } else {
          missionPromptEl.textContent = nextPrompt;
          missionPromptEl.style.display = "block";
        }
      }
      input.setMissionPromptVisible(nextPrompt.length > 0);

      const entityPos = interaction.isDriving ? vehicles.vehicle.position : player.position;
      let headingYaw = camera.yaw;
      if (interaction.isDriving) {
        const fwd = vehicles.vehicle.chassisNode.forward;
        headingYaw = Math.atan2(fwd.x, fwd.z);
      } else {
        headingYaw = player.character.rootNode.rotation.y;
      }

      let targetX: number | null = null;
      let targetZ: number | null = null;
      if (curObj && curObj.kind !== "enter_vehicle") {
        targetX = curObj.position.x;
        targetZ = curObj.position.z;
      }

      const g = missions.navigation.guidance;
      minimap.update(
        entityPos.x,
        entityPos.z,
        headingYaw,
        vehicles.vehicle.position.x,
        vehicles.vehicle.position.z,
        missions.registry.getAllContacts(),
        m,
        g.waypoints,
        g.waypointCount,
        targetX,
        targetZ
      );
    };

    const teleportPos = new Vector3();
    const teleportControlled = (x: number, z: number): void => {
      if (chunkManager) {
        chunkManager.ensureImmediateNeighborhood(x, z, false);
      }
      if (interaction.isDriving) {
        teleportPos.set(x, 0.62, z);
        vehicles.vehicle.resetPose({ position: teleportPos, yaw: 0 });
        vehicleCamera.resetToVehicle(vehicles.vehicle.chassisNode);
      } else {
        teleportPos.set(x, 0.25, z);
        player.setPosition(teleportPos);
        camera.resetToAnchor(player.position, camera.yaw, camera.pitch);
      }
    };

    return {
      worldMode,
      scene,
      camera,
      vehicleCamera,
      resources,
      environment,
      chunkManager,
      worldNavigation,
      player,
      input,
      physics,
      props,
      vehicles,
      vehicleHud,
      interaction,
      ambient,
      ambientDebug,
      worldDebug,
      debug,
      missions,
      missionHud,
      objectiveCompass,
      minimap,
      dialoguePanel,
      missionDebug,
      graphics,
      graphicsSettings,
      graphicsDebug,
      stepMissionsSubstep,
      updateGraphicsFrame,
      updateMissionPresentation,
      teleportControlled,
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
