"""Variant (the edit plan) -> 9:16 mp4 with the studio master as audio.

One ffmpeg call per variant. Each shot is its own input (seeked to clip_start), scaled to
cover 9:16 and center-cropped, cut to an exact number of frames, then all shots are
concatenated. Frame counts come from the shot boundaries on the master timeline, rounded
cumulatively, so video never drifts away from the audio however many shots there are.
"""

import logging
import tempfile
import textwrap
import threading
from pathlib import Path

from droploop.config import AI_LABEL, EXPORT_SIZE, FPS, PREVIEW_SIZE
from droploop.ingest.obstruction import framing_box
from droploop.ingest.probe import has_audio
from droploop.models import Clip, Variant
from droploop.render.ffmpeg import run_ffmpeg

log = logging.getLogger(__name__)

FONT = Path("C:/Windows/Fonts/arialbd.ttf")
FADE_OUT = 0.3  # seconds of audio fade at the end
TEXT_WIDTH = 22  # characters per caption line (fits TikTok safe zone cleanly)


def _filter_path(p: Path) -> str:
    """A path as a quoted filter option value: ffmpeg treats ':' and '\\' as special."""
    return "'" + p.resolve().as_posix().replace(":", r"\:") + "'"


def _drawtext(textfile: Path, size: int, y: str, alpha: float = 1.0) -> str:
    return (
        f"drawtext=fontfile={_filter_path(FONT)}:textfile={_filter_path(textfile)}"
        f":expansion=none:fontcolor=white@{alpha}:fontsize={size}:borderw={max(2, size // 12)}"
        f":bordercolor=black@{alpha}:shadowx=0:shadowy=2:shadowcolor=black@{alpha * 0.65:.2f}"
        f":line_spacing={size // 4}:text_align=center"
        f":x=(w-text_w)/2:y={y}"
    )


def _framing_crop(clip: Clip) -> str:
    """ffmpeg crop that keeps the clip's framing window (leaves foreground heads and hands
    out). Expressed in iw/ih, so it holds after ffmpeg's auto-rotation."""
    box = clip.framing
    if box is None and clip.file and clip.file.width and clip.file.height:
        box = framing_box(None, clip.file.width, clip.file.height)
    if box is None or tuple(box) == (0.0, 0.0, 1.0, 1.0):
        return ""
    x, y, bw, bh = box
    return f"crop=trunc(iw*{bw}/2)*2:trunc(ih*{bh}/2)*2:iw*{x}:ih*{y},"


def _audio_chains(
    variant: Variant,
    shot_lengths: list[float],
    shot_has_audio: list[bool],
    master_idx: int,
    total: float,
    audio_mode: str,
    raw_audio_mix: float,
    drop_at: float = 2.5,
    crossfade: float = 0.4,
    fade_direction: str = "raw_to_studio",
) -> list[str]:
    """Build ffmpeg audio filter chains for studio, studio+raw blend, or automated crossfade."""
    fade_st = max(0.0, total - FADE_OUT)
    mix = max(0.0, min(0.60, float(raw_audio_mix)))
    has_synced_raw = any(
        s.lip_sync and ok for s, ok in zip(variant.shots, shot_has_audio, strict=True)
    )
    if audio_mode == "studio" or not has_synced_raw or (audio_mode == "blend" and mix <= 0.01):
        return [f"[{master_idx}:a]afade=t=out:st={fade_st:.3f}:d={FADE_OUT}[a]"]

    chains: list[str] = [
        f"[{master_idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,"
        f"apad,atrim=0:{total:.6f},asetpts=PTS-STARTPTS[mast0]"
    ]
    n = len(variant.shots)
    for k, (shot, length, ok) in enumerate(
        zip(variant.shots, shot_lengths, shot_has_audio, strict=True)
    ):
        if shot.lip_sync and ok:
            fade = min(0.025, length * 0.25)
            fade_out_st = max(0.0, length - fade)
            chains.append(
                f"[{k}:a]aformat=sample_rates=48000:channel_layouts=stereo,"
                f"apad,atrim=0:{length:.6f},asetpts=PTS-STARTPTS,"
                f"afade=t=in:st=0:d={fade:.4f},afade=t=out:st={fade_out_st:.6f}:d={fade:.4f}[raw{k}]"
            )
        else:
            chains.append(
                f"anullsrc=r=48000:cl=stereo,atrim=0:{length:.6f},asetpts=PTS-STARTPTS[raw{k}]"
            )
    chains.append(
        "".join(f"[raw{k}]" for k in range(n))
        + f"concat=n={n}:v=0:a=1,atrim=0:{total:.6f},asetpts=PTS-STARTPTS[rawcat]"
    )

    if audio_mode == "raw_drop":
        post_mix = max(0.0, min(0.45, mix))
        max_start = max(0.3, total - 0.4)
        drop_t = round(max(0.2, min(max_start, float(drop_at))), 3)
        xf = round(max(0.05, min(6.0, float(crossfade), max(0.1, total - drop_t))), 3)
        drop_end = round(drop_t + xf, 3)
        if fade_direction == "studio_to_raw":
            m_start, m_end = 0.96, 0.22
            r_start, r_end = post_mix, 1.0
        else:
            m_start, m_end = 0.18, 0.96
            r_start, r_end = 1.0, post_mix
        m_delta = m_end - m_start
        r_delta = r_end - r_start
        m_expr = (
            f"if(lt(t,{drop_t}),{m_start:.3f},"
            f"if(lt(t,{drop_end}),{m_start:.3f}+({m_delta:.3f})*(t-{drop_t})/{xf},{m_end:.3f}))"
        )
        r_expr = (
            f"if(lt(t,{drop_t}),{r_start:.3f},"
            f"if(lt(t,{drop_end}),{r_start:.3f}+({r_delta:.3f})*(t-{drop_t})/{xf},{r_end:.3f}))"
        )
        chains.append(f"[mast0]volume='{m_expr}':eval=frame[mlvl]")
        chains.append(f"[rawcat]highpass=f=120,volume='{r_expr}':eval=frame[rlvl]")
    else:
        master_vol = max(0.75, 1.0 - mix * 0.25)
        chains.append(f"[mast0]volume={master_vol:.3f}[mlvl]")
        chains.append(f"[rawcat]highpass=f=180,lowpass=f=8500,volume={mix:.3f}[rlvl]")

    chains.append(
        "[mlvl][rlvl]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,"
        f"alimiter=limit=0.95,afade=t=out:st={fade_st:.3f}:d={FADE_OUT}[a]"
    )
    return chains


def render_variant(
    variant: Variant,
    clips: list[Clip],
    master: Path,
    project_dir: Path,
    out: Path,
    export: bool = False,
    audio_mode: str = "studio",
    raw_audio_mix: float = 0.0,
    drop_at: float = 2.5,
    crossfade: float = 0.4,
    fade_direction: str = "raw_to_studio",
    cancel: threading.Event | None = None,
) -> Path:
    """Render `variant` to `out`. Preview: 720x1280 fast; export: 1080x1920."""
    if not variant.shots:
        raise ValueError(f"variant {variant.id} has no shots")
    by_id = {c.id: c for c in clips}
    w, h = EXPORT_SIZE if export else PREVIEW_SIZE
    t0 = variant.shots[0].start
    total_frames = round((variant.shots[-1].end - t0) * FPS)
    total = total_frames / FPS

    need_raw_audio = audio_mode in ("blend", "raw_drop")
    audio_cache: dict[str, bool] = {}

    args: list[str] = []
    chains: list[str] = []
    shot_lengths: list[float] = []
    shot_has_audio: list[bool] = []
    for k, shot in enumerate(variant.shots):
        clip = by_id[shot.clip_id]
        if not clip.file:
            raise ValueError(f"clip {clip.id} was never probed")
        clip_path = project_dir / clip.file.path
        if need_raw_audio and shot.lip_sync:
            if clip.id not in audio_cache:
                try:
                    audio_cache[clip.id] = has_audio(clip_path)
                except Exception:
                    audio_cache[clip.id] = False
            shot_has_audio.append(audio_cache[clip.id])
        else:
            shot_has_audio.append(False)

        frames = round((shot.end - t0) * FPS) - round((shot.start - t0) * FPS)
        length = frames / FPS
        shot_lengths.append(length)
        args += ["-ss", f"{shot.clip_start:.3f}", "-t", f"{length + 0.5:.3f}"]
        args += ["-i", str(clip_path)]
        chains.append(
            f"[{k}:v]{_framing_crop(clip)}scale={w}:{h}:force_original_aspect_ratio=increase,"
            f"crop={w}:{h},"
            f"setsar=1,fps={FPS},tpad=stop_mode=clone:stop_duration={length + 1:.3f},"
            f"trim=end_frame={frames},setpts=PTS-STARTPTS[v{k}]"
        )
    n = len(variant.shots)
    args += ["-ss", f"{t0:.3f}", "-t", f"{total:.3f}", "-i", str(master)]

    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        label = Path(tmp) / "label.txt"
        label.write_text(AI_LABEL, encoding="utf-8")
        has_caption = bool(variant.text and variant.text.strip())
        if has_caption:
            caption = Path(tmp) / "caption.txt"
            caption.write_text("\n".join(textwrap.wrap(variant.text, TEXT_WIDTH)), encoding="utf-8")
            text_filters = (
                f"{_drawtext(caption, w // 16, 'h*0.20')},"
                f"{_drawtext(label, w // 40, 'h-text_h-h*0.03', 0.7)}"
            )
        else:
            text_filters = _drawtext(label, w // 40, "h-text_h-h*0.03", 0.7)

        audio_chains = _audio_chains(
            variant,
            shot_lengths,
            shot_has_audio,
            n,
            total,
            audio_mode,
            raw_audio_mix,
            drop_at=drop_at,
            crossfade=crossfade,
            fade_direction=fade_direction,
        )
        graph = ";".join(
            [
                *chains,
                "".join(f"[v{k}]" for k in range(n)) + f"concat=n={n}:v=1:a=0[cat]",
                f"[cat]{text_filters}[v]",
                *audio_chains,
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
            ],
            cancel=cancel,
        )  # fmt: skip
    log.info("rendered %s (%d shots, %.1fs, audio=%s) -> %s", variant.id, n, total, audio_mode, out)
    return out
