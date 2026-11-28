import { animateNumbers, fmt, getMetrics, state } from "../state.js";

/* ---------- Hero cover: live detection overlay (400 x 500 view) ----------
   Real photo (`./assets/hero-cover.jpg`, 767 x 1024): mapped via object-fit: cover; object-position 50% 90%.
   Offline SVG fallback: dedicated coordinates so boxes remain aligned without the local image.
   `delay` = seconds until the scan beam reaches the box top so boxes pop in as the beam passes. */
export const HERO_BOX_SETS = {
  photo: [
    { id: "mon-rear",    kind: "ok",   label: "Monitor · 0.87",   x: 174, y: 197, w: 58, h: 49,  delay: 0.76, tag: "right-out" },
    { id: "mon-front",   kind: "ok",   label: "Monitor · 0.94",   x: 150, y: 201, w: 72, h: 53,  delay: 0.80, tag: "right" },
    { id: "mon-left",    kind: "ok",   label: "Monitor · 0.88",   x: 34,  y: 234, w: 64, h: 86,  delay: 0.88 },
    { id: "flag",        kind: "flag", label: "Monitor? · 0.62",  x: 2,   y: 244, w: 46, h: 96,  delay: 0.94, tag: "below" },
    { id: "chair-mid",   kind: "ok",   label: "Chair · 0.86",     x: 178, y: 254, w: 66, h: 124, delay: 1.02, tag: "below", tagX: 202 },
    { id: "chair-front", kind: "ok",   label: "Chair · 0.93",     x: 122, y: 278, w: 86, h: 108, delay: 1.12 },
    { id: "chair-right", kind: "ok",   label: "Chair · 0.89",     x: 294, y: 236, w: 58, h: 90,  delay: 0.96 }
  ],
  offline: [
    { id: "mon-front",   kind: "ok",   label: "Monitor · 0.94",   x: 56,  y: 204, w: 150, h: 84,  delay: 0.78 },
    { id: "mon-rear",    kind: "ok",   label: "Monitor · 0.87",   x: 222, y: 204, w: 156, h: 84,  delay: 0.82 },
    { id: "chair-front", kind: "ok",   label: "Chair · 0.93",     x: 124, y: 300, w: 78,  h: 66,  delay: 1.12 },
    { id: "chair-mid",   kind: "ok",   label: "Chair · 0.86",     x: 214, y: 300, w: 78,  h: 66,  delay: 1.16, tag: "below" },
    { id: "chair-right", kind: "ok",   label: "Chair · 0.89",     x: 310, y: 300, w: 66,  h: 66,  delay: 1.20, tag: "right" },
    { id: "flag",        kind: "flag", label: "Monitor? · 0.62",  x: 9,   y: 215, w: 42,  h: 48,  delay: 0.85, tag: "below" }
  ]
};

export function renderHeroOverlay() {
  const host = document.getElementById("heroOverlay");
  if (!host) return;
  const boxes = state.heroPhotoOffline ? HERO_BOX_SETS.offline : HERO_BOX_SETS.photo;

  const svg = boxes.map(b => {
    const flag = b.kind === "flag";
    const attrs = `x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="4" vector-effect="non-scaling-stroke"`;
    return `
      <g class="hero-det-box ${flag ? "is-flag" : ""}" data-hero-id="${b.id}">
        <g class="hero-pop" style="--d:${b.delay}s">
          <rect class="halo" ${attrs} />
          <rect class="box-outline" ${attrs} ${flag ? 'stroke-dasharray="5 3"' : ""} />
          <rect class="box-flash" ${attrs} stroke="none" />
        </g>
      </g>`;
  }).join("");

  const tags = boxes.map(b => {
    const flag = b.kind === "flag";
    let left = b.x;
    let top = b.y;
    let posClass = "";
    if (b.tag === "right") { left = b.x + b.w; posClass = "is-right"; }
    if (b.tag === "right-out") { left = b.x + b.w; }
    if (b.tag === "below") { top = b.y + b.h + 4; posClass = "is-below"; }
    if (typeof b.tagX === "number") left = b.tagX;
    if (typeof b.tagY === "number") top = b.tagY;
    const style = `left:${(left / 400 * 100).toFixed(2)}%; top:${(top / 500 * 100).toFixed(2)}%;`;
    const pill = flag
      ? `<button type="button" class="hero-tag is-flag" style="--d:${b.delay}s" aria-label="Monitor, confidence 0.62, needs a human check. Open step 2, Human Check.">${b.label}</button>`
      : `<span class="hero-tag" style="--d:${b.delay}s" aria-hidden="true">${b.label}</span>`;
    return `<div class="hero-tag-pos ${posClass} ${flag ? "is-flag" : ""}" data-hero-id="${b.id}" style="${style}">${pill}</div>`;
  }).join("");

  host.innerHTML = `
    <svg viewBox="0 0 400 500" preserveAspectRatio="none" aria-hidden="true" focusable="false">${svg}</svg>
    ${tags}
    <div class="hero-beam" aria-hidden="true"></div>`;
}

// No-flicker hover: toggle classes only — never rewrite the overlay markup on hover.
export function setHeroHover(id) {
  const ov = document.getElementById("heroOverlay");
  if (!ov) return;
  ov.classList.toggle("has-hover", !!id);
  ov.querySelectorAll("[data-hero-id]").forEach(el => {
    el.classList.toggle("is-hover", !!id && el.dataset.heroId === id);
  });
}

export function initHeroOverlay(onJumpToVerify) {
  const ov = document.getElementById("heroOverlay");
  if (!ov) return;
  renderHeroOverlay();
  const idOf = e => {
    const t = e.target.closest && e.target.closest("[data-hero-id]");
    return t ? t.dataset.heroId : null;
  };
  ov.addEventListener("mouseover", e => setHeroHover(idOf(e)));
  ov.addEventListener("mouseleave", () => setHeroHover(null));
  ov.addEventListener("focusin", e => setHeroHover(idOf(e)));
  ov.addEventListener("focusout", () => setHeroHover(null));
  ov.addEventListener("click", e => {
    if (idOf(e) === "flag" && typeof onJumpToVerify === "function") {
      onJumpToVerify();
    }
  });
}

export function updateHeroStats() {
  const m = getMetrics();
  const set = (id, key, val, prefix) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.dataset.count = val;
    el.dataset.key = key;
    el.dataset.prefix = prefix || "";
    el.textContent = (prefix || "") + fmt(val);
  };
  set("heroStatUse", "hero-use", m.yearlyUseKg);
  set("heroStatBuild", "hero-build", m.manufacturingKg);
  set("heroStatSave", "hero-save", m.savedYearlyKg, m.savedYearlyKg > 0 ? "−" : "");
  animateNumbers(document.querySelector(".hero-stats"));
}
