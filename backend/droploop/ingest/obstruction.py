"""Where in a clip does a hand, arm or finger right at the lens hide the view?

Frames are sampled every 1/SAMPLE_FPS s and sent to the LLM as one grid of numbered frames
(one call per clip). Without the LLM nothing is marked: a local colour check was tried and
mistook red/orange stage lights for skin. An answer that marks most of the clip is a
misreading and is ignored. The planner prefers unblocked footage; it never gives up
lip-sync for it.

Framing: a second call gets the performers' box on 3 whole frames; the crop's bottom edge
goes just under their feet, so the heads and hands of the crowd in front are cut off.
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
OUT_ASPECT = 9 / 16
MIN_KEEP = 0.55  # never zoom in more than ~1.8x: phone footage gets soft
FEET_MARGIN = 0.06  # frame height kept below the performers' feet
HEAD_MARGIN = 0.04  # and above their heads
STAGE_SAMPLES = (0.25, 0.5, 0.75)  # where in the clip the stage is located
FULL_FRAME_KINDS = ("crowd", "backstage")  # not cropped to the stage
# without the LLM: centre (x, y) and height share. Shifted up, since the crowd's heads are
# at the bottom of concert phone footage.
DEFAULT_FRAMING = (0.5, 0.40, 0.72)


class Box(BaseModel):
    x: float
    y: float
    w: float
    h: float


class Obstructions(BaseModel):
    blocked_frames: list[int] = Field(description="numbers of the blocked frames")


class StageBoxes(BaseModel):
    boxes: list[Box] = Field(description="one box around the performers per frame, in order")


def _clamp(v: float, lo: float, hi: float) -> float:
    return min(max(v, lo), hi)


def framing_box(
    performers: Box | None, width: int, height: int, out_aspect: float = OUT_ASPECT
) -> tuple[float, float, float, float]:
    """A crop (x, y, w, h fractions of the frame) with the output's aspect ratio.

    The window's bottom edge sits just under the performers' feet, so the heads and hands
    of the crowd in front fall outside it; it is tall enough for their heads and never
    under MIN_KEEP of the frame (at most ~1.8x zoom). None = DEFAULT_FRAMING."""
    frame_aspect = width / height
    cx, cy, size = DEFAULT_FRAMING
    top = bottom = None
    if performers is not None:
        bx, by = _clamp(performers.x, 0, 1), _clamp(performers.y, 0, 1)
        bw, bh = _clamp(performers.w, 0, 1 - bx), _clamp(performers.h, 0, 1 - by)
        if bw > 0.02 and bh > 0.02:
            cx = bx + bw / 2
            top, bottom = by - HEAD_MARGIN, min(1.0, by + bh + FEET_MARGIN)
            size = bottom - top
    h = _clamp(size, MIN_KEEP, 1.0)
    w = h * out_aspect / frame_aspect
    if w > 1.0:  # source narrower than the output: limited by width
        w, h = 1.0, frame_aspect / out_aspect
    y = bottom - h if bottom is not None else cy - h / 2
    x = _clamp(cx - w / 2, 0.0, 1.0 - w)
    y = _clamp(y, 0.0, 1.0 - h)
    return (round(x, 4), round(y, 4), round(w, 4), round(h, 4))


def _median_box(boxes: list[Box]) -> Box | None:
    """Middle value of each edge over the sampled frames (one bad answer does not move it).
    Gemini often answers on its native 0..1000 scale instead of fractions: rescaled."""
    if any(max(b.x, b.y, b.w, b.h) > 1.5 for b in boxes):
        boxes = [Box(x=b.x / 1000, y=b.y / 1000, w=b.w / 1000, h=b.h / 1000) for b in boxes]
    good = [b for b in boxes if b.w > 0.02 and b.h > 0.02]
    if not good:
        return None

    def med(vals: list[float]) -> float:
        vals = sorted(vals)
        return vals[len(vals) // 2]

    left, top = med([b.x for b in good]), med([b.y for b in good])
    right, bottom = med([b.x + b.w for b in good]), med([b.y + b.h for b in good])
    return Box(x=left, y=top, w=max(0.0, right - left), h=max(0.0, bottom - top))


def _stage(video: Path, duration: float, tmp: Path) -> Box | None:
    frames = []
    for k, at in enumerate(STAGE_SAMPLES):
        out = tmp / f"stage{k}.jpg"
        run_ffmpeg(["-ss", f"{at * duration:.3f}", "-i", str(video), "-frames:v", "1", str(out)])
        frames.append(out)
    answer = ask(
        StageBoxes,
        prompts.STAGE_PROMPT.format(n=len(frames)),
        system=prompts.STAGE_SYSTEM,
        images=frames,
        effort="low",
    )
    return _median_box(answer.boxes)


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
    """Copy of `clip` with `obstructed` (seconds with a hand at the lens) and `framing`
    (crop that leaves out foreground heads/hands) set. Without the LLM: nothing marked,
    default framing."""
    if clip.status != "ok" or clip.file is None or not clip.file.width or not clip.file.height:
        return clip
    default = clip.model_copy(
        update={"obstructed": [], "framing": framing_box(None, clip.file.width, clip.file.height)}
    )
    if not use_llm:
        return default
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
            try:
                # crowd / backstage clips: the people near the camera are the subject
                performers = (
                    None if clip.kind in FULL_FRAME_KINDS else _stage(video, duration, Path(tmp))
                )
            except (LLMError, subprocess.CalledProcessError) as e:
                log.warning("stage check failed for %s (%s); default framing", clip.name, e)
                performers = None
    except (LLMError, subprocess.CalledProcessError) as e:
        log.warning("obstruction check failed for %s (%s); default framing", clip.name, e)
        return default
    frames = sorted({i for i in answer.blocked_frames if 0 <= i < n})
    if len(frames) > MAX_BLOCKED_SHARE * n:
        log.warning(
            "%s: LLM marked %d/%d frames as blocked; ignoring (misread)", clip.name, len(frames), n
        )
        frames = []
    ranges = to_ranges(frames, rate, duration)
    if clip.kind in FULL_FRAME_KINDS:
        framing = (0.0, 0.0, 1.0, 1.0)  # only the centre crop to 9:16
    else:
        framing = framing_box(performers, clip.file.width, clip.file.height)
    log.info("%s: view blocked at %s, framing %s", clip.name, ranges or "nowhere", framing)
    return clip.model_copy(update={"obstructed": ranges, "framing": framing})
