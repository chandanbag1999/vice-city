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

    console.log(`Navigating to http://localhost:${PORT}/...`);
    await client.send("Page.navigate", { url: `http://localhost:${PORT}/` });

    // Wait until game initialization completes and telemetry reaches Running
    let ready = false;
    for (let i = 0; i < 80; i++) {
      await delay(250);
      const statusRes = await client.send("Runtime.evaluate", {
        expression: `({
          status: document.getElementById('telemStatus')?.textContent ?? '',
          err: document.querySelector('.error-card')?.textContent ?? null
        })`,
        returnByValue: true,
      });
      const v = statusRes.result.value;
      if (v.err) throw new Error(`Fatal error card: ${v.err}`);
      if (v.status === "Running") {
        ready = true;
        break;
      }
    }
    if (!ready) throw new Error("Timed out waiting for Running telemetry status.");
    await delay(1000);

    await client.send("Runtime.evaluate", {
      expression: `
        (() => {
          let step = 0;
          const canvas = document.getElementById('renderCanvas');
          if (canvas) {
            canvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
          }
          window.__simInterval = setInterval(() => {
            step++;
            const forward = (step % 20 < 14);
            const sprint = (step % 40 > 25);
            window.dispatchEvent(new KeyboardEvent(forward ? 'keydown' : 'keyup', { code: 'KeyW', key: 'w', bubbles: true }));
            window.dispatchEvent(new KeyboardEvent(sprint ? 'keydown' : 'keyup', { code: 'ShiftLeft', key: 'Shift', bubbles: true }));
            window.dispatchEvent(new MouseEvent('mousemove', { movementX: (step % 2 === 0 ? 4 : -3), movementY: 0, bubbles: true }));
          }, 100);
        })()
      `,
    });

    console.log(`\nStarting ${DURATION_SEC}s sampling (samples every 5 seconds):`);
    console.log("Time (s) | Inst FPS | Avg FPS | Frame ms   | Phys Step | Bodies | JS Heap (MB) | State  | Status");
    console.log("---------------------------------------------------------------------------------------------------");

    const samples = [];
    const intervalSec = 5;

    for (let elapsed = intervalSec; elapsed <= DURATION_SEC; elapsed += intervalSec) {
      await delay(intervalSec * 1000);

      const evalRes = await client.send("Runtime.evaluate", {
        expression: `
          (() => {
            const memoryMb = performance.memory ? (performance.memory.usedJSHeapSize / 1048576).toFixed(1) : 'N/A';
            return {
              status: document.getElementById('telemStatus')?.textContent ?? 'N/A',
              fpsInstant: document.getElementById('telemFpsCurrent')?.textContent ?? 'N/A',
              fpsAvg: document.getElementById('telemFpsAvg')?.textContent ?? 'N/A',
              frameTime: document.getElementById('telemFrameTime')?.textContent ?? 'N/A',
              physStep: document.getElementById('telemPhysicsStep')?.textContent ?? 'N/A',
              bodies: document.getElementById('telemPhysicsBodies')?.textContent ?? 'N/A',
              playerState: document.getElementById('telemPlayerState')?.textContent ?? 'N/A',
              heapMb: memoryMb
            };
          })()
        `,
        returnByValue: true,
      });

      const s = evalRes.result.value;
      samples.push({ elapsed, ...s });
      console.log(
        `${String(elapsed).padStart(8)} | ${String(s.fpsInstant).padStart(8)} | ${String(s.fpsAvg).padStart(7)} | ${String(s.frameTime).padStart(10)} | ${String(s.physStep).padStart(9)} | ${String(s.bodies).padStart(6)} | ${String(s.heapMb).padStart(12)} | ${String(s.playerState).padStart(6)} | ${s.status}`
      );
    }

    await client.send("Runtime.evaluate", {
      expression: `
        if (window.__simInterval) clearInterval(window.__simInterval);
        window.dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w', bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ShiftLeft', key: 'Shift', bubbles: true }));
      `,
    });

    client.close();
    console.log("---------------------------------------------------------------------------------------------------");
    console.log("Sustained test completed successfully!");

    const validHeaps = samples.map((s) => parseFloat(s.heapMb)).filter((h) => !isNaN(h));
    if (validHeaps.length >= 2) {
      const initialHeap = validHeaps[0];
      const finalHeap = validHeaps[validHeaps.length - 1];
      const delta = finalHeap - initialHeap;
      console.log(
        `Initial Heap: ${initialHeap.toFixed(1)} MB, Final Heap: ${finalHeap.toFixed(1)} MB, Delta: ${delta >= 0 ? "+" : ""}${delta.toFixed(1)} MB`
      );
      if (delta > 20.0) {
        throw new Error(`Excessive JS Heap growth detected over ${DURATION_SEC}s: ${delta.toFixed(1)} MB`);
      }
    }

    const avgFpsValues = samples.map((s) => parseInt(s.fpsAvg, 10)).filter((v) => !isNaN(v));
    if (avgFpsValues.length === 0 || avgFpsValues.some((fps) => fps < 30)) {
      throw new Error(`FPS dropped below 30 during sustained test: ${JSON.stringify(avgFpsValues)}`);
    }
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
