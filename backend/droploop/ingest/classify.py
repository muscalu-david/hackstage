"""Label each clip (stage / crowd / backstage, close-up / medium / wide) from one keyframe.

Optional: the planner works without labels. Needs the LLM; on failure the clip stays unlabelled.
"""

import logging
import tempfile
from pathlib import Path

from pydantic import BaseModel

from droploop.llm import prompts
from droploop.llm.client import LLMError, ask
from droploop.models import Clip, ClipKind, ShotScale
from droploop.render.ffmpeg import run_ffmpeg

log = logging.getLogger(__name__)


class ClipLabel(BaseModel):
    kind: ClipKind
    shot_scale: ShotScale


def keyframe(video: Path, at: float, out: Path) -> Path:
    """One frame of `video` at `at` seconds, as an image file."""
    run_ffmpeg(["-ss", f"{at:.3f}", "-i", str(video), "-frames:v", "1", str(out)])
    return out


def classify_clip(clip: Clip, project_dir: Path) -> Clip:
    """Copy of `clip` with kind and shot_scale set, or unchanged if the LLM can't label it."""
    if clip.status != "ok" or clip.file is None or clip.file.width is None:
        return clip
    middle = (clip.file.duration or 0.0) / 2
    try:
        with tempfile.TemporaryDirectory() as tmp:
            frame = keyframe(project_dir / clip.file.path, middle, Path(tmp) / "frame.png")
            label = ask(
                ClipLabel,
                prompts.CLASSIFY_PROMPT,
                system=prompts.CLASSIFY_SYSTEM,
                images=[frame],
                effort="low",
            )
    except LLMError as e:
        log.warning("cannot classify %s: %s", clip.name, e)
        return clip
    log.info("%s: %s, %s", clip.name, label.kind, label.shot_scale)
    return clip.model_copy(update={"kind": label.kind, "shot_scale": label.shot_scale})
