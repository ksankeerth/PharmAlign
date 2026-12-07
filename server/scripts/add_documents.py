"""Adds documents from the knowledge manifest to the library catalogue, under their manifest ids, so load_batch.py can load them.

    cd server && PYTHONPATH=. uv run python scripts/add_documents.py J-01 J-02 [--seed-file] [--country GB]

Writes each one to the database the settings point at (if it is not there yet), with no version. With --seed-file it also writes
demo/seed/document.json (if it is not there yet). A document is shared unless --country is given: then a document whose manifest
jurisdiction is that country's (UK for GB) goes on that country's own shelf. Loading the text is a separate step: scripts/load_batch.py.
"""
import asyncio
import csv
import json
import sys
from datetime import datetime, timezone

from pharmalign_contracts.server import models as m

from app.config import Settings
from app.db import make_engine, make_sessions
from app.seed import SEED_DIR, _ctx
from app.seed_library import TENANT
from app.stores import STORES
from pathlib import Path

MANIFESTS = Path(__file__).resolve().parents[2] / "knowledge" / "manifests"


def manifest_rows(ids: list[str]) -> dict[str, dict]:
    rows = {}
    for path in sorted(MANIFESTS.glob("*.csv")):
        with path.open(newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                if row.get("id") in ids:
                    rows.setdefault(row["id"], row)
    return rows


OWN_JURISDICTION = {"GB": "UK", "AE": "UAE"}


def document_of(row: dict, country: str | None = None) -> m.Document:
    own = country is not None and row["jurisdiction"] == OWN_JURISDICTION.get(country, country)
    return m.Document(
        id=row["id"], title=row["title"], title_local=row.get("title_ar") or None, issuer=row["issuer"], jurisdiction=row["jurisdiction"],
        shelf="country" if own else "shared", doc_type=row["doc_type"], language=row["language"], source_url=row.get("source_url") or None,
        watch_url=row.get("watch_url") or None, update_pattern=row.get("update_pattern") or "versioned", sharing_rights="unknown",
        slot_id=None, latest_version_id=None, created_at=datetime.now(timezone.utc), next_check_on=None)


async def main(ids: list[str], seed_file_too: bool = False, country: str | None = None) -> int:
    rows = manifest_rows(ids)
    missing = [i for i in ids if i not in rows]
    if missing:
        print(f"not in the manifest: {missing}")
        return 1
    docs = [document_of(rows[i], country) for i in ids]

    settings = Settings()
    engine = make_engine(settings.database_url)
    sessions = make_sessions(engine)
    async with sessions() as db, db.begin():
        ctx = _ctx(db, TENANT)
        for doc in docs:
            if await STORES["document"].get(ctx, doc.id):
                print(f"{doc.id}: already in the database")
            else:
                STORES["document"].add(ctx, doc, country=country if doc.shelf == "country" else None)
                print(f"{doc.id}: added to the database")

    if not seed_file_too:
        await engine.dispose()
        return 0
    seed_file = SEED_DIR / "document.json"
    seeded = json.loads(seed_file.read_text())
    have = {r["doc"]["id"] for r in seeded}
    for doc in docs:
        if doc.id in have:
            print(f"{doc.id}: already in {seed_file.name}")
            continue
        row = json.loads(doc.model_dump_json())
        row["created_at"] = {"$t": -9000000}  # the seed stores times relative to when it is loaded
        seeded.append({"country": country if doc.shelf == "country" else None, "doc": row})
        print(f"{doc.id}: added to {seed_file.name}")
    lines = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in seeded)
    seed_file.write_text("[\n" + lines + "\n]\n")
    await engine.dispose()
    return 0


if __name__ == "__main__":
    args = sys.argv[1:]
    country = args[args.index("--country") + 1] if "--country" in args else None
    ids = [a for i, a in enumerate(args) if not a.startswith("--") and not (i and args[i - 1] == "--country")]
    sys.exit(asyncio.run(main(ids, "--seed-file" in args, country)))
