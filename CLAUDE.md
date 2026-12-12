# DropLoop

Hackathon project (HACKSTAGE, 12–13 Dec 2026, ~12h build). Input: an artist's studio master + raw live/crowd/backstage clips. Output: beat-synced 9:16 TikTok variants with studio audio, plus a feedback loop that reads TikTok Studio screenshots and generates improved variants. Plan, roles and timeline: @PLAN.md

## Working mode

- **Speed over polish.** Make the smallest change that works end to end. No new abstractions, base classes or config layers unless asked.
- **Priority order:** (1) master+clips → hook → aligned 9:16 mp4. (2) raw-vs-output compare view. (3) variants + localized text. (4) screenshot insights. If a task would delay (1), say so before starting.
- **Ask before adding a dependency.** Use the stack below.
- **Module ownership by role** (see PLAN.md). Change another module's code only if the task needs it, and say so.
- **Keep `main` green.** Mock data is fine when a dependency module isn't ready: put fakes in `tests/fakes.py`, never inside production modules.

## Commands

Shell is PowerShell on Windows. Run from the repo root:

```powershell
uv run --directory backend pytest -q                 # fast tests: no network, no API, <10s
uv run --directory backend pytest -q -m slow         # ffmpeg / real media
uv run --directory backend pytest -q -m llm          # real Claude calls; costs money, run only when asked
uv run --directory backend ruff check . --fix
uv run --directory backend ruff format .
npm --prefix frontend run build                      # vite build (catches import/syntax errors)
npm --prefix frontend run lint

uv run --directory backend uvicorn droploop.api.main:app --reload --port 8000
npm --prefix frontend run dev                        # :5173, proxies /api and /files to :8000

uv run --directory backend droploop analyze  --master ../data/samples/master.wav --clips ../data/samples/clips --project demo
uv run --directory backend droploop render   --project demo --variants 5 --lang ro,en,es
uv run --directory backend droploop insights --project demo --screenshot ../data/samples/studio.png
```

## Done means verified

1. `ruff check` + `pytest -q` pass. For frontend changes, `npm --prefix frontend run build` passes too.
2. Pipeline changes (`audio/`, `edit/`, `render/`): run the CLI on `demo` and confirm an mp4 appears in `data/projects/demo/output/`. Check it with `ffprobe` (1080x1920, duration ≈ hook length, audio stream present).
3. Report what you ran and what you saw. If you could not run something (missing sample data, no ffmpeg), say so explicitly.

## Hard rules (competition rules: breaking them disqualifies us)

- Never generate or clone a real person's voice, face or likeness. "Localization" means text overlays only.
- Every exported video carries an "AI-assisted edit" label (caption metadata + small overlay).
- Media comes only from `data/samples/` (organizer-provided). Never download music or footage from the web.
- No real personal data in prompts or test fixtures.
- When you add a library, model or AI tool, append it to `docs/AI_USAGE.md` (name, what for).
- Never commit `data/`, `.env`, media files or model weights.

## Where things go

| Need | File |
|---|---|
| Shared data types | `backend/droploop/models.py` (Pydantic v2) is the source of truth. `frontend/src/types.js` mirrors it as JSDoc `@typedef`s only (no runtime code). **Update both in the same change.** |
| Settings, paths, constants | `backend/droploop/config.py` (pydantic-settings, reads `backend/.env`) |
| Read/write project state | `backend/droploop/storage.py` → `data/projects/<id>/{input,cache,output}/` + `project.json` |
| Orchestration | `backend/droploop/pipeline.py`. CLI (`cli.py`, typer) and API (`api/`) both call it, never duplicate logic. |
| Media probing, audio extraction, clip-type classification | `ingest/` |
| Beats, hook detection, lyrics, clip→master alignment | `audio/` (**pure functions**: arrays in, models out, no file I/O) |
| Shot planning, variants, captions/localization, 9:16 reframe | `edit/` (pure, except `captions.py` which calls `llm/`) |
| ffmpeg | `render/ffmpeg.py` only: `subprocess.run([...], check=True)`, list args, never `shell=True` |
| Screenshot → metrics → diagnosis | `insights/` |
| Anthropic API | `llm/client.py` only. Prompts live in `llm/prompts.py`. |
| HTTP calls from UI | `frontend/src/api/client.js` only |

## Domain conventions

- **Time:** `float` seconds on the **master** timeline. A clip mapping is always `(clip_start, master_start, duration)`.
- **Alignment is local, per shot** (1–2 beats), via chroma CENS + `librosa.sequence.dtw(subseq=True)`. Never stretch one alignment across 15s: live tempo drifts. Clips with `confidence < ALIGN_MIN_CONFIDENCE` become B-roll (no lip-sync).
- **Audio** is resampled to mono 22050 Hz before analysis. Output audio is always the studio master, never the clip audio.
- **Expensive steps are cached** in `data/projects/<id>/cache/`, keyed by the source file hash. Check the cache before recomputing.
- **Long jobs** (analyze, render) run in FastAPI `BackgroundTasks`. Status goes into `project.json`; the UI polls every 2s. No DB, no queue.
- **Render:** H.264 + AAC, 1080x1920 for export, 720x1280 `-preset veryfast` for previews.

## Code conventions

- Python 3.12, full type hints, Pydantic models across module boundaries (no loose dicts). `logging.getLogger(__name__)`, no `print`. ruff, line length 100.
- Tests: synthesize audio in fixtures (click tracks, a master slice with a time shift, a slight tempo change and added noise) instead of committing media. Mark ffmpeg tests `@pytest.mark.slow` and API tests `@pytest.mark.llm`.
- JavaScript only, no TypeScript (no `.ts`/`.tsx` files, no `tsconfig`). ES modules, functional components, one per file (`PascalCase.jsx`), Tailwind, dark UI, video always 9:16. Annotate API-facing functions with JSDoc types from `types.js`.
- Git: short imperative commits scoped by module (`align: add subsequence DTW`). Commit or push only when asked.

## Claude API (in `llm/client.py`)

Your training-data defaults for this API may be stale. Follow these:

- Model `claude-opus-5-5`. `thinking={"type": "adaptive"}`. Set `output_config.effort` explicitly: `low` for classification/captions, `medium` for diagnosis.
- These return 400 on this model: assistant prefill, `temperature`/`top_p`/`top_k`, `budget_tokens`, thinking `disabled`, forced `tool_choice`.
- JSON goes through structured outputs with Pydantic models (`client.messages.parse(...)`). Check the exact signature against the installed SDK before first use.
- Check `stop_reason` before reading `content` (`"refusal"` is possible). Enable the server-side fallback: beta `server-side-fallback-2026-07-01`, `fallbacks="default"`.
- Images (keyframes, screenshots) go as base64 `image` blocks, downscaled to ≤1568px on the long side.
- Auth comes from `ant auth login` or `ANTHROPIC_API_KEY` in `backend/.env`. Never hardcode or log keys.

## Bootstrap (12 Dec 10:00; delete this section afterwards)

The repo currently holds empty files only: competition rule, no code before the event. When asked to bootstrap:
- `backend/pyproject.toml` (uv): `fastapi`, `uvicorn[standard]`, `python-multipart`, `pydantic`, `pydantic-settings`, `anthropic`, `librosa`, `numpy`, `scipy`, `soundfile`, `faster-whisper`, `typer`; dev: `pytest`, `ruff`. Script `droploop = "droploop.cli:app"`. Pytest markers `slow`, `llm`, with `-m "not slow and not llm"` as the default addopts.
- `frontend/`: Vite `react` template (JavaScript) + Tailwind, `vite.config.js` proxying `/api` and `/files` → `http://localhost:8000`.
- `backend/.env.example` with `ANTHROPIC_API_KEY=`.
- `scripts/dev.ps1` starts backend and frontend in parallel.
