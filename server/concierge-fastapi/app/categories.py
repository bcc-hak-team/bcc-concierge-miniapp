"""Категории операций: понятные правила по названию, описанию и MCC."""

from __future__ import annotations

import re

INCOME = [
    ("revenue", "Выручка", r"эквайринг|kaspi qr|wildberries|ozon|корпоративн|astana hub|продаж"),
    ("salary", "Зарплата", r"зарплата"),
    ("cashback", "Кешбэк", r"кешбэк|cashback"),
    ("transfers_in", "Переводы", r"перевод|между своими"),
]

SPEND = [
    ("payroll", "Зарплата сотрудникам", r"зарплата сотрудник|ведомост"),
    ("taxes", "Налоги", r"налог|кгд|ипн"),
    ("purchases", "Закупки", r"coffee roasters|food master|поставк|зерно|молоко|поставщик"),
    ("fees", "Комиссии", r"комисси"),
    ("rent", "Аренда", r"аренд"),
    ("loans", "Платежи по кредитам", r"кредит|ипотек|даму"),
    ("mall", "Покупки BCC Mall", r"bcc mall"),
    ("travel", "Путешествия", r"air astana|scat|flyarystan|тальго|ктж|поезд|авиа|hyundai rotem|билет"),
    ("delivery", "Доставка еды", r"glovo|wolt|достав"),
    ("cafe", "Кафе и рестораны", r"starbucks|кафе|ресторан"),
    ("taxi", "Такси", r"такси|yandex go|uber"),
    ("groceries", "Продукты", r"magnum|супермаркет|продукт"),
    ("utilities", "Коммунальные услуги", r"алсеко|ерц|коммунал"),
    ("telecom", "Связь", r"beeline|казахтелеком|kcell|связь|интернет"),
    ("transfers_out", "Переводы", r"перевод|между своими"),
]

LABELS = {cid: label for cid, label, _ in INCOME + SPEND}
LABELS.update({"other_in": "Прочие поступления", "other_out": "Прочие расходы"})


def categorize(title: str, subtitle: str, amount: int, mcc: str | None = None) -> str:
    text = (title + " " + subtitle).lower()
    rules = INCOME if amount > 0 else SPEND
    for cid, _label, pattern in rules:
        if re.search(pattern, text):
            return cid
    if amount < 0 and mcc in ("5812", "5814"):
        return "cafe"
    return "other_in" if amount > 0 else "other_out"


def label(cid: str) -> str:
    return LABELS.get(cid, cid)
