# CarbonMind LLM Gateway: use your home PC's Gemma from any laptop

```
 Laptop (college)                        Your PC (home)
 ┌───────────────────────┐   HTTPS +   ┌──────────────────────────────────────────┐
 │ browser → CarbonMind  │   API key   │ ngrok → gateway (checks key) → Ollama    │
 │ backend (.env points  │ ──────────▶ │         nginx :8080           gemma4:12b │
 │ at your ngrok URL)    │             │                                          │
 └───────────────────────┘             └──────────────────────────────────────────┘
```

- **gateway**: nginx that rejects requests without `Authorization: Bearer <your key>` and only
  allows what CarbonMind needs (`/api/chat`, `/api/tags`, `/api/show`). Pulling, deleting or
  creating models is blocked, even with the key.
- **ngrok**: gives the gateway a permanent public HTTPS URL. Your router needs no port forwarding.
- Ollama itself is unchanged.

Your PC must be **on, awake, with Docker running** whenever the app is used. If it isn't, the
app still works but uses its built-in answers instead of Gemma.

---

## Part A: Your PC (one time)

### A1. Create a free ngrok account
1. Sign up at https://ngrok.com.
2. Copy your **authtoken**: https://dashboard.ngrok.com/get-started/your-authtoken
3. *(Optional)* Your account has one free permanent domain (see https://dashboard.ngrok.com/domains),
   like `something-something.ngrok-free.dev`. If `NGROK_DOMAIN` is left blank, ngrok uses it
   automatically. Find it with `docker compose logs ngrok` (`started tunnel ... url=`).

### A2. Fill in `llm-gateway/.env`
`.env` is git-ignored. If it doesn't exist yet, copy `.env.example` to `.env`.

```env
LLM_GATEWAY_API_KEY=<48 random hex characters>
NGROK_AUTHTOKEN=<your authtoken>
NGROK_DOMAIN=<optional: your domain, without https://>
```

Generate a key in PowerShell if you need one:
```powershell
-join ((1..48) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) })
```

### A3. Start it
Ollama must already be running (`ollama` container, port 11434). Then, in WSL or PowerShell, from this folder:

```bash
docker compose up -d
docker compose ps        # gateway and ngrok should both be "Up"
```

Both containers have `restart: unless-stopped`, so they come back by themselves when Docker
Desktop starts. In Docker Desktop settings, turn on **Start Docker Desktop when you sign in**.

### A4. Check it from the PC
```powershell
$key = (Select-String '^LLM_GATEWAY_API_KEY=' .env).Line.Split('=')[1]
Invoke-RestMethod https://<your-domain>/api/tags -Headers @{ Authorization = "Bearer $key" } | % { $_.models.name }
```
`gemma4:12b` should be listed. Without the header you get `401`.

### Keep the PC reachable
- Windows **Settings → System → Power → Screen and sleep**: set "When plugged in, put my device to sleep after" to **Never** (the screen can still turn off).
- Make sure Docker Desktop and the `ollama` container are running before you leave.

---

## Part B: Any laptop (one time)

1. Install Python 3.11 (tick "Add python.exe to PATH").
2. Copy the project folder from the PC (or clone the repo). `START_CARBONMIND.bat` rebuilds the
   Python environment for the laptop automatically.
3. In `carbonmind/backend/.env` (on the PC, so the same file works everywhere) set:

```env
LLM_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_REMOTE_URL=https://<your-domain>
OLLAMA_API_KEY=<the same key as LLM_GATEWAY_API_KEY on your PC>
OLLAMA_MODEL=gemma4:12b
LLM_TIMEOUT_SECONDS=180
DETECTOR_BACKEND=mock
```

   `OLLAMA_BASE_URL` is tried first (works on the PC); when it does not answer, the backend
   uses `OLLAMA_REMOTE_URL` with the key (works on any laptop). So you can copy the whole
   project folder, `.env` included, from the PC to a laptop without editing anything.

4. Run the backend and frontend exactly as in `../RUN_WITH_LOCAL_LLM.md` step 3. The backend log should say:
   `llm=ollama (gemma4:12b, live=True)`. The START window shows which URL is in use.

> Bring the key to the laptop privately (a password manager, or type it in). Never commit it
> or post it in a group chat: anyone with the key can use your GPU.

---

## Everyday use

| Task | Command (in this folder on your PC) |
|------|--------------------------------------|
| Start | `docker compose up -d` |
| Stop (go offline) | `docker compose down` |
| See status | `docker compose ps` |
| Gateway logs | `docker compose logs -f gateway` |
| See your public URL | `docker compose logs ngrok` (look for `started tunnel ... url=`) |
| Change the key | edit `LLM_GATEWAY_API_KEY` in `.env`, run `docker compose up -d --force-recreate gateway`, then update every laptop's `OLLAMA_API_KEY` |

## Troubleshooting

| Symptom on the laptop | Cause / fix |
|-----------------------|-------------|
| `rejected the API key` in the backend log | `OLLAMA_API_KEY` on the laptop doesn't match `LLM_GATEWAY_API_KEY` on the PC |
| `Ollama server unreachable` / `ERR_NGROK_3200` | PC off or asleep, Docker not running, or the ngrok container is down (`docker compose ps` on the PC) |
| `502 Bad Gateway` | Gateway is up but Ollama isn't: start the `ollama` container on the PC |
| First answer very slow / timeout | Gemma is loading on the PC's GPU. Raise `LLM_TIMEOUT_SECONDS` on the laptop |
| ngrok container keeps restarting | Wrong `NGROK_AUTHTOKEN` or `NGROK_DOMAIN` in `.env` (`docker compose logs ngrok`) |

ngrok's free plan has monthly usage limits (see ngrok's pricing page). CarbonMind sends small
compressed photos and short replies, so a normal project or demo stays well within them.
