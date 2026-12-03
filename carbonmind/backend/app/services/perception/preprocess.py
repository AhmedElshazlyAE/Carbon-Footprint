from __future__ import annotations

import io
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError


ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}


class InvalidImageError(ValueError):
    """Raised when an uploaded file is not a supported or valid room image."""


@dataclass(frozen=True)
class PreprocessedImage:
    """Outputs of Block 2 · Step 1 (PREPROCESS)."""

    original_rgb: Image.Image
    orig_width: int
    orig_height: int
    model_input_size: int
    # Shape: (1, H, W, 3), dtype float32 in [0.0, 1.0]
    tensor: np.ndarray
    # Prepared smaller JPEG bytes for multimodal Gemini 3 Flash vision calls
    vlm_jpeg_bytes: bytes
    content_type: str


def preprocess_room_image(
    image_bytes: bytes,
    model_input_size: int = 640,
    max_upload_bytes: int = 15 * 1024 * 1024,
    vlm_max_dim: int = 1024,
) -> PreprocessedImage:
    """
    Validate, EXIF-orient, convert to 3-ch RGB, resize to 640x640 float32 [0..1],
    and also produce a compact JPEG copy for multimodal Gemini 3 Flash inspection.
    """
    if not image_bytes:
        raise InvalidImageError("Uploaded image file is empty.")
    if len(image_bytes) > max_upload_bytes:
        limit_mb = max_upload_bytes // (1024 * 1024)
        raise InvalidImageError(f"Image exceeds the maximum allowed size of {limit_mb} MB.")

    try:
        with Image.open(io.BytesIO(image_bytes)) as opened:
            fmt = (opened.format or "").upper()
            if fmt not in ALLOWED_FORMATS:
                raise InvalidImageError(
                    "Unsupported image format. Upload a JPEG, PNG, or WebP room photo."
                )
            oriented = ImageOps.exif_transpose(opened)
            rgb = oriented.convert("RGB")
    except InvalidImageError:
        raise
    except (UnidentifiedImageError, OSError) as exc:
        raise InvalidImageError(
            "Could not decode image file. Upload a valid JPEG, PNG, or WebP room photo."
        ) from exc

    orig_w, orig_h = rgb.size
    if orig_w < 16 or orig_h < 16:
        raise InvalidImageError("Image dimensions are too small for room analysis.")

    # Block 2 · Step 1: 3-ch RGB, 640x640, float32 normalized to [0.0, 1.0]
    resized = rgb.resize((model_input_size, model_input_size), Image.Resampling.BILINEAR)
    arr = np.asarray(resized, dtype=np.float32) / 255.0
    tensor = np.expand_dims(arr, axis=0)

    # Compact JPEG for Gemini 3 Flash multimodal calls (keeps token & bandwidth usage low)
    vlm_img = rgb.copy()
    vlm_img.thumbnail((vlm_max_dim, vlm_max_dim), Image.Resampling.LANCZOS)
    vlm_buf = io.BytesIO()
    vlm_img.save(vlm_buf, format="JPEG", quality=85, optimize=True)

    mime_map = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
    return PreprocessedImage(
        original_rgb=rgb,
        orig_width=orig_w,
        orig_height=orig_h,
        model_input_size=model_input_size,
        tensor=tensor,
        vlm_jpeg_bytes=vlm_buf.getvalue(),
        content_type=mime_map.get(fmt, "image/jpeg"),
    )
