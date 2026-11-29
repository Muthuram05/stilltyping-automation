"""Runs the dm_footer_copy experiment in Flagsmith Experimentation (Flagsmith Cloud).

    FLAGSMITH_API_KEY=<organisation key> python -m scripts.flagsmith_experiment setup     # project, flags, warehouse, metrics, experiment, server key
    FLAGSMITH_API_KEY=<organisation key> python -m scripts.flagsmith_experiment start
    FLAGSMITH_API_KEY=<organisation key> python -m scripts.flagsmith_experiment results   # saves docs/experiment/results.json

Add --environment "Sim AA" (or any name) to run the same experiment in a separate environment, e.g. one per
simulation, so simulated data never mixes with real traffic.

`setup` prints nothing secret; the server-side environment key it creates is written to --env-out.
"""

import argparse
import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

import httpx

from app.plans import BRANDING_FOOTER
from scripts.flagsmith_setup import FEATURES

ROOT = Path(__file__).resolve().parents[1]
FLAG = "dm_footer_copy"
from scripts.flagsmith_setup import FOOTER_VARIANT_KEY as VARIANT_KEY  # noqa: E402
NAME = "DM footer: what you get vs brand line"
HYPOTHESIS = ("Telling the follower what they would get will raise the footer click rate over the plain brand line by at "
              "least 40% relative, without lowering clicks on the creator's own link.")
METRICS = [
    {"name": "dm_footer_click", "direction": "up", "expected": "increase", "description": "First click on the DM footer link (primary)"},
    {"name": "dm_link_click", "direction": "up", "expected": "not_decrease", "description": "Click on the creator's own link in the DM (guardrail)"},
]


def client() -> httpx.Client:
    key = os.environ.get("FLAGSMITH_API_KEY", "").strip()
    if not key:
        sys.exit("Set FLAGSMITH_API_KEY (an organisation API key).")
    base = os.environ.get("FLAGSMITH_ADMIN_API_URL", "https://api.flagsmith.com/api/v1/").rstrip("/") + "/"
    return httpx.Client(base_url=base, headers={"Authorization": f"Api-Key {key}"}, timeout=30)


def ok(r: httpx.Response):
    if r.status_code >= 400:
        sys.exit(f"{r.request.method} {r.request.url.path} -> {r.status_code}: {r.text[:400]}")
    return r.json() if r.content else None


def items(v):
    return v["results"] if isinstance(v, dict) and "results" in v else v


def context(http, project_name, env_name="Production"):
    projects = items(ok(http.get("projects/")))
    project = next((p for p in projects if p["name"].lower() == project_name.lower()), None)
    if project is None:
        org = items(ok(http.get("organisations/")))[0]
        project = ok(http.post("projects/", json={"name": project_name, "organisation": org["id"]}))
        print(f"created project {project_name}")
    envs = items(ok(http.get("environments/", params={"project": project["id"]})))
    env = next((e for e in envs if e["name"].lower() == env_name.lower()), None)
    if env is None:
        env = ok(http.post("environments/", json={"name": env_name, "project": project["id"]}))
        print(f"created environment {env_name}")
    return project, env


def feature(http, project):
    feats = items(ok(http.get(f"projects/{project['id']}/features/", params={"page_size": 100})))
    names = {f["name"] for f in feats}
    for spec in FEATURES:
        if spec["name"] not in names:
            ok(http.post(f"projects/{project['id']}/features/", json=spec))
            print(f"created flag {spec['name']}")
    feats = items(ok(http.get(f"projects/{project['id']}/features/", params={"page_size": 100})))
    f = next(x for x in feats if x["name"] == FLAG)
    option = (f.get("multivariate_options") or [None])[0]
    return f, option


def experiment_for(http, env, feature_id):
    exps = items(ok(http.get(f"environments/{env['api_key']}/experiments/")))
    return next((e for e in reversed(exps) if e.get("feature") == feature_id or (e.get("feature") or {}).get("id") == feature_id), None) if exps else None


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("command", choices=["setup", "start", "results"])
    p.add_argument("--project", default="StillTyping")
    p.add_argument("--environment", default="Production",
                   help='e.g. "Sim AA" / "Sim AB": a separate environment per simulation keeps their data apart')
    p.add_argument("--env-out", default=str(ROOT / ".env.cloud"))
    p.add_argument("--out", default=str(ROOT.parent / "docs" / "experiment"))
    p.add_argument("--name", default="results", help="file name for the saved results, without .json")
    a = p.parse_args()
    http = client()
    project, env = context(http, a.project, a.environment)
    f, option = feature(http, project)
    key = env["api_key"]
    if option and not option.get("key"):
        # Without a key the SDK reports no variant for this arm, and exposures can't be matched in the results
        ok(http.patch(f"projects/{project['id']}/features/{f['id']}/mv-options/{option['id']}/", json={
            "feature": f["id"], "type": option["type"], "string_value": option["string_value"],
            "default_percentage_allocation": option["default_percentage_allocation"], "key": VARIANT_KEY}))
        print(f"gave the variation the key {VARIANT_KEY}")

    if a.command == "setup":
        if not items(ok(http.get(f"environments/{key}/warehouse-connections/"))):
            ok(http.post(f"environments/{key}/warehouse-connections/", json={"warehouse_type": "flagsmith", "name": "Flagsmith"}))
            print("connected the managed warehouse")
        existing = {m["name"]: m["id"] for m in items(ok(http.get(f"environments/{key}/experiment-metrics/")))}
        ids = []
        for m in METRICS:
            if m["name"] not in existing:
                existing[m["name"]] = ok(http.post(f"environments/{key}/experiment-metrics/", json={
                    "name": m["name"], "description": m["description"], "aggregation": "occurrence",
                    "direction": m["direction"], "definition": {"version": 1, "event": m["name"]}}))["id"]
                print(f"created metric {m['name']}")
            ids.append(existing[m["name"]])
        if experiment_for(http, env, f["id"]) is None:
            exp = ok(http.post(f"environments/{key}/experiments/", json={
                "feature": f["id"], "name": NAME, "hypothesis": HYPOTHESIS,
                "metrics": [{"metric": i, "expected_direction": m["expected"]} for i, m in zip(ids, METRICS)],
                "experiment_rollout": {"enabled": True, "rollout_percentage": 100,
                                       "feature_state_value": {"type": "string", "value": BRANDING_FOOTER},
                                       "multivariate_feature_state_values": [{"multivariate_feature_option": option["id"], "percentage_allocation": 50}]}}))
            print(f"created experiment #{exp['id']} ({exp.get('status')})")
        out = Path(a.env_out)
        if not out.exists() or "FLAGSMITH_ENVIRONMENT_KEY=ser." not in out.read_text():
            created = ok(http.post(f"environments/{key}/api-keys/", json={"name": "stilltyping-backend"}))
            out.write_text(f"FLAGSMITH_ENVIRONMENT_KEY={created['key']}\n")
            print(f"saved a server-side key to {out.name}")
    elif a.command == "start":
        exp = experiment_for(http, env, f["id"]) or sys.exit("no experiment yet: run setup")
        if exp.get("status") != "running":
            ok(http.post(f"environments/{key}/experiments/{exp['id']}/start/", json={}))
        print(f"experiment #{exp['id']} is {experiment_for(http, env, f['id']).get('status')}")
    else:
        exp = experiment_for(http, env, f["id"]) or sys.exit("no experiment yet: run setup")
        for part in ("exposures", "results"):
            r = http.post(f"environments/{key}/experiments/{exp['id']}/{part}/refresh/", json={})
            print(f"refresh {part}: {r.status_code}")
        snap = {"taken_at": datetime.now(UTC).isoformat(), "experiment": ok(http.get(f"environments/{key}/experiments/{exp['id']}/")),
                "exposures": ok(http.get(f"environments/{key}/experiments/{exp['id']}/exposures/")),
                "results": ok(http.get(f"environments/{key}/experiments/{exp['id']}/results/"))}
        Path(a.out).mkdir(parents=True, exist_ok=True)
        (Path(a.out) / f"{a.name}.json").write_text(json.dumps(snap, indent=2, ensure_ascii=False) + "\n")
        print(json.dumps({"exposures": snap["exposures"], "results": snap["results"]}, ensure_ascii=False)[:3000])
    return 0


if __name__ == "__main__":
    sys.exit(main())
