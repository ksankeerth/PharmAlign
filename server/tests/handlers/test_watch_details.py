"""Details the foreign watch pages show: what people did with a notice's matches, sites, sources, coverage."""
import pytest

from .conftest import headers

pytestmark = pytest.mark.seeded


async def test_each_notice_says_whether_its_matches_still_need_a_person(http):
    notices = (await http.get("/api/v1/watch/notices", headers=headers("p-alex"))).json()["items"]
    matches = (await http.get("/api/v1/watch/matches?limit=200", headers=headers("p-alex"))).json()["items"]
    for n in notices:
        mine = [x for x in matches if x["notice_id"] == n["id"]]
        assert n["open_matches"] == sum(x["status"] == "open" for x in mine)
        assert (n["review_state"] == "review") == (n["open_matches"] > 0)
        assert (n["review_state"] == "no_match") == (not mine)


async def test_a_match_names_the_medicine_the_site_and_the_approval_relied_on(http):
    matches = {x["id"]: x for x in (await http.get("/api/v1/watch/matches?limit=200", headers=headers("p-alex"))).json()["items"]}
    by_case = matches["m-501-1"]
    assert by_case["target_label"] and "osartan" in by_case["target_label"]
    assert by_case["relied_on"]["approval_ref"] == "RAA-MA-57311"
    by_site = matches["m-490-1"]
    assert by_site["site"] == "Example Pharma, Plant 7 (synthetic)" and by_site["target_label"]
    notice = (await http.get("/api/v1/watch/notices/n-490", headers=headers("p-alex"))).json()
    assert all(x["site"] for x in notice["matches"])


async def test_a_source_has_a_name_people_can_tell_apart(http):
    body = {"regulator": "Reference Agency C (synthetic)", "kind": "manual", "check_every_minutes": 1440, "topic": "recalls"}
    made = await http.post("/api/v1/watch/sources", json=body, headers=headers("p-jordan", **{"Idempotency-Key": "src-name"}))
    assert made.status_code == 201, made.text
    assert made.json()["name"] == "Reference Agency C (synthetic) · recalls"
    named = await http.post("/api/v1/watch/sources", json={**body, "name": "Agency C recalls"}, headers=headers("p-jordan", **{"Idempotency-Key": "src-name-2"}))
    listed = {s["id"]: s for s in (await http.get("/api/v1/watch/sources", headers=headers("p-jordan"))).json()["items"]}
    assert listed[named.json()["id"]]["name"] == "Agency C recalls" and all(s["name"] for s in listed.values())


async def test_coverage_names_the_licences_it_cannot_match_and_the_sources_that_are_down(http):
    cov = (await http.get("/api/v1/watch/coverage", headers=headers("p-alex"))).json()
    assert [l["id"] for l in cov["unlinked_licences"]] == cov["licences_without_link"]
    assert all(l["medicine"] and l["gov_status"] for l in cov["unlinked_licences"])
    assert [s["id"] for s in cov["sources_not_delivering"]] == cov["unhealthy_sources"]
    assert all(s["regulator"] and s["health"] for s in cov["sources_not_delivering"])
