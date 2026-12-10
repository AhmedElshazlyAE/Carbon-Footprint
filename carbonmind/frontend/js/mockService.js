import {
  EQUIPMENT_SPECS,
  GRID_FACTOR,
  WORKDAYS_PER_YEAR
} from "./config.js";
import { computeRecAnnualSaving, escapeHtml, fmt } from "./state.js";

// 3 calibrated demo rooms recognized automatically when uploaded from PC
export const DEMO_ROOMS = [
  {
    id: "lab",
    label: "Computer Lab",
    filename: "Lab_Room_01.jpg",
    matchNames: ["lab_room_01", "university_computer_lab"],
    matchSize: 854209,
    src: "./assets/demo-photos/Lab_Room_01.jpg",
    fallbackKind: "lab",
    objectPos: "50% 50%",
    svgPar: "xMidYMid slice",
    alt: "University computer lab with rows of desktop monitors, CPUs, keyboards, mice, and office chairs",
    lighting: {
      lightsOn: true,
      windowDaylight: "bright",
      fixtures: "8 recessed ceiling LED panels",
      watts: 320,
      daylightHours: 6,
      annualKgSaved: 216,
      finding: "Overhead ceiling LED panels are switched ON while bright natural daylight is streaming through the large left-wall windows.",
      actionTitle: "Turn off ceiling lights in daylight",
      actionDesc: "Switch off 8 overhead LED panels during bright window hours (6 h/day)"
    },
    groups: [
      {
        id: "monitors", classKey: "monitor", confidence: 0.94, flagged: false,
        boxes: [
          [160, 105, 45, 51, 0.97, "bl"], [118, 99, 29, 38, 0.96, "tl"], [93, 95, 19, 29, 0.94, null],
          [76, 93, 14, 24, 0.91, null], [265, 97, 43, 32, 0.96, null], [222, 93, 31, 25, 0.95, "tl"],
          [190, 91, 24, 21, 0.93, null], [166, 90, 18, 17, 0.90, null], [147, 89, 15, 15, 0.88, null],
          [132, 88, 13, 14, 0.86, null], [332, 89, 27, 17, 0.94, "tr"], [310, 92, 30, 22, 0.93, null],
          [301, 89, 24, 16, 0.92, null], [270, 88, 25, 15, 0.91, null], [252, 87, 17, 13, 0.89, null],
          [233, 87, 16, 12, 0.87, null], [216, 87, 16, 12, 0.86, null], [196, 87, 15, 11, 0.85, null],
          [180, 87, 13, 11, 0.84, null]
        ]
      },
      {
        id: "cpus", classKey: "cpu", confidence: 0.90, flagged: false,
        boxes: [
          [179, 189, 36, 31, 0.94, "tl"], [296, 146, 22, 36, 0.92, "tr"], [251, 140, 14, 24, 0.87, null],
          [334, 125, 16, 26, 0.88, null], [352, 114, 10, 20, 0.85, null]
        ]
      },
      {
        id: "keyboards", classKey: "keyboard", confidence: 0.92, flagged: false,
        boxes: [
          [139, 151, 40, 22, 0.96, "bl"], [100, 134, 24, 14, 0.94, null], [78, 123, 20, 10, 0.92, null],
          [61, 114, 16, 8, 0.89, null], [48, 109, 14, 7, 0.86, null], [272, 126, 27, 10, 0.93, null],
          [226, 116, 23, 9, 0.90, null], [314, 113, 21, 7, 0.88, null]
        ]
      },
      {
        id: "mice", classKey: "mouse", confidence: 0.90, flagged: false,
        boxes: [
          [176, 166, 14, 9, 0.94, "bl"], [120, 144, 10, 7, 0.91, null], [92, 129, 9, 6, 0.89, null],
          [74, 119, 8, 5, 0.86, null], [298, 132, 10, 6, 0.90, "tr"], [247, 121, 9, 5, 0.87, null]
        ]
      },
      {
        id: "chairs", classKey: "chair", confidence: 0.92, flagged: false,
        boxes: [
          [114, 146, 56, 73, 0.96, null], [72, 127, 42, 82, 0.95, "bl"], [54, 118, 28, 60, 0.92, null],
          [43, 112, 24, 52, 0.90, null], [30, 108, 22, 46, 0.87, null], [254, 122, 46, 70, 0.96, "bl"],
          [208, 114, 34, 55, 0.92, null], [146, 104, 18, 34, 0.85, null], [306, 110, 32, 46, 0.89, null],
          [336, 108, 26, 36, 0.86, "tr"]
        ]
      },
      {
        id: "flagged-monitor", classKey: "monitor", confidence: 0.62, flagged: true,
        boxes: [[61, 91, 13, 21, 0.62, "tl"]]
      }
    ]
  },
  {
    id: "eng",
    label: "Engineering Lab",
    filename: "Engineering_Lab_02.jpg",
    matchNames: ["engineering_lab_02", "hero-cover", "hero_cover"],
    matchSize: 224604,
    src: "./assets/demo-photos/Engineering_Lab_02.jpg",
    fallbackKind: "hero",
    objectPos: "50% 50%",
    svgPar: "xMidYMid slice",
    alt: "Engineering laboratory with workstation monitors, keyboards, mice, and rolling lab chairs",
    lighting: {
      lightsOn: true,
      windowDaylight: "moderate",
      fixtures: "4 overhead LED panels",
      watts: 160,
      daylightHours: 4,
      annualKgSaved: 72,
      finding: "Overhead ceiling LED fixtures are ON while side window blinds are drawn — opening blinds and switching off overhead panels during daytime saves electricity.",
      actionTitle: "Open blinds & turn off ceiling lights",
      actionDesc: "Use natural window daylight instead of 4 overhead LED panels (4 h/day)"
    },
    groups: [
      {
        id: "monitors", classKey: "monitor", confidence: 0.90, flagged: false,
        boxes: [
          [150, 75, 72, 52, 0.94, "tl"],
          [174, 73, 57, 46, 0.87, null],
          [34, 107, 64, 88, 0.88, "tl"]
        ]
      },
      {
        id: "keyboards", classKey: "keyboard", confidence: 0.91, flagged: false,
        boxes: [
          [167, 154, 37, 9, 0.93, "bl"],
          [166, 145, 52, 8, 0.89, null]
        ]
      },
      {
        id: "mice", classKey: "mouse", confidence: 0.89, flagged: false,
        boxes: [
          [208, 155, 13, 7, 0.91, "tr"],
          [157, 145, 9, 6, 0.86, null]
        ]
      },
      {
        id: "chairs", classKey: "chair", confidence: 0.89, flagged: false,
        boxes: [
          [122, 151, 86, 67, 0.93, "tl"],
          [178, 127, 66, 91, 0.86, null],
          [294, 111, 58, 88, 0.89, "tl"]
        ]
      },
      {
        id: "flagged-monitor", classKey: "monitor", confidence: 0.62, flagged: true,
        boxes: [[2, 117, 46, 98, 0.62, "bl"]]
      }
    ]
  },
  {
    id: "seminar",
    label: "Seminar Room",
    filename: "Seminar_Room_03.jpg",
    matchNames: ["seminar_room_03", "demo-seminar", "demo_seminar"],
    matchSize: 728931,
    src: "./assets/demo-photos/Seminar_Room_03.jpg",
    fallbackKind: "lab",
    objectPos: "50% 50%",
    svgPar: "xMidYMid slice",
    alt: "Modern university seminar room with wall-mounted AC, ceiling projector, laptops, and rolling chairs",
    lighting: {
      lightsOn: true,
      windowDaylight: "bright",
      fixtures: "6 ceiling LED spotlights",
      watts: 216,
      daylightHours: 6,
      annualKgSaved: 146,
      finding: "Ceiling LED spotlights are switched ON while bright sunlight is flooding the seminar room through the floor-to-ceiling windows.",
      actionTitle: "Turn off ceiling lights in daylight",
      actionDesc: "Switch off 6 overhead LED spotlights during bright window hours (6 h/day)"
    },
    groups: [
      {
        id: "ac-units", classKey: "ac", confidence: 0.95, flagged: false,
        boxes: [[63, 41, 61, 26, 0.95, "bl"]]
      },
      {
        id: "projectors", classKey: "projector", confidence: 0.92, flagged: false,
        boxes: [[239, 36, 36, 17, 0.92, "bl"]]
      },
      {
        id: "laptops", classKey: "laptop", confidence: 0.93, flagged: false,
        boxes: [
          [238, 146, 44, 30, 0.96, "bl"],
          [293, 134, 34, 21, 0.93, "tr"],
          [85, 136, 34, 18, 0.94, "tl"],
          [159, 131, 26, 14, 0.90, null]
        ]
      },
      {
        id: "chairs", classKey: "chair", confidence: 0.90, flagged: false,
        boxes: [
          [65, 132, 46, 70, 0.94, "bl"],
          [139, 127, 36, 56, 0.91, null],
          [180, 125, 31, 47, 0.88, null],
          [246, 125, 22, 34, 0.87, null],
          [294, 127, 25, 22, 0.85, null],
          [326, 137, 45, 76, 0.92, "tr"],
          [265, 151, 70, 68, 0.95, null]
        ]
      },
      {
        id: "flagged-laptop", classKey: "laptop", confidence: 0.64, flagged: true,
        boxes: [[201, 127, 20, 12, 0.64, "tl"]]
      }
    ]
  }
];

const BOX_SLOTS = [
  { x: 32,  y: 26,  w: 128, h: 46 },
  { x: 236, y: 24,  w: 132, h: 44 },
  { x: 40,  y: 84,  w: 158, h: 52 },
  { x: 224, y: 86,  w: 138, h: 50 },
  { x: 64,  y: 146, w: 196, h: 54 }
];

// In-memory mock store keyed by audit_id so verify / calculate / saveActionPlan stay stateful
const mockAuditStore = new Map();

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function matchUploadedDemo(file) {
  if (!file) return null;
  const base = String(file.name || "").toLowerCase().replace(/\.[^.]+$/, "").replace(/[\s-]+/g, "_");
  const size = typeof file.size === "number" ? file.size : -1;
  return DEMO_ROOMS.find(d =>
    (d.matchNames && d.matchNames.some(token => base.includes(token))) ||
    (d.matchSize && size === d.matchSize)
  ) || null;
}

function analyzePhotoLighting(imgEl, seed) {
  let topBrightRatio = 0.28;
  let sideBrightRatio = 0.34;
  try {
    if (imgEl && imgEl.naturalWidth > 0 && typeof document !== "undefined" && document.createElement) {
      const c = document.createElement("canvas");
      c.width = 64;
      c.height = 40;
      const ctx = c.getContext && c.getContext("2d");
      if (ctx) {
        ctx.drawImage(imgEl, 0, 0, 64, 40);
        const data = ctx.getImageData(0, 0, 64, 40).data;
        let topBright = 0, topTotal = 0, sideBright = 0, sideTotal = 0;
        for (let y = 0; y < 40; y++) {
          for (let x = 0; x < 64; x++) {
            const idx = (y * 64 + x) * 4;
            const luma = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
            if (y < 10) { topTotal++; if (luma > 205) topBright++; }
            if (y >= 8 && y < 30 && (x < 16 || x >= 48)) { sideTotal++; if (luma > 180) sideBright++; }
          }
        }
        if (topTotal > 0) topBrightRatio = topBright / topTotal;
        if (sideTotal > 0) sideBrightRatio = sideBright / sideTotal;
      }
    }
  } catch (_) {}

  const rng = createRng((seed || 42) ^ 0x9E3779B9);
  const lightsOn = topBrightRatio >= 0.08 || rng() > 0.2;
  const brightWindow = sideBrightRatio >= 0.16 || rng() > 0.3;
  const fixturesCount = 4 + Math.floor(rng() * 5);
  const watts = fixturesCount * 36;
  const daylightHours = brightWindow ? 6 : 4;
  const annualKgSaved = lightsOn
    ? Math.round(((watts * daylightHours * WORKDAYS_PER_YEAR) / 1000) * GRID_FACTOR)
    : 0;

  if (lightsOn && brightWindow) {
    return {
      lights_on: true,
      window_daylight: "bright",
      fixtures: `${fixturesCount} overhead LED fixtures`,
      watts,
      daylight_hours: daylightHours,
      annual_kg_saved: annualKgSaved,
      finding: "Photo analysis spotted overhead ceiling lights switched ON while bright natural daylight is entering from the windows.",
      action_title: "Turn off ceiling lights in daylight",
      action_desc: `Switch off ${fixturesCount} overhead fixtures during sunny window hours (${daylightHours} h/day)`
    };
  }
  if (lightsOn) {
    return {
      lights_on: true,
      window_daylight: "moderate",
      fixtures: `${fixturesCount} overhead LED fixtures`,
      watts,
      daylight_hours: daylightHours,
      annual_kg_saved: annualKgSaved,
      finding: "Ceiling lights are ON while usable daylight is available near the windows — opening blinds and dimming overhead fixtures cuts lighting draw.",
      action_title: "Dim overhead lights & use window daylight",
      action_desc: `Reduce ${fixturesCount} overhead fixtures during daytime hours (${daylightHours} h/day)`
    };
  }
  return {
    lights_on: false,
    window_daylight: "bright",
    fixtures: "Overhead lights OFF",
    watts: 0,
    daylight_hours: 0,
    annual_kg_saved: 0,
    finding: "Overhead ceiling lights appear OFF and natural window daylight is illuminating the room well.",
    action_title: "",
    action_desc: ""
  };
}

export function buildRecommendationsForItems(detections, lighting = null) {
  const classesPresent = new Set(detections.map(it => it.class_key || it.classKey));
  const recs = [];

  const hasScreens = classesPresent.has("monitor") || classesPresent.has("laptop") || classesPresent.has("cpu");
  const hasAc = classesPresent.has("ac");
  const hasProjector = classesPresent.has("projector");

  if (hasAc) {
    recs.push({
      id: "ac-setpoint", rank: 1, kind: "use", target_class: "ac", rate: 0.22, fixed_kg: 0,
      title: "AC +2°C & off-hours setback",
      desc: "Raise cooling setpoint by 2°C and turn off outside occupied hours",
      applied: true, dismissed: false
    });
  } else if (hasScreens) {
    const screenLabel = classesPresent.has("cpu")
      ? "desktops & monitors"
      : classesPresent.has("monitor") && classesPresent.has("laptop")
        ? "monitors & laptops"
        : classesPresent.has("laptop") ? "laptops" : "monitors";
    recs.push({
      id: "autosleep", rank: 1, kind: "use", target_class: "screens", rate: 0.35, fixed_kg: 0,
      title: "Auto-sleep 10 min",
      desc: `Put idle ${screenLabel} to sleep automatically after 10 minutes`,
      applied: true, dismissed: false
    });
  } else if (hasProjector) {
    recs.push({
      id: "projector-eco", rank: 1, kind: "use", target_class: "projector", rate: 0.28, fixed_kg: 0,
      title: "Projector eco-mode",
      desc: "Enable lamp eco-mode and auto-shutoff after 15 minutes idle",
      applied: true, dismissed: false
    });
  }

  const lightOn = lighting && (lighting.lights_on ?? lighting.lightsOn);
  const lightSaved = lighting ? Number(lighting.annual_kg_saved ?? lighting.annualKgSaved ?? 0) : 0;
  if (lightOn && lightSaved > 0) {
    recs.push({
      id: "daylight-lights", rank: recs.length + 1, kind: "light", target_class: "light", rate: 0,
      fixed_kg: lightSaved,
      title: lighting.action_title || lighting.actionTitle || "Turn off ceiling lights in daylight",
      desc: lighting.action_desc || lighting.actionDesc || "Switch off overhead lights when natural window daylight fills the room",
      applied: false, dismissed: false
    });
  }

  const topEmbodied = [...detections].sort((a, b) => {
    const aKg = (a.qty || 0) * (a.embodied_per_unit_kg ?? a.embodiedPerUnit ?? 0);
    const bKg = (b.qty || 0) * (b.embodied_per_unit_kg ?? b.embodiedPerUnit ?? 0);
    return bKg - aKg;
  })[0];
  const topKey = topEmbodied ? (topEmbodied.class_key || topEmbodied.classKey) : null;
  const topLabel = topKey && EQUIPMENT_SPECS[topKey]
    ? EQUIPMENT_SPECS[topKey].plural.toLowerCase()
    : "hardware";

  recs.push({
    id: "extend-life", rank: recs.length + 1, kind: "life", target_class: "none", rate: 0, fixed_kg: 0,
    title: `Keep ${topLabel} +2 yr`,
    desc: "Extends equipment lifespan and avoids new manufacturing carbon",
    avoids_build_label: "Avoids new build",
    applied: false, dismissed: false
  });

  if (hasAc && hasScreens) {
    recs.push({
      id: "autosleep-sec", rank: recs.length + 1, kind: "strip", target_class: "screens", rate: 0.35, fixed_kg: 0,
      title: "Auto-sleep 10 min",
      desc: "Put idle screens to sleep automatically after 10 minutes",
      applied: true, dismissed: false
    });
  } else if (hasProjector && recs[0]?.id !== "projector-eco") {
    recs.push({
      id: "projector-eco", rank: recs.length + 1, kind: "strip", target_class: "projector", rate: 0.28, fixed_kg: 0,
      title: "Projector eco-mode",
      desc: "Lower projector lamp draw and enforce auto-off when idle",
      applied: true, dismissed: false
    });
  } else {
    recs.push({
      id: "strips", rank: recs.length + 1, kind: "strip", target_class: "all", rate: 0.11, fixed_kg: 0,
      title: "Smart power strips",
      desc: "Cut overnight standby draw across room outlets",
      applied: true, dismissed: false
    });
  }

  return recs;
}

function buildDemoSessionPayload(demoId, customFilename = null) {
  const demo = DEMO_ROOMS.find(d => d.id === demoId) || DEMO_ROOMS[0];
  const auditId = `aud_${demo.id}_${Date.now().toString(36)}`;
  const detections = demo.groups.map(g => {
    const spec = EQUIPMENT_SPECS[g.classKey];
    const boxes = g.boxes.map(b => ({
      x: b[0], y: b[1], w: b[2], h: b[3], conf: b[4], label_pos: b[5] || null
    }));
    return {
      id: g.id,
      class_key: g.classKey,
      name: g.flagged ? `${spec.singular}?` : spec.plural,
      category: g.flagged ? "Low score · check" : spec.category,
      qty: boxes.length,
      original_qty: boxes.length,
      watts: spec.watts,
      hours_per_day: spec.hoursPerDay,
      embodied_per_unit_kg: spec.embodiedPerUnit,
      confidence: g.confidence,
      flagged: g.flagged,
      flag_status: g.flagged ? "pending" : "none",
      merged_into_id: null,
      boxes
    };
  });

  const lighting = {
    lights_on: demo.lighting.lightsOn,
    window_daylight: demo.lighting.windowDaylight,
    fixtures: demo.lighting.fixtures,
    watts: demo.lighting.watts,
    daylight_hours: demo.lighting.daylightHours,
    annual_kg_saved: demo.lighting.annualKgSaved,
    finding: demo.lighting.finding,
    action_title: demo.lighting.actionTitle,
    action_desc: demo.lighting.actionDesc
  };

  const recommendations = buildRecommendationsForItems(detections, lighting);
  const calculation = buildCalculationResponse(auditId, detections);
  const actionPlan = buildActionPlanResponse(auditId, detections, recommendations);

  const session = {
    audit_id: auditId,
    demo_id: demo.id,
    filename: customFilename || demo.filename,
    photo_alt: demo.alt,
    object_pos: demo.objectPos,
    svg_par: demo.svgPar,
    fallback_kind: demo.fallbackKind,
    image: { width: 1376, height: 768, coord_space: { width: 400, height: 220 } },
    detections,
    lighting,
    recommendations,
    calculation,
    action_plan: actionPlan
  };
  mockAuditStore.set(auditId, session);
  return session;
}

function buildRandomSessionPayload(fileName, fileSize, aspectRatio, imgEl, naturalW = 1280, naturalH = 720) {
  const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1.5;
  const seed = hashSeed(`${fileName}|${fileSize}|${Math.round(safeAspect * 100)}`);
  const rng = createRng(seed);
  const auditId = `aud_up_${seed.toString(16)}`;

  const poweredKeys = ["monitor", "cpu", "laptop", "ac", "projector"];
  const accessoryKeys = ["keyboard", "mouse", "chair"];

  const pickOrder = arr => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const shufPowered = pickOrder(poweredKeys);
  const shufAccessory = pickOrder(accessoryKeys);
  const totalGroups = 4 + Math.floor(rng() * 2);
  const confidentCount = totalGroups - 1;

  const chosenConfidentKeys = [shufPowered[0]];
  if (confidentCount >= 2) chosenConfidentKeys.push(shufAccessory[0]);
  const remainingPool = [...shufPowered.slice(1), ...shufAccessory.slice(1)];
  for (let i = 0; chosenConfidentKeys.length < confidentCount && i < remainingPool.length; i++) {
    chosenConfidentKeys.push(remainingPool[i]);
  }

  const unusedPowered = shufPowered.filter(k => !chosenConfidentKeys.includes(k));
  const flaggedClassKey = unusedPowered.length > 0 ? unusedPowered[0] : shufPowered[0];
  const slots = pickOrder(BOX_SLOTS);

  const detections = chosenConfidentKeys.map((key, idx) => {
    const spec = EQUIPMENT_SPECS[key];
    const qty = spec.minQty + Math.floor(rng() * (spec.maxQty - spec.minQty + 1));
    const conf = Number((0.86 + rng() * 0.12).toFixed(2));
    const slot = slots[idx];
    const x = Math.max(12, Math.min(250, slot.x + Math.round((rng() - 0.5) * 10)));
    const y = Math.max(22, Math.min(156, slot.y + Math.round((rng() - 0.5) * 6)));
    return {
      id: `det-${key}-${idx}`,
      class_key: key,
      name: spec.plural,
      category: spec.category,
      qty,
      original_qty: qty,
      watts: spec.watts,
      hours_per_day: spec.hoursPerDay,
      embodied_per_unit_kg: spec.embodiedPerUnit,
      confidence: conf,
      flagged: false,
      flag_status: "none",
      merged_into_id: null,
      boxes: [{ x, y, w: slot.w, h: slot.h, conf, label_pos: x > 300 ? "tr" : "tl" }]
    };
  });

  const flagSpec = EQUIPMENT_SPECS[flaggedClassKey];
  const flagConf = Number((0.55 + rng() * 0.13).toFixed(2));
  const flagSlot = slots[chosenConfidentKeys.length];
  detections.push({
    id: `flagged-${flaggedClassKey}`,
    class_key: flaggedClassKey,
    name: `${flagSpec.singular}?`,
    category: "Low score · check",
    qty: 1,
    original_qty: 1,
    watts: flagSpec.watts,
    hours_per_day: flagSpec.hoursPerDay,
    embodied_per_unit_kg: flagSpec.embodiedPerUnit,
    confidence: flagConf,
    flagged: true,
    flag_status: "pending",
    merged_into_id: null,
    boxes: [{
      x: Math.max(16, Math.min(270, flagSlot.x)),
      y: Math.max(22, Math.min(154, flagSlot.y)),
      w: Math.min(116, flagSlot.w),
      h: Math.min(54, flagSlot.h),
      conf: flagConf,
      label_pos: "tl"
    }]
  });

  const lighting = analyzePhotoLighting(imgEl, seed);
  const recommendations = buildRecommendationsForItems(detections, lighting);
  const calculation = buildCalculationResponse(auditId, detections);
  const actionPlan = buildActionPlanResponse(auditId, detections, recommendations);

  const session = {
    audit_id: auditId,
    demo_id: null,
    filename: fileName,
    photo_alt: `Uploaded room photo ${fileName} with detected items outlined`,
    object_pos: "50% 50%",
    svg_par: "xMidYMid slice",
    fallback_kind: "lab",
    image: { width: naturalW, height: naturalH, coord_space: { width: 400, height: 220 } },
    detections,
    lighting,
    recommendations,
    calculation,
    action_plan: actionPlan
  };
  mockAuditStore.set(auditId, session);
  return session;
}

function includedFromSerialized(items) {
  return (items || []).filter(it => {
    const status = it.flag_status || it.flagStatus || "none";
    const merged = it.merged_into_id ?? it.mergedIntoId ?? null;
    return status !== "pending" && status !== "rejected" && !merged && Number(it.qty) > 0;
  });
}

function buildCalculationResponse(auditId, items) {
  const included = includedFromSerialized(items);
  let yearlyKwh = 0;
  let totalBuildKg = 0;
  const byClassKg = {};

  included.forEach(it => {
    const classKey = it.class_key || it.classKey;
    const qty = Number(it.qty) || 0;
    const watts = Number(it.watts) || 0;
    const hours = Number(it.hours_per_day ?? it.hoursPerDay ?? 0);
    const embodied = Number(it.embodied_per_unit_kg ?? it.embodiedPerUnit ?? 0);

    if (watts > 0 && hours > 0) {
      const kwh = (qty * watts * hours * WORKDAYS_PER_YEAR) / 1000;
      yearlyKwh += kwh;
      byClassKg[classKey] = (byClassKg[classKey] || 0) + kwh * GRID_FACTOR;
    }
    totalBuildKg += qty * embodied;
  });

  const yearlyUseKg = Math.round(yearlyKwh * GRID_FACTOR);
  const dailyUseKg = Number((yearlyUseKg / WORKDAYS_PER_YEAR).toFixed(2));
  const yearsEq = yearlyUseKg > 0 ? Number((totalBuildKg / yearlyUseKg).toFixed(1)) : 0;

  const poweredParts = included
    .filter(it => Number(it.watts) > 0 && Number(it.hours_per_day ?? it.hoursPerDay) > 0)
    .map(it => {
      const w = Number(it.watts);
      const h = Number(it.hours_per_day ?? it.hoursPerDay);
      return `${(w / 1000).toFixed(3)} kW × ${fmt(Math.round(h * WORKDAYS_PER_YEAR))} h × ${it.qty}`;
    });
  const useFormula = poweredParts.length === 0
    ? `0 kWh × ${GRID_FACTOR} = 0 kgCO₂e`
    : poweredParts.length === 1
      ? `${poweredParts[0]} × ${GRID_FACTOR} = ${fmt(yearlyUseKg)} kgCO₂e`
      : `(${poweredParts.join(" + ")}) × ${GRID_FACTOR} = ${fmt(yearlyUseKg)} kgCO₂e`;

  const buildParts = included.map(it => {
    const emb = Number(it.embodied_per_unit_kg ?? it.embodiedPerUnit ?? 0);
    return `(${it.qty} × ${fmt(emb)})`;
  });
  const buildFormula = buildParts.length ? `${buildParts.join(" + ")} = ${fmt(totalBuildKg)} kgCO₂e` : "0 kgCO₂e";

  const lcaBreakdown = included.map(it => {
    const classKey = it.class_key || it.classKey;
    const emb = Number(it.embodied_per_unit_kg ?? it.embodiedPerUnit ?? 0);
    return {
      class_key: classKey,
      name: it.name || EQUIPMENT_SPECS[classKey]?.plural || classKey,
      qty: Number(it.qty),
      kg_co2e: Number(it.qty) * emb
    };
  });

  const roundedByClass = {};
  Object.keys(byClassKg).forEach(k => { roundedByClass[k] = Number(byClassKg[k].toFixed(2)); });

  const assistantExplanation = yearlyUseKg > 0 || totalBuildKg > 0
    ? `Manufacturing this room’s equipment equals ${yearsEq.toFixed(1)} years of electricity (${fmt(totalBuildKg)} kgCO₂e upfront vs. ${fmt(yearlyUseKg)} kgCO₂e/yr operational).`
    : "Confirm at least one equipment group in Step 2 to calculate operational and manufacturing carbon.";

  return {
    audit_id: auditId,
    grid_factor_kg_per_kwh: GRID_FACTOR,
    workdays_per_year: WORKDAYS_PER_YEAR,
    operational: {
      yearly_kwh: Math.round(yearlyKwh),
      yearly_kg_co2e: yearlyUseKg,
      daily_kg_co2e: dailyUseKg,
      formula: useFormula,
      by_class_kg_co2e: roundedByClass
    },
    embodied: {
      total_kg_co2e: totalBuildKg,
      formula: buildFormula,
      years_equivalent: yearsEq,
      lca_breakdown: lcaBreakdown
    },
    assistant_explanation: assistantExplanation
  };
}

function buildActionPlanResponse(auditId, items, actions) {
  const calc = buildCalculationResponse(auditId, items);
  const yearlyUseKg = calc.operational.yearly_kg_co2e;
  const byClass = calc.operational.by_class_kg_co2e;

  const resolved = (actions || []).map(a => {
    const norm = {
      ...a,
      targetClass: a.target_class ?? a.targetClass ?? "all",
      fixedKg: Number(a.fixed_kg ?? a.fixedKg ?? 0),
      rate: Number(a.rate ?? 0)
    };
    return {
      ...a,
      annual_kg_saved: computeRecAnnualSaving(norm, byClass, yearlyUseKg)
    };
  });

  const applied = resolved.filter(r => r.applied && !r.dismissed);
  const savedYearlyKg = applied.reduce((s, r) => s + r.annual_kg_saved, 0);
  const savedPct = yearlyUseKg > 0 ? Math.min(95, Math.round((savedYearlyKg / yearlyUseKg) * 100)) : 0;
  const lifeExtended = applied.some(r => r.kind === "life");

  return {
    audit_id: auditId,
    saved_yearly_kg_co2e: savedYearlyKg,
    saved_pct: savedPct,
    baseline_yearly_kg_co2e: yearlyUseKg,
    target_yearly_kg_co2e: Math.max(0, yearlyUseKg - savedYearlyKg),
    defers_embodied_kg_co2e: lifeExtended ? calc.embodied.total_kg_co2e : 0,
    applied_actions: applied.map(r => ({
      id: r.id,
      title: r.title,
      kind: r.kind,
      annual_kg_saved: r.annual_kg_saved
    })),
    updated_at: new Date().toISOString()
  };
}

export function generateMockAiReply(question, context) {
  const q = String(question || "").toLowerCase();
  const { m, lighting, filename, pendingFlag } = context;
  const lightRec = m.resolvedRecs.find(r => r.id === "daylight-lights") || null;

  const powered = m.included
    .filter(it => it.watts > 0 && it.hoursPerDay > 0)
    .map(it => ({
      ...it,
      kg: Math.round(((it.qty * it.watts * it.hoursPerDay * WORKDAYS_PER_YEAR) / 1000) * GRID_FACTOR)
    }))
    .sort((a, b) => b.kg - a.kg);
  const topUse = powered[0] || null;

  const byBuild = [...m.included]
    .map(it => ({ ...it, buildKg: it.qty * it.embodiedPerUnit }))
    .sort((a, b) => b.buildKg - a.buildKg);
  const topBuild = byBuild[0] || null;

  const elecRecs = m.resolvedRecs.filter(r => r.annualKgSaved > 0).sort((a, b) => b.annualKgSaved - a.annualKgSaved);
  const topRec = elecRecs[0] || null;
  const lifeRec = m.resolvedRecs.find(r => r.kind === "life") || null;

  if (q.includes("light") || q.includes("window") || q.includes("daylight") || q.includes("sun") || q.includes("lamp") || q.includes("ceiling")) {
    if (!lighting) return "No ceiling lighting analysis is available for this photo yet.";
    if (lighting.lightsOn && lighting.annualKgSaved > 0) {
      const appliedTxt = lightRec && lightRec.applied
        ? "already applied to your Final Action Plan"
        : "ready to apply — click Apply on the lighting card below";
      return `Yes — my photo check shows <strong>${escapeHtml(lighting.fixtures)} are ON</strong> while <strong>${lighting.windowDaylight === "bright" ? "bright natural daylight" : "usable window light"}</strong> is already available. Turning them off for ${lighting.daylightHours} h/day saves <strong>−${fmt(lighting.annualKgSaved)} kgCO₂e/yr</strong> (${appliedTxt}).`;
    }
    return `${escapeHtml(lighting.finding)} No lighting reduction is needed right now.`;
  }

  if (q.includes("cpu") || q.includes("keyboard") || q.includes("mouse") || q.includes("mice") || q.includes("peripheral")) {
    const subset = m.included.filter(it => ["cpu", "keyboard", "mouse"].includes(it.classKey));
    if (!subset.length) return "No separate desktop CPUs, keyboards, or mice were detected in this photo.";
    const parts = subset.map(it => {
      const kg = Math.round(((it.qty * it.watts * it.hoursPerDay * WORKDAYS_PER_YEAR) / 1000) * GRID_FACTOR);
      return `<strong>${escapeHtml(it.name)} (×${it.qty})</strong>: ${fmt(kg)} kgCO₂e/yr use, ${fmt(it.qty * it.embodiedPerUnit)} kgCO₂e build`;
    }).join(" · ");
    return `Detected workstation hardware & peripherals — ${parts}.`;
  }

  if (!m.included.length) {
    return "No confirmed items are counted yet. Confirm at least one group in Step 2 so I can analyze exact room numbers.";
  }

  if (q.includes("most electric") || q.includes("most power") || q.includes("biggest user") || (q.includes("top") && q.includes("item"))) {
    if (!topUse) return "None of the currently confirmed items draw active electricity (0 kgCO₂e/yr).";
    const share = m.yearlyUseKg > 0 ? Math.round((topUse.kg / m.yearlyUseKg) * 100) : 0;
    const others = powered.slice(1, 3).map(p => `${p.name} (${fmt(p.kg)} kgCO₂e/yr)`).join(", ");
    return `<strong>${escapeHtml(topUse.name)} (×${topUse.qty})</strong> drive the largest share of electricity at <strong>${fmt(topUse.kg)} kgCO₂e/yr</strong> (${share}% of the room’s ${fmt(m.yearlyUseKg)} kgCO₂e/yr, running ${topUse.watts} W × ${topUse.hoursPerDay} h/day).${others ? ` Next: ${escapeHtml(others)}.` : ""}`;
  }

  if (q.includes("manufactur") || q.includes("embodied") || q.includes("build") || q.includes("high") || q.includes("upfront")) {
    const yrs = m.yearsEquivalent.toFixed(1);
    const lead = topBuild
      ? `<strong>${escapeHtml(topBuild.name)} (×${topBuild.qty})</strong> account for <strong>${fmt(topBuild.buildKg)} kgCO₂e</strong> (${Math.round((topBuild.buildKg / Math.max(1, m.manufacturingKg)) * 100)}% of total build carbon).`
      : "";
    return `Manufacturing this room’s equipment emitted <strong>${fmt(m.manufacturingKg)} kgCO₂e</strong> upfront — equal to <strong>${yrs} years</strong> of room electricity. ${lead} ${lifeRec ? `Applying <strong>${escapeHtml(lifeRec.title)}</strong> defers replacement manufacturing.` : ""}`;
  }

  if (q.includes("single action") || q.includes("saves the most") || q.includes("best action") || q.includes("recommend")) {
    if (!topRec) return "No operational savings actions are available for the current inventory.";
    const status = topRec.applied ? "already applied to your plan" : "not applied yet — click Apply below to add it";
    return `<strong>${escapeHtml(topRec.title)}</strong> is your #1 operational win, cutting <strong>−${fmt(topRec.annualKgSaved)} kgCO₂e/yr</strong> (${status}). Pair it with <strong>${lifeRec ? escapeHtml(lifeRec.title) : "hardware lifespan extension"}</strong> to avoid new manufacturing emissions too.`;
  }

  if (q.includes("50%") || q.includes("half") || q.includes("cut") || q.includes("target") || q.includes("reduce")) {
    const totalPotential = elecRecs.reduce((s, r) => s + r.annualKgSaved, 0);
    const potPct = m.yearlyUseKg > 0 ? Math.min(95, Math.round((totalPotential / m.yearlyUseKg) * 100)) : 0;
    const target50 = Math.round(m.yearlyUseKg * 0.5);
    const gap = Math.max(0, target50 - totalPotential);
    return `Applying all operational & daylight actions below saves <strong>−${fmt(totalPotential)} kgCO₂e/yr (−${potPct}%)</strong>. ${gap > 0 ? `To reach a full 50% cut (${fmt(target50)} kgCO₂e/yr), also trim daily active runtime by ~1–2 hours/day in Step 2 (saving an extra ~${fmt(gap)} kgCO₂e/yr).` : "You already reach or exceed the 50% electricity reduction target with these actions applied."}`;
  }

  const pendingNote = pendingFlag ? " Note: 1 low-confidence item is still pending in Step 2." : "";
  return `For <strong>${escapeHtml(filename)}</strong>, yearly electricity is <strong>${fmt(m.yearlyUseKg)} kgCO₂e/yr</strong> (${fmt(Math.round(m.yearlyKwh))} kWh/yr) and one-time manufacturing is <strong>${fmt(m.manufacturingKg)} kgCO₂e</strong> (${m.yearsEquivalent.toFixed(1)} yrs equivalent). Your current plan saves <strong>−${fmt(m.savedYearlyKg)} kgCO₂e/yr (−${m.savedPct}%)</strong>.${pendingNote}`;
}

/* =====================================================================
   PUBLIC MOCK SERVICE METHODS (mirrors `js/api.js` contract 1:1)
   ===================================================================== */
export function getInitialSampleAudit() {
  return buildDemoSessionPayload("lab");
}

export async function mockDetectRoom(file) {
  const matchedDemo = matchUploadedDemo(file);

  const probeImage = () => new Promise(resolve => {
    if (typeof Image === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) {
      resolve({ aspect: 1.5, img: null, w: 1280, h: 720 });
      return;
    }
    const tmpUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || 1280;
      const h = img.naturalHeight || 720;
      URL.revokeObjectURL(tmpUrl);
      resolve({ aspect: h > 0 ? w / h : 1.5, img, w, h });
    };
    img.onerror = () => {
      URL.revokeObjectURL(tmpUrl);
      resolve({ aspect: 1.5, img: null, w: 1280, h: 720 });
    };
    img.src = tmpUrl;
  });

  const [{ aspect, img, w, h }] = await Promise.all([probeImage(), delay(480)]);

  if (matchedDemo) {
    return buildDemoSessionPayload(matchedDemo.id, file.name || matchedDemo.filename);
  }
  return buildRandomSessionPayload(
    file.name || "Uploaded_Room.jpg",
    typeof file.size === "number" ? file.size : 102400,
    aspect,
    img,
    w,
    h
  );
}

export async function mockVerifyAudit(auditId, verifiedItems) {
  const existing = mockAuditStore.get(auditId);
  if (existing) existing.detections = verifiedItems;
  const pendingFlags = (verifiedItems || []).filter(i => (i.flag_status || i.flagStatus) === "pending").length;
  return {
    audit_id: auditId,
    verified_count: includedFromSerialized(verifiedItems).reduce((s, i) => s + Number(i.qty || 0), 0),
    pending_flags: pendingFlags,
    items: verifiedItems
  };
}

export async function mockCalculateCarbon(auditId, items) {
  const calc = buildCalculationResponse(auditId, items);
  const existing = mockAuditStore.get(auditId);
  if (existing) existing.calculation = calc;
  return calc;
}

export async function mockSaveActionPlan(auditId, selectedActions, currentItems = []) {
  const existing = mockAuditStore.get(auditId);
  const items = currentItems.length ? currentItems : (existing ? existing.detections : []);
  const plan = buildActionPlanResponse(auditId, items, selectedActions);
  if (existing) {
    existing.recommendations = selectedActions;
    existing.action_plan = plan;
  }
  return plan;
}

export async function mockAskAssistant(auditId, question, context) {
  await delay(280);
  const replyHtml = generateMockAiReply(question, context);
  return {
    audit_id: auditId,
    reply_html: replyHtml,
    reply_text: replyHtml.replace(/<[^>]+>/g, "")
  };
}
