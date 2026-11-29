# StillTyping: Instagram comment-to-DM automation

When someone comments a keyword like **link** on a creator's reel, StillTyping sends them the creator's DM automatically
through Instagram's Private Replies API, and can reply publicly ("Sent! Check your DMs 📩"). It's built for Indian
creators, coaches and small shops: prices are in rupees, and keywords work in any script, including Tamil and Hindi.

- **Live:** https://automation.stilltyping.in
- **[backend/](backend):** the FastAPI service: Instagram login, webhook → DM, plans, analytics, and Flagsmith.
- **[frontend/](frontend):** the React 19 + TypeScript home page and dashboard.
- **Feature flags and experiments:** [Flagsmith](https://flagsmith.com). See [How StillTyping uses Flagsmith](#how-stilltyping-uses-flagsmith).

Built for the Flagsmith **Toggle Wars** hackathon, Track 01 (*Test Something Real*). See [HACKATHON.md](HACKATHON.md).

```
Follower comments "link pls"  →  Instagram  →  POST /webhook (signed)
   → match automation (Flagsmith: smart_match, emoji_keywords) → kill switch? (Flagsmith: pause_all_dms)
   → claim comment in DB (DM once) → Free plan: footer copy from the Flagsmith experiment (dm_footer_copy)
   → POST /{ig-user-id}/messages → exposure event → activity log
Follower taps the footer link  →  GET /r/<code>  →  click counted + conversion event (dm_footer_click) → stilltyping.in
```

## Status: Meta App Review

The Instagram permissions this app needs (`instagram_basic`, `instagram_manage_comments`,
`instagram_manage_messages`, `public_profile`) were submitted for Meta App Review on 11 Nov 2026 and are still in
review ([backend/docs/app-review.md](backend/docs/app-review.md) records what was submitted). Until Meta approves them, only Instagram
accounts added to the app with the **Instagram Tester** role can log in, so new creators can't sign up yet.

StillTyping's own four channels are tester accounts and are connected today: @stilltyping.ai, @ram_vishwa05,
@zeenlabs and @curiox.if. The demo recording runs the same code against a local fake of the Instagram API (below),
because DMs to people outside the tester list are blocked until the review is approved.

## What's in it

- **Instagram login** (Facebook Login for Business). Tokens are encrypted at rest and refreshed automatically.
- **Automations:** keyword or "any comment" triggers, one reel or all reels, a DM with `{username}`, rotating public
  replies, "skip comments that contain…", "only once per person", end dates, duplicate, and a dry-run comment tester.
- **Webhook** `/webhook`: verifies Meta's signature and sends each matching comment exactly one DM.
- **Plans:** Free (₹0, 1 automation, 100 DMs a month, StillTyping footer on DMs), Pro (₹499, 10 automations, 2,500 DMs),
  Business (₹1,499, unlimited automations, 25,000 DMs, CSV export). Yearly is ten times the monthly price.
- **Tracked links** (`/r/<code>`): clicks and click rate per automation.
- **Analytics:** DMs and clicks per day, when followers comment (by hour, Indian time), and which keywords triggered DMs.
- **Contacts:** everyone who commented a keyword, with their comments, DMs and clicks.
- **Super admin** (`/superadmin`, StillTyping staff only): one report across every connected channel, plus every
  Flagsmith flag's live state and the footer experiment's results.
- **Meta callbacks:** data deletion and deauthorize.
- **Maintenance:** token refresh and cleanup of old rows.

## How StillTyping uses Flagsmith

All flag logic is in [backend/app/flags.py](backend/app/flags.py). The server uses the Flagsmith Python SDK with a **server-side
environment key**, so flags are evaluated in-process from a copy of the environment refreshed every 15 seconds: a
webhook never waits on a network call to Flagsmith. If Flagsmith can't be reached, every flag falls back to a safe
default, and DMs keep going out.

| Flag | Type | Evaluated for | What it does |
| --- | --- | --- | --- |
| `pause_all_dms` | Switch | The whole service | Kill switch. While it's on, every comment is logged as skipped and no DM is sent, e.g. while Meta is rate-limiting us. It used to be an env var that needed a redeploy. |
| `smart_match` | Switch | Each Instagram account | Typo-tolerant keywords ("lnik" still matches "link"). Rolled out with a percentage-split segment instead of a hand-made hash bucket. |
| `emoji_keywords` | Switch | Each Instagram account | Emoji triggers ("🔥"). On for a beta segment, e.g. trait `plan = business` or a list of usernames. |
| `dashboard_notice` | Remote config | Each Instagram account | Text shown as a banner on every dashboard page while enabled, e.g. "Instagram is slow today". |
| `dm_footer_copy` | Multivariate experiment | Each commenter | Which footer Free-plan DMs end with. This is the Track 01 A/B test. |

**Identities and traits.** Account flags use the Instagram account id as the identity, with `username`, `plan` and
`account_type` as traits, so segments can target any of them. The footer experiment uses the commenter (`ig-user:<username>`),
so one person always sees the same footer, whichever creator's reel they comment on.

**The footer experiment (`dm_footer_copy`).**

- **Question:** which footer makes more followers tap through to StillTyping?
- **Control:** `⚡ Sent with StillTyping`. **Variant:** `Want auto-DMs like this? Try StillTyping free 👉`.
- **Exposure:** sent with `track_exposure_event` only after Instagram accepts the DM, never for a dry run or a failed send.
- **Conversion:** `dm_footer_click`, sent from the `/r/<code>` redirect on the first click of a footer link. Clicks on the
  creator's own links send `dm_link_click`, the guardrail: the footer mustn't take clicks away from the creator.
- **Results:** the experiment's results page in Flagsmith, and the "DM footer experiment" table on `/superadmin`, which
  counts DMs, people and clicks per variant from StillTyping's own records.
- Paid plans send no footer, so they're never in the experiment.

**Setting it up.**

1. Create a Flagsmith project, and an **Organisation API key** (Organisation settings → API keys).
2. Put it in `backend/.env` as `FLAGSMITH_API_KEY`, then run `python -m scripts.flagsmith_setup` in `backend/`. It creates the five flags (the
   footer flag with a 50/50 split) and, if `FLAGSMITH_ENVIRONMENT_KEY` isn't set yet, a server-side key for the
   Production environment, which it writes to `backend/.env`. Run it again any time: it doesn't touch flags that already exist.
3. In Flagsmith, start an experiment on `dm_footer_copy` with `dm_footer_click` as the metric, and add segments for
   `smart_match` (percentage split) and `emoji_keywords` (beta testers).

Tests for all of it, with a fake Flagsmith client, are in [backend/tests/test_flags.py](backend/tests/test_flags.py).

## Stack

- **Backend:** FastAPI · SQLAlchemy 2 · PostgreSQL (Supabase) via psycopg 3 · Flagsmith Python SDK · httpx · pytest.
  New columns are added to existing tables at startup (`backend/app/database.py`), so a deploy never needs a manual
  migration.
- **Frontend:** React 19 · TypeScript · Vite · Vitest + Testing Library · Playwright.
- **Hosting:** the backend on Render (Docker), the dashboard on Netlify, which forwards `/api`, `/auth`, `/r` and
  `/webhook` to the backend, so the login cookie is first-party.

## Run it locally (no Instagram app needed)

`backend/tests/e2e_server.py` runs the real app with Instagram's API swapped for a local fake, so you can log in, create
automations and see DMs without Meta:

```bash
cd frontend && npm ci && npm run build && cd ..
cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
E2E_PORT=8770 FRONTEND_DIST=../frontend/dist .venv/bin/python tests/e2e_server.py
```

Open http://127.0.0.1:8770 and choose **Log in with Instagram**. Put `FLAGSMITH_ENVIRONMENT_KEY` in `backend/.env` and the
demo reads your Flagsmith flags too; changes show up within 15 seconds.

With `DEMO_DATA=1` it connects StillTyping's four channels with their real reels and comments, copied from Instagram on
29 Nov 2026, and each channel's automation set up as it would have answered them. Only the three comments on
@stilltyping.ai really got DMs from production during testing. That data lives in `backend/tests/demo_channels.json`,
which is kept out of git because it holds other people's usernames, so a fresh clone starts with no channels.
`/__demo__/login/<username>` opens one channel; @stilltyping.ai is the super admin.

To run against the real Instagram API (a Meta app, ngrok, Supabase), see [backend/README.md](backend/README.md) and
[frontend/README.md](frontend/README.md).

## Tests

```bash
cd backend && .venv/bin/python -m pytest         # 113 tests: API, webhook → DM, plans, analytics, every Flagsmith flag
cd frontend && npx tsc -b && npx vitest run      # 59 component tests
cd frontend && npx playwright test               # 18 end-to-end tests: real backend + browser, desktop and mobile
```

CI ([.github/workflows/test.yml](.github/workflows/test.yml)) runs the backend tests on SQLite and PostgreSQL, the
component tests, and the end-to-end tests on every push and pull request.

## Repository layout

```
backend/
  app/flags.py              Flagsmith: flags, identities, the footer experiment, events
  app/services.py           comment → DM (kill switch, matching, footer variant, exposure)
  app/routes/links.py       /r/<code>: click tracking and the conversion event
  app/routes/admin.py       /api/admin/report and /api/admin/flags for /superadmin
  scripts/flagsmith_setup.py  creates the flags in a Flagsmith project
  tests/                    pytest suite, fake Instagram, demo server
frontend/
  src/pages/SuperAdminPage.tsx  every channel, every flag, the experiment's results
  src/components/AppShell.tsx   sidebar and banners, including the Flagsmith notice
  src/components/CommentTester.tsx  dry run, shows the commenter's footer variant
  e2e/                      Playwright tests
HACKATHON.md                the Toggle Wars entry: the experiment and what moved to Flagsmith
```

The two folders keep the full history of the original
[ca-backend](https://github.com/admin-stilltyping/ca-backend) and
[ca-frontend](https://github.com/admin-stilltyping/ca-frontend) repositories.

