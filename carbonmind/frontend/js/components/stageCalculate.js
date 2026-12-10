import { GRID_FACTOR, WORKDAYS_PER_YEAR } from "../config.js";
import { countPendingFlags, countSpan, escapeHtml, fmt, getMetrics, photoUrl, state } from "../state.js";
import { buildCompareBars, buildFootprint, buildFootprintLegend, fpTitleText } from "./footprintSvg.js";
import { icon } from "./icons.js";
import { renderApiAlert } from "./stageDetect.js";

export function renderStageCalculate() {
  if (!state.roomLoaded) {
    return `
      ${renderApiAlert()}
      <div class="stage-head">
        <div>
          <p class="panel-eyebrow"><span class="panel-idx mono">04</span><span>Calculate</span></p>
          <h2>Calculate</h2>
        </div>
      </div>
      <div class="empty-stage-card" data-drop-zone>
        <div class="empty-stage-icon" aria-hidden="true">${icon("bolt", 22, 1.5)}</div>
        <h3>No footprint calculated yet</h3>
        <p class="empty-stage-copy">Upload a room photo to compute annual electricity emissions, embodied manufacturing carbon, and the breakdown chart.</p>
        <div class="empty-stage-actions">
          <button type="button" class="btn btn-primary" data-action="trigger-upload">${icon("upload", 16, 1.5)} Upload room photo</button>
          <button type="button" class="btn" data-action="open-camera">${icon("camera", 16, 1.5)} Capture photo</button>
        </div>
        <div class="drop-banner" aria-hidden="true">Drop any room photo to scan</div>
      </div>
    `;
  }

  const m = getMetrics();
  const pendingCount = countPendingFlags();
  const countedUnits = m.included.reduce((s, it) => s + (it.qty || 0), 0);

  const poweredParts = m.included
    .filter(it => it.watts > 0 && it.hoursPerDay > 0)
    .map(it => `${(it.watts / 1000).toFixed(3)} kW × ${fmt(Math.round(it.hoursPerDay * WORKDAYS_PER_YEAR))} h × ${it.qty}`);
  const localUseFormula = poweredParts.length === 0
    ? `0 kWh × ${GRID_FACTOR} = 0 kgCO₂e`
    : poweredParts.length === 1
      ? `${poweredParts[0]} × ${GRID_FACTOR} = ${fmt(m.yearlyUseKg)} kgCO₂e`
      : `(${poweredParts.join(" + ")}) × ${GRID_FACTOR} = ${fmt(m.yearlyUseKg)} kgCO₂e`;
  const useFormula = state.calculation?.operational?.formula || localUseFormula;

  const buildParts = m.included.map(it => `(${it.qty} × ${fmt(it.embodiedPerUnit)})`);
  const localBuildFormula = buildParts.length
    ? `${buildParts.join(" + ")} = ${fmt(m.manufacturingKg)} kgCO₂e`
    : "0 kgCO₂e";
  const buildFormula = state.calculation?.embodied?.formula || localBuildFormula;

  const buildSubline = m.yearlyUseKg > 0
    ? `${fmt(countedUnits)} ${countedUnits === 1 ? "unit" : "units"} · equals ${m.yearsEquivalent.toFixed(1)} yrs of electricity`
    : `${fmt(countedUnits)} ${countedUnits === 1 ? "unit" : "units"} · one-time upfront carbon`;

  return `
    ${renderApiAlert()}
    <div class="stage-head">
      <div>
        <p class="panel-eyebrow"><span class="panel-idx mono">04</span><span>Calculate</span></p>
        <h2>Calculate</h2>
      </div>
      <div class="stage-context-pill">
        <img class="stage-context-thumb" src="${photoUrl()}" width="36" height="24" data-fallback="${state.fallbackKind || "lab"}" alt="" />
        <span class="meta-count mono">${escapeHtml(state.filename)} · ${fmt(countedUnits)} units</span>
      </div>
    </div>

    ${pendingCount > 0 ? `
      <div class="pending-notice">
        <span>${pendingCount} low-confidence ${pendingCount === 1 ? "item" : "items"} pending review and excluded from totals</span>
        <button type="button" class="btn btn-sm" data-action="go-stage" data-stage="2">Review in 03 Human check</button>
      </div>
    ` : ""}

    <div class="grid-12">
      <article class="metric calc-card col-6" aria-label="Annual electricity">
        <header class="metric-head">
          <span class="metric-label"><span class="series-dot is-use" aria-hidden="true"></span>Annual electricity (operational)</span>
          <span class="meta-count mono">${GRID_FACTOR} kgCO₂e/kWh</span>
        </header>
        <p class="metric-value"><span class="metric-num">${countSpan("use-kg", m.yearlyUseKg)}</span><span class="metric-unit">kgCO₂e/yr</span></p>
        <p class="metric-formula mono">${escapeHtml(useFormula)}</p>
        <p class="metric-sub mono">${fmt(Math.round(m.yearlyKwh))} kWh/yr · ${m.dailyUseKg.toFixed(1)} kgCO₂e/day</p>
      </article>

      <article class="metric calc-card build col-6" aria-label="Equipment manufacturing">
        <header class="metric-head">
          <span class="metric-label"><span class="series-dot is-build" aria-hidden="true"></span>Equipment manufacturing (embodied)</span>
          <span class="meta-count mono">One-time build</span>
        </header>
        <p class="metric-value"><span class="metric-num">${countSpan("build-kg", m.manufacturingKg)}</span><span class="metric-unit">kgCO₂e</span></p>
        <p class="metric-formula mono">${escapeHtml(buildFormula)}</p>
        <p class="metric-sub mono">${buildSubline}</p>
      </article>
    </div>

    <div class="grid-12 fp-card">
      <div class="col-7">
        <div class="fp-head">
          <p class="section-kicker no-rule">Footprint breakdown</p>
          <h3 id="fpTitle">${fpTitleText()}</h3>
        </div>
        <div id="footprintSvgWrap">${buildFootprint(m, true)}</div>
      </div>
      <div class="col-5">
        <div id="footprintLegend">${buildFootprintLegend(m)}</div>
        <div class="compare">
          <h3>Use vs. build</h3>
          <div class="compare-bars" id="compareBars" aria-label="Operational electricity versus manufacturing carbon comparison">${buildCompareBars(m)}</div>
          <div class="horizon-box">
            <div class="horizon-row">
              <label for="forecastSlider">Forecast horizon</label>
              <span class="mono horizon-val" id="forecastValue">${state.forecastYears} ${state.forecastYears === 1 ? "year" : "years"}</span>
            </div>
            <input id="forecastSlider" name="forecastYears" class="horizon-slider" type="range" min="1" max="10" step="1" value="${state.forecastYears}"
                   aria-label="Forecast horizon in years (1 to 10)" />
          </div>
        </div>
      </div>
    </div>

    <div class="stage-footer">
      <button type="button" class="btn" data-action="go-stage" data-stage="2">${icon("back", 16, 1.5)} Back to Human check</button>
      <button type="button" class="btn btn-primary" data-action="go-stage" data-stage="4">Next: Take action ${icon("arrow", 16, 1.5)}</button>
    </div>
  `;
}
