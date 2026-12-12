"""TikTok Studio screenshot -> VideoMetrics.

TikTok's analytics API is restricted, so we read what the label already sees: a screenshot.
The LLM reads the numbers off the image; this module checks and normalises them.
"""

import logging
from pathlib import Path

import numpy as np
from pydantic import BaseModel, Field

from droploop.llm import prompts
from droploop.llm.client import LLMError, ask
from droploop.models import VideoMetrics

log = logging.getLogger(__name__)


class RetentionPoint(BaseModel):
    second: float
    percent: float = Field(description="percent of viewers still watching, 0-100")


class ScreenshotReading(BaseModel):
    readable: bool = Field(description="false if this is not a TikTok Studio analytics screen")
    views: int | None = None
    avg_watch_seconds: float | None = None
    completion_percent: float | None = Field(None, description="'watched full video' percentage")
    retention: list[RetentionPoint] = []


class ScreenshotError(ValueError):
    """The image could not be read as TikTok Studio analytics."""


def percent_at(retention: list[tuple[float, float]], second: float) -> float:
    """Viewers still watching at `second`, linearly interpolated on the curve."""
    if not retention:
        return 100.0
    xs, ys = zip(*sorted(retention), strict=True)
    return float(np.interp(second, xs, ys))


def to_metrics(reading: ScreenshotReading, file: str) -> VideoMetrics:
    """Validate a reading and turn it into VideoMetrics. Pure: no API call."""
    if not reading.readable:
        raise ScreenshotError("this does not look like a TikTok Studio analytics screenshot")
    points = sorted(
        (max(0.0, p.second), float(np.clip(p.percent, 0, 100))) for p in reading.retention
    )
    if points and points[0][0] > 0:
        points.insert(0, (0.0, 100.0))
    if len(points) < 2 and reading.avg_watch_seconds is None:
        raise ScreenshotError("no retention curve and no average watch time in the screenshot")

    completion = reading.completion_percent
    if completion is None:
        completion = points[-1][1] if points else 0.0
    avg = reading.avg_watch_seconds
    if avg is None:  # area under the retention curve = average seconds watched
        xs, ys = zip(*points, strict=True)
        avg = float(np.trapezoid(np.array(ys) / 100, xs))
    return VideoMetrics(
        file=file,
        avg_watch=round(avg, 2),
        completion=round(float(completion), 1),
        drop_at_2s=round(100.0 - percent_at(points, 2.0), 1),
        retention=points,
        views=reading.views,
    )


def read_metrics(image: Path) -> VideoMetrics:
    """Read a TikTok Studio screenshot. Raises ScreenshotError or LLMError."""
    reading = ask(
        ScreenshotReading,
        prompts.SCREENSHOT_PROMPT,
        system=prompts.SCREENSHOT_SYSTEM,
        images=[image],
        effort="low",
    )
    metrics = to_metrics(reading, image.name)
    log.info("metrics from %s: %s", image.name, metrics.model_dump())
    return metrics


__all__ = ["LLMError", "ScreenshotError", "percent_at", "read_metrics", "to_metrics"]
