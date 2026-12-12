from droploop.models import Clip, ClipAlignment, Hook, Project, Shot, Variant


def test_json_is_camel_case_and_round_trips() -> None:
    hook = Hook(id="h1", start=62.0, end=78.0, score=0.91, reason="first chorus")
    clip = Clip(
        id="c1",
        name="IMG_4821.mov",
        shot_scale="close_up",
        alignments=[
            ClipAlignment(clip_start=3.0, master_start=64.0, duration=1.0, confidence=0.85)
        ],
        lip_sync=True,
    )
    variant = Variant(
        id="v1",
        name="V1",
        hook=hook,
        lang="ro",
        first_shot="close_up",
        beats_per_shot=2,
        text="POV: refrenul live",
        shots=[Shot(index=0, start=62.0, end=63.0, clip_id="c1", clip_start=1.0, lip_sync=True)],
    )
    project = Project(id="demo", clips=[clip], variants=[variant])

    data = project.model_dump(by_alias=True)
    assert data["clips"][0]["shotScale"] == "close_up"
    assert data["clips"][0]["alignments"][0]["masterStart"] == 64.0
    assert data["variants"][0]["beatsPerShot"] == 2

    assert Project.model_validate_json(project.model_dump_json(by_alias=True)) == project
