"""The only place that runs ffmpeg / ffprobe. List args, never shell=True."""

import json
import logging
import subprocess
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)


def run_ffmpeg(args: list[str]) -> None:
    """Run ffmpeg quietly; raises CalledProcessError (with stderr) on failure."""
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args]
    log.debug("ffmpeg %s", " ".join(args))
    subprocess.run(cmd, check=True, capture_output=True, text=True)


def ffprobe_json(path: Path) -> dict[str, Any]:
    """Format + streams of a media file, as ffprobe's JSON."""
    cmd = [
        "ffprobe", "-v", "error", "-print_format", "json",
        "-show_format", "-show_streams", str(path),
    ]  # fmt: skip
    out = subprocess.run(cmd, check=True, capture_output=True, text=True).stdout
    return json.loads(out)
