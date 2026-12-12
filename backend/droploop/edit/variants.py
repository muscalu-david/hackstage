"""N creatively different variants of one song: other hook, first frame, cut rhythm, text.

Different on purpose (like A/B testing in ads), not copies. Captions normally come from
edit/captions.py (LLM); FALLBACK_TEXTS are used when no captions are passed, so the
core pipeline never needs the network.
"""

import logging

from droploop.edit.planner import plan_shots
from droploop.models import Analysis, Clip, Hook, ShotScale, Variant, VariantChanges

log = logging.getLogger(__name__)

FIRST_SHOTS: list[ShotScale] = ["close_up", "wide", "medium"]
RHYTHMS = [2, 1, 4]  # beats per shot

FALLBACK_TEXTS: dict[str, list[str]] = {
    "ro": ["POV: ai prins refrenul ăsta live", "cine era acolo?", "dă volumul la maxim",
           "refrenul ăsta, live, e altceva"],
    "en": ["the crowd took over this chorus", "turn the volume up", "you had to be there",
           "POV: front row for this chorus"],
    "es": ["nadie estaba listo para esto", "sube el volumen", "este coro en vivo es otra cosa",
           "POV: primera fila"],
}  # fmt: skip

_SCALE_RO = {"close_up": "prim-plan", "medium": "plan mediu", "wide": "plan larg"}
_RHYTHM_RO = {1: "pe beat", 2: "pe 2 beat-uri", 4: "pe măsură"}


def describe(first_shot: ShotScale, beats_per_shot: int, extra: str = "") -> str:
    """The short summary shown under each variant in the UI."""
    parts = [f"shot 1: {_SCALE_RO[first_shot]}", f"tăieturi {_RHYTHM_RO.get(beats_per_shot, '')}"]
    return " · ".join([*parts, extra] if extra else parts)


def coverage(hook: Hook, clips: list[Clip]) -> float:
    """Share (0..1) of the hook that at least one lip-synced clip covers."""
    spans = sorted(c.master_span for c in clips if c.lip_sync and c.master_span)
    covered, reach = 0.0, hook.start
    for a, b in spans:
        a, b = max(a, reach), min(b, hook.end)
        if b > a:
            covered += b - a
            reach = b
    return covered / (hook.end - hook.start) if hook.end > hook.start else 0.0


def make_variants(
    analysis: Analysis,
    clips: list[Clip],
    count: int,
    langs: list[str],
    texts: dict[str, list[str]] | None = None,
    only_hook: Hook | None = None,
) -> list[Variant]:
    """`count` variants cycling through hooks, languages, first shots and rhythms.

    Hooks that the clips actually cover with lip-sync come first: a chorus nobody filmed
    would give a video of B-roll only. Hooks with no coverage are used only if none has any.
    `only_hook` (e.g. picked by hand on the timeline) replaces the detected hooks.
    """
    candidates = [only_hook] if only_hook else analysis.hooks
    if not candidates:
        return []
    texts = texts or FALLBACK_TEXTS
    langs = langs or ["ro"]
    cov = {h.id: coverage(h, clips) for h in candidates}
    hooks = sorted(candidates, key=lambda h: (-round(cov[h.id], 1), -h.score))
    hooks = [h for h in hooks if cov[h.id] > 0] or hooks
    log.info("hook coverage: %s", {k: round(v, 2) for k, v in cov.items()})
    numbers = {h.id: f"#{i + 1}" for i, h in enumerate(analysis.hooks)}
    out: list[Variant] = []
    for i in range(count):
        hook = hooks[i % len(hooks)]
        lang = langs[i % len(langs)]
        first_shot = FIRST_SHOTS[i % len(FIRST_SHOTS)]
        beats_per_shot = RHYTHMS[(i + i // len(RHYTHMS)) % len(RHYTHMS)]
        options = texts.get(lang) or FALLBACK_TEXTS.get(lang) or FALLBACK_TEXTS["en"]
        out.append(
            Variant(
                id=f"v{i + 1}",
                name=f"V{i + 1} · Hook {numbers.get(hook.id, 'manual')}",
                hook=hook,
                lang=lang,
                first_shot=first_shot,
                beats_per_shot=beats_per_shot,
                text=options[i % len(options)],
                params=describe(first_shot, beats_per_shot),
                shots=plan_shots(hook, analysis.beats, clips, beats_per_shot, first_shot, i + 1),
            )
        )
    log.info("made %d variants", len(out))
    return out


def correct_variant(
    variant: Variant, changes: VariantChanges, beats: list[float], clips: list[Clip], new_id: str
) -> Variant:
    """The next variant after insights: same hook, with the diagnosed changes applied."""
    text = " ".join(variant.text.split()[: changes.max_words])
    return variant.model_copy(
        update={
            "id": new_id,
            "name": f"{new_id.upper()} · corectată din {variant.id.upper()}",
            "first_shot": changes.first_shot,
            "beats_per_shot": changes.beats_per_shot,
            "text": text,
            "params": describe(
                changes.first_shot, changes.beats_per_shot, f"text ≤ {changes.max_words} cuvinte"
            ),
            "shots": plan_shots(
                variant.hook,
                beats,
                clips,
                changes.beats_per_shot,
                changes.first_shot,
                seed=int(new_id.lstrip("v") or 0) + 100,
            ),  # fmt: skip
            "corrected_from": variant.id,
            "output_url": None,
        }
    )
