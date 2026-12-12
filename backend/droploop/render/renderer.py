"""Variant (the edit plan) -> 9:16 mp4 with the studio master as audio.

One ffmpeg call per variant. Each shot is its own input (seeked to clip_start), scaled to
cover 9:16 and center-cropped, cut to an exact number of frames, then all shots are
concatenated. Frame counts come from the shot boundaries on the master timeline, rounded
cumulatively, so video never drifts away from the audio however many shots there are.
"""

import logging
import tempfile
import textwrap
from pathlib import Path

from droploop.config import AI_LABEL, EXPORT_SIZE, FPS, PREVIEW_SIZE
from droploop.models import Clip, Variant
from droploop.render.ffmpeg import run_ffmpeg

log = logging.getLogger(__name__)

FONT = Path("C:/Windows/Fonts/arialbd.ttf")
FADE_OUT = 0.3  # seconds of audio fade at the end
TEXT_WIDTH = 20  # characters per caption line


def _filter_path(p: Path) -> str:
    """A path as a quoted filter option value: ffmpeg treats ':' and '\\' as special."""
    return "'" + p.resolve().as_posix().replace(":", r"\:") + "'"


def _drawtext(textfile: Path, size: int, y: str, alpha: float = 1.0) -> str:
    return (
        f"drawtext=fontfile={_filter_path(FONT)}:textfile={_filter_path(textfile)}"
        f":expansion=none:fontcolor=white@{alpha}:fontsize={size}:borderw={max(2, size // 12)}"
        f":bordercolor=black@{alpha}:line_spacing={size // 5}:x=(w-text_w)/2:y={y}"
    )


def render_variant(
    variant: Variant,
    clips: list[Clip],
    master: Path,
    project_dir: Path,
    out: Path,
    export: bool = False,
) -> Path:
    """Render `variant` to `out`. Preview: 720x1280 fast; export: 1080x1920."""
    if not variant.shots:
        raise ValueError(f"variant {variant.id} has no shots")
    by_id = {c.id: c for c in clips}
    w, h = EXPORT_SIZE if export else PREVIEW_SIZE
    t0 = variant.shots[0].start
    total_frames = round((variant.shots[-1].end - t0) * FPS)
    total = total_frames / FPS

    args: list[str] = []
    chains: list[str] = []
    for k, shot in enumerate(variant.shots):
        clip = by_id[shot.clip_id]
        if not clip.file:
            raise ValueError(f"clip {clip.id} was never probed")
        frames = round((shot.end - t0) * FPS) - round((shot.start - t0) * FPS)
        length = frames / FPS
        args += ["-ss", f"{shot.clip_start:.3f}", "-t", f"{length + 0.5:.3f}"]
        args += ["-i", str(project_dir / clip.file.path)]
        chains.append(
            f"[{k}:v]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},"
            f"setsar=1,fps={FPS},tpad=stop_mode=clone:stop_duration={length + 1:.3f},"
            f"trim=end_frame={frames},setpts=PTS-STARTPTS[v{k}]"
        )
    n = len(variant.shots)
    args += ["-ss", f"{t0:.3f}", "-t", f"{total:.3f}", "-i", str(master)]

    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        caption = Path(tmp) / "caption.txt"
        caption.write_text("\n".join(textwrap.wrap(variant.text, TEXT_WIDTH)), encoding="utf-8")
        label = Path(tmp) / "label.txt"
        label.write_text(AI_LABEL, encoding="utf-8")

        graph = ";".join(
            [
                *chains,
                "".join(f"[v{k}]" for k in range(n)) + f"concat=n={n}:v=1:a=0[cat]",
                f"[cat]{_drawtext(caption, w // 15, 'h*0.22')},"
                f"{_drawtext(label, w // 40, 'h-text_h-h*0.03', 0.7)}[v]",
                f"[{n}:a]afade=t=out:st={max(0.0, total - FADE_OUT):.3f}:d={FADE_OUT}[a]",
            ]
        )
        run_ffmpeg(
            [
                *args,
                "-filter_complex", graph,
                "-map", "[v]", "-map", "[a]",
                "-c:v", "libx264", "-preset", "medium" if export else "veryfast",
                "-crf", "20" if export else "23", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "192k", "-t", f"{total:.3f}",
                "-movflags", "+faststart",
                "-metadata", f"comment={AI_LABEL}",
                str(out),
            ]
        )  # fmt: skip
    log.info("rendered %s (%d shots, %.1fs) -> %s", variant.id, n, total, out)
    return out
