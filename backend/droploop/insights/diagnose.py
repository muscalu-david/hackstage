"""Diagnose variant retention and output parameters for the next edit."""

from droploop.llm.client import diagnose_variant
from droploop.models import Diagnosis, Variant, VideoMetrics


def analyze_performance(metrics: VideoMetrics, variant: Variant) -> Diagnosis:
    return diagnose_variant(metrics, variant)
