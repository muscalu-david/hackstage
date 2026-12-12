# AI Usage & Libraries — DropLoop (HACKSTAGE 2026)

Compliance log per Art. 5.2 (models, AI tools, and libraries added during the hackathon).

## AI Models & Services

| Tool / Model | Provider | Used For |
|---|---|---|
| `gemini-2.5-flash` (Google AI Studio API) | Google | Raw clip classification from keyframes (`live_stage` / `crowd` / `backstage`), hook candidate selection, localized UGC text overlays (RO/EN/ES/TR — text only, no voice/face cloning), TikTok Studio screenshot metric extraction, and retention diagnosis. |
| Antigravity (AI coding assistant) | Google DeepMind | Assisted with frontend UI implementation, backend scaffolding, and Gemini client integration. |

## Libraries & Frameworks

| Library | Scope | Used For |
|---|---|---|
| `google-genai` | Backend (`backend/droploop/llm/client.py`) | Official Python SDK for Google AI Studio / Gemini structured JSON & multimodal vision calls. |
| `fastapi`, `uvicorn`, `python-multipart` | Backend (`backend/droploop/api/`) | Local REST API, multipart upload handling, background tasks, and static file serving. |
| `pydantic`, `pydantic-settings` | Backend (`models.py`, `config.py`) | Shared data contracts, structured LLM output validation, and `.env` configuration. |
| `pillow` | Backend (`llm/client.py`, `edit/captions.py`) | Downscaling keyframes/screenshots to ≤1568px and rendering PNG text overlays. |
| `numpy`, `scipy`, `typer` | Backend | Audio signal processing helpers and CLI (`droploop`). |
| `react`, `react-dom`, `vite` | Frontend (`frontend/`) | Dark-mode single-page web studio UI with 9:16 video comparison and timeline preview. |

## Safety & Competition Rules Compliance
- No synthetic voice, face, or likeness generation (real footage + studio master audio + text overlays only).
- All exported and previewed edits include the `AI-assisted edit` disclosure label.
- No personal data or API keys are committed to the repository (`backend/.env` is gitignored).
