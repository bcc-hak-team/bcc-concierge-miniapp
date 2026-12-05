"""Оркестрация чата: модель с инструментами, вложения от кода, запасной режим правилами."""

from __future__ import annotations

import json
import re
import logging
import time
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from . import catalog, rules
from .bank import Bank
from . import moment_chat
from .db import ChatMessage, ChatSession, Draft, Moment
from .llm import LLM, LLMError
from .prompts import system_prompt
from .reply import CUR, PREV, attach, empty, follow_for, text_from_attachments
from .tools import openai_tools, run_tool

log = logging.getLogger("concierge.chat")

HISTORY = 16
MAX_STEPS = 6
MAX_TOOL_RESULT = 8000


def history(db: Session, session_id: str, persona_id: str) -> list[ChatMessage]:
    q = select(ChatMessage).where(ChatMessage.session_id == session_id, ChatMessage.persona_id == persona_id).order_by(ChatMessage.pk.desc()).limit(HISTORY)
    return list(reversed(list(db.scalars(q))))


def remember(db: Session, bank: Bank, role: str, content: str) -> None:
    db.add(ChatMessage(session_id=bank.session_id, persona_id=bank.persona_id, role=role, content=content[:4000], created_at=bank.now))


def clear_history(db: Session, session_id: str) -> None:
    db.execute(delete(ChatMessage).where(ChatMessage.session_id == session_id))


def with_options(state: dict[str, Any], reply: dict[str, Any]) -> dict[str, Any]:
    """Последний показанный список вариантов — для «давай второй» и в правилах, и у модели."""
    if reply.get("options"):
        return {**state, "options": [o["id"] for o in reply["options"]]}
    if reply.get("deal"):
        return {k: v for k, v in state.items() if k != "options"}
    return state


def memo(reply: dict[str, Any], ctx: dict[str, Any]) -> str:
    """Пометка о показанном — чтобы «давай второй» и «а за прошлый месяц?» понимались по истории."""
    parts = []
    if reply.get("options"):
        parts.append("варианты: " + "; ".join(str(i + 1) + ") " + o["id"] + " " + o["title"] + " " + o["price_text"] for i, o in enumerate(reply["options"][:6])))
    if reply.get("deal"):
        d = reply["deal"]
        parts.append("черновик " + d["draft_id"] + " (" + d["title"] + ", " + d["amount_text"] + ", ждёт подтверждения кнопкой)")
    if ctx.get("last"):
        parts.append("тема " + ctx["last"] + ", период " + (ctx.get("period") or CUR))
    return reply["text"] + ("\n[показано: " + " | ".join(parts) + "]" if parts else "")


def ctx_from_tool(name: str, args: dict[str, Any], res: dict[str, Any], prev: dict[str, Any]) -> dict[str, Any]:
    if not res.get("ok"):
        return prev
    period = (res.get("window") or {}).get("period")
    if period not in (CUR, PREV):
        period = CUR
    if name == "find_options" and res.get("kind") in ("air", "rail"):
        frm, to = (catalog.city_code(x) for x in res["route"].split(" → "))
        return {**{k: v for k, v in prev.items() if k != "trip"}, "trip_done": {"from": frm, "to": to, "date": res["date"]}}
    if name == "spending_by_category":
        return {"last": "income" if res["direction"] == "in" else "spend", "period": period}
    if name == "list_transactions" and res["direction"] in ("in", "out"):
        return {"last": ("income" if res["direction"] == "in" else "spend") + ".ops", "period": period}
    return prev


def _digits(s: str) -> str:
    return re.sub(r"\D", "", s)


def _amounts(text: str) -> set[str]:
    """Числа из текста: «6 800 000 ₸» → {"6800000"}."""
    return {_digits(m) for m in re.findall(r"\d[\d \u00a0]*\d|\d", text)}


def _facts(value: Any, out: set[str]) -> set[str]:
    """Все числа из результатов инструментов — чем можно подкрепить цифры в ответе."""
    if isinstance(value, bool) or value is None:
        return out
    if isinstance(value, (int, float)):
        out.add(str(int(round(value))))
    elif isinstance(value, str):
        out |= _amounts(value)
    elif isinstance(value, dict):
        for v in value.values():
            _facts(v, out)
    elif isinstance(value, list):
        for v in value:
            _facts(v, out)
    return out


def unsupported(text: str, facts: set[str]) -> list[str]:
    """Суммы от 1 000 в тексте, которых нет ни в одном инструменте этого хода (и во фразе клиента)."""
    return [n for n in _amounts(text) if len(n) >= 4 and n not in facts]


def _mentions_other_amount(text: str, deal: dict[str, Any]) -> bool:
    """В тексте есть суммы, но среди них нет суммы черновика."""
    nums = {n for n in _amounts(text) if len(n) >= 4}
    return bool(nums) and _digits(deal["amount_text"]) not in nums


def critique(text: str, trace: list[dict[str, Any]], facts: set[str], reply: dict[str, Any]) -> str:
    """Замечание к черновику ответа или пустая строка, если всё подкреплено данными."""
    if not trace and re.search(r"\d", text):
        return "Проверка: в ответе есть цифры, но в этом ходе не вызван ни один инструмент. Вызови нужный инструмент и ответь по его данным."
    deal = reply.get("deal")
    if deal and _mentions_other_amount(text, deal):
        return "Проверка: сумма в ответе не совпадает с черновиком (" + deal["amount_text"] + "). Перепиши ответ с точной суммой черновика."
    bad = unsupported(text, facts)
    if bad:
        return ("Проверка: чисел " + ", ".join(bad[:3]) + " нет в результатах инструментов. Не считай в уме и не бери цифры из примеров: "
                "перепиши ответ только с суммами из инструментов этого хода (или вызови инструмент, который их посчитает).")
    return ""


MEMO_RX = re.compile(r"\s*\[показано:[^\]]*\]")


def _llm_turn(llm: LLM, bank: Bank, msgs: list[dict[str, Any]], message: str, timeout: float, trace: list[dict[str, Any]], created: list[str], state: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    reply = empty()
    deadline = time.monotonic() + timeout
    last_ok: tuple[str, dict[str, Any], dict[str, Any]] | None = None
    text = ""
    tools = openai_tools()
    facts: set[str] = _amounts(message)
    critiqued = False
    for _step in range(MAX_STEPS):
        remaining = deadline - time.monotonic()
        if remaining <= 0.5:
            raise LLMError("timeout")
        msg = llm.complete(msgs, tools, remaining)
        calls = msg.get("tool_calls") or []
        if not calls:
            text = MEMO_RX.sub("", (msg.get("content") or "")).strip()
            # Самопроверка: один раз возвращаем модели черновик ответа с замечанием, если цифры не из данных.
            note = critique(text, trace, facts, reply)
            if note and not critiqued and deadline - time.monotonic() > 3:
                critiqued = True
                log.info("llm self-check: %s", note[:80])
                msgs.append({"role": "assistant", "content": text})
                msgs.append({"role": "system", "content": note})
                continue
            break
        msgs.append({"role": "assistant", "content": msg.get("content") or None, "tool_calls": calls})
        for call in calls:
            fn = call.get("function") or {}
            name = fn.get("name") or ""
            started = time.monotonic()
            try:
                args = json.loads(fn.get("arguments") or "{}")
            except (json.JSONDecodeError, TypeError):
                args = None
                res: dict[str, Any] = {"ok": False, "error": {"code": "bad_json", "message": "Аргументы не разобрать как JSON — повторите вызов с корректным JSON"}}
            else:
                res = run_tool(bank, name, args if isinstance(args, dict) else None, context_text=message)
            ms = int((time.monotonic() - started) * 1000)
            trace.append({"name": name, "ms": ms, "ok": bool(res.get("ok"))})
            _facts(res, facts)
            if res.get("draft"):
                created.append(res["draft"]["draft_id"])
            if isinstance(args, dict):
                attach(reply, name, args, res)
                if res.get("ok"):
                    last_ok = (name, args, res)
                    state = ctx_from_tool(name, args, res, state)
            msgs.append({"role": "tool", "tool_call_id": call.get("id") or name, "content": json.dumps(res, ensure_ascii=False)[:MAX_TOOL_RESULT]})
    if not trace and re.search(r"\d", text):
        # Цифры без единого инструмента в этом ходе — модель выдумывает. Отвечают правила по данным.
        raise LLMError("ungrounded numbers")
    deal = reply.get("deal")
    if deal and _mentions_other_amount(text, deal):
        # Модель описала не ту сумму, что в черновике: показываем точный текст, карточка — источник правды.
        log.warning("llm text/deal mismatch: replaced")
        text = ""
    bad = unsupported(text, facts) if text else []
    if bad:
        # Сумма не из данных — модель посчитала в уме или взяла из примера. Показываем точный текст по данным.
        log.warning("llm unsupported numbers: %s", ",".join(bad[:3]))
        text = "" if (reply.get("deal") or reply.get("options") or reply.get("report") or reply.get("accounts") or reply.get("bills") or reply.get("rows")) else text
        if text:
            raise LLMError("unsupported numbers")
    reply["text"] = text or text_from_attachments(reply)
    if reply.pop("asked", False):
        pass  # кнопки-ответы на уточнение уже под вопросом
    elif last_ok:
        reply["follow"] = follow_for(last_ok[0], last_ok[1], last_ok[2], bank.mode)
    return reply, state


def _edge_case(message: str, bank: Bank, state: dict[str, Any], lang: str, model_enabled: bool) -> dict[str, Any] | None:
    """Обрабатывает small talk, шум и явные крайние случаи без случайного ответа модели."""
    t = rules.normalize(message)
    kk = lang == "kk"
    if not t:
        r = empty()
        r["text"] = "Не расслышал сообщение. Напишите, что хотите узнать или сделать." if not kk else "Хабарламаңызды түсінбедім. Не білгіңіз немесе істегіңіз келетінін жазыңыз."
        r["follow"] = rules.starters(bank, lang)
        return r

    r = empty()
    if re.search(r"\b(мошенн|мошенник|украли|украден|потерял карту|потеряла карту|не мой перевод|не моя операция|списали деньги без|взломали|обманули|алаяқ|ұрлап|жоғалттым)\w*\b", t):
        r["text"] = ("Если подозреваете мошенничество, не подтверждайте операции и срочно позвоните в поддержку по номеру 666. Я могу помочь проверить доступные операции в приложении." if not kk else
                     "Алаяқтыққа күмәндансаңыз, операцияларды растамаңыз да, 666 нөмірі арқылы қолдауға дереу хабарласыңыз. Қосымшадағы операцияларды тексеруге көмектесемін.")
        r["follow"] = [rules.btn("ops", "Проверить операции" if not kk else "Операцияларды тексеру")]
        return r

    if re.fullmatch(r"(привет|приветик|здравствуй|здравствуйте|доброе утро|добрый день|добрый вечер|сәлем|салем|сәлеметсіз бе|как дела|как ты|ты кто|кто ты|что ты умеешь|чем можешь помочь|чем поможешь)", t):
        r["text"] = ("Я ваш персональный AI-помощник BCC. Помогу разобраться со счетами и операциями, расходами и доступными услугами. С чего начнём? Если вопрос срочный — позвоните в поддержку по номеру 666." if not kk else
                     "Мен BCC-нің жеке AI-көмекшісімін. Шоттар, операциялар, шығындар және қолжетімді қызметтер бойынша көмектесемін. Неден бастаймыз? Шұғыл мәселе болса, 666 нөміріне хабарласыңыз.")
        r["follow"] = rules.starters(bank, lang)
        return r

    if re.fullmatch(r"(спасибо|спасибо большое|благодарю|рахмет|көп рахмет|ок|окей|понятно|ясно)", t):
        r["text"] = "Пожалуйста. Если хотите, продолжим — могу помочь со счетами, расходами или платежами." if not kk else "Оқасы жоқ. Қаласаңыз, шоттар, шығындар немесе төлемдер бойынша көмектесемін."
        r["follow"] = rules.starters(bank, lang)
        return r

    if model_enabled and re.search(r"\b(анекдот|погода|рецепт|стих|напиши код|домашн\w* задан|кто президент|фильм посовет|песн\w*)\b", t):
        r["text"] = ("Я специализируюсь на банковских вопросах и возможностях приложения BCC. Могу показать счета, разобрать расходы или помочь подготовить доступную операцию." if not kk else
                     "Мен BCC қосымшасының банк қызметтері бойынша көмектесемін. Шоттарды көрсетіп, шығындарды талдап немесе қолжетімді операцияны дайындай аламын.")
        r["follow"] = rules.starters(bank, lang)
        return r

    if re.search(r"\b(тупой|дурак|идиот|бестолков|бесполезн)\w*\b", t):
        r["text"] = "Похоже, я не понял задачу. Сформулируйте её своими словами — постараюсь помочь. Если вопрос срочный, позвоните в поддержку по номеру 666."
        r["follow"] = rules.starters(bank, lang)
        return r

    # Не просим уже известные параметры и не перебиваем контекст списка/поездки.
    if not state.get("trip") and not state.get("options"):
        if re.fullmatch(r"(переведи|перевод|отправь|скинь|оплати|заплати|сделай перевод|помоги|помоги мне)", t):
            r["text"] = ("Уточните, пожалуйста: что именно нужно сделать? Для перевода нужны получатель и сумма, для оплаты — какой счёт оплатить." if not kk else
                         "Нақтылап жазыңыз: не істеу керек? Аударым үшін алушы мен сома, төлем үшін төлем шоты қажет.")
            r["follow"] = rules.starters(bank, lang)
            return r

    return None


def chat(db: Session, llm: LLM, sess: ChatSession, bank: Bank, message: str, lang: str, timeout: float, moment: Moment | None = None) -> dict[str, Any]:
    started = time.monotonic()
    past = history(db, sess.id, bank.persona_id)
    state = dict(sess.ctx or {})
    trace: list[dict[str, Any]] = []
    source = "rules"
    reply: dict[str, Any] | None = None
    if moment is not None:
        # Чат из карточки: тот же черновик, цифры — от бэкенда (доработка 3).
        from .moments import Moments

        got = moment_chat.turn(Moments(db, bank, llm), moment, message, lang)
        if got is not None:
            reply, source, trace = got
            remember(db, bank, "user", message)
            remember(db, bank, "assistant", reply["text"])
            sess.updated_at = bank.now
            log.info("chat moment=%s source=%s tools=%s", moment.id, source, ",".join(t["name"] for t in trace))
            return {"reply": reply, "source": source, "tools": trace, "ms": int((time.monotonic() - started) * 1000), "moment": moment_chat.payload(moment)}
    greeting = bool(re.fullmatch(r"(привет|приветик|здравствуй|здравствуйте|доброе утро|добрый день|добрый вечер|сәлем|салем|сәлеметсіз бе|как дела|как ты|ты кто|кто ты|что ты умеешь|чем можешь помочь|чем поможешь)", rules.normalize(message)))
    # При включённой модели пропускаем приветствие через обычный ход, чтобы
    # оно осталось в истории и продолжение диалога не теряло реплику.
    reply = None if llm.enabled and greeting else _edge_case(message, bank, state, lang, llm.enabled)
    if reply is None and llm.enabled:
        msgs: list[dict[str, Any]] = [{"role": "system", "content": system_prompt(bank.persona, bank.today, lang)}]
        if moment is not None:
            msgs.append({"role": "system", "content": moment_chat.context_prompt(moment)})
        msgs += [{"role": m.role, "content": m.content} for m in past]
        msgs.append({"role": "user", "content": message})
        created: list[str] = []
        try:
            reply, state = _llm_turn(llm, bank, msgs, message, timeout, trace, created, state)
            source = "llm"
        except Exception as e:  # noqa: BLE001 — любой сбой модели уходит в правила
            log.warning("llm failed: %s", type(e).__name__ + (": " + str(e) if isinstance(e, LLMError) else ""))
            for draft_id in created:
                d = db.get(Draft, draft_id)
                if d is not None and d.status == "pending":
                    d.status = "cancelled"
            trace.append({"name": "llm", "ms": int((time.monotonic() - started) * 1000), "ok": False})
            state = dict(sess.ctx or {})
            reply = None
    if reply is None:
        reply, state = rules.answer(bank, message, state, lang)
    if greeting:
        reply = _edge_case(message, bank, state, lang, llm.enabled) or reply
    state = with_options(state, reply)
    remember(db, bank, "user", message)
    remember(db, bank, "assistant", memo(reply, state))
    sess.ctx = state
    sess.updated_at = bank.now
    log.info("chat source=%s tools=%s ms=%d", source, ",".join(t["name"] for t in trace), int((time.monotonic() - started) * 1000))
    out: dict[str, Any] = {"reply": reply, "source": source, "tools": trace, "ms": int((time.monotonic() - started) * 1000)}
    if moment is not None:
        out["moment"] = moment_chat.payload(moment)
    return out


def action(db: Session, sess: ChatSession, bank: Bank, action_id: str, period: str | None, option_id: str | None, passengers: int, label: str | None) -> dict[str, Any]:
    started = time.monotonic()
    state = dict(sess.ctx or {})
    if action_id == "pick":
        if not option_id:
            reply = empty()
            reply["text"] = "Не выбран вариант."
        else:
            reply = rules.pick_option(bank, option_id, passengers)
    elif action_id in ("ticket.air", "ticket.rail"):
        # «Лучше поездом» после показанных рейсов — тот же маршрут и дата; с плитки — спросим куда и когда.
        kind = action_id.split(".")[1]
        base = state.get("trip_done") if state.get("trip_done") and label and label.startswith("Лучше") else {}
        reply, state = rules.trip_reply(bank, {**base, "kind": kind}, state)
    else:
        reply = rules.run_action(bank, action_id, period)
        if action_id in ("income", "spend", "income.ops", "spend.ops", "report"):
            state = {"last": action_id, "period": period if period in (CUR, PREV) else CUR}
        elif action_id in ("income.compare", "spend.compare"):
            state = {"last": action_id.split(".")[0], "period": CUR}
    state = with_options(state, reply)
    remember(db, bank, "user", label or action_id)
    remember(db, bank, "assistant", memo(reply, state))
    sess.ctx = state
    sess.updated_at = bank.now
    return {"reply": reply, "source": "action", "tools": [], "ms": int((time.monotonic() - started) * 1000)}
