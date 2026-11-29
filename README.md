# StillTyping: Instagram comment-to-DM automation

When someone comments a keyword like **link** on a creator's reel, StillTyping sends them the creator's DM automatically
through Instagram's Private Replies API, and can reply publicly ("Sent! Check your DMs 📩"). It's built for Indian
creators, coaches and small shops: prices are in rupees, and keywords work in any script, including Tamil and Hindi.

- **Live:** https://automation.stilltyping.in
- **This repo (ca-backend):** the FastAPI service: Instagram login, webhook → DM, plans, analytics, and Flagsmith.
- **Dashboard (ca-frontend):** [admin-stilltyping/ca-frontend](https://github.com/admin-stilltyping/ca-frontend/tree/flagsmith),
  React 19 + TypeScript.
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
review ([docs/app-review.md](docs/app-review.md) records what was submitted). Until Meta approves them, only Instagram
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

All flag logic is in [app/flags.py](app/flags.py). The server uses the Flagsmith Python SDK with a **server-side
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
2. Put it in `.env` as `FLAGSMITH_API_KEY`, then run `python -m scripts.flagsmith_setup`. It creates the five flags (the
   footer flag with a 50/50 split) and, if `FLAGSMITH_ENVIRONMENT_KEY` isn't set yet, a server-side key for the
   Production environment, which it writes to `.env`. Run it again any time: it doesn't touch flags that already exist.
3. In Flagsmith, start an experiment on `dm_footer_copy` with `dm_footer_click` as the metric, and add segments for
   `smart_match` (percentage split) and `emoji_keywords` (beta testers).

Tests for all of it, with a fake Flagsmith client, are in [tests/test_flags.py](tests/test_flags.py).

## Stack

FastAPI · SQLAlchemy 2 · PostgreSQL (Supabase) via psycopg 3 · Flagsmith Python SDK · httpx · pytest

New columns are added to existing tables at startup (`app/database.py`), so a deploy never needs a manual migration.

## Run locally

```bash
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env                 # fill in, see table below
python -m app                        # http://localhost:8000  (API docs: /api/docs)
```

Then run [ca-frontend](https://github.com/admin-stilltyping/ca-frontend/tree/flagsmith) (`npm run dev`, port 5173)
and `ngrok http 5173`. Put the ngrok **https** URL in `BASE_URL` and open that URL in the browser.

| Variable | Value |
| --- | --- |
| `BASE_URL` | Public URL of the **frontend** (ngrok URL locally, https://automation.stilltyping.in in production) |
| `IG_APP_ID`, `IG_APP_SECRET` | Meta app → App settings → Basic |
| `IG_CONFIG_ID` | Meta app → Instagram → API setup with Unified login → Configuration ID |
| `IG_USER_ID` | **Required today**: the Instagram account's id. See *Finding the account*, below |
| `IG_BUSINESS_ID` | Optional; only useful once `business_management` is granted |
| `WEBHOOK_VERIFY_TOKEN` | Any random string; enter the same in Meta's webhook settings |
| `SESSION_SECRET` | `python -c "import secrets; print(secrets.token_hex(32))"` |
| `TOKEN_ENCRYPTION_KEY` | `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` (keep it safe) |
| `DATABASE_URL` | Supabase → **Connect** → **Transaction pooler** URI (port 6543) + `?sslmode=require` |
| `FLAGSMITH_ENVIRONMENT_KEY` | Flagsmith server-side environment key (`ser.…`). Without it every flag uses its default |
| `FLAGSMITH_API_KEY` | Only for `scripts/flagsmith_setup.py`: an Organisation API key. The app itself never uses it |
| `SUPER_ADMIN_IG_USER_IDS` | Comma-separated Instagram account ids that can open `/superadmin` |
| `FRONTEND_DIST` | Optional: path to a built ca-frontend, to serve both from this one app |

### Without an Instagram app: the demo server

`tests/e2e_server.py` runs the real app with Instagram swapped for a local fake, so you can log in, create automations
and see DMs without Meta. The dashboard's Playwright tests use it too. Clone both repos side by side as `backend` and
`frontend`:

```bash
git clone -b flagsmith https://github.com/admin-stilltyping/ca-backend backend
git clone -b flagsmith https://github.com/admin-stilltyping/ca-frontend frontend
cd frontend && npm ci && npm run build && cd ..
cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
E2E_PORT=8770 FRONTEND_DIST=../frontend/dist .venv/bin/python tests/e2e_server.py
```

Open http://127.0.0.1:8770 and choose **Log in with Instagram**. It reads `FLAGSMITH_ENVIRONMENT_KEY` from `.env`, so flags
you change in Flagsmith show up in the demo within 15 seconds.

With `DEMO_DATA=1` it connects StillTyping's four channels with their real reels and comments, copied from Instagram
on 29 Nov 2026, and each channel's automation set up as it would have answered them. Only the three comments on
@stilltyping.ai really got DMs from production during testing. That data lives in `tests/demo_channels.json`, which is
kept out of git because it holds other people's usernames, so a fresh clone starts with no channels.
`/__demo__/login/<username>` opens one channel; @stilltyping.ai is the super admin.

## Finding the account

The login returns a token for a **system user**, not for the Instagram account, so
the account has to be discovered afterwards. On this app none of the usual routes
work, which a live login proved:

```
me/assigned_instagram_accounts       -> {'data': []}
me/accounts                          -> {'data': []}
me/businesses                        -> (#100) Missing Permission
{business}/owned_instagram_accounts  -> (#200) Requires business_management
{business}/client_instagram_accounts -> (#200) Requires business_management
{business}/instagram_accounts        -> (#200) Requires business_management
me  -> {'id': '...', 'name': 'StillTyping System User'}
```

Every business edge wants `business_management`, and the unified-login
configuration cannot request it: its permission list offers only the Instagram and
ads scopes. Granting it needs App Review, as a Tech Provider.

So the account id is configured outright, in `IG_USER_ID`. Meta Business Suite →
Settings → Instagram accounts; the business id is in that page's URL as
`business_id`.

**This makes the deployment single-account.** A second business signing in would
get its own system user, and the same dead ends. Serving other businesses means
App Review for `business_management` — at which point `IG_BUSINESS_ID` starts
working and `IG_USER_ID` can go.

## Deploy on Render

1. Create a free Supabase project and copy its Transaction pooler URI.
2. On Render: **New → Blueprint →** this repo. [`render.yaml`](render.yaml) creates a free Docker web
   service. Fill in the env vars, with `BASE_URL` = your Netlify frontend URL, and `FLAGSMITH_ENVIRONMENT_KEY`.
3. Add a free [UptimeRobot](https://uptimerobot.com) monitor on `https://YOUR-BACKEND.onrender.com/healthz`
   every 5 minutes. This stops Render's free instance from sleeping, which would delay DMs.

## Meta app settings

| Setting | Value |
| --- | --- |
| OAuth redirect URI | `https://FRONTEND_URL/auth/instagram/callback` |
| Webhook callback URL | `https://BACKEND_URL/webhook` (subscribe to the **comments** field) |
| Webhook verify token | `WEBHOOK_VERIFY_TOKEN` |
| Privacy policy URL | `https://FRONTEND_URL/privacy` |
| Data deletion callback | `https://FRONTEND_URL/auth/instagram/data-deletion` |
| Deauthorize callback | `https://FRONTEND_URL/auth/instagram/deauthorize` |

Login uses **Facebook Login for Business** (Unified login): Meta stopped offering
"API setup with Instagram login" to apps created from late October 2026. The
dialog takes a `config_id` instead of a scope list, the token is a system-user
token that never expires, and all calls go to `graph.facebook.com`.

Permissions: `instagram_basic`, `instagram_manage_comments`,
`instagram_manage_messages`. Until **App Review** approves them, only accounts added as
Instagram Testers can log in (see [Status](#status-meta-app-review)). Users need a Business or Creator account.

## Tests

```bash
pytest                                                                                 # SQLite
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/reeldm_test pytest     # real Postgres
```

113 tests cover login, the API, webhook-to-DM, de-duplication, matching (including Tamil and Hindi keywords), plans and
limits, tracked links, analytics, the super admin report, every Flagsmith flag and the footer experiment (with a fake
Flagsmith client, including a Flagsmith outage), schema upgrades, encryption, signatures and maintenance jobs.

## Layout

```
app/
  main.py        app factory, /healthz, optional static frontend
  config.py      settings from env
  flags.py       Flagsmith: flags, identities, the footer experiment, events
  models.py      accounts, rules, processed_comments, activity, tracked_links
  database.py    engine, tables, and new columns for existing tables
  instagram.py   Instagram Graph API client
  services.py    comment → DM, login, token refresh, cleanup
  matcher.py     keyword matching
  plans.py       Free / Pro / Business, limits and usage
  links.py       tracked links in DMs
  security.py    token encryption, webhook signatures, signed_request
  routes/        auth, api, billing, insights, admin, links (/r), webhook
scripts/
  flagsmith_setup.py   creates the flags in a Flagsmith project
tests/           pytest suite, fake Instagram, demo server
```
