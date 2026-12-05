"""Настройки из переменных окружения. Значения секретов в код и ответы не попадают."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SEED = ROOT.parents[1] / "docs" / "backend-seed.json"


def _load_dotenv(path: Path) -> None:
    """Подхватывает .env рядом с приложением. Уже заданные переменные окружения важнее файла."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        name, value = name.strip(), value.strip().strip('"').strip("'")
        if name and value and not os.environ.get(name):
            os.environ[name] = value


if not os.environ.get("CONCIERGE_NO_DOTENV"):
    _load_dotenv(ROOT / ".env")


def _env(*names: str, default: str = "") -> str:
    for name in names:
        value = os.environ.get(name, "").strip()
        if value:
            return value
    return default


@dataclass
class Settings:
    database_url: str = field(default_factory=lambda: _env("DATABASE_URL", default="sqlite:///" + str(ROOT / "concierge.db")))
    llm_api_key: str = field(default_factory=lambda: _env("LLM_API_KEY", "OPENROUTER_API_KEY", "OPENAI_API_KEY"))
    llm_base_url: str = field(default_factory=lambda: _env("LLM_BASE_URL", default="").rstrip("/"))
    llm_model: str = field(default_factory=lambda: _env("LLM_MODEL", default="gpt-4o-mini"))
    llm_timeout_s: float = field(default_factory=lambda: float(_env("LLM_TIMEOUT_S", default="20")))
    cors_origins: str = field(default_factory=lambda: _env("CORS_ORIGINS", default="*"))
    api_token: str = field(default_factory=lambda: _env("API_TOKEN"))
    # Админка команды (/admin/*). Пусто — доступна только с этой машины, на сервере закрыта.
    admin_token: str = field(default_factory=lambda: _env("ADMIN_TOKEN"))
    seed_path: str = field(default_factory=lambda: _env("SEED_PATH", default=str(DEFAULT_SEED)))
    chat_rate_per_min: int = field(default_factory=lambda: int(_env("CHAT_RATE_PER_MIN", default="30")))
    # Публичный адрес + ключ модели: сверх лимита за сутки отвечают правила, деньги на ключе не горят.
    llm_max_calls_per_day: int = field(default_factory=lambda: int(_env("LLM_MAX_CALLS_PER_DAY", default="3000")))

    def __post_init__(self) -> None:
        if not self.llm_base_url:
            # Ключ OpenRouter без явного адреса — сразу на OpenRouter.
            self.llm_base_url = "https://openrouter.ai/api/v1" if os.environ.get("OPENROUTER_API_KEY") else "https://api.openai.com/v1"
        if self.database_url.startswith("postgres://"):
            self.database_url = "postgresql+psycopg://" + self.database_url[len("postgres://"):]
        elif self.database_url.startswith("postgresql://"):
            self.database_url = "postgresql+psycopg://" + self.database_url[len("postgresql://"):]

    @property
    def llm_enabled(self) -> bool:
        return bool(self.llm_api_key)
