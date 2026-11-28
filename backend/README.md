# CarbonMind Backend (CV Detection + LLM Advisor)

This FastAPI workspace implements every REST endpoint expected by `../frontend/js/api.js` (documented in [`../docs/API_CONTRACT.md`](../docs/API_CONTRACT.md)), with clean, isolated integration modules for the **Computer Vision (CV) detector** and the **LLM / Vision-LLM advisor**.

---

## Where to Plug In the CV Model & LLM

| Capability | File | Function / Hook |
| --- | --- | --- |
| **CV Equipment Detector** (YOLO / ONNX / PyTorch) | [`app/cv_detector.py`](./app/cv_detector.py) | Drop trained weights at `CV_WEIGHTS_PATH` (`./weights/best.pt`) and install `ultralytics`, **or** replace `predict_raw_boxes(image)` with custom inference returning `[{"label", "conf", "xyxy"}]`. Box projection to `400 × 220`, class-alias mapping, grouping, and `< 0.70` human-gate flagging are already built in. |
| **Photo Lighting & Window Daylight VLM** | [`app/llm_assistant.py`](./app/llm_assistant.py) | `analyze_room_lighting(image_bytes)` — automatically calls Gemini Vision (`google-genai`) when `GEMINI_API_KEY` is set, with a Pillow ceiling/window luminance fallback when unset. |
| **Grounded Stage 4 AI Assistant** (Gemma / Gemini / Ollama) | [`app/llm_assistant.py`](./app/llm_assistant.py) | `generate_assistant_reply(audit_id, req)` — builds a system prompt strictly grounded in the room's separated operational (`kgCO₂e/yr`) & manufacturing (`kgCO₂e` once) ledgers. Supports `LLM_PROVIDER=gemini` (`gemma-3-27b-it`) or `LLM_PROVIDER=ollama` (`gemma3:4b`). |
| **Deterministic Carbon Math & Action Plan** | [`app/calculator.py`](./app/calculator.py) | `calculate_ledgers`, `build_recommendations`, `compute_action_plan` (`0.45 kgCO₂e/kWh`, `250 days/yr`). |

---

## Local Backend Run Steps

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
# Edit .env to set CV_WEIGHTS_PATH and GEMINI_API_KEY (or OLLAMA_BASE_URL)

uvicorn app.main:app --reload --port 8000
```

Then connect the frontend by editing `../frontend/js/config.js`:

```js
export const USE_MOCK_API = false;
export const API_BASE_URL = "http://localhost:8000/api/v1";
```
