from fastapi import APIRouter, Depends
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..deps import get_ctx, get_db
from ..flags import FOOTER_CLICK_EVENT, LINK_CLICK_EVENT, commenter_identity
from ..models import Activity, TrackedLink, utcnow
from ..services import AppContext

router = APIRouter(prefix="/r")

NOT_FOUND_PAGE = """<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Link expired</title><body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem">
<h1>This link has expired</h1><p>Ask the creator to send it again.</p></body>"""


@router.get("/{code}", include_in_schema=False)
def follow(code: str, db: Session = Depends(get_db), ctx: AppContext = Depends(get_ctx)):
    """Counts the click, then sends the visitor on to the real link. Public: commenters aren't logged in."""
    link = db.get(TrackedLink, code)
    if link is None:
        return HTMLResponse(NOT_FOUND_PAGE, status_code=404)
    link.clicks = (link.clicks or 0) + 1
    first_click = link.first_clicked_at is None
    if first_click:
        link.first_clicked_at = utcnow()
    db.commit()
    if first_click:
        # Conversion event for Flagsmith experiments, on the same identity the DM's footer was chosen for
        activity = db.scalar(
            select(Activity).where(Activity.ig_user_id == link.ig_user_id, Activity.comment_id == link.comment_id)
        )
        identity = commenter_identity(activity.username if activity else None, link.commenter_id)
        event = FOOTER_CLICK_EVENT if link.kind == "footer" else LINK_CLICK_EVENT
        ctx.flags.track(event, identity, {"ig_user_id": link.ig_user_id, "rule_id": link.rule_id})
    return RedirectResponse(link.url, status_code=302)
