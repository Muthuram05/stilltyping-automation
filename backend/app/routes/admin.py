"""Super admin: one report across every connected Instagram account, for StillTyping staff only.

Who counts as staff is Settings.super_admin_ids (SUPER_ADMIN_IG_USER_IDS). Everyone else gets a 403, and the normal
pages keep showing each account only its own data.
"""

from collections import defaultdict
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import current_account, get_ctx, get_db
from ..models import Account, Activity, Rule, TrackedLink, as_utc, utcnow
from ..plans import BILLING_TZ, PLAN_ORDER, get_plan, month_start
from ..services import AppContext

router = APIRouter(prefix="/api/admin")

MAX_ROWS = 200_000
TOKEN_WARNING_DAYS = 10
USAGE_WARNING = 0.8
FAILURE_WARNING = 0.1


def super_admin(account: Account = Depends(current_account), ctx: AppContext = Depends(get_ctx)) -> Account:
    if account.ig_user_id not in ctx.settings.super_admin_ids:
        raise HTTPException(status_code=403, detail="This page is for StillTyping staff.")
    return account


def _rate(part: int, whole: int) -> float:
    return round(part / whole, 4) if whole else 0.0


def _local_day(value: datetime) -> str:
    return as_utc(value).astimezone(BILLING_TZ).date().isoformat()


def _mrr(account: Account) -> int:
    plan = get_plan(account)
    if account.billing_interval == "yearly":
        return round(plan.price_inr_yearly / 12)
    return plan.price_inr


def _running(rule_enabled: bool, active_until: datetime | None, now: datetime) -> bool:
    return bool(rule_enabled) and not (active_until and as_utc(active_until) <= now)


@router.get("/report")
def report(
    days: int = Query(30, ge=7, le=90),
    db: Session = Depends(get_db),
    _staff: Account = Depends(super_admin),
):
    now = utcnow()
    today = now.astimezone(BILLING_TZ).date()
    first_day = today - timedelta(days=days - 1)
    since = datetime.combine(first_day, datetime.min.time(), tzinfo=BILLING_TZ).astimezone(timezone.utc)

    accounts = list(db.scalars(select(Account).order_by(Account.connected_at)))
    usernames = {a.ig_user_id: a.username for a in accounts}

    automations: dict[str, dict] = defaultdict(lambda: {"active": 0, "total": 0, "sent_all_time": 0})
    for ig_user_id, enabled, active_until, sent_count in db.execute(
        select(Rule.ig_user_id, Rule.enabled, Rule.active_until, Rule.sent_count)
    ):
        row = automations[ig_user_id]
        row["total"] += 1
        row["active"] += _running(enabled, active_until, now)
        row["sent_all_time"] += sent_count or 0

    this_month = dict(
        db.execute(
            select(Activity.ig_user_id, func.count())
            .where(Activity.status == "sent", Activity.created_at >= month_start(now))
            .group_by(Activity.ig_user_id)
        ).all()
    )
    last_activity = dict(
        db.execute(select(Activity.ig_user_id, func.max(Activity.created_at)).group_by(Activity.ig_user_id)).all()
    )

    by_day = {
        (first_day + timedelta(days=i)).isoformat(): {"sent": 0, "failed": 0, "skipped": 0, "clicked": 0}
        for i in range(days)
    }
    per: dict[str, dict] = defaultdict(
        lambda: {"sent": 0, "failed": 0, "skipped": 0, "people": set(), "with_links": 0, "clicked": 0}
    )
    everyone: set[tuple[str, str]] = set()
    for ig_user_id, created_at, status, commenter_id, username in db.execute(
        select(Activity.ig_user_id, Activity.created_at, Activity.status, Activity.commenter_id, Activity.username)
        .where(Activity.created_at >= since)
        .limit(MAX_ROWS)
    ):
        row = per[ig_user_id]
        row[status] = row.get(status, 0) + 1
        day = by_day.get(_local_day(created_at))
        if day is not None:
            day[status] = day.get(status, 0) + 1
        if status == "sent":
            person = commenter_id or username
            if person:
                row["people"].add(person)
                everyone.add((ig_user_id, person))

    for ig_user_id, first_clicked_at in db.execute(
        select(TrackedLink.ig_user_id, TrackedLink.first_clicked_at)
        .where(TrackedLink.kind == "creator", TrackedLink.created_at >= since)
        .limit(MAX_ROWS)
    ):
        row = per[ig_user_id]
        row["with_links"] += 1
        if first_clicked_at is not None:
            row["clicked"] += 1
            day = by_day.get(_local_day(first_clicked_at))
            if day is not None:
                day["clicked"] += 1

    channels = []
    attention = []
    for account in accounts:
        plan = get_plan(account)
        row = per[account.ig_user_id]
        autos = automations[account.ig_user_id]
        dms_month = int(this_month.get(account.ig_user_id, 0))
        token_expires_at = as_utc(account.token_expires_at) if account.token_expires_at else None
        last = last_activity.get(account.ig_user_id)
        channels.append(
            {
                "ig_user_id": account.ig_user_id,
                "username": account.username,
                "name": account.name,
                "profile_picture_url": account.profile_picture_url,
                "account_type": account.account_type,
                "plan": plan.id,
                "plan_name": plan.name,
                "billing_interval": account.billing_interval or "monthly",
                "mrr_inr": _mrr(account),
                "connected_at": as_utc(account.connected_at),
                "webhook_subscribed": account.webhook_subscribed,
                "webhook_error": account.webhook_error,
                "token_expires_at": token_expires_at,
                "automations_active": autos["active"],
                "automations_total": autos["total"],
                "dms_this_month": dms_month,
                "monthly_dm_limit": plan.monthly_dm_limit,
                "dms_in_range": row["sent"],
                "failed_in_range": row["failed"],
                "skipped_in_range": row["skipped"],
                "clicks_in_range": row["clicked"],
                "dms_with_links": row["with_links"],
                "click_rate": _rate(row["clicked"], row["with_links"]),
                "people_reached": len(row["people"]),
                "dms_all_time": autos["sent_all_time"],
                "last_activity_at": as_utc(last) if last else None,
            }
        )

        handle = f"@{account.username}"
        if not account.webhook_subscribed:
            reason = f" ({account.webhook_error})" if account.webhook_error else ""
            attention.append(
                {"channel": account.username, "kind": "webhook", "message": f"{handle}: comment events are off, so no DMs go out{reason}."}
            )
        if token_expires_at and token_expires_at - now < timedelta(days=TOKEN_WARNING_DAYS):
            left = max(0, (token_expires_at - now).days)
            when = "has expired" if token_expires_at <= now else f"expires in {left} day{'' if left == 1 else 's'}"
            attention.append({"channel": account.username, "kind": "token", "message": f"{handle}: the Instagram login {when}."})
        if dms_month >= plan.monthly_dm_limit * USAGE_WARNING:
            attention.append(
                {
                    "channel": account.username,
                    "kind": "usage",
                    "message": f"{handle} has used {round(100 * dms_month / plan.monthly_dm_limit)}% of its "
                    f"{plan.monthly_dm_limit:,} DMs this month on {plan.name}.",
                }
            )
        attempts = row["sent"] + row["failed"]
        if attempts >= 5 and row["failed"] / attempts > FAILURE_WARNING:
            attention.append(
                {
                    "channel": account.username,
                    "kind": "failures",
                    "message": f"{handle}: {round(100 * row['failed'] / attempts)}% of DMs failed in the last {days} days.",
                }
            )

    channels.sort(key=lambda c: (-c["dms_in_range"], c["username"]))

    recent = [
        {
            "id": a.id,
            "channel": usernames.get(a.ig_user_id, "deleted account"),
            "channel_ig_user_id": a.ig_user_id,
            "username": a.username,
            "comment_text": a.comment_text,
            "rule_name": a.rule_name,
            "status": a.status,
            "error": a.error,
            "created_at": as_utc(a.created_at),
        }
        for a in db.scalars(select(Activity).order_by(Activity.created_at.desc(), Activity.id.desc()).limit(25))
    ]

    sent = sum(c["dms_in_range"] for c in channels)
    with_links = sum(c["dms_with_links"] for c in channels)
    clicked = sum(c["clicks_in_range"] for c in channels)
    plan_mix = {plan_id: 0 for plan_id in PLAN_ORDER}
    for c in channels:
        plan_mix[c["plan"]] = plan_mix.get(c["plan"], 0) + 1

    return {
        "range_days": days,
        "generated_at": now,
        "totals": {
            "channels": len(channels),
            "active_automations": sum(c["automations_active"] for c in channels),
            "dms_this_month": sum(c["dms_this_month"] for c in channels),
            "dms_in_range": sent,
            "dms_all_time": sum(c["dms_all_time"] for c in channels),
            "failed_in_range": sum(c["failed_in_range"] for c in channels),
            "skipped_in_range": sum(c["skipped_in_range"] for c in channels),
            "clicks_in_range": clicked,
            "dms_with_links": with_links,
            "click_rate": _rate(clicked, with_links),
            "people_reached": len(everyone),
            "mrr_inr": sum(c["mrr_inr"] for c in channels),
            "plan_mix": plan_mix,
        },
        "days": [{"date": date, **counts} for date, counts in by_day.items()],
        "channels": channels,
        "recent": recent,
        "attention": attention,
    }


@router.get("/flags")
def flags(
    days: int = Query(30, ge=7, le=90),
    db: Session = Depends(get_db),
    ctx: AppContext = Depends(get_ctx),
    _staff: Account = Depends(super_admin),
):
    """Every Flagsmith flag the app reads, and the DM footer experiment's results from our own records."""
    since = utcnow() - timedelta(days=days)
    variants: dict[str, dict] = {}
    rows = db.execute(
        select(Activity.footer_variant, Activity.footer_text, Activity.username, Activity.commenter_id)
        .where(Activity.status == "sent", Activity.footer_variant.is_not(None), Activity.created_at >= since)
        .limit(MAX_ROWS)
    )
    for variant, text, username, commenter_id in rows:
        row = variants.setdefault(variant, {"variant": variant, "text": text, "dms": 0, "people": set()})
        row["dms"] += 1
        row["people"].add(username or commenter_id)
    clicked = db.execute(
        select(Activity.footer_variant, func.count(func.distinct(TrackedLink.code)))
        .join(
            TrackedLink,
            (TrackedLink.comment_id == Activity.comment_id) & (TrackedLink.ig_user_id == Activity.ig_user_id),
        )
        .where(
            TrackedLink.kind == "footer",
            TrackedLink.clicks > 0,
            Activity.status == "sent",
            Activity.footer_variant.is_not(None),
            Activity.created_at >= since,
        )
        .group_by(Activity.footer_variant)
    )
    clicks = dict(clicked.all())
    results = [
        {
            "variant": r["variant"],
            "text": r["text"],
            "dms": r["dms"],
            "people": len(r["people"]),
            "clicked": clicks.get(r["variant"], 0),
            "click_rate": _rate(clicks.get(r["variant"], 0), r["dms"]),
        }
        for r in sorted(variants.values(), key=lambda r: -r["dms"])
    ]
    return {
        "connected": ctx.flags.connected,
        "mode": ctx.flags.mode,
        "flags": ctx.flags.overview(),
        "experiment": {"flag": "dm_footer_copy", "range_days": days, "variants": results},
    }
