import { spawn, execSync } from "node:child_process";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME_PATH =
  process.env.CHROME_PATH ||
  (process.platform === "win32"
    ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
    : process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "google-chrome");
const PORT = 4173;
const CDP_PORT = 9225;
const DURATION_SEC = Math.max(15, parseInt(process.env.SUSTAINED_SECONDS || "60", 10));
const VIEWPORT = process.env.SUSTAINED_VIEWPORT || "";
const SUSTAINED_TIME = process.env.SUSTAINED_TIME || "cycle"; // day | night | cycle

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on("error", reject);
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 1;
    this.callbacks = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });

    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.callbacks.has(msg.id)) {
        const { resolve, reject } = this.callbacks.get(msg.id);
        this.callbacks.delete(msg.id);
        if (msg.error) {
          reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        } else {
          resolve(msg.result);
        }
      }
    };
  }

  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.callbacks.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    if (this.ws) {
      this.ws.close();
    }
  }
}

async function main() {
  console.log("==================================================");
  console.log(`Starting ${DURATION_SEC}-Second Sustained Havok Physics & Player Stress Test`);
  console.log("==================================================");

  const previewProc = spawn("cmd.exe", ["/c", `npx vite preview --port ${PORT}`], {
    stdio: "ignore",
  });

  // Wait for Vite preview server to respond
  let serverReady = false;
  for (let i = 0; i < 30; i++) {
    await delay(200);
    try {
      await new Promise((resolve, reject) => {
        const req = http.get(`http://localhost:${PORT}/`, (res) => {
          if (res.statusCode === 200) resolve();
          else reject();
        });
        req.on("error", reject);
      });
      serverReady = true;
      break;
    } catch (_) {}
  }
  if (!serverReady) {
    try {
      execSync(`taskkill /F /T /PID ${previewProc.pid}`, { stdio: "ignore" });
    } catch (_) {}
    throw new Error("Vite preview server failed to start.");
  }

  const userDataDir = path.join(os.tmpdir(), `chrome-cdp-sustained-${Date.now()}`);
  const chromeArgs = [
    "--headless=new",
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${userDataDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--enable-unsafe-webgpu",
    "--use-angle=default",
    "--enable-features=Vulkan,DefaultANGLEVulkan,VulkanFromANGLE",
    "about:blank",
  ];

  const chromeProc = spawn(CHROME_PATH, chromeArgs, { stdio: "ignore" });

  try {
    let version = null;
    for (let i = 0; i < 30; i++) {
      await delay(250);
      try {
        version = await fetchJson(`http://127.0.0.1:${CDP_PORT}/json/version`);
        if (version) break;
      } catch (_) {}
    }

    if (!version) throw new Error("Could not connect to Chrome CDP.");

    const targets = await fetchJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const pageTarget = targets.find((t) => t.type === "page") || targets[0];
    const client = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await client.connect();

    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("HeapProfiler.enable");
    if (VIEWPORT && /^\d+x\d+$/.test(VIEWPORT)) {
      const [w, h] = VIEWPORT.split("x").map(Number);
      await client.send("Emulation.setDeviceMetricsOverride", {
        width: w,
        height: h,
        deviceScaleFactor: 1,
        mobile: false,
      });
    }

    console.log(`Navigating to http://localhost:${PORT}/?test...`);
    await client.send("Page.navigate", { url: `http://localhost:${PORT}/?test` });

    // Wait until game initialization completes and telemetry reaches Running
    let ready = false;
    for (let i = 0; i < 80; i++) {
      await delay(250);
      const statusRes = await client.send("Runtime.evaluate", {
        expression: `({
          status: document.getElementById('telemStatus')?.textContent ?? '',
          hasGame: Boolean(window.__game),
          err: document.querySelector('.error-card')?.textContent ?? null
        })`,
        returnByValue: true,
      });
      const v = statusRes.result.value;
      if (v.err) throw new Error(`Fatal error card: ${v.err}`);
      if (v.status === "Running" && v.hasGame) {
        ready = true;
        break;
      }
    }
    if (!ready) throw new Error("Timed out waiting for Running telemetry status.");
    await delay(1000);
    await client.send("HeapProfiler.collectGarbage");
    const initHeapRes = await client.send("Runtime.evaluate", {
      expression: "performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null",
      returnByValue: true,
    });
    const baselineGcHeap = initHeapRes.result.value;
    let warmedGcHeap = null;

    await client.send("Runtime.evaluate", {
      expression: `
        (() => {
          const g = window.__game;
          // Move player cleanly beside vehicle driver door and enter vehicle
          const p = g.player.position.clone();
          g.vehicles.vehicle.getDriverDoorWorldPositionToRef(p);
          p.y = 0.2;
          g.player.setPosition(p);
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', bubbles: true }));
          setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyF', key: 'f', bubbles: true })), 120);

          let tick = 0;
          let missionCycle = 0;
          let turnedEastThisCycle = false;
          let didFarCheckThisCycle = false;
          let laneOffset = 0;
          let slowTicks = 0;
          const releaseAll = () => {
            for (const code of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'KeyF', 'KeyR']) {
              window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
            }
          };

          const ensureDrivingAt = (wx, wz, yawRad) => {
            if (g.interaction.mode === 'ON_FOOT') {
              g.teleportControlled(wx, wz);
              const doorPos = g.player.position.clone();
              g.vehicles.vehicle.getDriverDoorWorldPositionToRef(doorPos);
              doorPos.y = 0.2;
              g.player.setPosition(doorPos);
              window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', bubbles: true }));
            } else {
              g.teleportControlled(wx, wz);
            }
            const posePos = g.vehicles.vehicle.position.clone();
            posePos.set(wx, 0.62, wz);
            g.vehicles.vehicle.resetPose({ position: posePos, yaw: yawRad });
            g.vehicleCamera.resetToVehicle(g.vehicles.vehicle.chassisNode);
          };

          g.missions.progression.reset();
          g.missions.resetToAvailable();
          window.__missionInitialListeners = g.missions.events.listenerCount;

          const timeMode = ${JSON.stringify(SUSTAINED_TIME)};
          if (timeMode === "night") {
            g.graphics.setTimePreset("midnight");
          } else if (timeMode === "day") {
            g.graphics.setTimePreset("midday");
          } else {
            g.graphics.setTimePreset("morning");
          }
          g.updateGraphicsFrame(1 / 60, false);
          g.scene.render();

          window.__simInterval = setInterval(() => {
            tick++;
            const phase = tick % 240; // 24s cycle @ 10 Hz across multiple streamed blocks
            releaseAll();
            if (phase === 1) {
              turnedEastThisCycle = false;
              didFarCheckThisCycle = false;
              laneOffset = 0;
              slowTicks = 0;
              ensureDrivingAt(2.15, 4.0, 0);
              missionCycle++;
              if (timeMode === "cycle") {
                const times = ["morning", "midday", "sunset", "midnight"];
                g.graphics.setTimePreset(times[missionCycle % times.length]);
              } else if (timeMode === "night") {
                g.graphics.setTimePreset("midnight");
              } else {
                g.graphics.setTimePreset("midday");
              }
              const mod = missionCycle % 3;
              if (mod === 1) {
                // Start Against the Clock from driving mode -> sweep Start Gate, CP1, CP2, CP3 along continuous drive!
                g.missions.restartMission('mission_against_the_clock');
              } else if (mod === 2) {
                // Verify cancel -> clean restart cycle mid-streaming
                g.missions.restartMission('mission_coastal_delivery');
                g.missions.cancelActiveMission();
                g.missions.restartMission('mission_against_the_clock');
              } else {
                // Verify manual failure -> retry transition cleanly
                g.missions.restartMission('mission_against_the_clock');
                g.missions.failActiveMission('Sustained cycle retry check');
                g.missions.restartMission('mission_against_the_clock');
              }
            } else if (!turnedEastThisCycle) {
              const objId = g.missions.currentObjective?.id;
              if (objId === 'atc_cp_2' || objId === 'atc_cp_3') {
                turnedEastThisCycle = true;
                slowTicks = 0;
                laneOffset = 0;
                ensureDrivingAt(10.0, 61.85, Math.PI / 2);
              } else {
                // If an ambient traffic car blocks our straight lane, shift sideways once cleanly without advancing forward
                if (g.vehicles.runtimeState.speedKmh < 8 && phase > 15) {
                  slowTicks++;
                  if (slowTicks >= 12) {
                    slowTicks = 0;
                    laneOffset = laneOffset === 0 ? -3.0 : 0;
                    const p = g.vehicles.vehicle.position;
                    ensureDrivingAt(2.15 + laneOffset, p.z, 0);
                  }
                } else {
                  slowTicks = 0;
                }
                window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
              }
            } else if (g.missions.lifecycleState === 'ACTIVE' && phase < 204) {
              if (g.vehicles.runtimeState.speedKmh < 8) {
                slowTicks++;
                if (slowTicks >= 12) {
                  slowTicks = 0;
                  laneOffset = laneOffset === 0 ? 3.0 : 0;
                  const p = g.vehicles.vehicle.position;
                  ensureDrivingAt(p.x, 61.85 + laneOffset, Math.PI / 2);
                }
              } else {
                slowTicks = 0;
              }
              // Drive East along cross-avenue through Midtown -> Eastgate (1,1) -> (2,1) -> (3,1) hitting CP2 & CP3!
              window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
            } else if (!didFarCheckThisCycle && phase < 208) {
              // Brake and stop cleanly after clearing Eastgate finish line
              window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
              window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', bubbles: true }));
            } else if (!didFarCheckThisCycle && phase === 208) {
              didFarCheckThisCycle = true;
              window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', bubbles: true }));
            } else if (phase >= 210 && phase < 214) {
              window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
            } else if (phase === 215) {
              const doorPos = g.player.position.clone();
              g.vehicles.vehicle.getDriverDoorWorldPositionToRef(doorPos);
              doorPos.y = 0.2;
              g.player.setPosition(doorPos);
              window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', bubbles: true }));
            } else if (phase === 218) {
              if (tick % 480 < 240) {
                ensureDrivingAt(-120.0, 61.85, Math.PI / 2);
              } else {
                ensureDrivingAt(130.15, -56.0, 0);
              }
            } else if (phase >= 220 && phase < 238) {
              window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
            }
          }, 100);
        })()
      `,
    });

    console.log(`\nStarting ${DURATION_SEC}s open-world streaming, driving, AI & mission sampling (samples every 5 seconds):`);
    console.log("Time (s) | FPS | Avg | Frame ms   | Phys | Bodies      | Heap  | WASM  | Chunk | A/C (L/U) | StrmMs | AI ms | MissMs | CR");
    console.log("--------------------------------------------------------------------------------------------------------------------------------------");

    const samples = [];
    const intervalSec = 5;

    for (let elapsed = intervalSec; elapsed <= DURATION_SEC; elapsed += intervalSec) {
      await delay(intervalSec * 1000);

      const evalRes = await client.send("Runtime.evaluate", {
        expression: `
          (() => {
            const memoryMb = performance.memory ? (performance.memory.usedJSHeapSize / 1048576).toFixed(1) : 'N/A';
            const g = window.__game;
            const vehPos = g?.vehicles?.vehicle?.position;
            const am = g?.ambient?.getMetrics();
            const sm = g?.chunkManager?.metrics;
            const mm = g?.missions?.metrics;
            const gm = g?.graphics?.metrics;
            const wasmBytes = g?.physics?.getWasmHeapBytes?.() ?? null;
            const wasmMb = wasmBytes !== null ? (wasmBytes / 1048576).toFixed(1) : 'N/A';
            const trfOk = g?.ambient?.traffic?.agents?.every((a) => !a.active || (Number.isFinite(a.position.x) && Number.isFinite(a.position.z))) ?? true;
            const pedOk = g?.ambient?.pedestrians?.agents?.every((a) => !a.active || (Number.isFinite(a.position.x) && Number.isFinite(a.position.z))) ?? true;
            const finite = (vehPos ? (Number.isFinite(vehPos.x) && Number.isFinite(vehPos.y) && Number.isFinite(vehPos.z)) : true) && trfOk && pedOk;
            return {
              status: document.getElementById('telemStatus')?.textContent ?? 'N/A',
              mode: document.getElementById('telemControlMode')?.textContent ?? 'N/A',
              fpsInstant: document.getElementById('telemFpsCurrent')?.textContent ?? 'N/A',
              fpsAvg: document.getElementById('telemFpsAvg')?.textContent ?? 'N/A',
              frameTime: document.getElementById('telemFrameTime')?.textContent ?? 'N/A',
              physStep: document.getElementById('telemPhysicsStep')?.textContent ?? 'N/A',
              bodies: document.getElementById('telemPhysicsBodies')?.textContent ?? 'N/A',
              chunkLabel: sm ? sm.currentChunkX + ',' + sm.currentChunkZ : 'N/A',
              acSummary: sm ? sm.activeCount + '/' + sm.cachedCount + ' (' + sm.totalLoads + '/' + sm.totalUnloads + ')' : 'N/A',
              streamMs: sm ? sm.lastStreamStepMs.toFixed(2) + 'ms' : 'N/A',
              loadedTotal: sm ? sm.loadedCount : 0,
              visitedTotal: sm ? sm.uniqueVisitedCount : 0,
              unloadsTotal: sm ? sm.totalUnloads : 0,
              aiSummary: am ? am.combinedMs.toFixed(2) + 'ms' : 'N/A',
              missionMs: mm ? mm.stepMs.toFixed(2) + 'ms' : 'N/A',
              gfxTag: gm ? gm.phase + '/' + gm.effectivePreset + '(L:' + gm.activeLocalLights + ',C:' + gm.shadowCasters + ')' : 'N/A',
              credits: mm ? mm.credits : 0,
              completedCount: mm ? mm.rewardCount : 0,
              wasmMb,
              finite,
              heapMb: memoryMb
            };
          })()
        `,
        returnByValue: true,
      });

      if (evalRes.exceptionDetails) {
        throw new Error(`Sample eval error at ${elapsed}s: ${evalRes.exceptionDetails.exception?.description ?? evalRes.exceptionDetails.text}`);
      }
      const s = evalRes.result.value;
      if (!s || !s.finite) throw new Error(`Invalid or non-finite simulation state at ${elapsed}s: ${JSON.stringify(s)}`);
      samples.push({ elapsed, ...s });
      console.log(
        `${String(elapsed).padStart(8)} | ${String(s.fpsInstant).padStart(3)} | ${String(s.fpsAvg).padStart(3)} | ${String(s.frameTime).padStart(10)} | ${String(s.physStep).padStart(4)} | ${String(s.bodies).padStart(11)} | ${String(s.heapMb).padStart(5)} | ${String(s.wasmMb).padStart(5)} | ${String(s.chunkLabel).padStart(5)} | ${String(s.acSummary).padStart(11)} | ${String(s.streamMs).padStart(6)} | ${String(s.aiSummary).padStart(6)} | ${String(s.missionMs).padStart(6)} | ${String(s.credits).padStart(4)}`
      );
      if (elapsed === 25) {
        await client.send("HeapProfiler.collectGarbage");
        const warmRes = await client.send("Runtime.evaluate", {
          expression: "performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null",
          returnByValue: true,
        });
        warmedGcHeap = warmRes.result.value;
      }
    }

    await client.send("HeapProfiler.collectGarbage");
    const leakCheckRes = await client.send("Runtime.evaluate", {
      expression: `
        (() => {
          if (window.__simInterval) clearInterval(window.__simInterval);
          for (const code of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'KeyF', 'KeyR']) {
            window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
          }
          const settledGcHeap = performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null;
          const g = window.__game;
          const listenersDuringRun = g?.missions?.events?.listenerCount ?? -1;
          const initialListeners = window.__missionInitialListeners ?? -1;
          if (g) g.cleanup();
          const listenersAfterDispose = g?.missions?.events?.listenerCount ?? -1;
          return { initialListeners, listenersDuringRun, listenersAfterDispose, settledGcHeap };
        })()
      `,
      returnByValue: true,
    });
    const leakStats = leakCheckRes.result.value;

    client.close();
    console.log("--------------------------------------------------------------------------------------------------------------------------------------");
    console.log("Sustained test completed successfully!");

    if (leakStats.listenersDuringRun !== leakStats.initialListeners || leakStats.listenersAfterDispose !== 0) {
      throw new Error(`Mission event listener leak detected: ${JSON.stringify(leakStats)}`);
    }

    const validHeaps = samples.map((s) => parseFloat(s.heapMb)).filter((h) => !isNaN(h));
    if (validHeaps.length >= 2) {
      const initialHeap = validHeaps[0];
      const finalHeap = validHeaps[validHeaps.length - 1];
      const peakHeap = Math.max(...validHeaps);
      const refGcHeap = warmedGcHeap ?? baselineGcHeap;
      const gcDelta =
        refGcHeap !== null && leakStats.settledGcHeap !== null
          ? leakStats.settledGcHeap - refGcHeap
          : finalHeap - initialHeap;
      const bootDelta =
        baselineGcHeap !== null && leakStats.settledGcHeap !== null
          ? leakStats.settledGcHeap - baselineGcHeap
          : null;
      console.log(
        `Sampled JS Heap: ${initialHeap.toFixed(1)} MB -> ${finalHeap.toFixed(1)} MB (Peak: ${peakHeap.toFixed(1)} MB)` +
          (warmedGcHeap !== null && leakStats.settledGcHeap !== null
            ? ` | Post-GC Live Heap (t=25s Warmed -> End): ${warmedGcHeap.toFixed(1)} MB -> ${leakStats.settledGcHeap.toFixed(1)} MB (Net Delta: ${gcDelta >= 0 ? "+" : ""}${gcDelta.toFixed(1)} MB, Boot=${baselineGcHeap?.toFixed(1)} MB, BootDelta=${bootDelta !== null ? (bootDelta >= 0 ? "+" : "") + bootDelta.toFixed(1) + " MB" : "N/A"})`
            : baselineGcHeap !== null && leakStats.settledGcHeap !== null
              ? ` | Post-GC Live Heap: ${baselineGcHeap.toFixed(1)} MB -> ${leakStats.settledGcHeap.toFixed(1)} MB (Net Delta: ${gcDelta >= 0 ? "+" : ""}${gcDelta.toFixed(1)} MB)`
              : "")
      );
      if (gcDelta > 15.0 || peakHeap > 240.0) {
        throw new Error(`Excessive JS Heap growth detected over ${DURATION_SEC}s: net=${gcDelta.toFixed(1)} MB, peak=${peakHeap.toFixed(1)} MB`);
      }
    }

    const avgFpsValues = samples.map((s) => parseInt(s.fpsAvg, 10)).filter((v) => !isNaN(v));
    if (avgFpsValues.length === 0 || avgFpsValues.some((fps) => fps < 30)) {
      throw new Error(`FPS dropped below 30 during sustained test: ${JSON.stringify(avgFpsValues)}`);
    }
    const lastSample = samples[samples.length - 1];
    if (lastSample && (lastSample.visitedTotal < 3 || lastSample.unloadsTotal < 1 || lastSample.loadedTotal > 16)) {
      throw new Error(`Streaming invariants failed in sustained test: ${JSON.stringify(lastSample)}`);
    }
    if (lastSample && (lastSample.completedCount < 1 || lastSample.credits < 200)) {
      throw new Error(`Mission progression invariants failed in sustained test: ${JSON.stringify(lastSample)}`);
    }
    console.log(
      `Open-world sustained summary (${SUSTAINED_TIME}): visited=${lastSample?.visitedTotal ?? 0}/24 blocks, unloads=${lastSample?.unloadsTotal ?? 0}, resident=${lastSample?.loadedTotal ?? 0}, missionsCompleted=${lastSample?.completedCount ?? 0}, credits=${lastSample?.credits ?? 0} CR, wasm=${lastSample?.wasmMb ?? "N/A"} MB, gfx=${lastSample?.gfxTag ?? "N/A"}`
    );
  } finally {
    try {
      execSync(`taskkill /F /T /PID ${chromeProc.pid}`, { stdio: "ignore" });
    } catch (_) {}
    try {
      execSync(`taskkill /F /T /PID ${previewProc.pid}`, { stdio: "ignore" });
    } catch (_) {}
  }
}

main().catch((err) => {
  console.error("Sustained test failed:", err);
  process.exit(1);
});
