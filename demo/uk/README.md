# United Kingdom setup

Sets up the United Kingdom (workspace `ws-gb`, MHRA) the way `demo/new-country` sets up Bahrain, with no agent code changed. Everything is data:

| File | Holds |
|---|---|
| `workspace.json` | Name, authority ("MHRA (demonstration workspace, not an MHRA system)"), English only, `Europe/London`, calendar days |
| `adoptions.json` | Legal status and level of the 31 documents (28 UK, plus H-S05, G-01, G-02) |
| `slots.json` | Which document fills which required slot (7 of the 14; the rest stay open) |
| `pack.json` | The UK pack: 10 checks, each citing a UK or ICH document in the library |

The 10 checks: SAFE-01 (safe to read), DOOR-01 (eCTD modules 1 to 5, UK-06 3.2), DOOR-02 (fee invoice paid, UK-05 6.2), QUAL-03 (stability report present, G-01), ROUTE-01 (reference regulator for the International Recognition Procedure, H-S05 s.3), WATCH-01 (no foreign suspension), QUAL-07 (25 C / 60% RH for 12 months, general case of G-01), LBL-02 (leaflet consistent with the SmPC, plain English, UK-11), PV-01 (QPPV and UK PSMF number, UK-09), PV-02 (MAH established in the UK or EU/EEA, UK-10).

Build, on an empty database after `alembic upgrade head` and `python -m app.seed --reset`:

```sh
cd server
export PYTHONPATH=. PHARMALIGN_ENV=simulation PHARMALIGN_EMBEDDER=gemini-embedding-001 PHARMALIGN_LIBRARY_TENANT=ws-gb PHARMALIGN_LIBRARY_DIR=<UK-KB>/knowledge/documents
uv run python scripts/keep_workspace.py ws-gb --documents UK-01 ... UK-28 H-S05 G-01 G-02   # drop the UAE library and other countries
uv run python scripts/add_documents.py UK-01 ... UK-28 --country GB
uv run python scripts/load_batch.py UK-01 ... UK-28 H-S05 G-01 G-02
uv run python scripts/setup_uk.py
```
