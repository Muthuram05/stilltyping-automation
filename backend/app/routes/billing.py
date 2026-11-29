from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..deps import current_account, get_ctx, get_db
from ..models import Account, Rule, utcnow
from ..plans import PLAN_ORDER, PLANS, get_plan, plan_public, usage
from ..services import AppContext

router = APIRouter(prefix="/api/billing")


class PlanChangeIn(BaseModel):
    plan: Literal["free", "pro", "business"]
    interval: Literal["monthly", "yearly"] = "monthly"


def billing_summary(db: Session, account: Account, ctx: AppContext) -> dict:
    return {
        "plan": plan_public(get_plan(account)),
        "plan_changed_at": account.plan_changed_at,
        "billing_interval": account.billing_interval or "monthly",
        "usage": usage(db, account),
        "demo_billing": ctx.settings.demo_billing,
    }


@router.get("/plans")
def plans():
    return [plan_public(PLANS[p]) for p in PLAN_ORDER]


@router.get("")
def summary(db: Session = Depends(get_db), account: Account = Depends(current_account), ctx: AppContext = Depends(get_ctx)):
    return billing_summary(db, account, ctx)


@router.post("/change")
def change_plan(
    body: PlanChangeIn,
    db: Session = Depends(get_db),
    account: Account = Depends(current_account),
    ctx: AppContext = Depends(get_ctx),
):
    if not ctx.settings.demo_billing:
        raise HTTPException(status_code=402, detail="Online payments aren't switched on yet. Email support@stilltyping.in to upgrade.")
    interval = "monthly" if body.plan == "free" else body.interval
    if account.plan == body.plan and (account.billing_interval or "monthly") == interval:
        return {**billing_summary(db, account, ctx), "paused_automations": 0}

    account.billing_interval = interval
    account.plan = body.plan
    account.plan_changed_at = utcnow()
    plan = PLANS[body.plan]

    # Downgrading: keep the oldest automations running and pause the ones the new plan has no room for
    paused = 0
    if plan.max_automations is not None:
        rules = db.scalars(
            select(Rule).where(Rule.ig_user_id == account.ig_user_id, Rule.enabled.is_(True)).order_by(Rule.created_at)
        ).all()
        for rule in rules[plan.max_automations :]:
            rule.enabled = False
            paused += 1
    db.commit()
    return {**billing_summary(db, account, ctx), "paused_automations": paused}
