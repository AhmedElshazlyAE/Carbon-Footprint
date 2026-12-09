from __future__ import annotations

import numpy as np

from app.config import Settings
from app.services.catalog import EquipmentCatalog
from app.services.perception.detector import decode_model_box_to_pixels


def test_exact_d1_99_class_map_loads_completely() -> None:
    settings = Settings()
    catalog = EquipmentCatalog(settings)

    assert catalog.class_map_loaded is True
    assert len(catalog.class_id_map) == 99
    assert set(catalog.class_id_map.keys()) == set(range(99))
    assert catalog.class_map_meta.get("box_format") == "yxyx"
    assert catalog.class_map_meta.get("box_coord_scale") == "normalized"

    # Spot-check canonical IT/HVAC/room classes from the D1 99-class PDF
    expected_canonical = {
        0: "ac",              # air_conditioner
        8: "phone",           # cell_phone
        9: "chair",           # chair
        10: "monitor",        # computer_monitor
        12: "power_supply",   # dc_power_supply
        14: "cpu",            # desktop_tower
        15: "smartboard",     # digital_board
        23: "keyboard",       # keyboard
        24: "laptop",         # laptop
        26: "ceiling_light",  # light_fixture
        61: "mouse",          # mouse
        77: "projector",      # projector
    }
    for cid, canonical_key in expected_canonical.items():
        raw_label = catalog.label_for_class_id(cid)
        spec = catalog.resolve_spec(raw_label)
        assert spec.class_key == canonical_key, f"ID {cid} ({raw_label}) mapped to {spec.class_key}"

    # Verify ALL 99 classes have explicit reference specs (no generic fallback left behind)
    for cid in range(99):
        raw_label = catalog.label_for_class_id(cid)
        spec = catalog.resolve_spec(raw_label)
        assert not spec.source.startswith("Dynamic Default"), f"Missing explicit spec for ID {cid}: {raw_label}"
        assert spec.embodied_per_unit_kg > 0
        assert spec.watts >= 0
        assert spec.color.startswith("#")


def test_pdf_normalized_yxyx_box_conversion_exact_match() -> None:
    """Matches Section 2 of the Fusion Team PDF: ymin, xmin, ymax, xmax -> xmin*W, ymin*H, xmax*W, ymax*H."""
    W, H = 1376, 768
    box = np.array([0.20, 0.10, 0.70, 0.60], dtype=np.float32)  # [ymin, xmin, ymax, xmax]

    x, y, w, h = decode_model_box_to_pixels(
        raw_box=box,
        orig_w=W,
        orig_h=H,
        model_input_size=640,
        box_format="yxyx",
        coord_scale="normalized",
    )

    assert round(x, 2) == round(0.10 * W, 2)
    assert round(y, 2) == round(0.20 * H, 2)
    assert round(x + w, 2) == round(0.60 * W, 2)
    assert round(y + h, 2) == round(0.70 * H, 2)


def test_catalog_ignores_auxiliary_person_sink_class(tmp_path) -> None:
    import json

    cmap_file = tmp_path / "class_map_v2.json"
    cmap_file.write_text(
        json.dumps(
            {
                "ignore_at_inference": ["person"],
                "classes": {"0": "air_conditioner", "90": "person"},
            }
        ),
        encoding="utf-8",
    )
    catalog = EquipmentCatalog(Settings(class_map_path=str(cmap_file)))
    assert catalog.is_ignored_label("person") is True
    assert catalog.is_ignored_label("air_conditioner") is False
