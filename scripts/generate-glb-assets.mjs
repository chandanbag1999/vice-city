import fs from "node:fs";
import path from "node:path";
import { MeshoptEncoder } from "meshoptimizer";

/**
 * Generates clean-room binary glTF 2.0 (.glb) architectural & compressed assets:
 * 1. `public/assets/props/coastal_kiosk.glb` (baseline uncompressed architectural GLB)
 * 2. `public/assets/props/coastal_planter_meshopt.glb` (EXT_meshopt_compression geometry)
 * 3. `public/assets/props/coastal_signage_ktx2.glb` (KHR_texture_basisu embedded UASTC 4x4 KTX2)
 */

function pushBox(outPos, outNorm, outUv, outIdx, cx, cy, cz, w, h, d) {
  const hx = w / 2;
  const hy = h / 2;
  const hz = d / 2;

  const faces = [
    { n: [0, 0, 1], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
    { n: [0, 0, -1], v: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
    { n: [1, 0, 0], v: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]] },
    { n: [-1, 0, 0], v: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
    { n: [0, 1, 0], v: [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]] },
    { n: [0, -1, 0], v: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] },
  ];
  const quadUv = [[0, 1], [1, 1], [1, 0], [0, 0]];

  for (const f of faces) {
    const baseVertex = outPos.length / 3;
    for (let i = 0; i < f.v.length; i++) {
      const corner = f.v[i];
      outPos.push(cx + corner[0], cy + corner[1], cz + corner[2]);
      outNorm.push(f.n[0], f.n[1], f.n[2]);
      if (outUv) {
        outUv.push(quadUv[i][0], quadUv[i][1]);
      }
    }
    outIdx.push(baseVertex, baseVertex + 1, baseVertex + 2, baseVertex, baseVertex + 2, baseVertex + 3);
  }
}

function buildPartGeometry(boxes, withUv = false) {
  const positions = [];
  const normals = [];
  const uvs = withUv ? [] : null;
  const indices = [];
  for (const [cx, cy, cz, w, h, d] of boxes) {
    pushBox(positions, normals, uvs, indices, cx, cy, cz, w, h, d);
  }
  const posArr = new Float32Array(positions);
  const normArr = new Float32Array(normals);
  const uvArr = uvs ? new Float32Array(uvs) : null;
  const idxArr = new Uint16Array(indices);

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < posArr.length; i += 3) {
    const x = posArr[i], y = posArr[i + 1], z = posArr[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return { posArr, normArr, uvArr, idxArr, min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

function padBuffer4(buf, padByte) {
  const rem = buf.length % 4;
  if (rem === 0) return buf;
  const pad = Buffer.alloc(4 - rem, padByte);
  return Buffer.concat([buf, pad]);
}

function packGlb(gltfJson, binBuffer) {
  const jsonBuf = padBuffer4(Buffer.from(JSON.stringify(gltfJson), "utf8"), 0x20);
  const binBuf = padBuffer4(binBuffer, 0x00);
  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;

  const out = Buffer.alloc(totalLen);
  let offset = 0;
  out.writeUInt32LE(0x46546c67, offset); offset += 4;
  out.writeUInt32LE(2, offset); offset += 4;
  out.writeUInt32LE(totalLen, offset); offset += 4;
  out.writeUInt32LE(jsonBuf.length, offset); offset += 4;
  out.writeUInt32LE(0x4e4f534a, offset); offset += 4;
  jsonBuf.copy(out, offset); offset += jsonBuf.length;
  out.writeUInt32LE(binBuf.length, offset); offset += 4;
  out.writeUInt32LE(0x004e4942, offset); offset += 4;
  binBuf.copy(out, offset);
  return out;
}

function buildCoastalKioskGlb() {
  const counterGeo = buildPartGeometry([
    [0, 0.50, 0, 1.45, 1.0, 1.35],
    [0, 1.04, 0, 1.60, 0.08, 1.50],
  ]);
  const pillarGeo = buildPartGeometry([
    [-0.64, 1.78, -0.58, 0.12, 1.44, 0.12],
    [0.64, 1.78, -0.58, 0.12, 1.44, 0.12],
    [-0.64, 1.78, 0.58, 0.12, 1.44, 0.12],
    [0.64, 1.78, 0.58, 0.12, 1.44, 0.12],
  ]);
  const roofGeo = buildPartGeometry([
    [0, 2.58, 0, 2.15, 0.18, 2.05],
    [0, 2.74, 0, 1.65, 0.14, 1.55],
  ]);

  const parts = [
    { geo: counterGeo, material: 0 },
    { geo: pillarGeo, material: 1 },
    { geo: roofGeo, material: 2 },
  ];

  const binChunks = [];
  const bufferViews = [];
  const accessors = [];
  const primitives = [];
  let byteOffset = 0;

  for (const part of parts) {
    const posBuf = Buffer.from(part.geo.posArr.buffer);
    const normBuf = Buffer.from(part.geo.normArr.buffer);
    const idxBuf = padBuffer4(Buffer.from(part.geo.idxArr.buffer), 0);

    const posViewIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: posBuf.length, target: 34962 });
    binChunks.push(posBuf);
    byteOffset += posBuf.length;

    const normViewIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: normBuf.length, target: 34962 });
    binChunks.push(normBuf);
    byteOffset += normBuf.length;

    const idxViewIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: idxBuf.length, target: 34963 });
    binChunks.push(idxBuf);
    byteOffset += idxBuf.length;

    const posAccIdx = accessors.length;
    accessors.push({
      bufferView: posViewIdx,
      componentType: 5126,
      count: part.geo.posArr.length / 3,
      type: "VEC3",
      min: part.geo.min,
      max: part.geo.max,
    });
    const normAccIdx = accessors.length;
    accessors.push({
      bufferView: normViewIdx,
      componentType: 5126,
      count: part.geo.normArr.length / 3,
      type: "VEC3",
    });
    const idxAccIdx = accessors.length;
    accessors.push({
      bufferView: idxViewIdx,
      componentType: 5123,
      count: part.geo.idxArr.length,
      type: "SCALAR",
    });

    primitives.push({
      attributes: { POSITION: posAccIdx, NORMAL: normAccIdx },
      indices: idxAccIdx,
      material: part.material,
    });
  }

  const gltfJson = {
    asset: { version: "2.0", generator: "Vice-City Original GLB Builder" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "coastal_kiosk_mesh", mesh: 0 }],
    meshes: [{ name: "coastal_kiosk", primitives }],
    materials: [
      {
        name: "kiosk_sandstone",
        pbrMetallicRoughness: {
          baseColorFactor: [0.85, 0.80, 0.70, 1.0],
          metallicFactor: 0.05,
          roughnessFactor: 0.78,
        },
      },
      {
        name: "kiosk_steel",
        pbrMetallicRoughness: {
          baseColorFactor: [0.16, 0.18, 0.21, 1.0],
          metallicFactor: 0.82,
          roughnessFactor: 0.36,
        },
      },
      {
        name: "kiosk_canopy_teal",
        pbrMetallicRoughness: {
          baseColorFactor: [0.16, 0.62, 0.56, 1.0],
          metallicFactor: 0.08,
          roughnessFactor: 0.62,
        },
      },
    ],
    buffers: [{ byteLength: byteOffset }],
    bufferViews,
    accessors,
  };

  return packGlb(gltfJson, Buffer.concat(binChunks));
}

function buildMeshoptPlanterGlb() {
  const baseGeo = buildPartGeometry([
    [0, 0.10, 0, 1.08, 0.20, 1.08],
    [0, 0.34, 0, 0.92, 0.28, 0.92],
    [0, 0.50, 0, 1.04, 0.08, 1.04],
  ]);
  const foliageGeo = buildPartGeometry([
    [0, 0.66, 0, 0.68, 0.26, 0.68],
    [0, 0.88, 0, 0.44, 0.22, 0.44],
    [0.24, 0.74, 0.20, 0.28, 0.20, 0.28],
    [-0.24, 0.74, -0.20, 0.28, 0.20, 0.28],
  ]);

  const parts = [
    { geo: baseGeo, material: 0 },
    { geo: foliageGeo, material: 1 },
  ];

  const binChunks = [];
  const bufferViews = [];
  const accessors = [];
  const primitives = [];
  let compressedByteOffset = 0;

  for (const part of parts) {
    const posRaw = new Uint8Array(part.geo.posArr.buffer);
    const normRaw = new Uint8Array(part.geo.normArr.buffer);
    const idxRaw = new Uint8Array(part.geo.idxArr.buffer);

    const vertCount = part.geo.posArr.length / 3;
    const idxCount = part.geo.idxArr.length;

    const posEncoded = Buffer.from(MeshoptEncoder.encodeGltfBuffer(posRaw, vertCount, 12, "ATTRIBUTES"));
    const normEncoded = Buffer.from(MeshoptEncoder.encodeGltfBuffer(normRaw, vertCount, 12, "ATTRIBUTES"));
    const idxEncoded = Buffer.from(MeshoptEncoder.encodeGltfBuffer(idxRaw, idxCount, 2, "TRIANGLES"));

    const appendEncoded = (encodedBuf, count, stride, mode, target) => {
      const padded = padBuffer4(encodedBuf, 0);
      const viewIdx = bufferViews.length;
      bufferViews.push({
        buffer: 0,
        byteOffset: 0,
        byteLength: count * stride,
        byteStride: mode === "ATTRIBUTES" ? stride : undefined,
        target,
        extensions: {
          EXT_meshopt_compression: {
            buffer: 0,
            byteOffset: compressedByteOffset,
            byteLength: encodedBuf.length,
            byteStride: stride,
            count,
            mode,
          },
        },
      });
      binChunks.push(padded);
      compressedByteOffset += padded.length;
      return viewIdx;
    };

    const posViewIdx = appendEncoded(posEncoded, vertCount, 12, "ATTRIBUTES", 34962);
    const normViewIdx = appendEncoded(normEncoded, vertCount, 12, "ATTRIBUTES", 34962);
    const idxViewIdx = appendEncoded(idxEncoded, idxCount, 2, "TRIANGLES", 34963);

    const posAccIdx = accessors.length;
    accessors.push({
      bufferView: posViewIdx,
      componentType: 5126,
      count: vertCount,
      type: "VEC3",
      min: part.geo.min,
      max: part.geo.max,
    });
    const normAccIdx = accessors.length;
    accessors.push({
      bufferView: normViewIdx,
      componentType: 5126,
      count: vertCount,
      type: "VEC3",
    });
    const idxAccIdx = accessors.length;
    accessors.push({
      bufferView: idxViewIdx,
      componentType: 5123,
      count: idxCount,
      type: "SCALAR",
    });

    primitives.push({
      attributes: { POSITION: posAccIdx, NORMAL: normAccIdx },
      indices: idxAccIdx,
      material: part.material,
    });
  }

  const gltfJson = {
    asset: { version: "2.0", generator: "Vice-City Meshopt GLB Builder" },
    extensionsUsed: ["EXT_meshopt_compression"],
    extensionsRequired: ["EXT_meshopt_compression"],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "coastal_planter_meshopt_node", mesh: 0 }],
    meshes: [{ name: "coastal_planter_meshopt", primitives }],
    materials: [
      {
        name: "planter_terracotta",
        pbrMetallicRoughness: {
          baseColorFactor: [0.84, 0.58, 0.44, 1.0],
          metallicFactor: 0.04,
          roughnessFactor: 0.72,
        },
      },
      {
        name: "planter_tropical_shrub",
        pbrMetallicRoughness: {
          baseColorFactor: [0.16, 0.56, 0.30, 1.0],
          metallicFactor: 0.02,
          roughnessFactor: 0.80,
        },
      },
    ],
    buffers: [{ byteLength: compressedByteOffset }],
    bufferViews,
    accessors,
  };

  return packGlb(gltfJson, Buffer.concat(binChunks));
}

/**
 * Packs a spec-compliant UASTC 4x4 Mode-8 solid color block (16 bytes).
 * Mode 8 encodes a constant RGB value per 4x4 block with alpha=255.
 */
function createUastcMode8Block(r, g, b) {
  const r5 = BigInt(Math.max(0, Math.min(31, Math.round((r * 31) / 255))));
  const g5 = BigInt(Math.max(0, Math.min(31, Math.round((g * 31) / 255))));
  const b5 = BigInt(Math.max(0, Math.min(31, Math.round((b * 31) / 255))));
  const bits = 9n | (r5 << 19n) | (g5 << 29n) | (b5 << 39n);

  const out = Buffer.alloc(16);
  out.writeBigUInt64LE(bits, 0);
  out.writeBigUInt64LE(0n, 8);
  return out;
}

/**
 * Generates a valid KTX2 v2.0 UASTC 4x4 file (64x64) with coastal mosaic stripes.
 */
function buildCoastalSignageKtx2() {
  const width = 64;
  const height = 64;
  const blocksX = width / 4;
  const blocksY = height / 4;
  const payloadLen = blocksX * blocksY * 16;

  const palette = [
    createUastcMode8Block(32, 212, 206), // Vice Cyan
    createUastcMode8Block(255, 112, 148), // Retro Coral Pink
    createUastcMode8Block(245, 236, 220), // Sunlit Cream
    createUastcMode8Block(28, 38, 60), // Coastal Navy
  ];

  const payload = Buffer.alloc(payloadLen);
  let ptr = 0;
  for (let by = 0; by < blocksY; by++) {
    for (let bx = 0; bx < blocksX; bx++) {
      const border = bx === 0 || by === 0 || bx === blocksX - 1 || by === blocksY - 1;
      const band = border ? palette[3] : palette[(by >> 1) % 3 === 0 ? 0 : (by >> 1) % 3 === 1 ? 1 : 2];
      band.copy(payload, ptr);
      ptr += 16;
    }
  }

  const dfdSize = 44;
  const levelOffset = 160; // Aligned to 16 bytes after 12 + 68 + 24 + 44 = 148
  const totalSize = levelOffset + payloadLen;
  const buf = Buffer.alloc(totalSize);

  // KTX2 Magic
  Buffer.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);

  let o = 12;
  buf.writeUInt32LE(0, o); o += 4; // vkFormat = VK_FORMAT_UNDEFINED
  buf.writeUInt32LE(1, o); o += 4; // typeSize
  buf.writeUInt32LE(width, o); o += 4;
  buf.writeUInt32LE(height, o); o += 4;
  buf.writeUInt32LE(0, o); o += 4; // pixelDepth
  buf.writeUInt32LE(0, o); o += 4; // layerCount
  buf.writeUInt32LE(1, o); o += 4; // faceCount
  buf.writeUInt32LE(1, o); o += 4; // levelCount
  buf.writeUInt32LE(0, o); o += 4; // supercompressionScheme = None
  buf.writeUInt32LE(104, o); o += 4; // dfdByteOffset
  buf.writeUInt32LE(dfdSize, o); o += 4; // dfdByteLength
  buf.writeUInt32LE(0, o); o += 4; // kvdByteOffset
  buf.writeUInt32LE(0, o); o += 4; // kvdByteLength
  buf.writeBigUInt64LE(0n, o); o += 8; // sgdByteOffset
  buf.writeBigUInt64LE(0n, o); o += 8; // sgdByteLength

  // Level 0 Index
  buf.writeBigUInt64LE(BigInt(levelOffset), o); o += 8;
  buf.writeBigUInt64LE(BigInt(payloadLen), o); o += 8;
  buf.writeBigUInt64LE(BigInt(payloadLen), o); o += 8;

  // DFD (offset 104, length 44)
  buf.writeUInt32LE(dfdSize, o); o += 4; // totalSize
  buf.writeUInt16LE(0, o); o += 2; // vendorId
  buf.writeUInt16LE(0, o); o += 2; // descriptorType
  buf.writeUInt16LE(2, o); o += 2; // versionNumber
  buf.writeUInt16LE(40, o); o += 2; // descriptorBlockSize (24 + 16*1)
  buf.writeUInt8(166, o); o += 1; // colorModel = UASTC
  buf.writeUInt8(1, o); o += 1; // colorPrimaries = BT709
  buf.writeUInt8(2, o); o += 1; // transferFunction = sRGB
  buf.writeUInt8(0, o); o += 1; // flags
  buf.writeUInt8(3, o); o += 1; // texelBlockDimension0 = 4 - 1
  buf.writeUInt8(3, o); o += 1; // texelBlockDimension1 = 4 - 1
  buf.writeUInt8(0, o); o += 1; // texelBlockDimension2
  buf.writeUInt8(0, o); o += 1; // texelBlockDimension3
  buf.writeUInt8(16, o); o += 1; // bytesPlane0 = 16
  for (let i = 1; i < 8; i++) {
    buf.writeUInt8(0, o); o += 1;
  }
  // Sample 0 (16 bytes)
  buf.writeUInt16LE(0, o); o += 2; // bitOffset
  buf.writeUInt8(127, o); o += 1; // bitLength = 128 - 1
  buf.writeUInt8(3, o); o += 1; // channelType = RGBA
  buf.writeUInt32LE(0, o); o += 4; // samplePositions
  buf.writeUInt32LE(0, o); o += 4; // sampleLower
  buf.writeUInt32LE(0xffffffff, o); o += 4; // sampleUpper

  payload.copy(buf, levelOffset);
  return buf;
}

function buildKtx2SignageGlb(ktx2Buf) {
  const frameGeo = buildPartGeometry(
    [
      [0, 0.14, 0, 0.90, 0.28, 0.42],
      [0, 1.24, 0, 0.18, 2.00, 0.18],
    ],
    true
  );
  const boardGeo = buildPartGeometry([[0, 1.56, 0, 0.86, 1.12, 0.22]], true);

  const parts = [
    { geo: frameGeo, material: 0 },
    { geo: boardGeo, material: 1 },
  ];

  const binChunks = [];
  const bufferViews = [];
  const accessors = [];
  const primitives = [];
  let byteOffset = 0;

  for (const part of parts) {
    const posBuf = Buffer.from(part.geo.posArr.buffer);
    const normBuf = Buffer.from(part.geo.normArr.buffer);
    const uvBuf = Buffer.from(part.geo.uvArr.buffer);
    const idxBuf = padBuffer4(Buffer.from(part.geo.idxArr.buffer), 0);

    const posViewIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: posBuf.length, target: 34962 });
    binChunks.push(posBuf);
    byteOffset += posBuf.length;

    const normViewIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: normBuf.length, target: 34962 });
    binChunks.push(normBuf);
    byteOffset += normBuf.length;

    const uvViewIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: uvBuf.length, target: 34962 });
    binChunks.push(uvBuf);
    byteOffset += uvBuf.length;

    const idxViewIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: idxBuf.length, target: 34963 });
    binChunks.push(idxBuf);
    byteOffset += idxBuf.length;

    const posAccIdx = accessors.length;
    accessors.push({
      bufferView: posViewIdx,
      componentType: 5126,
      count: part.geo.posArr.length / 3,
      type: "VEC3",
      min: part.geo.min,
      max: part.geo.max,
    });
    const normAccIdx = accessors.length;
    accessors.push({
      bufferView: normViewIdx,
      componentType: 5126,
      count: part.geo.normArr.length / 3,
      type: "VEC3",
    });
    const uvAccIdx = accessors.length;
    accessors.push({
      bufferView: uvViewIdx,
      componentType: 5126,
      count: part.geo.uvArr.length / 2,
      type: "VEC2",
    });
    const idxAccIdx = accessors.length;
    accessors.push({
      bufferView: idxViewIdx,
      componentType: 5123,
      count: part.geo.idxArr.length,
      type: "SCALAR",
    });

    primitives.push({
      attributes: { POSITION: posAccIdx, NORMAL: normAccIdx, TEXCOORD_0: uvAccIdx },
      indices: idxAccIdx,
      material: part.material,
    });
  }

  const ktx2Padded = padBuffer4(ktx2Buf, 0);
  const ktx2ViewIdx = bufferViews.length;
  bufferViews.push({
    buffer: 0,
    byteOffset,
    byteLength: ktx2Buf.length,
  });
  binChunks.push(ktx2Padded);
  byteOffset += ktx2Padded.length;

  const gltfJson = {
    asset: { version: "2.0", generator: "Vice-City KTX2 GLB Builder" },
    extensionsUsed: ["KHR_texture_basisu"],
    extensionsRequired: ["KHR_texture_basisu"],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "coastal_signage_ktx2_node", mesh: 0 }],
    meshes: [{ name: "coastal_signage_ktx2", primitives }],
    samplers: [{ magFilter: 9729, minFilter: 9729, wrapS: 10497, wrapT: 10497 }],
    images: [{ bufferView: ktx2ViewIdx, mimeType: "image/ktx2" }],
    textures: [
      {
        extensions: {
          KHR_texture_basisu: { source: 0 },
        },
      },
    ],
    materials: [
      {
        name: "signage_steel",
        pbrMetallicRoughness: {
          baseColorFactor: [0.16, 0.20, 0.26, 1.0],
          metallicFactor: 0.78,
          roughnessFactor: 0.34,
        },
      },
      {
        name: "signage_board_ktx2",
        pbrMetallicRoughness: {
          baseColorTexture: { index: 0 },
          metallicFactor: 0.05,
          roughnessFactor: 0.45,
        },
      },
    ],
    buffers: [{ byteLength: byteOffset }],
    bufferViews,
    accessors,
  };

  return packGlb(gltfJson, Buffer.concat(binChunks));
}

async function main() {
  await MeshoptEncoder.ready;

  const outPropsDir = path.join(process.cwd(), "public", "assets", "props");
  const outTexDir = path.join(process.cwd(), "public", "assets", "textures");
  fs.mkdirSync(outPropsDir, { recursive: true });
  fs.mkdirSync(outTexDir, { recursive: true });

  const kioskFile = path.join(outPropsDir, "coastal_kiosk.glb");
  const kioskGlb = buildCoastalKioskGlb();
  fs.writeFileSync(kioskFile, kioskGlb);

  const planterFile = path.join(outPropsDir, "coastal_planter_meshopt.glb");
  const planterGlb = buildMeshoptPlanterGlb();
  fs.writeFileSync(planterFile, planterGlb);

  const ktx2Buf = buildCoastalSignageKtx2();
  const ktx2File = path.join(outTexDir, "coastal_signage.ktx2");
  fs.writeFileSync(ktx2File, ktx2Buf);

  const signageFile = path.join(outPropsDir, "coastal_signage_ktx2.glb");
  const signageGlb = buildKtx2SignageGlb(ktx2Buf);
  fs.writeFileSync(signageFile, signageGlb);

  console.log(`Generated ${kioskFile} (${kioskGlb.byteLength} bytes)`);
  console.log(`Generated ${planterFile} (${planterGlb.byteLength} bytes)`);
  console.log(`Generated ${ktx2File} (${ktx2Buf.byteLength} bytes)`);
  console.log(`Generated ${signageFile} (${signageGlb.byteLength} bytes)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
