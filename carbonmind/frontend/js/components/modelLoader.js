import { USE_MOCK_API } from "../config.js";
import { fetchHealth } from "../api.js";
import { reduceMotion } from "../state.js";

/**
 * Architectural Optical Viewfinder Calibration Loader.
 * Polls GET /api/v1/health until `detector_ready === true`, drawing a calm
 * survey reticle frame whose perimeter fills cleanly with model load progress.
 */

const EXPECTED_LOAD_SEC = 62;
const POLL_INTERVAL_MS = 2000;

const LOADING_PHASES = [
  { maxSec: 10, title: "Connecting to vision engine", sub: "Starting FastAPI server and checking TensorFlow runtime" },
  { maxSec: 28, title: "Loading 3-model fusion weights", sub: "Restoring YOLO26m-Custom, MobileViT, and NanoDet weights" },
  { maxSec: 48, title: "Preparing detection catalog", sub: "Binding 99-class room equipment catalog and deduplication" },
  { maxSec: 999, title: "Finalizing vision pipeline", sub: "Preparing 640×640 single-photo room inference" }
];

let rafId = null;
let pollTimer = null;
let clockTimer = null;
let startedAtMs = Date.now();
let isOverlayOpen = false;
let isDismissed = false;
let isModelReady = USE_MOCK_API;
let onReadyCallback = null;
let lastHealth = null;
let currentProgress = 0.12;

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function readThemePalette() {
  const cs = getComputedStyle(document.documentElement);
  const isDark = document.documentElement.dataset.theme === "dark";
  const pick = (name, fallback) => (cs.getPropertyValue(name) || "").trim() || fallback;
  return {
    primary: pick("--primary", isDark ? "currentColor" : "currentColor"),
    line: pick("--line-strong", "currentColor"),
    lineMuted: pick("--line", "currentColor")
  };
}

function createCanvasAnimator(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return { start() {}, stop() {}, draw() {} };

  const size = 160;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  let displayedProgress = currentProgress;

  function drawFrame(target) {
    const pal = readThemePalette();
    ctx.clearRect(0, 0, size, size);

    const pad = 20;
    const box = size - pad * 2;
    const cx = size / 2;
    const cy = size / 2;

    // Outer optical survey frame
    ctx.strokeStyle = pal.lineMuted;
    ctx.lineWidth = 1;
    ctx.strokeRect(pad, pad, box, box);

    // Subtle center calibration crosshairs
    ctx.strokeStyle = pal.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy);
    ctx.lineTo(cx + 10, cy);
    ctx.moveTo(cx, cy - 10);
    ctx.lineTo(cx, cy + 10);
    ctx.stroke();

    // 4 L-shaped survey corner reticles
    const arm = 14;
    const corners = [
      [pad, pad, 1, 1],
      [pad + box, pad, -1, 1],
      [pad, pad + box, 1, -1],
      [pad + box, pad + box, -1, -1]
    ];
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 1.75;
    for (const [bx, by, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(bx + dx * arm, by);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx, by + dy * arm);
      ctx.stroke();
    }

    // Calibrated arc showing load progress
    const r = 42;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = pal.lineMuted;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const start = -Math.PI / 2;
    const end = start + Math.max(0.06, Math.min(1, target)) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, end);
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function tick() {
    displayedProgress += (currentProgress - displayedProgress) * 0.14;
    drawFrame(displayedProgress);
    if (isOverlayOpen && !reduceMotion && Math.abs(currentProgress - displayedProgress) > 0.002) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  }

  return {
    start() {
      if (reduceMotion) {
        drawFrame(currentProgress);
        return;
      }
      if (!rafId) rafId = requestAnimationFrame(tick);
    },
    draw() {
      if (reduceMotion) {
        drawFrame(currentProgress);
        return;
      }
      if (!rafId) rafId = requestAnimationFrame(tick);
    },
    stop() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }
  };
}

let animator = null;

function getEls() {
  return {
    overlay: document.getElementById("modelLoaderOverlay"),
    canvas: document.getElementById("modelLoaderCanvas"),
    kicker: document.getElementById("loaderKicker"),
    title: document.getElementById("loaderTitle"),
    subtitle: document.getElementById("loaderSubtitle"),
    progressFill: document.getElementById("loaderProgressFill"),
    elapsedEl: document.getElementById("loaderElapsed"),
    chipModel: document.getElementById("loaderChipModel"),
    chipCatalog: document.getElementById("loaderChipCatalog"),
    chipLlm: document.getElementById("loaderChipLlm"),
    errorBox: document.getElementById("loaderErrorNote"),
    dismissBtn: document.getElementById("loaderDismissBtn"),
    miniPill: document.getElementById("modelLoaderMini"),
    miniText: document.getElementById("loaderMiniText")
  };
}

function setProgressScale(pct) {
  const els = getEls();
  const ratio = Math.max(0.06, Math.min(1, pct / 100));
  currentProgress = ratio;
  if (els.progressFill) {
    els.progressFill.style.transform = `scaleX(${ratio.toFixed(3)})`;
  }
  if (animator && isOverlayOpen) animator.draw();
}

function updateUI(health = null, unreachable = false) {
  const els = getEls();
  if (!els.overlay) return;

  const backendElapsed = Number(health?.detector_details?.load_elapsed_sec);
  const localElapsed = (Date.now() - startedAtMs) / 1000;
  const elapsedSec = Number.isFinite(backendElapsed) && backendElapsed > 0 ? backendElapsed : localElapsed;

  if (els.elapsedEl) els.elapsedEl.textContent = formatClock(elapsedSec);

  if (health && health.detector_ready) {
    if (els.kicker) els.kicker.textContent = "Vision engine · ready";
    if (els.title) els.title.textContent = "Detection model ready";
    if (els.subtitle) els.subtitle.textContent = "3-model fusion weights and 99-class catalog active";
    setProgressScale(100);
    if (els.chipModel) {
      els.chipModel.dataset.state = "ready";
      els.chipModel.textContent = "Fusion weights · ready";
    }
    if (els.chipCatalog) {
      els.chipCatalog.dataset.state = "ready";
      els.chipCatalog.textContent = `${health.known_classes_count || 99} classes · loaded`;
    }
    if (els.chipLlm) {
      els.chipLlm.dataset.state = health.llm_live ? "ready" : "neutral";
      els.chipLlm.textContent = health.llm_live ? "Room advisor · live" : "Room advisor · local";
    }
    if (els.errorBox) els.errorBox.hidden = true;
    if (els.miniText) els.miniText.textContent = "Detection model ready";
    if (els.miniPill) els.miniPill.dataset.state = "ready";
    return;
  }

  // Degraded error (model failed to load — not just loading)
  if (health && health.status === "degraded" && !health.detector_loading) {
    const errText = health.detector_details?.error || "Model could not load in the current Python environment.";
    if (els.kicker) els.kicker.textContent = "Vision engine · error";
    if (els.title) els.title.textContent = "Model could not load";
    if (els.subtitle) els.subtitle.textContent = "Verify uvicorn is running inside your tf_cpu environment";
    if (els.errorBox) {
      els.errorBox.textContent = errText;
      els.errorBox.hidden = false;
    }
    if (els.chipModel) {
      els.chipModel.dataset.state = "error";
      els.chipModel.textContent = "Fusion weights · error";
    }
    if (els.miniText) els.miniText.textContent = "Model load error · details";
    return;
  }

  const phase = unreachable
    ? LOADING_PHASES[0]
    : (LOADING_PHASES.find(p => elapsedSec <= p.maxSec) || LOADING_PHASES[LOADING_PHASES.length - 1]);

  const pct = unreachable
    ? Math.min(28, 8 + elapsedSec * 1.4)
    : Math.min(94, 14 + (1 - Math.exp(-elapsedSec / (EXPECTED_LOAD_SEC * 0.55))) * 80);

  if (els.kicker) els.kicker.textContent = unreachable ? "Vision engine · connecting" : "Vision engine · loading";
  if (els.title) els.title.textContent = phase.title;
  if (els.subtitle) els.subtitle.textContent = phase.sub;
  setProgressScale(pct);
  if (els.errorBox) els.errorBox.hidden = true;

  if (els.chipModel) {
    els.chipModel.dataset.state = "loading";
    els.chipModel.textContent = unreachable ? "Server · waiting" : "Fusion weights · loading";
  }
  if (els.chipCatalog) {
    els.chipCatalog.dataset.state = health ? "ready" : "loading";
    els.chipCatalog.textContent = health
      ? `${health.known_classes_count || 99} classes · ready`
      : "99-class catalog · pending";
  }
  if (els.chipLlm) {
    els.chipLlm.dataset.state = health ? (health.llm_live ? "ready" : "neutral") : "loading";
    els.chipLlm.textContent = health
      ? (health.llm_live ? "Room advisor · live" : "Room advisor · local")
      : "Room advisor · checking";
  }
  if (els.miniText) {
    els.miniText.textContent = `Loading detection model · ${formatClock(elapsedSec)}`;
  }
}

function showOverlay() {
  const els = getEls();
  if (!els.overlay) return;
  isOverlayOpen = true;
  isDismissed = false;
  els.overlay.classList.add("is-open");
  els.overlay.setAttribute("aria-hidden", "false");
  if (els.miniPill) els.miniPill.classList.remove("is-visible");
  if (els.canvas) {
    if (!animator) animator = createCanvasAnimator(els.canvas);
    animator.start();
  }
}

function hideOverlay(showMini = false) {
  const els = getEls();
  if (!els.overlay) return;
  isOverlayOpen = false;
  els.overlay.classList.remove("is-open");
  els.overlay.setAttribute("aria-hidden", "true");
  if (animator) animator.stop();
  if (els.miniPill) {
    els.miniPill.classList.toggle("is-visible", Boolean(showMini && !isModelReady));
  }
}

function stopTimers() {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
  if (clockTimer) {
    clearInterval(clockTimer);
    clockTimer = null;
  }
}

async function pollOnce() {
  try {
    const health = await fetchHealth();
    lastHealth = health;

    if (health.detector_ready) {
      isModelReady = true;
      updateUI(health, false);
      stopTimers();
      if (typeof onReadyCallback === "function") {
        onReadyCallback(health);
      }
      setTimeout(() => {
        hideOverlay(false);
        const { miniPill } = getEls();
        if (miniPill) miniPill.classList.remove("is-visible");
      }, isOverlayOpen ? 650 : 1200);
      return;
    }

    isModelReady = false;
    if (!isOverlayOpen && !isDismissed) {
      showOverlay();
    }
    updateUI(health, false);
  } catch (_) {
    isModelReady = false;
    if (!isOverlayOpen && !isDismissed) {
      showOverlay();
    }
    updateUI(null, true);
  }

  pollTimer = setTimeout(pollOnce, POLL_INTERVAL_MS);
}

export function isBackendModelReady() {
  return USE_MOCK_API || isModelReady;
}

export function reopenModelLoader() {
  if (USE_MOCK_API || isModelReady) return;
  showOverlay();
  updateUI(lastHealth, !lastHealth);
}

export function initModelLoader(onReady) {
  onReadyCallback = onReady;
  if (USE_MOCK_API) {
    isModelReady = true;
    return;
  }

  const els = getEls();
  if (!els.overlay) return;

  if (els.dismissBtn) {
    els.dismissBtn.addEventListener("click", () => {
      isDismissed = true;
      hideOverlay(true);
    });
  }
  if (els.miniPill) {
    els.miniPill.addEventListener("click", () => {
      showOverlay();
      updateUI(lastHealth, !lastHealth);
    });
  }

  startedAtMs = Date.now();
  clockTimer = setInterval(() => {
    if (!isModelReady && (isOverlayOpen || isDismissed)) {
      updateUI(lastHealth, !lastHealth);
    }
  }, 1000);

  pollOnce();
}
