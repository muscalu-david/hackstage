"""The only place that runs ffmpeg / ffprobe. List args, never shell=True."""

import json
import logging
import os
import shutil
import subprocess
from functools import lru_cache
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)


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


def run_ffmpeg(args: list[str]) -> None:
    """Run ffmpeg quietly; raises CalledProcessError (with stderr) on failure."""
    cmd = [_resolve_binary("ffmpeg"), "-hide_banner", "-loglevel", "error", "-y", *args]
    log.debug("ffmpeg %s", " ".join(args))
    subprocess.run(cmd, check=True, capture_output=True, text=True)


def ffprobe_json(path: Path) -> dict[str, Any]:
    """Format + streams of a media file, as ffprobe's JSON."""
    cmd = [
        _resolve_binary("ffprobe"), "-v", "error", "-print_format", "json",
        "-show_format", "-show_streams", str(path),
    ]  # fmt: skip
    out = subprocess.run(cmd, check=True, capture_output=True, text=True).stdout
    return json.loads(out)
