"""Constants shared by several modules. Plain values for now, no settings library."""

import os
from pathlib import Path

from pydantic import SecretStr

REPO_ROOT = Path(__file__).resolve().parents[2]


def _load_env(path: Path) -> None:
    """KEY=VALUE lines from backend/.env into the environment (real env vars win)."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            if value.strip():
                os.environ.setdefault(key.strip(), value.strip().strip("\"'"))


_load_env(REPO_ROOT / "backend" / ".env")


def gemini_api_key() -> SecretStr:
    """GEMINI_API_KEY (or GOOGLE_API_KEY) from the environment / backend/.env.
    SecretStr keeps it out of logs and reprs; call get_secret_value() only to use it."""
    return SecretStr(os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "")


GEMINI_DEFAULT_MODEL = "gemini-2.5-flash"


def gemini_model() -> str:
    return os.environ.get("GEMINI_MODEL", "").strip() or GEMINI_DEFAULT_MODEL


PROJECTS_DIR = REPO_ROOT / "data" / "projects"
LLM_CACHE_DIR = REPO_ROOT / "data" / "llm_cache"  # LLM answers, so the demo works offline
SAMPLES_DIR = REPO_ROOT / "data" / "samples"  # organizer media: master.*, clips/, studio.png

# audio analysis
SAMPLE_RATE = 22050  # every analysed signal is mono at this rate
HOP_LENGTH = 512  # ~23 ms per feature frame at 22050 Hz

# alignment
ALIGN_MIN_CONFIDENCE = 0.6  # below this a clip is B-roll (no lip-sync)
ALIGN_BEATS_PER_SEGMENT = 2  # clips are aligned in pieces of this many beats
ALIGN_SEARCH_WINDOW = 3.0  # seconds around the expected master position

# hooks
HOOK_TARGET_SECONDS = 15.0
HOOK_COUNT = 3

# render
FPS = 30
PREVIEW_SIZE = (720, 1280)
EXPORT_SIZE = (1080, 1920)
AI_LABEL = "AI-assisted edit"
