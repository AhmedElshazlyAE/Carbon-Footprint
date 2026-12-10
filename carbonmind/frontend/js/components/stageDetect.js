import { CLASS_STYLE, EQUIPMENT_SPECS, FLAG_THRESHOLD, WARN_STROKE } from "../config.js";
import {
  boxIsVisible,
  classStyle,
  cropViewBox,
  escapeHtml,
  fmt,
  getBoxItems,
  getFlaggedItems,
  getIncludedItems,
  getInstanceBoxes,
  photoUrl,
  state
} from "../state.js";
import { icon } from "./icons.js";

function cornerReticlePath(b) {
  const len = Math.max(2.5, Math.min(6, b.w * 0.28, b.h * 0.28));
  const x1 = b.x;
  const y1 = b.y;
  const x2 = b.x + b.w;
  const y2 = b.y + b.h;
  const cx = x1 + b.w / 2;
  const cy = y1 + b.h / 2;
  return [
    `M ${x1} ${y1 + len} V ${y1} H ${x1 + len}`,
    `M ${x2 - len} ${y1} H ${x2} V ${y1 + len}`,
    `M ${x1} ${y2 - len} V ${y2} H ${x1 + len}`,
    `M ${x2 - len} ${y2} H ${x2} V ${y2 - len}`,
    `M ${cx - 2.5} ${cy} H ${cx + 2.5} M ${cx} ${cy - 2.5} V ${cy + 2.5}`
  ].join(" ");
}

export function renderApiAlert() {
  if (!state.apiError) return "";
  return `
    <div class="api-alert" role="alert">
      <span>${escapeHtml(state.apiError)}</span>
      <div class="api-alert-actions">
        ${state.lastUploadedFile ? `<button type="button" class="btn btn-sm" data-action="retry-upload">${icon("refresh", 16, 1.5)} Retry</button>` : ""}
        <button type="button" class="btn btn-sm" data-action="dismiss-error">Dismiss</button>
      </div>
    </div>`;
}

export function buildRoomSvg(showAllBoxes = true, focusItem = null) {
  if (focusItem) {
    const isWarn = focusItem.flagged && focusItem.flagStatus === "pending";
    const stroke = isWarn ? WARN_STROKE : classStyle(focusItem.classKey).color;
    const b = focusItem.box;
    const par = state.customPhotoUrl ? "xMidYMid slice" : (state.photoSvgPar || "xMidYMid slice");
    return `<svg viewBox="${cropViewBox(b)}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Cropped preview of ${escapeHtml(focusItem.name)}">
      <image href="${photoUrl()}" width="400" height="220" preserveAspectRatio="${par}" />
      <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="1" fill="none" stroke="${stroke}" stroke-width="1.25" vector-effect="non-scaling-stroke" ${isWarn ? 'stroke-dasharray="5 3"' : ""} />
      <path d="${cornerReticlePath(b)}" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="square" vector-effect="non-scaling-stroke" />
    </svg>`;
  }

  const visibleItems = showAllBoxes ? getBoxItems() : [];
  const boxesHtml = visibleItems.map(it => {
    const isWarn = it.flagged && it.flagStatus === "pending";
    const st = classStyle(it.classKey);
    const stroke = isWarn ? WARN_STROKE : st.color;
    const fill = isWarn ? "rgba(217,119,6,0.14)" : `${st.color}18`;
    return getInstanceBoxes(it).map(b => {
      const conf = it.flagged && it.flagStatus === "confirmed" ? 0.99 : b.conf;
      const hidden = !boxIsVisible(it.classKey);
      return `
      <g class="det-box ${hidden ? "is-hidden" : ""}" data-box-id="${it.id}" data-hover-id="${it.id}" data-class="${it.classKey}" data-conf="${conf}"
         ${isWarn ? 'data-action="go-stage" data-stage="2"' : ""}>
        <title>${st.label}${isWarn ? "?" : ""} ${conf.toFixed(2)}${isWarn ? " — review in 03 Human check" : ""}</title>
        <rect class="box-outline" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="1.5"
              fill="${fill}" stroke="${stroke}" stroke-width="1.25" vector-effect="non-scaling-stroke" ${isWarn ? 'stroke-dasharray="5 3"' : ""} />
        <path class="box-reticle" d="${cornerReticlePath(b)}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="square" vector-effect="non-scaling-stroke" />
      </g>`;
    }).join("");
  }).join("");

  return `<svg viewBox="0 0 400 220" preserveAspectRatio="none" role="img" aria-label="Detected items drawn as bounding boxes over the room photo">${boxesHtml}</svg>`;
}

export function buildBoxLabels() {
  if (state.isScanning) return "";
  return getBoxItems().map(it => {
    const isWarn = it.flagged && it.flagStatus === "pending";
    const st = classStyle(it.classKey);
    return getInstanceBoxes(it).filter(b => b.labelPos).map(b => {
      const conf = it.flagged && it.flagStatus === "confirmed" ? 0.99 : b.conf;
      const hidden = !boxIsVisible(it.classKey);
      const pos = b.labelPos;
      let left = b.x;
      let top = b.y;
      if (pos === "bl") top = b.y + b.h;
      if (pos === "tr") left = b.x + b.w;
      const style = `left:${(left / 400 * 100).toFixed(2)}%; top:${(top / 220 * 100).toFixed(2)}%; --c:${st.color}; --t:${st.text};`;
      const text = isWarn
        ? `${st.label}? ${conf.toFixed(2)} <span class="chk">check</span>`
        : `${st.label} ${conf.toFixed(2)}`;
      return `<span class="det-tag pos-${pos} ${isWarn ? "is-warn" : ""} ${hidden ? "is-hidden" : ""}" data-box-id="${it.id}" data-hover-id="${it.id}" data-class="${it.classKey}" data-conf="${conf}" style="${style}" aria-hidden="true">${text}</span>`;
    }).join("");
  }).join("");
}

export function applyBoxVisibility() {
  let shown = 0;
  let total = 0;
  document.querySelectorAll("#photoSvgWrap g.det-box").forEach(g => {
    const vis = boxIsVisible(g.dataset.class);
    g.classList.toggle("is-hidden", !vis);
    total++;
    if (vis) shown++;
  });
  document.querySelectorAll(".det-tag").forEach(t => {
    t.classList.toggle("is-hidden", !boxIsVisible(t.dataset.class));
  });
  const counter = document.getElementById("boxCount");
  if (counter) counter.textContent = `${shown} of ${total} boxes`;
  document.querySelectorAll(".chip[data-filter]").forEach(c => {
    c.setAttribute("aria-pressed", String(c.dataset.filter === state.classFilter));
  });
}

// No-flicker hover: mutate existing SVG <g> nodes in place
export function setHover(id) {
  state.hoveredId = id;
  if (state.stage !== 1) return;

  document.querySelectorAll("#photoSvgWrap g[data-box-id]").forEach(g => {
    const boxId = g.getAttribute("data-box-id");
    const isMatch = boxId === id;
    g.style.opacity = id && !isMatch ? "0.24" : "1";
    const rect = g.querySelector(".box-outline");
    if (rect) rect.setAttribute("stroke-width", isMatch ? "2.2" : "1.25");
    const reticle = g.querySelector(".box-reticle");
    if (reticle) reticle.setAttribute("stroke-width", isMatch ? "3" : "2");
  });
  document.querySelectorAll(".det-tag[data-box-id]").forEach(t => {
    const isMatch = t.dataset.boxId === id;
    t.classList.toggle("is-dim", !!id && !isMatch);
    t.classList.toggle("is-hover", !!id && isMatch);
  });
  document.querySelectorAll(".item-card[data-id], .flag-callout[data-hover-id]").forEach(el => {
    const matchId = el.dataset.id || el.dataset.hoverId;
    el.classList.toggle("hovered", !!id && matchId === id);
  });
}

export function triggerBeam() {
  const beam = document.getElementById("scannerBeam");
  if (!beam) return;
  beam.classList.remove("scanning");
  void beam.offsetWidth;
  beam.classList.add("scanning");
}

export function renderStageDetect() {
  if (!state.roomLoaded && !state.isScanning) {
    return `
      ${renderApiAlert()}
      <div class="stage-head">
        <div>
          <p class="panel-eyebrow"><span class="panel-idx mono">02</span><span>Spot &amp; count</span></p>
          <h2>Spot &amp; count items</h2>
        </div>
      </div>
      <div class="empty-stage-card" data-drop-zone>
        <div class="empty-stage-icon" aria-hidden="true">${icon("upload", 22, 1.5)}</div>
        <h3>No room photo scanned yet</h3>
        <p class="empty-stage-copy">Upload or capture a room photo to detect equipment, bounding boxes, and connected wattage.</p>
        <div class="empty-stage-actions">
          <button type="button" class="btn btn-primary" data-action="trigger-upload">${icon("upload", 16, 1.5)} Upload room photo</button>
          <button type="button" class="btn" data-action="open-camera">${icon("camera", 16, 1.5)} Capture photo</button>
        </div>
        <div class="drop-banner" aria-hidden="true">Drop any room photo to scan</div>
      </div>
    `;
  }

  const flaggedItems = getFlaggedItems();
  const listItems = state.items.filter(it => !it.mergedIntoId && !(it.flagged && it.flagStatus !== "confirmed"));
  const boxItems = getBoxItems();

  const classCounts = {};
  let totalBoxes = 0;
  let shownBoxes = 0;
  boxItems.forEach(it => {
    const boxes = getInstanceBoxes(it);
    classCounts[it.classKey] = (classCounts[it.classKey] || 0) + boxes.length;
    boxes.forEach(() => {
      totalBoxes++;
      if (boxIsVisible(it.classKey)) shownBoxes++;
    });
  });
  if (state.classFilter !== "all" && !classCounts[state.classFilter]) state.classFilter = "all";

  const detectedKeys = Object.keys(classCounts);
  const chips = [
    `<button type="button" class="chip" data-action="filter-class" data-filter="all" aria-pressed="${state.classFilter === "all"}">All <span class="ct">${totalBoxes}</span></button>`
  ].concat(
    detectedKeys.map(k => `
      <button type="button" class="chip" data-action="filter-class" data-filter="${k}" aria-pressed="${state.classFilter === k}" style="--c:${classStyle(k).color}">
        <span class="sw" aria-hidden="true"></span>${EQUIPMENT_SPECS[k]?.plural || escapeHtml(k)} <span class="ct">${classCounts[k]}</span>
      </button>`)
  ).join("");

  const legendKeys = detectedKeys.length ? detectedKeys : Object.keys(CLASS_STYLE).slice(0, 4);
  const legend = legendKeys.map(k => {
    const st = classStyle(k);
    return `<span class="legend-item"><i class="legend-sw" style="--c:${st.color}" aria-hidden="true"></i>${escapeHtml(st.label)}</span>`;
  }).join("") + (flaggedItems.length
    ? `<span class="legend-item"><i class="legend-sw is-dashed" style="--c:${WARN_STROKE}" aria-hidden="true"></i>needs check (&lt; ${FLAG_THRESHOLD.toFixed(2)})</span>`
    : "");

  const rows = listItems.map(it => {
    const st = classStyle(it.classKey);
    const isRejected = it.flagged && it.flagStatus === "rejected";
    return `
      <li class="item-card ${isRejected ? "rejected" : ""}" data-id="${it.id}" data-hover-id="${it.id}" style="--c:${st.color}">
        <span class="item-icon" aria-hidden="true">${icon(it.classKey, 18, 1.5)}</span>
        <span class="item-info">
          <span class="item-title-row">
            <span class="class-dot" style="--c:${st.color}" aria-hidden="true"></span>
            <span class="item-title">${escapeHtml(it.name)}</span>
          </span>
          <span class="item-meta">${it.watts > 0 ? `${it.hoursPerDay} h/day` : "Embodied only"} · <span class="mono">${it.confidence.toFixed(2)}</span></span>
        </span>
        <span class="item-w">${it.watts} W</span>
        <span class="item-qty" aria-label="${it.qty} counted">×${it.qty}</span>
      </li>`;
  }).join("");

  const pendingItems = flaggedItems.filter(it => it.flagStatus === "pending");
  const pendingFlags = pendingItems.length;
  const firstPending = pendingItems[0] || null;

  let flagCalloutHtml = "";
  if (pendingFlags > 0) {
    flagCalloutHtml = `
      <button type="button" class="flag-callout is-pending" data-action="go-stage" data-stage="2" ${firstPending ? `data-hover-id="${firstPending.id}"` : ""}>
        <span class="flag-callout-left">
          <span class="status-dot is-warn" aria-hidden="true"></span>
          <span>${pendingFlags} low-confidence ${pendingFlags === 1 ? "item" : "items"}</span>
        </span>
        <span class="flag-callout-link mono">Review in 03 Human check →</span>
      </button>`;
  } else if (flaggedItems.length > 0) {
    flagCalloutHtml = `
      <button type="button" class="flag-callout is-ok" data-action="go-stage" data-stage="2">
        <span class="flag-callout-left">
          <span class="status-dot is-ok" aria-hidden="true"></span>
          <span>All flagged items reviewed</span>
        </span>
        <span class="flag-callout-link mono">03 Human check →</span>
      </button>`;
  }

  const included = getIncludedItems();
  const powerW = included.reduce((s, it) => s + it.watts * it.qty, 0);
  const counted = included.reduce((s, it) => s + it.qty, 0);
  const photoAlt = state.customPhotoUrl
    ? `Uploaded room photo ${state.filename} with detected items outlined`
    : state.photoAlt;
  const photoPosStyle = state.customPhotoUrl ? "" : `style="object-position:${state.photoObjectPos || "50% 50%"}"`;

  return `
    ${renderApiAlert()}
    <div class="stage-head">
      <div>
        <p class="panel-eyebrow"><span class="panel-idx mono">02</span><span>Spot &amp; count · ${escapeHtml(state.filename)}</span></p>
        <h2>Spot &amp; count items</h2>
      </div>
      <div class="stage-context-pill">
        <img class="stage-context-thumb" src="${photoUrl()}" width="36" height="24" data-fallback="${state.fallbackKind || "lab"}" alt="" />
        <span class="meta-count mono" id="boxCount">${shownBoxes} of ${totalBoxes} boxes</span>
      </div>
    </div>

    <div class="det-grid">
      <div>
        <div class="det-toolbar">
          <div class="chip-group" role="group" aria-label="Filter boxes by category">${chips}</div>
        </div>
        <div class="photo-stage" id="photoDropZone" data-drop-zone>
          <img class="det-photo ${state.customPhotoUrl ? "is-custom" : ""}" src="${photoUrl()}" ${photoPosStyle} width="1600" height="880"
               data-fallback="${state.fallbackKind || "lab"}" alt="${escapeHtml(photoAlt)}" />
          <div id="photoSvgWrap">${buildRoomSvg(!state.isScanning)}</div>
          <div class="det-labels">${buildBoxLabels()}</div>
          <div class="scanner-beam ${state.isScanning ? "scanning" : ""}" id="scannerBeam" aria-hidden="true"></div>
          ${state.isScanning
            ? `<div class="scan-overlay" role="status"><div class="scan-pill">Scanning room photo…</div></div>`
            : ""}
          <div class="drop-banner" aria-hidden="true">Drop any room photo to scan</div>
        </div>
        <div class="stage-caption">
          <div class="legend-row" aria-label="Bounding box legend">${legend}</div>
        </div>
      </div>

      <aside class="det-side" aria-label="Detection summary">
        <div class="det-side-head">
          <h3>Detected in frame</h3>
          <span class="meta-count mono">${listItems.length} groups</span>
        </div>
        <ul class="det-list">${state.isScanning ? "" : rows}</ul>
        <div>
          ${state.isScanning ? "" : flagCalloutHtml}
          <dl class="det-totals">
            <div><dt>Items counted</dt><dd>${counted}</dd></div>
            <div><dt>Connected load</dt><dd>${fmt(powerW)}<small>W</small></dd></div>
          </dl>
        </div>
      </aside>
    </div>

    <div class="stage-footer">
      <div class="btn-row">
        <button type="button" class="btn" data-action="go-stage" data-stage="0">${icon("back", 16, 1.5)} Back</button>
        <button type="button" class="btn" data-action="rescan">${icon("refresh", 16, 1.5)} Re-scan photo</button>
        <button type="button" class="btn" data-action="open-camera">Capture photo</button>
      </div>
      <button type="button" class="btn btn-primary" data-action="go-stage" data-stage="2">Next: Human check ${icon("arrow", 16, 1.5)}</button>
    </div>
  `;
}
