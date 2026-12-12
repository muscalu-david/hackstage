"""VideoMetrics + the variant that produced them -> Diagnosis (problems + next changes).

The LLM explains the numbers; if it is unavailable, rule_based() gives a simpler diagnosis
from the same thresholds, so the feedback loop always closes during the demo.
"""

import json
import logging
from typing import Literal

from pydantic import BaseModel, Field

from droploop.llm import prompts
from droploop.llm.client import LLMError, ask
from droploop.models import Diagnosis, ShotScale, Variant, VariantChanges, VideoMetrics

log = logging.getLogger(__name__)

# rough TikTok benchmarks for short music clips
HIGH_EARLY_DROP = 30.0  # % lost in the first 2s
LOW_COMPLETION = 25.0  # % who watch to the end
MAX_WORDS_EARLY_DROP = 5


class ChangesOut(BaseModel):
    first_shot: ShotScale
    max_words: int = Field(description="caption length limit for the next variant, 2-8")
    beats_per_shot: Literal[1, 2, 4]


class DiagnosisOut(BaseModel):
    problems: list[str] = Field(description="1-3 short sentences in Romanian")
    next: ChangesOut


def _variant_facts(v: Variant) -> str:
    return json.dumps(
        {
            "first_shot": v.first_shot,
            "cuts_every_beats": v.beats_per_shot,
            "caption": v.text,
            "caption_words": len(v.text.split()),
            "number_of_shots": len(v.shots),
            "lip_synced_shots": sum(s.lip_sync for s in v.shots),
            "length_seconds": round(v.hook.end - v.hook.start, 1),
            "hook_reason": v.hook.reason,
        },
        ensure_ascii=False,
    )


def rule_based(metrics: VideoMetrics, variant: Variant) -> Diagnosis:
    """Diagnosis without the LLM: a few thresholds on the same numbers."""
    problems: list[str] = []
    words = len(variant.text.split())
    first: ShotScale = variant.first_shot
    max_words = max(words, 2)
    beats = variant.beats_per_shot

    if metrics.drop_at_2s > HIGH_EARLY_DROP:
        problems.append(
            f"Retenția cade cu {metrics.drop_at_2s:.0f}% în primele 2 secunde: "
            "primul cadru nu prinde atenția."
        )
        first = "close_up"
        if words > MAX_WORDS_EARLY_DROP:
            problems.append(f"Textul are {words} cuvinte: e greu de citit în primele secunde.")
            max_words = MAX_WORDS_EARLY_DROP
    if metrics.completion < LOW_COMPLETION:
        problems.append(
            f"Doar {metrics.completion:.0f}% ajung la final: ritmul e prea lent pe la mijloc."
        )
        beats = max(1, beats // 2)
    if not problems:
        problems.append("Retenția e bună: păstrăm aceeași formulă și schimbăm doar hook-ul.")
    return Diagnosis(
        problems=problems[:3],
        next=VariantChanges(first_shot=first, max_words=min(max_words, 8), beats_per_shot=beats),
    )


def diagnose(metrics: VideoMetrics, variant: Variant) -> Diagnosis:
    try:
        out = ask(
            DiagnosisOut,
            prompts.DIAGNOSE_PROMPT.format(
                metrics=metrics.model_dump_json(exclude={"file"}),
                variant=_variant_facts(variant),
            ),
            system=prompts.DIAGNOSE_SYSTEM,
            effort="medium",
        )
    except LLMError as e:
        log.warning("diagnosis from the LLM failed (%s); using rules", e)
        return rule_based(metrics, variant)
    return Diagnosis(
        problems=[p.strip() for p in out.problems if p.strip()][:3]
        or rule_based(metrics, variant).problems,
        next=VariantChanges(
            first_shot=out.next.first_shot,
            max_words=min(max(out.next.max_words, 2), 8),
            beats_per_shot=out.next.beats_per_shot,
        ),
    )
