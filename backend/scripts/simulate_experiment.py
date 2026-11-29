"""Synthetic traffic through the real DM pipeline, to prove the footer experiment works before real traffic arrives.

Runs the app in-process (fake Instagram, throwaway SQLite) with flags from a real Flagsmith environment
(FLAGSMITH_ENVIRONMENT_KEY and, for a self-hosted Flagsmith, FLAGSMITH_API_URL, read from --env). Synthetic Free-plan
creators each have a "link" automation. Synthetic followers comment "link"; the signed webhook goes through the real
code: Flagsmith picks the footer for that follower (dm_footer_copy), the DM is "sent" through the fake Instagram, and
the follower then taps the footer link (/r/<code>) with a probability that depends on the version they got.

    python -m scripts.simulate_experiment --scenario aa   # no real difference: the decision rule must not ship
    python -m scripts.simulate_experiment --scenario ab   # a planted +40% on the variant: it must be found

Everything here is synthetic. It checks the plumbing and the statistics, not the hypothesis.
"""

import argparse
import hashlib
import hmac
import json
import math
import os
import random
import sys
import tempfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

from cryptography.fernet import Fernet  # noqa: E402
from dotenv import dotenv_values  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select  # noqa: E402

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models import Account, Activity, Rule, TrackedLink  # noqa: E402
from app.plans import BRANDING_FOOTER  # noqa: E402
from fake_instagram import FakeInstagram  # noqa: E402

SCENARIOS = {
    # footer click rate for (control, variant); creator-link click rate is the same in both arms
    "aa": {"control": 0.05, "variant": 0.05, "creator": 0.20, "label": "A/A: no real difference"},
    "ab": {"control": 0.05, "variant": 0.07, "creator": 0.20, "label": "A/B: planted +40% on the variant"},
}
SECRET = "sim-app-secret"


def beta_chance_to_win(x_a, n_a, x_b, n_b, rng, draws=40000):
    """P(rate_b > rate_a) with Beta(1 + conversions, 1 + misses) posteriors, by sampling."""
    wins = sum(rng.betavariate(1 + x_b, 1 + n_b - x_b) > rng.betavariate(1 + x_a, 1 + n_a - x_a) for _ in range(draws))
    return wins / draws


def lift_interval(x_a, n_a, x_b, n_b):
    """Relative lift of b over a with a 95% interval (delta method on the log of the ratio)."""
    pa, pb = x_a / n_a, x_b / n_b
    if not pa or not pb:
        return None, None, None
    se = math.sqrt((1 - pa) / x_a + (1 - pb) / x_b)
    ratio = pb / pa
    return ratio - 1, ratio * math.exp(-1.96 * se) - 1, ratio * math.exp(1.96 * se) - 1


def rule_check(n, sc, rng, reps=4000):
    """How often the decision rule ships, over many repeats of this scenario at this sample size (normal
    approximation of the Beta posteriors, so thousands of repeats take a second)."""
    def chance(xa, xb):
        pa, pb = (1 + xa) / (2 + n), (1 + xb) / (2 + n)
        va, vb = pa * (1 - pa) / (3 + n), pb * (1 - pb) / (3 + n)
        return 0.5 * (1 + math.erf((pb - pa) / math.sqrt(2 * (va + vb))))
    def binom(p):  # normal approximation, fine at these sizes
        return max(0, round(rng.gauss(n * p, math.sqrt(n * p * (1 - p)))))
    ships = sum(chance(binom(sc["control"]), binom(sc["variant"])) >= 0.95 for _ in range(reps))
    return {"repeats": reps, "per_arm": n, "share_that_ship": round(ships / reps, 4)}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--scenario", choices=SCENARIOS, required=True)
    parser.add_argument("--creators", type=int, default=80)
    parser.add_argument("--followers", type=int, default=50, help="per creator (Free plan allows 100 DMs a month)")
    parser.add_argument("--seed", type=int, default=29112026)
    parser.add_argument("--env", default=str(ROOT / ".env"))
    parser.add_argument("--out", default=str(ROOT.parent / "docs" / "simulation"))
    args = parser.parse_args()
    sc = SCENARIOS[args.scenario]
    env = {**dotenv_values(args.env), **{k: v for k, v in os.environ.items() if k.startswith("FLAGSMITH_")}}
    if not env.get("FLAGSMITH_ENVIRONMENT_KEY"):
        print("Set FLAGSMITH_ENVIRONMENT_KEY (and FLAGSMITH_API_URL for a self-hosted Flagsmith) first.")
        return 1

    base = "https://sim.stilltyping.test"
    settings = Settings(
        base_url=base, ig_app_id="sim", ig_app_secret=SECRET, ig_config_id="sim", webhook_verify_token="sim",
        session_secret="sim", token_encryption_key=Fernet.generate_key().decode(),
        database_url=f"sqlite:///{Path(tempfile.mkdtemp()) / 'sim.db'}",
        flagsmith_environment_key=env["FLAGSMITH_ENVIRONMENT_KEY"], flagsmith_api_url=env.get("FLAGSMITH_API_URL", ""),
    )
    app = create_app(settings, ig=FakeInstagram(base), run_background_jobs=False)
    rng = random.Random(f"{args.seed}-{args.scenario}")
    with TestClient(app, base_url=base) as client:
        ctx = app.state.ctx
        with ctx.sessions() as db:
            for c in range(args.creators):
                acc = Account(ig_user_id=f"sim-creator-{c}", username=f"sim_creator_{c}", plan="free",
                              access_token_encrypted=ctx.cipher.encrypt("sim"), webhook_subscribed=True,
                              token_expires_at=datetime.now(UTC) + timedelta(days=60))
                db.add(acc)
                db.add(Rule(ig_user_id=acc.ig_user_id, name="Guide", media_id=None, match_type="contains", keywords=["link"],
                            dm_message="Here's the guide 👉 https://example.com/guide", track_links=True))
            db.commit()

        ledger = {arm: {"footer_clicks": 0, "creator_clicks": 0} for arm in ("control", "variant")}
        for c in range(args.creators):
            for f in range(args.followers):
                user = f"sim_follower_{c}_{f}"
                comment_id = f"sim-{args.scenario}-{c}-{f}"
                body = json.dumps({"object": "instagram", "entry": [{"id": f"sim-creator-{c}", "time": 1, "changes": [
                    {"field": "comments", "value": {"id": comment_id, "text": "link please",
                                                    "from": {"id": f"sim-id-{c}-{f}", "username": user},
                                                    "media": {"id": "reel1", "media_product_type": "REELS"}}}]}]}).encode()
                sig = "sha256=" + hmac.new(SECRET.encode(), body, hashlib.sha256).hexdigest()
                client.post("/webhook", content=body, headers={"x-hub-signature-256": sig, "content-type": "application/json"})
                with ctx.sessions() as db:
                    act = db.scalar(select(Activity).where(Activity.comment_id == comment_id))
                    links = db.scalars(select(TrackedLink).where(TrackedLink.comment_id == comment_id)).all()
                if act is None or act.status != "sent":
                    continue
                arm = "control" if act.footer_text == BRANDING_FOOTER else "variant"
                for link in links:
                    p = sc[arm] if link.kind == "footer" else sc["creator"]
                    if rng.random() < p:
                        client.get(f"/r/{link.code}", follow_redirects=False)
                        ledger[arm]["footer_clicks" if link.kind == "footer" else "creator_clicks"] += 1

        # Results, from StillTyping's own records
        with ctx.sessions() as db:
            sent = db.scalars(select(Activity).where(Activity.status == "sent")).all()
            links = db.scalars(select(TrackedLink)).all()
        by_comment = {a.comment_id: ("control" if a.footer_text == BRANDING_FOOTER else "variant") for a in sent}
        texts = {}
        stats = {arm: {"dms": 0, "footer_clicks": 0, "creator_clicks": 0} for arm in ("control", "variant")}
        for a in sent:
            arm = by_comment[a.comment_id]
            stats[arm]["dms"] += 1
            texts[arm] = a.footer_text
        for link in links:
            arm = by_comment.get(link.comment_id)
            if arm and link.clicks:
                stats[arm]["footer_clicks" if link.kind == "footer" else "creator_clicks"] += 1
        flags_used = ctx.flags.mode

    ca, va = stats["control"], stats["variant"]
    win = beta_chance_to_win(ca["footer_clicks"], ca["dms"], va["footer_clicks"], va["dms"], rng)
    lift, lo, hi = lift_interval(ca["footer_clicks"], ca["dms"], va["footer_clicks"], va["dms"])
    g_win = beta_chance_to_win(ca["creator_clicks"], ca["dms"], va["creator_clicks"], va["dms"], rng)
    if win >= 0.95 and g_win >= 0.05:
        decision = "ship the variant"
    elif win <= 0.05:
        decision = "keep control"
    else:
        decision = "inconclusive: keep control"
    result = {
        "scenario": args.scenario, "label": sc["label"], "seed": args.seed, "flagsmith": flags_used,
        "planted_click_rates": {"control": sc["control"], "variant": sc["variant"], "creator_link": sc["creator"]},
        "arms": {arm: {**stats[arm], "footer_text": texts.get(arm),
                       "footer_click_rate": round(stats[arm]["footer_clicks"] / max(1, stats[arm]["dms"]), 4),
                       "creator_click_rate": round(stats[arm]["creator_clicks"] / max(1, stats[arm]["dms"]), 4)}
                 for arm in stats},
        "split_share_variant": round(va["dms"] / max(1, ca["dms"] + va["dms"]), 4),
        "lift": None if lift is None else round(lift, 4),
        "lift_95": None if lo is None else [round(lo, 4), round(hi, 4)],
        "chance_variant_beats_control": round(win, 4),
        "guardrail_chance_variant_beats_control": round(g_win, 4),
        "decision": decision,
        # Every click the simulator made is in StillTyping's records, in the right arm
        "ledger_matches_records": all(ledger[a][k] == stats[a][k] for a in ledger for k in ledger[a]),
        "rule_check": rule_check(min(ca["dms"], va["dms"]), sc, rng),
    }
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{args.scenario}.json").write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
