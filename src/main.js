import "./style.css";
import { InferenceEngine, CVImage } from "inferencejs";

const PUBLISHABLE_KEY = "rf_y6gXGN9vlnZWxkTtzuThRNaBaQe2";
const MODEL_SLUG = "projectdrone2-y6jvn";
const MODEL_VERSION = 22;

document.querySelector("#app").innerHTML = `
  <div class="app-shell">
    <header class="topbar">
      <div>
        <h1>PPE Non-Compliance Detection</h1>
        <p class="subtext">
        Real-Time Browser-Based Detection of PPE Non-Compliance On-Site 
        </p>
      </div>
      <div class="status-panel">
        <span class="status-label">System Status</span>
        <span id="status" class="status-badge idle">Idle</span>
      </div>
    </header>

    <main class="main-grid">
      <section class="video-card">
        <div class="card-header">
          <div>
            <h2>Live Camera Feed</h2>
            <p>Real-time object detection overlay from webcam input.</p>
          </div>
          <div class="controls">
            <button id="startBtn" class="primary-btn">Start Camera</button>
            <button id="stopBtn" class="secondary-btn" disabled>Stop</button>
          </div>
        </div>

        <div class="stage" id="stage">
          <video id="video" autoplay playsinline muted></video>
          <canvas id="overlay"></canvas>
          <div class="stage-watermark">PPE Detection Demo</div>
        </div>
      </section>

      <aside class="info-card">
        <div class="card-header stacked">
          <div>
            <h2>Inference Output</h2>
            <p>Latest detection payload returned by the model.</p>
          </div>
        </div>

        <pre id="log">Waiting for camera...</pre>
      </aside>
    </main>
  </div>
`;

const video = document.getElementById("video");
const overlay = document.getElementById("overlay");
const ctx = overlay.getContext("2d");

const statusEl = document.getElementById("status");
const logEl = document.getElementById("log");
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");

let stream = null;
let running = false;
let workerId = null;
let engine = null;
let rafId = null;
let busy = false;

function setStatus(msg, variant = "idle") {
  statusEl.textContent = msg;
  statusEl.className = `status-badge ${variant}`;
}

function log(msg) {
  logEl.textContent =
    typeof msg === "string" ? msg : JSON.stringify(msg, null, 2);
}

function getPredictions(result) {
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.predictions)) return result.predictions;
  if (Array.isArray(result?.outputs?.predictions)) return result.outputs.predictions;
  if (Array.isArray(result?.outputs)) return result.outputs;
  return [];
}

function resizeCanvasToDisplaySize() {
  const rect = video.getBoundingClientRect();
  const displayWidth = Math.round(rect.width);
  const displayHeight = Math.round(rect.height);

  if (overlay.width !== displayWidth || overlay.height !== displayHeight) {
    overlay.width = displayWidth;
    overlay.height = displayHeight;
  }

  overlay.style.width = `${displayWidth}px`;
  overlay.style.height = `${displayHeight}px`;
}

function clearOverlay() {
  ctx.clearRect(0, 0, overlay.width, overlay.height);
}

function drawPredictions(predictions) {
  clearOverlay();

  if (!predictions.length) return;

  const videoWidth = video.videoWidth || 1;
  const videoHeight = video.videoHeight || 1;

  const scaleX = overlay.width / videoWidth;
  const scaleY = overlay.height / videoHeight;

  ctx.lineWidth = 2;
  ctx.font = "15px Arial, sans-serif";

  for (const pred of predictions) {
    if (
      pred?.x == null ||
      pred?.y == null ||
      pred?.width == null ||
      pred?.height == null
    ) {
      continue;
    }

    const x = (pred.x - pred.width / 2) * scaleX;
    const y = (pred.y - pred.height / 2) * scaleY;
    const w = pred.width * scaleX;
    const h = pred.height * scaleY;

    ctx.strokeStyle = "#00e08a";
    ctx.strokeRect(x, y, w, h);

    const confidence =
      typeof pred.confidence === "number"
        ? `${(pred.confidence * 100).toFixed(1)}%`
        : "";

    const labelText = [pred.class ?? "object", confidence]
      .filter(Boolean)
      .join(" ");

    const textWidth = ctx.measureText(labelText).width;
    const textHeight = 24;
    const textX = Math.max(0, x);
    const textY = Math.max(0, y - textHeight);

    ctx.fillStyle = "#00e08a";
    ctx.fillRect(textX, textY, textWidth + 12, textHeight);

    ctx.fillStyle = "#08110d";
    ctx.fillText(labelText, textX + 6, textY + 16);
  }
}

async function detectLoop() {
  if (!running) return;

  if (!busy && video.readyState >= 2) {
    busy = true;

    try {
      resizeCanvasToDisplaySize();

      const image = new CVImage(video);
      const result = await engine.infer(workerId, image);

      console.log("RAW RESULT:", result);

      const predictions = getPredictions(result);

      drawPredictions(predictions);
      log(predictions.length ? predictions : "No detections yet");
    } catch (err) {
      console.error(err);
      log(`Inference error: ${err.message}`);
      setStatus("Error", "error");
    } finally {
      busy = false;
    }
  }

  rafId = requestAnimationFrame(detectLoop);
}

async function start() {
  try {
    startBtn.disabled = true;
    setStatus("Loading model...", "loading");

    engine = new InferenceEngine();
    workerId = await engine.startWorker(
      MODEL_SLUG,
      MODEL_VERSION,
      PUBLISHABLE_KEY
    );

    setStatus("Requesting camera...", "loading");

    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
      audio: false,
    });

    video.srcObject = stream;

    await new Promise((resolve) => {
      video.onloadedmetadata = () => resolve();
    });

    await video.play();
    resizeCanvasToDisplaySize();

    running = true;
    stopBtn.disabled = false;
    setStatus("Running", "running");
    detectLoop();
  } catch (err) {
    console.error(err);
    setStatus("Error", "error");
    log(err.message || String(err));
    startBtn.disabled = false;
  }
}

async function stop() {
  running = false;

  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }

  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }

  if (workerId !== null && engine) {
    try {
      await engine.stopWorker(workerId);
    } catch (e) {
      console.warn("stopWorker failed", e);
    }
  }

  workerId = null;
  engine = null;
  video.srcObject = null;
  clearOverlay();

  startBtn.disabled = false;
  stopBtn.disabled = true;
  setStatus("Stopped", "idle");
  log("Stopped");
}

startBtn.addEventListener("click", start);
stopBtn.addEventListener("click", stop);
window.addEventListener("resize", resizeCanvasToDisplaySize);
window.addEventListener("beforeunload", stop);
