import librosa
import numpy as np

from droploop.audio.align import align_clip, apply_alignments, features
from droploop.config import ALIGN_MIN_CONFIDENCE, SAMPLE_RATE
from droploop.models import Clip
from tests.conftest import BPM

SR = SAMPLE_RATE


def _live_version(song: np.ndarray, start: float, seconds: float, rate: float, snr_db: float):
    """A 'phone recording': a slice of the master, played slightly faster, with noise."""
    y = song[int(start * SR) : int((start + seconds * rate) * SR)]
    y = librosa.effects.time_stretch(y, rate=rate)
    noise = np.random.default_rng(1).normal(size=len(y))
    noise *= np.sqrt(np.mean(y**2) / np.mean(noise**2) / 10 ** (snr_db / 10))
    return (y + noise).astype(np.float32)


def test_live_clip_lands_where_it_was_cut(song: np.ndarray) -> None:
    start, rate = 40.0, 1.02  # live tempo 2% faster than the studio master
    clip_y = _live_version(song, start, seconds=12.0, rate=rate, snr_db=10)

    al = align_clip(clip_y, SR, features(song, SR), BPM)
    assert len(al) >= 8
    good = [a for a in al if a.confidence >= ALIGN_MIN_CONFIDENCE]
    assert len(good) >= 0.7 * len(al)
    for a in good:
        expected = start + a.clip_start * rate
        assert abs(a.master_start - expected) < 0.15, (a, expected)

    clip = apply_alignments(Clip(id="c1", name="live.mov"), al)
    assert clip.lip_sync
    assert clip.master_span is not None
    assert abs(clip.master_span[0] - start) < 0.5


def test_noise_only_clip_is_broll(song: np.ndarray) -> None:
    crowd = np.random.default_rng(2).normal(size=8 * SR).astype(np.float32) * 0.3
    al = align_clip(crowd, SR, features(song, SR), BPM)
    clip = apply_alignments(Clip(id="c2", name="crowd.mp4"), al)
    assert not clip.lip_sync


def test_silent_clip_has_no_alignment(song: np.ndarray) -> None:
    assert align_clip(np.zeros(5 * SR, dtype=np.float32), SR, features(song, SR), BPM) == []
