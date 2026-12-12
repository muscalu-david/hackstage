"""Shared data contracts. Source of truth; frontend/src/types.js mirrors this file.

Conventions:
- Every time is a float in seconds on the MASTER timeline, unless the field name says `clip_`.
- Python uses snake_case; JSON (API, project.json) uses camelCase via the alias generator.
  Serialize with `model.model_dump(by_alias=True)` / `model_dump_json(by_alias=True)`.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

# Applied to every model: camelCase in JSON, snake_case in Python, both accepted on input.
CAMEL = ConfigDict(alias_generator=to_camel, populate_by_name=True)

ClipKind = Literal["live_stage", "crowd", "backstage", "other"]
ShotScale = Literal["close_up", "medium", "wide"]
ClipStatus = Literal["pending", "ok", "error"]
ProjectStatus = Literal["created", "analyzing", "analyzed", "rendering", "done", "error"]


# --- inputs ---------------------------------------------------------------------------


class MediaFile(BaseModel):
    """A file in data/projects/<id>/input/. `url` is what the browser loads (/files/...)."""

    model_config = CAMEL
    name: str
    path: str  # relative to the project folder, e.g. "input/master.wav"
    url: str | None = None
    duration: float | None = None
    width: int | None = None
    height: int | None = None
    fps: float | None = None


# --- audio analysis (audio/) ----------------------------------------------------------


class Hook(BaseModel):
    """A ~15s segment of the master worth turning into a TikTok."""

    model_config = CAMEL
    id: str  # "h1", "h2", ...
    start: float
    end: float
    score: float = Field(ge=0, le=1)
    reason: str  # one human-readable sentence, shown in the UI


class LyricWord(BaseModel):
    model_config = CAMEL
    text: str
    start: float
    end: float


class Analysis(BaseModel):
    """Everything computed from the master alone."""

    model_config = CAMEL
    duration: float
    bpm: float
    beats: list[float]  # beat times
    downbeats: list[float]  # first beat of each bar; cuts prefer these
    peaks: list[float]  # ~160 values in 0..1, waveform drawn in the UI
    hooks: list[Hook]  # best first
    lyrics: str = ""
    words: list[LyricWord] = []


class ClipAlignment(BaseModel):
    """`clip_start` in the clip plays at `master_start` in the master, for `duration` seconds.

    Alignment is local (one shot, 1-2 beats). A clip has many of these.
    """

    model_config = CAMEL
    clip_start: float
    master_start: float
    duration: float
    confidence: float = Field(ge=0, le=1)


class Clip(BaseModel):
    """One raw video. Filled in step by step by ingest/ and audio/align.py."""

    model_config = CAMEL
    id: str  # "c1", "c2", ...
    name: str
    url: str | None = None
    status: ClipStatus = "pending"
    file: MediaFile | None = None
    kind: ClipKind | None = None
    shot_scale: ShotScale | None = None
    alignments: list[ClipAlignment] = []
    confidence: float | None = None  # best alignment score; None = no audio match tried
    lip_sync: bool = False  # confidence >= ALIGN_MIN_CONFIDENCE; otherwise B-roll
    master_span: tuple[float, float] | None = None  # (start, end) covered on the master
    # (start, end) seconds of the clip where a hand/arm/finger right at the lens hides the view
    obstructed: list[tuple[float, float]] = []
    # (x, y, w, h) fractions of the frame to keep (the stage, without foreground heads/hands);
    # the renderer crops to it, then scales to 9:16. None = the renderer's default punch-in.
    framing: tuple[float, float, float, float] | None = None


# --- editing (edit/) and rendering (render/) ------------------------------------------


class Shot(BaseModel):
    """One cut in the final video: master [start, end) shows clip `clip_id` from `clip_start`."""

    model_config = CAMEL
    index: int
    start: float
    end: float
    clip_id: str
    clip_start: float
    lip_sync: bool


class Variant(BaseModel):
    """One finished TikTok. This is the EditPlan: the renderer takes it as-is."""

    model_config = CAMEL
    id: str  # "v1", "v2", ...
    name: str
    hook: Hook
    lang: str  # "ro", "en", "es"
    first_shot: ShotScale
    beats_per_shot: int  # 1, 2 or 4
    text: str  # on-screen caption, in `lang`
    params: str = ""  # human-readable summary of the creative choices
    shots: list[Shot]
    corrected_from: str | None = None  # variant id this one fixes, after insights
    output_url: str | None = None  # set once rendered


# --- insights (insights/) -------------------------------------------------------------


class VideoMetrics(BaseModel):
    """Read from a TikTok Studio screenshot."""

    model_config = CAMEL
    file: str
    avg_watch: float  # seconds
    completion: float  # percent of viewers who watched to the end
    drop_at_2s: float  # percent lost in the first 2 seconds
    retention: list[tuple[float, float]]  # (second, percent still watching)
    views: int | None = None


class VariantChanges(BaseModel):
    """What the next variant should do differently."""

    model_config = CAMEL
    first_shot: ShotScale
    max_words: int
    beats_per_shot: int


class Diagnosis(BaseModel):
    model_config = CAMEL
    problems: list[str]  # short sentences, shown as a list in the UI
    next: VariantChanges


class Insight(BaseModel):
    """One turn of the feedback loop: screenshot of `variant_id` -> diagnosis -> new variant."""

    model_config = CAMEL
    variant_id: str
    metrics: VideoMetrics
    diagnosis: Diagnosis
    corrected_id: str  # the variant made from this diagnosis


# --- the project (storage.py writes this as project.json) -----------------------------


class Progress(BaseModel):
    model_config = CAMEL
    step: str = ""  # e.g. "align"
    done: int = 0
    total: int = 0


class Project(BaseModel):
    model_config = CAMEL
    id: str
    title: str = ""
    status: ProjectStatus = "created"
    error: str | None = None
    progress: Progress = Progress()
    master: MediaFile | None = None
    clips: list[Clip] = []
    analysis: Analysis | None = None
    variants: list[Variant] = []
    insights: list[Insight] = []
