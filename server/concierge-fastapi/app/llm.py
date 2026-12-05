"""Клиент OpenAI-совместимого /chat/completions (OpenAI, OpenRouter и др.)."""

from __future__ import annotations

import time
from typing import Any, Callable

import httpx

from .config import Settings

Transport = Callable[[dict[str, Any], float], dict[str, Any]]


class LLMError(Exception):
    pass


class LLM:
    def __init__(self, settings: Settings, transport: Transport | None = None):
        self.settings = settings
        self._transport = transport
        self._client: httpx.Client | None = None
        self._day = ""
        self._calls = 0

    @property
    def enabled(self) -> bool:
        return self._transport is not None or self.settings.llm_enabled

    def _http(self, payload: dict[str, Any], timeout: float) -> dict[str, Any]:
        if self._client is None:
            self._client = httpx.Client()
        headers = {"Authorization": "Bearer " + self.settings.llm_api_key, "Content-Type": "application/json"}
        if "openrouter.ai" in self.settings.llm_base_url:
            headers["HTTP-Referer"] = "https://github.com/bcc-hak-team"
            headers["X-Title"] = "BCC Concierge"
        last: Exception | None = None
        for attempt in range(2):
            try:
                resp = self._client.post(self.settings.llm_base_url + "/chat/completions", json=payload, headers=headers, timeout=timeout)
            except httpx.TimeoutException as e:
                raise LLMError("timeout") from e
            except httpx.HTTPError as e:
                last = e
                continue
            if resp.status_code in (429, 500, 502, 503, 504) and attempt == 0:
                time.sleep(0.6)
                last = LLMError("http " + str(resp.status_code))
                continue
            if resp.status_code >= 400:
                raise LLMError("http " + str(resp.status_code))
            return resp.json()
        raise LLMError(str(last) if last else "unavailable")

    def complete(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]], timeout: float) -> dict[str, Any]:
        """Возвращает message ассистента: content и/или tool_calls."""
        today = time.strftime("%Y-%m-%d")
        if today != self._day:
            self._day, self._calls = today, 0
        if self._calls >= self.settings.llm_max_calls_per_day:
            raise LLMError("daily cap")
        self._calls += 1
        payload = {"model": self.settings.llm_model, "messages": messages, "tools": tools, "tool_choice": "auto", "temperature": 0.2}
        data = (self._transport or self._http)(payload, timeout)
        try:
            return data["choices"][0]["message"]
        except (KeyError, IndexError, TypeError) as e:
            raise LLMError("bad response") from e
