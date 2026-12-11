import { API_BASE_URL, API_TIMEOUT_MS, USE_MOCK_API } from "./config.js";
import {
  getInitialSampleAudit,
  mockAskAssistant,
  mockCalculateCarbon,
  mockDetectRoom,
  mockSaveActionPlan,
  mockVerifyAudit
} from "./mockService.js";

export class ApiError extends Error {
  constructor(message, status = 0, details = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

async function requestJson(path, options = {}) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), API_TIMEOUT_MS)
    : null;

  try {
    const response = await fetch(`${API_BASE_URL.replace(/\/$/, "")}${path}`, {
      ...options,
      signal: controller ? controller.signal : undefined
    });

    const contentType = response.headers.get("content-type") || "";
    const payload = contentType.includes("application/json")
      ? await response.json()
      : await response.text();

    if (!response.ok) {
      const serverMsg = payload && typeof payload === "object" && (payload.detail || payload.message || payload.error)
        ? (payload.detail || payload.message || payload.error)
        : `Backend returned HTTP ${response.status}`;
      throw new ApiError(String(serverMsg), response.status, payload);
    }

    return payload;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err && err.name === "AbortError") {
      throw new ApiError("Request timed out. Verify the backend server is running and reachable.", 408);
    }
    throw new ApiError(
      `Could not reach ${API_BASE_URL}. Start the backend server or set USE_MOCK_API = true in js/config.js.`,
      0,
      err
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Polls backend readiness (CV Fusion SavedModel + Gemini 3 Flash + Catalog).
 */
export async function fetchHealth() {
  if (USE_MOCK_API) {
    return {
      status: "ok",
      detector_backend: "mock",
      detector_ready: true,
      detector_loading: false,
      detector_details: { ready: true, loading: false, num_model_classes: 99 },
      llm_provider: "mock",
      llm_model: "mock",
      llm_live: false,
      storage_backend: "memory",
      known_classes_count: 8
    };
  }
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
  try {
    const response = await fetch(`${API_BASE_URL.replace(/\/$/, "")}/health`, {
      method: "GET",
      signal: controller ? controller.signal : undefined
    });
    if (!response.ok) {
      throw new ApiError(`Health check returned HTTP ${response.status}`, response.status);
    }
    return await response.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Loads the initial pre-populated sample audit on page startup.
 */
export async function fetchInitialAudit() {
  if (USE_MOCK_API) {
    return getInitialSampleAudit();
  }
  return requestJson("/audits/sample", { method: "GET" });
}

/**
 * 1. `detectRoom(file)`
 * Sends a `multipart/form-data` room image to `/audits/detect`.
 * Returns `audit_id`, image dimensions, grouped detections, bounding boxes (400×220 space),
 * confidence scores, flagged low-confidence items, lighting analysis, and initial recommendations.
 */
export async function detectRoom(file) {
  if (USE_MOCK_API) {
    return mockDetectRoom(file);
  }
  const formData = new FormData();
  formData.append("image", file, file.name || "room.jpg");
  return requestJson("/audits/detect", {
    method: "POST",
    body: formData
  });
}

/**
 * 2. `verifyAudit(auditId, verifiedItems)`
 * Persists human-confirmed/rejected low-confidence detections and adjusted counts/hours.
 */
export async function verifyAudit(auditId, verifiedItems) {
  if (USE_MOCK_API) {
    return mockVerifyAudit(auditId, verifiedItems);
  }
  return requestJson(`/audits/${encodeURIComponent(auditId)}/verify`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items: verifiedItems })
  });
}

/**
 * 3. `calculateCarbon(auditId, items, forecastYears = 1)`
 * Computes separated `operational` (annual kWh, kgCO₂e/yr, formula) and `embodied`
 * (one-time manufacturing kgCO₂e, LCA breakdown) ledgers plus the grounded AI explanation.
 */
export async function calculateCarbon(auditId, items, forecastYears = 1) {
  if (USE_MOCK_API) {
    return mockCalculateCarbon(auditId, items, forecastYears);
  }
  return requestJson(`/audits/${encodeURIComponent(auditId)}/calculate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items, forecast_years: forecastYears })
  });
}

/**
 * 4. `saveActionPlan(auditId, selectedActions, currentItems = [])`
 * Persists applied/dismissed recommendations and returns updated annual savings totals & timestamp.
 */
export async function saveActionPlan(auditId, selectedActions, currentItems = []) {
  if (USE_MOCK_API) {
    return mockSaveActionPlan(auditId, selectedActions, currentItems);
  }
  return requestJson(`/audits/${encodeURIComponent(auditId)}/action-plan`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      actions: selectedActions,
      items: currentItems
    })
  });
}

/**
 * 5. `askAssistant(auditId, question, context)`
 * Sends a user question + full grounded room context & conversation history to the LLM assistant.
 */
export async function askAssistant(auditId, question, context) {
  if (USE_MOCK_API) {
    return mockAskAssistant(auditId, question, context);
  }
  const rawLighting = context.lighting;
  const lightingPayload = rawLighting
    ? {
        lights_on: Boolean(rawLighting.lights_on ?? rawLighting.lightsOn),
        window_daylight: rawLighting.window_daylight ?? rawLighting.windowDaylight ?? "bright",
        fixtures: rawLighting.fixtures || "",
        watts: Number(rawLighting.watts || 0),
        daylight_hours: Number(rawLighting.daylight_hours ?? rawLighting.daylightHours ?? 0),
        annual_kg_saved: Math.round(Number(rawLighting.annual_kg_saved ?? rawLighting.annualKgSaved ?? 0)),
        finding: rawLighting.finding || "",
        action_title: rawLighting.action_title ?? rawLighting.actionTitle ?? "",
        action_desc: rawLighting.action_desc ?? rawLighting.actionDesc ?? ""
      }
    : null;
  return requestJson(`/audits/${encodeURIComponent(auditId)}/assistant`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      question,
      filename: context.filename || "room.jpg",
      history: context.history || [],
      metrics: {
        yearly_use_kg_co2e: context.m.yearlyUseKg,
        yearly_kwh: Math.round(context.m.yearlyKwh),
        daily_kg_co2e: Number(context.m.dailyUseKg.toFixed(2)),
        manufacturing_kg_co2e: context.m.manufacturingKg,
        years_equivalent: Number(context.m.yearsEquivalent.toFixed(1)),
        saved_yearly_kg_co2e: context.m.savedYearlyKg,
        saved_pct: context.m.savedPct
      },
      items: context.items || [],
      lighting: lightingPayload,
      recommendations: (context.recommendations || []).map(r => ({
        id: r.id,
        title: r.title,
        kind: r.kind,
        annual_kg_saved: r.annualKgSaved ?? r.annual_kg_saved ?? 0,
        applied: Boolean(r.applied),
        dismissed: Boolean(r.dismissed)
      }))
    })
  });
}

/**
 * Safely renders LLM responses whether the backend returns `reply_html` or plain/Markdown `reply_text`.
 */
export function formatAssistantReply(res) {
  if (res && typeof res.reply_html === "string" && res.reply_html.trim()) {
    return res.reply_html
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
      .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  }
  const raw = String(
    (res && (res.reply_text ?? res.reply ?? res.answer ?? res.message)) || ""
  );
  const escaped = raw.replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[ch]));
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\n/g, "<br>");
}
