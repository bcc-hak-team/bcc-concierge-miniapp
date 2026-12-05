"""Админка: только чтение, по всем сессиям, доступ по ADMIN_TOKEN."""

TR = {"from": "ALA", "to": "IST", "city": "Стамбул", "country": "TR", "passengers": 2}


def seed(api):
    a = api.setup("aigerim")
    m = api.c.post("/moments", json={"session_id": a, "op_id": "a1", "receipt": TR}).json()["moment"]
    api.c.post("/moments/" + m["id"] + "/refine", json={"session_id": a, "text": "убери страховку", "version": 1})
    api.c.post("/moments/" + m["id"] + "/confirm", json={"session_id": a, "version": 2})
    api.c.post("/moments", json={"session_id": a, "op_id": "a2"})
    api.c.post("/risk/check", json={"session_id": a, "recipient": "Ахметов", "amount": 480000, "usual": 80000, "new_recipient": True, "call_min": 5})
    b = api.setup("coffee")
    api.c.post("/moments", json={"session_id": b, "op_id": "b1"})
    return a, b, m["id"]


def test_overview_sessions_and_detail(api):
    a, b, mid = seed(api)
    o = api.c.get("/admin/overview").json()
    assert o["sessions"] == 2 and o["events"] == 3 and o["shown"] == 2 and o["skipped"] == 1
    assert o["travel"] == {"shown": 1, "accepted": 1, "hidden": 0, "accept_rate": 1.0, "hide_rate": 0.0, "revenue_client": 4990, "revenue_bank_model": 499}
    assert o["cashgap"]["warnings"] == 1 and o["risk"]["held"] == 1 and o["refines"]["rules"] == 1
    assert o["skip_reasons"][0]["reason"].startswith("Нет маршрута")
    rows = api.c.get("/admin/sessions").json()["sessions"]
    assert {r["persona_id"] for r in rows} == {"aigerim", "coffee"}
    d = api.c.get("/admin/sessions/" + a).json()
    by = {m["op_id"]: m for m in d["moments"]}
    assert set(by) == {"a1", "a2"} and by["a1"]["result_code"].startswith("BCC-") and by["a2"]["kind"] == "skip"
    assert d["risk"][0]["status"] == "ON_HOLD" and d["metrics"]["accepted"] == 1
    mo = api.c.get("/admin/moments/" + mid).json()["moment"]
    assert mo["session_id"] == a and len(mo["decision"]["considered"]) == 8
    assert len(api.c.get("/admin/moments", params={"kind": "skip"}).json()["moments"]) == 1
    assert api.c.get("/admin/evals").json()["passed"] == 24


def test_admin_token_required_when_set(make_api):
    api = make_api(admin_token="secret-admin")
    assert api.c.get("/admin/overview").status_code == 401
    assert api.c.get("/admin/overview", headers={"Authorization": "Bearer secret-admin"}).status_code == 200


def test_admin_closed_behind_proxy_without_token(api):
    r = api.c.get("/admin/overview", headers={"X-Forwarded-For": "1.2.3.4"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "admin_disabled"
