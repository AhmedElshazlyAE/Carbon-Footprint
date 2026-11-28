import { AI_PREMADE_QUESTIONS } from "../config.js";
import { countSpan, escapeHtml, fmt, getMetrics, state } from "../state.js";
import { icon } from "./icons.js";
import { renderApiAlert } from "./stageDetect.js";

export function scrollAiMessages() {
  const box = document.getElementById("aiMessages");
  if (box) box.scrollTop = box.scrollHeight;
}

export function renderStageAction() {
  const m = getMetrics();
  const hasApplied = m.appliedRecs.length > 0;
  const lifeExtended = m.appliedRecs.some(r => r.kind === "life");
  const hasData = m.yearlyUseKg > 0 || m.manufacturingKg > 0;
  const yrsEq = m.yearsEquivalent.toFixed(1);
  const light = state.lighting;
  const lightRec = m.resolvedRecs.find(r => r.id === "daylight-lights") || null;

  const visionHtml = light ? `
    <div class="ai-vision-card ${lightRec && lightRec.applied ? "is-applied" : ""}">
      <div class="ai-vision-head">
        <span class="ai-vision-title">${icon("sun", 17, 2.1)} Photo lighting &amp; window check</span>
        <div class="ai-vision-pills">
          <span class="badge ${light.lightsOn ? "badge-warn" : "badge-ok"}">Ceiling lights: ${light.lightsOn ? "ON" : "OFF"}</span>
          <span class="badge badge-ok">Window light: ${light.windowDaylight === "bright" ? "Bright daylight" : "Usable daylight"}</span>
        </div>
      </div>
      <p class="ai-vision-text">${escapeHtml(light.finding)}${light.lightsOn && light.annualKgSaved > 0 ? ` Turning them off during daytime saves <strong>−${fmt(light.annualKgSaved)}&nbsp;kgCO₂e/yr</strong>.` : ""}</p>
      ${lightRec ? `
        <div class="ai-vision-foot">
          <span class="mono ai-vision-spec">${escapeHtml(light.fixtures)} · ${light.watts} W</span>
          <button type="button" class="btn btn-sm ${lightRec.applied ? "btn-primary" : ""}" data-action="toggle-rec" data-id="daylight-lights" data-mode="apply">
            ${lightRec.applied ? `${icon("check", 16, 2)} Light action applied` : "Apply: Turn off lights"}
          </button>
        </div>
      ` : ""}
    </div>` : "";

  const introHtml = hasData
    ? `Manufacturing this room’s equipment equals <strong>${yrsEq} years</strong> of electricity — ${m.savedYearlyKg > 0
      ? `your active plan already cuts <strong>${fmt(m.savedYearlyKg)}&nbsp;kgCO₂e/yr (−${m.savedPct}%)</strong>.`
      : `apply actions below to lower the ${fmt(m.yearlyUseKg)}&nbsp;kgCO₂e/yr baseline.`} Pick a question or ask anything about this room.`
    : "Confirm at least one equipment group in Step 2 so I can analyze your room’s numbers.";

  const msgsHtml = [
    `<div class="ai-msg is-bot">${introHtml}</div>`,
    ...state.chatMessages.map(msg =>
      `<div class="ai-msg ${msg.role === "user" ? "is-user" : "is-bot"}">${msg.html}</div>`
    ),
    state.aiTyping ? `<div class="ai-msg is-bot is-typing" role="status">Gemma is analyzing room figures…</div>` : ""
  ].join("");

  return `
    ${renderApiAlert()}
    <div class="grid-12">
      <div class="col-7">
        <div class="stage-head stage-head-tight">
          <h2>Take action</h2>
        </div>

        <section class="ai-chat" aria-label="AI Assistant conversation">
          <div class="ai-chat-head">
            <div class="note-head">
              <span class="gemma-tag">Gemma</span>
              <span class="note-kicker">AI Assistant</span>
            </div>
            ${state.chatMessages.length ? `<button type="button" class="ai-reset-btn" data-action="reset-chat">Reset chat</button>` : ""}
          </div>

          ${visionHtml}

          <div class="ai-messages" id="aiMessages" aria-live="polite">${msgsHtml}</div>

          <div class="ai-chips" role="group" aria-label="Premade questions">
            ${AI_PREMADE_QUESTIONS.map(q =>
              `<button type="button" class="ai-chip" data-action="ask-ai" data-question="${escapeHtml(q)}">${escapeHtml(q)}</button>`
            ).join("")}
          </div>

          <form class="ai-form">
            <label class="sr-only" for="aiChatInput">Ask AI Assistant</label>
            <input id="aiChatInput" name="question" class="ai-input" type="text" autocomplete="off" placeholder="Ask Gemma about this room’s carbon plan…" />
            <button type="submit" class="btn btn-primary btn-sm">Send</button>
          </form>
        </section>

        <ol class="rec-list">
          ${m.resolvedRecs.map(rec => `
            <li class="rec-card ${rec.applied ? "applied" : rec.dismissed ? "dismissed" : ""}">
              <span class="rec-rank ${rec.kind === "life" ? "life" : rec.kind === "strip" ? "strip" : rec.kind === "light" ? "light" : ""}" aria-hidden="true">${rec.rank}</span>
              <div>
                <h3 class="rec-title">${escapeHtml(rec.title)}</h3>
                <p class="rec-desc">${escapeHtml(rec.desc)}</p>
              </div>
              <div class="rec-side">
                ${rec.annualKgSaved > 0
                  ? `<p><span class="rec-save-num">−${fmt(rec.annualKgSaved)}</span><span class="rec-save-unit">kgCO₂e / yr</span></p>`
                  : `<p class="rec-save-alt">${escapeHtml(rec.avoidsBuildLabel || "—")}</p>`}
                <div class="rec-actions">
                  <button type="button" class="btn btn-sm ${rec.applied ? "btn-primary" : ""}" aria-pressed="${rec.applied}" data-action="toggle-rec" data-id="${rec.id}" data-mode="apply">
                    ${rec.applied ? `${icon("check", 16, 2)} Applied` : "Apply"}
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

      <aside class="plan plan-card col-5 ${hasApplied ? "" : "empty"}" aria-live="polite" aria-label="Final action plan">
        <p class="plan-eyebrow"><span>Final Action Plan</span><span class="mono">${escapeHtml(state.filename)}</span></p>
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
                  <span class="v">${r.annualKgSaved > 0 ? `−${fmt(r.annualKgSaved)} kg/yr` : "Avoids new build"}</span>
                </li>`).join("")
            : `<li class="plan-line"><span class="plan-note">Select one or more recommendations to build your annual action plan.</span></li>`}
        </ul>

        ${lifeExtended
          ? `<p class="plan-note is-life">Hardware life extension applied — defers ${fmt(m.manufacturingKg)}&nbsp;kgCO₂e of replacement manufacturing.</p>`
          : ""}

        <p class="plan-baseline">Baseline electricity: <b>${fmt(m.yearlyUseKg)}</b> kgCO₂e/yr → New target: <b>${fmt(Math.max(0, m.yearlyUseKg - m.savedYearlyKg))}</b> kgCO₂e/yr</p>

        <div class="save-row" role="status">
          <span class="ok-ic" aria-hidden="true">${icon("check", 14, 2.5)}</span>
          <b>${state.isSavingPlan ? "Saving plan…" : "Plan summary ready"}</b>
        </div>
      </aside>
    </div>

    <div class="stage-footer">
      <button type="button" class="btn" data-action="go-stage" data-stage="2">${icon("back", 18)} Back to Calculate</button>
      <button type="button" class="btn btn-primary" data-action="go-stage" data-stage="0">Scan another room photo ${icon("arrow", 18)}</button>
    </div>
  `;
}
