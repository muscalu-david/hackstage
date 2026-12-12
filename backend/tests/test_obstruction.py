"""Hands in front of the lens: ranges from frame numbers, and the planner avoids them."""

from droploop.edit.planner import _blocked, plan_shots
from droploop.ingest.obstruction import to_ranges
from droploop.models import Clip, Hook, MediaFile

BEATS = [i * 0.5 for i in range(80)]
HOOK = Hook(id="h1", start=10.0, end=18.0, score=0.9, reason="refren")


def _clip(cid: str, duration: float, obstructed: list[tuple[float, float]]) -> Clip:
    f = MediaFile(name=f"{cid}.mp4", path=f"input/clips/{cid}.mp4", duration=duration,
                  width=1080, height=1920, fps=30)  # fmt: skip
    return Clip(id=cid, name=f.name, status="ok", file=f, obstructed=obstructed)


def test_frames_become_merged_ranges() -> None:
    assert to_ranges([3, 4, 5, 9], rate=2.0, duration=10.0) == [(1.0, 3.0), (4.0, 5.0)]
    assert to_ranges([0], rate=2.0, duration=10.0) == [(0.0, 0.5)]
    assert to_ranges([], rate=2.0, duration=10.0) == []


def test_broll_avoids_blocked_seconds() -> None:
    # only 9-15s of this 20s clip is clean; shots are 2s
    clip = _clip("c1", 20.0, [(0.0, 9.0), (15.0, 20.0)])
    for seed in range(1, 15):
        for s in plan_shots(HOOK, BEATS, [clip], beats_per_shot=4, seed=seed):
            assert _blocked(clip, s.clip_start, s.end - s.start) == 0, (seed, s)


def test_hook_is_covered_even_if_every_clip_is_blocked() -> None:
    clip = _clip("c1", 20.0, [(0.0, 20.0)])
    shots = plan_shots(HOOK, BEATS, [clip], beats_per_shot=4)
    assert shots[0].start == HOOK.start and shots[-1].end == HOOK.end
    assert all(a.end == b.start for a, b in zip(shots, shots[1:], strict=False))


def test_hands_never_cost_lip_sync() -> None:
    """A synced clip with hands in front stays synced: no random B-roll instead."""
    from droploop.models import ClipAlignment

    clip = _clip("c1", 28.0, [(0.0, 2.7), (3.6, 25.9)])  # an over-eager reading
    clip.lip_sync, clip.master_span = True, (2.0, 30.0)
    clip.alignments = [
        ClipAlignment(clip_start=t, master_start=t + 2.0, duration=1.0, confidence=1.0)
        for t in range(0, 27)
    ]
    for s in plan_shots(HOOK, BEATS, [clip], beats_per_shot=4):
        assert s.lip_sync and abs((s.start - s.clip_start) - 2.0) < 1e-6, s


def test_short_broll_clip_is_not_looped() -> None:
    """One 9 s B-roll clip for an 8 s hook: shots should show different parts, not one loop."""
    clip = _clip("c1", 9.0, [])
    for seed in range(1, 10):
        shots = plan_shots(HOOK, BEATS, [clip], beats_per_shot=4, seed=seed)
        parts = [(s.clip_start, s.clip_start + s.end - s.start) for s in shots]
        shown = sum(b - a for a, b in parts)
        overlap = sum(
            max(0.0, min(b1, b2) - max(a1, a2))
            for k, (a1, b1) in enumerate(parts)
            for a2, b2 in parts[k + 1 :]
        )
        assert overlap <= 0.25 * shown, (seed, parts)


def test_framing_box_is_9_16_and_inside_frame() -> None:
    from droploop.ingest.obstruction import Box, framing_box

    for box in (None, Box(x=0.1, y=0.05, w=0.8, h=0.6), Box(x=0.9, y=0.9, w=0.5, h=0.5)):
        for wd, ht in ((576, 1024), (1920, 1080)):
            x, y, w, h = framing_box(box, wd, ht)
            assert 0 <= x and 0 <= y and x + w <= 1.0001 and y + h <= 1.0001
            assert abs((w * wd) / (h * ht) - 9 / 16) < 0.02
            assert h >= 0.54 or w >= 0.99  # at most ~1.8x zoom


def test_framing_leaves_bottom_foreground_out() -> None:
    from droploop.ingest.obstruction import Box, framing_box

    # performers on stage between 35% and 50% of the frame height, crowd below
    x, y, w, h = framing_box(Box(x=0.3, y=0.35, w=0.4, h=0.15), 576, 1024)
    assert y + h <= 0.57  # cut just under their feet
    assert y <= 0.31  # their heads stay in
    assert abs(x + w / 2 - 0.5) < 0.01  # centred on them


def test_stage_boxes_on_1000_scale_are_rescaled() -> None:
    from droploop.ingest.obstruction import Box, _median_box

    m = _median_box([Box(x=300, y=600, w=400, h=150), Box(x=320, y=610, w=380, h=140)])
    assert m is not None and 0.29 < m.x < 0.33 and 0.59 < m.y < 0.62 and m.y + m.h < 0.8
