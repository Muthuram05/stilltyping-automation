"""Click tracking: links in a DM are rewritten to <base_url>/r/<code> and counted on the way through."""

import re
import secrets

from sqlalchemy.orm import Session

from .models import TrackedLink

URL_RE = re.compile(r"https?://[^\s<>\"']+", re.IGNORECASE)
# Punctuation that usually ends a sentence rather than a URL: "see https://x.com/a."
_TRAILING = ".,!?;:)]}'\""


def new_code() -> str:
    return secrets.token_urlsafe(6)  # 8 URL-safe characters


def tracked_url(base_url: str, code: str) -> str:
    return f"{base_url}/r/{code}"


def track(
    db: Session,
    base_url: str,
    url: str,
    *,
    ig_user_id: str,
    rule_id: str | None,
    comment_id: str,
    commenter_id: str | None,
    kind: str = "creator",
) -> str:
    link = TrackedLink(
        code=new_code(),
        ig_user_id=ig_user_id,
        rule_id=rule_id,
        comment_id=comment_id,
        commenter_id=commenter_id,
        url=url,
        kind=kind,
    )
    db.add(link)
    return tracked_url(base_url, link.code)


def rewrite_links(db: Session, base_url: str, text: str, **link_fields) -> str:
    """Replace every http(s) link in text with a tracked one. Links already pointing at us are left alone."""

    def replace(match: re.Match) -> str:
        raw = match.group(0)
        url = raw.rstrip(_TRAILING)
        tail = raw[len(url) :]
        if not url or url.startswith(f"{base_url}/r/"):
            return raw
        return track(db, base_url, url, **link_fields) + tail

    return URL_RE.sub(replace, text)
