"""Where does each piece of a live clip sit on the studio master?

Live tempo drifts, so one alignment for a whole clip is wrong after a few seconds. Instead:
1. anchor: the clip's first seconds are matched against the whole master (subsequence DTW
   on chroma CENS) to get a rough offset;
2. the clip is cut into segments of ALIGN_BEATS_PER_SEGMENT beats, and each segment is
   matched only in a small window around where the previous one landed, so the alignment
   follows the drift.

Confidence needs two things: a low match cost, and a tonal segment. Noise (crowd, talking)
has flat chroma that half-matches anything, so cost alone can't reject it.
"""

import logging

import librosa
import numpy as np

from droploop.config import (
    ALIGN_BEATS_PER_SEGMENT,
    ALIGN_MIN_CONFIDENCE,
    ALIGN_SEARCH_WINDOW,
    HOP_LENGTH,
)
from droploop.models import Clip, ClipAlignment

log = logging.getLogger(__name__)

ANCHOR_SECONDS = 8.0
CENS_SMOOTH = 9  # frames (~0.2s); librosa's default 41 (~1s) blurs a 1-beat segment away
ONSET_WEIGHT = 0.5  # chroma can't tell where in a held chord we are; note attacks can
PRIOR = 0.05  # cost added per search-window of distance from the expected position
# Calibrated on synthetic songs (tests/conftest.py): a real match costs <= 0.06 even at 0 dB
# SNR, noise >= 0.11; chroma peak share is >= 0.16 for music, ~0.09 for noise.
# Re-check on the organizers' real clips.
COST_SCALE = 0.2
TONAL_FLOOR, TONAL_FULL = 0.10, 0.16


def chroma(y: np.ndarray, sr: int) -> np.ndarray:
    """Alignment features, 13 x frames: chroma CENS (which notes) + onset strength (when
    notes start). Compute once for the master and pass it to align_clip."""
    c = librosa.feature.chroma_cens(y=y, sr=sr, hop_length=HOP_LENGTH, win_len_smooth=CENS_SMOOTH)
    onset = librosa.onset.onset_strength(y=y, sr=sr, hop_length=HOP_LENGTH)
    n = min(c.shape[1], len(onset))
    scale = np.percentile(onset[:n], 95) if n else 0.0
    onset = np.clip(onset[:n] / scale, 0, 1) if scale > 0 else onset[:n]
    return np.vstack([c[:, :n], ONSET_WEIGHT * onset[None, :]])


def _match(
    query: np.ndarray, target: np.ndarray, expect_start: int | None = None
) -> tuple[int, float]:
    """Subsequence DTW of query in target: (target frame where query frame 0 plays, cost).

    The position is the median offset along the warping path: the path's first point
    slides around on held chords, the median doesn't. Cost is per query frame. With
    `expect_start`, near-equal matches go to the one nearest the expected position
    (repeated bars look alike).
    """
    d, _, steps = librosa.sequence.dtw(
        X=query, Y=target, subseq=True, metric="cosine", return_steps=True
    )
    m = query.shape[1]
    ends = d[-1, :] / m
    pick = ends
    if expect_start is not None:
        dist = np.abs(np.arange(len(ends)) - (m - 1) - expect_start)
        pick = ends + PRIOR * dist / max(1, len(ends))
    end = int(np.argmin(pick))
    path = librosa.sequence.dtw_backtracking(steps, subseq=True, start=end)
    start = int(round(np.median(path[:, 1] - path[:, 0])))
    return start, float(ends[end])


def _confidence(cost: float, segment: np.ndarray) -> float:
    match = np.clip(1.0 - cost / COST_SCALE, 0.0, 1.0)
    notes = segment[:12].mean(axis=1)
    peak = notes.max() / notes.sum() if notes.sum() > 0 else 0.0
    tonal = np.clip((peak - TONAL_FLOOR) / (TONAL_FULL - TONAL_FLOOR), 0.0, 1.0)
    return float(match * tonal)


def align_clip(
    clip_y: np.ndarray,
    sr: int,
    master_chroma: np.ndarray,
    bpm: float,
) -> list[ClipAlignment]:
    """One ClipAlignment per segment of the clip, in clip order. Empty if the clip is too
    short or silent. Low-confidence segments are kept: the caller decides via confidence."""
    if len(clip_y) == 0 or np.max(np.abs(clip_y)) < 1e-4:
        return []
    fps = sr / HOP_LENGTH
    q = chroma(clip_y, sr)
    seg = max(4, round(ALIGN_BEATS_PER_SEGMENT * 60.0 / bpm * fps))  # frames per segment
    if q.shape[1] < seg:
        return []

    # 1. rough offset (master frame - clip frame) from the first seconds of the clip
    a_len = min(q.shape[1], round(ANCHOR_SECONDS * fps))
    offset, a_cost = _match(q[:, :a_len], master_chroma)
    log.debug("anchor offset %.2fs conf %.2f", offset / fps, _confidence(a_cost, q[:, :a_len]))

    # 2. each segment in a window around where we expect it
    win = round(ALIGN_SEARCH_WINDOW * fps)
    out: list[ClipAlignment] = []
    for c0 in range(0, q.shape[1] - seg + 1, seg):
        expect = c0 + offset
        lo = max(0, expect - win)
        hi = min(master_chroma.shape[1], expect + seg + win)
        if hi - lo < seg:
            continue
        segment = q[:, c0 : c0 + seg]
        s, cost = _match(segment, master_chroma[:, lo:hi], expect_start=expect - lo)
        conf = _confidence(cost, segment)
        m0 = max(0, lo + s)
        if conf >= ALIGN_MIN_CONFIDENCE:
            offset = m0 - c0  # follow the drift only on good matches
        out.append(
            ClipAlignment(
                clip_start=round(c0 / fps, 3),
                master_start=round(m0 / fps, 3),
                duration=round(seg / fps, 3),
                confidence=round(conf, 3),
            )
        )
    return out


def apply_alignments(
    clip: Clip, alignments: list[ClipAlignment], min_conf: float = ALIGN_MIN_CONFIDENCE
) -> Clip:
    """Copy of `clip` with alignments, overall confidence, lip_sync and master_span set."""
    good = [a for a in alignments if a.confidence >= min_conf]
    confidence = float(np.median([a.confidence for a in alignments])) if alignments else None
    span = (
        (min(a.master_start for a in good), max(a.master_start + a.duration for a in good))
        if good
        else None
    )
    return clip.model_copy(
        update={
            "alignments": alignments,
            "confidence": round(confidence, 3) if confidence is not None else None,
            "lip_sync": confidence is not None and confidence >= min_conf,
            "master_span": span,
        }
    )
