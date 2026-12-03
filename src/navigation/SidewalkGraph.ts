import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CITY_BUILDING_PRESETS } from "../environment/buildings/buildingPresets";
import {
  PLANTER_INSTANCES,
  STREET_LAMP_INSTANCES,
  TREE_INSTANCES,
} from "../environment/props/propLayout";
import {
  CrosswalkId,
  DISTRICT_ROAD_METRICS,
  SidewalkNode,
  SidewalkZone,
  StaticObstacleFootprint,
} from "./NavigationTypes";

export interface SidewalkGraphValidationReport {
  valid: boolean;
  nodeCount: number;
  spawnCount: number;
  errors: string[];
}

/**
 * Connected pedestrian sidewalk & zebra-crosswalk navigation graph derived from
 * RoadSystem, CITY_BUILDING_PRESETS, and propLayout coordinates.
 */
export class SidewalkGraph {
  readonly nodes: readonly SidewalkNode[];
  readonly spawnNodes: readonly SidewalkNode[];
  readonly obstacles: readonly StaticObstacleFootprint[];
  private readonly _nodeMap = new Map<string, SidewalkNode>();

  constructor() {
    this.obstacles = this.buildStaticObstacleList();
    const built = this.buildSidewalkNodes();
    this.nodes = built;

    const spawns: SidewalkNode[] = [];
    for (const n of built) {
      this._nodeMap.set(n.id, n);
      if (n.isSpawn) spawns.push(n);
    }
    this.spawnNodes = spawns;
  }

  private buildStaticObstacleList(): StaticObstacleFootprint[] {
    const out: StaticObstacleFootprint[] = [];

    // Building shells (matching BuildingGenerator footprint after ±Math.PI/2 rotation: X width=depth, Z depth=width)
    for (const b of CITY_BUILDING_PRESETS) {
      const rot90 = Math.abs(Math.abs(b.rotationY ?? 0) - Math.PI / 2) < 0.1;
      const spanX = rot90 ? b.depth : b.width;
      const spanZ = rot90 ? b.width : b.depth;
      out.push({
        minX: b.position.x - spanX * 0.5 - 0.35,
        maxX: b.position.x + spanX * 0.5 + 0.35,
        minZ: b.position.z - spanZ * 0.5 - 0.35,
        maxZ: b.position.z + spanZ * 0.5 + 0.35,
      });
    }

    // Streetlamps (0.26m pole + ped radius 0.35m)
    for (const lamp of STREET_LAMP_INSTANCES) {
      out.push({
        minX: lamp.position.x - 0.45,
        maxX: lamp.position.x + 0.45,
        minZ: lamp.position.z - 0.45,
        maxZ: lamp.position.z + 0.45,
      });
    }

    // Trees (1.45m planter base + margin)
    for (const tree of TREE_INSTANCES) {
      out.push({
        minX: tree.position.x - 0.95,
        maxX: tree.position.x + 0.95,
        minZ: tree.position.z - 0.95,
        maxZ: tree.position.z + 0.95,
      });
    }

    // Planters (1.78m x 0.68m rotated or unrotated — PropFactory places depth=1.78 along Z)
    for (const planter of PLANTER_INSTANCES) {
      out.push({
        minX: planter.position.x - 0.62,
        maxX: planter.position.x + 0.62,
        minZ: planter.position.z - 1.12,
        maxZ: planter.position.z + 1.12,
      });
    }

    return out;
  }

  private buildSidewalkNodes(): SidewalkNode[] {
    const m = DISTRICT_ROAD_METRICS;
    const swY = m.sidewalkElevation;
    const roadY = 0;

    const map = new Map<string, SidewalkNode>();
    const add = (
      id: string,
      x: number,
      y: number,
      z: number,
      zone: SidewalkZone,
      isSpawn = false,
      crosswalkId: CrosswalkId | null = null
    ): void => {
      map.set(id, {
        id,
        position: new Vector3(x, y, z),
        zone,
        neighborIds: [],
        crosswalkId,
        isSpawn,
      });
    };

    const link = (aId: string, bId: string): void => {
      const a = map.get(aId)!;
      const b = map.get(bId)!;
      if (!a.neighborIds.includes(bId)) a.neighborIds.push(bId);
      if (!b.neighborIds.includes(aId)) b.neighborIds.push(aId);
    };

    // 1. West Sidewalk corridor (X = -5.8, Z = -32 to +32)
    add("sw_w_s4", m.westSidewalkCenterX, swY, -31.0, "WEST", true);
    add("sw_w_s3", m.westSidewalkCenterX, swY, -21.0, "WEST", true);
    add("sw_w_s2", m.westSidewalkCenterX, swY, -10.0, "WEST", true);
    add("sw_w_cw_s", -5.2, swY, 2.5, "WEST", false, "CROSSWALK_SOUTH");
    add("sw_w_mid", m.westSidewalkCenterX, swY, 8.0, "WEST", true);
    add("sw_w_cw_n", -5.2, swY, 13.5, "WEST", false, "CROSSWALK_NORTH");
    add("sw_w_n1", m.westSidewalkCenterX, swY, 22.0, "WEST", true);
    add("sw_w_n2", m.westSidewalkCenterX, swY, 31.0, "WEST", true);

    link("sw_w_s4", "sw_w_s3");
    link("sw_w_s3", "sw_w_s2");
    link("sw_w_s2", "sw_w_cw_s");
    link("sw_w_cw_s", "sw_w_mid");
    link("sw_w_mid", "sw_w_cw_n");
    link("sw_w_cw_n", "sw_w_n1");
    link("sw_w_n1", "sw_w_n2");

    // 2. East South Sidewalk + Side Street South Sidewalk
    add("sw_es_1", m.eastSidewalkCenterX, swY, -31.0, "EAST_SOUTH", true);
    add("sw_es_2", m.eastSidewalkCenterX, swY, -20.0, "EAST_SOUTH", true);
    add("sw_es_3", m.eastSidewalkCenterX, swY, -9.0, "EAST_SOUTH", true);
    add("sw_es_cw_s", 5.2, swY, 2.5, "EAST_SOUTH", false, "CROSSWALK_SOUTH");
    add("sw_es_cw_side", 6.0, swY, 3.2, "SIDE_SOUTH", false, "CROSSWALK_SIDE");
    add("sw_ss_mid", 11.5, swY, m.sideSouthSidewalkZ, "SIDE_SOUTH", true);
    add("sw_ss_end", 16.5, swY, m.sideSouthSidewalkZ, "SIDE_SOUTH", false);

    link("sw_es_1", "sw_es_2");
    link("sw_es_2", "sw_es_3");
    link("sw_es_3", "sw_es_cw_s");
    link("sw_es_cw_s", "sw_es_cw_side");
    link("sw_es_cw_side", "sw_ss_mid");
    link("sw_ss_mid", "sw_ss_end");

    // 3. East North Sidewalk + Side Street North Sidewalk
    add("sw_en_cw_side", 6.0, swY, 12.8, "SIDE_NORTH", false, "CROSSWALK_SIDE");
    add("sw_en_cw_n", 5.2, swY, 13.5, "EAST_NORTH", false, "CROSSWALK_NORTH");
    add("sw_en_1", m.eastSidewalkCenterX, swY, 22.0, "EAST_NORTH", true);
    add("sw_en_2", m.eastSidewalkCenterX, swY, 31.0, "EAST_NORTH", true);
    add("sw_sn_mid", 11.5, swY, m.sideNorthSidewalkZ, "SIDE_NORTH", true);
    add("sw_sn_end", 16.5, swY, m.sideNorthSidewalkZ, "SIDE_NORTH", false);

    link("sw_en_cw_side", "sw_en_cw_n");
    link("sw_en_cw_n", "sw_en_1");
    link("sw_en_1", "sw_en_2");
    link("sw_en_cw_side", "sw_sn_mid");
    link("sw_sn_mid", "sw_sn_end");

    // 4. Marked Zebra Crosswalk Crossing Points
    add("cw_s_mid", 0.0, roadY, 2.5, "CROSSWALK", false, "CROSSWALK_SOUTH");
    link("sw_w_cw_s", "cw_s_mid");
    link("cw_s_mid", "sw_es_cw_s");

    add("cw_n_mid", 0.0, roadY, 13.5, "CROSSWALK", false, "CROSSWALK_NORTH");
    link("sw_w_cw_n", "cw_n_mid");
    link("cw_n_mid", "sw_en_cw_n");

    add("cw_side_mid", 6.0, roadY, 8.0, "CROSSWALK", false, "CROSSWALK_SIDE");
    link("sw_es_cw_side", "cw_side_mid");
    link("cw_side_mid", "sw_en_cw_side");

    return Array.from(map.values());
  }

  public getNode(id: string): SidewalkNode | undefined {
    return this._nodeMap.get(id);
  }

  public pickNeighbor(
    current: SidewalkNode,
    previousId: string | null,
    rng: () => number
  ): SidewalkNode | null {
    if (current.neighborIds.length === 0) return null;
    if (current.neighborIds.length === 1) {
      return this._nodeMap.get(current.neighborIds[0]!) ?? null;
    }

    // Prefer continuing forward rather than ping-ponging back unless no other neighbor exists
    const candidates = current.neighborIds.filter((id) => id !== previousId);
    const pool = candidates.length > 0 ? candidates : current.neighborIds;
    const pick = pool[Math.floor(rng() * pool.length) % pool.length]!;
    return this._nodeMap.get(pick) ?? null;
  }

  public validate(): SidewalkGraphValidationReport {
    const errors: string[] = [];

    for (const n of this.nodes) {
      if (n.neighborIds.length === 0) {
        errors.push(`Isolated sidewalk node ${n.id}`);
      }
      for (const nid of n.neighborIds) {
        const nb = this._nodeMap.get(nid);
        if (!nb) {
          errors.push(`Sidewalk node ${n.id} references missing neighbor ${nid}`);
        } else if (!nb.neighborIds.includes(n.id)) {
          errors.push(`Asymmetric sidewalk edge between ${n.id} and ${nid}`);
        }
      }
      if (n.zone !== "CROSSWALK") {
        // Must not overlap any static obstacle footprint (building/lamp/tree/planter)
        for (const obs of this.obstacles) {
          if (
            n.position.x > obs.minX &&
            n.position.x < obs.maxX &&
            n.position.z > obs.minZ &&
            n.position.z < obs.maxZ
          ) {
            errors.push(`Sidewalk node ${n.id} inside static obstacle at (${n.position.x}, ${n.position.z})`);
          }
        }
      }
    }

    // Check full connectivity across all sidewalk nodes via BFS
    const visited = new Set<string>();
    if (this.nodes.length > 0) {
      const queue: SidewalkNode[] = [this.nodes[0]!];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (visited.has(cur.id)) continue;
        visited.add(cur.id);
        for (const nid of cur.neighborIds) {
          const nb = this._nodeMap.get(nid);
          if (nb && !visited.has(nb.id)) queue.push(nb);
        }
      }
      if (visited.size !== this.nodes.length) {
        errors.push(`Sidewalk graph disconnected: reached ${visited.size}/${this.nodes.length} nodes`);
      }
    }

    return {
      valid: errors.length === 0,
      nodeCount: this.nodes.length,
      spawnCount: this.spawnNodes.length,
      errors,
    };
  }
}
