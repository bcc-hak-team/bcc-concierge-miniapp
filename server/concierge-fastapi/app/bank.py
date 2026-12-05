"""Банк одной сессии и профиля: счета, операции по периодам, категории, счета к оплате, кредит."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from .categories import label
from .db import Account, Bill, Contact, Loan, Transaction
from .fmt import day_month, plain, signed

PERIODS = ("last_30_days", "prev_30_days", "this_month", "last_month", "last_90_days")


class ToolError(Exception):
    """Ошибка входных данных инструмента: уходит модели как результат, а клиенту — как 422."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class Window:
    key: str
    start: date
    end: date

    @property
    def label(self) -> str:
        return "с " + day_month(self.start) + " по " + day_month(self.end)

    def as_dict(self) -> dict[str, str]:
        return {"period": self.key, "from": self.start.isoformat(), "to": self.end.isoformat(), "label": self.label}


def window(period: str | None, today: date, date_from: str | None = None, date_to: str | None = None) -> Window:
    if date_from or date_to:
        try:
            start = date.fromisoformat(date_from) if date_from else today - timedelta(days=29)
            end = date.fromisoformat(date_to) if date_to else today
        except ValueError:
            raise ToolError("bad_date", "Даты нужны в формате ГГГГ-ММ-ДД")
        if start > end:
            raise ToolError("bad_period", "Начало периода позже конца")
        return Window("custom", start, min(end, today))
    key = period or "last_30_days"
    if key == "last_30_days":
        return Window(key, today - timedelta(days=29), today)
    if key == "prev_30_days":
        return Window(key, today - timedelta(days=59), today - timedelta(days=30))
    if key == "last_90_days":
        return Window(key, today - timedelta(days=89), today)
    if key == "this_month":
        return Window(key, today.replace(day=1), today)
    if key == "last_month":
        first = today.replace(day=1)
        end = first - timedelta(days=1)
        return Window(key, end.replace(day=1), end)
    raise ToolError("bad_period", "Период: " + ", ".join(PERIODS) + " или from/to")


def previous(w: Window) -> Window:
    span = (w.end - w.start).days + 1
    return Window("previous", w.start - timedelta(days=span), w.start - timedelta(days=1))


class Bank:
    def __init__(self, db: Session, session_id: str, persona: dict[str, Any], now: datetime):
        self.db = db
        self.session_id = session_id
        self.persona = persona
        self.persona_id = persona["id"]
        self.mode = persona["mode"]
        self.now = now
        self.today = now.date()

    # ── счета ──
    def accounts(self) -> list[Account]:
        q = select(Account).where(Account.session_id == self.session_id, Account.persona_id == self.persona_id).order_by(Account.position)
        return list(self.db.scalars(q))

    def account(self, account_id: str) -> Account:
        for a in self.accounts():
            if a.account_id == account_id:
                return a
        raise ToolError("unknown_account", "Нет счёта «" + account_id + "». Доступны: " + ", ".join(a.account_id for a in self.accounts()))

    def main(self) -> Account:
        return self.account("main")

    @staticmethod
    def account_view(a: Account) -> dict[str, Any]:
        kind = {"card": "Карта", "deposit": "Депозит", "account": "Счёт"}.get(a.kind, a.kind)
        return {"id": a.account_id, "kind": a.kind, "kind_label": kind, "name": a.name, "last4": a.last4, "currency": a.currency,
                "balance": a.balance, "balance_text": plain(a.balance), "rate": a.rate}

    # ── операции ──
    def transactions(self, w: Window | None = None) -> list[Transaction]:
        q = select(Transaction).where(Transaction.session_id == self.session_id, Transaction.persona_id == self.persona_id)
        if w is not None:
            q = q.where(Transaction.at >= datetime.combine(w.start, datetime.min.time()), Transaction.at < datetime.combine(w.end + timedelta(days=1), datetime.min.time()))
        q = q.order_by(Transaction.at.desc(), Transaction.seq.desc())
        return list(self.db.scalars(q))

    def tx_view(self, t: Transaction) -> dict[str, Any]:
        return {"id": t.ext_id, "date": t.at.date().isoformat(), "title": t.title, "sub": day_month(t.at.date()) + " · " + t.subtitle,
                "subtitle": t.subtitle, "amount": t.amount, "amount_text": signed(t.amount), "category": t.category,
                "category_label": label(t.category), "account_id": t.account_id,
                "icon": t.icon, "mcc": t.mcc, "at": t.at.isoformat()}

    def add_transaction(self, title: str, subtitle: str, amount: int, icon: str, category: str, account_id: str = "main") -> Transaction:
        top = self.db.scalar(select(Transaction.seq).where(Transaction.session_id == self.session_id, Transaction.persona_id == self.persona_id).order_by(Transaction.seq.desc()).limit(1)) or 0
        t = Transaction(session_id=self.session_id, persona_id=self.persona_id, ext_id="op-" + self.now.strftime("%H%M%S") + "-" + str(top + 1),
                        at=self.now, title=title, subtitle=subtitle, amount=amount, icon=icon, mcc=None, account_id=account_id, category=category, seq=top + 1)
        self.db.add(t)
        return t

    # ── кредит, счета к оплате, получатели ──
    def loan(self) -> Loan | None:
        return self.db.scalar(select(Loan).where(Loan.session_id == self.session_id, Loan.persona_id == self.persona_id))

    def bills(self) -> list[Bill]:
        q = select(Bill).where(Bill.session_id == self.session_id, Bill.persona_id == self.persona_id).order_by(Bill.due)
        return list(self.db.scalars(q))

    def bill(self, bill_id: str) -> Bill:
        for b in self.bills():
            if b.bill_id == bill_id:
                return b
        raise ToolError("unknown_bill", "Нет счёта к оплате «" + bill_id + "». Доступны: " + ", ".join(b.bill_id for b in self.bills()))

    def bill_view(self, b: Bill) -> dict[str, Any]:
        days = (b.due - self.today).days
        amount = b.amount
        loan = self.loan() if b.kind == "loan" else None
        if loan is not None:
            amount = min(loan.monthly_payment, loan.debt)
        main = self.main().balance
        return {"id": b.bill_id, "kind": b.kind, "title": b.title, "recipient": b.recipient, "amount": amount, "amount_text": plain(amount),
                "due": b.due.isoformat(), "due_text": day_month(b.due), "in_days": days, "status": "paid" if b.paid_at else "due",
                "enough_on_main": main >= amount, "loan_debt": loan.debt if loan else None}

    def contacts(self) -> list[Contact]:
        return list(self.db.scalars(select(Contact).where(Contact.session_id == self.session_id, Contact.persona_id == self.persona_id)))
