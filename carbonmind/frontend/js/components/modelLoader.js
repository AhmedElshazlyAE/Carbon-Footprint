import { USE_MOCK_API } from "../config.js";
import { fetchHealth } from "../api.js";
import { reduceMotion } from "../state.js";

/**
 * Botanical Emerald HTML5 <canvas> Vision Model Loader.
 * Polls GET /api/v1/health until `detector_ready === true`, animating a
 * neural-synapse radar scanner with live micro bounding-box lock-ons in
 * CarbonMind's exact light & dark design tokens.
 */

const EXPECTED_LOAD_SEC = 62;
const POLL_INTERVAL_MS = 2000;

const LOADING_PHASES = [
  { maxSec: 10, title: "Connecting to Vision Engine", sub: "Starting FastAPI server & checking TensorFlow runtime…" },
  { maxSec: 28, title: "Loading 3-Model Fusion Team", sub: "Restoring YOLO26m-Custom + MobileViT + NanoDet weights (51.3M params)…" },
  { maxSec: 48, title: "Compiling Detection Graph", sub: "Binding 99-class room & lab catalog with post-NMS deduplication…" },
  { maxSec: 999, title: "Finalizing Vision Pipeline", sub: "Almost ready — preparing 640×640 single-photo inference…" }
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

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function readThemePalette() {
  const isDark = document.documentElement.dataset.theme === "dark";
  return isDark
    ? {
        primary: "52, 211, 153",      // #34D399 emerald-bright
        secondary: "96, 165, 250",    // #60A5FA build-bar blue
        amber: "251, 191, 36",        // #FBBF24 warn-stroke
        ring: "235, 243, 238",        // --on-inverse
        core: "#34D399",
        labelBg: "rgba(11, 20, 16, 0.86)",
        labelText: "#34D399"
      }
    : {
        primary: "11, 107, 79",       // #0B6B4F Botanical Emerald
        secondary: "30, 64, 175",     // #1E40AF build indigo
        amber: "217, 119, 6",         // warm amber
        ring: "16, 32, 24",           // --ink
        core: "#0B6B4F",
        labelBg: "rgba(255, 255, 255, 0.92)",
        labelText: "#0B6B4F"
      };
}

function createCanvasAnimator(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return { start() {}, stop() {} };

  const size = 232;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cx = size / 2;
  const cy = size / 2;
  const maxR = 96;
  const nodeCount = 22;
  const linkDist = 62;

  const nodes = Array.from({ length: nodeCount }, (_, idx) => {
    const angle = (idx / nodeCount) * Math.PI * 2 + Math.random() * 0.4;
    const dist = 20 + Math.random() * (maxR - 28);
    return {
      x: cx + Math.cos(angle) * dist,
      y: cy + Math.sin(angle) * dist,
      vx: (Math.random() - 0.5) * 0.45,
      vy: (Math.random() - 0.5) * 0.45,
      r: 1.8 + Math.random() * 1.9,
      lock: 0,
      conf: (0.78 + Math.random() * 0.19).toFixed(2),
      kind: idx % 3 // 0: YOLO26m, 1: MobileViT, 2: NanoDet
    };
  });

  let sweepAngle = -Math.PI / 2;
  let pulseT = 0;

  function drawCornerBox(x, y, halfW, halfH, alpha, colorRgb, conf, pal) {
    const br = 5;
    ctx.save();
    ctx.strokeStyle = `rgba(${colorRgb}, ${alpha.toFixed(2)})`;
    ctx.lineWidth = 1.5;

    // 4 crisp object-detection corner brackets
    const corners = [
      [x - halfW, y - halfH, 1, 1],
      [x + halfW, y - halfH, -1, 1],
      [x - halfW, y + halfH, 1, -1],
      [x + halfW, y + halfH, -1, -1]
    ];
    for (const [bx, by, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(bx + dx * br, by);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx, by + dy * br);
      ctx.stroke();
    }

    if (alpha > 0.48) {
      ctx.font = '600 8.5px "JetBrains Mono", monospace';
      const label = conf;
      const tw = ctx.measureText(label).width;
      const lx = x - halfW;
      const ly = y - halfH - 12;
      ctx.fillStyle = pal.labelBg;
      ctx.globalAlpha = Math.min(1, alpha * 1.15);
      ctx.fillRect(lx - 1, ly, tw + 6, 11);
      ctx.fillStyle = pal.labelText;
      ctx.fillText(label, lx + 2, ly + 8.5);
    }
    ctx.restore();
  }

  function renderFrame(animateStep = true) {
    const pal = readThemePalette();
    ctx.clearRect(0, 0, size, size);

    // 1. Subtle ambient radial field
    const bgGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, maxR + 12);
    bgGrad.addColorStop(0, `rgba(${pal.primary}, 0.14)`);
    bgGrad.addColorStop(0.65, `rgba(${pal.primary}, 0.04)`);
    bgGrad.addColorStop(1, `rgba(${pal.primary}, 0)`);
    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR + 12, 0, Math.PI * 2);
    ctx.fill();

    // 2. Concentric precision calibration rings + crosshairs
    [34, 66, maxR].forEach((r, idx) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${pal.ring}, ${idx === 2 ? 0.16 : 0.08})`;
      ctx.lineWidth = idx === 2 ? 1.2 : 1;
      if (idx === 1) ctx.setLineDash([3, 5]);
      else ctx.setLineDash([]);
      ctx.stroke();
    });
    ctx.setLineDash([]);

    // Degree tick marks around outer ring
    for (let t = 0; t < 24; t++) {
      const a = (t / 24) * Math.PI * 2;
      const inner = t % 6 === 0 ? maxR - 6 : maxR - 3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * maxR, cy + Math.sin(a) * maxR);
      ctx.strokeStyle = `rgba(${pal.primary}, ${t % 6 === 0 ? 0.42 : 0.16})`;
      ctx.lineWidth = t % 6 === 0 ? 1.4 : 1;
      ctx.stroke();
    }

    // 3. Expanding heartbeat ping ring
    const pingR = 14 + ((pulseT * 0.45) % 1) * (maxR - 14);
    const pingAlpha = (1 - ((pulseT * 0.45) % 1)) * 0.24;
    ctx.beginPath();
    ctx.arc(cx, cy, pingR, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(${pal.primary}, ${pingAlpha.toFixed(3)})`;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 4. Radar sweep cone + leading beam
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(sweepAngle);

    const coneGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, maxR);
    coneGrad.addColorStop(0, `rgba(${pal.primary}, 0.06)`);
    coneGrad.addColorStop(0.75, `rgba(${pal.primary}, 0.20)`);
    coneGrad.addColorStop(1, `rgba(${pal.primary}, 0.03)`);

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, maxR, -0.58, 0, false);
    ctx.closePath();
    ctx.fillStyle = coneGrad;
    ctx.fill();

    // Sharp leading scanner edge
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(maxR, 0);
    ctx.strokeStyle = `rgba(${pal.primary}, 0.72)`;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();

    // 5. Update & draw neural nodes + synapses + micro bounding boxes
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (animateStep) {
        n.x += n.vx;
        n.y += n.vy;
        const dx = n.x - cx;
        const dy = n.y - cy;
        const d = Math.hypot(dx, dy);
        if (d > maxR - 12) {
          const nx = dx / d;
          const ny = dy / d;
          n.vx -= nx * 0.08;
          n.vy -= ny * 0.08;
        }
        // Trigger detection lock-on when radar beam sweeps over node
        const nodeAngle = Math.atan2(n.y - cy, n.x - cx);
        let diff = (sweepAngle - nodeAngle) % (Math.PI * 2);
        if (diff < -Math.PI) diff += Math.PI * 2;
        if (diff > Math.PI) diff -= Math.PI * 2;
        if (Math.abs(diff) < 0.09 && i % 4 === 0) {
          n.lock = 1.0;
        } else {
          n.lock = Math.max(0, n.lock - 0.015);
        }
      }
    }

    // Synaptic connections
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist < linkDist) {
          const boost = Math.max(a.lock, b.lock) * 0.25;
          const alpha = (1 - dist / linkDist) * 0.24 + boost;
          const rgb = (a.kind === 1 || b.kind === 1) ? pal.secondary : pal.primary;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = `rgba(${rgb}, ${Math.min(0.65, alpha).toFixed(3)})`;
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }
      }
    }

    // Nodes + locked detection boxes
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const rgb = n.kind === 1 ? pal.secondary : pal.primary;
      const alpha = 0.42 + n.lock * 0.55;

      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r + n.lock * 1.2, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
      ctx.fill();

      if (n.lock > 0.14) {
        drawCornerBox(n.x, n.y, 12, 10, n.lock * 0.9, rgb, n.conf, pal);
      }
    }

    // 6. Center vision core emblem
    const corePulse = 1 + Math.sin(pulseT * 4) * 0.08;
    ctx.beginPath();
    ctx.arc(cx, cy, 11 * corePulse, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${pal.primary}, 0.16)`;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = pal.core;
    ctx.fill();

    if (animateStep) {
      sweepAngle = (sweepAngle + 0.026) % (Math.PI * 2);
      pulseT += 0.016;
      rafId = requestAnimationFrame(() => renderFrame(true));
    }
  }

  return {
    start() {
      if (rafId) cancelAnimationFrame(rafId);
      if (reduceMotion) {
        nodes[0].lock = 0.85;
        nodes[4].lock = 0.72;
        renderFrame(false);
      } else {
        rafId = requestAnimationFrame(() => renderFrame(true));
      }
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

function updateUI(health = null, unreachable = false) {
  const els = getEls();
  if (!els.overlay) return;

  const backendElapsed = Number(health?.detector_details?.load_elapsed_sec);
  const localElapsed = (Date.now() - startedAtMs) / 1000;
  const elapsedSec = Number.isFinite(backendElapsed) && backendElapsed > 0 ? backendElapsed : localElapsed;

  if (els.elapsedEl) els.elapsedEl.textContent = formatClock(elapsedSec);

  if (health && health.detector_ready) {
    if (els.kicker) els.kicker.textContent = "Vision Engine · Ready";
    if (els.title) els.title.textContent = "CarbonMind Vision Ready";
    if (els.subtitle) els.subtitle.textContent = "3-Model Fusion SavedModel & 99-class catalog active.";
    if (els.progressFill) els.progressFill.style.width = "100%";
    if (els.chipModel) {
      els.chipModel.dataset.state = "ready";
      els.chipModel.textContent = "Fusion Model · Ready";
    }
    if (els.chipCatalog) {
      els.chipCatalog.dataset.state = "ready";
      els.chipCatalog.textContent = `${health.known_classes_count || 99} Classes · Loaded`;
    }
    if (els.chipLlm) {
      els.chipLlm.dataset.state = health.llm_live ? "ready" : "neutral";
      els.chipLlm.textContent = health.llm_live ? `Gemini 3 Flash · Live` : "AI Assistant · Local mode";
    }
    if (els.errorBox) els.errorBox.hidden = true;
    if (els.miniText) els.miniText.textContent = "Vision model ready";
    if (els.miniPill) els.miniPill.dataset.state = "ready";
    return;
  }

  // Degraded error (model failed to load — not just loading)
  if (health && health.status === "degraded" && !health.detector_loading) {
    const errText = health.detector_details?.error || "Model could not load in the current Python environment.";
    if (els.kicker) els.kicker.textContent = "Vision Engine · Attention Needed";
    if (els.title) els.title.textContent = "Model could not load";
    if (els.subtitle) els.subtitle.textContent = "Check that uvicorn is running inside your tf_cpu environment.";
    if (els.errorBox) {
      els.errorBox.textContent = errText;
      els.errorBox.hidden = false;
    }
    if (els.chipModel) {
      els.chipModel.dataset.state = "error";
      els.chipModel.textContent = "Fusion Model · Error";
    }
    if (els.miniText) els.miniText.textContent = "Model load error — click for details";
    return;
  }

  // Loading / connecting progress
  const phase = unreachable
    ? LOADING_PHASES[0]
    : (LOADING_PHASES.find(p => elapsedSec <= p.maxSec) || LOADING_PHASES[LOADING_PHASES.length - 1]);

  // Smooth asymptotic curve approaching 94% until server reports ready
  const pct = unreachable
    ? Math.min(28, 8 + elapsedSec * 1.4)
    : Math.min(94, 14 + (1 - Math.exp(-elapsedSec / (EXPECTED_LOAD_SEC * 0.55))) * 80);

  if (els.kicker) els.kicker.textContent = unreachable ? "Vision Engine · Connecting" : "Vision Engine · Loading Model";
  if (els.title) els.title.textContent = phase.title;
  if (els.subtitle) els.subtitle.textContent = phase.sub;
  if (els.progressFill) els.progressFill.style.width = `${pct.toFixed(1)}%`;
  if (els.errorBox) els.errorBox.hidden = true;

  if (els.chipModel) {
    els.chipModel.dataset.state = "loading";
    els.chipModel.textContent = unreachable ? "Server · Waiting…" : "Fusion Model · Loading…";
  }
  if (els.chipCatalog) {
    els.chipCatalog.dataset.state = health ? "ready" : "loading";
    els.chipCatalog.textContent = health
      ? `${health.known_classes_count || 99} Classes · Ready`
      : "99-Class Catalog · Pending";
  }
  if (els.chipLlm) {
    els.chipLlm.dataset.state = health ? (health.llm_live ? "ready" : "neutral") : "loading";
    els.chipLlm.textContent = health
      ? (health.llm_live ? "Gemini 3 Flash · Live" : "AI Assistant · Local mode")
      : "Gemini 3 Flash · Checking…";
  }
  if (els.miniText) {
    els.miniText.textContent = `Loading CV model · ${formatClock(elapsedSec)}`;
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
      // Show crisp "Ready!" beat briefly before fading out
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
