import { PhysicsViewer } from "@babylonjs/core/Debug/physicsViewer";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { type Observer } from "@babylonjs/core/Misc/observable";
import { Scene } from "@babylonjs/core/scene";
import { PhysicsManager } from "./PhysicsManager";
import { DynamicPropFactory } from "./DynamicPropFactory";
import { PlayerController } from "../player/PlayerController";
import { DEFAULT_PLAYER_CONFIG } from "../player/PlayerConfig";
import { VehicleManager } from "../vehicles/VehicleManager";
import { PlayerVehicleInteraction } from "../gameplay/PlayerVehicleInteraction";

/**
 * Optional physics debug inspector (OFF by default).
 * Toggle via `F4` or button to inspect static colliders, dynamic props, player capsule,
 * vehicle compound chassis collider, suspension rays, wheel contacts, and center of mass.
 */
export class PhysicsDebug {
  private viewer: PhysicsViewer | null = null;
  private capsule: Mesh | null = null;
  private suspensionLines: LinesMesh | null = null;
  private contactMarkers: Mesh[] = [];
  private comMarker: Mesh | null = null;
  private debugMats: StandardMaterial[] = [];
  private renderObserver: Observer<Scene> | null = null;

  private readonly linePoints: Vector3[][] = [];
  private readonly lineColors: Color4[][] = [];
  private readonly comScratch = new Vector3();

  private readonly panel = document.createElement("div");
  private readonly toggleBtn = document.createElement("button");
  private readonly interval: number;
  private readonly onKeyDown: (e: KeyboardEvent) => void;

  constructor(
    private readonly physics: PhysicsManager,
    props: DynamicPropFactory,
    private readonly player: PlayerController,
    private readonly vehicles: VehicleManager,
    private readonly interaction: PlayerVehicleInteraction,
    parent: HTMLElement
  ) {
    this.panel.className = "physics-controls";

    this.toggleBtn.type = "button";
    this.toggleBtn.textContent = "Colliders: OFF (F4)";
    this.toggleBtn.onclick = () => this.toggle();

    const resetPropsBtn = document.createElement("button");
    resetPropsBtn.type = "button";
    resetPropsBtn.textContent = "Reset props";
    resetPropsBtn.onclick = () => {
      this.hide();
      props.reset(false);
    };

    const stressBtn = document.createElement("button");
    stressBtn.type = "button";
    stressBtn.textContent = "50-box test";
    stressBtn.onclick = () => {
      this.hide();
      props.reset(true);
    };

    const resetVehicleBtn = document.createElement("button");
    resetVehicleBtn.type = "button";
    resetVehicleBtn.textContent = "Reset vehicle";
    resetVehicleBtn.onclick = () => {
      this.interaction.resetVehicleAndMode(false);
    };

    const status = document.createElement("div");
    status.className = "physics-debug-status";
    this.panel.append(this.toggleBtn, resetPropsBtn, stressBtn, resetVehicleBtn, status);
    parent.append(this.panel);

    this.onKeyDown = (e: KeyboardEvent): void => {
      if (e.code === "F4") {
        e.preventDefault();
        this.toggle();
      } else if (e.code === "KeyR" && (this.interaction.isDriving || this.vehicles.runtimeState.isOverturned)) {
        e.preventDefault();
        this.interaction.resetVehicleAndMode(false);
      }
    };
    window.addEventListener("keydown", this.onKeyDown);

    for (let i = 0; i < 4; i++) {
      this.linePoints.push([new Vector3(), new Vector3()]);
      this.lineColors.push([new Color4(0, 1, 0, 1), new Color4(0, 1, 0, 1)]);
    }

    this.interval = window.setInterval(() => {
      const counts = this.physics.getBodyCounts();
      const sleeping = props.sleepingCount();
      const vehState = this.vehicles.runtimeState;
      status.textContent =
        `Havok | S:${counts.staticCount} D:${counts.dynamicCount} A:${counts.animatedCount} ` +
        `| sleep ${sleeping}/${props.objects.length} | wheels ${vehState.groundedWheels}/4 ` +
        `| step ${this.physics.stepMilliseconds.toFixed(2)} ms`;
    }, 500);
  }

  public get isEnabled(): boolean {
    return this.viewer !== null;
  }

  toggle(): void {
    if (this.viewer) {
      this.hide();
      return;
    }

    const scene = this.physics.scene;
    this.viewer = new PhysicsViewer(scene);
    for (const body of this.physics.engine.getBodies()) {
      this.viewer.showBody(body);
    }

    if (this.player.isCollisionActive) {
      this.capsule = MeshBuilder.CreateCapsule(
        "debug_player_capsule",
        {
          height: DEFAULT_PLAYER_CONFIG.characterHeight,
          radius: DEFAULT_PLAYER_CONFIG.characterRadius,
        },
        scene
      );
      const mat = new StandardMaterial("debug_capsule", scene);
      mat.wireframe = true;
      this.debugMats.push(mat);
      this.capsule.material = mat;
      this.capsule.parent = this.player.character.rootNode;
      this.capsule.position.y = DEFAULT_PLAYER_CONFIG.characterHeight / 2;
    }

    // Vehicle suspension rays, wheel contact points, and COM marker
    const contactMat = new StandardMaterial("debug_wheel_contact_mat", scene);
    contactMat.emissiveColor = new Color3(0.1, 0.95, 0.35);
    contactMat.disableLighting = true;
    this.debugMats.push(contactMat);

    const comMat = new StandardMaterial("debug_vehicle_com_mat", scene);
    comMat.emissiveColor = new Color3(1.0, 0.85, 0.1);
    comMat.disableLighting = true;
    this.debugMats.push(comMat);

    for (let i = 0; i < 4; i++) {
      const marker = MeshBuilder.CreateSphere(
        `debug_wheel_contact_${i}`,
        { diameter: 0.14, segments: 6 },
        scene
      );
      marker.material = contactMat;
      marker.isPickable = false;
      this.contactMarkers.push(marker);
    }

    this.comMarker = MeshBuilder.CreateSphere(
      "debug_vehicle_com",
      { diameter: 0.22, segments: 8 },
      scene
    );
    this.comMarker.material = comMat;
    this.comMarker.isPickable = false;

    this.syncVehicleDebugGeometry();
    this.renderObserver = scene.onBeforeRenderObservable.add(() => {
      this.syncVehicleDebugGeometry();
    });

    this.toggleBtn.textContent = "Colliders: ON (F4)";
  }

  private syncVehicleDebugGeometry(): void {
    const vehicle = this.vehicles.vehicle;
    const wheelStates = vehicle.wheelStates;

    for (let i = 0; i < wheelStates.length; i++) {
      const ws = wheelStates[i]!;
      const pts = this.linePoints[i]!;
      const cols = this.lineColors[i]!;
      pts[0]!.copyFrom(ws.rayOriginWorld);
      pts[1]!.copyFrom(ws.isGrounded ? ws.hitPointWorld : ws.rayEndWorld);

      const c = ws.isGrounded ? (ws.compression > 0.22 ? 1.0 : 0.0) : 1.0;
      const r = ws.isGrounded ? c : 1.0;
      const g = ws.isGrounded ? 1.0 : 0.15;
      cols[0]!.set(r, g, 0.15, 1);
      cols[1]!.set(r, g, 0.15, 1);

      const marker = this.contactMarkers[i];
      if (marker) {
        marker.isVisible = ws.isGrounded;
        if (ws.isGrounded) {
          marker.position.copyFrom(ws.hitPointWorld);
        }
      }
    }

    if (this.suspensionLines) {
      this.suspensionLines = MeshBuilder.CreateLineSystem(
        "debug_vehicle_suspension",
        {
          lines: this.linePoints,
          colors: this.lineColors,
          instance: this.suspensionLines,
        },
        this.physics.scene
      );
    } else {
      this.suspensionLines = MeshBuilder.CreateLineSystem(
        "debug_vehicle_suspension",
        {
          lines: this.linePoints,
          colors: this.lineColors,
          updatable: true,
        },
        this.physics.scene
      );
    }

    if (this.comMarker) {
      const worldMatrix = vehicle.chassisNode.computeWorldMatrix(false);
      Vector3.TransformCoordinatesToRef(
        vehicle.config.centerOfMassOffset,
        worldMatrix,
        this.comScratch
      );
      this.comMarker.position.copyFrom(this.comScratch);
    }
  }

  hide(): void {
    if (this.renderObserver) {
      this.physics.scene.onBeforeRenderObservable.remove(this.renderObserver);
      this.renderObserver = null;
    }
    this.viewer?.dispose();
    this.viewer = null;
    this.capsule?.dispose(false, true);
    this.capsule = null;
    this.suspensionLines?.dispose(false, true);
    this.suspensionLines = null;
    for (const marker of this.contactMarkers) {
      marker.dispose(false, true);
    }
    this.contactMarkers.length = 0;
    this.comMarker?.dispose(false, true);
    this.comMarker = null;
    for (const mat of this.debugMats) {
      mat.dispose();
    }
    this.debugMats.length = 0;
    this.toggleBtn.textContent = "Colliders: OFF (F4)";
  }

  dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    this.hide();
    clearInterval(this.interval);
    this.panel.remove();
  }
}
