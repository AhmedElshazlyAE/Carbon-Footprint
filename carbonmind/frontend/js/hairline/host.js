import "./registry.js";
import { getHairline } from "./registry.js";

const SVG_NS = "http://www.w3.org/2000/svg";
let initPromise = null;

export function initHairlineSpecs() {
  if (typeof window === "undefined" || !window.HL) {
    return Promise.resolve(false);
  }
  if (!initPromise) {
    initPromise = Promise.all([
      import("./split-beam.js"),
      import("./daylight.js")
    ]).then(() => true).catch(() => false);
  }
  return initPromise;
}

function mapRange(range, intensity) {
  if (!Array.isArray(range) || range.length < 3) return intensity;
  const [lo, mid, hi] = range;
  const u = Math.max(0, Math.min(1, Number.isFinite(intensity) ? intensity : 0.5));
  return u <= 0.5 ? lo + (mid - lo) * (u * 2) : mid + (hi - mid) * ((u - 0.5) * 2);
}

export function mountHairlineFigure(containerEl, name, opts = {}) {
  const HL = typeof window !== "undefined" ? window.HL : null;
  const spec = getHairline(name);
  if (!containerEl || !HL || !spec) return null;

  HL.inject(document);

  const cardEl = document.createElement("div");
  cardEl.className = "hl-card";
  cardEl.dataset.hlFigure = name;

  const metaEl = document.createElement("div");
  metaEl.className = "hl-meta";
  const titleEl = document.createElement("span");
  titleEl.className = "hl-title";
  titleEl.textContent = opts.title || name;
  const readEl = document.createElement("span");
  readEl.className = "hl-read mono";
  readEl.textContent = "rest";
  metaEl.appendChild(titleEl);
  metaEl.appendChild(readEl);

  const stageEl = document.createElement("div");
  stageEl.className = "hl-stage";
  stageEl.setAttribute("data-hairline", "");
  stageEl.setAttribute("tabindex", "0");
  stageEl.setAttribute("role", "img");
  stageEl.setAttribute("aria-label", opts.ariaLabel || spec.means || name);

  const svgEl = document.createElementNS(SVG_NS, "svg");
  svgEl.setAttribute("viewBox", "0 0 400 320");
  stageEl.appendChild(svgEl);

  cardEl.appendChild(metaEl);
  cardEl.appendChild(stageEl);

  if (opts.caption) {
    const capEl = document.createElement("div");
    capEl.className = "hl-caption";
    capEl.textContent = opts.caption;
    cardEl.appendChild(capEl);
  }

  containerEl.replaceChildren(cardEl);

  let currentIntensity = typeof opts.intensity === "number" ? opts.intensity : 0.5;
  const handle = spec.mount(
    { stage: stageEl, svg: svgEl, read: readEl },
    mapRange(spec.range, currentIntensity)
  );

  let tourHandle = null;
  function syncTour(play) {
    if (play && spec.tour && !HL.reducedMotion()) {
      if (!tourHandle) tourHandle = HL.tour(stageEl, spec.tour);
    } else if (tourHandle) {
      tourHandle.stop();
      tourHandle = null;
    }
  }
  syncTour(Boolean(opts.play));

  return {
    cardEl,
    update(next = {}) {
      if (typeof next.intensity === "number") {
        currentIntensity = next.intensity;
        handle?.set?.(mapRange(spec.range, currentIntensity));
      }
      if (typeof next.play === "boolean") {
        syncTour(next.play);
      }
    },
    destroy() {
      syncTour(false);
      handle?.destroy?.();
      cardEl.remove();
    }
  };
}
