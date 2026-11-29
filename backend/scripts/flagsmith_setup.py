"""Creates StillTyping's flags in Flagsmith, so a new environment matches what app/flags.py reads.

    FLAGSMITH_API_KEY=<organisation API key> python -m scripts.flagsmith_setup [--project StillTyping] [--dry-run]

Reads backend/.env too. Safe to run again: flags that already exist are left as they are. When
FLAGSMITH_ENVIRONMENT_KEY is not set yet, it creates a server-side key for the project's Production environment
(or the first one) and writes it to backend/.env. Keys are never printed.
"""

import argparse
import os
import sys
from pathlib import Path

import httpx
from dotenv import load_dotenv

from app.flags import DASHBOARD_NOTICE, EMOJI_KEYWORDS, FOOTER_EXPERIMENT, PAUSE_ALL_DMS, SMART_MATCH
from app.plans import BRANDING_FOOTER

# The variant key is what exposures carry and how Flagsmith's results name this arm. Flagsmith ignores a key sent
# when the option is created, so ensure_variant_key() sets it afterwards.
FOOTER_VARIANT_KEY = "what_you_get"

ENV_FILE = Path(__file__).resolve().parents[1] / ".env"
DEFAULT_ADMIN_URL = "https://api.flagsmith.com/api/v1/"

FEATURES = [
    {
        "name": PAUSE_ALL_DMS,
        "description": "Kill switch: while on, every comment is logged as skipped and no DM is sent.",
        "default_enabled": False,
    },
    {
        "name": SMART_MATCH,
        "description": 'Typo-tolerant keywords ("lnik" matches "link"). Roll out with a percentage-split segment.',
        "default_enabled": False,
    },
    {
        "name": EMOJI_KEYWORDS,
        "description": "Emoji triggers. Turn on for a beta segment (trait username or plan).",
        "default_enabled": False,
    },
    {
        "name": DASHBOARD_NOTICE,
        "description": "Banner text on every dashboard page while enabled.",
        "default_enabled": False,
        "initial_value": "Instagram is slow to deliver DMs right now. Nothing is lost: they go out as soon as it recovers.",
    },
    {
        "name": FOOTER_EXPERIMENT,
        "description": "A/B test of the footer on Free-plan DMs, per commenter. Conversion event: dm_footer_click.",
        "default_enabled": True,
        "initial_value": BRANDING_FOOTER,
        "multivariate_options": [
            {
                "type": "unicode",
                "string_value": "Want auto-DMs like this? Try StillTyping free 👉",
                "default_percentage_allocation": 50,
            }
        ],
    },
]


def ensure_variant_key(http: httpx.Client, project_id: int) -> None:
    """Without a key, the SDK reports no variant for this arm and its exposures can't be matched in the results."""
    features = results(http.get(f"projects/{project_id}/features/", params={"page_size": 100}))
    feature = next((f for f in features if f["name"] == FOOTER_EXPERIMENT), None)
    for option in (feature or {}).get("multivariate_options") or []:
        if option.get("key"):
            continue
        http.patch(f"projects/{project_id}/features/{feature['id']}/mv-options/{option['id']}/", json={
            "feature": feature["id"], "type": option["type"], "string_value": option["string_value"],
            "default_percentage_allocation": option["default_percentage_allocation"], "key": FOOTER_VARIANT_KEY,
        }).raise_for_status()
        print(f"  ~ {FOOTER_EXPERIMENT}: gave the variation the key {FOOTER_VARIANT_KEY}")


def results(response: httpx.Response) -> list[dict]:
    response.raise_for_status()
    body = response.json()
    return body["results"] if isinstance(body, dict) and "results" in body else body


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--project", default=os.environ.get("FLAGSMITH_PROJECT", "StillTyping"))
    parser.add_argument("--dry-run", action="store_true", help="show what would be created, change nothing")
    args = parser.parse_args()

    load_dotenv(ENV_FILE)
    api_key = os.environ.get("FLAGSMITH_API_KEY", "").strip()
    if not api_key:
        print("Set FLAGSMITH_API_KEY (Flagsmith > Organisation settings > API Keys) in backend/.env first.")
        return 1
    base = os.environ.get("FLAGSMITH_ADMIN_API_URL", DEFAULT_ADMIN_URL).rstrip("/") + "/"
    http = httpx.Client(base_url=base, headers={"Authorization": f"Api-Key {api_key}"}, timeout=20)

    projects = results(http.get("projects/"))
    project = next((p for p in projects if p["name"].lower() == args.project.lower()), None)
    if project is None:
        organisation = results(http.get("organisations/"))[0]
        print(f"Creating project {args.project} in {organisation['name']}")
        if args.dry_run:
            return 0
        project = http.post("projects/", json={"name": args.project, "organisation": organisation["id"]}).json()
        for name in ("Development", "Production"):
            http.post("environments/", json={"name": name, "project": project["id"]}).raise_for_status()
    print(f"Project: {project['name']} (id {project['id']})")

    existing = {f["name"] for f in results(http.get(f"projects/{project['id']}/features/", params={"page_size": 100}))}
    for feature in FEATURES:
        if feature["name"] in existing:
            print(f"  = {feature['name']} already exists, left as it is")
            continue
        print(f"  + {feature['name']}")
        if not args.dry_run:
            http.post(f"projects/{project['id']}/features/", json=feature).raise_for_status()
    if not args.dry_run:
        ensure_variant_key(http, project["id"])

    if not os.environ.get("FLAGSMITH_ENVIRONMENT_KEY"):
        environments = results(http.get("environments/", params={"project": project["id"]}))
        environment = next((e for e in environments if e["name"].lower() == "production"), environments[0])
        print(f"Creating a server-side key for {environment['name']} and saving it to backend/.env")
        if not args.dry_run:
            created = http.post(f"environments/{environment['api_key']}/api-keys/", json={"name": "stilltyping-backend"})
            created.raise_for_status()
            with ENV_FILE.open("a") as env_file:
                env_file.write(f"\nFLAGSMITH_ENVIRONMENT_KEY={created.json()['key']}\n")
    print("Done.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
