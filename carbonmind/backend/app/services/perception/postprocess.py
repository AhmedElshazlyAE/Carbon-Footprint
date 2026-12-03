from __future__ import annotations

from collections import defaultdict
from typing import Literal, Optional

from app.schemas import BoundingBox, DetectionItem
from app.services.catalog import EquipmentCatalog
from app.services.perception.detector import RawDetection


STAGE_WIDTH = 400.0
STAGE_HEIGHT = 220.0


def project_pixel_box_to_stage(
    x_px: float,
    y_px: float,
    w_px: float,
    h_px: float,
    img_w: int,
    img_h: int,
) -> tuple[float, float, float, float]:
    """
    Project raw pixel box (x, y, w, h) onto the 400x220 SVG cover-crop ViewBox
    (`object-fit: cover` / `xMidYMid slice`) as specified in docs/API_CONTRACT.md.
    """
    scale = max(STAGE_WIDTH / float(img_w), STAGE_HEIGHT / float(img_h))
    offset_x = (img_w * scale - STAGE_WIDTH) / 2.0
    offset_y = (img_h * scale - STAGE_HEIGHT) / 2.0

    x = x_px * scale - offset_x
    y = y_px * scale - offset_y
    w = w_px * scale
    h = h_px * scale

    # Clip to stage bounds so boxes cropped by cover-fit stay valid inside [0..400, 0..220]
    x1 = max(0.0, min(STAGE_WIDTH, x))
    y1 = max(0.0, min(STAGE_HEIGHT, y))
    x2 = max(0.0, min(STAGE_WIDTH, x + w))
    y2 = max(0.0, min(STAGE_HEIGHT, y + h))

    return (
        round(x1, 1),
        round(y1, 1),
        round(max(4.0, x2 - x1), 1),
        round(max(4.0, y2 - y1), 1),
    )


def choose_label_pos(
    x: float,
    y: float,
    index_in_group: int,
    total_in_group: int,
    is_flagged: bool = False,
) -> Optional[Literal["tl", "bl", "tr", "tli"]]:
    """Avoid cluttered overlapping tags in dense clusters while keeping key boxes labeled."""
    if not is_flagged and total_in_group > 3 and index_in_group >= 2:
        return None
    if y < 14.0:
        return "tli"
    if x > 300.0:
        return "tr"
    if y > 175.0:
        return "tl"
    return "tl" if index_in_group % 2 == 0 else "bl"


def group_and_format_detections(
    raw_detections: list[RawDetection],
    img_w: int,
    img_h: int,
    catalog: EquipmentCatalog,
    flag_threshold: float = 0.70,
) -> list[DetectionItem]:
    """
    Block 2 · Step 3 (COUNT & GROUP):
      - Projects all raw pixel detections into the 400x220 stage ViewBox.
      - Keeps ALL classes the model predicts (resolved via dynamic EquipmentCatalog).
      - Splits detections into:
          * Confident (>= flag_threshold): grouped by class_key with aggregated count & boxes.
          * Low-score (< flag_threshold): individual flagged items routed to Block 3 Human Check.
    """
    confident_by_class: dict[str, list[tuple[RawDetection, tuple[float, float, float, float]]]] = defaultdict(list)
    flagged_list: list[tuple[RawDetection, tuple[float, float, float, float]]] = []

    for det in raw_detections:
        projected = project_pixel_box_to_stage(
            det.x_px, det.y_px, det.w_px, det.h_px, img_w, img_h
        )
        if det.score < flag_threshold:
            flagged_list.append((det, projected))
        else:
            spec = catalog.resolve_spec(det.raw_label)
            confident_by_class[spec.class_key].append((det, projected))

    items: list[DetectionItem] = []

    # Sort confident groups: highest operational power impact first, then count
    def _group_sort_key(entry: tuple[str, list[tuple[RawDetection, tuple[float, float, float, float]]]]) -> tuple[float, int, str]:
        class_key, members = entry
        spec = catalog.resolve_spec(class_key)
        power_impact = spec.watts * spec.hours_per_day * len(members)
        return (-power_impact, -len(members), class_key)

    for class_key, members in sorted(confident_by_class.items(), key=_group_sort_key):
        spec = catalog.resolve_spec(class_key)
        # Highest confidence boxes first so they receive the floating label pills
        members_sorted = sorted(members, key=lambda pair: -pair[0].score)
        total = len(members_sorted)
        boxes: list[BoundingBox] = []
        for idx, (det, (x, y, w, h)) in enumerate(members_sorted):
            boxes.append(
                BoundingBox(
                    x=x,
                    y=y,
                    w=w,
                    h=h,
                    conf=round(det.score, 2),
                    label_pos=choose_label_pos(x, y, idx, total, is_flagged=False),
                )
            )

        mean_conf = round(sum(det.score for det, _ in members_sorted) / total, 2)
        items.append(
            DetectionItem(
                id=f"det-{class_key}",
                class_key=spec.class_key,
                raw_label=members_sorted[0][0].raw_label,
                name=spec.plural,
                category=spec.category,
                color=spec.color,
                qty=total,
                original_qty=total,
                watts=spec.watts,
                hours_per_day=spec.hours_per_day,
                embodied_per_unit_kg=spec.embodied_per_unit_kg,
                confidence=mean_conf,
                flagged=False,
                flag_status="none",
                merged_into_id=None,
                boxes=boxes,
            )
        )

    # Emit each low-confidence detection individually for Block 3 Human Check
    for idx, (det, (x, y, w, h)) in enumerate(sorted(flagged_list, key=lambda p: p[0].score)):
        spec = catalog.resolve_spec(det.raw_label)
        flag_id = f"flagged-{spec.class_key}" if idx == 0 else f"flagged-{spec.class_key}-{idx + 1}"
        items.append(
            DetectionItem(
                id=flag_id,
                class_key=spec.class_key,
                raw_label=det.raw_label,
                name=f"{spec.singular}?",
                category="Low score · check",
                color=spec.color,
                qty=1,
                original_qty=1,
                watts=spec.watts,
                hours_per_day=spec.hours_per_day,
                embodied_per_unit_kg=spec.embodied_per_unit_kg,
                confidence=round(det.score, 2),
                flagged=True,
                flag_status="pending",
                merged_into_id=None,
                boxes=[
                    BoundingBox(
                        x=x,
                        y=y,
                        w=w,
                        h=h,
                        conf=round(det.score, 2),
                        label_pos=choose_label_pos(x, y, 0, 1, is_flagged=True),
                    )
                ],
            )
        )

    return items
