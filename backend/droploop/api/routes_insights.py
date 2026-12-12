"""TikTok Studio screenshot -> diagnosis -> corrected variant."""

from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, UploadFile

from droploop import pipeline, storage
from droploop.api.routes_projects import _run, ensure_idle, get_or_404, save_upload
from droploop.config import SAMPLES_DIR
from droploop.models import Project

router = APIRouter(prefix="/api/projects", tags=["insights"])

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}


def sample_screenshot() -> Path:
    found = sorted(
        p for p in SAMPLES_DIR.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_EXTS
    )
    if not found:
        raise HTTPException(400, "no sample screenshot: put an image in data/samples/Images/")
    return found[0]


@router.post("/{project_id}/insights", response_model=Project, response_model_by_alias=True)
def insights(
    project_id: str,
    tasks: BackgroundTasks,
    screenshot: Annotated[UploadFile | None, File(description="TikTok Studio screenshot")] = None,
    variant_id: Annotated[str | None, Form()] = None,
    sample: Annotated[bool, Form(description="use data/samples/studio.png")] = False,
) -> Project:
    """Start the feedback loop in the background. The result is the last entry of
    project.insights, and the corrected variant is appended to project.variants."""
    p = get_or_404(project_id)
    ensure_idle(p)
    if p.analysis is None:
        raise HTTPException(409, "analyze the project first")

    is_clip_ref = bool(variant_id and variant_id.startswith("clip:"))
    if is_clip_ref:
        clip_id = variant_id.removeprefix("clip:")
        if all(c.id != clip_id for c in p.clips):
            raise HTTPException(404, f"clip {clip_id} not found")
    else:
        if not p.variants:
            raise HTTPException(409, "render variants first or select an initial clip")
        if variant_id and all(v.id != variant_id for v in p.variants):
            raise HTTPException(404, f"variant {variant_id} not found")

    if screenshot is not None:
        name = (screenshot.filename or "").lower()
        if not any(name.endswith(ext) for ext in IMAGE_EXTS):
            allowed = ", ".join(sorted(IMAGE_EXTS))
            raise HTTPException(400, f"screenshot must be an image: {allowed}")
        path = save_upload(screenshot, storage.project_dir(project_id) / "insights")
    elif sample:
        path = sample_screenshot()
    else:
        raise HTTPException(400, "upload a screenshot or set sample=true")

    p.status, p.error = "rendering", None
    storage.save(p)
    tasks.add_task(_run, pipeline.insights, project_id, path, variant_id)
    return p
