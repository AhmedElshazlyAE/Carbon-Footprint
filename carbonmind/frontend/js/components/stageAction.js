import { AI_PREMADE_QUESTIONS } from "../config.js";
import { countSpan, escapeHtml, fmt, getMetrics, photoUrl, state } from "../state.js";
import { icon } from "./icons.js";
import { renderApiAlert } from "./stageDetect.js";

export function scrollAiMessages() {
  const box = document.getElementById("aiMessages");
  if (box) box.scrollTop = box.scrollHeight;
}

export function renderStageAction() {
  if (!state.roomLoaded) {
    return `
      ${renderApiAlert()}
      <div class="stage-head">
        <div>
          <p class="panel-eyebrow"><span class="panel-idx mono">05</span><span>Take action</span></p>
          <h2>Take action</h2>
        </div>
      </div>
      <div class="empty-stage-card" data-drop-zone>
        <div class="empty-stage-icon" aria-hidden="true">${icon("sun", 22, 1.5)}</div>
        <h3>No reduction plan yet</h3>
        <p class="empty-stage-copy">Scan a room photo to inspect daylight savings, ask Gemma about your room, and build an annual carbon reduction plan.</p>
        <div class="empty-stage-actions">
          <button type="button" class="btn btn-primary" data-action="trigger-upload">${icon("upload", 16, 1.5)} Upload room photo</button>
          <button type="button" class="btn" data-action="open-camera">${icon("camera", 16, 1.5)} Capture photo</button>
        </div>
        <div class="drop-banner" aria-hidden="true">Drop any room photo to scan</div>
      </div>
    `;
  }

  const m = getMetrics();
  const hasApplied = m.appliedRecs.length > 0;
  const lifeExtended = m.appliedRecs.some(r => r.kind === "life");
  const hasData = m.yearlyUseKg > 0 || m.manufacturingKg > 0;
  const yrsEq = m.yearsEquivalent.toFixed(1);
  const light = state.lighting;
  const lightRec = m.resolvedRecs.find(r => r.id === "daylight-lights") || null;
  const targetKg = Math.max(0, m.yearlyUseKg - m.savedYearlyKg);
  const cutScale = (Math.min(100, Math.max(0, m.savedPct)) / 100).toFixed(3);

  const visionHtml = light ? `
    <div class="ai-vision-card ${lightRec && lightRec.applied ? "is-applied" : ""}">
      <div class="ai-vision-split">
        <div class="ai-vision-copy">
          <div class="ai-vision-head">
            <span class="ai-vision-title">${icon("sun", 16, 1.5)} Photo lighting &amp; window check</span>
            <div class="ai-vision-pills">
              <span class="meta-tag ${light.lightsOn ? "is-warn" : "is-ok"} mono">Ceiling lights ${light.lightsOn ? "on" : "off"}</span>
              <span class="meta-tag is-ok mono">${light.windowDaylight === "bright" ? "Bright window daylight" : "Usable window daylight"}</span>
            </div>
          </div>
          <p class="ai-vision-text">${escapeHtml(light.finding)}${light.lightsOn && light.annualKgSaved > 0 ? ` Turning them off during daytime saves <strong>−${fmt(light.annualKgSaved)}&nbsp;kgCO₂e/yr</strong>.` : ""}</p>
          ${lightRec ? `
            <div class="ai-vision-foot">
              <span class="mono ai-vision-spec">${escapeHtml(light.fixtures)} · ${light.watts} W</span>
              <button type="button" class="btn btn-sm ${lightRec.applied ? "btn-primary" : ""}" data-action="toggle-rec" data-id="daylight-lights" data-mode="apply">
                ${lightRec.applied ? `${icon("check", 16, 1.5)} Applied in plan` : "Apply: Turn off lights"}
              </button>
            </div>
          ` : ""}
        </div>
        <div class="ai-vision-figure">
          <div id="hlDaylightSlot" class="hl-slot"></div>
        </div>
      </div>
    </div>` : "";

  const introHtml = hasData
    ? `Manufacturing this room’s equipment equals <strong>${yrsEq} years</strong> of electricity — ${m.savedYearlyKg > 0
      ? `your active plan already cuts <strong>${fmt(m.savedYearlyKg)}&nbsp;kgCO₂e/yr (−${m.savedPct}%)</strong>.`
      : `apply actions below to lower the ${fmt(m.yearlyUseKg)}&nbsp;kgCO₂e/yr baseline.`} Pick a question or ask about this room.`
    : "Confirm at least one equipment group in 03 Human check so I can analyze your room’s numbers.";

  const msgsHtml = [
    `<div class="ai-msg is-bot">${introHtml}</div>`,
    ...state.chatMessages.map(msg =>
      `<div class="ai-msg ${msg.role === "user" ? "is-user" : "is-bot"}">${msg.html}</div>`
    ),
    state.aiTyping ? `<div class="ai-msg is-bot is-typing" role="status">Analyzing room figures…</div>` : ""
  ].join("");

  return `
    ${renderApiAlert()}
    <div class="grid-12 action-grid">
      <div class="col-7">
        <div class="stage-head stage-head-tight">
          <div>
            <p class="panel-eyebrow"><span class="panel-idx mono">05</span><span>Take action</span></p>
            <h2>Take action</h2>
          </div>
          ${light ? `
            <div class="stage-context-pill">
              <img class="stage-context-thumb" src="${photoUrl()}" width="36" height="24" data-fallback="${state.fallbackKind || "lab"}" alt="" />
              <span class="meta-count mono">${light.lightsOn ? "Daylight opportunity" : "Daylight active"}</span>
            </div>` : ""}
        </div>

        <section class="ai-chat" aria-label="Room advisor conversation">
          <div class="ai-chat-head">
            <div class="note-head">
              <span class="note-kicker">Room advisor</span>
              <span class="meta-count mono">Gemma</span>
            </div>
            ${state.chatMessages.length ? `<button type="button" class="ai-reset-btn" data-action="reset-chat">Reset chat</button>` : ""}
          </div>

          ${visionHtml}

          <div class="ai-messages" id="aiMessages" aria-live="polite">${msgsHtml}</div>

          <div class="ai-chips" role="group" aria-label="Suggested questions">
            ${AI_PREMADE_QUESTIONS.map(q =>
              `<button type="button" class="ai-chip" data-action="ask-ai" data-question="${escapeHtml(q)}">${escapeHtml(q)}</button>`
            ).join("")}
          </div>

          <form class="ai-form">
            <label class="sr-only" for="aiChatInput">Ask Room advisor</label>
            <input id="aiChatInput" name="question" class="ai-input" type="text" autocomplete="off" placeholder="Ask about this room" />
            <button type="submit" class="btn btn-primary btn-sm">Send</button>
          </form>
        </section>

        <ol class="rec-list">
          ${m.resolvedRecs.map(rec => `
            <li class="rec-card ${rec.applied ? "applied" : rec.dismissed ? "dismissed" : ""}">
              <span class="rec-rank mono" aria-hidden="true">${rec.rank}</span>
              <div>
                <h3 class="rec-title">${escapeHtml(rec.title)}</h3>
                <p class="rec-desc">${escapeHtml(rec.desc)}</p>
              </div>
              <div class="rec-side">
                ${rec.annualKgSaved > 0
                  ? `<p><span class="rec-save-num">−${fmt(rec.annualKgSaved)}</span><span class="rec-save-unit">kgCO₂e/yr</span></p>`
                  : `<p class="rec-save-alt">${escapeHtml(rec.avoidsBuildLabel || "—")}</p>`}
                <div class="rec-actions">
                  <button type="button" class="btn btn-sm ${rec.applied ? "btn-primary" : ""}" aria-pressed="${rec.applied}" data-action="toggle-rec" data-id="${rec.id}" data-mode="apply">
                    ${rec.applied ? `${icon("check", 16, 1.5)} ${rec.id === "daylight-lights" ? "Applied in plan" : "Applied"}` : "Apply"}
                  </button>
                  <button type="button" class="btn btn-sm" aria-pressed="${rec.dismissed}" data-action="toggle-rec" data-id="${rec.id}" data-mode="dismiss">
                    ${rec.dismissed ? "Undo" : "Dismiss"}
                  </button>
                </div>
              </div>
            </li>
          `).join("")}
        </ol>
      </div>

      <aside class="plan plan-card col-5 ${hasApplied ? "" : "empty"}" aria-live="polite" aria-label="Action plan">
        <p class="plan-eyebrow"><span>Action plan</span><span class="mono">${escapeHtml(state.filename)}</span></p>
        <p class="plan-num">${m.savedYearlyKg > 0 ? countSpan("plan-saved", m.savedYearlyKg, { prefix: "−" }) : "0"}</p>
        <p class="plan-unit">kgCO₂e saved per year</p>
        ${m.savedPct > 0
          ? `<span class="plan-pill">−${m.savedPct}% electricity</span>`
          : `<span class="plan-pill is-empty">No electricity actions applied yet</span>`}

        <ul class="plan-lines">
          ${hasApplied
            ? m.appliedRecs.map(r => `
                <li class="plan-line">
                  <span>${escapeHtml(r.title)}</span>
                  <span class="v">${r.annualKgSaved > 0 ? `−${fmt(r.annualKgSaved)} kgCO₂e/yr` : "Avoids new build"}</span>
                </li>`).join("")
            : `<li class="plan-line"><span class="plan-note">Select one or more recommendations to build your annual plan</span></li>`}
        </ul>

        ${lifeExtended
          ? `<p class="plan-note is-life">Hardware life extension applied — defers ${fmt(m.manufacturingKg)}&nbsp;kgCO₂e of replacement manufacturing</p>`
          : ""}

        <p class="plan-baseline">Baseline: <b>${fmt(m.yearlyUseKg)}</b> kgCO₂e/yr → Target: <b>${fmt(targetKg)}</b> kgCO₂e/yr</p>

        <div class="plan-meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${m.savedPct}" aria-label="Electricity reduction progress (${m.savedPct}% saved)">
          <div class="plan-meter-fill" data-bar="plan-cut" data-scale="${cutScale}" style="transform:scaleX(${cutScale})"></div>
        </div>

        <div class="plan-actions-foot">
          <button type="button" class="btn plan-copy-btn" id="copyPlanBtn" data-action="copy-plan">
            ${icon(state.planCopied ? "check" : "copy", 16, 1.5)}
            <span>${state.planCopied ? "Copied summary" : "Copy summary"}</span>
          </button>
          ${state.isSavingPlan ? `<span class="plan-sync-note mono" role="status">Syncing…</span>` : ""}
        </div>
      </aside>
    </div>

    <div class="stage-footer">
      <button type="button" class="btn" data-action="go-stage" data-stage="3">${icon("back", 16, 1.5)} Back to Calculate</button>
      <button type="button" class="btn btn-primary" data-action="go-stage" data-stage="0">New room audit ${icon("arrow", 16, 1.5)}</button>
    </div>
  `;
}
