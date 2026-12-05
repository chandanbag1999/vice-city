import { MeshoptCompression } from "@babylonjs/core/Meshes/Compression/meshoptCompression";
import { KhronosTextureContainer2 } from "@babylonjs/core/Misc/khronosTextureContainer2";
import "@babylonjs/loaders/glTF/2.0/Extensions/EXT_meshopt_compression";
import "@babylonjs/loaders/glTF/2.0/Extensions/KHR_texture_basisu";

export interface CompressedDecoderStatus {
  readonly configured: boolean;
  readonly offlineOnly: boolean;
  readonly ktx2JsUrl: string;
  readonly meshoptUrl: string;
  readonly ktx2Ready: boolean;
  readonly meshoptReady: boolean;
  readonly ktx2DecodedCount: number;
  readonly meshoptDecodedCount: number;
  readonly lastDecoderError: string | null;
}

let configured = false;
let ktx2DecodedCount = 0;
let meshoptDecodedCount = 0;
let lastDecoderError: string | null = null;

function resolveLocalDecoderUrl(filename: string): string {
  const base =
    typeof import.meta !== "undefined" && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  if (typeof window !== "undefined" && window.location?.origin) {
    return new URL(`${normalizedBase}decoders/${filename}`, window.location.origin).toString();
  }
  return `${normalizedBase}decoders/${filename}`;
}

/**
 * Configures Babylon.js glTF Meshopt & KTX2 decoders to resolve strictly from
 * locally bundled assets under `/decoders/` with zero external CDN dependencies.
 */
export function configureCompressedAssetDecoders(overrideBase?: string): void {
  const resolveUrl = (filename: string): string => {
    if (overrideBase) {
      return `${overrideBase.replace(/\/$/, "")}/${filename}`;
    }
    return resolveLocalDecoderUrl(filename);
  };

  MeshoptCompression.Configuration = {
    decoder: {
      url: resolveUrl("meshopt_decoder.js"),
    },
  };

  KhronosTextureContainer2.URLConfig = {
    jsDecoderModule: resolveUrl("babylon.ktx2Decoder.js"),
    wasmUASTCToASTC: resolveUrl("uastc_astc.wasm"),
    wasmUASTCToBC7: resolveUrl("uastc_bc7.wasm"),
    wasmUASTCToRGBA_UNORM: resolveUrl("uastc_rgba8_unorm_v2.wasm"),
    wasmUASTCToRGBA_SRGB: resolveUrl("uastc_rgba8_srgb_v2.wasm"),
    wasmUASTCToR8_UNORM: resolveUrl("uastc_r8_unorm.wasm"),
    wasmUASTCToRG8_UNORM: resolveUrl("uastc_rg8_unorm.wasm"),
    jsMSCTranscoder: resolveUrl("msc_basis_transcoder.js"),
    wasmMSCTranscoder: resolveUrl("msc_basis_transcoder.wasm"),
    wasmZSTDDecoder: resolveUrl("zstddec.wasm"),
  };

  configured = true;
}

export function recordCompressedAssetSuccess(assetId: string): void {
  if (assetId.includes("ktx2")) {
    ktx2DecodedCount++;
  }
  if (assetId.includes("meshopt")) {
    meshoptDecodedCount++;
  }
}

export function recordCompressedAssetFailure(message: string): void {
  lastDecoderError = message;
}

export function clearCompressedDecoderError(): void {
  lastDecoderError = null;
}

/**
 * Returns local decoder readiness & offline-URL verification telemetry.
 */
export function getCompressedDecoderStatus(): CompressedDecoderStatus {
  const ktx2JsUrl = KhronosTextureContainer2.URLConfig.jsDecoderModule;
  const meshoptUrl = MeshoptCompression.Configuration.decoder.url;
  const offlineOnly =
    !ktx2JsUrl.includes("cdn.babylonjs.com") &&
    !ktx2JsUrl.includes("preview.babylonjs.com") &&
    !meshoptUrl.includes("cdn.babylonjs.com") &&
    !meshoptUrl.includes("preview.babylonjs.com");

  return {
    configured,
    offlineOnly,
    ktx2JsUrl,
    meshoptUrl,
    ktx2Ready: configured && ktx2JsUrl.length > 0,
    meshoptReady: configured && meshoptUrl.length > 0,
    ktx2DecodedCount,
    meshoptDecodedCount,
    lastDecoderError,
  };
}
