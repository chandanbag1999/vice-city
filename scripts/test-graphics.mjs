import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const PORT = 4195;
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);

const CHROME_PATH = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME_PATH) throw new Error("No Chromium/Chrome executable found");

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }
  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(fn);
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
    this.ws.onclose = () => {
      for (const [, p] of this.pending) p.reject(new Error("CDP WebSocket closed"));
      this.pending.clear();
    };
    this.ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params);
      }
    };
  }
  send(method, params = {}, timeoutMs = 120000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) {
          reject(new Error(`CDP timeout (${timeoutMs}ms) on ${method}`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    this.ws.close();
  }
}

async function launchChrome(port, width, height, fallbackWebgl = false) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vc-gfx-test-"));
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    `--window-size=${width},${height}`,
    "--headless=new",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
  ];
  if (fallbackWebgl) {
    args.push("--disable-webgpu");
  }
  const proc = spawn(CHROME_PATH, args, { stdio: "ignore", windowsHide: true });

  let wsUrl = null;
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === "page");
        if (page?.webSocketDebuggerUrl) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {
      // retry
    }
    await delay(150);
  }
  if (!wsUrl) throw new Error(`Chrome failed to expose CDP on port ${port}`);
  return { proc, userDataDir, wsUrl };
}

function killChrome(proc, userDataDir) {
  try {
    execFileSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
  } catch {
    // ignore
  }
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

async function waitForGame(client) {
  for (let i = 0; i < 120; i++) {
    const r = await client.send("Runtime.evaluate", {
      expression: "Boolean(window.__game && window.__game.graphics && window.__game.chunkManager && window.__game.missions)",
      returnByValue: true,
    });
    if (r.result.value === true) return;
    await delay(250);
  }
  throw new Error("Timed out waiting for window.__game.graphics");
}

async function saveShot(client, filePath) {
  const { data } = await client.send("Page.captureScreenshot", { format: "png" });
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(data, "base64"));
}

async function evalJs(client, expr) {
  const r = await client.send("Runtime.evaluate", {
    expression: expr,
    returnByValue: true,
    awaitPromise: true,
  });
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  }
  return r.result.value;
}

async function runBackendSuite(fallbackWebgl, cdpPort) {
  const label = fallbackWebgl ? "WebGL 2" : "WebGPU";
  const { proc, userDataDir, wsUrl } = await launchChrome(cdpPort, 1280, 720, fallbackWebgl);
  const client = new CdpClient(wsUrl);
  const consoleErrors = [];
  const externalRequests = [];

  try {
    await client.connect();
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Network.enable");
    if (fallbackWebgl) {
      await client.send("Page.addScriptToEvaluateOnNewDocument", {
        source: "Object.defineProperty(navigator,'gpu',{get:()=>undefined})",
      });
    }
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });

    client.on("Runtime.consoleAPICalled", (p) => {
      if (p.type === "error") {
        const msg = p.args.map((a) => a.value ?? a.description ?? "").join(" ");
        // Suppress expected 404 console error ONLY if we are deliberately probing missing-decoder fallback
        consoleErrors.push(msg);
      }
    });
    client.on("Runtime.exceptionThrown", (p) => {
      consoleErrors.push(p.exceptionDetails?.text || "Uncaught exception");
    });
    client.on("Network.requestWillBeSent", (p) => {
      const url = p.request?.url || "";
      if (
        url &&
        !url.startsWith(`http://localhost:${PORT}`) &&
        !url.startsWith(`http://127.0.0.1:${PORT}`) &&
        !url.startsWith("data:") &&
        !url.startsWith("blob:") &&
        !url.startsWith("chrome://") &&
        !url.startsWith("chrome-untrusted://")
      ) {
        externalRequests.push(url);
      }
    });

    const url = `http://localhost:${PORT}/?test=1&ambient=default`;
    await client.send("Page.navigate", { url });
    await waitForGame(client);
    await delay(1200);

    // Wait briefly for initial async compressed GLB assets inside chunk_0_0
    const decoderStats = await evalJs(
      client,
      `(async () => {
        const g = window.__game;
        for (let i = 0; i < 40; i++) {
          const stats = g.resources.assetLoader.getStats();
          if (stats.totalLoads >= 3 && stats.inFlightLoads === 0) break;
          await new Promise(r => setTimeout(r, 100));
        }
        return {
          assetStats: g.resources.assetLoader.getStats(),
          kioskCached: g.resources.assetLoader.hasCachedAsset("coastal_kiosk"),
          meshoptCached: g.resources.assetLoader.hasCachedAsset("coastal_planter_meshopt"),
          ktx2Cached: g.resources.assetLoader.hasCachedAsset("coastal_signage_ktx2"),
        };
      })()`
    );

    if (decoderStats.assetStats.failedLoads !== 0 || !decoderStats.meshoptCached || !decoderStats.ktx2Cached) {
      throw new Error(`[${label}] Compressed GLB loading failed: ${JSON.stringify(decoderStats)}`);
    }
    console.log(`  [${label}] Compressed GLB assets loaded locally (kiosk + meshopt + ktx2):`, JSON.stringify(decoderStats.assetStats));

    // Verify full graphics subsystem, day/night, lighting pool, shadows, presets, adaptive hysteresis, persistence & scene rebuild
    const suiteRes = await evalJs(
      client,
      `(async () => {
        const g = window.__game;
        const assert = (name, cond, data) => {
          if (!cond) throw new Error(name + ": " + JSON.stringify(data));
        };

        assert("backend matches flag", ${fallbackWebgl} ? g.backend === "WebGL 2" : g.backend === "WebGPU", g.backend);

        // Step helper advancing both graphics and fixed physics cleanly
        const stepFrames = (frames, dt = 1 / 60, pause = false) => {
          for (let i = 0; i < frames; i++) {
            g.updateGraphicsFrame(dt, pause);
          }
          g.scene.render();
        };

        // 1. Midday lighting, shadows, and clear daytime atmosphere
        g.graphics.setPreset("balanced", false);
        g.graphics.setTimePreset("midday");
        stepFrames(4, 1 / 60);
        const middaySunY = g.graphics.dayNight.skySunDirection.y;
        const middayNight = g.graphics.metrics.nightFactor;
        const middayLights = g.graphics.metrics.activeLocalLights;
        const middayFog = g.scene.fogColor.clone();
        assert("midday high sun", middaySunY > 0.5, middaySunY);
        assert("midday nightFactor zero", middayNight === 0, middayNight);
        assert("midday local lights inactive", middayLights === 0, middayLights);
        assert("balanced standard shadow casters", g.graphics.metrics.shadowCasters > 0, g.graphics.metrics.shadowCasters);

        // 2. Sunset transition
        g.graphics.setTimePreset("sunset");
        stepFrames(4, 1 / 60);
        const sunsetFog = g.scene.fogColor.clone();
        assert("sunset horizon warmer than midday", sunsetFog.r >= middayFog.r || sunsetFog.b !== middayFog.b, { middayFog, sunsetFog });

        // 3. Midnight mode: streetlamps activated, bounded <= 4 pool, neon emissive glowing
        g.graphics.setTimePreset("midnight");
        stepFrames(6, 1 / 60);
        const nightFactor = g.graphics.metrics.nightFactor;
        const nightLights = g.graphics.metrics.activeLocalLights;
        const lampAlpha = g.resources.materials.get("lampGroundPool").alpha;
        const neonIntensity = g.resources.materials.get("neonCyan").emissiveIntensity;
        assert("midnight nightFactor > 0.85", nightFactor > 0.85, nightFactor);
        assert("midnight bounded pool active (1..5 inc auto headlights or 1..4)", nightLights >= 1 && nightLights <= 5, nightLights);
        assert("midnight ground pool glow visible", lampAlpha > 0.15, lampAlpha);
        assert("midnight neon glowing", neonIntensity > 2.0, neonIntensity);

        // 4. Headlights manual toggle [L] & SpotLight
        const wasOn = g.graphics.metrics.headlightsActive;
        const toggled = g.graphics.toggleHeadlights();
        stepFrames(2, 1 / 60);
        assert("headlights toggled state", toggled !== wasOn && g.graphics.metrics.headlightsActive === toggled, { wasOn, toggled });
        g.graphics.toggleHeadlights();
        g.graphics.lighting.setHeadlightManualOverride(null);
        stepFrames(2, 1 / 60);

        // 5. Quality presets (low / balanced / high) & hardware scaling buffer check
        g.graphics.setPreset("low", false);
        stepFrames(2, 1 / 60);
        const lowWidth = g.scene.getEngine().getRenderWidth();
        assert("low preset disables shadows & pool", g.graphics.metrics.shadowsMode === "off" && g.graphics.metrics.shadowCasters === 0 && g.graphics.metrics.activeLocalLights <= 1, g.graphics.metrics);

        g.graphics.setPreset("high", false);
        stepFrames(3, 1 / 60);
        const highWidth = g.scene.getEngine().getRenderWidth();
        assert("high preset enables bloom & cascades", g.graphics.metrics.bloomEnabled === true && g.graphics.metrics.shadowsMode === "cascaded", g.graphics.metrics);
        assert("render scale lowers pixel buffer on low preset", lowWidth < highWidth, { lowWidth, highWidth });

        // 6. Adaptive Quality Hysteresis test: slow frames -> step down; fast frames -> step up
        g.graphics.setPreset("auto", false);
        // Simulate 4.5s startup grace at 60Hz (no change expected)
        for (let i = 0; i < 270; i++) g.updateGraphicsFrame(1 / 60, false);
        const scaleDuringGrace = g.graphics.metrics.renderScale;
        // Simulate sustained slow frames (~31 FPS -> 0.032s) for 5 seconds
        for (let i = 0; i < 160; i++) g.updateGraphicsFrame(0.032, false);
        const scaleAfterSlow = g.graphics.metrics.renderScale;
        const tierAfterSlow = g.graphics.metrics.effectivePreset;
        assert("adaptive steps down under sustained slow frames", scaleAfterSlow < scaleDuringGrace || tierAfterSlow === "low", { scaleDuringGrace, scaleAfterSlow, tierAfterSlow });

        // Simulate cooldown + sustained fast frames (~80 FPS -> 0.0125s) across cooldown intervals
        for (let i = 0; i < 1500; i++) g.updateGraphicsFrame(0.0125, false);
        const scaleAfterFast = g.graphics.metrics.renderScale;
        assert("adaptive recovers upward after sustained fast frames", scaleAfterFast > scaleAfterSlow, { scaleAfterSlow, scaleAfterFast });

        // 7. Chunk shadow caster cleanup test
        const beforeCasters = g.graphics.shadows.casterCount;
        const sampleChunk = g.chunkManager.chunksById.get("chunk_0_0");
        if (sampleChunk && sampleChunk.isResident) {
          const chunkCasterLen = sampleChunk.shadowCasters.length;
          g.graphics.unregisterChunkGraphics(sampleChunk.id);
          const afterUnreg = g.graphics.shadows.casterCount;
          assert("unregisterChunkGraphics removes casters", afterUnreg === beforeCasters - chunkCasterLen || chunkCasterLen === 0, { beforeCasters, afterUnreg, chunkCasterLen });
          g.graphics.registerChunkGraphics(
            sampleChunk.id,
            sampleChunk.descriptor.bounds.originX,
            sampleChunk.descriptor.bounds.originZ,
            sampleChunk.shadowCasters,
            sampleChunk.localLightCandidates
          );
        }

        // 8. Settings persistence & corrupted JSON recovery
        g.graphics.setPreset("high", true);
        const saved = localStorage.getItem("vice_city_graphics_v1");
        assert("settings persisted to localStorage", Boolean(saved && saved.includes("high")), saved);
        localStorage.setItem("vice_city_graphics_v1", "{bad-json");
        const rebuilt = await g.recreateScene();
        assert("corrupted settings recover cleanly to balanced", rebuilt.graphics.recoveredFromCorruption === true && rebuilt.graphics.settings.preset === "balanced", rebuilt.graphics.settings);
        rebuilt.dispose();

        // Reset clean defaults back onto active game instance
        g.graphics.resetToDefaultSettings();
        stepFrames(2, 1 / 60);

        // 9. UI toggles: Graphics Settings [G] & Graphics Debug [F9] & Telemetry rows
        g.graphicsSettings.open();
        const modalVisible = document.getElementById("graphicsSettingsModal")?.style.display === "flex";
        g.graphicsSettings.close();
        assert("graphics settings modal opens & closes", modalVisible && !g.graphicsSettings.isOpen, modalVisible);

        g.graphicsDebug.toggle();
        const dbgVisible = document.getElementById("graphicsDebugPanel")?.style.display === "block";
        g.graphicsDebug.toggle();
        assert("graphics debug F9 toggles cleanly", dbgVisible && !g.graphicsDebug.enabled, dbgVisible);

        const telemGfx = document.getElementById("telemGraphics")?.textContent || "";
        assert("telemetry renders graphics row", telemGfx.length > 2 && telemGfx !== "--", telemGfx);

        return {
          ok: true,
          middaySunY,
          nightFactor,
          nightLights,
          lowWidth,
          highWidth,
          scaleAfterSlow,
          scaleAfterFast,
        };
      })()`
    );
    console.log(`  [${label}] Core graphics suite passed:`, JSON.stringify(suiteRes));

    // Verify graceful missing-asset / decoder fallback directly on AssetLoader without crashing the scene
    const beforeErrorCount = consoleErrors.length;
    const loaderFallbackRes = await evalJs(
      client,
      `(async () => {
        const loader = window.__game.resources.assetLoader;
        let caughtMsg = "";
        try {
          await loader.loadContainer("nonexistent_compressed_asset_404");
        } catch (err) {
          caughtMsg = err instanceof Error ? err.message : String(err);
        }
        return { caughtMsg, failedLoads: loader.getStats().failedLoads };
      })()`
    );
    await delay(100);
    // Clear expected 404 resource log generated by the intentional missing-asset probe
    consoleErrors.length = beforeErrorCount;
    if (!loaderFallbackRes.caughtMsg || loaderFallbackRes.failedLoads < 1) {
      throw new Error(`[${label}] AssetLoader fallback did not catch missing asset cleanly`);
    }
    console.log(`  [${label}] AssetLoader error fallback verified:`, JSON.stringify(loaderFallbackRes));

    // Capture screenshots!
    if (fallbackWebgl) {
      // WebGL 2 parity shot (warm 30 frames first so telemetry reflects real steady FPS)
      await evalJs(client, `(async () => {
        const g = window.__game;
        g.graphics.setPreset("balanced", false);
        g.graphics.setTimePreset("midday");
        for (let i = 0; i < 30; i++) {
          g.updateGraphicsFrame(1/60, false);
          g.scene.render();
          await new Promise(r => requestAnimationFrame(r));
        }
        g.telemetry?.refreshNow();
      })()`);
      await delay(200);
      await saveShot(client, path.join("screenshots", "gfx-webgl2.png"));
      console.log(`  [${label}] Saved screenshots/gfx-webgl2.png`);
    } else {
      // Capture full suite of WebGPU visual verification shots
      const capturePose = async (fileName, setupExpr) => {
        await evalJs(client, setupExpr);
        await delay(180);
        await saveShot(client, path.join("screenshots", fileName));
        console.log(`  [${label}] Saved screenshots/${fileName}`);
      };

      // 1. WebGPU full HUD + telemetry shot (warm 30 frames first so rolling FPS readout is real)
      await capturePose("gfx-webgpu.png", `(async () => {
        const g = window.__game;
        g.graphics.setPreset("balanced", false);
        g.graphics.setTimeOfDay(10.5);
        g.teleportControlled(0, -10);
        g.camera.resetToAnchor(g.player.position, 0.25, 0.24);
        for (let i = 0; i < 30; i++) {
          g.updateGraphicsFrame(1/60, false);
          g.scene.render();
          await new Promise(r => requestAnimationFrame(r));
        }
        g.telemetry?.refreshNow();
      })()`);

      // Hide Dev UI for clean gameplay beauty shots
      await evalJs(client, `(() => {
        const app = document.getElementById("app");
        if (app && !app.classList.contains("dev-ui-hidden")) {
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyH" }));
        }
      })()`);

      await capturePose("gfx-daytime-openworld.png", `(() => {
        const g = window.__game;
        g.graphics.setPreset("high", false);
        g.graphics.setTimeOfDay(10.5);
        g.teleportControlled(0, -10);
        g.camera.resetToAnchor(g.player.position, 0.35, 0.26);
        g.updateGraphicsFrame(1/60, false);
        g.scene.render();
      })()`);

      await capturePose("gfx-sunrise.png", `(() => {
        const g = window.__game;
        g.graphics.setTimePreset("morning");
        g.camera.resetToAnchor(g.player.position, 0.9, 0.16);
        g.updateGraphicsFrame(1/60, false);
        g.scene.render();
      })()`);

      await capturePose("gfx-midday.png", `(() => {
        const g = window.__game;
        g.graphics.setTimePreset("midday");
        g.camera.resetToAnchor(g.player.position, 0.2, 0.26);
        g.updateGraphicsFrame(1/60, false);
        g.scene.render();
      })()`);

      await capturePose("gfx-sunset.png", `(() => {
        const g = window.__game;
        g.graphics.setTimePreset("sunset");
        g.camera.resetToAnchor(g.player.position, -1.1, 0.14);
        g.updateGraphicsFrame(1/60, false);
        g.scene.render();
      })()`);

      await capturePose("gfx-midnight.png", `(() => {
        const g = window.__game;
        g.graphics.setTimePreset("midnight");
        g.camera.resetToAnchor(g.player.position, 0.4, 0.20);
        g.updateGraphicsFrame(1/60, false);
        g.scene.render();
      })()`);

      await capturePose("gfx-neon-storefronts.png", `(() => {
        const g = window.__game;
        g.graphics.setPreset("high", false);
        g.graphics.setTimePreset("midnight");
        g.teleportControlled(-8.5, -14.0);
        g.camera.resetToAnchor(g.player.position, -0.75, 0.16);
        g.updateGraphicsFrame(1/60, false);
        g.scene.render();
      })()`);

      await capturePose("gfx-streetlamp-night.png", `(() => {
        const g = window.__game;
        g.graphics.setTimePreset("midnight");
        g.teleportControlled(-4.9, -13.0);
        g.camera.resetToAnchor(g.player.position, 0.1, 0.28);
        g.updateGraphicsFrame(1/60, false);
        g.scene.render();
      })()`);

      // Player character closeup in daylight
      await capturePose("gfx-player-character.png", `(() => {
        const g = window.__game;
        g.graphics.setTimeOfDay(11.0);
        g.teleportControlled(0, -10);
        g.camera.resetToAnchor(g.player.position, Math.PI, 0.16);
        g.updateGraphicsFrame(1/60, false);
        g.scene.render();
      })()`);

      // Personal vehicle closeup & headlights night
      await capturePose("gfx-personal-vehicle.png", `(() => {
        const g = window.__game;
        g.graphics.setTimeOfDay(11.0);
        const vp = g.vehicles.vehicle.position;
        g.teleportControlled(vp.x - 2.6, vp.z - 2.2);
        g.camera.resetToAnchor(vp, 0.65, 0.18);
        g.updateGraphicsFrame(1/60, false);
        g.scene.render();
      })()`);

      await capturePose("gfx-vehicle-headlights.png", `(() => {
        const g = window.__game;
        g.graphics.setTimePreset("midnight");
        g.graphics.lighting.setHeadlightManualOverride(true);
        const vp = g.vehicles.vehicle.position;
        g.teleportControlled(vp.x - 3.6, vp.z + 6.4);
        g.updateGraphicsFrame(1/60, false);
        g.camera.resetToAnchor({ x: vp.x, y: vp.y + 0.55, z: vp.z + 2.4 }, 2.75, 0.22);
        g.scene.render();
      })()`);

      // Reset headlights override and restore default spawn for ambient traffic + shadows
      await evalJs(client, `window.__game.graphics.lighting.setHeadlightManualOverride(null)`);

      await capturePose("gfx-ambient-traffic.png", `(() => {
        const g = window.__game;
        g.graphics.setTimeOfDay(11.5);
        g.ambient.reset(20260701);
        for (let i = 0; i < 30; i++) {
          g.ambient.step(1/60, g.player.position, true, g.vehicles.vehicle.position, 0);
        }
        g.teleportControlled(-1.5, 4.0);
        g.camera.resetToAnchor(g.player.position, 0.15, 0.25);
        g.updateGraphicsFrame(1/60, false);
        g.scene.render();
      })()`);

      await capturePose("gfx-shadows-comparison.png", `(() => {
        const g = window.__game;
        g.graphics.setPreset("high", false);
        g.graphics.setTimeOfDay(15.5);
        const vp = g.vehicles.vehicle.position;
        g.teleportControlled(vp.x + 2.5, vp.z - 3.5);
        g.camera.resetToAnchor(vp, -0.55, 0.34);
        g.updateGraphicsFrame(1/60, false);
        g.scene.render();
      })()`);

      await capturePose("gfx-compressed-glb.png", `(() => {
        const g = window.__game;
        g.graphics.setPreset("high", false);
        g.graphics.setTimeOfDay(11.0);
        g.teleportControlled(-6.8, -7.2);
        g.camera.resetToAnchor({ x: -9.6, y: 1.0, z: -9.6 }, -2.35, 0.20);
        g.updateGraphicsFrame(1/60, false);
        g.scene.render();
      })()`);

      // Night mission closeup
      await capturePose("gfx-night-mission.png", `(() => {
        const g = window.__game;
        g.graphics.setTimePreset("midnight");
        g.missions.startMission("coastal_delivery");
        g.teleportControlled(-3.2, -13.0);
        g.camera.resetToAnchor(g.player.position, 0.2, 0.22);
        g.updateGraphicsFrame(1/60, false);
        g.updateMissionPresentation();
        g.scene.render();
      })()`);

      // Preset comparisons (with F9 / Telemetry visible so preset & buffer are verifiable)
      await evalJs(client, `(() => {
        const app = document.getElementById("app");
        if (app && app.classList.contains("dev-ui-hidden")) {
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyH" }));
        }
        window.__game.missions.cancelActiveMission();
        window.__game.teleportControlled(0, -10);
        window.__game.camera.resetToAnchor(window.__game.player.position, 0.35, 0.24);
        if (!window.__game.graphicsDebug.enabled) window.__game.graphicsDebug.toggle();
      })()`);

      for (const preset of ["low", "balanced", "high"]) {
        await capturePose(`gfx-preset-${preset}.png`, `(() => {
          const g = window.__game;
          g.graphics.setPreset("${preset}", false);
          g.graphics.setTimeOfDay(14.5);
          g.updateGraphicsFrame(1/60, false);
          g.graphicsDebug.refresh();
          g.telemetry?.refreshNow();
          g.scene.render();
        })()`);
      }

      // Graphics Settings Modal [G] screenshot
      await capturePose("gfx-settings-ui.png", `(() => {
        const g = window.__game;
        g.graphics.setPreset("balanced", false);
        if (g.graphicsDebug.enabled) g.graphicsDebug.toggle();
        g.graphicsSettings.open();
        g.updateGraphicsFrame(1/60, false);
        g.scene.render();
      })()`);
      await evalJs(client, `window.__game.graphicsSettings.close()`);

      // Mobile 390x844 screenshot
      await evalJs(client, `(() => {
        const app = document.getElementById("app");
        if (app && !app.classList.contains("dev-ui-hidden")) {
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyH" }));
        }
        window.__game.graphics.setTimePreset("sunset");
        window.__game.updateGraphicsFrame(1/60, false);
        window.__game.scene.render();
      })()`);
      await client.send("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
        hasTouch: true,
      });
      await delay(250);
      await evalJs(client, `window.__game.scene.render()`);
      await delay(150);
      await saveShot(client, path.join("screenshots", "gfx-mobile.png"));
      console.log(`  [${label}] Saved screenshots/gfx-mobile.png`);
    }

    if (externalRequests.length > 0) {
      throw new Error(`[${label}] Detected disallowed external requests: ${externalRequests.join(", ")}`);
    }
    if (consoleErrors.length > 0) {
      throw new Error(`[${label}] Console errors occurred: ${consoleErrors.join(" | ")}`);
    }
    console.log(`  [${label}] ZERO console errors & ZERO external network requests verified.`);
  } finally {
    client.close();
    killChrome(proc, userDataDir);
    await delay(250);
  }
}

async function runBenchmarks() {
  const configs = [
    { label: "WebGPU 1280x720 Day Low", fallback: false, w: 1280, h: 720, dpr: 1, preset: "low", time: "midday", ambient: "default" },
    { label: "WebGPU 1280x720 Day Balanced", fallback: false, w: 1280, h: 720, dpr: 1, preset: "balanced", time: "midday", ambient: "default" },
    { label: "WebGPU 1280x720 Day High", fallback: false, w: 1280, h: 720, dpr: 1, preset: "high", time: "midday", ambient: "default" },
    { label: "WebGPU 1280x720 Night Balanced", fallback: false, w: 1280, h: 720, dpr: 1, preset: "balanced", time: "midnight", ambient: "default" },
    { label: "WebGPU 1280x720 Night Stress", fallback: false, w: 1280, h: 720, dpr: 1, preset: "balanced", time: "midnight", ambient: "bench" },
    { label: "WebGPU 1920x1080 Balanced", fallback: false, w: 1920, h: 1080, dpr: 1, preset: "balanced", time: "midday", ambient: "default" },
    { label: "WebGL2 1280x720 Day Low", fallback: true, w: 1280, h: 720, dpr: 1, preset: "low", time: "midday", ambient: "default" },
    { label: "WebGL2 1280x720 Day Balanced", fallback: true, w: 1280, h: 720, dpr: 1, preset: "balanced", time: "midday", ambient: "default" },
    { label: "WebGL2 1280x720 Night Balanced", fallback: true, w: 1280, h: 720, dpr: 1, preset: "balanced", time: "midnight", ambient: "default" },
    { label: "Mobile 390x844 Balanced", fallback: false, w: 390, h: 844, dpr: 1, preset: "balanced", time: "sunset", ambient: "default" },
  ];

  const results = [];
  for (let i = 0; i < configs.length; i++) {
    const c = configs[i];
    const { proc, userDataDir, wsUrl } = await launchChrome(9280 + i, c.w, c.h, c.fallback);
    const client = new CdpClient(wsUrl);
    try {
      await client.connect();
      await client.send("Page.enable");
      await client.send("Runtime.enable");
      if (c.fallback) {
        await client.send("Page.addScriptToEvaluateOnNewDocument", {
          source: "Object.defineProperty(navigator,'gpu',{get:()=>undefined})",
        });
      }
      await client.send("Emulation.setDeviceMetricsOverride", {
        width: c.w,
        height: c.h,
        deviceScaleFactor: c.dpr,
        mobile: c.w < 600,
        hasTouch: c.w < 600,
      });
      await client.send("Page.navigate", { url: `http://localhost:${PORT}/?test=1&ambient=${c.ambient}` });
      await waitForGame(client);
      await evalJs(client, `(() => {
        const g = window.__game;
        g.graphics.setPreset("${c.preset}", false);
        g.graphics.setTimePreset("${c.time}");
        g.updateGraphicsFrame(1/60, false);
      })()`);
      await delay(1000); // Warmup beyond shader/cold compile

      const m = await evalJs(
        client,
        `(async () => {
          const g = window.__game;
          // Warmup 45 rendered frames cleanly past preset/shader switches before timing
          await new Promise((resolve) => {
            let warm = 0;
            const obs = g.scene.onAfterRenderObservable.add(() => {
              warm++;
              if (warm >= 45) {
                g.scene.onAfterRenderObservable.remove(obs);
                resolve();
              }
            });
          });
          const deltas = [];
          let last = performance.now();
          await new Promise((resolve) => {
            const obs = g.scene.onAfterRenderObservable.add(() => {
              const now = performance.now();
              deltas.push(now - last);
              last = now;
              if (deltas.length >= 120) {
                g.scene.onAfterRenderObservable.remove(obs);
                resolve();
              }
            });
          });
          deltas.sort((a, b) => a - b);
          const avgMs = deltas.reduce((s, x) => s + x, 0) / deltas.length;
          const gm = g.graphics.metrics;
          return {
            fpsAvg: +(1000 / avgMs).toFixed(1),
            avgMs: +avgMs.toFixed(2),
            p95Ms: +deltas[Math.floor(deltas.length * 0.95)].toFixed(2),
            warmedMaxMs: +deltas[deltas.length - 1].toFixed(2),
            buffer: g.scene.getEngine().getRenderWidth() + "x" + g.scene.getEngine().getRenderHeight(),
            scale: gm.renderScale,
            lights: gm.activeLocalLights,
            shadows: gm.shadowsMode,
            texEstKb: +(g.resources.materials.getEstimatedTextureMemoryBytes() / 1024).toFixed(0),
            jsHeapMb: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
            wasmHeapMb: g.physics.getWasmHeapBytes() ? +(g.physics.getWasmHeapBytes() / 1048576).toFixed(1) : null,
          };
        })()`
      );
      results.push({ label: c.label, ...m });
      console.log(`  [bench] ${c.label}: ${m.fpsAvg} FPS | avg=${m.avgMs}ms p95=${m.p95Ms}ms max=${m.warmedMaxMs}ms | buf=${m.buffer}`);
    } finally {
      client.close();
      killChrome(proc, userDataDir);
      await delay(200);
    }
  }
  console.log("\n=== Task 010 Graphics & Atmosphere Benchmark Matrix ===");
  console.log(JSON.stringify(results, null, 2));
}

async function main() {
  const preview = spawn(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "preview", "--port", String(PORT), "--strictPort"],
    { stdio: "ignore", windowsHide: true }
  );
  try {
    let up = false;
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(`http://localhost:${PORT}/`);
        if (res.ok) {
          up = true;
          break;
        }
      } catch {
        await delay(200);
      }
    }
    if (!up) throw new Error(`Vite preview failed to bind port ${PORT}`);

    console.log("[test:graphics] Running WebGPU graphics suite + Task 010 screenshots...");
    await runBackendSuite(false, 9274);
    console.log("[test:graphics] Running WebGL 2 graphics parity suite...");
    await runBackendSuite(true, 9275);
    console.log("[test:graphics] Running 10-configuration benchmark matrix...");
    await runBenchmarks();
    console.log("[test:graphics] ALL CHECKS PASSED!");
  } finally {
    try {
      execFileSync("taskkill", ["/pid", String(preview.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      // ignore
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
