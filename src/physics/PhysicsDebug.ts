import { PhysicsViewer } from "@babylonjs/core/Debug/physicsViewer";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PhysicsManager } from "./PhysicsManager";
import { DynamicPropFactory } from "./DynamicPropFactory";
import { PlayerController } from "../player/PlayerController";
import { DEFAULT_PLAYER_CONFIG } from "../player/PlayerConfig";

/**
 * Optional physics debug inspector.
 * 3D collider visualization (`PhysicsViewer` + wireframe player capsule) is disabled by default
 * and cleanly disposes all debug meshes, materials, observers, and timers when hidden or destroyed.
 */
export class PhysicsDebug {
  private viewer: PhysicsViewer | null = null;
  private capsule: Mesh | null = null;
  private readonly panel = document.createElement("div");
  private readonly toggleBtn = document.createElement("button");
  private readonly interval: number;
  private readonly onKeyDown: (e: KeyboardEvent) => void;

  constructor(
    private readonly physics: PhysicsManager,
    props: DynamicPropFactory,
    private readonly player: PlayerController,
    parent: HTMLElement
  ) {
    this.panel.className = "physics-controls";

    this.toggleBtn.type = "button";
    this.toggleBtn.textContent = "Colliders: OFF (F4)";
    this.toggleBtn.onclick = () => this.toggle();

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.textContent = "Reset props";
    resetBtn.onclick = () => {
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

    const status = document.createElement("div");
    status.className = "physics-debug-status";
    this.panel.append(this.toggleBtn, resetBtn, stressBtn, status);
    parent.append(this.panel);

    this.onKeyDown = (e: KeyboardEvent): void => {
      if (e.code === "F4") {
        e.preventDefault();
        this.toggle();
      }
    };
    window.addEventListener("keydown", this.onKeyDown);

    this.interval = window.setInterval(() => {
      const counts = this.physics.getBodyCounts();
      const sleeping = props.sleepingCount();
      status.textContent =
        `Havok | static ${counts.staticCount} | dyn ${counts.dynamicCount} ` +
        `| sleep ${sleeping}/${props.objects.length} | grounded ${this.player.isGrounded} ` +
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

    this.viewer = new PhysicsViewer(this.physics.scene);
    for (const body of this.physics.engine.getBodies()) {
      this.viewer.showBody(body);
    }

    this.capsule = MeshBuilder.CreateCapsule(
      "debug_player_capsule",
      {
        height: DEFAULT_PLAYER_CONFIG.characterHeight,
        radius: DEFAULT_PLAYER_CONFIG.characterRadius,
      },
      this.physics.scene
    );
    const mat = new StandardMaterial("debug_capsule", this.physics.scene);
    mat.wireframe = true;
    this.capsule.material = mat;
    this.capsule.parent = this.player.character.rootNode;
    this.capsule.position.y = DEFAULT_PLAYER_CONFIG.characterHeight / 2;
    this.toggleBtn.textContent = "Colliders: ON (F4)";
  }

  hide(): void {
    this.viewer?.dispose();
    this.viewer = null;
    this.capsule?.dispose(false, true);
    this.capsule = null;
    this.toggleBtn.textContent = "Colliders: OFF (F4)";
  }

  dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    this.hide();
    clearInterval(this.interval);
    this.panel.remove();
  }
}
