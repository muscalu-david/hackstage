"""Prompt templates for DropLoop's Gemini API calls."""

from droploop.models import Hook, Variant, VideoMetrics

CLASSIFY_CLIP_PROMPT = (
    "You are analyzing 3 keyframes (15%, 50%, 85%) from a raw music-event clip.\n"
    "Metadata: duration={duration:.1f}s, resolution={width}x{height}, "
    "has_audio={has_audio}.\n\n"
    "Classify the clip for automated TikTok/Reels editing:\n"
    '- kind: one of "live_stage", "crowd", "backstage", "other"\n'
    '- shot_scale: one of "close_up", "medium", "wide"\n'
    "- performer_visible: true if a performer is clearly visible on stage "
    "(do NOT identify or name any person)\n"
    "- quality: 1 (unusable) to 5 (crisp, well-framed)\n"
    '- issues: subset of ["dark", "blurry", "obstructed", "overexposed", "shaky"]\n'
    "- description: concise factual visual summary (max 15 words, no personal names)\n\n"
    "Return valid JSON matching the schema."
)


def build_hook_selection_prompt(candidates: list[Hook]) -> str:
    lines = [
        "You are an A&R and short-form music marketing editor.",
        "Pick the single strongest 15-second TikTok/Reels hook from the candidates below.",
        "Explain your choice in 1 concise Romanian sentence.",
        "",
        "Candidates:",
    ]
    for h in candidates:
        lines.append(
            f"- id={h.id} ({h.start:.1f}s-{h.end:.1f}s, audio_score={h.score}): "
            f'lyrics="{h.lyrics or "N/A"}"'
        )
    lines.append("\nReturn JSON with hook_id and reason.")
    return "\n".join(lines)


def build_captions_prompt(
    lyrics: str,
    mood: str,
    langs: list[str],
    variants_per_lang: int,
) -> str:
    lang_list = ", ".join(lang.upper() for lang in langs)
    return (
        "You write authentic UGC TikTok/Reels text overlays for real concert footage.\n"
        "Rules:\n"
        "- Text overlays ONLY (never imply voice/face generation).\n"
        "- Short punchy hooks (3-8 words) that feel organic to fans, not corporate ads.\n"
        "- Adapt idiomatically to each language "
        "(for RO use natural Romanian TikTok phrasing).\n"
        "- Keep hashtags relevant (4-5 tags per item).\n\n"
        f'Chorus/hook lyrics: "{lyrics or "instrumental / high-energy live drop"}"\n'
        f"Mood/energy: {mood}\n"
        f"Languages: {lang_list}\n"
        f"Generate {variants_per_lang} distinct options per language.\n"
        "Return JSON matching the schema."
    )


SCREENSHOT_METRICS_PROMPT = (
    "Extract performance analytics from this TikTok Studio screenshot.\n"
    "Read carefully:\n"
    "- views: total views integer (convert K/M suffixes to integer)\n"
    "- avg_watch: average watch time in seconds (float)\n"
    "- completion: percentage who watched full video (0-100)\n"
    "- drop_at_2s: estimated percentage of viewers lost between 0s and 2s (0-100)\n"
    "- retention: list of [second, percent_remaining] points along the retention graph "
    "(e.g. 0s, 1s, 2s, midpoints, end)\n"
    "- traffic_sources: list of {source, pct} if shown, else empty list\n\n"
    "Do not invent personal data. Return valid JSON matching the schema."
)


def build_diagnosis_prompt(metrics: VideoMetrics, variant: Variant) -> str:
    word_count = len(variant.text.split())
    return (
        "You are a short-form retention strategist diagnosing why a music TikTok "
        "performed as shown.\n"
        "Respond with problems in clear Romanian (2-3 crisp bullet points) and "
        "concrete next-variant parameters for an automated editor.\n\n"
        f"Variant tested: {variant.name}\n"
        f"- Language: {variant.lang}\n"
        f"- First shot scale: {variant.first_shot}\n"
        f"- Cut rhythm: every {variant.beats_per_shot} beat(s)\n"
        f'- Overlay text ({word_count} words): "{variant.text}"\n\n'
        "Metrics from TikTok Studio:\n"
        f"- Views: {metrics.views}\n"
        f"- Avg watch time: {metrics.avg_watch}s\n"
        f"- Full video completion: {metrics.completion}%\n"
        f"- Viewer drop at 2s: {metrics.drop_at_2s}%\n"
        f"- Retention curve points [sec, %]: {metrics.retention}\n\n"
        "Rules for `next`:\n"
        "- first_shot: 'close_up' | 'medium' | 'wide'\n"
        "- max_words: integer 3..8\n"
        "- beats_per_shot: 1, 2, or 4\n"
        "- hook_id: optional hook id to keep or switch\n"
        "Return valid JSON matching the schema."
    )
