"""Localized on-screen captions (text overlays only: no voice, no likeness).

Uses keyframes from the uploaded video clips + detected hook lyrics + creator vibe so the
LLM writes visually grounded, scroll-stopping social hooks. Falls back to built-in
FALLBACK_TEXTS on any error so rendering never waits on the network.
"""

import logging
import tempfile
from pathlib import Path

from pydantic import BaseModel, Field

from droploop.edit.variants import FALLBACK_TEXTS, VIBE_FALLBACK_TEXTS
from droploop.ingest.classify import keyframe
from droploop.llm import prompts
from droploop.llm.client import LLMError, ask
from droploop.models import Analysis, Clip

log = logging.getLogger(__name__)

MAX_WORDS = 11

VIBE_DESCRIPTIONS: dict[str, str] = {
    "auto": (
        "Mix viral (combine POV, wait-for-the-drop curiosity, comment-bait, and visual reaction)"
    ),
    "hype": "High energy / concert drop / goosebumps / volume-up hype",
    "emotional": "Relatable late-night POV / heartbreak / lyrics-hit-different emotional angle",
    "debate": "Comment-bait / share-with-a-friend / polarizing question that sparks comments",
    "curiosity": "Retention & tension hook (make the viewer stay until the drop / chorus hits)",
}


class LanguageCaptions(BaseModel):
    lang: str = Field(description="language code exactly as requested, e.g. 'ro'")
    captions: list[str]


class CaptionSet(BaseModel):
    languages: list[LanguageCaptions]


def _facts(analysis: Analysis, title: str, clips: list[Clip] | None = None) -> str:
    lines = [f"Title: {title}" if title else "Title: (not given; do not invent one)"]
    energy = "fast / high-energy" if analysis.bpm >= 118 else "mid-tempo / emotional"
    lines.append(f"Tempo: {analysis.bpm:.0f} BPM ({energy})")
    if clips:
        ok = [c for c in clips if c.status == "ok"]
        kinds = sorted({c.kind for c in ok if c.kind})
        scales = sorted({c.shot_scale for c in ok if c.shot_scale})
        synced = sum(1 for c in ok if c.lip_sync)
        lines.append(
            f"Uploaded footage: {len(ok)} clip(s) ({synced} lip-synced to studio master)"
            + (f", scenes={', '.join(kinds)}" if kinds else "")
            + (f", framing={', '.join(scales)}" if scales else "")
        )
    for h in analysis.hooks:
        words = [w.text for w in analysis.words if h.start <= w.start < h.end]
        sung = f' Lyrics sung here: "{" ".join(words)}"' if words else ""
        lines.append(f"Hook {h.start:.0f}-{h.end:.0f}s: {h.reason}{sung}")
    if not any(analysis.words) and analysis.lyrics:
        lines.append(f'Transcript excerpt: "{analysis.lyrics[:240]}"')
    return "\n".join(lines)


def _clean(text: str, max_words: int) -> str:
    cleaned = " ".join(text.replace("#", "").strip().strip('"\'„”').split())
    words = cleaned.split()
    if len(words) <= max_words:
        return cleaned
    return " ".join(words[:max_words])


def _sample_keyframes(clips: list[Clip], project_dir: Path, tmp_dir: Path) -> list[Path]:
    """Extract up to 3 representative frames from uploaded clips so the LLM sees the footage."""
    usable = [c for c in clips if c.status == "ok" and c.file is not None and c.file.width]
    if not usable:
        return []
    # Prioritize lip-synced clips first, then variety
    ordered = sorted(usable, key=lambda c: (not c.lip_sync, -(c.confidence or 0.0)))[:3]
    frames: list[Path] = []
    for i, clip in enumerate(ordered):
        src = project_dir / clip.file.path  # type: ignore[union-attr]
        if not src.exists():
            continue
        dur = clip.file.duration or 4.0  # type: ignore[union-attr]
        at = min(max(0.5, dur * 0.4), max(0.5, dur - 0.5))
        out = tmp_dir / f"cap_kf_{i}.png"
        try:
            keyframe(src, at, out)
            frames.append(out)
        except Exception as e:
            log.debug("skipping caption keyframe for %s: %s", clip.name, e)
    return frames


def generate_captions(
    analysis: Analysis,
    langs: list[str],
    title: str = "",
    count: int = 4,
    clips: list[Clip] | None = None,
    project_dir: Path | None = None,
    vibe: str = "auto",
    context: str = "",
) -> dict[str, list[str]]:
    """{lang: [caption, ...]} for every requested language, grounded in clip frames + lyrics."""
    vibe_key = vibe if vibe in VIBE_DESCRIPTIONS else "auto"
    vibe_fallbacks = VIBE_FALLBACK_TEXTS.get(vibe_key, FALLBACK_TEXTS)
    out = {
        lang: vibe_fallbacks.get(lang) or FALLBACK_TEXTS.get(lang, FALLBACK_TEXTS["en"])
        for lang in langs
    }
    try:
        with tempfile.TemporaryDirectory() as tmp:
            frames = (
                _sample_keyframes(clips, project_dir, Path(tmp))
                if clips and project_dir
                else []
            )
            result = ask(
                CaptionSet,
                prompts.CAPTIONS_PROMPT.format(
                    facts=_facts(analysis, title, clips),
                    vibe=VIBE_DESCRIPTIONS[vibe_key],
                    context=context.strip() or "(none)",
                    count=max(count, 4),
                    langs=", ".join(langs),
                    max_words=MAX_WORDS,
                ),
                system=prompts.CAPTIONS_SYSTEM,
                images=frames or None,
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
