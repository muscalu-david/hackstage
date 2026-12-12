"""The only place that runs ffmpeg / ffprobe. List args, never shell=True."""

import json
import logging
import os
import shutil
import subprocess
import threading
from functools import lru_cache
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)


class FFmpegCancelled(RuntimeError):
    """Raised when an active ffmpeg render is aborted by a user cancel request."""


@lru_cache(maxsize=4)
def _resolve_binary(name: str) -> str:
    """Find ffmpeg/ffprobe on PATH, or in WinGet's local package directory on Windows."""
    found = shutil.which(name)
    if found:
        return found
    local_app = os.environ.get("LOCALAPPDATA")
    if local_app:
        winget = Path(local_app) / "Microsoft" / "WinGet"
        for pattern in (f"Links/{name}.exe", f"Packages/Gyan.FFmpeg*/**/bin/{name}.exe"):
            matches = sorted(winget.glob(pattern))
            if matches:
                return str(matches[-1])
    return name


def run_ffmpeg(args: list[str], cancel: threading.Event | None = None) -> None:
    """Run ffmpeg quietly; raises CalledProcessError on failure or FFmpegCancelled if aborted."""
    if cancel is not None and cancel.is_set():
        raise FFmpegCancelled("render cancelled before ffmpeg start")
    cmd = [_resolve_binary("ffmpeg"), "-hide_banner", "-loglevel", "error", "-y", *args]
    log.debug("ffmpeg %s", " ".join(args))
    if cancel is None:
        subprocess.run(cmd, check=True, capture_output=True, text=True)
        return
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    while proc.poll() is None:
        if cancel.is_set():
            proc.terminate()
            try:
                proc.wait(timeout=2.0)
            except subprocess.TimeoutExpired:
                proc.kill()
            raise FFmpegCancelled("render cancelled by user")
        cancel.wait(timeout=0.1)
    stdout, stderr = proc.communicate()
    if proc.returncode != 0:
        raise subprocess.CalledProcessError(proc.returncode, cmd, output=stdout, stderr=stderr)


def ffprobe_json(path: Path) -> dict[str, Any]:
    """Format + streams of a media file, as ffprobe's JSON."""
    cmd = [
        _resolve_binary("ffprobe"), "-v", "error", "-print_format", "json",
        "-show_format", "-show_streams", str(path),
    ]  # fmt: skip
    out = subprocess.run(cmd, check=True, capture_output=True, text=True).stdout
    return json.loads(out)


def sample_frame_rgb(path: Path, at: float, size: int = 48) -> bytes:
    """Decode one tiny RGB24 frame (`size`x`size`) at `at` seconds into raw bytes."""
    cmd = [
        _resolve_binary("ffmpeg"),
        "-hide_banner",
        "-loglevel",
        "error",
        "-ss",
        f"{max(0.0, at):.3f}",
        "-i",
        str(path),
        "-frames:v",
        "1",
        "-vf",
        f"scale={size}:{size}",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "pipe:1",
    ]
    return subprocess.run(cmd, check=True, capture_output=True).stdout
