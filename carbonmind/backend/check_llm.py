"""
Print which LLM this backend will use and whether it is reachable.
Run from the backend folder (START_CARBONMIND.bat does this):  python check_llm.py
Reads the same backend/.env as the server.
"""
from __future__ import annotations

import logging
import sys

logging.disable(logging.CRITICAL)

from app.config import Settings  # noqa: E402
from app.services.llm.assistant import build_llm_provider  # noqa: E402


def main() -> int:
    s = Settings()
    p = build_llm_provider(s)
    live = p.is_live()

    print("    LLM      :", s.llm_provider, "/", p.model_name, "/",
          "LIVE" if live else "NOT LIVE (AI chat will use built-in answers)")
    remote = getattr(s, "ollama_remote_url", "").strip()
    if s.llm_provider == "ollama":
        key = "API key set" if s.ollama_api_key.strip() else "no API key"
        if live:
            where = "home PC via internet" if remote and p.base_url == remote.rstrip("/") else "this computer" if any(h in p.base_url for h in ("localhost", "127.0.0.1")) else "remote"
            print(f"    LLM URL  : {p.base_url} ({where}, {key})")
        else:
            tried = s.ollama_base_url + (f" then {remote}" if remote else "")
            print(f"    LLM URL  : tried {tried} ({key})")
    if s.detector_backend == "mock":
        print("    Detector : mock (same sample boxes for every photo; run SETUP and answer Y for the real model)")
    else:
        print("    Detector : tf_fusion (real CV model; loads in the background after start)")

    if live:
        return 0

    print("    Reason   :", getattr(p, "_init_error", None) or "unknown")
    url = s.ollama_base_url.lower()
    if s.llm_provider == "ollama" and not remote and ("localhost" in url or "127.0.0.1" in url):
        print()
        print("    This computer is looking for Ollama on ITSELF.")
        print("    To use your home PC's Gemma, add to backend\\.env:")
        print("        OLLAMA_REMOTE_URL=https://<your-domain>.ngrok-free.dev")
        print("        OLLAMA_API_KEY=<the key from llm-gateway\\.env on your PC>")
        print("    then run STOP_CARBONMIND.bat and START_CARBONMIND.bat again.")
    elif s.llm_provider == "ollama":
        print()
        print("    Check: is your home PC on and awake, with Docker, the ollama")
        print("    container and llm-gateway running? Is OLLAMA_API_KEY correct?")
        print("    After fixing, run STOP_CARBONMIND.bat and START_CARBONMIND.bat again.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
