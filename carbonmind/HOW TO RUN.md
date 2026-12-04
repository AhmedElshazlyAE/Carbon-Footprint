IN 2 SEPERATED TERMINALS, RUN THE FOLLOWING COMMANDS:

backend:
\backend C:\Users\Ahmed\anaconda3\envs\tf_cpu\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000

frontend:
python -m http.server 5173 --directory frontend
