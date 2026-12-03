import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { RoadGraph } from "../navigation/RoadGraph";
import { SidewalkGraph } from "../navigation/SidewalkGraph";
import { PhysicsManager } from "../physics/PhysicsManager";
import { PedestrianManager, PedestrianVehicleQuery } from "../pedestrians/PedestrianManager";
import { IntersectionController } from "../traffic/IntersectionController";
import { TrafficManager } from "../traffic/TrafficManager";

export interface AmbientSimulationMetrics {
  trafficActive: number;
  trafficDesired: number;
  trafficCapacity: number;
  trafficRecycles: number;
  trafficMs: number;
  pedActive: number;
  pedDesired: number;
  pedCapacity: number;
  pedCrossing: number;
  pedMs: number;
  combinedMs: number;
}

/**
 * Coordinates road/sidewalk graphs, intersection right-of-way, pooled ambient traffic,
 * and pooled procedural pedestrians inside the single 60 Hz physics substep owner.
 */
export class AmbientSimulation {
  readonly roadGraph: RoadGraph;
  readonly sidewalkGraph: SidewalkGraph;
  readonly intersection: IntersectionController;
  readonly traffic: TrafficManager;
  readonly pedestrians: PedestrianManager;

  private readonly _trafficQueries: PedestrianVehicleQuery[] = [];
  private _combinedMs = 0;

  constructor(
    scene: Scene,
    physics: PhysicsManager,
    initialTrafficCount?: number,
    initialPedCount?: number,
    seed = 20260701
  ) {
    this.roadGraph = new RoadGraph();
    this.sidewalkGraph = new SidewalkGraph();
    this.intersection = new IntersectionController();

    this.traffic = new TrafficManager(
      scene,
      physics,
      this.roadGraph,
      this.intersection,
      initialTrafficCount !== undefined ? { defaultActiveCount: initialTrafficCount } : {},
      seed
    );

    this.pedestrians = new PedestrianManager(
      scene,
      physics,
      this.sidewalkGraph,
      this.intersection,
      initialPedCount !== undefined ? { defaultActiveCount: initialPedCount } : {},
      seed + 1
    );
  }

  public setPopulations(trafficCount: number, pedCount: number, seed?: number): void {
    if (seed !== undefined) {
      this.traffic.reset(trafficCount, seed);
      this.pedestrians.reset(pedCount, seed + 1);
    } else {
      this.traffic.setDesiredActiveCount(trafficCount);
      this.pedestrians.setDesiredActiveCount(pedCount);
    }
  }

  public reset(seed = 20260701): void {
    this.traffic.reset(this.traffic.desiredActiveCount, seed);
    this.pedestrians.reset(this.pedestrians.desiredActiveCount, seed + 1);
    this._combinedMs = 0;
  }

  public step(
    dt: number,
    playerPos: Vector3,
    isPlayerOnFoot: boolean,
    playerVehPos: Vector3,
    playerVehSpeed: number
  ): void {
    const start = performance.now();
    this.intersection.step(dt);

    // Collect active traffic positions into reusable array (zero allocations)
    this._trafficQueries.length = 0;
    for (let i = 0; i < this.traffic.agents.length; i++) {
      const a = this.traffic.agents[i]!;
      if (!a.active) continue;
      this._trafficQueries.push(a);
    }

    this.traffic.step(
      dt,
      playerPos,
      isPlayerOnFoot,
      playerVehPos,
      this.pedestrians.obstacleQueries
    );

    this.pedestrians.step(
      dt,
      playerPos,
      isPlayerOnFoot,
      playerVehPos,
      playerVehSpeed,
      this._trafficQueries
    );

    this._combinedMs = performance.now() - start;
  }

  public getMetrics(): AmbientSimulationMetrics {
    const tm = this.traffic.getMetrics();
    const pm = this.pedestrians.getMetrics();
    return {
      trafficActive: tm.activeCount,
      trafficDesired: tm.desiredCount,
      trafficCapacity: tm.poolCapacity,
      trafficRecycles: tm.recycleCount,
      trafficMs: tm.lastUpdateMs,
      pedActive: pm.activeCount,
      pedDesired: pm.desiredCount,
      pedCapacity: pm.poolCapacity,
      pedCrossing: pm.crossingCount,
      pedMs: pm.lastUpdateMs,
      combinedMs: this._combinedMs,
    };
  }

  public dispose(): void {
    this.traffic.dispose();
    this.pedestrians.dispose();
    this.intersection.clear();
    this._trafficQueries.length = 0;
  }
}
