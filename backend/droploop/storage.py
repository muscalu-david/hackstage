"""Project state on disk: data/projects/<id>/{input,cache,output}/ + project.json.

project.json is the single source of truth the UI polls. Writes are atomic (temp file +
rename) so a poll never reads half a file while a background job is saving.
"""

import logging
import re
import shutil
from pathlib import Path
from urllib.parse import quote

from droploop.config import PROJECTS_DIR
from droploop.models import Project

log = logging.getLogger(__name__)

_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def project_dir(project_id: str) -> Path:
    if not _ID.match(project_id):  # ids end up in paths and URLs
        raise ValueError(f"invalid project id: {project_id!r}")
    return PROJECTS_DIR / project_id


def input_dir(project_id: str) -> Path:
    return project_dir(project_id) / "input"


def clips_dir(project_id: str) -> Path:
    return input_dir(project_id) / "clips"


def cache_dir(project_id: str) -> Path:
    return project_dir(project_id) / "cache"


def output_dir(project_id: str) -> Path:
    return project_dir(project_id) / "output"


def file_url(project_id: str, rel_path: str) -> str:
    """Browser URL of a file inside the project folder (served by the API under /files)."""
    return f"/files/{quote(project_id, safe='')}/{quote(rel_path, safe='/')}"


def exists(project_id: str) -> bool:
    return (project_dir(project_id) / "project.json").exists()


def list_ids() -> list[str]:
    """All valid project ids on disk, newest modified first."""
    if not PROJECTS_DIR.exists():
        return []
    found: list[tuple[float, str]] = []
    for entry in PROJECTS_DIR.iterdir():
        if not entry.is_dir() or not _ID.match(entry.name):
            continue
        meta = entry / "project.json"
        if meta.is_file():
            found.append((meta.stat().st_mtime, entry.name))
    found.sort(reverse=True)
    return [pid for _, pid in found]


def delete(project_id: str) -> None:
    """Remove a project folder from disk (Windows/OneDrive safe)."""
    folder = project_dir(project_id)
    if not folder.exists():
        return
    # Remove project.json first so list_ids() drops it immediately even if a media handle is busy.
    meta = folder / "project.json"
    meta.unlink(missing_ok=True)
    shutil.rmtree(folder, ignore_errors=True)


def load(project_id: str) -> Project:
    path = project_dir(project_id) / "project.json"
    if not path.exists():
        raise FileNotFoundError(f"project {project_id} not found")
    return Project.model_validate_json(path.read_text(encoding="utf-8"))


def save(project: Project) -> Project:
    folder = project_dir(project.id)
    folder.mkdir(parents=True, exist_ok=True)
    tmp = folder / "project.json.tmp"
    tmp.write_text(project.model_dump_json(by_alias=True, indent=2), encoding="utf-8")
    tmp.replace(folder / "project.json")
    return project


def create(project_id: str, title: str = "") -> Project:
    """Empty project with its folders. Overwrites nothing: fails if it already exists."""
    if exists(project_id):
        raise FileExistsError(f"project {project_id} already exists")
    for d in (clips_dir(project_id), cache_dir(project_id), output_dir(project_id)):
        d.mkdir(parents=True, exist_ok=True)
    return save(Project(id=project_id, title=title))


def import_file(src: Path, dest_dir: Path) -> Path:
    """Copy a file into the project (hard link when possible: clips can be GBs)."""
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / src.name
    if dest.exists():
        return dest
    try:
        dest.hardlink_to(src)
    except OSError:
        shutil.copy2(src, dest)
    return dest
