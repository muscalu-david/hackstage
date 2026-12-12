from droploop.edit.planner import MIN_SHOT_SECONDS, plan_shots
from droploop.edit.variants import make_variants
from droploop.models import Analysis, Clip, ClipAlignment, Hook, MediaFile

BEATS = [i * 0.5 for i in range(80)]  # 120 bpm, 40s
HOOK = Hook(id="h1", start=10.0, end=18.0, score=0.9, reason="test")


def _clip(cid: str, duration: float, lip: bool, offset: float = 0.0, scale=None) -> Clip:
    """A clip that, if `lip`, plays master time m at clip time m - offset."""
    al = [
        ClipAlignment(clip_start=t, master_start=t + offset, duration=1.0, confidence=0.9)
        for t in range(int(duration))
    ] if lip else []  # fmt: skip
    return Clip(
        id=cid, name=f"{cid}.mp4", status="ok",
        file=MediaFile(name=cid, path=cid, duration=duration),
        alignments=al, lip_sync=lip, confidence=0.9 if lip else None, shot_scale=scale,
    )  # fmt: skip


CLIPS = [
    _clip("c1", 20.0, lip=True, offset=5.0, scale="close_up"),  # covers master 5..25
    _clip("c2", 20.0, lip=True, offset=0.0),  # covers master 0..20
    _clip("c3", 6.0, lip=False),  # crowd
    _clip("c4", 6.0, lip=False, scale="wide"),  # backstage
    Clip(id="c5", name="broken.mov", status="error"),
]


def test_shots_cover_the_hook_on_the_beat_grid() -> None:
    shots = plan_shots(HOOK, BEATS, CLIPS, beats_per_shot=2)
    assert shots[0].start == HOOK.start and shots[-1].end == HOOK.end
    assert len(shots) == 4  # 2 beats = 1s is under MIN_SHOT_SECONDS: 4-beat (2s) shots
    assert all(s.end - s.start >= MIN_SHOT_SECONDS for s in shots)
    for a, b in zip(shots, shots[1:], strict=False):
        assert a.end == b.start
        assert a.clip_id != b.clip_id
    assert "c5" not in {s.clip_id for s in shots}


def test_lip_shots_start_where_the_clip_is_in_sync() -> None:
    by_id = {c.id: c for c in CLIPS}
    for seed in range(5):
        for s in plan_shots(HOOK, BEATS, CLIPS, beats_per_shot=1, seed=seed):
            clip = by_id[s.clip_id]
            assert s.clip_start + (s.end - s.start) <= clip.file.duration + 0.05
            if s.lip_sync:
                offset = {"c1": 5.0, "c2": 0.0}[s.clip_id]
                assert abs(s.clip_start - (s.start - offset)) < 1e-6


def test_no_repeat_when_the_other_kind_has_a_clip() -> None:
    one_each = [CLIPS[0], CLIPS[2]]  # one lip-sync clip, one B-roll clip
    for seed in range(10):
        shots = plan_shots(HOOK, BEATS, one_each, beats_per_shot=1, seed=seed)
        assert all(a.clip_id != b.clip_id for a, b in zip(shots, shots[1:], strict=False))


def test_first_shot_scale_is_respected() -> None:
    assert plan_shots(HOOK, BEATS, CLIPS, first_shot="close_up")[0].clip_id == "c1"


def test_variants_differ() -> None:
    analysis = Analysis(
        duration=40, bpm=120, beats=BEATS, downbeats=BEATS[::4], peaks=[],
        hooks=[HOOK, Hook(id="h2", start=20.0, end=28.0, score=0.8, reason="b")],
    )  # fmt: skip
    vs = make_variants(analysis, CLIPS, count=5, langs=["ro", "en", "es"])
    assert [v.id for v in vs] == ["v1", "v2", "v3", "v4", "v5"]
    assert {v.lang for v in vs} == {"ro", "en", "es"}
    assert len({(v.hook.id, v.first_shot, v.beats_per_shot) for v in vs}) == 5
    assert all(v.shots and v.text for v in vs)


def test_variants_prefer_hooks_the_clips_cover() -> None:
    filmed = Hook(id="h2", start=20.0, end=28.0, score=0.5, reason="b")
    analysis = Analysis(
        duration=40, bpm=120, beats=BEATS, downbeats=BEATS[::4], peaks=[],
        hooks=[Hook(id="h1", start=30.0, end=38.0, score=0.9, reason="a"), filmed],
    )  # fmt: skip
    clip = _clip("c1", 20.0, lip=True, offset=10.0).model_copy(update={"master_span": (10.0, 29.0)})
    vs = make_variants(analysis, [clip, CLIPS[2]], count=2, langs=["ro"])
    assert [v.hook.id for v in vs] == ["h2", "h2"]  # h1 scores higher, but nobody filmed it
    assert vs[0].name == "V1 · Hook #2"


def test_hooks_fit_the_footage() -> None:
    from droploop.edit.variants import coverage, fit_hooks_to_footage
    from droploop.models import Analysis

    filmed = Clip(id="c1", name="a.mp4", status="ok", lip_sync=True, master_span=(18.4, 45.9))
    hooks = [
        Hook(id="h1", start=56.7, end=71.3, score=0.95, reason="refren"),  # not filmed
        Hook(id="h3", start=34.7, end=49.4, score=0.85, reason="refren"),  # 3.5 s past the clip
    ]
    downbeats = [i * 1.464 for i in range(60)]
    analysis = Analysis(duration=200, bpm=164, beats=[], downbeats=downbeats, peaks=[],
                        hooks=hooks)  # fmt: skip
    out = fit_hooks_to_footage(analysis, [filmed])
    assert [h.id for h in out] == ["h3", "h1"]
    assert coverage(out[0], [filmed]) == 1.0
    assert round(out[0].end - out[0].start, 3) == round(49.4 - 34.7, 3)
    assert any(abs(out[0].start - d) < 1e-6 for d in downbeats)
    assert out[1] == hooks[0]  # unfilmed hooks are left as they are
