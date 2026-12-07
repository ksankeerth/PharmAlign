"""Loads one batch of library documents by id, with the normal ingestion (trial, review, full run, adoption, new snapshot).

    PHARMALIGN_ENV=simulation PHARMALIGN_LIBRARY_DIR=<folder> uv run python scripts/load_batch.py A-01 B-06 ...

Only adds new versions: cases and records stay as they are. Prints seconds per document and a summary line.
"""
import asyncio
import sys
import time

from app.config import Settings
from app.seed_library import LIBRARY_DIR, find_files, load_library


async def main(ids: list[str]) -> int:
    started = time.monotonic()
    last = [started]

    def say(line: str) -> None:
        now = time.monotonic()
        print(f"[{now - last[0]:6.1f}s] {line}", flush=True)
        last[0] = now

    result = await load_library(Settings(), find_files(LIBRARY_DIR, ids), say=say)
    print(f"DONE ingested={len(result['ingested'])} skipped={len(result['skipped'])} "
          f"chunks={sum(result['ingested'].values())} seconds={time.monotonic() - started:.0f} snapshot={result['snapshot_id']}")
    for doc_id, why in result["skipped"].items():
        print(f"SKIPPED {doc_id}: {why}")
    return 0 if not result["skipped"] else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main(sys.argv[1:])))
