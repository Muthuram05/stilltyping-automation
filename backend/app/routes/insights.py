"""Analytics and contacts: read-only views built from the activity log and tracked links."""

import csv
import io
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..deps import current_account, get_db
from ..matcher import normalize
from ..models import Account, Activity, Rule, TrackedLink, as_utc, utcnow
from ..plans import BILLING_TZ, get_plan

router = APIRouter(prefix="/api")

MAX_ROWS = 50_000


def _local_day(value: datetime) -> str:
    return as_utc(value).astimezone(BILLING_TZ).date().isoformat()


def _rate(clicked: int, total: int) -> float:
    return round(clicked / total, 4) if total else 0.0


@router.get("/analytics")
def analytics(
    days: int = Query(30, ge=7, le=90),
    db: Session = Depends(get_db),
    account: Account = Depends(current_account),
):
    plan = get_plan(account)
    clicks_available = plan.click_analytics
    now = utcnow()
    today = now.astimezone(BILLING_TZ).date()
    first_day = today - timedelta(days=days - 1)
    since = datetime.combine(first_day, datetime.min.time(), tzinfo=BILLING_TZ).astimezone(timezone.utc)

    rows = db.execute(
        select(Activity.created_at, Activity.status, Activity.rule_id, Activity.rule_name, Activity.comment_text)
        .where(Activity.ig_user_id == account.ig_user_id, Activity.created_at >= since)
        .limit(MAX_ROWS)
    ).all()
    links = db.execute(
        select(TrackedLink.comment_id, TrackedLink.rule_id, TrackedLink.first_clicked_at)
        .where(
            TrackedLink.ig_user_id == account.ig_user_id,
            TrackedLink.kind == "creator",
            TrackedLink.created_at >= since,
        )
        .limit(MAX_ROWS)
    ).all()
    rules = {r.id: r for r in db.scalars(select(Rule).where(Rule.ig_user_id == account.ig_user_id))}

    by_day = {
        (first_day + timedelta(days=i)).isoformat(): {"sent": 0, "failed": 0, "skipped": 0, "clicked": 0}
        for i in range(days)
    }
    by_hour = [0] * 24
    per_rule: dict[str, dict] = defaultdict(lambda: {"sent": 0, "with_links": set(), "clicked": set()})
    words: Counter[str] = Counter()

    for created_at, status, rule_id, rule_name, text in rows:
        day = by_day.get(_local_day(created_at))
        if day is not None:
            day[status] = day.get(status, 0) + 1
        by_hour[as_utc(created_at).astimezone(BILLING_TZ).hour] += 1
        if status == "sent" and rule_id:
            per_rule[rule_id]["sent"] += 1
            per_rule[rule_id]["name"] = rule_name
            rule = rules.get(rule_id)
            if rule is not None and text:
                padded = f" {normalize(text, keep_emoji=True)} "
                for kw in rule.keywords:
                    if f" {kw} " in padded:
                        words[kw] += 1

    clicked_comments = set()
    with_links = set()
    for comment_id, rule_id, first_clicked_at in links:
        with_links.add(comment_id)
        if rule_id:
            per_rule[rule_id]["with_links"].add(comment_id)
        if first_clicked_at is not None:
            clicked_comments.add(comment_id)
            if rule_id:
                per_rule[rule_id]["clicked"].add(comment_id)
            day = by_day.get(_local_day(first_clicked_at))
            if day is not None:
                day["clicked"] += 1

    totals = {
        "sent": sum(d["sent"] for d in by_day.values()),
        "failed": sum(d["failed"] for d in by_day.values()),
        "skipped": sum(d["skipped"] for d in by_day.values()),
        "clicked": len(clicked_comments),
        "dms_with_links": len(with_links),
        "click_rate": _rate(len(clicked_comments), len(with_links)),
    }
    by_rule = sorted(
        (
            {
                "rule_id": rule_id,
                "name": (rules[rule_id].name if rule_id in rules else data.get("name")) or "Deleted automation",
                "sent": data["sent"],
                "clicked": len(data["clicked"]),
                "click_rate": _rate(len(data["clicked"]), len(data["with_links"])),
            }
            for rule_id, data in per_rule.items()
        ),
        key=lambda r: (-r["sent"], r["name"]),
    )
    if not clicks_available:
        # Click numbers are a Pro feature: the totals still say how many DMs went out
        for day in by_day.values():
            day["clicked"] = 0
        totals.update(clicked=0, click_rate=0.0)
        for item in by_rule:
            item.update(clicked=0, click_rate=0.0)

    return {
        "days": [{"date": date, **counts} for date, counts in by_day.items()],
        "totals": totals,
        "by_rule": by_rule,
        "by_hour": by_hour,
        "top_keywords": [{"keyword": k, "count": c} for k, c in words.most_common(8)],
        "clicks_available": clicks_available,
    }


def _contacts(db: Session, account: Account, q: str | None = None) -> list[dict]:
    rows = db.execute(
        select(
            Activity.username,
            Activity.commenter_id,
            Activity.comment_id,
            Activity.status,
            Activity.rule_name,
            Activity.created_at,
        )
        .where(Activity.ig_user_id == account.ig_user_id, Activity.username.is_not(None))
        .order_by(Activity.created_at)
        .limit(MAX_ROWS)
    ).all()
    clicked = set(
        db.scalars(
            select(TrackedLink.comment_id).where(
                TrackedLink.ig_user_id == account.ig_user_id,
                TrackedLink.kind == "creator",
                TrackedLink.first_clicked_at.is_not(None),
            )
        )
    )
    people: dict[str, dict] = {}
    for username, commenter_id, comment_id, status, rule_name, created_at in rows:
        person = people.setdefault(
            username,
            {
                "username": username,
                "commenter_id": commenter_id,
                "first_seen": as_utc(created_at),
                "last_seen": as_utc(created_at),
                "comments": 0,
                "dms": 0,
                "clicked": False,
                "automations": [],
            },
        )
        person["comments"] += 1
        person["last_seen"] = as_utc(created_at)
        person["commenter_id"] = person["commenter_id"] or commenter_id
        if status == "sent":
            person["dms"] += 1
        if comment_id in clicked:
            person["clicked"] = True
        if rule_name and rule_name not in person["automations"]:
            person["automations"].append(rule_name)

    result = sorted(people.values(), key=lambda p: p["last_seen"], reverse=True)
    if q:
        needle = q.strip().lstrip("@").lower()
        result = [p for p in result if needle in p["username"].lower()]
    if not get_plan(account).click_analytics:
        for person in result:
            person["clicked"] = None  # unknown on Free: click tracking is a Pro feature
    return result


@router.get("/contacts")
def contacts(
    q: str | None = Query(None, max_length=64),
    limit: int = Query(200, ge=1, le=1000),
    db: Session = Depends(get_db),
    account: Account = Depends(current_account),
):
    people = _contacts(db, account, q)
    return {"total": len(people), "contacts": people[:limit]}


@router.get("/contacts/export.csv")
def export_contacts(db: Session = Depends(get_db), account: Account = Depends(current_account)):
    if not get_plan(account).csv_export:
        raise HTTPException(status_code=402, detail="CSV export is on the Business plan.")
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["username", "first_seen_utc", "last_seen_utc", "comments", "dms", "clicked", "automations"])
    for p in _contacts(db, account):
        writer.writerow(
            [
                p["username"],
                p["first_seen"].isoformat(),
                p["last_seen"].isoformat(),
                p["comments"],
                p["dms"],
                "yes" if p["clicked"] else "no",
                "; ".join(p["automations"]),
            ]
        )
    return Response(
        out.getvalue(),
        media_type="text/csv",
        headers={"content-disposition": f'attachment; filename="stilltyping-contacts-{account.username}.csv"'},
    )
