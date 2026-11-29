"""StillTyping's own four Instagram channels, for demos and recordings (DEMO_DATA=1 in e2e_server.py).

Everything comes from demo_channels.json: real reels and real comments copied from Instagram, nothing made up.
Each channel gets one automation, set up as if it had been running on those reels; every real comment it would
have answered becomes an activity row. Only @stilltyping.ai's three comments really got DMs from the production app.

demo_channels.json is not committed because it holds other people's usernames. Without it the demo server starts
with no channels and these helpers return nothing.
"""

import json
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from html import escape
from pathlib import Path

from app.models import Account, Activity, Rule

DATA_FILE = Path(__file__).with_name("demo_channels.json")


@dataclass
class Channel:
    raw: dict

    @property
    def username(self) -> str:
        return self.raw["username"]

    @property
    def ig_user_id(self) -> str:
        return self.raw["ig_user_id"]

    def profile(self, base_url: str) -> dict:
        return {
            "user_id": self.ig_user_id,
            "username": self.username,
            "name": self.raw["name"],
            "account_type": self.raw["account_type"],
            "profile_picture_url": f"{base_url}/__demo__/avatar/{self.username}.svg",
        }

    def reels(self) -> list[dict]:
        return sorted(self.raw["reels"], key=lambda r: r["posted"], reverse=True)

    def media_list(self, base_url: str) -> list[dict]:
        return [
            {
                "id": r["code"],
                "caption": r["caption"],
                "media_type": "VIDEO",
                "media_product_type": "REELS",
                "thumbnail_url": f"{base_url}/__demo__/media/{r['code']}.svg",
                "permalink": f"https://www.instagram.com/{r.get('owner', self.username)}/reel/{r['code']}/",
                "timestamp": f"{r['posted']}+0000",
            }
            for r in self.reels()
        ]

    def cover_svg(self, code: str) -> str | None:
        reel = next((r for r in self.raw["reels"] if r["code"] == code), None)
        return render_cover(tuple(reel["cover"]), reel["emoji"], tuple(self.raw["colors"])) if reel else None

    def avatar_svg(self) -> str:
        top, bottom = self.raw["colors"]
        if self.raw["avatar"] == "dots":
            inner = (
                '<circle cx="34" cy="60" r="11" fill="#fff"/><circle cx="60" cy="60" r="11" fill="#b9a6f5"/>'
                '<circle cx="86" cy="60" r="11" fill="#6a4ff0"/>'
            )
            return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="60" fill="{top}"/>{inner}</svg>'
        return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
<defs><linearGradient id="a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{top}"/><stop offset="1" stop-color="{bottom}"/></linearGradient></defs>
<circle cx="60" cy="60" r="60" fill="url(#a)"/>
<text x="60" y="62" font-size="42" font-weight="700" fill="#fff" text-anchor="middle" dominant-baseline="middle"
 font-family="'Space Grotesk','Helvetica Neue',Arial,sans-serif">{escape(self.raw['avatar'])}</text></svg>"""


def load() -> list[Channel]:
    if not DATA_FILE.exists():
        return []
    return [Channel(c) for c in json.loads(DATA_FILE.read_text())["channels"]]


def utc(stamp: str) -> datetime:
    return datetime.fromisoformat(stamp).replace(tzinfo=UTC)


def render_cover(title: tuple[str, ...], emoji: str, colors: tuple[str, str]) -> str:
    """A 9:16 reel cover: the channel's colours, a big emoji and the reel's title. Real thumbnails stay on Instagram."""
    top, bottom = colors
    lines = []
    for i, line in enumerate(title):
        size = min(44, int(330 / max(1, len(line)) / 0.66))
        lines.append(f'<text x="180" y="{96 + i * 52}" font-size="{size}">{escape(line)}</text>')
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 640" width="360" height="640">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="{top}"/><stop offset="1" stop-color="{bottom}"/></linearGradient>
<radialGradient id="l" cx="0.5" cy="0.66" r="0.55"><stop offset="0" stop-color="#ffffff" stop-opacity=".28"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>
<filter id="s" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#000" flood-opacity=".5"/></filter>
</defs>
<rect width="360" height="640" fill="url(#g)"/>
<rect width="360" height="640" fill="url(#l)"/>
<text x="180" y="430" font-size="190" text-anchor="middle" dominant-baseline="middle">{emoji}</text>
<g fill="#fff" text-anchor="middle" font-weight="800" letter-spacing="1" filter="url(#s)"
 font-family="'Space Grotesk','Arial Black','Helvetica Neue',Arial,sans-serif">{''.join(lines)}</g>
</svg>"""


def seed(ctx, channels: list[Channel]) -> None:
    """Adds each channel with its automation, and one activity row per real comment it would have answered."""
    base_url = ctx.settings.base_url
    with ctx.sessions() as db:
        for channel in channels:
            if db.get(Account, channel.ig_user_id) is not None:
                continue
            first_reel = min(utc(r["posted"]) for r in channel.raw["reels"])
            profile = channel.profile(base_url)
            db.add(
                Account(
                    ig_user_id=channel.ig_user_id,
                    username=channel.username,
                    name=profile["name"],
                    account_type=profile["account_type"],
                    profile_picture_url=profile["profile_picture_url"],
                    access_token_encrypted=ctx.cipher.encrypt("fake-long-token"),
                    token_expires_at=datetime(2126, 1, 1, tzinfo=UTC),
                    webhook_subscribed=True,
                    plan=channel.raw["plan"],
                    connected_at=first_reel - timedelta(days=1),
                )
            )
            db.flush()
            a = channel.raw["automation"]
            created = first_reel - timedelta(hours=1)
            rule = Rule(
                ig_user_id=channel.ig_user_id,
                name=a["name"],
                media_id=None,
                match_type=a["match_type"],
                keywords=a["keywords"],
                dm_message=a["dm_message"],
                public_reply=a["public_reply"],
                once_per_person=a["once_per_person"],
                track_links=False,
                sent_count=0,
                created_at=created,
                updated_at=created,
            )
            db.add(rule)
            db.flush()

            comments = sorted(
                (utc(when), user, text, reel["code"]) for reel in channel.raw["reels"] for when, user, text in reel["comments"]
            )
            answered: set[str] = set()
            for when, user, text, code in comments:
                skipped = a["once_per_person"] and user in answered
                db.add(
                    Activity(
                        ig_user_id=channel.ig_user_id,
                        rule_id=rule.id,
                        rule_name=rule.name,
                        comment_id=f"{code}-{when:%Y%m%d%H%M%S}-{user}"[:64],
                        media_id=code,
                        commenter_id=f"ig-{user}"[:64],
                        username=user,
                        comment_text=text,
                        status="skipped" if skipped else "sent",
                        error="Already sent this automation's DM to this person" if skipped else None,
                        created_at=when + timedelta(seconds=2),
                    )
                )
                if not skipped:
                    answered.add(user)
                    rule.sent_count += 1
        db.commit()
