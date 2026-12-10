import { animateNumbers, fmt, getMetrics, state } from "../state.js";

export const HERO_BOX_SETS = {
  photo: [],
  offline: []
};

export function renderHeroOverlay() {
  const host = document.getElementById("heroOverlay");
  if (!host) return;
  host.innerHTML = "";
}

export function setHeroHover() {}

export function initHeroOverlay() {
  renderHeroOverlay();
}

export function updateHeroStats() {
  const pill = document.getElementById("navLedgerPill");
  if (!pill) return;
  pill.hidden = !state.roomLoaded;

  const m = getMetrics();
  const set = (id, key, val, prefix) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.dataset.count = val;
    el.dataset.key = key;
    el.dataset.prefix = prefix || "";
    el.textContent = (prefix || "") + fmt(val);
  };
  set("navStatUse", "nav-use", m.yearlyUseKg);
  set("navStatBuild", "nav-build", m.manufacturingKg);
  set("navStatSave", "nav-save", m.savedYearlyKg, m.savedYearlyKg > 0 ? "−" : "");
  if (state.roomLoaded) animateNumbers(pill);
}
