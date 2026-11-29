# Toggle Wars: StillTyping × Flagsmith

**Track 01: Test Something Real.** StillTyping is a working product: Instagram comment-to-DM automation for creators,
live at https://automation.stilltyping.in and just approved in Meta App Review. This repo moves its feature switches
into Flagsmith and runs a real A/B test on the footer of the DMs that Free-plan creators send.

- Flagsmith integration: [backend/app/flags.py](backend/app/flags.py), set up by
  [backend/scripts/flagsmith_setup.py](backend/scripts/flagsmith_setup.py), tested in
  [backend/tests/test_flags.py](backend/tests/test_flags.py). The README section
  [How StillTyping uses Flagsmith](README.md#how-stilltyping-uses-flagsmith) explains every flag.

## The experiment

Plan: [EXPERIMENT.md](EXPERIMENT.md) · Results: [README](README.md#results) · Demo video: [docs/demo/StillTyping-Flagsmith-demo.mp4](docs/demo/StillTyping-Flagsmith-demo.mp4)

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

## About the demo video

StillTyping was tested with our own and friends' Instagram accounts as testers, then passed Meta App Review (submitted
28 Nov 2026, approved) and was published. The screens in the video come from the demo server
(`backend/tests/e2e_server.py`): the same code with Instagram's API replaced by a local fake, loaded with our four
channels' real reels and real comments. The Flagsmith integration is in this repo and goes to the live site in the
next deploy.
