import { EQUIPMENT_SPECS, GRID_FACTOR, WORKDAYS_PER_YEAR } from "../config.js";
import { animateNumbers, countSpan, escapeHtml, fmt, getMetrics, state } from "../state.js";
import { ICON_PATHS } from "./icons.js";

const FP_DX = 64;
const FP_SOLE = "M196 222 C200 178 250 160 300 166 C350 172 372 205 368 250 C364 300 336 330 330 372 C324 410 350 440 348 490 C346 545 300 575 262 572 C222 569 196 540 198 495 C200 450 176 400 172 350 C168 300 188 260 196 222 Z";

const FP_SLOTS = [
  { id: "heel", kind: "region", d: "M120 452 L160 452 C220 430 300 440 380 470 L420 470 L420 600 L120 600 Z", icon: [268, 514], is: 38, a: [338, 512], ly: 522, side: "right" },
  { id: "ball", kind: "region", d: "M120 130 L420 130 L420 300 L380 300 C300 262 220 262 160 292 L120 292 Z", icon: [282, 222], is: 36, a: [354, 232], ly: 224, side: "right" },
  { id: "midL", kind: "region", d: "M120 240 L258 240 L258 270 C244 330 262 390 251 440 L251 490 L120 490 Z", icon: [212, 366], is: 28, a: [182, 376], ly: 396, side: "left" },
  { id: "midR", kind: "region", d: "M120 240 L420 240 L420 490 L120 490 Z", icon: [296, 362], is: 28, a: [326, 376], ly: 374, side: "right" },
  { id: "t1",   kind: "toe", cx: 330, cy: 118, rx: 36, ry: 43, rot: 8,  icon: [330, 118], is: 24, a: [362, 108], ly: 108, side: "right" },
  { id: "t2",   kind: "toe", cx: 262, cy: 116, rx: 25, ry: 30, rot: -4, icon: [262, 116], is: 17, a: [242, 98],  ly: 96,  side: "left" },
  { id: "t3",   kind: "toe", cx: 213, cy: 144, rx: 20, ry: 24, rot: -8, icon: [213, 144], is: 14, a: [194, 144], ly: 184, side: "left" },
  { id: "t4",   kind: "toe", cx: 172, cy: 176, rx: 16, ry: 19, rot: -10, icon: null,      is: 0,  a: [156, 180], ly: 274, side: "left", pairPinky: true }
];

const FP_PINKY = { cx: 146, cy: 214, rx: 12, ry: 15, rot: -12 };
const FP_COLORS = ["#0B6B4F", "#128562", "#0E523E", "#199B73", "#1E40AF", "#2B7A68", "#0A3F30", "#C2410C"];

function pctLabel(p) {
  return p > 0 && p < 0.1 ? "<0.1%" : `${p.toFixed(1)}%`;
}

function kindLabel(kind) {
  return kind === "use" ? "use" : "build";
}

export function getFootprintSegments(m) {
  const yrs = state.forecastYears;
  const useHorizonKg = Math.round(m.yearlyUseKg * yrs);
  const raw = [];

  if (useHorizonKg > 0) {
    const powered = m.included.filter(it => it.watts > 0 && it.hoursPerDay > 0);
    if (powered.length >= 3) {
      powered.forEach(it => {
        const spec = EQUIPMENT_SPECS[it.classKey];
        const kg = Math.round(((it.qty * it.watts * it.hoursPerDay * WORKDAYS_PER_YEAR) / 1000) * GRID_FACTOR * yrs);
        if (kg > 0) raw.push({ key: `use-${it.classKey}`, icon: it.classKey, kind: "use", name: `${spec.plural} power`, kg });
      });
    } else {
      const recPrimary = m.resolvedRecs.find(r => r.rank === 1 && r.annualKgSaved > 0);
      const recStrip = m.resolvedRecs.find(r => r.rank === 3 && r.annualKgSaved > 0);
      const idleKg = recPrimary ? Math.min(useHorizonKg, Math.round(recPrimary.annualKgSaved * yrs)) : 0;
      const standbyKg = recStrip ? Math.min(Math.max(0, useHorizonKg - idleKg), Math.round(recStrip.annualKgSaved * yrs)) : 0;
      const activeKg = Math.max(0, useHorizonKg - idleKg - standbyKg);
      if (activeKg > 0) raw.push({ key: "use-active", icon: "bolt", kind: "use", name: "Active room power", kg: activeKg });
      if (idleKg > 0) raw.push({ key: "use-idle", icon: "clock", kind: "use", name: "Idle draw (auto-sleep)", kg: idleKg });
      if (standbyKg > 0) raw.push({ key: "use-standby", icon: "plug", kind: "use", name: "Standby plug load", kg: standbyKg });
    }
  }

  const furnItems = m.included.filter(it => it.watts === 0);
  const itItems = m.included.filter(it => it.watts > 0);
  furnItems.forEach(it => {
    const kg = it.qty * it.embodiedPerUnit;
    if (kg > 0) raw.push({ key: `build-${it.classKey}`, icon: it.classKey, kind: "build", name: `${EQUIPMENT_SPECS[it.classKey].plural} (×${it.qty})`, kg });
  });

  const itBuildKg = itItems.reduce((s, it) => s + it.qty * it.embodiedPerUnit, 0);
  if (itBuildKg > 0) {
    if (itItems.length >= 3) {
      itItems.forEach(it => {
        const kg = it.qty * it.embodiedPerUnit;
        if (kg > 0) raw.push({ key: `build-${it.classKey}`, icon: it.classKey, kind: "build", name: `${EQUIPMENT_SPECS[it.classKey].plural} build`, kg });
      });
    } else {
      const leadIcon = itItems[0].classKey;
      const hasDisplay = itItems.some(it => it.classKey === "monitor" || it.classKey === "laptop" || it.classKey === "projector");
      const p1 = Math.round(itBuildKg * 0.52);
      const p2 = Math.round(itBuildKg * 0.28);
      const p3 = Math.round(itBuildKg * 0.14);
      const p4 = Math.max(0, itBuildKg - p1 - p2 - p3);
      raw.push({ key: "b-panel", icon: leadIcon, kind: "build", name: hasDisplay ? "Display panels & optics" : "Core thermal assembly", kg: p1 });
      raw.push({ key: "b-pcb", icon: "cpu", kind: "build", name: "Boards, ICs & PSUs", kg: p2 });
      raw.push({ key: "b-case", icon: "layers", kind: "build", name: "Casings & stands", kg: p3 });
      if (p4 > 0) raw.push({ key: "b-log", icon: "truck", kind: "build", name: "Factory logistics", kg: p4 });
    }
  }

  let segs = raw.filter(s => s.kg > 0).sort((a, b) => b.kg - a.kg);
  if (segs.length > FP_SLOTS.length) {
    const keep = segs.slice(0, FP_SLOTS.length - 1);
    const rest = segs.slice(FP_SLOTS.length - 1);
    keep.push({ key: "other", icon: "leaf", kind: "build", name: "Other components", kg: rest.reduce((s, x) => s + x.kg, 0) });
    segs = keep;
  }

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
  segs.forEach(s => { bySlot[s.slot.id] = s; });
  const fallbackFill = segs.length ? segs[segs.length - 1].color : null;
  const fillFor = id => bySlot[id]
    ? `fill="${bySlot[id].color}" class="fp-seg"`
    : (fallbackFill ? `fill="${fallbackFill}" class="fp-seg"` : `class="fp-seg fp-empty"`);

  const iconAt = slot => {
    const s = bySlot[slot.id];
    if (!s || !slot.icon) return "";
    const sz = slot.is;
    return `<g transform="translate(${slot.icon[0] - sz / 2} ${slot.icon[1] - sz / 2}) scale(${sz / 24})" fill="none" stroke="#FFFFFF" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[s.icon] || ICON_PATHS.leaf}</g>`;
  };
  const region = id => FP_SLOTS.find(s => s.id === id);

  const regionsSvg = ["midR", "midL", "ball", "heel"].map(id => `<path d="${region(id).d}" ${fillFor(id)} />`).join("");
  const dividers = `
    <path class="fp-divider" d="M120 292 L160 292 C220 262 300 262 380 300 L420 300" />
    <path class="fp-divider" d="M120 452 L160 452 C220 430 300 440 380 470 L420 470" />
    <path class="fp-divider" d="M258 270 C244 330 262 390 251 440" />`;
  const regionIcons = ["midR", "midL", "ball", "heel"].map(id => iconAt(region(id))).join("");
  const toes = FP_SLOTS.filter(s => s.kind === "toe").map(s => `
    <ellipse cx="${s.cx}" cy="${s.cy}" rx="${s.rx}" ry="${s.ry}" transform="rotate(${s.rot} ${s.cx} ${s.cy})" ${fillFor(s.id)} />${iconAt(s)}`).join("")
    + `<ellipse cx="${FP_PINKY.cx}" cy="${FP_PINKY.cy}" rx="${FP_PINKY.rx}" ry="${FP_PINKY.ry}" transform="rotate(${FP_PINKY.rot} ${FP_PINKY.cx} ${FP_PINKY.cy})" ${fillFor("t4")} />`;

  const labels = segs.map(s => {
    const slot = s.slot;
    const ax = slot.a[0] + FP_DX;
    const ay = slot.a[1];
    const ly = slot.ly;
    const labelText = `${s.name} · ${kindLabel(s.kind)}`;
    if (slot.side === "left") {
      const ex = Math.min(ax - 12, 198);
      return `<g class="fp-label">
        <polyline class="fp-leader" points="${ax},${ay} ${ex},${ly} 10,${ly}" />
        <circle class="fp-dot" cx="${ax}" cy="${ay}" r="3.5" />
        <text class="fp-pct" x="10" y="${ly - 24}">${pctLabel(s.pct)}</text>
        <text class="fp-name" x="10" y="${ly - 7}">${escapeHtml(labelText)}</text>
      </g>`;
    }
    const ex = Math.max(ax + 12, 444);
    return `<g class="fp-label">
      <polyline class="fp-leader" points="${ax},${ay} ${ex},${ly} 650,${ly}" />
      <circle class="fp-dot" cx="${ax}" cy="${ay}" r="3.5" />
      <text class="fp-pct" x="650" y="${ly - 24}" text-anchor="end">${pctLabel(s.pct)}</text>
      <text class="fp-name" x="650" y="${ly - 7}" text-anchor="end">${escapeHtml(labelText)}</text>
    </g>`;
  }).join("");

  const aria = segs.length
    ? "Room carbon footprint breakdown: " + segs.map(s => `${s.name} (${kindLabel(s.kind)}) ${pctLabel(s.pct)}`).join(", ")
    : "Room carbon footprint breakdown: no confirmed items yet";

  return `<svg viewBox="0 44 660 544" role="img" aria-label="${escapeHtml(aria)}" class="${animate ? "fp-anim" : ""}">
    <defs><clipPath id="fpClip"><path d="${FP_SOLE}" /></clipPath></defs>
    <g transform="translate(${FP_DX} 0)">
      <g clip-path="url(#fpClip)">${regionsSvg}${dividers}</g>
      ${regionIcons}
      ${toes}
    </g>
    ${labels}
  </svg>`;
}

export function buildFootprintLegend(m) {
  const { segs, total } = getFootprintSegments(m);
  if (!segs.length) {
    return `<p class="fp-note">No confirmed items yet. Confirm detections in Step 2 to populate the footprint.</p>`;
  }
  return `
    <table class="fp-table">
      <thead><tr><th scope="col">Component</th><th scope="col">kgCO₂e</th><th scope="col">Share</th></tr></thead>
      <tbody>
        ${segs.map(s => `
          <tr>
            <td><span class="seg-name"><span class="sw" style="background:${s.color}" aria-hidden="true"></span>${escapeHtml(s.name)} <span class="kind kind-${s.kind === "use" ? "use" : "build"}">${s.kind === "use" ? "use" : "build · once"}</span></span></td>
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
  const useWidth = Math.max(4, Math.round((forecastUseKg / maxBar) * 100));
  const buildWidth = Math.max(4, Math.round((m.manufacturingKg / maxBar) * 100));
  return `
    <div>
      <div class="bar-row-head">
        <span class="bar-use-text">Use · ${state.forecastYears} ${state.forecastYears === 1 ? "yr" : "yrs"}</span>
        <span class="mono bar-use-text">${countSpan("bar-use-num", forecastUseKg)} kgCO₂e</span>
      </div>
      <div class="bar-track"><div class="bar-fill-use" data-bar="use" style="width:${useWidth}%"></div></div>
    </div>
    <div>
      <div class="bar-row-head">
        <span class="bar-build-text">Build · once</span>
        <span class="mono bar-build-text">${countSpan("bar-build-num", m.manufacturingKg)} kgCO₂e</span>
      </div>
      <div class="bar-track"><div class="bar-fill-build" data-bar="build" style="width:${buildWidth}%"></div></div>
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
