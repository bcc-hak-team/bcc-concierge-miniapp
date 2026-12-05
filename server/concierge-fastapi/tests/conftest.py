from __future__ import annotations

import os

os.environ["CONCIERGE_NO_DOTENV"] = "1"  # тесты не трогают .env с ключом

import json
from datetime import datetime
from typing import Any, Callable

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

NOW = datetime(2026, 12, 5, 12, 0)


class Clock:
    def __init__(self, t: datetime = NOW):
        self.t = t

    def __call__(self) -> datetime:
        return self.t


def settings(**kw: Any) -> Settings:
    s = Settings()
    s.database_url = "sqlite://"
    s.llm_api_key = ""
    s.api_token = ""
    s.admin_token = ""
    s.chat_rate_per_min = 1000
    for k, v in kw.items():
        setattr(s, k, v)
    return s


class Api:
    def __init__(self, client: TestClient, clock: Clock):
        self.c, self.clock = client, clock

    def setup(self, persona: str = "coffee", **kw: Any) -> str:
        r = self.c.post("/setup", json={"persona": persona, **kw})
        assert r.status_code == 200, r.text
        return r.json()["session_id"]

    def tool(self, sid: str, name: str, **args: Any):
        return self.c.post("/tools/" + name, json={"session_id": sid, "args": args})

    def chat(self, sid: str, message: str) -> dict[str, Any]:
        r = self.c.post("/chat", json={"session_id": sid, "message": message})
        assert r.status_code == 200, r.text
        return r.json()

    def action(self, sid: str, action_id: str, **kw: Any) -> dict[str, Any]:
        r = self.c.post("/action", json={"session_id": sid, "action_id": action_id, **kw})
        assert r.status_code == 200, r.text
        return r.json()

    def confirm(self, sid: str, draft_id: str, **kw: Any):
        return self.c.post("/drafts/" + draft_id + "/confirm", json={"session_id": sid, **kw})

    def balance(self, sid: str, account_id: str = "main") -> int:
        accs = self.tool(sid, "get_accounts").json()["accounts"]
        return next(a["balance"] for a in accs if a["id"] == account_id)


@pytest.fixture
def make_api() -> Callable[..., Api]:
    def make(transport=None, **kw: Any) -> Api:
        clock = Clock()
        return Api(TestClient(create_app(settings(**kw), llm_transport=transport, clock=clock)), clock)
    return make


@pytest.fixture
def api(make_api) -> Api:
    return make_api()


# ── фейковая модель ──
def call(name: str, args: dict[str, Any] | str, cid: str = "c1") -> dict[str, Any]:
    return {"id": cid, "type": "function", "function": {"name": name, "arguments": args if isinstance(args, str) else json.dumps(args, ensure_ascii=False)}}


class Script:
    """Транспорт LLM, который отдаёт заготовленные ответы по очереди и запоминает запросы."""

    def __init__(self, *steps: Any):
        self.steps = list(steps)
        self.payloads: list[dict[str, Any]] = []

    def __call__(self, payload: dict[str, Any], timeout: float) -> dict[str, Any]:
        self.payloads.append(json.loads(json.dumps(payload)))
        step = self.steps.pop(0)
        if isinstance(step, Exception):
            raise step
        if isinstance(step, str):
            return {"choices": [{"message": {"role": "assistant", "content": step}}]}
        return {"choices": [{"message": {"role": "assistant", "content": None, "tool_calls": step}}]}

    def tool_results(self, i: int = -1) -> list[dict[str, Any]]:
        return [json.loads(m["content"]) for m in self.payloads[i]["messages"] if m["role"] == "tool"]
