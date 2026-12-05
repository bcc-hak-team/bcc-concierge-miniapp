"""Каталоги: авиа и ЖД билеты, BCC Mall, слоты. Детерминированные демоданные.

Алматы → Астана на завтра отдаёт ровно варианты фронта (те же id и цены).
"""

from __future__ import annotations

import hashlib
import re
from datetime import date, timedelta
from typing import Any

from .bank import ToolError
from .fmt import day_month, plain

CITIES: dict[str, dict[str, Any]] = {
    "ALA": {"name": "Алматы", "stems": ["алмат", "алма-ат", "алмаат", "almaty", "ala"]},
    "NQZ": {"name": "Астана", "stems": ["астан", "нур-султан", "нурсултан", "astana", "nqz", "tse", "акмол"]},
    "CIT": {"name": "Шымкент", "stems": ["шымкент", "чимкент", "shymkent", "cit"]},
    "SCO": {"name": "Актау", "stems": ["актау", "aktau", "sco"]},
    "GUW": {"name": "Атырау", "stems": ["атырау", "atyrau", "guw"]},
    "KGF": {"name": "Караганда", "stems": ["караганд", "karaganda", "kgf"]},
    "IST": {"name": "Стамбул", "stems": ["стамбул", "istanbul", "ist"]},
    "DXB": {"name": "Дубай", "stems": ["дубай", "dubai", "dxb"]},
}

DIST = {  # км, грубо
    frozenset(("ALA", "NQZ")): 970, frozenset(("ALA", "CIT")): 690, frozenset(("ALA", "SCO")): 1900, frozenset(("ALA", "GUW")): 1700,
    frozenset(("ALA", "KGF")): 1000, frozenset(("NQZ", "CIT")): 1200, frozenset(("NQZ", "SCO")): 1800, frozenset(("NQZ", "GUW")): 1500,
    frozenset(("NQZ", "KGF")): 220, frozenset(("CIT", "SCO")): 1500, frozenset(("CIT", "GUW")): 1300, frozenset(("CIT", "KGF")): 1100,
    frozenset(("SCO", "GUW")): 360, frozenset(("SCO", "KGF")): 1700, frozenset(("GUW", "KGF")): 1400,
    frozenset(("ALA", "IST")): 4000, frozenset(("NQZ", "IST")): 3900, frozenset(("ALA", "DXB")): 3400, frozenset(("NQZ", "DXB")): 3700,
}
RAIL_CITIES = {"ALA", "NQZ", "CIT", "KGF", "SCO", "GUW"}

# Варианты фронта (concierge/core/chat-services.ts) для Алматы → Астана на завтра.
FRONT_AIR = [
    ("air-kc851", "Air Astana", "KC 851", "07:10", "08:50", 38900, "Быстрее всего"),
    ("air-dv705", "SCAT", "DV 705", "12:40", "14:25", 29500, "Дешевле"),
    ("air-fs7123", "FlyArystan", "FS 7123", "19:15", "21:00", 24700, "Лоукост · без багажа"),
]
FRONT_RAIL = [
    ("rail-talgo", "Тальго", "поезд 1", "18:30", "07:10", 21400, "Купе · ночной"),
    ("rail-hyundai", "Hyundai Rotem", "поезд 9", "07:45", "20:05", 12800, "Сидячий · дневной"),
    ("rail-kaz", "КТЖ", "поезд 13", "15:20", "09:40", 9600, "Плацкарт"),
]

MALL: list[dict[str, Any]] = [
    {"id": "mall-iphone", "title": "iPhone 16, 128 ГБ", "price": 499990, "category": "Смартфоны", "keywords": "айфон iphone apple телефон смартфон", "installments": [0, 6, 12, 24], "badge": "Хит"},
    {"id": "mall-airpods", "title": "AirPods Pro 2", "price": 119990, "category": "Аудио", "keywords": "airpods эйрподс наушники apple", "installments": [0, 6, 12], "badge": "Кешбэк 5%"},
    {"id": "mall-dyson", "title": "Пылесос Dyson V12", "price": 279990, "category": "Техника для дома", "keywords": "dyson дайсон пылесос уборка", "installments": [0, 6, 12, 24], "badge": "Рассрочка"},
    {"id": "mall-coffee", "title": "Кофемашина De’Longhi Magnifica", "price": 189990, "category": "Кухня", "keywords": "кофемашина delonghi делонги кофе офис", "installments": [0, 6, 12], "badge": "Для офиса"},
    {"id": "mall-galaxy", "title": "Samsung Galaxy S25, 256 ГБ", "price": 429990, "category": "Смартфоны", "keywords": "samsung самсунг galaxy телефон смартфон андроид", "installments": [0, 6, 12, 24], "badge": "Новинка"},
    {"id": "mall-sony", "title": "Наушники Sony WH-1000XM5", "price": 179990, "category": "Аудио", "keywords": "sony сони наушники шумоподавление", "installments": [0, 6, 12], "badge": "Шумоподавление"},
    {"id": "mall-watch", "title": "Apple Watch SE", "price": 139990, "category": "Гаджеты", "keywords": "apple watch часы смарт-часы эпл", "installments": [0, 6, 12], "badge": "Кешбэк 5%"},
    {"id": "mall-macbook", "title": "MacBook Air 13, M4", "price": 699990, "category": "Ноутбуки", "keywords": "macbook макбук ноутбук apple", "installments": [0, 6, 12, 24], "badge": "0-0-24"},
    {"id": "mall-lenovo", "title": "Ноутбук Lenovo IdeaPad Slim 5", "price": 289990, "category": "Ноутбуки", "keywords": "lenovo леново ноутбук", "installments": [0, 6, 12, 24], "badge": "Для работы"},
    {"id": "mall-robot", "title": "Робот-пылесос Xiaomi X20", "price": 149990, "category": "Техника для дома", "keywords": "xiaomi сяоми робот пылесос уборка", "installments": [0, 6, 12], "badge": "Скидка 10%"},
    {"id": "mall-scooter", "title": "Электросамокат Ninebot Max G2", "price": 219990, "category": "Транспорт", "keywords": "самокат электросамокат ninebot", "installments": [0, 6, 12], "badge": "Рассрочка"},
    {"id": "mall-kettle", "title": "Чайник Xiaomi Smart Kettle", "price": 14990, "category": "Кухня", "keywords": "чайник xiaomi кухня", "installments": [0], "badge": "Доставка завтра"},
    {"id": "mall-printer", "title": "Принтер HP LaserJet M211", "price": 119990, "category": "Для бизнеса", "keywords": "принтер hp офис печать бизнес", "installments": [0, 6, 12], "badge": "Для офиса"},
    {"id": "mall-pos", "title": "POS-терминал BCC Smart POS", "price": 89990, "category": "Для бизнеса", "keywords": "pos терминал эквайринг касса бизнес", "installments": [0, 6, 12], "badge": "Для бизнеса"},
]
MALL_SUB = {
    "mall-iphone": "Рассрочка 0-0-12 · 41 666 ₸/мес",
    "mall-airpods": "Доставка завтра · кешбэк 5%",
    "mall-dyson": "Рассрочка 0-0-6 · 46 665 ₸/мес",
    "mall-coffee": "Доставка 1–2 дня",
}


def _h(*parts: Any) -> int:
    return int(hashlib.sha256("|".join(str(p) for p in parts).encode()).hexdigest()[:8], 16)


def city_code(text: str | None) -> str | None:
    if not text:
        return None
    t = text.strip().lower().replace("ё", "е")
    up = text.strip().upper()
    if up in CITIES:
        return up
    for code, c in CITIES.items():
        for stem in c["stems"]:
            if len(stem) <= 3:
                if t == stem:
                    return code
            elif t.startswith(stem) or stem in t:
                return code
    return None


def parse_date(value: str | None, today: date) -> date:
    if not value:
        return today + timedelta(days=1)
    v = value.strip().lower()
    if v in ("сегодня", "today"):
        return today
    if v in ("завтра", "tomorrow"):
        return today + timedelta(days=1)
    if v in ("послезавтра",):
        return today + timedelta(days=2)
    try:
        d = date.fromisoformat(v)
    except ValueError:
        raise ToolError("bad_date", "Дата нужна в формате ГГГГ-ММ-ДД или «завтра»")
    if d < today:
        raise ToolError("past_date", "Эта дата уже прошла")
    if d > today + timedelta(days=90):
        raise ToolError("far_date", "Продажа открыта на 90 дней вперёд")
    return d


def _trip(kind: str, oid: str, carrier: str, code: str, frm: str, to: str, d: date, dep: str, arr: str, price: int, badge: str) -> dict[str, Any]:
    route = CITIES[frm]["name"] + " → " + CITIES[to]["name"]
    return {"id": oid, "kind": kind, "title": carrier + " · " + code, "sub": route + " · " + day_month(d) + ", " + dep + " → " + arr,
            "price": price, "price_text": plain(price), "badge": badge, "from": frm, "to": to, "date": d.isoformat(),
            "departure": dep, "arrival": arr, "carrier": carrier, "route": route}


def trips(kind: str, frm: str, to: str, d: date, today: date) -> list[dict[str, Any]]:
    if frm == to:
        raise ToolError("same_city", "Город отправления и прибытия совпадают")
    pair = frozenset((frm, to))
    if pair not in DIST:
        raise ToolError("no_route", "Такого направления нет в каталоге")
    if kind == "rail" and (frm not in RAIL_CITIES or to not in RAIL_CITIES):
        raise ToolError("no_route", "Поездом туда не доехать — посмотрите авиабилеты")
    if frm == "ALA" and to == "NQZ" and d == today + timedelta(days=1):
        rows = FRONT_AIR if kind == "air" else FRONT_RAIL
        return [_trip(kind, oid, carrier, code, frm, to, d, dep, arr, price, badge) for oid, carrier, code, dep, arr, price, badge in rows]
    dist = DIST[pair]
    stamp = d.strftime("%Y%m%d")
    out = []
    if kind == "air":
        carriers = [("Air Astana", "KC"), ("SCAT", "DV"), ("FlyArystan", "FS")] if dist < 3000 else [("Air Astana", "KC"), ("FlyArystan", "FS"), ("Turkish Airlines" if to == "IST" or frm == "IST" else "flydubai", "TK" if "IST" in pair else "FZ")]
        badges = ["Быстрее всего", "Дешевле", "Лоукост · без багажа"]
        for i, (carrier, prefix) in enumerate(carriers):
            seed = _h(kind, frm, to, stamp, i)
            dep_h = [7, 12, 19][i] + seed % 2
            minutes = int(dist / 11) + 25
            dep = f"{dep_h:02d}:{(seed % 4) * 15:02d}"
            arr_total = dep_h * 60 + (seed % 4) * 15 + minutes
            arr = f"{(arr_total // 60) % 24:02d}:{arr_total % 60:02d}"
            price = int(round((14000 + dist * (14 - i * 3) + seed % 3000) / 100.0) * 100)
            out.append(_trip(kind, f"air-{frm}-{to}-{stamp}-{i}", carrier, f"{prefix} {100 + seed % 800}", frm, to, d, dep, arr, price, badges[i]))
    else:
        classes = [("Тальго", "Купе · ночной", 22), ("Hyundai Rotem", "Сидячий · дневной", 13), ("КТЖ", "Плацкарт", 9)]
        for i, (carrier, badge, rate) in enumerate(classes):
            seed = _h(kind, frm, to, stamp, i)
            dep_h = [18, 7, 15][i]
            hours = int(dist / 75) + 1
            arr_total = dep_h * 60 + hours * 60 + (seed % 4) * 10
            dep = f"{dep_h:02d}:{(seed % 3) * 15:02d}"
            arr = f"{(arr_total // 60) % 24:02d}:{arr_total % 60:02d}"
            price = int(round((2500 + dist * rate + seed % 1500) / 100.0) * 100)
            out.append(_trip(kind, f"rail-{frm}-{to}-{stamp}-{i}", carrier, f"поезд {1 + seed % 90}", frm, to, d, dep, arr, price, badge))
    return out


def mall_view(m: dict[str, Any]) -> dict[str, Any]:
    sub = MALL_SUB.get(m["id"])
    if not sub:
        sub = m["category"] + (" · рассрочка до " + str(max(m["installments"])) + " мес" if max(m["installments"]) else " · доставка 1–2 дня")
    return {"id": m["id"], "kind": "mall", "title": m["title"], "sub": sub, "price": m["price"], "price_text": plain(m["price"]),
            "badge": m["badge"], "category": m["category"], "installments": m["installments"]}


def mall_search(query: str | None, max_price: int | None, limit: int) -> list[dict[str, Any]]:
    items = MALL
    if query:
        words = [w for w in re.split(r"[^\wё-]+", query.lower()) if len(w) >= 3]
        def score(m: dict[str, Any]) -> int:
            hay = (m["title"] + " " + m["keywords"] + " " + m["category"]).lower()
            return sum(1 for w in words if w[:5] in hay)
        scored = [(score(m), i, m) for i, m in enumerate(items)]
        hits = [m for s, _i, m in sorted(scored, key=lambda x: (-x[0], x[1])) if s > 0]
        items = hits
    if max_price:
        items = [m for m in items if m["price"] <= max_price]
    return [mall_view(m) for m in items[:limit]]


def mall_item(product_id: str) -> dict[str, Any]:
    for m in MALL:
        if m["id"] == product_id:
            return m
    raise ToolError("unknown_product", "Нет товара «" + product_id + "». Найдите его через find_options(kind=mall)")


def option(option_id: str, today: date) -> dict[str, Any]:
    """Вариант билета по id из find_options."""
    for oid, *_ in FRONT_AIR:
        if oid == option_id:
            return next(o for o in trips("air", "ALA", "NQZ", today + timedelta(days=1), today) if o["id"] == oid)
    for oid, *_ in FRONT_RAIL:
        if oid == option_id:
            return next(o for o in trips("rail", "ALA", "NQZ", today + timedelta(days=1), today) if o["id"] == oid)
    m = re.fullmatch(r"(air|rail)-([A-Z]{3})-([A-Z]{3})-(\d{8})-(\d)", option_id or "")
    if m:
        kind, frm, to, stamp, idx = m.groups()
        try:
            d = date(int(stamp[:4]), int(stamp[4:6]), int(stamp[6:]))
        except ValueError:
            d = None
        if d and frm in CITIES and to in CITIES and d >= today:
            found = [o for o in trips(kind, frm, to, d, today) if o["id"] == option_id]
            if found:
                return found[0]
    raise ToolError("unknown_option", "Нет варианта «" + str(option_id) + "». Сначала найдите варианты через find_options")


# ── слоты ──
SLOT_HOURS = {
    "delivery": ["10:00", "13:00", "16:00", "19:00"],
    "branch_visit": ["10:00", "11:00", "12:00", "14:00", "15:00", "16:00", "17:00"],
    "consultation": ["10:00", "11:30", "13:00", "14:30", "16:00", "17:30"],
}
SLOT_LEN = {"delivery": 180, "branch_visit": 30, "consultation": 30}
SLOT_TITLE = {"delivery": "Доставка BCC Mall", "branch_visit": "Визит в отделение BCC", "consultation": "Звонок менеджера"}


def _slot(service: str, d: date, hhmm: str) -> dict[str, Any]:
    h, m = int(hhmm[:2]), int(hhmm[3:])
    end_total = h * 60 + m + SLOT_LEN[service]
    end = f"{end_total // 60:02d}:{end_total % 60:02d}"
    sid = f"slot-{service}-{d.strftime('%Y%m%d')}-{hhmm.replace(':', '')}"
    busy = _h(service, d.isoformat(), hhmm) % 3 == 0
    return {"id": sid, "service": service, "date": d.isoformat(), "date_text": day_month(d), "time": hhmm + "–" + end, "free": not busy}


def slots(service: str, day: str | None, today: date) -> list[dict[str, Any]]:
    if service not in SLOT_HOURS:
        raise ToolError("bad_service", "Сервис: delivery, branch_visit или consultation")
    days = [parse_date(day, today)] if day else [today + timedelta(days=i) for i in (1, 2, 3)]
    return [_slot(service, d, hh) for d in days for hh in SLOT_HOURS[service]]


def slot(slot_id: str, today: date) -> dict[str, Any]:
    m = re.fullmatch(r"slot-(delivery|branch_visit|consultation)-(\d{8})-(\d{4})", slot_id or "")
    if not m:
        raise ToolError("unknown_slot", "Нет слота «" + str(slot_id) + "». Возьмите id из free_slots")
    service, stamp, hm = m.groups()
    try:
        d = date(int(stamp[:4]), int(stamp[4:6]), int(stamp[6:]))
    except ValueError:
        raise ToolError("unknown_slot", "Нет такого слота")
    hhmm = hm[:2] + ":" + hm[2:]
    if hhmm not in SLOT_HOURS[service] or d <= today or d > today + timedelta(days=14):
        raise ToolError("unknown_slot", "Нет такого слота")
    s = _slot(service, d, hhmm)
    if not s["free"]:
        raise ToolError("slot_busy", "Этот слот уже занят — выберите другой из free_slots")
    return s
