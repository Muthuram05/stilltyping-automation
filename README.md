# StillTyping: Instagram comment-to-DM automation

When someone comments a keyword like **link** on a creator's reel, StillTyping sends them the creator's DM automatically
through Instagram's Private Replies API, and can reply publicly ("Sent! Check your DMs 📩"). It's built for Indian
creators, coaches and small shops: prices are in rupees, and keywords work in any script, including Tamil and Hindi.

- **Live:** https://automation.stilltyping.in
- **[backend/](backend):** the FastAPI service: Instagram login, webhook → DM, plans, analytics, and Flagsmith.
- **[frontend/](frontend):** the React 19 + TypeScript home page and dashboard.
- **Feature flags and experiments:** [Flagsmith](https://flagsmith.com). See [How StillTyping uses Flagsmith](#how-stilltyping-uses-flagsmith).

Built for the Flagsmith **Toggle Wars** hackathon, Track 01 (*Test Something Real*). See [HACKATHON.md](HACKATHON.md).

**Demo video (1:29):** https://youtu.be/_6UqpRMDgRo (also in
[docs/demo/](docs/demo/StillTyping-Flagsmith-demo.mp4)) ·
**Experiment plan:** [EXPERIMENT.md](EXPERIMENT.md) · **Hypothesis:** [below](#hypothesis) · **Results:** [below](#results) ·
**Licence:** [MIT](LICENSE)

[![Watch the 89-second demo on YouTube](https://img.youtube.com/vi/_6UqpRMDgRo/maxresdefault.jpg)](https://youtu.be/_6UqpRMDgRo)

![StillTyping's home page: a comment turning into a DM](docs/screenshots/home.png)

```
Follower comments "link pls"  →  Instagram  →  POST /webhook (signed)
   → match automation (Flagsmith: smart_match, emoji_keywords) → kill switch? (Flagsmith: pause_all_dms)
   → claim comment in DB (DM once) → Free plan: footer copy from the Flagsmith experiment (dm_footer_copy)
   → POST /{ig-user-id}/messages → exposure event → activity log
Follower taps the footer link  →  GET /r/<code>  →  click counted + conversion event (dm_footer_click) → stilltyping.in
```

## For judges, in two minutes

- **The product.** StillTyping is live at https://automation.stilltyping.in and approved in Meta App Review: a
  "link" comment on a creator's reel gets the creator's DM automatically.
- **The question.** Free-plan DMs end with a StillTyping footer. Does telling the follower what they'd get ("Want
  auto-DMs like this? Try StillTyping free 👉") get more of them to tap it than the brand line ("⚡ Sent with
  StillTyping")? Hypothesis: +40% or more, without hurting clicks on the creator's own link.
- **The test.** Multivariate flag `dm_footer_copy`, 50/50 per follower. Exposure is sent only after Instagram accepts
  the DM; `dm_footer_click` is the metric and `dm_link_click` the guardrail. The plan and decision rule were written
  first: [EXPERIMENT.md](EXPERIMENT.md).
- **The result in Flagsmith Experimentation** (simulated traffic, 4,000 followers per run through the real code):
  with a planted +40%, Flagsmith measured **+41.1% (+6.7% to +75.6%), 99% chance to win**, guardrail fine, so by the
  plan **ship the variant**. With no planted difference (A/A), it stayed at 69%: **inconclusive, keep control**. Every
  count Flagsmith shows equals StillTyping's own records. [Results](#results).
- **Honest about the limits.** The traffic is simulated (the rules allow it). The first run found a bug, fixed in
  #7, and an earlier self-hosted A/A run produced a false alarm; both are reported, not hidden. Real traffic starts
  when this build goes live.
- **Flagsmith does more than the test.** A kill switch for every DM, a percentage rollout, a beta segment and a
  dashboard notice, all without redeploys. [How StillTyping uses Flagsmith](#how-stilltyping-uses-flagsmith).

## Status: live

Meta has approved StillTyping in App Review. The submission for `instagram_basic`, `instagram_manage_comments`,
`instagram_manage_messages` and `public_profile` went in on 28 Nov 2026 and is marked approved, and the app is
published, so it's no longer limited to Instagram testers.

Before the approval, only accounts with the Instagram Tester role could log in, so StillTyping was tested end to end
with its own channels (@stilltyping.ai, @ram_vishwa05, @zeenlabs, @curiox.if) and friends' accounts.
[backend/docs/app-review.md](backend/docs/app-review.md) records how the review was prepared.

The Flagsmith integration below is on `main` in this repo; the live site gets it in the next deploy.

## Prior work, and what was built for Toggle Wars

StillTyping existed before the hackathon: Instagram login, the webhook that turns a comment into a DM, automations
and the activity log. Its commits up to 11 Nov 2026 are in this repo's history, brought in from
[ca-backend](https://github.com/admin-stilltyping/ca-backend) and
[ca-frontend](https://github.com/admin-stilltyping/ca-frontend).

Built during Toggle Wars (26–29 Nov 2026), in [#1](https://github.com/Muthuram05/stilltyping-automation/pull/1) and
[#2](https://github.com/Muthuram05/stilltyping-automation/pull/2):

- the Flagsmith integration: five flags, the footer experiment, exposure and conversion events, the setup script;
- the experiment plan, the simulation and its results;
- Free, Pro and Business plans, analytics, contacts, the super admin report and the home page;
- the demo server, the screenshots and the demo video.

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

```mermaid
flowchart LR
  F[Follower comments 'link'] --> IG[Instagram]
  IG -->|signed webhook| W[StillTyping /webhook]
  W -->|pause_all_dms, smart_match, emoji_keywords| FS[(Flagsmith flags,<br/>local evaluation)]
  W -->|dm_footer_copy for this follower| FS
  W -->|DM with footer| IG
  W -->|exposure after the DM is accepted| EV[Flagsmith events]
  F2[Follower taps the footer link] --> R[StillTyping /r/code]
  R -->|dm_footer_click / dm_link_click| EV
  EV --> X[Flagsmith Experimentation<br/>results]
  W --> DB[(StillTyping database:<br/>the same exposures and clicks)]
  R --> DB
```

**Every Flagsmith SDK call, and where it happens:**

| Call | Where | What for |
| --- | --- | --- |
| `Flagsmith(environment_key, enable_local_evaluation=True, enable_events=True, default_flag_handler=…)` | [backend/app/flags.py](backend/app/flags.py) `FeatureFlags.from_settings` | One client per server; local evaluation with a server-side key; events on for the experiment |
| `get_environment_flags()` | `FeatureFlags.dms_paused`, `overview` | The `pause_all_dms` kill switch, checked before every DM; the flag list on /superadmin |
| `get_identity_flags(ig_user_id, traits)` | `FeatureFlags.for_account`, used by [services.py](backend/app/services.py) and [api.py](backend/app/routes/api.py) | `smart_match`, `emoji_keywords` and `dashboard_notice` for each creator, with `plan`, `username` and `account_type` as traits |
| `get_identity_flags("ig-user:<username>")` | `FeatureFlags.footer_for` | Which `dm_footer_copy` version this follower gets |
| `track_exposure_event("dm_footer_copy", …)` | `FeatureFlags.exposed`, called from `handle_comment` in [services.py](backend/app/services.py) | The exposure, sent only after Instagram accepts the DM |
| `track_event("dm_footer_click" \| "dm_link_click", …)` | `FeatureFlags.track`, called from [routes/links.py](backend/app/routes/links.py) | The conversion (first footer click) and the guardrail (creator-link click) |
| `close()` | app shutdown in [main.py](backend/app/main.py) | Flushes buffered events |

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

![The five StillTyping flags in Flagsmith](docs/screenshots/flagsmith-flags.png)

## Hypothesis

Telling the follower what they would get ("Want auto-DMs like this? Try StillTyping free 👉") will raise the footer
click rate over the plain brand line ("⚡ Sent with StillTyping") by at least 40% relative (for example 5% to 7%),
without lowering clicks on the creator's own link. Sample size, decision rule and limitations are in
[EXPERIMENT.md](EXPERIMENT.md), written before any real traffic.

![The dm_footer_copy flag in Flagsmith: control and variant at 50% each](docs/screenshots/flagsmith-footer-ab-test.png)

## Results

**Real traffic: no decision yet.** The experiment is merged here, but https://automation.stilltyping.in still runs
the build from before Flagsmith, so no real DM has carried either footer yet. The plan decides once, at 2,000 people
per version; until then the control footer stays.

**In Flagsmith Experimentation (Flagsmith Cloud), simulated traffic.** Each simulation runs in its own Flagsmith
environment with its own experiment, so simulated data never mixes with real traffic: same flag (`dm_footer_copy`),
`dm_footer_click` as the primary metric, `dm_link_click` as the guardrail, Flagsmith's managed warehouse, all created
by [backend/scripts/flagsmith_experiment.py](backend/scripts/flagsmith_experiment.py). Each run sends 4,000 synthetic
followers through the real code. These are Flagsmith's own numbers, from its results API:

| Flagsmith environment and experiment | Planted footer click rates | Control: clicks / exposures | `what_you_get`: clicks / exposures | Lift (95% credible interval) | Chance to win | Guardrail lift | Decision by the plan |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Sim AB**, #3032 | 5% vs 7% (+40%) | 104 / 2,012 (5.2%) | 145 / 1,988 (7.3%) | **+41.1%** (+6.7% to +75.6%) | **99.0%** | +13.0% (−1.1% to +27.0%) | **Ship the variant**: the planted lift was found |
| **Sim AA**, #3031 | 5% vs 5% (none) | 102 / 2,049 (5.0%) | 104 / 1,951 (5.3%) | +7.1% (−21.4% to +35.6%) | 68.7% | −0.5% (−12.7% to +11.7%) | **Inconclusive, keep control**: no false winner |

Every exposure and click Flagsmith counted equals StillTyping's own records for the same run
([docs/simulation-cloud/after-fix/](docs/simulation-cloud/after-fix/), `ledger_matches_records: true`; Flagsmith's
snapshots in [docs/experiment/simab.json](docs/experiment/simab.json) and [simaa.json](docs/experiment/simaa.json)).

| Sim AB: Flagsmith calls the planted lift | Sim AA: no difference, and why the rule waits for 95% |
| --- | --- |
| ![Flagsmith: what_you_get beats control by +41.1% with 99% chance to win](docs/screenshots/flagsmith-sim-ab.png) | ![Flagsmith: +7.1% at 69%; its banner already suggests rolling out](docs/screenshots/flagsmith-sim-aa.png) |

On the A/A run Flagsmith's banner already says "consider rolling out" at a 69% chance, with no real difference
behind it. That is the reason the plan ships only at 95%, decided once at the planned size.

**The first run, and the bug it found.** The first run went into the Production environment (experiment #3026)
before a fix: Flagsmith reported +51.0% (+14.0% to +88.0%, 99.7%) on footer clicks but a −14.0% guardrail
(−24.7% to −3.2%), so by the plan we kept control
([docs/experiment/production-first-run.json](docs/experiment/production-first-run.json)). Its dashboard showed the
variant row as "Collecting data": the variation had no key in Flagsmith, so the SDK reported no variant for it and
our exposures named it by its copy, which the dashboard can't match. Fixed in
[#7](https://github.com/Muthuram05/stilltyping-automation/pull/7): exposures carry only Flagsmith's variant key (none
is sent without one, as the SDK's own `get_experiment_flag` does), and the setup scripts give the variation the key
`what_you_get`. The Sim AA and Sim AB runs above were made after the fix.

![The first experiment in Flagsmith: hypothesis, metric, 50/50 rollout, 4,000 people enrolled](docs/screenshots/flagsmith-experiment.png)

**Simulation: synthetic traffic, not real results.** To prove the experiment works before real traffic,
[backend/scripts/simulate_experiment.py](backend/scripts/simulate_experiment.py) sends synthetic followers through
the real code: a signed webhook for a "link" comment, the footer chosen by Flagsmith (self-hosted, local
evaluation), the DM through a fake Instagram, the exposure recorded, then a tap on the footer link with a planted
probability. Each run: 80 synthetic Free-plan creators × 50 synthetic followers = 4,000 people.

| Run | Planted footer click rate | Control: DMs / clicks | Variant: DMs / clicks | Lift (95% interval) | Chance variant beats control | Creator-link click rate (guardrail) |
| --- | --- | --- | --- | --- | --- | --- |
| AA | 5% vs 5% (no difference) | 1,998 / 86 (4.3%) | 2,002 / 120 (6.0%) | +39% (+6% to +82%) | 99.3% | 20.5% / 20.1% |
| AB | 5% vs 7% (+40%) | 1,998 / 113 (5.7%) | 2,002 / 128 (6.4%) | +13% (-12% to +44%) | 83.3% | 19.6% / 20.5% |

Decision by the rule: **A/A: ship, a false alarm. A/B: inconclusive, the planted lift was missed.**

What this shows:

- **The plumbing works.** Flagsmith split the 4,000 followers 50.05% / 49.95%. Every click the simulator made is in
  StillTyping's records, in the right version, in both runs (`ledger_matches_records` in the JSON).
- **The guardrail behaves.** The creator-link click rate is the same in both versions, as planted.
- **One run is not enough, and we report it anyway.** Over 4,000 repeats of each scenario at this size, the rule
  ships a non-difference 5.4% of the time and finds the real +40%
  84.8% of the time. Both single runs above landed in those tails, which is
  exactly why the plan decides once, at the size it set in advance, instead of on whichever run looks best.

Raw numbers: [docs/simulation/aa.json](docs/simulation/aa.json), [docs/simulation/ab.json](docs/simulation/ab.json).
Re-run: `cd backend && python -m scripts.simulate_experiment --scenario aa` (and `ab`); it needs a Flagsmith
environment key and gives the same numbers with the same seed.

| The comment tester shows which footer a follower gets | Every flag's live state on /superadmin |
| --- | --- |
| ![Test a comment as @priya: the variant footer](docs/screenshots/comment-tester-footer.png) | ![Feature flags and the experiment panel on /superadmin](docs/screenshots/superadmin-flags.png) |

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

### Run Flagsmith yourself (open source)

The demo video uses open-source Flagsmith running locally. [flagsmith-local/docker-compose.yml](flagsmith-local/docker-compose.yml)
starts it at http://localhost:8800:

```bash
cd flagsmith-local && DJANGO_SECRET_KEY=$(openssl rand -hex 24) docker compose up -d
```

Sign up at http://localhost:8800, create an organisation API key, then let the setup script create the project, the
five flags and a server-side key:

```bash
cd backend
FLAGSMITH_ADMIN_API_URL=http://localhost:8800/api/v1/ FLAGSMITH_API_KEY=<organisation key> python -m scripts.flagsmith_setup
echo "FLAGSMITH_API_URL=http://localhost:8800/api/v1/" >> .env
```

In this setup the SDK's experiment events were refused (HTTP 403), so Flagsmith's own experiment results need
Flagsmith's hosted Experimentation. StillTyping keeps exposures and clicks in its own database as well, which is
what the /superadmin experiment table and the simulation read.

To run against the real Instagram API (a Meta app, ngrok, Supabase), see [backend/README.md](backend/README.md) and
[frontend/README.md](frontend/README.md).

## Tests

```bash
cd backend && .venv/bin/python -m pytest         # 115 tests: API, webhook → DM, plans, analytics, every Flagsmith flag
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
  scripts/simulate_experiment.py  synthetic traffic through the real pipeline (A/A and A/B)
  scripts/flagsmith_experiment.py  creates and reads the experiment in Flagsmith Experimentation
flagsmith-local/            open-source Flagsmith in Docker, for local runs and the demo
docs/                       demo video, screenshots, simulation results
EXPERIMENT.md               the experiment plan: hypothesis, sample size, decision rule
HACKATHON.md                the Toggle Wars entry: the experiment and what moved to Flagsmith
```

The two folders keep the full history of the original
[ca-backend](https://github.com/admin-stilltyping/ca-backend) and
[ca-frontend](https://github.com/admin-stilltyping/ca-frontend) repositories.

