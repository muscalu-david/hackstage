"""Localized on-screen captions (text overlays only: no voice, no likeness).

Asks the LLM for a few captions per language; on any failure returns the built-in
FALLBACK_TEXTS so rendering never waits on the network.
"""

import logging

from pydantic import BaseModel, Field

from droploop.edit.variants import FALLBACK_TEXTS
from droploop.llm import prompts
from droploop.llm.client import LLMError, ask
from droploop.models import Analysis

log = logging.getLogger(__name__)

MAX_WORDS = 6


class LanguageCaptions(BaseModel):
    lang: str = Field(description="language code exactly as requested, e.g. 'ro'")
    captions: list[str]


class CaptionSet(BaseModel):
    languages: list[LanguageCaptions]


def _facts(analysis: Analysis, title: str) -> str:
    lines = [f"Title: {title}" if title else "Title: (not given; do not invent one)"]
    lines.append(f"Tempo: {analysis.bpm:.0f} BPM")
    for h in analysis.hooks:
        words = [w.text for w in analysis.words if h.start <= w.start < h.end]
        sung = f' Lyrics sung here: "{" ".join(words)}"' if words else ""
        lines.append(f"Hook {h.start:.0f}-{h.end:.0f}s: {h.reason}{sung}")
    return "\n".join(lines)


def _clean(text: str, max_words: int) -> str:
    return " ".join(text.replace("#", "").split()[:max_words])


def generate_captions(
    analysis: Analysis, langs: list[str], title: str = "", count: int = 4
) -> dict[str, list[str]]:
    """{lang: [caption, ...]} for every requested language, never empty."""
    out = {lang: FALLBACK_TEXTS.get(lang, FALLBACK_TEXTS["en"]) for lang in langs}
    try:
        result = ask(
            CaptionSet,
            prompts.CAPTIONS_PROMPT.format(
                facts=_facts(analysis, title),
                count=count,
                langs=", ".join(langs),
                max_words=MAX_WORDS,
            ),
            system=prompts.CAPTIONS_SYSTEM,
            effort="low",
        )
    except LLMError as e:
        log.warning("captions from the LLM failed (%s); using built-in texts", e)
        return out
    for item in result.languages:
        lang = item.lang.strip().lower()
        texts = [t for t in (_clean(c, MAX_WORDS) for c in item.captions) if t]
        if lang in out and texts:
            out[lang] = texts
    return out


class HookChoice(BaseModel):
    hook_id: str = Field(description="id of the chosen hook, exactly as given")
    reason: str


def select_best_hook(analysis: Analysis, title: str = "") -> Analysis:
    """Moves the hook the LLM likes best to the front. On any failure, keeps the order."""
    if len(analysis.hooks) < 2:
        return analysis
    try:
        choice = ask(
            HookChoice,
            prompts.HOOK_PROMPT.format(facts=_facts_with_ids(analysis, title)),
            system=prompts.HOOK_SYSTEM,
            effort="low",
        )
    except LLMError as e:
        log.warning("hook selection by the LLM failed (%s); keeping audio ranking", e)
        return analysis
    best = next((h for h in analysis.hooks if h.id == choice.hook_id.strip()), None)
    if best is None:
        log.warning("LLM chose unknown hook %r; keeping audio ranking", choice.hook_id)
        return analysis
    best = best.model_copy(update={"reason": f"{best.reason}; {choice.reason.strip()}"})
    rest = [h for h in analysis.hooks if h.id != best.id]
    return analysis.model_copy(update={"hooks": [best, *rest]})


def _facts_with_ids(analysis: Analysis, title: str) -> str:
    lines = _facts(analysis, title).splitlines()
    head = [ln for ln in lines if not ln.startswith("Hook ")]
    hooks = [ln for ln in lines if ln.startswith("Hook ")]
    tagged = [f"[id={h.id}] {ln}" for h, ln in zip(analysis.hooks, hooks, strict=True)]
    return "\n".join(head + tagged)
