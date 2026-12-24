from __future__ import annotations

import logging
import shutil
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from typing import Callable, Optional

logger = logging.getLogger(__name__)

DEFAULT_MODEL_RELEASE_URL = (
    "https://github.com/AhmedElshazlyAE/Carbon-Footprint/releases/download/"
    "v1.0-model/carbonmind_fusion_team_savedmodel.zip"
)
MIN_SAVED_MODEL_BYTES = 10 * 1024 * 1024  # 10 MB sanity floor against HTML/corrupt downloads
CHUNK_SIZE = 1024 * 1024  # 1 MB


def is_model_present(model_dir: Path) -> bool:
    """Return True if `model_dir` contains a non-trivial TensorFlow SavedModel."""
    pb = model_dir / "saved_model.pb"
    return pb.is_file() and pb.stat().st_size >= MIN_SAVED_MODEL_BYTES


def _safe_extract_savedmodel(zip_path: Path, target_dir: Path) -> None:
    """
    Extract a TensorFlow SavedModel zip into `target_dir` safely.
    Supports both archives containing `carbonmind_fusion_team_savedmodel/saved_model.pb`
    and archives containing `saved_model.pb` directly at root.
    """
    staging_dir = target_dir.parent / f".{target_dir.name}.extract_tmp"
    if staging_dir.exists():
        shutil.rmtree(staging_dir, ignore_errors=True)
    staging_dir.mkdir(parents=True, exist_ok=True)

    try:
        with zipfile.ZipFile(zip_path, "r") as zf:
            names = [n for n in zf.namelist() if not n.startswith("__MACOSX/")]
            pb_members = [n for n in names if n.endswith("/saved_model.pb") or n == "saved_model.pb"]
            if not pb_members:
                raise RuntimeError(
                    "Downloaded archive does not contain a TensorFlow `saved_model.pb` file."
                )

            # Determine prefix inside the zip that holds saved_model.pb
            pb_member = pb_members[0]
            prefix = pb_member[: -len("saved_model.pb")]

            staging_resolved = staging_dir.resolve()
            for info in zf.infolist():
                name = info.filename
                if name.startswith("__MACOSX/") or not name.startswith(prefix):
                    continue
                rel = name[len(prefix):].lstrip("/")
                if not rel:
                    continue
                dest = (staging_dir / rel).resolve()
                if staging_resolved not in dest.parents and dest != staging_resolved:
                    raise RuntimeError(f"Refusing unsafe archive path: {name}")
                if info.is_dir():
                    dest.mkdir(parents=True, exist_ok=True)
                else:
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    with zf.open(info, "r") as src, open(dest, "wb") as dst:
                        shutil.copyfileobj(src, dst, length=CHUNK_SIZE)

        if not is_model_present(staging_dir):
            raise RuntimeError("Extracted archive is missing a valid `saved_model.pb` (>= 10 MB).")

        if target_dir.exists():
            shutil.rmtree(target_dir)
        shutil.move(str(staging_dir), str(target_dir))
    finally:
        if staging_dir.exists():
            shutil.rmtree(staging_dir, ignore_errors=True)


def ensure_model_present(
    model_dir: Path,
    download_url: str = DEFAULT_MODEL_RELEASE_URL,
    force: bool = False,
    timeout_seconds: int = 180,
    progress_cb: Optional[Callable[[int, int], None]] = None,
) -> Path:
    """
    Ensure `model_dir` contains the CarbonMind Fusion SavedModel.
    Downloads and extracts the GitHub Release zip automatically if missing.
    """
    model_dir = model_dir.resolve()
    if not force and is_model_present(model_dir):
        return model_dir

    url = (download_url or "").strip()
    if not url:
        raise RuntimeError(
            f"SavedModel not found at {model_dir} and CV_MODEL_DOWNLOAD_URL is empty."
        )

    model_dir.parent.mkdir(parents=True, exist_ok=True)
    part_zip = model_dir.parent / f".{model_dir.name}.download.zip.part"
    if part_zip.exists():
        part_zip.unlink(missing_ok=True)

    logger.info("Downloading CarbonMind CV SavedModel from %s -> %s", url, model_dir)
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "CarbonMind-ModelDownloader/1.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout_seconds) as resp:
            total = int(resp.headers.get("Content-Length") or 0)
            downloaded = 0
            with open(part_zip, "wb") as out:
                while True:
                    chunk = resp.read(CHUNK_SIZE)
                    if not chunk:
                        break
                    out.write(chunk)
                    downloaded += len(chunk)
                    if progress_cb is not None:
                        progress_cb(downloaded, total)
        _safe_extract_savedmodel(part_zip, model_dir)
        logger.info("CarbonMind CV SavedModel extracted cleanly to %s", model_dir)
        return model_dir
    except urllib.error.HTTPError as exc:
        raise RuntimeError(
            f"HTTP {exc.code} downloading CV model from {url}. "
            "Verify the GitHub Release asset `carbonmind_fusion_team_savedmodel.zip` is published, "
            "or set DETECTOR_BACKEND=mock in backend/.env."
        ) from exc
    except Exception as exc:
        raise RuntimeError(
            f"Failed to download/extract CV model from {url}: {exc}"
        ) from exc
    finally:
        part_zip.unlink(missing_ok=True)
