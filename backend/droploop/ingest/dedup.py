"""Visual duplicate-angle detection so Multi-Cam never cuts between two copies of one video.

WhatsApp / phone exports often re-encode the exact same clip at a different bitrate/size
(different file hash, identical pixels). Comparing 3 tiny 48x48 RGB frames catches visual
duplicates in <0.1s while keeping genuinely different camera angles untouched.
"""

import logging
from pathlib import Path

import numpy as np

from droploop.models import Clip
from droploop.render.ffmpeg import sample_frame_rgb

log = logging.getLogger(__name__)

FRAME_SIZE = 48
DUPLICATE_DIFF_THRESHOLD = 12.0  # mean abs RGB diff (0..255); real angles are typically 40-100+


def _clip_quality_key(clip: Clip, project_dir: Path) -> tuple[float, int]:
    """Higher is better: keep higher confidence, then larger file (HD over SD)."""
    size = 0
    if clip.file:
        p = project_dir / clip.file.path
        try:
            size = p.stat().st_size
        except OSError:
            size = 0
    return (round(clip.confidence or 0.0, 2), size)


def _could_be_duplicate(a: Clip, b: Clip) -> bool:
    """Cheap pre-filter: only compare frames when durations or master spans look plausibly same."""
    dur_a = a.file.duration if a.file and a.file.duration else None
    dur_b = b.file.duration if b.file and b.file.duration else None
    if dur_a is not None and dur_b is not None and abs(dur_a - dur_b) <= 2.5:
        return True
    if a.master_span and b.master_span:
        ov = min(a.master_span[1], b.master_span[1]) - max(a.master_span[0], b.master_span[0])
        if ov >= 3.0:
            return True
    return False


def _sample_signature(clip: Clip, project_dir: Path) -> list[np.ndarray] | None:
    if not clip.file:
        return None
    src = project_dir / clip.file.path
    if not src.exists():
        return None
    dur = clip.file.duration or 6.0
    times = [max(0.2, dur * frac) for frac in (0.2, 0.5, 0.8)]
    expected = FRAME_SIZE * FRAME_SIZE * 3
    frames: list[np.ndarray] = []
    for t in times:
        try:
            raw = sample_frame_rgb(src, min(t, max(0.0, dur - 0.2)), FRAME_SIZE)
        except Exception as e:
            log.debug("frame sample failed for %s at %.2fs: %s", clip.name, t, e)
            return None
        if len(raw) != expected:
            return None
        frames.append(np.frombuffer(raw, dtype=np.uint8).astype(np.float32))
    return frames


def visual_diff(sig_a: list[np.ndarray], sig_b: list[np.ndarray]) -> float:
    """Average mean-absolute RGB difference (0..255) across paired sampled frames."""
    if not sig_a or len(sig_a) != len(sig_b):
        return 255.0
    return float(np.mean([np.abs(a - b).mean() for a, b in zip(sig_a, sig_b, strict=True)]))


def dedupe_angles(clips: list[Clip], project_dir: Path) -> list[Clip]:
    """Return `clips` with visual duplicates of an earlier/higher-quality angle removed."""
    ok = [c for c in clips if c.status == "ok" and c.file is not None]
    if len(ok) < 2:
        return clips

    # Process highest quality copy first so we keep the sharper version (e.g. HD over SD)
    ranked = sorted(ok, key=lambda c: _clip_quality_key(c, project_dir), reverse=True)
    sigs: dict[str, list[np.ndarray] | None] = {}
    kept: list[Clip] = []
    dropped: set[str] = set()

    for cand in ranked:
        is_dup = False
        for existing in kept:
            if not _could_be_duplicate(existing, cand):
                continue
            if existing.id not in sigs:
                sigs[existing.id] = _sample_signature(existing, project_dir)
            if cand.id not in sigs:
                sigs[cand.id] = _sample_signature(cand, project_dir)
            sa, sb = sigs[existing.id], sigs[cand.id]
            if sa is not None and sb is not None:
                diff = visual_diff(sa, sb)
                if diff < DUPLICATE_DIFF_THRESHOLD:
                    log.info(
                        "clip %s (%s) is a visual duplicate of %s (%s) [diff=%.1f]; "
                        "skipping duplicate angle",
                        cand.id,
                        cand.name,
                        existing.id,
                        existing.name,
                        diff,
                    )
                    dropped.add(cand.id)
                    is_dup = True
                    break
        if not is_dup:
            kept.append(cand)

    if not dropped:
        return clips
    return [c for c in clips if c.id not in dropped]
