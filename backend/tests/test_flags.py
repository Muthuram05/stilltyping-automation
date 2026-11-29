"""Flagsmith flags: kill switch, per-account rollouts, dashboard notice and the DM footer experiment."""

import pytest
from flagsmith.models import DefaultFlag, ExperimentMetadata, Flag

from app import plans
from app.flags import CONTROL, FOOTER_CLICK_EVENT, FeatureFlags
from app.models import TrackedLink
from conftest import IG_USER_ID, make_rule
from test_webhook import activity, dm_route, payload, post_event  # noqa: F401


class FakeFlags:
    def __init__(self, flags: dict):
        self.flags = flags

    def get_flag(self, name):
        return self.flags.get(name) or DefaultFlag(enabled=False, value=None)


class FakeFlagsmith:
    """Stands in for flagsmith.Flagsmith: environment flags, identity flags per identifier, recorded events."""

    def __init__(self):
        self.environment: dict = {}
        self.identities: dict = {}
        self.default_identity: dict = {}
        self.events: list = []
        self.exposures: list = []
        self.traits: dict = {}
        self.fail = False

    def get_environment_flags(self):
        if self.fail:
            raise ConnectionError("Flagsmith is down")
        return FakeFlags(self.environment)

    def get_identity_flags(self, identifier, traits=None):
        if self.fail:
            raise ConnectionError("Flagsmith is down")
        self.traits[identifier] = traits
        return FakeFlags(self.identities.get(identifier, self.default_identity))

    def track_event(self, event, identifier=None, value=None, traits=None, metadata=None):
        self.events.append((event, identifier, metadata))

    def track_exposure_event(self, feature_name, identifier=None, value=None, traits=None, metadata=None):
        self.exposures.append((feature_name, identifier, value, metadata))

    def close(self):
        pass


def flag(name, enabled=True, value=None, variant=None, experiment=None):
    return Flag(enabled=enabled, value=value, feature_id=1, feature_name=name, variant=variant, experiment=experiment)


@pytest.fixture
def flagsmith(ctx):
    fake = FakeFlagsmith()
    ctx.flags = FeatureFlags(ctx.settings, fake, mode="local")
    return fake


def test_without_a_key_flags_use_the_old_settings(ctx):
    assert ctx.flags.connected is False and ctx.flags.mode == "off"
    assert ctx.flags.dms_paused() is False
    assert ctx.flags.footer_for("sam", None).text == plans.BRANDING_FOOTER


def test_pause_all_dms_from_flagsmith(logged_in, ctx, dm_route, flagsmith):
    make_rule(logged_in)
    flagsmith.environment["pause_all_dms"] = flag("pause_all_dms")
    post_event(logged_in, payload())
    assert dm_route.call_count == 0
    assert activity(ctx)[-1].error == "DMs are paused for everyone by StillTyping"
    flagsmith.environment["pause_all_dms"] = flag("pause_all_dms", enabled=False)
    post_event(logged_in, payload(comment_id="c2"))
    assert dm_route.call_count == 1


def test_account_flags_use_the_account_as_identity(logged_in, ctx, dm_route, flagsmith):
    make_rule(logged_in)
    post_event(logged_in, payload(comment_id="c1", text="lnik pls"))
    assert dm_route.call_count == 0
    flagsmith.identities[IG_USER_ID] = {"smart_match": flag("smart_match")}
    post_event(logged_in, payload(comment_id="c2", text="lnik pls"))
    assert dm_route.call_count == 1
    assert flagsmith.traits[IG_USER_ID]["username"] == "creator"
    assert flagsmith.traits[IG_USER_ID]["plan"] == "business"


def test_dashboard_notice_and_features_in_me(logged_in, flagsmith):
    flagsmith.identities[IG_USER_ID] = {
        "dashboard_notice": flag("dashboard_notice", value="Instagram is slow today: DMs may take a minute."),
        "emoji_keywords": flag("emoji_keywords"),
    }
    me = logged_in.get("/api/me").json()
    assert me["notice"] == "Instagram is slow today: DMs may take a minute."
    assert me["features"]["emoji_keywords"] is True
    flagsmith.identities[IG_USER_ID]["dashboard_notice"] = flag("dashboard_notice", enabled=False, value="old")
    assert logged_in.get("/api/me").json()["notice"] is None


def test_flagsmith_outage_falls_back_to_defaults(logged_in_free, ctx, dm_route, flagsmith):
    make_rule(logged_in_free)
    flagsmith.fail = True
    post_event(logged_in_free, payload())
    assert dm_route.call_count == 1
    assert plans.BRANDING_FOOTER in dm_route.calls[-1].request.content.decode()


def test_footer_experiment_variant_exposure_and_click(logged_in_free, client, ctx, dm_route, flagsmith):
    make_rule(logged_in_free)
    experiment = ExperimentMetadata(id=7, name="DM footer copy", in_experiment=True)
    flagsmith.identities["ig-user:sam"] = {
        "dm_footer_copy": flag("dm_footer_copy", value="Want auto-DMs like this? Free at", variant="b",
                               experiment=experiment),
    }
    post_event(logged_in_free, payload(username="sam"))
    body = dm_route.calls[-1].request.content.decode()
    assert "Want auto-DMs like this? Free at" in body and plans.BRANDING_FOOTER not in body

    row = activity(ctx)[-1]
    assert (row.footer_variant, row.footer_text) == ("b", "Want auto-DMs like this? Free at")
    assert flagsmith.exposures == [("dm_footer_copy", "ig-user:sam", "b", {"experiment_id": 7})]

    with ctx.sessions() as db:
        code = db.query(TrackedLink).filter_by(kind="footer").one().code
    assert client.get(f"/r/{code}", follow_redirects=False).status_code == 302
    client.get(f"/r/{code}", follow_redirects=False)  # a second click is not a second conversion
    assert [(e, who) for e, who, _ in flagsmith.events] == [(FOOTER_CLICK_EVENT, "ig-user:sam")]


def test_footer_without_experiment_is_control_and_sends_no_exposure(logged_in_free, ctx, dm_route, flagsmith):
    make_rule(logged_in_free)
    post_event(logged_in_free, payload(username="ana"))
    assert activity(ctx)[-1].footer_variant == CONTROL
    assert flagsmith.exposures == []


def test_paid_plans_have_no_footer(logged_in, ctx, dm_route, flagsmith):
    make_rule(logged_in)
    post_event(logged_in, payload(username="sam"))
    assert activity(ctx)[-1].footer_variant is None


def test_comment_tester_shows_the_variant(logged_in_free, flagsmith):
    make_rule(logged_in_free)
    flagsmith.identities["ig-user:sam"] = {"dm_footer_copy": flag("dm_footer_copy", value="Try it free:", variant="b")}
    res = logged_in_free.post("/api/rules/test", json={"text": "link", "username": "sam"}).json()
    assert res["footer_variant"] == "b" and res["dm"].endswith(f"Try it free: {plans.BRANDING_URL}")


def test_admin_flags_report(client, logged_in_free, ctx, dm_route, flagsmith):
    ctx.settings = ctx.settings.__class__(**{**ctx.settings.__dict__, "super_admin_ids": frozenset({IG_USER_ID})})
    make_rule(logged_in_free)
    flagsmith.identities["ig-user:sam"] = {"dm_footer_copy": flag("dm_footer_copy", value="Try it free:", variant="b")}
    post_event(logged_in_free, payload(comment_id="c1", username="sam"))
    post_event(logged_in_free, payload(comment_id="c2", username="ana"))
    with ctx.sessions() as db:
        link = db.query(TrackedLink).filter_by(kind="footer", comment_id="c1").one()
    client.get(f"/r/{link.code}", follow_redirects=False)
    flagsmith.environment["pause_all_dms"] = flag("pause_all_dms", enabled=False)

    res = logged_in_free.get("/api/admin/flags").json()
    assert res["connected"] is True and res["mode"] == "local"
    by_name = {f["name"]: f for f in res["flags"]}
    assert by_name["pause_all_dms"]["in_flagsmith"] is True and by_name["pause_all_dms"]["enabled"] is False
    assert by_name["smart_match"]["in_flagsmith"] is False
    variants = {v["variant"]: v for v in res["experiment"]["variants"]}
    assert variants["b"] == {"variant": "b", "text": "Try it free:", "dms": 1, "people": 1, "clicked": 1,
                             "click_rate": 1.0}
    assert variants[CONTROL]["dms"] == 1 and variants[CONTROL]["clicked"] == 0


def test_admin_flags_is_staff_only(logged_in):
    assert logged_in.get("/api/admin/flags").status_code == 403


def test_new_columns_are_added_to_existing_tables(tmp_path):
    from sqlalchemy import create_engine, inspect, text

    from app.database import create_tables

    engine = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE activity (id VARCHAR(36) PRIMARY KEY, status VARCHAR(16))"))
        conn.execute(text("CREATE TABLE accounts (ig_user_id VARCHAR(64) PRIMARY KEY)"))
        conn.execute(text("INSERT INTO accounts (ig_user_id) VALUES ('1')"))
    create_tables(engine)
    assert {"footer_variant", "footer_text", "comment_text"} <= {c["name"] for c in inspect(engine).get_columns("activity")}
    with engine.connect() as conn:  # existing rows get the model's default
        assert conn.execute(text("SELECT plan FROM accounts")).scalar() == "free"


def test_no_exposure_without_a_variant_key(logged_in_free, ctx, dm_route, flagsmith):
    """A variation with no key in Flagsmith: the DM still goes out with that copy, but no exposure is sent, because
    Flagsmith could not match it to a variant (this showed up as "Collecting data" on the results page)."""
    make_rule(logged_in_free)
    experiment = ExperimentMetadata(id=7, name="DM footer copy", in_experiment=True)
    flagsmith.identities["ig-user:sam"] = {
        "dm_footer_copy": flag("dm_footer_copy", value="Want auto-DMs like this? Free at", variant=None, experiment=experiment),
    }
    post_event(logged_in_free, payload(username="sam"))
    assert "Want auto-DMs like this? Free at" in dm_route.calls[-1].request.content.decode()
    assert activity(ctx)[-1].footer_variant == "Want auto-DMs like this? Free at"
    assert flagsmith.exposures == []


def test_exposure_carries_the_variant_key_not_the_copy(logged_in_free, ctx, dm_route, flagsmith):
    make_rule(logged_in_free)
    experiment = ExperimentMetadata(id=7, name="DM footer copy", in_experiment=True)
    flagsmith.identities["ig-user:sam"] = {
        "dm_footer_copy": flag("dm_footer_copy", value="Want auto-DMs like this? Free at", variant="what_you_get",
                               experiment=experiment),
    }
    post_event(logged_in_free, payload(username="sam"))
    assert flagsmith.exposures == [("dm_footer_copy", "ig-user:sam", "what_you_get", {"experiment_id": 7})]
