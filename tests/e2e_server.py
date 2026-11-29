"""Starts the real app with a fake Instagram, for the Playwright tests in frontend/e2e and for demos.

    python tests/e2e_server.py   (serves on http://127.0.0.1:8765)

    FLAGSMITH_ENVIRONMENT_KEY (or the same line in backend/.env) connects the demo to a real Flagsmith environment;
                  only the FLAGSMITH_* lines of .env are read here.

    DEMO_DATA=1   StillTyping's own four Instagram channels with their real reels and real comments
                  (tests/demo_channels.py). "Log in with Instagram" opens @stilltyping.ai, which is also the
                  super admin (/superadmin). Open another channel at /__demo__/login/<username>.

Never use this in production: anyone can "log in" here.
"""

import os
import sys
import tempfile
from pathlib import Path

import uvicorn
from cryptography.fernet import Fernet
from dotenv import dotenv_values

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402
from fake_instagram import FakeInstagram  # noqa: E402
from fastapi import Request, Response  # noqa: E402
from fastapi.responses import RedirectResponse  # noqa: E402

PORT = int(os.environ.get("E2E_PORT", "8765"))
BASE_URL = f"http://127.0.0.1:{PORT}"
WEBHOOK_SECRET = "e2e-app-secret"


def flagsmith_env() -> dict[str, str]:
    """FLAGSMITH_* from the environment, else from backend/.env. Nothing else in .env is used by the demo."""
    file_values = dotenv_values(Path(__file__).resolve().parents[1] / ".env")
    names = ("FLAGSMITH_ENVIRONMENT_KEY", "FLAGSMITH_API_URL")
    return {n: (os.environ.get(n) or file_values.get(n) or "").strip() for n in names}


def build_app():
    demo = os.environ.get("DEMO_DATA") == "1"
    channels = []
    if demo:
        import demo_channels

        channels = demo_channels.load()

    db_file = Path(tempfile.mkdtemp()) / "e2e.db"
    settings = Settings(
        base_url=BASE_URL,
        ig_app_id="e2e-app",
        ig_app_secret=WEBHOOK_SECRET,
        ig_config_id="config-id",
        webhook_verify_token="e2e-verify",
        session_secret="e2e-session",
        token_encryption_key=Fernet.generate_key().decode(),
        database_url=os.environ.get("E2E_DATABASE_URL") or f"sqlite:///{db_file}",
        frontend_dist=Path(os.environ["FRONTEND_DIST"]) if os.environ.get("FRONTEND_DIST") else None,
        # StillTyping's own page sees every channel's report
        super_admin_ids=frozenset(c.ig_user_id for c in channels[:1]),
        flagsmith_environment_key=flagsmith_env()["FLAGSMITH_ENVIRONMENT_KEY"],
        flagsmith_api_url=flagsmith_env()["FLAGSMITH_API_URL"],
    )
    if channels:
        fake = FakeInstagram(
            BASE_URL,
            profile=channels[0].profile(BASE_URL),
            media_by_account={c.ig_user_id: c.media_list(BASE_URL) for c in channels},
        )
    else:
        fake = FakeInstagram(BASE_URL)
    app = create_app(settings, ig=fake, run_background_jobs=False)
    first_extra_route = len(app.router.routes)

    if channels:
        from app.database import create_tables

        create_tables(app.state.ctx.sessions.kw["bind"])
        demo_channels.seed(app.state.ctx, channels)
        by_username = {c.username: c for c in channels}

        def svg(body: str | None) -> Response:
            if body is None:
                return Response(status_code=404)
            return Response(body, media_type="image/svg+xml", headers={"cache-control": "max-age=3600"})

        @app.get("/__demo__/media/{code}.svg")
        def demo_cover(code: str):
            return svg(next((s for c in channels if (s := c.cover_svg(code))), None))

        @app.get("/__demo__/avatar/{username}.svg")
        def demo_avatar(username: str):
            channel = by_username.get(username)
            return svg(channel.avatar_svg() if channel else None)

        @app.get("/__demo__/login/{username}")
        def demo_login(username: str, request: Request):
            """Opens one of the channels without Instagram, for recordings."""
            channel = by_username.get(username)
            if channel is None:
                return Response(status_code=404)
            request.session.clear()
            request.session["ig_user_id"] = channel.ig_user_id
            return RedirectResponse("/", status_code=303)

    # Test-only peek at what would have been sent to Instagram
    @app.get("/__fake__/sent")
    def sent():
        return {"dms": fake.sent_dms, "public_replies": fake.public_replies}

    # Routes are matched in order; move ours ahead of the SPA catch-all
    extra = app.router.routes[first_extra_route:]
    del app.router.routes[first_extra_route:]
    app.router.routes[0:0] = extra
    return app


if __name__ == "__main__":
    uvicorn.run(build_app(), host="127.0.0.1", port=PORT, log_level="warning")
