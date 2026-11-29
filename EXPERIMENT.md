# Experiment plan: the footer on Free-plan DMs (`dm_footer_copy`)

Written on 29 Nov 2026, before any real traffic reached the experiment. Changes after that date are listed at the
bottom with the reason.

## Question

Free-plan DMs end with a StillTyping footer and a link. Which footer makes more of the people who receive a DM tap
through to StillTyping?

## Hypothesis

Telling the follower what they would get ("Want auto-DMs like this? Try StillTyping free 👉") will raise the
footer click rate over the plain brand line ("⚡ Sent with StillTyping") by at least 40% relative (for example 5% to
7%), without lowering clicks on the creator's own link.

## Design

| | |
| --- | --- |
| Flag | `dm_footer_copy`, multivariate. Control value `⚡ Sent with StillTyping`; one variant, `Want auto-DMs like this? Try StillTyping free 👉` |
| Split | 50/50 |
| Unit and identity | The person who receives the DM: `ig-user:<instagram username>`. One person always sees the same footer, whichever creator's reel they comment on |
| Who is in it | Everyone who gets a DM from a Free-plan creator. Paid plans send no footer and are never in it |
| Exposure | `track_exposure_event`, sent only after Instagram accepts the DM ([backend/app/services.py](backend/app/services.py)). Dry runs and failed sends never count |
| Primary metric | `dm_footer_click`: the first click on that DM's footer link, sent from the `/r/<code>` redirect ([backend/app/routes/links.py](backend/app/routes/links.py)) |
| Guardrail | `dm_link_click`: clicks on the creator's own links in the same DMs must not drop |
| Fair test | Same DM, same creator, same link, same position. Only the footer text changes |

## Sample size

At a 5% baseline, about 1,750 people per version gives 80% power to see a +40% lift with the decision rule below.
We wait for **2,000 people per version** and decide once, then. Checked by simulation: at 2,000 per version the rule
finds a real +40% in 85% of repeats ([docs/simulation/ab.json](docs/simulation/ab.json)).

## Decision rule

Decided once, at 2,000 people per version:

- **Ship the variant** if its chance to beat control is at least 95% and the guardrail's chance to beat control is
  above 5% (the creator's clicks are not clearly worse).
- **Keep control** if the variant's chance to beat control is 5% or less.
- **Otherwise inconclusive:** keep control, and record the result.

Chance to beat control uses Beta(1 + clicks, 1 + misses) posteriors for each version. With no real difference, this
rule wrongly ships about 5% of the time (5.4% over 4,000 simulated repeats,
[docs/simulation/aa.json](docs/simulation/aa.json)). That is the price of deciding at 95%, and the reason we decide
once, at the planned size, instead of watching daily.

## Before real traffic: simulation

`backend/scripts/simulate_experiment.py` sends synthetic followers through the real code: signed webhook, footer
chosen by Flagsmith, DM through a fake Instagram, then a footer tap with a planted probability. Everything in it is
synthetic. See the Results section of the [README](README.md#results) for what it found.

## Limitations

- Clicking the footer is a step toward signing up, not a sign-up. Sign-ups will be added as a second metric once the
  sign-up page records where a visitor came from.
- Usernames can change; a person who renames during the test may be counted twice.
- The self-hosted open-source Flagsmith used for the demo refuses experiment events (HTTP 403); exposures and
  clicks are always kept in StillTyping's own records too, so the decision does not depend on one system.

## Changes after 29 Nov 2026

- 29 Nov, evening: the same experiment was created in Flagsmith Experimentation on Flagsmith Cloud and run with
  synthetic traffic. Plan, metrics and rule unchanged. Results are in the README.
- 29 Nov, after the first Cloud run: exposures now carry Flagsmith's variant key (#7), and each simulation runs in its
  own Flagsmith environment (Sim AA, Sim AB) so simulated data stays apart from Production. Plan, metrics and rule
  unchanged.
