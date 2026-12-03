import { PhysicsDebug } from "../physics/PhysicsDebug";
import { PhysicsManager } from "../physics/PhysicsManager";
import { DynamicPropFactory } from "../physics/DynamicPropFactory";
import { CameraProbe } from "../physics/CameraProbe";
import { Scene } from "@babylonjs/core/scene";
import { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { EnvironmentManager } from "../environment/EnvironmentManager";
import { InputService } from "../input/InputService";
import { PlayerCharacter } from "../player/PlayerCharacter";
import { PlayerController } from "../player/PlayerController";
import { ThirdPersonCamera } from "../camera/ThirdPersonCamera";
import { VehicleCamera } from "../camera/VehicleCamera";
import { VehicleManager } from "../vehicles/VehicleManager";
import { VehicleHUD } from "../ui/VehicleHUD";
import { PlayerVehicleInteraction } from "../gameplay/PlayerVehicleInteraction";
import { AmbientSimulation } from "../simulation/AmbientSimulation";
import { AmbientDebug } from "../ui/AmbientDebug";

export interface CitySceneResult {
  scene: Scene;
  camera: ThirdPersonCamera;
  vehicleCamera: VehicleCamera;
  environment: EnvironmentManager;
  player: PlayerController;
  input: InputService;
  physics: PhysicsManager;
  props: DynamicPropFactory;
  vehicles: VehicleManager;
  vehicleHud: VehicleHUD;
  interaction: PlayerVehicleInteraction;
  ambient: AmbientSimulation;
  ambientDebug: AmbientDebug;
  debug: PhysicsDebug;
  dispose(): void;
}

/**
 * Creates and initializes the Phase 5 Controllable City + Drivable Vehicle Scene:
 * - Natural sunny daylight lighting
 * - Modular urban block with explicit static colliders (roads, curbs, buildings, major roadside props)
 * - Havok Physics V2 simulation (60 Hz)
 * - Player character controller + retro procedural vehicle with 4-wheel raycast suspension
 * - Seamless ON_FOOT / DRIVING control transfer, camera switching, and driving HUD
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

    scene.clearColor = new Color4(0.62, 0.76, 0.92, 1.0);

    const ambientLight = new HemisphericLight("ambientDaylight", new Vector3(0, 1, 0), scene);
    ambientLight.diffuse = new Color3(0.76, 0.84, 0.96);
    ambientLight.groundColor = new Color3(0.22, 0.20, 0.18);
    ambientLight.intensity = 0.50;

    const sunLight = new DirectionalLight(
      "sunLight",
      new Vector3(-0.65, -0.85, -0.45).normalize(),
      scene
    );
    sunLight.diffuse = new Color3(1.0, 0.95, 0.86);
    sunLight.specular = new Color3(0.35, 0.35, 0.35);
    sunLight.intensity = 1.05;

    const environment = new EnvironmentManager(scene);
    cleanup.push(() => environment.dispose());

    const props = new DynamicPropFactory(physics, environment.materials);
    cleanup.push(() => props.dispose());

    const input = new InputService(canvas, appContainer);
    cleanup.push(() => input.dispose());

    const spawnPosition = new Vector3(0, 0.2, -10.0);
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

    const vehicles = new VehicleManager(scene, physics, environment.materials);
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

    const urlParams = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
    const ambientParam = urlParams?.get("ambient");
    const initTraffic = ambientParam === "0" ? 0 : ambientParam === "bench" ? 10 : undefined;
    const initPed = ambientParam === "0" ? 0 : ambientParam === "bench" ? 20 : undefined;

    const ambient = new AmbientSimulation(scene, physics, initTraffic, initPed);
    cleanup.push(() => ambient.dispose());

    const debug = new PhysicsDebug(physics, props, player, vehicles, interaction, appContainer);
    cleanup.push(() => debug.dispose());

    const ambientDebug = new AmbientDebug(scene, ambient, appContainer);
    cleanup.push(() => ambientDebug.dispose());

    return {
      scene,
      camera,
      vehicleCamera,
      environment,
      player,
      input,
      physics,
      props,
      vehicles,
      vehicleHud,
      interaction,
      ambient,
      ambientDebug,
      debug,
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
