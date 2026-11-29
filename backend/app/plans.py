"""Plans, prices and what each plan unlocks.

Free / Pro / Business. Prices are in Indian rupees per month. The frontend keeps
its own copy of this table in src/plans.ts for the pricing page, so change both.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import Account, Activity, Rule

# Usage resets on the 1st of the month, Indian time: almost every customer is in India.
BILLING_TZ = ZoneInfo("Asia/Kolkata")

# Business customers asked for CSV export; it goes live on 1 December.
CSV_EXPORT_LAUNCH_AT = datetime(2026, 12, 1, 0, 0, tzinfo=BILLING_TZ)

BRANDING_FOOTER = "⚡ Sent with StillTyping"
BRANDING_URL = "https://stilltyping.in/?ref=dm"


@dataclass(frozen=True)
class Plan:
    id: str
    name: str
    price_inr: int
    # Paying yearly: two months free
    price_inr_yearly: int
    # None means unlimited
    max_automations: int | None
    monthly_dm_limit: int
    public_replies: bool = False
    reply_variations: int = 1
    remove_branding: bool = False
    any_comment_trigger: bool = False
    end_dates: bool = False
    click_analytics: bool = False
    csv_export: bool = False
    highlights: list[str] = field(default_factory=list)


PLANS: dict[str, Plan] = {
    "free": Plan(
        id="free",
        name="Free",
        price_inr=0,
        price_inr_yearly=0,
        max_automations=1,
        monthly_dm_limit=100,
        highlights=["1 automation", "100 DMs a month", "Keyword triggers", "StillTyping footer on DMs"],
    ),
    "pro": Plan(
        id="pro",
        name="Pro",
        price_inr=499,
        price_inr_yearly=4990,
        max_automations=10,
        monthly_dm_limit=2500,
        public_replies=True,
        reply_variations=3,
        remove_branding=True,
        any_comment_trigger=True,
        end_dates=True,
        click_analytics=True,
        highlights=[
            "10 automations",
            "2,500 DMs a month",
            "Public replies, up to 3 variations",
            "No StillTyping footer",
            "Reply to every comment",
            "Automation end dates",
            "Link click analytics",
        ],
    ),
    "business": Plan(
        id="business",
        name="Business",
        price_inr=1499,
        price_inr_yearly=14990,
        max_automations=None,
        monthly_dm_limit=25000,
        public_replies=True,
        reply_variations=10,
        remove_branding=True,
        any_comment_trigger=True,
        end_dates=True,
        click_analytics=True,
        csv_export=True,
        highlights=[
            "Unlimited automations",
            "25,000 DMs a month",
            "Up to 10 public reply variations",
            "Everything in Pro",
            "CSV export of activity",
        ],
    ),
}

PLAN_ORDER = ["free", "pro", "business"]


class PlanLimitError(Exception):
    """A request needs a feature or more room than the account's plan gives."""

    def __init__(self, message: str, needs: str):
        super().__init__(message)
        self.needs = needs


def get_plan(account: Account) -> Plan:
    return PLANS.get(account.plan or "free", PLANS["free"])


def month_start(now: datetime | None = None) -> datetime:
    local = (now or datetime.now(timezone.utc)).astimezone(BILLING_TZ)
    return local.replace(day=1, hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)


def dms_sent_this_month(db: Session, ig_user_id: str, now: datetime | None = None) -> int:
    return int(
        db.scalar(
            select(func.count())
            .select_from(Activity)
            .where(
                Activity.ig_user_id == ig_user_id,
                Activity.status == "sent",
                Activity.created_at >= month_start(now),
            )
        )
        or 0
    )


def automation_count(db: Session, ig_user_id: str) -> int:
    return int(db.scalar(select(func.count()).select_from(Rule).where(Rule.ig_user_id == ig_user_id)) or 0)


def csv_export_available(account: Account, now: datetime | None = None) -> bool:
    now = now or datetime.now(timezone.utc)
    return get_plan(account).csv_export and now >= CSV_EXPORT_LAUNCH_AT


def usage(db: Session, account: Account, now: datetime | None = None) -> dict:
    plan = get_plan(account)
    return {
        "dms_this_month": dms_sent_this_month(db, account.ig_user_id, now),
        "monthly_dm_limit": plan.monthly_dm_limit,
        "automations": automation_count(db, account.ig_user_id),
        "max_automations": plan.max_automations,
        "resets_at": _next_month_start(now),
    }


def _next_month_start(now: datetime | None = None) -> datetime:
    start = month_start(now).astimezone(BILLING_TZ)
    year, month = (start.year + 1, 1) if start.month == 12 else (start.year, start.month + 1)
    return start.replace(year=year, month=month).astimezone(timezone.utc)


def plan_public(plan: Plan) -> dict:
    return {
        "id": plan.id,
        "name": plan.name,
        "price_inr": plan.price_inr,
        "price_inr_yearly": plan.price_inr_yearly,
        "max_automations": plan.max_automations,
        "monthly_dm_limit": plan.monthly_dm_limit,
        "public_replies": plan.public_replies,
        "reply_variations": plan.reply_variations,
        "remove_branding": plan.remove_branding,
        "any_comment_trigger": plan.any_comment_trigger,
        "end_dates": plan.end_dates,
        "click_analytics": plan.click_analytics,
        "csv_export": plan.csv_export,
        "highlights": plan.highlights,
    }
