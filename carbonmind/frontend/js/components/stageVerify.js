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
  let cardHeading = "Low-confidence item needs a quick check";
  let badgeHtml = `<span class="badge badge-warn mono">${flaggedItem.confidence.toFixed(2)} · Human gate</span>`;
  let subCopy = `Detected at ${Math.round(flaggedItem.confidence * 100)}% confidence (${flaggedItem.watts} W, ${flaggedItem.hoursPerDay} h/day). Excluded from totals until you confirm.`;
  let actionsHtml = "";

  if (status === "pending") {
    actionsHtml = `
      <button type="button" class="btn btn-primary btn-sm" data-action="confirm-flag" data-id="${flaggedItem.id}">${icon("check", 18, 2)} Yes, confirm item</button>
      <button type="button" class="btn btn-sm" data-action="reject-flag" data-id="${flaggedItem.id}">${icon("x", 18, 2)} Remove (×0)</button>
    `;
  } else if (status === "confirmed") {
    cardClass = "verified";
    cardHeading = "Detection verified";
    badgeHtml = `<span class="badge badge-ok mono">0.99 · Confirmed</span>`;
    subCopy = mergedTarget
      ? `Confirmed and merged into ${escapeHtml(mergedTarget.name)} (×${mergedTarget.qty}) in the totals below.`
      : "Confirmed and included in the room totals below.";
    actionsHtml = `
      <span class="badge badge-ok">Included in totals</span>
      <button type="button" class="btn btn-sm" data-action="undo-flag" data-id="${flaggedItem.id}">${icon("undo", 18)} Undo</button>
    `;
  } else if (status === "rejected") {
    cardClass = "rejected";
    cardHeading = "Detection removed";
    badgeHtml = `<span class="badge badge-neutral">Excluded from totals</span>`;
    subCopy = "Set to ×0 and excluded from electricity and manufacturing calculations.";
    actionsHtml = `<button type="button" class="btn btn-sm" data-action="undo-flag" data-id="${flaggedItem.id}">${icon("undo", 18)} Undo</button>`;
  }

  return `
    <div class="verify-card ${cardClass}">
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
  const flaggedItems = getFlaggedItems();
  const pendingFlags = flaggedItems.filter(it => it.flagStatus === "pending").length;
  const tableItems = state.items.filter(
    it => it.flagStatus !== "pending" && it.flagStatus !== "rejected" && !it.mergedIntoId
  );

  return `
    ${renderApiAlert()}
    <div class="stage-head">
      <h2>Human check</h2>
      ${flaggedItems.length
        ? `<span class="badge ${pendingFlags ? "badge-warn" : "badge-ok"} mono">${pendingFlags} pending · ${flaggedItems.length} flagged</span>`
        : ""}
    </div>
    <div class="stage-grid">
      <div class="verify-col">
        ${flaggedItems.length ? `
          <div class="verify-scroll-head">
            <h3 class="summary-heading">Low-confidence detections</h3>
            <span class="verify-scroll-hint">Scroll to review all ${flaggedItems.length}</span>
          </div>` : ""}
        <div class="verify-list" role="region" aria-label="Low-confidence detections to verify" tabindex="0">
          ${flaggedItems.length
            ? flaggedItems.map(renderVerifyCard).join("")
            : `<p class="subtitle">No low-confidence detections in this photo.</p>`}
        </div>
      </div>

      <div>
        <h3 class="summary-heading">Verified room summary</h3>
        <table class="checklist-table">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Count</th>
              <th scope="col">Power</th>
              <th scope="col">Hours / day</th>
            </tr>
          </thead>
          <tbody>
            ${tableItems.map(it => `
              <tr>
                <td>
                  <div class="item-name-cell">${escapeHtml(it.name)}</div>
                </td>
                <td data-label="Count">
                  <div class="stepper-inline">
                    <button type="button" class="btn btn-sm" aria-label="Decrease ${escapeHtml(it.name)} count" data-action="adjust-item" data-id="${it.id}" data-field="qty" data-delta="-1">−</button>
                    <span class="stepper-val mono">${it.qty}</span>
                    <button type="button" class="btn btn-sm" aria-label="Increase ${escapeHtml(it.name)} count" data-action="adjust-item" data-id="${it.id}" data-field="qty" data-delta="1">+</button>
                  </div>
                </td>
                <td class="mono">${it.watts} W</td>
                <td data-label="Hours / day">
                  ${it.watts > 0 ? `
                    <div class="stepper-inline">
                      <button type="button" class="btn btn-sm" aria-label="Decrease ${escapeHtml(it.name)} hours per day" data-action="adjust-item" data-id="${it.id}" data-field="hours" data-delta="-1">−</button>
                      <span class="stepper-val mono">${it.hoursPerDay} h</span>
                      <button type="button" class="btn btn-sm" aria-label="Increase ${escapeHtml(it.name)} hours per day" data-action="adjust-item" data-id="${it.id}" data-field="hours" data-delta="1">+</button>
                    </div>
                  ` : '<span class="mute-dash">—</span>'}
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="stage-footer">
      <button type="button" class="btn" data-action="go-stage" data-stage="0">${icon("back", 18)} Back to Spot &amp; Count</button>
      <button type="button" class="btn btn-primary" data-action="go-stage" data-stage="2">Next: Calculate ${icon("arrow", 18)}</button>
    </div>
  `;
}
