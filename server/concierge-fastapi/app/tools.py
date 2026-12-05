"""13 инструментов модели: JSON-схемы и исполнители. Подтверждения среди них нет."""

from __future__ import annotations

from collections import defaultdict
from typing import Any, Callable

from . import catalog, deposits, drafts
from .bank import PERIODS, Bank, ToolError, previous, window
from .categories import label
from .fmt import plain

TOOL_NAMES = ["get_accounts", "list_transactions", "spending_by_category", "list_bills", "prepare_transfer",
              "prepare_bill_payment", "find_options", "free_slots", "create_booking", "create_order",
              "deposit_offers", "prepare_deposit_open", "suggest_replies"]

PERIOD_SCHEMA = {"type": "string", "enum": list(PERIODS),
                 "description": "Период. last_30_days — «за месяц» (по умолчанию), prev_30_days — «прошлый месяц», this_month/last_month — календарные, last_90_days."}

SPECS: list[dict[str, Any]] = [
    {"name": "get_accounts", "description": "Счета, карты и депозиты клиента с балансами, ставками и общей суммой. Для «мои счета», «мои депозиты», «сколько на вкладе», остатка и баланса.",
     "parameters": {"type": "object", "properties": {}, "additionalProperties": False}},
    {"name": "list_transactions", "description": "Операции за период (новые сверху) и итоги: пришло, ушло, количество. Для «мои транзакции», «покажи поступления», «что я покупал в такси».",
     "parameters": {"type": "object", "properties": {
         "period": PERIOD_SCHEMA,
         "date_from": {"type": "string", "description": "Начало периода ГГГГ-ММ-ДД, вместо period"},
         "date_to": {"type": "string", "description": "Конец периода ГГГГ-ММ-ДД, вместо period"},
         "direction": {"type": "string", "enum": ["in", "out", "all"], "description": "in — поступления, out — расходы, all — все (по умолчанию)"},
         "query": {"type": "string", "description": "Поиск по названию или описанию, например «Glovo», «аренда»"},
         "category": {"type": "string", "description": "id категории из spending_by_category"},
         "account_id": {"type": "string", "description": "id счёта из get_accounts"},
         "limit": {"type": "integer", "minimum": 1, "maximum": 50, "description": "Сколько операций вернуть, по умолчанию 20"}},
         "additionalProperties": False}},
    {"name": "spending_by_category", "description": "Сумма расходов или поступлений по категориям за период, доли, крупнейшие источники и сравнение с предыдущим таким же периодом. Для «на что больше всего потратили», «сколько поступило», «сравни с прошлым месяцем».",
     "parameters": {"type": "object", "properties": {
         "period": PERIOD_SCHEMA,
         "direction": {"type": "string", "enum": ["out", "in"], "description": "out — расходы (по умолчанию), in — поступления"},
         "compare_previous": {"type": "boolean", "description": "Добавить сравнение с предыдущим периодом той же длины"}},
         "additionalProperties": False}},
    {"name": "list_bills", "description": "Что и когда нужно заплатить: коммуналка, связь, платёж по кредиту, аренда, налоги, зарплата сотрудникам. Срок, сумма, хватает ли денег на основном счёте. Для «хватит ли на зарплату», «что платить», «мой кредит».",
     "parameters": {"type": "object", "properties": {
         "status": {"type": "string", "enum": ["due", "paid", "all"], "description": "due — к оплате (по умолчанию)"}}, "additionalProperties": False}},
    {"name": "prepare_transfer", "description": "Готовит ЧЕРНОВИК перевода: между своими счетами (to_account_id) или контакту (to_name). Деньги не двигает — клиент подтверждает кнопкой. Проверяет антифрод; при blocked черновика нет.",
     "parameters": {"type": "object", "properties": {
         "amount": {"type": "number", "description": "Сумма в тенге"},
         "to_account_id": {"type": "string", "description": "Свой счёт-получатель из get_accounts"},
         "to_name": {"type": "string", "description": "Имя контакта, например «Мама», «Асет», «Coffee Roasters KZ»"},
         "from_account_id": {"type": "string", "description": "Счёт списания. Не указывай и не переспрашивай, если клиент не назвал счёт: по умолчанию main (основная карта или счёт)"},
         "comment": {"type": "string", "description": "Комментарий к переводу, как сказал клиент"}},
         "required": ["amount"], "additionalProperties": False}},
    {"name": "prepare_bill_payment", "description": "Готовит ЧЕРНОВИК оплаты счёта из list_bills. Кредит: bill_id=loan; «погаси полностью / закрой досрочно» — full=true (сумма = весь остаток долга); иначе ежемесячный платёж или amount. Деньги не двигает.",
     "parameters": {"type": "object", "properties": {
         "bill_id": {"type": "string", "description": "id из list_bills"},
         "amount": {"type": "number", "description": "Сумма; по умолчанию сумма счёта или ежемесячный платёж"},
         "full": {"type": "boolean", "description": "Только для кредита: погасить весь остаток долга"}},
         "required": ["bill_id"], "additionalProperties": False}},
    {"name": "find_options", "description": "Ищет варианты: авиабилеты (air), ЖД билеты (rail) или товары BCC Mall (mall). Для билетов вызывай, только когда клиент назвал город назначения и дату (или «сегодня/завтра»); иначе сначала уточни через suggest_replies. Города: Алматы, Астана, Шымкент, Актау, Атырау, Караганда, Стамбул, Дубай. Откуда по умолчанию — Алматы.",
     "parameters": {"type": "object", "properties": {
         "kind": {"type": "string", "enum": ["air", "rail", "mall"]},
         "from": {"type": "string", "description": "Город отправления, по умолчанию Алматы"},
         "to": {"type": "string", "description": "Город прибытия, по умолчанию Астана"},
         "date": {"type": "string", "description": "ГГГГ-ММ-ДД, «сегодня», «завтра» или «послезавтра»"},
         "query": {"type": "string", "description": "Для mall: что ищем, например «наушники», «айфон»"},
         "max_price": {"type": "number", "description": "Максимальная цена в тенге"},
         "limit": {"type": "integer", "minimum": 1, "maximum": 10}},
         "required": ["kind"], "additionalProperties": False}},
    {"name": "free_slots", "description": "Свободные слоты на ближайшие 3 дня: доставка BCC Mall (delivery), визит в отделение (branch_visit), звонок менеджера (consultation).",
     "parameters": {"type": "object", "properties": {
         "service": {"type": "string", "enum": ["delivery", "branch_visit", "consultation"]},
         "date": {"type": "string", "description": "ГГГГ-ММ-ДД или «завтра»; без даты — 3 дня"}},
         "required": ["service"], "additionalProperties": False}},
    {"name": "create_booking", "description": "Готовит ЧЕРНОВИК брони билета по option_id из find_options. Сумма = цена × пассажиры. Деньги не списывает — клиент подтверждает кнопкой.",
     "parameters": {"type": "object", "properties": {
         "option_id": {"type": "string"},
         "passengers": {"type": "integer", "minimum": 1, "maximum": 6}},
         "required": ["option_id"], "additionalProperties": False}},
    {"name": "create_order", "description": "Готовит ЧЕРНОВИК заказа в BCC Mall по product_id из find_options(kind=mall). Можно выбрать слот доставки из free_slots(delivery) и рассрочку. Деньги не списывает.",
     "parameters": {"type": "object", "properties": {
         "product_id": {"type": "string"},
         "quantity": {"type": "integer", "minimum": 1, "maximum": 5},
         "delivery_slot_id": {"type": "string", "description": "id слота из free_slots(service=delivery)"},
         "installment_months": {"type": "integer", "enum": [0, 6, 12, 24], "description": "0 — без рассрочки"}},
         "required": ["product_id"], "additionalProperties": False}},
    {"name": "deposit_offers", "description": "Подбор депозита: вклады банка со ставками и доходом за срок на сумму клиента, его текущие депозиты (my_deposits) и сколько можно спокойно отложить (suggested: остаток − платежи на 30 дней − подушка). Для «открой депозит», «куда положить деньги», «какой вклад выгоднее», «сколько заработаю на вкладе». Варианты клиент видит карточками и может выбрать тапом.",
     "parameters": {"type": "object", "properties": {
         "amount": {"type": "number", "description": "Сумма вклада в тенге, если клиент назвал. Без суммы — берётся рекомендованная"},
         "term_months": {"type": "integer", "enum": [3, 6, 12], "description": "Срок в месяцах; по умолчанию 12"},
         "need_withdrawals": {"type": "boolean", "description": "true — клиенту важно снимать деньги в любой день"}},
         "additionalProperties": False}},
    {"name": "prepare_deposit_open", "description": "Готовит ЧЕРНОВИК открытия НОВОГО депозита: product_id из deposit_offers (flex — Накопительный, term — Срочный), сумма и срок. Деньги не двигает — клиент подтверждает кнопкой. Пополнить СУЩЕСТВУЮЩИЙ депозит — это prepare_transfer(to_account_id=id депозита).",
     "parameters": {"type": "object", "properties": {
         "product_id": {"type": "string", "enum": list(deposits.PRODUCTS)},
         "amount": {"type": "number", "description": "Сумма первого взноса в тенге"},
         "term_months": {"type": "integer", "enum": [3, 6, 12], "description": "Срок; по умолчанию 12"},
         "from_account_id": {"type": "string", "description": "Счёт списания; по умолчанию main. Не переспрашивай"}},
         "required": ["product_id", "amount"], "additionalProperties": False}},
    {"name": "suggest_replies", "description": "Кнопки быстрых ответов под твоим уточняющим вопросом: клиент нажмёт вместо того, чтобы печатать. Вызывай, когда задаёшь вопрос с понятными вариантами: куда лететь (города), когда (Сегодня/Завтра/Послезавтра), какой вклад, кому перевести. Сам вопрос напиши в ответе текстом.",
     "parameters": {"type": "object", "properties": {
         "replies": {"type": "array", "items": {"type": "string", "maxLength": 40}, "minItems": 2, "maxItems": 6,
                     "description": "Короткие ответы от лица клиента: «Астана», «Завтра», «Накопительный»"}},
         "required": ["replies"], "additionalProperties": False}},
]


def openai_tools() -> list[dict[str, Any]]:
    return [{"type": "function", "function": spec} for spec in SPECS]


# ── исполнители ──
def get_accounts(bank: Bank, _args: dict[str, Any]) -> dict[str, Any]:
    items = [bank.account_view(a) for a in bank.accounts()]
    total = sum(a["balance"] for a in items)
    return {"ok": True, "accounts": items, "total": total, "total_text": plain(total), "main_account_id": "main"}


def _flow(bank: Bank, period: str | None, sign: int, date_from: str | None = None, date_to: str | None = None):
    w = window(period, bank.today, date_from, date_to)
    ops = [t for t in bank.transactions(w) if (t.amount > 0 if sign > 0 else t.amount < 0)]
    return w, ops


def list_transactions(bank: Bank, args: dict[str, Any]) -> dict[str, Any]:
    w = window(args.get("period"), bank.today, args.get("date_from"), args.get("date_to"))
    ops = bank.transactions(w)
    direction = args.get("direction") or "all"
    if direction == "in":
        ops = [t for t in ops if t.amount > 0]
    elif direction == "out":
        ops = [t for t in ops if t.amount < 0]
    elif direction != "all":
        raise ToolError("bad_direction", "direction: in, out или all")
    if args.get("query"):
        q = str(args["query"]).lower()
        ops = [t for t in ops if q in (t.title + " " + t.subtitle).lower() or q in label(t.category).lower()]
    if args.get("category"):
        ops = [t for t in ops if t.category == args["category"]]
    if args.get("account_id"):
        bank.account(str(args["account_id"]))
        ops = [t for t in ops if t.account_id == args["account_id"]]
    limit = max(1, min(int(args.get("limit") or 20), 50))
    income = sum(t.amount for t in ops if t.amount > 0)
    spend = -sum(t.amount for t in ops if t.amount < 0)
    return {"ok": True, "window": w.as_dict(), "direction": direction, "count": len(ops), "income": income, "income_text": plain(income),
            "spend": spend, "spend_text": plain(spend), "items": [bank.tx_view(t) for t in ops[:limit]], "truncated": len(ops) > limit}


def _by_category(ops) -> list[dict[str, Any]]:
    sums: dict[str, int] = defaultdict(int)
    counts: dict[str, int] = defaultdict(int)
    top_src: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for t in ops:
        sums[t.category] += abs(t.amount)
        counts[t.category] += 1
        top_src[t.category][t.title] += abs(t.amount)
    total = sum(sums.values()) or 1
    out = []
    for cid, s in sorted(sums.items(), key=lambda x: -x[1]):
        src = sorted(top_src[cid].items(), key=lambda x: -x[1])
        out.append({"category": cid, "label": label(cid), "total": s, "total_text": plain(s), "share": round(s * 100 / total), "count": counts[cid],
                    "top_sources": [{"title": k, "total": v, "total_text": plain(v)} for k, v in src[:3]]})
    return out


def _sources(ops) -> list[dict[str, Any]]:
    by: dict[str, int] = defaultdict(int)
    order: list[str] = []
    for t in ops:
        if t.title not in by:
            order.append(t.title)
        by[t.title] += abs(t.amount)
    return [{"title": k, "total": by[k], "total_text": plain(by[k])} for k in sorted(order, key=lambda k: -by[k])][:5]


def spending_by_category(bank: Bank, args: dict[str, Any]) -> dict[str, Any]:
    direction = args.get("direction") or "out"
    if direction not in ("in", "out"):
        raise ToolError("bad_direction", "direction: in или out")
    sign = 1 if direction == "in" else -1
    w, ops = _flow(bank, args.get("period"), sign)
    total = sum(abs(t.amount) for t in ops)
    res: dict[str, Any] = {"ok": True, "window": w.as_dict(), "direction": direction, "total": total, "total_text": plain(total), "count": len(ops),
                           "categories": _by_category(ops), "top_sources": _sources(ops)}
    if not ops:
        res["note"] = "За период нет " + ("поступлений" if sign > 0 else "расходов")
    if args.get("compare_previous"):
        pw = previous(w)
        all_prev = bank.transactions(pw)
        prev_ops = [t for t in all_prev if (t.amount > 0 if sign > 0 else t.amount < 0)]
        if not all_prev:
            res["comparison"] = None
            res["comparison_note"] = "Сравнение недоступно: за " + pw.label + " в данных нет операций"
        else:
            prev_total = sum(abs(t.amount) for t in prev_ops)
            diff = total - prev_total
            res["comparison"] = {"window": pw.as_dict(), "total": prev_total, "total_text": plain(prev_total), "diff": diff, "diff_text": plain(abs(diff)),
                                 "change_pct": round(abs(diff) * 100 / prev_total) if prev_total else None,
                                 "trend": "up" if diff > 0 else "down" if diff < 0 else "same"}
    return res


def list_bills(bank: Bank, args: dict[str, Any]) -> dict[str, Any]:
    status = args.get("status") or "due"
    items = [bank.bill_view(b) for b in bank.bills()]
    if status == "due":
        items = [b for b in items if b["status"] == "due" or b["kind"] == "loan" and (b["loan_debt"] or 0) > 0]
    elif status == "paid":
        items = [b for b in items if b["status"] == "paid"]
    main = bank.main().balance
    due_total = sum(b["amount"] for b in items if b["status"] == "due")
    res: dict[str, Any] = {"ok": True, "bills": items, "main_balance": main, "main_balance_text": plain(main), "due_total": due_total, "due_total_text": plain(due_total)}
    loan = bank.loan()
    if loan:
        res["loan"] = {"name": loan.name, "debt": loan.debt, "debt_text": plain(loan.debt), "monthly_payment": min(loan.monthly_payment, loan.debt), "rate": loan.rate}
    if bank.persona.get("expected_income"):
        res["expected_income"] = bank.persona["expected_income"]
    return res


def find_options(bank: Bank, args: dict[str, Any]) -> dict[str, Any]:
    kind = args.get("kind")
    limit = max(1, min(int(args.get("limit") or 5), 10))
    max_price = int(args["max_price"]) if args.get("max_price") else None
    if kind == "mall":
        items = catalog.mall_search(args.get("query"), max_price, limit)
        return {"ok": True, "kind": "mall", "options": items, "count": len(items), "note": None if items else "Ничего не нашли — уточните запрос"}
    if kind not in ("air", "rail"):
        raise ToolError("bad_kind", "kind: air, rail или mall")
    frm = catalog.city_code(args.get("from")) if args.get("from") else "ALA"
    to = catalog.city_code(args.get("to")) if args.get("to") else "NQZ"
    if frm is None or to is None:
        raise ToolError("unknown_city", "Не знаю такой город. Есть: " + ", ".join(c["name"] for c in catalog.CITIES.values()))
    d = catalog.parse_date(args.get("date"), bank.today)
    items = catalog.trips(kind, frm, to, d, bank.today)
    if d == bank.today:
        # Сегодня — только то, что отправляется не раньше чем через час.
        soon = (bank.now.hour + 1) * 60 + bank.now.minute
        items = [o for o in items if int(o["departure"][:2]) * 60 + int(o["departure"][3:]) >= soon]
        if not items:
            return {"ok": True, "kind": kind, "route": catalog.CITIES[frm]["name"] + " → " + catalog.CITIES[to]["name"], "date": d.isoformat(),
                    "options": [], "count": 0, "note": "На сегодня всё уже ушло — посмотрите на завтра"}
    if max_price:
        items = [o for o in items if o["price"] <= max_price]
    return {"ok": True, "kind": kind, "route": catalog.CITIES[frm]["name"] + " → " + catalog.CITIES[to]["name"], "date": d.isoformat(),
            "options": items[:limit], "count": len(items[:limit]), "note": None if items else "Нет вариантов дешевле указанной цены"}


def free_slots(bank: Bank, args: dict[str, Any]) -> dict[str, Any]:
    service = str(args.get("service") or "")
    items = catalog.slots(service, args.get("date"), bank.today)
    return {"ok": True, "service": service, "title": catalog.SLOT_TITLE.get(service), "slots": [s for s in items if s["free"]], "busy_count": sum(1 for s in items if not s["free"])}


def suggest_replies(args: dict[str, Any]) -> dict[str, Any]:
    replies = [str(r).strip()[:40] for r in (args.get("replies") or []) if str(r).strip()]
    if len(replies) < 2:
        raise ToolError("bad_replies", "Нужно от 2 до 6 коротких ответов")
    return {"ok": True, "replies": replies[:6]}


EXECUTORS: dict[str, Callable[..., dict[str, Any]]] = {
    "get_accounts": get_accounts,
    "list_transactions": list_transactions,
    "spending_by_category": spending_by_category,
    "list_bills": list_bills,
    "prepare_transfer": lambda bank, args, ctx="": drafts.prepare_transfer(bank, args, ctx),
    "prepare_bill_payment": drafts.prepare_bill_payment,
    "find_options": find_options,
    "free_slots": free_slots,
    "create_booking": drafts.create_booking,
    "create_order": drafts.create_order,
    "deposit_offers": deposits.offers,
    "prepare_deposit_open": deposits.prepare_open,
    "suggest_replies": lambda bank, args: suggest_replies(args),
}

assert list(EXECUTORS) == TOOL_NAMES == [s["name"] for s in SPECS]


def run_tool(bank: Bank, name: str, args: dict[str, Any] | None, context_text: str = "") -> dict[str, Any]:
    """Выполняет инструмент. Ошибки данных возвращаются как {"ok": false, "error": ...}."""
    if name not in EXECUTORS:
        return {"ok": False, "error": {"code": "unknown_tool", "message": "Нет инструмента " + str(name) + ". Есть: " + ", ".join(TOOL_NAMES)}}
    if args is not None and not isinstance(args, dict):
        return {"ok": False, "error": {"code": "bad_args", "message": "Аргументы должны быть объектом"}}
    try:
        if name == "prepare_transfer":
            return EXECUTORS[name](bank, args or {}, context_text)
        return EXECUTORS[name](bank, args or {})
    except ToolError as e:
        return {"ok": False, "error": {"code": e.code, "message": e.message}}
