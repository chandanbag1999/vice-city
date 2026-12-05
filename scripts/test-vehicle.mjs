import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const PORT = 4176;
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
  const userDataDir = path.join(os.tmpdir(), `vice-vehicle-${fallback ? "gl" : "gpu"}-${Date.now()}`);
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
    await client.send("Page.navigate", { url: `http://localhost:${PORT}/?test&ambient=0&world=district` });

    for (let i = 0; i < 60; i++) {
      const r = await client.send("Runtime.evaluate", {
        expression: "Boolean(window.__game)",
        returnByValue: true,
      });
      if (r.result.value) break;
      await delay(200);
    }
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
          g.physics.advance(dt, (subDt) => g.interaction.stepSubstep(subDt, inp));
          g.interaction.updateVisualsAndCamera(dt, inp);
        }
      };
      const resetAll = (px = 0, py = 0.2, pz = -10) => {
        g.interaction.resetVehicleAndMode(true);
        g.player.setPosition(v(px, py, pz));
        g.camera.resetToAnchor(g.player.position, 0, 0.28);
        step(90);
      };
      const enterAtDoor = (releaseInteract = true) => {
        resetAll(0.75, 0.2, -3.85);
        assert("canEnter nearby", g.interaction.canEnterNearbyVehicle === true, {
          canEnter: g.interaction.canEnterNearbyVehicle,
          dist: Math.hypot(g.player.position.x - g.vehicles.vehicle.position.x, g.player.position.z - g.vehicles.vehicle.position.z),
        });
        step(1, { interactVehicle: true });
        assert("entered DRIVING", g.interaction.mode === "DRIVING" && g.interaction.isDriving, g.interaction.mode);
        if (releaseInteract) {
          step(1, { interactVehicle: false });
        }
      };
      const assertFiniteVehicle = (label) => {
        const veh = g.vehicles.vehicle;
        const pos = veh.position;
        const vel = veh.body.getLinearVelocity();
        const finite =
          Number.isFinite(pos.x) &&
          Number.isFinite(pos.y) &&
          Number.isFinite(pos.z) &&
          Number.isFinite(vel.x) &&
          Number.isFinite(vel.y) &&
          Number.isFinite(vel.z) &&
          veh.wheelStates.every((w) => Number.isFinite(w.suspensionForce) && Number.isFinite(w.compression));
        if (!finite) throw new Error(label + " non-finite state");
      };

      assert("backend", g.backend === "${fallback ? "WebGL 2" : "WebGPU"}", g.backend);

      // 1. Spawn stability & 4/4 wheels grounded + 0.0 km/h parked speedometer check
      resetAll();
      const baseFootAnimated = g.physics.getBodyCounts().animatedCount;
      const startY = g.vehicles.vehicle.position.y;
      const startPos = g.vehicles.vehicle.position.clone();
      step(120);
      const afterIdleY = g.vehicles.vehicle.position.y;
      const idleDrift = Math.hypot(
        g.vehicles.vehicle.position.x - startPos.x,
        g.vehicles.vehicle.position.z - startPos.z
      );
      assert(
        "vehicle spawn & idle suspension",
        g.vehicles.runtimeState.groundedWheels === 4 &&
          Math.abs(afterIdleY - startY) < 0.08 &&
          idleDrift < 0.15 &&
          g.vehicles.runtimeState.speedKmh === 0,
        {
          grounded: g.vehicles.runtimeState.groundedWheels,
          startY,
          afterIdleY,
          idleDrift,
          speedKmh: g.vehicles.runtimeState.speedKmh,
        }
      );

      // 2. Entry rejected when far away
      resetAll(0, 0.2, -10);
      assert("entry rejected out of range", g.interaction.canEnterNearbyVehicle === false, g.interaction.canEnterNearbyVehicle);
      step(1, { interactVehicle: true });
      assert("mode stays ON_FOOT out of range", g.interaction.mode === "ON_FOOT", g.interaction.mode);

      // 3. Entry at door disables character capsule in Havok
      enterAtDoor(false);
      const drivingCounts = g.physics.getBodyCounts();
      assert(
        "driving removes character collider",
        g.player.isCollisionActive === false &&
          g.player.character.rootNode.isEnabled() === false &&
          drivingCounts.animatedCount === baseFootAnimated - 1,
        { isCollisionActive: g.player.isCollisionActive, baseFootAnimated, counts: { ...drivingCounts } }
      );

      // 4. Held F edge-trigger does not immediately exit
      step(10, { interactVehicle: true });
      assert("held F edge trigger stays DRIVING", g.interaction.mode === "DRIVING", g.interaction.mode);
      step(2, { interactVehicle: false });

      // 5. Forward acceleration along +Z
      const z0 = g.vehicles.vehicle.position.z;
      step(150, { throttle: 1 });
      const speedForward = g.vehicles.runtimeState.forwardSpeed;
      const z1 = g.vehicles.vehicle.position.z;
      assert("forward acceleration", z1 - z0 > 12 && speedForward > 10, { dz: z1 - z0, speedForward });

      // 6. High-speed exit rejection (> 2.5 m/s)
      step(1, { interactVehicle: true, throttle: 1 });
      const speedBanner = document.querySelector(".vehicle-prompt")?.textContent ?? "";
      assert(
        "high-speed exit rejected",
        g.interaction.mode === "DRIVING" && speedBanner.includes("Slow down"),
        { mode: g.interaction.mode, banner: speedBanner }
      );
      step(1, { interactVehicle: false });

      // 7. Service braking decelerates cleanly, and holding brake from rest reverses
      step(90, { brake: 1 });
      const speedAfterBrake = g.vehicles.runtimeState.forwardSpeed;
      assert("service braking slows down", speedAfterBrake < speedForward * 0.45, { speedForward, speedAfterBrake });

      enterAtDoor();
      const revStartZ = g.vehicles.vehicle.position.z;
      step(110, { brake: 1 });
      const revSpeed = g.vehicles.runtimeState.forwardSpeed;
      assert(
        "reverse driving",
        g.vehicles.vehicle.position.z < revStartZ - 3.0 && revSpeed < -2.0 && g.vehicles.runtimeState.isReversing === true,
        { dz: g.vehicles.vehicle.position.z - revStartZ, revSpeed, isReversing: g.vehicles.runtimeState.isReversing }
      );

      // 8. Handbrake stopping + turn stability
      enterAtDoor();
      step(100, { throttle: 1 });
      const preHbkSpeed = g.vehicles.vehicle.getSpeedMetersPerSec();
      step(75, { handbrake: true, steer: 0.7 });
      const postHbkSpeed = g.vehicles.vehicle.getSpeedMetersPerSec();
      assert("handbrake stops & keeps upright", postHbkSpeed < preHbkSpeed * 0.4 && !g.vehicles.runtimeState.isOverturned, {
        preHbkSpeed,
        postHbkSpeed,
      });

      // 9. Left & right steering + 90-degree turn onto side street (eastward x > 8, z in [1..16])
      enterAtDoor();
      g.vehicles.vehicle.resetPose({ position: v(-1.5, 0.62, 1.0), yaw: 0 });
      step(15);
      step(95, { throttle: 0.9, steer: 0.85 });
      const rightTurnX = g.vehicles.vehicle.position.x;
      assert("right steering displacement", rightTurnX > 2.5, {
        x: rightTurnX,
        z: g.vehicles.vehicle.position.z,
      });

      enterAtDoor();
      step(95, { throttle: 0.9, steer: -0.85 });
      const leftTurnX = g.vehicles.vehicle.position.x;
      assert("left steering displacement", leftTurnX < -1.0, {
        x: leftTurnX,
        z: g.vehicles.vehicle.position.z,
      });

      // Full 90-degree turn onto east side street (clear of roadside lamp at z=0.5 / z=15.5)
      enterAtDoor();
      g.vehicles.vehicle.resetPose({ position: v(-0.5, 0.62, -2.5), yaw: 0 });
      step(15);
      step(45, { throttle: 0.8 });
      step(65, { throttle: 0.8, steer: 1.0 });
      step(55, { throttle: 0.85 });
      assert(
        "90 degree corner onto side street",
        g.vehicles.vehicle.position.x > 8 && g.vehicles.vehicle.position.z > 0 && g.vehicles.vehicle.position.z < 18,
        g.vehicles.vehicle.position.asArray()
      );

      // 10. Curb traversal smoothly without launch or flip (east sidewalk clear zone z in [-8..-1.5])
      enterAtDoor();
      g.vehicles.vehicle.resetPose({ position: v(2.2, 0.62, -8.5), yaw: 0.4 });
      step(15);
      step(85, { throttle: 0.75, steer: 0.25 });
      const maxCurbY = g.vehicles.vehicle.position.y;
      assert(
        "curb traversal",
        g.vehicles.vehicle.position.x > 4.8 &&
          maxCurbY > 0.72 &&
          maxCurbY < 1.2 &&
          !g.vehicles.runtimeState.isOverturned &&
          g.vehicles.runtimeState.groundedWheels >= 2,
        { pos: g.vehicles.vehicle.position.asArray(), grounded: g.vehicles.runtimeState.groundedWheels }
      );

      // 11. Building wall collision
      enterAtDoor();
      const veh = g.vehicles.vehicle;
      veh.resetPose({ position: v(-4.5, 0.62, -23.0), yaw: -Math.PI / 2 });
      step(15);
      step(90, { throttle: 1 });
      assert(
        "building wall collision stops chassis",
        veh.position.x > -8.6 && veh.position.x < -5.2,
        veh.position.asArray()
      );

      // 12. Roadside static lamp post collider stops chassis & dynamic crates move on impact
      enterAtDoor();
      veh.resetPose({ position: v(4.9, 0.62, -21.0), yaw: 0 });
      step(15);
      step(90, { throttle: 0.8 });
      assert("roadside prop collider collision", veh.position.z < -15.5, veh.position.asArray());

      enterAtDoor();
      g.props.reset(false);
      step(30);
      const crate = g.props.objects[0];
      const crateStart = crate.mesh.position.clone();
      veh.resetPose({ position: v(crateStart.x, 0.62, crateStart.z - 5.2), yaw: 0 });
      step(15);
      step(95, { throttle: 1 });
      const crateMoved = Math.hypot(crate.mesh.position.x - crateStart.x, crate.mesh.position.z - crateStart.z);
      assert("dynamic crate collision transfers momentum", crateMoved > 0.35, { crateMoved });

      // 13. Airborne suspension releases ground contact & applies zero downward glue
      enterAtDoor();
      veh.resetPose({ position: v(0, 6.0, 0), yaw: 0 });
      step(1);
      assert(
        "airborne wheels lose ground support",
        g.vehicles.runtimeState.groundedWheels === 0 &&
          veh.wheelStates.every((w) => !w.isGrounded && w.compression === 0 && w.suspensionForce === 0),
        {
          grounded: g.vehicles.runtimeState.groundedWheels,
          forces: veh.wheelStates.map((w) => w.suspensionForce),
        }
      );

      // 14. Frame-rate variation stability (1/30, 1/60, 1/120)
      for (const dtVal of [1 / 30, 1 / 60, 1 / 120]) {
        enterAtDoor();
        const stepsCount = Math.round(1.5 / dtVal);
        step(stepsCount, { throttle: 0.85, steer: 0.25 }, dtVal);
        assertFiniteVehicle("dt=" + dtVal.toFixed(4));
      }
      assert("frame-rate variation stability", true, [30, 60, 120]);

      // 15. Unobstructed exit + edge-triggered held F + repeated enter/exit cycles
      enterAtDoor();
      const baseFootBodyCounts = { staticCount: 52, dynamicCount: 10, animatedCount: baseFootAnimated };
      for (let cycle = 0; cycle < 5; cycle++) {
        step(1, { interactVehicle: true });
        step(1, { interactVehicle: false });
        if (g.interaction.mode !== "ON_FOOT" || g.physics.getBodyCounts().animatedCount !== baseFootAnimated) {
          throw new Error("Exit failed on cycle " + cycle);
        }
        // Re-walk/place right next to door and enter
        g.player.setPosition(v(veh.position.x - 1.4, veh.position.y, veh.position.z + 0.15));
        step(10);
        step(1, { interactVehicle: true });
        step(1, { interactVehicle: false });
        if (g.interaction.mode !== "DRIVING" || g.physics.getBodyCounts().animatedCount !== baseFootAnimated - 1) {
          throw new Error("Re-enter failed on cycle " + cycle);
        }
      }
      step(1, { interactVehicle: true });
      // Keep interact held next frame: must NOT immediately re-enter!
      step(5, { interactVehicle: true });
      assert(
        "repeated enter/exit + edge trigger + body count parity",
        g.interaction.mode === "ON_FOOT" &&
          g.player.isCollisionActive === true &&
          g.physics.getBodyCounts().animatedCount === baseFootBodyCounts.animatedCount &&
          g.physics.getBodyCounts().staticCount === baseFootBodyCounts.staticCount,
        { ...g.physics.getBodyCounts() }
      );
      step(1, { interactVehicle: false });

      // 16. Driver left-side blocked against building wall -> falls back to right side
      enterAtDoor();
      veh.resetPose({ position: v(-7.45, 0.62, -23.0), yaw: 0 });
      step(20);
      step(1, { interactVehicle: true });
      assert(
        "exit falls back to passenger right side near wall",
        g.interaction.mode === "ON_FOOT" && g.player.position.x > veh.position.x + 0.6,
        { mode: g.interaction.mode, playerX: g.player.position.x, vehX: veh.position.x }
      );
      step(1, { interactVehicle: false });

      // 17. All exit offsets blocked -> exit refused safely
      enterAtDoor();
      const boxOffsets = [
        [veh.position.x - 1.55, 0.7, veh.position.z + 0.15],
        [veh.position.x + 1.55, 0.7, veh.position.z + 0.15],
        [veh.position.x, 0.7, veh.position.z - 2.9],
        [veh.position.x, 0.7, veh.position.z + 2.9],
      ];
      // Use dynamic props moved around all 4 exit offsets to physically block the exit capsule sweep
      g.props.reset(false);
      for (let i = 0; i < 4; i++) {
        const obj = g.props.objects[i];
        const o = boxOffsets[i];
        obj.mesh.position.set(o[0], o[1], o[2]);
        obj.mesh.computeWorldMatrix(true);
        obj.aggregate.body.disablePreStep = false;
        g.physics.plugin.setPhysicsBodyTransformation(obj.aggregate.body, obj.mesh);
        obj.aggregate.body.disablePreStep = true;
        obj.aggregate.body.setLinearVelocity(v(0, 0, 0));
        obj.aggregate.body.setAngularVelocity(v(0, 0, 0));
      }
      step(1, { interactVehicle: true });
      const blockedBanner = document.querySelector(".vehicle-prompt")?.textContent ?? "";
      assert(
        "exit refused when all sides blocked",
        g.interaction.mode === "DRIVING" && blockedBanner.includes("Exit blocked"),
        { mode: g.interaction.mode, banner: blockedBanner }
      );
      step(1, { interactVehicle: false });
      g.props.reset(false);

      // 18. Camera obstruction wall/ground clearance & speed FOV/distance scaling
      enterAtDoor();
      veh.resetPose({ position: v(-6.8, 0.62, -23.0), yaw: Math.PI / 2 });
      step(5);
      g.vehicleCamera.resetToVehicle(veh.chassisNode, -Math.PI / 2, 0.12);
      g.vehicleCamera.update(1 / 60, veh.chassisNode, 0, baseIdle);
      const blockedDist = g.vehicleCamera.currentDistance;
      assert(
        "vehicle camera wall clearance",
        g.vehicleCamera.camera.position.x > -8.6 && blockedDist < 3.0,
        { camPos: g.vehicleCamera.camera.position.asArray(), blockedDist }
      );
      veh.resetPose({ position: v(0, 0.62, -4), yaw: 0 });
      g.vehicleCamera.resetToVehicle(veh.chassisNode, 0, -0.05);
      g.vehicleCamera.update(1 / 60, veh.chassisNode, 0, baseIdle);
      assert(
        "vehicle camera ground clearance",
        g.vehicleCamera.camera.position.y > 0.25,
        g.vehicleCamera.camera.position.asArray()
      );
      step(150, { throttle: 1 });
      assert(
        "vehicle camera speed distance & FOV widen",
        g.vehicleCamera.currentDistance > 5.7 && g.vehicleCamera.camera.fov > 1.12,
        { dist: g.vehicleCamera.currentDistance, fov: g.vehicleCamera.camera.fov }
      );

      // 19. Vehicle reset via KeyR
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyR", bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyR", bubbles: true }));
      assert(
        "KeyR resets vehicle pose",
        Math.hypot(veh.position.x - 2.1, veh.position.z - -4.0) < 0.2,
        veh.position.asArray()
      );

      // 20. Simultaneous desktop KeyW + KeyD without diagonal nerf & blur clearing
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW", bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD", bubbles: true }));
      g.input.update(1 / 60);
      const comboState = { ...g.input.getState() };
      assert(
        "simultaneous KeyW + KeyD driving input",
        comboState.throttle === 1 && comboState.steer === 1,
        comboState
      );
      window.dispatchEvent(new Event("blur"));
      g.input.update(1 / 60);
      assert(
        "blur clears driving inputs",
        g.input.getState().throttle === 0 && g.input.getState().steer === 0 && g.input.getState().brake === 0,
        g.input.getState()
      );

      // 21. Mode-aware simulated touch controls (hidden on foot, shown & functional while driving)
      const driveWrap = document.querySelector(".touch-driving-buttons");
      const gasBtn = document.querySelector(".touch-btn-gas");
      const rightBtn = document.querySelector(".touch-btn-steer-right");
      const exitBtn = document.querySelector(".touch-btn-exit");
      assert("mobile drive HUD visible when DRIVING", getComputedStyle(driveWrap).display !== "none", getComputedStyle(driveWrap).display);

      gasBtn.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 31, bubbles: true }));
      rightBtn.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 32, bubbles: true }));
      g.input.update(1 / 60);
      const touchDriveState = { ...g.input.getState() };
      gasBtn.dispatchEvent(new PointerEvent("pointerup", { pointerId: 31, bubbles: true }));
      rightBtn.dispatchEvent(new PointerEvent("pointerup", { pointerId: 32, bubbles: true }));
      assert("touch driving GAS + RIGHT", touchDriveState.throttle === 1 && touchDriveState.steer === 1, touchDriveState);

      exitBtn.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 33, bubbles: true }));
      g.input.update(1 / 60);
      const touchExitPressed = g.input.getState().interactVehicle;
      exitBtn.dispatchEvent(new PointerEvent("pointerup", { pointerId: 33, bubbles: true }));
      assert("touch EXIT button sets interactVehicle", touchExitPressed === true, touchExitPressed);
      g.input.reset();

      // Switch back ON_FOOT -> drive overlay hides
      enterAtDoor();
      step(1, { interactVehicle: true });
      step(1, { interactVehicle: false });
      assert("mobile drive HUD hidden ON_FOOT", getComputedStyle(driveWrap).display === "none", getComputedStyle(driveWrap).display);

      // 22. Debug F4 vehicle overlays toggle & full disposal
      enterAtDoor();
      g.debug.toggle();
      const debugOn =
        Boolean(g.scene.getMeshByName("debug_vehicle_suspension")) &&
        Boolean(g.scene.getMeshByName("debug_vehicle_com")) &&
        Boolean(g.scene.getMeshByName("debug_wheel_contact_0"));
      g.debug.toggle();
      const debugOff =
        Boolean(g.scene.getMeshByName("debug_vehicle_suspension")) ||
        Boolean(g.scene.getMeshByName("debug_vehicle_com")) ||
        Boolean(g.scene.getMeshByName("debug_wheel_contact_0"));
      assert("F4 vehicle debug toggle & disposal", debugOn && !debugOff && !g.debug.isEnabled, { debugOn, debugOff });

      // 23. Full scene + vehicle dispose & re-create leak check
      const preRecreateCounts = { ...g.physics.getBodyCounts() };
      g.dispose();
      const secondScene = await g.recreateScene();
      const secondCounts = { ...secondScene.physics.getBodyCounts() };
      const thirdDestroyOk = secondScene.vehicles.vehicle.body !== g.vehicles.vehicle.body;
      secondScene.dispose();
      assert(
        "repeated scene & vehicle disposal parity",
        thirdDestroyOk &&
          secondCounts.staticCount === preRecreateCounts.staticCount &&
          secondCounts.dynamicCount === preRecreateCounts.dynamicCount,
        { preRecreateCounts, secondCounts }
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

async function captureVehicleScreenshots(fallback, cdpPort) {
  const userDataDir = path.join(os.tmpdir(), `vice-vehicle-shots-${fallback ? "gl" : "gpu"}-${Date.now()}`);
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
      width: 1280,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });
    if (fallback) {
      await client.send("Page.addScriptToEvaluateOnNewDocument", {
        source: "Object.defineProperty(navigator,'gpu',{get:()=>undefined})",
      });
    }
    await client.send("Page.navigate", { url: `http://localhost:${PORT}/?test&ambient=0&world=district` });
    for (let i = 0; i < 60; i++) {
      const r = await client.send("Runtime.evaluate", {
        expression: "Boolean(window.__game)",
        returnByValue: true,
      });
      if (r.result.value) break;
      await delay(200);
    }
    await delay(1200);
    fs.mkdirSync("screenshots", { recursive: true });

    const snap = async (filename) => {
      await delay(250);
      const shot = await client.send("Page.captureScreenshot", { format: "png" });
      const outPath = `screenshots/${filename}`;
      fs.writeFileSync(outPath, Buffer.from(shot.data, "base64"));
      console.log(`Captured ${outPath}`);
    };

    if (!fallback) {
      // 1. Parked vehicle shot from player spawn looking forward
      await client.send("Runtime.evaluate", {
        expression: `(() => {
          const g = window.__game;
          g.interaction.resetVehicleAndMode(true);
          g.camera.resetToAnchor(g.player.position, 0.15, 0.25);
          g.interaction.updateVisualsAndCamera(1 / 60, g.input.getState());
          g.scene.render();
          return true;
        })()`,
        returnByValue: true,
      });
      await snap("vehicle-parked.png");

      // 2. Player approaching driver door with "Press F / DRIVE to enter vehicle" prompt
      await client.send("Runtime.evaluate", {
        expression: `(() => {
          const g = window.__game;
          const p = g.player.position.clone();
          p.set(-0.2, 0.2, -5.6);
          g.player.setPosition(p);
          g.camera.resetToAnchor(g.player.position, 0.35, 0.24);
          const idle = g.input.getState();
          for (let i = 0; i < 15; i++) {
            g.physics.advance(1 / 60, (dt) => g.interaction.stepSubstep(dt, idle));
          }
          g.interaction.updateVisualsAndCamera(1 / 60, idle);
          g.scene.render();
          return g.interaction.canEnterNearbyVehicle;
        })()`,
        returnByValue: true,
      });
      await snap("vehicle-approach.png");

      // 3. Driving mode with live speedometer HUD + forward motion down main avenue
      await client.send("Runtime.evaluate", {
        expression: `(() => {
          const g = window.__game;
          const p = g.player.position.clone();
          p.set(0.75, 0.2, -3.85);
          g.player.setPosition(p);
          const idle = { ...g.input.getState(), moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, jump: false, interact: false, interactVehicle: true, throttle: 0, brake: 0, steer: 0, handbrake: false };
          g.interaction.captureFrameInput(idle);
          g.physics.advance(1 / 60, (dt) => g.interaction.stepSubstep(dt, idle));
          const drive = { ...idle, interactVehicle: false, throttle: 1, steer: 0.15 };
          for (let i = 0; i < 85; i++) {
            g.interaction.captureFrameInput(drive);
            g.physics.advance(1 / 60, (dt) => g.interaction.stepSubstep(dt, drive));
            g.interaction.updateVisualsAndCamera(1 / 60, drive);
          }
          g.scene.render();
          return g.vehicles.runtimeState.speedKmh;
        })()`,
        returnByValue: true,
      });
      await snap("vehicle-driving-hud.png");
      await snap("vehicle-webgpu.png");

      // 4. F4 Vehicle Debug visualization (compound chassis collider + suspension rays + COM)
      await client.send("Runtime.evaluate", {
        expression: `(() => {
          const g = window.__game;
          if (!g.debug.isEnabled) g.debug.toggle();
          g.scene.render();
          return g.debug.isEnabled;
        })()`,
        returnByValue: true,
      });
      await snap("vehicle-debug.png");
    } else {
      // WebGL 2 driving gameplay verification screenshot
      await client.send("Runtime.evaluate", {
        expression: `(() => {
          const g = window.__game;
          const p = g.player.position.clone();
          p.set(0.75, 0.2, -3.85);
          g.player.setPosition(p);
          const enter = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, jump: false, interact: false, interactVehicle: true, throttle: 0, brake: 0, steer: 0, handbrake: false };
          g.interaction.captureFrameInput(enter);
          g.physics.advance(1 / 60, (dt) => g.interaction.stepSubstep(dt, enter));
          const drive = { ...enter, interactVehicle: false, throttle: 1 };
          for (let i = 0; i < 75; i++) {
            g.interaction.captureFrameInput(drive);
            g.physics.advance(1 / 60, (dt) => g.interaction.stepSubstep(dt, drive));
            g.interaction.updateVisualsAndCamera(1 / 60, drive);
          }
          g.scene.render();
          return g.backend;
        })()`,
        returnByValue: true,
      });
      await snap("vehicle-webgl2.png");
    }

    await client.send("Runtime.evaluate", { expression: "window.__game.cleanup(); true" });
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
  await runBackendSuite(false, 9241);
  await captureVehicleScreenshots(false, 9242);

  await runBackendSuite(true, 9243);
  await captureVehicleScreenshots(true, 9244);
} finally {
  kill(preview);
}
