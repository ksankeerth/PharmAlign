"""Details the redesigned case pages show: where quotes sit, file fingerprints, thread notes, question topics."""
import pytest

from .conftest import headers

pytestmark = pytest.mark.seeded


async def test_a_check_names_the_file_page_and_language_of_each_quote(http):
    check = (await http.get("/api/v1/check-results/cr-1042-lbl-02", headers=headers("p-alex"))).json()
    sources = {s["anchor"]: s for s in check["evidence_sources"]}
    assert sources, check["evidence"]
    for e in check["evidence"]:
        s = sources[e["anchor"]]
        assert s["filename"].endswith(".pdf") and s["page"] == int(e["anchor"].rsplit(":p", 1)[1])
    assert {s["language"] for s in sources.values()} == {"en", "ar"}


async def test_a_new_document_keeps_the_file_fingerprint_it_arrived_with(http):
    fingerprint = "sha256:" + "9f3a" * 16
    body = {"documents": [{"filename": "stability-addendum.pdf", "blob_ref": "blob-1043-s2", "language": "en", "file_hash": fingerprint},
                          {"filename": "cover-note.pdf", "blob_ref": "blob-1043-s2b", "language": "en"}], "note": "Stability addendum."}
    seq = await http.post("/api/v1/cases/CASE-1043/sequences", json=body, headers=headers("p-alex", **{"Idempotency-Key": "seq-hash"}))
    assert seq.status_code == 201, seq.text
    docs = {d["id"]: d for d in (await http.get("/api/v1/cases/CASE-1043/documents", headers=headers("p-alex"))).json()["items"]}
    first, second = (docs[i] for i in seq.json()["document_ids"])
    assert first["file_hash"] == fingerprint and second["file_hash"] is None


async def test_a_resolved_thread_keeps_its_note_and_can_be_reopened(http):
    opened = await http.post("/api/v1/cases/CASE-1045/threads", json={"target": {"type": "case", "ref": "CASE-1045"}, "text": "Is the stability report attached?"}, headers=headers("p-alex"))
    thread = opened.json()
    done = await http.post(f"/api/v1/threads/{thread['id']}/resolve", json={"note": "Plant 2 on both."}, headers=headers("p-alex"))
    assert done.json()["resolution_note"] == "Plant 2 on both."
    listed = {t["id"]: t for t in (await http.get("/api/v1/cases/CASE-1045/threads", headers=headers("p-alex"))).json()["items"]}
    assert listed[thread["id"]]["resolution_note"] == "Plant 2 on both."

    empty = await http.post(f"/api/v1/threads/{thread['id']}/reopen", json={"reason": ""}, headers=headers("p-alex"))
    assert empty.status_code == 422
    again = await http.post(f"/api/v1/threads/{thread['id']}/reopen", json={"reason": "The new sequence changed it."}, headers=headers("p-alex"))
    body = again.json()
    assert again.status_code == 200, again.text
    assert body["status"] == "open" and body["resolution_note"] is None and body["comments"][-1]["text"] == "The new sequence changed it."
    gate = (await http.get("/api/v1/cases/CASE-1045/promotion-check", headers=headers("p-alex"))).json()
    assert any(g["guard"] == "no_open_threads" and not g["passed"] for g in gate["guards"])
    twice = await http.post(f"/api/v1/threads/{thread['id']}/reopen", json={"reason": "Again."}, headers=headers("p-alex"))
    assert twice.status_code == 409


async def test_a_question_says_what_it_asks_about_and_why(http):
    listed = (await http.get("/api/v1/cases/CASE-1042/questions", headers=headers("p-alex"))).json()["items"]
    drafted = next(q for q in listed if q["check_ids"] == ["QUAL-07", "SAME-01"])
    assert drafted["topic"] == "Long-term stability conditions and 1 more"
    assert drafted["rationale"].startswith("Long-term data at 25")

    mine = await http.post("/api/v1/cases/CASE-1042/questions", json={"check_ids": ["LBL-02"], "texts": {"en": "Which dose is right?"}, "topic": "Leaflet dose", "rationale": "The two leaflets differ."}, headers=headers("p-alex"))
    assert mine.status_code == 201, mine.text
    assert (mine.json()["topic"], mine.json()["rationale"]) == ("Leaflet dose", "The two leaflets differ.")
    edited = await http.patch(f"/api/v1/questions/{mine.json()['id']}", json={"texts": {"en": "Which dose is right, 500 mg or 1000 mg?"}}, headers=headers("p-alex"))
    assert edited.json()["topic"] == "Leaflet dose"


async def test_the_queue_says_where_each_case_is_and_what_the_ai_recommends(http):
    items = {c["id"]: c for c in (await http.get("/api/v1/cases?limit=200", headers=headers("p-alex"))).json()["items"]}
    assert items["CASE-1042"]["stage"] == "officer_review" and items["CASE-1042"]["recommendation_choice"]
    assert items["CASE-1042"]["open_questions"] >= 1
    assert items["CASE-1044"]["stage"] == "to_be_signed"
    stages = {c["stage"] for c in items.values()}
    assert stages <= {"received", "ai_checks", "officer_review", "ready_to_decide", "to_be_signed", "recording", "closed"}
    for c in items.values():
        if c["status"] == "in_review":
            gate = (await http.get(f"/api/v1/cases/{c['id']}/promotion-check", headers=headers("p-alex"))).json()
            assert (c["stage"] == "ready_to_decide") == gate["can_promote"], c["id"]


async def test_a_conflict_lists_each_value_with_the_file_and_page_it_came_from(http):
    current = next(r for r in (await http.get("/api/v1/cases/CASE-1042/recommendations", headers=headers("p-alex"))).json()["items"] if r["is_current"])
    dose = next(c for c in current["conflicts"] if c["fact"] == "leaflet_dose")
    assert len(dose["sides"]) == 2, dose
    assert {s["language"] for s in dose["sides"]} == {"en", "ar"} and all(s["filename"] and s["page"] for s in dose["sides"])


async def test_the_promotion_check_counts_draft_and_sent_questions(http):
    gate = (await http.get("/api/v1/cases/CASE-1042/promotion-check", headers=headers("p-alex"))).json()
    failing = [g for g in gate["guards"] if g["guard"] == "no_open_questions" and not g["passed"]]
    assert gate["questions_draft"] + gate["questions_sent"] == len(failing) and gate["questions_draft"] >= 1


async def test_the_signing_package_names_the_promoter_each_waived_check_and_each_source_that_is_down(http):
    pkg = (await http.get("/api/v1/cases/CASE-1044/signing-package", headers=headers("p-dana"))).json()
    assert pkg["promoted_by"] == "p-chris" and pkg["promoted_at"]
    waived = {c["id"] for c in pkg["checks"] if c["status"] == "waived"}
    assert waived and {w["check_result_id"] for w in pkg["waivers"]} == waived and all(w["check_id"] for w in pkg["waivers"])
    status = pkg["foreign_status"]
    assert status["sources_healthy"] == (status["unhealthy_sources"] == [])
    for s in status["unhealthy_sources"]:
        assert s["regulator"] in status["warning"]


async def test_a_spot_check_records_who_completed_it_and_when_and_counts_the_files(http):
    mine = (await http.get("/api/v1/spot-checks?status=open", headers=headers("p-alex"))).json()["items"]
    assert mine, "the seed has an open spot check for Alex"
    sc = mine[0]
    assert sc["case_files"] >= sc["evidence_files"] and sc["case_files"] > 0
    done = await http.post(f"/api/v1/spot-checks/{sc['id']}/complete", json={"status": "agree"}, headers=headers("p-alex"))
    assert done.status_code == 200, done.text
    assert done.json()["completed_by"] == "p-alex" and done.json()["completed_at"]
