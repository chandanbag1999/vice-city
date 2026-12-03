import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CROSSWALK_ZONES, CrosswalkId, CrosswalkZone, RoadNode } from "./NavigationTypes";
import { buildDistrictRoadNodes } from "./RoadGraphBuilder";

export interface RoadGraphValidationReport {
  valid: boolean;
  nodeCount: number;
  spawnCount: number;
  terminalCount: number;
  errors: string[];
}

/**
 * Directed right-hand road network and intersection/crosswalk topology query service.
 */
export class RoadGraph {
  readonly nodes: readonly RoadNode[];
  readonly spawnNodes: readonly RoadNode[];
  readonly crosswalkZones: readonly CrosswalkZone[] = CROSSWALK_ZONES;
  private readonly _nodeMap = new Map<string, RoadNode>();
  private readonly _crosswalkMap = new Map<CrosswalkId, CrosswalkZone>();

  constructor() {
    const built = buildDistrictRoadNodes();
    this.nodes = built;
    const spawns: RoadNode[] = [];
    for (const node of built) {
      this._nodeMap.set(node.id, node);
      if (node.isSpawn) spawns.push(node);
    }
    this.spawnNodes = spawns;
    for (const cw of this.crosswalkZones) {
      this._crosswalkMap.set(cw.id, cw);
    }
  }

  public getNode(id: string): RoadNode | undefined {
    return this._nodeMap.get(id);
  }

  public getCrosswalk(id: CrosswalkId): CrosswalkZone | undefined {
    return this._crosswalkMap.get(id);
  }

  public pickNextNode(current: RoadNode, rng: () => number): RoadNode | null {
    if (current.nextNodeIds.length === 0) return null;
    if (current.nextNodeIds.length === 1) {
      return this._nodeMap.get(current.nextNodeIds[0]!) ?? null;
    }
    const idx = Math.floor(rng() * current.nextNodeIds.length) % current.nextNodeIds.length;
    return this._nodeMap.get(current.nextNodeIds[idx]!) ?? null;
  }

  /**
   * Checks structural graph integrity, valid node references, lane directionality,
   * and absence of paths crossing sidewalk slabs or the 30-deg stunt ramp.
   */
  public validate(): RoadGraphValidationReport {
    const errors: string[] = [];
    let terminalCount = 0;

    for (const n of this.nodes) {
      if (n.isTerminal) terminalCount++;
      if (!n.isTerminal && n.nextNodeIds.length === 0) {
        errors.push(`Non-terminal node ${n.id} has no outgoing edges`);
      }
      for (const nextId of n.nextNodeIds) {
        if (!this._nodeMap.has(nextId)) {
          errors.push(`Node ${n.id} references missing node ${nextId}`);
        }
      }
      // Verify within navigable road bounds (main avenue X in [-4.5, 4.5] OR side street X <= 18.0, Z in [4, 12])
      const inMain = Math.abs(n.position.x) <= 4.3 && n.position.z >= -34 && n.position.z <= 26;
      const inSide = n.position.x >= 4.0 && n.position.x <= 18.0 && n.position.z >= 4.2 && n.position.z <= 11.8;
      if (!inMain && !inSide) {
        errors.push(`Node ${n.id} out of road envelope at (${n.position.x.toFixed(2)}, ${n.position.z.toFixed(2)})`);
      }
      // Ensure wrong-way lane alignment isn't flipped on straight segments
      if (n.laneId === "AVENUE_NORTH" && n.position.x < 0) errors.push(`AVENUE_NORTH node ${n.id} on left side`);
      if (n.laneId === "AVENUE_SOUTH" && n.position.x > 0) errors.push(`AVENUE_SOUTH node ${n.id} on right side`);
      if (n.laneId === "SIDE_EAST" && n.position.z > 8.0) errors.push(`SIDE_EAST node ${n.id} on north side`);
      if (n.laneId === "SIDE_WEST" && n.position.z < 8.0) errors.push(`SIDE_WEST node ${n.id} on south side`);
    }

    if (this.spawnNodes.length === 0) {
      errors.push("No spawn nodes defined");
    }
    if (terminalCount === 0) {
      errors.push("No terminal nodes defined");
    }

    // Reachability check from every spawn node to at least one terminal node
    for (const spawn of this.spawnNodes) {
      const visited = new Set<string>();
      const queue: RoadNode[] = [spawn];
      let reachedTerminal = false;
      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (visited.has(cur.id)) continue;
        visited.add(cur.id);
        if (cur.isTerminal) {
          reachedTerminal = true;
          break;
        }
        for (const nextId of cur.nextNodeIds) {
          const nxt = this._nodeMap.get(nextId);
          if (nxt && !visited.has(nxt.id)) queue.push(nxt);
        }
      }
      if (!reachedTerminal) {
        errors.push(`Spawn node ${spawn.id} cannot reach any terminal node`);
      }
    }

    return {
      valid: errors.length === 0,
      nodeCount: this.nodes.length,
      spawnCount: this.spawnNodes.length,
      terminalCount,
      errors,
    };
  }

  public isPointNearRoadCenter(pos: Vector3, maxDist: number): boolean {
    for (const n of this.nodes) {
      const dx = n.position.x - pos.x;
      const dz = n.position.z - pos.z;
      if (dx * dx + dz * dz <= maxDist * maxDist) return true;
    }
    return false;
  }
}
