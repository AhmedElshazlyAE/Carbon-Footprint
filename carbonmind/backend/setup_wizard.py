"""
Setup questions for SETUP_CARBONMIND.bat / START_CARBONMIND.bat.

  python setup_wizard.py ask         SETUP: the CV question, then the API key question
  python setup_wizard.py cv --ask    ask: real CV model (TensorFlow + model) or mock?
  python setup_wizard.py cv --auto   no questions: follow DETECTOR_BACKEND in .env,
                                     install TensorFlow / the model if that choice needs it
  python setup_wizard.py llm --ask   always ask for the home PC API key (Enter keeps the saved one),
                                     check the connection and save it

The answers are saved in backend/.env, so START never asks again.
Uses only the standard library (httpx is used for the key test when available).
"""
from __future__ import annotations

import importlib.util
import re
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent
ENV_FILE = BACKEND / ".env"
# The CV model was saved with TensorFlow 2.17. Newer TensorFlow (2.22 tested) runs it
# ~500x slower on the CPU (16 min per photo instead of 2-9 s), so pin the 2.17 series.
TF_SPEC = "tensorflow==2.17.*"
TF_SERIES = (2, 17)
# Name shown in the SETUP messages for the computer that runs the AI
HOME = "home PC (kishk chiwawa)"


# --------------------------------------------------------------------------- .env
def env_get(key: str, default: str = "") -> str:
    if not ENV_FILE.is_file():
        return default
    value = default
    for raw in ENV_FILE.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw.strip()
        if line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        if k.strip() == key:
            value = v.strip().strip('"').strip("'")
    return value


def env_set(key: str, value: str) -> None:
    lines = ENV_FILE.read_text(encoding="utf-8").splitlines() if ENV_FILE.is_file() else []
    pattern = re.compile(rf"^\s*{re.escape(key)}\s*=")
    found = False
    for i, line in enumerate(lines):
        if pattern.match(line):
            lines[i] = f"{key}={value}"
            found = True
    if not found:
        lines.append(f"{key}={value}")
    ENV_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")


def ask_yes_no(question: str) -> bool:
    while True:
        try:
            answer = input(question).strip().lower()
        except EOFError:
            return False
        if answer in ("y", "yes"):
            return True
        if answer in ("n", "no"):
            return False
        print("  Please type Y or N.")


# --------------------------------------------------------------------------- CV model
def tf_version() -> str:
    """Installed TensorFlow version, or "" if none."""
    if importlib.util.find_spec("tensorflow") is None:
        return ""
    try:
        from importlib.metadata import version
        return version("tensorflow")
    except Exception:
        return "unknown"


def tf_installed() -> bool:
    """True only for the TensorFlow series the model needs (another version counts as missing)."""
    return _version_tuple(tf_version())[:2] == TF_SERIES


def _version_tuple(text: str) -> tuple[int, ...]:
    return tuple(int(p) for p in re.findall(r"\d+", text)[:3])


def tf_supports_this_python() -> tuple[bool, str]:
    """Ask PyPI which TensorFlow versions exist for THIS Python (version, 64-bit, OS)."""
    py = f"{sys.version_info.major}.{sys.version_info.minor}"
    try:
        out = subprocess.run(
            [sys.executable, "-m", "pip", "index", "versions", "tensorflow",
             "--disable-pip-version-check"],
            capture_output=True, text=True, timeout=60,
        )
        text = out.stdout + out.stderr
    except Exception:
        text, out = "", None
    match = re.search(r"Available versions:\s*(.+)", text)
    if match:
        versions = [_version_tuple(v) for v in match.group(1).split(",")]
        if any(v[:2] == TF_SERIES for v in versions if v):
            return True, py
        return False, py
    if "No matching distribution" in text:
        return False, py
    # Could not ask PyPI (offline?): let pip try and report its own error.
    return True, py


def install_tensorflow() -> bool:
    ok, py = tf_supports_this_python()
    if not ok:
        print()
        print(f"  TensorFlow is not available for Python {py} on this computer.")
        print("  The real CV model needs TensorFlow 2.17, which supports Python 3.9 - 3.12")
        print("  (Python 3.11 from https://www.python.org/downloads/ works).")
        print("  Install it (tick \"Add python.exe to PATH\"), then run SETUP again.")
        return False
    old = tf_version()
    if old:
        # Swapping TensorFlow versions in place breaks it on Windows: remove the old one first.
        print(f"  Removing TensorFlow {old} (the model needs 2.17)...")
        subprocess.call([sys.executable, "-m", "pip", "uninstall", "-y", "-q",
                         "tensorflow", "tensorflow-intel"])
    print("  Downloading TensorFlow 2.17 (about 400-500 MB, only into backend\\.venv).")
    print("  This takes a few minutes; lots of text below is normal...")
    print()
    rc = subprocess.call(
        [sys.executable, "-m", "pip", "install", "--disable-pip-version-check", TF_SPEC]
    )
    if rc != 0:
        print()
        print("  TensorFlow could not be installed (see the messages above).")
        return False
    check = subprocess.run(
        [sys.executable, "-c",
         "import tensorflow as tf; assert hasattr(tf, 'saved_model'); print(tf.__version__)"],
        capture_output=True, text=True,
    )
    if check.returncode != 0:
        print()
        print("  TensorFlow was installed but does not load:")
        print("  " + (check.stderr.strip().splitlines() or ["unknown error"])[-1])
        return False
    print()
    print(f"  TensorFlow {check.stdout.strip()} is ready (runs on the CPU).")
    return True


def download_model() -> bool:
    rc = subprocess.call([sys.executable, str(BACKEND / "download_model.py")], cwd=str(BACKEND))
    return rc == 0


def use_mock(reason: str) -> None:
    env_set("DETECTOR_BACKEND", "mock")
    print(f"  {reason}")
    print("  CarbonMind will use MOCK detection (the same sample boxes for every photo).")
    print("  To try the real model again later, run SETUP_CARBONMIND.bat and answer Y.")


def use_real_model() -> int:
    if not tf_installed() and not install_tensorflow():
        use_mock("Could not set up TensorFlow.")
        return 0
    env_set("DETECTOR_BACKEND", "tf_fusion")
    print()
    print("  Checking the CV model files (153 MB download the first time)...")
    if not download_model():
        print("  The CV model could not be downloaded now. START will try again,")
        print("  or run: backend\\.venv\\Scripts\\python.exe backend\\download_model.py")
    else:
        print("  Real CV model: ON")
    return 0


def cv_ask() -> int:
    print()
    print("  Do you want the REAL CV model (real object detection on your photos)?")
    print("    Y = download TensorFlow 2.17 (~400-500 MB) + the model (153 MB). Slower setup.")
    print("    N = skip. Uses TensorFlow 2.17 if it is already in backend\\.venv,")
    print("        otherwise MOCK detection (same sample boxes for every photo).")
    if ask_yes_no("  Real CV model? (Y/N): "):
        return use_real_model()
    if tf_installed():
        print("  TensorFlow 2.17 is already installed here, so the real model will be used.")
        return use_real_model()
    use_mock("Skipped TensorFlow.")
    return 0


def cv_auto() -> int:
    """No questions: follow the saved choice (used by START and by SETUP /auto)."""
    if env_get("DETECTOR_BACKEND", "tf_fusion").lower() == "mock":
        return 0
    if not tf_installed():
        print("  backend\\.env asks for the real CV model, but TensorFlow is not installed.")
        if not install_tensorflow():
            use_mock("Could not set up TensorFlow.")
            return 0
    from_model_dir = BACKEND / env_get("CV_MODEL_PATH", "../carbonmind_fusion_team_savedmodel")
    if not (from_model_dir / "saved_model.pb").is_file():
        print("  CV model not found locally. Downloading from GitHub Releases...")
        download_model()
    return 0


# --------------------------------------------------------------------------- AI chat
def probe(url: str, key: str = "", timeout: float = 15) -> tuple[str, list[str]]:
    """GET {url}/api/tags. Returns (status, model names); status: ok | rejected | unreachable."""
    try:
        import httpx
    except Exception:
        return "unreachable", []
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    try:
        r = httpx.get(f"{url}/api/tags", headers=headers, timeout=timeout)
    except Exception:
        return "unreachable", []
    if r.status_code == 401:
        return "rejected", []
    if r.status_code != 200:
        return "unreachable", []
    try:
        names = [m.get("name", "") for m in r.json().get("models", [])]
    except Exception:
        names = []
    return "ok", names


def _ask(prompt: str) -> str:
    try:
        return input(prompt).strip()
    except EOFError:
        return ""


def _normalize_url(url: str) -> str:
    if url and not url.lower().startswith(("http://", "https://")):
        url = "https://" + url
    return url.rstrip("/")


def _model_note(names: list[str]) -> None:
    model = env_get("OLLAMA_MODEL", "gemma4:12b")
    if names and model not in names:
        print(f"  Note: the model {model} was not found there (found: {', '.join(names[:5])}).")


def llm_ask() -> int:
    """Always asks (Enter keeps the saved key), checks the connection, saves to backend/.env."""
    saved_key = env_get("OLLAMA_API_KEY")
    url = env_get("OLLAMA_REMOTE_URL")

    # Ollama on THIS computer (the home PC itself) needs no key.
    local_url = env_get("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
    local_status, local_names = probe(local_url, timeout=3)
    if local_status == "ok":
        print(f"  Ollama found on THIS computer ({local_url}): the AI chat will use it here.")
        print("  (The key below is used when this computer cannot reach that.)")
        _model_note(local_names)

    print()
    print(f"  The AI chat runs on the {HOME}. Laptops connect to it with an API key")
    print(f"  and the {HOME} address (get both privately from the project owner).")

    for attempt in range(3):
        if saved_key:
            print("  An API key is already saved.")
            entered = _ask("  Paste a new API key, or press Enter to keep the saved one: ")
        else:
            entered = _ask("  Paste the API key (or press Enter to skip): ")
        key = entered or saved_key
        if not key:
            if local_status == "ok":
                env_set("LLM_PROVIDER", "ollama")
                print("  No key. The AI chat will use Ollama on this computer only.")
            else:
                print("  Skipped. The AI chat will use built-in answers.")
                print("  Run SETUP again any time to add the key.")
            return 0

        if url:
            print(f"  Home PC address: {url}")
            new_url = _ask("  Press Enter to keep it, or paste a new address: ")
        else:
            new_url = _ask(f"  Paste the {HOME} address (https://....ngrok-free.dev): ")
            if not new_url:
                print("  No address given, so the key cannot be used. Skipped.")
                return 0
        url = _normalize_url(new_url) if new_url else url

        print(f"  Checking the connection to the {HOME}...")
        status, names = probe(url, key)
        if status == "rejected":
            print(f"  [X] Key REJECTED by the {HOME}. Check the key and paste it again.")
            saved_key = "" if not entered else saved_key  # a rejected saved key is not offered again
            continue

        env_set("LLM_PROVIDER", "ollama")
        env_set("OLLAMA_REMOTE_URL", url)
        env_set("OLLAMA_API_KEY", key)
        try:
            if int(env_get("LLM_TIMEOUT_SECONDS", "25") or 25) < 120:
                env_set("LLM_TIMEOUT_SECONDS", "180")
        except ValueError:
            env_set("LLM_TIMEOUT_SECONDS", "180")

        if status == "ok":
            print(f"  [OK] Connected to the {HOME}: the AI chat will work.")
            _model_note(names)
        else:
            print(f"  [!] The {HOME} is not answering right now. Is it on and awake, with Docker,")
            print("      the ollama container and llm-gateway running? The key is saved, so the")
            print(f"      AI chat will work once the {HOME} is up (START shows LIVE / NOT LIVE).")
        print("  Saved in backend\\.env")
        return 0

    print("  Too many rejected tries. Nothing changed; run SETUP again to retry.")
    return 0


def main(argv: list[str]) -> int:
    if argv[:2] == ["cv", "--ask"]:
        return cv_ask()
    if argv[:2] == ["cv", "--auto"]:
        return cv_auto()
    if argv[:2] == ["llm", "--ask"]:
        return llm_ask()
    if argv[:1] == ["ask"]:  # SETUP: both questions in one process
        cv_ask()
        print()
        print(f" [5/5] AI chat - connection to the {HOME}...")
        return llm_ask()
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
