from datetime import timedelta

from app.models import Activity, utcnow
from conftest import GRAPH, IG_USER_ID, make_rule, set_plan
from test_webhook import activity, payload, post_event

import pytest


@pytest.fixture
def dm_route(ig_mock):
    return ig_mock.post(f"{GRAPH}/{IG_USER_ID}/messages").respond(json={"recipient_id": "999", "message_id": "m1"})


def click_first_link(client, dm_route, index=0):
    import json

    text = json.loads(dm_route.calls[index].request.content)["message"]["text"]
    path = text.split("reeldm.test")[1].split()[0]
    client.get(path, follow_redirects=False)


def test_exclude_keywords(logged_in, ctx, dm_route):
    make_rule(logged_in, keywords="link", exclude_keywords="scam, fake")
    post_event(logged_in, payload(comment_id="c1", text="link? is this a scam"))
    assert dm_route.call_count == 0
    post_event(logged_in, payload(comment_id="c2", text="link please"))
    assert dm_route.call_count == 1
    assert logged_in.get("/api/rules").json()[0]["exclude_keywords"] == ["scam", "fake"]


def test_once_per_person(logged_in, ctx, dm_route):
    make_rule(logged_in, once_per_person=True)
    post_event(logged_in, payload(comment_id="c1", from_id="fan1", username="fan"))
    post_event(logged_in, payload(comment_id="c2", from_id="fan1", username="fan"))
    post_event(logged_in, payload(comment_id="c3", from_id="fan2", username="other"))
    assert dm_route.call_count == 2
    skipped = [a for a in activity(ctx) if a.status == "skipped"]
    assert [a.comment_id for a in skipped] == ["c2"]
    assert skipped[0].error == "Already sent this automation's DM to this person"


def test_analytics_counts_days_rules_keywords_and_clicks(logged_in, ctx, dm_route):
    rule = make_rule(logged_in, keywords="link, guide", name="Guide reel")
    post_event(logged_in, payload(comment_id="c1", from_id="a", text="link pls"))
    post_event(logged_in, payload(comment_id="c2", from_id="b", text="guide"))
    post_event(logged_in, payload(comment_id="c3", from_id="c", text="LINK"))
    click_first_link(logged_in, dm_route, 0)
    with ctx.sessions() as db:
        db.add(Activity(ig_user_id=IG_USER_ID, comment_id="old", status="failed", created_at=utcnow() - timedelta(days=3)))
        db.commit()

    data = logged_in.get("/api/analytics?days=14").json()
    assert len(data["days"]) == 14
    assert data["days"][-1]["sent"] == 3 and data["days"][-1]["clicked"] == 1
    assert sum(d["failed"] for d in data["days"]) == 1
    assert data["totals"] == {
        "sent": 3, "failed": 1, "skipped": 0, "clicked": 1, "dms_with_links": 3, "click_rate": round(1 / 3, 4)
    }
    assert data["by_rule"] == [
        {"rule_id": rule["id"], "name": "Guide reel", "sent": 3, "clicked": 1, "click_rate": round(1 / 3, 4)}
    ]
    assert data["top_keywords"] == [{"keyword": "link", "count": 2}, {"keyword": "guide", "count": 1}]
    assert sum(data["by_hour"]) == 4
    assert data["clicks_available"] is True


def test_analytics_hides_clicks_on_free(logged_in_free, ctx, dm_route):
    make_rule(logged_in_free)
    post_event(logged_in_free, payload())
    click_first_link(logged_in_free, dm_route)
    data = logged_in_free.get("/api/analytics").json()
    assert data["clicks_available"] is False
    assert data["totals"]["sent"] == 1 and data["totals"]["clicked"] == 0
    assert len(data["days"]) == 30


def test_contacts_list_search_and_export(logged_in, ctx, dm_route):
    make_rule(logged_in, name="Guide")
    post_event(logged_in, payload(comment_id="c1", from_id="a", username="priya"))
    post_event(logged_in, payload(comment_id="c2", from_id="a", username="priya"))
    post_event(logged_in, payload(comment_id="c3", from_id="b", username="arun"))
    click_first_link(logged_in, dm_route, 0)

    data = logged_in.get("/api/contacts").json()
    assert data["total"] == 2
    priya = next(c for c in data["contacts"] if c["username"] == "priya")
    assert (priya["comments"], priya["dms"], priya["clicked"], priya["automations"]) == (2, 2, True, ["Guide"])
    assert [c["username"] for c in logged_in.get("/api/contacts?q=@ar").json()["contacts"]] == ["arun"]

    csv = logged_in.get("/api/contacts/export.csv")
    assert csv.status_code == 200
    assert csv.text.splitlines()[0].startswith("username,first_seen_utc")
    set_plan(ctx, "pro")
    assert logged_in.get("/api/contacts/export.csv").status_code == 402


def test_yearly_billing(logged_in_free):
    res = logged_in_free.post("/api/billing/change", json={"plan": "pro", "interval": "yearly"}).json()
    assert (res["plan"]["id"], res["billing_interval"], res["plan"]["price_inr_yearly"]) == ("pro", "yearly", 4990)
    res = logged_in_free.post("/api/billing/change", json={"plan": "free", "interval": "yearly"}).json()
    assert res["billing_interval"] == "monthly"
