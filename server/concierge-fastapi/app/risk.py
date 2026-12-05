"""S-05 · симулятор отдельного риск-сервиса и X-03 · метрики пилота.

Риск-сервис скорит перевод теми же весами, что concierge/core/fraud.ts, ставит его на
удержание и сам решает, что будет после ответа клиента. Экран проверки показывает
только тот статус, который вернул сервис. Деньги уходят лишь после «Это я».
"""

from __future__ import annotations

import re
import secrets
from typing import Any

from sqlalchemy import select

from .bank import Bank, ToolError
from .db import Moment, RiskCase
from .fmt import plain

SCAM_WORDS = re.compile(r"безопасн\S* сч|сотрудник\S* банк|кнб|полици|служба безопасност|код из смс|задекларир|страхов\S* сч", re.I)
HOLD_AT, CONFIRM_AT = 60, 30


def score(e: dict[str, Any]) -> tuple[int, list[dict[str, Any]]]:
    sig: list[dict[str, Any]] = []
    if e.get("new_recipient"):
        sig.append({"id": "new", "weight": 35, "title": "Новый получатель"})
    usual = int(e.get("usual") or 0)
    k = e["amount"] / usual if usual > 0 else 0
    if k >= 5:
        sig.append({"id": "amount", "weight": 25, "title": "Сумма в " + str(round(k)) + " раз выше обычной"})
    if int(e.get("call_min") or 0) > 0:
        sig.append({"id": "call", "weight": 20, "title": "Перевод во время звонка"})
    if SCAM_WORDS.search(e.get("note") or ""):
        sig.append({"id": "words", "weight": 12, "title": "В тексте — фраза мошенников"})
    if e.get("new_device"):
        sig.append({"id": "device", "weight": 15, "title": "Новое устройство"})
    return min(100, sum(s["weight"] for s in sig)), sig


def view(c: RiskCase) -> dict[str, Any]:
    return {"case_id": c.id, "status": c.status, "score": c.score, "signals": c.signals, "event": c.event,
            "held": c.status == "ON_HOLD", "source": "risk-service"}


def check(bank: Bank, e: dict[str, Any]) -> RiskCase:
    sc, sig = score(e)
    status = "ON_HOLD" if sc >= HOLD_AT else "STEP_UP" if sc >= CONFIRM_AT else "ALLOW"
    c = RiskCase(id="rk_" + secrets.token_hex(6), session_id=bank.session_id, persona_id=bank.persona_id, event=e, score=sc,
                 signals=sig, status=status, created_at=bank.now)
    bank.db.add(c)
    bank.db.flush()
    return c


def answer(bank: Bank, case_id: str, ans: str) -> tuple[RiskCase, bool]:
    """«Это я» — перевод проводится один раз; «Это не я» — отменён, карта заблокирована. Повтор — прежний статус."""
    c = bank.db.get(RiskCase, case_id)
    if c is None or c.session_id != bank.session_id:
        raise ToolError("not_found", "Кейс не найден")
    if c.status in ("RELEASED_BY_CLIENT", "CANCELLED_CARD_LOCKED"):
        return c, True
    if c.status != "ON_HOLD":
        raise ToolError("not_held", "Перевод не на удержании")
    if ans == "me":
        main = bank.main()
        amount = int(c.event["amount"])
        if main.balance < amount:
            raise ToolError("insufficient_funds", "Не хватает денег: на «" + main.name + "» " + plain(main.balance))
        main.balance -= amount
        bank.add_transaction("Перевод: " + str(c.event.get("recipient") or ""), "Подтверждено вами после проверки", -amount, "→", "transfer")
        c.status = "RELEASED_BY_CLIENT"
    else:
        c.status = "CANCELLED_CARD_LOCKED"
    return c, False


def metrics(bank: Bank) -> dict[str, Any]:
    """X-03 · счётчики сессии с явным знаменателем: всё — по решениям бэкенда, не оценки."""
    ms = list(bank.db.scalars(select(Moment).where(Moment.session_id == bank.session_id)))
    rk = list(bank.db.scalars(select(RiskCase).where(RiskCase.session_id == bank.session_id)))
    travel = [m for m in ms if m.decision.get("category") == "travel" and m.decision["kind"] == "show"]
    cash = [m for m in ms if m.decision.get("category") == "cashgap" and (m.forecast or {}).get("deficit", 0) > 0]
    return {
        "events": len(ms),
        "shown": sum(1 for m in ms if m.decision["kind"] == "show"),
        "skipped": sum(1 for m in ms if m.decision["kind"] == "skip"),
        "accepted": sum(1 for m in travel if m.status == "confirmed"),
        "hidden": sum(1 for m in ms if m.status == "cancelled"),
        "travel_shown": len(travel),
        "warnings": len(cash),
        "reminders": sum(1 for m in cash if m.status == "confirmed"),
        "risk_checked": len(rk),
        "risk_held": sum(1 for c in rk if c.status in ("ON_HOLD", "RELEASED_BY_CLIENT", "CANCELLED_CARD_LOCKED")),
        "period": "текущая демо-сессия",
    }
