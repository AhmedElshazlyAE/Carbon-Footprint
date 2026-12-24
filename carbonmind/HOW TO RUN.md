ONE-CLICK SCRIPTS (Windows), in this folder:
  SETUP_CARBONMIND.bat  - builds backend\.venv for THIS computer + installs packages + creates backend\.env
                          + downloads the CV SavedModel from GitHub Releases automatically
                          (run once on every new laptop; a .venv copied from another PC never works)
  START_CARBONMIND.bat  - starts backend + frontend, opens http://localhost:5173
                          (runs SETUP & downloads the CV model automatically if missing)
  STOP_CARBONMIND.bat   - stops both
  None of them start Ollama / llm-gateway: start those on your PC yourself.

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
