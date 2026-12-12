"""FastAPI app. Run from backend/:
    py -3.13 -m uvicorn droploop.api.main:app --reload --port 8000

The Vite dev server proxies /api and /files here. Long jobs run as BackgroundTasks; the UI
polls GET /api/projects/{id} every 2s and reads status/progress from project.json.
"""

import logging

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse

from droploop import storage
from droploop.api import routes_insights, routes_projects, routes_render

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s: %(message)s")

app = FastAPI(title="DropLoop")
app.include_router(routes_projects.router)
app.include_router(routes_render.router)
app.include_router(routes_insights.router)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


_MEDIA_TYPES = {
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".mp3": "audio/mpeg",
    ".mpeg": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
}


@app.api_route("/files/{project_id}/{path:path}", methods=["GET", "HEAD"])
def project_file(project_id: str, path: str) -> FileResponse:
    """Media of a project (master, clips, rendered videos). Supports range requests, so the
    browser can seek in videos."""
    try:
        root = storage.project_dir(project_id).resolve()
    except ValueError as e:
        raise HTTPException(404) from e
    target = (root / path).resolve()
    if not target.is_relative_to(root) or not target.is_file() or target.name == "project.json":
        raise HTTPException(404)
    media_type = _MEDIA_TYPES.get(target.suffix.lower())
    return FileResponse(target, media_type=media_type, headers={"Accept-Ranges": "bytes"})
