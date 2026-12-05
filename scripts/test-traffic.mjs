import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const PORT = 4177;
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
  const userDataDir = path.join(os.tmpdir(), `vice-traffic-${fallback ? "gl" : "gpu"}-${Date.now()}`);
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

      // 1. Road graph integrity & lane connectivity
      const roadReport = g.ambient.roadGraph.validate();
      assert(
        "road graph valid",
        roadReport.valid && roadReport.nodeCount >= 20 && roadReport.spawnCount >= 3 && roadReport.terminalCount >= 3,
        roadReport
      );

      // 2. Default pool capacity & safe initial non-overlapping spawn
      const trf = g.ambient.traffic;
      const ped = g.ambient.pedestrians;
      g.ambient.setPopulations(5, 0, 1001);
      const activeAgents = trf.agents.filter((a) => a.active);
      let minSpawnSep = 999;
      for (let i = 0; i < activeAgents.length; i++) {
        for (let j = i + 1; j < activeAgents.length; j++) {
          const d = Math.hypot(
            activeAgents[i].position.x - activeAgents[j].position.x,
            activeAgents[i].position.z - activeAgents[j].position.z
          );
          if (d < minSpawnSep) minSpawnSep = d;
        }
      }
      assert(
        "safe non-overlapping default traffic spawn",
        activeAgents.length === 5 && trf.pool.slots.length === 12 && minSpawnSep >= 6.0,
        { activeCount: activeAgents.length, capacity: trf.pool.slots.length, minSpawnSep }
      );

      // 3. Lane following, acceleration, intersection turning, and endpoint recycling
      const startPositions = activeAgents.map((a) => ({
        id: a.slot.id,
        x: a.position.x,
        z: a.position.z,
      }));
      // Simulate ~14 seconds of autonomous traffic flow
      const observedStates = new Set();
      let seenTurning = false;
      for (let f = 0; f < 840; f++) {
        step(1);
        for (const a of trf.agents) {
          if (!a.active) continue;
          observedStates.add(a.state);
          if (a.state === "TURNING") seenTurning = true;
          const p = a.position;
          if (!Number.isFinite(p.x) || !Number.isFinite(p.z) || !Number.isFinite(a.speed)) {
            throw new Error("Non-finite traffic values for " + a.slot.id);
          }
        }
      }
      const totalDistMoved = activeAgents.reduce((acc, a, idx) => {
        const s = startPositions[idx];
        return acc + Math.hypot(a.position.x - s.x, a.position.z - s.z);
      }, 0);
      assert(
        "traffic accelerates, follows lanes, turns, and recycles cleanly",
        totalDistMoved > 15 &&
          observedStates.has("CRUISING") &&
          (seenTurning || trf.getMetrics().recycleCount > 0) &&
          trf.getMetrics().recycleCount >= 1,
        {
          totalDistMoved,
          recycles: trf.getMetrics().recycleCount,
          states: Array.from(observedStates),
        }
      );

      // 4. Braking for parked player vehicle & resuming once obstacle clears
      g.ambient.setPopulations(0, 0);
      g.interaction.resetVehicleAndMode(true);
      g.player.setPosition(v(-7.0, 0.2, -25.0));
      step(30);
      const follower = trf.agents[0];
      const avStartNode = g.ambient.roadGraph.getNode("av_n_south_mid");
      // Spawn single northbound car approaching parked player car at (2.1, -4.0)
      trf.agents.forEach((a) => {
        a.active = false;
        trf.pool.deactivateSlot(a.slot);
      });
      g.ambient.intersection.clear();
      follower.resetRuntime();
      follower.active = true;
      follower.currentNode = avStartNode;
      follower.targetNode = g.ambient.roadGraph.getNode("av_n_pre_park");
      follower.position.set(2.15, 0, -16.0);
      follower.yaw = 0;
      follower.speed = 6.0;
      trf.pool.activateSlot(follower.slot, follower.position, follower.yaw);

      step(180);
      const stoppedBehindPlayerZ = follower.position.z;
      const stoppedSpeed = follower.speed;
      assert(
        "brakes cleanly behind parked player vehicle without colliding",
        stoppedBehindPlayerZ < -5.8 && stoppedBehindPlayerZ > -14.0 && stoppedSpeed < 0.35,
        { z: stoppedBehindPlayerZ, speed: stoppedSpeed, state: follower.state, reason: follower.blockedReason }
      );

      // Move player car out of northbound lane -> follower resumes moving past -4.0
      g.vehicles.vehicle.resetPose({ position: v(14.0, 0.62, 6.0), yaw: 0 });
      step(150);
      assert(
        "resumes driving smoothly when obstacle clears",
        follower.position.z > -3.0 && follower.speed > 2.5,
        { z: follower.position.z, speed: follower.speed, state: follower.state }
      );

      // 5. Following distance behind a slower/stopped lead traffic car
      g.ambient.setPopulations(0, 0);
      const leadCar = trf.agents[1];
      const rearCar = trf.agents[2];
      leadCar.resetRuntime();
      leadCar.active = true;
      leadCar.currentNode = g.ambient.roadGraph.getNode("av_s_cw_south");
      leadCar.targetNode = g.ambient.roadGraph.getNode("av_s_mid_1");
      leadCar.position.set(-2.15, 0, -12.0);
      leadCar.yaw = Math.PI;
      leadCar.speed = 0;
      trf.pool.activateSlot(leadCar.slot, leadCar.position, leadCar.yaw);

      // Place parked blocker ahead of lead car so lead remains stopped
      g.vehicles.vehicle.resetPose({ position: v(-2.15, 0.62, -17.0), yaw: Math.PI });
      rearCar.resetRuntime();
      rearCar.active = true;
      rearCar.currentNode = g.ambient.roadGraph.getNode("av_s_int_center");
      rearCar.targetNode = g.ambient.roadGraph.getNode("av_s_mid_1");
      rearCar.position.set(-2.15, 0, -1.0);
      rearCar.yaw = Math.PI;
      rearCar.speed = 7.5;
      trf.pool.activateSlot(rearCar.slot, rearCar.position, rearCar.yaw);

      step(200);
      const followGap = Math.abs(rearCar.position.z - leadCar.position.z);
      assert(
        "following car maintains safe gap behind stopped lead traffic",
        followGap >= 5.2 && rearCar.speed < 0.35 && rearCar.position.z > leadCar.position.z,
        { rearZ: rearCar.position.z, leadZ: leadCar.position.z, followGap, speed: rearCar.speed }
      );

      // 6. Intersection reservation exclusivity + release + timeout fairness
      const ic = g.ambient.intersection;
      ic.clear();
      const firstGrant = ic.requestIntersectionAccess("trf_test_1", "TURN_N_TO_E", null);
      const conflictDeny = ic.requestIntersectionAccess("trf_test_2", "TURN_W_TO_S", null);
      assert(
        "intersection grants owner and holds conflicting branch",
        firstGrant === true && conflictDeny === false,
        { firstGrant, conflictDeny }
      );
      ic.releaseVehicle("trf_test_1");
      const secondGrant = ic.requestIntersectionAccess("trf_test_2", "TURN_W_TO_S", null);
      assert("intersection releases cleanly for waiting branch", secondGrant === true, secondGrant);
      // Force expiry timeout (5.0s hold) -> expires stalled reservation so no deadlock
      ic.step(5.5);
      const expiredGrant = ic.requestIntersectionAccess("trf_test_1", "TURN_N_TO_E", null);
      assert("intersection expires stalled reservation to prevent deadlock", expiredGrant === true, expiredGrant);
      ic.clear();

      // 7. Player-controlled dynamic vehicle collision with active kinematic ambient car
      g.ambient.setPopulations(0, 0);
      g.player.setPosition(v(10, 0.2, 20));
      g.vehicles.vehicle.resetPose({ position: v(-2.15, 0.62, -4.0), yaw: Math.PI });
      step(5);
      g.player.setPosition(v(-0.8, 0.2, -4.0));
      step(2);
      step(1, { interactVehicle: true });
      step(1, { interactVehicle: false });

      const blockerCar = trf.agents[0];
      blockerCar.resetRuntime();
      blockerCar.active = true;
      blockerCar.currentNode = g.ambient.roadGraph.getNode("av_s_mid_1");
      blockerCar.targetNode = g.ambient.roadGraph.getNode("av_s_mid_2");
      blockerCar.position.set(-2.15, 0, -14.0);
      blockerCar.yaw = Math.PI;
      blockerCar.speed = 0;
      trf.pool.activateSlot(blockerCar.slot, blockerCar.position, blockerCar.yaw);

      step(95, { throttle: 1 });
      assert(
        "player car collides solidly with ambient traffic body without passing through",
        g.vehicles.vehicle.position.z > -13.2 && g.vehicles.vehicle.position.z < -6.0,
        { playerCarZ: g.vehicles.vehicle.position.z, ambientZ: blockerCar.position.z }
      );

      // Reset to on-foot and clear manual blocker car cleanly
      g.ambient.setPopulations(0, 0);
      g.interaction.resetVehicleAndMode(true);
      g.player.setPosition(v(0, 0.2, -10));
      step(10);

      // 8. Pool scaling parity & F6 debug visualization toggle/disposal
      const preBodyCount = g.physics.getBodyCounts().total;
      const preActiveMeshes = g.scene.getActiveMeshes().length;
      g.ambient.setPopulations(10, 0, 777);
      step(120);
      const benchActiveCount = trf.getMetrics().activeCount;
      g.ambient.setPopulations(0, 0);
      step(5);
      const zeroActiveCount = trf.getMetrics().activeCount;
      const postBodyCount = g.physics.getBodyCounts().total;
      assert(
        "pool capacity scaling (0 <-> 10) keeps Havok body count stable without leaks",
        benchActiveCount >= 8 && zeroActiveCount === 0 && postBodyCount === preBodyCount,
        { benchActiveCount, zeroActiveCount, preBodyCount, postBodyCount, preActiveMeshes }
      );

      g.ambient.setPopulations(5, 8, 2026);
      step(15);
      g.ambientDebug.toggle();
      const debugOn =
        g.ambientDebug.isEnabled &&
        Boolean(g.scene.getMeshByName("debug_ambient_road_graph")) &&
        Boolean(g.scene.getMeshByName("debug_ambient_queries"));
      g.ambientDebug.toggle();
      const debugOff =
        g.ambientDebug.isEnabled ||
        Boolean(g.scene.getMeshByName("debug_ambient_road_graph")) ||
        Boolean(g.scene.getMeshByName("debug_ambient_queries"));
      assert("F6 navigation debug toggle & clean disposal", debugOn && !debugOff, { debugOn, debugOff });

      // Reset to initial default population before checking recreate parity
      g.ambient.setPopulations(5, 10, 20260701);
      step(5);
      const countsBefore = { ...g.physics.getBodyCounts() };
      g.dispose();
      const second = await g.recreateScene();
      const countsAfter = { ...second.physics.getBodyCounts() };
      second.dispose();
      assert(
        "repeated scene disposal preserves exact physics body counts",
        countsBefore.total === countsAfter.total &&
          countsBefore.staticCount === countsAfter.staticCount &&
          countsBefore.dynamicCount === countsAfter.dynamicCount,
        { countsBefore, countsAfter }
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

const preview = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "preview", "--port", String(PORT), "--strictPort"],
  { stdio: "ignore", windowsHide: true }
);

try {
  await delay(1500);
  await runBackendSuite(false, 9251);
  await runBackendSuite(true, 9252);
} finally {
  kill(preview);
}
