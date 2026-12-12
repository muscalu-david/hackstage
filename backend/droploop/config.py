from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Google AI Studio / Gemini API (loaded from backend/.env; never log or commit)
    gemini_api_key: SecretStr = SecretStr("")
    gemini_model: str = "gemini-2.5-flash"

    # Paths
    data_dir: Path = REPO_ROOT / "data"
    projects_dir: Path = REPO_ROOT / "data" / "projects"
    samples_dir: Path = REPO_ROOT / "data" / "samples"

    # Domain constants
    align_min_confidence: float = 0.6
    analysis_sample_rate: int = 22050
    max_image_side: int = 1568
    ai_disclosure_label: str = "AI-assisted edit"

    def require_gemini_key(self) -> str:
        key = self.gemini_api_key.get_secret_value().strip()
        if not key:
            raise RuntimeError(
                "GEMINI_API_KEY is not configured. Add it to backend/.env before calling Gemini."
            )
        return key


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
