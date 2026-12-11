import { EQUIPMENT_SPECS } from "../config.js";
import { escapeHtml, getFlaggedItems, state } from "../state.js";
import { icon } from "./icons.js";
import { buildRoomSvg, renderApiAlert } from "./stageDetect.js";

function renderVerifyCard(flaggedItem) {
  const spec = EQUIPMENT_SPECS[flaggedItem.classKey] || EQUIPMENT_SPECS.monitor;
  const status = flaggedItem.flagStatus;
  const mergedTarget = flaggedItem.mergedIntoId
    ? state.items.find(it => it.id === flaggedItem.mergedIntoId)
    : null;

  let cardClass = "";
  let cardHeading = "Low-confidence item needs review";
  let badgeHtml = `<span class="meta-tag is-warn mono">${flaggedItem.confidence.toFixed(2)} · Pending</span>`;
  let subCopy = `Detected at ${Math.round(flaggedItem.confidence * 100)}% confidence (${flaggedItem.watts} W, ${flaggedItem.hoursPerDay} h/day). Excluded from totals until confirmed.`;
  let actionsHtml = "";

  if (status === "pending") {
    actionsHtml = `
      <button type="button" class="btn btn-primary btn-sm" data-action="confirm-flag" data-id="${flaggedItem.id}">${icon("check", 16, 1.5)} Yes, confirm item</button>
      <button type="button" class="btn btn-sm" data-action="reject-flag" data-id="${flaggedItem.id}">${icon("x", 16, 1.5)} Remove (×0)</button>
    `;
  } else if (status === "confirmed") {
    cardClass = "verified";
    cardHeading = "Detection verified";
    badgeHtml = `<span class="meta-tag is-ok mono">0.99 · Confirmed</span>`;
    subCopy = mergedTarget
      ? `Confirmed and merged into ${escapeHtml(mergedTarget.name)} (×${mergedTarget.qty}) in the totals below.`
      : "Confirmed and included in the room totals below.";
    actionsHtml = `
      <span class="meta-status is-ok"><span class="status-dot is-ok" aria-hidden="true"></span>Included in totals</span>
      <button type="button" class="btn btn-sm" data-action="undo-flag" data-id="${flaggedItem.id}">${icon("undo", 16, 1.5)} Undo</button>
    `;
  } else if (status === "rejected") {
    cardClass = "rejected";
    cardHeading = "Detection removed";
    badgeHtml = `<span class="meta-tag mono">Excluded</span>`;
    subCopy = "Set to ×0 and excluded from electricity and manufacturing calculations.";
    actionsHtml = `<button type="button" class="btn btn-sm" data-action="undo-flag" data-id="${flaggedItem.id}">${icon("undo", 16, 1.5)} Undo</button>`;
  }

  return `
    <div class="verify-card review-card ${cardClass}">
      <div class="verify-head-row">
        <h3>${cardHeading}</h3>
        ${badgeHtml}
      </div>
      <div class="verify-crop-row">
        <div class="crop-frame">${buildRoomSvg(false, flaggedItem)}</div>
        <div class="verify-crop-body">
          <p class="verify-question">${spec.singular}? <span class="mono verify-score-inline">(${flaggedItem.confidence.toFixed(2)})</span></p>
          <p class="verify-sub">${subCopy}</p>
          <div class="verify-actions">${actionsHtml}</div>
        </div>
      </div>
    </div>`;
}

export function renderStageVerify() {
  if (!state.roomLoaded) {
    return `
      ${renderApiAlert()}
      <div class="stage-head">
        <div>
          <p class="panel-eyebrow"><span class="panel-idx mono">03</span><span>Human check</span></p>
          <h2>Human check</h2>
        </div>
      </div>
      <div class="empty-stage-card" data-drop-zone>
        <div class="empty-stage-icon" aria-hidden="true">${icon("check", 22, 1.5)}</div>
        <h3>Waiting for a room scan</h3>
        <p class="empty-stage-copy">Low-confidence detections below 0.70 and editable item counts will appear here after you upload a room photo.</p>
        <div class="empty-stage-actions">
          <button type="button" class="btn btn-primary" data-action="trigger-upload">${icon("upload", 16, 1.5)} Upload room photo</button>
          <button type="button" class="btn" data-action="open-camera">${icon("camera", 16, 1.5)} Capture photo</button>
        </div>
        <div class="drop-banner" aria-hidden="true">Drop any room photo to scan</div>
      </div>
    `;
  }

  const flaggedItems = getFlaggedItems();
  const pendingFlags = flaggedItems.filter(it => it.flagStatus === "pending").length;
  const tableItems = state.items.filter(
    it => it.flagStatus !== "pending" && it.flagStatus !== "rejected" && !it.mergedIntoId
  );

  const monitorQty = tableItems
    .filter(it => it.classKey === "monitor")
    .reduce((sum, it) => sum + (it.qty || 0), 0);
  const cpuQty = tableItems
    .filter(it => it.classKey === "cpu")
    .reduce((sum, it) => sum + (it.qty || 0), 0);
  const laptopQty = tableItems
    .filter(it => it.classKey === "laptop")
    .reduce((sum, it) => sum + (it.qty || 0), 0);
  const showCpuHint =
    !state.cpuHintDismissed && monitorQty >= 2 && cpuQty < monitorQty && laptopQty === 0;
  const cpuHintHtml = showCpuHint
    ? `
      <div class="cpu-hint-card" role="region" aria-label="Hidden desktop CPUs prompt">
        <div class="cpu-hint-head">
          <span class="cpu-hint-title">${icon("cpu", 16, 1.5)} Hidden under-desk Desktop CPUs?</span>
          <span class="meta-tag mono">${monitorQty} monitors · ${cpuQty} CPUs</span>
        </div>
        <p class="cpu-hint-sub">Lab towers are often tucked under desks or flat behind monitors. Add ${monitorQty} Desktop CPUs (95 W each) to match your verified monitors?</p>
        <div class="cpu-hint-actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="add-matching-cpus" data-qty="${monitorQty}">${icon("check", 16, 1.5)} Match CPUs to monitors (×${monitorQty})</button>
          <button type="button" class="btn btn-sm" data-action="dismiss-cpu-hint">Skip</button>
        </div>
      </div>`
    : "";

  const gateScore = flaggedItems.length ? flaggedItems[0].confidence : 0.62;
  const gateX = Math.max(16, Math.min(296, Math.round(16 + gateScore * 280)));
  const gateThresholdX = Math.round(16 + 0.7 * 280);
  const gateDiagramHtml = `
    <div class="gate-diagram-card" aria-label="Confidence gating threshold rule">
      <div class="gate-diag-head">
        <h3>How confidence gating works (<span class="mono">&lt; 0.70</span>)</h3>
        <span class="meta-tag mono">${flaggedItems.length ? `Sample ${gateScore.toFixed(2)}` : "Gate 0.70"}</span>
      </div>
      <svg class="gate-diag-svg" viewBox="0 0 316 58" role="img" aria-label="Confidence score axis from 0.00 to 1.00 showing 0.70 threshold gate">
        <rect x="16" y="20" width="${gateThresholdX - 16}" height="10" rx="4" class="gate-bar-review" />
        <rect x="${gateThresholdX}" y="20" width="${296 - gateThresholdX}" height="10" rx="4" class="gate-bar-pass" />
        <line x1="${gateThresholdX}" y1="10" x2="${gateThresholdX}" y2="40" class="gate-rule-line" />
        <circle cx="${gateX}" cy="25" r="5" class="gate-pin-dot" />
        <text x="16" y="50" class="gate-axis-lbl">0.00</text>
        <text x="${gateX}" y="13" text-anchor="middle" class="gate-pin-lbl">${gateScore.toFixed(2)}</text>
        <text x="${gateThresholdX}" y="50" text-anchor="middle" class="gate-thresh-lbl">0.70 gate</text>
        <text x="296" y="50" text-anchor="end" class="gate-axis-lbl">1.00</text>
      </svg>
      <div class="gate-diag-legend">
        <div class="gate-leg-item">
          <span class="status-dot is-warn" aria-hidden="true"></span>
          <span><strong>&lt; 0.70</strong> Held out of totals until human review</span>
        </div>
        <div class="gate-leg-item">
          <span class="status-dot is-ok" aria-hidden="true"></span>
          <span><strong>&ge; 0.70</strong> Counted automatically with editable hours</span>
        </div>
      </div>
    </div>`;

  return `
    ${renderApiAlert()}
    <div class="stage-head">
      <div>
        <p class="panel-eyebrow"><span class="panel-idx mono">03</span><span>Human check</span></p>
        <h2>Human check</h2>
      </div>
      ${flaggedItems.length
        ? `<span class="meta-status mono ${pendingFlags ? "is-warn" : "is-ok"}"><span class="status-dot ${pendingFlags ? "is-warn" : "is-ok"}" aria-hidden="true"></span>${pendingFlags} pending · ${flaggedItems.length} flagged</span>`
        : ""}
    </div>
    <div class="stage-grid">
      <div class="verify-col">
        ${flaggedItems.length ? `
          <div class="verify-scroll-head">
            <div class="verify-scroll-title">
              <h3 class="summary-heading">Low-confidence detections</h3>
              <span class="verify-scroll-hint mono">${flaggedItems.length} total</span>
            </div>
            <div class="verify-bulk-actions" role="group" aria-label="Bulk review actions">
              <button type="button" class="btn btn-primary btn-sm" data-action="confirm-all-flagged" ${pendingFlags ? "" : "disabled"}>${icon("check", 14, 1.6)} Yes to all</button>
              <button type="button" class="btn btn-sm" data-action="reject-all-flagged" ${pendingFlags ? "" : "disabled"}>${icon("x", 14, 1.6)} No to all</button>
            </div>
          </div>` : ""}
        <div class="verify-list" role="region" aria-label="Low-confidence detections to verify" tabindex="0">
          ${flaggedItems.length
            ? flaggedItems.map(renderVerifyCard).join("")
            : `<p class="subtitle">No low-confidence detections in this photo</p>`}
        </div>
        ${gateDiagramHtml}
      </div>

      <div>
        <h3 class="summary-heading">Verified room summary</h3>
        ${cpuHintHtml}
        <table class="checklist-table">
          <thead>
            <tr>
              <th scope="col" class="col-item">Item</th>
              <th scope="col" class="col-stepper">Count</th>
              <th scope="col" class="col-power">Power</th>
              <th scope="col" class="col-stepper">Hours / day</th>
            </tr>
          </thead>
          <tbody>
            ${tableItems.map(it => `
              <tr>
                <td class="col-item">
                  <div class="item-name-cell">${escapeHtml(it.name)}</div>
                </td>
                <td class="col-stepper" data-label="Count">
                  <div class="stepper-inline">
                    <button type="button" class="btn btn-sm" aria-label="Decrease ${escapeHtml(it.name)} count" data-action="adjust-item" data-id="${it.id}" data-field="qty" data-delta="-1">−</button>
                    <span class="stepper-val mono">${it.qty}</span>
                    <button type="button" class="btn btn-sm" aria-label="Increase ${escapeHtml(it.name)} count" data-action="adjust-item" data-id="${it.id}" data-field="qty" data-delta="1">+</button>
                  </div>
                </td>
                <td class="col-power mono">${it.watts} W</td>
                <td class="col-stepper" data-label="Hours / day">
                  ${it.watts > 0 ? `
                    <div class="stepper-inline">
                      <button type="button" class="btn btn-sm" aria-label="Decrease ${escapeHtml(it.name)} hours per day" data-action="adjust-item" data-id="${it.id}" data-field="hours" data-delta="-1">−</button>
                      <span class="stepper-val mono">${it.hoursPerDay} h</span>
                      <button type="button" class="btn btn-sm" aria-label="Increase ${escapeHtml(it.name)} hours per day" data-action="adjust-item" data-id="${it.id}" data-field="hours" data-delta="1">+</button>
                    </div>
                  ` : '<div class="stepper-inline is-empty"><span class="mute-dash mono" aria-label="0 hours per day">—</span></div>'}
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="stage-footer">
      <button type="button" class="btn" data-action="go-stage" data-stage="1">${icon("back", 16, 1.5)} Back to Spot &amp; count</button>
      <button type="button" class="btn btn-primary" data-action="go-stage" data-stage="3">Next: Calculate ${icon("arrow", 16, 1.5)}</button>
    </div>
  `;
}
