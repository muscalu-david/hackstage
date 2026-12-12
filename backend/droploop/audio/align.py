"""Where does each piece of a live clip sit on the studio master?

Phone audio is far from the master (room, crowd, compression), so features are timbre and
rhythm (MFCC + onset strength, z-scored per file), compared by cross-correlation:

1. vote: 4 s windows of the clip are each matched against the whole master; the offset
   (master time - clip time) with the most summed support from all windows is the anchor.
2. refine: the clip is cut into ALIGN_BEATS_PER_SEGMENT-beat segments, each searched only
   +-REFINE_WINDOW around where the previous good one landed, so live tempo drift is
   followed instead of stretching one offset over the whole clip.

Confidence comes from the Pearson correlation of the segment with the master at the
found position. Calibrated on a real phone clip (match r 0.3-0.7, wrong positions
p99 0.27) and the synthetic songs in tests/conftest.py.
"""

import logging

import librosa
import numpy as np
from scipy.ndimage import maximum_filter1d
from scipy.signal import fftconvolve

from droploop.config import ALIGN_BEATS_PER_SEGMENT, ALIGN_MIN_CONFIDENCE, HOP_LENGTH
from droploop.models import Clip, ClipAlignment

log = logging.getLogger(__name__)

N_MFCC = 20  # coefficient 0 (loudness) is dropped: phone gain says nothing about position
VOTE_SECONDS = 4.0
VOTE_STEP_SECONDS = 1.0
VOTE_AGREE_SECONDS = 0.3  # offsets this close count as the same (allows some drift)
REFINE_WINDOW = 0.3  # seconds searched around the expected position, per segment
MIN_SEGMENT_SECONDS = 0.5
R_NONE, R_FULL = 0.2, 0.45  # correlation -> confidence 0..1 (0.6 conf = r 0.35)


def features(y: np.ndarray, sr: int) -> np.ndarray:
    """Alignment features, (N_MFCC - 1 + 1) x frames, each row z-scored over the file.
    Compute once for the master and pass it to align_clip."""
    mfcc = librosa.feature.mfcc(y=y, sr=sr, hop_length=HOP_LENGTH, n_mfcc=N_MFCC)[1:]
    onset = librosa.onset.onset_strength(y=y, sr=sr, hop_length=HOP_LENGTH)[None, :]
    n = min(mfcc.shape[1], onset.shape[1])
    f = np.vstack([mfcc[:, :n], onset[:, :n]])
    f = (f - f.mean(axis=1, keepdims=True)) / (f.std(axis=1, keepdims=True) + 1e-9)
    return f.astype(np.float32)


def _scores(query: np.ndarray, target: np.ndarray) -> np.ndarray:
    """Mean per-value product of `query` placed at every frame of `target` ('valid')."""
    total = sum(fftconvolve(target[i], query[i, ::-1], mode="valid") for i in range(len(query)))
    return np.asarray(total) / query.size


def _pearson(a: np.ndarray, b: np.ndarray) -> float:
    a, b = a.ravel() - a.mean(), b.ravel() - b.mean()
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    return float(a @ b) / denom if denom > 0 else 0.0


def _confidence(r: float) -> float:
    return float(np.clip((r - R_NONE) / (R_FULL - R_NONE), 0.0, 1.0))


def _vote_offset(q: np.ndarray, master: np.ndarray, fps: float) -> int:
    """Offset in frames (master - clip) with the most total support from all windows.

    Every window adds its whole z-scored match curve (not just its best guess), so when a
    clip covers a repeated chorus, the choruses tie and the part sung only once decides.
    Each curve is widened by +-VOTE_AGREE_SECONDS / 2 so slow tempo drift still adds up."""
    m, n = q.shape[1], master.shape[1]
    win = min(m, round(VOTE_SECONDS * fps))
    spread = max(1, round(VOTE_AGREE_SECONDS * fps))
    total = np.zeros(n + m, dtype=np.float64)  # index = offset + m
    for s in range(0, m - win + 1, max(1, round(VOTE_STEP_SECONDS * fps))):
        sc = _scores(q[:, s : s + win], master)
        z = maximum_filter1d((sc - sc.mean()) / (sc.std() + 1e-9), size=spread)
        total[m - s : m - s + len(z)] += np.maximum(z, 0.0)
    off = int(np.argmax(total)) - m
    log.debug("vote offset %.2fs", off / fps)
    return off


def align_clip(
    clip_y: np.ndarray,
    sr: int,
    master_features: np.ndarray,
    bpm: float,
) -> list[ClipAlignment]:
    """One ClipAlignment per segment of the clip, in clip order. Empty if the clip is too
    short or silent. Low-confidence segments are kept: the caller decides via confidence."""
    if len(clip_y) == 0 or np.max(np.abs(clip_y)) < 1e-4:
        return []
    fps = sr / HOP_LENGTH
    q = features(clip_y, sr)
    seg = max(round(MIN_SEGMENT_SECONDS * fps), round(ALIGN_BEATS_PER_SEGMENT * 60 / bpm * fps))
    if q.shape[1] < seg or master_features.shape[1] < seg:
        return []

    offset = _vote_offset(q, master_features, fps)
    win = round(REFINE_WINDOW * fps)
    out: list[ClipAlignment] = []
    for c0 in range(0, q.shape[1] - seg + 1, seg):
        expect = c0 + offset
        lo = max(0, expect - win)
        hi = min(master_features.shape[1], expect + seg + win)
        if hi - lo < seg:
            continue
        segment = q[:, c0 : c0 + seg]
        m0 = lo + int(np.argmax(_scores(segment, master_features[:, lo:hi])))
        conf = _confidence(_pearson(segment, master_features[:, m0 : m0 + seg]))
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
