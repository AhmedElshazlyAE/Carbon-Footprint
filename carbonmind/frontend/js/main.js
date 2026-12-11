import {
  askAssistant,
  calculateCarbon,
  detectRoom,
  formatAssistantReply,
  saveActionPlan,
  verifyAudit
} from "./api.js";
import { USE_MOCK_API } from "./config.js";
import {
  addMatchingCpusLocal,
  adjustItemLocal,
  animateNumbers,
  applyAuditSession,
  buildPlanSummaryText,
  confirmAllFlaggedLocal,
  confirmFlaggedLocal,
  countPendingFlags,
  escapeHtml,
  fmt,
  getIncludedItems,
  getMetrics,
  hasPendingFlag,
  photoUrl,
  reduceMotion,
  rejectAllFlaggedLocal,
  rejectFlaggedLocal,
  serializeSelectedActions,
  serializeVerifiedItems,
  state,
  toggleRecLocal,
  undoFlaggedLocal
} from "./state.js";
import { updateForecastView } from "./components/footprintSvg.js";
import { updateHeroStats } from "./components/hero.js";
import { buildOfflineSvgUri, icon } from "./components/icons.js";
import { renderStageStart } from "./components/stageStart.js";
import { renderStageAction, scrollAiMessages } from "./components/stageAction.js";
import { applyBoxVisibility, renderStageDetect, setHover, triggerBeam } from "./components/stageDetect.js";
import { renderStageCalculate } from "./components/stageCalculate.js";
import { renderStageVerify } from "./components/stageVerify.js";
import { initModelLoader, isBackendModelReady, reopenModelLoader } from "./components/modelLoader.js";
import { initHairlineSpecs, mountHairlineFigure } from "./hairline/host.js";
import { initBgHairlineMesh } from "./hairline/bgMesh.js?v=mesh3";

const hlFigures = { daylight: null };

function syncHairlines() {
  const daySlot = document.getElementById("hlDaylightSlot");
  const m = getMetrics();
  const lightRec = (m.resolvedRecs || []).find(r => r.id === "daylight-lights");
  const lightsApplied = Boolean((lightRec && lightRec.applied) || (state.lighting && !state.lighting.lightsOn));
  const dayIntensity = lightsApplied ? 1 : 0.45;
  if (daySlot) {
    if (!hlFigures.daylight) {
      hlFigures.daylight = mountHairlineFigure(daySlot, "daylight", {
        title: "daylight harvest",
        intensity: dayIntensity,
        play: false
      });
    } else {
      if (hlFigures.daylight.cardEl.parentElement !== daySlot) {
        daySlot.replaceChildren(hlFigures.daylight.cardEl);
      }
      hlFigures.daylight.update({ intensity: dayIntensity });
    }
  }
}

let uploadSeq = 0;
let verifySeq = 0;
let planSeq = 0;
let aiSeq = 0;
let copyTimer = null;
let cameraStream = null;
let queuedUploadFile = null;

function handleImgFallback(img) {
  if (!img || img.dataset.fellBack) return;
  img.dataset.fellBack = "1";
  const kind = img.dataset.fallback || "lab";
  img.src = buildOfflineSvgUri(kind);
  if (kind === "hero") state.heroPhotoOffline = true;
  if (kind === "lab" && !state.customPhotoUrl) {
    state.samplePhotoOffline = true;
    if (state.stage === 1) render();
  }
}

function bindPanelImages(scope) {
  scope.querySelectorAll("img[data-fallback]").forEach(img => {
    img.addEventListener("error", () => handleImgFallback(img));
    if (img.complete && img.naturalWidth === 0) handleImgFallback(img);
  });
}

let lastActiveW = 0;
let lastRenderedStage = 0;
let switchTimer = 0;
let roRafId = 0;

function syncAccordionWidth() {
  const acc = document.getElementById("workspaceAccordion");
  if (!acc) return;
  const w = Math.max(320, Math.round(acc.clientWidth - 240));
  if (w !== lastActiveW) {
    lastActiveW = w;
    acc.style.setProperty("--active-w", `${w}px`);
  }
}

function updateScrollFade() {
  const acc = document.getElementById("workspaceAccordion");
  if (!acc) return;
  acc.querySelectorAll(".acc-panel").forEach((panelEl, idx) => {
    const body = document.getElementById(`panelBody${idx}`);
    if (!body || !panelEl.classList.contains("is-active")) {
      panelEl.classList.remove("has-scroll-more");
      return;
    }
    const hasMore = body.scrollHeight - body.scrollTop - body.clientHeight > 10;
    panelEl.classList.toggle("has-scroll-more", hasMore);
  });
}

const STAGE_META = [
  {
    idx: "01",
    title: "Start",
    desc: "Upload or capture a room photo to start an audit",
    metric: () => (state.roomLoaded ? escapeHtml(state.filename) : "Ready to scan")
  },
  {
    idx: "02",
    title: "Spot & count",
    desc: "Group equipment, corner reticles, and rated wattage",
    metric: () => {
      const inc = getIncludedItems();
      const cnt = inc.reduce((s, it) => s + (it.qty || 0), 0);
      const pw = inc.reduce((s, it) => s + it.watts * it.qty, 0);
      return state.roomLoaded ? `${fmt(cnt)} items · ${fmt(pw)} W` : "Awaiting scan";
    }
  },
  {
    idx: "03",
    title: "Human check",
    desc: "Verify detections below 0.70 confidence and hours",
    metric: () => {
      if (!state.roomLoaded) return "Gate < 0.70";
      const pend = countPendingFlags();
      return pend > 0 ? `${pend} item${pend === 1 ? "" : "s"} pending` : "All items verified";
    }
  },
  {
    idx: "04",
    title: "Calculate",
    desc: "Separate yearly electricity from upfront build carbon",
    metric: () => {
      if (!state.roomLoaded) return "Use vs. build";
      const m = getMetrics();
      return `${fmt(m.yearlyUseKg)} kg/yr · ${fmt(m.manufacturingKg)} kg build`;
    }
  },
  {
    idx: "05",
    title: "Take action",
    desc: "Daylight check, Gemma advisor, and ranked savings",
    metric: () => {
      if (!state.roomLoaded) return "Ranked savings";
      const m = getMetrics();
      return m.savedYearlyKg > 0 ? `−${fmt(m.savedYearlyKg)} kg/yr (−${m.savedPct}%)` : "Rank room actions";
    }
  }
];

function hideSpineTooltip() {
  const tip = document.getElementById("spineTooltip");
  if (!tip) return;
  tip.classList.remove("is-visible");
  tip.setAttribute("aria-hidden", "true");
}

function showSpineTooltip(spineEl, idx) {
  const acc = document.getElementById("workspaceAccordion");
  const tip = document.getElementById("spineTooltip");
  const meta = STAGE_META[idx];
  if (!acc || !tip || !meta || idx === state.stage || window.innerWidth <= 960) {
    hideSpineTooltip();
    return;
  }

  const stIdx = document.getElementById("stIdx");
  const stTitle = document.getElementById("stTitle");
  const stDesc = document.getElementById("stDesc");
  const stMetric = document.getElementById("stMetric");
  if (stIdx) stIdx.textContent = meta.idx;
  if (stTitle) stTitle.textContent = meta.title;
  if (stDesc) stDesc.textContent = meta.desc;
  if (stMetric) stMetric.textContent = meta.metric();

  const panelEl = spineEl.closest(".acc-panel");
  const panelLeft = panelEl ? panelEl.offsetLeft : 0;
  const panelW = panelEl ? panelEl.offsetWidth : 60;
  if (idx < state.stage) {
    tip.dataset.side = "right";
    tip.style.left = `${panelLeft + Math.max(panelW, 74) + 8}px`;
    tip.style.right = "auto";
  } else {
    tip.dataset.side = "left";
    tip.style.right = `${Math.max(8, acc.clientWidth - panelLeft + 8)}px`;
    tip.style.left = "auto";
  }

  tip.setAttribute("aria-hidden", "false");
  tip.classList.add("is-visible");
}

function compactKg(n) {
  const v = Math.round(Number(n) || 0);
  if (v >= 10000) return `${(v / 1000).toFixed(1)}k`;
  return fmt(v);
}

function updateAccordionUI() {
  const acc = document.getElementById("workspaceAccordion");
  if (!acc) return;

  const stageChanged = state.stage !== lastRenderedStage;
  if (stageChanged) {
    acc.dataset.slideDir = state.stage >= lastRenderedStage ? "forward" : "backward";
    lastRenderedStage = state.stage;
    acc.classList.add("is-switching");
    if (switchTimer) clearTimeout(switchTimer);
    switchTimer = window.setTimeout(() => {
      acc.classList.remove("is-switching");
      updateScrollFade();
    }, 940);
  }
  syncAccordionWidth();

  const panels = acc.querySelectorAll(".acc-panel");
  panels.forEach((panelEl, i) => {
    const active = i === state.stage;
    panelEl.classList.toggle("is-active", active);
    panelEl.classList.toggle("is-done", state.roomLoaded && i < state.stage);
    const spine = document.getElementById(`accSpine${i}`);
    if (spine) spine.setAttribute("aria-expanded", String(active));
  });
  document.querySelectorAll('#method .pipe-card[data-stage]').forEach(btn => {
    btn.classList.toggle("is-current", Number(btn.dataset.stage) === state.stage);
  });
  hideSpineTooltip();
  if (!stageChanged) requestAnimationFrame(updateScrollFade);

  const m = getMetrics();
  const pendingCount = countPendingFlags();
  const counted = getIncludedItems().reduce((s, it) => s + (it.qty || 0), 0);

  const cue0 = document.getElementById("spineCue0");
  const cue1 = document.getElementById("spineCue1");
  const cue2 = document.getElementById("spineCue2");
  const cue3 = document.getElementById("spineCue3");
  const cue4 = document.getElementById("spineCue4");

  if (cue0) {
    cue0.innerHTML = `<span class="status-dot ${state.roomLoaded ? "is-ok" : ""}" aria-hidden="true"></span>`;
  }
  if (cue1) {
    cue1.textContent = state.roomLoaded ? String(counted) : "—";
  }
  if (cue2) {
    if (!state.roomLoaded) {
      cue2.textContent = "—";
    } else if (pendingCount > 0) {
      cue2.innerHTML = `<span class="spine-cue-warn"><span class="status-dot is-warn" aria-hidden="true"></span>${pendingCount}</span>`;
    } else {
      cue2.innerHTML = `<span class="spine-cue-ok" aria-label="All reviewed">${icon("check", 14, 1.8)}</span>`;
    }
  }
  if (cue3) {
    cue3.textContent = state.roomLoaded ? compactKg(m.yearlyUseKg) : "—";
  }
  if (cue4) {
    cue4.textContent = state.roomLoaded ? (m.savedPct > 0 ? `−${m.savedPct}%` : "0%") : "—";
  }
}

export function render() {
  const renderers = [
    renderStageStart,
    renderStageDetect,
    renderStageVerify,
    renderStageCalculate,
    renderStageAction
  ];

  renderers.forEach((fn, idx) => {
    const host = document.getElementById(`panelInner${idx}`);
    if (!host) return;
    host.innerHTML = fn();
    bindPanelImages(host);
  });

  updateAccordionUI();
  if (state.stage === 1 && state.hoveredId) setHover(state.hoveredId);
  const activeHost = document.getElementById(`panelInner${state.stage}`);
  if (activeHost) animateNumbers(activeHost);
  updateHeroStats();
  syncHairlines();
}

function goToStage(idx) {
  const next = Math.max(0, Math.min(4, Number(idx) || 0));
  if (next === state.stage) return;
  state.stage = next;
  updateAccordionUI();
  updateHeroStats();

  if (next === 1 && state.hoveredId) setHover(state.hoveredId);
  window.setTimeout(() => {
    if (state.stage !== next) return;
    const activeHost = document.getElementById(`panelInner${next}`);
    if (activeHost) animateNumbers(activeHost);
  }, 620);

  const acc = document.getElementById("workspaceAccordion");
  if (acc) {
    const isMobile = typeof window !== "undefined" && window.innerWidth <= 960;
    if (isMobile) {
      const targetPanel = acc.querySelector(`.acc-panel[data-panel="${next}"]`);
      if (targetPanel) {
        targetPanel.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
      }
    } else if (acc.getBoundingClientRect().top < 0) {
      acc.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    }
  }
}

function setFootprintSlotHover(slotId) {
  const wrap = document.getElementById("panelInner3");
  if (!wrap) return;
  wrap.querySelectorAll("[data-fp-slot]").forEach(el => {
    el.classList.toggle("is-hover", Boolean(slotId) && el.dataset.fpSlot === slotId);
  });
}

async function copyPlanSummary() {
  const text = buildPlanSummaryText();
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    state.planCopied = true;
    if (copyTimer) clearTimeout(copyTimer);
    render();
    copyTimer = setTimeout(() => {
      state.planCopied = false;
      render();
    }, 2000);
  } catch (_) {}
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
      render();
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
  state.roomLoaded = true;
  state.hoveredId = null;
  state.forecastYears = 1;
  state.classFilter = "all";
  state.chatMessages = [];
  state.aiTyping = false;
  state.apiError = null;
  state.isScanning = true;
  render();
  // Advance to Panel 02 on the next animation frame so the horizontal slide always animates cleanly
  requestAnimationFrame(() => {
    goToStage(1);
    triggerBeam();
  });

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
    state.apiError = err.message || "Room advisor request failed.";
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
  const accordion = document.getElementById("workspaceAccordion");
  const roomInput = document.getElementById("roomPhotoInput");
  const cameraFileInput = document.getElementById("cameraFileInput");
  const navCtaWrap = document.getElementById("navCtaWrap");
  const navCtaTrigger = document.getElementById("navCtaTrigger");
  const navMenuCapture = document.getElementById("navMenuCapture");
  const navMenuUpload = document.getElementById("navMenuUpload");
  const brandLink = document.querySelector(".brand[data-action='go-stage']");

  if (brandLink) {
    brandLink.addEventListener("click", e => {
      e.preventDefault();
      goToStage(0);
    });
  }

  const methodStrip = document.getElementById("method");
  if (methodStrip) {
    methodStrip.addEventListener("click", e => {
      const btn = e.target.closest('[data-action="go-stage"]');
      if (!btn) return;
      goToStage(Number(btn.dataset.stage));
    });
  }

  if (accordion) {
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => {
        if (roRafId) return;
        roRafId = requestAnimationFrame(() => {
          roRafId = 0;
          syncAccordionWidth();
          updateScrollFade();
        });
      });
      ro.observe(accordion);
    }
    syncAccordionWidth();
    updateScrollFade();

    accordion.querySelectorAll(".acc-body").forEach(body => {
      body.addEventListener("scroll", updateScrollFade, { passive: true });
    });

    accordion.querySelectorAll(".acc-spine").forEach((spineEl, idx) => {
      spineEl.addEventListener("pointerenter", () => showSpineTooltip(spineEl, idx));
      spineEl.addEventListener("pointerleave", hideSpineTooltip);
      spineEl.addEventListener("focusin", () => showSpineTooltip(spineEl, idx));
      spineEl.addEventListener("focusout", hideSpineTooltip);
    });

    accordion.addEventListener("click", e => {
      const actionEl = e.target.closest("[data-action]");
      if (!actionEl) return;
      const action = actionEl.dataset.action;

      if (action === "go-stage") {
        goToStage(Number(actionEl.dataset.stage));
      } else if (action === "trigger-upload") {
        if (roomInput) roomInput.click();
      } else if (action === "copy-plan") {
        copyPlanSummary();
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
      } else if (action === "confirm-all-flagged") {
        if (confirmAllFlaggedLocal()) {
          render();
          syncVerificationAndCalculation();
        }
      } else if (action === "reject-all-flagged") {
        if (rejectAllFlaggedLocal()) {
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
      } else if (action === "add-matching-cpus") {
        if (addMatchingCpusLocal(Number(actionEl.dataset.qty))) {
          render();
          syncVerificationAndCalculation();
        }
      } else if (action === "dismiss-cpu-hint") {
        state.cpuHintDismissed = true;
        render();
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

    accordion.addEventListener("input", e => {
      if (e.target && e.target.id === "forecastSlider") {
        state.forecastYears = Number(e.target.value);
        updateForecastView();
        updateAccordionUI();
      }
    });

    accordion.addEventListener("submit", e => {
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

    accordion.addEventListener("mouseover", e => {
      if (state.stage === 1) {
        const hoverEl = e.target.closest("[data-hover-id]");
        setHover(hoverEl ? hoverEl.dataset.hoverId : null);
      } else if (state.stage === 3) {
        const fpEl = e.target.closest("[data-fp-slot]");
        setFootprintSlotHover(fpEl ? fpEl.dataset.fpSlot : null);
      }
    });

    accordion.addEventListener("mouseleave", () => {
      if (state.stage === 1) setHover(null);
      if (state.stage === 3) setFootprintSlotHover(null);
    });

    accordion.addEventListener("dragover", e => {
      const dropZone = e.target.closest("[data-drop-zone]");
      if (!dropZone) return;
      e.preventDefault();
      dropZone.classList.add("drag-over");
    });

    accordion.addEventListener("dragleave", e => {
      const dropZone = e.target.closest("[data-drop-zone]");
      if (!dropZone) return;
      if (!dropZone.contains(e.relatedTarget)) {
        dropZone.classList.remove("drag-over");
      }
    });

    accordion.addEventListener("drop", e => {
      const dropZone = e.target.closest("[data-drop-zone]");
      if (!dropZone) return;
      e.preventDefault();
      dropZone.classList.remove("drag-over");
      const files = e.dataTransfer && e.dataTransfer.files;
      if (files && files[0]) processUploadedFile(files[0]);
    });
  }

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
    if (e.key === "Escape") {
      setNavCtaOpen(false);
      hideSpineTooltip();
      return;
    }
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (camModalEl && camModalEl.classList.contains("is-open")) return;
    const tgt = e.target;
    if (tgt && tgt.closest && tgt.closest('input, textarea, select, [contenteditable="true"]')) return;

    if (e.key >= "1" && e.key <= "5") {
      e.preventDefault();
      const idx = Number(e.key) - 1;
      goToStage(idx);
      const focusTarget = window.innerWidth <= 960
        ? document.getElementById(`accSpine${idx}`)
        : document.getElementById(`panelBody${idx}`);
      if (focusTarget) focusTarget.focus({ preventScroll: true });
    } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && tgt && tgt.closest && tgt.closest(".acc-spine, .acc-body")) {
      e.preventDefault();
      const delta = e.key === "ArrowRight" ? 1 : -1;
      const next = (state.stage + delta + 5) % 5;
      goToStage(next);
      const focusTarget = window.innerWidth <= 960
        ? document.getElementById(`accSpine${next}`)
        : document.getElementById(`panelBody${next}`);
      if (focusTarget) focusTarget.focus({ preventScroll: true });
    }
  });

  // File inputs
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

  // Light / Dark Theme Toggle (atomic swap prevents transition contrast flash)
  const themeToggle = document.getElementById("themeToggle");
  if (themeToggle) {
    themeToggle.addEventListener("click", () => {
      const root = document.documentElement;
      const nextTheme = root.dataset.theme === "dark" ? "light" : "dark";
      root.classList.add("is-theming");
      root.dataset.theme = nextTheme;
      themeToggle.setAttribute("aria-pressed", String(nextTheme === "dark"));
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute("content", nextTheme === "dark" ? "#0B120F" : "#F4F7F5");
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("is-theming")));
    });
  }
}

async function bootstrap() {
  initBgHairlineMesh(document.getElementById("bgHairlineMesh"));
  wireEvents();
  initHairlineSpecs().then(ok => { if (ok) syncHairlines(); });

  initModelLoader(async () => {
    if (queuedUploadFile) {
      const pending = queuedUploadFile;
      queuedUploadFile = null;
      await processUploadedFile(pending);
    }
  });

  render();
}

bootstrap();
