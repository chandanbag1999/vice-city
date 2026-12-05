import { Scene } from "@babylonjs/core/scene";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { type Observer } from "@babylonjs/core/Misc/observable";
import { ChunkManager } from "../world/ChunkManager";

/**
 * Optional spatial streaming & LOD debug overlay (OFF by default).
 * Toggle via `F7` or the debug panel button without interfering with F4 (Physics) or F6 (Navigation).
 */
export class WorldDebug {
  private _enabled = false;
  private _borderLines: LinesMesh | null = null;
  private _observer: Observer<Scene> | null = null;

  private readonly _points: Vector3[][] = [];
  private readonly _colors: Color4[][] = [];

  private readonly _btn = document.createElement("button");
  private readonly _statusEl = document.createElement("div");
  private readonly _interval: number;
  private readonly _onKeyDown: (e: KeyboardEvent) => void;

  constructor(
    private readonly scene: Scene,
    private readonly chunkManager: ChunkManager | null,
    controlsParent: HTMLElement
  ) {
    this._btn.type = "button";
    this._btn.textContent = "World Streaming: OFF (F7)";
    this._btn.disabled = !this.chunkManager;
    this._btn.onclick = () => this.toggle();

    this._statusEl.className = "physics-debug-status";

    const targetPanel = controlsParent.querySelector(".physics-controls") ?? controlsParent;
    targetPanel.append(this._btn, this._statusEl);

    if (this.chunkManager) {
      for (const ch of this.chunkManager.chunksById.values()) {
        const b = ch.descriptor.bounds;
        const inset = 0.35;
        this._points.push([
          new Vector3(b.minX + inset, 0.32, b.minZ + inset),
          new Vector3(b.maxX - inset, 0.32, b.minZ + inset),
          new Vector3(b.maxX - inset, 0.32, b.maxZ - inset),
          new Vector3(b.minX + inset, 0.32, b.maxZ - inset),
          new Vector3(b.minX + inset, 0.32, b.minZ + inset),
        ]);
        this._colors.push(Array.from({ length: 5 }, () => new Color4(0.3, 0.3, 0.3, 1)));
      }
    }

    this._onKeyDown = (e: KeyboardEvent): void => {
      if (e.code === "F7") {
        e.preventDefault();
        this.toggle();
      }
    };
    window.addEventListener("keydown", this._onKeyDown);

    this._interval = window.setInterval(() => {
      if (!this.chunkManager) {
        this._statusEl.textContent = "World | Legacy District Fixture";
        return;
      }
      const m = this.chunkManager.metrics;
      this._statusEl.textContent =
        `Chunk (${m.currentChunkX},${m.currentChunkZ}) | A:${m.activeCount} C:${m.cachedCount} ` +
        `Q:${m.queuedCount} F:${m.failedCount} | LOD ${m.lod0Count}/${m.lod1Count}/${m.lod2Count} ` +
        `| ${m.lastStreamStepMs.toFixed(2)}ms`;
    }, 500);
  }

  public get isEnabled(): boolean {
    return this._enabled;
  }

  public toggle(): void {
    if (!this.chunkManager) return;
    if (this._enabled) this.hide();
    else this.show();
  }

  public show(): void {
    if (this._enabled || !this.chunkManager) return;
    this._enabled = true;
    this._btn.textContent = "World Streaming: ON (F7)";
    this.syncBorders();
    this._observer = this.scene.onBeforeRenderObservable.add(() => {
      this.syncBorders();
    });
  }

  private syncBorders(): void {
    if (!this.chunkManager) return;
    let idx = 0;
    for (const ch of this.chunkManager.chunksById.values()) {
      const pts = this._points[idx]!;
      const cols = this._colors[idx]!;
      let r = 0.25, g = 0.28, b = 0.32;
      let y = 0.32;

      if (ch.state === "ACTIVE") {
        if (ch.activeLod === 0) {
          r = 0.15; g = 0.95; b = 0.35; // Bright green: Active LOD0
        } else {
          r = 0.10; g = 0.85; b = 0.95; // Cyan: Active LOD1
        }
        y = 0.42;
      } else if (ch.state === "CACHED" || ch.state === "READY") {
        r = 0.98; g = 0.78; b = 0.12; // Amber: Cached LOD2
        y = 0.36;
      } else if (ch.state === "QUEUED" || ch.state === "LOADING") {
        r = 0.25; g = 0.55; b = 1.0; // Blue: Pending / Loading
      } else if (ch.state === "FAILED") {
        r = 1.0; g = 0.18; b = 0.18; // Red: Failed
      } else {
        // Park unloaded border rings below view cleanly
        y = -50;
      }

      for (let k = 0; k < pts.length; k++) {
        pts[k]!.y = y;
        cols[k]!.set(r, g, b, 1);
      }
      idx++;
    }

    if (this._borderLines) {
      this._borderLines = MeshBuilder.CreateLineSystem(
        "debug_world_chunk_borders",
        { lines: this._points, colors: this._colors, instance: this._borderLines },
        this.scene
      );
    } else {
      this._borderLines = MeshBuilder.CreateLineSystem(
        "debug_world_chunk_borders",
        { lines: this._points, colors: this._colors, updatable: true },
        this.scene
      );
      this._borderLines.isPickable = false;
    }
  }

  public hide(): void {
    this._enabled = false;
    this._btn.textContent = "World Streaming: OFF (F7)";
    if (this._observer) {
      this.scene.onBeforeRenderObservable.remove(this._observer);
      this._observer = null;
    }
    this._borderLines?.dispose(false, true);
    this._borderLines = null;
  }

  public dispose(): void {
    clearInterval(this._interval);
    window.removeEventListener("keydown", this._onKeyDown);
    this.hide();
    this._btn.remove();
    this._statusEl.remove();
  }
}
