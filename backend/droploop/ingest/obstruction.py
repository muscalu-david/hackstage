"""Where in a clip does a hand, arm or finger right at the lens hide the view?

Frames are sampled every 1/SAMPLE_FPS s and sent to the LLM as one grid of numbered frames
(one call per clip). Without the LLM nothing is marked: a local colour check was tried and
mistook red/orange stage lights for skin. An answer that marks most of the clip is a
misreading and is ignored. The planner prefers unblocked footage; it never gives up
lip-sync for it.
"""

import logging
import math
import subprocess
import tempfile
from pathlib import Path

from pydantic import BaseModel, Field

from droploop.llm import prompts
from droploop.llm.client import LLMError, ask
from droploop.models import Clip
from droploop.render.ffmpeg import run_ffmpeg

log = logging.getLogger(__name__)

SAMPLE_FPS = 2.0
MAX_FRAMES = 40  # longer clips are sampled more sparsely: one grid image per clip
GRID_COLS = 10
CELL_W = 150
FONT = "C\\:/Windows/Fonts/arialbd.ttf"
PAD = 0.25  # extra seconds around each blocked frame: hands enter between two samples
MAX_BLOCKED_SHARE = 0.4  # more than this of the frames "blocked" = the LLM misread the grid


class Obstructions(BaseModel):
    blocked_frames: list[int] = Field(description="numbers of the blocked frames")


def _rate(duration: float) -> float:
    return min(SAMPLE_FPS, MAX_FRAMES / duration) if duration > 0 else SAMPLE_FPS


def _grid(video: Path, rate: float, n: int, out: Path) -> Path:
    rows = max(1, math.ceil(n / GRID_COLS))
    run_ffmpeg([
        "-i", str(video), "-vf",
        f"fps={rate:.4f},scale={CELL_W}:-2,"
        f"drawtext=fontfile='{FONT}':text='%{{n}}':fontcolor=yellow:fontsize=24"
        f":borderw=2:bordercolor=black:x=4:y=4,tile={GRID_COLS}x{rows}",
        "-frames:v", "1", str(out),
    ])  # fmt: skip
    return out


def to_ranges(frames: list[int], rate: float, duration: float) -> list[tuple[float, float]]:
    """Frame numbers -> merged (start, end) seconds; each frame stands for 1/rate s + PAD."""
    half = 0.5 / rate + PAD
    out: list[tuple[float, float]] = []
    for i in sorted(set(frames)):
        a, b = max(0.0, i / rate - half), min(duration, i / rate + half)
        if out and a <= out[-1][1] + 1e-6:
            out[-1] = (out[-1][0], b)
        elif b > a:
            out.append((a, b))
    return [(round(a, 3), round(b, 3)) for a, b in out]


def find_obstructions(clip: Clip, project_dir: Path, use_llm: bool = True) -> Clip:
    """Copy of `clip` with `obstructed` set (empty if nothing blocks the view or no LLM)."""
    if not use_llm or clip.status != "ok" or clip.file is None or clip.file.width is None:
        return clip.model_copy(update={"obstructed": []})
    video = project_dir / clip.file.path
    duration = clip.file.duration or 0.0
    rate = _rate(duration)
    n = max(1, round(duration * rate))
    try:
        with tempfile.TemporaryDirectory() as tmp:
            grid = _grid(video, rate, n, Path(tmp) / "grid.png")
            answer = ask(
                Obstructions,
                prompts.OBSTRUCTION_PROMPT,
                system=prompts.OBSTRUCTION_SYSTEM,
                images=[grid],
                effort="low",
            )
    except (LLMError, subprocess.CalledProcessError) as e:
        log.warning("obstruction check failed for %s (%s); nothing marked", clip.name, e)
        return clip.model_copy(update={"obstructed": []})
    frames = sorted({i for i in answer.blocked_frames if 0 <= i < n})
    if len(frames) > MAX_BLOCKED_SHARE * n:
        log.warning(
            "%s: LLM marked %d/%d frames as blocked; ignoring (misread)", clip.name, len(frames), n
        )
        frames = []
    ranges = to_ranges(frames, rate, duration)
    log.info("%s: view blocked at %s", clip.name, ranges or "nowhere")
    return clip.model_copy(update={"obstructed": ranges})
