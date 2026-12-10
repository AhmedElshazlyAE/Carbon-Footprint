import { EQUIPMENT_SPECS, GRID_FACTOR, WORKDAYS_PER_YEAR } from "../config.js";
import { animateNumbers, countSpan, escapeHtml, fmt, getMetrics, state } from "../state.js";

const FP_DX = 64;
const FP_SOLE = "M196 222 C200 178 250 160 300 166 C350 172 372 205 368 250 C364 300 336 330 330 372 C324 410 350 440 348 490 C346 545 300 575 262 572 C222 569 196 540 198 495 C200 450 176 400 172 350 C168 300 188 260 196 222 Z";

// 9 physical footprint shapes (4 sole regions + 5 toes) mapped 1:1 to up to 9 segments
const FP_SLOTS = [
  { id: "heel", kind: "region", d: "M120 452 L160 452 C220 430 300 440 380 470 L420 470 L420 600 L120 600 Z", a: [338, 512], ly: 518, side: "right" },
  { id: "ball", kind: "region", d: "M120 130 L420 130 L420 300 L380 300 C300 262 220 262 160 292 L120 292 Z", a: [354, 232], ly: 232, side: "right" },
  { id: "midR", kind: "region", d: "M120 240 L420 240 L420 490 L120 490 Z", a: [326, 376], ly: 376, side: "right" },
  { id: "midL", kind: "region", d: "M120 240 L258 240 L258 270 C244 330 262 390 251 440 L251 490 L120 490 Z", a: [182, 376], ly: 436, side: "left" },
  { id: "t1",   kind: "toe", cx: 330, cy: 118, rx: 36, ry: 43, rot: 8,   a: [362, 108], ly: 108, side: "right" },
  { id: "t2",   kind: "toe", cx: 262, cy: 116, rx: 25, ry: 30, rot: -4,  a: [242, 98],  ly: 96,  side: "left" },
  { id: "t3",   kind: "toe", cx: 213, cy: 144, rx: 20, ry: 24, rot: -8,  a: [194, 144], ly: 176, side: "left" },
  { id: "t4",   kind: "toe", cx: 172, cy: 176, rx: 16, ry: 19, rot: -10, a: [156, 180], ly: 256, side: "left" },
  { id: "t5",   kind: "toe", cx: 146, cy: 214, rx: 12, ry: 15, rot: -12, a: [136, 218], ly: 336, side: "left" }
];

const FP_COLORS = [
  "var(--fp-0)",
  "var(--fp-1)",
  "var(--fp-2)",
  "var(--fp-3)",
  "var(--fp-4)",
  "var(--fp-5)",
  "var(--fp-6)",
  "var(--fp-7)",
  "var(--fp-8)"
];

function pctLabel(p) {
  return p > 0 && p < 0.1 ? "<0.1%" : `${p.toFixed(1)}%`;
}

function kindLabel(kind) {
  return kind === "use" ? "electricity" : "build";
}

function splitSegment(seg) {
  if (!seg || seg.kg < 2 || seg.isSplit) return null;
  const base = seg.baseName;
  let subA = "primary share";
  let subB = "secondary share";
  let ratio = 0.62;

  if (seg.kind === "use") {
    subA = "active runtime";
    subB = "idle draw";
    ratio = 0.68;
  } else if (seg.classKey === "chair" || seg.watts === 0) {
    subA = "frame & base";
    subB = "shell & upholstery";
    ratio = 0.6;
  } else if (seg.classKey === "monitor" || seg.classKey === "laptop" || seg.classKey === "projector") {
    subA = "panels & optics";
    subB = "boards & chassis";
    ratio = 0.62;
  } else {
    subA = "boards & core";
    subB = "enclosure & PSU";
    ratio = 0.62;
  }

  const kgA = Math.max(1, Math.min(seg.kg - 1, Math.round(seg.kg * ratio)));
  const kgB = seg.kg - kgA;
  if (kgB < 1) return null;

  return [
    {
      ...seg,
      key: `${seg.key}-a`,
      baseName: `${base} · ${subA}`,
      kg: kgA,
      isSplit: true
    },
    {
      ...seg,
      key: `${seg.key}-b`,
      baseName: `${base} · ${subB}`,
      kg: kgB,
      isSplit: true
    }
  ];
}

export function getFootprintSegments(m) {
  const yrs = state.forecastYears;
  const rawUseKg = m.yearlyUseKg * yrs;
  const targetUseKg = Math.round(rawUseKg);
  const raw = [];

  if (targetUseKg > 0) {
    const powered = m.included.filter(it => it.watts > 0 && it.hoursPerDay > 0);
    const useItems = [];
    let unroundedSum = 0;

    powered.forEach(it => {
      const spec = EQUIPMENT_SPECS[it.classKey] || { plural: it.name };
      const exactKg = ((it.qty * it.watts * it.hoursPerDay * WORKDAYS_PER_YEAR) / 1000) * GRID_FACTOR * yrs;
      const kg = Math.round(exactKg);
      if (kg > 0) {
        unroundedSum += kg;
        useItems.push({
          key: `use-${it.classKey}-${it.id}`,
          classKey: it.classKey,
          watts: it.watts,
          kind: "use",
          baseName: spec.plural,
          kg
        });
      }
    });

    // Keep exact sum aligned with the operational headline card
    if (useItems.length > 0 && unroundedSum !== targetUseKg) {
      useItems.sort((a, b) => b.kg - a.kg);
      const diff = targetUseKg - unroundedSum;
      useItems[0].kg = Math.max(1, useItems[0].kg + diff);
    }
    raw.push(...useItems);
  }

  m.included.forEach(it => {
    const spec = EQUIPMENT_SPECS[it.classKey] || { plural: it.name };
    const kg = Math.round(it.qty * it.embodiedPerUnit);
    if (kg > 0) {
      raw.push({
        key: `build-${it.classKey}-${it.id}`,
        classKey: it.classKey,
        watts: it.watts,
        kind: "build",
        baseName: spec.plural,
        kg
      });
    }
  });

  let segs = raw.filter(s => s.kg > 0).sort((a, b) => b.kg - a.kg);

  if (segs.length > FP_SLOTS.length) {
    const keep = segs.slice(0, FP_SLOTS.length - 1);
    const rest = segs.slice(FP_SLOTS.length - 1);
    keep.push({
      key: "other",
      classKey: "other",
      watts: 0,
      kind: "build",
      baseName: "Other equipment",
      kg: rest.reduce((s, x) => s + x.kg, 0),
      isSplit: true
    });
    segs = keep;
  } else if (segs.length > 0 && segs.length < FP_SLOTS.length) {
    // Subdivide largest segments cleanly until all 9 physical shapes map 1:1 to 9 rows
    while (segs.length < FP_SLOTS.length) {
      segs.sort((a, b) => b.kg - a.kg);
      const candidateIdx = segs.findIndex(s => !s.isSplit && s.kg >= 2);
      if (candidateIdx === -1) break;
      const parts = splitSegment(segs[candidateIdx]);
      if (!parts) break;
      segs.splice(candidateIdx, 1, parts[0], parts[1]);
    }
  }

  segs.sort((a, b) => b.kg - a.kg);
  const total = segs.reduce((s, x) => s + x.kg, 0);
  segs.forEach((s, i) => {
    s.pct = total > 0 ? (s.kg / total) * 100 : 0;
    s.color = FP_COLORS[i % FP_COLORS.length];
    s.slot = FP_SLOTS[i];
  });
  return { segs, total };
}

export function buildFootprint(m, animate) {
  const { segs } = getFootprintSegments(m);
  const bySlot = {};
  segs.forEach(s => {
    if (s.slot) bySlot[s.slot.id] = s;
  });

  // Strict 1:1 mapping — unmapped slots stay empty neutral (--fp-empty)
  const fillFor = id => bySlot[id]
    ? `fill="${bySlot[id].color}" class="fp-seg" data-fp-slot="${id}"`
    : `class="fp-seg fp-empty"`;

  const region = id => FP_SLOTS.find(s => s.id === id);

  const regionsSvg = ["midR", "midL", "ball", "heel"].map(id => `<path d="${region(id).d}" ${fillFor(id)} />`).join("");
  const dividers = `
    <path class="fp-divider" d="M120 292 L160 292 C220 262 300 262 380 300 L420 300" />
    <path class="fp-divider" d="M120 452 L160 452 C220 430 300 440 380 470 L420 470" />
    <path class="fp-divider" d="M258 270 C244 330 262 390 251 440" />`;
  const toes = FP_SLOTS.filter(s => s.kind === "toe").map(s => `
    <ellipse cx="${s.cx}" cy="${s.cy}" rx="${s.rx}" ry="${s.ry}" transform="rotate(${s.rot} ${s.cx} ${s.cy})" ${fillFor(s.id)} />`).join("");

  const labels = segs.map((s, idx) => {
    const slot = s.slot;
    const ax = slot.a[0] + FP_DX;
    const ay = slot.a[1];
    const ly = slot.ly;
    const labelText = `${s.baseName} · ${kindLabel(s.kind)}`;
    const isLead = idx === 0;
    if (slot.side === "left") {
      const ex = Math.min(ax - 12, 198);
      return `<g class="fp-label" data-fp-slot="${slot.id}">
        <polyline class="fp-leader" points="${ax},${ay} ${ex},${ly} 10,${ly}" />
        <circle class="fp-dot" cx="${ax}" cy="${ay}" r="3.5" />
        <text class="fp-pct ${isLead ? "is-lead" : ""}" x="10" y="${ly - 20}">${pctLabel(s.pct)}</text>
        <text class="fp-name" x="10" y="${ly - 5}">${escapeHtml(labelText)}</text>
      </g>`;
    }
    const ex = Math.max(ax + 12, 444);
    return `<g class="fp-label" data-fp-slot="${slot.id}">
      <polyline class="fp-leader" points="${ax},${ay} ${ex},${ly} 650,${ly}" />
      <circle class="fp-dot" cx="${ax}" cy="${ay}" r="3.5" />
      <text class="fp-pct ${isLead ? "is-lead" : ""}" x="650" y="${ly - 20}" text-anchor="end">${pctLabel(s.pct)}</text>
      <text class="fp-name" x="650" y="${ly - 5}" text-anchor="end">${escapeHtml(labelText)}</text>
    </g>`;
  }).join("");

  const aria = segs.length
    ? "Room carbon footprint breakdown: " + segs.map(s => `${s.baseName} (${kindLabel(s.kind)}) ${pctLabel(s.pct)}`).join(", ")
    : "Room carbon footprint breakdown: no confirmed items yet";

  return `<svg viewBox="0 44 660 544" role="img" aria-label="${escapeHtml(aria)}" class="${animate ? "fp-anim" : ""}">
    <defs><clipPath id="fpClip"><path d="${FP_SOLE}" /></clipPath></defs>
    <g transform="translate(${FP_DX} 0)">
      <g clip-path="url(#fpClip)">${regionsSvg}${dividers}</g>
      ${toes}
    </g>
    ${labels}
  </svg>`;
}

export function buildFootprintLegend(m) {
  const { segs, total } = getFootprintSegments(m);
  if (!segs.length) {
    return `<p class="fp-note">No confirmed items yet — confirm detections in 03 Human check to populate the footprint</p>`;
  }
  return `
    <table class="fp-table">
      <thead><tr><th scope="col">Component</th><th scope="col">kgCO₂e</th><th scope="col">Share</th></tr></thead>
      <tbody>
        ${segs.map(s => `
          <tr class="fp-row" data-fp-slot="${s.slot.id}">
            <td><span class="seg-name"><span class="sw" style="background:${s.color}" aria-hidden="true"></span>${escapeHtml(s.baseName)} <span class="kind kind-${s.kind === "use" ? "use" : "build"}">${kindLabel(s.kind)}</span></span></td>
            <td class="mono">${fmt(Math.round(s.kg))}</td>
            <td class="pct">${pctLabel(s.pct)}</td>
          </tr>`).join("")}
      </tbody>
      <tfoot><tr><td>Horizon view (${state.forecastYears} ${state.forecastYears === 1 ? "yr" : "yrs"} use + build)</td><td class="mono">${fmt(Math.round(total))}</td><td></td></tr></tfoot>
    </table>`;
}

export function buildCompareBars(m) {
  const forecastUseKg = Math.round(m.yearlyUseKg * state.forecastYears);
  const maxBar = Math.max(1, forecastUseKg, m.manufacturingKg);
  const useScale = Math.max(0.04, forecastUseKg / maxBar).toFixed(3);
  const buildScale = Math.max(0.04, m.manufacturingKg / maxBar).toFixed(3);
  return `
    <div>
      <div class="bar-row-head">
        <span class="bar-use-text">Use · ${state.forecastYears} ${state.forecastYears === 1 ? "yr" : "yrs"}</span>
        <span class="mono bar-use-text">${countSpan("bar-use-num", forecastUseKg)} kgCO₂e</span>
      </div>
      <div class="bar-track"><div class="bar-fill-use" data-bar="use" data-scale="${useScale}" style="transform:scaleX(${useScale})"></div></div>
    </div>
    <div>
      <div class="bar-row-head">
        <span class="bar-build-text">Build · once</span>
        <span class="mono bar-build-text">${countSpan("bar-build-num", m.manufacturingKg)} kgCO₂e</span>
      </div>
      <div class="bar-track"><div class="bar-fill-build" data-bar="build" data-scale="${buildScale}" style="transform:scaleX(${buildScale})"></div></div>
    </div>`;
}

export function fpTitleText() {
  return `Where the room’s carbon sits over ${state.forecastYears} ${state.forecastYears === 1 ? "year" : "years"}`;
}

export function updateForecastView() {
  const m = getMetrics();
  const bars = document.getElementById("compareBars");
  const fp = document.getElementById("footprintSvgWrap");
  const legend = document.getElementById("footprintLegend");
  const val = document.getElementById("forecastValue");
  const title = document.getElementById("fpTitle");
  if (bars) bars.innerHTML = buildCompareBars(m);
  if (fp) fp.innerHTML = buildFootprint(m, false);
  if (legend) legend.innerHTML = buildFootprintLegend(m);
  if (val) val.textContent = `${state.forecastYears} ${state.forecastYears === 1 ? "year" : "years"}`;
  if (title) title.textContent = fpTitleText();
  animateNumbers(bars);
}
