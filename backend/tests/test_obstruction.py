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
