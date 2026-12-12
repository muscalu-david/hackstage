"""Extract TikTok Studio metrics from a screenshot via Gemini Vision."""

from pathlib import Path

from droploop.llm.client import extract_studio_metrics
from droploop.models import VideoMetrics


def parse_screenshot(screenshot: Path | bytes) -> VideoMetrics:
    return extract_studio_metrics(screenshot)
