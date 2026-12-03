from __future__ import annotations

from app.config import Settings
from app.services.catalog import EquipmentCatalog
from app.services.perception.detector import (
    RawDetection,
    decode_model_box_to_pixels,
    deduplicate_detections,
)
from app.services.perception.postprocess import (
    group_and_format_detections,
    project_pixel_box_to_stage,
)


def test_project_pixel_box_to_stage_landscape_and_portrait() -> None:
    # Exact 400:220 aspect ratio (800x440) -> pure 0.5x scale, zero offset
    x, y, w, h = project_pixel_box_to_stage(100, 40, 200, 100, img_w=800, img_h=440)
    assert (x, y, w, h) == (50.0, 20.0, 100.0, 50.0)

    # Portrait photo (600x1000): scaled by width to 400 -> vertical cover-crop centered
    px, py, pw, ph = project_pixel_box_to_stage(150, 400, 300, 200, img_w=600, img_h=1000)
    assert 0.0 <= px <= 400.0
    assert 0.0 <= py <= 220.0
    assert pw == 200.0
    assert ph > 0.0


def test_decode_model_box_formats() -> None:
    # Normalized yxyx [ymin, xmin, ymax, xmax]
    x, y, w, h = decode_model_box_to_pixels([0.25, 0.1, 0.75, 0.6], 1000, 800, 640, "yxyx", "auto")
    assert (x, y, w, h) == (100.0, 200.0, 500.0, 400.0)

    # Model pixel xyxy on 640x640
    x2, y2, w2, h2 = decode_model_box_to_pixels([64, 160, 384, 480], 1000, 800, 640, "xyxy", "auto")
    assert (round(x2), round(y2), round(w2), round(h2)) == (100, 200, 500, 400)


def test_group_and_format_keeps_all_classes_and_flags_below_threshold() -> None:
    catalog = EquipmentCatalog(Settings())
    raw = [
        RawDetection(0, "monitor", 0.95, 100, 100, 120, 80),
        RawDetection(0, "monitor", 0.88, 250, 100, 120, 80),
        RawDetection(42, "oscilloscope", 0.91, 400, 120, 140, 90),
        RawDetection(98, "custom_sensor_box", 0.85, 550, 150, 80, 60),
        RawDetection(0, "monitor", 0.61, 600, 180, 60, 50),
    ]

    grouped = group_and_format_detections(raw, img_w=800, img_h=440, catalog=catalog, flag_threshold=0.70)
    confident = [it for it in grouped if not it.flagged]
    flagged = [it for it in grouped if it.flagged]

    confident_keys = {it.class_key for it in confident}
    assert confident_keys == {"monitor", "oscilloscope", "custom_sensor_box"}
    monitor_group = next(it for it in confident if it.class_key == "monitor")
    assert monitor_group.qty == 2
    assert len(monitor_group.boxes) == 2

    assert len(flagged) == 1
    assert flagged[0].flag_status == "pending"
    assert flagged[0].confidence == 0.61


def test_deduplicate_detections_removes_stacked_same_and_cross_class_boxes() -> None:
    raw = [
        # Two stacked same-class chair boxes on the same object -> keep 0.81
        RawDetection(9, "chair", 0.81, 430, 160, 80, 100),
        RawDetection(9, "chair", 0.75, 435, 165, 75, 95),
        # Contradictory cross-class box stacked on the exact same monitor -> keep monitor 0.85
        RawDetection(10, "computer_monitor", 0.85, 100, 100, 120, 90),
        RawDetection(61, "mouse", 0.72, 102, 101, 118, 88),
        # Distinct adjacent monitor (zero overlap) -> keep!
        RawDetection(10, "computer_monitor", 0.83, 240, 100, 120, 90),
        # Small keyboard resting near/partially overlapping a large desk (low IoU) -> keep BOTH!
        RawDetection(23, "keyboard", 0.90, 110, 210, 80, 30),
        RawDetection(99, "desk", 0.88, 50, 180, 400, 160),
    ]

    cleaned = deduplicate_detections(raw, same_class_iou=0.45, cross_class_iou=0.65)
    summary = [(d.raw_label, d.score) for d in cleaned]

    assert ("chair", 0.81) in summary
    assert ("chair", 0.75) not in summary
    assert ("computer_monitor", 0.85) in summary
    assert ("mouse", 0.72) not in summary
    assert ("computer_monitor", 0.83) in summary
    assert ("keyboard", 0.90) in summary
    assert ("desk", 0.88) in summary
    assert len(cleaned) == 5
