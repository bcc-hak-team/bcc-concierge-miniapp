"""Чат по карточке момента: тот же черновик, что на главной (доработка 3).

Карточка передаёт в чат id момента. Вопросы «почему» и «сколько» отвечаются по фактам
и текущему выбору черновика — цифры берёт код, а не модель. Свободную фразу об изменении
состава разбирает Moments.refine: модель возвращает структурированный выбор, бэкенд проверяет
id услуг и пересчитывает итог. Расплывчатое «убери это» — одно уточнение. Оформить из чата
нельзя: подтверждение только кнопкой в карточке, по текущей версии.
"""

from __future__ import annotations

import re
import time
from typing import Any

from .bank import ToolError
from .db import Moment
from .fmt import plain, plural
from .moments import RE_KEEP, RE_ONLY, RE_REMOVE, SERVICE_WORDS, SHORT, Moments, total, view
from .reply import empty

RE_WHY = re.compile(r"почему|зачем|откуда|на каком основании|с чего (ты|вы)|неге|не үшін|себеб")
RE_TOTAL = re.compile(r"сколько|итог|сумм|цен|стои|почем|қанша|канша")
RE_CONFIRM = re.compile(r"оформ|подтверд|оплат|покупа|беру|рәсімде")
STATUS_TEXT = {"confirmed": "Пакет уже оформлен", "cancelled": "Предложение отменено", "skipped": "Карточку по этой операции не показывали"}


def _norm(text: str) -> str:
    return " " + text.lower().replace("ё", "е").strip() + " "


def _mentions(t: str, m: Moment) -> list[str]:
    return [s["id"] for s in m.services if s["id"] in SERVICE_WORDS and SERVICE_WORDS[s["id"]].search(t)]


def _names(ids: list[str]) -> str:
    return " и ".join(SHORT.get(i, i) for i in ids)


def _package_line(m: Moment) -> str:
    chosen = [s for s in m.services if s["id"] in m.selected]
    if not chosen:
        return "Пакет пуст — отметьте услугу в карточке."
    return "Сейчас в пакете: " + ", ".join(s["title"] + " " + plain(s["price"]) for s in chosen) + ". Итого " + plain(total(m.services, m.selected)) + "."


def _why(m: Moment) -> str:
    e, d = m.event, m.decision
    r = e.get("receipt") or {}
    facts = {f["label"]: f for f in d.get("facts") or []}
    parts = []
    if r:
        parts.append("Маршрут " + r["from"] + " → " + r["to"] + " (" + r["city"] + ") и " + str(r["passengers"]) + " пассажира — из тестовой квитанции к платежу "
                     + e["merchant"] + " " + plain(e["amount"]) + " (MCC " + e["mcc"] + ").")
    prices = "; ".join(s["title"] + " — " + plain(s["price"]) + (" (" + s["note"] + ")" if "×" in s.get("note", "") else "") for s in m.services)
    parts.append("Цены — из тестового каталога: " + prices + ".")
    pol = (m.event.get("client") or {}).get("travel_policy")
    if "Полис выезжающих" in facts:
        parts.append("Полис уже куплен: " + str(pol) + "." if pol else "Активного полиса выезжающих в ваших операциях за 60 дней нет.")
    skipped = [c for c in d.get("considered") or [] if c["status"] == "skip"]
    if skipped:
        parts.append("Ещё " + str(len(skipped)) + " вариантов рассмотрел и не предложил — причины в «Под капотом».")
    parts.append("Без вашего подтверждения в карточке ничего не оформлю.")
    return " ".join(parts)


def _cashgap(m: Moment) -> str:
    f = m.forecast or {}
    if not f:
        return "По этой операции прогноза нет."
    days = int((m.event.get("payroll") or {}).get("in_days") or 0)
    out = "Остаток на счёте " + plain(f["balance"]) + ". Через " + str(days) + " дн. зарплата " + plain(f["payroll"]) + "."
    if f.get("expected"):
        out += " До выплаты ожидается " + plain(f["expected"]) + "."
    after = f["after"]
    return out + (" Не хватит " + plain(f["deficit"]) + "." if after < 0 else " После выплаты останется " + plain(after) + ".")


# ── қазақша (M-11): те же ответы для lang=kk ──
KK_NAME = {"insurance": "сақтандыру", "esim": "eSIM", "transfer": "трансфер"}
KK_ACC = {"insurance": "сақтандыруды", "esim": "eSIM-ді", "transfer": "трансферді"}
KK_STATUS = {"confirmed": "Пакет рәсімделген", "cancelled": "Ұсыныс тоқтатылған", "skipped": "Бұл операция бойынша карточка көрсетілмеген"}


def _kk_package(m: Moment) -> str:
    chosen = [s for s in m.services if s["id"] in m.selected]
    if not chosen:
        return "Пакет бос — карточкада қызметті белгілеңіз."
    return "Пакетте: " + ", ".join(KK_NAME.get(s["id"], s["id"]) + " " + plain(s["price"]) for s in chosen) + ". Барлығы " + plain(total(m.services, m.selected)) + "."


def _kk_why(m: Moment) -> str:
    e, r = m.event, m.event.get("receipt") or {}
    out = ""
    if r:
        out = ("Бағыт " + r["from"] + " → " + r["to"] + " және " + str(r["passengers"]) + " жолаушы — " + e["merchant"] + " " + plain(e["amount"])
               + " төлемінің тест түбіртегінен (MCC " + e["mcc"] + "). ")
    out += "Бағалар — тест каталогынан: " + "; ".join(KK_NAME.get(s["id"], s["id"]) + " — " + plain(s["price"]) for s in m.services) + "."
    skipped = [c for c in m.decision.get("considered") or [] if c["status"] == "skip"]
    if skipped:
        out += " Тағы " + str(len(skipped)) + " нұсқа қаралды, бірақ ұсынылмады — себептері «Ішкі жағында»."
    return out + " Сіздің растауыңызсыз карточкада ештеңе рәсімделмейді."


def _kk_cashgap(m: Moment) -> str:
    f = m.forecast or {}
    if not f:
        return "Бұл операция бойынша болжам жоқ."
    days = int((m.event.get("payroll") or {}).get("in_days") or 0)
    out = "Шоттағы қалдық " + plain(f["balance"]) + ". " + str(days) + " күннен кейін жалақы " + plain(f["payroll"]) + "."
    if f.get("expected"):
        out += " Төлемге дейін " + plain(f["expected"]) + " түсім күтіледі."
    return out + (" " + plain(f["deficit"]) + " жетпейді." if f["after"] < 0 else " Төлемнен кейін " + plain(f["after"]) + " қалады.")


def _kk_question(q: str, m: Moment) -> str:
    if q.startswith("Что убрать"):
        return "Нені алып тастау керек: " + " ме, ".join(KK_ACC.get(i, i) for i in m.selected) + " ме?"
    return "Нақтылаңызшы: қай қызметті өзгерту керек?"


def turn(mo: Moments, m: Moment, message: str, lang: str = "ru") -> tuple[dict[str, Any], str, list[dict[str, Any]]] | None:
    """Ответ по карточке или None — тогда обычный чат с контекстом момента."""
    started = time.monotonic()
    t = _norm(message)
    reply = empty()
    trace: list[dict[str, Any]] = []
    source = "rules"
    changes = bool(RE_REMOVE.search(t) or RE_ONLY.search(t) or RE_KEEP.search(t))
    mentioned = _mentions(t, m)

    def done(name: str) -> None:
        trace.append({"name": name, "ms": int((time.monotonic() - started) * 1000), "ok": True})

    if m.decision.get("category") == "cashgap":
        if RE_WHY.search(t) or RE_TOTAL.search(t) or "прогноз" in t or "хват" in t:
            reply["text"] = _kk_cashgap(m) if lang == "kk" else _cashgap(m)
            done("moment_view")
            return reply, source, trace
        return None
    if RE_WHY.search(t) and not (changes and mentioned):
        reply["text"] = _kk_why(m) if lang == "kk" else _why(m)
        done("moment_view")
        return reply, source, trace
    if RE_TOTAL.search(t) and not mentioned:
        if lang == "kk":
            reply["text"] = _kk_package(m) if m.status == "shown" else KK_STATUS.get(m.status, "") + ". " + _kk_package(m)
        else:
            reply["text"] = _package_line(m) if m.status == "shown" else STATUS_TEXT.get(m.status, "") + ". " + _package_line(m)
        done("moment_view")
        return reply, source, trace
    if RE_CONFIRM.search(t) and not changes:
        reply["text"] = (_kk_package(m) + " Карточкадағы «Рәсімдеу» батырмасымен рәсімдеуге болады." if lang == "kk"
                         else _package_line(m) + " Оформить можно кнопкой «Оформить» в карточке: там итог и подтверждение.")
        done("moment_view")
        return reply, source, trace
    if not (mentioned or changes):
        return None
    before = list(m.selected)
    try:
        res = mo.refine(m, message, None)
    except ToolError as e:
        if e.code in ("not_editable", "stale_version"):
            if lang == "kk":
                reply["text"] = KK_STATUS.get(m.status, e.message) + ". Құрамды өзгертпеймін." + (" Код " + m.result["code"] + "." if m.result else "")
            else:
                reply["text"] = STATUS_TEXT.get(m.status, e.message) + ". Состав не меняю." + (" Код " + m.result["code"] + "." if m.result else "")
            done("moment_refine")
            return reply, source, trace
        raise
    source = "llm" if res["source"] == "live" else "rules"
    trace.append({"name": "moment_refine", "ms": res["ms"], "ok": True, "source": res["source"]})
    if res["action"] == "clarify":
        reply["text"] = _kk_question(res["question"], m) if lang == "kk" else res["question"]
        return reply, source, trace
    after = res["selected"]
    removed = [i for i in before if i not in after]
    added = [i for i in after if i not in before]
    head = "Состав не изменился"
    if removed and after:
        head = "Оставил " + _names(after)
    elif removed:
        head = "Убрал " + _names(removed)
    if added:
        head = ("Добавил " + _names(added)) if not removed else head + ", добавил " + _names(added)
    reply["text"] = head + ". Итого " + plain(total(m.services, after)) + "."
    if lang == "kk":
        acc = lambda ids: " және ".join(KK_ACC.get(i, i) for i in ids)  # noqa: E731
        parts = []
        if removed and after:
            parts.append(acc(after) + " қалдырдым")
        elif removed:
            parts.append(acc(removed) + " алып тастадым")
        if added:
            parts.append(acc(added) + " қостым")
        kk = ", ".join(parts) if parts else "Құрам өзгермеді"
        reply["text"] = (kk if kk.startswith("eSIM") else kk[0].upper() + kk[1:]) + ". Барлығы " + plain(total(m.services, after)) + "."
    return reply, source, trace


def context_prompt(m: Moment) -> str:
    """Системная вставка для обычного хода модели: какой черновик сейчас открыт."""
    if m.decision.get("category") == "cashgap":
        return "Клиент пришёл из карточки AI-CFO. " + _cashgap(m) + " Суммы бери только отсюда."
    return ("Клиент пришёл из карточки поездки (момент " + m.id + "). " + _package_line(m)
            + " Состав меняет банк по фразе клиента; оформление — только кнопкой в карточке. Цены не придумывай.")


def payload(m: Moment) -> dict[str, Any]:
    return view(m)
