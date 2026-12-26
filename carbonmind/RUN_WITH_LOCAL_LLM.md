# Running CarbonMind with a Local LLM (Ollama + Gemma 4)

CarbonMind can use a model running on your own PC instead of the Gemini API.
Both AI features use it:

- **Lighting & window check** (stage 5): the room photo is sent to the model, which returns JSON.
- **Room advisor chat** (stage 5): grounded Q&A about the audit, with the room photo attached.

The code lives in `backend/app/services/llm/ollama_provider.py` and is selected with
`LLM_PROVIDER=ollama`. Gemini still works: set `LLM_PROVIDER=gemini` to switch back.

---

## 1. Prerequisites

| What | Notes |
|------|-------|
| Python 3.11 | `python --version` |
| Ollama | Native, or in Docker (also fine inside WSL2) |
| A multimodal model | Tested with `gemma4:12b`. It must support **vision**, since the room photo is sent |

### Ollama in Docker inside WSL2

The container must publish port 11434, so Windows can reach it at `localhost`:

```bash
# inside WSL2
docker run -d --name ollama --gpus all -p 11434:11434 -v ollama:/root/.ollama ollama/ollama
docker exec ollama ollama pull gemma4:12b
```

If you already have the container, check the port with `docker ps`. It should show `0.0.0.0:11434->11434/tcp`.

### Check that Windows can reach Ollama

```powershell
Invoke-RestMethod http://localhost:11434/api/tags | Select-Object -ExpandProperty models | Select-Object name
```

`gemma4:12b` must be in the list.

---

## 2. One-time setup

```powershell
cd carbonmind\backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `backend\.env` and set:

```env
LLM_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=gemma4:12b
LLM_TIMEOUT_SECONDS=120

# Only if you do NOT have the trained detector folder (carbonmind_fusion_team_savedmodel):
DETECTOR_BACKEND=mock
```

`.env` is git-ignored, so your local settings are never committed.

> **About `DETECTOR_BACKEND`:** the trained equipment detector (`carbonmind_fusion_team_savedmodel`)
> is not in the repo. Without it, use `mock`: equipment boxes and counts are sample data,
> while the lighting check, chat and carbon math still run for real.
> With the model folder and TensorFlow installed, use `tf_fusion`.
> `SETUP_CARBONMIND.bat` asks "Real CV model? (Y/N)" and does this for you: Y installs TensorFlow
> into `backend\.venv` and downloads the model; N uses `mock`.

---

## 3. Run it

**One click:** double-click `carbonmind\START_CARBONMIND.bat`. It starts both servers in their own
windows, shows whether the LLM is live, and opens the browser. Stop with `STOP_CARBONMIND.bat`.
On a new laptop, run `SETUP_CARBONMIND.bat` first (START also runs it automatically when the
Python environment is missing or was copied from another PC). None of them start Ollama or the gateway.

**Or by hand, in two terminals:**

**Terminal 1: backend**
```powershell
cd carbonmind\backend
.\.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

You should see:
```
CarbonMind API ready | detector=mock (ready=True) | llm=ollama (gemma4:12b, live=True) | storage=sqlite
```

**Terminal 2: frontend**
```powershell
cd carbonmind
.\backend\.venv\Scripts\python -m http.server 5173 --bind 127.0.0.1 --directory frontend
```

Open **http://localhost:5173**, upload a photo (e.g. from `test_images/`), and go to **05 Take action**.

### Check it is really using Ollama

```powershell
Invoke-RestMethod http://localhost:8000/api/v1/health
```

Expect `llm_provider: ollama`, `llm_model: gemma4:12b`, `llm_live: True`.
Each AI call also logs `HTTP Request: POST http://localhost:11434/api/chat "HTTP/1.1 200 OK"` in the backend terminal.

---

## 4. Settings reference (`backend/.env`)

| Variable | Default | Meaning |
|----------|---------|---------|
| `LLM_PROVIDER` | `gemini` | `ollama`, `gemini`, or `fallback` (no LLM) |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Where Ollama listens (or your gateway's public URL) |
| `OLLAMA_API_KEY` | (blank) | Key for a remote gateway; blank for local Ollama |
| `OLLAMA_REMOTE_URL` | (blank) | Fallback used when `OLLAMA_BASE_URL` does not answer (your home PC's gateway URL), so one `.env` works on the PC and on laptops |
| `OLLAMA_MODEL` | `gemma4:12b` | Any vision-capable model from `ollama list` |
| `OLLAMA_NUM_CTX` | `8192` | Context window (prompt = audit JSON + photo + chat history) |
| `OLLAMA_KEEP_ALIVE` | `30m` | How long the model stays loaded in GPU memory between requests |
| `OLLAMA_THINK` | `false` | Gemma 4 "thinking" mode. Keep it off, or reasoning eats the short reply limit |
| `LLM_TIMEOUT_SECONDS` | `25` | Use 120+ for local models: the first call loads the model |

---

## 5. Troubleshooting

| Symptom | Fix |
|---------|-----|
| Log says `llm=ollama (..., live=False)` / `Ollama server unreachable` | Ollama isn't running or port 11434 isn't published. Run the check in step 1. The app falls back to built-in answers, and you need to restart the backend after fixing it |
| `Ollama model 'gemma4:12b' not found` | `docker exec ollama ollama pull gemma4:12b` (or fix `OLLAMA_MODEL`) |
| First upload is slow (~20 s) | Normal: the model is loading into GPU memory. Later calls take a few seconds |
| Chat replies fall back / timeouts | Raise `LLM_TIMEOUT_SECONDS` (e.g. 180) |
| `ImportError: DLL load failed ... filename or extension is too long` | The project folder path is too long for Windows. Move the project to a shorter path (e.g. `C:\dev\Carbon-Footprint`) |
| `git clone` fails with `Filename too long` | `git config --global core.longpaths true`, then clone again |

---

## 6. Using your home PC's model from another laptop

Run the API-key gateway + ngrok tunnel on the PC that has Ollama, then point the laptop's
`OLLAMA_BASE_URL` at the public URL and set `OLLAMA_API_KEY`.
Full guide: [`llm-gateway/README.md`](llm-gateway/README.md).
