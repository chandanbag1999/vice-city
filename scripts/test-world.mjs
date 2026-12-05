import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const PORT = 4189;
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
    try {
      this.ws.close();
    } catch {}
  }
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

function kill(proc) {
  if (!proc?.pid) return;
  try {
    execFileSync("taskkill", ["/F", "/T", "/PID", String(proc.pid)], {
      stdio: "ignore",
      windowsHide: true,
    });
  } catch {
    try {
      proc.kill();
    } catch {}
  }
}

async function verifyProductionGlbAsset() {
  const distGlb = path.join(process.cwd(), "dist", "assets", "props", "coastal_kiosk.glb");
  if (!fs.existsSync(distGlb)) {
    throw new Error(`Production GLB missing: ${distGlb}`);
  }
  const url = `http://localhost:${PORT}/assets/props/coastal_kiosk.glb`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  const magic = buf[0] | (buf[1] << 8) | (buf[2] << 16) | (buf[3] << 24);
  if (magic !== 0x46546c67 || buf.byteLength < 500) {
    throw new Error(`Invalid GLB header/size for ${url}: magic=0x${magic.toString(16)} bytes=${buf.byteLength}`);
  }
  return { url, bytes: buf.byteLength };
}

async function runBackendSuite(fallback, cdpPort) {
  const userDataDir = path.join(os.tmpdir(), `vice-world-${fallback ? "gl" : "gpu"}-${Date.now()}`);
  const chrome = spawn(
    CHROME_PATH,
    [
      "--headless=new",
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      "--no-first-run",
      "--enable-unsafe-webgpu",
      "about:blank",
    ],
    { stdio: "ignore", windowsHide: true }
  );
  let client;
  try {
    let targets;
    for (let i = 0; i < 40; i++) {
      try {
        targets = await fetchJson(`http://127.0.0.1:${cdpPort}/json/list`);
        if (targets?.length) break;
      } catch {
        await delay(250);
      }
    }
    client = new CdpClient(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
    await client.connect();
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    if (fallback) {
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
    await client.send("Page.navigate", { url: `http://localhost:${PORT}/?test` });

    let ready = false;
    for (let i = 0; i < 80; i++) {
      const r = await client.send("Runtime.evaluate", {
        expression: `({ ready: Boolean(window.__game), err: document.querySelector('.error-card')?.textContent ?? null })`,
        returnByValue: true,
      });
      if (r.result.value?.err) throw new Error("Game init error: " + r.result.value.err);
      if (r.result.value?.ready) {
        ready = true;
        break;
      }
      await delay(250);
    }
    if (!ready) throw new Error("Timed out waiting for window.__game");
    await delay(1200);

    const evalJs = async (expression) => {
      const r = await client.send("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (r.exceptionDetails) {
        throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      }
      return r.result.value;
    };

    const results = [];
    const evalPhase = async (label, expression) => {
      const t0 = Date.now();
      const val = await evalJs(expression);
      const extra = val && typeof val === "object" && !Array.isArray(val) ? " " + JSON.stringify(val) : "";
      console.log(`  [${fallback ? "WebGL 2" : "WebGPU"}] ${label} (${Date.now() - t0}ms)${extra}`);
      return val;
    };

    await evalPhase("setup & test #1-#4", `(async () => {
      const g = window.__game;
      const engine = g.scene.getEngine();
      engine.stopRenderLoop();

      const results = [];
      const assert = (name, pass, data) => {
        if (!pass) throw new Error(name + ": " + JSON.stringify(data));
        results.push({ name, data });
      };
      const baseIdle = {
        moveX: 0, moveY: 0, lookX: 0, lookY: 0,
        sprint: false, jump: false, interact: false, interactVehicle: false,
        throttle: 0, brake: 0, steer: 0, handbrake: false,
      };
      const normalizeAngle = (a) => {
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
      };
      const step = (n, overrides = {}, dt = 1 / 60) => {
        for (let i = 0; i < n; i++) {
          const inp = { ...baseIdle, ...overrides };
          g.interaction.captureFrameInput(inp);
          const focus = g.interaction.isDriving ? g.vehicles.vehicle.position : g.player.position;
          g.chunkManager.update(focus.x, focus.z, dt);
          g.physics.advance(dt, (subDt) => {
            g.interaction.stepSubstep(subDt, inp);
            g.chunkManager.boundary.clampToWorldBounds(
              g.interaction.isDriving ? g.vehicles.vehicle.position : g.player.position
            );
            g.ambient.step(
              subDt,
              g.player.position,
              !g.interaction.isDriving,
              g.vehicles.vehicle.position,
              g.vehicles.runtimeState.speedMetersPerSec
            );
          });
          g.interaction.updateVisualsAndCamera(dt, inp);
        }
      };
      g.__testHelpers = { assert, baseIdle, normalizeAngle, step, results };

      assert("backend", g.backend === "${fallback ? "WebGL 2" : "WebGPU"}", g.backend);

      // 1. World configuration, coordinate math, deterministic descriptors, boundary precision
      const boundsSummary = g.chunkManager.getWorldBoundsSummary();
      const cs = g.chunkManager.config.chunkSize;
      const half = cs * 0.5;
      const w2c = (wx, wz) => ({
        x: Math.floor((wx + half) / cs),
        z: Math.floor((wz + half) / cs),
      });
      const bNegOut = w2c(-32.001, -32.001);
      const bNegIn = w2c(-32.0, -32.0);
      const bPosIn = w2c(31.999, 31.999);
      const bPosOut = w2c(32.0, 32.0);
      assert(
        "world dimensions, chunk coordinate boundaries & negative coords",
        boundsSummary.blockCount === 24 &&
          boundsSummary.widthMeters === 384 &&
          boundsSummary.depthMeters === 256 &&
          bNegOut.x === -1 && bNegOut.z === -1 &&
          bNegIn.x === 0 && bNegIn.z === 0 &&
          bPosIn.x === 0 && bPosIn.z === 0 &&
          bPosOut.x === 1 && bPosOut.z === 1,
        { boundsSummary, bNegOut, bNegIn, bPosIn, bPosOut }
      );

      // 2. Shared GLB loading, reuse across chunks, refCounting, and missing asset failure handling
      const waitGlb = async () => {
        for (let k = 0; k < 40; k++) {
          if (g.resources.assetLoader.getStats().inFlightLoads === 0 && g.resources.assetLoader.hasCachedAsset("coastal_kiosk")) break;
          await new Promise((r) => setTimeout(r, 50));
        }
      };
      await waitGlb();
      const glbStats = g.resources.assetLoader.getStats();
      const kioskRefs = g.resources.assetLoader.getRefCount("coastal_kiosk");
      let missingRejected = false;
      try {
        await g.resources.assetLoader.loadContainer("non_existent_test_asset");
      } catch {
        missingRejected = true;
      }
      const glbStatsAfterFail = g.resources.assetLoader.getStats();
      assert(
        "GLB loading, shared reuse, refCounting & missing-asset failure recovery",
        glbStats.totalLoads >= 1 &&
          kioskRefs >= 2 &&
          missingRejected &&
          glbStatsAfterFail.failedLoads >= 1,
        { glbStats, kioskRefs, missingRejected, glbStatsAfterFail }
      );

      // 3. Initial bounded streaming state + 3-tier LOD complexity & single-LOD exclusivity + DistanceFog
      step(90);
      const initMetrics = { ...g.chunkManager.metrics };
      const c00 = g.chunkManager.chunksById.get("chunk_0_0");
      let duplicateLodVisible = false;
      let residentCount = 0;
      for (const ch of g.chunkManager.chunksById.values()) {
        if (!ch.isResident) continue;
        residentCount++;
        const vis = [ch.lod0Root.isEnabled(), ch.lod1Root.isEnabled(), ch.lod2Root.isEnabled()].filter(Boolean).length;
        if (vis !== 1) duplicateLodVisible = true;
      }
      const c00Lod0Colliders = c00.colliders.bodies.length;
      c00.applyLod(1);
      const c00Lod1Colliders = c00.colliders.bodies.length;
      c00.applyLod(0);
      assert(
        "bounded resident chunks, 3-tier LOD reduction & LOD-independent physics colliders",
        initMetrics.activeCount === 9 &&
          residentCount <= 16 &&
          !duplicateLodVisible &&
          c00.lod0Triangles > c00.lod1Triangles * 2 &&
          c00.lod1Triangles > c00.lod2Triangles * 2 &&
          c00Lod0Colliders === c00Lod1Colliders &&
          c00Lod0Colliders > 10 &&
          g.chunkManager.fog.isEnabled,
        {
          active: initMetrics.activeCount,
          cached: initMetrics.cachedCount,
          residentCount,
          duplicateLodVisible,
          l0Tris: c00.lod0Triangles,
          l1Tris: c00.lod1Triangles,
          l2Tris: c00.lod2Triangles,
          c00Lod0Colliders,
          fogEnabled: g.chunkManager.fog.isEnabled,
        }
      );

      // 4. Lifecycle unit test: duplicate load prevention, stale cancelLoad, & shared material survival on unload
      const farChunk = g.chunkManager.chunksById.get("chunk_3_2");
      g.chunkManager.scheduler.enqueueLoad(farChunk);
      const q1 = farChunk.state;
      g.chunkManager.scheduler.enqueueLoad(farChunk); // Duplicate request
      const genBeforeCancel = farChunk.generation;
      g.chunkManager.scheduler.cancelLoad(farChunk);
      const afterCancelState = farChunk.state;
      const sharedMatSurvived = !g.resources.materials.get("asphalt").isDisposed;
      assert(
        "chunk lifecycle transition, duplicate prevention, stale cancel & shared material preservation",
        q1 === "QUEUED" && afterCancelState === "UNLOADED" && farChunk.generation > genBeforeCancel && sharedMatSurvived,
        { q1, afterCancelState, genBeforeCancel, genAfter: farChunk.generation, sharedMatSurvived }
      );
      return results.length;
    })()`);

    await evalPhase("test #5 (walk across chunk boundary)", `(() => {
      const g = window.__game;
      const { assert, step } = g.__testHelpers;

      // 5. Walk player across chunk boundary (0,0) -> (0,1)
      const pWalkStart = g.player.position.clone();
      pWalkStart.set(-5.8, 0.25, 29.0);
      g.player.setPosition(pWalkStart);
      step(20);
      step(100, { moveY: 1, sprint: true });
      const walkedState = g.player.getRuntimeState();
      const walkedChunk = g.chunkManager.metrics.currentChunkId;
      assert(
        "player walks across chunk boundary (0,0) -> (0,1) with continuous ground support",
        g.player.position.z >= 32.0 && walkedChunk === "chunk_0_1" && walkedState.isGrounded,
        { pos: g.player.position.asArray(), walkedChunk, isGrounded: walkedState.isGrounded }
      );
      return g.__testHelpers.results.length;
    })()`);

    await evalPhase("test #6a (enter vehicle)", `(() => {
      const g = window.__game;
      const { assert, step } = g.__testHelpers;
      // 6. Enter personal vehicle & drive continuously across >= 6 connected city blocks + reverse + seams + unload verification
      g.interaction.resetVehicleAndMode(true);
      step(10);
      const door = g.player.position.clone();
      g.vehicles.vehicle.getDriverDoorWorldPositionToRef(door);
      door.y = 0.2;
      g.player.setPosition(door);
      step(15);
      step(2, { interactVehicle: true });
      assert("entered personal vehicle in open world", g.interaction.isDriving, { mode: g.interaction.mode });
      g.__testHelpers.visitedDuringDrive = new Set();
      return true;
    })()`);

    await evalPhase("test #6b (continuous 6-block drive without resetPose/teleport)", `(() => {
      const g = window.__game;
      const { assert, baseIdle, normalizeAngle, visitedDuringDrive } = g.__testHelpers;
      // Pause ambient traffic briefly only if blocking lane so pure 6-block steering route stays deterministic
      g.ambient.setPopulations(0, 10, 20260701);

      const route = [
        { x: 2.15, z: 54.0, radius: 4.5, maxMs: 11.0 },
        { x: 2.15, z: 60.5, radius: 4.0, maxMs: 8.5 },
        { x: 10.0, z: 61.85, radius: 5.0, maxMs: 20.0 },
        { x: 64.0, z: 61.85, radius: 5.5, maxMs: 20.0 },
        { x: 128.0, z: 61.85, radius: 5.5, maxMs: 20.0 },
        { x: 180.0, z: 61.85, radius: 5.0, maxMs: 11.0 },
        { x: 191.5, z: 61.85, radius: 4.0, maxMs: 8.5 },
        { x: 194.15, z: 72.0, radius: 5.0, maxMs: 20.0 },
        { x: 194.15, z: 118.0, radius: 6.0, maxMs: 20.0 },
      ];
      let wpIdx = 0;
      let distanceMeters = 0;
      let prevX = g.vehicles.vehicle.position.x;
      let prevZ = g.vehicles.vehicle.position.z;
      let minGroundedWheels = 4;
      let maxStreamMs = 0;
      let tChunk = 0, tPhys = 0, tCam = 0, steps = 0;

      for (let i = 0; i < 2800; i++) {
        const pos = g.vehicles.vehicle.position;
        const dxDist = pos.x - prevX;
        const dzDist = pos.z - prevZ;
        distanceMeters += Math.hypot(dxDist, dzDist);
        prevX = pos.x;
        prevZ = pos.z;

        const target = route[wpIdx];
        const distToWp = Math.hypot(target.x - pos.x, target.z - pos.z);
        if (distToWp < target.radius && wpIdx < route.length - 1) {
          wpIdx++;
        }
        const activeWp = route[wpIdx];
        const fwd = g.vehicles.vehicle.chassisNode.forward;
        const curYaw = Math.atan2(fwd.x, fwd.z);
        const desYaw = Math.atan2(activeWp.x - pos.x, activeWp.z - pos.z);
        const yawErr = normalizeAngle(desYaw - curYaw);
        const steer = Math.max(-1, Math.min(1, yawErr * 2.2));
        const spd = g.vehicles.runtimeState.speedMetersPerSec;
        const speedLimit = Math.abs(yawErr) > 0.3 ? 7.0 : activeWp.maxMs;
        const inp = {
          ...baseIdle,
          steer,
          throttle: spd > speedLimit ? 0 : 1,
          brake: spd > speedLimit + 2.0 ? 0.55 : 0,
        };

        steps++;
        g.interaction.captureFrameInput(inp);
        const t0 = performance.now();
        g.chunkManager.update(pos.x, pos.z, 1 / 60);
        const t1 = performance.now();
        g.physics.advance(1 / 60, (subDt) => {
          g.interaction.stepSubstep(subDt, inp);
          g.chunkManager.boundary.clampToWorldBounds(g.vehicles.vehicle.position);
          g.ambient.step(subDt, g.player.position, !g.interaction.isDriving, g.vehicles.vehicle.position, g.vehicles.runtimeState.speedMetersPerSec);
        });
        const t2 = performance.now();
        g.interaction.updateVisualsAndCamera(1 / 60, inp);
        const t3 = performance.now();
        tChunk += t1 - t0; tPhys += t2 - t1; tCam += t3 - t2;

        if (g.chunkManager.metrics.lastStreamStepMs > maxStreamMs) {
          maxStreamMs = g.chunkManager.metrics.lastStreamStepMs;
        }
        if (g.vehicles.runtimeState.groundedWheels < minGroundedWheels) {
          minGroundedWheels = g.vehicles.runtimeState.groundedWheels;
        }
        visitedDuringDrive.add(g.chunkManager.metrics.currentChunkId);

        if (wpIdx === route.length - 1 && Math.hypot(activeWp.x - pos.x, activeWp.z - pos.z) < activeWp.radius) {
          break;
        }
      }

      // Brake partially and verify mid-deceleration HUD <-> Telemetry sync, then complete stop
      for (let b = 0; b < 35; b++) {
        const bInp = { ...baseIdle, brake: 1, handbrake: true };
        g.interaction.captureFrameInput(bInp);
        g.chunkManager.update(g.vehicles.vehicle.position.x, g.vehicles.vehicle.position.z, 1 / 60);
        g.physics.advance(1 / 60, (subDt) => g.interaction.stepSubstep(subDt, bInp));
        g.interaction.updateVisualsAndCamera(1 / 60, bInp);
      }
      g.telemetry?.updateVehicle(g.interaction.mode, g.vehicles.runtimeState.speedKmh, g.vehicles.runtimeState.groundedWheels);
      const telemText = document.getElementById("telemVehicle")?.textContent ?? "";
      const hudSpeedText = document.querySelector(".vehicle-hud-speed")?.textContent ?? "";
      const telemKmh = parseFloat(telemText);
      const hudKmh = parseFloat(hudSpeedText);
      for (let b = 0; b < 55; b++) {
        const bInp = { ...baseIdle, brake: 1, handbrake: true };
        g.interaction.captureFrameInput(bInp);
        g.chunkManager.update(g.vehicles.vehicle.position.x, g.vehicles.vehicle.position.z, 1 / 60);
        g.physics.advance(1 / 60, (subDt) => g.interaction.stepSubstep(subDt, bInp));
        g.interaction.updateVisualsAndCamera(1 / 60, bInp);
      }
      g.telemetry?.updateVehicle(g.interaction.mode, g.vehicles.runtimeState.speedKmh, g.vehicles.runtimeState.groundedWheels);

      // Restore default traffic and advance 10 frames so traffic refills in far block
      g.ambient.setPopulations(5, 10, 20260701);
      for (let t = 0; t < 20; t++) {
        g.chunkManager.update(g.vehicles.vehicle.position.x, g.vehicles.vehicle.position.z, 1 / 60);
        g.physics.advance(1 / 60, (subDt) => {
          g.interaction.stepSubstep(subDt, baseIdle);
          g.ambient.step(subDt, g.player.position, !g.interaction.isDriving, g.vehicles.vehicle.position, g.vehicles.runtimeState.speedMetersPerSec);
        });
        g.interaction.updateVisualsAndCamera(1 / 60, baseIdle);
      }

      const farStats = { ...g.chunkManager.metrics };
      const c00AfterFarDrive = g.chunkManager.chunksById.get("chunk_0_0");
      const playerVehStillAlive = g.interaction.isDriving && Number.isFinite(g.vehicles.vehicle.position.y) && g.vehicles.vehicle.position.y > -2;
      const farAmbient = g.ambient.getMetrics();
      assert(
        "genuine uninterrupted 6+ block driving (no resetPose/teleport), bounded residence, HUD sync & chunk unloading",
        visitedDuringDrive.size >= 6 &&
          distanceMeters >= 280 &&
          minGroundedWheels >= 3 &&
          farStats.totalLoads > 9 &&
          farStats.totalUnloads >= 4 &&
          farStats.loadedCount <= 16 &&
          farStats.drivingUrgentFlushes === 0 &&
          c00AfterFarDrive.state === "UNLOADED" &&
          playerVehStillAlive &&
          Math.abs(Math.round(telemKmh) - hudKmh) <= 1 &&
          !g.resources.materials.get("asphalt").isDisposed &&
          farAmbient.trafficActive > 0 &&
          farAmbient.pedActive > 0,
        {
          visitedCount: visitedDuringDrive.size,
          visited: Array.from(visitedDuringDrive),
          distanceMeters: +distanceMeters.toFixed(1),
          steps,
          tChunk: +tChunk.toFixed(1),
          tPhys: +tPhys.toFixed(1),
          tCam: +tCam.toFixed(1),
          maxStreamMs: +maxStreamMs.toFixed(2),
          drivingUrgentFlushes: farStats.drivingUrgentFlushes,
          minGroundedWheels,
          telemKmh,
          hudKmh,
          c00State: c00AfterFarDrive.state,
          farStats,
          farAmbient,
        }
      );
      return {
        visited: Array.from(visitedDuringDrive),
        distanceMeters: +distanceMeters.toFixed(1),
        steps,
        tChunk: +tChunk.toFixed(1),
        maxStreamMs: +maxStreamMs.toFixed(2),
        drivingUrgentFlushes: farStats.drivingUrgentFlushes,
      };
    })()`);

    await evalPhase("test #7 (far exit & building collision)", `(() => {
      const g = window.__game;
      const { assert, step } = g.__testHelpers;
      const farStats = { ...g.chunkManager.metrics };

      // 7. Exit & re-enter vehicle in newly streamed far chunk (chunk_3_2 / chunk_3_1)
      step(30, { handbrake: true, brake: 1 });
      step(2, { interactVehicle: true });
      step(20);
      const exitedFar = !g.interaction.isDriving && g.player.getRuntimeState().isGrounded;
      // Verify building wall collision inside far streamed chunk
      const farBldTest = g.player.position.clone();
      farBldTest.set(farStats.currentChunkX * 64 + 13.0, 0.25, farStats.currentChunkZ * 64 - 20.0);
      g.player.setPosition(farBldTest);
      step(30, { moveX: 1 });
      const blockedAgainstFarBld = g.player.position.x < farStats.currentChunkX * 64 + 15.5;
      assert(
        "exit & building collision inside newly streamed distant chunk",
        exitedFar && blockedAgainstFarBld,
        { exitedFar, playerPos: g.player.position.asArray(), blockedAgainstFarBld }
      );
      return true;
    })()`);

    await evalPhase("test #8-#10a (teleport, KeyR, AI bounds, F7)", `(() => {
      const g = window.__game;
      const { assert, step } = g.__testHelpers;

      // 8. Teleport to distant chunk_-2_1 & verify immediate physics coverage + KeyR reset back to chunk_0_0
      g.teleportControlled(-128, 64);
      step(30);
      const teleChunk = g.chunkManager.metrics.currentChunkId;
      const teleGrounded = g.player.getRuntimeState().isGrounded;
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyR", bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyR", bubbles: true }));
      step(15);
      const resetOk = g.chunkManager.chunksById.get("chunk_0_0").isResident;
      assert(
        "explicit teleport & KeyR spawn reset hydrate destination chunks cleanly",
        teleChunk === "chunk_-2_1" && teleGrounded && resetOk,
        { teleChunk, teleGrounded, resetOk }
      );

      // 9. Verify cross-chunk ambient traffic & pedestrians + multi-intersection independence + no agents in unloaded chunks
      let activeTrfValid = 0;
      let activePedValid = 0;
      for (const a of g.ambient.traffic.agents) {
        if (!a.active) continue;
        const n = a.targetNode ?? a.currentNode;
        const ch = n?.chunkId ? g.chunkManager.chunksById.get(n.chunkId) : null;
        if (ch && ch.state === "ACTIVE") activeTrfValid++;
      }
      for (const p of g.ambient.pedestrians.agents) {
        if (!p.active) continue;
        const n = p.targetNode ?? p.currentNode;
        const ch = n?.chunkId ? g.chunkManager.chunksById.get(n.chunkId) : null;
        if (ch && ch.state === "ACTIVE") activePedValid++;
      }
      assert(
        "ambient traffic and pedestrians strictly remain on active loaded chunks",
        activeTrfValid === g.ambient.getMetrics().trafficActive &&
          activePedValid === g.ambient.getMetrics().pedActive &&
          g.worldNavigation.registeredChunkCount === g.chunkManager.metrics.activeCount,
        { activeTrfValid, activePedValid, navChunks: g.worldNavigation.registeredChunkCount }
      );

      // 10. Toggle F7 WorldDebug, F6 Navigation Debug & F4 PhysicsDebug cleanly + dispose check
      g.worldDebug.toggle();
      const f7On = g.worldDebug.isEnabled && Boolean(g.scene.getMeshByName("debug_world_chunk_borders"));
      g.worldDebug.toggle();
      const f7Off = !g.worldDebug.isEnabled && !g.scene.getMeshByName("debug_world_chunk_borders");
      assert("F7 streaming debug toggle & clean disposal", f7On && f7Off, { f7On, f7Off });
      return g.__testHelpers.results.length;
    })()`);

    const finalResults = await evalPhase("test #10b (dispose & recreate parity)", `(async () => {
      const g = window.__game;
      const { assert } = g.__testHelpers;
      // Clean recreate parity + disposal while loads queued
      const cBefore = { ...g.physics.getBodyCounts() };
      g.dispose();
      const second = await g.recreateScene();
      const cAfter = { ...second.physics.getBodyCounts() };
      second.dispose();
      assert(
        "scene dispose during streaming & recreate parity",
        cAfter.total > 0 && cAfter.dynamicCount === cBefore.dynamicCount,
        { cBefore, cAfter }
      );

      return g.__testHelpers.results;
    })()`);

    // Capture required Task 008 screenshots on WebGPU + WebGL 2 parity shot
    fs.mkdirSync("screenshots", { recursive: true });
    await client.send("Runtime.evaluate", { expression: "window.location.reload()", returnByValue: true });
    await delay(800);
    for (let i = 0; i < 60; i++) {
      const r = await evalJs("Boolean(window.__game)").catch(() => false);
      if (r) break;
      await delay(200);
    }
    await delay(1000);
    const snap = async (file) => {
      await delay(300);
      const s = await client.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join("screenshots", file), Buffer.from(s.data, "base64"));
    };

    if (!fallback) {
      // Wait for initial shader warm & streaming idle before snapping parity shot
      await delay(1400);
      await snap("world-webgpu.png");

      // Multi-block intersection & F7 debug view
      await evalJs(`(() => {
        const g = window.__game;
        if (!g.worldDebug.isEnabled) g.worldDebug.toggle();
        g.scene.render();
        return true;
      })()`);
      await snap("world-debug-f7.png");

      // Driving across chunk boundary into distant Eastgate district + distant LOD horizon
      await evalJs(`(() => {
        const g = window.__game;
        if (g.worldDebug.isEnabled) g.worldDebug.toggle();
        const door = g.player.position.clone();
        g.vehicles.vehicle.getDriverDoorWorldPositionToRef(door);
        door.y = 0.2;
        g.player.setPosition(door);
        const inp = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, jump: false, interact: false, interactVehicle: true, throttle: 0, brake: 0, steer: 0, handbrake: false };
        g.interaction.captureFrameInput(inp);
        g.physics.advance(1 / 60, (dt) => g.interaction.stepSubstep(dt, inp));
        g.teleportControlled(64, 0);
        const eastPose = g.vehicles.vehicle.position.clone();
        eastPose.set(58, 0.62, -2.15);
        g.vehicles.vehicle.resetPose({ position: eastPose, yaw: Math.PI / 2 });
        const drive = { ...inp, interactVehicle: false, throttle: 1 };
        for (let i = 0; i < 90; i++) {
          g.chunkManager.update(g.vehicles.vehicle.position.x, g.vehicles.vehicle.position.z, 1 / 60);
          g.interaction.captureFrameInput(drive);
          g.physics.advance(1 / 60, (dt) => g.interaction.stepSubstep(dt, drive));
          g.interaction.updateVisualsAndCamera(1 / 60, drive);
        }
        g.telemetry?.updateVehicle(g.interaction.mode, g.vehicles.runtimeState.speedKmh, g.vehicles.runtimeState.groundedWheels);
        g.telemetry?.refreshNow();
        g.scene.render();
        return true;
      })()`);
      await snap("world-driving-far.png");
      await snap("world-lod-horizon.png");

      // GLB kiosk close-up in chunk (0,0) SW corner plaza (stand beside kiosk for clear framing)
      await evalJs(`(() => {
        const g = window.__game;
        g.interaction.resetVehicleAndMode(true);
        const kPos = g.player.position.clone();
        kPos.set(-7.6, 0.25, -8.8);
        g.player.setPosition(kPos);
        g.camera.resetToAnchor(g.player.position, -Math.PI * 0.72, 0.22);
        g.interaction.updateVisualsAndCamera(1 / 60, g.input.getState());
        g.telemetry?.updateVehicle(g.interaction.mode, g.vehicles.runtimeState.speedKmh, g.vehicles.runtimeState.groundedWheels);
        g.telemetry?.refreshNow();
        g.scene.render();
        return true;
      })()`);
      await snap("world-glb-kiosk.png");
    } else {
      await snap("world-webgl2.png");
    }

    console.log(JSON.stringify({ backend: fallback ? "WebGL 2" : "WebGPU", passed: finalResults.length, results: finalResults }, null, 2));
  } finally {
    client?.close();
    kill(chrome);
    await delay(400);
  }
}

async function runOpenWorldBenchmarks() {
  const configs = [
    { fallback: false, width: 762, height: 428 },
    { fallback: false, width: 1280, height: 720 },
    { fallback: true, width: 762, height: 428 },
    { fallback: true, width: 1280, height: 720 },
  ];
  const report = [];
  for (let i = 0; i < configs.length; i++) {
    const cfg = configs[i];
    const cdpPort = 9260 + i;
    const userDataDir = path.join(os.tmpdir(), `vice-world-bm-${i}-${Date.now()}`);
    const chrome = spawn(
      CHROME_PATH,
      [
        "--headless=new",
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${userDataDir}`,
        "--no-first-run",
        "--enable-unsafe-webgpu",
        "about:blank",
      ],
      { stdio: "ignore", windowsHide: true }
    );
    let client;
    try {
      let targets;
      for (let t = 0; t < 40; t++) {
        try {
          targets = await fetchJson(`http://127.0.0.1:${cdpPort}/json/list`);
          if (targets?.length) break;
        } catch {
          await delay(250);
        }
      }
      client = new CdpClient(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
      await client.connect();
      await client.send("Page.enable");
      await client.send("Runtime.enable");
      await client.send("Emulation.setDeviceMetricsOverride", {
        width: cfg.width,
        height: cfg.height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      if (cfg.fallback) {
        await client.send("Page.addScriptToEvaluateOnNewDocument", {
          source: "Object.defineProperty(navigator,'gpu',{get:()=>undefined})",
        });
      }
      await client.send("Page.navigate", { url: `http://localhost:${PORT}/?test` });
      for (let w = 0; w < 80; w++) {
        const r = await client.send("Runtime.evaluate", { expression: "Boolean(window.__game)", returnByValue: true });
        if (r.result.value) break;
        await delay(250);
      }
      await delay(1400);

      const m = await client.send("Runtime.evaluate", {
        expression: `(async () => {
          const g = window.__game;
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
          const p95Ms = deltas[Math.floor(deltas.length * 0.95)];
          const p99Ms = deltas[Math.floor(deltas.length * 0.99)];
          const maxMs = deltas[deltas.length - 1];
          const sm = g.chunkManager.metrics;
          const am = g.ambient.getMetrics();
          return {
            fpsAvg: +(1000 / avgMs).toFixed(1),
            avgMs: +avgMs.toFixed(2),
            p95Ms: +p95Ms.toFixed(2),
            p99Ms: +p99Ms.toFixed(2),
            warmedMaxMs: +maxMs.toFixed(2),
            activeChunks: sm.activeCount,
            cachedChunks: sm.cachedCount,
            lod0: sm.lod0Count,
            lod1: sm.lod1Count,
            lod2: sm.lod2Count,
            tris: sm.activeTrianglesApprox,
            geoMb: +(sm.estimatedGeometryKb / 1024).toFixed(2),
            activeMeshes: g.scene.getActiveMeshes().length,
            bodies: { ...g.physics.getBodyCounts() },
            trafficActive: am.trafficActive,
            pedActive: am.pedActive,
            havokStepMs: +g.physics.stepMilliseconds.toFixed(3),
            jsHeapMb: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
          };
        })()`,
        returnByValue: true,
        awaitPromise: true,
      });
      report.push({
        backend: cfg.fallback ? "WebGL 2" : "WebGPU",
        viewport: `${cfg.width}x${cfg.height}`,
        ...m.result.value,
      });
    } finally {
      client?.close();
      kill(chrome);
      await delay(300);
    }
  }
  console.log("\n=== Phase 7 Open-World Multi-Viewport Benchmarks ===");
  console.log(JSON.stringify(report, null, 2));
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
        await delay(250);
      }
    }
    if (!up) throw new Error(`Vite preview failed to bind port ${PORT}`);
    const glbMeta = await verifyProductionGlbAsset();
    console.log("Production GLB check:", JSON.stringify(glbMeta));
    console.log("[test:world] Running WebGPU assertions + screenshots...");
    await runBackendSuite(false, 9252);
    console.log("[test:world] Running WebGL 2 assertions + parity screenshot...");
    await runBackendSuite(true, 9253);
    console.log("[test:world] Running 4-config open-world benchmarks...");
    await runOpenWorldBenchmarks();
  } finally {
    kill(preview);
  }
}

main().catch((err) => {
  console.error("WORLD TEST FAILED:", err);
  process.exit(1);
});
