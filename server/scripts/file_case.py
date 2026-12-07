"""Files the synthetic CagriSema case (CASE-5001) in the UK workspace, from the files in demo/uk/cagrisema/.

    PHARMALIGN_ENV=simulation PHARMALIGN_DATABASE_URL=... PYTHONPATH=. uv run python scripts/file_case.py

The API opens a case from file names only (POST /api/v1/cases), and it has no route that stores page text or creates a company or a medicine,
so a dossier cannot arrive through it. This script adds the rows a company's portal would have delivered: the company, the medicine, the case,
its first sequence, the 15 documents with their pages and chunks. It only adds. It pins the case to the workspace's active pack and
knowledge snapshot, the way POST /api/v1/cases does, and it stops if the case already exists. Then the review is started through the API.
Everything in the files is SYNTHETIC. It is the UAE dossier with the Module 1 details a UK filing would change (see demo/uk/cagrisema/CHANGES.md).
"""
import asyncio
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from pharmalign_contracts.server import models as m

from app import audit
from app.config import Settings
from app.context import TIMELINE
from app.db import make_engine, make_sessions
from app.seed import _ctx, resolve
from app.stores import STORES
from app.tables import ROW

SRC = Path(__file__).resolve().parents[2] / "demo" / "uk" / "cagrisema"
TENANT, CASE = "ws-gb", "CASE-5001"


async def main() -> int:
    settings = Settings()
    if settings.env != "simulation":
        print("Needs PHARMALIGN_ENV=simulation.", file=sys.stderr)
        return 2
    now = datetime.now(timezone.utc)
    read = lambda name: resolve(json.loads((SRC / f"{name}.json").read_text()), now)
    engine = make_engine(settings.database_url)
    try:
        async with make_sessions(engine)() as db, db.begin():
            ctx = _ctx(db, TENANT)
            if await db.get(ROW["case"], CASE) is not None:
                print(f"{CASE} already exists: nothing to do.")
                return 0
            ws = await STORES["workspace"].require(ctx, TENANT, "Workspace")
            if not ws.active_pack_version_id or not ws.active_kb_snapshot_id:
                print("The workspace has no active pack or knowledge snapshot.", file=sys.stderr)
                return 1
            for name in ("party", "medicine", "case", "case_sequence", "dossier_document", "dossier_page"):
                for row in read(name):
                    doc = dict(row["doc"])
                    if name == "case":
                        doc.update(pack_version_id=ws.active_pack_version_id, kb_snapshot_id=ws.active_kb_snapshot_id)
                    extras = {k: v for k, v in row.items() if k not in ("tenant_id", "doc", "id")}
                    if name == "party" and await STORES["party"].get(ctx, doc["id"]) is not None:
                        continue
                    if name == "medicine" and await STORES["medicine"].get(ctx, doc["id"]) is not None:
                        continue
                    STORES[name].add(ctx, doc, id=row.get("id"), **extras)
                await db.flush()
            for c in read("dossier_chunk"):
                db.add(ROW["dossier_chunk"](**c))
            await db.flush()
            TIMELINE.add(ctx, m.TimelineEvent(
                id="tl-5001-gb-01", at=now, kind="case_opened", summary="Case opened from a new registration on the standard route.", actor_type="system", actor_id="intake", object_ref=None,
            ), case_id=CASE)
            await audit.write(db, TENANT, [audit.AuditEntry(at=now, actor_type="connector", actor_id="portal", action="case_opened", object_type="case", object_id=CASE, case_id=CASE, after={"id": CASE, "source": "demo/uk/cagrisema"})])
        print(f"{CASE} filed in {TENANT}: 15 documents, 23 pages.")
        return 0
    finally:
        await engine.dispose()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
