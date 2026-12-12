"""Find the ~15s segments of the master that work as a TikTok hook.

A hook here is a bar-aligned window that is loud (energy) and comes back elsewhere in the
song (repetition, measured on beat-synchronous chroma). Choruses score high on both.
"""

import logging

import librosa
import numpy as np

from droploop.config import HOOK_COUNT, HOOK_TARGET_SECONDS, HOP_LENGTH
from droploop.models import Hook

log = logging.getLogger(__name__)

ENERGY_WEIGHT = 0.5
REPEAT_WEIGHT = 0.5
REPEAT_THRESHOLD = 0.85  # mean chroma cosine above which two windows count as "the same"


def _beat_features(y: np.ndarray, sr: int, beats: list[float]) -> tuple[np.ndarray, np.ndarray]:
    """Per-beat (chroma 12xB, unit columns) and per-beat RMS loudness (B,)."""
    frames = librosa.time_to_frames(beats, sr=sr, hop_length=HOP_LENGTH)
    chroma = librosa.feature.chroma_cens(y=y, sr=sr, hop_length=HOP_LENGTH)
    rms = librosa.feature.rms(y=y, hop_length=HOP_LENGTH)[0]
    n = min(chroma.shape[1], len(rms))
    frames = frames[frames < n]
    # sync() puts one column per interval between boundaries; drop the pre-roll before beat 0
    c = librosa.util.sync(chroma[:, :n], frames, aggregate=np.median)[:, 1:]
    r = librosa.util.sync(rms[None, :n], frames, aggregate=np.mean)[0, 1:]
    c = c / (np.linalg.norm(c, axis=0, keepdims=True) + 1e-9)
    return c, r


def _repetition(chroma: np.ndarray, length: int) -> tuple[np.ndarray, np.ndarray]:
    """For each window start i (in beats): best similarity to any non-overlapping window,
    and how many such windows are above REPEAT_THRESHOLD."""
    n = chroma.shape[1] - length + 1
    if n <= 0:
        return np.zeros(0), np.zeros(0, dtype=int)
    sim = chroma.T @ chroma  # beat x beat cosine
    kernel = np.ones(length) / length
    win = np.zeros((n, n))  # win[i, j] = similarity of the windows starting at beats i and j
    for lag in range(length, n):  # only non-overlapping pairs
        s = np.convolve(np.diagonal(sim, offset=lag), kernel, mode="valid")[: n - lag]
        idx = np.arange(n - lag)
        win[idx, idx + lag] = s
        win[idx + lag, idx] = s
    best = win.max(axis=1)
    hits = win > REPEAT_THRESHOLD
    # one repeat matches over a few neighbouring beats: count runs of hits, not hits
    count = (hits[:, 1:] & ~hits[:, :-1]).sum(axis=1) + hits[:, 0]
    return best, count


def _norm(x: np.ndarray) -> np.ndarray:
    span = x.max() - x.min()
    return (x - x.min()) / span if span > 0 else np.zeros_like(x)


def find_hooks(
    y: np.ndarray,
    sr: int,
    beats: list[float],
    downbeats: list[float],
    n: int = HOOK_COUNT,
    target: float = HOOK_TARGET_SECONDS,
) -> list[Hook]:
    """Up to `n` non-overlapping hooks, best first. Each starts and ends on a downbeat."""
    if len(beats) < 8 or len(downbeats) < 2:
        log.warning("too few beats for hook detection; using the start of the song")
        end = min(target, len(y) / sr)
        return [Hook(id="h1", start=0.0, end=end, score=0.0, reason="Ritm nedetectat.")]

    bar = float(np.median(np.diff(downbeats)))
    bars = max(1, round(target / bar))
    beats_arr = np.asarray(beats)
    per_bar = max(1, round(bar / float(np.median(np.diff(beats_arr)))))
    length = bars * per_bar  # window length in beats

    chroma, rms = _beat_features(y, sr, beats)
    best, count = _repetition(chroma, length)
    if len(best) == 0:
        end = min(target, len(y) / sr)
        return [Hook(id="h1", start=0.0, end=end, score=0.0, reason="Piesă prea scurtă.")]
    energy = np.convolve(rms, np.ones(length) / length, mode="valid")[: len(best)]

    # candidates: windows starting on a downbeat
    starts = [int(np.argmin(np.abs(beats_arr - d))) for d in downbeats]
    starts = [i for i in dict.fromkeys(starts) if i < len(best)]
    e, r = _norm(energy[starts]), _norm(best[starts])
    score = ENERGY_WEIGHT * e + REPEAT_WEIGHT * r

    hooks: list[Hook] = []
    taken: list[tuple[int, int]] = []
    for k in np.argsort(-score):
        i = starts[k]
        if any(i < b and a < i + length for a, b in taken):
            continue
        taken.append((i, i + length))
        start = float(beats_arr[i])
        last = i + length
        end = float(beats_arr[last]) if last < len(beats_arr) else start + bars * bar
        hooks.append(
            Hook(
                id=f"h{len(hooks) + 1}",
                start=round(start, 3),
                end=round(end, 3),
                score=round(float(score[k]), 3),
                reason=_reason(float(e[k]), int(count[i])),
            )
        )
        if len(hooks) == n:
            break
    log.info("hooks: %s", [(h.start, h.end, h.score) for h in hooks])
    return hooks


def _reason(energy: float, repeats: int) -> str:
    level = "foarte mare" if energy > 0.8 else "mare" if energy > 0.5 else "medie"
    if repeats >= 2:
        rep = f"se repetă de {repeats + 1} ori în piesă (probabil refrenul)"
    elif repeats == 1:
        rep = "apare de două ori în piesă"
    else:
        rep = "nu se repetă"
    return f"Energie {level}; {rep}."
