"""Lyrics with word timings, from the master only (once per song, cached by the caller).

Uses faster-whisper on CPU. It is imported lazily: the rest of the pipeline works without it,
and lyrics are optional (captions fall back to generic text).
"""

import logging
from functools import lru_cache

import librosa
import numpy as np

from droploop.models import LyricWord

log = logging.getLogger(__name__)

WHISPER_SR = 16000
DEFAULT_MODEL = "small"  # "base" if too slow on the laptop


@lru_cache(maxsize=1)
def _model(size: str):  # noqa: ANN202 - faster_whisper.WhisperModel, imported lazily
    from faster_whisper import WhisperModel

    log.info("loading whisper model %s (first run downloads it)", size)
    return WhisperModel(size, device="cpu", compute_type="int8")


def transcribe(
    y: np.ndarray, sr: int, language: str | None = None, model_size: str = DEFAULT_MODEL
) -> tuple[str, list[LyricWord]]:
    """(full lyrics text, words with start/end on the master timeline).

    Returns ("", []) if faster-whisper is not installed or nothing is sung.
    """
    try:
        model = _model(model_size)
    except ImportError:
        log.warning("faster-whisper not installed; skipping lyrics")
        return "", []

    audio = librosa.resample(y.astype(np.float32), orig_sr=sr, target_sr=WHISPER_SR)
    segments, info = model.transcribe(
        audio,
        language=language,
        word_timestamps=True,
        vad_filter=True,
        vad_parameters={"threshold": 0.35, "min_silence_duration_ms": 700},
    )
    words: list[LyricWord] = []
    lines: list[str] = []
    for segment in segments:  # a generator: transcription happens while iterating
        lines.append(segment.text.strip())
        for w in segment.words or []:
            text = w.word.strip()
            if text:
                words.append(LyricWord(text=text, start=round(w.start, 3), end=round(w.end, 3)))
    log.info("lyrics: %d words, language %s", len(words), info.language)
    return "\n".join(line for line in lines if line), words
