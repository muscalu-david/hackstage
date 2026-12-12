"""Synthetic audio for tests: no media files in the repo."""

import numpy as np
import pytest

from droploop.config import SAMPLE_RATE

BPM = 120.0
BEAT = 60.0 / BPM
BAR = 4 * BEAT

# song form in bars: ("name", bars). Choruses share one chord progression and are louder.
FORM = [("intro", 4), ("verse", 8), ("chorus", 8), ("verse", 8), ("chorus", 8),
        ("bridge", 4), ("chorus", 8), ("outro", 4)]  # fmt: skip
CHORUS_CHORDS = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]]  # C Am F G


def chorus_spans() -> list[tuple[float, float]]:
    """(start, end) seconds of every chorus in the synthetic song."""
    spans, t = [], 0.0
    for name, bars in FORM:
        if name == "chorus":
            spans.append((t, t + bars * BAR))
        t += bars * BAR
    return spans


def _tone(midi: int, n: int, sr: int) -> np.ndarray:
    f = 440.0 * 2 ** ((midi - 69) / 12)
    t = np.arange(n) / sr
    return np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t)


def synth_song(sr: int = SAMPLE_RATE, seed: int = 0) -> np.ndarray:
    """~112s 'song': plucked chords on every beat, a click per beat (accented downbeat)."""
    rnd = np.random.default_rng(seed)
    beat_n = int(BEAT * sr)
    env = np.exp(-np.arange(beat_n) / (0.25 * sr))
    click = np.zeros(beat_n)
    click[: int(0.01 * sr)] = rnd.uniform(-1, 1, int(0.01 * sr))
    out = []
    for name, bars in FORM:
        loud = 1.0 if name == "chorus" else 0.45
        for b in range(bars):
            if name == "chorus":
                chord = CHORUS_CHORDS[b % len(CHORUS_CHORDS)]
            else:  # every other bar is a different random chord
                root = int(rnd.integers(48, 72))
                chord = [root, root + int(rnd.choice([3, 4])), root + 7]
            for beat in range(4):
                x = sum(_tone(m, beat_n, sr) for m in chord) * env / 3
                x = x + click * (1.0 if beat == 0 else 0.4)
                out.append(loud * x)
    y = np.concatenate(out).astype(np.float32)
    return y / np.max(np.abs(y))


def pytest_configure(config: pytest.Config) -> None:
    config.addinivalue_line("markers", "slow: ffmpeg / real media")
    config.addinivalue_line("markers", "llm: real Claude API calls (costs money)")


@pytest.fixture(autouse=True)
def no_claude(monkeypatch: pytest.MonkeyPatch, tmp_path_factory: pytest.TempPathFactory) -> None:
    """Tests never call a real LLM API (it costs money): every ask() fails with LLMError,
    and the answer cache is empty, so the code under test takes its fallback path."""
    from droploop.llm import client

    def _disabled():  # noqa: ANN202
        raise client.LLMError("LLM disabled in tests")

    monkeypatch.setattr(client, "_client", _disabled)
    monkeypatch.setattr(client, "_gemini", _disabled)
    monkeypatch.setattr(client, "LLM_CACHE_DIR", tmp_path_factory.mktemp("llm_cache"))


@pytest.fixture(scope="session")
def song() -> np.ndarray:
    return synth_song()
