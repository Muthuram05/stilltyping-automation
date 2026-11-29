import logging
import random
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from .config import Settings
from .flags import FeatureFlags, FooterCopy
from .instagram import InstagramClient, InstagramError
from .links import rewrite_links, track
from .matcher import find_matching_rule, render_message
from .models import Account, Activity, ProcessedComment, Rule, TrackedLink, as_utc, utcnow
from .plans import BRANDING_URL, dms_sent_this_month, get_plan
from .security import TokenCipher

log = logging.getLogger("reeldm")

PROCESSED_COMMENT_TTL = timedelta(days=8)  # private replies are only allowed for 7 days
ACTIVITY_RETENTION = timedelta(days=90)
REFRESH_WHEN_EXPIRING_WITHIN = timedelta(days=10)


@dataclass
class AppContext:
    settings: Settings
    sessions: sessionmaker[Session]
    ig: InstagramClient
    cipher: TokenCipher
    flags: FeatureFlags


def matching_options(flags: FeatureFlags, account: Account) -> dict:
    """Keyword matching extras, switched per account in Flagsmith (smart_match, emoji_keywords)."""
    account_flags = flags.for_account(account)
    return {"smart": account_flags.smart_match, "emoji": account_flags.emoji_keywords}


def pick_public_reply(template: str, plan_variations: int) -> str:
    """Several replies, one per line, are rotated so Instagram doesn't see the same text 500 times."""
    options = [line.strip() for line in template.splitlines() if line.strip()][: max(1, plan_variations)]
    return random.choice(options) if options else template


def build_dm(
    db: Session,
    settings: Settings,
    account: Account,
    rule: Rule,
    *,
    comment_id: str,
    commenter_id: str | None,
    username: str | None,
    footer: FooterCopy | None = None,
) -> str:
    """The DM exactly as it will be sent: placeholders filled, links tracked, Free-plan footer added."""
    message = render_message(rule.dm_message, username)
    link_fields = {
        "ig_user_id": account.ig_user_id,
        "rule_id": rule.id,
        "comment_id": comment_id,
        "commenter_id": commenter_id,
    }
    if rule.track_links:
        message = rewrite_links(db, settings.base_url, message, **link_fields)
    if footer is not None:
        footer_url = track(db, settings.base_url, BRANDING_URL, kind="footer", **link_fields)
        message = f"{message}\n\n{footer.text} {footer_url}"
    return message


def already_sent(db: Session, rule_id: str, commenter_id: str, username: str | None) -> bool:
    who = Activity.commenter_id == commenter_id
    if username:
        who = or_(who, Activity.username == username)
    found = db.scalar(
        select(Activity.id).where(Activity.rule_id == rule_id, Activity.status == "sent", who).limit(1)
    )
    return found is not None


def handle_comment(ctx: AppContext, ig_user_id: str, comment: dict) -> None:
    """Called for every "comments" webhook event. DMs the commenter if a rule matches."""
    comment_id = str(comment.get("id") or "")
    commenter = comment.get("from") or {}
    media_id = (comment.get("media") or {}).get("id")
    text = comment.get("text") or ""
    if not comment_id:
        return
    # Ignore the creator's own comments, including the public "check your DMs" replies we post
    if str(commenter.get("id")) == ig_user_id:
        return

    with ctx.sessions() as db:
        account = db.get(Account, ig_user_id)
        if account is None:
            return
        rules = db.scalars(select(Rule).where(Rule.ig_user_id == ig_user_id)).all()
        rule = find_matching_rule(rules, media_id, text, **matching_options(ctx.flags, account))
        if rule is None:
            return

        # Meta can deliver the same event more than once; the primary key makes sure we DM once
        try:
            db.add(ProcessedComment(comment_id=comment_id, ig_user_id=ig_user_id))
            db.commit()
        except IntegrityError:
            db.rollback()
            return

        username = commenter.get("username")
        commenter_id = str(commenter.get("id") or "") or None
        activity = Activity(
            ig_user_id=ig_user_id,
            rule_id=rule.id,
            rule_name=rule.name,
            comment_id=comment_id,
            media_id=media_id,
            commenter_id=commenter_id,
            username=username,
            comment_text=text[:2000],
        )
        plan = get_plan(account)
        skip_reason = None
        if ctx.flags.dms_paused():
            skip_reason = "DMs are paused for everyone by StillTyping"
        elif rule.active_until and as_utc(rule.active_until) <= utcnow():
            skip_reason = "This automation has ended"
        elif rule.once_per_person and commenter_id and already_sent(db, rule.id, commenter_id, username):
            skip_reason = "Already sent this automation's DM to this person"
        elif dms_sent_this_month(db, ig_user_id) >= plan.monthly_dm_limit:
            skip_reason = f"Monthly DM limit reached ({plan.monthly_dm_limit:,} on {plan.name})"
        if skip_reason:
            activity.status = "skipped"
            activity.error = skip_reason
            db.add(activity)
            db.commit()
            return

        try:
            token = ctx.cipher.decrypt(account.access_token_encrypted)
            # Free plan: the footer copy comes from the Flagsmith experiment, per commenter
            footer = None if plan.remove_branding else ctx.flags.footer_for(username, commenter_id)
            dm = build_dm(
                db,
                ctx.settings,
                account,
                rule,
                comment_id=comment_id,
                commenter_id=commenter_id,
                username=username,
                footer=footer,
            )
            ctx.ig.send_private_reply(token, ig_user_id, comment_id, dm)
            activity.status = "sent"
            if footer is not None:
                activity.footer_variant = footer.variant
                activity.footer_text = footer.text
                ctx.flags.exposed(footer)
            db.execute(update(Rule).where(Rule.id == rule.id).values(sent_count=Rule.sent_count + 1))
            # Public replies are a paid feature
            if rule.public_reply and account.plan in ("pro", "business"):
                try:
                    reply = pick_public_reply(rule.public_reply, plan.reply_variations)
                    ctx.ig.reply_to_comment(token, comment_id, render_message(reply, username))
                except InstagramError as exc:
                    activity.error = f"DM sent, but the public reply failed: {exc}"
        except (InstagramError, ValueError) as exc:
            log.warning("DM for comment %s failed: %s", comment_id, exc)
            activity.status = "failed"
            activity.error = str(exc)
        db.add(activity)
        db.commit()


def connect_account(ctx: AppContext, code: str) -> Account:
    """Finishes Instagram login: code -> long-lived token -> profile -> webhook subscription."""
    short = ctx.ig.exchange_code(code)
    long = ctx.ig.get_long_lived_token(short["access_token"])
    token = long["access_token"]
    profile = ctx.ig.get_profile(token)
    ig_user_id = str(profile.get("user_id") or profile["id"])
    # The account is discovered by probing several Graph edges, so record which identity
    # came back. Never log the token itself.
    log.info("Instagram login resolved @%s (%s)", profile.get("username"), ig_user_id)

    webhook_error = None
    try:
        ctx.ig.subscribe_to_webhooks(token, ig_user_id)
    except InstagramError as exc:
        log.warning("Webhook subscription failed for %s: %s", profile.get("username"), exc)
        webhook_error = str(exc)

    with ctx.sessions() as db:
        account = db.get(Account, ig_user_id) or Account(ig_user_id=ig_user_id, connected_at=utcnow())
        app_scoped = str(profile.get("id") or "") or None
        account.app_scoped_id = app_scoped if app_scoped != ig_user_id else None
        account.username = profile.get("username") or ""
        account.name = profile.get("name")
        account.profile_picture_url = profile.get("profile_picture_url")
        account.account_type = profile.get("account_type")
        account.access_token_encrypted = ctx.cipher.encrypt(token)
        expires_in = int(long.get("expires_in") or 0)
        # expires_in 0 means a system-user token, which never expires
        account.token_expires_at = utcnow() + timedelta(seconds=expires_in or 100 * 365 * 24 * 3600)
        account.webhook_subscribed = webhook_error is None
        account.webhook_error = webhook_error
        db.add(account)
        db.commit()
        return account


def resubscribe_webhooks(ctx: AppContext, ig_user_id: str) -> Account:
    with ctx.sessions() as db:
        account = db.get(Account, ig_user_id)
        try:
            ctx.ig.subscribe_to_webhooks(ctx.cipher.decrypt(account.access_token_encrypted), ig_user_id)
            account.webhook_subscribed, account.webhook_error = True, None
        except (InstagramError, ValueError) as exc:
            account.webhook_subscribed, account.webhook_error = False, str(exc)
        db.commit()
        return account


def delete_account_data(ctx: AppContext, user_id: str) -> bool:
    """Removes everything stored for an account (logout + delete, or Meta data-deletion request)."""
    with ctx.sessions() as db:
        accounts = db.scalars(
            select(Account).where(or_(Account.ig_user_id == user_id, Account.app_scoped_id == user_id))
        ).all()
        for account in accounts:
            db.execute(delete(ProcessedComment).where(ProcessedComment.ig_user_id == account.ig_user_id))
            db.execute(delete(Activity).where(Activity.ig_user_id == account.ig_user_id))
            db.execute(delete(TrackedLink).where(TrackedLink.ig_user_id == account.ig_user_id))
            db.execute(delete(Rule).where(Rule.ig_user_id == account.ig_user_id))
            db.delete(account)
        db.commit()
        return bool(accounts)


def account_stats(db: Session, ig_user_id: str) -> dict:
    week_ago = utcnow() - timedelta(days=7)
    total = db.scalar(select(func.coalesce(func.sum(Rule.sent_count), 0)).where(Rule.ig_user_id == ig_user_id))
    rows = db.execute(
        select(Activity.status, func.count())
        .where(Activity.ig_user_id == ig_user_id, Activity.created_at >= week_ago)
        .group_by(Activity.status)
    ).all()
    by_status = {status: count for status, count in rows}
    clicks = db.execute(
        select(func.count(), func.coalesce(func.sum(TrackedLink.clicks), 0)).where(
            TrackedLink.ig_user_id == ig_user_id,
            TrackedLink.kind == "creator",
            TrackedLink.first_clicked_at.is_not(None),
            TrackedLink.created_at >= week_ago,
        )
    ).one()
    return {
        "total_sent": int(total or 0),
        "sent_7d": by_status.get("sent", 0),
        "failed_7d": by_status.get("failed", 0),
        "skipped_7d": by_status.get("skipped", 0),
        "clicked_7d": int(clicks[0] or 0),
    }


def refresh_expiring_tokens(ctx: AppContext, now: datetime | None = None) -> int:
    """Long-lived tokens last 60 days; refresh any that expire within 10 days."""
    now = now or utcnow()
    refreshed = 0
    with ctx.sessions() as db:
        accounts = db.scalars(
            select(Account).where(Account.token_expires_at < now + REFRESH_WHEN_EXPIRING_WITHIN)
        ).all()
        for account in accounts:
            if as_utc(account.token_expires_at) <= now:
                continue  # already expired; the user has to log in again
            try:
                fresh = ctx.ig.refresh_token(ctx.cipher.decrypt(account.access_token_encrypted))
            except (InstagramError, ValueError) as exc:
                log.warning("Token refresh failed for @%s: %s", account.username, exc)
                continue
            account.access_token_encrypted = ctx.cipher.encrypt(fresh["access_token"])
            expires_in = int(fresh.get("expires_in") or 0)
            # expires_in 0 means a system-user token, which never expires
            account.token_expires_at = now + timedelta(seconds=expires_in or 100 * 365 * 24 * 3600)
            refreshed += 1
        db.commit()
    return refreshed


def cleanup_old_rows(ctx: AppContext, now: datetime | None = None) -> None:
    """Keeps the free-tier database small."""
    now = now or datetime.now(timezone.utc)
    with ctx.sessions() as db:
        db.execute(delete(ProcessedComment).where(ProcessedComment.created_at < now - PROCESSED_COMMENT_TTL))
        db.execute(delete(Activity).where(Activity.created_at < now - ACTIVITY_RETENTION))
        db.execute(delete(TrackedLink).where(TrackedLink.created_at < now - ACTIVITY_RETENTION))
        db.commit()
