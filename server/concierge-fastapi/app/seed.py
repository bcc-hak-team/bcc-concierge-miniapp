"""Заполнение данных сессии из docs/backend-seed.json (выгружен из фронта). Идемпотентно."""

from __future__ import annotations

import calendar
import json
from datetime import date, datetime, timedelta
from functools import lru_cache
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from .categories import categorize
from .db import Account, Bill, Contact, Loan, Transaction

CONTACTS = {
    "b2c": [("Мама", "Карта BCC •• 1188", 40000), ("Асет", "Kaspi •• 5521", 15000), ("Ерлан", "Halyk •• 3307", 30000)],
    "b2b": [("Coffee Roasters KZ", "Счёт KZ•• 4410", 620000), ("Food Master", "Счёт KZ•• 9032", 175000)],
}

UTILITIES = {
    "aigerim": [("alseco", "utility", "Коммунальные услуги", "Алсеко", 24000, 25), ("beeline", "telecom", "Мобильная связь", "Beeline", 4990, 10)],
    "daniyar": [("erc", "utility", "Коммунальные услуги", "Астана ЕРЦ", 24300, 25), ("kaztelecom", "telecom", "Интернет", "Казахтелеком", 7500, 12)],
    "coffee": [("tax", "tax", "Налоги: ИПН и соцплатежи", "Налоги КГД", 96000, 25)],
    "flowers": [("tax", "tax", "Налоги: ИПН и соцплатежи", "Налоги КГД", 48000, 25)],
}


@lru_cache(maxsize=4)
def load_seed(path: str) -> dict[str, Any]:
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def persona(seed: dict[str, Any], persona_id: str) -> dict[str, Any] | None:
    for p in seed["personas"]:
        if p["id"] == persona_id:
            return p
    return None


def next_day_of_month(day: int, today: date) -> date:
    def make(y: int, m: int) -> date:
        return date(y, m, min(day, calendar.monthrange(y, m)[1]))

    d = make(today.year, today.month)
    if d < today:
        y, m = (today.year + 1, 1) if today.month == 12 else (today.year, today.month + 1)
        d = make(y, m)
    return d


def ensure_persona(db: Session, seed: dict[str, Any], session_id: str, persona_id: str, now: datetime) -> bool:
    """Копия демоданных профиля для сессии. True — если создали сейчас."""
    exists = db.scalar(select(Account.pk).where(Account.session_id == session_id, Account.persona_id == persona_id).limit(1))
    if exists:
        return False
    p = persona(seed, persona_id)
    if p is None:
        raise KeyError(persona_id)
    today = now.date()
    for i, a in enumerate(p["accounts"]):
        db.add(Account(session_id=session_id, persona_id=persona_id, account_id=a["id"], kind=a["kind"], name=a["name"], last4=a["last4"], brand=a["brand"], balance=a["balance"], rate=a["rate"], position=i))
    txs = p["transactions"]
    for i, t in enumerate(txs):
        at = datetime.combine(today - timedelta(days=t["days_ago"]), datetime.min.time()).replace(hour=12)
        if at > now:
            # Утром сегодняшние демо-операции не должны оказаться «позже» новых: новые всегда сверху ленты.
            at = now - timedelta(minutes=1)
        db.add(Transaction(
            session_id=session_id, persona_id=persona_id, ext_id=t["id"], at=at, title=t["title"], subtitle=t["subtitle"],
            amount=t["amount"], icon=t["icon"], mcc=t["mcc"], account_id=t["account_id"] or "main",
            category=categorize(t["title"], t["subtitle"], t["amount"], t["mcc"]), seq=len(txs) - i,
        ))
    loan = p.get("loan")
    if loan:
        db.add(Loan(session_id=session_id, persona_id=persona_id, loan_id=loan["id"], name=loan["name"], debt=loan["debt"], monthly_payment=loan["monthly_payment"], rate=loan["rate"], payment_day=loan["payment_day"]))
        db.add(Bill(session_id=session_id, persona_id=persona_id, bill_id="loan", kind="loan", title="Платёж по кредиту «" + loan["name"] + "»", recipient=loan["name"], amount=loan["monthly_payment"], due=next_day_of_month(loan["payment_day"], today)))
    for bill_id, kind, title, recipient, amount, day in UTILITIES.get(persona_id, []):
        db.add(Bill(session_id=session_id, persona_id=persona_id, bill_id=bill_id, kind=kind, title=title, recipient=recipient, amount=amount, due=next_day_of_month(day, today)))
    if p.get("payroll"):
        db.add(Bill(session_id=session_id, persona_id=persona_id, bill_id="payroll", kind="payroll", title="Зарплата сотрудникам", recipient="Ведомость сотрудников", amount=p["payroll"]["amount"], due=today + timedelta(days=p["payroll"]["in_days"])))
    # Аренда — через 30 дней после последнего платежа в истории.
    rent = next((t for t in txs if t["amount"] < 0 and "аренд" in t["title"].lower()), None)
    if rent:
        db.add(Bill(session_id=session_id, persona_id=persona_id, bill_id="rent", kind="rent", title=rent["title"], recipient=rent["subtitle"], amount=-rent["amount"], due=today + timedelta(days=30 - rent["days_ago"])))
    for name, channel, usual in CONTACTS[p["mode"]]:
        db.add(Contact(session_id=session_id, persona_id=persona_id, name=name, channel=channel, usual=usual))
    db.flush()
    return True
