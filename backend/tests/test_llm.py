"""LLM layer: key handling, hook choice with a fake answer, and (marked llm) a live check."""

import pytest

from droploop import config
from droploop.edit import captions
from droploop.edit.captions import HookChoice, select_best_hook
from droploop.llm.client import LLMError, verify_connection
from droploop.models import Analysis, Hook


def _analysis() -> Analysis:
    hooks = [
        Hook(id="h1", start=10, end=25, score=0.9, reason="energie mare"),
        Hook(id="h2", start=60, end=75, score=0.8, reason="refren repetat"),
    ]
    return Analysis(duration=120, bpm=120, beats=[], downbeats=[], peaks=[], hooks=hooks)


def test_gemini_key_is_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "not-a-real-key")
    key = config.gemini_api_key()
    assert key.get_secret_value() == "not-a-real-key"
    assert "not-a-real-key" not in repr(key) and "not-a-real-key" not in str(key)


def test_select_best_hook_moves_choice_first(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(captions, "ask", lambda *a, **k: HookChoice(hook_id="h2", reason="x"))
    hooks = select_best_hook(_analysis()).hooks
    assert [h.id for h in hooks] == ["h2", "h1"]
    assert hooks[0].reason.endswith("; x")


def test_select_best_hook_falls_back(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail(*a: object, **k: object) -> HookChoice:
        raise LLMError("offline")

    monkeypatch.setattr(captions, "ask", fail)
    assert [h.id for h in select_best_hook(_analysis()).hooks] == ["h1", "h2"]
    monkeypatch.setattr(captions, "ask", lambda *a, **k: HookChoice(hook_id="zz", reason="?"))
    assert [h.id for h in select_best_hook(_analysis()).hooks] == ["h1", "h2"]


@pytest.mark.llm
def test_live_connection() -> None:
    """Real request with the key from backend/.env. Costs a fraction of a cent."""
    assert verify_connection().endswith("ok")
