"""
Plug-and-Play Computer Vision (CV) Room Equipment Detector.

How to connect your trained CV model:
1. Place your trained weights (e.g. Ultralytics YOLO `.pt` or `.onnx`) at `CV_WEIGHTS_PATH`
   (default `./weights/best.pt`, configured via `.env`), and install `ultralytics`.
2. Or replace `predict_raw_boxes(image)` below with your custom PyTorch / ONNX / OpenCV inference
   returning dicts of `{"label": str, "conf": float, "xyxy": [x1, y1, x2, y2]}` in image pixels.
3. `group_detections_for_ui(...)` handles:
   - Alias mapping (`tv` -> `monitor`, `desktop`/`pc` -> `cpu`, `air_conditioner` -> `ac`, etc.)
   - Exact `object-fit: cover` projection from `(img_w, img_h)` pixels into the UI's `400 x 220` SVG space
   - Grouping confident detections (`>= 0.70`) by equipment class
   - Flagging uncertain detections (`< 0.70`) with `flagged=True, flag_status="pending"` for Step 2 Human Check
"""

from __future__ import annotations

import io
import os
from collections import defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from PIL import Image

from .calculator import EQUIPMENT_SPECS
from .schemas import BoundingBox, DetectionGroup, ImageMeta

CV_WEIGHTS_PATH = os.getenv("CV_WEIGHTS_PATH", "./weights/best.pt")
CV_CONF_THRESHOLD = float(os.getenv("CV_CONF_THRESHOLD", "0.45"))
HUMAN_CHECK_THRESHOLD = float(os.getenv("HUMAN_CHECK_THRESHOLD", "0.70"))

CLASS_ALIASES: Dict[str, str] = {
    "monitor": "monitor",
    "tv": "monitor",
    "tvmonitor": "monitor",
    "screen": "monitor",
    "display": "monitor",
    "cpu": "cpu",
    "desktop": "cpu",
    "desktop_cpu": "cpu",
    "pc": "cpu",
    "computer": "cpu",
    "tower": "cpu",
    "system_unit": "cpu",
    "laptop": "laptop",
    "notebook": "laptop",
    "ac": "ac",
    "ac_unit": "ac",
    "air_conditioner": "ac",
    "split_ac": "ac",
    "projector": "projector",
    "video_projector": "projector",
    "keyboard": "keyboard",
    "computer_keyboard": "keyboard",
    "mouse": "mouse",
    "computer_mouse": "mouse",
    "chair": "chair",
    "office_chair": "chair",
    "swivel_chair": "chair",
}

_yolo_model = None


def normalize_class_key(raw_label: str) -> Optional[str]:
    key = str(raw_label or "").strip().lower().replace("-", "_").replace(" ", "_")
    return CLASS_ALIASES.get(key)


def _get_yolo_model():
    global _yolo_model
    if _yolo_model is not None:
        return _yolo_model
    weights = Path(CV_WEIGHTS_PATH)
    if not weights.exists():
        return None
    try:
        from ultralytics import YOLO  # type: ignore
        _yolo_model = YOLO(str(weights))
        return _yolo_model
    except Exception:
        return None


def project_xyxy_to_400x220(
    x1: float, y1: float, x2: float, y2: float, img_w: int, img_h: int, conf: float, add_label: bool = False
) -> BoundingBox:
    scale = max(400.0 / max(1, img_w), 220.0 / max(1, img_h))
    off_x = (img_w * scale - 400.0) / 2.0
    off_y = (img_h * scale - 220.0) / 2.0

    bx = max(0.0, min(396.0, x1 * scale - off_x))
    by = max(0.0, min(216.0, y1 * scale - off_y))
    bw = max(4.0, min(400.0 - bx, (x2 - x1) * scale))
    bh = max(4.0, min(220.0 - by, (y2 - y1) * scale))

    label_pos = None
    if add_label:
        label_pos = "tli" if by < 14 else ("tr" if bx > 300 else "tl")

    return BoundingBox(
        x=round(bx, 1),
        y=round(by, 1),
        w=round(bw, 1),
        h=round(bh, 1),
        conf=round(float(conf), 2),
        label_pos=label_pos,
    )


def predict_raw_boxes(image: Image.Image) -> List[dict]:
    """
    Runs the CV detector and returns raw pixel predictions:
      [{"label": "monitor", "conf": 0.93, "xyxy": [x1, y1, x2, y2]}, ...]

    Replace or extend this function when integrating a custom detector.
    """
    model = _get_yolo_model()
    if model is None:
        return []

    results = model.predict(image, conf=CV_CONF_THRESHOLD, verbose=False)
    if not results:
        return []

    r0 = results[0]
    names = r0.names or {}
    raw: List[dict] = []
    for box in r0.boxes:
        cls_idx = int(box.cls[0].item())
        label = names.get(cls_idx, str(cls_idx))
        conf = float(box.conf[0].item())
        x1, y1, x2, y2 = [float(v) for v in box.xyxy[0].tolist()]
        raw.append({"label": label, "conf": conf, "xyxy": [x1, y1, x2, y2]})
    return raw


def group_detections_for_ui(raw_preds: List[dict], img_w: int, img_h: int) -> List[DetectionGroup]:
    confident_by_class: Dict[str, List[dict]] = defaultdict(list)
    flagged_preds: List[Tuple[str, dict]] = []

    for pred in raw_preds:
        class_key = normalize_class_key(pred.get("label", ""))
        if not class_key or class_key not in EQUIPMENT_SPECS:
            continue
        if float(pred["conf"]) < HUMAN_CHECK_THRESHOLD:
            flagged_preds.append((class_key, pred))
        else:
            confident_by_class[class_key].append(pred)

    groups: List[DetectionGroup] = []

    for class_key, preds in confident_by_class.items():
        preds.sort(key=lambda p: float(p["conf"]), reverse=True)
        spec = EQUIPMENT_SPECS[class_key]
        avg_conf = round(sum(float(p["conf"]) for p in preds) / len(preds), 2)
        boxes = [
            project_xyxy_to_400x220(*p["xyxy"], img_w, img_h, float(p["conf"]), add_label=(idx == 0))
            for idx, p in enumerate(preds)
        ]
        groups.append(
            DetectionGroup(
                id=f"{class_key}s",
                class_key=class_key,
                name=spec["plural"],
                category=spec["category"],
                qty=len(boxes),
                original_qty=len(boxes),
                watts=spec["watts"],
                hours_per_day=spec["hours_per_day"],
                embodied_per_unit_kg=spec["embodied_per_unit_kg"],
                confidence=avg_conf,
                flagged=False,
                flag_status="none",
                boxes=boxes,
            )
        )

    for idx, (class_key, pred) in enumerate(flagged_preds):
        spec = EQUIPMENT_SPECS[class_key]
        conf = round(float(pred["conf"]), 2)
        box = project_xyxy_to_400x220(*pred["xyxy"], img_w, img_h, conf, add_label=True)
        groups.append(
            DetectionGroup(
                id=f"flagged-{class_key}-{idx}" if idx > 0 else f"flagged-{class_key}",
                class_key=class_key,
                name=f"{spec['singular']}?",
                category="Low score · check",
                qty=1,
                original_qty=1,
                watts=spec["watts"],
                hours_per_day=spec["hours_per_day"],
                embodied_per_unit_kg=spec["embodied_per_unit_kg"],
                confidence=conf,
                flagged=True,
                flag_status="pending",
                boxes=[box],
            )
        )

    return groups


def detect_equipment(image_bytes: bytes) -> Tuple[ImageMeta, List[DetectionGroup]]:
    with Image.open(io.BytesIO(image_bytes)) as img:
        rgb = img.convert("RGB")
        img_w, img_h = rgb.size
        raw_preds = predict_raw_boxes(rgb)

    meta = ImageMeta(width=img_w, height=img_h)
    groups = group_detections_for_ui(raw_preds, img_w, img_h)
    return meta, groups
