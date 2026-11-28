# CarbonMind REST API Contract (`v1`)

This document specifies every HTTP endpoint, request/response JSON schema, field unit, bounding-box coordinate space, and CORS header expected by `frontend/js/api.js`.

When `USE_MOCK_API` is flipped from `true` to `false` in `frontend/js/config.js`, the UI sends live `fetch()` requests to `API_BASE_URL` (default: `http://localhost:8000/api/v1`) using the exact contract below.

---

## 1. Base URL, Timeouts & CORS Requirements

- **Default Base URL:** `http://localhost:8000/api/v1` (configured in `frontend/js/config.js` via `API_BASE_URL`)
- **Client Timeout:** `60,000 ms` (`API_TIMEOUT_MS` in `frontend/js/config.js` — sized for cold-start CV + LLM inference)
- **Required CORS Headers** (for local static frontend on e.g. `http://localhost:5173` or `http://127.0.0.1:5173`):
  ```http
  Access-Control-Allow-Origin: http://localhost:5173
  Access-Control-Allow-Methods: GET, POST, PUT, OPTIONS
  Access-Control-Allow-Headers: Content-Type, Authorization
  ```
- **FastAPI CORS Snippet:**
  ```python
  from fastapi.middleware.cors import CORSMiddleware

  app.add_middleware(
      CORSMiddleware,
      allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
      allow_methods=["GET", "POST", "PUT", "OPTIONS"],
      allow_headers=["Content-Type", "Authorization"],
  )
  ```
- **Error Envelope (4xx / 5xx):**
  Return `Content-Type: application/json` with a `detail`, `message`, or `error` string. The UI displays this message in a dismissible/retryable alert banner at the top of the active stage:
  ```json
  {
    "detail": "Unsupported image format. Upload a JPEG, PNG, or WebP room photo."
  }
  ```

---

## 2. Domain Constants, Units & Equipment Classes

| Constant | Default Value | Unit | Notes |
| --- | --- | --- | --- |
| `grid_factor_kg_per_kwh` | `0.45` | `kgCO₂e / kWh` | Egypt national electricity grid factor |
| `workdays_per_year` | `250` | `days / yr` | Standard institutional/academic operating year |
| `flag_threshold` | `0.70` | score `[0.0–1.0]` | Detections `< 0.70` must have `"flagged": true` and `"flag_status": "pending"` |

### Supported `class_key` Values & Reference Specs

| `class_key` | Display Plural | Category | Default `watts` (`W`) | Default `hours_per_day` (`h/day`) | Default `embodied_per_unit_kg` (`kgCO₂e`) |
| --- | --- | --- | ---: | ---: | ---: |
| `monitor` | `Monitors` | `Displays` | `35` | `8` | `280` |
| `cpu` | `Desktop CPUs` | `Workstations` | `95` | `8` | `310` |
| `laptop` | `Laptops` | `Portable IT` | `45` | `6` | `210` |
| `ac` | `AC units` | `Climate control` | `1500` | `6` | `620` |
| `projector` | `Projectors` | `Presentation` | `240` | `3` | `190` |
| `keyboard` | `Keyboards` | `Peripherals` | `2` | `8` | `18` |
| `mouse` | `Mice` | `Peripherals` | `1` | `8` | `9` |
| `chair` | `Chairs` | `Furniture` | `0` | `0` | `45` |

### Strict Ledger Separation Rule
Operational carbon (`kgCO₂e/yr` from electricity) and embodied carbon (`kgCO₂e` one-time manufacturing) **must never be summed into a single headline total** unless multiplied over an explicit multi-year horizon in Stage 3 (`forecast_years`). Unconfirmed flagged detections (`flag_status: "pending"`) and excluded detections (`flag_status: "rejected"`) **must be omitted** from both ledgers until confirmed by the user.

---

## 3. Bounding-Box Coordinate System (`400 × 220` ViewBox)

Stage 1 (`Spot & Count`) and Stage 2 (`Human Check` crop preview) render room photos inside a `400 × 220` SVG coordinate space (`aspect-ratio: 400 / 220` with `object-fit: cover` / `xMidYMid slice` center-cropping).

To convert raw pixel bounding boxes `(x_px, y_px, w_px, h_px)` on an uploaded image of size `(img_w, img_h)` into exact `400 × 220` coordinates aligned with `object-fit: cover`:

```python
scale = max(400.0 / img_w, 220.0 / img_h)
offset_x = (img_w * scale - 400.0) / 2.0
offset_y = (img_h * scale - 220.0) / 2.0

box = {
    "x": round(x_px * scale - offset_x, 1),
    "y": round(y_px * scale - offset_y, 1),
    "w": round(w_px * scale, 1),
    "h": round(h_px * scale, 1),
    "conf": round(float(confidence), 2),
    "label_pos": "tl"  # "tl" | "bl" | "tr" | "tli" | null (null hides floating tag to avoid clutter)
}
```

- **`label_pos` values:**
  - `"tl"` — pill anchored above top-left corner of box
  - `"bl"` — pill anchored at bottom-left corner of box
  - `"tr"` — pill anchored above top-right corner of box (use when `x > 300`)
  - `"tli"` — pill inside top-left corner (use when `y < 14`)
  - `null` — box is drawn and hoverable, without a permanent floating text pill (recommended for dense clusters)
- **Flexible CV Input Coordinates:** `frontend/js/state.js` also auto-normalizes raw pixel coordinates (`"coord_space": "pixels"` or `{x1, y1, x2, y2}`) and `[0..1]` normalized coordinates (`"coord_space": "normalized"`) using `image.width` and `image.height`, and maps common YOLO/COCO class aliases (`tv` → `monitor`, `pc`/`desktop` → `cpu`, `notebook` → `laptop`, `air_conditioner` → `ac`, `office_chair` → `chair`).

---

## 4. Endpoints

### 4.1 `GET /audits/sample` — Initial Sample Room Session
Called once on page load (`fetchInitialAudit()`) when `USE_MOCK_API = false` so the workspace opens with a pre-populated sample audit before the user uploads a photo. Returns the exact same JSON schema as `POST /audits/detect` below.

---

### 4.2 `POST /audits/detect` — `detectRoom(file)`
Runs equipment object detection + ceiling/window daylight analysis on an uploaded or camera-captured room photo.

- **Request:** `multipart/form-data`
  - Form field `image`: binary image file (`image/jpeg`, `image/png`, `image/webp`)
- **Response (`200 OK`, `application/json`):**
```json
{
  "audit_id": "aud_9f31c8a2",
  "filename": "Seminar_Room_03.jpg",
  "photo_alt": "Modern university seminar room with wall-mounted AC, ceiling projector, laptops, and rolling chairs",
  "object_pos": "50% 50%",
  "svg_par": "xMidYMid slice",
  "image": {
    "width": 1376,
    "height": 768,
    "coord_space": { "width": 400, "height": 220 }
  },
  "detections": [
    {
      "id": "ac-units",
      "class_key": "ac",
      "name": "AC units",
      "category": "Climate control",
      "qty": 1,
      "original_qty": 1,
      "watts": 1500,
      "hours_per_day": 6,
      "embodied_per_unit_kg": 620,
      "confidence": 0.95,
      "flagged": false,
      "flag_status": "none",
      "merged_into_id": null,
      "boxes": [
        { "x": 63, "y": 41, "w": 61, "h": 26, "conf": 0.95, "label_pos": "bl" }
      ]
    },
    {
      "id": "laptops",
      "class_key": "laptop",
      "name": "Laptops",
      "category": "Portable IT",
      "qty": 4,
      "original_qty": 4,
      "watts": 45,
      "hours_per_day": 6,
      "embodied_per_unit_kg": 210,
      "confidence": 0.93,
      "flagged": false,
      "flag_status": "none",
      "merged_into_id": null,
      "boxes": [
        { "x": 238, "y": 146, "w": 44, "h": 30, "conf": 0.96, "label_pos": "bl" },
        { "x": 293, "y": 134, "w": 34, "h": 21, "conf": 0.93, "label_pos": "tr" },
        { "x": 85, "y": 136, "w": 34, "h": 18, "conf": 0.94, "label_pos": "tl" },
        { "x": 159, "y": 131, "w": 26, "h": 14, "conf": 0.90, "label_pos": null }
      ]
    },
    {
      "id": "flagged-laptop",
      "class_key": "laptop",
      "name": "Laptop?",
      "category": "Low score · check",
      "qty": 1,
      "original_qty": 1,
      "watts": 45,
      "hours_per_day": 6,
      "embodied_per_unit_kg": 210,
      "confidence": 0.64,
      "flagged": true,
      "flag_status": "pending",
      "merged_into_id": null,
      "boxes": [
        { "x": 201, "y": 127, "w": 20, "h": 12, "conf": 0.64, "label_pos": "tl" }
      ]
    }
  ],
  "lighting": {
    "lights_on": true,
    "window_daylight": "bright",
    "fixtures": "6 ceiling LED spotlights",
    "watts": 216,
    "daylight_hours": 6,
    "annual_kg_saved": 146,
    "finding": "Ceiling LED spotlights are switched ON while bright sunlight is flooding the seminar room through the floor-to-ceiling windows.",
    "action_title": "Turn off ceiling lights in daylight",
    "action_desc": "Switch off 6 overhead LED spotlights during bright window hours (6 h/day)"
  },
  "recommendations": [
    {
      "id": "ac-setpoint",
      "rank": 1,
      "kind": "use",
      "target_class": "ac",
      "rate": 0.22,
      "fixed_kg": 0,
      "title": "AC +2°C & off-hours setback",
      "desc": "Raise cooling setpoint by 2°C and turn off outside occupied hours",
      "applied": true,
      "dismissed": false
    },
    {
      "id": "daylight-lights",
      "rank": 2,
      "kind": "light",
      "target_class": "light",
      "rate": 0,
      "fixed_kg": 146,
      "title": "Turn off ceiling lights in daylight",
      "desc": "Switch off 6 overhead LED spotlights during bright window hours (6 h/day)",
      "applied": false,
      "dismissed": false
    },
    {
      "id": "extend-life",
      "rank": 3,
      "kind": "life",
      "target_class": "none",
      "rate": 0,
      "fixed_kg": 0,
      "title": "Keep laptops +2 yr",
      "desc": "Extends equipment lifespan and avoids new manufacturing carbon",
      "avoids_build_label": "Avoids new build",
      "applied": false,
      "dismissed": false
    },
    {
      "id": "autosleep-sec",
      "rank": 4,
      "kind": "strip",
      "target_class": "screens",
      "rate": 0.35,
      "fixed_kg": 0,
      "title": "Auto-sleep 10 min",
      "desc": "Put idle screens to sleep automatically after 10 minutes",
      "applied": true,
      "dismissed": false
    }
  ]
}
```

---

### 4.3 `PUT /audits/{audit_id}/verify` — `verifyAudit(auditId, verifiedItems)`
Persists user confirmation/rejection of flagged low-confidence items and manual adjustments to item counts (`qty`) or active hours (`hours_per_day`) in Stage 2 (`Human Check`).

- **Request (`application/json`):**
```json
{
  "items": [
    {
      "id": "ac-units",
      "class_key": "ac",
      "name": "AC units",
      "qty": 1,
      "watts": 1500,
      "hours_per_day": 6,
      "embodied_per_unit_kg": 620,
      "flagged": false,
      "flag_status": "none",
      "merged_into_id": null
    },
    {
      "id": "laptops",
      "class_key": "laptop",
      "name": "Laptops",
      "qty": 5,
      "watts": 45,
      "hours_per_day": 6,
      "embodied_per_unit_kg": 210,
      "flagged": false,
      "flag_status": "none",
      "merged_into_id": null
    },
    {
      "id": "flagged-laptop",
      "class_key": "laptop",
      "name": "Laptop?",
      "qty": 0,
      "watts": 45,
      "hours_per_day": 6,
      "embodied_per_unit_kg": 210,
      "flagged": true,
      "flag_status": "confirmed",
      "merged_into_id": "laptops"
    }
  ]
}
```
- **Response (`200 OK`, `application/json`):**
```json
{
  "audit_id": "aud_9f31c8a2",
  "verified_count": 6,
  "pending_flags": 0,
  "items": [ /* echoed or server-normalized items array */ ]
}
```

---

### 4.4 `POST /audits/{audit_id}/calculate` — `calculateCarbon(auditId, items, forecastYears)`
Calculates separated operational (`kgCO₂e/yr`) and embodied (`kgCO₂e` one-time manufacturing) ledgers for all confirmed, non-merged items (`flag_status` not in `["pending", "rejected"]` and `merged_into_id == null`).

- **Formulas:**
  - `item_yearly_kwh = (qty * watts * hours_per_day * 250) / 1000`
  - `yearly_kg_co2e = round(sum(item_yearly_kwh) * 0.45)`
  - `embodied_total_kg_co2e = sum(qty * embodied_per_unit_kg)`
  - `years_equivalent = round(embodied_total_kg_co2e / yearly_kg_co2e, 1)`

- **Request (`application/json`):**
```json
{
  "items": [ /* same item schema as PUT /verify */ ],
  "forecast_years": 1
}
```
- **Response (`200 OK`, `application/json`):**
```json
{
  "audit_id": "aud_9f31c8a2",
  "grid_factor_kg_per_kwh": 0.45,
  "workdays_per_year": 250,
  "operational": {
    "yearly_kwh": 2655,
    "yearly_kg_co2e": 1195,
    "daily_kg_co2e": 4.78,
    "formula": "(1.500 kW × 1,500 h × 1 + 0.240 kW × 750 h × 1 + 0.045 kW × 1,500 h × 5) × 0.45 = 1,195 kgCO₂e",
    "by_class_kg_co2e": {
      "ac": 1013,
      "projector": 81,
      "laptop": 152
    }
  },
  "embodied": {
    "total_kg_co2e": 2175,
    "formula": "(1 × 620) + (1 × 190) + (5 × 210) + (7 × 45) = 2,175 kgCO₂e",
    "years_equivalent": 1.8,
    "lca_breakdown": [
      { "class_key": "ac", "name": "AC units", "qty": 1, "kg_co2e": 620 },
      { "class_key": "projector", "name": "Projectors", "qty": 1, "kg_co2e": 190 },
      { "class_key": "laptop", "name": "Laptops", "qty": 5, "kg_co2e": 1050 },
      { "class_key": "chair", "name": "Chairs", "qty": 7, "kg_co2e": 315 }
    ]
  },
  "assistant_explanation": "Manufacturing this room’s equipment equals 1.8 years of electricity (2,175 kgCO₂e upfront vs. 1,195 kgCO₂e/yr operational)."
}
```

---

### 4.5 `PUT /audits/{audit_id}/action-plan` — `saveActionPlan(auditId, selectedActions)`
Persists applied and dismissed recommendations in Stage 4 (`Take Action`) and returns updated annual savings totals and ISO-8601 timestamp.

- **Request (`application/json`):**
```json
{
  "actions": [
    {
      "id": "ac-setpoint",
      "rank": 1,
      "kind": "use",
      "title": "AC +2°C & off-hours setback",
      "target_class": "ac",
      "rate": 0.22,
      "fixed_kg": 0,
      "applied": true,
      "dismissed": false
    },
    {
      "id": "daylight-lights",
      "rank": 2,
      "kind": "light",
      "title": "Turn off ceiling lights in daylight",
      "target_class": "light",
      "rate": 0,
      "fixed_kg": 146,
      "applied": true,
      "dismissed": false
    }
  ]
}
```
- **Response (`200 OK`, `application/json`):**
```json
{
  "audit_id": "aud_9f31c8a2",
  "saved_yearly_kg_co2e": 369,
  "saved_pct": 31,
  "baseline_yearly_kg_co2e": 1195,
  "target_yearly_kg_co2e": 826,
  "defers_embodied_kg_co2e": 0,
  "applied_actions": [
    { "id": "ac-setpoint", "title": "AC +2°C & off-hours setback", "kind": "use", "annual_kg_saved": 223 },
    { "id": "daylight-lights", "title": "Turn off ceiling lights in daylight", "kind": "light", "annual_kg_saved": 146 }
  ],
  "updated_at": "2026-11-29T00:30:00.000Z"
}
```

---

### 4.6 `POST /audits/{audit_id}/assistant` — `askAssistant(auditId, question, context)`
Powers the interactive **Gemma · AI Assistant** conversation in Stage 4 (`Take Action`). Sends full grounded room context and prior chat turns so both stateful and stateless LLM endpoints work out of the box.

- **Request (`application/json`):**
```json
{
  "question": "Should we turn off the lights?",
  "filename": "Lab_Room_01.jpg",
  "history": [
    { "role": "user", "content": "Which item uses the most electricity?" },
    { "role": "assistant", "content": "Monitors (×19) drive the largest share at 599 kgCO₂e/yr." }
  ],
  "metrics": {
    "yearly_use_kg_co2e": 1046,
    "yearly_kwh": 2324,
    "daily_kg_co2e": 4.18,
    "manufacturing_kg_co2e": 7518,
    "years_equivalent": 7.2,
    "saved_yearly_kg_co2e": 474,
    "saved_pct": 45
  },
  "items": [ /* confirmed room inventory */ ],
  "lighting": { /* ceiling light & window daylight analysis */ },
  "recommendations": [ /* ranked actions with annual_kg_saved & applied status */ ]
}
```
- **Response (`200 OK`, `application/json`):**
  - Return `reply_text` (plain text or Markdown `**bold**` — the UI safely escapes HTML and renders `**bold**` as `<strong>`) or `reply_html`:
```json
{
  "audit_id": "aud_sample_lab_01",
  "reply_text": "Yes — photo check shows **8 recessed ceiling LED panels are ON** while **bright natural daylight** is already available. Turning them off for 6 h/day saves **−216 kgCO₂e/yr**."
}
```
