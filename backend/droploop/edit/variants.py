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
        "partea asta sună altfel live",
        "când toată sala știe refrenul",
        "din seara asta pe scenă",
        "încă una de pe piesa nouă",
    ],
    "en": [
        "this part hits different live",
        "hearing the room sing this back",
        "from last night on stage",
        "one more clip from the new track",
    ],
    "es": [
        "esta parte suena distinto en vivo",
        "cuando todo el lugar canta el coro",
        "de anoche en el escenario",
        "un adelanto más del tema nuevo",
    ],
    "tr": [
        "bu kısım canlıda bambaşka",
        "tüm salon nakaratı söylerken",
        "dün gece sahneden bir an",
        "yeni parçadan küçük bir kesit",
    ],
}

VIBE_FALLBACK_TEXTS: dict[str, dict[str, list[str]]] = {
    "auto": FALLBACK_TEXTS,
    "lyric": {
        "ro": [
            "refrenul care a rămas cu noi",
            "partea mea preferată din piesă",
            "versul ăsta pe scenă",
            "așa sună pe bune",
        ],
        "en": [
            "my favourite part of the track",
            "the line everyone sang back",
            "this chorus on stage",
            "how it actually sounds live",
        ],
        "es": [
            "mi parte favorita de la canción",
            "el verso que cantaron todos",
            "este coro en directo",
            "así suena en realidad",
        ],
        "tr": [
            "şarkının en sevdiğim kısmı",
            "herkesin eşlik ettiği o söz",
            "bu nakarat sahnede",
            "canlıda tam olarak böyle",
        ],
    },
    "story": {
        "ro": [
            "am scris piesa asta într-o singură noapte",
            "nu mă așteptam să o cântați așa tare",
            "momentul ăsta chiar a contat",
            "ceva sincer din studio pe imagini live",
        ],
        "en": [
            "wrote this one in a single night",
            "didn't expect you to sing it back like this",
            "this moment actually meant a lot",
            "still can't believe how this sounded",
        ],
        "es": [
            "escribimos esto en una sola noche",
            "no esperaba escucharla cantada así",
            "este momento de verdad importó",
            "todavía pensando en esa noche",
        ],
        "tr": [
            "bu parçayı tek gecede yazdık",
            "böyle eşlik edeceğinizi beklemiyordum",
            "bu an gerçekten çok şey ifade etti",
            "hala o gecenin etkisindeyim",
        ],
    },
    "live": {
        "ro": [
            "seara asta, live",
            "mulțimea pe refren",
            "prima dată când o cântăm așa",
            "din mijlocul concertului",
        ],
        "en": [
            "tonight, live",
            "the crowd on the chorus",
            "first time playing this one out",
            "straight from the show",
        ],
        "es": [
            "esta noche, en vivo",
            "el público en el coro",
            "primera vez tocándola en directo",
            "directo desde el concierto",
        ],
        "tr": [
            "bu gece canlı",
            "nakaratta tüm kalabalık",
            "bunu sahnede ilk kez çalıyoruz",
            "konserden direkt bir an",
        ],
    },
    "question": {
        "ro": [
            "cum vi se pare live?",
            "o scoatem vineri?",
            "varianta asta sau acustic?",
            "care parte vă place mai mult?",
        ],
        "en": [
            "how does this sound live?",
            "should this be the next single?",
            "this version or stripped back?",
            "which part are you keeping on repeat?",
        ],
        "es": [
            "¿qué tal suena en vivo?",
            "¿la sacamos este viernes?",
            "¿esta versión o acústica?",
            "¿qué parte les gusta más?",
        ],
        "tr": [
            "canlıda nasıl olmuş?",
            "cuma günü yayınlayalım mı?",
            "bu versiyon mu akustik mi?",
            "en çok hangi kısmı sevdiniz?",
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


def multicam_spans(clips: list[Clip], min_cams: int = 2) -> list[tuple[float, float, int]]:
    """Contiguous (start, end, max_cam_count) master intervals covered by >= min_cams angles."""
    events: list[tuple[float, int]] = []
    for c in clips:
        if c.status == "ok" and c.lip_sync and c.master_span:
            a, b = c.master_span
            if b > a:
                events.append((float(a), 1))
                events.append((float(b), -1))
    if not events:
        return []
    events.sort(key=lambda e: (e[0], -e[1]))
    raw: list[tuple[float, float, int]] = []
    active = 0
    for i, (t, delta) in enumerate(events):
        active += delta
        if i + 1 < len(events):
            nxt = events[i + 1][0]
            if active >= min_cams and nxt > t + 0.05:
                if raw and abs(raw[-1][1] - t) <= 0.05:
                    raw[-1] = (raw[-1][0], nxt, max(raw[-1][2], active))
                else:
                    raw.append((t, nxt, active))
    return raw


def multicam_coverage(hook: Hook, clips: list[Clip]) -> float:
    """Share (0..1) of `hook` where >= 2 lip-synced camera angles overlap simultaneously."""
    if hook.end <= hook.start:
        return 0.0
    covered = 0.0
    for a, b, _ in multicam_spans(clips, min_cams=2):
        ov = min(b, hook.end) - max(a, hook.start)
        if ov > 0:
            covered += ov
    return min(1.0, covered / (hook.end - hook.start))


def multicam_hook(
    analysis: Analysis, clips: list[Clip], target_seconds: float = 16.0
) -> Hook | None:
    """Build a hook directly over the strongest simultaneous multi-cam window (>=2 angles)."""
    spans = [s for s in multicam_spans(clips, min_cams=2) if s[1] - s[0] >= 3.0]
    if not spans:
        return None
    best = max(spans, key=lambda s: (s[2], s[1] - s[0]))
    a, b, cams = best
    dur = min(target_seconds, b - a)
    # Snap start to a downbeat inside [a, b - dur] when possible for clean musical entry
    lo, hi = a, max(a, b - dur)
    dbs = [d for d in analysis.downbeats if lo <= d <= hi]
    start = dbs[0] if dbs else a
    end = min(analysis.duration or b, b, start + target_seconds)
    if end - start < 2.5:
        return None
    return Hook(
        id="multicam",
        start=round(start, 3),
        end=round(end, 3),
        score=0.95,
        reason=f"Fereastră Multi-Cam sincronizată ({cams} unghiuri filmate simultan).",
    )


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


def _audio_label(
    audio_mode: str,
    raw_audio_mix: float,
    drop_at: float = 2.5,
    crossfade: float = 0.4,
    fade_direction: str = "raw_to_studio",
) -> str:
    if audio_mode == "raw_drop":
        arrow = "Studio → Raw" if fade_direction == "studio_to_raw" else "Raw → Studio"
        return f"Crossfade {arrow} @{drop_at:.1f}s ({crossfade:.1f}s)"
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
    multicam: bool = False,
    drop_at: float = 2.5,
    crossfade: float = 0.4,
    fade_direction: str = "raw_to_studio",
) -> list[Variant]:
    """`count` variants cycling through hooks, languages, first shots and rhythms.

    Hooks that the clips actually cover with lip-sync come first: a chorus nobody filmed
    would give a video of B-roll only. Hooks with no coverage are used only if none has any.
    `only_hook` (e.g. picked by hand on the timeline) replaces the detected hooks.
    When `multicam` is True, prefers windows with >= 2 simultaneous aligned camera angles
    and switches between them editorially on musical bar lines.
    """
    candidates = [only_hook] if only_hook else list(analysis.hooks)
    if multicam and only_hook is None:
        has_mc = any(multicam_coverage(h, clips) >= 0.45 for h in candidates)
        if not has_mc:
            mc_hook = multicam_hook(analysis, clips)
            if mc_hook is not None:
                candidates = [mc_hook]
    if (lipsync_only or multicam) and only_hook is None:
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
    mc_cov = {h.id: multicam_coverage(h, clips) for h in candidates}
    if multicam:
        hooks = sorted(
            candidates,
            key=lambda h: (-round(mc_cov[h.id], 1), -round(cov[h.id], 1), -h.score),
        )
    else:
        hooks = sorted(candidates, key=lambda h: (-round(cov[h.id], 1), -h.score))
    hooks = [h for h in hooks if cov[h.id] > 0] or hooks
    log.info("hook coverage: %s", {k: round(v, 2) for k, v in cov.items()})
    numbers = {h.id: f"#{i + 1}" for i, h in enumerate(analysis.hooks)}
    fixed_beats = PACE_BEATS.get(pace)
    audio_lbl = _audio_label(audio_mode, raw_audio_mix, drop_at, crossfade, fade_direction)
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
        options = (
            texts[lang]
            if lang in texts and texts[lang] is not None
            else (FALLBACK_TEXTS.get(lang) or FALLBACK_TEXTS["en"])
        )
        shots = plan_shots(
            hook,
            analysis.beats,
            clips,
            beats_per_shot,
            first_shot,
            i + 1,
            lipsync_only=lipsync_only,
            multicam=multicam,
            downbeats=analysis.downbeats,
        )
        n_angles = len({s.clip_id for s in shots})
        n_cuts = max(0, len(shots) - 1)
        if hook.id == "multicam":
            label = f"Multi-Cam ({n_angles} unghiuri)"
        elif hook.id == "lipsync":
            label = "Lip-Sync"
        else:
            label = f"Hook {numbers.get(hook.id, 'manual')}"
        mode_lbl = (
            f"Multi-Cam · {n_angles} unghiuri · {n_cuts} cut-uri"
            if multicam and n_angles >= 2
            else ("Multi-Cam" if multicam else ("Lip-Sync pur" if lipsync_only else ""))
        )
        extra = " · ".join(p for p in (mode_lbl, audio_lbl) if p)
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
                shots=shots,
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
