"""Command line: the same steps as the UI, for testing and pre-rendering the demo.

Run from backend/:  py -3.13 -m droploop.cli analyze --master ... --clips ... --project demo
"""

import logging
from pathlib import Path
from typing import Annotated

import typer

from droploop import pipeline, storage
from droploop.ingest.probe import VIDEO_EXTS

app = typer.Typer(add_completion=False, help="DropLoop: concert footage -> TikTok variants")

Project = Annotated[str, typer.Option(help="project id, e.g. demo")]
Export = Annotated[bool, typer.Option(help="1080x1920 instead of the 720x1280 preview")]


@app.callback()
def _main(verbose: Annotated[bool, typer.Option("--verbose", "-v")] = False) -> None:
    logging.basicConfig(
        level=logging.DEBUG if verbose else logging.INFO,
        format="%(asctime)s %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )


@app.command()
def analyze(
    project: Project,
    master: Annotated[
        Path | None, typer.Option(exists=True, dir_okay=False, help="studio master")
    ] = None,
    clips: Annotated[
        Path | None, typer.Option(exists=True, file_okay=False, help="folder of clips")
    ] = None,
    title: Annotated[str, typer.Option(help="e.g. 'Artist - Song (Live)'")] = "",
    llm: Annotated[bool, typer.Option(help="label clips with the LLM")] = True,
    lyrics: Annotated[bool, typer.Option(help="transcribe lyrics with faster-whisper")] = True,
) -> None:
    """Import the master + clips (first time) and analyse them."""
    if not storage.exists(project):
        if master is None or clips is None:
            raise typer.BadParameter("a new project needs --master and --clips")
        files = sorted(p for p in clips.iterdir() if p.suffix.lower() in VIDEO_EXTS)
        pipeline.create_project(project, master, files, title)
    p = pipeline.analyze(project, use_llm=llm, use_lyrics=lyrics)
    typer.echo(f"\nTempo {p.analysis.bpm:.1f} BPM")
    for h in p.analysis.hooks:
        typer.echo(f"  {h.id} {h.start:6.1f}-{h.end:6.1f}s  score {h.score:.2f}  {h.reason}")
    for c in p.clips:
        sync = f"lip-sync {c.confidence:.2f}" if c.lip_sync else "B-roll"
        typer.echo(f"  {c.id} {c.name:30s} {c.status:5s} {sync:16s} {c.kind or ''}")


@app.command()
def render(
    project: Project,
    variants: Annotated[int, typer.Option(min=1, max=20)] = 5,
    lang: Annotated[str, typer.Option(help="comma-separated language codes")] = "ro,en,es",
    export: Export = False,
    llm: Annotated[bool, typer.Option(help="write captions with the LLM")] = True,
) -> None:
    """Make the variants and render them to data/projects/<id>/output/."""
    langs = [x.strip().lower() for x in lang.split(",") if x.strip()]
    p = pipeline.render(project, variants, langs, export=export, use_llm=llm)
    for v in p.variants:
        typer.echo(f"  {v.id} [{v.lang}] {v.params} | {v.text}")
    typer.echo(f"\n{len(p.variants)} videos in {storage.output_dir(project)}")


@app.command()
def insights(
    project: Project,
    screenshot: Annotated[Path, typer.Option(exists=True, dir_okay=False)],
    variant: Annotated[str | None, typer.Option(help="the variant the screenshot is for")] = None,
    export: Export = False,
) -> None:
    """TikTok Studio screenshot -> diagnosis -> corrected variant."""
    p = pipeline.insights(project, screenshot, variant, export)
    last = p.insights[-1]
    m = last.metrics
    typer.echo(f"Watch {m.avg_watch}s, completion {m.completion}%, lost in 2s {m.drop_at_2s}%")
    for problem in last.diagnosis.problems:
        typer.echo(f"  - {problem}")
    v = next(v for v in p.variants if v.id == last.corrected_id)
    typer.echo(f"New variant {v.id}: {v.params} | {v.text}\n  {v.output_url}")


if __name__ == "__main__":
    app()
