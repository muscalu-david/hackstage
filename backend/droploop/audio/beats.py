"""Tempo, beats and downbeats of the master. Pure: numpy array in, plain values out."""

import logging

import librosa
import numpy as np

from droploop.config import HOP_LENGTH

log = logging.getLogger(__name__)

BEATS_PER_BAR = 4  # pop/dance masters; good enough for cutting


def detect_beats(y: np.ndarray, sr: int) -> tuple[float, list[float], list[float]]:
    """(bpm, beat times, downbeat times), all in seconds on the master timeline.

    librosa gives beats but not bars. The downbeat phase is the one of the 4 possible
    phases whose beats carry the most onset strength: bar starts are usually accented.
    """
    onset = librosa.onset.onset_strength(y=y, sr=sr, hop_length=HOP_LENGTH)
    tempo, frames = librosa.beat.beat_track(onset_envelope=onset, sr=sr, hop_length=HOP_LENGTH)
    beats = librosa.frames_to_time(frames, sr=sr, hop_length=HOP_LENGTH)
    # librosa's tempo is quantised to whole frames per beat; the average spacing of the
    # beats it placed over the whole song is not
    if len(beats) > 1:
        bpm = float(60.0 * (len(beats) - 1) / (beats[-1] - beats[0]))
    else:
        bpm = float(np.atleast_1d(tempo)[0])

    if len(frames) < BEATS_PER_BAR:
        return bpm, beats.tolist(), beats[:1].tolist()

    strength = onset[np.clip(frames, 0, len(onset) - 1)]
    phase = int(np.argmax([strength[p::BEATS_PER_BAR].mean() for p in range(BEATS_PER_BAR)]))
    downbeats = beats[phase::BEATS_PER_BAR]
    log.info("tempo %.1f bpm, %d beats, %d bars", bpm, len(beats), len(downbeats))
    return bpm, beats.tolist(), downbeats.tolist()


def waveform_peaks(y: np.ndarray, n: int = 160) -> list[float]:
    """`n` loudness values in 0..1 for drawing the waveform in the UI."""
    if len(y) == 0:
        return [0.0] * n
    chunks = np.array_split(np.abs(y), n)
    peaks = np.array([c.max() if len(c) else 0.0 for c in chunks])
    top = peaks.max()
    return (peaks / top if top > 0 else peaks).round(3).tolist()
