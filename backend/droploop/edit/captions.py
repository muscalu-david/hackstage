"""Localized on-screen captions & mastered-audio lyrics refinement (text overlays only).

Uses the mastered studio audio directly (via multimodal LLM audio), optional online lyrics
references (LRCLIB / lyrics.ovh text lookup), and keyframes from uploaded clips so both the
extracted lyrics and generated social hooks are accurate and grounded. Falls back cleanly
when offline or on any LLM error.
"""

import logging
import tempfile
from pathlib import Path

from pydantic import BaseModel, Field

from droploop.edit.lyrics_ref import excerpt_for_span, find_reference_lyrics
from droploop.edit.variants import FALLBACK_TEXTS, VIBE_FALLBACK_TEXTS
from droploop.ingest.classify import keyframe
from droploop.llm import prompts
from droploop.llm.client import LLMError, ask
from droploop.models import Analysis, Clip, Hook, LyricWord
from droploop.render.ffmpeg import run_ffmpeg

log = logging.getLogger(__name__)

MAX_WORDS = 9
HOOK_AUDIO_MAX_S = 22.0

VIBE_ALIASES: dict[str, str] = {
    "hype": "live",
    "emotional": "story",
    "debate": "question",
    "curiosity": "auto",
}

VIBE_DESCRIPTIONS: dict[str, str] = {
    "auto": (
        "Balanced & understated (mix of real sung lyric lines, grounded moment notes, and calm "
        "artist voice — zero clichés)"
    ),
    "lyric": (
        "Direct lyric focus: pick or gently adapt the sharpest 4-8 word line actually sung in the "
        "hook (keep exact meaning and emotion)"
    ),
    "story": (
        "Personal, human, low-key artist note — calm, honest, intimate reflection tied to the "
        "song's theme and footage"
    ),
    "live": (
        "Authentic concert / live-room moment — focus on the crowd, stage atmosphere, or hearing "
        "the song live (never cheesy hype)"
    ),
    "question": (
        "Simple, natural question to listeners (e.g. about the song, live vs studio, or release) "
        "without clickbait phrasing"
    ),
}


class LanguageCaptions(BaseModel):
    lang: str = Field(description="language code exactly as requested, e.g. 'ro'")
    captions: list[str]


class CaptionSet(BaseModel):
    languages: list[LanguageCaptions]


class HookLyricsItem(BaseModel):
    hook_id: str = Field(description="exact hook id, e.g. 'h1'")
    lyrics: str = Field(description="cleaned lyrics sung in this hook, or empty string")


class RefinedLyrics(BaseModel):
    cleaned_lyrics: str = Field(description="cleaned lyrics with proper spelling and diacritics")
    hook_lyrics: list[HookLyricsItem] = []


def _slice_master_audio(master_path: Path, start: float, end: float, out: Path) -> Path | None:
    """Slice [start, end] of the mastered audio to a small mono MP3 for LLM listening."""
    if not master_path.exists():
        return None
    dur = max(2.0, min(HOOK_AUDIO_MAX_S, end - start))
    try:
        run_ffmpeg(
            [
                "-ss",
                f"{max(0.0, start):.3f}",
                "-t",
                f"{dur:.3f}",
                "-i",
                str(master_path),
                "-vn",
                "-ac",
                "1",
                "-ar",
                "24000",
                "-b:a",
                "48k",
                "-f",
                "mp3",
                str(out),
            ]
        )
        return out if out.exists() and out.stat().st_size > 0 else None
    except Exception as e:
        log.debug("could not slice master audio for LLM (%s)", e)
        return None


def _replace_hook_words(
    words: list[LyricWord], hook: Hook, cleaned_text: str
) -> list[LyricWord]:
    """Replace Whisper words inside [hook.start, hook.end) with evenly timed cleaned words."""
    tokens = [t for t in cleaned_text.strip().split() if t]
    if not tokens or hook.end <= hook.start:
        return words
    outside = [w for w in words if w.start < hook.start or w.start >= hook.end]
    span = hook.end - hook.start
    step = span / len(tokens)
    replacement = [
        LyricWord(
            text=tok,
            start=round(hook.start + i * step, 3),
            end=round(hook.start + (i + 1) * step, 3),
        )
        for i, tok in enumerate(tokens)
    ]
    return sorted([*outside, *replacement], key=lambda w: w.start)


def refine_lyrics(
    analysis: Analysis,
    master_path: Path | None,
    title: str = "",
    master_name: str = "",
    use_llm: bool = True,
) -> Analysis:
    """Refine Whisper lyrics using the mastered studio audio + optional web lyrics reference."""
    ref = find_reference_lyrics(
        title=title,
        master_name=master_name,
        transcript=analysis.lyrics,
        duration=analysis.duration,
    )

    words = list(analysis.words)
    lyrics_text = analysis.lyrics

    # Apply timestamped LRC lines immediately when we have a verified synced web reference.
    if ref is not None:
        if ref.synced:
            for h in analysis.hooks:
                line = excerpt_for_span(ref, h.start, h.end)
                if line:
                    words = _replace_hook_words(words, h, line)
        if ref.plain and (not lyrics_text or len(ref.plain) >= len(lyrics_text) * 0.5):
            lyrics_text = ref.plain

    if not use_llm:
        return analysis.model_copy(update={"lyrics": lyrics_text, "words": words})

    hook_lines: list[str] = []
    for h in analysis.hooks:
        w_text = " ".join(w.text for w in words if h.start <= w.start < h.end)
        lrc_hint = excerpt_for_span(ref, h.start, h.end) if ref else ""
        detail = f'Whisper: "{w_text}"' if w_text else "Whisper: (none)"
        if lrc_hint:
            detail += f' | Web LRC: "{lrc_hint}"'
        hook_lines.append(f"- {h.id} ({h.start:.1f}-{h.end:.1f}s): {detail}")

    primary = analysis.hooks[0] if analysis.hooks else None
    try:
        with tempfile.TemporaryDirectory() as tmp:
            audio_clip = None
            if master_path is not None:
                st = primary.start if primary else 0.0
                en = primary.end if primary else min(analysis.duration, HOOK_AUDIO_MAX_S)
                audio_clip = _slice_master_audio(master_path, st, en, Path(tmp) / "master_hook.mp3")
            web_ref_block = (
                f"Matched via {ref.source} ({ref.artist} - {ref.track}):\n{ref.plain[:1800]}"
                if ref
                else "(none found)"
            )
            refined = ask(
                RefinedLyrics,
                prompts.LYRICS_REFINE_PROMPT.format(
                    title=title or master_name or "(unknown)",
                    whisper_draft=(analysis.lyrics or "(none)")[:1500],
                    web_reference=web_ref_block,
                    hooks="\n".join(hook_lines) or "(no hooks)",
                ),
                system=prompts.LYRICS_REFINE_SYSTEM,
                audio=audio_clip,
                effort="low",
            )
    except LLMError as e:
        log.warning("master-audio lyrics refinement skipped (%s)", e)
        return analysis.model_copy(update={"lyrics": lyrics_text, "words": words})

    if refined.cleaned_lyrics.strip():
        lyrics_text = refined.cleaned_lyrics.strip()
    by_id = {h.id: h for h in analysis.hooks}
    for item in refined.hook_lyrics:
        h = by_id.get(item.hook_id.strip())
        if h is not None and item.lyrics.strip():
            words = _replace_hook_words(words, h, item.lyrics.strip())
    log.info(
        "refined lyrics from mastered audio (web_ref=%s, hooks_updated=%d)",
        ref.source if ref else "none",
        sum(1 for x in refined.hook_lyrics if x.lyrics.strip()),
    )
    return analysis.model_copy(update={"lyrics": lyrics_text, "words": words})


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
        sung = f' Verified lyrics sung here: "{" ".join(words)}"' if words else ""
        lines.append(f"Hook {h.start:.0f}-{h.end:.0f}s: {h.reason}{sung}")
    if analysis.lyrics:
        lines.append(f'Song lyrics excerpt: "{analysis.lyrics[:450]}"')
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
    master_path: Path | None = None,
    target_hook: Hook | None = None,
    vibe: str = "auto",
    context: str = "",
) -> dict[str, list[str]]:
    """{lang: [caption, ...]} grounded in mastered audio + clip frames + verified lyrics."""
    if vibe == "none":
        return {lang: [""] for lang in langs}
    mapped = VIBE_ALIASES.get(vibe, vibe)
    vibe_key = mapped if mapped in VIBE_DESCRIPTIONS else "auto"
    vibe_fallbacks = VIBE_FALLBACK_TEXTS.get(vibe_key, FALLBACK_TEXTS)
    out = {
        lang: vibe_fallbacks.get(lang) or FALLBACK_TEXTS.get(lang, FALLBACK_TEXTS["en"])
        for lang in langs
    }
    try:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            frames = (
                _sample_keyframes(clips, project_dir, tmp_path)
                if clips and project_dir
                else []
            )
            hook_for_audio = target_hook or (analysis.hooks[0] if analysis.hooks else None)
            audio_clip = None
            if master_path is not None and hook_for_audio is not None:
                audio_clip = _slice_master_audio(
                    master_path,
                    hook_for_audio.start,
                    hook_for_audio.end,
                    tmp_path / "caption_hook.mp3",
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
                audio=audio_clip,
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
