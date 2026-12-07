"""Sets up the United Kingdom as a country, from the files in demo/uk/, through the server's own routes (no agent code involved).

    PHARMALIGN_ENV=simulation PHARMALIGN_LIBRARY_TENANT=ws-gb PYTHONPATH=. uv run python scripts/setup_uk.py

Run it after the UK documents are loaded (scripts/load_batch.py). The steps mirror demo/new-country (Bahrain):
1. the workspace's own settings (name, authority, time zone), and the platform's slots and scenarios if it has none;
2. legal status of every UK document (adoptions.json), as a Process Owner;
3. required slots linked to documents (slots.json);
4. the library frozen into a snapshot, which becomes the active one;
5. the UK pack (pack.json): a draft by one Process Owner, simulated and approved by the other, then activated.
It can be run again: a step that is already done is repeated harmlessly, except the pack, which is skipped if the active pack is the UK one.
"""
import asyncio
import json
import sys
from pathlib import Path

import httpx
from pharmalign_contracts.server import models as m

from app.config import Settings
from app.domain.scenario_template import PLATFORM_SCENARIOS, scenario_of
from app.domain.slot_template import PLATFORM_SLOTS, empty_slot
from app.seed import _ctx
from app.seed_library import TENANT
from app.stores import STORES

UK = Path(__file__).resolve().parents[2] / "demo" / "uk"
PO_AUTHOR, PO_APPROVER = "p-priya", "p-sam"


def say(line: str) -> None:
    print(line, flush=True)


async def main() -> int:
    from app.jobs import Worker
    from app.main import create_app

    settings = Settings()
    if settings.env != "simulation":
        print("Needs PHARMALIGN_ENV=simulation.", file=sys.stderr)
        return 2
    app = create_app(settings=settings.model_copy(update={"worker_enabled": False}))
    spec = json.loads((UK / "workspace.json").read_text())
    async with app.state.rt.sessions() as db, db.begin():
        ctx = _ctx(db, TENANT)
        ws = await STORES["workspace"].require(ctx, TENANT, "Workspace")
        await STORES["workspace"].save(ctx, ws.model_copy(update={k: spec[k] for k in ("name", "authority_name", "languages", "time_zone", "day_counting", "data_location")}))
        if not await STORES["document_slot"].list(ctx):
            for i, definition in enumerate(PLATFORM_SLOTS, 1):
                STORES["document_slot"].add(ctx, empty_slot(f"sl-uk-{i:02d}", definition))
        if not await STORES["scenario"].list(ctx):
            for definition in PLATFORM_SCENARIOS:
                STORES["scenario"].add(ctx, scenario_of(f"{definition.key}-uk", definition))
    say("workspace settings, slots and scenarios are in place")

    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://uk", timeout=600) as http:
            worker = Worker(app.state.rt)

            async def call(method: str, path: str, person: str, **kw) -> httpx.Response:
                r = await http.request(method, path, headers={"Authorization": f"Bearer {person}", **kw.pop("headers", {})}, **kw)
                if r.status_code >= 400:
                    raise SystemExit(f"{method} {path} as {person}: {r.status_code} {r.text[:400]}")
                return r

            for item in json.loads((UK / "adoptions.json").read_text()):
                doc = (await call("GET", f"/api/v1/documents/{item['document_id']}", PO_APPROVER)).json()
                if not doc["latest_version_id"]:
                    say(f"  no text for {item['document_id']}, not adopted")
                    continue
                await call("PUT", f"/api/v1/workspaces/{TENANT}/adoptions/{doc['latest_version_id']}", PO_APPROVER,
                           json={k: item[k] for k in ("adopted", "legal_status", "authority_level", "notes")})
            say("legal status set")

            slots = (await call("GET", f"/api/v1/workspaces/{TENANT}/slots", PO_APPROVER, params={"limit": 100})).json()["items"]
            for key, doc_id in json.loads((UK / "slots.json").read_text()).items():
                slot = next(s for s in slots if s["key"] == key)
                await call("PATCH", f"/api/v1/slots/{slot['id']}", PO_APPROVER, json={"status": "filled", "document_id": doc_id})
            say("slots linked")

            snap = (await call("POST", f"/api/v1/workspaces/{TENANT}/kb-snapshots", PO_APPROVER, json={"label": "UK library", "note": None})).json()
            async with app.state.rt.sessions() as db, db.begin():
                ctx = _ctx(db, TENANT)
                ws = await STORES["workspace"].require(ctx, TENANT, "Workspace")
                await STORES["workspace"].save(ctx, ws.model_copy(update={"active_kb_snapshot_id": snap["id"]}))
            say(f"snapshot {snap['id']} ({snap['item_count']} versions) is active")

            ws = (await call("GET", f"/api/v1/workspaces/{TENANT}", PO_APPROVER)).json()
            active = (await call("GET", f"/api/v1/pack-versions/{ws['active_pack_version_id']}", PO_APPROVER)).json() if ws.get("active_pack_version_id") else None
            pack = json.loads((UK / "pack.json").read_text())
            if active and active["document"] == pack:
                say("the UK pack is already active")
            else:
                draft = (await call("POST", f"/api/v1/workspaces/{TENANT}/packs", PO_AUTHOR, json={"based_on_version_id": ws["active_pack_version_id"]})).json()
                saved = (await call("PUT", f"/api/v1/pack-versions/{draft['id']}", PO_AUTHOR, json={"document": pack}, headers={"If-Match": f'"{draft["content_hash"]}"'})).json()
                v = (await call("POST", f"/api/v1/pack-versions/{draft['id']}/validate", PO_AUTHOR)).json()
                for issue in v["issues"]:
                    say(f"  validation {issue['severity']}: {issue['message'] if 'message' in issue else issue}")
                if not v["valid"]:
                    return 1
                scenarios = (await call("GET", f"/api/v1/workspaces/{TENANT}/scenarios", PO_APPROVER, params={"limit": 50})).json()["items"] if False else None
                async with app.state.rt.sessions() as db:
                    scen = [s.id for s in await STORES["scenario"].list(_ctx(db, TENANT)) if s.kind == "normal"]
                await call("POST", f"/api/v1/pack-versions/{draft['id']}/simulate", PO_APPROVER, json={"scenario_ids": scen, "execution": "replay"})
                for _ in range(40):  # the simulation is scheduled a few seconds ahead
                    await worker.run_due(limit=50)
                    if (await call("GET", f"/api/v1/pack-versions/{draft['id']}", PO_APPROVER)).json()["state"] == "simulated":
                        break
                    await asyncio.sleep(1)
                state = (await call("GET", f"/api/v1/pack-versions/{draft['id']}", PO_APPROVER)).json()["state"]
                say(f"pack state after simulation: {state}")
                await call("POST", f"/api/v1/pack-versions/{draft['id']}/approve", PO_APPROVER, json={"reason": "UK checks drawn from MHRA guidance and checked against the UK library."})
                await call("POST", f"/api/v1/pack-versions/{draft['id']}/activate", PO_APPROVER)
                say(f"UK pack {draft['id']} is active")
    finally:
        await app.state.rt.engine.dispose()
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
