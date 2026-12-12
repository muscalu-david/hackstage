"""Single Gemini (Google AI Studio) client module for DropLoop."""

from __future__ import annotations

import io
import logging
from pathlib import Path

from google import genai
from google.genai import types
from PIL import Image
from pydantic import BaseModel

from droploop.config import Settings, get_settings
from droploop.llm.prompts import (
    CLASSIFY_CLIP_PROMPT,
    SCREENSHOT_METRICS_PROMPT,
    build_captions_prompt,
    build_diagnosis_prompt,
    build_hook_selection_prompt,
)
from droploop.models import (
    CaptionBatch,
    ClipClassification,
    Diagnosis,
    Hook,
    HookSelection,
    Variant,
    VideoMetrics,
)

logger = logging.getLogger(__name__)


def get_client(settings: Settings | None = None) -> genai.Client:
    """Create a Google GenAI client using GEMINI_API_KEY from backend/.env."""
    cfg = settings or get_settings()
    api_key = cfg.require_gemini_key()
    return genai.Client(api_key=api_key)


def _load_downscaled_jpeg(source: Path | bytes, max_side: int) -> bytes:
    """Downscale an image so its long side is <= max_side and encode as JPEG bytes."""
    raw = source.read_bytes() if isinstance(source, Path) else source
    with Image.open(io.BytesIO(raw)) as img:
        rgb = img.convert("RGB")
        rgb.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        rgb.save(buf, format="JPEG", quality=85)
        return buf.getvalue()


def _generate_structured[T: BaseModel](
    contents: list[object] | str,
    schema: type[T],
    settings: Settings | None = None,
) -> T:
    """Call Gemini with structured JSON output validated by a Pydantic model."""
    cfg = settings or get_settings()
    client = get_client(cfg)
    response = client.models.generate_content(
        model=cfg.gemini_model,
        contents=contents,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=schema,
        ),
    )
    if response.parsed is not None and isinstance(response.parsed, schema):
        return response.parsed
    if not response.text:
        raise RuntimeError("Gemini returned an empty response.")
    return schema.model_validate_json(response.text)


def classify_clip(
    keyframe_paths: list[Path],
    duration: float,
    width: int,
    height: int,
    has_audio: bool,
    settings: Settings | None = None,
) -> ClipClassification:
    """Classify a raw clip from its extracted keyframes."""
    cfg = settings or get_settings()
    prompt = CLASSIFY_CLIP_PROMPT.format(
        duration=duration,
        width=width,
        height=height,
        has_audio=has_audio,
    )
    parts: list[object] = [prompt]
    for kf in keyframe_paths[:3]:
        img_bytes = _load_downscaled_jpeg(kf, cfg.max_image_side)
        parts.append(types.Part.from_bytes(data=img_bytes, mime_type="image/jpeg"))
    logger.info(
        "Classifying clip with %d keyframes via %s",
        len(keyframe_paths[:3]),
        cfg.gemini_model,
    )
    return _generate_structured(parts, ClipClassification, cfg)


def select_best_hook(
    candidates: list[Hook],
    settings: Settings | None = None,
) -> HookSelection:
    """Ask Gemini to choose the strongest hook among audio candidates."""
    if not candidates:
        raise ValueError("At least one hook candidate is required.")
    prompt = build_hook_selection_prompt(candidates)
    return _generate_structured(prompt, HookSelection, settings)


def generate_localized_captions(
    lyrics: str,
    mood: str,
    langs: list[str],
    variants_per_lang: int = 2,
    settings: Settings | None = None,
) -> CaptionBatch:
    """Generate localized UGC text overlays, captions, and hashtags."""
    prompt = build_captions_prompt(lyrics, mood, langs, variants_per_lang)
    return _generate_structured(prompt, CaptionBatch, settings)


def extract_studio_metrics(
    screenshot: Path | bytes,
    settings: Settings | None = None,
) -> VideoMetrics:
    """Read TikTok Studio analytics metrics and retention curve from a screenshot."""
    cfg = settings or get_settings()
    img_bytes = _load_downscaled_jpeg(screenshot, cfg.max_image_side)
    parts: list[object] = [
        SCREENSHOT_METRICS_PROMPT,
        types.Part.from_bytes(data=img_bytes, mime_type="image/jpeg"),
    ]
    metrics = _generate_structured(parts, VideoMetrics, cfg)
    if isinstance(screenshot, Path):
        metrics.file = screenshot.name
    return metrics


def diagnose_variant(
    metrics: VideoMetrics,
    variant: Variant,
    settings: Settings | None = None,
) -> Diagnosis:
    """Diagnose drop-off causes and produce next-variant parameters."""
    prompt = build_diagnosis_prompt(metrics, variant)
    return _generate_structured(prompt, Diagnosis, settings)


def verify_connection(settings: Settings | None = None) -> str:
    """Run a minimal live check against Google AI Studio to confirm the API key works."""
    cfg = settings or get_settings()
    client = get_client(cfg)
    response = client.models.generate_content(
        model=cfg.gemini_model,
        contents="Reply with OK only.",
    )
    return (response.text or "").strip()
