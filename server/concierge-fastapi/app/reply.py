"""Ответ чата в формате фронта: текст модели или правил + вложения, которые собирает код."""

from __future__ import annotations

from typing import Any

CUR = "last_30_days"
PREV = "prev_30_days"


def empty() -> dict[str, Any]:
    return {"text": "", "follow": [], "rows": None, "options": None, "deal": None, "report": None, "accounts": None, "bills": None, "slots": None, "blocked": None, "unknown": False}


def btn(action_id: str, label: str, period: str | None = None) -> dict[str, Any]:
    return {"action_id": action_id, "label": label, "period": period}


def rows_from(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{"id": t["id"], "title": t["title"], "sub": t["sub"], "amount": t["amount"], "amount_text": t["amount_text"], "plus": t["amount"] > 0} for t in items]


def report_from(res: dict[str, Any]) -> dict[str, Any]:
    cats = res.get("categories") or []
    comp = res.get("comparison")
    return {
        "title": "Поступления" if res["direction"] == "in" else "Расходы",
        "period": res["window"]["label"],
        "total": res["total"],
        "total_text": res["total_text"],
        "categories": [{"id": c["category"], "name": c["label"], "amount": c["total"], "amount_text": c["total_text"], "share": c["share"]} for c in cats[:5]],
        "comparison": None if not comp else {"total_text": comp["total_text"], "diff_text": comp["diff_text"], "change_pct": comp["change_pct"], "trend": comp["trend"], "period": comp["window"]["label"]},
        "comparison_note": res.get("comparison_note"),
    }


def attach(reply: dict[str, Any], name: str, args: dict[str, Any], res: dict[str, Any]) -> None:
    """Добавляет вложения из результата инструмента этого хода."""
    if not res.get("ok"):
        if res.get("blocked"):
            reply["blocked"] = {"reason": res.get("reason"), "signals": res.get("signals"), "advice": res.get("advice")}
        return
    if name == "get_accounts":
        reply["accounts"] = res["accounts"]
    elif name == "list_transactions":
        reply["rows"] = rows_from(res["items"])
    elif name == "spending_by_category":
        reply["report"] = report_from(res)
    elif name == "list_bills":
        reply["bills"] = res["bills"]
    elif name == "suggest_replies":
        reply["follow"] = [btn("say", r) for r in res["replies"]]
        reply["asked"] = True
    elif name in ("find_options", "deposit_offers"):
        reply["options"] = res["options"]
    elif name == "free_slots":
        reply["slots"] = res["slots"][:8]
    elif name in ("prepare_transfer", "prepare_bill_payment", "create_booking", "create_order", "prepare_deposit_open") and res.get("draft"):
        reply["deal"] = res["draft"]


def follow_for(name: str, args: dict[str, Any], res: dict[str, Any], mode: str) -> list[dict[str, Any]]:
    """Кнопки следующего шага — по последнему успешному инструменту."""
    if not res.get("ok"):
        return []
    period = (res.get("window") or {}).get("period") or args.get("period") or CUR
    if period not in (CUR, PREV):
        period = CUR
    if name in ("spending_by_category", "list_transactions"):
        direction = res.get("direction") or args.get("direction") or "out"
        if direction == "all":
            return [btn("income", "Сколько поступило?", CUR), btn("spend", "На что потратили?", CUR)]
        topic = "income" if direction == "in" else "spend"
        out = []
        if name == "spending_by_category":
            out.append(btn(topic + ".ops", "Показать поступления" if topic == "income" else "Показать расходы", period))
        out.append(btn(topic + ".compare", "Сравнить с прошлым месяцем") if period == CUR else btn(topic, "За последние 30 дней", CUR))
        if name == "list_transactions":
            out.append(btn("spend" if topic == "income" else "income", "А расходы?" if topic == "income" else "А поступления?", period))
        return out
    if name == "get_accounts":
        return [btn("ops", "Мои транзакции"), btn("income", "Сколько поступило за месяц?", CUR)]
    if name == "list_bills":
        out = []
        if res.get("loan") and res["loan"]["debt"] > 0:
            out.append(btn("loan.pay", "Внести платёж · " + _plain(res["loan"]["monthly_payment"])))
        out.append(btn("ops", "Мои транзакции"))
        return out
    if name == "deposit_offers":
        out = []
        if res.get("my_deposits"):
            out.append(btn("accounts", "Мои счета и депозиты"))
        if res.get("term_months") != 6:
            out.append(btn("deposit.6", "А на 6 месяцев?"))
        return out
    if name == "find_options":
        kind = res.get("kind")
        if kind == "air":
            return [btn("ticket.rail", "Лучше поездом")]
        if kind == "rail":
            return [btn("ticket.air", "Лучше самолётом")]
    return []


def _plain(n: int) -> str:
    from .fmt import plain
    return plain(n)


def text_from_attachments(reply: dict[str, Any]) -> str:
    """Если модель не написала текст — короткая подпись по вложениям."""
    if reply.get("blocked"):
        return "Перевод остановлен антифродом. " + (reply["blocked"].get("advice") or "")
    if reply.get("deal"):
        d = reply["deal"]
        return "Проверьте: " + d["title"].lower() + " — " + d["amount_text"] + ". Операция пройдёт только после подтверждения кнопкой."
    if reply.get("options") and reply["options"][0].get("kind") == "deposit":
        o = reply["options"][0]
        return o["title"] + ": " + o["amount_text"] + " на " + str(o["term_months"]) + " мес принесут +" + o["income_text"] + ". Выберите вклад — подготовлю открытие."
    if reply.get("options"):
        return "Вот что нашёл — выберите вариант."
    if reply.get("rows"):
        return "Вот операции за период."
    if reply.get("report"):
        r = reply["report"]
        return r["title"] + " " + r["period"] + ": " + r["total_text"] + "."
    if reply.get("accounts"):
        return "Ваши счета и карты:"
    if reply.get("bills"):
        return "Ближайшие платежи:"
    if reply.get("slots"):
        return "Свободные слоты:"
    return "Не получилось ответить. Попробуйте сформулировать иначе."
