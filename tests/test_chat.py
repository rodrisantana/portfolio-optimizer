import io
import json
import urllib.error

import pytest
from fastapi.testclient import TestClient

from api.index import app
from portfolio_optimizer import chat

client = TestClient(app)
Q = {"messages": [{"role": "user", "content": "¿Qué es un fondo indexado?"}], "page": "/optimizar"}


@pytest.fixture
def fresh(monkeypatch):
    monkeypatch.setattr(chat, "LIMITER", chat.Limiter(3, 5))
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    calls = []

    def fake_post(url, body, key):
        calls.append((url, body, key))
        return {"candidates": [{"content": {"parts": [{"text": "pensando", "thought": True},
                                                      {"text": "Un fondo que copia un índice."}]}}]}

    monkeypatch.setattr(chat, "_post", fake_post)
    return calls


def test_disabled_without_key(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    assert client.get("/api/chat/status").json()["enabled"] is False
    assert client.post("/api/chat", json=Q).status_code == 503


def test_answer_skips_thoughts_and_sends_context(fresh):
    r = client.post("/api/chat", json={**Q, "context": "60 % MSCI World"})
    assert r.status_code == 200
    assert r.json()["answer"] == "Un fondo que copia un índice."
    url, body, key = fresh[0]
    assert key == "test-key" and chat.DEFAULT_MODEL in url
    system = body["system_instruction"]["parts"][0]["text"]
    assert "optimiser" in system and "60 % MSCI World" in system
    assert body["contents"][-1]["role"] == "user"


def test_history_is_trimmed_and_starts_with_user(fresh):
    msgs = [{"role": "assistant", "content": "hola"}]
    for i in range(20):
        msgs += [{"role": "user", "content": f"q{i}"}, {"role": "assistant", "content": f"a{i}"}]
    msgs.append({"role": "user", "content": "última"})
    body = chat.build_body(msgs)
    assert len(body["contents"]) <= chat.MAX_TURNS
    assert body["contents"][0]["role"] == "user" and body["contents"][-1]["parts"][0]["text"] == "última"
    with pytest.raises(chat.ChatError):
        chat.build_body([{"role": "user", "content": "a"}, {"role": "assistant", "content": "b"}])


def test_limits_per_visitor_and_global(fresh):
    for _ in range(3):
        assert client.post("/api/chat", json=Q, headers={"x-forwarded-for": "1.1.1.1"}).status_code == 200
    r = client.post("/api/chat", json=Q, headers={"x-forwarded-for": "1.1.1.1"})
    assert r.status_code == 429 and "límite" in r.json()["detail"]
    assert client.post("/api/chat", json=Q, headers={"x-forwarded-for": "2.2.2.2"}).status_code == 200
    assert client.post("/api/chat", json=Q, headers={"x-forwarded-for": "3.3.3.3"}).status_code == 200
    assert client.post("/api/chat", json=Q, headers={"x-forwarded-for": "4.4.4.4"}).status_code == 429


def test_limiter_resets_each_day():
    lim = chat.Limiter(1, 10)
    assert lim.take("a", "2026-01-01")[0]
    assert not lim.take("a", "2026-01-01")[0]
    assert lim.take("a", "2026-01-02")[0]


def test_upstream_errors_become_short_messages(fresh, monkeypatch):
    def rate_limited(url, body, key):
        raise urllib.error.HTTPError(url, 429, "Too Many", {}, io.BytesIO(b"{}"))

    monkeypatch.setattr(chat, "_post", rate_limited)
    r = client.post("/api/chat", json=Q)
    assert r.status_code == 429 and "en un rato" in r.json()["detail"]

    monkeypatch.setattr(chat, "_post", lambda *a: {"promptFeedback": {"blockReason": "SAFETY"}})
    assert client.post("/api/chat", json=Q).status_code == 502


def test_rejects_bad_input():
    assert client.post("/api/chat", json={"messages": []}).status_code == 422
    long = {"messages": [{"role": "user", "content": "x" * 2001}]}
    assert client.post("/api/chat", json=long).status_code == 422
    assert client.post("/api/chat", json={"messages": [{"role": "system", "content": "x"}]}).status_code == 422


def test_ip_is_not_stored():
    assert "1.1.1.1" not in json.dumps(chat.visitor_id("1.1.1.1"))
