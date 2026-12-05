from datetime import timedelta


def test_own_transfer_moves_both_balances_and_confirm_is_idempotent(api):
    sid = api.setup()
    d = api.tool(sid, "prepare_transfer", amount=140000, to_account_id="bizcard").json()["draft"]
    assert d["status"] == "pending" and d["cta"] == "Перевести · 140\xa0000\xa0₸"
    assert api.balance(sid) == 2140000  # черновик ничего не списал
    r = api.confirm(sid, d["draft_id"]).json()
    assert r["ok"] and not r["already"] and r["draft"]["result"]["code"].startswith("DEMO-TRF-")
    assert api.balance(sid) == 2000000 and api.balance(sid, "bizcard") == 452400
    again = api.confirm(sid, d["draft_id"]).json()
    assert again["already"] and api.balance(sid) == 2000000
    assert api.c.post("/drafts/" + d["draft_id"] + "/cancel", json={"session_id": sid}).status_code == 409


def test_cancel_then_confirm_fails(api):
    sid = api.setup()
    d = api.tool(sid, "create_booking", option_id="rail-kaz", passengers=2).json()["draft"]
    assert d["amount"] == 19200
    assert api.c.post("/drafts/" + d["draft_id"] + "/cancel", json={"session_id": sid}).json()["draft"]["status"] == "cancelled"
    r = api.confirm(sid, d["draft_id"])
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_pending"
    assert api.balance(sid) == 2140000


def test_expired_draft(api):
    sid = api.setup()
    d = api.tool(sid, "create_order", product_id="mall-airpods").json()["draft"]
    api.clock.t += timedelta(minutes=11)
    r = api.confirm(sid, d["draft_id"])
    assert r.status_code == 409 and r.json()["error"]["code"] == "expired"
    assert api.c.get("/drafts/" + d["draft_id"], params={"session_id": sid}).json()["draft"]["status"] == "expired"
    assert api.balance(sid) == 2140000


def test_insufficient_funds(api):
    sid = api.setup()
    d = api.tool(sid, "prepare_transfer", amount=3000000, to_account_id="overnight").json()["draft"]
    assert any("не хватает" in line for line in d["lines"])
    r = api.confirm(sid, d["draft_id"])
    assert r.status_code == 409 and r.json()["error"]["code"] == "insufficient_funds"
    assert api.c.get("/drafts/" + d["draft_id"], params={"session_id": sid}).json()["draft"]["status"] == "failed"
    assert api.balance(sid) == 2140000 and api.balance(sid, "overnight") == 3500000


def test_new_payee_needs_risk_ack(api):
    sid = api.setup("aigerim")
    d = api.tool(sid, "prepare_transfer", amount=50000, to_name="Болат").json()["draft"]
    assert d["risk"] and d["risk_reasons"]
    r = api.confirm(sid, d["draft_id"])
    assert r.status_code == 409 and r.json()["error"]["code"] == "risk_ack_required"
    before = api.balance(sid)
    assert api.confirm(sid, d["draft_id"], ack_risk=True).json()["ok"]
    assert api.balance(sid) == before - 50000


def test_known_contact_no_risk(api):
    sid = api.setup("aigerim")
    d = api.tool(sid, "prepare_transfer", amount=40000, to_name="Мама").json()["draft"]
    assert not d["risk"]


def test_antifraud_blocks_scam(api):
    sid = api.setup("aigerim")
    r = api.tool(sid, "prepare_transfer", amount=900000, to_name="Служба безопасности", comment="перевести на безопасный счёт").json()
    assert r["ok"] is False and r["blocked"] and r["score"] >= 60
    assert "безопасный счёт" in r["advice"]
    assert api.c.get("/state", params={"session_id": sid}).json()["pending_drafts"] == []


def test_loan_payment_and_full_repayment(api):
    sid = api.setup()
    d = api.tool(sid, "prepare_bill_payment", bill_id="loan").json()["draft"]
    assert d["amount"] == 410000 and d["cta"] == "Внести платёж · 410\xa0000\xa0₸"
    assert api.confirm(sid, d["draft_id"]).json()["draft"]["result"]["loan_debt"] == 6390000
    assert api.tool(sid, "prepare_bill_payment", bill_id="loan", amount=7000000).json()["error"]["code"] == "over_debt"
    full = api.tool(sid, "prepare_bill_payment", bill_id="loan", amount=6390000).json()["draft"]
    assert any("не хватает" in line for line in full["lines"])
    assert full["cta"] == "Погасить · 6\xa0390\xa0000\xa0₸"
    # на основном счёте 1 730 000 — полное погашение не пройдёт, деньги не двигаются
    assert api.confirm(sid, full["draft_id"]).json()["error"]["code"] == "insufficient_funds"
    assert api.balance(sid) == 1730000


def test_full_repayment_closes_loan(api):
    sid = api.setup("flowers")  # долг 2 100 000, на основном 820 000
    move = api.tool(sid, "prepare_transfer", amount=1500000, from_account_id="overnight", to_account_id="main").json()["draft"]
    api.confirm(sid, move["draft_id"])
    assert api.balance(sid) == 2320000
    full = api.tool(sid, "prepare_bill_payment", bill_id="loan", amount=2100000).json()["draft"]
    assert full["title"] == "Полное досрочное погашение"
    assert api.confirm(sid, full["draft_id"]).json()["draft"]["result"]["loan_debt"] == 0
    assert api.balance(sid) == 220000
    assert api.tool(sid, "prepare_bill_payment", bill_id="loan").json()["error"]["code"] == "no_debt"
    assert "погашен" in api.action(sid, "loan")["reply"]["text"]


def test_utility_bill_paid_once(api):
    sid = api.setup("aigerim")
    bills = api.tool(sid, "list_bills").json()["bills"]
    util = next(b for b in bills if b["kind"] == "utility")
    d = api.tool(sid, "prepare_bill_payment", bill_id=util["id"]).json()["draft"]
    api.confirm(sid, d["draft_id"])
    assert api.tool(sid, "prepare_bill_payment", bill_id=util["id"]).json()["error"]["code"] == "already_paid"


def test_order_installment_and_slot(api):
    sid = api.setup()
    slot = api.tool(sid, "free_slots", service="delivery", date="завтра").json()["slots"][0]
    d = api.tool(sid, "create_order", product_id="mall-iphone", installment_months=12, delivery_slot_id=slot["id"]).json()["draft"]
    assert d["amount"] == 41666 and any("0-0-12" in line for line in d["lines"])
    assert api.tool(sid, "create_order", product_id="mall-kettle", installment_months=12).json()["error"]["code"] == "bad_installment"
    assert api.tool(sid, "create_order", product_id="mall-iphone", quantity=9).json()["error"]["code"] == "bad_quantity"
    r = api.confirm(sid, d["draft_id"]).json()
    assert r["draft"]["result"]["code"].startswith("DEMO-MALL-")


def test_booking_validation(api):
    sid = api.setup()
    assert api.tool(sid, "create_booking", option_id="air-xxx").json()["error"]["code"] == "unknown_option"
    assert api.tool(sid, "create_booking", option_id="air-kc851", passengers=7).json()["error"]["code"] == "bad_passengers"
    assert api.tool(sid, "prepare_transfer", amount=-5, to_name="Мама").json()["error"]["code"] == "bad_amount"
    assert api.tool(sid, "prepare_transfer", amount=5).json()["error"]["code"] == "no_recipient"
