"""Make and render variants."""

from typing import Literal

from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel, Field

from droploop import pipeline, storage
from droploop.api.routes_projects import _run, ensure_idle, get_or_404
from droploop.models import Hook, Project

router = APIRouter(prefix="/api/projects", tags=["render"])


class HookChoice(BaseModel):
    """A hook picked in the UI: one of the detected ones (by id) or a hand-made range."""

    id: str | None = None
    start: float
    end: float


class RenderRequest(BaseModel):
    count: int = Field(5, ge=1, le=20)
    langs: list[str] = ["ro", "en", "es"]
    export: bool = False  # 1080x1920 instead of the 720x1280 preview
    use_llm: bool = True
    hook: HookChoice | None = None
    lipsync_only: bool = False
    vibe: str = "auto"
    context: str = ""
    audio_mode: Literal["studio", "blend", "raw_drop"] = "studio"
    raw_audio_mix: float = Field(0.0, ge=0.0, le=0.6)
    clip_ids: list[str] | None = None
    pace: Literal["auto", "fast", "balanced", "smooth"] = "auto"
    multicam: bool = False
    drop_at: float = Field(2.5, ge=0.2, le=30.0)
    crossfade: float = Field(0.4, ge=0.05, le=6.0)
    fade_direction: Literal["raw_to_studio", "studio_to_raw"] = "raw_to_studio"


@router.post("/{project_id}/render", response_model=Project, response_model_by_alias=True)
def render(project_id: str, tasks: BackgroundTasks, body: RenderRequest | None = None) -> Project:
    """Start rendering in the background. Variants appear in the project when done."""
    p = get_or_404(project_id)
    ensure_idle(p)
    if p.analysis is None:
        raise HTTPException(409, "analyze the project first")
    body = body or RenderRequest()
    langs = [x.strip().lower() for x in body.langs if x.strip()] or ["ro"]

    hook = None
    if body.hook:
        if body.hook.end - body.hook.start < 2:
            raise HTTPException(400, "the hook must be at least 2 seconds long")
        detected = next((h for h in p.analysis.hooks if h.id == body.hook.id), None)
        same_range = (
            detected
            and abs(detected.start - body.hook.start) < 0.05
            and abs(detected.end - body.hook.end) < 0.05
        )
        hook = detected if same_range else Hook(
            id="manual", start=body.hook.start, end=body.hook.end, score=0.0,
            reason="Ales manual pe timeline.",
        )  # fmt: skip

    p.status, p.error = "rendering", None
    storage.save(p)
    tasks.add_task(
        _run,
        pipeline.render,
        project_id,
        body.count,
        langs,
        body.export,
        body.use_llm,
        hook,
        body.lipsync_only,
        body.vibe,
        body.context,
        body.audio_mode,
        body.raw_audio_mix,
        body.clip_ids,
        body.pace,
        body.multicam,
        body.drop_at,
        body.crossfade,
        body.fade_direction,
    )
    return p


@router.post("/{project_id}/cancel", response_model=Project, response_model_by_alias=True)
def cancel_render(project_id: str) -> Project:
    """Stop an in-progress render job and unlock the project immediately."""
    p = get_or_404(project_id)
    pipeline.request_cancel(project_id)
    if p.status in ("rendering", "analyzing"):
        p.status = "done" if p.variants else ("analyzed" if p.analysis else "created")
        p.error = None
        p.progress.step, p.progress.done, p.progress.total = "", 0, 0
        storage.save(p)
    return p
