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
