from __future__ import annotations

import hashlib
import json
import re
from dataclasses import asdict, dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.config import BACKEND_ROOT, Settings, get_settings


# High-contrast, colorblind-conscious palette for dynamically discovered model classes
DYNAMIC_PALETTE = [
    "#0B6B4F",
    "#1D4ED8",
    "#6D4AFF",
    "#0E7490",
    "#B83276",
    "#C2410C",
    "#3F6212",
    "#475569",
    "#92400E",
    "#0F766E",
    "#7C2D12",
    "#4338CA",
    "#9D174D",
    "#15803D",
    "#1E40AF",
    "#6B21A8",
]

# Maps common dataset synonyms (COCO, Open Images, LabEquipVis, Objectron, RGB-D)
# to canonical keys in our D3/D5 reference catalogs while preserving ALL other
# model classes verbatim instead of collapsing them.
CLASS_ALIASES: dict[str, str] = {
    "monitors": "monitor",
    "computer_monitor": "monitor",
    "tvmonitor": "monitor",
    "screen": "monitor",
    "display": "monitor",
    "lcd": "monitor",
    "cpus": "cpu",
    "desktop": "cpu",
    "desktop_cpu": "cpu",
    "desktop_computer": "cpu",
    "desktop_tower": "cpu",
    "pc": "cpu",
    "computer": "cpu",
    "computer_tower": "cpu",
    "tower": "cpu",
    "system_unit": "cpu",
    "workstation": "cpu",
    "laptops": "laptop",
    "notebook": "laptop",
    "ac_unit": "ac",
    "ac_units": "ac",
    "air_conditioner": "ac",
    "airconditioner": "ac",
    "split_ac": "ac",
    "hvac": "ac",
    "projectors": "projector",
    "video_projector": "projector",
    "beamer": "projector",
    "keyboards": "keyboard",
    "computer_keyboard": "keyboard",
    "mice": "mouse",
    "computer_mouse": "mouse",
    "chairs": "chair",
    "office_chair": "chair",
    "swivel_chair": "chair",
    "desk_chair": "chair",
    "seat": "chair",
    "stool": "chair",
    "desks": "desk",
    "office_desk": "desk",
    "computer_desk": "desk",
    "tables": "table",
    "conference_table": "table",
    "printers": "printer",
    "laser_printer": "printer",
    "scanners": "scanner",
    "television": "tv",
    "tvs": "tv",
    "smart_board": "smartboard",
    "digital_board": "smartboard",
    "interactive_whiteboard": "smartboard",
    "dc_power_supply": "power_supply",
    "whiteboards": "whiteboard",
    "routers": "router",
    "wifi_router": "router",
    "access_point": "router",
    "switch": "network_switch",
    "ethernet_switch": "network_switch",
    "servers": "server",
    "server_rack": "server",
    "tablets": "tablet",
    "ipad": "tablet",
    "cell_phone": "phone",
    "mobile_phone": "phone",
    "smartphone": "phone",
    "telephone": "phone",
    "speakers": "speaker",
    "loudspeaker": "speaker",
    "webcams": "webcam",
    "camera": "webcam",
    "headphones": "headset",
    "headsets": "headset",
    "fans": "fan",
    "ceiling_fan": "fan",
    "electric_fan": "fan",
    "space_heater": "heater",
    "lamps": "lamp",
    "desk_lamp": "lamp",
    "table_lamp": "lamp",
    "light_fixture": "ceiling_light",
    "ceiling_lamp": "ceiling_light",
    "fridge": "refrigerator",
    "refrigerators": "refrigerator",
    "water_dispenser": "water_cooler",
    "microwaves": "microwave",
    "microwave_oven": "microwave",
    "coffee_machine": "coffee_maker",
    "cabinets": "cabinet",
    "filing_cabinet": "cabinet",
    "bookcase": "bookshelf",
    "bookshelves": "bookshelf",
    "shelf": "bookshelf",
    "couch": "sofa",
    "sofas": "sofa",
    "benches": "bench",
    "waste_container": "trash_bin",
    "garbage_bin": "trash_bin",
    "trash_can": "trash_bin",
    "extension_cord": "power_strip",
    "surge_protector": "power_strip",
}


@dataclass(frozen=True)
class EquipmentSpec:
    class_key: str
    plural: str
    singular: str
    category: str
    watts: float
    hours_per_day: float
    embodied_per_unit_kg: float
    color: str
    source: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _slugify(raw: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "_", str(raw or "").strip().lower()).strip("_")
    return cleaned or "unknown_item"


def _humanize(key: str) -> str:
    words = [w for w in key.split("_") if w]
    if not words:
        return "Equipment"
    return " ".join(w.upper() if w in {"ac", "cpu", "tv", "ups", "led", "pc", "3d"} else w.capitalize() for w in words)


def _pluralize(singular: str) -> str:
    low = singular.lower()
    if low.endswith("s") or low.endswith("x") or low.endswith("ch") or low.endswith("sh"):
        return f"{singular}es" if not low.endswith("s") else singular
    if low.endswith("y") and len(singular) > 1 and low[-2] not in "aeiou":
        return f"{singular[:-1]}ies"
    return f"{singular}s"


def _deterministic_color(class_key: str) -> str:
    digest = hashlib.sha256(class_key.encode("utf-8")).digest()
    idx = int.from_bytes(digest[:2], "big") % len(DYNAMIC_PALETTE)
    return DYNAMIC_PALETTE[idx]


class EquipmentCatalog:
    """Dynamic registry unifying D3 Boavizta, D4 Ember, D5 IPCC EFDB, and any D1 model class."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        data_dir = BACKEND_ROOT / "data"

        self.d3_raw = self._load_json(data_dir / "d3_boavizta_specs.json")
        self.d4_raw = self._load_json(data_dir / "d4_ember_grid_factors.json")
        self.d5_raw = self._load_json(data_dir / "d5_ipcc_efdb_factors.json")
        self.d1_lab_raw = self._load_json(data_dir / "d1_lab_equipment_specs.json")

        self.fallback_defaults: dict[str, Any] = self.d5_raw.get(
            "fallback_defaults",
            {"category": "Detected Equipment", "watts": 0, "hours_per_day": 0, "embodied_per_unit_kg": 25},
        )

        self._specs: dict[str, EquipmentSpec] = {}
        self._load_reference_specs(self.d3_raw, source_tag=f"D3 Boavizta v{self.d3_raw.get('version', '1')}")
        self._load_reference_specs(self.d5_raw, source_tag=f"D5 IPCC EFDB v{self.d5_raw.get('version', '1')}")
        self._load_reference_specs(
            self.d1_lab_raw,
            source_tag=f"D1 LabEquipVis + D5 IPCC v{self.d1_lab_raw.get('version', '1')}",
        )

        # Load optional D1 class_map.json (skipped cleanly if not provided yet)
        self.class_id_map: dict[int, str] = {}
        self.class_map_loaded: bool = False
        self.class_map_meta: dict[str, Any] = {}
        self.ignored_labels: set[str] = set()
        self._load_optional_class_map(settings.resolve_path(settings.class_map_path))

    @staticmethod
    def _load_json(path: Path) -> dict[str, Any]:
        if not path.exists():
            return {}
        return json.loads(path.read_text(encoding="utf-8"))

    def _load_reference_specs(self, payload: dict[str, Any], source_tag: str) -> None:
        for key, item in payload.get("classes", {}).items():
            norm_key = _slugify(key)
            singular = item.get("singular") or _humanize(norm_key)
            plural = item.get("plural") or _pluralize(singular)
            self._specs[norm_key] = EquipmentSpec(
                class_key=norm_key,
                plural=plural,
                singular=singular,
                category=item.get("category", "Equipment"),
                watts=float(item.get("watts", 0)),
                hours_per_day=float(item.get("hours_per_day", 0)),
                embodied_per_unit_kg=float(item.get("embodied_per_unit_kg", 25)),
                color=item.get("color") or _deterministic_color(norm_key),
                source=source_tag,
            )

    def _load_optional_class_map(self, path: Path) -> None:
        if not path.exists():
            return
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return

        # Support either {"classes": {"0": "monitor", ...}}, {"0": "monitor", ...}, or ["monitor", ...]
        raw_classes = data.get("classes", data) if isinstance(data, dict) else data
        if isinstance(data, dict):
            self.class_map_meta = {
                k: v
                for k, v in data.items()
                if k in {"box_format", "box_coord_scale", "ensemble", "input_size", "recommended_conf_min", "ignore_at_inference"}
            }
        self.ignored_labels: set[str] = {
            _slugify(lbl) for lbl in (self.class_map_meta.get("ignore_at_inference") or []) if isinstance(lbl, str)
        }

        if isinstance(raw_classes, list):
            for idx, label in enumerate(raw_classes):
                if isinstance(label, str) and label.strip():
                    self.class_id_map[idx] = label.strip()
        elif isinstance(raw_classes, dict):
            for k, label in raw_classes.items():
                if str(k).startswith("_"):
                    continue
                try:
                    idx = int(k)
                except (TypeError, ValueError):
                    continue
                if isinstance(label, str) and label.strip():
                    self.class_id_map[idx] = label.strip()

        self.class_map_loaded = len(self.class_id_map) > 0
        # Ensure every class from the D1 model map is registered in the catalog
        for label in self.class_id_map.values():
            self.resolve_spec(label)

    def normalize_class_key(self, raw_label: str) -> str:
        """Normalize a raw label to a canonical catalog key WITHOUT collapsing unknown classes."""
        slug = _slugify(raw_label)
        if slug in CLASS_ALIASES:
            return CLASS_ALIASES[slug]
        return slug

    def is_ignored_label(self, raw_label: str) -> bool:
        """True for auxiliary sink classes (e.g. `person`) trained to absorb false positives."""
        return _slugify(raw_label) in self.ignored_labels or self.normalize_class_key(raw_label) in self.ignored_labels

    def label_for_class_id(self, class_id: int) -> str:
        """Resolve an integer model class ID to its label, or a clean placeholder if class_map is deferred."""
        if class_id in self.class_id_map:
            return self.class_id_map[class_id]
        return f"class_{class_id}"

    def resolve_spec(self, raw_label: str) -> EquipmentSpec:
        """Return reference specs for ANY class the model classifies (known or dynamically synthesized)."""
        key = self.normalize_class_key(raw_label)
        if key in self._specs:
            return self._specs[key]

        singular = _humanize(key)
        plural = _pluralize(singular)
        spec = EquipmentSpec(
            class_key=key,
            plural=plural,
            singular=singular,
            category=str(self.fallback_defaults.get("category", "Detected Equipment")),
            watts=float(self.fallback_defaults.get("watts", 0)),
            hours_per_day=float(self.fallback_defaults.get("hours_per_day", 0)),
            embodied_per_unit_kg=float(self.fallback_defaults.get("embodied_per_unit_kg", 25)),
            color=_deterministic_color(key),
            source="Dynamic Default (awaiting D3/D5 spec)",
        )
        self._specs[key] = spec
        return spec

    def list_specs(self) -> list[EquipmentSpec]:
        return sorted(self._specs.values(), key=lambda s: (s.category, s.plural))

    def get_grid_profile(self, region: str | None = None) -> dict[str, Any]:
        code = (region or self.settings.grid_region or "EGY").upper()
        regions = self.d4_raw.get("regions", {})
        if code in regions:
            entry = dict(regions[code])
            entry["region"] = code
            return entry
        return {
            "region": code,
            "name": code,
            "grid_factor_kg_per_kwh": self.settings.grid_factor_kg_per_kwh,
            "workdays_per_year": self.settings.workdays_per_year,
        }

    def reference_sources(self) -> dict[str, str]:
        return {
            "D3_boavizta": f"{self.d3_raw.get('source', 'D3 Boavizta')} (v{self.d3_raw.get('version', '1')})",
            "D4_ember": f"{self.d4_raw.get('source', 'D4 Ember')} (v{self.d4_raw.get('version', '1')})",
            "D5_ipcc_efdb": f"{self.d5_raw.get('source', 'D5 IPCC EFDB')} (v{self.d5_raw.get('version', '1')})",
        }


@lru_cache(maxsize=1)
def get_catalog() -> EquipmentCatalog:
    return EquipmentCatalog(get_settings())
