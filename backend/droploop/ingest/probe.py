"""Read basic facts about input media (duration, size, fps, audio) with ffprobe."""

import logging
import subprocess
from pathlib import Path
from typing import Any

from droploop.models import Clip, MediaFile
from droploop.render.ffmpeg import ffprobe_json

log = logging.getLogger(__name__)

VIDEO_EXTS = {".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi"}


def _fps(rate: str | None) -> float | None:
    """ffprobe gives rates as "30000/1001"; "0/0" means unknown."""
    if not rate or "/" not in rate:
        return None
    num, den = (float(x) for x in rate.split("/"))
    return round(num / den, 3) if den else None


def _stream(info: dict[str, Any], codec_type: str) -> dict[str, Any] | None:
    return next((s for s in info.get("streams", []) if s.get("codec_type") == codec_type), None)


def _rotation(video: dict[str, Any]) -> int:
    """Phone videos are often stored landscape with a rotation flag."""
    for side in video.get("side_data_list", []):
        if "rotation" in side:
            return int(side["rotation"])
    return int(video.get("tags", {}).get("rotate", 0))


def probe(path: Path, project_dir: Path) -> MediaFile:
    """Facts about one file. `path` in the result is relative to `project_dir` when possible."""
    info = ffprobe_json(path)
    video = _stream(info, "video")
    # An audio file with cover art reports a video stream: ignore it.
    if video and video.get("disposition", {}).get("attached_pic"):
        video = None

    width = height = fps = None
    if video:
        width, height = video.get("width"), video.get("height")
        if width and height and abs(_rotation(video)) in (90, 270):
            width, height = height, width
        fps = _fps(video.get("avg_frame_rate")) or _fps(video.get("r_frame_rate"))

    duration = info.get("format", {}).get("duration")
    try:
        rel = path.resolve().relative_to(project_dir.resolve()).as_posix()
    except ValueError:
        rel = path.as_posix()

    return MediaFile(
        name=path.name,
        path=rel,
        duration=float(duration) if duration else None,
        width=width,
        height=height,
        fps=fps,
    )


def has_audio(path: Path) -> bool:
    """False for silent clips: they can't be aligned, only used as B-roll."""
    return _stream(ffprobe_json(path), "audio") is not None


def scan_clips(clips_dir: Path, project_dir: Path) -> list[Clip]:
    """Every video in `clips_dir` (sorted by name) as a Clip with ids c1, c2, ...

    A file ffprobe can't read becomes status "error" instead of stopping the whole project.
    """
    files = sorted(p for p in clips_dir.iterdir() if p.suffix.lower() in VIDEO_EXTS)
    clips: list[Clip] = []
    for i, path in enumerate(files, start=1):
        clip = Clip(id=f"c{i}", name=path.name)
        try:
            clip.file = probe(path, project_dir)
            clip.status = "ok"
        except (subprocess.CalledProcessError, ValueError) as e:
            log.warning("cannot read %s: %s", path.name, e)
            clip.status = "error"
        clips.append(clip)
    log.info("found %d clips in %s", len(clips), clips_dir)
    return clips
