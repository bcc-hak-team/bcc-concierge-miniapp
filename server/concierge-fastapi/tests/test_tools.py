import pytest


def test_seed_numbers_match_front(api):
    sid = api.setup("coffee")
    inc = api.tool(sid, "spending_by_category", direction="in", compare_previous=True).json()
    assert inc["total"] == 3485000
    top = {s["title"]: s["total"] for s in inc["top_sources"]}
    assert top["Эквайринг POS"] == 2745000 and top["Kaspi QR → счёт"] == 390000
    assert inc["comparison"]["total"] == 2547000 and inc["comparison"]["diff"] == 938000 and inc["comparison"]["change_pct"] == 37
    prev = api.tool(sid, "list_transactions", period="prev_30_days", direction="in").json()
    assert prev["count"] == 6 and prev["income"] == 2547000
    bills = api.tool(sid, "list_bills").json()
    pay = next(b for b in bills["bills"] if b["id"] == "payroll")
    assert pay["amount"] == 1600000 and pay["in_days"] == 5 and bills["main_balance"] == 2140000
    assert bills["loan"]["debt"] == 6800000 and bills["loan"]["monthly_payment"] == 410000
    loan = next(b for b in bills["bills"] if b["id"] == "loan")
    assert loan["due_text"] == "10 декабря"
    a = api.setup("aigerim")
    assert api.tool(a, "spending_by_category", direction="in").json()["total"] == 936200


@pytest.mark.parametrize("persona,count", [("aigerim", 23), ("daniyar", 9), ("coffee", 27), ("flowers", 20)])
def test_transaction_counts(api, persona, count):
    sid = api.setup(persona)
    total = sum(api.tool(sid, "list_transactions", period=p, limit=50).json()["count"] for p in ("last_90_days",))
    assert total == count


def test_list_transactions_filters_and_validation(api):
    sid = api.setup()
    r = api.tool(sid, "list_transactions", query="kaspi", direction="in").json()
    assert r["count"] >= 1 and all("Kaspi" in i["title"] for i in r["items"])
    r = api.tool(sid, "list_transactions", period="custom", date_from="2026-12-01", date_to="2026-12-05").json()
    assert all("2026-12-01" <= i["date"] <= "2026-12-05" for i in r["items"])
    r = api.tool(sid, "list_transactions", limit=3).json()
    assert len(r["items"]) == 3 and r["truncated"]
    assert api.tool(sid, "list_transactions", direction="sideways").json()["error"]["code"] == "bad_direction"
    assert api.tool(sid, "list_transactions", period="custom", date_from="05.12.2026", date_to="2026-12-05").json()["error"]["code"] == "bad_date"
    assert api.tool(sid, "list_transactions", period="forever").status_code == 422
    assert api.tool(sid, "list_transactions", account_id="nope").json()["error"]["code"] == "unknown_account"


def test_find_options(api):
    sid = api.setup()
    air = api.tool(sid, "find_options", kind="air").json()
    assert [o["id"] for o in air["options"]] == ["air-kc851", "air-dv705", "air-fs7123"]
    assert [o["price"] for o in air["options"]] == [38900, 29500, 24700]
    rail = api.tool(sid, "find_options", kind="rail", to="Астана").json()
    assert [o["id"] for o in rail["options"]] == ["rail-talgo", "rail-hyundai", "rail-kaz"]
    ist = api.tool(sid, "find_options", kind="air", to="Стамбул", date="2026-12-20").json()
    assert ist["ok"] and ist["options"] and all(o["id"].startswith("air-ALA-IST-20261220") for o in ist["options"])
    assert api.tool(sid, "find_options", kind="rail", to="Стамбул").json()["error"]["code"] == "no_route"
    assert api.tool(sid, "find_options", kind="air", to="Атлантида").json()["error"]["code"] == "unknown_city"
    assert api.tool(sid, "find_options", kind="air", date="2026-12-01").json()["error"]["code"] == "past_date"
    mall = api.tool(sid, "find_options", kind="mall", query="наушники").json()
    assert {"mall-airpods", "mall-sony"} <= {o["id"] for o in mall["options"]}
    assert api.tool(sid, "find_options", kind="yacht").json()["error"]["code"] == "bad_kind"


def test_free_slots(api):
    sid = api.setup()
    r = api.tool(sid, "free_slots", service="delivery", date="завтра").json()
    assert r["ok"] and r["slots"] and all(s["free"] for s in r["slots"])
    assert api.tool(sid, "free_slots", service="massage").json()["error"]["code"] == "bad_service"


def test_get_accounts_totals(api):
    sid = api.setup()
    r = api.tool(sid, "get_accounts").json()
    assert r["total"] == sum(a["balance"] for a in r["accounts"])
