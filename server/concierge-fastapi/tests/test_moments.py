"""AI-момент после платежа: контрольные примеры S-01…S-03 и проверки перед защитой (FEATURES.md)."""

from tests.conftest import Script

NB = "\xa0"
TR = {"from": "ALA", "to": "IST", "city": "Стамбул", "country": "TR", "passengers": 2}


def moment(api, sid, op_id, **kw):
    r = api.c.post("/moments", json={"session_id": sid, "op_id": op_id, **kw})
    assert r.status_code == 200, r.text
    return r.json()


def post(api, mid, path, **kw):
    return api.c.post("/moments/" + mid + "/" + path, json=kw)


def test_s01_trip_package_refine_and_single_confirm(api):
    sid = api.setup("aigerim")
    before = api.balance(sid)
    m = moment(api, sid, "op-1", merchant="Air Astana", mcc="4511", amount=185000, receipt=TR)["moment"]
    assert m["decision"]["kind"] == "show" and m["status"] == "shown"
    assert [(s["id"], s["price"]) for s in m["services"]] == [("insurance", 5000), ("esim", 4990)]
    assert m["total"] == 9990 and m["version"] == 1
    sources = {f["source"] for f in m["decision"]["facts"]}
    assert {"operation", "receipt", "catalog"} <= sources  # «Почему я это вижу»
    assert api.balance(sid) == before - 185000  # платёж Air Astana проведён
    # уточнение без модели — правила, итог считает код
    r = post(api, m["id"], "refine", session_id=sid, text="Полис уже есть, оставь интернет", version=1).json()
    assert r["refine"]["action"] == "apply" and r["refine"]["source"] == "rules"
    assert r["moment"]["selected"] == ["esim"] and r["moment"]["total"] == 4990 and r["moment"]["version"] == 2
    # подтверждение старой версии отклоняется
    stale = post(api, m["id"], "confirm", session_id=sid, version=1)
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "stale_version"
    ok = post(api, m["id"], "confirm", session_id=sid, version=2).json()
    assert not ok["repeat"] and ok["result"]["total"] == 4990 and ok["result"]["code"].startswith("BCC-")
    again = post(api, m["id"], "confirm", session_id=sid, version=2).json()
    assert again["repeat"] and again["result"]["code"] == ok["result"]["code"]
    assert api.balance(sid) == before - 185000 - 4990  # одно списание пакета


def test_s02_same_payment_without_receipt_is_silent(api):
    sid = api.setup("aigerim")
    m = moment(api, sid, "op-2", merchant="Air Astana", mcc="4511", amount=185000)["moment"]
    d = m["decision"]
    assert d["kind"] == "skip" and m["status"] == "skipped" and not m["services"]
    assert "маршрут" in d["reason"].lower() and d["missing"] == ["Маршрут (тестовая квитанция)"]
    route = [f for f in d["facts"] if f["label"] == "Маршрут"][0]
    assert route["value"] == "неизвестен" and not route["ok"]  # направление прошлой поездки не подставлено
    ops = api.c.get("/state", params={"session_id": sid, "limit": 3}).json()["transactions"]
    assert ops[0]["title"] == "Air Astana" and ops[0]["amount"] == -185000
    xray = api.c.get("/moments/last", params={"session_id": sid}).json()["moment"]
    assert xray["id"] == m["id"] and xray["op_id"] == "op-2"


def test_s03_cashgap_deficit_reminder_and_expected_income(api):
    sid = api.setup("coffee")
    m = moment(api, sid, "op-3")["moment"]  # аренда 950 000 со счёта 2 140 000
    f = m["forecast"]
    assert f["balance"] == 1190000 and f["payroll"] == 1600000 and f["after"] == -410000 and f["deficit"] == 410000
    assert m["decision"]["kind"] == "show" and m["forecast_view"]["warning"]
    assert m["forecast_view"]["balance_text"] != m["forecast_view"]["after_text"]  # остаток и прогноз — разные числа
    rem = post(api, m["id"], "confirm", session_id=sid, version=m["version"]).json()
    assert rem["result"]["kind"] == "reminder" and "410" + NB + "000" in " ".join(rem["result"]["lines"])
    assert api.balance(sid) == 1190000  # напоминание денег не списывает
    # тот же сценарий, но с поступлением 600 000 до выплаты
    sid2 = api.setup("coffee", session_id="s_cashgap2")
    m2 = moment(api, sid2, "op-4")["moment"]
    r = post(api, m2["id"], "expected", session_id=sid2, amount=600000).json()["moment"]
    assert r["forecast"]["after"] == 190000 and r["decision"]["kind"] == "skip" and not r["forecast_view"]["warning"]
    assert r["forecast_view"]["after_text"] == "+190" + NB + "000" + NB + "₸"


def test_repeat_event_and_cancel_do_nothing_twice(api):
    sid = api.setup("aigerim")
    before = api.balance(sid)
    m = moment(api, sid, "op-5", receipt=TR)["moment"]
    rep = moment(api, sid, "op-5", receipt=TR)
    assert rep["repeat"] and rep["moment"]["id"] == m["id"]
    assert api.balance(sid) == before - 185000  # второго списания нет
    post(api, m["id"], "cancel", session_id=sid)
    r = post(api, m["id"], "confirm", session_id=sid, version=1)
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_editable"
    assert api.balance(sid) == before - 185000


def test_gate_hidden_and_consent(api):
    sid = api.setup("aigerim")
    hidden = moment(api, sid, "op-6", receipt=TR, prefs={"hidden": ["travel:ALA-IST"]})["moment"]
    assert hidden["decision"]["kind"] == "skip" and "скрыли" in hidden["decision"]["reason"]
    off = moment(api, sid, "op-7", receipt=TR, prefs={"consent": False})["moment"]
    assert "согласия" in off["decision"]["reason"]


def test_manual_select_rejects_unknown(api):
    sid = api.setup("aigerim")
    m = moment(api, sid, "op-8", receipt={**TR, "arrival": "14:20"})["moment"]
    assert [s["id"] for s in m["services"]] == ["insurance", "esim", "transfer"] and m["selected"] == ["insurance", "esim"]
    ok = post(api, m["id"], "select", session_id=sid, selected=["esim", "transfer"], version=1).json()["moment"]
    assert ok["total"] == 4990 + 12000 and ok["version"] == 2
    bad = post(api, m["id"], "select", session_id=sid, selected=["hotel"], version=2)
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "unknown_service"


def _json(obj):
    import json
    return {"choices": [{"message": {"role": "assistant", "content": json.dumps(obj, ensure_ascii=False)}}]}


class JsonScript(Script):
    def __call__(self, payload, timeout):
        self.payloads.append(payload)
        step = self.steps.pop(0)
        if isinstance(step, Exception):
            raise step
        return _json(step)


def test_live_refine_validated_and_vague_asks(make_api):
    s = JsonScript({"action": "apply", "selected": ["esim"], "question": ""},
                   {"action": "clarify", "selected": ["esim"], "question": "Что убрать: eSIM?"},
                   {"action": "apply", "selected": ["esim", "hotel"], "question": ""})
    api = make_api(transport=s, llm_api_key="k")
    sid = api.setup("aigerim")
    m = moment(api, sid, "op-9", receipt=TR)["moment"]
    r = post(api, m["id"], "refine", session_id=sid, text="Полис уже есть, оставь интернет. Карта 4400 1234 5678 9012", version=1).json()
    assert r["refine"]["source"] == "live" and r["moment"]["total"] == 4990
    sent = s.payloads[0]
    assert sent["response_format"]["type"] == "json_schema"
    assert "4400" not in sent["messages"][-1]["content"]  # реквизиты скрыты перед моделью
    q = post(api, m["id"], "refine", session_id=sid, text="это убери", version=2).json()
    assert q["refine"]["action"] == "clarify" and q["moment"]["version"] == 2
    # модель назвала услугу не из каталога → отклонено, сработали правила, пакет цел
    bad = post(api, m["id"], "refine", session_id=sid, text="верни страховку", version=2).json()
    assert bad["refine"]["source"] == "rules" and "не из каталога" in bad["refine"]["why"]
    assert bad["moment"]["selected"] == ["insurance", "esim"]


def test_model_timeout_keeps_package(make_api):
    import httpx
    s = JsonScript(httpx.ReadTimeout("slow"))
    api = make_api(transport=s, llm_api_key="k")
    sid = api.setup("aigerim")
    m = moment(api, sid, "op-10", receipt=TR)["moment"]
    r = post(api, m["id"], "refine", session_id=sid, text="убери страховку", version=1).json()
    assert r["refine"]["source"] == "rules" and r["moment"]["selected"] == ["esim"]


def chat(api, sid, mid, text):
    r = api.c.post("/chat", json={"session_id": sid, "message": text, "moment_id": mid})
    assert r.status_code == 200, r.text
    return r.json()


def test_chat_drives_the_card(api):
    """Доработка 3: «почему» → «полис есть» → ручной возврат страховки → «а сколько теперь?»."""
    sid = api.setup("aigerim")
    before = api.balance(sid)
    m = moment(api, sid, "op-c1", receipt=TR)["moment"]
    why = chat(api, sid, m["id"], "Почему мне это предложили?")
    assert "из тестовой квитанции" in why["reply"]["text"] and "из тестового каталога" in why["reply"]["text"]
    assert "ALA → IST" in why["reply"]["text"] and "2 пассажира" in why["reply"]["text"]
    r = chat(api, sid, m["id"], "Полис уже есть, оставь интернет")
    assert r["reply"]["text"] == "Оставил eSIM. Итого 4" + NB + "990" + NB + "₸."
    assert r["moment"]["selected"] == ["esim"] and r["moment"]["total"] == 4990 and r["moment"]["version"] == 2
    assert r["tools"][0]["name"] == "moment_refine"
    # карточка видит тот же черновик
    card = api.c.get("/moments/" + m["id"], params={"session_id": sid}).json()["moment"]
    assert card["selected"] == ["esim"] and card["version"] == 2
    # клиент вручную возвращает страховку
    post(api, m["id"], "select", session_id=sid, selected=["insurance", "esim"], version=2)
    q = chat(api, sid, m["id"], "А сколько теперь?")
    assert q["reply"]["text"].endswith("Итого 9" + NB + "990" + NB + "₸.")
    vague = chat(api, sid, m["id"], "убери это")
    assert vague["reply"]["text"].startswith("Что убрать") and vague["moment"]["version"] == 3
    # из чата не оформляется: деньги не двигаются
    chat(api, sid, m["id"], "Оформи пакет")
    assert api.balance(sid) == before - 185000
    ok = post(api, m["id"], "confirm", session_id=sid, version=3).json()
    assert ok["result"]["total"] == 9990
    late = chat(api, sid, m["id"], "убери страховку")
    assert "уже оформлен" in late["reply"]["text"]


def test_candidates_reasons_and_economics(api):
    sid = api.setup("aigerim")
    m = moment(api, sid, "op-c2", receipt=TR)["moment"]
    cons = {c["id"]: c for c in m["decision"]["considered"]}
    assert len(cons) == 8 and [k for k, c in cons.items() if c["status"] == "offer"] == ["insurance", "esim"]
    assert cons["transfer"]["status"] == "skip" and "времени прилёта" in cons["transfer"]["reason"]
    assert cons["fx"]["status"] == "skip" and cons["installment"]["status"] == "skip"
    eco = m["economics"]
    assert eco["client_total"] == 9990 and eco["bank_income"] == 1250 + 499 and len(eco["assumptions"]) == 3
    # трансфер — только при известном времени прилёта и по желанию клиента
    m2 = moment(api, sid, "op-c3", receipt={**TR, "arrival": "14:20"})["moment"]
    assert {c["id"]: c["status"] for c in m2["decision"]["considered"]}["transfer"] == "optional" and m2["total"] == 9990
    # скрытая услуга не попадает в карточку
    m3 = moment(api, sid, "op-c4", receipt=TR, prefs={"hidden": ["service:esim"]})["moment"]
    assert [s["id"] for s in m3["services"]] == ["insurance"]


def test_chat_live_refine_and_model_down(make_api):
    import httpx
    s = JsonScript({"action": "apply", "selected": ["esim"], "question": ""}, httpx.ReadTimeout("slow"))
    api = make_api(transport=s, llm_api_key="k")
    sid = api.setup("aigerim")
    m = moment(api, sid, "op-c5", receipt=TR)["moment"]
    r = chat(api, sid, m["id"], "Полис уже есть, оставь интернет")
    assert r["source"] == "llm" and r["tools"][0]["source"] == "live" and r["moment"]["total"] == 4990
    # модель упала — правила, предыдущий выбор не теряется
    r2 = chat(api, sid, m["id"], "верни страховку")
    assert r2["tools"][0]["source"] == "rules" and r2["moment"]["selected"] == ["insurance", "esim"]


def test_chat_card_in_kazakh(api):
    sid = api.setup("aigerim")
    m = moment(api, sid, "op-kk", receipt=TR)["moment"]
    r = api.c.post("/chat", json={"session_id": sid, "message": "Полис уже есть, оставь интернет", "moment_id": m["id"], "lang": "kk"}).json()
    assert r["reply"]["text"] == "eSIM-ді қалдырдым. Барлығы 4" + NB + "990" + NB + "₸."
    why = api.c.post("/chat", json={"session_id": sid, "message": "неге?", "moment_id": m["id"], "lang": "kk"}).json()
    assert "тест түбіртегінен" in why["reply"]["text"] and "тест каталогынан" in why["reply"]["text"]
