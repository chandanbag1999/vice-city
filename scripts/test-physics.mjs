import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const fetchJson = async (url) => (await fetch(url, { signal: AbortSignal.timeout(2000) })).json();

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 1;
    this.callbacks = new Map();
    this.eventListeners = [];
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
      } else if (msg.method) {
        for (const listener of this.eventListeners) {
          listener(msg);
        }
      }
    };
  }

  onEvent(fn) {
    this.eventListeners.push(fn);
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

const PORT = 4185;
const CHROME_PATH =
  process.env.CHROME_PATH ||
  (process.platform === "win32"
    ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
    : process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "google-chrome");

function kill(p) {
  if (p?.pid) {
    try {
      execFileSync("taskkill", ["/F", "/T", "/PID", String(p.pid)], {
        stdio: "ignore",
        windowsHide: true,
      });
    } catch {
      // Ignore already exited processes
    }
  }
}

async function verifyProductionWasmAsset() {
  const distAssetsDir = path.join(process.cwd(), "dist", "assets");
  const files = fs.readdirSync(distAssetsDir);
  const wasmFile = files.find((f) => f.startsWith("HavokPhysics") && f.endsWith(".wasm"));
  if (!wasmFile) {
    throw new Error("Production HavokPhysics WASM asset missing from dist/assets");
  }
  const url = `http://localhost:${PORT}/assets/${wasmFile}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Failed to fetch production WASM (${resp.status}) at ${url}`);
  }
  const contentType = resp.headers.get("content-type") || "";
  if (!contentType.includes("application/wasm")) {
    throw new Error(`Unexpected WASM MIME type '${contentType}' for ${url}`);
  }
  const buf = await resp.arrayBuffer();
  if (buf.byteLength < 100000) {
    throw new Error(`Unexpectedly small WASM payload: ${buf.byteLength} bytes`);
  }
  return { wasmFile, bytes: buf.byteLength, contentType };
}

async function runFailureHandlingTest(cdpPort) {
  const userDataDir = path.join(os.tmpdir(), `vice-physics-fail-${Date.now()}`);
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
    if (!targets?.length) throw new Error("Chrome debugging endpoint unavailable (failure test)");

    client = new CdpClient(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
    await client.connect();
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Fetch.enable", {
      patterns: [{ urlPattern: "*HavokPhysics*.wasm*", requestStage: "Request" }],
    });

    client.onEvent((msg) => {
      if (msg.method === "Fetch.requestPaused") {
        const requestId = msg.params.requestId;
        client.send("Fetch.failRequest", { requestId, errorReason: "Failed" }).catch(() => {});
      }
    });

    await client.send("Page.navigate", { url: `http://localhost:${PORT}/?test&ambient=0&world=district` });

    const evaluate = async (expression) => {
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

    let errorText = null;
    for (let i = 0; i < 40; i++) {
      errorText = await evaluate("document.querySelector('.error-card')?.textContent ?? null");
      if (errorText) break;
      await delay(200);
    }

    if (!errorText) {
      throw new Error("Expected .error-card when Havok WASM loading fails");
    }
    const gameStarted = await evaluate("Boolean(window.__game)");
    if (gameStarted) {
      throw new Error("Gameplay started despite Havok initialization failure");
    }
    return { errorCardText: errorText.trim(), gameStarted };
  } finally {
    client?.close();
    kill(chrome);
    await delay(400);
  }
}

async function runBackendSuite(fallback, cdpPort) {
  const userDataDir = path.join(os.tmpdir(), `vice-physics-${fallback ? "gl" : "gpu"}-${Date.now()}`);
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
    if (!targets?.length) throw new Error("Chrome debugging endpoint unavailable");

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

    const evaluate = async (expression) => {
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

    let ready = false;
    for (let i = 0; i < 80; i++) {
      ready = await evaluate("Boolean(window.__game)");
      if (ready) break;
      const error = await evaluate("document.querySelector('.error-card')?.textContent");
      if (error) throw new Error(error);
      await delay(250);
    }
    if (!ready) throw new Error("Game startup timed out");

    const results = await evaluate(`(async () => {
      const g = window.__game;
      const engine = g.scene.getEngine();
      engine.stopRenderLoop();

      const results = [];
      const assert = (name, pass, data) => {
        if (!pass) throw new Error(name + ": " + JSON.stringify(data));
        results.push({ name, data });
      };
      const v = (x, y, z) => {
        const p = g.player.position.clone();
        p.set(x, y, z);
        return p;
      };
      const idle = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, jump: false, interact: false };
      const step = (n, input = idle) => {
        for (let i = 0; i < n; i++) {
          g.physics.advance(1 / 60, (dt) => g.player.update(dt, input, g.camera.yaw));
          g.camera.update(1 / 60, g.player.position, idle);
        }
      };
      const spawn = (x = 0, y = 0.2, z = -10) => {
        g.player.setPosition(v(x, y, z));
        g.camera.resetToAnchor(g.player.position, 0, 0.28);
        step(90);
      };

      assert("backend", g.backend === "${fallback ? "WebGL 2" : "WebGPU"}", g.backend);
      assert("physics V2", g.physics.engine.getPluginVersion() === 2, g.physics.getBodyCounts());
      assert("no automatic scene stepping", g.scene.physicsEnabled === false, g.scene.physicsEnabled);
      assert("debug off by default", g.debug.isEnabled === false && !g.scene.getMeshByName("debug_player_capsule"), g.debug.isEnabled);

      // 1. Spawn and grounding
      spawn();
      assert("spawn grounded", g.player.isGrounded && Math.abs(g.player.position.y) < 0.15, g.player.position.asArray());

      // 2. Forward movement
      let z = g.player.position.z;
      step(120, { ...idle, moveY: 1 });
      const forward = g.player.position.z - z;
      assert("forward", forward > 9 && forward < 12, forward);

      // 3. Diagonal normalization
      spawn();
      const p = g.player.position.clone();
      step(120, { ...idle, moveX: Math.SQRT1_2, moveY: Math.SQRT1_2 });
      const diagonal = Math.hypot(g.player.position.x - p.x, g.player.position.z - p.z);
      assert("diagonal normalization", diagonal <= forward + 0.2 && diagonal > 8.5, { forward, diagonal });

      // 4. Sprint
      spawn();
      z = g.player.position.z;
      step(60, { ...idle, moveY: 1, sprint: true });
      assert("sprint", g.player.position.z - z > 6, g.player.position.z - z);

      // 5. Jump and landing
      spawn();
      step(12, { ...idle, jump: true });
      assert("jump", g.player.position.y > 0.5 && !g.player.isGrounded, { y: g.player.position.y, grounded: g.player.isGrounded });
      step(120);
      assert("landing", g.player.isGrounded && Math.abs(g.player.position.y) < 0.15, { y: g.player.position.y, grounded: g.player.isGrounded });

      // 6. Building collision and wall sliding (along w1_hotel_azure wall at x = -8.6, z in [-31, -17])
      spawn(-6, 0.4, -28);
      step(180, { ...idle, moveX: -1 });
      assert("building boundary", g.player.position.x > -8.38, g.player.position.asArray());
      const slideStartZ = g.player.position.z;
      step(60, { ...idle, moveX: -Math.SQRT1_2, moveY: Math.SQRT1_2 });
      assert("wall sliding", g.player.position.x > -8.38 && g.player.position.z > slideStartZ + 3.0, { x: g.player.position.x, dz: g.player.position.z - slideStartZ });

      // 7. Curb traversal (orthogonal and diagonal) & roadside prop collider
      spawn(3, 0.2, -17);
      step(50, { ...idle, moveX: 1 });
      assert("curb traversal", g.player.position.x > 5 && g.player.position.y > 0.17, g.player.position.asArray());
      spawn(3, 0.2, -18);
      step(65, { ...idle, moveX: Math.SQRT1_2, moveY: Math.SQRT1_2 });
      assert("diagonal curb traversal", g.player.position.x > 5 && g.player.position.y > 0.17, g.player.position.asArray());
      spawn(3, 0.2, -16);
      step(50, { ...idle, moveX: 1 });
      assert("roadside lamp post collider", g.player.position.x < 4.55 && g.player.position.x > 4.0, g.player.position.asArray());

      // 8. 30-degree slope traversal & sustained grounded state
      spawn(18.5, 0.2, 8);
      let allGroundedOnRamp = true;
      for (let i = 0; i < 90; i++) {
        g.physics.advance(1 / 60, (dt) => g.player.update(dt, { ...idle, moveX: 1 }, 0));
        if (g.player.position.x > 19.6 && g.player.position.x < 22.5 && !g.player.isGrounded) {
          allGroundedOnRamp = false;
        }
      }
      assert("30 degree ramp", g.player.position.y > 1.6 && allGroundedOnRamp, { pos: g.player.position.asArray(), allGroundedOnRamp });

      // 9. Camera obstruction, ground clearance, and smooth recovery
      spawn(-7, 0.4, -20);
      g.camera.resetToAnchor(g.player.position, Math.PI / 2, 0.1);
      g.camera.update(1 / 60, g.player.position, idle);
      assert("camera wall clearance", g.camera.camera.position.x > -8.6, g.camera.camera.position.asArray());
      const blocked = g.camera.currentDistance;
      g.camera.resetToAnchor(g.player.position, 0, 0.28);
      step(120);
      assert("camera recovery", g.camera.currentDistance > 3.9 && blocked < 2.0, { blocked, distance: g.camera.currentDistance });
      g.camera.resetToAnchor(g.player.position, 0, -0.15);
      g.camera.update(1 / 60, g.player.position, idle);
      assert("camera ground clearance", g.camera.camera.position.y > 0.2, g.camera.camera.position.asArray());

      // 10. Default props settle and player pushes dynamic object
      g.props.reset(false);
      step(180);
      assert("default props settle", g.props.settledCount() >= 8, { settled: g.props.settledCount(), sleeping: g.props.sleepingCount() });
      const targetCrate = g.props.objects[0];
      const crateBefore = targetCrate.mesh.position.clone();
      spawn(crateBefore.x, 0.2, crateBefore.z - 2.0);
      step(90, { ...idle, moveY: 1 });
      const crateMoved = Math.hypot(
        targetCrate.mesh.position.x - crateBefore.x,
        targetCrate.mesh.position.z - crateBefore.z
      );
      assert("player pushes dynamic crate", crateMoved > 0.1, { moved: crateMoved, before: crateBefore.asArray(), after: targetCrate.mesh.position.asArray() });

      // 11. 50-box stress test: gravity, settling, native sleeping, and resource disposal
      g.props.reset(true);
      const bodiesWith50 = g.physics.engine.getBodies().length;
      const highStart = g.props.objects[49].mesh.position.y;
      step(30);
      const highAfterDrop = g.props.objects[49].mesh.position.y;
      assert("dynamic gravity", highAfterDrop < highStart, { highStart, highAfterDrop });
      const activeStepMs = g.physics.stepMilliseconds;
      step(900);
      const settled50 = g.props.settledCount();
      const sleeping50 = g.props.sleepingCount();
      const settledStepMs = g.physics.stepMilliseconds;
      assert("50 boxes settle", settled50 >= 45 && sleeping50 >= 40, { settled50, sleeping50, activeStepMs, settledStepMs });

      g.props.clear();
      assert("body disposal", g.physics.engine.getBodies().length === bodiesWith50 - 50, g.physics.engine.getBodies().length);
      for (let i = 0; i < 3; i++) {
        g.props.reset(false);
        g.props.clear();
      }
      assert("repeat prop lifecycle", g.physics.engine.getBodies().length === bodiesWith50 - 50, g.physics.engine.getBodies().length);
      g.props.reset(false);
      step(120);

      // 12. Debug visualization toggle and disposal
      g.debug.toggle();
      const debugMeshOn = Boolean(g.scene.getMeshByName("debug_player_capsule"));
      g.debug.toggle();
      const debugMeshOff = Boolean(g.scene.getMeshByName("debug_player_capsule"));
      assert("debug toggle & disposal", debugMeshOn && !debugMeshOff && !g.debug.isEnabled, { debugMeshOn, debugMeshOff });

      // 13. Desktop & simulated mobile input regression tests
      spawn();
      const right = document.querySelector(".touch-zone-right");
      right.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 12, clientX: 500, clientY: 300 }));
      window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 12, clientX: 550, clientY: 300 }));
      g.input.update(1 / 60);
      assert("touch look", g.input.getState().lookX > 0, g.input.getState().lookX);
      window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 12 }));
      g.input.reset();

      const canvas = document.getElementById("renderCanvas");
      canvas.dispatchEvent(new MouseEvent("mousedown", { button: 0, bubbles: true }));
      window.dispatchEvent(new MouseEvent("mousemove", { movementX: 40, movementY: 0, bubbles: true }));
      g.input.update(1 / 60);
      assert("mouse drag look", g.input.getState().lookX > 0, g.input.getState().lookX);
      window.dispatchEvent(new MouseEvent("mouseup", { button: 0, bubbles: true }));
      g.input.reset();

      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" }));
      g.input.update(1 / 60);
      assert("keyboard input", g.input.getState().moveY === 1, g.input.getState());
      window.dispatchEvent(new Event("blur"));
      g.input.update(1 / 60);
      assert("blur clears keys", g.input.getState().moveY === 0, g.input.getState());

      // Frame the player + avenue props nicely for screenshot
      spawn(0, 0.2, 23);
      g.scene.render();

      // 14. Repeated full scene + Havok physics disposal and re-initialization
      g.dispose();
      const secondScene = await g.recreateScene();
      const secondCounts = secondScene.physics.getBodyCounts();
      assert("repeated physics init & disposal", secondCounts.total >= 30 && secondScene.physics.engine.getPluginVersion() === 2, secondCounts);
      secondScene.dispose();

      return results;
    })()`);

    // Re-navigate briefly just to capture a clean rendered screenshot? No, we already rendered before dispose!
    // Wait: Page.captureScreenshot after g.dispose() would show blank canvas if scene disposed!
    // So capture screenshot BEFORE repeated scene dispose, or keep scene alive until after screenshot.
    console.log(JSON.stringify({ backend: fallback ? "WebGL 2" : "WebGPU", results }, null, 2));
  } finally {
    client?.close();
    kill(chrome);
    await delay(400);
  }
}

async function captureGameplayScreenshot(fallback, cdpPort) {
  const userDataDir = path.join(os.tmpdir(), `vice-physics-shot-${fallback ? "gl" : "gpu"}-${Date.now()}`);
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
    // Position player looking toward the interactive physics props in the north avenue
    await client.send("Runtime.evaluate", {
      expression: `(() => {
        const g = window.__game;
        const p = g.player.position.clone();
        p.set(0, 0.2, 23.5);
        g.player.setPosition(p);
        g.camera.resetToAnchor(g.player.position, 0, 0.28);
        for (let i = 0; i < 90; i++) {
          g.physics.advance(1 / 60, (dt) => g.player.update(dt, { moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, jump: false, interact: false }, g.camera.yaw));
          g.camera.update(1 / 60, g.player.position, { moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, jump: false, interact: false });
        }
        const s = g.player.getRuntimeState();
        const b = g.physics.getBodyCounts();
        g.scene.render();
        return { state: s.state, bodies: b };
      })()`,
      returnByValue: true,
    });
    await delay(350);
    fs.mkdirSync("screenshots", { recursive: true });
    const shot = await client.send("Page.captureScreenshot", { format: "png" });
    const outPath = `screenshots/physics-${fallback ? "webgl2" : "webgpu"}.png`;
    fs.writeFileSync(outPath, Buffer.from(shot.data, "base64"));
    console.log(`Captured ${outPath}`);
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
  const wasmInfo = await verifyProductionWasmAsset();
  console.log("Production WASM check:", JSON.stringify(wasmInfo));

  const failureResult = await runFailureHandlingTest(9234);
  console.log("Failure handling check:", JSON.stringify(failureResult));

  await runBackendSuite(false, 9235);
  await captureGameplayScreenshot(false, 9237);

  await runBackendSuite(true, 9236);
  await captureGameplayScreenshot(true, 9238);
} finally {
  kill(preview);
}
