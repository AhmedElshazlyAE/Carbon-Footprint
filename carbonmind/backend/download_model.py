"""
Standalone CLI helper to download the CarbonMind CV SavedModel from GitHub Releases.
Uses only Python standard library modules so it works both before and after `pip install`.

Usage:
  python download_model.py
  python download_model.py --force
  python download_model.py --url https://github.com/.../carbonmind_fusion_team_savedmodel.zip
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(BACKEND_ROOT))

from app.services.perception.model_downloader import (  # noqa: E402
    DEFAULT_MODEL_RELEASE_URL,
    ensure_model_present,
    is_model_present,
)


def _read_env_file(env_path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not env_path.is_file():
        return values
    for raw in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        values[k.strip()] = v.strip().strip('"').strip("'")
    return values


def _resolve_setting(key: str, default: str, env_file_vals: dict[str, str]) -> str:
    return os.environ.get(key) or env_file_vals.get(key) or default


def main() -> int:
    env_vals = _read_env_file(BACKEND_ROOT / ".env")
    detector_backend = _resolve_setting("DETECTOR_BACKEND", "tf_fusion", env_vals).lower()
    default_dest = _resolve_setting("CV_MODEL_PATH", "../carbonmind_fusion_team_savedmodel", env_vals)
    default_url = _resolve_setting("CV_MODEL_DOWNLOAD_URL", DEFAULT_MODEL_RELEASE_URL, env_vals)

    ap = argparse.ArgumentParser(description="Download CarbonMind Fusion SavedModel from GitHub Releases.")
    ap.add_argument("--dest", default=default_dest, help="Destination SavedModel directory")
    ap.add_argument("--url", default=default_url, help="Download URL for the SavedModel zip archive")
    ap.add_argument("--force", action="store_true", help="Re-download even if saved_model.pb already exists")
    args = ap.parse_args()

    if not args.force and detector_backend == "mock":
        print("  DETECTOR_BACKEND=mock -> skipping CV model download.")
        return 0

    dest_path = Path(args.dest)
    if not dest_path.is_absolute():
        dest_path = (BACKEND_ROOT / dest_path).resolve()

    if not args.force and is_model_present(dest_path):
        mb = (dest_path / "saved_model.pb").stat().st_size / (1024 * 1024)
        print(f"  CV model ready: {dest_path} ({mb:.1f} MB)")
        return 0

    print(f"  Downloading CarbonMind CV model from:\n    {args.url}")

    last_pct = {"v": -1}

    def on_progress(done: int, total: int) -> None:
        if total > 0:
            pct = int(done * 100 / total)
            if pct != last_pct["v"] and (pct % 5 == 0 or pct == 100):
                last_pct["v"] = pct
                print(
                    f"\r  Progress: {pct:3d}% ({done / (1024 * 1024):.1f} / {total / (1024 * 1024):.1f} MB)",
                    end="",
                    flush=True,
                )
        else:
            mb = done // (5 * 1024 * 1024)
            if mb != last_pct["v"]:
                last_pct["v"] = mb
                print(f"\r  Downloaded: {done / (1024 * 1024):.1f} MB...", end="", flush=True)

    try:
        ensure_model_present(dest_path, download_url=args.url, force=args.force, progress_cb=on_progress)
        print(f"\n  CV model installed at: {dest_path}")
        return 0
    except Exception as exc:
        print(f"\n  ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
