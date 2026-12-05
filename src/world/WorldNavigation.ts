import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import {
  CrosswalkId,
  IRoadGraph,
  ISidewalkGraph,
  RoadLaneId,
  RoadNode,
  SidewalkNode,
  StaticObstacleFootprint,
} from "../navigation/NavigationTypes";
import { chunkIdFromCoord } from "./ChunkCoordinates";
import { WorldConfig, DEFAULT_WORLD_CONFIG } from "./WorldConfig";
import { WorldChunk } from "./WorldChunk";
import { ChunkDescriptor } from "./WorldTypes";

interface ChunkNavRecord {
  readonly chunkId: string;
  readonly cx: number;
  readonly cz: number;
  readonly descriptor: ChunkDescriptor;
  readonly roadNodes: RoadNode[];
  readonly sidewalkNodes: SidewalkNode[];
  readonly obstacles: StaticObstacleFootprint[];
}

class DynamicRoadGraphView implements IRoadGraph {
  readonly nodes: RoadNode[] = [];
  readonly spawnNodes: RoadNode[] = [];
  private readonly _map = new Map<string, RoadNode>();

  public rebuild(chunks: Iterable<ChunkNavRecord>): void {
    this.nodes.length = 0;
    this.spawnNodes.length = 0;
    this._map.clear();

    for (const ch of chunks) {
      for (let i = 0; i < ch.roadNodes.length; i++) {
        const n = ch.roadNodes[i]!;
        this.nodes.push(n);
        this._map.set(n.id, n);
        if (n.isSpawn) this.spawnNodes.push(n);
      }
    }
  }

  public getNode(id: string): RoadNode | undefined {
    return this._map.get(id);
  }

  public pickNextNode(current: RoadNode, rng: () => number): RoadNode | null {
    // Only pick neighbors currently resident inside loaded active chunks
    const validIds: string[] = [];
    for (let i = 0; i < current.nextNodeIds.length; i++) {
      const nid = current.nextNodeIds[i]!;
      if (this._map.has(nid)) validIds.push(nid);
    }
    if (validIds.length === 0) return null;
    if (validIds.length === 1) return this._map.get(validIds[0]!) ?? null;
    const pick = validIds[Math.floor(rng() * validIds.length) % validIds.length]!;
    return this._map.get(pick) ?? null;
  }
}

class DynamicSidewalkGraphView implements ISidewalkGraph {
  readonly nodes: SidewalkNode[] = [];
  readonly spawnNodes: SidewalkNode[] = [];
  readonly obstacles: StaticObstacleFootprint[] = [];
  private readonly _map = new Map<string, SidewalkNode>();
  private readonly _chunksById = new Map<string, ChunkNavRecord>();

  constructor(private readonly worldConfig: WorldConfig) {}

  public rebuild(chunks: Map<string, ChunkNavRecord>): void {
    this.nodes.length = 0;
    this.spawnNodes.length = 0;
    this.obstacles.length = 0;
    this._map.clear();
    this._chunksById.clear();

    for (const [id, ch] of chunks) {
      this._chunksById.set(id, ch);
      for (const n of ch.sidewalkNodes) {
        this.nodes.push(n);
        this._map.set(n.id, n);
        if (n.isSpawn) this.spawnNodes.push(n);
      }
      for (const ob of ch.obstacles) {
        this.obstacles.push(ob);
      }
    }
  }

  public getNode(id: string): SidewalkNode | undefined {
    return this._map.get(id);
  }

  public pickNeighbor(
    current: SidewalkNode,
    excludeId: string | null,
    rng: () => number
  ): SidewalkNode | null {
    let validCount = 0;
    for (let i = 0; i < current.neighborIds.length; i++) {
      const nid = current.neighborIds[i]!;
      if (nid !== excludeId && this._map.has(nid)) validCount++;
    }
    if (validCount === 0) {
      for (let i = 0; i < current.neighborIds.length; i++) {
        const nid = current.neighborIds[i]!;
        if (this._map.has(nid)) return this._map.get(nid)!;
      }
      return null;
    }
    let pickIdx = Math.floor(rng() * validCount) % validCount;
    for (let i = 0; i < current.neighborIds.length; i++) {
      const nid = current.neighborIds[i]!;
      if (nid !== excludeId && this._map.has(nid)) {
        if (pickIdx === 0) return this._map.get(nid)!;
        pickIdx--;
      }
    }
    return null;
  }

  public isInsideStaticObstacle(x: number, z: number, margin = 0): boolean {
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i]!;
      if (
        x >= o.minX - margin &&
        x <= o.maxX + margin &&
        z >= o.minZ - margin &&
        z <= o.maxZ + margin
      ) {
        return true;
      }
    }
    return false;
  }

  public getElevationAt(x: number, z: number): number {
    const cs = this.worldConfig.chunkSize;
    const half = this.worldConfig.chunkHalfSize;
    const cx = Math.floor((x + half) / cs);
    const cz = Math.floor((z + half) / cs);
    const lx = x - cx * cs;
    const lz = z - cz * cs;
    if (Math.abs(lx) >= 4.5 && Math.abs(lz) >= 4.5) {
      return this.worldConfig.sidewalkElevation;
    }
    const ch = this._chunksById.get(chunkIdFromCoord(cx, cz));
    if (ch) {
      const arms = ch.descriptor.roadArms;
      if (lz < -4.5 && !arms.south) return this.worldConfig.sidewalkElevation;
      if (lz > 4.5 && !arms.north) return this.worldConfig.sidewalkElevation;
      if (lx < -4.5 && !arms.west) return this.worldConfig.sidewalkElevation;
      if (lx > 4.5 && !arms.east) return this.worldConfig.sidewalkElevation;
    }
    return 0.0;
  }

  public clampToSafeSidewalk(pos: Vector3): void {
    const cs = this.worldConfig.chunkSize;
    const half = this.worldConfig.chunkHalfSize;
    const cx = Math.floor((pos.x + half) / cs);
    const cz = Math.floor((pos.z + half) / cs);
    const ox = cx * cs;
    const oz = cz * cs;
    const lx = pos.x - ox;
    const lz = pos.z - oz;
    // Keep non-crossing sidewalk walkers off asphalt strips
    if (Math.abs(lx) < 4.8 && Math.abs(lz) > 7.8) {
      pos.x = ox + (lx < 0 ? -4.85 : 4.85);
    } else if (Math.abs(lz) < 4.8 && Math.abs(lx) > 7.8) {
      pos.z = oz + (lz < 0 ? -4.85 : 4.85);
    }
  }
}

/**
 * Dynamically stitches chunk-local road and sidewalk navigation graphs as chunks stream
 * into and out of the active set, without rebuilding unaffected chunks or leaving stale cross-border links.
 */
export class WorldNavigation {
  private readonly _chunks = new Map<string, ChunkNavRecord>();
  readonly roadGraph = new DynamicRoadGraphView();
  readonly sidewalkGraph: DynamicSidewalkGraphView;

  constructor(private readonly worldConfig: WorldConfig = DEFAULT_WORLD_CONFIG) {
    this.sidewalkGraph = new DynamicSidewalkGraphView(worldConfig);
  }

  public registerChunk(chunk: WorldChunk): void {
    if (this._chunks.has(chunk.id)) return;
    const rec = this.buildChunkNavRecord(chunk.descriptor);
    this._chunks.set(chunk.id, rec);
    this.stitchChunkPortNeighbors(rec, true);
    this.roadGraph.rebuild(this._chunks.values());
    this.sidewalkGraph.rebuild(this._chunks);
  }

  public unregisterChunk(chunkId: string): void {
    const rec = this._chunks.get(chunkId);
    if (!rec) return;
    this.stitchChunkPortNeighbors(rec, false);
    this._chunks.delete(chunkId);
    this.roadGraph.rebuild(this._chunks.values());
    this.sidewalkGraph.rebuild(this._chunks);
  }

  public get registeredChunkCount(): number {
    return this._chunks.size;
  }

  private stitchChunkPortNeighbors(rec: ChunkNavRecord, connect: boolean): void {
    const dirs: readonly { dx: number; dz: number; outRoad: string; inRoad: string; nbOutRoad: string; nbInRoad: string; swA: string; swB: string; swNbA: string; swNbB: string }[] = [
      {
        dx: 0, dz: 1,
        outRoad: "n_out", inRoad: "n_in", nbOutRoad: "s_out", nbInRoad: "s_in",
        swA: "sw_nw_n", swB: "sw_ne_n", swNbA: "sw_sw_s", swNbB: "sw_se_s",
      },
      {
        dx: 0, dz: -1,
        outRoad: "s_out", inRoad: "s_in", nbOutRoad: "n_out", nbInRoad: "n_in",
        swA: "sw_sw_s", swB: "sw_se_s", swNbA: "sw_nw_n", swNbB: "sw_ne_n",
      },
      {
        dx: 1, dz: 0,
        outRoad: "e_out", inRoad: "e_in", nbOutRoad: "w_out", nbInRoad: "w_in",
        swA: "sw_se_e", swB: "sw_ne_e", swNbA: "sw_sw_w", swNbB: "sw_nw_w",
      },
      {
        dx: -1, dz: 0,
        outRoad: "w_out", inRoad: "w_in", nbOutRoad: "e_out", nbInRoad: "e_in",
        swA: "sw_sw_w", swB: "sw_nw_w", swNbA: "sw_se_e", swNbB: "sw_ne_e",
      },
    ];

    const findR = (c: ChunkNavRecord, suffix: string) =>
      c.roadNodes.find((n) => n.id === `${c.chunkId}_${suffix}`);
    const findS = (c: ChunkNavRecord, suffix: string) =>
      c.sidewalkNodes.find((n) => n.id === `${c.chunkId}_${suffix}`);

    for (const d of dirs) {
      const nbId = chunkIdFromCoord(rec.cx + d.dx, rec.cz + d.dz);
      const nb = this._chunks.get(nbId);
      if (!nb) continue;

      const myOut = findR(rec, d.outRoad);
      const myIn = findR(rec, d.inRoad);
      const nbIn = findR(nb, d.nbInRoad);
      const nbOut = findR(nb, d.nbOutRoad);

      if (myOut && nbIn) {
        if (connect) {
          if (!myOut.nextNodeIds.includes(nbIn.id)) myOut.nextNodeIds.push(nbIn.id);
        } else {
          this.removeId(myOut.nextNodeIds, nbIn.id);
        }
      }
      if (nbOut && myIn) {
        if (connect) {
          if (!nbOut.nextNodeIds.includes(myIn.id)) nbOut.nextNodeIds.push(myIn.id);
        } else {
          this.removeId(nbOut.nextNodeIds, myIn.id);
        }
      }

      // Stitch corner sidewalks seamlessly across active chunk seams
      for (const [mySuf, nbSuf] of [[d.swA, d.swNbA], [d.swB, d.swNbB]] as const) {
        const mySw = findS(rec, mySuf);
        const nbSw = findS(nb, nbSuf);
        if (mySw && nbSw) {
          if (connect) {
            if (!mySw.neighborIds.includes(nbSw.id)) mySw.neighborIds.push(nbSw.id);
            if (!nbSw.neighborIds.includes(mySw.id)) nbSw.neighborIds.push(mySw.id);
          } else {
            this.removeId(mySw.neighborIds, nbSw.id);
            this.removeId(nbSw.neighborIds, mySw.id);
          }
        }
      }
    }
  }

  private removeId(arr: string[], target: string): void {
    const idx = arr.indexOf(target);
    if (idx !== -1) arr.splice(idx, 1);
  }

  private buildChunkNavRecord(desc: ChunkDescriptor): ChunkNavRecord {
    const ox = desc.bounds.originX;
    const oz = desc.bounds.originZ;
    const cid = desc.id;
    const roadNodes: RoadNode[] = [];
    const roadMap = new Map<string, RoadNode>();

    const addRoad = (
      suffix: string,
      lx: number,
      lz: number,
      tx: number,
      tz: number,
      laneId: RoadLaneId,
      opts: Partial<Omit<RoadNode, "id" | "position" | "tangent" | "laneId" | "nextNodeIds">> = {}
    ): RoadNode => {
      const node: RoadNode = {
        id: `${cid}_${suffix}`,
        chunkId: cid,
        position: new Vector3(ox + lx, 0, oz + lz),
        tangent: new Vector3(tx, 0, tz).normalize(),
        laneId,
        nextNodeIds: [],
        targetSpeed: opts.targetSpeed ?? 8.5,
        isSpawn: opts.isSpawn ?? false,
        isTerminal: opts.isTerminal ?? false,
        isIntersectionApproach: opts.isIntersectionApproach ?? false,
        isIntersectionInterior: opts.isIntersectionInterior ?? false,
        crosswalkGuardId: opts.crosswalkGuardId ?? null,
        insideCrosswalkId: opts.insideCrosswalkId ?? null,
      };
      roadNodes.push(node);
      roadMap.set(node.id, node);
      return node;
    };

    const linkRoad = (a: RoadNode | undefined, b: RoadNode | undefined): void => {
      if (a && b && !a.nextNodeIds.includes(b.id)) {
        a.nextNodeIds.push(b.id);
      }
    };

    const arms = desc.roadArms;
    // Right-hand lanes inside [-32, +32]:
    // Northbound (+Z) is X=+2.15, Southbound (-Z) is X=-2.15
    // Eastbound (+X) is Z=-2.15, Westbound (-X) is Z=+2.15
    const sIn = arms.south ? addRoad("s_in", 2.15, -27.5, 0, 1, "AVENUE_NORTH", { isSpawn: true }) : undefined;
    const sStop = arms.south ? addRoad("s_stop", 2.15, -7.8, 0, 1, "AVENUE_NORTH", { isIntersectionApproach: true, crosswalkGuardId: "CROSSWALK_SOUTH" }) : undefined;
    const sOut = arms.south ? addRoad("s_out", -2.15, -27.5, 0, -1, "AVENUE_SOUTH", { isTerminal: true }) : undefined;
    const sExit = arms.south ? addRoad("s_exit", -2.15, -6.0, 0, -1, "AVENUE_SOUTH", { insideCrosswalkId: "CROSSWALK_SOUTH" }) : undefined;

    const nIn = arms.north ? addRoad("n_in", -2.15, 27.5, 0, -1, "AVENUE_SOUTH", { isSpawn: true }) : undefined;
    const nStop = arms.north ? addRoad("n_stop", -2.15, 7.8, 0, -1, "AVENUE_SOUTH", { isIntersectionApproach: true, crosswalkGuardId: "CROSSWALK_NORTH" }) : undefined;
    const nOut = arms.north ? addRoad("n_out", 2.15, 27.5, 0, 1, "AVENUE_NORTH", { isTerminal: true }) : undefined;
    const nExit = arms.north ? addRoad("n_exit", 2.15, 6.0, 0, 1, "AVENUE_NORTH", { insideCrosswalkId: "CROSSWALK_NORTH" }) : undefined;

    const wIn = arms.west ? addRoad("w_in", -27.5, -2.15, 1, 0, "SIDE_EAST", { isSpawn: true }) : undefined;
    const wStop = arms.west ? addRoad("w_stop", -7.8, -2.15, 1, 0, "SIDE_EAST", { isIntersectionApproach: true, crosswalkGuardId: "CROSSWALK_WEST" }) : undefined;
    const wOut = arms.west ? addRoad("w_out", -27.5, 2.15, -1, 0, "SIDE_WEST", { isTerminal: true }) : undefined;
    const wExit = arms.west ? addRoad("w_exit", -6.0, 2.15, -1, 0, "SIDE_WEST", { insideCrosswalkId: "CROSSWALK_WEST" }) : undefined;

    const eIn = arms.east ? addRoad("e_in", 27.5, 2.15, -1, 0, "SIDE_WEST", { isSpawn: true }) : undefined;
    const eStop = arms.east ? addRoad("e_stop", 7.8, 2.15, -1, 0, "SIDE_WEST", { isIntersectionApproach: true, crosswalkGuardId: "CROSSWALK_EAST" }) : undefined;
    const eOut = arms.east ? addRoad("e_out", 27.5, -2.15, 1, 0, "SIDE_EAST", { isTerminal: true }) : undefined;
    const eExit = arms.east ? addRoad("e_exit", 6.0, -2.15, 1, 0, "SIDE_EAST", { insideCrosswalkId: "CROSSWALK_EAST" }) : undefined;

    // Straight approach/exit links
    linkRoad(sIn, sStop);
    linkRoad(sExit, sOut);
    linkRoad(nIn, nStop);
    linkRoad(nExit, nOut);
    linkRoad(wIn, wStop);
    linkRoad(wExit, wOut);
    linkRoad(eIn, eStop);
    linkRoad(eExit, eOut);

    // Interior junction nodes for active outbound exits
    const centerN = arms.north ? addRoad("j_n", 2.15, 0, 0, 1, "AVENUE_NORTH", { isIntersectionInterior: true, targetSpeed: 7.2 }) : undefined;
    const centerS = arms.south ? addRoad("j_s", -2.15, 0, 0, -1, "AVENUE_SOUTH", { isIntersectionInterior: true, targetSpeed: 7.2 }) : undefined;
    const centerE = arms.east ? addRoad("j_e", 0, -2.15, 1, 0, "SIDE_EAST", { isIntersectionInterior: true, targetSpeed: 7.2 }) : undefined;
    const centerW = arms.west ? addRoad("j_w", 0, 2.15, -1, 0, "SIDE_WEST", { isIntersectionInterior: true, targetSpeed: 7.2 }) : undefined;

    linkRoad(centerN, nExit);
    linkRoad(centerS, sExit);
    linkRoad(centerE, eExit);
    linkRoad(centerW, wExit);

    // Wire legal turning movements cleanly across active arms (avoid dead-ends!)
    if (sStop) {
      if (centerN) linkRoad(sStop, centerN);
      if (centerE) {
        const t = addRoad("t_s_e", 2.3, -2.2, 0.7, 0.7, "TURN_S_TO_E", { isIntersectionInterior: true, targetSpeed: 5.5 });
        linkRoad(sStop, t);
        linkRoad(t, centerE);
      }
      if (centerW) {
        const t = addRoad("t_s_w", 1.2, 1.2, -0.7, 0.7, "TURN_GEN", { isIntersectionInterior: true, targetSpeed: 5.5 });
        linkRoad(sStop, t);
        linkRoad(t, centerW);
      }
      if (!centerN && !centerE && !centerW && centerS) {
        linkRoad(sStop, centerS);
      }
    }
    if (nStop) {
      if (centerS) linkRoad(nStop, centerS);
      if (centerW) {
        const t = addRoad("t_n_w", -2.3, 2.2, -0.7, -0.7, "TURN_W_TO_N", { isIntersectionInterior: true, targetSpeed: 5.5 });
        linkRoad(nStop, t);
        linkRoad(t, centerW);
      }
      if (centerE) {
        const t = addRoad("t_n_e", -1.2, -1.2, 0.7, -0.7, "TURN_N_TO_E", { isIntersectionInterior: true, targetSpeed: 5.5 });
        linkRoad(nStop, t);
        linkRoad(t, centerE);
      }
      if (!centerS && !centerW && !centerE && centerN) {
        linkRoad(nStop, centerN);
      }
    }
    if (wStop) {
      if (centerE) linkRoad(wStop, centerE);
      if (centerS) {
        const t = addRoad("t_w_s", -2.2, -2.3, 0.7, -0.7, "TURN_W_TO_S", { isIntersectionInterior: true, targetSpeed: 5.5 });
        linkRoad(wStop, t);
        linkRoad(t, centerS);
      }
      if (centerN) {
        const t = addRoad("t_w_n", 1.2, -1.2, 0.7, 0.7, "TURN_W_TO_N", { isIntersectionInterior: true, targetSpeed: 5.5 });
        linkRoad(wStop, t);
        linkRoad(t, centerN);
      }
      if (!centerE && !centerS && !centerN && centerW) {
        linkRoad(wStop, centerW);
      }
    }
    if (eStop) {
      if (centerW) linkRoad(eStop, centerW);
      if (centerN) {
        const t = addRoad("t_e_n", 2.2, 2.3, -0.7, 0.7, "TURN_GEN", { isIntersectionInterior: true, targetSpeed: 5.5 });
        linkRoad(eStop, t);
        linkRoad(t, centerN);
      }
      if (centerS) {
        const t = addRoad("t_e_s", -1.2, 1.2, -0.7, -0.7, "TURN_GEN", { isIntersectionInterior: true, targetSpeed: 5.5 });
        linkRoad(eStop, t);
        linkRoad(t, centerS);
      }
      if (!centerW && !centerN && !centerS && centerE) {
        linkRoad(eStop, centerE);
      }
    }

    // --- Sidewalk & Crosswalk Graph inside Chunk ---
    const swNodes: SidewalkNode[] = [];
    const swMap = new Map<string, SidewalkNode>();
    const swY = this.worldConfig.sidewalkElevation;
    const addSw = (
      suffix: string,
      lx: number,
      ly: number,
      lz: number,
      zone: SidewalkNode["zone"],
      isSpawn = false,
      crosswalkId: CrosswalkId | null = null
    ): SidewalkNode => {
      const node: SidewalkNode = {
        id: `${cid}_${suffix}`,
        chunkId: cid,
        position: new Vector3(ox + lx, ly, oz + lz),
        zone,
        neighborIds: [],
        crosswalkId,
        isSpawn,
      };
      swNodes.push(node);
      swMap.set(node.id, node);
      return node;
    };
    const linkSw = (a: SidewalkNode, b: SidewalkNode): void => {
      if (!a.neighborIds.includes(b.id)) a.neighborIds.push(b.id);
      if (!b.neighborIds.includes(a.id)) b.neighborIds.push(a.id);
    };

    const swC = addSw("sw_sw_c", -5.8, swY, -5.8, "QUADRANT", true);
    const seC = addSw("sw_se_c", 5.8, swY, -5.8, "QUADRANT", true);
    const nwC = addSw("sw_nw_c", -5.8, swY, 5.8, "QUADRANT", true);
    const neC = addSw("sw_ne_c", 5.8, swY, 5.8, "QUADRANT", true);

    const swS = addSw("sw_sw_s", -5.8, swY, -28.0, "QUADRANT", true);
    const seS = addSw("sw_se_s", 5.8, swY, -28.0, "QUADRANT", true);
    const nwN = addSw("sw_nw_n", -5.8, swY, 28.0, "QUADRANT", true);
    const neN = addSw("sw_ne_n", 5.8, swY, 28.0, "QUADRANT", true);

    const swW = addSw("sw_sw_w", -28.0, swY, -5.8, "QUADRANT", true);
    const nwW = addSw("sw_nw_w", -28.0, swY, 5.8, "QUADRANT", true);
    const seE = addSw("sw_se_e", 28.0, swY, -5.8, "QUADRANT", true);
    const neE = addSw("sw_ne_e", 28.0, swY, 5.8, "QUADRANT", true);

    if (arms.south) {
      linkSw(swS, swC);
      linkSw(seS, seC);
      const cw = addSw("cw_s_mid", 0, 0, -6.0, "CROSSWALK", false, "CROSSWALK_SOUTH");
      linkSw(swC, cw);
      linkSw(cw, seC);
    } else {
      linkSw(swC, seC);
    }

    if (arms.north) {
      linkSw(nwC, nwN);
      linkSw(neC, neN);
      const cw = addSw("cw_n_mid", 0, 0, 6.0, "CROSSWALK", false, "CROSSWALK_NORTH");
      linkSw(nwC, cw);
      linkSw(cw, neC);
    } else {
      linkSw(nwC, neC);
    }

    if (arms.west) {
      linkSw(swW, swC);
      linkSw(nwW, nwC);
      const cw = addSw("cw_w_mid", -6.0, 0, 0, "CROSSWALK", false, "CROSSWALK_WEST");
      linkSw(swC, cw);
      linkSw(cw, nwC);
    } else {
      linkSw(swC, nwC);
    }

    if (arms.east) {
      linkSw(seC, seE);
      linkSw(neC, neE);
      const cw = addSw("cw_e_mid", 6.0, 0, 0, "CROSSWALK", false, "CROSSWALK_EAST");
      linkSw(seC, cw);
      linkSw(cw, neC);
    } else {
      linkSw(seC, neC);
    }

    // --- Static Obstacle Footprints for Sidewalk Avoidance ---
    const obstacles: StaticObstacleFootprint[] = [];
    for (const b of desc.buildings) {
      const rot90 = Math.abs(Math.abs(b.rotationY) - Math.PI / 2) < 0.1;
      const hx = (rot90 ? b.depth : b.width) * 0.5 + 0.35;
      const hz = (rot90 ? b.width : b.depth) * 0.5 + 0.35;
      obstacles.push({
        minX: ox + b.localX - hx,
        maxX: ox + b.localX + hx,
        minZ: oz + b.localZ - hz,
        maxZ: oz + b.localZ + hz,
      });
    }
    for (const l of desc.props.lamps) {
      obstacles.push({
        minX: ox + l.localX - 0.45,
        maxX: ox + l.localX + 0.45,
        minZ: oz + l.localZ - 0.45,
        maxZ: oz + l.localZ + 0.45,
      });
    }
    for (const t of desc.props.trees) {
      obstacles.push({
        minX: ox + t.localX - 0.95,
        maxX: ox + t.localX + 0.95,
        minZ: oz + t.localZ - 0.95,
        maxZ: oz + t.localZ + 0.95,
      });
    }
    for (const p of desc.props.planters) {
      obstacles.push({
        minX: ox + p.localX - 0.62,
        maxX: ox + p.localX + 0.62,
        minZ: oz + p.localZ - 1.12,
        maxZ: oz + p.localZ + 1.12,
      });
    }
    for (const g of desc.glbAssets) {
      obstacles.push({
        minX: ox + g.localX - g.colliderSizeX * 0.5 - 0.25,
        maxX: ox + g.localX + g.colliderSizeX * 0.5 + 0.25,
        minZ: oz + g.localZ - g.colliderSizeZ * 0.5 - 0.25,
        maxZ: oz + g.localZ + g.colliderSizeZ * 0.5 + 0.25,
      });
    }

    return { chunkId: cid, cx: desc.coord.x, cz: desc.coord.z, descriptor: desc, roadNodes, sidewalkNodes: swNodes, obstacles };
  }
}
