import {
  askAssistant,
  calculateCarbon,
  detectRoom,
  fetchInitialAudit,
  formatAssistantReply,
  saveActionPlan,
  verifyAudit
} from "./api.js";
import { USE_MOCK_API } from "./config.js";
import { getInitialSampleAudit } from "./mockService.js";
import {
  adjustItemLocal,
  animateNumbers,
  applyAuditSession,
  confirmFlaggedLocal,
  escapeHtml,
  getMetrics,
  hasPendingFlag,
  reduceMotion,
  rejectFlaggedLocal,
  serializeSelectedActions,
  serializeVerifiedItems,
  state,
  toggleRecLocal,
  undoFlaggedLocal
} from "./state.js";
import { updateForecastView } from "./components/footprintSvg.js";
import { initHeroOverlay, renderHeroOverlay, updateHeroStats } from "./components/hero.js";
import { buildOfflineSvgUri } from "./components/icons.js";
import { renderStageAction, scrollAiMessages } from "./components/stageAction.js";
import { applyBoxVisibility, renderStageDetect, setHover, triggerBeam } from "./components/stageDetect.js";
import { renderStageCalculate } from "./components/stageCalculate.js";
import { renderStageVerify } from "./components/stageVerify.js";
import { initModelLoader, isBackendModelReady, reopenModelLoader } from "./components/modelLoader.js";

let uploadSeq = 0;
let verifySeq = 0;
let planSeq = 0;
let aiSeq = 0;
let cameraStream = null;
let queuedUploadFile = null;
let sampleLoadedFromBackend = false;

function handleImgFallback(img) {
  if (!img || img.dataset.fellBack) return;
  img.dataset.fellBack = "1";
  const kind = img.dataset.fallback || "lab";
  img.src = buildOfflineSvgUri(kind);
  if (kind === "hero") {
    state.heroPhotoOffline = true;
    renderHeroOverlay();
  }
  if (kind === "lab" && !state.customPhotoUrl) {
    state.samplePhotoOffline = true;
    if (state.stage === 1) render();
  }
}

function bindStageImages(panel) {
  panel.querySelectorAll("img[data-fallback]").forEach(img => {
    img.addEventListener("error", () => handleImgFallback(img));
    if (img.complete && img.naturalWidth === 0) handleImgFallback(img);
  });
}

function updateStepperUI() {
  const pending = hasPendingFlag();
  const dot = document.getElementById("humanCheckDot");
  if (dot) dot.style.display = pending ? "inline-block" : "none";

  document.querySelectorAll("#stepperNav .step-btn").forEach((btn, i) => {
    btn.classList.toggle("active", i === state.stage);
    btn.classList.toggle("done", i < state.stage);
    if (i === state.stage) btn.setAttribute("aria-current", "step");
    else btn.removeAttribute("aria-current");
  });
  document.querySelectorAll(".nav-link").forEach(a => {
    a.classList.toggle("is-current", a.dataset.stage !== undefined && Number(a.dataset.stage) === state.stage);
  });
}

export function render() {
  updateStepperUI();
  const panel = document.getElementById("stagePanel");
  if (!panel) return;

  if (state.stage === 0) panel.innerHTML = renderStageDetect();
  else if (state.stage === 1) panel.innerHTML = renderStageVerify();
  else if (state.stage === 2) panel.innerHTML = renderStageCalculate();
  else panel.innerHTML = renderStageAction();

  bindStageImages(panel);
  if (state.stage === 0 && state.hoveredId) setHover(state.hoveredId);
  animateNumbers(panel);
  updateHeroStats();
}

function goToStage(idx) {
  state.stage = idx;
  render();
  const nav = document.getElementById("stepperNav");
  if (nav && nav.getBoundingClientRect().top < 0) {
    nav.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }
}

function jumpToHumanCheck() {
  state.stage = 1;
  render();
  const ws = document.getElementById("workspace");
  if (!ws) return;
  ws.querySelectorAll(".reveal").forEach(el => el.classList.add("in"));
  ws.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
}

/* ---------- Async API Coordination ---------- */
async function syncVerificationAndCalculation() {
  const seq = ++verifySeq;
  const itemsPayload = serializeVerifiedItems();
  try {
    await verifyAudit(state.auditId, itemsPayload);
    const calc = await calculateCarbon(state.auditId, itemsPayload, state.forecastYears);
    if (seq !== verifySeq) return;
    state.calculation = calc;
    if (state.apiError) {
      state.apiError = null;
      render();
    } else if (!USE_MOCK_API) {
      updateHeroStats();
      if (state.stage === 2) render();
    }
  } catch (err) {
    if (seq !== verifySeq) return;
    state.apiError = err.message || "Could not sync verified items with backend.";
    render();
  }
}

async function syncActionPlan() {
  const seq = ++planSeq;
  if (!USE_MOCK_API) {
    state.isSavingPlan = true;
    render();
  }
  try {
    const plan = await saveActionPlan(
      state.auditId,
      serializeSelectedActions(),
      serializeVerifiedItems()
    );
    if (seq !== planSeq) return;
    state.planSummary = plan;
    state.isSavingPlan = false;
    state.apiError = null;
    if (!USE_MOCK_API) render();
  } catch (err) {
    if (seq !== planSeq) return;
    state.isSavingPlan = false;
    state.apiError = err.message || "Could not save action plan.";
    render();
  }
}

async function processUploadedFile(file) {
  if (!file) return;
  if (file.type && !file.type.startsWith("image/")) return;

  if (!USE_MOCK_API && !isBackendModelReady()) {
    queuedUploadFile = file;
    reopenModelLoader();
    return;
  }

  const seq = ++uploadSeq;
  aiSeq++;

  if (state.customPhotoUrl) URL.revokeObjectURL(state.customPhotoUrl);
  const objectUrl = URL.createObjectURL(file);

  state.lastUploadedFile = file;
  state.customPhotoUrl = objectUrl;
  state.filename = file.name || "Uploaded_Room.jpg";
  state.stage = 0;
  state.hoveredId = null;
  state.forecastYears = 1;
  state.classFilter = "all";
  state.chatMessages = [];
  state.aiTyping = false;
  state.apiError = null;
  state.isScanning = true;
  render();
  triggerBeam();

  const ws = document.getElementById("stepperNav");
  if (ws && typeof ws.scrollIntoView === "function") {
    ws.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }

  try {
    const session = await detectRoom(file);
    if (seq !== uploadSeq) return;
    applyAuditSession(session);
    state.filename = file.name || session.filename || state.filename;
    state.isScanning = false;
    render();
  } catch (err) {
    if (seq !== uploadSeq) return;
    state.isScanning = false;
    state.apiError = err.message || "Room detection failed.";
    render();
  }
}

async function askAiQuestion(text) {
  const clean = String(text || "").trim();
  if (!clean || state.aiTyping) return;
  const seq = ++aiSeq;

  const history = state.chatMessages.map(msg => ({
    role: msg.role === "user" ? "user" : "assistant",
    content: String(msg.html || "").replace(/<[^>]+>/g, "")
  }));

  state.chatMessages.push({ role: "user", html: escapeHtml(clean) });
  state.aiTyping = true;
  state.apiError = null;
  render();
  scrollAiMessages();

  try {
    const m = getMetrics();
    const res = await askAssistant(state.auditId, clean, {
      m,
      lighting: state.lighting,
      filename: state.filename,
      pendingFlag: hasPendingFlag(),
      history,
      items: serializeVerifiedItems(),
      recommendations: m.resolvedRecs
    });
    if (seq !== aiSeq) return;
    const replyHtml = formatAssistantReply(res);
    state.chatMessages.push({ role: "bot", html: replyHtml });
    state.aiTyping = false;
    render();
    scrollAiMessages();
    const inp = document.getElementById("aiChatInput");
    if (inp) inp.focus();
  } catch (err) {
    if (seq !== aiSeq) return;
    state.aiTyping = false;
    state.apiError = err.message || "AI Assistant request failed.";
    render();
  }
}

function resetAiChat() {
  aiSeq++;
  state.chatMessages = [];
  state.aiTyping = false;
  render();
}

/* ---------- Live Camera Capture Modal ---------- */
function stopCameraStream() {
  if (cameraStream) {
    cameraStream.getTracks().forEach(t => t.stop());
    cameraStream = null;
  }
  const video = document.getElementById("cameraVideo");
  if (video) {
    video.srcObject = null;
    video.hidden = true;
  }
}

function closeCameraModal() {
  stopCameraStream();
  const modal = document.getElementById("cameraModal");
  if (modal) modal.classList.remove("is-open");
}

async function openCameraModal() {
  const modal = document.getElementById("cameraModal");
  const video = document.getElementById("cameraVideo");
  const status = document.getElementById("cameraStatus");
  const snapBtn = document.getElementById("snapPhotoBtn");
  if (!modal || !video || !status || !snapBtn) return;

  modal.classList.add("is-open");
  snapBtn.disabled = true;
  video.hidden = true;
  status.hidden = false;
  status.textContent = "Starting camera…";

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    status.textContent = "Live camera preview is unavailable in this browser. Use “Choose from device” to capture or pick a photo.";
    return;
  }

  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    video.srcObject = cameraStream;
    await video.play();
    status.hidden = true;
    video.hidden = false;
    snapBtn.disabled = false;
  } catch (_) {
    status.textContent = "Camera access was blocked or no camera was detected. Use “Choose from device” instead.";
  }
}

function captureCameraFrame() {
  const video = document.getElementById("cameraVideo");
  if (!video || !video.videoWidth || !video.videoHeight) return;
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const stamp = new Date().toTimeString().slice(0, 5).replace(":", "");
  canvas.toBlob(blob => {
    if (!blob) return;
    const file = new File([blob], `Captured_Room_${stamp}.jpg`, { type: "image/jpeg" });
    closeCameraModal();
    processUploadedFile(file);
  }, "image/jpeg", 0.92);
}

/* ---------- Event Delegation & Global UI Wiring ---------- */
function wireEvents() {
  const stepperNav = document.getElementById("stepperNav");
  const panel = document.getElementById("stagePanel");
  const roomInput = document.getElementById("roomPhotoInput");
  const cameraFileInput = document.getElementById("cameraFileInput");
  const navCtaWrap = document.getElementById("navCtaWrap");
  const navCtaTrigger = document.getElementById("navCtaTrigger");
  const navMenuCapture = document.getElementById("navMenuCapture");
  const navMenuUpload = document.getElementById("navMenuUpload");

  if (stepperNav) {
    stepperNav.addEventListener("click", e => {
      const btn = e.target.closest("[data-action='go-stage']");
      if (btn) goToStage(Number(btn.dataset.stage));
    });
  }

  if (panel) {
    panel.addEventListener("click", e => {
      const actionEl = e.target.closest("[data-action]");
      if (!actionEl) return;
      const action = actionEl.dataset.action;

      if (action === "go-stage") {
        goToStage(Number(actionEl.dataset.stage));
      } else if (action === "filter-class") {
        state.classFilter = actionEl.dataset.filter || "all";
        applyBoxVisibility();
      } else if (action === "confirm-flag") {
        if (confirmFlaggedLocal(actionEl.dataset.id)) {
          render();
          syncVerificationAndCalculation();
        }
      } else if (action === "reject-flag") {
        if (rejectFlaggedLocal(actionEl.dataset.id)) {
          render();
          syncVerificationAndCalculation();
        }
      } else if (action === "undo-flag") {
        if (undoFlaggedLocal(actionEl.dataset.id)) {
          render();
          syncVerificationAndCalculation();
        }
      } else if (action === "adjust-item") {
        if (adjustItemLocal(actionEl.dataset.id, actionEl.dataset.field, Number(actionEl.dataset.delta))) {
          render();
          syncVerificationAndCalculation();
        }
      } else if (action === "toggle-rec") {
        if (toggleRecLocal(actionEl.dataset.id, actionEl.dataset.mode)) {
          render();
          syncActionPlan();
        }
      } else if (action === "ask-ai") {
        askAiQuestion(actionEl.dataset.question);
      } else if (action === "reset-chat") {
        resetAiChat();
      } else if (action === "rescan") {
        triggerBeam();
      } else if (action === "open-camera") {
        openCameraModal();
      } else if (action === "retry-upload" && state.lastUploadedFile) {
        processUploadedFile(state.lastUploadedFile);
      } else if (action === "dismiss-error") {
        state.apiError = null;
        render();
      }
    });

    panel.addEventListener("input", e => {
      if (e.target && e.target.id === "forecastSlider") {
        state.forecastYears = Number(e.target.value);
        updateForecastView();
      }
    });

    panel.addEventListener("submit", e => {
      const form = e.target.closest(".ai-form");
      if (!form) return;
      e.preventDefault();
      const inp = document.getElementById("aiChatInput");
      if (!inp) return;
      const val = inp.value.trim();
      if (!val) return;
      inp.value = "";
      askAiQuestion(val);
    });

    panel.addEventListener("mouseover", e => {
      if (state.stage !== 0) return;
      const hoverEl = e.target.closest("[data-hover-id]");
      setHover(hoverEl ? hoverEl.dataset.hoverId : null);
    });

    panel.addEventListener("mouseleave", () => {
      if (state.stage === 0) setHover(null);
    });

    panel.addEventListener("dragover", e => {
      const dropZone = e.target.closest("#photoDropZone");
      if (!dropZone) return;
      e.preventDefault();
      dropZone.classList.add("drag-over");
    });

    panel.addEventListener("dragleave", e => {
      const dropZone = e.target.closest("#photoDropZone");
      if (!dropZone) return;
      if (!dropZone.contains(e.relatedTarget)) {
        dropZone.classList.remove("drag-over");
      }
    });

    panel.addEventListener("drop", e => {
      const dropZone = e.target.closest("#photoDropZone");
      if (!dropZone) return;
      e.preventDefault();
      dropZone.classList.remove("drag-over");
      const files = e.dataTransfer && e.dataTransfer.files;
      if (files && files[0]) processUploadedFile(files[0]);
    });
  }

  // Static image offline fallback wiring
  document.querySelectorAll("img[data-fallback]").forEach(img => {
    img.addEventListener("error", () => handleImgFallback(img));
    if (img.complete && img.naturalWidth === 0) handleImgFallback(img);
  });

  // Navbar CTA dropdown
  const setNavCtaOpen = open => {
    if (!navCtaWrap || !navCtaTrigger) return;
    navCtaWrap.classList.toggle("is-open", open);
    navCtaTrigger.setAttribute("aria-expanded", String(open));
  };

  if (navCtaTrigger) {
    navCtaTrigger.addEventListener("click", e => {
      e.stopPropagation();
      setNavCtaOpen(!navCtaWrap.classList.contains("is-open"));
    });
  }
  if (navMenuCapture) {
    navMenuCapture.addEventListener("click", () => {
      setNavCtaOpen(false);
      openCameraModal();
    });
  }
  if (navMenuUpload) {
    navMenuUpload.addEventListener("click", () => {
      setNavCtaOpen(false);
      if (roomInput) roomInput.click();
    });
  }
  document.addEventListener("click", e => {
    if (navCtaWrap && navCtaWrap.classList.contains("is-open") && !navCtaWrap.contains(e.target)) {
      setNavCtaOpen(false);
    }
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") setNavCtaOpen(false);
  });

  // File inputs & Hero CTA buttons
  if (roomInput) {
    roomInput.addEventListener("change", e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      processUploadedFile(f);
      e.target.value = "";
    });
  }
  if (cameraFileInput) {
    cameraFileInput.addEventListener("change", e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      closeCameraModal();
      processUploadedFile(f);
      e.target.value = "";
    });
  }
  document.querySelectorAll("[data-upload-btn]").forEach(btn => {
    btn.addEventListener("click", () => { if (roomInput) roomInput.click(); });
  });
  document.querySelectorAll("[data-capture-btn]").forEach(btn => {
    btn.addEventListener("click", openCameraModal);
  });

  // Camera modal buttons
  const closeCamBtn = document.getElementById("closeCameraBtn");
  const cancelCamBtn = document.getElementById("cancelCameraBtn");
  const snapCamBtn = document.getElementById("snapPhotoBtn");
  const fallbackCamBtn = document.getElementById("cameraFallbackBtn");
  const camModalEl = document.getElementById("cameraModal");
  if (closeCamBtn) closeCamBtn.addEventListener("click", closeCameraModal);
  if (cancelCamBtn) cancelCamBtn.addEventListener("click", closeCameraModal);
  if (snapCamBtn) snapCamBtn.addEventListener("click", captureCameraFrame);
  if (fallbackCamBtn) fallbackCamBtn.addEventListener("click", () => { if (cameraFileInput) cameraFileInput.click(); });
  if (camModalEl) camModalEl.addEventListener("click", e => { if (e.target === camModalEl) closeCameraModal(); });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && camModalEl && camModalEl.classList.contains("is-open")) closeCameraModal();
  });

  // Smooth anchor navigation for 01 Method & all stage links in navbar
  document.querySelectorAll("a[href^='#']").forEach(a => {
    a.addEventListener("click", e => {
      const href = a.getAttribute("href");
      const target = href ? document.querySelector(href) : null;
      if (!target) return;
      e.preventDefault();
      if (a.dataset.stage !== undefined) {
        state.stage = Number(a.dataset.stage);
        render();
      } else if (a.classList.contains("nav-link")) {
        document.querySelectorAll(".nav-link").forEach(link => {
          link.classList.toggle("is-current", link === a);
        });
      }
      target.querySelectorAll(".reveal").forEach(el => el.classList.add("in"));
      target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    });
  });

  // Light / Dark Theme Toggle
  const themeToggle = document.getElementById("themeToggle");
  if (themeToggle) {
    themeToggle.addEventListener("click", () => {
      const root = document.documentElement;
      const nextTheme = root.dataset.theme === "dark" ? "light" : "dark";
      root.dataset.theme = nextTheme;
      themeToggle.setAttribute("aria-pressed", String(nextTheme === "dark"));
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute("content", nextTheme === "dark" ? "#0B1410" : "#F4F7F5");
    });
  }
}

function initScrollMotion() {
  const reveals = Array.from(document.querySelectorAll(".reveal"));
  if (typeof IntersectionObserver === "undefined" || reduceMotion) {
    reveals.forEach(el => el.classList.add("in"));
  } else {
    reveals.forEach(el => {
      if (el.getBoundingClientRect().top < window.innerHeight * 1.05) el.classList.add("in");
    });
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.05, rootMargin: "0px 0px 24px 0px" });
    reveals.filter(el => !el.classList.contains("in")).forEach(el => io.observe(el));
  }

  const steps = Array.from(document.querySelectorAll(".tl-step"));
  if (typeof IntersectionObserver !== "undefined" && steps.length) {
    const tl = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) steps.forEach(s => s.classList.toggle("is-active", s === e.target));
      });
    }, { rootMargin: "-35% 0px -50% 0px" });
    steps.forEach(s => tl.observe(s));
  }
}

async function bootstrap() {
  wireEvents();
  initScrollMotion();
  initHeroOverlay(jumpToHumanCheck);

  initModelLoader(async () => {
    if (queuedUploadFile) {
      const pending = queuedUploadFile;
      queuedUploadFile = null;
      await processUploadedFile(pending);
      return;
    }
    if (!sampleLoadedFromBackend && !state.customPhotoUrl) {
      try {
        const liveSample = await fetchInitialAudit();
        sampleLoadedFromBackend = true;
        applyAuditSession(liveSample);
        state.apiError = null;
        render();
      } catch (_) {}
    }
  });

  try {
    const initialSession = await fetchInitialAudit();
    sampleLoadedFromBackend = true;
    applyAuditSession(initialSession);
  } catch (err) {
    applyAuditSession(getInitialSampleAudit());
    // Avoid flashing a scary red error while the Vision Engine loading canvas is booting up
    if (USE_MOCK_API) {
      state.apiError = err.message || "Could not load initial sample audit.";
    }
  }

  render();
}

bootstrap();
