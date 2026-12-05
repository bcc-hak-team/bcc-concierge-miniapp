"""Черновики операций и их подтверждение.

Модель и инструменты только создают черновик. Деньги двигает POST /drafts/{id}/confirm,
которого нет среди инструментов модели.
"""

from __future__ import annotations

import math
import re
import secrets
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import catalog
from .bank import Bank, ToolError
from .db import Booking, Draft, Order
from .fmt import plain, plural

DRAFT_TTL = timedelta(minutes=10)
MAX_AMOUNT = 50_000_000

# Те же фразы мошенников, что во фронте (concierge/core/fraud.ts → SCAM_WORDS).
SCAM_WORDS = re.compile(r"безопасн\S* сч|сотрудник\S* банк|кнб|полици|служба безопасност|код из смс|задекларир|страхов\S* сч", re.I)
HOLD_AT = 60
CONFIRM_AT = 30


def fraud_check(amount: int, usual: int, payee_new: bool, text: str) -> dict[str, Any]:
    """Правила и веса как во фронте; фраза мошенников в чате — сразу удержание."""
    signals: list[dict[str, Any]] = []
    if payee_new:
        signals.append({"id": "new", "w": 35, "title": "Новый получатель"})
    k = amount / usual if usual > 0 else 0
    if k >= 5:
        signals.append({"id": "amount", "w": 25, "title": f"Сумма в {round(k)} раз выше обычной (обычно {plain(usual)})"})
    if text and SCAM_WORDS.search(text):
        signals.append({"id": "words", "w": 60, "title": "В тексте — фраза мошенников"})
    score = min(100, sum(s["w"] for s in signals))
    status = "held" if score >= HOLD_AT else "confirm" if score >= CONFIRM_AT else "allow"
    return {"score": score, "status": status, "signals": signals}


def _amount(value: Any, field: str = "amount") -> int:
    try:
        n = float(value)
    except (TypeError, ValueError):
        raise ToolError("bad_amount", "Сумма должна быть числом в тенге")
    if math.isnan(n) or n <= 0:
        raise ToolError("bad_amount", "Сумма должна быть больше нуля")
    if n > MAX_AMOUNT:
        raise ToolError("bad_amount", "Слишком большая сумма для одной операции")
    return int(round(n))


def _new_id(prefix: str) -> str:
    return prefix + "_" + secrets.token_hex(6)


def _draft(bank: Bank, type_: str, kind: str, title: str, lines: list[str], amount: int, from_account: str, payload: dict[str, Any], risk: bool = False, reasons: list[str] | None = None) -> Draft:
    src = bank.account(from_account)
    if src.balance < amount:
        # Предупреждаем заранее: подтверждение всё равно не пройдёт, пока не пополнить счёт.
        lines = lines + ["Сейчас на «" + src.name + "» " + plain(src.balance) + " — не хватает " + plain(amount - src.balance)]
    d = Draft(id=_new_id("dr"), session_id=bank.session_id, persona_id=bank.persona_id, type=type_, kind=kind, title=title, lines=lines,
              amount=amount, from_account=from_account, payload=payload, status="pending", risk=risk, risk_reasons=reasons or [],
              created_at=bank.now, expires_at=bank.now + DRAFT_TTL)
    bank.db.add(d)
    bank.db.flush()
    return d


def cta(d: Draft) -> str:
    verb = {"transfer": "Перевести", "bill_payment": "Оплатить", "booking": "Забронировать", "order": "Оформить заказ", "deposit_open": "Открыть депозит"}[d.type]
    if d.type == "transfer" and d.payload.get("topup"):
        verb = "Пополнить"
    if d.kind == "loan":
        verb = "Погасить" if d.payload.get("full") else "Внести платёж"
    return verb + " · " + plain(d.amount)


def draft_view(d: Draft) -> dict[str, Any]:
    return {"draft_id": d.id, "type": d.type, "kind": d.kind, "title": d.title, "lines": d.lines, "amount": d.amount, "amount_text": plain(d.amount),
            "cta": cta(d), "status": d.status, "risk": d.risk, "risk_reasons": d.risk_reasons, "expires_at": d.expires_at.isoformat(),
            "result": d.result}


# ── создание черновиков ──
def prepare_transfer(bank: Bank, args: dict[str, Any], context_text: str = "") -> dict[str, Any]:
    amount = _amount(args.get("amount"))
    src = bank.account(str(args.get("from_account_id") or "main"))
    comment = str(args.get("comment") or "")[:140]
    to_account_id = args.get("to_account_id")
    to_name = str(args.get("to_name") or "").strip()
    if to_account_id:
        dst = bank.account(str(to_account_id))
        if dst.account_id == src.account_id:
            raise ToolError("same_account", "Счёт списания и зачисления совпадают")
        if src.kind == "deposit" and "Срочный" in src.name:
            raise ToolError("no_withdrawal", "Со срочного депозита снять до конца срока нельзя — только с «Накопительного»")
        lines = [src.name + " → " + dst.name, "Между своими счетами, без комиссии"]
        topup = dst.kind == "deposit"
        if topup and dst.rate:
            from .deposits import income
            lines.append("Под " + str(dst.rate).rstrip("0").rstrip(".").replace(".", ",") + "% годовых: +" + plain(income(amount, dst.rate, 12)) + " за 12 месяцев")
            lines.append("После пополнения на депозите " + plain(dst.balance + amount))
        d = _draft(bank, "transfer", "transfer", "Пополнение депозита" if topup else "Перевод между своими счетами", lines, amount, src.account_id,
                   {"to_account_id": dst.account_id, "own": True, "comment": comment, "topup": topup})
        return {"ok": True, "draft": draft_view(d)}
    if not to_name:
        raise ToolError("no_recipient", "Укажите получателя: to_account_id (свой счёт) или to_name (контакт)")
    contact = next((c for c in bank.contacts() if c.name.lower() == to_name.lower() or c.name.lower().startswith(to_name.lower()[:4])), None)
    usual = contact.usual if contact else (40000 if bank.mode == "b2c" else 300000)
    check = fraud_check(amount, usual, contact is None, comment + " " + context_text)
    if check["status"] == "held":
        return {"ok": False, "blocked": True, "reason": "Перевод остановлен антифродом", "score": check["score"],
                "signals": [s["title"] for s in check["signals"]],
                "advice": "Сотрудники банка не просят переводить деньги на «безопасный счёт». Положите трубку и позвоните в банк по номеру с карты."}
    name = contact.name if contact else to_name
    channel = contact.channel if contact else "Новый получатель"
    lines = [name + " · " + channel, "С «" + src.name + "»" + (" · «" + comment + "»" if comment else "")]
    risk = check["status"] == "confirm"
    if risk:
        lines.append("Проверьте получателя: " + ", ".join(s["title"].lower() for s in check["signals"]))
    d = _draft(bank, "transfer", "transfer", "Перевод " + name, lines, amount, src.account_id, {"to_name": name, "channel": channel, "own": False, "comment": comment},
               risk=risk, reasons=[s["title"] for s in check["signals"]])
    return {"ok": True, "draft": draft_view(d)}


def prepare_bill_payment(bank: Bank, args: dict[str, Any]) -> dict[str, Any]:
    bill = bank.bill(str(args.get("bill_id") or ""))
    view = bank.bill_view(bill)
    if bill.paid_at and bill.kind != "loan":
        raise ToolError("already_paid", "Этот счёт уже оплачен")
    loan = bank.loan() if bill.kind == "loan" else None
    if loan is not None:
        if loan.debt <= 0:
            raise ToolError("no_debt", "Кредит уже погашен")
        if args.get("full") is True:
            amount = loan.debt
        else:
            amount = _amount(args["amount"]) if args.get("amount") is not None else view["amount"]
        if amount > loan.debt:
            raise ToolError("over_debt", "Больше остатка долга нельзя: остаток " + plain(loan.debt))
        full = amount == loan.debt
        lines = [loan.name + " · " + loan.rate, "Остаток долга " + plain(loan.debt), "Кредит будет закрыт" if full else "После платежа останется " + plain(loan.debt - amount)]
        d = _draft(bank, "bill_payment", "loan", "Полное досрочное погашение" if full else "Платёж по кредиту", lines, amount, "main", {"bill_id": bill.bill_id, "full": full})
        return {"ok": True, "draft": draft_view(d)}
    amount = _amount(args["amount"]) if args.get("amount") is not None else bill.amount
    lines = [bill.title + " · " + bill.recipient, "Срок до " + view["due_text"]]
    d = _draft(bank, "bill_payment", "bill", "Оплата: " + bill.title, lines, amount, "main", {"bill_id": bill.bill_id})
    return {"ok": True, "draft": draft_view(d)}


def create_booking(bank: Bank, args: dict[str, Any]) -> dict[str, Any]:
    opt = catalog.option(str(args.get("option_id") or ""), bank.today)
    try:
        pax = int(args.get("passengers") or 1)
    except (TypeError, ValueError):
        raise ToolError("bad_passengers", "Пассажиров: от 1 до 6")
    if not 1 <= pax <= 6:
        raise ToolError("bad_passengers", "Пассажиров: от 1 до 6")
    amount = opt["price"] * pax
    lines = [opt["title"], opt["sub"], str(pax) + " " + plural(pax, "пассажир", "пассажира", "пассажиров") + " · " + opt["badge"]]
    d = _draft(bank, "booking", opt["kind"], "Бронь авиабилета" if opt["kind"] == "air" else "Бронь ЖД билета", lines, amount, "main",
               {"option": opt, "passengers": pax})
    return {"ok": True, "draft": draft_view(d)}


def create_order(bank: Bank, args: dict[str, Any]) -> dict[str, Any]:
    item = catalog.mall_item(str(args.get("product_id") or ""))
    try:
        qty = int(args.get("quantity") or 1)
    except (TypeError, ValueError):
        raise ToolError("bad_quantity", "Количество: от 1 до 5")
    if not 1 <= qty <= 5:
        raise ToolError("bad_quantity", "Количество: от 1 до 5")
    months = int(args.get("installment_months") or 0)
    if months not in item["installments"]:
        raise ToolError("bad_installment", "Для этого товара рассрочка: " + ", ".join(str(m) for m in item["installments"] if m) if max(item["installments"]) else "На этот товар рассрочки нет")
    slot = catalog.slot(str(args["delivery_slot_id"]), bank.today) if args.get("delivery_slot_id") else None
    total = item["price"] * qty
    amount = math.ceil(total / months) if months else total
    lines = [item["title"] + (" × " + str(qty) if qty > 1 else ""),
             ("Рассрочка 0-0-" + str(months) + ": " + plain(amount) + "/мес, всего " + plain(total)) if months else "Оплата сразу с основного счёта",
             ("Доставка " + slot["date_text"] + ", " + slot["time"]) if slot else "Доставка 1–2 дня, время согласует курьер"]
    d = _draft(bank, "order", "mall", "Заказ в BCC Mall", lines, amount, "main",
               {"product_id": item["id"], "title": item["title"], "quantity": qty, "installment_months": months, "total": total, "slot": slot})
    return {"ok": True, "draft": draft_view(d)}


# ── подтверждение ──
def get_draft(db: Session, session_id: str, draft_id: str) -> Draft:
    d = db.get(Draft, draft_id)
    if d is None or d.session_id != session_id:
        raise ToolError("not_found", "Черновик не найден")
    return d


def confirm(bank: Bank, d: Draft, ack_risk: bool = False) -> dict[str, Any]:
    """Проводит черновик. Вызывается только из REST, в одной транзакции БД."""
    if d.status == "confirmed":
        return {"ok": True, "already": True, "draft": draft_view(d)}
    if d.status in ("cancelled", "expired", "failed"):
        raise ToolError("not_pending", "Черновик уже " + {"cancelled": "отменён", "expired": "просрочен", "failed": "не прошёл"}[d.status])
    if bank.now > d.expires_at:
        d.status = "expired"
        raise ToolError("expired", "Черновик просрочен — подготовьте операцию заново")
    if d.risk and not ack_risk:
        raise ToolError("risk_ack_required", "Подтвердите, что знаете получателя: ack_risk=true")
    src = bank.account(d.from_account)
    if src.balance < d.amount:
        d.status = "failed"
        d.result = {"reason": "insufficient_funds", "balance": src.balance}
        raise ToolError("insufficient_funds", "Не хватает денег: на «" + src.name + "» " + plain(src.balance))
    src.balance -= d.amount
    code = "DEMO-" + {"air": "AIR", "rail": "KTZ", "mall": "MALL", "loan": "PAY", "bill": "PAY", "transfer": "TRF", "deposit": "DEP"}[d.kind] + "-" + secrets.token_hex(3).upper()
    result: dict[str, Any] = {"code": code}
    p = d.payload
    if d.type == "transfer":
        if p.get("own"):
            dst = bank.account(p["to_account_id"])
            dst.balance += d.amount
            bank.add_transaction("Между своими счетами", src.name + " → " + dst.name, -d.amount, "⇄", "transfers_out", src.account_id)
            bank.add_transaction("Между своими счетами", src.name + " → " + dst.name, d.amount, "⇄", "transfers_in", dst.account_id)
            result["balances"] = {src.account_id: src.balance, dst.account_id: dst.balance}
        else:
            bank.add_transaction("Перевод " + p["to_name"], p["channel"] + (" · " + p["comment"] if p.get("comment") else ""), -d.amount, "→", "transfers_out", src.account_id)
    elif d.type == "bill_payment":
        bill = bank.bill(p["bill_id"])
        if d.kind == "loan":
            loan = bank.loan()
            if loan is None or d.amount > loan.debt:
                src.balance += d.amount
                raise ToolError("over_debt", "Остаток долга изменился — подготовьте платёж заново")
            loan.debt -= d.amount
            result["loan_debt"] = loan.debt
            bank.add_transaction(loan.name, "Погашение кредита", -d.amount, "%", "loans")
            if d.amount >= min(loan.monthly_payment, loan.debt + d.amount):
                bill.paid_at = bank.now
        else:
            bill.paid_at = bank.now
            bank.add_transaction(bill.recipient, bill.title, -d.amount, "₸", "utilities" if bill.kind == "utility" else bill.kind)
    elif d.type == "booking":
        opt = p["option"]
        bank.add_transaction(opt["carrier"], opt["route"] + " · " + ("авиабилет" if d.kind == "air" else "ЖД билет"), -d.amount, "✈" if d.kind == "air" else "Ж", "travel")
        bank.db.add(Booking(id=_new_id("bk"), session_id=bank.session_id, persona_id=bank.persona_id, draft_id=d.id, code=code, data={"option": opt, "passengers": p["passengers"]}, created_at=bank.now))
    elif d.type == "deposit_open":
        from .deposits import open_account
        acc = open_account(bank, p, d.amount)
        bank.add_transaction("Открытие депозита", src.name + " → " + acc.name, -d.amount, "%", "transfers_out", src.account_id)
        bank.add_transaction("Открытие депозита", "Первый взнос", d.amount, "%", "transfers_in", acc.account_id)
        result["account_id"] = acc.account_id
        result["account_name"] = acc.name
        result["balances"] = {src.account_id: src.balance, acc.account_id: acc.balance}
    elif d.type == "order":
        bank.add_transaction("BCC Mall", p["title"] + (" · рассрочка, 1-й платёж" if p["installment_months"] else ""), -d.amount, "B", "mall")
        bank.db.add(Order(id=_new_id("or"), session_id=bank.session_id, persona_id=bank.persona_id, draft_id=d.id, code=code, data=p, created_at=bank.now))
    result["balance_after"] = src.balance
    result["balance_after_text"] = plain(src.balance)
    d.status = "confirmed"
    d.confirmed_at = bank.now
    d.result = result
    return {"ok": True, "already": False, "draft": draft_view(d)}


def cancel(d: Draft) -> dict[str, Any]:
    if d.status == "confirmed":
        raise ToolError("already_confirmed", "Операция уже проведена — отменить нельзя")
    if d.status == "pending":
        d.status = "cancelled"
    return {"ok": True, "draft": draft_view(d)}


def pending_drafts(db: Session, session_id: str, persona_id: str) -> list[Draft]:
    q = select(Draft).where(Draft.session_id == session_id, Draft.persona_id == persona_id, Draft.status == "pending").order_by(Draft.created_at.desc())
    return list(db.scalars(q))
