"""Orchestration. The CLI and the API both call these functions; no logic is duplicated.

Each step loads project.json, updates status/progress as it goes (the UI polls it) and saves.
Expensive results are cached in the project's cache/ folder by source-file hash.
"""

import logging
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import librosa
import numpy as np
from pydantic import TypeAdapter

from droploop import storage
from droploop.audio.align import align_clip, apply_alignments
from droploop.audio.align import features as align_features
from droploop.audio.beats import detect_beats, waveform_peaks
from droploop.audio.hooks import find_hooks
from droploop.audio.lyrics import transcribe
from droploop.config import SAMPLE_RATE
from droploop.edit.captions import generate_captions, refine_lyrics, select_best_hook
from droploop.edit.variants import (
    correct_variant,
    fit_hooks_to_footage,
    make_variants,
    multicam_hook,
)
from droploop.ingest.classify import classify_clip
from droploop.ingest.dedup import dedupe_angles
from droploop.ingest.extract_audio import extract_audio, file_hash
from droploop.ingest.obstruction import find_obstructions
from droploop.ingest.probe import probe, scan_clips
from droploop.insights.diagnose import diagnose
from droploop.insights.screenshot import read_metrics
from droploop.models import (
    Analysis,
    Clip,
    ClipAlignment,
    Hook,
    Insight,
    Project,
    ProjectStatus,
    Variant,
)
from droploop.render.ffmpeg import FFmpegCancelled
from droploop.render.renderer import render_variant

log = logging.getLogger(__name__)

_ALIGNMENTS = TypeAdapter(list[ClipAlignment])
_CANCEL_LOCK = threading.Lock()
_CANCEL_EVENTS: dict[str, threading.Event] = {}


def _cancel_event(project_id: str, reset: bool = False) -> threading.Event:
    with _CANCEL_LOCK:
        ev = _CANCEL_EVENTS.get(project_id)
        if ev is None:
            ev = threading.Event()
            _CANCEL_EVENTS[project_id] = ev
        elif reset:
            ev.clear()
        return ev


def request_cancel(project_id: str) -> None:
    """Signal any running render/analysis job for `project_id` to stop cleanly."""
    _cancel_event(project_id, reset=False).set()
    log.info("cancel requested for project %s", project_id)


def _check_cancel(cancel: threading.Event | None) -> None:
    if cancel is not None and cancel.is_set():
        raise FFmpegCancelled("job cancelled by user")


def _progress(p: Project, step: str, done: int = 0, total: int = 0) -> None:
    p.progress.step, p.progress.done, p.progress.total = step, done, total
    storage.save(p)


@contextmanager
def _job(project_id: str, running: ProjectStatus, finished: ProjectStatus) -> Iterator[Project]:
    """Load the project, mark it `running`, and on exit `finished`, cancelled, or 'error'."""
    p = storage.load(project_id)
    p.status, p.error = running, None
    storage.save(p)
    try:
        yield p
    except FFmpegCancelled:
        log.info("%s cancelled for project %s", running, project_id)
        p.status = "done" if p.variants else ("analyzed" if p.analysis else "created")
        p.error = None
        p.progress.step, p.progress.done, p.progress.total = "", 0, 0
        storage.save(p)
        return
    except Exception as e:
        log.exception("%s failed", running)
        p.status, p.error = "error", f"{type(e).__name__}: {e}"
        storage.save(p)
        raise
    p.status = finished
    p.progress.step = ""
    storage.save(p)


def create_project(project_id: str, master: Path, clips: list[Path], title: str = "") -> Project:
    """New project from files on disk (copied/linked into input/)."""
    p = storage.create(project_id, title)
    storage.import_file(master, storage.input_dir(project_id))
    for clip in clips:
        storage.import_file(clip, storage.clips_dir(project_id))
    return register_inputs(p, master.name)


def register_inputs(p: Project, master_name: str) -> Project:
    """Probe the files already in input/ and record them in the project."""
    folder = storage.project_dir(p.id)
    p.master = probe(storage.input_dir(p.id) / master_name, folder)
    p.master.url = storage.file_url(p.id, p.master.path)
    p.clips = scan_clips(storage.clips_dir(p.id), folder)
    for c in p.clips:
        c.url = storage.file_url(p.id, f"input/clips/{c.name}")
    return storage.save(p)


def _load_audio(src: Path, cache: Path) -> np.ndarray:
    wav = extract_audio(src, cache)
    return librosa.load(wav, sr=SAMPLE_RATE)[0] if wav else np.zeros(0, dtype=np.float32)


def _analyze_master(p: Project, use_lyrics: bool) -> tuple[Analysis, np.ndarray]:
    """Beats, hooks, waveform, lyrics and alignment features of the master (cached)."""
    folder, cache = storage.project_dir(p.id), storage.cache_dir(p.id)
    src = folder / p.master.path
    key = file_hash(src)
    cached = cache / f"analysis_{key}{'_lyrics' if use_lyrics else ''}.json"
    features = cache / f"alignfeat2_{key}.npy"
    if cached.exists() and features.exists():
        log.info("master analysis from cache")
        return Analysis.model_validate_json(cached.read_text("utf-8")), np.load(features)

    _progress(p, "master audio")
    y = _load_audio(src, cache)
    _progress(p, "beats")
    bpm, beats, downbeats = detect_beats(y, SAMPLE_RATE)
    _progress(p, "hooks")
    hooks = find_hooks(y, SAMPLE_RATE, beats, downbeats)
    lyrics, words = "", []
    if use_lyrics:
        _progress(p, "lyrics")
        lyrics, words = transcribe(y, SAMPLE_RATE)
    analysis = Analysis(
        duration=len(y) / SAMPLE_RATE, bpm=round(bpm, 2), beats=beats, downbeats=downbeats,
        peaks=waveform_peaks(y), hooks=hooks, lyrics=lyrics, words=words,
    )  # fmt: skip
    master_features = align_features(y, SAMPLE_RATE)
    cached.write_text(analysis.model_dump_json(by_alias=True), "utf-8")
    np.save(features, master_features)
    return analysis, master_features


def _align(p: Project, clip: Clip, master_key: str, features: np.ndarray, bpm: float) -> Clip:
    cache = storage.cache_dir(p.id)
    src = storage.project_dir(p.id) / clip.file.path
    cached = cache / f"align2_{file_hash(src)}_{master_key}.json"
    if cached.exists():
        alignments = _ALIGNMENTS.validate_json(cached.read_text("utf-8"))
    else:
        alignments = align_clip(_load_audio(src, cache), SAMPLE_RATE, features, bpm)
        cached.write_bytes(_ALIGNMENTS.dump_json(alignments, by_alias=True))
    return apply_alignments(clip, alignments)


def analyze(project_id: str, use_llm: bool = True, use_lyrics: bool = True) -> Project:
    """Master analysis + per-clip alignment (+ clip labels with the LLM)."""
    with _job(project_id, "analyzing", "analyzed") as p:
        if p.master is None:
            raise ValueError("project has no master track")
        analysis, features = _analyze_master(p, use_lyrics)
        folder = storage.project_dir(p.id)
        master_path = folder / p.master.path
        if use_llm and use_lyrics:
            _progress(p, "lyrics")
            analysis = refine_lyrics(
                analysis,
                master_path,
                title=p.title,
                master_name=p.master.name,
                use_llm=True,
            )
        if use_llm:
            _progress(p, "hooks")
            analysis = select_best_hook(analysis, p.title)
        p.analysis = analysis
        master_key = file_hash(master_path)

        ok = [i for i, c in enumerate(p.clips) if c.status == "ok"]
        for n, i in enumerate(ok, start=1):
            _progress(p, "align", n - 1, len(ok))
            clip = _align(p, p.clips[i], master_key, features, analysis.bpm)
            if use_llm:
                clip = classify_clip(clip, folder)
            clip = find_obstructions(clip, folder, use_llm)
            p.clips[i] = clip
        _progress(p, "align", len(ok), len(ok))
        # the UI opens on hooks[0]: make it the part of the song the clips actually filmed
        p.analysis = analysis.model_copy(update={"hooks": fit_hooks_to_footage(analysis, p.clips)})
        synced = sum(c.lip_sync for c in p.clips)
        log.info("%d/%d clips lip-synced", synced, len(ok))
    return p


def _render(
    p: Project,
    variant_index: int,
    export: bool,
    audio_mode: str = "studio",
    raw_audio_mix: float = 0.0,
    drop_at: float = 2.5,
    crossfade: float = 0.4,
    fade_direction: str = "raw_to_studio",
    cancel: threading.Event | None = None,
) -> None:
    v = p.variants[variant_index]
    folder = storage.project_dir(p.id)
    out = storage.output_dir(p.id) / f"{v.id}{'' if export else '_preview'}.mp4"
    render_variant(
        v,
        p.clips,
        folder / p.master.path,
        folder,
        out,
        export=export,
        audio_mode=audio_mode,
        raw_audio_mix=raw_audio_mix,
        drop_at=drop_at,
        crossfade=crossfade,
        fade_direction=fade_direction,
        cancel=cancel,
    )
    rel = out.relative_to(folder).as_posix()
    p.variants[variant_index] = v.model_copy(update={"output_url": storage.file_url(p.id, rel)})


def render(
    project_id: str,
    count: int = 5,
    langs: list[str] | None = None,
    export: bool = False,
    use_llm: bool = True,
    hook: Hook | None = None,
    lipsync_only: bool = False,
    vibe: str = "auto",
    context: str = "",
    audio_mode: str = "studio",
    raw_audio_mix: float = 0.0,
    clip_ids: list[str] | None = None,
    pace: str = "auto",
    multicam: bool = False,
    drop_at: float = 2.5,
    crossfade: float = 0.4,
    fade_direction: str = "raw_to_studio",
) -> Project:
    """Make `count` variants (captions in `langs`) and render each to mp4.
    `hook` (picked by hand) replaces the detected hooks."""
    langs = langs or ["ro", "en", "es"]
    cancel = _cancel_event(project_id, reset=True)
    with _job(project_id, "rendering", "done") as p:
        if p.analysis is None:
            raise ValueError("analyze the project before rendering")
        _check_cancel(cancel)
        active_clips = p.clips
        if clip_ids:
            wanted = set(clip_ids)
            filtered = [c for c in p.clips if c.id in wanted and c.status == "ok"]
            if filtered:
                active_clips = filtered
        folder = storage.project_dir(p.id)
        active_clips = dedupe_angles(active_clips, folder)
        _check_cancel(cancel)
        texts = None
        if use_llm:
            _progress(p, "captions")
            master_path = folder / p.master.path if p.master else None
            caption_hook = hook or (multicam_hook(p.analysis, active_clips) if multicam else None)
            texts = generate_captions(
                p.analysis,
                langs,
                title=p.title,
                count=max(count, 4),
                clips=active_clips,
                project_dir=folder,
                master_path=master_path,
                target_hook=caption_hook,
                vibe=vibe,
                context=context,
            )
            _check_cancel(cancel)
        p.variants = make_variants(
            p.analysis,
            active_clips,
            count,
            langs,
            texts,
            only_hook=hook,
            lipsync_only=lipsync_only,
            pace=pace,
            audio_mode=audio_mode,
            raw_audio_mix=raw_audio_mix,
            multicam=multicam,
            drop_at=drop_at,
            crossfade=crossfade,
            fade_direction=fade_direction,
        )
        p.insights = []
        for i in range(len(p.variants)):
            _check_cancel(cancel)
            _progress(p, "render", i, len(p.variants))
            _render(
                p,
                i,
                export,
                audio_mode=audio_mode,
                raw_audio_mix=raw_audio_mix,
                drop_at=drop_at,
                crossfade=crossfade,
                fade_direction=fade_direction,
                cancel=cancel,
            )
        _check_cancel(cancel)
        _progress(p, "render", len(p.variants), len(p.variants))
    return p


def insights(
    project_id: str, screenshot: Path, variant_id: str | None = None, export: bool = False
) -> Project:
    """Screenshot of a published variant -> metrics -> diagnosis -> corrected variant, rendered.

    `variant_id` defaults to the first variant. The result is appended to project.insights.
    """
    with _job(project_id, "rendering", "done") as p:
        if p.analysis is None:
            raise ValueError("analyze the project before running insights")
        if variant_id and variant_id.startswith("clip:"):
            clip_id = variant_id.removeprefix("clip:")
            clip = next((c for c in p.clips if c.id == clip_id), None)
            if clip is None:
                raise ValueError(f"clip {clip_id} not found")
            base_hook = (
                p.analysis.hooks[0]
                if p.analysis.hooks
                else Hook(
                    id="h1",
                    start=0.0,
                    end=min(15.0, p.analysis.duration),
                    score=0.5,
                    reason="",
                )
            )
            source = Variant(
                id=variant_id,
                name=clip.name,
                hook=base_hook,
                lang="ro",
                first_shot=clip.shot_scale or "wide",
                beats_per_shot=2,
                text="POV: ai prins refrenul ăsta live",
                params=f"clip inițial · {clip.name}",
                shots=[],
            )
        else:
            if not p.variants:
                raise ValueError("render variants before running insights")
            source = next((v for v in p.variants if v.id == variant_id), p.variants[0])
        _progress(p, "screenshot")
        metrics = read_metrics(screenshot)
        _progress(p, "diagnose")
        diagnosis = diagnose(metrics, source)
        new_id = f"v{len(p.variants) + 1}"
        p.variants.append(
            correct_variant(source, diagnosis.next, p.analysis.beats, p.clips, new_id)
        )
        _progress(p, "render", 0, 1)
        _render(p, len(p.variants) - 1, export)
        p.insights.append(
            Insight(variant_id=source.id, metrics=metrics, diagnosis=diagnosis, corrected_id=new_id)
        )
    return p
