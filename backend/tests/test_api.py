"""HTTP API on synthetic media. Background tasks run right after each response in TestClient."""

import io
import subprocess
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

from droploop import storage
from droploop.api.main import app
from droploop.config import SAMPLE_RATE as SR
from tests.conftest import synth_song

pytestmark = pytest.mark.slow


@pytest.fixture
def api(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(storage, "PROJECTS_DIR", tmp_path / "projects")
    return TestClient(app)


def _media(folder: Path) -> tuple[bytes, bytes]:
    song = synth_song()
    sf.write(folder / "master.wav", song, SR)
    live = song[24 * SR : 40 * SR] + np.random.default_rng(0).normal(0, 0.05, 16 * SR)
    sf.write(folder / "live.wav", live, SR)
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1280x720:rate=30:d=16",
         "-i", str(folder / "live.wav"), "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p",
         "-c:a", "aac", str(folder / "stage.mp4")],
        check=True,
    )  # fmt: skip
    return (folder / "master.wav").read_bytes(), (folder / "stage.mp4").read_bytes()


def test_upload_analyze_render_and_serve(api: TestClient, tmp_path: Path) -> None:
    master, clip = _media(tmp_path)
    r = api.post(
        "/api/projects",
        data={"title": "Test", "project_id": "demo"},
        files=[("master", ("master.wav", master, "audio/wav")),
               ("clips", ("stage.mp4", clip, "video/mp4")),
               ("clips", ("notes.txt", b"x", "text/plain"))],
    )  # fmt: skip
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["id"] == "demo" and body["status"] == "created"
    assert [c["name"] for c in body["clips"]] == ["stage.mp4"]  # the .txt was dropped
    assert body["clips"][0]["url"] == "/files/demo/input/clips/stage.mp4"

    r = api.post("/api/projects/demo/analyze", json={"use_llm": False, "use_lyrics": False})
    assert r.status_code == 200 and r.json()["status"] == "analyzing"
    p = api.get("/api/projects/demo").json()
    assert p["status"] == "analyzed", p["error"]
    assert p["clips"][0]["lipSync"] is True  # camelCase JSON, as types.js documents

    r = api.post("/api/projects/demo/render", json={"count": 2, "langs": ["ro"], "use_llm": False})
    assert r.status_code == 200
    p = api.get("/api/projects/demo").json()
    assert p["status"] == "done", p["error"]
    url = p["variants"][0]["outputUrl"]
    video = api.get(url, headers={"Range": "bytes=0-99"})
    assert video.status_code == 206 and len(video.content) == 100  # seekable


def test_errors(api: TestClient) -> None:
    assert api.get("/api/projects/nope").status_code == 404
    assert api.get("/api/projects/..%2F..%2Fetc").status_code == 404
    r = api.post(
        "/api/projects",
        files=[
            ("master", ("m.txt", io.BytesIO(b"x"), "text/plain")),
            ("clips", ("c.mp4", io.BytesIO(b"x"), "video/mp4")),
        ],
    )
    assert r.status_code == 400
    storage.create("p1")
    assert api.post("/api/projects/p1/render").status_code == 409  # not analysed yet
    assert api.get("/files/p1/project.json").status_code == 404
    assert api.get("/files/p1/../../secret.txt").status_code == 404
