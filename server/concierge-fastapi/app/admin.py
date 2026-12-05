"""Админка команды: только чтение, по всем демо-сессиям (server/concierge-admin).

Доступ — `Authorization: Bearer <ADMIN_TOKEN>`. Без ADMIN_TOKEN админка открыта только
с этой же машины (127.0.0.1 без прокси) — для `make dev`; на Render без токена закрыта.
Ничего не меняет: деньги, решения и черновики двигают только эндпоинты клиента.
"""

from __future__ import annotations

import secrets
from collections import Counter
from typing import Any, Callable, Iterator

from fastapi import Depends, FastAPI, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import evals as evals_mod
from . import moments as moments_mod
from . import risk as risk_mod
from .bank import Bank
from .config import Settings
from .db import Account, ChatMessage, ChatSession, Moment, RiskCase, Transaction
from .fmt import plain

LOCAL = ("127.0.0.1", "::1", "localhost", "testclient")


class AdminDenied(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status, self.code, self.message = status, code, message


def allowed(request: Request, settings: Settings) -> None:
    token = settings.admin_token
    if token:
        if not secrets.compare_digest(request.headers.get("authorization", ""), "Bearer " + token):
            raise AdminDenied(401, "unauthorized", "Нужен Authorization: Bearer <ADMIN_TOKEN>")
        return
    host = request.client.host if request.client else ""
    if host not in LOCAL or request.headers.get("x-forwarded-for"):
        raise AdminDenied(403, "admin_disabled", "Задайте ADMIN_TOKEN на сервере — без него админка доступна только локально")


def _moment_row(m: Moment) -> dict[str, Any]:
    d = m.decision
    return {"id": m.id, "op_id": m.op_id, "session_id": m.session_id, "persona_id": m.persona_id, "mode": m.mode,
            "category": d.get("category"), "kind": d["kind"], "reason": d["reason"], "missing": d.get("missing") or [],
            "status": m.status, "version": m.version, "total": moments_mod.total(m.services, m.selected),
            "refines": len(m.refines), "refine_live": sum(1 for r in m.refines if r.get("source") == "live"),
            "result_code": (m.result or {}).get("code"), "ms": m.ms, "created_at": m.created_at.isoformat()}


def _share(a: int, b: int) -> float:
    return round(a / b, 3) if b else 0.0


def overview(db: Session) -> dict[str, Any]:
    ms = list(db.scalars(select(Moment)))
    rk = list(db.scalars(select(RiskCase)))
    sessions = list(db.scalars(select(ChatSession)))
    travel = [m for m in ms if m.decision.get("category") == "travel" and m.decision["kind"] == "show"]
    cash = [m for m in ms if m.decision.get("category") == "cashgap" and (m.forecast or {}).get("deficit", 0) > 0]
    refines = [r for m in ms for r in m.refines]
    skip_reasons = Counter(m.decision["reason"] for m in ms if m.decision["kind"] == "skip")
    accepted = sum(1 for m in travel if m.status == "confirmed")
    hidden = sum(1 for m in travel if m.status == "cancelled")
    reminders = sum(1 for m in cash if m.status == "confirmed")
    ms_list = sorted(m.ms for m in ms)
    return {
        "sessions": len(sessions),
        "personas": dict(Counter(s.persona_id for s in sessions)),
        "events": len(ms),
        "shown": sum(1 for m in ms if m.decision["kind"] == "show"),
        "skipped": sum(1 for m in ms if m.decision["kind"] == "skip"),
        "travel": {"shown": len(travel), "accepted": accepted, "hidden": hidden, "accept_rate": _share(accepted, len(travel)), "hide_rate": _share(hidden, len(travel)),
                   "revenue_client": sum(moments_mod.total(m.services, m.selected) for m in travel if m.status == "confirmed"),
                   "revenue_bank_model": sum(moments_mod.economics(m.services, m.selected)["bank_income"] for m in travel if m.status == "confirmed")},
        "cashgap": {"warnings": len(cash), "reminders": reminders, "action_rate": _share(reminders, len(cash))},
        "refines": {"total": len(refines), "live": sum(1 for r in refines if r.get("source") == "live"), "rules": sum(1 for r in refines if r.get("source") == "rules"),
                    "avg_live_ms": round(sum(r["ms"] for r in refines if r.get("source") == "live") / max(1, sum(1 for r in refines if r.get("source") == "live")))},
        "risk": {"checked": len(rk), "held": sum(1 for c in rk if c.status != "ALLOW" and c.status != "STEP_UP"),
                 "released": sum(1 for c in rk if c.status == "RELEASED_BY_CLIENT"), "cancelled": sum(1 for c in rk if c.status == "CANCELLED_CARD_LOCKED")},
        "decision_ms_p50": ms_list[len(ms_list) // 2] if ms_list else 0,
        "skip_reasons": [{"reason": r, "count": n} for r, n in skip_reasons.most_common(6)],
        "note": "Синтетические демо-сессии. Доли — по показанным карточкам и предупреждениям; доход банка — модель с допущениями.",
    }


def sessions_list(db: Session, limit: int) -> list[dict[str, Any]]:
    rows = list(db.scalars(select(ChatSession).order_by(ChatSession.updated_at.desc()).limit(limit)))
    ids = [s.id for s in rows]
    if not ids:
        return []

    def counts(model: Any) -> dict[str, int]:
        q = select(model.session_id, func.count()).where(model.session_id.in_(ids)).group_by(model.session_id)
        return {k: v for k, v in db.execute(q)}

    nm, nc, nr = counts(Moment), counts(ChatMessage), counts(RiskCase)
    main = {a.session_id: a.balance for a in db.scalars(select(Account).where(Account.session_id.in_(ids), Account.account_id == "main"))}
    return [{"id": s.id, "persona_id": s.persona_id, "lang": s.lang, "created_at": s.created_at.isoformat(), "updated_at": s.updated_at.isoformat(),
             "moments": nm.get(s.id, 0), "messages": nc.get(s.id, 0), "risk": nr.get(s.id, 0), "balance": main.get(s.id), "balance_text": plain(main[s.id]) if s.id in main else "—"}
            for s in rows]


def register(app: FastAPI, settings: Settings, db_dep: Callable[[], Iterator[Session]], load: Callable[[Session, str], tuple[ChatSession, Bank]]) -> None:
    def guard(request: Request) -> None:
        allowed(request, settings)

    deps = [Depends(guard)]

    @app.get("/admin/overview", dependencies=deps)
    def admin_overview(db: Session = Depends(db_dep)) -> dict[str, Any]:
        return {"ok": True, **overview(db)}

    @app.get("/admin/sessions", dependencies=deps)
    def admin_sessions(limit: int = 100, db: Session = Depends(db_dep)) -> dict[str, Any]:
        return {"ok": True, "sessions": sessions_list(db, max(1, min(limit, 500)))}

    @app.get("/admin/sessions/{session_id}", dependencies=deps)
    def admin_session(session_id: str, db: Session = Depends(db_dep)) -> dict[str, Any]:
        sess, bank = load(db, session_id)
        ms = list(db.scalars(select(Moment).where(Moment.session_id == sess.id).order_by(Moment.created_at.desc())))
        rk = list(db.scalars(select(RiskCase).where(RiskCase.session_id == sess.id).order_by(RiskCase.created_at.desc())))
        msgs = list(db.scalars(select(ChatMessage).where(ChatMessage.session_id == sess.id).order_by(ChatMessage.pk.desc()).limit(60)))
        txs = list(db.scalars(select(Transaction).where(Transaction.session_id == sess.id).order_by(Transaction.at.desc()).limit(30)))
        return {"ok": True, "session": {"id": sess.id, "persona_id": sess.persona_id, "lang": sess.lang, "created_at": sess.created_at.isoformat(), "updated_at": sess.updated_at.isoformat()},
                "accounts": [bank.account_view(a) for a in bank.accounts()], "transactions": [bank.tx_view(t) for t in txs],
                "moments": [_moment_row(m) for m in ms], "risk": [risk_mod.view(c) | {"created_at": c.created_at.isoformat()} for c in rk],
                "messages": [{"role": m.role, "content": m.content, "at": m.created_at.isoformat()} for m in reversed(msgs)],
                "metrics": risk_mod.metrics(bank)}

    @app.get("/admin/moments", dependencies=deps)
    def admin_moments(kind: str | None = None, category: str | None = None, status: str | None = None, limit: int = 200, db: Session = Depends(db_dep)) -> dict[str, Any]:
        rows = [_moment_row(m) for m in db.scalars(select(Moment).order_by(Moment.created_at.desc()).limit(max(1, min(limit, 1000))))]
        rows = [r for r in rows if (not kind or r["kind"] == kind) and (not category or r["category"] == category) and (not status or r["status"] == status)]
        return {"ok": True, "moments": rows}

    @app.get("/admin/moments/{moment_id}", dependencies=deps)
    def admin_moment(moment_id: str, db: Session = Depends(db_dep)) -> dict[str, Any]:
        m = db.get(Moment, moment_id)
        if m is None:
            raise AdminDenied(404, "not_found", "Момент не найден")
        return {"ok": True, "moment": moments_mod.view(m) | {"session_id": m.session_id, "persona_id": m.persona_id}}

    @app.get("/admin/risk", dependencies=deps)
    def admin_risk(limit: int = 200, db: Session = Depends(db_dep)) -> dict[str, Any]:
        rows = db.scalars(select(RiskCase).order_by(RiskCase.created_at.desc()).limit(max(1, min(limit, 1000))))
        return {"ok": True, "cases": [risk_mod.view(c) | {"session_id": c.session_id, "persona_id": c.persona_id, "created_at": c.created_at.isoformat()} for c in rows]}

    @app.get("/admin/evals", dependencies=deps)
    def admin_evals() -> dict[str, Any]:
        return {"ok": True, **evals_mod.run()}
