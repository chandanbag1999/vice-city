import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { GlbInstanceHandle } from "../assets/AssetLoader";
import { StaticColliderFactory } from "../physics/StaticColliderFactory";
import { LocalLightCandidate } from "../rendering/LightingManager";
import { ChunkDescriptor, ChunkLODLevel, ChunkState } from "./WorldTypes";

/**
 * Runtime container for a streamed 64m x 64m city chunk, tracking explicit lifecycle state,
 * cancellation generation token, three independent visual LOD roots, and chunk-owned Havok colliders.
 */
export class WorldChunk {
  readonly descriptor: ChunkDescriptor;
  state: ChunkState = "UNLOADED";
  generation = 0;
  retries = 0;
  lastError: string | null = null;
  lastTouchedMs = 0;

  buildCursor = 0;
  priorityTier = 1;
  hasPhysicsReady = false;
  hasRenderReady = false;
  navRegistered = false;
  pendingGlbCount = 0;
  failedGlbCount = 0;

  activeLod: ChunkLODLevel = 0;
  lodApplied = false;
  chunkRoot: TransformNode | null = null;
  lod0Root: TransformNode | null = null;
  lod1Root: TransformNode | null = null;
  lod2Root: TransformNode | null = null;
  colliders: StaticColliderFactory | null = null;
  readonly glbHandles: GlbInstanceHandle[] = [];
  readonly shadowCasters: AbstractMesh[] = [];
  readonly localLightCandidates: LocalLightCandidate[] = [];

  lod0Triangles = 0;
  lod1Triangles = 0;
  lod2Triangles = 0;
  lod0Meshes = 0;
  lod1Meshes = 0;
  lod2Meshes = 0;
  estimatedGeometryKb = 0;

  constructor(descriptor: ChunkDescriptor) {
    this.descriptor = descriptor;
  }

  public get id(): string {
    return this.descriptor.id;
  }

  public get isResident(): boolean {
    return (
      this.state === "READY" ||
      this.state === "ACTIVE" ||
      this.state === "CACHED"
    );
  }

  public applyLod(level: ChunkLODLevel): void {
    this.activeLod = level;
    this.lodApplied = true;
    if (this.lod0Root) this.lod0Root.setEnabled(level === 0);
    if (this.lod1Root) this.lod1Root.setEnabled(level === 1);
    if (this.lod2Root) this.lod2Root.setEnabled(level === 2);
  }

  public getActiveTriangles(): number {
    if (!this.isResident) return 0;
    if (this.activeLod === 0) return this.lod0Triangles;
    if (this.activeLod === 1) return this.lod1Triangles;
    return this.lod2Triangles;
  }

  public recomputeMetrics(): void {
    const measureTree = (root: TransformNode | null): { tris: number; meshes: number; bytes: number } => {
      if (!root) return { tris: 0, meshes: 0, bytes: 0 };
      let tris = 0;
      let meshes = 0;
      let bytes = 0;
      const childMeshes = root.getChildMeshes(false);
      for (let i = 0; i < childMeshes.length; i++) {
        const m = childMeshes[i]!;
        if (!(m instanceof Mesh)) continue;
        meshes++;
        const totalTris = m.getTotalIndices() / 3;
        const thinCount = Math.max(1, m.thinInstanceCount || 1);
        tris += totalTris * thinCount;
        // Estimate geometry buffer bytes once per unique template mesh (~24 bytes/vert + 4 bytes/idx)
        bytes += m.getTotalVertices() * 24 + m.getTotalIndices() * 4 + (m.thinInstanceCount || 0) * 64;
      }
      return { tris: Math.round(tris), meshes, bytes };
    };

    const m0 = measureTree(this.lod0Root);
    const m1 = measureTree(this.lod1Root);
    const m2 = measureTree(this.lod2Root);
    this.lod0Triangles = m0.tris;
    this.lod1Triangles = m1.tris;
    this.lod2Triangles = m2.tris;
    this.lod0Meshes = m0.meshes;
    this.lod1Meshes = m1.meshes;
    this.lod2Meshes = m2.meshes;
    this.estimatedGeometryKb = Math.round((m0.bytes + m1.bytes + m2.bytes) / 1024);
  }

  /**
   * Disposes chunk-owned meshes, thin instance buffers, GLB instance clones, and Havok colliders
   * WITHOUT disposing shared MaterialLibrary shaders or cached GLB AssetContainers.
   */
  public disposeResources(): void {
    this.generation++;
    this.buildCursor = 0;
    this.hasPhysicsReady = false;
    this.hasRenderReady = false;
    this.lodApplied = false;
    this.pendingGlbCount = 0;

    for (let i = 0; i < this.glbHandles.length; i++) {
      this.glbHandles[i]!.dispose();
    }
    this.glbHandles.length = 0;
    this.shadowCasters.length = 0;
    this.localLightCandidates.length = 0;

    if (this.colliders) {
      this.colliders.dispose();
      this.colliders = null;
    }

    if (this.lod0Root) {
      this.lod0Root.dispose(false, false);
      this.lod0Root = null;
    }
    if (this.lod1Root) {
      this.lod1Root.dispose(false, false);
      this.lod1Root = null;
    }
    if (this.lod2Root) {
      this.lod2Root.dispose(false, false);
      this.lod2Root = null;
    }
    if (this.chunkRoot) {
      this.chunkRoot.dispose(false, false);
      this.chunkRoot = null;
    }

    this.lod0Triangles = 0;
    this.lod1Triangles = 0;
    this.lod2Triangles = 0;
    this.lod0Meshes = 0;
    this.lod1Meshes = 0;
    this.lod2Meshes = 0;
    this.estimatedGeometryKb = 0;
  }
}
