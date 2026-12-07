"""Cuts a seeded database down to one country's workspace, for a deployment that serves only that country.

    PYTHONPATH=. uv run python scripts/keep_workspace.py ws-gb --documents UK-01 UK-02 H-S05 ... [--keep-cases]

Needs a database user that may switch off triggers (the local container's user is a superuser). Run it on a database that was just seeded.
- every row of another workspace is deleted, and so are the seeded cases and records of this one (unless --keep-cases): the country starts with none, like a new one;
- the demo people move into this workspace, so the sign-in lands in it;
- every document not named by --documents is deleted, with its versions, chunks, vectors, adoptions and snapshot items;
- the workspace's snapshots are emptied of deleted documents, and it keeps a pack, which the setup step then replaces.
Never run it on a database that holds other countries' data worth keeping.
"""
import argparse
import asyncio

from sqlalchemy import text

from app.config import Settings
from app.db import make_engine, make_sessions

CASE_TABLES = [
    "agent_run_work", "agent_run", "agent_tool_log", "assistant_exchange", "assistant_session", "check_trace", "check_result", "confirmation", "conflict",
    "decision_signer", "decision", "delegation", "dossier_chunk", "dossier_page", "dossier_document", "fact", "foreign_notice_revision", "foreign_notice",
    "gap", "gap_analysis", "gap_signal", "job", "licence", "medicine", "notification_delivery", "party", "pipeline_run", "promotion", "proposal",
    "question", "reference_page", "reliance_basis", "recommendation_version", "review_comment", "review_thread", "simulation_comparison", "simulation",
    "spot_check", "waiver", "watch_incident", "watch_match", "watch_staged_item", "agent_health", "usage_report", "case", "case_sequence", "domain_event",
    "idempotency_key",
]


async def main(keep: str, documents: list[str], keep_cases: bool) -> None:
    engine = make_engine(Settings().database_url)
    async with make_sessions(engine)() as db, db.begin():
        await db.execute(text("SET LOCAL session_replication_role = replica"))
        tenant_tables = [r[0] for r in (await db.execute(text(
            "SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'tenant_id' AND table_name <> 'person'"))).all()]
        for table in tenant_tables:
            await db.execute(text(f'DELETE FROM "{table}" WHERE tenant_id <> :k'), {"k": keep})
        if not keep_cases:
            for table in CASE_TABLES:
                if table in tenant_tables:
                    await db.execute(text(f'DELETE FROM "{table}" WHERE tenant_id = :k'), {"k": keep})
        await db.execute(text("UPDATE person SET tenant_id = :k"), {"k": keep})
        await db.execute(text("DELETE FROM audit_head WHERE tenant_id <> :k"), {"k": keep})
        gone = "SELECT id FROM document_version WHERE document_id <> ALL(:docs)"
        p = {"docs": documents}
        for table, col in (("chunk_embedding", "chunk_id IN (SELECT id FROM chunk WHERE document_version_id IN (%s))"), ("chunk_terms", "chunk_id IN (SELECT id FROM chunk WHERE document_version_id IN (%s))")):
            await db.execute(text(f"DELETE FROM {table} WHERE {col % gone}"), p)
        for table in ("chunk", "document_file", "ingest_output", "quality_report", "document_review", "ingest_job", "kb_snapshot_item", "tenant_document_adoption"):
            await db.execute(text(f"DELETE FROM {table} WHERE document_version_id IN ({gone})"), p)
        await db.execute(text("DELETE FROM document_slot WHERE document_id IS NOT NULL AND document_id <> ALL(:docs)"), p)
        await db.execute(text("DELETE FROM document_version WHERE document_id <> ALL(:docs)"), p)
        await db.execute(text("DELETE FROM document WHERE id <> ALL(:docs)"), p)
        await db.execute(text("UPDATE kb_snapshot s SET item_count = (SELECT count(*) FROM kb_snapshot_item i WHERE i.snapshot_id = s.id)"))
        await db.execute(text("DELETE FROM mock_regulator_event"))
        for label, sql in (("workspaces", "SELECT string_agg(id, ',') FROM workspace"), ("people", "SELECT count(*) FROM person"), ("documents", "SELECT count(*) FROM document"),
                           ("versions", "SELECT count(*) FROM document_version"), ("chunks", "SELECT count(*) FROM chunk"), ("cases", 'SELECT count(*) FROM "case"')):
            print(label, (await db.execute(text(sql))).scalar())
    await engine.dispose()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("workspace")
    ap.add_argument("--documents", nargs="*", default=[])
    ap.add_argument("--keep-cases", action="store_true")
    a = ap.parse_args()
    asyncio.run(main(a.workspace, a.documents, a.keep_cases))
