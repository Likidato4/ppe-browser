import "./style.css";
import { InferenceEngine, CVImage } from "inferencejs";

const PUBLISHABLE_KEY = "rf_y6gXGN9vlnZWxkTtzuThRNaBaQe2";   // your Roboflow publishable key
const MODEL_SLUG = "projectdrone2-y6jvn";           // project/model slug from Roboflow
const MODEL_VERSION = 22;                          // exact version number

document.querySelector("#app").innerHTML = `
  <div class="container">
    <h1>PPE Detection</h1>

    <div class="controls">
      <button id="startBtn">Start Camera</button>
      <button id="stopBtn" disabled>Stop</button>
      <span id="status">Idle</span>
    </div>

    <div class="stage">
      <video id="video" autoplay playsinline muted></video>
      <canvas id="overlay"></canvas>
    </div>

    <pre id="log"></pre>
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

function setStatus(msg) {
  statusEl.textContent = msg;
}

function log(msg) {
  logEl.textContent = msg;
}

function resizeCanvasToVideo() {
  const w = video.videoWidth || 640;
  const h = video.videoHeight || 480;
  overlay.width = w;
  overlay.height = h;
  overlay.style.width = `${video.clientWidth}px`;
  overlay.style.height = `${video.clientHeight}px`;
}

function drawPredictions(predictions) {
  ctx.clearRect(0, 0, overlay.width, overlay.height);

  for (const pred of predictions) {
    const x = pred.x - pred.width / 2;
    const y = pred.y - pred.height / 2;

    ctx.strokeStyle = "#00ff88";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, pred.width, pred.height);

    const label = `${pred.class} ${(pred.confidence * 100).toFixed(1)}%`;
    ctx.font = "16px sans-serif";
    const textWidth = ctx.measureText(label).width;
    ctx.fillStyle = "#00ff88";
    ctx.fillRect(x, Math.max(0, y - 22), textWidth + 10, 22);
    ctx.fillStyle = "#000";
    ctx.fillText(label, x + 5, Math.max(16, y - 6));
  }
}

async function detectLoop() {
  if (!running) return;

  if (!busy && video.readyState >= 2) {
    busy = true;

    try {
      resizeCanvasToVideo();

      const image = new CVImage(video);
      const result = await engine.infer(workerId, image);

      const predictions = Array.isArray(result) ? result : [];
      drawPredictions(predictions);

      log(
        predictions.length
          ? JSON.stringify(predictions, null, 2)
          : "No detections yet"
      );
    } catch (err) {
      console.error(err);
      log(`Inference error: ${err.message}`);
    } finally {
      busy = false;
    }
  }

  rafId = requestAnimationFrame(detectLoop);
}

async function start() {
  try {
    startBtn.disabled = true;
    setStatus("Loading model...");

    engine = new InferenceEngine();
    workerId = await engine.startWorker(
      MODEL_SLUG,
      MODEL_VERSION,
      PUBLISHABLE_KEY
    );

    setStatus("Requesting camera...");

    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
      audio: false,
    });

    video.srcObject = stream;

    await new Promise((resolve) => {
      video.onloadedmetadata = () => resolve();
    });

    await video.play();
    resizeCanvasToVideo();

    running = true;
    stopBtn.disabled = false;
    setStatus("Running");
    detectLoop();
  } catch (err) {
    console.error(err);
    setStatus("Error");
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
  ctx.clearRect(0, 0, overlay.width, overlay.height);

  startBtn.disabled = false;
  stopBtn.disabled = true;
  setStatus("Stopped");
  log("Stopped");
}

startBtn.addEventListener("click", start);
stopBtn.addEventListener("click", stop);
window.addEventListener("beforeunload", stop);
