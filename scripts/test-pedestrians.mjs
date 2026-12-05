import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const PORT = 4178;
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
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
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
  try {
    proc?.kill();
  } catch {}
}

async function runBackendSuite(fallback, cdpPort) {
  const userDataDir = path.join(os.tmpdir(), `vice-peds-${fallback ? "gl" : "gpu"}-${Date.now()}`);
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
    await client.send("Page.navigate", { url: `http://localhost:${PORT}/?test&world=district` });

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
    await delay(800);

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

    const results = await evalJs(`(async () => {
      const g = window.__game;
      const results = [];
      const assert = (name, cond, data) => {
        if (!cond) throw new Error(name + ": " + JSON.stringify(data));
        results.push({ name, data });
      };
      const v = (x, y, z) => {
        const p = g.player.position.clone();
        p.set(x, y, z);
        return p;
      };
      const baseIdle = {
        moveX: 0,
        moveY: 0,
        lookX: 0,
        lookY: 0,
        sprint: false,
        jump: false,
        interact: false,
        interactVehicle: false,
        throttle: 0,
        brake: 0,
        steer: 0,
        handbrake: false,
      };
      const step = (n, overrides = {}, dt = 1 / 60) => {
        for (let i = 0; i < n; i++) {
          const inp = { ...baseIdle, ...overrides };
          g.interaction.captureFrameInput(inp);
          g.physics.advance(dt, (subDt) => {
            g.interaction.stepSubstep(subDt, inp);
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

      assert("backend", g.backend === "${fallback ? "WebGL 2" : "WebGPU"}", g.backend);

      // 1. Sidewalk graph validation (connected, clear of buildings/trees/lamps/planters)
      const swReport = g.ambient.sidewalkGraph.validate();
      assert(
        "sidewalk graph valid",
        swReport.valid && swReport.nodeCount >= 18 && swReport.spawnCount >= 10,
        swReport
      );

      // 2. Default pedestrian spawn & walk along sidewalks with state diversity
      g.ambient.setPopulations(4, 10, 2026);
      const peds = g.ambient.pedestrians;
      const activePeds = peds.agents.filter((a) => a.active);
      assert(
        "default pedestrian spawn population",
        activePeds.length === 10 && peds.pool.slots.length === 24,
        { active: activePeds.length, capacity: peds.pool.slots.length }
      );

      const initialPositions = activePeds.map((a) => a.position.clone());
      const statesSeen = new Set();
      let strayedIntoMainRoadOutsideCrosswalk = 0;
      for (let f = 0; f < 600; f++) {
        step(1);
        for (const a of peds.agents) {
          if (!a.active) continue;
          statesSeen.add(a.state);
          const p = a.position;
          if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
            throw new Error("Non-finite pedestrian coordinates for " + a.slot.id);
          }
          // Non-crossing pedestrians must stay off central main road [-4.25, +4.25]
          if (a.state !== "CROSSING" && a.activeCrosswalkId === null && Math.abs(p.x) < 4.25) {
            strayedIntoMainRoadOutsideCrosswalk++;
          }
        }
      }
      const totalStepsCompleted = activePeds.reduce((sum, a) => sum + a.completedSteps, 0);
      const movedCount = activePeds.filter((a, idx) =>
        Math.hypot(a.position.x - initialPositions[idx].x, a.position.z - initialPositions[idx].z) > 1.5
      ).length;

      assert(
        "pedestrians follow sidewalks, switch destinations & stay off traffic lanes",
        movedCount >= 8 &&
          totalStepsCompleted >= 6 &&
          statesSeen.has("WALKING") &&
          strayedIntoMainRoadOutsideCrosswalk === 0,
        {
          movedCount,
          totalStepsCompleted,
          statesSeen: Array.from(statesSeen),
          strayedIntoMainRoadOutsideCrosswalk,
        }
      );

      // 3. Crosswalk waiting when vehicle occupies crossing & safe crossing + traffic yielding when clear
      g.ambient.setPopulations(0, 0);
      const p = peds.agents[0];
      p.resetRuntime();
      p.active = true;
      const entryNode = g.ambient.sidewalkGraph.getNode("sw_w_cw_s");
      const midCwNode = g.ambient.sidewalkGraph.getNode("cw_s_mid");
      p.currentNode = entryNode;
      p.targetNode = midCwNode;
      p.position.copyFrom(entryNode.position);
      p.baseSpeed = 1.4;
      p.yaw = Math.PI / 2;
      p.state = "WALKING";
      peds.pool.activateSlot(p.slot, p.position, p.yaw);

      // Place player vehicle directly on south crosswalk -> pedestrian waits on sidewalk
      g.vehicles.vehicle.resetPose({ position: v(0, 0.62, 2.5), yaw: 0 });
      step(30);
      assert(
        "pedestrian waits at occupied crosswalk",
        p.state === "WAITING_AT_CROSSWALK" && p.position.x < -4.5,
        { state: p.state, x: p.position.x, z: p.position.z }
      );

      // Clear player vehicle -> pedestrian enters CROSSING and claims crosswalk occupancy
      g.vehicles.vehicle.resetPose({ position: v(2.1, 0.62, -18.0), yaw: 0 });
      step(60);
      const crossingState = p.state;
      const cwClaimed = g.ambient.intersection.hasPedestrianInCrosswalk("CROSSWALK_SOUTH");
      // Meanwhile approach north traffic car to stop_south -> must yield while pedestrian crosses!
      const trf = g.ambient.traffic;
      const yieldCar = trf.agents[0];
      yieldCar.resetRuntime();
      yieldCar.active = true;
      yieldCar.currentNode = g.ambient.roadGraph.getNode("av_n_pre_park");
      yieldCar.targetNode = g.ambient.roadGraph.getNode("av_n_stop");
      yieldCar.position.set(2.15, 0, -4.0);
      yieldCar.yaw = 0;
      yieldCar.speed = 6.0;
      trf.pool.activateSlot(yieldCar.slot, yieldCar.position, yieldCar.yaw);

      step(45);
      const carWaiting = yieldCar.position.z < 1.0 && yieldCar.speed < 1.0;

      // Finish crossing onto east sidewalk -> crosswalk clears & pedestrian resumes WALKING
      step(240);
      const cwCleared = !g.ambient.intersection.hasPedestrianInCrosswalk("CROSSWALK_SOUTH");
      assert(
        "crosswalk safe crossing, vehicle yielding & clean release",
        crossingState === "CROSSING" && cwClaimed && carWaiting && cwCleared && p.position.x > 4.2,
        { crossingState, cwClaimed, carWaiting, cwCleared, pedX: p.position.x, pedState: p.state }
      );

      // 4. Local crowd separation & player-pedestrian collision avoidance
      g.ambient.setPopulations(0, 20, 404);
      step(180);
      let overlappingPairs = 0;
      const act20 = peds.agents.filter((a) => a.active);
      for (let i = 0; i < act20.length; i++) {
        for (let j = i + 1; j < act20.length; j++) {
          const d = Math.hypot(
            act20[i].position.x - act20[j].position.x,
            act20[i].position.z - act20[j].position.z
          );
          if (d < 0.35) overlappingPairs++;
        }
      }
      assert("20-pedestrian local separation avoids excessive overlapping", act20.length === 20 && overlappingPairs === 0, {
        active: act20.length,
        overlappingPairs,
      });

      // Player walks up to NPC -> Havok NPC capsule blocks/slides player instead of walking cleanly through center
      const targetPed = act20[0];
      g.player.setPosition(v(targetPed.position.x, targetPed.position.y, targetPed.position.z - 1.5));
      step(20);
      const distBefore = Math.hypot(g.player.position.x - targetPed.position.x, g.player.position.z - targetPed.position.z);
      step(60, { moveY: 1 });
      const finalMinDist = Math.hypot(g.player.position.x - targetPed.position.x, g.player.position.z - targetPed.position.z);
      assert("player collides/avoids NPC capsule cleanly", distBefore > 0.5 && finalMinDist >= 0.35, {
        distBefore,
        finalMinDist,
      });

      // 5. Pool recycling / scalability parity (0 <-> 10 <-> 20 <-> 0; active-only Havok bodies!)
      const preBodyTotal = g.physics.getBodyCounts().total;
      g.ambient.setPopulations(10, 20, 99);
      step(60);
      const peakMetrics = { ...g.ambient.getMetrics() };
      const peakBodyTotal = g.physics.getBodyCounts().total;
      g.ambient.setPopulations(0, 0);
      step(5);
      const zeroMetrics = { ...g.ambient.getMetrics() };
      const postBodyTotal = g.physics.getBodyCounts().total;
      assert(
        "benchmark pool scaling & zero dormant ambient Havok bodies",
        peakMetrics.trafficActive === 10 &&
          peakMetrics.pedActive === 20 &&
          zeroMetrics.trafficActive === 0 &&
          zeroMetrics.pedActive === 0 &&
          postBodyTotal === 63 &&
          peakBodyTotal === 63 + 30,
        { peakMetrics, zeroMetrics, preBodyTotal, peakBodyTotal, postBodyTotal }
      );

      // Restore default populations and check full scene dispose/recreate parity
      g.ambient.setPopulations(5, 10, 20260701);
      step(5);
      const countsBeforeRecreate = { ...g.physics.getBodyCounts() };
      g.dispose();
      const second = await g.recreateScene();
      const secondCounts = { ...second.physics.getBodyCounts() };
      second.dispose();
      assert(
        "repeated scene disposal restores exact Havok body count",
        secondCounts.total === countsBeforeRecreate.total &&
          secondCounts.staticCount === countsBeforeRecreate.staticCount &&
          secondCounts.animatedCount === countsBeforeRecreate.animatedCount,
        { countsBeforeRecreate, secondCounts }
      );

      return results;
    })()`);

    console.log(JSON.stringify({ backend: fallback ? "WebGL 2" : "WebGPU", passed: results.length, results }, null, 2));
  } finally {
    client?.close();
    kill(chrome);
    await delay(400);
  }
}

async function runBenchmarksAndScreenshots(fallback, width, height, cdpPort, captureShots) {
  const userDataDir = path.join(os.tmpdir(), `vice-bench-${fallback ? "gl" : "gpu"}-${width}-${Date.now()}`);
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
    await client.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    if (fallback) {
      await client.send("Page.addScriptToEvaluateOnNewDocument", {
        source: "Object.defineProperty(navigator,'gpu',{get:()=>undefined})",
      });
    }
    await client.send("Page.navigate", { url: `http://localhost:${PORT}/?test&world=district` });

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
    await delay(1000);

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

    const configs = [
      { label: "baseline_0_0", trf: 0, ped: 0 },
      { label: "default_5_10", trf: 5, ped: 10 },
      { label: "bench_10_20", trf: 10, ped: 20 },
    ];

    const report = [];
    for (const cfg of configs) {
      await evalJs(`(() => {
        window.__game.ambient.setPopulations(${cfg.trf}, ${cfg.ped}, 2026);
        return true;
      })()`);
      // Warmup 1200ms then sample real render loop for 2500ms
      await delay(1200);
      const metrics = await evalJs(`(async () => {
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
        const maxMs = deltas[deltas.length - 1];
        const am = g.ambient.getMetrics();
        const bodies = g.physics.getBodyCounts();
        const memMb = performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null;
        return {
          fpsAvg: +(1000 / avgMs).toFixed(1),
          avgFrameMs: +avgMs.toFixed(2),
          p95FrameMs: +p95Ms.toFixed(2),
          warmedMaxMs: +maxMs.toFixed(2),
          trafficActive: am.trafficActive,
          pedActive: am.pedActive,
          trafficMs: +am.trafficMs.toFixed(3),
          pedMs: +am.pedMs.toFixed(3),
          combinedAiMs: +am.combinedMs.toFixed(3),
          havokStepMs: +g.physics.stepMilliseconds.toFixed(3),
          totalSubstepMs: +g.physics.totalSubstepMilliseconds.toFixed(3),
          activeMeshes: g.scene.getActiveMeshes().length,
          bodies: { ...bodies },
          jsHeapMb: memMb,
        };
      })()`);
      report.push({
        backend: fallback ? "WebGL 2" : "WebGPU",
        viewport: `${width}x${height}`,
        config: cfg.label,
        ...metrics,
      });
    }

    if (captureShots) {
      fs.mkdirSync("screenshots", { recursive: true });
      const snap = async (filename) => {
        await delay(300);
        const shot = await client.send("Page.captureScreenshot", { format: "png" });
        const out = `screenshots/${filename}`;
        fs.writeFileSync(out, Buffer.from(shot.data, "base64"));
        console.log(`Captured ${out}`);
      };

      if (!fallback) {
        // 1. Normal ambient 5/10 gameplay + WebGPU view
        await evalJs(`(() => {
          const g = window.__game;
          g.ambient.setPopulations(5, 10, 2026);
          g.interaction.resetVehicleAndMode(true);
          g.camera.resetToAnchor(g.player.position, 0.12, 0.25);
          for (let i = 0; i < 60; i++) {
            const idle = g.input.getState();
            g.physics.advance(1 / 60, (dt) => {
              g.interaction.stepSubstep(dt, idle);
              g.ambient.step(dt, g.player.position, true, g.vehicles.vehicle.position, 0);
            });
            g.interaction.updateVisualsAndCamera(1 / 60, idle);
          }
          g.scene.render();
          return true;
        })()`);
        await snap("ambient-normal.png");
        await snap("ambient-webgpu.png");

        // 2. Populated West Sidewalk with multiple pedestrian variations + player walking alongside
        await evalJs(`(() => {
          const g = window.__game;
          const p = g.player.position.clone();
          p.set(-5.8, 0.2, 6.0);
          g.player.setPosition(p);
          g.camera.resetToAnchor(g.player.position, 0.25, 0.25);
          const peds = g.ambient.pedestrians;
          // Bring 3 varied pedestrians nearby on west sidewalk cleanly
          const coords = [[-6.1, 10.0], [-5.4, 13.0], [-6.2, 16.5]];
          for (let i = 0; i < 3; i++) {
            const a = peds.agents[i];
            a.active = true;
            a.position.set(coords[i][0], 0.18, coords[i][1]);
            a.yaw = Math.PI;
            peds.pool.activateSlot(a.slot, a.position, a.yaw);
          }
          g.scene.render();
          return true;
        })()`);
        await snap("ambient-pedestrians.png");
        await snap("ambient-player-sidewalk.png");

        // 3. Crosswalk crossing + traffic yielding at south crosswalk + queued intersection view
        await evalJs(`(() => {
          const g = window.__game;
          const peds = g.ambient.pedestrians;
          const trf = g.ambient.traffic;
          // Park the player vehicle clear of the northbound lane so it never overlaps staged c0
          const parkedPos = g.player.position.clone();
          parkedPos.set(-2.15, 0.62, -16.0);
          g.vehicles.vehicle.resetPose({ position: parkedPos, yaw: Math.PI });

          const p0 = peds.agents[0];
          p0.active = true;
          p0.activeCrosswalkId = "CROSSWALK_SOUTH";
          p0.state = "CROSSING";
          p0.position.set(0.2, 0.0, 2.5);
          p0.yaw = Math.PI / 2;
          peds.pool.activateSlot(p0.slot, p0.position, p0.yaw);
          g.ambient.intersection.markPedestrianInCrosswalk("CROSSWALK_SOUTH", p0.slot.id);

          const c0 = trf.agents[0];
          c0.active = true;
          c0.position.set(2.15, 0.0, -1.6);
          c0.yaw = 0;
          c0.speed = 0;
          c0.state = "WAITING_INTERSECTION";
          trf.pool.activateSlot(c0.slot, c0.position, c0.yaw);

          const c1 = trf.agents[1];
          c1.active = true;
          c1.position.set(8.6, 0.0, 10.0);
          c1.yaw = -Math.PI / 2;
          c1.speed = 0;
          c1.state = "WAITING_INTERSECTION";
          trf.pool.activateSlot(c1.slot, c1.position, c1.yaw);

          const camPos = g.player.position.clone();
          camPos.set(-3.5, 0.2, -7.0);
          g.player.setPosition(camPos);
          g.camera.resetToAnchor(g.player.position, 0.35, 0.38);
          for (let i = 0; i < 4; i++) {
            g.physics.advance(1 / 60, (dt) => g.interaction.stepSubstep(dt, g.input.getState()));
          }
          g.interaction.updateVisualsAndCamera(1 / 60, g.input.getState());
          g.scene.render();
          return true;
        })()`);
        await snap("ambient-crosswalk.png");
        await snap("ambient-intersection-wait.png");

        // 4. Player driving alongside ambient traffic
        await evalJs(`(() => {
          const g = window.__game;
          g.ambient.setPopulations(5, 10, 2026);
          g.interaction.resetVehicleAndMode(true);
          const dPos = g.player.position.clone();
          dPos.set(0.75, 0.2, -3.85);
          g.player.setPosition(dPos);
          const enter = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, jump: false, interact: false, interactVehicle: true, throttle: 0, brake: 0, steer: 0, handbrake: false };
          g.interaction.captureFrameInput(enter);
          g.physics.advance(1 / 60, (dt) => g.interaction.stepSubstep(dt, enter));
          const drive = { ...enter, interactVehicle: false, throttle: 1 };
          for (let i = 0; i < 70; i++) {
            g.interaction.captureFrameInput(drive);
            g.physics.advance(1 / 60, (dt) => {
              g.interaction.stepSubstep(dt, drive);
              g.ambient.step(dt, g.player.position, false, g.vehicles.vehicle.position, g.vehicles.runtimeState.speedMetersPerSec);
            });
            g.interaction.updateVisualsAndCamera(1 / 60, drive);
          }
          g.scene.render();
          return true;
        })()`);
        await snap("ambient-player-driving.png");

        // 5. F6 Navigation Graph & AI Query Debug Visualization
        await evalJs(`(() => {
          const g = window.__game;
          if (!g.ambientDebug.isEnabled) g.ambientDebug.toggle();
          g.scene.render();
          return g.ambientDebug.isEnabled;
        })()`);
        await snap("ambient-debug-f6.png");

        // 6. 10-vehicle / 20-pedestrian stress configuration shot
        await evalJs(`(() => {
          const g = window.__game;
          if (g.ambientDebug.isEnabled) g.ambientDebug.toggle();
          g.ambient.setPopulations(10, 20, 2026);
          g.interaction.resetVehicleAndMode(true);
          g.camera.resetToAnchor(g.player.position, 0.1, 0.3);
          for (let i = 0; i < 60; i++) {
            const idle = g.input.getState();
            g.physics.advance(1 / 60, (dt) => {
              g.interaction.stepSubstep(dt, idle);
              g.ambient.step(dt, g.player.position, true, g.vehicles.vehicle.position, 0);
            });
            g.interaction.updateVisualsAndCamera(1 / 60, idle);
          }
          g.scene.render();
          return true;
        })()`);
        await snap("ambient-benchmark-10-20.png");
      } else {
        // WebGL 2 populated gameplay shot
        await evalJs(`(() => {
          const g = window.__game;
          g.ambient.setPopulations(5, 10, 2026);
          g.interaction.resetVehicleAndMode(true);
          g.camera.resetToAnchor(g.player.position, 0.12, 0.25);
          for (let i = 0; i < 60; i++) {
            const idle = g.input.getState();
            g.physics.advance(1 / 60, (dt) => {
              g.interaction.stepSubstep(dt, idle);
              g.ambient.step(dt, g.player.position, true, g.vehicles.vehicle.position, 0);
            });
            g.interaction.updateVisualsAndCamera(1 / 60, idle);
          }
          g.scene.render();
          return g.backend;
        })()`);
        await snap("ambient-webgl2.png");
      }
    }

    await evalJs("window.__game.cleanup(); true");
    return report;
  } finally {
    client?.close();
    kill(chrome);
    await delay(300);
  }
}

const preview = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "preview", "--port", String(PORT), "--strictPort"],
  { stdio: "ignore", windowsHide: true }
);

try {
  await delay(1500);
  await runBackendSuite(false, 9253);
  await runBackendSuite(true, 9254);

  const benchmarks = [
    ...(await runBenchmarksAndScreenshots(false, 762, 428, 9255, false)),
    ...(await runBenchmarksAndScreenshots(false, 1280, 720, 9256, true)),
    ...(await runBenchmarksAndScreenshots(true, 762, 428, 9257, false)),
    ...(await runBenchmarksAndScreenshots(true, 1280, 720, 9258, true)),
  ];
  console.log("=== MULTI-CONFIGURATION BENCHMARKS (762x428 & 1280x720, WebGPU & WebGL 2) ===");
  console.log(JSON.stringify(benchmarks, null, 2));
} finally {
  kill(preview);
}
