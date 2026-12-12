import pytest

from droploop.edit.captions import generate_captions
from droploop.edit.variants import FALLBACK_TEXTS, correct_variant
from droploop.insights.diagnose import diagnose, rule_based
from droploop.insights.screenshot import (
    RetentionPoint,
    ScreenshotError,
    ScreenshotReading,
    percent_at,
    to_metrics,
)
from droploop.models import Analysis, Hook, Shot, Variant, VariantChanges, VideoMetrics
from tests.test_planner import BEATS, CLIPS

HOOK = Hook(id="h1", start=10.0, end=18.0, score=0.9, reason="refren")
VARIANT = Variant(
    id="v1", name="V1", hook=HOOK, lang="ro", first_shot="wide", beats_per_shot=4,
    text="POV: ai prins refrenul ăsta live în primul rând", params="",
    shots=[Shot(index=0, start=10, end=18, clip_id="c1", clip_start=5, lip_sync=True)],
)  # fmt: skip


def _reading(**kw) -> ScreenshotReading:
    points = [(0, 100), (1, 80), (2, 60), (4, 52), (8, 40), (16, 30)]
    base = dict(
        readable=True, views=1200, avg_watch_seconds=4.1, completion_percent=18,
        retention=[RetentionPoint(second=s, percent=p) for s, p in points],
    )  # fmt: skip
    return ScreenshotReading(**{**base, **kw})


def test_metrics_from_a_reading() -> None:
    m = to_metrics(_reading(), "studio.png")
    assert (m.avg_watch, m.completion, m.views) == (4.1, 18.0, 1200)
    assert m.drop_at_2s == 40.0
    assert m.retention[0] == (0.0, 100.0)


def test_missing_numbers_are_derived_from_the_curve() -> None:
    reading = _reading(
        avg_watch_seconds=None, completion_percent=None,
        retention=[RetentionPoint(second=1, percent=70), RetentionPoint(second=3, percent=50)],
    )  # fmt: skip
    m = to_metrics(reading, "s.png")
    assert m.retention[0] == (0.0, 100.0)  # the curve always starts at 100%
    assert m.completion == 50.0
    assert m.drop_at_2s == 40.0  # 100 - 60 (halfway between 70 and 50)
    assert m.avg_watch == pytest.approx(2.05, abs=0.01)  # area under the curve


def test_not_a_tiktok_screenshot() -> None:
    with pytest.raises(ScreenshotError):
        to_metrics(_reading(readable=False), "cat.png")
    with pytest.raises(ScreenshotError):
        to_metrics(_reading(avg_watch_seconds=None, retention=[]), "empty.png")


def test_percent_at_interpolates() -> None:
    assert percent_at([(0, 100), (4, 60)], 1.0) == 90.0
    assert percent_at([], 2.0) == 100.0


def test_rules_fix_an_early_drop() -> None:
    metrics = to_metrics(_reading(), "s.png")
    d = rule_based(metrics, VARIANT)
    assert d.next.first_shot == "close_up"
    assert d.next.max_words == 5
    assert d.next.beats_per_shot == 2  # completion 18% -> faster cuts
    assert len(d.problems) == 3 and "40%" in d.problems[0]


def test_good_video_keeps_the_formula() -> None:
    good = VideoMetrics(file="s", avg_watch=12, completion=60, drop_at_2s=10,
                        retention=[(0, 100), (16, 60)])  # fmt: skip
    d = rule_based(good, VARIANT)
    assert d.next.first_shot == "wide" and d.next.beats_per_shot == 4
    assert len(d.problems) == 1


def test_without_claude_diagnosis_and_captions_fall_back() -> None:
    metrics = to_metrics(_reading(), "s.png")
    assert diagnose(metrics, VARIANT) == rule_based(metrics, VARIANT)
    analysis = Analysis(duration=40, bpm=120, beats=BEATS, downbeats=BEATS[::4], peaks=[],
                        hooks=[HOOK])  # fmt: skip
    texts = generate_captions(analysis, ["ro", "en", "xx"])
    assert texts["ro"] == FALLBACK_TEXTS["ro"] and texts["xx"] == FALLBACK_TEXTS["en"]


def test_corrected_variant_applies_the_changes() -> None:
    changes = VariantChanges(first_shot="close_up", max_words=3, beats_per_shot=1)
    v = correct_variant(VARIANT, changes, BEATS, CLIPS, "v6")
    assert (v.id, v.corrected_from, v.first_shot, v.beats_per_shot) == ("v6", "v1", "close_up", 1)
    assert v.text == "POV: ai prins"
    assert v.hook == VARIANT.hook
    assert len(v.shots) == 4 and v.shots[0].clip_id == "c1"  # 1 beat -> min 1.5s -> 4 beats
