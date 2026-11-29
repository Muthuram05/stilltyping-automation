# StillTyping backend

The FastAPI service behind [StillTyping](../README.md): Instagram login, the webhook that turns a comment into a DM,
the automations, plans, analytics and super admin APIs, and the Flagsmith integration
([app/flags.py](app/flags.py), explained in the [root README](../README.md#how-stilltyping-uses-flagsmith)).

```
Follower comments "link pls"  →  Instagram  →  POST /webhook (signed)
   → match automation → claim comment in DB (DM once) → POST /{ig-user-id}/messages → activity log
```

## Run locally

```bash
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env                 # fill in, see table below
python -m app                        # http://localhost:8000  (API docs: /api/docs)
```

Then run the dashboard in [../frontend](../frontend) (`npm run dev`, port 5173)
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
| `FRONTEND_DIST` | Optional: path to a built dashboard (`../frontend/dist`), to serve both from this one app |

### Without an Instagram app: the demo server

`tests/e2e_server.py` runs the real app with a local fake of the Instagram API; the dashboard's Playwright tests use
it too. See [Run it locally](../README.md#run-it-locally-no-instagram-app-needed) in the root README.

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
`instagram_manage_messages`. Meta approved them in App Review (submitted 28 Nov 2026; see the root README's
[Status](../README.md#status-live)). Before that, only accounts added as Instagram Testers could log in. Users need a
Business or Creator account.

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
