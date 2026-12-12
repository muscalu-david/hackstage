"""The whole chain on synthetic media: create -> analyze -> render -> insights."""

import subprocess
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from droploop import pipeline, storage
from droploop.config import SAMPLE_RATE as SR
from droploop.models import VideoMetrics
from tests.conftest import synth_song

pytestmark = pytest.mark.slow


def _video(path: Path, audio: Path, seconds: int, size: str) -> Path:
    src = f"testsrc=size={size}:rate=30:d={seconds}"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", src, "-i", str(audio),
         "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(path)],
        check=True,
    )  # fmt: skip
    return path


def test_end_to_end(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(storage, "PROJECTS_DIR", tmp_path / "projects")
    src = tmp_path / "src"
    src.mkdir()
    song = synth_song()
    sf.write(src / "master.wav", song, SR)
    noise = np.random.default_rng(0)
    sf.write(src / "live.wav", song[24 * SR : 44 * SR] + noise.normal(0, 0.05, 20 * SR), SR)
    sf.write(src / "crowd.wav", noise.normal(0, 0.2, 12 * SR), SR)
    clips = [
        _video(src / "stage.mov", src / "live.wav", 20, "1920x1080"),
        _video(src / "crowd.mp4", src / "crowd.wav", 12, "720x1280"),
    ]

    p = pipeline.create_project("demo", src / "master.wav", clips, title="Test - Song")
    assert p.master.url == "/files/demo/input/master.wav"
    assert [c.name for c in p.clips] == ["crowd.mp4", "stage.mov"]

    p = pipeline.analyze("demo", use_llm=False, use_lyrics=False)
    assert p.status == "analyzed" and len(p.analysis.hooks) == 3
    stage = next(c for c in p.clips if c.name == "stage.mov")
    crowd = next(c for c in p.clips if c.name == "crowd.mp4")
    assert stage.lip_sync and not crowd.lip_sync
    assert abs(stage.master_span[0] - 24.0) < 0.5

    again = pipeline.analyze("demo", use_llm=False, use_lyrics=False)  # from cache
    assert again.analysis == p.analysis and again.clips == p.clips

    p = pipeline.render("demo", count=2, langs=["ro", "en"], use_llm=True)  # Claude off: fallback
    assert p.status == "done" and [v.lang for v in p.variants] == ["ro", "en"]
    for v in p.variants:
        assert v.output_url == f"/files/demo/output/{v.id}_preview.mp4"
        assert (storage.project_dir("demo") / "output" / f"{v.id}_preview.mp4").stat().st_size > 0
        assert any(s.lip_sync for s in v.shots)  # the chorus that was filmed

    metrics = VideoMetrics(file="s.png", avg_watch=3, completion=12, drop_at_2s=45,
                           retention=[(0, 100), (2, 55), (16, 12)])  # fmt: skip
    monkeypatch.setattr(pipeline, "read_metrics", lambda _path: metrics)
    p = pipeline.insights("demo", tmp_path / "s.png", variant_id="v2")
    assert [v.id for v in p.variants] == ["v1", "v2", "v3"]
    fixed = p.variants[-1]
    assert fixed.corrected_from == "v2" and fixed.first_shot == "close_up"
    assert fixed.output_url and p.insights[-1].corrected_id == "v3"

    saved = storage.load("demo")  # everything above is in project.json
    assert saved == p


def test_failure_is_recorded(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(storage, "PROJECTS_DIR", tmp_path)
    storage.create("empty")
    with pytest.raises(ValueError):
        pipeline.render("empty")
    p = storage.load("empty")
    assert p.status == "error" and "analyze" in p.error
