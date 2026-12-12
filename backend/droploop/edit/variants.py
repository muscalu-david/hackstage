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
PACE_BEATS: dict[str, int] = {"fast": 1, "balanced": 2, "smooth": 4}

FALLBACK_TEXTS: dict[str, list[str]] = {
    "ro": [
        "așteaptă secunda 3 când intră refrenul ăsta",
        "zi sincer: sună mai bine live sau studio?",
        "POV: ai prins momentul ăsta fix din față",
        "trimite asta persoanei care nu lipsea de aici",
    ],
    "en": [
        "wait for the chorus to hit right here",
        "be honest: live energy or studio version?",
        "POV: front row when this part dropped",
        "send this to who you'd bring here",
    ],
    "es": [
        "espera al segundo 3 cuando entra el coro",
        "sé honesto: ¿mejor en vivo o en estudio?",
        "POV: primera fila justo en esta parte",
        "envía esto a quien vendría contigo",
    ],
    "tr": [
        "nakaratın girdiği o ana kadar bekle",
        "dürüst ol: canlı mı daha iyi stüdyo mu?",
        "POV: en önde tam bu anı yakaladın",
        "bunu buraya götüreceğin kişiye gönder",
    ],
}

VIBE_FALLBACK_TEXTS: dict[str, dict[str, list[str]]] = {
    "auto": FALLBACK_TEXTS,
    "hype": {
        "ro": [
            "dă volumul la maxim pe refrenul ăsta",
            "piele de găină de fiecare dată pe drop",
            "energia asta nu poate fi explicată în cuvinte",
            "momentul când toată sala a explodat",
        ],
        "en": [
            "turn your volume all the way up",
            "goosebumps every single time this drops",
            "this live energy hits completely different",
            "the exact second the whole room went off",
        ],
        "es": [
            "sube el volumen al máximo en esta parte",
            "piel de gallina cada vez que entra",
            "esta energía en vivo es de otro planeta",
            "el segundo exacto en que explotó todo",
        ],
        "tr": [
            "bu kısımda sesi sonuna kadar aç",
            "her seferinde tüyler diken diken oluyor",
            "bu sahne enerjisi bambaşka bir seviye",
            "tüm salonun koptuğu o saniye",
        ],
    },
    "emotional": {
        "ro": [
            "versul ăsta lovește altfel la 2 noaptea",
            "POV: îți aduci aminte exact de cineva pe piesa asta",
            "nu credeam că o să simt refrenul ăsta așa",
            "când versurile spun ce n-ai trimis niciodată",
        ],
        "en": [
            "this lyric hits way harder at 2am",
            "POV: one exact person came to mind",
            "didn't expect this chorus to hit like that",
            "when the song says what you never sent",
        ],
        "es": [
            "esta letra duele distinto a las 2am",
            "POV: pensaste en una persona exacta",
            "no esperaba sentir este coro así",
            "cuando la canción dice lo que callaste",
        ],
        "tr": [
            "bu sözler gece 2'de bambaşka vuruyor",
            "POV: aklına tam o kişi geldi",
            "bu nakaratın böyle vuracağını bilmiyordum",
            "söyleyemediklerini şarkı söylediğinde",
        ],
    },
    "debate": {
        "ro": [
            "zi sincer: live sau studio?",
            "cui îi trimiți piesa asta fără explicații?",
            "notă de la 1 la 10 pentru momentul ăsta?",
            "e sau nu cel mai bun refren de anul ăsta?",
        ],
        "en": [
            "be honest: live or studio version?",
            "who are you sending this to right now?",
            "rate this moment from 1 to 10",
            "best chorus of the year or overrated?",
        ],
        "es": [
            "sé honesto: ¿en vivo o estudio?",
            "¿a quién le mandas esto sin explicar?",
            "del 1 al 10, ¿qué nota le pones?",
            "¿el mejor coro del año o no?",
        ],
        "tr": [
            "dürüst ol: canlı mı stüdyo mu?",
            "bunu kime hiç açıklama yapmadan atarsın?",
            "bu ana 10 üzerinden kaç veriyorsun?",
            "yılın en iyi nakaratı mı, ne dersin?",
        ],
    },
    "curiosity": {
        "ro": [
            "așteaptă secunda 3 când intră refrenul",
            "nu da swipe până nu auzi tranziția asta",
            "fii atent la ce se întâmplă pe drop",
            "ascultă cu căști de la secunda 2",
        ],
        "en": [
            "wait until second 3 when it drops",
            "don't scroll before this transition hits",
            "watch what happens right on the beat",
            "put headphones on for this part",
        ],
        "es": [
            "espera al segundo 3 para el drop",
            "no hagas scroll antes de esta transición",
            "mira lo que pasa justo en el beat",
            "ponte audífonos para escuchar esto",
        ],
        "tr": [
            "drop'un girdiği 3. saniyeye kadar bekle",
            "bu geçişi duymadan kaydırma",
            "tam ritimde ne olduğuna dikkat et",
            "bunu kesinlikle kulaklıkla dinle",
        ],
    },
}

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


MAX_HOOK_SHIFT = 8.0  # seconds a hook may move to fit inside the filmed (lip-synced) part


def fit_hooks_to_footage(analysis: Analysis, clips: list[Clip]) -> list[Hook]:
    """Hooks reordered (and nudged) so the first one is the one the clips actually cover.

    A hook only partly filmed is slid, on the downbeat grid and by at most MAX_HOOK_SHIFT,
    to lie fully inside the lip-synced span that overlaps it most. Then hooks with more
    coverage come first; equal coverage keeps the previous order (audio/LLM ranking).
    """
    spans = [c.master_span for c in clips if c.lip_sync and c.master_span]
    out: list[Hook] = []
    for h in analysis.hooks:
        length = h.end - h.start
        best = max(spans, key=lambda s: min(s[1], h.end) - max(s[0], h.start), default=None)
        if best is not None and coverage(h, clips) < 1.0 and best[1] - best[0] >= length:
            overlap = min(best[1], h.end) - max(best[0], h.start)
            lo, hi = best[0], best[1] - length
            grid = [d for d in analysis.downbeats if lo <= d <= hi] or [min(max(h.start, lo), hi)]
            start = min(grid, key=lambda d: abs(d - h.start))
            if overlap > 0 and abs(start - h.start) <= MAX_HOOK_SHIFT:
                log.info("hook %s moved %.2fs to fit the footage", h.id, start - h.start)
                h = h.model_copy(
                    update={
                        "start": round(start, 3),
                        "end": round(start + length, 3),
                        "reason": f"{h.reason} Ajustat ca să fie filmat complet.",
                    }
                )
        out.append(h)
    return sorted(out, key=lambda h: -round(coverage(h, clips), 1))


def synced_clip_hook(
    analysis: Analysis, clips: list[Clip], max_duration: float = 20.0
) -> Hook | None:
    """Build a hook directly over the longest lip-synced clip's aligned master span."""
    synced = [c for c in clips if c.status == "ok" and c.lip_sync and c.master_span]
    if not synced:
        return None
    best = max(synced, key=lambda c: (c.master_span[1] - c.master_span[0], c.confidence))  # type: ignore[index]
    a, b = best.master_span  # type: ignore[misc]
    start = max(0.0, float(a))
    end = min(analysis.duration or float(b), float(b), start + max_duration)
    if end - start < 2.0:
        return None
    return Hook(
        id="lipsync",
        start=round(start, 3),
        end=round(end, 3),
        score=round(best.confidence, 3),
        reason="Zona sincronizată Lip-Sync direct din clipul raw.",
    )


def _audio_label(audio_mode: str, raw_audio_mix: float) -> str:
    if audio_mode == "raw_drop":
        return "Intro Raw → Drop Studio"
    if audio_mode == "blend" and raw_audio_mix > 0.01:
        return f"Mix Raw {round(raw_audio_mix * 100)}% + Studio"
    return ""


def make_variants(
    analysis: Analysis,
    clips: list[Clip],
    count: int,
    langs: list[str],
    texts: dict[str, list[str]] | None = None,
    only_hook: Hook | None = None,
    lipsync_only: bool = False,
    pace: str = "auto",
    audio_mode: str = "studio",
    raw_audio_mix: float = 0.0,
) -> list[Variant]:
    """`count` variants cycling through hooks, languages, first shots and rhythms.

    Hooks that the clips actually cover with lip-sync come first: a chorus nobody filmed
    would give a video of B-roll only. Hooks with no coverage are used only if none has any.
    `only_hook` (e.g. picked by hand on the timeline) replaces the detected hooks.
    When `lipsync_only` is True, shots stay on aligned lip-synced footage (no random B-roll)
    and fall back to the aligned raw clip window if no detected hook covers it well.
    """
    candidates = [only_hook] if only_hook else list(analysis.hooks)
    if lipsync_only and only_hook is None:
        has_good = any(coverage(h, clips) >= 0.8 for h in candidates)
        if not has_good:
            auto_lip = synced_clip_hook(analysis, clips)
            if auto_lip is not None:
                candidates = [auto_lip]
    if not candidates:
        return []
    texts = texts or FALLBACK_TEXTS
    langs = langs or ["ro"]
    cov = {h.id: coverage(h, clips) for h in candidates}
    hooks = sorted(candidates, key=lambda h: (-round(cov[h.id], 1), -h.score))
    hooks = [h for h in hooks if cov[h.id] > 0] or hooks
    log.info("hook coverage: %s", {k: round(v, 2) for k, v in cov.items()})
    numbers = {h.id: f"#{i + 1}" for i, h in enumerate(analysis.hooks)}
    fixed_beats = PACE_BEATS.get(pace)
    extra_parts = [
        p for p in ("Lip-Sync pur" if lipsync_only else "", _audio_label(audio_mode, raw_audio_mix))
        if p
    ]
    extra = " · ".join(extra_parts)
    out: list[Variant] = []
    for i in range(count):
        hook = hooks[i % len(hooks)]
        lang = langs[i % len(langs)]
        first_shot = FIRST_SHOTS[i % len(FIRST_SHOTS)]
        beats_per_shot = (
            fixed_beats
            if fixed_beats is not None
            else RHYTHMS[(i + i // len(RHYTHMS)) % len(RHYTHMS)]
        )
        options = texts.get(lang) or FALLBACK_TEXTS.get(lang) or FALLBACK_TEXTS["en"]
        label = (
            "Lip-Sync" if hook.id == "lipsync" else f"Hook {numbers.get(hook.id, 'manual')}"
        )
        out.append(
            Variant(
                id=f"v{i + 1}",
                name=f"V{i + 1} · {label}",
                hook=hook,
                lang=lang,
                first_shot=first_shot,
                beats_per_shot=beats_per_shot,
                text=options[i % len(options)],
                params=describe(first_shot, beats_per_shot, extra),
                shots=plan_shots(
                    hook,
                    analysis.beats,
                    clips,
                    beats_per_shot,
                    first_shot,
                    i + 1,
                    lipsync_only=lipsync_only,
                ),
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
