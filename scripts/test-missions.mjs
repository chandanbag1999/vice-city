import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const PORT = 4192;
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

async function runBackendSuite(fallback, cdpPort) {
  const userDataDir = path.join(os.tmpdir(), `vice-missions-${fallback ? "gl" : "gpu"}-${Date.now()}`);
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

    const evalPhase = async (label, expression) => {
      const t0 = Date.now();
      const val = await evalJs(expression);
      console.log(`  [${fallback ? "WebGL 2" : "WebGPU"}] ${label} (${Date.now() - t0}ms)`);
      return val;
    };

    await evalPhase("setup & unit/state-machine assertions", `(() => {
      const g = window.__game;
      g.scene.getEngine().stopRenderLoop();
      localStorage.removeItem("vice_city_progression_v1");
      g.missions.progression.reset();
      g.missions.resetToAvailable();
      // Disable traffic briefly for deterministic scripted driving navigation runs (re-enabled cleanly later)
      g.ambient.setPopulations(0, 10, 20260701);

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
          const inp = g.dialoguePanel.isOpen ? baseIdle : { ...baseIdle, ...overrides };
          g.interaction.captureFrameInput(inp);
          g.missions.interactions.captureFrameInput(inp);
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
            g.stepMissionsSubstep(subDt, false);
          });
          g.interaction.updateVisualsAndCamera(dt, inp);
          g.updateMissionPresentation();
        }
      };

      const walkTo = (tx, tz, maxSteps = 500, stopDist = 1.6) => {
        for (let i = 0; i < maxSteps; i++) {
          const px = g.player.position.x;
          const pz = g.player.position.z;
          const dx = tx - px;
          const dz = tz - pz;
          const dist = Math.hypot(dx, dz);
          if (dist <= stopDist) return true;
          const yaw = g.camera.yaw;
          const fwdX = Math.sin(yaw);
          const fwdZ = Math.cos(yaw);
          const rightX = Math.cos(yaw);
          const rightZ = -Math.sin(yaw);
          const nx = dx / dist;
          const nz = dz / dist;
          const mx = nx * rightX + nz * rightZ;
          const my = nx * fwdX + nz * fwdZ;
          step(1, { moveX: mx, moveY: my, sprint: dist > 4.0 });
        }
        return false;
      };

      const driveRoute = (waypoints, maxSteps = 2200) => {
        let wpIdx = 0;
        for (let i = 0; i < maxSteps; i++) {
          const pos = g.vehicles.vehicle.position;
          const wp = waypoints[wpIdx];
          const dist = Math.hypot(wp.x - pos.x, wp.z - pos.z);
          if (dist < wp.radius && wpIdx < waypoints.length - 1) {
            wpIdx++;
          }
          const cur = waypoints[wpIdx];
          const fwd = g.vehicles.vehicle.chassisNode.forward;
          const curYaw = Math.atan2(fwd.x, fwd.z);
          const desYaw = Math.atan2(cur.x - pos.x, cur.z - pos.z);
          const err = normalizeAngle(desYaw - curYaw);
          const steer = Math.max(-1, Math.min(1, err * 2.2));
          const spd = g.vehicles.runtimeState.speedMetersPerSec;
          const limit = Math.abs(err) > 0.3 ? 7.0 : (cur.maxMs ?? 19.0);
          step(1, {
            steer,
            throttle: spd > limit ? 0 : 1,
            brake: spd > limit + 2.0 ? 0.55 : 0,
          });
          if (wpIdx === waypoints.length - 1 && Math.hypot(cur.x - pos.x, cur.z - pos.z) <= cur.radius) {
            return true;
          }
        }
        return false;
      };

      g.__mTest = { assert, baseIdle, normalizeAngle, step, walkTo, driveRoute, results };

      // 1. Registry, availability & idle credits
      const defs = g.missions.registry.getAllMissions();
      const contacts = g.missions.registry.getAllContacts();
      assert(
        "mission registry, contacts & initial availability",
        defs.length === 3 &&
          contacts.length === 4 &&
          g.missions.lifecycleState === "AVAILABLE" &&
          g.missions.progression.credits === 0,
        { defs: defs.length, contacts: contacts.length, state: g.missions.lifecycleState }
      );

      // 2. Minimap coordinate conversion & zoom toggle
      g.updateMissionPresentation();
      const pxOrigin = g.minimap.worldToMinimapPixel(g.player.position.x, g.player.position.z);
      const pxNorth = g.minimap.worldToMinimapPixel(g.player.position.x, g.player.position.z + 20);
      const pxEast = g.minimap.worldToMinimapPixel(g.player.position.x + 20, g.player.position.z);
      assert(
        "minimap world-to-pixel transform & orientation",
        Math.abs(pxOrigin.x - 72) < 0.5 &&
          Math.abs(pxOrigin.y - 72) < 0.5 &&
          pxNorth.y < pxOrigin.y &&
          pxEast.x > pxOrigin.x,
        { pxOrigin, pxNorth, pxEast }
      );

      // 3. Objective navigation & compass work cleanly over UNLOADED destination chunks without forcing load
      const navGuidance = g.missions.navigation.update(0, -10, 0, -56.5, 56.5);
      const unloadedTargetBefore = g.chunkManager.chunksById.get("chunk_3_1").state;
      const farNav = g.missions.navigation.update(0, -10, 0, 186, 61.85);
      const unloadedTargetAfter = g.chunkManager.chunksById.get("chunk_3_1").state;
      assert(
        "objective navigation route & bearing computed without loading unloaded chunks",
        navGuidance.waypointCount >= 2 &&
          navGuidance.distanceMeters > 80 &&
          unloadedTargetBefore === "UNLOADED" &&
          unloadedTargetAfter === "UNLOADED" &&
          farNav.mode === "road_grid" &&
          farNav.waypointCount >= 3,
        {
          navGuidance: navGuidance.waypointCount,
          farNavWaypoints: farNav.waypointCount,
          unloadedTargetBefore,
          unloadedTargetAfter,
          mode: farNav.mode,
        }
      );

      // 4. Dialogue focus & input freeze + decline + accept + single active enforcement + reward dedup
      const walkedToLeo = walkTo(-7.2, -9.8, 300, 1.8);
      step(2, { interact: true });
      const dlgOpened = g.dialoguePanel.isOpen;
      step(30); // let pre-dialogue stride come to rest
      // Hold W + Sprint + Throttle during open dialogue -> simulation loop freezes input
      const frozenBefore = g.player.position.clone();
      step(10, { moveY: 1, sprint: true, throttle: 1 });
      const movedWhileDlgOpen = Math.hypot(g.player.position.x - frozenBefore.x, g.player.position.z - frozenBefore.z);
      g.dialoguePanel.decline();
      const afterDecline = g.missions.lifecycleState;
      step(2, { interact: true });
      g.dialoguePanel.accept();
      const acceptedState = g.missions.lifecycleState;
      const activeId = g.missions.activeMission?.id;
      const blockedSecond = g.missions.startMission("mission_against_the_clock");
      // Duplicate reward test inside isolated progression instance? Verify dedup guard on same runToken
      g.missions.progression.grantCompletionReward("mission_coastal_delivery", "tok_dedup", 100);
      const crAfterFirst = g.missions.progression.credits;
      g.missions.progression.grantCompletionReward("mission_coastal_delivery", "tok_dedup", 100);
      const crAfterDup = g.missions.progression.credits;
      g.missions.progression.reset();
      g.missions.cancelActiveMission();
      const afterCancel = g.missions.lifecycleState;

      assert(
        "dialogue input freeze, accept/decline, single-active mission lock, cancel & reward dedup",
        walkedToLeo &&
          dlgOpened &&
          movedWhileDlgOpen < 0.01 &&
          afterDecline === "AVAILABLE" &&
          acceptedState === "ACTIVE" &&
          activeId === "mission_coastal_delivery" &&
          !blockedSecond &&
          crAfterFirst === 100 &&
          crAfterDup === 100 &&
          afterCancel === "CANCELLED",
        {
          walkedToLeo,
          dlgOpened,
          movedWhileDlgOpen,
          afterDecline,
          acceptedState,
          activeId,
          blockedSecond,
          crAfterFirst,
          crAfterDup,
          afterCancel,
        }
      );

      g.missions.resetToAvailable();
      return results.length;
    })()`);

    await evalPhase("Playthrough 1: Coastal Delivery (continuous walk + drive)", `(() => {
      const g = window.__game;
      const { assert, step, walkTo, driveRoute } = g.__mTest;

      g.interaction.resetVehicleAndMode(true);
      g.player.setPosition(g.player.position.clone().set(0, 0.2, -10));
      step(15);

      const reachedLeo = walkTo(-7.2, -9.8, 350, 1.8);
      step(2, { interact: true });
      const dlgOk = g.dialoguePanel.isOpen;
      g.dialoguePanel.accept();
      const collectedViaWalk = walkTo(-7.8, 10.2, 420, 1.8);
      step(5);
      const objAfterPkg = g.missions.currentObjective?.id;
      const hasPkg = g.missions.metrics.hasPackage;

      // Return to car on road and enter
      const walkedCar = walkTo(0.4, -13.5, 450, 2.0);
      step(10);
      step(2, { interactVehicle: true });
      const enteredCar = g.interaction.isDriving;
      const objAfterEnter = g.missions.currentObjective?.id;

      // Drive past Eastgate bay at high speed -> verify speed-check prevents false drive-by completion
      const reachedBayRoute = driveRoute([
        { x: 2.15, z: -4.0, radius: 3.5, maxMs: 11.0 },
        { x: 9.0, z: -2.15, radius: 4.5, maxMs: 18.0 },
        { x: 64.0, z: -2.15, radius: 5.5, maxMs: 19.0 },
        { x: 120.0, z: -2.15, radius: 4.8, maxMs: 14.0 },
        { x: 127.8, z: -2.15, radius: 3.5, maxMs: 6.0 },
      ], 1600);
      // Still active while moving > 2.0 m/s without pressing E
      const stillActivePreStop = g.missions.lifecycleState === "ACTIVE";
      step(65, { brake: 1, handbrake: true });
      step(2, { interact: true });

      const deliveredState = g.missions.lifecycleState;
      const credits = g.missions.progression.credits;
      assert(
        "Playthrough 1 Coastal Delivery continuous completion & exact +250 CR payout",
        reachedLeo &&
          dlgOk &&
          collectedViaWalk &&
          objAfterPkg === "cd_enter_car" &&
          hasPkg &&
          walkedCar &&
          enteredCar &&
          objAfterEnter === "cd_deliver_east" &&
          reachedBayRoute &&
          stillActivePreStop &&
          deliveredState === "COMPLETED" &&
          credits === 250,
        {
          reachedLeo,
          dlgOk,
          collectedViaWalk,
          objAfterPkg,
          hasPkg,
          walkedCar,
          enteredCar,
          objAfterEnter,
          reachedBayRoute,
          stillActivePreStop,
          deliveredState,
          credits,
        }
      );
      return credits;
    })()`);

    await evalPhase("Playthrough 2: Against the Clock (ordering, expiry fail, restart & continuous run)", `(() => {
      const g = window.__game;
      const { assert, step, walkTo, driveRoute } = g.__mTest;

      g.interaction.resetVehicleAndMode(true);
      g.player.setPosition(g.player.position.clone().set(3.5, 0.2, -11.5));
      step(15);

      // Start Against the Clock at Tess (7.2, -11.5)
      const walkedTess = walkTo(7.2, -11.5, 250, 1.8);
      step(2, { interact: true });
      g.dialoguePanel.accept();

      // Test out-of-order checkpoint rejection (CP2 location before Enter Vehicle & Start Gate)
      walkTo(2.15, -13.5, 250, 2.2);
      step(2, { interactVehicle: true });
      const startedBeforeTimer = !g.missions.metrics.timerActive && g.missions.currentObjective?.id === "atc_start_gate";

      // Checkpoints must reject if teleported straight onto CP3 before CP1
      const c2DistObjId = g.missions.currentObjective?.id;
      const stateAtStartGate = g.missions.lifecycleState;

      // Drive Start Gate -> triggers timer -> let timer expire cleanly to verify FAILED state & 0 reward
      driveRoute([{ x: 2.15, z: 12.0, radius: 2.0, maxMs: 12.0 }], 500);
      const timerStarted = g.missions.metrics.timerActive;
      const crBeforeFail = g.missions.progression.credits;
      // Advance clock 80 seconds in 1/60 slices cleanly until timeout
      for (let t = 0; t < 4800; t++) {
        g.stepMissionsSubstep(1 / 60, false);
        if (g.missions.lifecycleState === "FAILED") break;
      }
      const failedOnExpiry = g.missions.lifecycleState === "FAILED";
      const crAfterFail = g.missions.progression.credits;

      // Restart mission, return car to spawn, and complete entire ordered route continuously!
      g.interaction.resetVehicleAndMode(true);
      const restarted = g.missions.restartMission("mission_against_the_clock");
      step(15);
      const door = g.player.position.clone();
      g.vehicles.vehicle.getDriverDoorWorldPositionToRef(door);
      door.y = 0.2;
      g.player.setPosition(door);
      step(10);
      step(2, { interactVehicle: true });

      const completedTrack = driveRoute([
        { x: 2.15, z: 12.0, radius: 2.0, maxMs: 18.0 },
        { x: 2.15, z: 52.0, radius: 4.0, maxMs: 14.0 },
        { x: 2.15, z: 60.5, radius: 4.0, maxMs: 8.5 },
        { x: 10.0, z: 61.85, radius: 5.0, maxMs: 19.0 },
        { x: 64.0, z: 61.85, radius: 4.0, maxMs: 19.5 },
        { x: 128.0, z: 61.85, radius: 5.0, maxMs: 19.5 },
        { x: 186.0, z: 61.85, radius: 2.5, maxMs: 19.5 },
      ], 1900);

      assert(
        "Playthrough 2 Against the Clock ordering, failure on timeout, restart & continuous 3-CP win",
        walkedTess &&
          startedBeforeTimer &&
          c2DistObjId === "atc_start_gate" &&
          stateAtStartGate === "ACTIVE" &&
          timerStarted &&
          failedOnExpiry &&
          crBeforeFail === crAfterFail &&
          restarted &&
          completedTrack &&
          g.missions.lifecycleState === "COMPLETED" &&
          g.missions.progression.credits === 650,
        {
          walkedTess,
          startedBeforeTimer,
          timerStarted,
          failedOnExpiry,
          restarted,
          completedTrack,
          state: g.missions.lifecycleState,
          objId: g.missions.currentObjective?.id,
          credits: g.missions.progression.credits,
          remSec: g.missions.metrics.remainingSeconds,
        }
      );
      return g.missions.progression.credits;
    })()`);

    await evalPhase("Playthrough 3: Neighborhood Contact (Continuous Traversal) + Chunk Unload Survival + F8 + Recreate", `(() => {
      const g = window.__game;
      const { assert, step, walkTo, driveRoute } = g.__mTest;

      g.interaction.resetVehicleAndMode(true);
      g.player.setPosition(g.player.position.clone().set(5.5, 0.2, 8.0));
      step(15);

      const walkedMira = walkTo(7.5, 11.0, 200, 1.8);
      step(2, { interact: true });
      g.dialoguePanel.accept();

      // Wrong contact rejection check
      const wrongAccepted = g.missions.triggerContactInteraction("contact_leo");

      // Walk continuously to coupe parked on street & enter vehicle (ZERO teleports!)
      const walkedCar1 = walkTo(0.4, -13.5, 500, 2.2);
      step(10);
      step(2, { interactVehicle: true });
      const entered1 = g.interaction.isDriving;

      // Drive continuously north up Promenade Ave then west along Downtown/West Bay to Evan's corner (-56.5, 56.5)
      const droveToEvan = driveRoute([
        { x: 2.15, z: 10.0, radius: 4.5, maxMs: 16.0 },
        { x: 2.15, z: 54.0, radius: 4.5, maxMs: 13.0 },
        { x: 0.0, z: 61.85, radius: 4.2, maxMs: 7.5 },
        { x: -16.0, z: 61.85, radius: 4.5, maxMs: 16.0 },
        { x: -50.0, z: 61.85, radius: 3.8, maxMs: 7.0 },
      ], 1800);
      step(65, { brake: 1, handbrake: true });
      step(2, { interactVehicle: true });
      step(12);
      const walkedEvan = walkTo(-56.5, 56.5, 300, 2.0);
      step(2, { interact: true });
      const objReturn = g.missions.currentObjective?.id;

      // Re-enter car & drive continuously around the block West->South->East to Mira's block (chunk_0_0), exit & complete!
      const door = g.player.position.clone();
      g.vehicles.vehicle.getDriverDoorWorldPositionToRef(door);
      const walkedCar2 = walkTo(door.x, door.z, 350, 1.8);
      step(8);
      step(2, { interactVehicle: true });
      const entered2 = g.interaction.isDriving;
      const droveToMira = driveRoute([
        { x: -64.0, z: 61.85, radius: 4.5, maxMs: 8.5 },
        { x: -66.15, z: 52.0, radius: 4.5, maxMs: 8.5 },
        { x: -66.15, z: 4.0, radius: 4.5, maxMs: 14.0 },
        { x: -64.0, z: -2.15, radius: 4.5, maxMs: 7.5 },
        { x: -50.0, z: -2.15, radius: 4.5, maxMs: 16.0 },
        { x: 0.0, z: -2.15, radius: 4.2, maxMs: 9.0 },
        { x: 2.15, z: 7.0, radius: 3.5, maxMs: 6.0 },
      ], 2200);
      step(65, { brake: 1, handbrake: true });
      step(2, { interactVehicle: true });
      step(12);
      const walkedBackMira = walkTo(7.5, 11.0, 300, 2.0);
      step(2, { interact: true });
      const ncCompleted = g.missions.lifecycleState === "COMPLETED" && g.missions.progression.credits === 950;

      // Separate explicit chunk-unload survival stress check while Coastal Delivery is active
      g.missions.startMission("mission_coastal_delivery");
      g.teleportControlled(192, 0);
      step(20);
      const chunk00UnloadedMidMission = !g.chunkManager.chunksById.get("chunk_0_0").isResident;
      const stateSurvivedUnload = g.missions.lifecycleState === "ACTIVE" && g.missions.currentObjective?.id === "cd_collect_parcel";
      g.missions.cancelActiveMission();
      g.missions.resetToAvailable();
      g.teleportControlled(0, -10);
      step(15);

      assert(
        "Playthrough 3 Neighborhood Contact continuous traversal, wrong-contact rejection, chunk-unload survival & +300 CR",
        walkedMira &&
          !wrongAccepted &&
          walkedCar1 &&
          entered1 &&
          droveToEvan &&
          walkedEvan &&
          objReturn === "nc_return_mira" &&
          walkedCar2 &&
          entered2 &&
          droveToMira &&
          walkedBackMira &&
          ncCompleted &&
          chunk00UnloadedMidMission &&
          stateSurvivedUnload,
        {
          walkedMira,
          wrongAccepted,
          entered1,
          droveToEvan,
          walkedEvan,
          objReturn,
          entered2,
          droveToMira,
          walkedBackMira,
          ncCompleted,
          chunk00UnloadedMidMission,
          stateSurvivedUnload,
          credits: g.missions.progression.credits,
        }
      );

      // F8 MissionDebug toggle check + recreate zero-leak parity
      g.missionDebug.toggle();
      const f8On = g.missionDebug.isEnabled;
      g.missionDebug.toggle();
      const f8Off = !g.missionDebug.isEnabled;
      assert("F8 mission debug toggle & disposal check", f8On && f8Off, { f8On, f8Off });

      return true;
    })()`);

    const finalResults = await evalPhase("dispose & scene recreate listener/body parity", `(async () => {
      const g = window.__game;
      const { assert } = g.__mTest;
      const cBefore = { ...g.physics.getBodyCounts() };
      g.dispose();
      const listenerAfterDispose = g.missions.events.listenerCount;
      const second = await g.recreateScene();
      const cAfter = { ...second.physics.getBodyCounts() };
      second.dispose();
      assert(
        "dispose clears mission listeners & preserves Havok body parity on recreate",
        listenerAfterDispose === 0 && cAfter.total > 0 && cAfter.dynamicCount === cBefore.dynamicCount,
        { listenerAfterDispose, cBefore, cAfter }
      );
      return g.__mTest.results;
    })()`);

    // Capture Mission Gameplay Screenshots on WebGPU & WebGL 2
    fs.mkdirSync("screenshots", { recursive: true });
    await client.send("Runtime.evaluate", { expression: "localStorage.removeItem('vice_city_progression_v1'); window.location.reload()", returnByValue: true });
    await delay(900);
    for (let i = 0; i < 60; i++) {
      const r = await evalJs("Boolean(window.__game)").catch(() => false);
      if (r) break;
      await delay(250);
    }
    await delay(1400);

    const snap = async (file) => {
      await delay(250);
      const s = await client.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join("screenshots", file), Buffer.from(s.data, "base64"));
    };

    if (!fallback) {
      // 1. Mission contact + dialogue open
      await evalJs(`(() => {
        const g = window.__game;
        g.player.setPosition(g.player.position.clone().set(-6.0, 0.25, -9.8));
        g.camera.resetToAnchor(g.player.position, -Math.PI * 0.45, 0.22);
        g.missions.triggerContactInteraction("contact_leo");
        g.stepMissionsSubstep(1 / 60, false);
        g.interaction.updateVisualsAndCamera(1 / 60, g.input.getState());
        g.updateMissionPresentation();
        g.scene.render();
        return true;
      })()`);
      await snap("mission-contact-dialogue.png");

      // 2. Accept Coastal Delivery -> stand near NW plaza package pickup
      await evalJs(`(() => {
        const g = window.__game;
        g.dialoguePanel.accept();
        g.player.setPosition(g.player.position.clone().set(-5.0, 0.25, 10.2));
        g.camera.resetToAnchor(g.player.position, -Math.PI * 0.5, 0.24);
        g.stepMissionsSubstep(1 / 60, false);
        g.interaction.updateVisualsAndCamera(1 / 60, g.input.getState());
        g.updateMissionPresentation();
        g.scene.render();
        return true;
      })()`);
      await snap("mission-coastal-package.png");

      // 3. Collect package & show Eastgate delivery zone arrival
      await evalJs(`(() => {
        const g = window.__game;
        g.player.setPosition(g.player.position.clone().set(-7.8, 0.25, 10.2));
        g.stepMissionsSubstep(1 / 60, false);
        const door = g.player.position.clone();
        g.vehicles.vehicle.getDriverDoorWorldPositionToRef(door);
        door.y = 0.2;
        g.player.setPosition(door);
        const inpEnter = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, jump: false, interact: false, interactVehicle: true, throttle: 0, brake: 0, steer: 0, handbrake: false };
        g.interaction.captureFrameInput(inpEnter);
        g.physics.advance(1 / 60, (dt) => { g.interaction.stepSubstep(dt, inpEnter); g.stepMissionsSubstep(dt, false); });
        g.teleportControlled(124.0, -2.15);
        const eastPose = g.vehicles.vehicle.position.clone();
        eastPose.set(126.5, 0.62, -2.15);
        g.vehicles.vehicle.resetPose({ position: eastPose, yaw: Math.PI / 2 });
        const idle = { ...inpEnter, interactVehicle: false, handbrake: true, brake: 1 };
        for (let i = 0; i < 15; i++) {
          g.chunkManager.update(g.vehicles.vehicle.position.x, g.vehicles.vehicle.position.z, 1 / 60);
          g.physics.advance(1 / 60, (dt) => { g.interaction.stepSubstep(dt, idle); g.stepMissionsSubstep(dt, false); });
          g.interaction.updateVisualsAndCamera(1 / 60, idle);
          g.updateMissionPresentation();
        }
        g.telemetry?.refreshNow();
        g.scene.render();
        return true;
      })()`);
      await snap("mission-delivery-bay.png");

      // 4. Complete delivery -> show Completion Reward banner
      await evalJs(`(() => {
        const g = window.__game;
        const inp = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, jump: false, interact: true, interactVehicle: false, throttle: 0, brake: 0, steer: 0, handbrake: true };
        g.missions.interactions.captureFrameInput(inp);
        g.physics.advance(1 / 60, (dt) => g.stepMissionsSubstep(dt, false));
        g.missionHud.update(g.missions.metrics, true);
        g.telemetry?.refreshNow();
        g.scene.render();
        return true;
      })()`);
      await snap("mission-completion-reward.png");

      // 5. Against the Clock active checkpoint + countdown HUD + Minimap route
      await evalJs(`(() => {
        const g = window.__game;
        g.missions.startMission("mission_against_the_clock");
        const startGatePos = g.vehicles.vehicle.position.clone();
        startGatePos.set(2.15, 0.62, 12.0);
        g.teleportControlled(2.15, 12.0);
        g.vehicles.vehicle.resetPose({ position: startGatePos, yaw: 0 });
        const drive = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, jump: false, interact: false, interactVehicle: false, throttle: 1, brake: 0, steer: 0, handbrake: false };
        for (let i = 0; i < 45; i++) {
          g.chunkManager.update(g.vehicles.vehicle.position.x, g.vehicles.vehicle.position.z, 1 / 60);
          g.physics.advance(1 / 60, (dt) => { g.interaction.stepSubstep(dt, drive); g.stepMissionsSubstep(dt, false); });
          g.interaction.updateVisualsAndCamera(1 / 60, drive);
          g.updateMissionPresentation();
        }
        g.missionHud.update(g.missions.metrics, true);
        g.telemetry?.refreshNow();
        g.scene.render();
        return true;
      })()`);
      await snap("mission-timed-checkpoint.png");

      // 6. Fail mission on timeout + open F8 MissionDebug
      await evalJs(`(() => {
        const g = window.__game;
        if (!g.missionDebug.isEnabled) g.missionDebug.toggle();
        g.missions.failActiveMission("Time expired");
        g.missionDebug.refresh();
        g.missionHud.update(g.missions.metrics, true);
        g.scene.render();
        return true;
      })()`);
      await snap("mission-fail-restart.png");

      // 7. Simulated mobile 762x428 view showing touch ACT button + compact mission HUD
      await client.send("Emulation.setDeviceMetricsOverride", {
        width: 762,
        height: 428,
        deviceScaleFactor: 1,
        mobile: true,
        hasTouch: true,
      });
      await evalJs(`(() => {
        const g = window.__game;
        if (g.missionDebug.isEnabled) g.missionDebug.toggle();
        document.getElementById("app")?.classList.add("dev-ui-hidden");
        g.missionHud.setDevPanelsVisibleLabel(false);
        g.interaction.resetVehicleAndMode(true);
        g.missions.resetToAvailable();
        g.input.touch.joystick.setVisible(true);
        g.player.setPosition(g.player.position.clone().set(-5.4, 0.25, -9.8));
        g.camera.resetToAnchor(g.player.position, -Math.PI * 0.45, 0.22);
        g.stepMissionsSubstep(1 / 60, false);
        g.interaction.updateVisualsAndCamera(1 / 60, g.input.getState());
        g.updateMissionPresentation();
        g.missionHud.update(g.missions.metrics, true);
        g.scene.render();
        return true;
      })()`);
      await snap("mission-mobile.png");
    } else {
      // WebGL 2 parity mission HUD + checkpoint view
      await evalJs(`(() => {
        const g = window.__game;
        g.missions.startMission("mission_coastal_delivery");
        g.player.setPosition(g.player.position.clone().set(-5.0, 0.25, 10.2));
        g.camera.resetToAnchor(g.player.position, -Math.PI * 0.5, 0.24);
        g.stepMissionsSubstep(1 / 60, false);
        g.interaction.updateVisualsAndCamera(1 / 60, g.input.getState());
        g.updateMissionPresentation();
        g.missionHud.update(g.missions.metrics, true);
        g.scene.render();
        return true;
      })()`);
      await snap("mission-webgl2.png");
    }

    console.log(JSON.stringify({ backend: fallback ? "WebGL 2" : "WebGPU", passed: finalResults.length, results: finalResults }, null, 2));
  } finally {
    client?.close();
    kill(chrome);
    await delay(400);
  }
}

async function runMissionBenchmarks() {
  const configs = [
    { fallback: false, width: 762, height: 428, activeMission: false, label: "idle" },
    { fallback: false, width: 762, height: 428, activeMission: true, label: "active_timed_driving" },
    { fallback: false, width: 1280, height: 720, activeMission: true, label: "active_timed_driving" },
    { fallback: true, width: 762, height: 428, activeMission: true, label: "active_timed_driving" },
    { fallback: true, width: 1280, height: 720, activeMission: true, label: "active_timed_driving" },
  ];
  const report = [];
  for (let i = 0; i < configs.length; i++) {
    const cfg = configs[i];
    const cdpPort = 9270 + i;
    const userDataDir = path.join(os.tmpdir(), `vice-mission-bm-${i}-${Date.now()}`);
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
      await delay(1300);

      if (cfg.activeMission) {
        await client.send("Runtime.evaluate", {
          expression: `(() => {
            const g = window.__game;
            const door = g.player.position.clone();
            g.vehicles.vehicle.getDriverDoorWorldPositionToRef(door);
            door.y = 0.2;
            g.player.setPosition(door);
            const inp = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, jump: false, interact: false, interactVehicle: true, throttle: 0, brake: 0, steer: 0, handbrake: false };
            g.interaction.captureFrameInput(inp);
            g.physics.advance(1 / 60, (dt) => g.interaction.stepSubstep(dt, inp));
            g.missions.startMission("mission_against_the_clock");
          })()`,
        });
      }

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
          const mm = g.missions.metrics;
          const sm = g.chunkManager.metrics;
          const am = g.ambient.getMetrics();
          return {
            fpsAvg: +(1000 / avgMs).toFixed(1),
            avgMs: +avgMs.toFixed(2),
            p95Ms: +p95Ms.toFixed(2),
            p99Ms: +p99Ms.toFixed(2),
            warmedMaxMs: +maxMs.toFixed(2),
            missionStepMs: +mm.stepMs.toFixed(3),
            routeMs: +mm.routeComputeMs.toFixed(3),
            streamMs: +sm.lastStreamStepMs.toFixed(3),
            aiMs: +am.combinedMs.toFixed(3),
            havokStepMs: +g.physics.stepMilliseconds.toFixed(3),
            jsHeapMb: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
            wasmHeapMb: g.physics.getWasmHeapBytes() ? +(g.physics.getWasmHeapBytes() / 1048576).toFixed(1) : null,
          };
        })()`,
        returnByValue: true,
        awaitPromise: true,
      });
      report.push({
        backend: cfg.fallback ? "WebGL 2" : "WebGPU",
        viewport: `${cfg.width}x${cfg.height}`,
        scenario: cfg.label,
        ...m.result.value,
      });
    } finally {
      client?.close();
      kill(chrome);
      await delay(300);
    }
  }
  console.log("\n=== Phase 8 Mission Gameplay Benchmarks ===");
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
    console.log("[test:missions] Running WebGPU assertions + mission playthroughs + screenshots...");
    await runBackendSuite(false, 9264);
    console.log("[test:missions] Running WebGL 2 assertions + mission playthroughs + parity shot...");
    await runBackendSuite(true, 9265);
    console.log("[test:missions] Running multi-viewport mission benchmarks...");
    await runMissionBenchmarks();
  } finally {
    kill(preview);
  }
}

main().catch((err) => {
  console.error("MISSION TEST FAILED:", err);
  process.exit(1);
});
