import json
import subprocess
from pathlib import Path

import pytest

from droploop.ingest.probe import probe
from droploop.models import Clip, Hook, Shot, Variant
from droploop.render.renderer import render_variant

pytestmark = pytest.mark.slow


def _ffmpeg(*args: str) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def test_render_variant_is_9x16_with_master_audio(tmp_path: Path) -> None:
    inp = tmp_path / "input"
    inp.mkdir()
    # a landscape and a portrait clip, both with their own (wrong) audio, and a 20s master
    _ffmpeg(
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=1280x720:rate=25:d=6",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=220:duration=6",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-shortest",
        str(inp / "wide.mp4"),
    )
    _ffmpeg(
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=720x1280:rate=30:d=6",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        str(inp / "tall.mp4"),
    )
    _ffmpeg("-f", "lavfi", "-i", "sine=frequency=440:duration=20", str(inp / "master.wav"))

    clips = [
        Clip(id="c1", name="wide.mp4", status="ok", file=probe(inp / "wide.mp4", tmp_path)),
        Clip(id="c2", name="tall.mp4", status="ok", file=probe(inp / "tall.mp4", tmp_path)),
    ]
    hook = Hook(id="h1", start=4.0, end=8.0, score=1, reason="t")
    shots = [
        Shot(index=i, start=4 + i, end=5 + i, clip_id=f"c{i % 2 + 1}", clip_start=i * 0.5,
             lip_sync=False)
        for i in range(4)
    ]  # fmt: skip
    variant = Variant(
        id="v1", name="V1", hook=hook, lang="ro", first_shot="close_up", beats_per_shot=2,
        text="POV: ai prins refrenul ăsta live, în primul rând", shots=shots,
    )  # fmt: skip

    out = render_variant(variant, clips, inp / "master.wav", tmp_path, tmp_path / "out" / "v1.mp4")

    info = json.loads(subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams",
         str(out)], check=True, capture_output=True, text=True).stdout)  # fmt: skip
    video = next(s for s in info["streams"] if s["codec_type"] == "video")
    audio = [s for s in info["streams"] if s["codec_type"] == "audio"]
    assert (video["width"], video["height"]) == (720, 1280)
    assert video["codec_name"] == "h264"
    assert len(audio) == 1 and audio[0]["codec_name"] == "aac"
    assert float(info["format"]["duration"]) == pytest.approx(4.0, abs=0.1)
    assert info["format"]["tags"].get("comment") == "AI-assisted edit"
    assert not list((tmp_path / "out").glob("tmp*"))  # temp caption files cleaned up


@pytest.mark.parametrize(
    ("audio_mode", "fade_direction"),
    [
        ("blend", "raw_to_studio"),
        ("raw_drop", "raw_to_studio"),
        ("raw_drop", "studio_to_raw"),
    ],
)
def test_render_variant_raw_and_studio_audio_mix(
    tmp_path: Path, audio_mode: str, fade_direction: str
) -> None:
    inp = tmp_path / "input"
    inp.mkdir()
    _ffmpeg(
        "-f", "lavfi", "-i", "testsrc=size=720x1280:rate=30:d=6",
        "-f", "lavfi", "-i", "sine=frequency=220:duration=6",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-shortest",
        str(inp / "lip.mp4"),
    )
    _ffmpeg(
        "-f", "lavfi", "-i", "testsrc2=size=720x1280:rate=30:d=6",
        "-c:v", "libx264", "-pix_fmt", "yuv420p",
        str(inp / "silent.mp4"),
    )
    _ffmpeg("-f", "lavfi", "-i", "sine=frequency=440:duration=12", str(inp / "master.wav"))

    clips = [
        Clip(id="c1", name="lip.mp4", status="ok", lip_sync=True,
             file=probe(inp / "lip.mp4", tmp_path)),
        Clip(id="c2", name="silent.mp4", status="ok", lip_sync=False,
             file=probe(inp / "silent.mp4", tmp_path)),
    ]
    hook = Hook(id="h1", start=2.0, end=6.0, score=1, reason="t")
    shots = [
        Shot(index=0, start=2.0, end=4.0, clip_id="c1", clip_start=0.5, lip_sync=True),
        Shot(index=1, start=4.0, end=6.0, clip_id="c2", clip_start=0.5, lip_sync=False),
    ]
    variant = Variant(
        id=f"v_{audio_mode}", name="V1", hook=hook, lang="ro", first_shot="close_up",
        beats_per_shot=2, text="așteaptă secunda 3", shots=shots,
    )

    out = render_variant(
        variant,
        clips,
        inp / "master.wav",
        tmp_path,
        tmp_path / "out" / f"{audio_mode}_{fade_direction}.mp4",
        audio_mode=audio_mode,
        raw_audio_mix=0.25,
        drop_at=1.5,
        crossfade=0.8,
        fade_direction=fade_direction,
    )
    info = json.loads(subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams",
         str(out)], check=True, capture_output=True, text=True).stdout)  # fmt: skip
    audio = [s for s in info["streams"] if s["codec_type"] == "audio"]
    assert len(audio) == 1 and audio[0]["codec_name"] == "aac"
    assert float(info["format"]["duration"]) == pytest.approx(4.0, abs=0.15)
