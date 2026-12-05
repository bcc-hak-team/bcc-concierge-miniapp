"""Билеты: сначала куда и когда, потом варианты — и в правилах, и у модели."""

from tests.conftest import Script, call


def test_tile_asks_destination_then_date(api):
    sid = api.setup("aigerim")
    r = api.action(sid, "ticket.rail", label="ЖД билеты")["reply"]
    assert r["text"].startswith("Куда едете") and "Караганда" in [f["label"] for f in r["follow"]]
    r = api.chat(sid, "в Караганду")["reply"]
    assert "Алматы → Караганда" in r["text"] and not r["options"]
    r = api.chat(sid, "послезавтра")["reply"]
    assert r["options"] and all(o["kind"] == "rail" for o in r["options"]) and "7 декабря" in r["text"]
    plane = api.action(sid, "ticket.air", label="Лучше самолётом")["reply"]
    assert plane["options"] and plane["options"][0]["kind"] == "air" and "Караганда" in plane["text"]  # тот же маршрут


def test_full_phrase_goes_straight_to_options(api):
    sid = api.setup("aigerim")
    r = api.chat(sid, "билет на самолёт из Астаны в Шымкент 20 декабря")["reply"]
    assert r["options"] and "Астана → Шымкент" in r["text"] and "20 декабря" in r["text"]
    r = api.chat(sid, "билет в Дубай")["reply"]
    assert not r["options"] and r["text"].startswith("На какую дату")


def test_llm_clarifies_with_reply_buttons(make_api):
    s = Script([call("suggest_replies", {"replies": ["Астана", "Шымкент", "Дубай"]})], "Куда летите и когда?")
    api = make_api(transport=s, llm_api_key="k")
    sid = api.setup("aigerim")
    r = api.chat(sid, "хочу билет на самолёт")
    assert r["source"] == "llm" and r["reply"]["text"] == "Куда летите и когда?"
    assert [(f["action_id"], f["label"]) for f in r["reply"]["follow"]] == [("say", "Астана"), ("say", "Шымкент"), ("say", "Дубай")]
    assert not r["reply"]["options"]


def test_today_hides_departed(api):
    sid = api.setup("aigerim")  # часы теста — 12:00
    res = api.tool(sid, "find_options", kind="air", to="Актау", date="сегодня").json()
    assert all(o["departure"] >= "13:00" for o in res["options"])
