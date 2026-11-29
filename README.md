# StillTyping dashboard (ca-frontend)

React dashboard for **StillTyping**, Instagram comment-to-DM automation: when someone comments a keyword (like `link`)
on a creator's reel, they automatically get the creator's DM. Live at https://automation.stilltyping.in.

The API, the Flagsmith integration and the main README are in
[ca-backend](https://github.com/admin-stilltyping/ca-backend/tree/flagsmith).

- **Home page** (`/home`): a live demo of a comment turning into a DM, features, pricing with a monthly/yearly switch,
  plan comparison and FAQ.
- **Overview:** DMs this month against the plan limit, link clicks, a 14-day chart, a getting-started checklist.
- **Automations:** six templates, a form with a live DM preview, public replies, "skip comments that contain…",
  "only once per person", end dates, duplicate, search, and **Test a comment** (a dry run that also shows which
  footer copy the Flagsmith experiment gives that commenter).
- **Analytics, Contacts, Plans & billing, Settings.**
- **Super admin** (`/superadmin`, staff only): every connected channel in one report, every Flagsmith flag's live
  state, and the DM footer experiment's results per variant.
- **Flagsmith notice:** while the `dashboard_notice` flag is on, its text shows as a banner on every page.
- Privacy policy and data-deletion pages for Meta App Review. Works on mobile and in dark mode.

Flags are evaluated on the server for the logged-in account and arrive with `/api/me` and `/api/admin/flags`, so the
browser never holds a Flagsmith key and the dashboard always agrees with what the webhook does.

## Stack

React 19 · TypeScript · Vite · Vitest + Testing Library · Playwright

## How it talks to the backend

The browser only ever talks to the frontend's own domain:

- **Local dev:** Vite forwards `/api`, `/auth`, `/webhook` to `http://localhost:8000` (set `BACKEND_URL` to change).
- **Production (Netlify):** `npm run build` writes `dist/_redirects`, which makes Netlify forward the same
  paths to `BACKEND_URL`.

Because of this, the login cookie is first-party and works in every browser. No CORS is needed.

## Run locally

```bash
npm install
npm run dev            # http://localhost:5173, needs ca-backend running on :8000
ngrok http 5173        # Instagram needs HTTPS: put this URL in ca-backend's BASE_URL and open it
```

## Deploy free on Netlify

1. **Add new site → Import from Git →** this repo. [`netlify.toml`](netlify.toml) sets the build.
2. **Site settings → Environment variables:** set `BACKEND_URL` = your ca-backend URL
   (e.g. `https://ca-backend.onrender.com`) and redeploy.
3. Use the Netlify URL as ca-backend's `BASE_URL`, and in the Meta app settings (see ca-backend's README).

## Tests

```bash
npm run typecheck
npm test                     # 59 component tests

# End-to-end: real ca-backend + real browser, Instagram faked (desktop + mobile, 18 tests)
git clone -b flagsmith https://github.com/admin-stilltyping/ca-backend ../backend
python3 -m venv ../backend/.venv && ../backend/.venv/bin/pip install -r ../backend/requirements-dev.txt
npx playwright install chromium
npm run test:e2e             # BACKEND_DIR / PYTHON env vars override paths
```

The E2E tests log in, create an automation for a reel, send signed Instagram webhooks, check exactly
one DM is sent, then pause, edit and delete. CI runs everything on every push. If ca-backend is
private, add a `BACKEND_REPO_TOKEN` secret so CI can check it out.

## Layout

```
src/
  App.tsx              routes: home, dashboard pages, super admin, privacy, deletion
  api.ts, types.ts     typed API client
  pages/               Overview, Automations, Analytics, Contacts, Billing, Settings, SuperAdmin
  components/          AppShell (sidebar, banners), RuleForm, CommentTester, ActivityLog, home/, LegalPages
e2e/app.spec.ts        Playwright tests
scripts/write-redirects.mjs   Netlify proxy rules
```
