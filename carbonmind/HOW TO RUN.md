ONE-CLICK SCRIPTS (Windows), in this folder:
  SETUP_CARBONMIND.bat  - builds backend\.venv for THIS computer + installs packages + creates backend\.env
                          (run once on every new laptop; a .venv copied from another PC never works)
                          It asks 2 questions and saves the answers in backend\.env:
                            1. "Real CV model? (Y/N)"
                               Y = installs TensorFlow 2.17 (~400-500 MB, CPU, only into backend\.venv)
                                   + downloads the trained model (153 MB). Nothing is retrained:
                                   the model only RUNS on your photos.
                               N = skips TensorFlow -> MOCK detection (same sample boxes for every photo).
                               It MUST be TensorFlow 2.17 (the version the model was saved with): newer
                               TensorFlow (2.22) takes ~16 minutes per photo, 2.17 takes 2-9 seconds.
                               TensorFlow 2.17 needs Python 3.9 - 3.12 (Python 3.11 works); SETUP checks
                               this first and tells you if your Python is not supported.
                            2. "Paste the API key" for the AI chat on the home PC - asked EVERY time.
                               Enter = keep the saved key (or skip if none: chat uses built-in answers).
                               The home PC address is asked once; after that Enter keeps it.
                               SETUP checks the connection and shows: [OK] connected / [X] key rejected
                               (paste again) / [!] home PC not answering (key saved anyway).
                               Saved automatically in backend\.env (OLLAMA_API_KEY, OLLAMA_REMOTE_URL,
                               LLM_PROVIDER=ollama) - no manual editing. That file never goes to GitHub.
                               Get the key privately from the project owner.
  START_CARBONMIND.bat  - starts backend + frontend, opens http://localhost:5173
                          (runs SETUP automatically if the environment is missing/broken, and
                          follows the saved CV choice: installs TensorFlow / downloads the model if needed)
  STOP_CARBONMIND.bat   - stops both
  None of them start Ollama / llm-gateway: start those on your PC yourself.
  Copying the project to another laptop: do NOT copy backend\.venv (1 GB+ with TensorFlow, and it
  only works on the computer that made it). A copied backend\.env contains the API key: only give
  the folder to people you trust.
  To change the CV choice later: run SETUP again (or set DETECTOR_BACKEND=mock / tf_fusion in backend\.env).

CV MODEL DOWNLOAD (automatic on first run, or manual):
  python backend/download_model.py
  (Downloads carbonmind_fusion_team_savedmodel.zip from GitHub Releases into carbonmind_fusion_team_savedmodel/.
   Also runs automatically when starting uvicorn if AUTO_DOWNLOAD_MODEL=true in backend/.env.)

MANUAL START:

IN 2 SEPERATED TERMINALS, RUN THE FOLLOWING COMMANDS:

backend:
python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000

frontend:
python -m http.server 5173 --directory frontend


cd c:\Users\Ahmed\Desktop\CarbonMindAI\Carbon-Footprint\carbonmind\backend
C:\Users\Ahmed\anaconda3\envs\tf_cpu\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000

cd c:\Users\Ahmed\Desktop\CarbonMindAI\Carbon-Footprint\carbonmind
python -m http.server 5173 --directory frontend

http://localhost:5173

USING A LOCAL LLM (Ollama / Gemma 4) INSTEAD OF GEMINI:
see RUN_WITH_LOCAL_LLM.md
