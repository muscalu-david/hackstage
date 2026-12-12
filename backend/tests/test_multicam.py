import numpy as np

from droploop.edit.planner import plan_shots
from droploop.edit.variants import (
    make_variants,
    multicam_coverage,
    multicam_hook,
    multicam_spans,
)
from droploop.ingest.dedup import _could_be_duplicate, visual_diff
from droploop.models import Analysis, Clip, ClipAlignment, Hook, MediaFile


def _synced_clip(
    cid: str,
    start: float,
    end: float,
    scale: str,
    kind: str = "live_stage",
    obstructed: list[tuple[float, float]] | None = None,
) -> Clip:
    dur = end - start
    alignments = [
        ClipAlignment(
            clip_start=round(offset, 3),
            master_start=round(start + offset, 3),
            duration=2.0,
            confidence=0.88,
        )
        for offset in range(0, max(1, int(dur) - 1), 2)
    ]
    return Clip(
        id=cid,
        name=f"{cid}.mp4",
        status="ok",
        file=MediaFile(name=f"{cid}.mp4", path=f"input/clips/{cid}.mp4", duration=dur),
        kind=kind,  # type: ignore[arg-type]
        shot_scale=scale,  # type: ignore[arg-type]
        lip_sync=True,
        confidence=0.88,
        master_span=(start, end),
        alignments=alignments,
        obstructed=obstructed or [],
    )


def _analysis() -> Analysis:
    beats = [i * 0.5 for i in range(160)]  # 120 BPM, 80s song
    downbeats = [i * 2.0 for i in range(40)]  # bar every 2.0s
    return Analysis(
        duration=80.0,
        bpm=120.0,
        beats=beats,
        downbeats=downbeats,
        peaks=[0.5] * 40,
        hooks=[
            Hook(id="h1", start=4.0, end=18.0, score=0.9, reason="refren 1"),
            Hook(id="h2", start=30.0, end=46.0, score=0.85, reason="refren 2"),
        ],
    )


def test_multicam_overlap_detection_and_hook() -> None:
    analysis = _analysis()
    clips = [
        _synced_clip("c1", 28.0, 50.0, "close_up"),
        _synced_clip("c2", 30.0, 48.0, "wide"),
        _synced_clip("c3", 32.0, 46.0, "medium", kind="crowd"),
    ]
    spans = multicam_spans(clips, min_cams=2)
    assert len(spans) == 1
    assert spans[0][0] == 30.0 and spans[0][1] == 48.0 and spans[0][2] == 3
    assert multicam_coverage(analysis.hooks[0], clips) == 0.0
    assert multicam_coverage(analysis.hooks[1], clips) == 1.0

    mc = multicam_hook(analysis, clips, target_seconds=14.0)
    assert mc is not None and mc.start >= 30.0 and mc.end <= 48.0


def test_multicam_planner_switches_angles_on_downbeats_and_avoids_obstruction() -> None:
    analysis = _analysis()
    # Camera 1 is blocked right during 32-36s (clip time 2-6s), Camera 2 & 3 are clean
    clips = [
        _synced_clip("c1", 30.0, 46.0, "close_up", obstructed=[(2.0, 6.0)]),
        _synced_clip("c2", 30.0, 46.0, "wide"),
        _synced_clip("c3", 30.0, 46.0, "medium", kind="crowd"),
    ]
    shots = plan_shots(
        analysis.hooks[1],
        analysis.beats,
        clips,
        beats_per_shot=2,
        first_shot="close_up",
        seed=1,
        multicam=True,
        downbeats=analysis.downbeats,
    )
    assert len(shots) >= 4
    assert all(s.lip_sync for s in shots)
    # Every cut switches to a different camera angle (no redundant self-cuts)
    assert all(a.clip_id != b.clip_id for a, b in zip(shots, shots[1:], strict=False))
    # All 3 simultaneous angles get used
    assert len({s.clip_id for s in shots}) == 3
    # Camera 1 must NOT be chosen during its obstructed window [32.0, 36.0)
    for s in shots:
        if s.start >= 32.0 and s.end <= 36.0:
            assert s.clip_id != "c1"


def test_make_variants_multicam_prefers_simultaneous_window_and_labels_angles() -> None:
    analysis = _analysis()
    # Clips overlap only during 52-68s (outside both detected hooks h1 & h2)
    clips = [
        _synced_clip("c1", 52.0, 68.0, "close_up"),
        _synced_clip("c2", 52.0, 68.0, "wide"),
    ]
    variants = make_variants(analysis, clips, count=2, langs=["ro"], multicam=True)
    assert len(variants) == 2
    for v in variants:
        assert v.hook.id == "multicam"
        assert v.hook.start >= 52.0 and v.hook.end <= 68.0
        assert len({s.clip_id for s in v.shots}) == 2
        assert "Multi-Cam" in v.params
        assert "2 unghiuri" in v.params


def test_visual_dedup_distinguishes_reencoded_duplicate_from_different_angle() -> None:
    base = [np.full((48 * 48 * 3,), 120.0, dtype=np.float32) for _ in range(3)]
    reencoded = [f + 3.0 for f in base]
    other_angle = [np.full((48 * 48 * 3,), 40.0, dtype=np.float32) for _ in range(3)]
    assert visual_diff(base, reencoded) < 12.0
    assert visual_diff(base, other_angle) > 40.0

    c1 = _synced_clip("c1", 20.0, 48.0, "wide")
    c2 = _synced_clip("c2", 20.0, 48.0, "wide")
    c3 = _synced_clip("c3", 70.0, 88.0, "close_up")
    assert _could_be_duplicate(c1, c2)
    assert not _could_be_duplicate(c1, c3)


def test_multicam_weaves_cutaway_when_locked_hook_has_only_one_synced_camera() -> None:
    analysis = _analysis()
    # Only c1 is synced during h1 (4..18s), while c2 is another angle from elsewhere in the song
    clips = [
        _synced_clip("c1", 2.0, 22.0, "close_up", kind="live_stage"),
        _synced_clip("c2", 40.0, 60.0, "wide", kind="crowd"),
    ]
    shots = plan_shots(
        analysis.hooks[0],
        analysis.beats,
        clips,
        beats_per_shot=2,
        first_shot="close_up",
        seed=1,
        multicam=True,
        downbeats=analysis.downbeats,
    )
    # Must not stay stuck on 1 static camera for the whole 14s when another angle exists
    assert len({s.clip_id for s in shots}) == 2
    assert any(s.lip_sync and s.clip_id == "c1" for s in shots)
