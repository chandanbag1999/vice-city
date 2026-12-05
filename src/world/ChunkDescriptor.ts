import { createSeededRng } from "../navigation/NavigationTypes";
import { BuildingStyle } from "../environment/types";
import { DEFAULT_WORLD_CONFIG, WorldConfig } from "./WorldConfig";
import { chunkIdFromCoord, getChunkBounds, hashChunkSeed, isChunkInWorldGrid } from "./ChunkCoordinates";
import { computeRoadArms, getDistrictTheme } from "./WorldLayout";
import {
  ChunkBuildingPlacement,
  ChunkDescriptor,
  ChunkGlbPlacement,
  ChunkPropsPlacement,
  LocalPropPlacement,
} from "./WorldTypes";

const SIDEWALK_Y = DEFAULT_WORLD_CONFIG.sidewalkElevation;

const ROOFTOP_STYLES: readonly ChunkBuildingPlacement["rooftopStyle"][] = [
  "hvac-cluster",
  "penthouse-hvac",
  "water-tower",
  "parapet-only",
];

const BUILDING_STYLES: readonly BuildingStyle[] = [
  "commercial",
  "residential",
  "office",
  "mixed",
];

/**
 * Deterministically builds a pure logical ChunkDescriptor from world seed + chunk coordinate.
 * Zero Babylon meshes or Havok physics bodies are instantiated here.
 */
export function buildChunkDescriptor(
  cx: number,
  cz: number,
  config: WorldConfig = DEFAULT_WORLD_CONFIG
): ChunkDescriptor {
  if (!isChunkInWorldGrid(cx, cz, config)) {
    throw new Error(`Chunk (${cx}, ${cz}) is outside configured finite city grid`);
  }

  const id = chunkIdFromCoord(cx, cz);
  const seed = hashChunkSeed(config.seed, cx, cz);
  const rng = createSeededRng(seed);
  const bounds = getChunkBounds(cx, cz, config.chunkSize);
  const roadArms = computeRoadArms(cx, cz, config);
  const districtMeta = getDistrictTheme(cx, cz);

  // Corner plots: center (+/-20, +/-20) inside |x|,|z| in [9.5..30.5], leaving plenty of margin
  // away from 8.0m sidewalks and +-32m chunk seams.
  const corners: readonly {
    tag: string;
    cx: number;
    cz: number;
    rotY: number;
    hasGlbKiosk: boolean;
  }[] = [
    {
      tag: "sw",
      cx: -20.0,
      cz: -20.0,
      rotY: -Math.PI / 2, // faces East street (+X)
      hasGlbKiosk: (Math.abs(cx + cz) % 2 === 0),
    },
    {
      tag: "se",
      cx: 20.0,
      cz: -20.0,
      rotY: Math.PI / 2, // faces West street (-X)
      hasGlbKiosk: false,
    },
    {
      tag: "nw",
      cx: -20.0,
      cz: 20.0,
      rotY: -Math.PI / 2,
      hasGlbKiosk: false,
    },
    {
      tag: "ne",
      cx: 20.0,
      cz: 20.0,
      rotY: Math.PI / 2,
      hasGlbKiosk: false,
    },
  ];

  const buildings: ChunkBuildingPlacement[] = [];
  const glbAssets: ChunkGlbPlacement[] = [];

  for (let i = 0; i < corners.length; i++) {
    const corner = corners[i]!;
    const width = 12.0 + Math.floor(rng() * 3) * 1.5; // 12, 13.5, 15m (along Z after +-PI/2 rot)
    const depth = 11.0 + Math.floor(rng() * 2) * 1.5; // 11, 12.5m (along X)
    const spanStories = districtMeta.storiesMax - districtMeta.storiesMin + 1;
    const stories = districtMeta.storiesMin + Math.floor(rng() * spanStories);
    const floorHeight = 3.5 + Math.floor(rng() * 2) * 0.25;
    const facadeKey = districtMeta.facadeKeys[Math.floor(rng() * districtMeta.facadeKeys.length)]!;
    const trimKey = districtMeta.trimKeys[Math.floor(rng() * districtMeta.trimKeys.length)]!;
    const style = BUILDING_STYLES[(Math.abs(cx * 3 + cz * 5 + i)) % BUILDING_STYLES.length]!;
    const rooftopStyle = ROOFTOP_STYLES[(Math.abs(cx * 7 + cz * 11 + i)) % ROOFTOP_STYLES.length]!;

    // Reserve front-corner plaza spot inside SW corner if placing a GLB kiosk
    const offsetX = corner.hasGlbKiosk ? -2.0 : 0;
    const offsetZ = corner.hasGlbKiosk ? -2.0 : 0;

    buildings.push({
      id: `${id}_bld_${corner.tag}`,
      name: `${districtMeta.label} ${corner.tag.toUpperCase()}`,
      style,
      localX: corner.cx + offsetX,
      localZ: corner.cz + offsetZ,
      rotationY: corner.rotY,
      width,
      depth,
      stories,
      floorHeight,
      facadeMaterialKey: facadeKey,
      trimMaterialKey: trimKey,
      hasShopfront: true,
      hasAwning: style === "commercial" || rng() > 0.65,
      hasBalconies: style === "residential" && stories >= 3,
      rooftopStyle,
    });

    if (corner.hasGlbKiosk) {
      glbAssets.push(
        {
          assetId: "coastal_kiosk",
          localX: -10.5,
          localY: SIDEWALK_Y,
          localZ: -10.5,
          rotationY: Math.PI / 4,
          scale: 1.0,
          colliderSizeX: 1.6,
          colliderSizeY: 2.6,
          colliderSizeZ: 1.6,
        },
        {
          assetId: "coastal_planter_meshopt",
          localX: -8.3,
          localY: SIDEWALK_Y,
          localZ: -10.5,
          rotationY: 0,
          scale: 1.0,
          colliderSizeX: 0.9,
          colliderSizeY: 0.75,
          colliderSizeZ: 0.9,
        },
        {
          assetId: "coastal_signage_ktx2",
          localX: -10.5,
          localY: SIDEWALK_Y,
          localZ: -8.3,
          rotationY: Math.PI / 4,
          scale: 1.0,
          colliderSizeX: 0.75,
          colliderSizeY: 2.4,
          colliderSizeZ: 0.35,
        }
      );
    }
  }

  const lamps: LocalPropPlacement[] = [];
  const trees: LocalPropPlacement[] = [];
  const benches: LocalPropPlacement[] = [];
  const bins: LocalPropPlacement[] = [];
  const signs: LocalPropPlacement[] = [];
  const planters: LocalPropPlacement[] = [];

  // Place streetlamps along active N-S and E-W road corridors strictly clear of crosswalks & chunk seams
  const nsPositions = [-25.0, -13.0, 13.0, 25.0];
  for (const lz of nsPositions) {
    if (lz < 0 && !roadArms.south) continue;
    if (lz > 0 && !roadArms.north) continue;
    lamps.push({ localX: -4.9, localY: SIDEWALK_Y, localZ: lz, rotationY: -Math.PI / 2, scale: 1 });
    lamps.push({ localX: 4.9, localY: SIDEWALK_Y, localZ: lz, rotationY: Math.PI / 2, scale: 1 });
  }
  const ewPositions = [-24.0, 24.0];
  for (const lx of ewPositions) {
    if (lx < 0 && !roadArms.west) continue;
    if (lx > 0 && !roadArms.east) continue;
    lamps.push({ localX: lx, localY: SIDEWALK_Y, localZ: -4.9, rotationY: 0, scale: 1 });
    lamps.push({ localX: lx, localY: SIDEWALK_Y, localZ: 4.9, rotationY: Math.PI, scale: 1 });
  }

  // Trees along outer sidewalk bands (X/Z ~ +-6.8, +-18..20m)
  const treeOffsets: readonly [number, number][] = [
    [-6.8, -19.5],
    [6.8, -19.5],
    [-6.8, 19.5],
    [6.8, 19.5],
    [-19.5, -6.8],
    [19.5, 6.8],
  ];
  for (let t = 0; t < treeOffsets.length; t++) {
    const [tx, tz] = treeOffsets[t]!;
    if (tz < -8 && !roadArms.south) continue;
    if (tz > 8 && !roadArms.north) continue;
    if (tx < -8 && !roadArms.west) continue;
    if (tx > 8 && !roadArms.east) continue;
    trees.push({
      localX: tx,
      localY: SIDEWALK_Y,
      localZ: tz,
      rotationY: rng() * Math.PI * 2,
      scale: 0.92 + rng() * 0.16,
    });
  }

  // Benches, waste bins, planters, stop signs (strictly non-overlapping lamps/trees/crosswalks)
  if (roadArms.south) {
    benches.push({ localX: -7.1, localY: SIDEWALK_Y, localZ: -15.5, rotationY: Math.PI / 2, scale: 1 });
    bins.push({ localX: 5.2, localY: SIDEWALK_Y, localZ: -15.5, rotationY: 0, scale: 1 });
    planters.push({ localX: -7.4, localY: SIDEWALK_Y, localZ: -27.5, rotationY: 0, scale: 1 });
    signs.push({ localX: 4.8, localY: SIDEWALK_Y, localZ: -7.9, rotationY: Math.PI, scale: 1 });
  }
  if (roadArms.north) {
    benches.push({ localX: 7.1, localY: SIDEWALK_Y, localZ: 15.5, rotationY: -Math.PI / 2, scale: 1 });
    bins.push({ localX: -5.2, localY: SIDEWALK_Y, localZ: 15.5, rotationY: 0, scale: 1 });
    planters.push({ localX: 7.4, localY: SIDEWALK_Y, localZ: 27.5, rotationY: 0, scale: 1 });
    signs.push({ localX: -4.8, localY: SIDEWALK_Y, localZ: 7.9, rotationY: 0, scale: 1 });
  }
  if (roadArms.east) {
    signs.push({ localX: 7.9, localY: SIDEWALK_Y, localZ: 4.8, rotationY: -Math.PI / 2, scale: 1 });
  }
  if (roadArms.west) {
    signs.push({ localX: -7.9, localY: SIDEWALK_Y, localZ: -4.8, rotationY: Math.PI / 2, scale: 1 });
  }

  const props: ChunkPropsPlacement = {
    lamps,
    trees,
    benches,
    bins,
    signs,
    planters,
  };

  return {
    id,
    coord: { x: cx, z: cz },
    seed,
    district: districtMeta.theme,
    districtLabel: districtMeta.label,
    bounds,
    roadArms,
    hasNorthSouthRoad: roadArms.north || roadArms.south,
    hasEastWestRoad: roadArms.east || roadArms.west,
    buildings,
    props,
    glbAssets,
  };
}
