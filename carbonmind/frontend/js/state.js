import {
  CLASS_STYLE,
  EQUIPMENT_SPECS,
  FLAG_THRESHOLD,
  GRID_FACTOR,
  SAMPLE_PHOTO_URL,
  WORKDAYS_PER_YEAR,
  ensureEquipmentClass,
  normalizeClassKey
} from "./config.js";
import { buildOfflineSvgUri } from "./components/icons.js";

const numberFormatter = new Intl.NumberFormat("en-US");

export const prevCounts = {};
export const prevBars = {};

export const reduceMotion =
  typeof window !== "undefined" &&
  window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const state = {
  auditId: null,
  activeDemoId: null,
  filename: "",
  photoAlt: "",
  photoObjectPos: "50% 50%",
  photoSvgPar: "xMidYMid slice",
  fallbackKind: null,
  samplePhotoOffline: false,
  heroPhotoOffline: false,
  stage: 0,
  hoveredId: null,
  customPhotoUrl: null,
  lastUploadedFile: null,
  isScanning: false,
  isSavingPlan: false,
  apiError: null,
  forecastYears: 1,
  classFilter: "all",
  items: [],
  recommendations: [],
  lighting: null,
  calculation: null,
  planSummary: null,
  chatMessages: [],
  aiTyping: false,
  cpuHintDismissed: false,
  roomLoaded: false,
  planCopied: false
};

export function fmt(n) {
  return numberFormatter.format(Number(n) || 0);
}

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[ch]));
}

export function classStyle(key) {
  const norm = normalizeClassKey(key);
  if (!CLASS_STYLE[norm]) ensureEquipmentClass(norm);
  return CLASS_STYLE[norm] || CLASS_STYLE.monitor;
}

export function photoUrl() {
  if (state.customPhotoUrl) return state.customPhotoUrl;
  return "";
}

export function countSpan(key, value, opts = {}) {
  const prefix = opts.prefix || "";
  const dec = opts.dec || 0;
  const text = prefix + (dec ? Number(value).toFixed(dec) : fmt(Math.round(Number(value) || 0)));
  return `<span data-count="${value}" data-key="${key}" data-dec="${dec}" data-prefix="${prefix}">${text}</span>`;
}

export function animateNumbers(root) {
  const scope = root || document;
  scope.querySelectorAll("[data-count]").forEach(el => {
    const key = el.dataset.key || "";
    const to = Number(el.dataset.count);
    const dec = Number(el.dataset.dec || 0);
    const prefix = el.dataset.prefix || "";
    const from = key in prevCounts ? prevCounts[key] : 0;
    prevCounts[key] = to;
    const out = v => prefix + (dec ? v.toFixed(dec) : fmt(Math.round(v)));
    if (reduceMotion || from === to || typeof requestAnimationFrame === "undefined") {
      el.textContent = out(to);
      return;
    }
    const t0 = performance.now();
    const dur = 520;
    const step = now => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = out(from + (to - from) * e);
      if (p < 1) requestAnimationFrame(step);
    };
    el.textContent = out(from);
    requestAnimationFrame(step);
  });

  scope.querySelectorAll("[data-bar]").forEach(el => {
    const key = el.dataset.bar;
    const to = Number(el.dataset.scale ?? 1);
    const from = key in prevBars ? prevBars[key] : 0.04;
    prevBars[key] = to;
    if (reduceMotion || from === to || typeof requestAnimationFrame === "undefined") {
      el.style.transform = `scaleX(${to})`;
      return;
    }
    el.style.transition = "none";
    el.style.transform = `scaleX(${from})`;
    void el.offsetWidth;
    el.style.transition = "";
    requestAnimationFrame(() => { el.style.transform = `scaleX(${to})`; });
  });
}

export function getIncludedItems(items = state.items) {
  return items.filter(
    it => it.flagStatus !== "pending" && it.flagStatus !== "rejected" && !it.mergedIntoId && it.qty > 0
  );
}

export function getFlaggedItem(items = state.items) {
  return items.find(it => it.flagged) || null;
}

export function getFlaggedItems(items = state.items) {
  return items.filter(it => it.flagged);
}

export function countPendingFlags(items = state.items) {
  return items.filter(it => it.flagged && it.flagStatus === "pending").length;
}

export function hasPendingFlag(items = state.items) {
  return countPendingFlags(items) > 0;
}

export function getBoxItems(items = state.items) {
  return items.filter(it => it.flagStatus !== "rejected" && (it.qty > 0 || it.mergedIntoId));
}

export function getInstanceBoxes(it) {
  if (Array.isArray(it.boxes) && it.boxes.length) return it.boxes;
  const b = it.box || { x: 24, y: 24, w: 120, h: 48 };
  let pos = "tl";
  if (b.y < 14) pos = "tli";
  else if (b.x > 300) pos = "tr";
  return [{ x: b.x, y: b.y, w: b.w, h: b.h, conf: it.confidence, labelPos: pos }];
}

export function boxIsVisible(classKey) {
  return state.classFilter === "all" || state.classFilter === classKey;
}

export function cropViewBox(box) {
  const pad = 14;
  let w = box.w + pad * 2;
  let h = box.h + pad * 2;
  if (w / h < 1.5) w = h * 1.5; else h = w / 1.5;
  w = Math.min(w, 400);
  h = Math.min(h, 220);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const x = Math.max(0, Math.min(400 - w, cx - w / 2));
  const y = Math.max(0, Math.min(220 - h, cy - h / 2));
  return `${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
}

export function computeRecAnnualSaving(rec, classYearlyKg, totalYearlyKg) {
  if (rec.kind === "life") return 0;
  if (rec.fixedKg > 0) return Math.round(rec.fixedKg);
  if (rec.rate <= 0) return 0;
  if (rec.targetClass === "all") return Math.round(totalYearlyKg * rec.rate);
  if (rec.targetClass === "screens") {
    const screensKg =
      (classYearlyKg.monitor || 0) +
      (classYearlyKg.laptop || 0) +
      (classYearlyKg.cpu || 0) +
      (classYearlyKg.tv || 0) +
      (classYearlyKg.smartboard || 0);
    return Math.round(screensKg * rec.rate);
  }
  return Math.round((classYearlyKg[rec.targetClass] || 0) * rec.rate);
}

export function getMetrics() {
  const included = getIncludedItems();
  let yearlyKwh = 0;
  let manufacturingKg = 0;
  const classYearlyKg = {};

  included.forEach(it => {
    if (it.watts > 0 && it.hoursPerDay > 0) {
      const itemKwh = (it.qty * it.watts * it.hoursPerDay * WORKDAYS_PER_YEAR) / 1000;
      yearlyKwh += itemKwh;
      const itemKg = itemKwh * GRID_FACTOR;
      classYearlyKg[it.classKey] = (classYearlyKg[it.classKey] || 0) + itemKg;
    }
    manufacturingKg += it.qty * it.embodiedPerUnit;
  });

  if (state.calculation && state.calculation.operational && state.calculation.embodied) {
    yearlyKwh = state.calculation.operational.yearly_kwh;
    manufacturingKg = state.calculation.embodied.total_kg_co2e;
    if (state.calculation.operational.by_class_kg_co2e) {
      Object.assign(classYearlyKg, state.calculation.operational.by_class_kg_co2e);
    }
  }

  const yearlyUseKg = state.calculation?.operational?.yearly_kg_co2e ?? Math.round(yearlyKwh * GRID_FACTOR);
  const dailyUseKg = state.calculation?.operational?.daily_kg_co2e ?? (yearlyUseKg / WORKDAYS_PER_YEAR);
  const yearsEquivalent = state.calculation?.embodied?.years_equivalent ?? (yearlyUseKg > 0 ? (manufacturingKg / yearlyUseKg) : 0);

  const resolvedRecs = state.recommendations.map(rec => ({
    ...rec,
    annualKgSaved: typeof rec.serverAnnualKgSaved === "number"
      ? rec.serverAnnualKgSaved
      : computeRecAnnualSaving(rec, classYearlyKg, yearlyUseKg)
  }));

  const appliedRecs = resolvedRecs.filter(r => r.applied && !r.dismissed);
  const savedYearlyKg = state.planSummary?.saved_yearly_kg_co2e ?? appliedRecs.reduce((sum, r) => sum + r.annualKgSaved, 0);
  const savedPct = state.planSummary?.saved_pct ?? (yearlyUseKg > 0 ? Math.min(95, Math.round((savedYearlyKg / yearlyUseKg) * 100)) : 0);

  return {
    included,
    yearlyKwh,
    yearlyUseKg,
    dailyUseKg,
    manufacturingKg,
    yearsEquivalent,
    resolvedRecs,
    appliedRecs,
    savedYearlyKg,
    savedPct,
    classYearlyKg
  };
}

function projectBoxToStage(rawBox, imageMeta) {
  let x = Number(rawBox.x ?? 0);
  let y = Number(rawBox.y ?? 0);
  let w = Number(rawBox.w ?? 0);
  let h = Number(rawBox.h ?? 0);

  // Support [x1, y1, x2, y2] bbox format from raw CV detectors if `w`/`h` were omitted
  if (!w && !h && rawBox.x2 !== undefined && rawBox.y2 !== undefined) {
    x = Number(rawBox.x1 ?? 0);
    y = Number(rawBox.y1 ?? 0);
    w = Math.max(1, Number(rawBox.x2) - x);
    h = Math.max(1, Number(rawBox.y2) - y);
  }

  const space = imageMeta && imageMeta.coord_space;
  const imgW = Number(imageMeta?.width || 0);
  const imgH = Number(imageMeta?.height || 0);
  const isNormalized =
    space === "normalized" ||
    (w > 0 && w <= 1 && h > 0 && h <= 1 && x >= 0 && x <= 1 && y >= 0 && y <= 1);
  const isPixels =
    space === "pixels" ||
    (!isNormalized && !space && imgW > 400 && (x + w > 402 || y + h > 222));

  if (isNormalized) {
    if (imgW > 0 && imgH > 0) {
      const pxX = x * imgW;
      const pxY = y * imgH;
      const pxW = w * imgW;
      const pxH = h * imgH;
      const scale = Math.max(400 / imgW, 220 / imgH);
      const offX = (imgW * scale - 400) / 2;
      const offY = (imgH * scale - 220) / 2;
      x = pxX * scale - offX;
      y = pxY * scale - offY;
      w = pxW * scale;
      h = pxH * scale;
    } else {
      x *= 400;
      y *= 220;
      w *= 400;
      h *= 220;
    }
  } else if (isPixels && imgW > 0 && imgH > 0) {
    const scale = Math.max(400 / imgW, 220 / imgH);
    const offX = (imgW * scale - 400) / 2;
    const offY = (imgH * scale - 220) / 2;
    x = x * scale - offX;
    y = y * scale - offY;
    w = w * scale;
    h = h * scale;
  }

  return {
    x: Number(Math.max(0, Math.min(396, x)).toFixed(1)),
    y: Number(Math.max(0, Math.min(216, y)).toFixed(1)),
    w: Number(Math.max(4, Math.min(400, w)).toFixed(1)),
    h: Number(Math.max(4, Math.min(220, h)).toFixed(1))
  };
}

/**
 * Normalizes an API detection response (`snake_case` or `camelCase`, `400x220` / normalized / pixel boxes) into UI state.
 */
export function applyAuditSession(session) {
  state.auditId = session.audit_id || state.auditId;
  state.activeDemoId = session.demo_id || null;
  state.filename = session.filename || state.filename;
  if (session.photo_alt) state.photoAlt = session.photo_alt;
  if (session.object_pos) state.photoObjectPos = session.object_pos;
  if (session.svg_par) state.photoSvgPar = session.svg_par;
  if (session.fallback_kind) state.fallbackKind = session.fallback_kind;

  const imageMeta = session.image || null;

  state.items = (session.detections || []).map((d, idx) => {
    const rawKey = d.class_key || d.classKey || d.label || "monitor";
    const classKey = normalizeClassKey(rawKey);
    const rawBoxes = Array.isArray(d.boxes) ? d.boxes : (d.box ? [d.box] : []);
    const hasExplicitLabel = rawBoxes.some(b => b.label_pos !== undefined || b.labelPos !== undefined);
    const boxes = rawBoxes.map((b, bIdx) => {
      const projected = projectBoxToStage(b, imageMeta);
      let labelPos = b.label_pos ?? b.labelPos ?? null;
      if (!hasExplicitLabel && bIdx === 0) {
        labelPos = projected.y < 14 ? "tli" : projected.x > 300 ? "tr" : "tl";
      }
      return {
        ...projected,
        conf: Number(b.conf ?? d.confidence ?? 0.9),
        labelPos
      };
    });
    const first = boxes[0] || { x: 24, y: 24, w: 120, h: 48, conf: 0.9 };
    const conf = Number(d.confidence ?? first.conf ?? 0.9);
    const flagged = d.flagged !== undefined ? Boolean(d.flagged) : conf < FLAG_THRESHOLD;
    const spec = ensureEquipmentClass(classKey, {
      name: d.name,
      category: d.category,
      watts: d.watts,
      hoursPerDay: d.hours_per_day ?? d.hoursPerDay,
      embodiedPerUnit: d.embodied_per_unit_kg ?? d.embodiedPerUnit,
      color: d.color,
      flagged
    });
    return {
      id: d.id || `det-${classKey}-${idx}`,
      classKey,
      name: d.name || (flagged ? `${spec.singular}?` : spec.plural),
      category: d.category || (flagged ? "Low score · check" : spec.category),
      qty: Number(d.qty ?? (boxes.length || 1)),
      originalQty: Number(d.original_qty ?? d.originalQty ?? d.qty ?? (boxes.length || 1)),
      watts: Number(d.watts ?? spec.watts),
      hoursPerDay: Number(d.hours_per_day ?? d.hoursPerDay ?? spec.hoursPerDay),
      embodiedPerUnit: Number(d.embodied_per_unit_kg ?? d.embodiedPerUnit ?? spec.embodiedPerUnit),
      confidence: conf,
      flagged,
      flagStatus: d.flag_status || d.flagStatus || (flagged ? "pending" : "none"),
      mergedIntoId: d.merged_into_id ?? d.mergedIntoId ?? null,
      box: { x: first.x, y: first.y, w: first.w, h: first.h },
      boxes
    };
  });

  if (session.lighting) {
    const l = session.lighting;
    state.lighting = {
      lightsOn: Boolean(l.lights_on ?? l.lightsOn),
      windowDaylight: l.window_daylight ?? l.windowDaylight ?? "bright",
      fixtures: l.fixtures || "",
      watts: Number(l.watts || 0),
      daylightHours: Number(l.daylight_hours ?? l.daylightHours ?? 0),
      annualKgSaved: Number(l.annual_kg_saved ?? l.annualKgSaved ?? 0),
      finding: l.finding || "",
      actionTitle: l.action_title ?? l.actionTitle ?? "Turn off ceiling lights in daylight",
      actionDesc: l.action_desc ?? l.actionDesc ?? ""
    };
  } else {
    state.lighting = null;
  }

  state.recommendations = (session.recommendations || []).map((r, i) => ({
    id: r.id,
    rank: Number(r.rank ?? i + 1),
    kind: r.kind || "use",
    targetClass: r.target_class ?? r.targetClass ?? "all",
    rate: Number(r.rate ?? 0),
    fixedKg: Number(r.fixed_kg ?? r.fixedKg ?? 0),
    serverAnnualKgSaved: typeof r.annual_kg_saved === "number" ? r.annual_kg_saved : undefined,
    title: r.title,
    desc: r.desc,
    avoidsBuildLabel: r.avoids_build_label ?? r.avoidsBuildLabel ?? "Avoids new build",
    applied: Boolean(r.applied),
    dismissed: Boolean(r.dismissed)
  }));

  state.calculation = session.calculation || null;
  state.planSummary = session.action_plan || null;
  state.cpuHintDismissed = false;
  state.planCopied = false;
}

export function confirmFlaggedLocal(id) {
  const item = state.items.find(it => it.id === id);
  if (!item || item.flagStatus === "confirmed") return false;

  const existingGroup = state.items.find(
    other => other.id !== item.id && !other.flagged && other.classKey === item.classKey
  );

  item.flagStatus = "confirmed";
  item.confidence = 0.99;

  if (existingGroup) {
    existingGroup.qty += item.originalQty;
    item.qty = 0;
    item.mergedIntoId = existingGroup.id;
  } else {
    const spec = ensureEquipmentClass(item.classKey, item);
    item.qty = item.originalQty;
    item.name = spec.plural;
    item.category = "Verified by human";
  }
  state.calculation = null;
  state.planSummary = null;
  return true;
}

export function rejectFlaggedLocal(id) {
  const item = state.items.find(it => it.id === id);
  if (!item) return false;

  if (item.mergedIntoId) {
    const target = state.items.find(other => other.id === item.mergedIntoId);
    if (target) target.qty = Math.max(0, target.qty - item.originalQty);
    item.mergedIntoId = null;
  }
  item.qty = 0;
  item.flagStatus = "rejected";
  state.calculation = null;
  state.planSummary = null;
  return true;
}

export function confirmAllFlaggedLocal() {
  const pending = getFlaggedItems().filter(it => it.flagStatus === "pending");
  if (!pending.length) return false;
  let changed = false;
  pending.forEach(it => {
    if (confirmFlaggedLocal(it.id)) changed = true;
  });
  return changed;
}

export function rejectAllFlaggedLocal() {
  const pending = getFlaggedItems().filter(it => it.flagStatus === "pending");
  if (!pending.length) return false;
  let changed = false;
  pending.forEach(it => {
    if (rejectFlaggedLocal(it.id)) changed = true;
  });
  return changed;
}

export function undoFlaggedLocal(id) {
  const item = state.items.find(it => it.id === id);
  if (!item) return false;

  if (item.mergedIntoId) {
    const target = state.items.find(other => other.id === item.mergedIntoId);
    if (target) target.qty = Math.max(0, target.qty - item.originalQty);
    item.mergedIntoId = null;
  }
  item.qty = item.originalQty;
  item.flagStatus = "pending";
  item.confidence = (getInstanceBoxes(item)[0] || {}).conf || item.confidence;
  const spec = ensureEquipmentClass(item.classKey, item);
  item.name = `${spec.singular}?`;
  item.category = "Low score · check";
  state.calculation = null;
  state.planSummary = null;
  return true;
}

export function adjustItemLocal(id, field, delta) {
  const item = state.items.find(it => it.id === id);
  if (!item) return false;
  if (field === "qty") item.qty = Math.max(0, item.qty + delta);
  else if (field === "hours") item.hoursPerDay = Math.min(24, Math.max(0, Number((item.hoursPerDay + delta).toFixed(1))));
  state.calculation = null;
  state.planSummary = null;
  return true;
}

/**
 * 1-click Stage 2 helper for computer labs where desktop towers are hidden under desks
 * or flat silver SFF cases missed by the camera.
 */
export function addMatchingCpusLocal(targetQty) {
  const qty = Math.max(1, Math.round(Number(targetQty) || 0));
  if (!qty) return false;
  const spec = ensureEquipmentClass("cpu");
  const existing = state.items.find(
    it => !it.flagged && !it.mergedIntoId && it.classKey === "cpu"
  );
  if (existing) {
    existing.qty = Math.max(existing.qty, qty);
  } else {
    state.items.push({
      id: "manual-cpus",
      classKey: "cpu",
      name: spec.plural,
      category: "Added by reviewer (under-desk)",
      qty,
      originalQty: qty,
      watts: spec.watts,
      hoursPerDay: spec.hoursPerDay,
      embodiedPerUnit: spec.embodiedPerUnit,
      confidence: 0.99,
      flagged: false,
      flagStatus: "none",
      mergedIntoId: null,
      box: { x: 0, y: 0, w: 0, h: 0 },
      boxes: []
    });
  }
  state.cpuHintDismissed = true;
  state.calculation = null;
  state.planSummary = null;
  return true;
}

export function toggleRecLocal(id, mode) {
  const rec = state.recommendations.find(r => r.id === id);
  if (!rec) return false;
  if (mode === "apply") {
    rec.applied = !rec.applied;
    if (rec.applied) rec.dismissed = false;
  } else if (mode === "dismiss") {
    rec.dismissed = !rec.dismissed;
    if (rec.dismissed) rec.applied = false;
  }
  state.planSummary = null;
  return true;
}

export function serializeVerifiedItems(items = state.items) {
  return items.map(it => ({
    id: it.id,
    class_key: it.classKey,
    name: it.name,
    qty: it.qty,
    watts: it.watts,
    hours_per_day: it.hoursPerDay,
    embodied_per_unit_kg: it.embodiedPerUnit,
    flagged: it.flagged,
    flag_status: it.flagStatus,
    merged_into_id: it.mergedIntoId
  }));
}

export function serializeSelectedActions(recs = state.recommendations) {
  return recs.map(r => ({
    id: r.id,
    rank: r.rank,
    kind: r.kind,
    title: r.title,
    target_class: r.targetClass,
    rate: r.rate,
    fixed_kg: r.fixedKg || 0,
    applied: r.applied,
    dismissed: r.dismissed
  }));
}

export function buildPlanSummaryText() {
  const m = getMetrics();
  const targetKg = Math.max(0, m.yearlyUseKg - m.savedYearlyKg);
  const lines = [
    `CarbonMind Room Audit — ${state.filename}`,
    `Grid: ${GRID_FACTOR} kgCO₂e/kWh · ${WORKDAYS_PER_YEAR} workdays/yr`,
    `Annual electricity: ${fmt(m.yearlyUseKg)} kgCO₂e/yr (${fmt(Math.round(m.yearlyKwh))} kWh/yr)`,
    `Equipment manufacturing: ${fmt(m.manufacturingKg)} kgCO₂e (one-time)`,
    `Applied actions (${m.appliedRecs.length}):`
  ];
  if (m.appliedRecs.length) {
    m.appliedRecs.forEach(r => {
      const impact = r.annualKgSaved > 0 ? `−${fmt(r.annualKgSaved)} kgCO₂e/yr` : "Avoids new build";
      lines.push(`- ${r.title}: ${impact}`);
    });
  } else {
    lines.push("- None applied yet");
  }
  lines.push(`Total annual savings: −${fmt(m.savedYearlyKg)} kgCO₂e/yr (−${m.savedPct}%)`);
  lines.push(`Target electricity: ${fmt(targetKg)} kgCO₂e/yr`);
  return lines.join("\n");
}
