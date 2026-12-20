@echo off
rem Stops the CarbonMind backend and frontend started by START_CARBONMIND.bat.
rem Does not touch Ollama or the LLM gateway.
taskkill /FI "WINDOWTITLE eq CarbonMind backend*" /T /F >nul 2>nul
taskkill /FI "WINDOWTITLE eq CarbonMind frontend*" /T /F >nul 2>nul
echo CarbonMind stopped.
ping -n 3 127.0.0.1 >nul
