# Toggle Wars: StillTyping × Flagsmith

**Track 01: Test Something Real.** StillTyping is a working product: Instagram comment-to-DM automation for creators,
live at https://automation.stilltyping.in and used today by StillTyping's own four channels. This branch moves its
feature switches into Flagsmith and runs a real A/B test on the footer of the DMs that Free-plan creators send.

- Code: this repo (`flagsmith` branch) and [ca-frontend](https://github.com/admin-stilltyping/ca-frontend/tree/flagsmith).
- Flagsmith integration: [app/flags.py](app/flags.py), set up by [scripts/flagsmith_setup.py](scripts/flagsmith_setup.py),
  tested in [tests/test_flags.py](tests/test_flags.py). The README section
  [How StillTyping uses Flagsmith](README.md#how-stilltyping-uses-flagsmith) explains every flag.

## The experiment

| | |
| --- | --- |
| **Question** | Which footer makes more followers tap through to StillTyping? |
| **Flag** | `dm_footer_copy`, multivariate, 50/50 |
| **Control** | `⚡ Sent with StillTyping` |
| **Variant** | `Want auto-DMs like this? Try StillTyping free 👉` |
| **Hypothesis** | Telling the follower what they'd get raises footer clicks without taking clicks from the creator's link. |
| **Who's in it** | People who receive a DM from a Free-plan creator. Identity: the commenter, so each person always sees the same footer. |
| **Exposure** | `track_exposure_event`, only after Instagram accepts the DM. Dry runs and failed sends don't count. |
| **Primary metric** | `dm_footer_click`, sent on the first click of the footer's tracked link (`/r/<code>`). |
| **Guardrail** | `dm_link_click`: clicks on the creator's own links mustn't drop. |
| **Where to read it** | Flagsmith's experiment results, and the "DM footer experiment" table on `/superadmin`. |

## The rest of the switches, now in Flagsmith

| Before | After |
| --- | --- |
| `REELDM_PAUSE_ALL_DMS` env var: a redeploy to stop DMs | `pause_all_dms` kill switch, flipped in Flagsmith in seconds |
| `SMART_MATCH_ROLLOUT_PERCENT`: a hand-made SHA-256 bucket | `smart_match`, per account, rolled out with a percentage-split segment |
| `BETA_ACCOUNT_IDS`: a comma-separated env allowlist | `emoji_keywords`, per account, on for a beta segment (traits `username`, `plan`, `account_type`) |
| No way to tell creators something without a deploy | `dashboard_notice`, remote config shown as a banner on every dashboard page |

The old env vars still work as defaults, so a Flagsmith outage changes nothing for creators, and `REELDM_PAUSE_ALL_DMS=1`
still stops everything as a hard override.

## Why the demo video uses a local Instagram

The app's Instagram permissions are in Meta App Review (submitted 11 Nov 2026, see [docs/app-review.md](docs/app-review.md)).
Until they're approved, only accounts with the Instagram Tester role can log in, and DMs can only go between tester
accounts. StillTyping's four channels (@stilltyping.ai, @ram_vishwa05, @zeenlabs, @curiox.if) are those testers.

So the video runs the same code with Instagram's API replaced by a local fake (`tests/e2e_server.py`), loaded with those
four channels' real reels and real comments. Flagsmith is real in the video: the flags are toggled in the Flagsmith
dashboard and the app picks them up within 15 seconds.
