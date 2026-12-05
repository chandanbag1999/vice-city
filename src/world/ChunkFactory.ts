import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { BuildingGenerator } from "../environment/buildings/BuildingGenerator";
import { BuildingConfig, PropInstance } from "../environment/types";
import { StaticColliderFactory } from "../physics/StaticColliderFactory";
import { ChunkResourceRegistry } from "./ChunkResourceRegistry";
import { DEFAULT_WORLD_CONFIG, WorldConfig } from "./WorldConfig";
import { ChunkBuildingPlacement, LocalPropPlacement } from "./WorldTypes";
import { WorldChunk } from "./WorldChunk";

/**
 * Incrementally constructs 3-LOD chunk geometry, chunk-local Havok static box colliders,
 * and shared GLB prop instances inside budgeted main-thread build slices.
 */
export class ChunkFactory {
  private readonly _buildingGenerator: BuildingGenerator;
  private readonly _tmpPos = new Vector3();
  private readonly _tmpSize = new Vector3();
  private readonly _tmpScale = new Vector3(1, 1, 1);
  private readonly _tmpQuat = new Quaternion();
  private readonly _tmpMat = new Matrix();

  // Temporary local building config reused across chunk buildings
  private readonly _tmpBldPos = new Vector3();

  constructor(
    private readonly scene: Scene,
    private readonly resources: ChunkResourceRegistry,
    private readonly worldConfig: WorldConfig = DEFAULT_WORLD_CONFIG
  ) {
    // Pass dummy collider only to satisfy constructor; chunk builds call generate(..., false)
    // and register simplified world-space AABB colliders directly on chunk.colliders.
    this._buildingGenerator = new BuildingGenerator(
      scene,
      resources.materials,
      new StaticColliderFactory(scene)
    );
  }

  /**
   * Executes one incremental build stage for `chunk`. Returns `true` when all synchronous
   * stages finish (async GLB attaches continue cleanly guarded by chunk.generation).
   */
  public advanceBuildStep(chunk: WorldChunk): boolean {
    const desc = chunk.descriptor;
    const stepIdx = chunk.buildCursor;

    // Stage 0: Roots + Terrain & Boundary Colliders + Lightweight LOD1/LOD2 Roads
    if (stepIdx === 0) {
      const originX = desc.bounds.originX;
      const originZ = desc.bounds.originZ;

      const root = new TransformNode(desc.id, this.scene);
      root.position.set(originX, 0, originZ);
      const lod0 = new TransformNode(`${desc.id}_lod0`, this.scene);
      const lod1 = new TransformNode(`${desc.id}_lod1`, this.scene);
      const lod2 = new TransformNode(`${desc.id}_lod2`, this.scene);
      lod0.parent = root;
      lod1.parent = root;
      lod2.parent = root;
      lod0.setEnabled(false);
      lod1.setEnabled(false);
      lod2.setEnabled(false);

      const colliders = new StaticColliderFactory(this.scene);

      chunk.chunkRoot = root;
      chunk.lod0Root = lod0;
      chunk.lod1Root = lod1;
      chunk.lod2Root = lod2;
      chunk.colliders = colliders;

      this.buildTerrainCollidersAndLowLods(chunk);
      chunk.buildCursor = 1;
      return false;
    }

    // Stage 1: LOD 0 Roads, Sidewalks, Curbs, Zebra Crosswalks & Centerlines
    if (stepIdx === 1) {
      this.buildLod0RoadsAndMarkings(chunk);
      chunk.buildCursor = 2;
      return false;
    }

    // Stages 2..(B+1): Build 1 building (collider + LOD0 + LOD1 + LOD2) per scheduler slice
    const bldCount = desc.buildings.length;
    if (stepIdx >= 2 && stepIdx <= bldCount + 1) {
      const bld = desc.buildings[stepIdx - 2]!;
      this.buildSingleBuildingAllLods(chunk, bld);
      chunk.buildCursor = stepIdx + 1;
      return false;
    }

    // Stage B+2: Streetlamps & Trees (Thin Instances + Static Colliders)
    if (stepIdx === bldCount + 2) {
      this.buildLampsAndTrees(chunk);
      chunk.buildCursor = stepIdx + 1;
      return false;
    }

    // Final synchronous stage B+3: Benches, Bins, Signs, Planters + Launch GLB Loads
    if (stepIdx === bldCount + 3) {
      this.buildMinorPropsAndLaunchGlb(chunk);
      chunk.hasPhysicsReady = true;
      chunk.hasRenderReady = true;
      chunk.recomputeMetrics();
      chunk.buildCursor = stepIdx + 1;
      return true;
    }

    return true;
  }

  private buildTerrainCollidersAndLowLods(chunk: WorldChunk): void {
    const desc = chunk.descriptor;
    const colliders = chunk.colliders!;
    const mats = this.resources.materials;
    const size = this.worldConfig.chunkSize;
    const half = this.worldConfig.chunkHalfSize;
    const swH = this.worldConfig.sidewalkElevation;
    const originX = desc.bounds.originX;
    const originZ = desc.bounds.originZ;

    // 1. Continuous chunk ground collider (top face strictly flush at Y = 0.000 across all seams)
    this._tmpPos.set(originX, -0.1, originZ);
    this._tmpSize.set(size, 0.2, size);
    colliders.registerBox(`${desc.id}_ground_col`, this._tmpPos, this._tmpSize, 0);

    // Corner concrete plaza/sidewalk collider pads & raised walk slabs ([-32..-4.5] and [4.5..32])
    const quadSpan = half - 4.5; // 27.5m
    const quadCenter = 4.5 + quadSpan * 0.5; // 18.25m
    const quadSignCoords: readonly [string, number, number][] = [
      ["sw", -quadCenter, -quadCenter],
      ["se", quadCenter, -quadCenter],
      ["nw", -quadCenter, quadCenter],
      ["ne", quadCenter, quadCenter],
    ];
    for (const [qTag, qx, qz] of quadSignCoords) {
      this._tmpPos.set(originX + qx, swH * 0.5, originZ + qz);
      this._tmpSize.set(quadSpan, swH, quadSpan);
      colliders.registerBox(`${desc.id}_pad_${qTag}_col`, this._tmpPos, this._tmpSize, 0);
    }

    // Close off perimeter road arms that don't continue out of world grid with sidewalks & walls
    const wallH = this.worldConfig.boundaryWallHeight;
    const addClosedEndCap = (tag: string, lx: number, lz: number, w: number, d: number, wallX: number, wallZ: number, wallW: number, wallD: number) => {
      this._tmpPos.set(originX + lx, swH * 0.5, originZ + lz);
      this._tmpSize.set(w, swH, d);
      colliders.registerBox(`${desc.id}_cap_${tag}_col`, this._tmpPos, this._tmpSize, 0);

      this._tmpPos.set(originX + wallX, wallH * 0.5, originZ + wallZ);
      this._tmpSize.set(wallW, wallH, wallD);
      colliders.registerBox(`${desc.id}_wall_${tag}_col`, this._tmpPos, this._tmpSize, 0);
    };

    if (!desc.roadArms.south) addClosedEndCap("s", 0, -18.25, 9.0, 27.5, 0, -half + 0.5, size, 1.0);
    if (!desc.roadArms.north) addClosedEndCap("n", 0, 18.25, 9.0, 27.5, 0, half - 0.5, size, 1.0);
    if (!desc.roadArms.west) addClosedEndCap("w", -18.25, 0, 27.5, 9.0, -half + 0.5, 0, 1.0, size);
    if (!desc.roadArms.east) addClosedEndCap("e", 18.25, 0, 27.5, 9.0, half - 0.5, 0, 1.0, size);

    const roadMinZ = desc.roadArms.south ? -half : -4.5;
    const roadMaxZ = desc.roadArms.north ? half : 4.5;
    const nsLen = roadMaxZ - roadMinZ;
    const nsCenterZ = (roadMinZ + roadMaxZ) * 0.5;
    const roadMinX = desc.roadArms.west ? -half : -4.5;
    const roadMaxX = desc.roadArms.east ? half : 4.5;
    const ewLen = roadMaxX - roadMinX;
    const ewCenterX = (roadMinX + roadMaxX) * 0.5;

    // --- LOD 1: Simplified roads + corner sidewalks ---
    const lod1 = chunk.lod1Root!;
    const asphaltMeshes1: Mesh[] = [];
    const sidewalkMeshes1: Mesh[] = [];
    if (nsLen > 0.1) {
      const m = MeshBuilder.CreateGround(`${desc.id}_l1_ns`, { width: 9.0, height: nsLen }, this.scene);
      m.position.set(0, 0.001, nsCenterZ);
      asphaltMeshes1.push(m);
    }
    if (ewLen > 0.1) {
      const m = MeshBuilder.CreateGround(`${desc.id}_l1_ew`, { width: ewLen, height: 9.0 }, this.scene);
      m.position.set(ewCenterX, 0.002, 0);
      asphaltMeshes1.push(m);
    }
    for (const [qTag, qx, qz] of quadSignCoords) {
      const p = MeshBuilder.CreateGround(`${desc.id}_l1_p_${qTag}`, { width: quadSpan, height: quadSpan }, this.scene);
      p.position.set(qx, swH, qz);
      sidewalkMeshes1.push(p);
    }
    this.mergeIntoLod(asphaltMeshes1, `${desc.id}_l1_asphalt`, mats.get("asphalt"), lod1);
    this.mergeIntoLod(sidewalkMeshes1, `${desc.id}_l1_sidewalk`, mats.get("sidewalk"), lod1);

    // --- LOD 2: Minimal distant flat slab (2 triangles for entire chunk ground) ---
    const lod2Ground = MeshBuilder.CreateGround(`${desc.id}_l2_ground`, { width: size, height: size }, this.scene);
    lod2Ground.position.set(0, 0, 0);
    lod2Ground.material = mats.get("asphalt");
    lod2Ground.receiveShadows = true;
    lod2Ground.isPickable = false;
    lod2Ground.parent = chunk.lod2Root!;
  }

  private buildLod0RoadsAndMarkings(chunk: WorldChunk): void {
    const desc = chunk.descriptor;
    const mats = this.resources.materials;
    const size = this.worldConfig.chunkSize;
    const half = this.worldConfig.chunkHalfSize;
    const swH = this.worldConfig.sidewalkElevation;
    const wallH = this.worldConfig.boundaryWallHeight;
    const quadSpan = half - 4.5;
    const quadCenter = 4.5 + quadSpan * 0.5;
    const quadSignCoords: readonly [string, number, number][] = [
      ["sw", -quadCenter, -quadCenter],
      ["se", quadCenter, -quadCenter],
      ["nw", -quadCenter, quadCenter],
      ["ne", quadCenter, quadCenter],
    ];

    const lod0 = chunk.lod0Root!;
    const concreteMeshes0: Mesh[] = [];
    const sidewalkMeshes0: Mesh[] = [];
    const curbMeshes0: Mesh[] = [];
    const asphaltMeshes0: Mesh[] = [];
    const whiteMarks0: Mesh[] = [];
    const yellowMarks0: Mesh[] = [];

    const roadMinZ = desc.roadArms.south ? -half : -4.5;
    const roadMaxZ = desc.roadArms.north ? half : 4.5;
    const nsLen = roadMaxZ - roadMinZ;
    const nsCenterZ = (roadMinZ + roadMaxZ) * 0.5;
    if (nsLen > 0.1) {
      const nsRoad = MeshBuilder.CreateGround(`${desc.id}_ns_road`, { width: 9.0, height: nsLen }, this.scene);
      nsRoad.position.set(0, 0.001, nsCenterZ);
      asphaltMeshes0.push(nsRoad);
    }

    const roadMinX = desc.roadArms.west ? -half : -4.5;
    const roadMaxX = desc.roadArms.east ? half : 4.5;
    const ewLen = roadMaxX - roadMinX;
    const ewCenterX = (roadMinX + roadMaxX) * 0.5;
    if (ewLen > 0.1) {
      const ewRoad = MeshBuilder.CreateGround(`${desc.id}_ew_road`, { width: ewLen, height: 9.0 }, this.scene);
      ewRoad.position.set(ewCenterX, 0.002, 0);
      asphaltMeshes0.push(ewRoad);
    }

    // 4 quadrant raised pads + closed arm caps
    for (const [qTag, qx, qz] of quadSignCoords) {
      const pad = MeshBuilder.CreateBox(`${desc.id}_pad_${qTag}`, { width: quadSpan, height: swH, depth: quadSpan }, this.scene);
      pad.position.set(qx, swH * 0.5, qz);
      sidewalkMeshes0.push(pad);

      // Clean curb trim bordering intersection roads
      const curbX = MeshBuilder.CreateBox(`${desc.id}_cx_${qTag}`, { width: 0.2, height: 0.2, depth: quadSpan }, this.scene);
      curbX.position.set(qx < 0 ? -4.6 : 4.6, 0.1, qz);
      curbMeshes0.push(curbX);

      const curbZ = MeshBuilder.CreateBox(`${desc.id}_cz_${qTag}`, { width: quadSpan, height: 0.2, depth: 0.2 }, this.scene);
      curbZ.position.set(qx, 0.1, qz < 0 ? -4.6 : 4.6);
      curbMeshes0.push(curbZ);
    }

    const pushClosedVisuals = (tag: string, lx: number, lz: number, w: number, d: number, wallX: number, wallZ: number, wallW: number, wallD: number) => {
      const cap = MeshBuilder.CreateBox(`${desc.id}_vcap_${tag}`, { width: w, height: swH, depth: d }, this.scene);
      cap.position.set(lx, swH * 0.5, lz);
      sidewalkMeshes0.push(cap);

      const wall = MeshBuilder.CreateBox(`${desc.id}_vwall_${tag}`, { width: wallW, height: wallH, depth: wallD }, this.scene);
      wall.position.set(wallX, wallH * 0.5, wallZ);
      concreteMeshes0.push(wall);
    };
    if (!desc.roadArms.south) pushClosedVisuals("s", 0, -18.25, 9.0, 27.5, 0, -half + 0.5, size, 1.0);
    if (!desc.roadArms.north) pushClosedVisuals("n", 0, 18.25, 9.0, 27.5, 0, half - 0.5, size, 1.0);
    if (!desc.roadArms.west) pushClosedVisuals("w", -18.25, 0, 27.5, 9.0, -half + 0.5, 0, 1.0, size);
    if (!desc.roadArms.east) pushClosedVisuals("e", 18.25, 0, 27.5, 9.0, half - 0.5, 0, 1.0, size);

    // Road markings for active arms (centerlines + zebra crosswalks)
    const ym = 0.008;
    const addZebraNS = (zPos: number) => {
      for (let x = -3.8; x <= 3.8; x += 0.95) {
        const s = MeshBuilder.CreatePlane(`${desc.id}_zns_${zPos}_${x.toFixed(1)}`, { width: 0.5, height: 2.2 }, this.scene);
        s.rotation.x = Math.PI / 2;
        s.position.set(x, ym, zPos);
        whiteMarks0.push(s);
      }
    };
    const addZebraEW = (xPos: number) => {
      for (let z = -3.8; z <= 3.8; z += 0.95) {
        const s = MeshBuilder.CreatePlane(`${desc.id}_zew_${xPos}_${z.toFixed(1)}`, { width: 2.2, height: 0.5 }, this.scene);
        s.rotation.x = Math.PI / 2;
        s.position.set(xPos, ym, z);
        whiteMarks0.push(s);
      }
    };
    if (desc.roadArms.south) {
      addZebraNS(-6.0);
      for (let z = -30; z <= -10; z += 4) {
        const d = MeshBuilder.CreatePlane(`${desc.id}_dy_s_${z}`, { width: 0.16, height: 2.0 }, this.scene);
        d.rotation.x = Math.PI / 2;
        d.position.set(0, ym, z);
        yellowMarks0.push(d);
      }
    }
    if (desc.roadArms.north) {
      addZebraNS(6.0);
      for (let z = 10; z <= 30; z += 4) {
        const d = MeshBuilder.CreatePlane(`${desc.id}_dy_n_${z}`, { width: 0.16, height: 2.0 }, this.scene);
        d.rotation.x = Math.PI / 2;
        d.position.set(0, ym, z);
        yellowMarks0.push(d);
      }
    }
    if (desc.roadArms.west) {
      addZebraEW(-6.0);
      for (let x = -30; x <= -10; x += 4) {
        const d = MeshBuilder.CreatePlane(`${desc.id}_dx_w_${x}`, { width: 2.0, height: 0.16 }, this.scene);
        d.rotation.x = Math.PI / 2;
        d.position.set(x, ym, 0);
        yellowMarks0.push(d);
      }
    }
    if (desc.roadArms.east) {
      addZebraEW(6.0);
      for (let x = 10; x <= 30; x += 4) {
        const d = MeshBuilder.CreatePlane(`${desc.id}_dx_e_${x}`, { width: 2.0, height: 0.16 }, this.scene);
        d.rotation.x = Math.PI / 2;
        d.position.set(x, ym, 0);
        yellowMarks0.push(d);
      }
    }

    this.mergeIntoLod(asphaltMeshes0, `${desc.id}_l0_asphalt`, mats.get("asphalt"), lod0);
    this.mergeIntoLod(sidewalkMeshes0, `${desc.id}_l0_sidewalk`, mats.get("sidewalk"), lod0);
    this.mergeIntoLod(curbMeshes0, `${desc.id}_l0_curb`, mats.get("curb"), lod0);
    this.mergeIntoLod(concreteMeshes0, `${desc.id}_l0_wall`, mats.get("concrete"), lod0);
    this.mergeIntoLod(whiteMarks0, `${desc.id}_l0_mwhite`, mats.get("roadMarkingWhite"), lod0);
    this.mergeIntoLod(yellowMarks0, `${desc.id}_l0_myellow`, mats.get("roadMarkingYellow"), lod0);
  }

  private buildSingleBuildingAllLods(chunk: WorldChunk, bld: ChunkBuildingPlacement): void {
    const desc = chunk.descriptor;
    const totalHeight = bld.stories * bld.floorHeight;
    const rot90 = Math.abs(Math.abs(bld.rotationY) - Math.PI / 2) < 0.1;
    const worldSpanX = rot90 ? bld.depth : bld.width;
    const worldSpanZ = rot90 ? bld.width : bld.depth;

    // 1. Authoritative world-space static box collider (LOD-independent)
    this._tmpPos.set(
      desc.bounds.originX + bld.localX,
      totalHeight * 0.5,
      desc.bounds.originZ + bld.localZ
    );
    this._tmpSize.set(worldSpanX, totalHeight, worldSpanZ);
    chunk.colliders!.registerBox(`${bld.id}_col`, this._tmpPos, this._tmpSize, 0);

    // 2. LOD 0: Rich procedural modular building (shopfront, windows, balconies, rooftop towers)
    this._tmpBldPos.set(bld.localX, 0, bld.localZ);
    const bCfg: BuildingConfig = {
      id: bld.id,
      name: bld.name,
      style: bld.style,
      position: this._tmpBldPos,
      rotationY: bld.rotationY,
      width: bld.width,
      depth: bld.depth,
      stories: bld.stories,
      floorHeight: bld.floorHeight,
      facadeMaterialKey: bld.facadeMaterialKey,
      trimMaterialKey: bld.trimMaterialKey,
      hasShopfront: bld.hasShopfront,
      hasAwning: bld.hasAwning,
      hasBalconies: bld.hasBalconies,
      rooftopStyle: bld.rooftopStyle,
    };
    const buildingRoot = this._buildingGenerator.generate(bCfg, chunk.lod0Root!, false);
    const facadeChild = buildingRoot.getChildMeshes(false).find((m) => m.name.endsWith("_facade"));
    if (facadeChild) {
      chunk.shadowCasters.push(facadeChild);
    }
    // Register one shopfront neon local-light candidate on major shopfront buildings
    if (bld.hasShopfront) {
      const rot = bld.rotationY;
      const forwardOffset = -(worldSpanZ * 0.5 + 1.4);
      const lx = desc.bounds.originX + bld.localX - Math.sin(rot) * forwardOffset;
      const lz = desc.bounds.originZ + bld.localZ + Math.cos(rot) * forwardOffset;
      chunk.localLightCandidates.push({
        x: lx,
        y: 3.4,
        z: lz,
        r: 0.25,
        g: 0.85,
        b: 0.96,
        range: 18,
        intensityScale: 3.0,
      });
    }

    // 3. LOD 1: Simplified 2-box massing (shell + parapet cap)
    const lod1Shell = MeshBuilder.CreateBox(
      `${bld.id}_l1_shell`,
      { width: worldSpanX, height: totalHeight, depth: worldSpanZ },
      this.scene
    );
    lod1Shell.position.set(bld.localX, totalHeight * 0.5, bld.localZ);
    lod1Shell.material = this.resources.materials.get(bld.facadeMaterialKey);
    lod1Shell.receiveShadows = true;
    lod1Shell.isPickable = false;
    lod1Shell.parent = chunk.lod1Root!;

    const lod1Cap = MeshBuilder.CreateBox(
      `${bld.id}_l1_cap`,
      { width: worldSpanX + 0.3, height: 0.7, depth: worldSpanZ + 0.3 },
      this.scene
    );
    lod1Cap.position.set(bld.localX, totalHeight + 0.35, bld.localZ);
    lod1Cap.material = this.resources.materials.get(bld.trimMaterialKey);
    lod1Cap.isPickable = false;
    lod1Cap.parent = chunk.lod1Root!;

    // 4. LOD 2: Minimal distant silhouette box (12 triangles)
    const lod2Imp = MeshBuilder.CreateBox(
      `${bld.id}_l2_imp`,
      { width: worldSpanX, height: totalHeight, depth: worldSpanZ },
      this.scene
    );
    lod2Imp.position.set(bld.localX, totalHeight * 0.5, bld.localZ);
    lod2Imp.material = this.resources.materials.get(bld.facadeMaterialKey);
    lod2Imp.isPickable = false;
    lod2Imp.parent = chunk.lod2Root!;
  }

  private buildLampsAndTrees(chunk: WorldChunk): void {
    const desc = chunk.descriptor;
    const props = desc.props;
    const mats = this.resources.materials;
    const lod0 = chunk.lod0Root!;
    const lod1 = chunk.lod1Root!;
    const colliders = chunk.colliders!;
    const originX = desc.bounds.originX;
    const originZ = desc.bounds.originZ;

    // --- Streetlamps (LOD 0 full + LOD 1 post only + Colliders) ---
    if (props.lamps.length > 0) {
      const base = MeshBuilder.CreateBox("c_l_base", { width: 0.35, height: 0.05, depth: 0.35 }, this.scene);
      base.position.set(0, 0.025, 0);
      const post = MeshBuilder.CreateCylinder("c_l_post", { height: 4.2, diameterTop: 0.08, diameterBottom: 0.14, tessellation: 10 }, this.scene);
      post.position.set(0, 2.1, 0);
      const arm = MeshBuilder.CreateCylinder("c_l_arm", { height: 1.4, diameter: 0.07, tessellation: 8 }, this.scene);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(0.7, 4.15, 0);
      const mergedLamp0 = Mesh.MergeMeshes([base, post, arm], true, true, undefined, false, false);
      if (mergedLamp0) {
        mergedLamp0.name = `${desc.id}_l0_lamps`;
        mergedLamp0.material = mats.get("metalDark");
        mergedLamp0.isPickable = false;
        mergedLamp0.parent = lod0;
        this.applyLocalThinInstances(mergedLamp0, props.lamps);
      }

      const lens0 = MeshBuilder.CreateCylinder(`${desc.id}_l0_lamp_glow`, { height: 0.08, diameter: 0.36, tessellation: 10 }, this.scene);
      lens0.position.set(1.4, 3.92, 0);
      lens0.material = mats.get("lampGlow");
      lens0.isPickable = false;
      lens0.parent = lod0;
      this.applyLocalThinInstances(lens0, props.lamps);

      // Nighttime translucent ground light pool decal under streetlamp arm (zero extra real lights)
      const pool0 = MeshBuilder.CreateDisc(`${desc.id}_l0_lamp_pool`, { radius: 2.8, tessellation: 14 }, this.scene);
      pool0.rotation.x = Math.PI / 2;
      pool0.position.set(1.4, 0.025, 0);
      pool0.material = mats.get("lampGroundPool");
      pool0.isPickable = false;
      pool0.parent = lod0;
      this.applyLocalThinInstances(pool0, props.lamps);

      // Register world-space PointLight candidates for bounded nearby streetlamp pooling
      for (let i = 0; i < props.lamps.length; i++) {
        const l = props.lamps[i]!;
        const armWorldX = originX + l.localX + Math.cos(l.rotationY) * 1.4 * l.scale;
        const armWorldZ = originZ + l.localZ - Math.sin(l.rotationY) * 1.4 * l.scale;
        chunk.localLightCandidates.push({
          x: armWorldX,
          y: l.localY + 3.85 * l.scale,
          z: armWorldZ,
          r: 1.0,
          g: 0.86,
          b: 0.58,
          range: 22,
          intensityScale: 3.4,
        });
      }

      // LOD 1 lamp post only (6-sided cylinder)
      const lamp1 = MeshBuilder.CreateCylinder(`${desc.id}_l1_lamps`, { height: 4.2, diameter: 0.14, tessellation: 6 }, this.scene);
      lamp1.position.set(0, 2.1, 0);
      lamp1.material = mats.get("metalDark");
      lamp1.isPickable = false;
      lamp1.parent = lod1;
      this.applyLocalThinInstances(lamp1, props.lamps);

      this.registerPropListColliders(colliders, `${desc.id}_lamp`, props.lamps, originX, originZ, 0.26, 3.2, 0.26, 1.6);
    }

    // --- Retro-Coastal Palm Trees (LOD 0 curved segmented trunk + 6 radial palm fronds, LOD 1, Colliders) ---
    if (props.trees.length > 0) {
      const planter0 = MeshBuilder.CreateCylinder(`${desc.id}_l0_tree_pl`, { height: 0.45, diameter: 1.6, tessellation: 8 }, this.scene);
      planter0.position.set(0, 0.225, 0);
      planter0.material = mats.get("concrete");
      planter0.receiveShadows = true;
      planter0.isPickable = false;
      planter0.parent = lod0;
      this.applyLocalThinInstances(planter0, props.trees);

      // Segmented gently curving palm trunk (~4.4m tall)
      const segParts: Mesh[] = [];
      for (let s = 0; s < 4; s++) {
        const seg = MeshBuilder.CreateCylinder(
          `palm_seg_${s}`,
          {
            height: 1.15,
            diameterTop: 0.26 - s * 0.032,
            diameterBottom: 0.30 - s * 0.03,
            tessellation: 7,
          },
          this.scene
        );
        seg.position.set(s * 0.08, 0.92 + s * 1.05, 0);
        seg.rotation.z = -0.055 * s;
        segParts.push(seg);
      }
      const trunk0 = Mesh.MergeMeshes(segParts, true, true, undefined, false, false);
      if (trunk0) {
        trunk0.name = `${desc.id}_l0_tree_tr`;
        trunk0.material = mats.get("treeBark");
        trunk0.isPickable = false;
        trunk0.parent = lod0;
        this.applyLocalThinInstances(trunk0, props.trees);
      }

      // Stylized radial retro-coastal palm crown (6 sweeping arched fronds)
      const frondParts: Mesh[] = [];
      const topX = 0.24;
      const topY = 4.65;
      for (let f = 0; f < 6; f++) {
        const ang = (f / 6) * Math.PI * 2;
        const inner = MeshBuilder.CreateBox(`pf_in_${f}`, { width: 0.34, height: 0.06, depth: 1.15 }, this.scene);
        inner.position.set(topX + Math.sin(ang) * 0.62, topY + 0.14, Math.cos(ang) * 0.62);
        inner.rotation.y = ang;
        inner.rotation.x = 0.14;
        frondParts.push(inner);

        const tip = MeshBuilder.CreateBox(`pf_out_${f}`, { width: 0.24, height: 0.05, depth: 0.95 }, this.scene);
        tip.position.set(topX + Math.sin(ang) * 1.48, topY - 0.14, Math.cos(ang) * 1.48);
        tip.rotation.y = ang;
        tip.rotation.x = 0.42;
        frondParts.push(tip);
      }
      const mergedCan0 = Mesh.MergeMeshes(frondParts, true, true, undefined, false, false);
      if (mergedCan0) {
        mergedCan0.name = `${desc.id}_l0_tree_canopy`;
        mergedCan0.material = mats.get("foliage");
        mergedCan0.isPickable = false;
        mergedCan0.parent = lod0;
        this.applyLocalThinInstances(mergedCan0, props.trees);
      }

      // LOD 1 simplified palm (box trunk + 4-seg starburst crown)
      const trunk1 = MeshBuilder.CreateBox(`${desc.id}_l1_tree_tr`, { width: 0.24, height: 4.2, depth: 0.24 }, this.scene);
      trunk1.position.set(0, 2.1, 0);
      trunk1.material = mats.get("treeBark");
      trunk1.isPickable = false;
      trunk1.parent = lod1;
      this.applyLocalThinInstances(trunk1, props.trees);

      const can1 = MeshBuilder.CreateBox(`${desc.id}_l1_tree_canopy`, { width: 2.5, height: 0.35, depth: 2.5 }, this.scene);
      can1.position.set(0, 4.4, 0);
      can1.material = mats.get("foliage");
      can1.isPickable = false;
      can1.parent = lod1;
      this.applyLocalThinInstances(can1, props.trees);

      this.registerPropListColliders(colliders, `${desc.id}_tree`, props.trees, originX, originZ, 1.45, 2.2, 1.45, 1.1);
    }
  }

  private buildMinorPropsAndLaunchGlb(chunk: WorldChunk): void {
    const desc = chunk.descriptor;
    const props = desc.props;
    const mats = this.resources.materials;
    const lod0 = chunk.lod0Root!;
    const colliders = chunk.colliders!;
    const originX = desc.bounds.originX;
    const originZ = desc.bounds.originZ;

    // --- LOD 0 only details: Benches, Bins, Signs, Planters ---
    if (props.benches.length > 0) {
      const bench = MeshBuilder.CreateBox(`${desc.id}_l0_benches`, { width: 1.8, height: 0.55, depth: 0.6 }, this.scene);
      bench.position.set(0, 0.28, 0);
      bench.material = mats.get("woodBench");
      bench.isPickable = false;
      bench.parent = lod0;
      this.applyLocalThinInstances(bench, props.benches);
    }
    if (props.bins.length > 0) {
      const bin = MeshBuilder.CreateCylinder(`${desc.id}_l0_bins`, { height: 0.8, diameter: 0.45, tessellation: 10 }, this.scene);
      bin.position.set(0, 0.4, 0);
      bin.material = mats.get("metalDark");
      bin.isPickable = false;
      bin.parent = lod0;
      this.applyLocalThinInstances(bin, props.bins);
    }
    if (props.signs.length > 0) {
      const signPost = MeshBuilder.CreateCylinder(`${desc.id}_l0_sign_p`, { height: 2.5, diameter: 0.06, tessellation: 8 }, this.scene);
      signPost.position.set(0, 1.25, 0);
      signPost.material = mats.get("metalDark");
      signPost.isPickable = false;
      signPost.parent = lod0;
      this.applyLocalThinInstances(signPost, props.signs);

      const plate = MeshBuilder.CreateCylinder(`${desc.id}_l0_sign_pl`, { height: 0.04, diameter: 0.65, tessellation: 8 }, this.scene);
      plate.rotation.x = Math.PI / 2;
      plate.position.set(0, 2.3, 0.04);
      plate.material = mats.get("signRed");
      plate.isPickable = false;
      plate.parent = lod0;
      this.applyLocalThinInstances(plate, props.signs);
    }
    if (props.planters.length > 0) {
      const pBox = MeshBuilder.CreateBox(`${desc.id}_l0_planter_b`, { width: 1.8, height: 0.45, depth: 0.7 }, this.scene);
      pBox.position.set(0, 0.225, 0);
      pBox.material = mats.get("curb");
      pBox.isPickable = false;
      pBox.parent = lod0;
      this.applyLocalThinInstances(pBox, props.planters);

      const pShrub = MeshBuilder.CreateBox(`${desc.id}_l0_planter_s`, { width: 1.6, height: 0.35, depth: 0.55 }, this.scene);
      pShrub.position.set(0, 0.55, 0);
      pShrub.material = mats.get("foliageDark");
      pShrub.isPickable = false;
      pShrub.parent = lod0;
      this.applyLocalThinInstances(pShrub, props.planters);

      this.registerPropListColliders(colliders, `${desc.id}_planter`, props.planters, originX, originZ, 1.78, 0.72, 0.68, 0.36);
    }

    // --- Original GLB Assets (loaded asynchronously once via shared AssetLoader, instanced in LOD0) ---
    const token = chunk.generation;
    for (let g = 0; g < desc.glbAssets.length; g++) {
      const ga = desc.glbAssets[g]!;
      // Collider registered immediately so player/vehicle collision safety doesn't wait on async network fetch
      this._tmpPos.set(
        originX + ga.localX,
        ga.localY + ga.colliderSizeY * 0.5,
        originZ + ga.localZ
      );
      this._tmpSize.set(ga.colliderSizeX, ga.colliderSizeY, ga.colliderSizeZ);
      colliders.registerBox(`${desc.id}_glb_${ga.assetId}_${g}_col`, this._tmpPos, this._tmpSize, ga.rotationY);

      chunk.pendingGlbCount++;
      const pos = new Vector3(ga.localX, ga.localY, ga.localZ);
      void this.resources.assetLoader
        .instantiateAsset(
          ga.assetId,
          `${desc.id}_glb_${ga.assetId}_${g}`,
          pos,
          ga.rotationY,
          ga.scale,
          lod0
        )
        .then((handle) => {
          chunk.pendingGlbCount = Math.max(0, chunk.pendingGlbCount - 1);
          // Safe cancellation guard if chunk was unloaded/cancelled while async GLB fetch completed
          if (chunk.generation !== token || !chunk.lod0Root || chunk.state === "UNLOADING" || chunk.state === "UNLOADED") {
            handle.dispose();
            return;
          }
          chunk.glbHandles.push(handle);
          chunk.recomputeMetrics();
        })
        .catch(() => {
          chunk.pendingGlbCount = Math.max(0, chunk.pendingGlbCount - 1);
          chunk.failedGlbCount++;
        });
    }
  }

  private mergeIntoLod(
    meshes: Mesh[],
    name: string,
    material: ReturnType<ChunkResourceRegistry["materials"]["get"]>,
    parent: TransformNode
  ): void {
    if (meshes.length === 0) return;
    if (meshes.length === 1) {
      const m = meshes[0]!;
      m.name = name;
      m.material = material;
      m.receiveShadows = true;
      m.isPickable = false;
      m.parent = parent;
      return;
    }
    const merged = Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
    if (merged) {
      merged.name = name;
      merged.material = material;
      merged.receiveShadows = true;
      merged.isPickable = false;
      merged.parent = parent;
    }
  }

  private applyLocalThinInstances(mesh: Mesh, list: readonly LocalPropPlacement[]): void {
    const count = list.length;
    if (count === 0) return;
    // Bake local offset/rotation (e.g. sign plate rotX or pool disc) before thin-instance matrices
    mesh.bakeCurrentTransformIntoVertices();
    const buffer = new Float32Array(count * 16);
    for (let i = 0; i < count; i++) {
      const inst = list[i]!;
      this._tmpScale.set(inst.scale, inst.scale, inst.scale);
      Quaternion.FromEulerAnglesToRef(0, inst.rotationY, 0, this._tmpQuat);
      this._tmpPos.set(inst.localX, inst.localY, inst.localZ);
      Matrix.ComposeToRef(this._tmpScale, this._tmpQuat, this._tmpPos, this._tmpMat);
      this._tmpMat.copyToArray(buffer, i * 16);
    }
    mesh.thinInstanceSetBuffer("matrix", buffer, 16, true);
    mesh.thinInstanceRefreshBoundingInfo();
  }

  private registerPropListColliders(
    colliders: StaticColliderFactory,
    prefix: string,
    list: readonly LocalPropPlacement[],
    originX: number,
    originZ: number,
    sx: number,
    sy: number,
    sz: number,
    offsetY: number
  ): void {
    for (let i = 0; i < list.length; i++) {
      const inst = list[i]!;
      this._tmpPos.set(originX + inst.localX, inst.localY + offsetY * inst.scale, originZ + inst.localZ);
      this._tmpSize.set(sx * inst.scale, sy * inst.scale, sz * inst.scale);
      colliders.registerBox(`${prefix}_${i}_col`, this._tmpPos, this._tmpSize, inst.rotationY);
    }
  }
}

export type { PropInstance };
