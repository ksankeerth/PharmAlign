"""The UK copy of the CagriSema case (demo/uk/cagrisema) fits the contracts and is marked SYNTHETIC."""
import hashlib
import json
from pathlib import Path

from pharmalign_contracts.server import models as m

SRC = Path(__file__).resolve().parents[2] / "demo" / "uk" / "cagrisema"


def rows(name: str) -> list[dict]:
    return json.loads((SRC / f"{name}.json").read_text())


def test_every_row_is_a_valid_record_of_the_uk_workspace():
    models = {"case": m.CaseDetail, "party": m.Party, "medicine": m.Medicine, "case_sequence": m.Sequence, "dossier_document": m.DossierDocument, "dossier_page": m.DossierPage}
    for name, model in models.items():
        for row in rows(name):
            assert row["tenant_id"] == "ws-gb"
            if name in ("case", "case_sequence"):
                continue  # times are written as {"$t": seconds}; the seed loader resolves them
            model.model_validate(row["doc"])
    case = rows("case")[0]["doc"]
    assert case["id"] == "CASE-5001" and case["pack_version_id"] == "pv-gb-3" and case["route"] == "standard"
    assert case["applicant_party_id"] == rows("party")[0]["doc"]["id"]


def test_chunks_match_pages_and_hashes_and_say_synthetic():
    pages = {(r["doc"]["document_id"], r["doc"]["page"]): r["doc"]["text"] for r in rows("dossier_page")}
    chunks = rows("dossier_chunk")
    assert len(chunks) == len(pages) == 23
    for c in chunks:
        assert c["text"] == pages[(c["document_id"], c["page"])]
        assert c["text_hash"] == "sha256:" + hashlib.sha256(c["text"].encode()).hexdigest()
    for doc in {c["document_id"] for c in chunks}:
        assert any("SYNTHETIC" in c["text"] or "synthetic" in c["text"] for c in chunks if c["document_id"] == doc)


def test_no_uae_wording_is_left():
    text = (SRC / "dossier_chunk.json").read_text()
    for word in ("UAE", "AED", "Arabic", "Emirates", "e-dirham"):
        assert word not in text
