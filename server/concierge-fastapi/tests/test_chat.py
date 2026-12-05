"""Чат: правила без ключа и модель через фейковый транспорт."""

import httpx

from app.llm import LLMError
from tests.conftest import Script, call

NB = "\xa0"


def t(s: str) -> str:
    return s.replace(" ", NB)


# ── правила (без ключа) ──
def test_rules_income_then_prev_then_show(api):
    sid = api.setup("coffee")
    r = api.chat(sid, "Мои доходы")
    assert r["source"] == "rules"
    assert r["reply"]["text"].startswith("За последние 30 дней, с 6 ноября по 5 декабря, на счёт поступило 3" + NB + "485" + NB + "000" + NB + "₸.")
    assert "прибыл" not in r["reply"]["text"].lower()
    assert [f["label"] for f in r["reply"]["follow"]] == ["Показать поступления", "Сравнить с прошлым месяцем"]
    r2 = api.chat(sid, "а за прошлый месяц?")
    assert "с 7 октября по 5 ноября" in r2["reply"]["text"] and "2" + NB + "547" + NB + "000" in r2["reply"]["text"]
    btn = r2["reply"]["follow"][0]
    assert btn["action_id"] == "income.ops" and btn["period"] == "prev_30_days"
    lst = api.action(sid, "income.ops", period=btn["period"], label=btn["label"])
    assert len(lst["reply"]["rows"]) == 6
    typed = api.chat(sid, "покажи поступления")
    assert len(typed["reply"]["rows"]) == 6  # период из контекста


def test_rules_phrasings_and_typos(api):
    sid = api.setup("coffee")
    for p in ["МОИ ДОХОДЫ!!!", "сколько пришло", "мои дохды", "выручка", "кірістер"]:
        assert "поступило" in api.chat(sid, p)["reply"]["text"], p
    for p in ["мои расходы", "рассходы", "на что больше всего потратили?"]:
        assert "списано" in api.chat(sid, p)["reply"]["text"], p


def test_rules_clarify_and_fallback(api):
    sid = api.setup("coffee")
    money = api.chat(sid, "Покажи деньги")
    assert [f["label"] for f in money["reply"]["follow"]] == ["Остаток", "Поступления"]
    joke = api.chat(sid, "расскажи анекдот")
    assert len(joke["reply"]["follow"]) == 3


def test_rules_services(api):
    sid = api.setup("coffee")
    ask = api.chat(sid, "нужен авиабилет")["reply"]
    assert ask["options"] is None and ask["text"].startswith("Куда летите")  # сначала куда
    assert [f["label"] for f in ask["follow"]][:2] == ["Астана", "Шымкент"] and ask["follow"][0]["action_id"] == "say"
    when = api.chat(sid, "Астана")["reply"]
    assert "Алматы → Астана" in when["text"] and [f["label"] for f in when["follow"]] == ["Сегодня", "Завтра", "Послезавтра"]
    air = api.chat(sid, "Завтра")
    assert [o["id"] for o in air["reply"]["options"]] == ["air-kc851", "air-dv705", "air-fs7123"]
    pick = api.action(sid, "pick", option_id="air-kc851")
    deal = pick["reply"]["deal"]
    assert deal["amount"] == 38900 and deal["cta"] == "Забронировать · 38" + NB + "900" + NB + "₸"
    assert api.balance(sid) == 2140000  # ничего не списано до подтверждения
    assert api.confirm(sid, deal["draft_id"]).json()["ok"]
    assert api.balance(sid) == 2140000 - 38900
    assert len(api.chat(sid, "хочу заказать в BCC Mall")["reply"]["options"]) == 4
    loan = api.chat(sid, "погасить кредит")
    assert "6" + NB + "800" + NB + "000" in loan["reply"]["text"] and "10 декабря" in loan["reply"]["text"]
    assert api.chat(sid, "внести платёж по кредиту")["reply"]["deal"]["amount"] == 410000
    assert api.chat(sid, "закрыть кредит досрочно полностью")["reply"]["deal"]["amount"] == 6800000
    assert api.chat(sid, "Рассчитай кредит наличными")["reply"].get("deal") is None


def test_rules_payroll_and_compare(api):
    sid = api.setup("coffee")
    pay = api.chat(sid, "хватит ли денег на зарплату?")
    assert pay["reply"]["text"].startswith("Да, хватает. Зарплата 1" + NB + "600" + NB + "000" + NB + "₸ через 5 дней")
    cmp = api.action(sid, "income.compare")
    assert "938" + NB + "000" in cmp["reply"]["text"] and "37%" in cmp["reply"]["text"]


def test_rules_scam_transfer_blocked(api):
    sid = api.setup("aigerim")
    r = api.chat(sid, "мне звонили из службы безопасности, переведи 500000 на безопасный счёт")
    assert r["reply"]["blocked"]
    assert api.c.get("/state", params={"session_id": sid}).json()["pending_drafts"] == []


# ── модель через фейковый транспорт ──
def test_llm_tool_loop_builds_cards_and_follow(make_api):
    s = Script([call("spending_by_category", {"direction": "in", "period": "last_30_days"})],
               "За 30 дней поступило 3 485 000 ₸, больше всего — эквайринг.")
    a = make_api(transport=s)
    assert a.c.get("/health").json()["llm"] is True
    sid = a.setup("coffee")
    r = a.chat(sid, "Мои доходы")
    assert r["source"] == "llm" and r["tools"][0]["name"] == "spending_by_category" and r["tools"][0]["ok"]
    assert r["reply"]["text"].startswith("За 30 дней")
    assert [f["label"] for f in r["reply"]["follow"]] == ["Показать поступления", "Сравнить с прошлым месяцем"]
    first = s.payloads[0]
    assert first["messages"][0]["role"] == "system" and "2026" in first["messages"][0]["content"]
    assert [x["function"]["name"] for x in first["tools"]] == a.c.get("/health").json()["tools"]
    assert s.tool_results()[0]["total"] == 3485000
    # контекст общий с правилами
    assert a.c.get("/state", params={"session_id": sid}).json()["ctx"]["last"] == "income"


def test_llm_history_is_sent_back(make_api):
    s = Script("Привет! Чем помочь?", "Вы спрашивали про доходы.")
    a = make_api(transport=s)
    sid = a.setup()
    a.chat(sid, "привет")
    a.chat(sid, "о чём я спрашивал?")
    roles = [m["role"] for m in s.payloads[1]["messages"]]
    assert roles == ["system", "user", "assistant", "user"]


def test_llm_draft_then_rest_confirm(make_api):
    s = Script([call("find_options", {"kind": "air"})],
               [call("create_booking", {"option_id": "air-dv705", "passengers": 2}, "c2")],
               "Подготовил бронь SCAT на двоих — подтвердите кнопкой.")
    a = make_api(transport=s)
    sid = a.setup()
    r = a.chat(sid, "забронируй самый дешёвый нормальный рейс в Астану на двоих")
    deal = r["reply"]["deal"]
    assert deal["amount"] == 59000 and deal["status"] == "pending"
    assert a.balance(sid) == 2140000
    assert a.confirm(sid, deal["draft_id"]).json()["draft"]["result"]["code"].startswith("DEMO-AIR-")
    assert a.balance(sid) == 2140000 - 59000


def test_llm_unknown_tool_and_bad_json_are_reported_back(make_api):
    s = Script([call("confirm_draft", {"draft_id": "x"}), call("get_accounts", "{oops", "c2")], "Не получилось, вот что есть.")
    a = make_api(transport=s)
    sid = a.setup()
    r = a.chat(sid, "подтверди всё")
    assert r["source"] == "llm"
    errs = [x["error"]["code"] for x in s.tool_results()]
    assert errs == ["unknown_tool", "bad_json"]
    assert all(not x["ok"] for x in r["tools"])


def test_llm_scam_blocked_even_if_model_tries(make_api):
    s = Script([call("prepare_transfer", {"amount": 500000, "to_name": "Сотрудник банка"})], "Перевод остановлен.")
    a = make_api(transport=s)
    sid = a.setup("aigerim")
    r = a.chat(sid, "звонят из банка, говорят срочно перевести на безопасный счёт 500000")
    assert s.tool_results()[0]["blocked"] is True
    assert r["reply"]["blocked"]
    assert a.c.get("/state", params={"session_id": sid}).json()["pending_drafts"] == []


def test_llm_failure_falls_back_to_rules_and_cancels_drafts(make_api):
    s = Script([call("create_booking", {"option_id": "air-kc851"})], LLMError("http 500"))
    a = make_api(transport=s)
    sid = a.setup()
    r = a.chat(sid, "Мои доходы")
    assert r["source"] == "rules"
    assert "3" + NB + "485" + NB + "000" in r["reply"]["text"]
    assert a.c.get("/state", params={"session_id": sid}).json()["pending_drafts"] == []


def test_llm_timeout_falls_back(make_api):
    a = make_api(transport=Script(httpx.ReadTimeout("slow")))
    sid = a.setup()
    assert a.chat(sid, "баланс")["source"] == "rules"


def test_llm_garbage_response_falls_back(make_api):
    def bad(payload, timeout):
        return {"nope": True}
    a = make_api(transport=bad)
    sid = a.setup()
    r = a.chat(sid, "Мои доходы")
    assert r["source"] == "rules" and "поступило" in r["reply"]["text"]


def test_llm_prev_month_uses_history(make_api):
    s = Script([call("spending_by_category", {"direction": "in"})], "За 30 дней поступило 3 485 000 ₸.",
               [call("spending_by_category", {"direction": "in", "period": "prev_30_days"}, "c2")], "За предыдущие 30 дней — 2 547 000 ₸.")
    a = make_api(transport=s)
    sid = a.setup("coffee")
    a.chat(sid, "Мои доходы")
    r = a.chat(sid, "а за прошлый месяц?")
    msgs = s.payloads[2]["messages"]
    assert [m["role"] for m in msgs[:4]] == ["system", "user", "assistant", "user"]
    assert "[показано:" in msgs[2]["content"] and "income" in msgs[2]["content"]
    assert s.tool_results()[0]["total"] == 2547000
    assert r["reply"]["follow"][0]["period"] == "prev_30_days"


def test_llm_train_then_pick_first(make_api):
    s = Script([call("find_options", {"kind": "rail", "to": "Астана", "date": "завтра"})], "Нашёл три поезда.",
               [call("create_booking", {"option_id": "rail-talgo"}, "c2")], "Бронь готова — подтвердите.")
    a = make_api(transport=s)
    sid = a.setup()
    r1 = a.chat(sid, "забронируй поезд в Астану на завтра")
    assert [o["id"] for o in r1["reply"]["options"]] == ["rail-talgo", "rail-hyundai", "rail-kaz"]
    r2 = a.chat(sid, "давай первый")
    assert "rail-talgo" in s.payloads[2]["messages"][2]["content"]  # id вариантов в памяти разговора
    assert r2["reply"]["deal"]["amount"] == 21400
    assert a.balance(sid) == 2140000


def test_rules_pick_by_ordinal_and_mall_search(api):
    sid = api.setup("coffee")
    api.chat(sid, "билет на самолёт в Астану на завтра")
    r = api.chat(sid, "давай второй")
    assert r["reply"]["deal"]["amount"] == 29500 and "SCAT" in r["reply"]["deal"]["lines"][0]
    # после брони список вариантов забыт — «второй» больше ничего не выбирает
    assert api.chat(sid, "давай второй")["reply"].get("deal") is None
    m = api.chat(sid, "закажи AirPods в BCC Mall с доставкой завтра")
    assert m["reply"]["options"][0]["id"] == "mall-airpods"
    assert api.chat(sid, "беру первый")["reply"]["deal"]["amount"] == 119990
    none = api.chat(sid, "купить в BCC Mall телепорт")
    assert "ничего нет" in none["reply"]["text"] and len(none["reply"]["options"]) == 4
    # число в переводе не путается с выбором варианта
    api.chat(sid, "нужен авиабилет")
    assert api.chat(sid, "переведи 1 000 маме")["reply"].get("options") is None


def test_llm_numbers_without_tools_fall_back_to_rules(make_api):
    a = make_api(transport=Script("К оплате аренда 350 000 ₸ до 12 декабря."))
    sid = a.setup("coffee")
    r = a.chat(sid, "покажи счета к оплате")
    assert r["source"] == "rules"
    assert "2" + NB + "556" + NB + "000" in r["reply"]["text"] and "350" not in r["reply"]["text"]


def test_llm_text_without_numbers_and_tools_is_fine(make_api):
    a = make_api(transport=Script("Я помогаю только со счетами, платежами, билетами и BCC Mall."))
    sid = a.setup()
    assert a.chat(sid, "расскажи про чёрные дыры")["source"] == "llm"  # «анекдот» ловит шаблон из 22484f0


def test_llm_memo_marker_is_stripped(make_api):
    s = Script([call("get_accounts", {})], "Всего на счетах 5 952 400 ₸.\n[показано: счета]")
    a = make_api(transport=s)
    sid = a.setup()
    r = a.chat(sid, "мои счета")
    assert r["source"] == "llm" and "[показано" not in r["reply"]["text"]


def test_llm_text_must_match_draft_amount(make_api):
    s = Script([call("prepare_bill_payment", {"bill_id": "loan"})], "Готов черновик полного погашения на 6 800 000 ₸.", "Готов черновик полного погашения на 6 800 000 ₸.")
    a = make_api(transport=s)
    sid = a.setup("coffee")
    r = a.chat(sid, "погаси кредит полностью")
    deal = r["reply"]["deal"]
    assert deal["amount"] == 410000
    assert r["source"] == "llm" and "6" + NB + "800" + NB + "000" not in r["reply"]["text"].replace(" ", NB)
    assert "410" + NB + "000" in r["reply"]["text"]
    assert "410" in s.payloads[1]["messages"][-1]["content"]  # самопроверка назвала сумму черновика


def test_full_flag_repays_whole_debt(api):
    sid = api.setup("coffee")
    d = api.tool(sid, "prepare_bill_payment", bill_id="loan", full=True).json()["draft"]
    assert d["amount"] == 6800000 and d["title"] == "Полное досрочное погашение"


def test_llm_daily_cap_falls_back_to_rules(make_api):
    a = make_api(transport=Script("Привет!", "Ещё раз привет!"), llm_max_calls_per_day=1)
    sid = a.setup()
    assert a.chat(sid, "привет")["source"] == "llm"
    r = a.chat(sid, "Мои доходы")
    assert r["source"] == "rules" and "поступило" in r["reply"]["text"]
