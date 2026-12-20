ONE-CLICK START (Windows): double-click START_CARBONMIND.bat
  - first run creates backend\.venv and installs packages (a few minutes)
  - opens the backend + frontend windows and the browser at http://localhost:5173
  - stop with STOP_CARBONMIND.bat (or close the two windows)
  - does NOT start Ollama / llm-gateway: start those on your PC yourself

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
