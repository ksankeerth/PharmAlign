"""What people report from other pages: a possible gap from a no-source answer."""
import pytest

from .conftest import headers

pytestmark = pytest.mark.seeded


async def test_reporting_the_same_question_twice_counts_one_signal_and_tells_the_process_owner(http):
    body = {"question": "Are nicotine  vaping liquids allowed?", "searches": ["nicotine vaping liquids", "e-liquid registration"]}
    first = await http.post("/api/v1/workspaces/ws-ae/gap-signals", json=body, headers=headers("p-alex", **{"Idempotency-Key": "gap-1"}))
    assert first.status_code == 201, first.text
    again = await http.post("/api/v1/workspaces/ws-ae/gap-signals", json={**body, "question": "are nicotine vaping liquids allowed?"}, headers=headers("p-dana", **{"Idempotency-Key": "gap-2"}))
    assert again.json()["id"] == first.json()["id"] and again.json()["count"] == 2 and again.json()["kind"] == "no_source"
    signals = (await http.get("/api/v1/workspaces/ws-ae/gap-signals", headers=headers("p-sam"))).json()["items"]
    assert sum(s["detail"].casefold() == "are nicotine vaping liquids allowed?" for s in signals) == 1
    told = (await http.get("/api/v1/notifications", headers=headers("p-sam"))).json()["items"]
    assert any(n["title"] == "A possible gap was reported" for n in told)
    assert (await http.post("/api/v1/workspaces/ws-ae/gap-signals", json={"question": ""}, headers=headers("p-alex"))).status_code == 422


async def test_the_governed_comparison_states_its_verdict_and_row_details(http):
    cmp = (await http.get("/api/v1/simulations/compare?governed=sim-11&ungoverned=sim-12", headers=headers("p-jordan"))).json()
    assert cmp["verdict"] == {"question": "Can it reach a signature on a repealed law?", "governed": "No", "ungoverned": "Yes"}
    cited = next(r for r in cmp["rows"] if r["aspect"].startswith("Source cited"))
    assert cited["governed_detail"] == "A-01 · in force" and cited["ungoverned_detail"] == "A-11 · superseded"


async def test_each_demo_person_says_what_they_do_from_the_data(http):
    people = {p["person_id"]: p for p in (await http.get("/api/v1/demo-people", headers=headers("p-jordan"))).json()["items"]}
    assert all(p["description"] for p in people.values())
    alex = people["p-alex"]["description"]
    cases = (await http.get("/api/v1/cases?assigned_to=p-alex&limit=200", headers=headers("p-alex"))).json()["items"]
    assert alex == f"Works the case queue · {len(cases)} case{'' if len(cases) == 1 else 's'}"
