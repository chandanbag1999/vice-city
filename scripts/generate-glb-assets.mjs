import fs from "node:fs";
import path from "node:path";

/**
 * Generates an original binary glTF 2.0 (.glb) architectural asset:
 * `public/assets/props/coastal_kiosk.glb`
 * - Metric +Y up, base centered at (0, 0, 0)
 * - Spec-compliant GLB v2 (12-byte header, 4-byte padded JSON + BIN chunks)
 * - Three PBR primitives: base masonry counter, support pillars, coastal teal canopy roof
 */

function pushBox(outPos, outNorm, outIdx, cx, cy, cz, w, h, d) {
  const hx = w / 2;
  const hy = h / 2;
  const hz = d / 2;

  const faces = [
    // +Z front
    { n: [0, 0, 1], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
    // -Z back
    { n: [0, 0, -1], v: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
    // +X right
    { n: [1, 0, 0], v: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]] },
    // -X left
    { n: [-1, 0, 0], v: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
    // +Y top
    { n: [0, 1, 0], v: [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]] },
    // -Y bottom
    { n: [0, -1, 0], v: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] },
  ];

  for (const f of faces) {
    const baseVertex = outPos.length / 3;
    for (const corner of f.v) {
      outPos.push(cx + corner[0], cy + corner[1], cz + corner[2]);
      outNorm.push(f.n[0], f.n[1], f.n[2]);
    }
    outIdx.push(baseVertex, baseVertex + 1, baseVertex + 2, baseVertex, baseVertex + 2, baseVertex + 3);
  }
}

function buildPartGeometry(boxes) {
  const positions = [];
  const normals = [];
  const indices = [];
  for (const [cx, cy, cz, w, h, d] of boxes) {
    pushBox(positions, normals, indices, cx, cy, cz, w, h, d);
  }
  const posArr = new Float32Array(positions);
  const normArr = new Float32Array(normals);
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
  return { posArr, normArr, idxArr, min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

function padBuffer4(buf, padByte) {
  const rem = buf.length % 4;
  if (rem === 0) return buf;
  const pad = Buffer.alloc(4 - rem, padByte);
  return Buffer.concat([buf, pad]);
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
      componentType: 5126, // FLOAT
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
      componentType: 5123, // UNSIGNED_SHORT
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

  const jsonBuf = padBuffer4(Buffer.from(JSON.stringify(gltfJson), "utf8"), 0x20);
  const binBuf = padBuffer4(Buffer.concat(binChunks), 0x00);
  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;

  const out = Buffer.alloc(totalLen);
  let offset = 0;
  // GLB Header
  out.writeUInt32LE(0x46546c67, offset); offset += 4; // 'glTF'
  out.writeUInt32LE(2, offset); offset += 4;          // version 2
  out.writeUInt32LE(totalLen, offset); offset += 4;   // total bytes
  // JSON Chunk
  out.writeUInt32LE(jsonBuf.length, offset); offset += 4;
  out.writeUInt32LE(0x4e4f534a, offset); offset += 4; // 'JSON'
  jsonBuf.copy(out, offset); offset += jsonBuf.length;
  // BIN Chunk
  out.writeUInt32LE(binBuf.length, offset); offset += 4;
  out.writeUInt32LE(0x004e4942, offset); offset += 4; // 'BIN\0'
  binBuf.copy(out, offset);

  return out;
}

const outDir = path.join(process.cwd(), "public", "assets", "props");
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, "coastal_kiosk.glb");
const glb = buildCoastalKioskGlb();
fs.writeFileSync(outFile, glb);
console.log(`Generated ${outFile} (${glb.byteLength} bytes)`);
