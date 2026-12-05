import { Scene } from "@babylonjs/core/scene";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { type Observer } from "@babylonjs/core/Misc/observable";
import { CROSSWALK_ZONES } from "../navigation/NavigationTypes";
import { AmbientSimulation } from "../simulation/AmbientSimulation";

/**
 * Optional navigation graph & AI probe visualizer (OFF by default).
 * Toggle via `F6` or the debug panel button without disturbing F4 physics debugging.
 */
export class AmbientDebug {
  private _enabled = false;
  private _roadLines: LinesMesh | null = null;
  private _sidewalkLines: LinesMesh | null = null;
  private _crosswalkLines: LinesMesh | null = null;
  private _queryLines: LinesMesh | null = null;
  private _observer: Observer<Scene> | null = null;

  private readonly _queryPoints: Vector3[][] = [];
  private readonly _queryColors: Color4[][] = [];
  private readonly _cwPoints: Vector3[][] = [];
  private readonly _cwColors: Color4[][] = [];

  private readonly _btn = document.createElement("button");
  private readonly _statusEl = document.createElement("div");
  private readonly _interval: number;
  private readonly _onKeyDown: (e: KeyboardEvent) => void;

  constructor(
    private readonly scene: Scene,
    private readonly ambient: AmbientSimulation,
    controlsParent: HTMLElement
  ) {
    this._btn.type = "button";
    this._btn.textContent = "Navigation Debug: OFF (F6)";
    this._btn.onclick = () => this.toggle();

    this._statusEl.className = "physics-debug-status";

    const targetPanel = controlsParent.querySelector(".physics-controls") ?? controlsParent;
    targetPanel.append(this._btn, this._statusEl);

    for (let i = 0; i < this.ambient.traffic.config.maxPoolCapacity; i++) {
      this._queryPoints.push([new Vector3(), new Vector3()]);
      this._queryColors.push([new Color4(0.1, 0.9, 0.3, 1), new Color4(0.1, 0.9, 0.3, 1)]);
    }

    for (let i = 0; i < CROSSWALK_ZONES.length; i++) {
      const cw = CROSSWALK_ZONES[i]!;
      this._cwPoints.push([
        new Vector3(cw.minX, 0.12, cw.minZ),
        new Vector3(cw.maxX, 0.12, cw.minZ),
        new Vector3(cw.maxX, 0.12, cw.maxZ),
        new Vector3(cw.minX, 0.12, cw.maxZ),
        new Vector3(cw.minX, 0.12, cw.minZ),
      ]);
      this._cwColors.push(
        Array.from({ length: 5 }, () => new Color4(0.95, 0.8, 0.15, 1))
      );
    }

    this._onKeyDown = (e: KeyboardEvent): void => {
      if (e.code === "F6") {
        e.preventDefault();
        this.toggle();
      }
    };
    window.addEventListener("keydown", this._onKeyDown);

    this._interval = window.setInterval(() => {
      const m = this.ambient.getMetrics();
      const holders = this.ambient.intersection.activeHolderIds.join(",") || "none";
      this._statusEl.textContent =
        `AI | Trf ${m.trafficActive}/${m.trafficCapacity} (${m.trafficMs.toFixed(2)}ms) ` +
        `| Ped ${m.pedActive}/${m.pedCapacity} (${m.pedMs.toFixed(2)}ms) | Int:[${holders}]`;
    }, 500);
  }

  public get isEnabled(): boolean {
    return this._enabled;
  }

  public toggle(): void {
    if (this._enabled) {
      this.hide();
    } else {
      this.show();
    }
  }

  public show(): void {
    if (this._enabled) return;
    this._enabled = true;
    this._btn.textContent = "Navigation Debug: ON (F6)";

    // Static graph geometry rebuilt whenever enabled; refreshes cleanly if dynamic chunks stream
    this.buildStaticGraphLines();
    this.syncDynamicLines();
    this._lastNodeCount = this.ambient.roadGraph.nodes.length + this.ambient.sidewalkGraph.nodes.length;
    this._observer = this.scene.onBeforeRenderObservable.add(() => {
      const nodeCount = this.ambient.roadGraph.nodes.length + this.ambient.sidewalkGraph.nodes.length;
      if (nodeCount !== this._lastNodeCount) {
        this._lastNodeCount = nodeCount;
        this.rebuildGraphMeshes();
      }
      this.syncDynamicLines();
    });
  }

  private _lastNodeCount = 0;

  private rebuildGraphMeshes(): void {
    this._roadLines?.dispose(false, true);
    this._roadLines = null;
    this._sidewalkLines?.dispose(false, true);
    this._sidewalkLines = null;
    this.buildStaticGraphLines();
  }

  private buildStaticGraphLines(): void {
    // 1. Road Graph Lines
    const roadLines: Vector3[][] = [];
    const roadColors: Color4[][] = [];
    const straightCol = new Color4(0.15, 0.85, 0.98, 1);
    const turnCol = new Color4(0.98, 0.62, 0.12, 1);
    for (const node of this.ambient.roadGraph.nodes) {
      for (const nextId of node.nextNodeIds) {
        const next = this.ambient.roadGraph.getNode(nextId);
        if (!next) continue;
        const c = next.laneId.startsWith("TURN_") ? turnCol : straightCol;
        roadLines.push([
          new Vector3(node.position.x, 0.28, node.position.z),
          new Vector3(next.position.x, 0.28, next.position.z),
        ]);
        roadColors.push([c, c]);
      }
    }
    if (roadLines.length > 0) {
      this._roadLines = MeshBuilder.CreateLineSystem(
        "debug_ambient_road_graph",
        { lines: roadLines, colors: roadColors },
        this.scene
      );
      this._roadLines.isPickable = false;
    }

    // 2. Sidewalk Graph Lines
    const swLines: Vector3[][] = [];
    const swColors: Color4[][] = [];
    const swCol = new Color4(0.3, 0.95, 0.45, 1);
    const seen = new Set<string>();
    for (const node of this.ambient.sidewalkGraph.nodes) {
      for (const nid of node.neighborIds) {
        const key = node.id < nid ? `${node.id}|${nid}` : `${nid}|${node.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const nb = this.ambient.sidewalkGraph.getNode(nid);
        if (!nb) continue;
        swLines.push([
          new Vector3(node.position.x, node.position.y + 0.16, node.position.z),
          new Vector3(nb.position.x, nb.position.y + 0.16, nb.position.z),
        ]);
        swColors.push([swCol, swCol]);
      }
    }
    if (swLines.length > 0) {
      this._sidewalkLines = MeshBuilder.CreateLineSystem(
        "debug_ambient_sidewalk_graph",
        { lines: swLines, colors: swColors },
        this.scene
      );
      this._sidewalkLines.isPickable = false;
    }
  }

  private syncDynamicLines(): void {
    const occupied = new Set(this.ambient.intersection.getOccupiedCrosswalks());
    for (let i = 0; i < CROSSWALK_ZONES.length; i++) {
      const cw = CROSSWALK_ZONES[i]!;
      const active = occupied.has(cw.id);
      const r = active ? 1.0 : 0.95;
      const g = active ? 0.15 : 0.80;
      const b = active ? 0.85 : 0.15;
      const cols = this._cwColors[i]!;
      for (let k = 0; k < cols.length; k++) {
        cols[k]!.set(r, g, b, 1);
      }
    }

    if (this._crosswalkLines) {
      this._crosswalkLines = MeshBuilder.CreateLineSystem(
        "debug_ambient_crosswalks",
        { lines: this._cwPoints, colors: this._cwColors, instance: this._crosswalkLines },
        this.scene
      );
    } else {
      this._crosswalkLines = MeshBuilder.CreateLineSystem(
        "debug_ambient_crosswalks",
        { lines: this._cwPoints, colors: this._cwColors, updatable: true },
        this.scene
      );
      this._crosswalkLines.isPickable = false;
    }

    const agents = this.ambient.traffic.agents;
    const range = this.ambient.traffic.config.obstacleQueryRange;
    const halfLen = this.ambient.traffic.config.vehicleLength * 0.5;
    for (let i = 0; i < agents.length; i++) {
      const agent = agents[i]!;
      const pts = this._queryPoints[i]!;
      const cols = this._queryColors[i]!;
      if (!agent.active) {
        pts[0]!.set(0, -150, 0);
        pts[1]!.set(0, -150, 0);
        continue;
      }

      const ox = agent.position.x + agent.forward.x * halfLen;
      const oz = agent.position.z + agent.forward.z * halfLen;
      const dist = agent.obstacleDistance !== null ? Math.min(range, agent.obstacleDistance) : range;
      pts[0]!.set(ox, 0.72, oz);
      pts[1]!.set(ox + agent.forward.x * dist, 0.72, oz + agent.forward.z * dist);

      const blocked = agent.obstacleDistance !== null && agent.obstacleDistance < range;
      const r = blocked ? 1.0 : 0.15;
      const g = blocked ? 0.2 : 0.95;
      const b = blocked ? 0.15 : 0.35;
      cols[0]!.set(r, g, b, 1);
      cols[1]!.set(r, g, b, 1);
    }

    if (this._queryLines) {
      this._queryLines = MeshBuilder.CreateLineSystem(
        "debug_ambient_queries",
        { lines: this._queryPoints, colors: this._queryColors, instance: this._queryLines },
        this.scene
      );
    } else {
      this._queryLines = MeshBuilder.CreateLineSystem(
        "debug_ambient_queries",
        { lines: this._queryPoints, colors: this._queryColors, updatable: true },
        this.scene
      );
      this._queryLines.isPickable = false;
    }
  }

  public hide(): void {
    this._enabled = false;
    this._btn.textContent = "Navigation Debug: OFF (F6)";
    if (this._observer) {
      this.scene.onBeforeRenderObservable.remove(this._observer);
      this._observer = null;
    }
    this._roadLines?.dispose(false, true);
    this._roadLines = null;
    this._sidewalkLines?.dispose(false, true);
    this._sidewalkLines = null;
    this._crosswalkLines?.dispose(false, true);
    this._crosswalkLines = null;
    this._queryLines?.dispose(false, true);
    this._queryLines = null;
  }

  public dispose(): void {
    clearInterval(this._interval);
    window.removeEventListener("keydown", this._onKeyDown);
    this.hide();
    this._btn.remove();
    this._statusEl.remove();
  }
}
