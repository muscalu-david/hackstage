from droploop.edit.captions import _replace_hook_words
from droploop.edit.lyrics_ref import (
    LyricsReference,
    _clean_title,
    _norm_tokens,
    _parse_lrc,
    _score_candidate,
    _snippet_queries,
    excerpt_for_span,
)
from droploop.models import Hook, LyricWord


def test_clean_title_strips_noise_and_ignores_generic_names() -> None:
    assert _clean_title("WhatsApp Audio 2026-12-12 at 11.55.02.mpeg") == ""
    assert _clean_title("Inna - Up (Official Master v2).wav") == "Inna - Up"
    assert _clean_title("draft_01.mp3") == ""


def test_parse_lrc_and_excerpt_for_span() -> None:
    lrc = (
        "[00:10.50] Prima linie din strofă\n"
        "[00:35.00] Refrenul intră tare\n"
        "[00:42.25] Și toată sala cântă\n"
    )
    parsed = _parse_lrc(lrc)
    assert parsed == [
        (10.5, "Prima linie din strofă"),
        (35.0, "Refrenul intră tare"),
        (42.25, "Și toată sala cântă"),
    ]
    ref = LyricsReference(source="lrclib", artist="A", track="T", plain="", synced=parsed)
    assert excerpt_for_span(ref, 34.0, 45.0) == "Refrenul intră tare / Și toată sala cântă"


def test_score_candidate_validates_duration_and_text_overlap() -> None:
    whisper = _norm_tokens("noaptea cand ploua afara ma gandesc la tine si la refren")
    good = {
        "artistName": "Artist",
        "trackName": "Noaptea",
        "duration": 205.0,
        "plainLyrics": (
            "Noaptea când plouă afară mă gândesc la tine\n"
            "Și la refrenul ăsta care mă ține treaz mereu în liniște"
        ),
    }
    wrong_dur = {**good, "duration": 90.0}
    wrong_text = {
        "artistName": "Other",
        "trackName": "Unrelated",
        "duration": 205.0,
        "plainLyrics": "completely different english song lyrics with zero shared vocabulary here",
    }
    assert _score_candidate(good, 207.0, whisper, set()) > 0.35
    assert _score_candidate(wrong_dur, 207.0, whisper, set()) == 0.0
    assert _score_candidate(wrong_text, 207.0, whisper, set()) == 0.0


def test_snippet_queries_and_replace_hook_words() -> None:
    qs = _snippet_queries("ah\nRefrenul ăsta rupe toată sala în două\nîncă o linie bună de căutat")
    assert len(qs) == 2
    assert "Refrenul" in qs[0]

    hook = Hook(id="h1", start=10.0, end=14.0, score=0.9, reason="r")
    orig = [
        LyricWord(text="before", start=2.0, end=2.5),
        LyricWord(text="garbled", start=11.0, end=11.5),
        LyricWord(text="after", start=20.0, end=20.5),
    ]
    updated = _replace_hook_words(orig, hook, "vers curat pe refren")
    texts = [w.text for w in updated]
    assert texts == ["before", "vers", "curat", "pe", "refren", "after"]
    assert updated[1].start == 10.0
    assert updated[4].end == 14.0
