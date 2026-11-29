"""The super admin report: StillTyping staff see every account; nobody else sees anything but their own."""

import dataclasses
from datetime import timedelta

import pytest

from app.models import Account, Activity, Rule, TrackedLink, utcnow
from conftest import IG_USER_ID, login, set_plan

OTHER_ID = "17841400000000002"


@pytest.fixture
def settings(settings):
    return dataclasses.replace(settings, super_admin_ids=frozenset({IG_USER_ID}))


def add_account(ctx, ig_user_id, username, plan="free", interval="monthly", webhook=True, token_days=50):
    now = utcnow()
    with ctx.sessions() as db:
        db.add(
            Account(
                ig_user_id=ig_user_id,
                username=username,
                name=username.title(),
                access_token_encrypted=ctx.cipher.encrypt("t"),
                token_expires_at=now + timedelta(days=token_days),
                webhook_subscribed=webhook,
                webhook_error=None if webhook else "Missing permission",
                plan=plan,
                billing_interval=interval,
                connected_at=now - timedelta(days=20),
            )
        )
        db.commit()


def add_activity(ctx, ig_user_id, n, status="sent", rule_name="Guide", clicked=0, days_ago=1, prefix="c"):
    now = utcnow()
    with ctx.sessions() as db:
        rule = Rule(ig_user_id=ig_user_id, name=rule_name, keywords=["link"], dm_message="Hi", sent_count=n)
        db.add(rule)
        db.flush()
        for i in range(n):
            comment_id = f"{prefix}-{ig_user_id[-3:]}-{status}-{i}"
            db.add(
                Activity(
                    ig_user_id=ig_user_id,
                    rule_id=rule.id,
                    rule_name=rule_name,
                    comment_id=comment_id,
                    commenter_id=f"person-{i}",
                    username=f"fan{i}",
                    comment_text="link",
                    status=status,
                    created_at=now - timedelta(days=days_ago),
                )
            )
            if status == "sent":
                db.add(
                    TrackedLink(
                        code=comment_id[-16:],
                        ig_user_id=ig_user_id,
                        rule_id=rule.id,
                        comment_id=comment_id,
                        url="https://example.com",
                        kind="creator",
                        clicks=1 if i < clicked else 0,
                        first_clicked_at=now - timedelta(days=days_ago) if i < clicked else None,
                        created_at=now - timedelta(days=days_ago),
                    )
                )
        db.commit()


def test_everyone_else_is_turned_away(client, ig_mock):
    login(client, ig_mock, user_id=OTHER_ID, username="someone")
    assert client.get("/api/me").json()["is_super_admin"] is False
    res = client.get("/api/admin/report")
    assert res.status_code == 403
    assert res.json()["detail"] == "This page is for StillTyping staff."


def test_logged_out_is_401(client):
    assert client.get("/api/admin/report").status_code == 401


def test_staff_see_every_channel(client, ig_mock, ctx):
    login(client, ig_mock)
    set_plan(ctx, "pro")
    add_account(ctx, OTHER_ID, "curious.if", plan="business", interval="yearly")
    add_account(ctx, "17841400000000003", "quiet.one", webhook=False, token_days=3)
    add_activity(ctx, IG_USER_ID, 4, clicked=1)
    add_activity(ctx, OTHER_ID, 10, clicked=5, rule_name="Waitlist")
    add_activity(ctx, OTHER_ID, 2, status="failed", rule_name="Waitlist")
    add_activity(ctx, OTHER_ID, 3, days_ago=60, prefix="old")  # outside the range

    assert client.get("/api/me").json()["is_super_admin"] is True
    res = client.get("/api/admin/report?days=30")
    assert res.status_code == 200, res.text
    data = res.json()

    totals = data["totals"]
    assert totals["channels"] == 3
    assert totals["dms_in_range"] == 14
    assert totals["failed_in_range"] == 2
    assert totals["clicks_in_range"] == 6
    assert totals["click_rate"] == round(6 / 14, 4)
    assert totals["people_reached"] == 4 + 10
    assert totals["plan_mix"] == {"free": 1, "pro": 1, "business": 1}
    assert totals["mrr_inr"] == 499 + round(14990 / 12)

    names = [c["username"] for c in data["channels"]]
    assert names[:2] == ["curious.if", "creator"]  # most DMs in range first
    curious = data["channels"][0]
    assert (curious["dms_in_range"], curious["failed_in_range"], curious["clicks_in_range"]) == (10, 2, 5)
    assert curious["automations_total"] == 3
    assert curious["billing_interval"] == "yearly"

    assert sum(d["sent"] for d in data["days"]) == 14
    assert len(data["days"]) == 30
    assert {r["channel"] for r in data["recent"]} >= {"creator", "curious.if"}
    assert len(data["recent"]) <= 25

    kinds = {(a["channel"], a["kind"]) for a in data["attention"]}
    assert ("quiet.one", "webhook") in kinds
    assert ("quiet.one", "token") in kinds
    assert ("curious.if", "failures") in kinds


def test_usage_warning_near_the_monthly_limit(client, ig_mock, ctx):
    login(client, ig_mock)  # Free: 100 DMs a month
    add_activity(ctx, IG_USER_ID, 85, days_ago=0)
    messages = [a["message"] for a in client.get("/api/admin/report").json()["attention"]]
    assert any("85% of its 100 DMs" in m for m in messages)
