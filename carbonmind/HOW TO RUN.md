IN 2 SEPERATED TERMINALS, RUN THE FOLLOWING COMMANDS:

backend:
python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000

frontend:
carbonmind\backend python -m http.server 5173 --directory frontend
