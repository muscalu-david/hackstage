import subprocess
from pathlib import Path

import pytest

from droploop.ingest.extract_audio import SAMPLE_RATE, extract_audio
from droploop.ingest.probe import has_audio, probe, scan_clips

pytestmark = pytest.mark.slow


def _make_clip(path: Path, audio: bool = True) -> Path:
    """2s 720x1280 test video at 30 fps, optionally with a 440 Hz tone. No real media needed."""
    args = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=720x1280:rate=30:d=2"]
    if audio:
        args += ["-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-shortest"]
    subprocess.run([*args, "-c:v", "libx264", "-pix_fmt", "yuv420p", str(path)], check=True)
    return path


def test_probe_and_extract(tmp_path: Path) -> None:
    (tmp_path / "input" / "clips").mkdir(parents=True)
    clip = _make_clip(tmp_path / "input" / "clips" / "a.mp4")

    info = probe(clip, tmp_path)
    assert (info.width, info.height, info.fps) == (720, 1280, 30.0)
    assert info.duration == pytest.approx(2.0, abs=0.1)
    assert info.path == "input/clips/a.mp4"

    wav = extract_audio(clip, tmp_path / "cache")
    assert wav is not None and wav.exists()
    audio = probe(wav, tmp_path)
    assert audio.width is None
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=sample_rate,channels",
         "-of", "csv=p=0", str(wav)],
        check=True, capture_output=True, text=True,
    ).stdout.strip()  # fmt: skip
    assert out == f"{SAMPLE_RATE},1"

    mtime = wav.stat().st_mtime
    assert extract_audio(clip, tmp_path / "cache") == wav  # second call: cache hit
    assert wav.stat().st_mtime == mtime


def test_silent_and_broken_clips(tmp_path: Path) -> None:
    clips = tmp_path / "clips"
    clips.mkdir()
    silent = _make_clip(clips / "b_silent.mp4", audio=False)
    (clips / "c_broken.mov").write_bytes(b"not a video")
    _make_clip(clips / "a.mp4")
    (clips / "notes.txt").write_text("ignored")

    assert not has_audio(silent)
    assert extract_audio(silent, tmp_path / "cache") is None

    found = scan_clips(clips, tmp_path)
    assert [(c.id, c.name, c.status) for c in found] == [
        ("c1", "a.mp4", "ok"),
        ("c2", "b_silent.mp4", "ok"),
        ("c3", "c_broken.mov", "error"),
    ]
