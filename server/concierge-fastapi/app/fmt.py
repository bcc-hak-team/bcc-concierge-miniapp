"""Форматирование как во фронте (concierge/core/engine.ts): 3 485 000 ₸ с неразрывными пробелами."""

from __future__ import annotations

from datetime import date

NBSP = " "
MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]


def digits(n: float) -> str:
    s = str(abs(round(n)))
    out = ""
    while len(s) > 3:
        out = NBSP + s[-3:] + out
        s = s[:-3]
    return s + out


def plain(n: float) -> str:
    return digits(n) + NBSP + "₸"


def signed(n: float) -> str:
    return ("−" if n < 0 else "+" if n > 0 else "") + plain(n)


def day_month(d: date) -> str:
    return f"{d.day} {MONTHS[d.month - 1]}"


def plural(n: int, one: str, few: str, many: str) -> str:
    m10, m100 = n % 10, n % 100
    if m10 == 1 and m100 != 11:
        return one
    if 2 <= m10 <= 4 and (m100 < 10 or m100 >= 20):
        return few
    return many
