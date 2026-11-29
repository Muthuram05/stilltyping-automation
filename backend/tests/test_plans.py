import json
import re
from dataclasses import replace
from datetime import datetime, timedelta, timezone

import pytest

from app import plans
from app.models import Activity, TrackedLink, utcnow
from app.flags import in_rollout
from conftest import GRAPH, IG_USER_ID, make_rule, set_plan
from test_webhook import activity, payload, post_event, reply_route


@pytest.fixture
def dm_route(ig_mock):
    return ig_mock.post(f"{GRAPH}/{IG_USER_ID}/messages").respond(json={"recipient_id": "999", "message_id": "m1"})


def sent_texts(dm_route):
    return [json.loads(c.request.content)["message"]["text"] for c in dm_route.calls]


def settings_with(ctx, **changes):
    ctx.settings = replace(ctx.settings, **changes)
    ctx.flags.settings = ctx.settings  # no Flagsmith key in tests: flags fall back to these settings


# ---------- What each plan allows ----------


def test_free_plan_limits(logged_in_free):
    make_rule(logged_in_free)
    second = logged_in_free.post("/api/rules", json={"keywords": "guide", "dm_message": "hi"})
    assert second.status_code == 402
    assert "Free plan includes 1 automation" in second.json()["detail"]


@pytest.mark.parametrize(
    "fields, message",
    [
        ({"match_type": "any", "keywords": ""}, "every comment"),
        ({"public_reply": "Check your DMs"}, "Public replies"),
        ({"active_until": "2026-12-31T00:00:00Z"}, "End dates"),
    ],
)
def test_free_plan_paid_features(logged_in_free, fields, message):
    res = logged_in_free.post("/api/rules", json={"keywords": "link", "dm_message": "hi", **fields})
    assert res.status_code == 402
    assert message in res.json()["detail"]


def test_pro_reply_variations_limit(logged_in, ctx):
    set_plan(ctx, "pro")
    too_many = logged_in.post(
        "/api/rules", json={"keywords": "link", "dm_message": "hi", "public_reply": "a\nb\nc\nd"}
    )
    assert too_many.status_code == 402
    assert "3 public reply variations" in too_many.json()["detail"]
    make_rule(logged_in, public_reply="Sent!\nCheck your DMs\nDone, {username}")


def test_public_reply_rotates_between_variations(logged_in, ig_mock, ctx, dm_route):
    set_plan(ctx, "pro")
    make_rule(logged_in, public_reply="One\nTwo\nThree")
    replies = set()
    for i in range(30):
        route = reply_route(ig_mock, comment_id=f"c{i}")
        post_event(logged_in, payload(comment_id=f"c{i}", from_id=f"fan{i}"))
        replies.add(route.calls.last.request.url.params["message"])
    assert replies <= {"One", "Two", "Three"} and len(replies) > 1


# ---------- DMs on the Free plan ----------


def test_free_dm_carries_tracked_footer(logged_in_free, dm_route):
    make_rule(logged_in_free, dm_message="Here: https://example.com/guide.")
    post_event(logged_in_free, payload())
    [text] = sent_texts(dm_route)
    match = re.fullmatch(
        r"Here: https://reeldm\.test/r/([\w-]{8})\.\n\n⚡ Sent with StillTyping https://reeldm\.test/r/([\w-]{8})", text
    )
    assert match, text
    creator, footer = match.groups()
    assert logged_in_free.get(f"/r/{footer}", follow_redirects=False).headers["location"] == plans.BRANDING_URL
    assert logged_in_free.get(f"/r/{creator}", follow_redirects=False).headers["location"] == "https://example.com/guide"


def test_paid_dm_has_no_footer(logged_in, dm_route):
    make_rule(logged_in, dm_message="No links here")
    post_event(logged_in, payload())
    assert sent_texts(dm_route) == ["No links here"]


def test_link_tracking_can_be_turned_off(logged_in, dm_route):
    make_rule(logged_in, dm_message="https://example.com/x", track_links=False)
    post_event(logged_in, payload())
    assert sent_texts(dm_route) == ["https://example.com/x"]


def test_monthly_dm_limit_skips_and_records_why(logged_in_free, ctx, dm_route):
    make_rule(logged_in_free)
    with ctx.sessions() as db:
        for i in range(100):
            db.add(Activity(ig_user_id=IG_USER_ID, comment_id=f"old{i}", status="sent"))
        db.commit()
    post_event(logged_in_free, payload())
    assert dm_route.call_count == 0
    last = activity(ctx)[-1]
    assert (last.status, last.error) == ("skipped", "Monthly DM limit reached (100 on Free)")
    assert logged_in_free.get("/api/me").json()["usage"]["dms_this_month"] == 100


def test_last_months_dms_dont_count(logged_in_free, ctx, dm_route):
    make_rule(logged_in_free)
    with ctx.sessions() as db:
        for i in range(100):
            db.add(
                Activity(
                    ig_user_id=IG_USER_ID,
                    comment_id=f"old{i}",
                    status="sent",
                    created_at=plans.month_start() - timedelta(minutes=1),
                )
            )
        db.commit()
    post_event(logged_in_free, payload())
    assert dm_route.call_count == 1


def test_ended_automation_is_skipped(logged_in, ctx, dm_route):
    make_rule(logged_in, active_until=(utcnow() - timedelta(hours=1)).isoformat())
    post_event(logged_in, payload())
    assert dm_route.call_count == 0
    assert activity(ctx)[-1].error == "This automation has ended"


# ---------- Switches ----------


def test_pause_all_dms_switch(logged_in, ctx, dm_route):
    make_rule(logged_in)
    settings_with(ctx, pause_all_dms=True)
    post_event(logged_in, payload())
    assert dm_route.call_count == 0
    assert activity(ctx)[-1].status == "skipped"


def test_smart_matching_follows_rollout_percent(logged_in, ctx, dm_route):
    make_rule(logged_in)
    settings_with(ctx, smart_match_rollout_percent=0)
    post_event(logged_in, payload(comment_id="c1", text="lnik pls"))
    assert dm_route.call_count == 0
    settings_with(ctx, smart_match_rollout_percent=100)
    post_event(logged_in, payload(comment_id="c2", text="lnik pls"))
    assert dm_route.call_count == 1


def test_emoji_keywords_only_for_beta_accounts(logged_in, ctx, dm_route):
    make_rule(logged_in, keywords="🔥")
    post_event(logged_in, payload(comment_id="c1", text="🔥🔥🔥"))
    assert dm_route.call_count == 0
    settings_with(ctx, beta_account_ids=frozenset({IG_USER_ID}))
    post_event(logged_in, payload(comment_id="c2", text="🔥🔥🔥"))
    assert dm_route.call_count == 1
    assert logged_in.get("/api/me").json()["features"]["emoji_keywords"] is True


def test_rollout_is_stable_and_roughly_proportional():
    ids = [str(17841400000000000 + i) for i in range(2000)]
    assert [in_rollout(i, 30) for i in ids] == [in_rollout(i, 30) for i in ids]
    share = sum(in_rollout(i, 30) for i in ids) / len(ids)
    assert 0.25 < share < 0.35
    assert not any(in_rollout(i, 0) for i in ids) and all(in_rollout(i, 100) for i in ids)


# ---------- Clicks ----------


def test_clicks_count_once_per_dm(logged_in, ctx, dm_route):
    rule = make_rule(logged_in)
    post_event(logged_in, payload(comment_id="c1", from_id="a"))
    post_event(logged_in, payload(comment_id="c2", from_id="b"))
    first = sent_texts(dm_route)[0].split("reeldm.test")[1]
    for _ in range(3):
        logged_in.get(first, follow_redirects=False)
    [listed] = logged_in.get("/api/rules").json()
    assert (listed["id"], listed["sent_count"], listed["clicked_count"]) == (rule["id"], 2, 1)
    with ctx.sessions() as db:
        assert db.query(TrackedLink).filter_by(comment_id="c1").one().clicks == 3
    assert logged_in.get("/api/me").json()["stats"]["clicked_7d"] == 1


def test_unknown_link_is_404(client):
    res = client.get("/r/nope1234")
    assert res.status_code == 404
    assert "expired" in res.text


# ---------- Billing ----------


def test_plan_catalogue(client):
    res = client.get("/api/billing/plans")
    assert [(p["id"], p["price_inr"]) for p in res.json()] == [("free", 0), ("pro", 499), ("business", 1499)]


def test_upgrade_then_downgrade_pauses_extra_automations(logged_in_free, ctx):
    assert logged_in_free.get("/api/billing").json()["plan"]["id"] == "free"
    up = logged_in_free.post("/api/billing/change", json={"plan": "pro"})
    assert up.json()["plan"]["id"] == "pro"
    for word in ["a", "b", "c"]:
        make_rule(logged_in_free, keywords=word)
    down = logged_in_free.post("/api/billing/change", json={"plan": "free"}).json()
    assert down["paused_automations"] == 2
    assert [r["enabled"] for r in logged_in_free.get("/api/rules").json()] == [True, False, False]
    me = logged_in_free.get("/api/me").json()
    assert (me["plan"]["id"], me["usage"]["automations"], me["usage"]["max_automations"]) == ("free", 3, 1)


def test_plan_change_needs_demo_billing(logged_in_free, ctx):
    settings_with(ctx, demo_billing=False)
    res = logged_in_free.post("/api/billing/change", json={"plan": "pro"})
    assert res.status_code == 402


def test_csv_export(logged_in, logged_in_free, ctx, monkeypatch):
    # logged_in is on Business; the launch date decides whether export is open yet
    monkeypatch.setattr(plans, "CSV_EXPORT_LAUNCH_AT", datetime.now(timezone.utc) + timedelta(days=1))
    assert logged_in.get("/api/activity/export.csv").status_code == 403
    monkeypatch.setattr(plans, "CSV_EXPORT_LAUNCH_AT", datetime.now(timezone.utc) - timedelta(days=1))
    with ctx.sessions() as db:
        db.add(Activity(ig_user_id=IG_USER_ID, comment_id="c1", username="fan", comment_text="link", status="sent"))
        db.commit()
    res = logged_in.get("/api/activity/export.csv")
    assert res.status_code == 200
    assert res.text.splitlines()[0] == "time_utc,automation,username,comment,status,error"
    assert "fan,link,sent" in res.text
    set_plan(ctx, "free")
    assert logged_in.get("/api/activity/export.csv").status_code == 402


def test_comment_tester_shows_free_footer(logged_in_free):
    make_rule(logged_in_free, dm_message="Hi {username}")
    res = logged_in_free.post("/api/rules/test", json={"text": "link", "username": "sam"}).json()
    assert res["dm"] == f"Hi @sam\n\n{plans.BRANDING_FOOTER} {plans.BRANDING_URL}"
