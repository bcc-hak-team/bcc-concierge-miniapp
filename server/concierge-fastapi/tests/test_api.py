from datetime import timedelta

from app.tools import TOOL_NAMES


def test_health_shape(api):
    h = api.c.get("/health").json()
    assert set(h) == {"ok", "model", "chat", "menu", "setup", "llm", "db", "tools"}
    assert h["ok"] and h["chat"] and h["menu"] and h["setup"] and h["db"]
    assert h["llm"] is False
    assert h["tools"] == ["get_accounts", "list_transactions", "spending_by_category", "list_bills", "prepare_transfer",
                          "prepare_bill_payment", "find_options", "free_slots", "create_booking", "create_order",
                          "deposit_offers", "prepare_deposit_open", "suggest_replies"]
    assert "confirm" not in " ".join(TOOL_NAMES)


def test_profiles_setup_menu(api):
    ids = [p["id"] for p in api.c.get("/profiles").json()["profiles"]]
    assert ids == ["aigerim", "daniyar", "coffee", "flowers"]
    r = api.c.post("/setup", json={"persona": "coffee"}).json()
    assert [t["action_id"] for t in r["menu"]["tiles"]] == ["tickets", "mall", "ops", "loan"]
    assert [s["label"] for s in r["menu"]["starters"]] == ["Сколько поступило за месяц?", "На что больше всего потратили?", "Хватит ли денег на зарплату?"]
    assert any(q["label"] == "Мои доходы" and q["action_id"] == "income" for q in r["menu"]["all_questions"])
    m = api.c.get("/menu", params={"session_id": r["session_id"]}).json()
    assert m["menu"] == r["menu"]
    kk = api.c.post("/setup", json={"persona": "coffee", "lang": "kk"}).json()
    assert [s["action_id"] for s in kk["menu"]["starters"]] == ["income", "spend", "payroll"]


def test_errors_are_uniform(api):
    r = api.c.post("/setup", json={"persona": "nobody"})
    assert r.status_code == 404 and r.json()["error"]["code"] == "unknown_persona"
    r = api.c.post("/chat", json={"session_id": "nope", "message": "привет"})
    assert r.status_code == 404 and r.json()["error"]["code"] == "unknown_session"
    r = api.c.post("/chat", json={"session_id": "x"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "bad_request"
    sid = api.setup()
    r = api.tool(sid, "confirm_draft")
    assert r.status_code == 404 and r.json()["error"]["code"] == "unknown_tool"
    r = api.c.post("/action", json={"session_id": sid, "action_id": "hack"})
    assert r.status_code == 422
    r = api.c.post("/chat", content=b"{" + b" " * 70000 + b"}", headers={"content-type": "application/json"})
    assert r.status_code == 413


def test_api_token(make_api):
    a = make_api(api_token="t0k")
    assert a.c.get("/health").status_code == 200
    assert a.c.post("/setup", json={"persona": "coffee"}).status_code == 401
    ok = a.c.post("/setup", json={"persona": "coffee"}, headers={"Authorization": "Bearer t0k"})
    assert ok.status_code == 200


def test_rate_limit(make_api):
    a = make_api(chat_rate_per_min=2)
    sid = a.setup()
    assert a.c.post("/chat", json={"session_id": sid, "message": "баланс"}).status_code == 200
    assert a.c.post("/chat", json={"session_id": sid, "message": "баланс"}).status_code == 200
    r = a.c.post("/chat", json={"session_id": sid, "message": "баланс"})
    assert r.status_code == 429 and r.json()["error"]["code"] == "rate_limited"


def test_sessions_are_isolated(api):
    a, b = api.setup(), api.setup()
    d = api.tool(a, "prepare_transfer", amount=100000, to_account_id="bizcard").json()["draft"]
    assert api.confirm(a, d["draft_id"]).status_code == 200
    assert api.balance(a) == 2040000
    assert api.balance(b) == 2140000
    # чужой черновик не виден и не подтверждается
    assert api.confirm(b, d["draft_id"]).status_code == 404
    assert api.c.get("/drafts/" + d["draft_id"], params={"session_id": b}).status_code == 404


def test_persona_switch_resets_context_and_history(api):
    sid = api.setup("coffee")
    api.chat(sid, "Мои доходы")
    assert api.c.get("/state", params={"session_id": sid}).json()["ctx"]["last"] == "income"
    r = api.c.post("/setup", json={"persona": "aigerim", "session_id": sid}).json()
    assert r["session_id"] == sid and r["profile"]["id"] == "aigerim"
    st = api.c.get("/state", params={"session_id": sid}).json()
    assert st["ctx"] == {}
    assert st["accounts"][0]["name"] != "Бизнес-счёт"
    # без темы «а за прошлый месяц?» — уточнение, а не доходы кофейни
    out = api.chat(sid, "а за прошлый месяц?")
    assert "поступило" not in out["reply"]["text"]


def test_reset_restores_seed(api):
    sid = api.setup()
    d = api.tool(sid, "prepare_transfer", amount=500000, to_account_id="overnight").json()["draft"]
    api.confirm(sid, d["draft_id"])
    assert api.balance(sid) == 1640000
    api.c.post("/reset", json={"session_id": sid})
    assert api.balance(sid) == 2140000
    assert api.c.get("/state", params={"session_id": sid}).json()["pending_drafts"] == []


def test_state_has_pending_drafts(api):
    sid = api.setup()
    d = api.tool(sid, "create_booking", option_id="air-kc851").json()["draft"]
    st = api.c.get("/state", params={"session_id": sid}).json()
    assert [x["draft_id"] for x in st["pending_drafts"]] == [d["draft_id"]]
    api.clock.t += timedelta(minutes=1)
    assert api.c.get("/drafts/" + d["draft_id"], params={"session_id": sid}).json()["draft"]["status"] == "pending"


def test_state_full_feed_for_front(api):
    sid = api.setup("coffee")
    st = api.c.get("/state", params={"session_id": sid, "limit": 500}).json()
    assert len(st["transactions"]) == 27
    op = st["transactions"][0]
    assert {"id", "title", "subtitle", "amount", "icon", "at", "account_id"} <= set(op)
    assert api.chat(sid, "расскажи анекдот")["reply"]["unknown"] is True
    assert api.chat(sid, "Мои доходы")["reply"]["unknown"] is False


def test_new_operation_is_on_top_even_in_the_morning(make_api):
    from datetime import datetime
    a = make_api()
    a.clock.t = datetime(2026, 12, 5, 8, 30)
    sid = a.setup()
    d = a.tool(sid, "create_booking", option_id="air-dv705").json()["draft"]
    a.confirm(sid, d["draft_id"])
    top = a.c.get("/state", params={"session_id": sid}).json()["transactions"][0]
    assert top["title"] == "SCAT" and top["amount"] == -29500


def test_preflight_allows_private_network(api):
    r = api.c.options("/health", headers={"Origin": "https://sim.example", "Access-Control-Request-Method": "GET",
                                          "Access-Control-Request-Headers": "content-type", "Access-Control-Request-Private-Network": "true"})
    assert r.status_code == 200
    assert r.headers["access-control-allow-private-network"] == "true"
    assert r.headers["access-control-allow-origin"] == "*"
