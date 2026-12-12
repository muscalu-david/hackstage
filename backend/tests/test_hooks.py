import numpy as np

from droploop.audio.beats import detect_beats, waveform_peaks
from droploop.audio.hooks import find_hooks
from droploop.config import SAMPLE_RATE
from tests.conftest import BPM, chorus_spans


def test_beats_find_tempo_and_bars(song: np.ndarray) -> None:
    bpm, beats, downbeats = detect_beats(song, SAMPLE_RATE)
    assert abs(bpm - BPM) < 2
    assert len(beats) > 200
    # downbeats are every 4 beats, on a bar line (multiple of 2s in the synthetic song)
    assert np.allclose(np.diff(downbeats[:10]), 2.0, atol=0.05)
    assert all(min(d % 2.0, 2.0 - d % 2.0) < 0.06 for d in downbeats[:10])


def test_top_hook_is_a_chorus(song: np.ndarray) -> None:
    _, beats, downbeats = detect_beats(song, SAMPLE_RATE)
    hooks = find_hooks(song, SAMPLE_RATE, beats, downbeats)
    assert 1 <= len(hooks) <= 3
    assert [h.id for h in hooks] == [f"h{i + 1}" for i in range(len(hooks))]
    assert hooks[0].score >= hooks[-1].score

    def overlap(h, span) -> float:
        return max(0.0, min(h.end, span[1]) - max(h.start, span[0])) / (h.end - h.start)

    for h in hooks:
        assert 12 <= h.end - h.start <= 18
    assert max(overlap(hooks[0], s) for s in chorus_spans()) > 0.75
    # the three hooks don't overlap each other
    for a in hooks:
        for b in hooks:
            assert a is b or a.end <= b.start or b.end <= a.start


def test_waveform_peaks() -> None:
    y = np.concatenate([np.zeros(1000), np.ones(1000) * 0.5])
    peaks = waveform_peaks(y, n=4)
    assert peaks == [0.0, 0.0, 1.0, 1.0]
