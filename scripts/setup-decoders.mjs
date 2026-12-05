import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const viteRequire = createRequire(require.resolve("vite"));
const { rolldown } = viteRequire("rolldown");

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "public", "decoders");

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1. Copy local Meshoptimizer JS+WASM UMD decoder
  const meshoptSrc = path.join(ROOT, "node_modules", "meshoptimizer", "meshopt_decoder.cjs");
  const meshoptDst = path.join(OUT_DIR, "meshopt_decoder.js");
  fs.copyFileSync(meshoptSrc, meshoptDst);

  // 2. Copy all KTX2 transcoder WASMs + MSC transcoder JS from @babylonjs/ktx2decoder
  const ktx2WasmDir = path.join(ROOT, "node_modules", "@babylonjs", "ktx2decoder", "wasm");
  for (const file of fs.readdirSync(ktx2WasmDir)) {
    if (file.endsWith(".wasm") || file.endsWith(".js")) {
      fs.copyFileSync(path.join(ktx2WasmDir, file), path.join(OUT_DIR, file));
    }
  }

  // 3. Bundle self-contained offline KTX2DECODER IIFE module for both main thread & Blob Workers
  const ktx2Entry = path.join(ROOT, "node_modules", "@babylonjs", "ktx2decoder", "legacy", "legacy.js");
  const ktx2BundleDst = path.join(OUT_DIR, "babylon.ktx2Decoder.js");
  const bundle = await rolldown({
    input: ktx2Entry,
    platform: "browser",
  });
  try {
    await bundle.write({
      file: ktx2BundleDst,
      format: "iife",
      name: "KTX2DECODER",
      minify: true,
    });
  } finally {
    await bundle.close();
  }

  const files = fs.readdirSync(OUT_DIR).sort();
  let totalBytes = 0;
  for (const f of files) {
    const size = fs.statSync(path.join(OUT_DIR, f)).size;
    totalBytes += size;
    console.log(`  [decoders] ${f}: ${(size / 1024).toFixed(1)} KB`);
  }
  console.log(`Total decoder payload in public/decoders/: ${(totalBytes / 1024).toFixed(1)} KB`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
