"""Feature flags and the DM footer experiment, served by Flagsmith (https://flagsmith.com).

Flags, created in Flagsmith by `python -m scripts.flagsmith_setup`:

    pause_all_dms     Kill switch for the whole service, e.g. while Meta is rate-limiting us. Flipped in Flagsmith,
                      no redeploy. Evaluated for the environment.
    smart_match       Typo-tolerant keywords ("lnik" -> "link"). Per account: roll it out with a percentage-split
                      segment.
    emoji_keywords    Emoji triggers ("🔥"). Per account: turn it on for a beta segment.
    dashboard_notice  Remote config: when enabled, its value is shown as a banner on every dashboard page.
    dm_footer_copy    Multivariate experiment on the footer added to Free-plan DMs. Evaluated for the commenter who
                      receives the DM, so each person always sees the same copy. Exposure is sent once the DM is
                      out; a click on the footer link is the conversion event.

Account flags use the Instagram account id as the Flagsmith identity, with plan, account_type and username as
traits, so segments can target e.g. "plan = business".

Without FLAGSMITH_ENVIRONMENT_KEY, or when Flagsmith can't be reached, every flag falls back to the setting it
replaced (REELDM_PAUSE_ALL_DMS, SMART_MATCH_ROLLOUT_PERCENT, BETA_ACCOUNT_IDS) and the footer keeps its default copy.
A Flagsmith outage never stops DMs.
"""

import hashlib
import logging
from dataclasses import dataclass
from typing import Any, Protocol

from .config import Settings
from .plans import BRANDING_FOOTER

log = logging.getLogger("reeldm.flags")

PAUSE_ALL_DMS = "pause_all_dms"
SMART_MATCH = "smart_match"
EMOJI_KEYWORDS = "emoji_keywords"
DASHBOARD_NOTICE = "dashboard_notice"
FOOTER_EXPERIMENT = "dm_footer_copy"

FOOTER_CLICK_EVENT = "dm_footer_click"
LINK_CLICK_EVENT = "dm_link_click"
CONTROL = "control"
MAX_FOOTER_LENGTH = 120
MAX_NOTICE_LENGTH = 280


@dataclass(frozen=True)
class FlagSpec:
    name: str
    title: str
    description: str
    # "switch": on/off; "value": remote config text; "experiment": multivariate, one variant per identity
    kind: str
    # Who it is evaluated for
    scope: str


FLAGS = [
    FlagSpec(PAUSE_ALL_DMS, "Pause all DMs", "Kill switch: every comment is logged as skipped, no DM is sent.",
             "switch", "environment"),
    FlagSpec(SMART_MATCH, "Typo-tolerant keywords", '"lnik" still matches "link". Roll out by percentage.',
             "switch", "account"),
    FlagSpec(EMOJI_KEYWORDS, "Emoji keywords", 'An emoji such as "🔥" can be a trigger. Beta accounts only.',
             "switch", "account"),
    FlagSpec(DASHBOARD_NOTICE, "Dashboard notice", "Banner text shown on every dashboard page while enabled.",
             "value", "account"),
    FlagSpec(FOOTER_EXPERIMENT, "DM footer copy", "A/B test of the footer on Free-plan DMs. Conversion: footer click.",
             "experiment", "commenter"),
]


class FlagsmithClient(Protocol):
    """The part of flagsmith.Flagsmith this app uses; tests pass a fake."""

    def get_environment_flags(self) -> Any: ...
    def get_identity_flags(self, identifier: str, traits: dict | None = None) -> Any: ...
    def track_event(self, event: str, identifier: str | None = None, value: Any = None,
                    traits: dict | None = None, metadata: dict | None = None) -> None: ...
    def track_exposure_event(self, feature_name: str, identifier: str | None = None, value: Any = None,
                             traits: dict | None = None, metadata: dict | None = None) -> None: ...
    def close(self) -> None: ...


@dataclass(frozen=True)
class AccountFlags:
    smart_match: bool
    emoji_keywords: bool
    notice: str | None


@dataclass(frozen=True)
class FooterCopy:
    text: str
    # A readable label for StillTyping's own records: Flagsmith's variant key, "control", or the copy itself
    variant: str
    identity: str
    experiment_id: int | None = None
    # Flagsmith's own variant key, the only value an exposure may carry. None when the variation has no key in
    # Flagsmith: then no exposure is sent, because Flagsmith could not match it to a variant.
    variant_key: str | None = None


def in_rollout(account_id: str, percent: int, feature: str = "smart_match") -> bool:
    """Stable percentage rollout: the same account always lands in the same bucket (0-99)."""
    if percent <= 0:
        return False
    if percent >= 100:
        return True
    digest = hashlib.sha256(f"{feature}:{account_id}".encode()).hexdigest()
    return int(digest[:8], 16) % 100 < percent


def commenter_identity(username: str | None, commenter_id: str | None) -> str:
    """The Flagsmith identity of the person receiving a DM. The username is what the dry-run tester knows too."""
    if username:
        return f"ig-user:{username.lower()}"
    return f"ig-id:{commenter_id or 'unknown'}"


def _flag(flags: Any, name: str) -> Any | None:
    """The Flagsmith flag, or None when Flagsmith doesn't have it (the default handler answered)."""
    try:
        flag = flags.get_flag(name)
    except Exception:  # FlagsmithFeatureDoesNotExistError when no default handler is set
        return None
    return None if getattr(flag, "is_default", False) else flag


def _text(value: Any, limit: int) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text[:limit] if text else None


class FeatureFlags:
    def __init__(self, settings: Settings, client: FlagsmithClient | None = None, *, mode: str | None = None):
        self.settings = settings
        self.client = client
        # "local": the environment document is polled and flags are evaluated in-process (server-side key);
        # "remote": each evaluation is an API call; "off": no Flagsmith key, defaults only
        self.mode = mode or ("remote" if client else "off")
        self._warned_missing_key = False

    @classmethod
    def from_settings(cls, settings: Settings) -> "FeatureFlags":
        key = settings.flagsmith_environment_key
        if not key:
            return cls(settings)
        from flagsmith import Flagsmith
        from flagsmith.models import DefaultFlag

        local = key.startswith("ser.")
        client = Flagsmith(
            environment_key=key,
            api_url=settings.flagsmith_api_url or None,
            enable_local_evaluation=local,
            environment_refresh_interval_seconds=settings.flagsmith_refresh_seconds,
            request_timeout_seconds=3,
            enable_analytics=True,
            enable_events=True,
            # Marks "Flagsmith doesn't have this flag": we then use the setting it replaced
            default_flag_handler=lambda _name: DefaultFlag(enabled=False, value=None),
        )
        return cls(settings, client, mode="local" if local else "remote")

    @property
    def connected(self) -> bool:
        return self.client is not None

    # ---------- evaluation ----------

    def _environment(self) -> Any | None:
        if not self.client:
            return None
        try:
            return self.client.get_environment_flags()
        except Exception as exc:
            log.warning("Flagsmith environment flags unavailable, using defaults: %s", exc)
            return None

    def _identity(self, identifier: str, traits: dict) -> Any | None:
        if not self.client:
            return None
        try:
            return self.client.get_identity_flags(identifier, traits)
        except Exception as exc:
            log.warning("Flagsmith flags for %s unavailable, using defaults: %s", identifier, exc)
            return None

    def dms_paused(self) -> bool:
        if self.settings.pause_all_dms:  # the env switch still works as a hard override
            return True
        flag = _flag(self._environment(), PAUSE_ALL_DMS) if self.client else None
        return bool(flag and flag.enabled)

    def for_account(self, account: Any) -> AccountFlags:
        ig_user_id = account.ig_user_id
        flags = self._identity(
            ig_user_id,
            {
                "username": account.username or "",
                "plan": account.plan or "free",
                "account_type": account.account_type or "",
            },
        )
        smart = _flag(flags, SMART_MATCH) if flags else None
        emoji = _flag(flags, EMOJI_KEYWORDS) if flags else None
        notice = _flag(flags, DASHBOARD_NOTICE) if flags else None
        return AccountFlags(
            smart_match=smart.enabled if smart else in_rollout(ig_user_id, self.settings.smart_match_rollout_percent),
            emoji_keywords=emoji.enabled if emoji else ig_user_id in self.settings.beta_account_ids,
            notice=_text(notice.value, MAX_NOTICE_LENGTH) if notice and notice.enabled else None,
        )

    def footer_for(self, username: str | None, commenter_id: str | None) -> FooterCopy:
        """The footer copy this commenter gets. Sends nothing: call exposed() once the DM is out."""
        identity = commenter_identity(username, commenter_id)
        flags = self._identity(identity, {})
        flag = _flag(flags, FOOTER_EXPERIMENT) if flags else None
        text = _text(flag.value, MAX_FOOTER_LENGTH) if flag and flag.enabled else None
        if not text:
            return FooterCopy(BRANDING_FOOTER, CONTROL, identity)
        experiment = getattr(flag, "experiment", None)
        in_experiment = bool(experiment and experiment.in_experiment)
        variant_key = getattr(flag, "variant", None)
        label = variant_key or (CONTROL if text == BRANDING_FOOTER else text[:64])
        return FooterCopy(text, label, identity, experiment.id if in_experiment else None, variant_key)

    # ---------- events (experiment analytics) ----------

    def exposed(self, footer: FooterCopy) -> None:
        """The DM with this footer reached the commenter. Sent only for identities enrolled in an experiment, and only
        with Flagsmith's variant key: an exposure carrying anything else can't be matched to a variant in Flagsmith's
        results (the SDK's get_experiment_flag skips it the same way)."""
        if not self.client or footer.experiment_id is None:
            return
        if not footer.variant_key:
            if not self._warned_missing_key:
                log.warning("%s has a variation without a key in Flagsmith; exposures are not sent until it has one "
                            "(python -m scripts.flagsmith_experiment setup adds it)", FOOTER_EXPERIMENT)
                self._warned_missing_key = True
            return
        try:
            self.client.track_exposure_event(
                feature_name=FOOTER_EXPERIMENT,
                identifier=footer.identity,
                value=footer.variant_key,
                metadata={"experiment_id": footer.experiment_id},
            )
        except Exception as exc:
            log.warning("Flagsmith exposure event not sent: %s", exc)

    def track(self, event: str, identity: str, metadata: dict | None = None) -> None:
        if not self.client:
            return
        try:
            self.client.track_event(event, identifier=identity, metadata=metadata)
        except Exception as exc:
            log.warning("Flagsmith event %s not sent: %s", event, exc)

    # ---------- reporting ----------

    def overview(self) -> list[dict]:
        """Each flag's environment-level state, for the super admin page."""
        flags = self._environment()
        rows = []
        for spec in FLAGS:
            flag = _flag(flags, spec.name) if flags else None
            rows.append(
                {
                    "name": spec.name,
                    "title": spec.title,
                    "description": spec.description,
                    "kind": spec.kind,
                    "scope": spec.scope,
                    "in_flagsmith": flag is not None,
                    "enabled": bool(flag.enabled) if flag else None,
                    "value": _text(flag.value, MAX_NOTICE_LENGTH) if flag else None,
                }
            )
        return rows

    def close(self) -> None:
        if self.client:
            try:
                self.client.close()  # flushes buffered events
            except Exception as exc:
                log.warning("Flagsmith client did not close cleanly: %s", exc)
