# CarbonMind Backend (`FastAPI`)

100% free / local-first backend implementing the CarbonMind methodology pipeline:
- **Block 2 (Spot & Count):** Serves `../carbonmind_fusion_team_savedmodel` (`serving_default`: `fusion_image_input` → `fused_boxes`, `fused_classes`, `fused_scores`, `valid_detections`) with a dynamic all-class catalog (`D3` Boavizta + `D5` IPCC EFDB) and `400×220` ViewBox box projection.
- **Block 3 (Human Check Gate):** Confirms/merges/rejects `< 0.70` low-confidence flags, records user count/hours overrides, and logs human feedback for future `D1` retraining.
- **Block 4 (Carbon Engine + Grounded Assistant):** Deterministic Scope 2 (`0.45 kgCO₂e/kWh`, `250 workdays/yr`) & Scope 3 embodied math (`E3`), paired with **Gemini 3 Flash** (`gemini-3-flash-preview`, Google AI Studio **Free Tier**, multimodal room-image + grounded Carbon Engine numbers — cleanly swappable to **Gemma 4** later).
- **Block 5 (Recommend & Action Plan → `D6`):** Ranked operational, daylight lighting, and lifespan-extension actions persisted to **local SQLite** (`$0`) today, with a drop-in **Supabase** repository + SQL migration ready when you create a free Supabase project.

---

## Quick Start (Zero Cost)

1. Copy `.env.example` to `.env`:
   ```powershell
   cd carbonmind\backend
   copy .env.example .env
   ```
2. *(Optional — Free Tier Multimodal Vision & Chat)* Get a free API key at Google AI Studio (no billing account required) and set `GEMINI_API_KEY=...` in `.env`.
   - Leave `GEMINI_API_KEY` blank to run 100% locally using the built-in CV lighting heuristic and deterministic grounded assistant fallback.
3. Install dependencies (recommended inside a virtual environment):
   ```powershell
   pip install -r requirements.txt
   ```
   > **TensorFlow Note:** If serving `carbonmind_fusion_team_savedmodel` locally, use **TensorFlow 2.17** (`pip install "tensorflow==2.17.*"`, which needs `numpy<2` and Python 3.9–3.12). The model was saved with TF 2.17.0; on newer TensorFlow (2.22 tested) one photo takes ~16 minutes on the CPU instead of 2–9 seconds. `SETUP_CARBONMIND.bat` installs 2.17 when you answer Y to "Real CV model?". To test the entire API without TensorFlow loaded, set `DETECTOR_BACKEND=mock` in `.env`.
4. Start the server:
   ```powershell
   uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
   ```
5. Connect the frontend: open `../frontend/js/config.js` and set `USE_MOCK_API = false`.

---

## Plugging In Deferred Components Later

### 1. Your `D1` Model Class Map & Box Convention
Copy `data/class_map.example.json` to `data/class_map.json` and paste your exact `class_id -> class_name` mapping from training. You can also set `box_format` (`"yxyx"`, `"xyxy"`, or `"xywh"`) and `box_coord_scale` (`"auto"`, `"normalized"`, or `"model_px"`) in `class_map.json` or `.env`. All model classes are supported dynamically — no 8-class limit.

### 2. Enabling `D6` Supabase (Free Tier) Later
1. Run `sql/001_init_supabase.sql` in your Supabase SQL Editor and create a private Storage bucket named `room-audits`.
2. Install the SDK: `pip install supabase`.
3. In `.env`, set:
   ```env
   STORAGE_BACKEND=supabase
   SUPABASE_URL=https://<your-project>.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
   ```

### 3. Using a Local Gemma 4 via Ollama
All LLM calls flow through `app/services/llm/base.py` (`BaseLLMProvider`). `OllamaProvider`
(`app/services/llm/ollama_provider.py`) runs the same prompts against a local Ollama server,
including the room photo (vision) and JSON lighting analysis.

1. Run Ollama and pull a multimodal model, e.g. `ollama pull gemma4:12b`.
   If Ollama runs in Docker (also inside WSL2), publish the port: `-p 11434:11434`.
2. Check it is reachable from where the backend runs: `curl http://localhost:11434/api/tags`
3. In `.env`:
   ```env
   LLM_PROVIDER=ollama
   OLLAMA_BASE_URL=http://localhost:11434
   OLLAMA_MODEL=gemma4:12b
   LLM_TIMEOUT_SECONDS=120
   ```
4. Start the backend. `GET /health` should report `llm_provider: "ollama"` and `llm_live: true`.
   If Ollama is unreachable at startup, the app logs a warning and uses the deterministic fallback.

Switch back to Gemini any time with `LLM_PROVIDER=gemini`.

---

## Running Tests
```powershell
cd carbonmind\backend
pytest -v
```
