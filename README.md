# CarbonMind

**Calculate your room’s carbon footprint from a single photo.**

CarbonMind is a room-level carbon auditing web application calibrated for the Egypt electricity grid (`0.45 kgCO₂e/kWh`, `250 workdays/yr`). From one uploaded or camera-captured room photo, it:

1. **Spots & counts equipment** (`Monitors`, `Desktop CPUs`, `Laptops`, `AC units`, `Projectors`, `Keyboards`, `Mice`, and `Chairs`) with interactive per-item bounding boxes and category filters.
2. **Enforces a human check** on uncertain detections (`confidence < 0.70`) and lets reviewers adjust counts and active hours/day.
3. **Calculates separated carbon ledgers** — keeping recurring annual electricity (`kgCO₂e/yr`) strictly separate from one-time manufacturing carbon (`kgCO₂e`), with an interactive 1–10 year forecast horizon and organic footprint breakdown graphic.
4. **Builds a Final Action Plan** — combining photo ceiling-light & window-daylight analysis, an interactive **Gemma · AI Assistant**, and ranked carbon-saving actions.

---

## Project Structure

```text
carbonmind/
├── README.md                        # Project overview, local run steps, and backend handoff guide
├── .gitignore                       # Covers Python/Node/.venv/.env/model weights/OS/IDE files
├── docs/
│   └── API_CONTRACT.md              # Exact REST endpoints, JSON schemas, units & CORS headers
├── backend/
│   ├── README.md                    # CV & LLM integration guide + local FastAPI run steps
│   ├── requirements.txt             # FastAPI + Pillow + optional Ultralytics YOLO & Google GenAI
│   ├── .env.example                 # CV_WEIGHTS_PATH, GEMINI_API_KEY, LLM_MODEL, CORS_ORIGINS
│   └── app/
│       ├── main.py                  # FastAPI server + CORS + /api/v1 routes
│       ├── schemas.py               # Pydantic request/response contracts
│       ├── cv_detector.py           # Plug-and-play CV model hook + 400×220 box projection
│       ├── llm_assistant.py         # Plug-and-play VLM lighting check + grounded Gemma/Gemini/Ollama chat
│       └── calculator.py            # Separated operational & embodied carbon math
└── frontend/
    ├── index.html                   # Clean semantic HTML5 (zero inline CSS/JS)
    ├── assets/
    │   ├── hero-cover.jpg           # Hero laboratory cover image
    │   └── demo-photos/             # 3 calibrated PC-upload demo photos
    │       ├── Lab_Room_01.jpg
    │       ├── Engineering_Lab_02.jpg
    │       └── Seminar_Room_03.jpg
    ├── css/
    │   ├── tokens.css               # Light/dark Botanical Emerald palette, typography & spacing tokens
    │   └── styles.css               # Layout, components, animations & responsive styles
    └── js/
        ├── config.js                # `USE_MOCK_API = true`, `API_BASE_URL`, grid & equipment constants
        ├── api.js                   # Async API client switching between mockService & live `fetch()`
        ├── mockService.js           # Standalone detection, lighting check, carbon math & AI replies
        ├── state.js                 # Centralized reactive app state & ledger helpers
        ├── components/              # Focused ES Module UI renderers
        │   ├── icons.js
        │   ├── hero.js
        │   ├── stageDetect.js
        │   ├── stageVerify.js
        │   ├── stageCalculate.js
        │   ├── stageAction.js
        │   └── footprintSvg.js
        └── main.js                  # App bootstrap, delegated events, camera modal & theme toggle
```

---

## Quick Start (Zero Build Step)

Because the frontend uses native ES Modules (`<script type="module">`), serve `frontend/` over any local static HTTP server (opening via `file://` blocks ES module imports in browsers):

### Option A — Python (built-in)
```bash
cd carbonmind
python -m http.server 5173 --directory frontend
```

### Option B — Node (`npx`)
```bash
cd carbonmind
npx serve frontend -l 5173
```

Then open **`http://localhost:5173`** in your browser.

### Testing Photo Upload & Drag-and-Drop
With `USE_MOCK_API = true` (the default), the app runs 100% standalone:
- Click **Calculate Your Carbon Footprint → Upload photo** (or drag and drop onto Stage 1) and pick any of the 3 calibrated demo images inside `frontend/assets/demo-photos/` (`Lab_Room_01.jpg`, `Engineering_Lab_02.jpg`, `Seminar_Room_03.jpg`) — or upload/capture **any** room photo from your PC or webcam.

---

## Backend Handoff Guide

All UI data interactions already flow through async functions in [`frontend/js/api.js`](./frontend/js/api.js):

- `detectRoom(file)` → `POST /audits/detect` (`multipart/form-data`)
- `verifyAudit(auditId, verifiedItems)` → `PUT /audits/{audit_id}/verify`
- `calculateCarbon(auditId, items, forecastYears)` → `POST /audits/{audit_id}/calculate`
- `saveActionPlan(auditId, selectedActions)` → `PUT /audits/{audit_id}/action-plan`
- `askAssistant(auditId, question, context)` → `POST /audits/{audit_id}/assistant`

To connect a live backend:
1. Implement the endpoints documented in [`docs/API_CONTRACT.md`](./docs/API_CONTRACT.md) (see [`backend/README.md`](./backend/README.md) for the checklist).
2. Open [`frontend/js/config.js`](./frontend/js/config.js) and set:
   ```js
   export const USE_MOCK_API = false;
   export const API_BASE_URL = "http://localhost:8000/api/v1";
   ```
3. Refresh `http://localhost:5173`.
