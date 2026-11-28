import { GRID_FACTOR, WORKDAYS_PER_YEAR } from "../config.js";
import { countPendingFlags, countSpan, escapeHtml, fmt, getMetrics, state } from "../state.js";
import { buildCompareBars, buildFootprint, buildFootprintLegend, fpTitleText } from "./footprintSvg.js";
import { icon } from "./icons.js";
import { renderApiAlert } from "./stageDetect.js";

export function renderStageCalculate() {
  const m = getMetrics();
  const pendingCount = countPendingFlags();

  // Full formula across all powered items (uses server formula if present, otherwise identical local formula)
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

  return `
    ${renderApiAlert()}
    <div class="stage-head">
      <h2>Calculate</h2>
    </div>

    ${pendingCount > 0 ? `
      <div class="pending-notice">
        <span>${pendingCount} low-confidence ${pendingCount === 1 ? "item is" : "items are"} still pending and excluded from these figures.</span>
        <button type="button" class="btn btn-sm" data-action="go-stage" data-stage="1">Review in Step 2</button>
      </div>
    ` : ""}

    <div class="grid-12">
      <article class="metric col-6" aria-label="Electricity per year">
        <header class="metric-head">
          <span class="metric-label">Electricity / year (operational)</span>
          <span class="badge badge-use mono">${GRID_FACTOR} kgCO₂e/kWh</span>
        </header>
        <p class="metric-value"><span class="metric-num">${countSpan("use-kg", m.yearlyUseKg)}</span><span class="metric-unit">kgCO₂e / yr</span></p>
        <p class="metric-formula mono">${escapeHtml(useFormula)}</p>
        <p class="metric-sub mono">${fmt(Math.round(m.yearlyKwh))} kWh/yr · ${m.dailyUseKg.toFixed(1)} kgCO₂e/day</p>
      </article>

      <article class="metric build col-6" aria-label="Manufacturing, once">
        <header class="metric-head">
          <span class="metric-label">Manufacturing · once (embodied)</span>
          <span class="badge badge-build mono">One-time build</span>
        </header>
        <p class="metric-value"><span class="metric-num">${countSpan("build-kg", m.manufacturingKg)}</span><span class="metric-unit">kgCO₂e</span></p>
        <p class="metric-formula mono">${escapeHtml(buildFormula)}</p>
      </article>
    </div>

    <div class="grid-12 fp-card">
      <div class="col-7">
        <div class="fp-head">
          <p class="section-kicker">Footprint breakdown</p>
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
              <span class="mono bar-use-text" id="forecastValue">${state.forecastYears} ${state.forecastYears === 1 ? "year" : "years"}</span>
            </div>
            <input id="forecastSlider" name="forecastYears" class="horizon-slider" type="range" min="1" max="10" step="1" value="${state.forecastYears}"
                   aria-label="Forecast horizon in years (1 to 10)" />
          </div>
        </div>
      </div>
    </div>

    <div class="stage-footer">
      <button type="button" class="btn" data-action="go-stage" data-stage="1">${icon("back", 18)} Back to Human Check</button>
      <button type="button" class="btn btn-primary" data-action="go-stage" data-stage="3">Next: Take Action ${icon("arrow", 18)}</button>
    </div>
  `;
}
