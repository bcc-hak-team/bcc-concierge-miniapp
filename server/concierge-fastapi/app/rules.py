"""Запасной режим без модели: разбор фраз и ответы как во фронте (concierge/core/chat-flow.ts).

Цифры берутся теми же инструментами, что и у модели, поэтому совпадают.
"""

from __future__ import annotations

import calendar
import re
from datetime import date
from typing import Any

from . import catalog, deposits
from .bank import Bank
from .fmt import day_month, plain, plural
from .reply import CUR, PREV, attach, btn, empty, follow_for, rows_from
from .tools import run_tool

# ── меню ──
QUESTION = {
    "income": ("Сколько поступило за месяц?", "Айына қанша түсті?"),
    "incomeShort": ("Мои доходы", "Менің кірістерім"),
    "spendB2b": ("На что больше всего потратили?", "Ең көп неге жұмсалды?"),
    "spendB2c": ("На что я больше всего трачу?", "Ең көп неге жұмсаймын?"),
    "spendShort": ("Мои расходы", "Менің шығыстарым"),
    "payroll": ("Хватит ли денег на зарплату?", "Жалақыға ақша жете ме?"),
    "balance": ("Какой остаток на счёте?", "Шотта қанша қалды?"),
    "safe": ("Сколько можно тратить в день?", "Күніне қанша жұмсауға болады?"),
    "report": ("Отчёт за месяц", "Айлық есеп"),
    "compare": ("Сравнить с прошлым месяцем", "Өткен аймен салыстыру"),
    "accounts": ("Мои счета", "Менің шоттарым"),
    "bills": ("Что нужно оплатить?", "Нені төлеу керек?"),
}


def q(key: str, lang: str) -> str:
    ru, kk = QUESTION[key]
    return kk if lang == "kk" else ru


def starters(bank: Bank, lang: str = "ru") -> list[dict[str, Any]]:
    out = []
    flows = run_tool(bank, "list_transactions", {"period": CUR, "limit": 1})
    if flows["income"]:
        out.append(btn("income", q("income", lang), CUR))
    if flows["spend"]:
        out.append(btn("spend", q("spendB2b" if bank.mode == "b2b" else "spendB2c", lang), CUR))
    if bank.mode == "b2b" and bank.persona.get("payroll"):
        out.append(btn("payroll", q("payroll", lang)))
    if bank.mode == "b2c":
        out.append(btn("safe", q("safe", lang)))
    out.append(btn("balance", q("balance", lang)))
    return out[:3]


def tiles(bank: Bank, lang: str = "ru") -> list[dict[str, Any]]:
    kk = lang == "kk"
    loan = bank.loan()
    loan_sub = (plain(min(loan.monthly_payment, loan.debt)) + (" төлем" if kk else " платёж")) if loan and loan.debt else ("Несие жоқ" if kk else "Кредитов нет")
    return [
        {"action_id": "tickets", "icon": "airplaneup", "label": "Билеттер" if kk else "Билеты", "sub": "Авиа және ТЖ" if kk else "Авиа и ЖД", "tone": "sky"},
        {"action_id": "mall", "icon": "shop", "label": "BCC Mall", "sub": "Тапсырыс беру" if kk else "Сделать заказ", "tone": "purple"},
        {"action_id": "ops", "icon": "history", "label": "Транзакциялар" if kk else "Мои транзакции", "sub": "30 күн" if kk else "За 30 дней", "tone": "emerald"},
        {"action_id": "loan", "icon": "calculator", "label": "Несиені өтеу" if kk else "Погасить кредит", "sub": loan_sub, "tone": "honey"},
    ]


def all_questions(bank: Bank, lang: str = "ru") -> list[dict[str, Any]]:
    out = [btn("income", q("incomeShort", lang), CUR), btn("spend", q("spendShort", lang), CUR), btn("income", q("income", lang), CUR),
           btn("spend", q("spendB2b" if bank.mode == "b2b" else "spendB2c", lang), CUR), btn("income.compare", q("compare", lang))]
    if bank.mode == "b2b" and bank.persona.get("payroll"):
        out.append(btn("payroll", q("payroll", lang)))
    if bank.mode == "b2c":
        out.append(btn("safe", q("safe", lang)))
    out += [btn("balance", q("balance", lang)), btn("accounts", q("accounts", lang)), btn("bills", q("bills", lang)), btn("report", q("report", lang), CUR)]
    return out


# ── ответы по действиям ──
def _lead(res: dict[str, Any], period: str) -> str:
    return ("За последние 30 дней, " if period == CUR else "За предыдущие 30 дней, ") + res["window"]["label"] + ","


def _flow(bank: Bank, topic: str, period: str) -> dict[str, Any]:
    income = topic == "income"
    res = run_tool(bank, "spending_by_category", {"period": period, "direction": "in" if income else "out"})
    r = empty()
    other = PREV if period == CUR else CUR
    if not res["count"]:
        r["text"] = _lead(res, period) + (" поступлений" if income else " расходов") + " не было."
        o = run_tool(bank, "spending_by_category", {"period": other, "direction": "in" if income else "out"})
        if o["count"]:
            r["follow"] = [btn(topic, "За прошлый месяц" if period == CUR else "За последние 30 дней", other)]
        return r
    top = res["top_sources"]
    where = "на счёт" if bank.mode == "b2b" else "на ваши счета"
    text = _lead(res, period) + ((" " + where + " поступило ") if income else " списано ") + res["total_text"] + "."
    if len(top) == 1:
        text += (" Всё — от «" if income else " Всё — «") + top[0]["title"] + "»."
    else:
        share = round(top[0]["total"] * 100 / res["total"])
        text += " Больше всего — «" + top[0]["title"] + "» (" + top[0]["total_text"] + ("" if income else ", " + str(share) + "%") + ") и «" + top[1]["title"] + "» (" + top[1]["total_text"] + ")."
    r["text"] = text
    r["follow"] = [btn(topic + ".ops", "Показать поступления" if income else "Показать расходы", period),
                   btn(topic + ".compare", "Сравнить с прошлым месяцем") if period == CUR else btn(topic, "За последние 30 дней", CUR)]
    return r


def _list(bank: Bank, topic: str, period: str) -> dict[str, Any]:
    income = topic == "income"
    res = run_tool(bank, "list_transactions", {"period": period, "direction": "in" if income else "out", "limit": 50})
    r = empty()
    if not res["count"]:
        r["text"] = ("Поступлений " if income else "Расходов ") + res["window"]["label"] + " нет."
        return r
    n = res["count"]
    r["text"] = ("Поступления " if income else "Расходы ") + res["window"]["label"] + ": " + str(n) + " " + plural(n, "операция", "операции", "операций") + " на " + (res["income_text"] if income else res["spend_text"]) + "."
    r["rows"] = rows_from(res["items"])
    r["follow"] = [btn(topic + ".compare", "Сравнить с прошлым месяцем") if period == CUR else btn(topic + ".ops", "За последние 30 дней", CUR),
                   btn("spend", "А расходы?", period) if income else btn("income", "А поступления?", period)]
    return r


def _compare(bank: Bank, topic: str) -> dict[str, Any]:
    income = topic == "income"
    res = run_tool(bank, "spending_by_category", {"period": CUR, "direction": "in" if income else "out", "compare_previous": True})
    label = "Поступления" if income else "Расходы"
    r = empty()
    comp = res.get("comparison")
    if comp is None:
        r["text"] = "Сравнение недоступно: " + res["comparison_note"].split(": ", 1)[1] + ". " + label + " за последние 30 дней — " + res["total_text"] + "."
        r["follow"] = [btn(topic + ".ops", "Показать поступления" if income else "Показать расходы", CUR)]
        return r
    text = label + " за последние 30 дней — " + res["total_text"]
    if not comp["total"]:
        text += ", а за предыдущие 30 дней их не было."
    elif comp["trend"] == "same":
        text += " — столько же, сколько за предыдущие 30 дней."
    else:
        text += ": на " + comp["diff_text"] + " (" + str(comp["change_pct"]) + "%) " + ("больше" if comp["trend"] == "up" else "меньше") + ", чем за предыдущие 30 дней (" + comp["total_text"] + ")."
    r["text"] = text
    r["follow"] = [btn(topic + ".ops", "Показать поступления" if income else "Показать расходы", CUR), btn(topic, "Что было в прошлом месяце?", PREV)]
    return r


def _payroll(bank: Bank) -> dict[str, Any]:
    res = run_tool(bank, "list_bills", {"status": "all"})
    pay = next((b for b in res["bills"] if b["kind"] == "payroll"), None)
    r = empty()
    if pay is None:
        r["text"] = "В данных этого профиля нет графика зарплаты."
        r["follow"] = [btn("balance", "Какой остаток?")]
        return r
    bal = res["main_balance"]
    left = bal - pay["amount"]
    days = pay["in_days"]
    when = "через " + str(days) + " " + plural(days, "день", "дня", "дней")
    if left >= 0:
        r["text"] = "Да, хватает. Зарплата " + pay["amount_text"] + " " + when + ", на счёте " + plain(bal) + " — после выплаты останется " + plain(left) + "."
    else:
        gap = -left
        r["text"] = "Пока не хватает " + plain(gap) + ". Зарплата " + pay["amount_text"] + " " + when + ", на счёте " + plain(bal) + "."
        exp = res.get("expected_income")
        if exp:
            r["text"] += (" Ожидаемое поступление " + plain(exp) + " закроет разрыв.") if exp >= gap else (" Даже с ожидаемым поступлением " + plain(exp) + " не хватит " + plain(gap - exp) + ".")
    r["follow"] = [btn("income", "Сколько поступило за месяц?", CUR), btn("report", "Отчёт за месяц", CUR)]
    return r


def _balance(bank: Bank) -> dict[str, Any]:
    res = run_tool(bank, "get_accounts", {})
    main = next(a for a in res["accounts"] if a["id"] == "main")
    r = empty()
    r["text"] = ("На бизнес-счёте" if bank.mode == "b2b" else "На карте") + " сейчас " + main["balance_text"] + "."
    if res["total"] != main["balance"]:
        r["text"] += " Всего на всех счетах — " + res["total_text"] + "."
    r["follow"] = [btn("accounts", "Мои счета"), btn("income", "Сколько поступило за месяц?", CUR)]
    return r


def _safe(bank: Bank) -> dict[str, Any]:
    t = bank.today
    days = max(1, calendar.monthrange(t.year, t.month)[1] - t.day + 1)
    bal = bank.main().balance
    safe = bal // days // 100 * 100
    r = empty()
    r["text"] = "Сегодня можно тратить " + plain(safe) + " в день: на карте " + plain(bal) + ", до конца месяца " + str(days) + " " + plural(days, "день", "дня", "дней") + "."
    r["follow"] = [btn("spend", "На что я больше всего трачу?", CUR), btn("income", "Сколько поступило за месяц?", CUR)]
    return r


def _report(bank: Bank, period: str) -> dict[str, Any]:
    out_ = run_tool(bank, "spending_by_category", {"period": period, "direction": "out", "compare_previous": period == CUR})
    in_ = run_tool(bank, "spending_by_category", {"period": period, "direction": "in"})
    r = empty()
    attach(r, "spending_by_category", {}, out_)
    net = in_["total"] - out_["total"]
    r["report"]["income_text"] = in_["total_text"]
    r["text"] = "Поступления " + in_["total_text"] + ", расходы " + out_["total_text"] + " — " + (("денег пришло больше, чем ушло, на " + plain(net)) if net >= 0 else ("ушло больше, чем пришло, на " + plain(-net))) + ". Это движение по счёту, не прибыль."
    r["follow"] = [btn("income.ops", "Показать поступления", period), btn("spend.ops", "Показать расходы", period)]
    return r


def _ops(bank: Bank) -> dict[str, Any]:
    res = run_tool(bank, "list_transactions", {"period": CUR, "limit": 50})
    r = empty()
    if not res["count"]:
        r["text"] = "За последние 30 дней операций нет."
        return r
    n = res["count"]
    r["text"] = "Операции " + res["window"]["label"] + ": " + str(n) + " " + plural(n, "операция", "операции", "операций") + ". Пришло " + res["income_text"] + ", ушло " + res["spend_text"] + "."
    r["rows"] = rows_from(res["items"])
    r["follow"] = [btn("income", "Сколько поступило?", CUR), btn("spend", "На что потратили?", CUR)]
    return r


AIR_CITIES = ["Астана", "Шымкент", "Актау", "Стамбул", "Дубай"]
RAIL_TO = ["Астана", "Шымкент", "Караганда", "Атырау"]
DAYS = ["Сегодня", "Завтра", "Послезавтра"]


def trip_step(bank: Bank, trip: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """Билет по шагам: куда → когда → варианты. Возвращает ответ и незаконченную поездку (или None)."""
    kind = trip.get("kind") or "air"
    frm = trip.get("from") or "ALA"
    r = empty()
    if not trip.get("to"):
        r["text"] = ("Куда летите и когда? Вылет — из " if kind == "air" else "Куда едете и когда? Отправление — из ") + catalog.CITIES[frm]["name"] + "."
        r["follow"] = [btn("say", c) for c in (AIR_CITIES if kind == "air" else RAIL_TO) if catalog.city_code(c) != frm]
        return r, {**trip, "kind": kind}
    route = catalog.CITIES[frm]["name"] + " → " + catalog.CITIES[trip["to"]]["name"]
    if not trip.get("date"):
        r["text"] = "На какую дату смотреть " + ("рейсы " if kind == "air" else "поезда ") + route + "?"
        r["follow"] = [btn("say", d) for d in DAYS]
        return r, {**trip, "kind": kind}
    res = run_tool(bank, "find_options", {"kind": kind, "from": frm, "to": trip["to"], "date": trip["date"]})
    if not res.get("ok"):
        r["text"] = res["error"]["message"]
        if res["error"]["code"] == "no_route" and kind == "rail":
            r["follow"] = [btn("say", "Тогда самолётом")]
        return r, None
    if not res["options"]:
        r["text"] = res.get("note") or "Вариантов нет — попробуйте другую дату."
        r["follow"] = [btn("say", "Завтра"), btn("say", "Послезавтра")]
        return r, {**trip, "kind": kind, "date": None}
    r["options"] = res["options"]
    when = day_month(date.fromisoformat(res["date"]))
    r["text"] = ("Рейсы " if kind == "air" else "Поезда ") + res["route"] + " на " + when + ". Выберите вариант — бронь подтвердите на следующем шаге."
    r["follow"] = [btn("ticket.rail", "Лучше поездом")] if kind == "air" else [btn("ticket.air", "Лучше самолётом")]
    r["trip_done"] = {"from": frm, "to": trip["to"], "date": trip["date"]}
    return r, None


def trip_from_text(t: str, today: date) -> dict[str, Any]:
    """Город, откуда, дата и вид транспорта из фразы."""
    out: dict[str, Any] = {}
    words = t.split(" ")
    for i, w in enumerate(words):
        code = catalog.city_code(w) if len(w) >= 4 else None
        if not code:
            continue
        if i > 0 and words[i - 1] in ("из", "с", "со"):
            out["from"] = code
        else:
            out["to"] = code
    if re.search(r"послезавтра", t):
        out["date"] = "послезавтра"
    elif re.search(r"завтра", t):
        out["date"] = "завтра"
    elif re.search(r"сегодня", t):
        out["date"] = "сегодня"
    else:
        m = re.search(r"\b(\d{1,2})\s+(" + "|".join(MONTH_STEMS) + r")\w*", t)
        if m:
            month = MONTH_STEMS.index(m.group(2)) + 1
            day = int(m.group(1))
            try:
                d = date(today.year, month, day)
                if d < today:
                    d = date(today.year + 1, month, day)
                out["date"] = d.isoformat()
            except ValueError:
                pass
    if re.search(r"поезд|жд|ктж|вагон|купе|плацкарт", t):
        out["kind"] = "rail"
    elif re.search(r"самолет|авиа|рейс|перелет|лет(еть|им|ит)", t):
        out["kind"] = "air"
    return out


MONTH_STEMS = ["январ", "феврал", "март", "апрел", "ма", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"]


def trip_reply(bank: Bank, trip: dict[str, Any], state: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """Шаг поездки и новый контекст: незаконченная поездка — в trip, показанная — в trip_done."""
    reply, pending = trip_step(bank, trip)
    new = {k: v for k, v in state.items() if k not in ("trip",)}
    if pending:
        new["trip"] = pending
    done = reply.pop("trip_done", None)
    if done:
        new["trip_done"] = done
    return reply, new


def _tickets(bank: Bank, kind: str | None) -> dict[str, Any]:
    r = empty()
    if not kind:
        r["text"] = "Забронирую билет прямо здесь. Чем удобнее добраться?"
        r["follow"] = [btn("ticket.air", "Авиабилеты"), btn("ticket.rail", "ЖД билеты")]
        return r
    return trip_step(bank, {"kind": kind})[0]


MALL_STOP = re.compile(r"\b(закажи|заказать|заказ|оформи|купи|купить|хочу|нужен|нужна|нужно|мне|пожалуйста|в|во|на|с|со|из|bcc|бцк|mall|молл|доставк\w*|завтра|сегодня|послезавтра|товар\w*)\b")


def mall_query(text: str) -> str:
    return re.sub(r"\s+", " ", MALL_STOP.sub(" ", normalize(text))).strip()


def _mall(bank: Bank, text: str = "") -> dict[str, Any]:
    q = mall_query(text) if text else ""
    r = empty()
    if q:
        res = run_tool(bank, "find_options", {"kind": "mall", "query": q, "limit": 4})
        if res.get("ok") and res["options"]:
            r["options"] = res["options"]
            r["text"] = ("Нашёл в BCC Mall. " if len(res["options"]) > 1 else "Есть в BCC Mall. ") + "Выберите товар — заказ оформлю здесь, оплату подтвердите."
            r["follow"] = [btn("mall", "Всё популярное")]
            return r
    res = run_tool(bank, "find_options", {"kind": "mall", "limit": 4})
    r["options"] = res["options"]
    r["text"] = ("По запросу «" + q + "» ничего нет — вот популярное в BCC Mall." if q else "Популярное в BCC Mall.") + " Выберите товар — заказ оформлю здесь, оплату подтвердите."
    return r


ORDINALS = [(r"\b(перв\w*|1)\b", 0), (r"\b(втор\w*|2)\b", 1), (r"\b(трет\w*|3)\b", 2), (r"\b(четв[её]рт\w*|4)\b", 3), (r"\bпоследн\w*", -1)]


def ordinal_pick(text: str, options: list[str]) -> str | None:
    """«давай второй», «беру первый», «самый дешёвый» → id варианта из последнего показанного списка."""
    if not options:
        return None
    t = normalize(text)
    if len(t.split()) > 6:
        return None
    for rx, i in ORDINALS:
        if re.search(rx, t) and (i == -1 or i < len(options)):
            return options[i]
    return None


def _loan(bank: Bank, action: str) -> dict[str, Any]:
    loan = bank.loan()
    r = empty()
    if loan is None or loan.debt <= 0:
        r["text"] = ("Кредит «" + loan.name + "» погашен полностью — долга нет.") if loan else "Активных кредитов нет."
        r["follow"] = [btn("ops", "Мои транзакции")]
        return r
    if action == "loan":
        bill = bank.bill_view(bank.bill("loan"))
        r["text"] = "«" + loan.name + "»: остаток долга " + plain(loan.debt) + ", ставка " + loan.rate + ". Следующий платёж " + bill["amount_text"] + " — до " + bill["due_text"] + "."
        r["follow"] = [btn("loan.pay", "Внести платёж · " + bill["amount_text"]), btn("loan.full", "Погасить полностью")]
        return r
    args: dict[str, Any] = {"bill_id": "loan"}
    if action == "loan.full":
        args["amount"] = loan.debt
    res = run_tool(bank, "prepare_bill_payment", args)
    attach(r, "prepare_bill_payment", args, res)
    r["text"] = "Проверьте платёж. Деньги спишутся с основного счёта только после подтверждения." if res.get("ok") else res["error"]["message"]
    return r


def _bills(bank: Bank) -> dict[str, Any]:
    res = run_tool(bank, "list_bills", {})
    r = empty()
    attach(r, "list_bills", {}, res)
    due = [b for b in res["bills"] if b["status"] == "due"]
    if not due:
        r["text"] = "Неоплаченных счетов нет."
        return r
    first = due[0]
    r["text"] = "К оплате " + str(len(due)) + " " + plural(len(due), "счёт", "счёта", "счетов") + " на " + res["due_total_text"] + ". Ближайший — «" + first["title"] + "» " + first["amount_text"] + " до " + first["due_text"] + "."
    if any(not b["enough_on_main"] for b in due):
        r["text"] += " На основном счёте не на всё хватает."
    from .reply import follow_for
    r["follow"] = follow_for("list_bills", {}, res, bank.mode)
    return r


def pick_option(bank: Bank, option_id: str, passengers: int = 1) -> dict[str, Any]:
    dep = deposits.parse_option(option_id)
    if dep:
        args = {"product_id": dep[0], "term_months": dep[1], "amount": dep[2]}
        res = run_tool(bank, "prepare_deposit_open", args)
        r = empty()
        attach(r, "prepare_deposit_open", args, res)
        r["text"] = res["error"]["message"] if not res.get("ok") else "Проверьте условия. Деньги переведутся на новый вклад только после подтверждения кнопкой."
        return r
    is_mall = option_id.startswith("mall-")
    name = "create_order" if is_mall else "create_booking"
    args = {"product_id": option_id} if is_mall else {"option_id": option_id, "passengers": passengers}
    res = run_tool(bank, name, args)
    r = empty()
    attach(r, name, args, res)
    if not res.get("ok"):
        r["text"] = res["error"]["message"]
    else:
        r["text"] = "Проверьте заказ. Оплата пройдёт только после подтверждения." if is_mall else "Проверьте бронь. Деньги спишутся только после подтверждения."
    return r


def fallback(bank: Bank, lang: str = "ru") -> dict[str, Any]:
    r = empty()
    r["text"] = ("Я ваш персональный AI-помощник BCC и помогу с финансами бизнеса. Спросите о счетах, поступлениях, расходах или платежах. Если вопрос срочный — обратитесь в поддержку по номеру 666."
                 if bank.mode == "b2b" else "Я ваш персональный AI-помощник BCC и помогу с вашими счетами, операциями и возможностями приложения. Напишите вопрос своими словами. Если вопрос срочный — обратитесь в поддержку по номеру 666.")
    r["follow"] = starters(bank, lang)
    r["unknown"] = True  # фронт может отдать фразу своим локальным сценариям
    return r


ACTIONS = ("income", "income.ops", "income.compare", "spend", "spend.ops", "spend.compare", "payroll", "balance", "accounts", "safe",
           "report", "profit", "ops", "tickets", "ticket.air", "ticket.rail", "mall", "loan", "loan.pay", "loan.full", "bills",
           "deposit", "deposit.3", "deposit.6", "deposit.12")


def run_action(bank: Bank, action_id: str, period: str | None = None) -> dict[str, Any]:
    p = period if period in (CUR, PREV) else CUR
    if action_id in ("income", "spend"):
        return _flow(bank, action_id, p)
    if action_id in ("income.ops", "spend.ops"):
        return _list(bank, action_id.split(".")[0], p)
    if action_id in ("income.compare", "spend.compare"):
        return _compare(bank, action_id.split(".")[0])
    if action_id == "payroll":
        return _payroll(bank) if bank.mode == "b2b" else _safe(bank)
    if action_id == "balance":
        return _balance(bank)
    if action_id == "accounts":
        r = empty()
        res = run_tool(bank, "get_accounts", {})
        attach(r, "get_accounts", {}, res)
        r["text"] = "Счета бизнеса:" if bank.mode == "b2b" else "Ваши счета и карты:"
        r["follow"] = [btn("income", "Сколько поступило за месяц?", CUR)]
        return r
    if action_id == "safe":
        return _safe(bank)
    if action_id == "report":
        return _report(bank, p)
    if action_id == "profit":
        r = empty()
        r["text"] = "Прибыль не считаю: в данных есть только движение денег по счёту, без себестоимости и начислений. Поступления — это ещё не прибыль."
        r["follow"] = [btn("income", "Сколько поступило за месяц?", CUR), btn("report", "Отчёт за месяц", CUR)]
        return r
    if action_id == "ops":
        return _ops(bank)
    if action_id == "tickets":
        return _tickets(bank, None)
    if action_id in ("ticket.air", "ticket.rail"):
        return _tickets(bank, action_id.split(".")[1])
    if action_id == "mall":
        return _mall(bank)

    if action_id in ("loan", "loan.pay", "loan.full"):
        return _loan(bank, action_id)
    if action_id == "bills":
        return _bills(bank)
    if action_id.startswith("deposit"):
        months = int(action_id.split(".")[1]) if "." in action_id else None
        return deposit_offers(bank, {"term_months": months} if months else {})
    return fallback(bank)


def deposit_offers(bank: Bank, args: dict[str, Any]) -> dict[str, Any]:
    res = run_tool(bank, "deposit_offers", args)
    r = empty()
    if not res.get("ok"):
        r["text"] = res["error"]["message"]
        return r
    attach(r, "deposit_offers", args, res)
    best = res["options"][0]
    tip = res["suggested"]
    lead = ("Спокойно отложить можно " + tip["amount_text"] + " (" + tip["explain"] + "). ") if tip["amount"] and "amount" not in args else ""
    mine = res["my_deposits"]
    have = (" Уже есть «" + mine[0]["name"] + "» — " + mine[0]["balance_text"] + "; его можно пополнить, а новый вклад откроется отдельно.") if mine else ""
    r["text"] = lead + best["title"] + ": " + best["amount_text"] + " на " + str(best["term_months"]) + " мес принесут +" + best["income_text"] + "." + have + " Выберите вклад — подготовлю открытие."
    r["follow"] = follow_for("deposit_offers", args, res, bank.mode)
    return r


# ── разбор свободной фразы ──
def normalize(text: str) -> str:
    t = (text or "").lower().replace("ё", "е")
    t = re.sub(r"[.,!?;:«»\"'()\-–—…]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def lev(a: str, b: str) -> int:
    row = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        prev, row[0] = row[0], i
        for j in range(1, len(b) + 1):
            cur = row[j]
            row[j] = min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] != b[j - 1]))
            prev = cur
    return row[-1]


NO_FUZZY = re.compile(r"^(прошл|предыдущ|последн|текущ|месяц|неделю)")


def stem_hit(word: str, stem: str) -> bool:
    if word.startswith(stem):
        return True
    if NO_FUZZY.match(word) or len(stem) < 5 or len(word) < len(stem) - 1:
        return False
    return any(k <= len(word) and lev(word[:k], stem) <= 1 for k in range(len(stem) - 1, len(stem) + 2))


def any_stem(words: list[str], stems: list[str]) -> bool:
    return any(stem_hit(w, s) for w in words for s in stems)


INCOME = ["доход", "поступ", "пришл", "пришел", "зачисл", "приход", "выручк", "кіріс", "кирис", "түсім", "тусим", "түсті"]
SPEND = ["расход", "траты", "трат", "потрат", "тратим", "трачу", "списан", "затрат", "шығыс", "шыгыс"]
BALANCE = ["остат", "баланс", "қалдық", "калдык"]
LIST = ["покаж", "список", "операц", "детал", "подробн", "выписк"]
PROFIT = ["прибыл", "маржа", "марж", "пайда"]
REPORT = ["отчет", "сводк", "есеп"]
COMPARE = ["сравн", "динамик", "салыстыр"]


def period_of(t: str) -> str | None:
    if re.search(r"прошл|предыдущ|в том месяце|өткен|откен", t):
        return PREV
    if re.search(r"этот месяц|этом месяце|текущ|сейчас|последн|за месяц|30 дней|осы ай", t):
        return CUR
    return None


def _base(a: str | None) -> str | None:
    return {"income.compare": "income", "spend.compare": "spend"}.get(a or "", a)


def parse_amount(t: str) -> int | None:
    m = re.search(r"(\d[\d\s]*(?:[.,]\d+)?)\s*(млн|миллион\w*|тыс\w*|т\b|к\b|k\b)?", t)
    if not m:
        words = {"сто тысяч": 100000, "пятьдесят тысяч": 50000, "двадцать тысяч": 20000, "десять тысяч": 10000, "тысячу": 1000}
        for w, v in words.items():
            if w in t:
                return v
        return None
    n = float(m.group(1).replace(" ", "").replace(",", "."))
    unit = m.group(2) or ""
    if unit.startswith(("млн", "миллион")):
        n *= 1_000_000
    elif unit.startswith(("тыс", "т", "к", "k")):
        n *= 1000
    return int(n) if n > 0 else None


def interpret(text: str, state: dict[str, Any], bank: Bank) -> dict[str, Any]:
    """{"kind": "run", "action_id", "period"} | {"kind": "clarify", "reply"} | {"kind": "transfer", ...} | {"kind": "none"}."""
    t = normalize(text)
    if not t:
        return {"kind": "none"}
    words = t.split(" ")
    asked = period_of(t)
    period = asked or (state.get("period") if state.get("last") else None) or CUR
    run = lambda a, p=CUR: {"kind": "run", "action_id": a, "period": p}

    if re.search(r"транзакц|мои операци|история операц|последние операц|все операци", t):
        return run("ops")
    rail = any(re.fullmatch(r"поезд|поезда|поездом|жд|ктж|вагон|купе|плацкарт", w) for w in words)
    air = any(re.fullmatch(r"авиа|авиабилет|авиабилеты|самолет|самолетом|рейс|рейсы|перелет", w) for w in words)
    pending = state.get("trip")
    if (rail or air or any_stem(words, ["билет", "забронир", "бронь", "бронир"])) and not re.search(r"купил|ерлан|дарил", t):
        found = trip_from_text(t, bank.today)
        return {"kind": "trip", "trip": {"kind": "rail" if rail else "air", **found}}
    if pending:
        found = trip_from_text(t, bank.today)
        if found.get("to") or found.get("date") or found.get("from"):
            return {"kind": "trip", "trip": {**pending, **found}}
    if re.search(r"bcc ?mall|бцк ?молл|молл|mall", t) or re.search(r"(закажи|заказать|купи|купить) (товар|телефон|айфон|iphone|наушник|пылесос|кофемашин)", t):
        return {"kind": "mall", "text": text}
    if re.search(r"кредит|ипотек|займ|несие", t) and re.search(r"погас|оплат|внес|плат|долг|закр|досрочн|мой кредит|мои кредит|остаток|өте", t):
        full = re.search(r"полност|досрочн|целиком|закры|весь", t)
        pay = re.search(r"внес|оплат|ежемесячн", t)
        return run("loan.full" if full else "loan.pay" if pay else "loan")
    if re.search(r"сч[её]т\w* к оплате|что (нужно |надо )?(оплатить|платить)|ближайшие платеж|какие платеж", t):
        return run("bills")
    if re.search(r"депозит|вклад|накопит|сбережен|копить|отложить под процент", t) and not re.search(r"сколько (у меня )?на|остат|баланс|^мои (депозит|вклад)", t):
        amount = parse_amount(t)
        if amount and re.search(r"пополн|положи|переведи|закинь|добав", t) and not re.search(r"нов|откр", t):
            return {"kind": "transfer", "amount": amount, "text": text}
        return {"kind": "deposit", "amount": amount}
    if re.search(r"переведи|перевести|отправь|скинь|перевод ", t):
        amount = parse_amount(t)
        if amount:
            return {"kind": "transfer", "amount": amount, "text": text}
    if re.search(r"можно тратить|могу тратить|могу потратить|сколько тратить в день|в день тратить", t):
        return run("safe")
    if any_stem(words, PROFIT) or (bank.mode == "b2b" and "заработал" in t):
        return run("profit", period)
    income = any_stem(words, INCOME) or (bank.mode == "b2c" and re.search(r"зарплат|заработал", t) is not None)
    spend = any_stem(words, SPEND) or re.search(r"куда ушл|на что ушл|на что больше", t) is not None
    lst = any_stem(words, LIST)
    if bank.mode == "b2b" and re.search(r"зарплат|ведомост|фот\b|кассов\w* разрыв|хватит ли|хватит денег|жалақы|жалакы", t):
        return run("payroll")
    if any_stem(words, COMPARE) or re.search(r"чем в прошлом|по сравнению", t):
        topic = "spend" if spend and not income else "income" if income else ("spend" if _base(state.get("last")) == "spend" else "income")
        return run(topic + ".compare")
    if any_stem(words, REPORT) or re.search(r"ai cfo|aicfo", t):
        return run("report", period)
    if income and not spend:
        return run("income.ops" if lst else "income", period)
    if spend and not income:
        return run("spend.ops" if lst else "spend", period)
    if income and spend:
        return run("report", period)
    if any_stem(words, BALANCE) or re.search(r"сколько (у меня )?денег на|на счету|на счете|на карте", t):
        return run("balance")
    if re.search(r"^(мои |покажи (мои )?)?(сч[её]та|карты|сч[её]та и карты|депозиты|вклады)$", t):
        return run("accounts")
    last = _base(state.get("last"))
    if re.fullmatch(r"покажи|показать|подробнее|детали|список|покажи операции|покажи список", t) and last in ("income", "spend"):
        return run(last + ".ops", state.get("period") or CUR)
    if asked and len(words) <= 6 and last in ("income", "spend", "income.ops", "spend.ops", "report"):
        return run(last, asked)
    if asked and len(words) <= 6:
        r = empty()
        r["text"] = "Что показать " + ("за прошлый месяц" if asked == PREV else "за последние 30 дней") + "?"
        r["follow"] = [btn("income", "Поступления", asked), btn("spend", "Расходы", asked)]
        return {"kind": "clarify", "reply": r}
    if re.search(r"денег|деньги|ақша|акша|финанс", t) and len(words) <= 5:
        r = empty()
        r["text"] = "Что показать: остаток или поступления?"
        r["follow"] = [btn("balance", "Остаток"), btn("income", "Поступления", CUR)]
        return {"kind": "clarify", "reply": r}
    picked = ordinal_pick(text, state.get("options") or [])
    if picked:
        return {"kind": "pick", "option_id": picked}
    return {"kind": "none"}


def transfer_from_text(bank: Bank, amount: int, text: str) -> dict[str, Any]:
    t = normalize(text)
    args: dict[str, Any] = {"amount": amount}
    if re.search(r"депозит|накопител|овернайт|сбережен", t):
        acc = next((a for a in bank.accounts() if a.kind == "deposit"), None)
        if acc:
            args["to_account_id"] = acc.account_id
    if "to_account_id" not in args:
        names = {"мам": "Мама", "асет": "Асет", "ерлан": "Ерлан", "roasters": "Coffee Roasters KZ", "food master": "Food Master"}
        for k, v in names.items():
            if k in t:
                args["to_name"] = v
                break
    if "to_account_id" not in args and "to_name" not in args:
        m = re.search(r"(?:на|получателю|для)\s+([а-яa-z]+\s*[а-яa-z]*)", t)
        args["to_name"] = (m.group(1).strip().title() if m else "Новый получатель")
    res = run_tool(bank, "prepare_transfer", args, context_text=text)
    r = empty()
    attach(r, "prepare_transfer", args, res)
    if res.get("blocked"):
        r["text"] = "Перевод остановлен: " + ", ".join(res["signals"]).lower() + ". " + res["advice"]
    elif res.get("ok"):
        r["text"] = "Проверьте перевод. Деньги уйдут только после подтверждения кнопкой."
    else:
        r["text"] = res["error"]["message"]
    return r


def answer(bank: Bank, text: str, state: dict[str, Any], lang: str = "ru") -> tuple[dict[str, Any], dict[str, Any]]:
    """Ответ правилами и новый контекст разговора."""
    intent = interpret(text, state, bank)
    if intent["kind"] == "run":
        r = run_action(bank, intent["action_id"], intent["period"])
        last = intent["action_id"] if intent["action_id"] in ("income", "spend", "income.ops", "spend.ops", "report", "income.compare", "spend.compare") else state.get("last")
        return r, {"last": _base(last) if last and last.endswith("compare") else last, "period": intent["period"]}
    if intent["kind"] == "clarify":
        return intent["reply"], state
    if intent["kind"] == "mall":
        return _mall(bank, intent["text"]), state
    if intent["kind"] == "pick":
        return pick_option(bank, intent["option_id"]), state
    if intent["kind"] == "transfer":
        return transfer_from_text(bank, intent["amount"], intent["text"]), state
    if intent["kind"] == "trip":
        return trip_reply(bank, intent["trip"], state)
    if intent["kind"] == "deposit":
        return deposit_offers(bank, {"amount": intent["amount"]} if intent["amount"] else {}), state
    return fallback(bank, lang), state
