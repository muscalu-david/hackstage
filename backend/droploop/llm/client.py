"""The only module that calls an LLM API.

`ask()` sends a prompt (plus optional images) and returns a validated Pydantic object via
structured outputs. Provider: Gemini when GEMINI_API_KEY is set (env or backend/.env),
otherwise Claude; LLM_PROVIDER=gemini|anthropic forces one.

Every answer is cached on disk, keyed by everything that went into the request: re-running
the demo costs nothing and survives the API being down. Any failure raises LLMError, so
callers can fall back to non-LLM behaviour.
"""

import base64
import hashlib
import logging
import os
import tempfile
import time
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ValidationError

from droploop.config import LLM_CACHE_DIR, gemini_api_key, gemini_model
from droploop.render.ffmpeg import run_ffmpeg

log = logging.getLogger(__name__)

CLAUDE_MODEL = "claude-opus-5-5"
FALLBACK_BETA = "server-side-fallback-2026-07-01"  # re-run a refused request on another model
MAX_IMAGE_SIDE = 1568
MAX_TOKENS = 16000

Effort = Literal["low", "medium"]


class LLMError(RuntimeError):
    """The LLM could not give a usable answer (no key, network, refusal, bad output)."""


def provider() -> Literal["gemini", "anthropic"]:
    forced = os.environ.get("LLM_PROVIDER", "").strip().lower()
    if forced in ("gemini", "anthropic"):
        return forced  # type: ignore[return-value]
    return "gemini" if gemini_api_key().get_secret_value() else "anthropic"


def model_name() -> str:
    return gemini_model() if provider() == "gemini" else CLAUDE_MODEL


# --- clients (imported lazily: neither SDK is needed when the LLM is not used) -----------


@lru_cache(maxsize=1)
def _client():  # noqa: ANN202 - anthropic.Anthropic
    import anthropic

    # credentials: ANTHROPIC_API_KEY (env or backend/.env) or an `ant auth login` profile
    return anthropic.Anthropic()


@lru_cache(maxsize=1)
def _gemini():  # noqa: ANN202 - google.genai.Client
    from google import genai

    key = gemini_api_key().get_secret_value()
    if not key:
        raise LLMError("no Gemini key: put GEMINI_API_KEY=... in backend/.env")
    return genai.Client(api_key=key)


# --- shared helpers ----------------------------------------------------------------------


def _png(path: Path) -> bytes:
    """`path` as PNG bytes, downscaled so the long side is <= MAX_IMAGE_SIDE."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "img.png"
        side = MAX_IMAGE_SIDE
        scale = f"scale=w='if(gte(iw,ih),min({side},iw),-2)':h='if(gte(iw,ih),-2,min({side},ih))'"
        run_ffmpeg(["-i", str(path), "-vf", scale, "-frames:v", "1", str(out)])
        return out.read_bytes()


def _mp3(path: Path, max_seconds: float | None = None) -> bytes:
    """`path` as lightweight mono 24kHz MP3 bytes for multimodal LLM audio input."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "audio.mp3"
        args = ["-i", str(path), "-vn", "-ac", "1", "-ar", "24000", "-b:a", "48k"]
        if max_seconds is not None and max_seconds > 0:
            args += ["-t", f"{max_seconds:.2f}"]
        args += ["-f", "mp3", str(out)]
        run_ffmpeg(args)
        return out.read_bytes()


def _cache_key(*parts: str | bytes) -> str:
    h = hashlib.sha256()
    for p in parts:
        h.update(p if isinstance(p, bytes) else p.encode("utf-8"))
        h.update(b"\x00")
    return h.hexdigest()[:24]


def ask[T: BaseModel](
    schema: type[T],
    prompt: str,
    system: str,
    images: list[Path] | None = None,
    audio: Path | None = None,
    effort: Effort = "low",
    use_cache: bool = True,
) -> T:
    """One structured request to the configured LLM. Raises LLMError on any failure."""
    try:
        pngs = [_png(p) for p in images or []]
    except Exception as e:  # unreadable image
        raise LLMError(f"cannot read image: {e}") from e

    audio_bytes: bytes | None = None
    if audio is not None:
        try:
            audio_bytes = _mp3(audio)
        except Exception as e:
            log.warning("cannot encode audio %s for LLM (%s); continuing without audio", audio, e)

    which, model = provider(), model_name()
    key_parts: list[str | bytes] = [
        which,
        model,
        effort,
        system,
        prompt,
        schema.__name__,
        *pngs,
    ]
    if audio_bytes is not None:
        key_parts.append(audio_bytes)
    key = _cache_key(*key_parts)
    cached = LLM_CACHE_DIR / f"{schema.__name__}_{key}.json"
    if use_cache and cached.exists():
        log.info("llm cache hit %s", cached.name)
        return schema.model_validate_json(cached.read_text(encoding="utf-8"))

    if which == "gemini":
        result = _ask_gemini(schema, prompt, system, pngs, model, audio_bytes=audio_bytes)
    else:
        result = _ask_claude(schema, prompt, system, pngs, effort)

    LLM_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cached.write_text(result.model_dump_json(), encoding="utf-8")
    return result


# --- Gemini --------------------------------------------------------------------------------


def _ask_gemini[T: BaseModel](
    schema: type[T],
    prompt: str,
    system: str,
    pngs: list[bytes],
    model: str,
    audio_bytes: bytes | None = None,
) -> T:
    try:
        from google.genai import errors, types
    except ImportError as e:
        raise LLMError("the google-genai package is not installed") from e

    contents: list = [types.Part.from_bytes(data=b, mime_type="image/png") for b in pngs]
    if audio_bytes is not None:
        contents.append(types.Part.from_bytes(data=audio_bytes, mime_type="audio/mpeg"))
    contents.append(prompt)
    cfg = types.GenerateContentConfig(
        system_instruction=system,
        response_mime_type="application/json",
        response_json_schema=schema.model_json_schema(),
        max_output_tokens=MAX_TOKENS,
        # no tools are passed; this also silences the "AFC is enabled" log line
        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
    )
    response = None
    for attempt in range(3):
        try:
            response = _gemini().models.generate_content(
                model=model,
                contents=contents,
                config=cfg,
            )
            break
        except errors.ClientError as e:  # 4xx: bad key, unknown model, bad request
            raise LLMError(f"Gemini rejected the request ({e.code}): {e.message}") from e
        except errors.ServerError as e:
            if attempt < 2:
                wait = 1.0 * (attempt + 1)
                log.warning("Gemini %s on attempt %d, retrying in %.1fs", e.code, attempt + 1, wait)
                time.sleep(wait)
                continue
            raise LLMError(f"Gemini server error ({e.code}): {e.message}") from e
        except errors.APIError as e:
            raise LLMError(f"Gemini API error: {e}") from e
        except LLMError:
            raise
        except Exception as e:  # network errors surface as httpx exceptions
            raise LLMError(f"cannot reach Gemini: {type(e).__name__}: {e}") from e
    assert response is not None

    blocked = response.prompt_feedback and response.prompt_feedback.block_reason
    if blocked:
        raise LLMError(f"Gemini blocked the request: {blocked}")
    text = response.text
    if not text:
        reason = response.candidates[0].finish_reason if response.candidates else None
        raise LLMError(f"Gemini returned no answer (finish reason: {reason})")
    try:
        result = schema.model_validate_json(text)
    except ValidationError as e:
        raise LLMError(f"Gemini answer does not match {schema.__name__}: {e}") from e
    usage = response.usage_metadata
    if usage:
        log.info(
            "gemini %s: %s in / %s out tokens",
            schema.__name__,
            usage.prompt_token_count,
            usage.candidates_token_count,
        )
    return result


# --- Claude --------------------------------------------------------------------------------


def _ask_claude[T: BaseModel](
    schema: type[T], prompt: str, system: str, pngs: list[bytes], effort: Effort
) -> T:
    blocks: list[dict] = [
        {
            "type": "image",
            "source": {
                "type": "base64",
                "media_type": "image/png",
                "data": base64.standard_b64encode(b).decode("ascii"),
            },
        }
        for b in pngs
    ]
    blocks.append({"type": "text", "text": prompt})
    try:
        import anthropic
    except ImportError as e:
        raise LLMError("the anthropic package is not installed") from e

    try:
        response = _client().beta.messages.parse(
            model=CLAUDE_MODEL,
            max_tokens=MAX_TOKENS,
            system=system,
            thinking={"type": "adaptive"},
            output_config={"effort": effort},
            output_format=schema,
            betas=[FALLBACK_BETA],
            fallbacks="default",
            messages=[{"role": "user", "content": blocks}],
        )
    except anthropic.AuthenticationError as e:
        raise LLMError("no valid credentials: ant auth login, or ANTHROPIC_API_KEY") from e
    except anthropic.RateLimitError as e:
        raise LLMError("rate limited by the Anthropic API") from e
    except anthropic.APIStatusError as e:
        raise LLMError(f"Anthropic API error {e.status_code}: {e.message}") from e
    except anthropic.APIConnectionError as e:
        raise LLMError("cannot reach the Anthropic API") from e
    except anthropic.AnthropicError as e:
        raise LLMError(str(e)) from e
    except LLMError:
        raise
    except TypeError as e:  # the SDK found no credentials at all
        if "authentication" not in str(e):
            raise
        raise LLMError("no LLM key: put GEMINI_API_KEY=... in backend/.env") from e
    except Exception as e:
        log.exception("unexpected error calling Claude")
        raise LLMError(f"{type(e).__name__}: {e}") from e

    if response.stop_reason == "refusal":
        category = response.stop_details.category if response.stop_details else None
        raise LLMError(f"request refused (category: {category})")
    if response.stop_reason == "max_tokens":
        raise LLMError("answer cut off at max_tokens")
    if response.parsed_output is None:
        raise LLMError("no structured output in the answer")
    log.info(
        "claude %s: %d in / %d out tokens",
        schema.__name__,
        response.usage.input_tokens,
        response.usage.output_tokens,
    )
    return response.parsed_output


# --- health check --------------------------------------------------------------------------


class _Pong(BaseModel):
    reply: str


def verify_connection() -> str:
    """One tiny real request (no cache) to check the key and the model. Raises LLMError."""
    answer = ask(
        _Pong,
        'Reply with reply="ok".',
        system="You are a connectivity check.",
        use_cache=False,
    )
    return f"{provider()}/{model_name()}: {answer.reply}"
