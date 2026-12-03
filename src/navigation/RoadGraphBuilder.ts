import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { DISTRICT_ROAD_METRICS, RoadLaneId, RoadNode, CrosswalkId } from "./NavigationTypes";

interface NodeSpec {
  id: string;
  x: number;
  y?: number;
  z: number;
  laneId: RoadLaneId;
  next: string[];
  speed?: number;
  isSpawn?: boolean;
  isTerminal?: boolean;
  isIntersectionApproach?: boolean;
  isIntersectionInterior?: boolean;
  crosswalkGuardId?: CrosswalkId | null;
  insideCrosswalkId?: CrosswalkId | null;
}

const DEFAULT_CRUISE_SPEED = 8.5;
const TURN_SPEED = 5.5;
const VEHICLE_Y = 0;

/**
 * Constructs the directed right-hand traffic road graph matching RoadSystem.ts coordinates.
 * Bakes smooth quadratic-Bezier turning arcs across the T-intersection.
 */
export function buildDistrictRoadNodes(): RoadNode[] {
  const m = DISTRICT_ROAD_METRICS;
  const specs = new Map<string, NodeSpec>();

  const add = (spec: NodeSpec): void => {
    specs.set(spec.id, spec);
  };

  // Helper to generate smooth intermediate curve nodes (excluding start, including intermediate + connecting to targetId)
  const addCurve = (
    prefix: string,
    laneId: RoadLaneId,
    p0: [number, number],
    p1: [number, number],
    p2: [number, number],
    steps: number,
    fromId: string,
    toId: string,
    insideCrosswalkId: CrosswalkId | null = null
  ): void => {
    let prevId = fromId;
    for (let i = 1; i <= steps; i++) {
      const t = i / (steps + 1);
      const mt = 1 - t;
      const x = mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0];
      const z = mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1];
      const id = `${prefix}_${i}`;
      add({
        id,
        x,
        z,
        laneId,
        next: [],
        speed: TURN_SPEED,
        isIntersectionInterior: true,
        insideCrosswalkId: i === steps ? insideCrosswalkId : null,
      });
      specs.get(prevId)!.next.push(id);
      prevId = id;
    }
    specs.get(prevId)!.next.push(toId);
  };

  // --- 1. Main Avenue Northbound (X = +2.15, Z: -33 -> +24.5) ---
  add({ id: "av_n_start", x: m.northboundLaneX, z: m.northTrafficStartZ, laneId: "AVENUE_NORTH", next: ["av_n_south_mid"], isSpawn: true });
  add({ id: "av_n_south_mid", x: m.northboundLaneX, z: -21.0, laneId: "AVENUE_NORTH", next: ["av_n_pre_park"] });
  add({ id: "av_n_pre_park", x: m.northboundLaneX, z: -10.5, laneId: "AVENUE_NORTH", next: ["av_n_stop"] });
  add({
    id: "av_n_stop",
    x: m.northboundLaneX,
    z: -1.4,
    laneId: "AVENUE_NORTH",
    next: ["av_n_cw_south"],
    isIntersectionApproach: true,
    crosswalkGuardId: "CROSSWALK_SOUTH",
  });
  add({
    id: "av_n_cw_south",
    x: m.northboundLaneX,
    z: 2.5,
    laneId: "AVENUE_NORTH",
    next: ["av_n_int_center"], // TURN_N_TO_E branch appended below
    isIntersectionInterior: true,
    insideCrosswalkId: "CROSSWALK_SOUTH",
    speed: 7.0,
  });
  add({
    id: "av_n_int_center",
    x: m.northboundLaneX,
    z: 8.0,
    laneId: "AVENUE_NORTH",
    next: ["av_n_cw_north"],
    isIntersectionInterior: true,
    speed: 7.5,
  });
  add({
    id: "av_n_cw_north",
    x: m.northboundLaneX,
    z: 13.5,
    laneId: "AVENUE_NORTH",
    next: ["av_n_north_mid"],
    isIntersectionInterior: true,
    insideCrosswalkId: "CROSSWALK_NORTH",
    speed: 7.5,
  });
  add({ id: "av_n_north_mid", x: m.northboundLaneX, z: 20.0, laneId: "AVENUE_NORTH", next: ["av_n_end"] });
  add({ id: "av_n_end", x: m.northboundLaneX, z: m.northTrafficEndZ, laneId: "AVENUE_NORTH", next: [], isTerminal: true });

  // --- 2. Main Avenue Southbound (X = -2.15, Z: +24.0 -> -33.0) ---
  add({ id: "av_s_start", x: m.southboundLaneX, z: m.southTrafficStartZ, laneId: "AVENUE_SOUTH", next: ["av_s_stop"], isSpawn: true });
  add({
    id: "av_s_stop",
    x: m.southboundLaneX,
    z: 17.3,
    laneId: "AVENUE_SOUTH",
    next: ["av_s_cw_north"],
    isIntersectionApproach: true,
    crosswalkGuardId: "CROSSWALK_NORTH",
  });
  add({
    id: "av_s_cw_north",
    x: m.southboundLaneX,
    z: 13.5,
    laneId: "AVENUE_SOUTH",
    next: ["av_s_int_center"], // TURN_S_TO_E branch appended below
    isIntersectionInterior: true,
    insideCrosswalkId: "CROSSWALK_NORTH",
    speed: 7.0,
  });
  add({
    id: "av_s_int_center",
    x: m.southboundLaneX,
    z: 8.0,
    laneId: "AVENUE_SOUTH",
    next: ["av_s_cw_south"],
    isIntersectionInterior: true,
    speed: 7.5,
  });
  add({
    id: "av_s_cw_south",
    x: m.southboundLaneX,
    z: 2.5,
    laneId: "AVENUE_SOUTH",
    next: ["av_s_mid_1"],
    isIntersectionInterior: true,
    insideCrosswalkId: "CROSSWALK_SOUTH",
    speed: 7.5,
  });
  add({ id: "av_s_mid_1", x: m.southboundLaneX, z: -9.0, laneId: "AVENUE_SOUTH", next: ["av_s_mid_2"] });
  add({ id: "av_s_mid_2", x: m.southboundLaneX, z: -21.0, laneId: "AVENUE_SOUTH", next: ["av_s_end"] });
  add({ id: "av_s_end", x: m.southboundLaneX, z: m.southTrafficEndZ, laneId: "AVENUE_SOUTH", next: [], isTerminal: true });

  // --- 3. Side Street Eastbound (Z = +6.0, X: +6.0 -> +17.5) ---
  add({
    id: "side_e_cw",
    x: 6.0,
    z: m.sideEastboundZ,
    laneId: "SIDE_EAST",
    next: ["side_e_mid"],
    isIntersectionInterior: true,
    insideCrosswalkId: "CROSSWALK_SIDE",
    speed: 7.0,
  });
  add({ id: "side_e_mid", x: 11.5, z: m.sideEastboundZ, laneId: "SIDE_EAST", next: ["side_e_end"] });
  add({ id: "side_e_end", x: m.sideStreetTrafficEndX, z: m.sideEastboundZ, laneId: "SIDE_EAST", next: [], isTerminal: true });

  // --- 4. Side Street Westbound (Z = +10.0, X: +17.5 -> +6.0) ---
  add({ id: "side_w_start", x: m.sideStreetTrafficEndX, z: m.sideWestboundZ, laneId: "SIDE_WEST", next: ["side_w_mid"], isSpawn: true });
  add({ id: "side_w_mid", x: 13.0, z: m.sideWestboundZ, laneId: "SIDE_WEST", next: ["side_w_stop"] });
  add({
    id: "side_w_stop",
    x: 8.4,
    z: m.sideWestboundZ,
    laneId: "SIDE_WEST",
    next: ["side_w_cw"],
    isIntersectionApproach: true,
    crosswalkGuardId: "CROSSWALK_SIDE",
  });
  add({
    id: "side_w_cw",
    x: 6.0,
    z: m.sideWestboundZ,
    laneId: "SIDE_WEST",
    next: [], // Branches added via curves below
    isIntersectionInterior: true,
    insideCrosswalkId: "CROSSWALK_SIDE",
    speed: 6.5,
  });

  // --- 5. Smooth T-Intersection Turning Arcs ---
  addCurve(
    "turn_ne",
    "TURN_N_TO_E",
    [m.northboundLaneX, 2.5],
    [m.northboundLaneX, m.sideEastboundZ],
    [6.0, m.sideEastboundZ],
    3,
    "av_n_cw_south",
    "side_e_cw"
  );
  addCurve(
    "turn_se",
    "TURN_S_TO_E",
    [m.southboundLaneX, 13.5],
    [m.southboundLaneX, m.sideEastboundZ],
    [6.0, m.sideEastboundZ],
    4,
    "av_s_cw_north",
    "side_e_cw"
  );
  addCurve(
    "turn_wn",
    "TURN_W_TO_N",
    [6.0, m.sideWestboundZ],
    [m.northboundLaneX, m.sideWestboundZ],
    [m.northboundLaneX, 13.5],
    3,
    "side_w_cw",
    "av_n_cw_north"
  );
  addCurve(
    "turn_ws",
    "TURN_W_TO_S",
    [6.0, m.sideWestboundZ],
    [m.southboundLaneX, m.sideWestboundZ],
    [m.southboundLaneX, 2.5],
    4,
    "side_w_cw",
    "av_s_cw_south"
  );

  // Convert specs to immutable-position RoadNode objects with precomputed forward tangents
  const nodes: RoadNode[] = [];
  for (const spec of specs.values()) {
    const pos = new Vector3(spec.x, VEHICLE_Y, spec.z);
    const tangent = new Vector3(0, 0, 1);
    if (spec.next.length > 0) {
      const target = specs.get(spec.next[0]!)!;
      tangent.set(target.x - spec.x, 0, target.z - spec.z);
      if (tangent.lengthSquared() > 1e-6) {
        tangent.normalize();
      }
    } else {
      // Infer terminal tangent from lane direction
      if (spec.laneId === "AVENUE_NORTH") tangent.set(0, 0, 1);
      else if (spec.laneId === "AVENUE_SOUTH") tangent.set(0, 0, -1);
      else if (spec.laneId === "SIDE_EAST") tangent.set(1, 0, 0);
      else if (spec.laneId === "SIDE_WEST") tangent.set(-1, 0, 0);
    }

    nodes.push({
      id: spec.id,
      position: pos,
      tangent,
      laneId: spec.laneId,
      nextNodeIds: spec.next,
      targetSpeed: spec.speed ?? DEFAULT_CRUISE_SPEED,
      isSpawn: Boolean(spec.isSpawn),
      isTerminal: Boolean(spec.isTerminal),
      isIntersectionApproach: Boolean(spec.isIntersectionApproach),
      isIntersectionInterior: Boolean(spec.isIntersectionInterior),
      crosswalkGuardId: spec.crosswalkGuardId ?? null,
      insideCrosswalkId: spec.insideCrosswalkId ?? null,
    });
  }

  return nodes;
}
