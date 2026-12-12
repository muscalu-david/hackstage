import io

import pytest
from PIL import Image

from droploop.config import Settings, get_settings
from droploop.llm.client import _load_downscaled_jpeg, verify_connection
from droploop.models import Diagnosis, Hook, NextVariantParams, Variant, VideoMetrics


def test_settings_loads_gemini_key_as_secret() -> None:
    get_settings.cache_clear()
    settings = get_settings()
    assert settings.gemini_model == "gemini-2.5-flash"
    # SecretStr masks the raw value when converted to string/repr
    assert "AQ." not in repr(settings.gemini_api_key)
    assert len(settings.require_gemini_key()) > 10


def test_missing_key_raises_clear_error() -> None:
    settings = Settings(_env_file=None, gemini_api_key="")
    with pytest.raises(RuntimeError, match="GEMINI_API_KEY"):
        settings.require_gemini_key()


def test_image_downscaling_respects_max_side() -> None:
    img = Image.new("RGB", (3000, 2000), color=(20, 40, 60))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    jpeg_bytes = _load_downscaled_jpeg(buf.getvalue(), max_side=1568)
    with Image.open(io.BytesIO(jpeg_bytes)) as out:
        assert max(out.size) == 1568
        assert out.format == "JPEG"


def test_insights_models_roundtrip() -> None:
    metrics = VideoMetrics(
        file="studio.png",
        views=12500,
        avg_watch=4.2,
        completion=21.5,
        drop_at_2s=36.0,
        retention=[[0, 100], [2, 64], [16, 30]],
    )
    variant = Variant(
        id="v1",
        name="V1 · Hook #1",
        hook=Hook(id="h1", start=62.0, end=78.0, score=0.91),
        lang="RO",
        text="POV: ai prins refrenul ăsta live",
    )
    diag = Diagnosis(
        problems=["Scădere la 2s"],
        next=NextVariantParams(first_shot="close_up", max_words=5, beats_per_shot=2),
    )
    assert VideoMetrics.model_validate_json(metrics.model_dump_json()) == metrics
    assert Variant.model_validate_json(variant.model_dump_json()).id == "v1"
    assert Diagnosis.model_validate_json(diag.model_dump_json()) == diag


@pytest.mark.llm
def test_gemini_live_connection() -> None:
    reply = verify_connection()
    assert reply
