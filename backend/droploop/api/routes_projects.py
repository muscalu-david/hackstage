"""Create, read and analyse projects."""

import logging
import shutil
import uuid
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from droploop import pipeline, storage
from droploop.config import SAMPLES_DIR
from droploop.ingest.probe import VIDEO_EXTS
from droploop.models import CAMEL, Project

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/projects", tags=["projects"])

AUDIO_EXTS = {
    ".wav",
    ".mp3",
    ".mpeg",
    ".mpga",
    ".flac",
    ".m4a",
    ".aac",
    ".ogg",
    ".opus",
    ".aif",
    ".aiff",
}  # fmt: skip  (.mpeg: WhatsApp audio exports are mp3 with that name)


def get_or_404(project_id: str) -> Project:
    try:
        return storage.load(project_id)
    except (FileNotFoundError, ValueError) as e:
        raise HTTPException(404, f"project {project_id} not found") from e


def ensure_idle(p: Project) -> None:
    if p.status in ("analyzing", "rendering"):
        raise HTTPException(409, f"project is busy ({p.status})")


def save_upload(upload: UploadFile, dest_dir: Path) -> Path:
    """Write an upload into the project. Only the file name is kept (no paths)."""
    name = Path(upload.filename or "").name
    if not name:
        raise HTTPException(400, "file without a name")
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / name
    with dest.open("wb") as f:
        shutil.copyfileobj(upload.file, f)
    return dest


def sample_files() -> tuple[Path, list[Path]]:
    """Find sample audio master and video clips recursively in data/samples/."""
    all_files = sorted(p for p in SAMPLES_DIR.rglob("*") if p.is_file())
    masters = [p for p in all_files if p.suffix.lower() in AUDIO_EXTS]
    clips = [p for p in all_files if p.suffix.lower() in VIDEO_EXTS]
    if not masters or not clips:
        raise HTTPException(
            400,
            "data/samples/ needs an audio master and video clips (in Video/ or clips/)",
        )
    return masters[0], clips


@router.post("", response_model=Project, response_model_by_alias=True)
def create_project(
    master: Annotated[UploadFile | None, File(description="studio master (audio)")] = None,
    clips: Annotated[list[UploadFile] | None, File(description="raw clips (video)")] = None,
    sample: Annotated[bool, Form(description="use data/samples/ instead of uploads")] = False,
    title: Annotated[str, Form()] = "",
    project_id: Annotated[str | None, Form()] = None,
    replace: Annotated[bool, Form(description="update existing project_id in place")] = False,
) -> Project:
    """Upload the master and the clips (or `sample=true`). Then call /analyze."""
    pid = project_id or uuid.uuid4().hex[:8]
    if replace and project_id and storage.exists(pid):
        existing = storage.load(pid)
        ensure_idle(existing)
        if not title:
            title = existing.title
        storage.delete(pid)

    if sample:
        sample_master, sample_clips = sample_files()
        try:
            return pipeline.create_project(pid, sample_master, sample_clips, title)
        except FileExistsError as e:
            raise HTTPException(409, str(e)) from e

    if master is None or Path(master.filename or "").suffix.lower() not in AUDIO_EXTS:
        raise HTTPException(400, f"master must be audio: {', '.join(sorted(AUDIO_EXTS))}")
    videos = [c for c in clips or [] if Path(c.filename or "").suffix.lower() in VIDEO_EXTS]
    if not videos:
        raise HTTPException(400, "upload at least one video clip")
    try:
        p = storage.create(pid, title)
    except FileExistsError as e:
        raise HTTPException(409, str(e)) from e
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    try:
        master_path = save_upload(master, storage.input_dir(pid))
        for c in videos:
            save_upload(c, storage.clips_dir(pid))
        return pipeline.register_inputs(p, master_path.name)
    except Exception:
        storage.delete(pid)
        raise


class ProjectSummary(BaseModel):
    model_config = CAMEL
    id: str
    title: str
    status: str
    saved_at: float
    master_name: str = ""
    clip_count: int = 0
    variant_count: int = 0
    has_analysis: bool = False
    bpm: float | None = None
    duration: float | None = None


class RenameRequest(BaseModel):
    title: str


@router.get("", response_model=list[ProjectSummary], response_model_by_alias=True)
def list_projects() -> list[ProjectSummary]:
    """List all saved projects on disk (data/projects/*/project.json), newest first."""
    summaries: list[ProjectSummary] = []
    for pid in storage.list_ids():
        try:
            p = storage.load(pid)
            mtime_ms = (storage.project_dir(pid) / "project.json").stat().st_mtime * 1000
        except Exception:
            log.warning("skipping unreadable project %s", pid)
            continue
        if p.master is None and not p.clips and p.analysis is None and not p.variants:
            continue
        master_name = p.master.name if p.master else ""
        summaries.append(
            ProjectSummary(
                id=p.id,
                title=p.title or master_name or p.id,
                status=p.status,
                saved_at=mtime_ms,
                master_name=master_name,
                clip_count=len(p.clips),
                variant_count=len(p.variants),
                has_analysis=p.analysis is not None,
                bpm=round(p.analysis.bpm) if p.analysis else None,
                duration=p.analysis.duration if p.analysis else None,
            )
        )
    return summaries


@router.get("/{project_id}", response_model=Project, response_model_by_alias=True)
def get_project(project_id: str) -> Project:
    return get_or_404(project_id)


@router.patch("/{project_id}", response_model=Project, response_model_by_alias=True)
def rename_project(project_id: str, body: RenameRequest) -> Project:
    p = get_or_404(project_id)
    p.title = body.title.strip()
    return storage.save(p)


@router.delete("/{project_id}", status_code=204)
def delete_project(project_id: str) -> None:
    get_or_404(project_id)
    storage.delete(project_id)


class AnalyzeRequest(BaseModel):
    use_llm: bool = True
    use_lyrics: bool = True


def _run(fn, *args, **kwargs) -> None:  # noqa: ANN001 - background wrapper
    try:
        fn(*args, **kwargs)
    except Exception:  # already recorded in project.json by the pipeline
        log.exception("background job failed")


@router.post("/{project_id}/analyze", response_model=Project, response_model_by_alias=True)
def analyze(project_id: str, tasks: BackgroundTasks, body: AnalyzeRequest | None = None) -> Project:
    """Start the analysis in the background. Poll GET /api/projects/{id}."""
    p = get_or_404(project_id)
    ensure_idle(p)
    body = body or AnalyzeRequest()
    p.status, p.error = "analyzing", None
    storage.save(p)
    tasks.add_task(_run, pipeline.analyze, project_id, body.use_llm, body.use_lyrics)
    return p
