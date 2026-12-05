"""Депозиты: демо-линейка вкладов, расчёт дохода, подбор суммы и черновик открытия.

Ставки и условия — демо, не оферта банка. Все цифры для ответа модель берёт отсюда.
"""

from __future__ import annotations

import secrets
from typing import Any

from sqlalchemy import func, select

from .bank import Bank, ToolError
from .db import Account
from .fmt import plain, plural

# id → условия. rates: срок в месяцах → ставка, % годовых.
PRODUCTS: dict[str, dict[str, Any]] = {
    "flex": {
        "name": "Накопительный",
        "rates": {3: 14.0, 6: 14.0, 12: 14.0},
        "min": 10_000,
        "withdraw": True,
        "topup": True,
        "about": "Снятие и пополнение в любой день без потери процентов",
    },
    "term": {
        "name": "Срочный",
        "rates": {3: 15.0, 6: 15.5, 12: 16.5},
        "min": 50_000,
        "withdraw": False,
        "topup": True,
        "about": "Пополнение можно, снятие — только в конце срока; ставка выше",
    },
}
TERMS = (3, 6, 12)
DEFAULT_TERM = 12
CUSHION = {"b2c": 100_000, "b2b": 300_000}


def product(pid: str) -> dict[str, Any]:
    p = PRODUCTS.get(pid)
    if p is None:
        raise ToolError("unknown_product", "Нет вклада «" + pid + "». Есть: " + ", ".join(PRODUCTS))
    return p


def title(pid: str) -> str:
    """Имя счёта: «Депозит «Срочный»» — кавычки внутри, без «Депозит «Депозит…»»."""
    return "Депозит «" + product(pid)["name"] + "»"


def income(amount: int, rate: float, months: int) -> int:
    """Доход за срок с ежемесячной капитализацией, округлён до 100 ₸."""
    value = amount * ((1 + rate / 100 / 12) ** months - 1)
    return int(round(value / 100.0) * 100)


def _term(value: Any, pid: str) -> int:
    try:
        months = int(value) if value is not None else DEFAULT_TERM
    except (TypeError, ValueError):
        raise ToolError("bad_term", "Срок: 3, 6 или 12 месяцев")
    if months not in PRODUCTS[pid]["rates"]:
        raise ToolError("bad_term", "Срок: 3, 6 или 12 месяцев")
    return months


def suggest(bank: Bank) -> dict[str, Any]:
    """Сколько можно спокойно отложить: основной счёт − платежи на 30 дней − подушка."""
    main = bank.main()
    due = [bank.bill_view(b) for b in bank.bills()]
    reserve_bills = sum(b["amount"] for b in due if b["status"] == "due" and 0 <= b["in_days"] <= 30)
    cushion = CUSHION.get(bank.mode, 100_000)
    free = main.balance - reserve_bills - cushion
    amount = max(0, (free // 10_000) * 10_000)
    return {"amount": amount, "amount_text": plain(amount), "main_balance": main.balance, "main_balance_text": plain(main.balance),
            "reserved_for_bills": reserve_bills, "reserved_for_bills_text": plain(reserve_bills), "cushion": cushion, "cushion_text": plain(cushion),
            "explain": "основной счёт " + plain(main.balance) + " − платежи на 30 дней " + plain(reserve_bills) + " − подушка " + plain(cushion)}


def option_id(pid: str, months: int, amount: int) -> str:
    return "dep-" + pid + "-" + str(months) + "-" + str(amount)


def parse_option(oid: str) -> tuple[str, int, int] | None:
    parts = (oid or "").split("-")
    if len(parts) != 4 or parts[0] != "dep" or parts[1] not in PRODUCTS:
        return None
    try:
        return parts[1], int(parts[2]), int(parts[3])
    except ValueError:
        return None


def _offer(pid: str, months: int, amount: int, badge: str) -> dict[str, Any]:
    p = PRODUCTS[pid]
    rate = p["rates"][months]
    gain = income(amount, rate, months)
    term_text = str(months) + " " + plural(months, "месяц", "месяца", "месяцев")
    return {"id": option_id(pid, months, amount), "kind": "deposit", "product_id": pid, "title": title(pid) + " · " + _pct(rate),
            "sub": plain(amount) + " на " + term_text + " → +" + plain(gain) + " · " + ("снятие без потери %" if p["withdraw"] else "без снятия"),
            "price": gain, "price_text": "+" + plain(gain), "badge": badge, "rate": rate, "term_months": months, "amount": amount,
            "amount_text": plain(amount), "income": gain, "income_text": plain(gain), "withdraw": p["withdraw"], "topup": p["topup"],
            "min_amount": p["min"], "about": p["about"]}


def _pct(rate: float) -> str:
    return (str(int(rate)) if rate == int(rate) else str(rate).replace(".", ",")) + "%"


def offers(bank: Bank, args: dict[str, Any]) -> dict[str, Any]:
    """Инструмент deposit_offers."""
    tip = suggest(bank)
    if args.get("amount") is not None:
        try:
            amount = int(round(float(args["amount"])))
        except (TypeError, ValueError):
            raise ToolError("bad_amount", "Сумма должна быть числом в тенге")
        if amount <= 0:
            raise ToolError("bad_amount", "Сумма должна быть больше нуля")
    else:
        amount = tip["amount"] or 100_000
    months = int(args["term_months"]) if args.get("term_months") in TERMS else DEFAULT_TERM
    need_withdrawals = args.get("need_withdrawals")
    flex = _offer("flex", months, amount, "Снятие в любой день")
    term = _offer("term", months, amount, "Выше ставка")
    if need_withdrawals is True:
        flex["badge"] = "Подходит: нужны снятия"
        items = [flex, term]
        best = "flex"
    else:
        term["badge"] = "Выгоднее · +" + plain(term["income"] - flex["income"])
        items = [term, flex]
        best = "term"
    items = [o for o in items if amount >= o["min_amount"]] or items
    mine = [bank.account_view(a) for a in bank.accounts() if a.kind == "deposit"]
    res: dict[str, Any] = {"ok": True, "options": items, "recommended_product_id": best, "amount": amount, "amount_text": plain(amount),
                           "term_months": months, "suggested": tip, "my_deposits": mine,
                           "note": "Условия демо, не оферта банка. Доход — с ежемесячной капитализацией, до налога."}
    if not tip["amount"] and args.get("amount") is None:
        res["free_note"] = ("Свободных денег сейчас нет: " + tip["explain"] + ". Расчёт показан для примера на " + plain(amount)
                            + " — назовите сумму, которую готовы отложить.")
    if amount > tip["main_balance"]:
        res["warning"] = "На основном счёте только " + tip["main_balance_text"]
    elif tip["amount"] and amount > tip["amount"]:
        res["warning"] = "Больше рекомендованных " + tip["amount_text"] + ": не останется запаса на платежи и подушку"
    return res


def prepare_open(bank: Bank, args: dict[str, Any]) -> dict[str, Any]:
    """Инструмент prepare_deposit_open: черновик открытия вклада. Деньги не двигает."""
    from .drafts import _amount, _draft, draft_view

    pid = str(args.get("product_id") or "")
    p = product(pid)
    months = _term(args.get("term_months"), pid)
    amount = _amount(args.get("amount"))
    if amount < p["min"]:
        raise ToolError("below_min", "Минимальная сумма для «" + p["name"] + "» — " + plain(p["min"]))
    src = bank.account(str(args.get("from_account_id") or "main"))
    if src.kind == "deposit":
        raise ToolError("bad_source", "Открыть вклад можно с карты или текущего счёта")
    rate = p["rates"][months]
    gain = income(amount, rate, months)
    term_text = str(months) + " " + plural(months, "месяц", "месяца", "месяцев")
    lines = [title(pid) + " · " + _pct(rate) + " годовых · " + term_text,
             "Доход за срок ≈ +" + plain(gain) + " (капитализация ежемесячно)",
             p["about"],
             "С «" + src.name + "» · без комиссии"]
    d = _draft(bank, "deposit_open", "deposit", "Открытие депозита", lines, amount, src.account_id,
               {"product_id": pid, "term_months": months, "rate": rate, "income": gain})
    return {"ok": True, "draft": draft_view(d)}


def open_account(bank: Bank, payload: dict[str, Any], amount: int) -> Account:
    """Проводка подтверждённого черновика: новый счёт-депозит с деньгами."""
    pid = payload["product_id"]
    pos = bank.db.scalar(select(func.max(Account.position)).where(Account.session_id == bank.session_id, Account.persona_id == bank.persona_id)) or 0
    n = sum(1 for a in bank.accounts() if a.kind == "deposit")
    acc = Account(session_id=bank.session_id, persona_id=bank.persona_id, account_id="dep" + secrets.token_hex(3), kind="deposit",
                  name=title(pid) if n == 0 or all(a.name != title(pid) for a in bank.accounts()) else title(pid) + " · " + str(payload["term_months"]) + " мес",
                  last4=str(1000 + secrets.randbelow(9000)), brand="KZT", balance=amount, rate=payload["rate"], position=pos + 1)
    bank.db.add(acc)
    bank.db.flush()
    return acc
