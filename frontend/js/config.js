/**
 * CarbonMind Frontend Configuration
 *
 * Backend handoff switch:
 *   1. Set `USE_MOCK_API = false`
 *   2. Point `API_BASE_URL` to your running backend (e.g. "http://localhost:8000/api/v1")
 *   See `docs/API_CONTRACT.md` for exact endpoint schemas and CORS headers.
 */
export const USE_MOCK_API = true;
export const API_BASE_URL = "http://localhost:8000/api/v1";
export const API_TIMEOUT_MS = 60000; // 60s to accommodate CV + VLM/LLM cold-start inference

export const GRID_FACTOR = 0.45; // kgCO2e per kWh (Egypt electricity grid)
export const WORKDAYS_PER_YEAR = 250;
export const FLAG_THRESHOLD = 0.70;
export const WARN_STROKE = "#F59E0B";

export const SAMPLE_PHOTO_URL = "./assets/demo-photos/Lab_Room_01.jpg";
export const HERO_PHOTO_URL = "./assets/hero-cover.jpg";

// Equipment catalog with rated power & one-time manufacturing defaults
export const EQUIPMENT_SPECS = {
  monitor:   { key: "monitor",   plural: "Monitors",     singular: "Monitor",     category: "Displays",        watts: 35,   hoursPerDay: 8, embodiedPerUnit: 280, minQty: 2, maxQty: 14 },
  cpu:       { key: "cpu",       plural: "Desktop CPUs", singular: "Desktop CPU", category: "Workstations",    watts: 95,   hoursPerDay: 8, embodiedPerUnit: 310, minQty: 2, maxQty: 10 },
  laptop:    { key: "laptop",    plural: "Laptops",      singular: "Laptop",      category: "Portable IT",     watts: 45,   hoursPerDay: 6, embodiedPerUnit: 210, minQty: 2, maxQty: 10 },
  ac:        { key: "ac",        plural: "AC units",     singular: "AC",          category: "Climate control", watts: 1500, hoursPerDay: 6, embodiedPerUnit: 620, minQty: 1, maxQty: 2  },
  projector: { key: "projector", plural: "Projectors",   singular: "Projector",   category: "Presentation",    watts: 240,  hoursPerDay: 3, embodiedPerUnit: 190, minQty: 1, maxQty: 2  },
  keyboard:  { key: "keyboard",  plural: "Keyboards",    singular: "Keyboard",    category: "Peripherals",     watts: 2,    hoursPerDay: 8, embodiedPerUnit: 18,  minQty: 2, maxQty: 12 },
  mouse:     { key: "mouse",     plural: "Mice",         singular: "Mouse",       category: "Peripherals",     watts: 1,    hoursPerDay: 8, embodiedPerUnit: 9,   minQty: 2, maxQty: 12 },
  chair:     { key: "chair",     plural: "Chairs",       singular: "Chair",       category: "Furniture",       watts: 0,    hoursPerDay: 0, embodiedPerUnit: 45,  minQty: 4, maxQty: 16 }
};

// Per-class bounding-box palette harmonized with Botanical Emerald (all label contrast >= 4.9:1)
export const CLASS_STYLE = {
  monitor:   { color: "#0B6B4F", text: "#FFFFFF", label: "monitor" },
  cpu:       { color: "#1D4ED8", text: "#FFFFFF", label: "CPU" },
  chair:     { color: "#C2410C", text: "#FFFFFF", label: "chair" },
  keyboard:  { color: "#475569", text: "#FFFFFF", label: "keyboard" },
  mouse:     { color: "#3F6212", text: "#FFFFFF", label: "mouse" },
  laptop:    { color: "#6D4AFF", text: "#FFFFFF", label: "laptop" },
  projector: { color: "#B83276", text: "#FFFFFF", label: "projector" },
  ac:        { color: "#0E7490", text: "#FFFFFF", label: "AC" }
};

export const AI_PREMADE_QUESTIONS = [
  "Should we turn off the lights?",
  "Which item uses the most electricity?",
  "Why is manufacturing carbon so high?",
  "What single action saves the most CO₂e?"
];

// Maps common YOLO / COCO / custom CV detector class labels to canonical CarbonMind keys
export const CLASS_ALIASES = {
  monitor: "monitor",
  monitors: "monitor",
  tv: "monitor",
  tvmonitor: "monitor",
  screen: "monitor",
  display: "monitor",
  cpu: "cpu",
  cpus: "cpu",
  desktop: "cpu",
  desktop_cpu: "cpu",
  pc: "cpu",
  computer: "cpu",
  tower: "cpu",
  system_unit: "cpu",
  workstation: "cpu",
  laptop: "laptop",
  laptops: "laptop",
  notebook: "laptop",
  ac: "ac",
  ac_unit: "ac",
  air_conditioner: "ac",
  airconditioner: "ac",
  split_ac: "ac",
  hvac: "ac",
  projector: "projector",
  projectors: "projector",
  video_projector: "projector",
  beamer: "projector",
  keyboard: "keyboard",
  keyboards: "keyboard",
  computer_keyboard: "keyboard",
  mouse: "mouse",
  mice: "mouse",
  computer_mouse: "mouse",
  chair: "chair",
  chairs: "chair",
  office_chair: "chair",
  swivel_chair: "chair",
  seat: "chair",
  stool: "chair"
};

export function normalizeClassKey(rawKey) {
  const cleaned = String(rawKey || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return CLASS_ALIASES[cleaned] || (EQUIPMENT_SPECS[cleaned] ? cleaned : "monitor");
}
