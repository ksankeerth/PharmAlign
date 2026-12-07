"""Puts demo/uk/pack.json live as a new pack version on a running server, through the app's own routes and two people.

    python3 server/scripts/update_pack_live.py https://<server> [workspace]

One Process Owner drafts and validates it, the other simulates it on the workspace's normal scenarios, approves and activates it.
It stops if the pack is already active or does not validate. Standard library only.
"""
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE = sys.argv[1].rstrip("/")
WS = sys.argv[2] if len(sys.argv) > 2 else "ws-gb"
AUTHOR, APPROVER = "p-priya", "p-sam"
PACK = json.loads((Path(__file__).resolve().parents[2] / "demo" / "uk" / "pack.json").read_text())


def call(method, path, person, body=None, headers=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method,
                                 headers={"Authorization": f"Bearer {person}", "Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raise SystemExit(f"{method} {path} as {person}: {e.code} {e.read()[:400]!r}")


ws = call("GET", f"/api/v1/workspaces/{WS}", APPROVER)
active = call("GET", f"/api/v1/pack-versions/{ws['active_pack_version_id']}", APPROVER)
print("active pack", active["id"])
if active["document"] == PACK:
    raise SystemExit("this pack is already active")
draft = call("POST", f"/api/v1/workspaces/{WS}/packs", AUTHOR, {"based_on_version_id": ws["active_pack_version_id"]})
draft = call("PUT", f"/api/v1/pack-versions/{draft['id']}", AUTHOR, {"document": PACK}, {"If-Match": f'"{draft["content_hash"]}"'})
v = call("POST", f"/api/v1/pack-versions/{draft['id']}/validate", AUTHOR)
for issue in v.get("issues", []):
    print("  validation:", issue)
if not v["valid"]:
    raise SystemExit("not valid: the draft stays a draft, nothing is active")
scen = [s["id"] for s in call("GET", "/api/v1/scenarios?limit=50", APPROVER)["items"] if s.get("kind") == "normal"]
print("simulating on", len(scen), "scenarios")
call("POST", f"/api/v1/pack-versions/{draft['id']}/simulate", APPROVER, {"scenario_ids": scen, "execution": "replay"})
for _ in range(90):
    state = call("GET", f"/api/v1/pack-versions/{draft['id']}", APPROVER)["state"]
    if state not in ("draft", "simulating"):  # the simulation is scheduled a few seconds ahead
        break
    time.sleep(2)
print("state after simulation:", state)
if state != "simulated":
    raise SystemExit("simulation did not finish: not approved")
call("POST", f"/api/v1/pack-versions/{draft['id']}/approve", APPROVER,
     {"reason": "Adds QUAL-08 for refrigerated new active substances (ICH Q1A(R2) 2.2 Drug Product, refrigerator table); QUAL-07 kept for generics."})
call("POST", f"/api/v1/pack-versions/{draft['id']}/activate", APPROVER)
ws = call("GET", f"/api/v1/workspaces/{WS}", APPROVER)
print("active pack now", ws["active_pack_version_id"])
