import csv
import io
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import current_account, get_ctx, get_db
from ..instagram import InstagramError
from ..matcher import parse_keywords, preview
from ..models import Account, Activity, Rule, TrackedLink, as_utc
from ..plans import BRANDING_URL, automation_count, csv_export_available, get_plan, plan_public, usage
from ..services import AppContext, account_stats, delete_account_data, matching_options, resubscribe_webhooks

router = APIRouter(prefix="/api")


# ---------- Schemas ----------


class RuleIn(BaseModel):
    name: str = Field("", max_length=80)
    media_id: str | None = Field(None, max_length=64)
    media_label: str | None = Field(None, max_length=160)
    media_thumbnail_url: str | None = Field(None, max_length=2000)
    match_type: Literal["contains", "exact", "any"] = "contains"
    keywords: list[str] | str = []
    exclude_keywords: list[str] | str = []
    once_per_person: bool = False
    dm_message: str = Field(..., max_length=1000)
    public_reply: str | None = Field(None, max_length=1500)
    enabled: bool = True
    track_links: bool = True
    active_until: datetime | None = None

    @field_validator("keywords", "exclude_keywords", mode="after")
    @classmethod
    def _keywords(cls, value):
        return parse_keywords(value)

    @field_validator("name", "dm_message", "public_reply", "media_id", mode="after")
    @classmethod
    def _strip(cls, value):
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode="after")
    def _check(self):
        if self.match_type != "any" and not self.keywords:
            raise ValueError("Add at least one keyword")
        if not self.dm_message:
            raise ValueError("The DM message can't be empty")
        self.media_id = self.media_id or None
        self.public_reply = self.public_reply or None
        self.name = self.name or (", ".join(self.keywords) if self.keywords else "Any comment")[:80]
        if self.active_until and self.active_until.tzinfo is None:
            self.active_until = self.active_until.replace(tzinfo=timezone.utc)
        return self

    @property
    def reply_variations(self) -> list[str]:
        return [line.strip() for line in (self.public_reply or "").splitlines() if line.strip()]


class RuleOut(BaseModel):
    id: str
    name: str
    media_id: str | None
    media_label: str | None
    media_thumbnail_url: str | None
    match_type: str
    keywords: list[str]
    exclude_keywords: list[str] = []
    once_per_person: bool = False
    dm_message: str
    public_reply: str | None
    enabled: bool
    sent_count: int
    track_links: bool = True
    active_until: datetime | None = None
    # Unique DMs whose link was clicked at least once
    clicked_count: int = 0
    created_at: datetime

    model_config = {"from_attributes": True}


class EnabledIn(BaseModel):
    enabled: bool


class TestCommentIn(BaseModel):
    text: str = Field(..., max_length=2200)
    media_id: str | None = None
    username: str | None = Field("your_follower", max_length=64)


class ActivityOut(BaseModel):
    id: int
    rule_id: str | None
    rule_name: str | None
    comment_id: str
    media_id: str | None
    username: str | None
    comment_text: str | None
    status: str
    error: str | None
    created_at: datetime

    model_config = {"from_attributes": True}


# ---------- Account ----------


def _me(db: Session, account: Account) -> dict:
    return {
        "ig_user_id": account.ig_user_id,
        "username": account.username,
        "name": account.name,
        "profile_picture_url": account.profile_picture_url,
        "token_expires_at": as_utc(account.token_expires_at),
        "webhook_subscribed": account.webhook_subscribed,
        "webhook_error": account.webhook_error,
        "stats": account_stats(db, account.ig_user_id),
        "plan": plan_public(get_plan(account)),
        "usage": usage(db, account),
    }


@router.get("/me")
def me(db: Session = Depends(get_db), account: Account = Depends(current_account), ctx: AppContext = Depends(get_ctx)):
    data = _me(db, account)
    flags = ctx.flags.for_account(account)
    data["features"] = {
        "smart_matching": flags.smart_match,
        "emoji_keywords": flags.emoji_keywords,
        "csv_export": csv_export_available(account),
    }
    # Remote config from Flagsmith (dashboard_notice): a banner on every dashboard page
    data["notice"] = flags.notice
    data["is_super_admin"] = account.ig_user_id in ctx.settings.super_admin_ids
    return data


@router.post("/account/resubscribe")
def resubscribe(
    db: Session = Depends(get_db),
    account: Account = Depends(current_account),
    ctx: AppContext = Depends(get_ctx),
):
    resubscribe_webhooks(ctx, account.ig_user_id)
    db.refresh(account)
    return _me(db, account)


@router.delete("/account", status_code=204)
def delete_account(request: Request, account: Account = Depends(current_account), ctx: AppContext = Depends(get_ctx)):
    delete_account_data(ctx, account.ig_user_id)
    request.session.clear()
    return Response(status_code=204)


@router.get("/media")
def media(account: Account = Depends(current_account), ctx: AppContext = Depends(get_ctx)):
    try:
        return ctx.ig.list_media(ctx.cipher.decrypt(account.access_token_encrypted), account.ig_user_id)
    except (InstagramError, ValueError) as exc:
        raise HTTPException(status_code=502, detail=f"Could not load your reels: {exc}") from exc


# ---------- Rules ----------


def _rules(db: Session, ig_user_id: str) -> list[Rule]:
    return list(db.scalars(select(Rule).where(Rule.ig_user_id == ig_user_id).order_by(Rule.created_at)))


def _get_rule(db: Session, account: Account, rule_id: str) -> Rule:
    rule = db.get(Rule, rule_id)
    if rule is None or rule.ig_user_id != account.ig_user_id:
        raise HTTPException(status_code=404, detail="Automation not found")
    return rule


def _upgrade_needed(message: str) -> HTTPException:
    # 402 tells the dashboard to show an upgrade button next to the message
    return HTTPException(status_code=402, detail=message)


def _check_plan_allows(db: Session, account: Account, body: RuleIn, creating: bool) -> None:
    plan = get_plan(account)
    if creating and plan.max_automations is not None and automation_count(db, account.ig_user_id) >= plan.max_automations:
        noun = "automation" if plan.max_automations == 1 else "automations"
        raise _upgrade_needed(f"The {plan.name} plan includes {plan.max_automations} {noun}. Upgrade to add more.")
    if body.match_type == "any" and account.plan == "free":
        raise _upgrade_needed("Replying to every comment is on the Pro and Business plans.")
    if body.public_reply:
        if not plan.public_replies:
            raise _upgrade_needed("Public replies are on the Pro and Business plans.")
        if len(body.reply_variations) > plan.reply_variations:
            raise _upgrade_needed(
                f"The {plan.name} plan allows {plan.reply_variations} public reply variations, one per line."
            )
    if body.active_until and not plan.end_dates:
        raise _upgrade_needed("End dates are on the Pro and Business plans.")


def _clicked_counts(db: Session, rule_ids: list[str]) -> dict[str, int]:
    if not rule_ids:
        return {}
    rows = db.execute(
        select(TrackedLink.rule_id, func.count(func.distinct(TrackedLink.comment_id)))
        .where(
            TrackedLink.rule_id.in_(rule_ids),
            TrackedLink.kind == "creator",
            TrackedLink.first_clicked_at.is_not(None),
        )
        .group_by(TrackedLink.rule_id)
    ).all()
    return {rule_id: count for rule_id, count in rows}


def _out(db: Session, rules: list[Rule]) -> list[RuleOut]:
    clicked = _clicked_counts(db, [r.id for r in rules])
    return [RuleOut.model_validate(r).model_copy(update={"clicked_count": clicked.get(r.id, 0)}) for r in rules]


@router.get("/rules", response_model=list[RuleOut])
def list_rules(db: Session = Depends(get_db), account: Account = Depends(current_account)):
    return _out(db, _rules(db, account.ig_user_id))


@router.post("/rules", response_model=RuleOut, status_code=201)
def create_rule(body: RuleIn, db: Session = Depends(get_db), account: Account = Depends(current_account)):
    _check_plan_allows(db, account, body, creating=True)
    rule = Rule(ig_user_id=account.ig_user_id, **body.model_dump())
    db.add(rule)
    db.commit()
    return rule


@router.put("/rules/{rule_id}", response_model=RuleOut)
def update_rule(
    rule_id: str, body: RuleIn, db: Session = Depends(get_db), account: Account = Depends(current_account)
):
    rule = _get_rule(db, account, rule_id)
    _check_plan_allows(db, account, body, creating=False)
    for key, value in body.model_dump().items():
        setattr(rule, key, value)
    db.commit()
    return _out(db, [rule])[0]


@router.patch("/rules/{rule_id}", response_model=RuleOut)
def toggle_rule(
    rule_id: str, body: EnabledIn, db: Session = Depends(get_db), account: Account = Depends(current_account)
):
    rule = _get_rule(db, account, rule_id)
    rule.enabled = body.enabled
    db.commit()
    return rule


@router.delete("/rules/{rule_id}", status_code=204)
def delete_rule(rule_id: str, db: Session = Depends(get_db), account: Account = Depends(current_account)):
    db.delete(_get_rule(db, account, rule_id))
    db.commit()
    return Response(status_code=204)


@router.post("/rules/test")
def test_comment(
    body: TestCommentIn,
    db: Session = Depends(get_db),
    account: Account = Depends(current_account),
    ctx: AppContext = Depends(get_ctx),
):
    """Dry run: which automation would answer this comment, and with what DM. Sends nothing."""
    options = matching_options(ctx.flags, account)
    result = preview(_rules(db, account.ig_user_id), body.media_id, body.text, body.username, **options)
    plan = get_plan(account)
    dm = result.dm
    footer = None
    if dm is not None and not plan.remove_branding:
        # The same Flagsmith variant this person would get for real; a dry run records no exposure
        footer = ctx.flags.footer_for(body.username, None)
        dm = f"{dm}\n\n{footer.text} {BRANDING_URL}"
    reply = result.public_reply if plan.public_replies else None
    return {
        "matched": result.rule is not None,
        "rule": _out(db, [result.rule])[0] if result.rule else None,
        "dm": dm,
        "footer_variant": footer.variant if footer else None,
        "public_reply": reply.splitlines()[0] if reply else None,
    }


# ---------- Activity ----------


@router.get("/activity", response_model=list[ActivityOut])
def activity(limit: int = 50, db: Session = Depends(get_db), account: Account = Depends(current_account)):
    limit = max(1, min(limit, 200))
    return list(
        db.scalars(
            select(Activity)
            .where(Activity.ig_user_id == account.ig_user_id)
            .order_by(Activity.created_at.desc(), Activity.id.desc())
            .limit(limit)
        )
    )


@router.get("/activity/export.csv")
def export_activity(db: Session = Depends(get_db), account: Account = Depends(current_account)):
    if not get_plan(account).csv_export:
        raise _upgrade_needed("CSV export is on the Business plan.")
    if not csv_export_available(account):
        raise HTTPException(status_code=403, detail="CSV export opens on 1 December.")
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["time_utc", "automation", "username", "comment", "status", "error"])
    for row in db.scalars(
        select(Activity).where(Activity.ig_user_id == account.ig_user_id).order_by(Activity.created_at.desc())
    ):
        writer.writerow(
            [as_utc(row.created_at).isoformat(), row.rule_name, row.username, row.comment_text, row.status, row.error]
        )
    return Response(
        out.getvalue(),
        media_type="text/csv",
        headers={"content-disposition": f'attachment; filename="stilltyping-activity-{account.username}.csv"'},
    )
