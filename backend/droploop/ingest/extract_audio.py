"""Turn any input (master or clip) into the wav that audio/ analyses: mono, 22050 Hz.

Results are cached in the project's cache/ folder, keyed by a hash of the source file,
so re-running analyze on the same files skips this step.
"""

import hashlib
import logging
from pathlib import Path

from droploop.config import SAMPLE_RATE
from droploop.ingest.probe import has_audio
from droploop.render.ffmpeg import run_ffmpeg

log = logging.getLogger(__name__)

_CHUNK = 1 << 20  # 1 MiB


def file_hash(path: Path) -> str:
    """Fast content key: size + first and last MiB. Videos can be GBs; full hashing is slow."""
    size = path.stat().st_size
    h = hashlib.sha1(str(size).encode())
    with path.open("rb") as f:
        h.update(f.read(_CHUNK))
        if size > 2 * _CHUNK:
            f.seek(-_CHUNK, 2)
            h.update(f.read(_CHUNK))
    return h.hexdigest()[:16]


def extract_audio(src: Path, cache_dir: Path) -> Path | None:
    """Path to `src`'s audio as mono 22050 Hz 16-bit wav, or None if `src` has no audio."""
    out = cache_dir / f"audio_{file_hash(src)}.wav"
    if out.exists():
        log.debug("cache hit %s -> %s", src.name, out.name)
        return out
    if not has_audio(src):
        log.info("%s has no audio track", src.name)
        return None

    cache_dir.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.stem + ".part.wav")  # rename at the end: no half-written cache
    run_ffmpeg([
        "-i", str(src), "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE),
        "-c:a", "pcm_s16le", str(tmp),
    ])  # fmt: skip
    tmp.replace(out)
    log.info("extracted audio %s -> %s", src.name, out.name)
    return out
