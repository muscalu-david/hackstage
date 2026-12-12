"""Optional web lyrics reference lookup (text only, zero media downloads).

Queries public lyrics text databases (LRCLIB, plus lyrics.ovh fallback when Artist - Title is
known) to cross-check and clean up Whisper lyrics extracted from the mastered studio track.
Always fails silently with None when offline, timed out, or no high-confidence match exists.
"""

import json
import logging
import re
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass

log = logging.getLogger(__name__)

TIMEOUT = 4.0
USER_AGENT = "DropLoop/1.0 (HACKSTAGE lyrics reference)"
LRCLIB_SEARCH = "https://lrclib.net/api/search"
LYRICS_OVH = "https://api.lyrics.ovh/v1"

_GENERIC_TITLE = re.compile(
    r"^(whatsapp|audio|voice|record|track|song|master|demo|final|draft|clip|video|img|ptt|aud)",
    re.IGNORECASE,
)
_STRIP_NOISE = re.compile(
    r"\b(master|mastered|final|mix|remix|radio\s+edit|official|audio|wav|mp3|mpeg|v\d+|demo)\b",
    re.IGNORECASE,
)
_LRC_LINE = re.compile(r"\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)")


@dataclass(frozen=True)
class LyricsReference:
    """Verified online text lyrics reference for a song."""

    source: str
    artist: str
    track: str
    plain: str
    synced: list[tuple[float, str]]  # [(seconds, line), ...] if LRC timestamps exist


def _norm_tokens(text: str) -> set[str]:
    """Lowercase ASCII-folded tokens (>=3 chars) for robust fuzzy overlap checking."""
    folded = unicodedata.normalize("NFKD", text.lower())
    ascii_only = "".join(ch for ch in folded if not unicodedata.combining(ch))
    return {w for w in re.findall(r"[a-z0-9]+", ascii_only) if len(w) >= 3}


def _clean_title(raw: str) -> str:
    name = re.sub(r"\.[a-z0-9]{2,5}$", "", raw.strip(), flags=re.IGNORECASE)
    name = re.sub(r"[_]+", " ", name)
    name = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", name)
    name = _STRIP_NOISE.sub(" ", name)
    name = " ".join(name.split()).strip(" -–—")
    if not name or len(name) < 3 or _GENERIC_TITLE.match(name):
        return ""
    return name


def _parse_lrc(lrc: str) -> list[tuple[float, str]]:
    out: list[tuple[float, str]] = []
    for raw_line in lrc.splitlines():
        m = _LRC_LINE.match(raw_line.strip())
        if not m:
            continue
        ts = int(m.group(1)) * 60.0 + float(m.group(2))
        text = m.group(3).strip()
        if text:
            out.append((round(ts, 2), text))
    return out


def _get_json(url: str) -> object | None:
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            if resp.status != 200:
                return None
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as e:
        log.debug("lyrics reference request failed (%s): %s", url, e)
        return None


def _lrclib_query(query: str) -> list[dict]:
    url = f"{LRCLIB_SEARCH}?{urllib.parse.urlencode({'q': query})}"
    data = _get_json(url)
    return [x for x in data if isinstance(x, dict)] if isinstance(data, list) else []


def _score_candidate(
    item: dict,
    duration: float | None,
    transcript_tokens: set[str],
    title_tokens: set[str],
) -> float:
    plain = (item.get("plainLyrics") or "").strip()
    synced_raw = (item.get("syncedLyrics") or "").strip()
    if not plain and not synced_raw:
        return 0.0
    cand_text = plain or "\n".join(line for _, line in _parse_lrc(synced_raw))
    cand_tokens = _norm_tokens(cand_text)
    if len(cand_tokens) < 8:
        return 0.0

    # Duration sanity check: reject candidates far off the mastered track length.
    cand_dur = item.get("duration")
    if duration and cand_dur:
        diff = abs(float(cand_dur) - duration)
        if diff > 25.0:
            return 0.0
        dur_bonus = max(0.0, 1.0 - diff / 25.0) * 0.25
    else:
        dur_bonus = 0.0

    overlap = 0.0
    if transcript_tokens:
        shared = len(transcript_tokens & cand_tokens)
        overlap = shared / max(1, min(len(transcript_tokens), len(cand_tokens)))

    meta_tokens = _norm_tokens(f"{item.get('artistName', '')} {item.get('trackName', '')}")
    title_match = (
        len(title_tokens & meta_tokens) / max(1, len(title_tokens)) if title_tokens else 0.0
    )

    # Require genuine textual evidence so we never attach lyrics from the wrong song.
    if transcript_tokens and overlap < 0.14 and title_match < 0.6:
        return 0.0
    if not transcript_tokens and title_match < 0.5:
        return 0.0
    return overlap * 0.6 + title_match * 0.35 + dur_bonus


def _snippet_queries(transcript: str) -> list[str]:
    """Pick 1-2 distinctive lyrical lines from Whisper output to search when title is generic."""
    lines = [ln.strip() for ln in transcript.splitlines() if len(ln.strip().split()) >= 4]
    if not lines:
        return []
    # Deduplicate and prefer medium-length chorus-like lines (5-10 words).
    seen: set[str] = set()
    scored: list[tuple[int, str]] = []
    for ln in lines:
        key = ln.lower()
        if key in seen:
            continue
        seen.add(key)
        n = len(ln.split())
        if 4 <= n <= 12:
            scored.append((abs(n - 7), ln))
    scored.sort(key=lambda x: x[0])
    return [ln for _, ln in scored[:2]]


def _ovh_lookup(clean_title: str) -> LyricsReference | None:
    """Fallback lookup on lyrics.ovh when title has 'Artist - Track' structure."""
    if " - " not in clean_title:
        return None
    artist, track = (part.strip() for part in clean_title.split(" - ", 1))
    if not artist or not track:
        return None
    url = f"{LYRICS_OVH}/{urllib.parse.quote(artist)}/{urllib.parse.quote(track)}"
    data = _get_json(url)
    if not isinstance(data, dict):
        return None
    plain = (data.get("lyrics") or "").strip()
    if len(plain) < 40:
        return None
    return LyricsReference(source="lyrics.ovh", artist=artist, track=track, plain=plain, synced=[])


def find_reference_lyrics(
    title: str = "",
    master_name: str = "",
    transcript: str = "",
    duration: float | None = None,
) -> LyricsReference | None:
    """Search public lyrics text references matching the mastered track, or None."""
    clean = _clean_title(title) or _clean_title(master_name)
    title_tokens = _norm_tokens(clean) if clean else set()
    transcript_tokens = _norm_tokens(transcript)

    queries: list[str] = []
    if clean:
        queries.append(clean)
    queries.extend(_snippet_queries(transcript))
    if not queries:
        return None

    best_score = 0.0
    best_item: dict | None = None
    for q in queries[:3]:
        for item in _lrclib_query(q)[:8]:
            sc = _score_candidate(item, duration, transcript_tokens, title_tokens)
            if sc > best_score:
                best_score = sc
                best_item = item
        if best_score >= 0.45:
            break

    if best_item is not None and best_score >= 0.22:
        synced = _parse_lrc(best_item.get("syncedLyrics") or "")
        plain = (best_item.get("plainLyrics") or "").strip() or "\n".join(
            line for _, line in synced
        )
        ref = LyricsReference(
            source="lrclib",
            artist=str(best_item.get("artistName") or ""),
            track=str(best_item.get("trackName") or ""),
            plain=plain,
            synced=synced,
        )
        log.info(
            "matched reference lyrics via %s: %s - %s (score=%.2f, synced=%d lines)",
            ref.source,
            ref.artist,
            ref.track,
            best_score,
            len(ref.synced),
        )
        return ref

    if clean:
        ovh = _ovh_lookup(clean)
        if ovh is not None:
            if not transcript_tokens or (
                len(transcript_tokens & _norm_tokens(ovh.plain))
                / max(1, min(len(transcript_tokens), len(_norm_tokens(ovh.plain))))
                >= 0.14
            ):
                log.info("matched reference lyrics via lyrics.ovh: %s - %s", ovh.artist, ovh.track)
                return ovh

    return None


def excerpt_for_span(ref: LyricsReference, start: float, end: float) -> str:
    """Return the synced reference lines overlapping [start, end], or empty string."""
    if not ref.synced:
        return ""
    lines = [line for ts, line in ref.synced if start - 2.0 <= ts <= end + 1.0]
    return " / ".join(lines)
