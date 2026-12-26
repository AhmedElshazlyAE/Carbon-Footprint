from __future__ import annotations

import logging
import threading
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from app.config import Settings
from app.services.catalog import EquipmentCatalog
from app.services.perception.model_downloader import ensure_model_present, is_model_present
from app.services.perception.preprocess import PreprocessedImage

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class RawDetection:
    """Single object detection in original image pixel coordinates."""

    class_id: int
    raw_label: str
    score: float
    # Original image pixel coordinates (top-left x, y and width, height)
    x_px: float
    y_px: float
    w_px: float
    h_px: float


class BaseDetector(ABC):
    """Pluggable object detector interface."""

    backend_name: str = "base"

    @abstractmethod
    def is_ready(self) -> bool:
        """Whether the model is loaded and ready for inference."""

    def is_loading(self) -> bool:
        """Whether the model is currently loading in the background."""
        return False

    @abstractmethod
    def info(self) -> dict[str, Any]:
        """Diagnostic status metadata for /health and detect responses."""

    @abstractmethod
    def detect(self, pre: PreprocessedImage) -> list[RawDetection]:
        """Run inference and return RawDetections in original image pixels."""

    def warmup(self) -> None:
        """Optional startup warmup hook."""


def decode_model_box_to_pixels(
    raw_box: list[float] | np.ndarray,
    orig_w: int,
    orig_h: int,
    model_input_size: int,
    box_format: str = "yxyx",
    coord_scale: str = "auto",
) -> tuple[float, float, float, float]:
    """
    Pluggable box decoder slot (Decision #1):
    Converts a raw model box into original-image pixel (x, y, w, h).
    Supports:
      - box_format: "yxyx" ([ymin, xmin, ymax, xmax]), "xyxy", or "xywh"
      - coord_scale: "normalized" ([0..1]), "model_px" ([0..model_input_size]), or "auto"
    """
    vals = [float(v) for v in raw_box[:4]]
    max_abs = max(abs(v) for v in vals) if vals else 0.0
    use_normalized = coord_scale == "normalized" or (coord_scale == "auto" and max_abs <= 1.5)

    if box_format == "yxyx":
        ymin, xmin, ymax, xmax = vals
        if use_normalized:
            x1, y1 = xmin * orig_w, ymin * orig_h
            x2, y2 = xmax * orig_w, ymax * orig_h
        else:
            sx, sy = orig_w / float(model_input_size), orig_h / float(model_input_size)
            x1, y1, x2, y2 = xmin * sx, ymin * sy, xmax * sx, ymax * sy
        w, h = max(0.0, x2 - x1), max(0.0, y2 - y1)
        x, y = x1, y1
    elif box_format == "xyxy":
        xmin, ymin, xmax, ymax = vals
        if use_normalized:
            x1, y1 = xmin * orig_w, ymin * orig_h
            x2, y2 = xmax * orig_w, ymax * orig_h
        else:
            sx, sy = orig_w / float(model_input_size), orig_h / float(model_input_size)
            x1, y1, x2, y2 = xmin * sx, ymin * sy, xmax * sx, ymax * sy
        w, h = max(0.0, x2 - x1), max(0.0, y2 - y1)
        x, y = x1, y1
    else:  # "xywh" (top-left x, y, w, h)
        bx, by, bw, bh = vals
        if use_normalized:
            x, y, w, h = bx * orig_w, by * orig_h, bw * orig_w, bh * orig_h
        else:
            sx, sy = orig_w / float(model_input_size), orig_h / float(model_input_size)
            x, y, w, h = bx * sx, by * sy, bw * sx, bh * sy

    x = max(0.0, min(float(orig_w), x))
    y = max(0.0, min(float(orig_h), y))
    w = max(0.0, min(float(orig_w) - x, w))
    h = max(0.0, min(float(orig_h) - y, h))
    return x, y, w, h


def _box_iou_and_containment(a: RawDetection, b: RawDetection) -> tuple[float, float]:
    """Return (IoU, max_containment_ratio) for two pixel-space detections."""
    ax1, ay1, ax2, ay2 = a.x_px, a.y_px, a.x_px + a.w_px, a.y_px + a.h_px
    bx1, by1, bx2, by2 = b.x_px, b.y_px, b.x_px + b.w_px, b.y_px + b.h_px

    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    if inter <= 0.0:
        return 0.0, 0.0

    area_a = max(1e-6, a.w_px * a.h_px)
    area_b = max(1e-6, b.w_px * b.h_px)
    union = area_a + area_b - inter
    iou = inter / max(1e-6, union)
    containment = inter / min(area_a, area_b)
    return iou, containment


def deduplicate_detections(
    detections: list[RawDetection],
    same_class_iou: float = 0.45,
    cross_class_iou: float = 0.65,
    same_class_containment: float = 0.85,
) -> list[RawDetection]:
    """
    Post-WBF two-tier greedy NMS to eliminate stacked duplicate boxes on the same object:
      1. Same-class duplicates with IoU >= `same_class_iou` (or >= 85% nested inside a higher-scoring
         same-class box) are suppressed while preserving adjacent distinct objects.
      2. Cross-class duplicates occupying essentially the exact same region (IoU >= `cross_class_iou`)
         keep only the highest-scoring class while preserving small items resting on larger furniture.
    """
    if len(detections) <= 1:
        return list(detections)

    ordered = sorted(detections, key=lambda d: -d.score)
    kept: list[RawDetection] = []

    for candidate in ordered:
        suppressed = False
        for existing in kept:
            iou, containment = _box_iou_and_containment(candidate, existing)
            if candidate.class_id == existing.class_id:
                if iou >= same_class_iou or containment >= same_class_containment:
                    suppressed = True
                    break
            else:
                if iou >= cross_class_iou:
                    suppressed = True
                    break
        if not suppressed:
            kept.append(candidate)

    return kept


class TFFusionDetector(BaseDetector):
    """
    Serves `carbonmind_fusion_team_savedmodel` (YOLO26m_P2_BiFPN_CBAM + NanoDet_Plus + MobileViT_Det).
    Expected serving_default signature:
      Input:  fusion_image_input (float32 [B, 640, 640, 3])
      Output: fused_boxes, fused_classes, fused_scores, valid_detections

    Class ID mapping & exact box-format decoding are deferred to `data/class_map.json`
    and `.env` (`BOX_FORMAT`, `BOX_COORD_SCALE`) so no model internals are hardcoded.
    """

    backend_name = "tf_fusion"

    def __init__(self, settings: Settings, catalog: EquipmentCatalog) -> None:
        self.settings = settings
        self.catalog = catalog
        self.model_path: Path = settings.resolve_path(settings.cv_model_path)
        self._model: Any = None
        self._infer_fn: Any = None
        self._input_key: str = "fusion_image_input"
        self._load_error: str | None = None
        self._loading: bool = False
        self._load_started_at: float = time.monotonic()
        self._load_elapsed_sec: float = 0.0
        self._load_thread: threading.Thread | None = None

        # Allow class_map.json to override box decoding defaults once provided
        self.box_format = str(catalog.class_map_meta.get("box_format") or settings.box_format)
        self.box_coord_scale = str(catalog.class_map_meta.get("box_coord_scale") or settings.box_coord_scale)

        if settings.async_model_load:
            self._loading = True
            self._load_thread = threading.Thread(
                target=self._background_load,
                name="carbonmind-tf-loader",
                daemon=True,
            )
            self._load_thread.start()
        else:
            self._try_load()

    def _background_load(self) -> None:
        self._try_load()
        if self.settings.warmup_model_on_startup and self.is_ready():
            self.warmup()

    def _try_load(self) -> None:
        self._loading = True
        self._load_started_at = time.monotonic()
        if not is_model_present(self.model_path):
            if self.settings.auto_download_model and self.settings.cv_model_download_url.strip():
                try:
                    ensure_model_present(
                        model_dir=self.model_path,
                        download_url=self.settings.cv_model_download_url,
                    )
                except Exception as exc:
                    self._load_error = str(exc)
                    self._loading = False
                    logger.warning("Auto-download of CV SavedModel failed: %s", exc)
                    return
            else:
                self._load_error = (
                    f"SavedModel directory not found at {self.model_path}. "
                    "Run `python download_model.py` inside backend/ to download it."
                )
                self._loading = False
                logger.warning(self._load_error)
                return

        try:
            import tensorflow as tf  # type: ignore

            if not hasattr(tf, "saved_model"):
                raise RuntimeError(
                    "TensorFlow imported without `saved_model` (often caused by NumPy 2.x with TF 2.13). "
                    "Use a Python virtualenv with `numpy<2` and `tensorflow>=2.13` (the model was saved with TF 2.17: `pip install \"tensorflow==2.17.*\"`)."
                )

            loaded = tf.saved_model.load(str(self.model_path))
            signatures = getattr(loaded, "signatures", {})
            if "serving_default" not in signatures:
                raise RuntimeError("SavedModel does not expose a `serving_default` signature.")

            infer_fn = signatures["serving_default"]
            # Discover exact input kwarg name dynamically (defaults to fusion_image_input)
            _, kw_sig = infer_fn.structured_input_signature
            if isinstance(kw_sig, dict) and kw_sig:
                self._input_key = next(iter(kw_sig.keys()))

            self._model = loaded
            self._infer_fn = infer_fn
            self._load_error = None
            self._load_elapsed_sec = round(time.monotonic() - self._load_started_at, 2)
            self._loading = False
            logger.info(
                "Loaded CarbonMind Fusion SavedModel in %.2fs from %s (input=%s, class_map_loaded=%s)",
                self._load_elapsed_sec,
                self.model_path,
                self._input_key,
                self.catalog.class_map_loaded,
            )
        except Exception as exc:
            self._model = None
            self._infer_fn = None
            self._load_error = str(exc)
            self._load_elapsed_sec = round(time.monotonic() - self._load_started_at, 2)
            self._loading = False
            logger.warning("Could not load TF Fusion SavedModel: %s", exc)

    def is_ready(self) -> bool:
        return self._infer_fn is not None

    def is_loading(self) -> bool:
        return self._loading

    def info(self) -> dict[str, Any]:
        elapsed = (
            round(time.monotonic() - self._load_started_at, 1)
            if self._loading
            else self._load_elapsed_sec
        )
        return {
            "backend": self.backend_name,
            "model_path": str(self.model_path),
            "ready": self.is_ready(),
            "loading": self._loading,
            "load_elapsed_sec": elapsed,
            "input_key": self._input_key,
            "class_map_loaded": self.catalog.class_map_loaded,
            "num_model_classes": len(self.catalog.class_id_map),
            "box_format": self.box_format,
            "box_coord_scale": self.box_coord_scale,
            "conf_min": self.settings.conf_min,
            "flag_threshold": self.settings.flag_threshold,
            "enable_post_nms": self.settings.enable_post_nms,
            "nms_iou_same_class": self.settings.nms_iou_same_class,
            "nms_iou_cross_class": self.settings.nms_iou_cross_class,
            "ensemble": self.catalog.class_map_meta.get("ensemble"),
            "error": self._load_error,
        }

    def warmup(self) -> None:
        if not self.is_ready():
            return
        try:
            import tensorflow as tf  # type: ignore

            size = self.settings.model_input_size
            dummy = tf.zeros((1, size, size, 3), dtype=tf.float32)
            self._infer_fn(**{self._input_key: dummy})
            logger.info("Fusion SavedModel warmup completed.")
        except Exception as exc:
            logger.warning("Fusion SavedModel warmup failed: %s", exc)

    def detect(self, pre: PreprocessedImage) -> list[RawDetection]:
        if not self.is_ready():
            raise RuntimeError(
                f"CarbonMind Fusion SavedModel is not ready: {self._load_error or 'unknown error'}"
            )

        import tensorflow as tf  # type: ignore

        input_tensor = tf.constant(pre.tensor, dtype=tf.float32)
        outputs = self._infer_fn(**{self._input_key: input_tensor})

        boxes_arr = outputs["fused_boxes"].numpy()
        classes_arr = outputs["fused_classes"].numpy()
        scores_arr = outputs["fused_scores"].numpy()
        valid_arr = outputs.get("valid_detections")

        # Handle batch dimension (B, 100, 4) -> (100, 4)
        boxes = boxes_arr[0] if boxes_arr.ndim == 3 else boxes_arr
        classes = (classes_arr[0] if classes_arr.ndim >= 2 else classes_arr).astype(int)
        scores = scores_arr[0] if scores_arr.ndim >= 2 else scores_arr
        count = int(valid_arr.numpy().reshape(-1)[0]) if valid_arr is not None else len(scores)
        count = max(0, min(count, len(boxes), len(classes), len(scores)))

        results: list[RawDetection] = []
        for idx in range(count):
            score = float(scores[idx])
            if score < self.settings.conf_min:
                continue

            class_id = int(classes[idx])
            raw_label = self.catalog.label_for_class_id(class_id)
            if self.catalog.is_ignored_label(raw_label):
                continue
            x_px, y_px, w_px, h_px = decode_model_box_to_pixels(
                raw_box=boxes[idx],
                orig_w=pre.orig_width,
                orig_h=pre.orig_height,
                model_input_size=pre.model_input_size,
                box_format=self.box_format,
                coord_scale=self.box_coord_scale,
            )
            if w_px < 1.0 or h_px < 1.0:
                continue

            results.append(
                RawDetection(
                    class_id=class_id,
                    raw_label=raw_label,
                    score=max(0.0, min(1.0, score)),
                    x_px=x_px,
                    y_px=y_px,
                    w_px=w_px,
                    h_px=h_px,
                )
            )

        if self.settings.enable_post_nms:
            results = deduplicate_detections(
                results,
                same_class_iou=self.settings.nms_iou_same_class,
                cross_class_iou=self.settings.nms_iou_cross_class,
            )
        return results


class MockDetector(BaseDetector):
    """Deterministic zero-dependency detector used for tests or when DETECTOR_BACKEND=mock."""

    backend_name = "mock"

    def __init__(self, settings: Settings, catalog: EquipmentCatalog) -> None:
        self.settings = settings
        self.catalog = catalog

    def is_ready(self) -> bool:
        return True

    def info(self) -> dict[str, Any]:
        return {
            "backend": self.backend_name,
            "ready": True,
            "class_map_loaded": self.catalog.class_map_loaded,
        }

    def detect(self, pre: PreprocessedImage) -> list[RawDetection]:
        w, h = float(pre.orig_width), float(pre.orig_height)
        return [
            RawDetection(0, "monitor", 0.95, w * 0.18, h * 0.42, w * 0.16, h * 0.22),
            RawDetection(0, "monitor", 0.91, w * 0.44, h * 0.40, w * 0.15, h * 0.21),
            RawDetection(1, "cpu", 0.89, w * 0.22, h * 0.66, w * 0.10, h * 0.22),
            RawDetection(3, "ac", 0.93, w * 0.12, h * 0.10, w * 0.22, h * 0.14),
            RawDetection(7, "chair", 0.90, w * 0.65, h * 0.52, w * 0.16, h * 0.34),
            RawDetection(8, "desk", 0.88, w * 0.10, h * 0.60, w * 0.50, h * 0.28),
            # Low-confidence item routed to Block 3 Human Check (< flag_threshold)
            RawDetection(0, "monitor", 0.56, w * 0.72, h * 0.36, w * 0.11, h * 0.16),
        ]


def build_detector(settings: Settings, catalog: EquipmentCatalog) -> BaseDetector:
    if settings.detector_backend == "mock":
        return MockDetector(settings, catalog)
    return TFFusionDetector(settings, catalog)
