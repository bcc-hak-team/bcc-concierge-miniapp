"""Депозиты: подбор, черновик открытия, проводка, пополнение, правила и модель."""

from app.deposits import income
from tests.conftest import Script, call

NB = "\xa0"


def test_income_monthly_capitalisation():
    assert income(1_000_000, 12.0, 12) == 126_800
    assert income(500_000, 16.5, 12) > income(500_000, 14.0, 12)


def test_offers_suggest_safe_amount_and_rank(api):
    sid = api.setup("aigerim")
    res = api.tool(sid, "deposit_offers").json()
    tip = res["suggested"]
    assert tip["amount"] == (tip["main_balance"] - tip["reserved_for_bills"] - tip["cushion"]) // 10_000 * 10_000
    assert [o["product_id"] for o in res["options"]] == ["term", "flex"]  # без условий выгоднее срочный
    assert res["options"][0]["income"] > res["options"][1]["income"]
    assert res["my_deposits"] and res["my_deposits"][0]["name"] == "Депозит «Накопительный»"
    flex_first = api.tool(sid, "deposit_offers", need_withdrawals=True, term_months=6).json()
    assert flex_first["options"][0]["product_id"] == "flex" and flex_first["term_months"] == 6


def test_open_deposit_creates_account_after_confirm_only(api):
    sid = api.setup("aigerim")
    main = api.balance(sid)
    n = len(api.tool(sid, "get_accounts").json()["accounts"])
    d = api.tool(sid, "prepare_deposit_open", product_id="term", amount=300000, term_months=12).json()["draft"]
    assert d["type"] == "deposit_open" and d["kind"] == "deposit" and d["cta"] == "Открыть депозит · 300" + NB + "000" + NB + "₸"
    assert "16,5%" in d["lines"][0] and "Срочный" in d["lines"][0]
    assert len(api.tool(sid, "get_accounts").json()["accounts"]) == n and api.balance(sid) == main
    r = api.confirm(sid, d["draft_id"]).json()
    assert r["draft"]["result"]["code"].startswith("DEMO-DEP-")
    accs = api.tool(sid, "get_accounts").json()["accounts"]
    new = [a for a in accs if a["id"] == r["draft"]["result"]["account_id"]][0]
    assert new["kind"] == "deposit" and new["balance"] == 300000 and new["rate"] == 16.5 and new["name"] == "Депозит «Срочный»"
    assert api.balance(sid) == main - 300000
    # со срочного снять нельзя
    bad = api.tool(sid, "prepare_transfer", amount=10000, from_account_id=new["id"], to_account_id="main")
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "no_withdrawal"


def test_open_below_min_and_topup_existing(api):
    sid = api.setup("aigerim")
    r = api.tool(sid, "prepare_deposit_open", product_id="term", amount=20000)
    assert r.status_code == 422 and r.json()["error"]["code"] == "below_min"
    dep = [a for a in api.tool(sid, "get_accounts").json()["accounts"] if a["kind"] == "deposit"][0]
    d = api.tool(sid, "prepare_transfer", amount=100000, to_account_id=dep["id"]).json()["draft"]
    assert d["title"] == "Пополнение депозита" and d["cta"].startswith("Пополнить")
    assert any("после пополнения" in line.lower() for line in d["lines"])


def test_rules_new_deposit_offers_then_pick(api):
    sid = api.setup("aigerim")
    r = api.chat(sid, "открой новый депозит")["reply"]
    assert r["options"] and r["options"][0]["kind"] == "deposit" and not r["deal"]
    assert "Выберите вклад" in r["text"] and "Уже есть" in r["text"]
    pick = api.action(sid, "pick", option_id=r["options"][1]["id"], label="Накопительный")["reply"]
    assert pick["deal"]["type"] == "deposit_open" and pick["deal"]["amount"] == r["options"][1]["amount"]
    six = api.action(sid, "deposit.6")["reply"]
    assert six["options"][0]["term_months"] == 6
    # «пополни депозит на 50 тысяч» — перевод на существующий, не новый вклад
    top = api.chat(sid, "пополни депозит на 50 тысяч")["reply"]
    assert top["deal"]["title"] == "Пополнение депозита" and top["deal"]["amount"] == 50000


def test_llm_deposit_flow_and_number_guard(make_api):
    script = Script(
        [call("deposit_offers", {})],
        "Спокойно отложить можно 999 999 ₸. Выберите вклад — подготовлю открытие.",  # выдуманная сумма → самопроверка
        "Спокойно отложить можно 999 999 ₸. Выберите вклад — подготовлю открытие.",  # не исправилась → текст по данным
        [call("prepare_deposit_open", {"product_id": "flex", "amount": 200000})],
        "Готов черновик: «Накопительный» на 200 000 ₸. Подтвердите кнопкой на экране.",
    )
    api = make_api(transport=script, llm_api_key="k")
    sid = api.setup("aigerim")
    r = api.chat(sid, "открой новый депозит")
    assert r["source"] == "llm" and r["reply"]["options"]
    assert "999" not in r["reply"]["text"]  # подменено текстом по данным
    assert "Выберите вклад" in r["reply"]["text"]
    d = api.chat(sid, "давай накопительный на 200 тысяч")
    assert d["reply"]["deal"]["kind"] == "deposit" and "200" + NB + "000" in d["reply"]["text"].replace(" ", NB)
    assert "deposit_offers" in [t["function"]["name"] for t in script.payloads[0]["tools"]]
    assert "999999" in script.payloads[2]["messages"][-1]["content"].replace(" ", "")  # замечание самопроверки ушло модели


def test_self_check_fixes_number_from_memory(make_api):
    script = Script(
        "На депозите 1 250 000 ₸.",  # из памяти, без инструмента
        [call("get_accounts", {})],
        "На «Накопительном» 1 250 000 ₸ под 14%.",
    )
    api = make_api(transport=script, llm_api_key="k")
    sid = api.setup("aigerim")
    r = api.chat(sid, "мои депозиты")
    assert r["source"] == "llm" and [t["name"] for t in r["tools"]] == ["get_accounts"]
    assert r["reply"]["accounts"] and "1" + NB + "250" + NB + "000" in r["reply"]["text"].replace(" ", NB)


def test_rules_my_deposits_and_no_free_money(api):
    sid = api.setup("aigerim")
    assert api.chat(sid, "мои депозиты")["reply"]["accounts"]
    biz = api.setup("flowers")
    res = api.tool(biz, "deposit_offers").json()
    if res["suggested"]["amount"] == 0:
        assert "Свободных денег сейчас нет" in res["free_note"]
