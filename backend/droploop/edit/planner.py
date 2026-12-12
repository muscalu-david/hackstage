"""Shot planning: which clip is on screen for each slot of the hook. Pure, deterministic.

Slots are `beats_per_shot` beats long and start on the beat grid. A slot prefers a lip-synced
clip that is aligned at that moment of the song (the singer's mouth matches the studio audio);
otherwise, or sometimes for variety, it takes B-roll (crowd, backstage, unaligned clips).
"""

import logging
import random

from droploop.config import ALIGN_MIN_CONFIDENCE
from droploop.models import Clip, ClipAlignment, Hook, Shot, ShotScale

log = logging.getLogger(__name__)

BROLL_CHANCE = 0.3  # share of slots that cut to B-roll even when a lip-sync clip exists
EDGE = 0.05  # seconds of slack when checking that a clip is long enough
MIN_SHOT_SECONDS = 1.5  # fast songs: skip beats so a shot is never a flicker
CONTINUOUS = 0.1  # seconds: next shot continues the same clip -> it's not a cut, merge it
BROLL_TRIES = 24  # random starts tried to find B-roll with no hand in front of the lens


def _slots(hook: Hook, beats: list[float], beats_per_shot: int) -> list[tuple[float, float]]:
    """(start, end) pairs on the beat grid covering the hook, each >= MIN_SHOT_SECONDS
    (except a short last one, which is merged into the previous slot)."""
    grid = [b for b in beats if hook.start - EDGE <= b <= hook.end + EDGE]
    if len(grid) < 2:
        return [(hook.start, hook.end)]
    beat = (grid[-1] - grid[0]) / (len(grid) - 1)
    step = beats_per_shot
    while step * beat < MIN_SHOT_SECONDS:
        step *= 2  # stays a power of two: cuts keep landing on bar lines
    grid[0], grid[-1] = hook.start, max(grid[-1], hook.end)
    marks = grid[::step]
    if len(marks) > 1 and hook.end - marks[-1] < MIN_SHOT_SECONDS / 2:
        marks.pop()  # a tiny last slot would be a flicker: the previous one runs to the end
    if marks[-1] < hook.end - EDGE:
        marks.append(hook.end)
    return [(a, b) for a, b in zip(marks, marks[1:], strict=False) if b - a > EDGE]


def _lip_start(clip: Clip, t0: float, t1: float) -> float | None:
    """Where in `clip` to start so it plays in sync at master time t0, or None."""
    good: list[ClipAlignment] = [a for a in clip.alignments if a.confidence >= ALIGN_MIN_CONFIDENCE]
    near = [a for a in good if a.master_start - a.duration <= t0 <= a.master_start + a.duration]
    if not near:
        return None
    a = min(near, key=lambda a: abs(a.master_start - t0))
    start = a.clip_start + (t0 - a.master_start)
    if start < 0 or not _fits(clip, start, t1 - t0):
        return None
    return start  # hands in front don't veto sync: plan_shots prefers unblocked clips


def _fits(clip: Clip, start: float, length: float) -> bool:
    duration = clip.file.duration if clip.file and clip.file.duration else None
    return duration is None or start + length <= duration + EDGE


def _blocked(clip: Clip, start: float, length: float) -> float:
    """Seconds of [start, start + length] where a hand/finger at the lens hides the view."""
    end = start + length
    return sum(max(0.0, min(b, end) - max(a, start)) for a, b in clip.obstructed)


def _overlap(ranges: list[tuple[float, float]], start: float, length: float) -> float:
    end = start + length
    return sum(max(0.0, min(b, end) - max(a, start)) for a, b in ranges)


def _broll_start(
    clip: Clip,
    length: float,
    rnd: random.Random,
    strict: bool = True,
    used: list[tuple[float, float]] | None = None,
) -> float | None:
    """A random start with the whole shot in the clip: no hand blocking it if possible, then
    as little as possible of what this variant already showed from the clip (no repeats)."""
    duration = clip.file.duration if clip.file and clip.file.duration else None
    if duration is None:
        return 0.0
    room = max(duration - length, 0.0)
    if duration - length < -EDGE:
        return None
    used = used or []
    tries = [rnd.uniform(0, room) for _ in range(BROLL_TRIES)]
    # edges of blocked and used ranges: often where the remaining clean footage starts
    tries += [b for _, b in [*clip.obstructed, *used] if b <= room]
    tries += [a - length for a, _ in used if 0 <= a - length <= room]
    best = min(
        tries,
        key=lambda s: (
            round(_blocked(clip, s, length), 2),
            round(_overlap(used, s, length), 2),
            tries.index(s),
        ),
    )
    if strict and _blocked(clip, best, length) > length / 2:
        return None  # mostly hands: better another clip
    return round(best, 3)


def _multicam_slots(
    hook: Hook,
    beats: list[float],
    downbeats: list[float] | None,
    beats_per_shot: int,
) -> list[tuple[float, float]]:
    """Musical cut slots anchored to downbeats (bar lines) when available for clean angle cuts."""
    db = [d for d in (downbeats or []) if hook.start + EDGE < d < hook.end - EDGE]
    if len(db) < 2:
        return _slots(hook, beats, beats_per_shot)

    min_len = 1.2 if beats_per_shot == 1 else (1.5 if beats_per_shot == 2 else 2.4)
    if beats_per_shot == 1:
        # Half-bar cuts: include downbeats and their midpoints (beat 3) for energetic switching
        candidates: list[float] = []
        for a, b in zip(db, db[1:], strict=False):
            candidates.append(a)
            mid = (a + b) / 2.0
            if mid - a >= min_len:
                candidates.append(mid)
        candidates.append(db[-1])
    elif beats_per_shot == 4:
        # Phrase cuts: every 2nd bar
        candidates = db[::2]
    else:
        # Bar-line cuts: every downbeat
        candidates = db

    marks = [hook.start]
    for m in candidates:
        if m - marks[-1] >= min_len and hook.end - m >= min_len * 0.75:
            marks.append(m)
    marks.append(hook.end)
    return [(a, b) for a, b in zip(marks, marks[1:], strict=False) if b - a > EDGE]


def _local_confidence(clip: Clip, t0: float) -> float:
    """Alignment confidence of `clip` specifically around master time `t0`."""
    good = [a for a in clip.alignments if a.confidence >= ALIGN_MIN_CONFIDENCE]
    if not good:
        return clip.confidence or 0.0
    nearest = min(good, key=lambda a: abs(a.master_start - t0))
    return nearest.confidence


_SCALE_ORDER = {"close_up": 0, "medium": 1, "wide": 2}


def _score_multicam_angle(
    clip: Clip,
    start: float,
    t0: float,
    length: float,
    prev_clip: Clip | None,
    prev_prev_id: str | None,
    screen_time: dict[str, float],
    first_shot: ShotScale,
    slot_idx: int,
    n_angles: int,
    rnd: random.Random,
) -> float:
    """Editorial relevance score for switching to `clip` at [t0, t0+length)."""
    score = _local_confidence(clip, t0) * 1.2
    blocked = _blocked(clip, start, length)
    score += 2.5 if blocked == 0 else -4.0 * (blocked / max(length, 0.1))

    if slot_idx == 0:
        if clip.shot_scale == first_shot:
            score += 3.0
    elif prev_clip is not None:
        if clip.id == prev_clip.id:
            score -= 4.5 if n_angles >= 2 else 0.0
        else:
            score += 2.0
            if prev_clip.shot_scale and clip.shot_scale:
                dist = abs(
                    _SCALE_ORDER.get(clip.shot_scale, 1) - _SCALE_ORDER.get(prev_clip.shot_scale, 1)
                )
                score += 3.0 if dist == 2 else (2.0 if dist == 1 else 0.0)
            if prev_clip.kind and clip.kind and prev_clip.kind != clip.kind:
                score += 1.2
        if n_angles >= 3 and clip.id == prev_prev_id:
            score -= 0.9  # avoid A->B->A ping-pong when a 3rd angle exists

    # Balance screen time so every synced camera angle gets featured fairly
    max_used = max(screen_time.values(), default=0.0)
    used = screen_time.get(clip.id, 0.0)
    if max_used > 0:
        score += 1.5 * (1.0 - used / max_used)
    elif used == 0:
        score += 0.5

    # Small deterministic jitter so different variant seeds explore distinct cut rhythms
    score += rnd.uniform(0.0, 0.35)
    return score


def plan_shots(
    hook: Hook,
    beats: list[float],
    clips: list[Clip],
    beats_per_shot: int = 2,
    first_shot: ShotScale = "close_up",
    seed: int = 1,
    lipsync_only: bool = False,
    multicam: bool = False,
    downbeats: list[float] | None = None,
) -> list[Shot]:
    """The cut list for one variant. Never the same clip twice in a row (if avoidable).

    When `multicam=True`, switches editorially between simultaneously aligned camera angles
    on musical bar lines / phrases, favouring shot-scale contrast, balanced camera screen
    time, and unobstructed frames.
    """
    rnd = random.Random(seed * 97 + round(hook.start * 1000))
    usable = [c for c in clips if c.status == "ok"]
    if not usable:
        return []
    by_id = {c.id: c for c in usable}
    shots: list[Shot] = []
    prev: str | None = None
    prev_prev: str | None = None
    same_cam_streak = 0
    screen_time: dict[str, float] = {}

    slots = (
        _multicam_slots(hook, beats, downbeats, beats_per_shot)
        if multicam
        else _slots(hook, beats, beats_per_shot)
    )
    stay_synced = lipsync_only or multicam

    for i, (t0, t1) in enumerate(slots):
        length = t1 - t0
        lip = [(c, s) for c in usable if c.lip_sync and (s := _lip_start(c, t0, t1)) is not None]
        clean_lip = [p for p in lip if _blocked(p[0], p[1], length) == 0]
        lip = clean_lip or lip  # sync beats clean

        if multicam and lip:
            prev_clip = by_id.get(prev) if prev else None
            distinct_angles = len({c.id for c, _ in lip})
            # If only 1 synced camera covers this slot and it already stayed on screen >= 2 slots,
            # weave in a 1-slot cutaway from another distinct uploaded angle so the edit stays
            # dynamic, then return cleanly to lip-sync on the next downbeat.
            if distinct_angles == 1 and lip[0][0].id == prev and same_cam_streak >= 2:
                others = [
                    (c, s)
                    for c in usable
                    if c.id != prev
                    and (s := _broll_start(c, length, rnd, True, _shown(shots, c.id))) is not None
                ]
                if others:
                    cut_clip, cut_start = max(
                        others,
                        key=lambda pair: _score_multicam_angle(
                            pair[0],
                            pair[1],
                            t0,
                            length,
                            prev_clip,
                            prev_prev,
                            screen_time,
                            first_shot,
                            i,
                            len(others) + 1,
                            rnd,
                        ),
                    )
                    shots.append(
                        Shot(
                            index=len(shots),
                            start=round(t0, 3),
                            end=round(t1, 3),
                            clip_id=cut_clip.id,
                            clip_start=round(cut_start, 3),
                            lip_sync=False,
                        )
                    )
                    screen_time[cut_clip.id] = screen_time.get(cut_clip.id, 0.0) + length
                    prev_prev = prev
                    prev = cut_clip.id
                    same_cam_streak = 1
                    continue

            clip, start = max(
                lip,
                key=lambda pair: _score_multicam_angle(
                    pair[0],
                    pair[1],
                    t0,
                    length,
                    prev_clip,
                    prev_prev,
                    screen_time,
                    first_shot,
                    i,
                    distinct_angles,
                    rnd,
                ),
            )
            if clip.id == prev and shots and _continue(shots[-1], by_id[shots[-1].clip_id], t1):
                screen_time[clip.id] = screen_time.get(clip.id, 0.0) + length
                same_cam_streak += 1
                continue
            shots.append(
                Shot(
                    index=len(shots),
                    start=round(t0, 3),
                    end=round(t1, 3),
                    clip_id=clip.id,
                    clip_start=round(start, 3),
                    lip_sync=True,
                )
            )
            screen_time[clip.id] = screen_time.get(clip.id, 0.0) + length
            if clip.id != prev:
                prev_prev = prev
                prev = clip.id
                same_cam_streak = 1
            else:
                same_cam_streak += 1
            continue

        broll = [
            (c, s)
            for c in usable
            if not c.lip_sync
            and (s := _broll_start(c, length, rnd, True, _shown(shots, c.id))) is not None
        ]
        if i == 0:  # the first frame decides if people keep watching: honour first_shot
            lip = [p for p in lip if p[0].shot_scale == first_shot] or lip
            broll = [p for p in broll if p[0].shot_scale == first_shot] or broll
        pool = (
            lip
            if lip and (stay_synced or i == 0 or rnd.random() >= BROLL_CHANCE or not broll)
            else broll
        )
        if not pool:  # nothing aligned here and no B-roll: reuse a lip clip as B-roll
            pool = [
                (c, s)
                for c in usable
                if (s := _broll_start(c, length, rnd, True, _shown(shots, c.id))) is not None
            ]
        if not pool:  # every clip has hands everywhere: least-blocked footage beats a gap
            pool = [
                (c, s)
                for c in usable
                if (s := _broll_start(c, length, rnd, False, _shown(shots, c.id))) is not None
            ]
        if not pool:
            log.warning("no clip long enough for slot %.2f-%.2f", t0, t1)
            continue
        fresh = [p for p in pool if p[0].id != prev]
        if not fresh and not stay_synced:  # only the previous clip: cut to the other kind instead
            other = broll if pool is lip else lip
            if any(p[0].id != prev for p in other):
                pool = other
                fresh = [p for p in other if p[0].id != prev]
        if not fresh and shots and _continue(shots[-1], by_id[shots[-1].clip_id], t1):
            continue  # nothing else to cut to: keep the previous shot rolling, no jump cut
        synced = pool is lip
        fresh = fresh or pool
        clip, start = fresh[rnd.randrange(len(fresh))]
        shots.append(
            Shot(
                index=len(shots),
                start=round(t0, 3),
                end=round(t1, 3),
                clip_id=clip.id,
                clip_start=round(start, 3),
                lip_sync=synced,
            )
        )
        screen_time[clip.id] = screen_time.get(clip.id, 0.0) + length
        if clip.id != prev:
            prev_prev = prev
            prev = clip.id
    return _merge(shots)


def _shown(shots: list[Shot], clip_id: str) -> list[tuple[float, float]]:
    """Parts of the clip (clip seconds) this variant already shows."""
    return [(s.clip_start, s.clip_start + s.end - s.start) for s in shots if s.clip_id == clip_id]


def _continue(shot: Shot, clip: Clip, t1: float) -> bool:
    """Stretch `shot` (in place) to end at t1 if its clip has footage for it."""
    if not _fits(clip, shot.clip_start, t1 - shot.start):
        return False
    following = _blocked(clip, shot.clip_start + (shot.end - shot.start), t1 - shot.end)
    if following > 0 and not shot.lip_sync:
        return False  # B-roll: blocked footage ahead, cut elsewhere (a synced shot keeps going)
    shot.end = round(t1, 3)
    return True


def _merge(shots: list[Shot]) -> list[Shot]:
    """Join neighbours that play the same clip continuously: on screen that's no cut."""
    out: list[Shot] = []
    for s in shots:
        p = out[-1] if out else None
        continuous = (
            p is not None
            and p.clip_id == s.clip_id
            and abs((s.clip_start - p.clip_start) - (s.start - p.start)) <= CONTINUOUS
        )
        if continuous:
            p.end = s.end
            p.lip_sync = p.lip_sync and s.lip_sync
        else:
            out.append(s.model_copy(update={"index": len(out)}))
    return out
