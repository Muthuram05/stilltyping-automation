"""The demo server shows StillTyping's real channels, and only what is really on Instagram."""

import pytest
from fastapi.testclient import TestClient

import demo_channels

pytestmark = pytest.mark.skipif(not demo_channels.DATA_FILE.exists(), reason="demo_channels.json is not in git")


@pytest.fixture
def demo(monkeypatch, tmp_path):
    import e2e_server

    monkeypatch.setenv("DEMO_DATA", "1")
    monkeypatch.setenv("E2E_DATABASE_URL", f"sqlite:///{tmp_path / 'demo.db'}")
    with TestClient(e2e_server.build_app(), base_url=e2e_server.BASE_URL) as c:
        yield c


def test_exactly_the_four_channels_are_connected(demo):
    channels = demo_channels.load()
    assert [c.username for c in channels] == ["stilltyping.ai", "ram_vishwa05", "zeenlabs", "curiox.if"]
    # "Log in with Instagram" opens StillTyping's own page, which is the super admin
    start = demo.get("/auth/instagram", follow_redirects=False)
    demo.get(start.headers["location"], follow_redirects=False)
    me = demo.get("/api/me").json()
    assert me["username"] == "stilltyping.ai" and me["is_super_admin"] is True
    report = demo.get("/api/admin/report?days=90").json()
    assert sorted(r["username"] for r in report["channels"]) == sorted(c.username for c in channels)


def test_every_activity_row_is_a_real_comment(demo):
    for channel in demo_channels.load():
        real = {(u, t, r["code"]) for r in channel.raw["reels"] for _, u, t in r["comments"]}
        demo.get(f"/__demo__/login/{channel.username}", follow_redirects=False)
        me = demo.get("/api/me").json()
        assert me["username"] == channel.username and me["is_super_admin"] is (channel.username == "stilltyping.ai")
        rows = demo.get("/api/activity?limit=200").json()
        assert {(a["username"], a["comment_text"], a["media_id"]) for a in rows} == real
        assert [m["id"] for m in demo.get("/api/media").json()] == [r["code"] for r in channel.reels()]


def test_only_stilltyping_sees_the_report(demo):
    demo.get("/__demo__/login/zeenlabs", follow_redirects=False)
    assert demo.get("/api/admin/report").status_code == 403
    assert demo.get("/__demo__/login/nobody", follow_redirects=False).status_code == 404


def test_covers_and_avatars_are_served(demo):
    for channel in demo_channels.load():
        assert demo.get(f"/__demo__/avatar/{channel.username}.svg").headers["content-type"].startswith("image/svg")
        for reel in channel.raw["reels"]:
            assert demo.get(f"/__demo__/media/{reel['code']}.svg").status_code == 200
