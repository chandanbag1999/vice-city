import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { IRoadGraph, ISidewalkGraph } from "../navigation/NavigationTypes";
import { RoadGraph } from "../navigation/RoadGraph";
import { SidewalkGraph } from "../navigation/SidewalkGraph";
import { PhysicsManager } from "../physics/PhysicsManager";
import { PedestrianManager, PedestrianVehicleQuery } from "../pedestrians/PedestrianManager";
import { IntersectionController } from "../traffic/IntersectionController";
import { TrafficManager } from "../traffic/TrafficManager";
import { WorldChunk } from "../world/WorldChunk";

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
  readonly roadGraph: IRoadGraph;
  readonly sidewalkGraph: ISidewalkGraph;
  readonly intersection: IntersectionController;
  readonly traffic: TrafficManager;
  readonly pedestrians: PedestrianManager;

  private readonly _trafficQueries: PedestrianVehicleQuery[] = [];
  private _combinedMs = 0;
  private readonly _metrics: AmbientSimulationMetrics = {
    trafficActive: 0,
    trafficDesired: 0,
    trafficCapacity: 0,
    trafficRecycles: 0,
    trafficMs: 0,
    pedActive: 0,
    pedDesired: 0,
    pedCapacity: 0,
    pedCrossing: 0,
    pedMs: 0,
    combinedMs: 0,
  };

  constructor(
    scene: Scene,
    physics: PhysicsManager,
    initialTrafficCount?: number,
    initialPedCount?: number,
    seed = 20260701,
    customGraphs?: { roadGraph: IRoadGraph; sidewalkGraph: ISidewalkGraph }
  ) {
    this.roadGraph = customGraphs ? customGraphs.roadGraph : new RoadGraph();
    this.sidewalkGraph = customGraphs ? customGraphs.sidewalkGraph : new SidewalkGraph();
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

  public setNightFactor(nightFactor: number): void {
    this.traffic.pool.setNightFactor(nightFactor);
  }

  public reset(seed = 20260701): void {
    this.traffic.reset(this.traffic.desiredActiveCount, seed);
    this.pedestrians.reset(this.pedestrians.desiredActiveCount, seed + 1);
    this._combinedMs = 0;
  }

  public handleChunkActivated(chunk: WorldChunk): void {
    this.intersection.registerScopeOrigin(
      chunk.id,
      chunk.descriptor.bounds.originX,
      chunk.descriptor.bounds.originZ
    );
  }

  public handleChunkUnloaded(chunkId: string): void {
    this.intersection.clearScope(chunkId);
    this.traffic.handleChunkUnloaded(chunkId);
    this.pedestrians.handleChunkUnloaded(chunkId);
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

  public getMetrics(): Readonly<AmbientSimulationMetrics> {
    const tm = this.traffic.getMetrics();
    const pm = this.pedestrians.getMetrics();
    this._metrics.trafficActive = tm.activeCount;
    this._metrics.trafficDesired = tm.desiredCount;
    this._metrics.trafficCapacity = tm.poolCapacity;
    this._metrics.trafficRecycles = tm.recycleCount;
    this._metrics.trafficMs = tm.lastUpdateMs;
    this._metrics.pedActive = pm.activeCount;
    this._metrics.pedDesired = pm.desiredCount;
    this._metrics.pedCapacity = pm.poolCapacity;
    this._metrics.pedCrossing = pm.crossingCount;
    this._metrics.pedMs = pm.lastUpdateMs;
    this._metrics.combinedMs = this._combinedMs;
    return this._metrics;
  }

  public dispose(): void {
    this.traffic.dispose();
    this.pedestrians.dispose();
    this.intersection.clear();
    this._trafficQueries.length = 0;
  }
}
