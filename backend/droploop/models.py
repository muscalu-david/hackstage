from typing import Literal

from pydantic import BaseModel, Field

ClipKind = Literal["live_stage", "crowd", "backstage", "other"]
ShotScale = Literal["close_up", "medium", "wide"]
ClipStatus = Literal["pending", "processing", "ok", "failed"]
JobState = Literal["idle", "running", "done", "failed"]


class JobStatus(BaseModel):
    state: JobState = "idle"
    stage: str = ""
    done: int = 0
    total: int = 0
    error: str | None = None


class Alignment(BaseModel):
    clip_id: str
    clip_start: float
    master_start: float
    duration: float
    confidence: float = Field(ge=0.0, le=1.0)

    @property
    def start(self) -> float:
        return self.master_start

    @property
    def end(self) -> float:
        return self.master_start + self.duration


class Clip(BaseModel):
    id: str
    name: str
    url: str | None = None
    thumbnail_url: str | None = None
    status: ClipStatus = "pending"
    duration: float | None = None
    width: int | None = None
    height: int | None = None
    has_audio: bool = True
    av_offset: float = 0.0
    kind: ClipKind = "other"
    shot_scale: ShotScale = "medium"
    performer_visible: bool = False
    quality: int = Field(default=3, ge=1, le=5)
    issues: list[str] = Field(default_factory=list)
    description: str = ""
    conf: float | None = None
    lip: bool = False
    align: Alignment | None = None
    error: str | None = None


class Master(BaseModel):
    name: str
    url: str | None = None
    duration: float | None = None
    bpm: float | None = None
    peaks: list[float] = Field(default_factory=list)


class BeatGrid(BaseModel):
    bpm: float
    beats: list[float] = Field(default_factory=list)
    downbeats: list[float] = Field(default_factory=list)


class Hook(BaseModel):
    id: str
    start: float
    end: float
    score: float | None = None
    reason: str = ""
    lyrics: str = ""


class Shot(BaseModel):
    i: int
    clip_start: float
    master_start: float
    duration: float
    clip_id: str
    clip_name: str
    url: str | None = None
    lip: bool = False

    @property
    def start(self) -> float:
        return self.master_start

    @property
    def end(self) -> float:
        return self.master_start + self.duration


class EditPlan(BaseModel):
    hook_id: str
    beats_per_shot: int = 2
    first_shot: ShotScale = "close_up"
    shots: list[Shot] = Field(default_factory=list)


class Variant(BaseModel):
    id: str
    name: str
    hook: Hook
    lang: str = "RO"
    first_shot: ShotScale = "close_up"
    beats_per_shot: int = 2
    text: str = ""
    caption: str = ""
    hashtags: list[str] = Field(default_factory=list)
    params: str = ""
    shots: list[Shot] = Field(default_factory=list)
    video_url: str | None = None
    thumbnail_url: str | None = None
    status: Literal["rendering", "ready", "failed"] = "ready"
    corrected: bool = False


class TrafficSource(BaseModel):
    source: str
    pct: float = Field(ge=0.0, le=100.0)


class VideoMetrics(BaseModel):
    file: str = "screenshot.png"
    views: int = Field(default=0, ge=0)
    avg_watch: float = Field(default=0.0, ge=0.0)
    completion: float = Field(default=0.0, ge=0.0, le=100.0)
    drop_at_2s: float = Field(default=0.0, ge=0.0, le=100.0)
    retention: list[list[float]] = Field(default_factory=list)
    traffic_sources: list[TrafficSource] = Field(default_factory=list)


class NextVariantParams(BaseModel):
    first_shot: ShotScale = "close_up"
    max_words: int = Field(default=5, ge=2, le=14)
    beats_per_shot: int = Field(default=2, ge=1, le=4)
    hook_id: str | None = None
    text_style: str | None = None


class Diagnosis(BaseModel):
    problems: list[str] = Field(default_factory=list)
    next: NextVariantParams


class Analysis(BaseModel):
    duration: float
    bpm: float
    beats: list[float] = Field(default_factory=list)
    downbeats: list[float] = Field(default_factory=list)
    peaks: list[float] = Field(default_factory=list)
    hooks: list[Hook] = Field(default_factory=list)
    lyrics: str = ""


class Project(BaseModel):
    id: str
    title: str
    master: Master
    clips: list[Clip] = Field(default_factory=list)
    analysis: Analysis | None = None
    variants: list[Variant] = Field(default_factory=list)
    job: JobStatus = Field(default_factory=JobStatus)


# --- Structured output schemas for Gemini calls ---


class ClipClassification(BaseModel):
    kind: ClipKind
    shot_scale: ShotScale
    performer_visible: bool
    quality: int = Field(ge=1, le=5)
    issues: list[str] = Field(default_factory=list)
    description: str = Field(max_length=160)


class HookSelection(BaseModel):
    hook_id: str
    reason: str


class LocalizedCaption(BaseModel):
    lang: str
    overlay_text: str
    caption: str
    hashtags: list[str] = Field(default_factory=list)


class CaptionBatch(BaseModel):
    items: list[LocalizedCaption] = Field(default_factory=list)
