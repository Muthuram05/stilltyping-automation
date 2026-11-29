import os
from dataclasses import dataclass
from pathlib import Path


# The Facebook Login for Business configuration this app logs in through.
# Not a secret: it travels in the query string of every login URL. Override
# with IG_CONFIG_ID when pointing the backend at a different Meta app.
DEFAULT_IG_CONFIG_ID = "28213409225000127"


class ConfigError(RuntimeError):
    pass


def normalize_database_url(url: str) -> str:
    """Accept the plain postgres:// URLs Supabase/Neon show and pick the psycopg 3 driver."""
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


@dataclass(frozen=True)
class Settings:
    # Public HTTPS URL users and Instagram reach this app on, e.g. https://reeldm.onrender.com
    base_url: str
    # Meta App Dashboard > Instagram > API setup with Instagram login
    ig_app_id: str
    ig_app_secret: str
    # Facebook Login for Business configuration; replaces the scope list.
    # from_env() falls back to DEFAULT_IG_CONFIG_ID when the variable is unset.
    ig_config_id: str
    # Any random string; the same value goes into the webhook config in the Meta dashboard
    webhook_verify_token: str
    # Signs the login cookie
    session_secret: str
    # Fernet key used to encrypt Instagram access tokens at rest
    token_encryption_key: str
    database_url: str
    # Only useful once business_management is granted: without it every edge on a
    # business is refused with (#200), so naming the portfolio buys nothing.
    ig_business_id: str = ""
    # The Instagram account this app manages. Required in practice — see "Finding the
    # account" in the README: the login returns a system-user token, and no edge
    # reachable with Instagram-only permissions leads from it back to the account.
    ig_user_id: str = ""
    graph_version: str = "v23.0"
    # Optional: folder with a built ca-frontend (npm run build) to serve from this same app
    frontend_dist: Path | None = None
    # Emergency stop: REELDM_PAUSE_ALL_DMS=1 stops every DM (e.g. while Meta is rate-limiting us).
    # Takes a redeploy to flip.
    pause_all_dms: bool = False
    # Typo-tolerant keyword matching ("lnik" -> "link") is being rolled out gradually:
    # this share of accounts (0-100) gets it, picked by a hash of the account id.
    smart_match_rollout_percent: int = 0
    # Accounts trying emoji keywords ("🔥" as a trigger) before everyone gets them.
    beta_account_ids: frozenset[str] = frozenset()
    # Plan changes apply at once with no payment, for demos and local development.
    demo_billing: bool = True
    # Instagram accounts of StillTyping staff: they also see /superadmin, the report across every account.
    super_admin_ids: frozenset[str] = frozenset()
    # Flagsmith environment key. A server-side key ("ser.…") evaluates flags in-process from a polled copy of the
    # environment; a client key calls the API for each evaluation. Empty: every flag uses its default (app/flags.py).
    flagsmith_environment_key: str = ""
    # Only for a self-hosted Flagsmith, e.g. https://flagsmith.example.com/api/v1/
    flagsmith_api_url: str = ""
    flagsmith_refresh_seconds: int = 15

    @property
    def redirect_uri(self) -> str:
        return f"{self.base_url}/auth/instagram/callback"

    @property
    def cookie_secure(self) -> bool:
        return self.base_url.startswith("https://")

    @classmethod
    def from_env(cls, env: dict[str, str] | None = None) -> "Settings":
        env = dict(os.environ if env is None else env)
        names = [
            "BASE_URL",
            "IG_APP_ID",
            "IG_APP_SECRET",
            "WEBHOOK_VERIFY_TOKEN",
            "SESSION_SECRET",
            "TOKEN_ENCRYPTION_KEY",
            "DATABASE_URL",
        ]
        missing = [n for n in names if not env.get(n)]
        if missing:
            raise ConfigError(f"Missing environment variables: {', '.join(missing)}. See .env.example.")
        return cls(
            base_url=env["BASE_URL"].rstrip("/"),
            ig_app_id=env["IG_APP_ID"],
            ig_app_secret=env["IG_APP_SECRET"],
            ig_config_id=env.get("IG_CONFIG_ID") or DEFAULT_IG_CONFIG_ID,
            webhook_verify_token=env["WEBHOOK_VERIFY_TOKEN"],
            session_secret=env["SESSION_SECRET"],
            token_encryption_key=env["TOKEN_ENCRYPTION_KEY"],
            database_url=normalize_database_url(env["DATABASE_URL"]),
            ig_business_id=env.get("IG_BUSINESS_ID") or "",
            ig_user_id=env.get("IG_USER_ID") or "",
            graph_version=env.get("IG_GRAPH_VERSION") or "v23.0",
            frontend_dist=Path(env["FRONTEND_DIST"]) if env.get("FRONTEND_DIST") else None,
            pause_all_dms=_env_bool(env.get("REELDM_PAUSE_ALL_DMS")),
            smart_match_rollout_percent=_percent(env.get("SMART_MATCH_ROLLOUT_PERCENT")),
            beta_account_ids=_id_set(env.get("BETA_ACCOUNT_IDS")),
            demo_billing=_env_bool(env.get("DEMO_BILLING"), default=True),
            super_admin_ids=_id_set(env.get("SUPER_ADMIN_IG_USER_IDS")),
            flagsmith_environment_key=(env.get("FLAGSMITH_ENVIRONMENT_KEY") or "").strip(),
            flagsmith_api_url=(env.get("FLAGSMITH_API_URL") or "").strip(),
            flagsmith_refresh_seconds=max(5, int(env.get("FLAGSMITH_REFRESH_SECONDS") or 15)),
        )


def _id_set(value: str | None) -> frozenset[str]:
    return frozenset(i.strip() for i in (value or "").split(",") if i.strip())


def _env_bool(value: str | None, default: bool = False) -> bool:
    if value is None or value.strip() == "":
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _percent(value: str | None) -> int:
    try:
        return max(0, min(100, int(value or 0)))
    except ValueError:
        raise ConfigError(f"SMART_MATCH_ROLLOUT_PERCENT must be a number from 0 to 100, got {value!r}") from None
