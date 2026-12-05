"""S-05 риск-сервис, X-03 метрики, G-08 evals одной командой."""

SCAM = {"recipient": "Ахметов Р.", "channel": "Карта другого банка •• 9921", "amount": 480000, "usual": 80000,
        "new_recipient": True, "call_min": 7, "note": "на безопасный счёт"}


def test_risk_hold_and_answers(api):
    sid = api.setup("aigerim")
    before = api.balance(sid)
    c = api.c.post("/risk/check", json={"session_id": sid, **SCAM}).json()["case"]
    assert c["status"] == "ON_HOLD" and c["score"] == 92 and [s["id"] for s in c["signals"]] == ["new", "amount", "call", "words"]
    assert api.balance(sid) == before  # на удержании деньги не ушли
    ok = api.c.post("/risk/" + c["case_id"] + "/answer", json={"session_id": sid, "answer": "me"}).json()
    again = api.c.post("/risk/" + c["case_id"] + "/answer", json={"session_id": sid, "answer": "me"}).json()
    assert ok["case"]["status"] == "RELEASED_BY_CLIENT" and again["repeat"]
    assert api.balance(sid) == before - 480000  # одно списание
    c2 = api.c.post("/risk/check", json={"session_id": sid, **SCAM}).json()["case"]
    no = api.c.post("/risk/" + c2["case_id"] + "/answer", json={"session_id": sid, "answer": "not_me"}).json()
    assert no["case"]["status"] == "CANCELLED_CARD_LOCKED" and api.balance(sid) == before - 480000
    low = api.c.post("/risk/check", json={"session_id": sid, "recipient": "Мама", "amount": 20000, "usual": 20000}).json()["case"]
    assert low["status"] == "ALLOW"
    r = api.c.post("/risk/" + low["case_id"] + "/answer", json={"session_id": sid, "answer": "me"})
    assert r.status_code == 409


def test_metrics_from_backend_decisions(api):
    TR = {"from": "ALA", "to": "IST", "city": "Стамбул", "country": "TR", "passengers": 2}
    sid = api.setup("aigerim")
    m = api.c.post("/moments", json={"session_id": sid, "op_id": "m1", "receipt": TR}).json()["moment"]
    api.c.post("/moments", json={"session_id": sid, "op_id": "m2"})
    api.c.post("/moments/" + m["id"] + "/confirm", json={"session_id": sid, "version": 1})
    m3 = api.c.post("/moments", json={"session_id": sid, "op_id": "m3", "receipt": TR}).json()["moment"]
    api.c.post("/moments/" + m3["id"] + "/cancel", json={"session_id": sid})
    x = api.c.get("/metrics", params={"session_id": sid}).json()["metrics"]
    assert (x["events"], x["shown"], x["skipped"], x["accepted"], x["hidden"], x["travel_shown"]) == (3, 2, 1, 1, 1, 2)


def test_evals_one_command(api):
    r = api.c.get("/evals").json()
    assert r["total"] == 24 and r["passed"] == 24
    e02 = [c for c in r["cases"] if c["id"] == "e02"][0]
    assert e02["got"] == "skip" and e02["missing"] == ["Маршрут (тестовая квитанция)"]
