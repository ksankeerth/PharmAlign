"""The country comes from settings: the UAE defaults give the texts as written, another country never sees "UAE"."""
from app.chat import answer, country

UK = {"PHARMALIGN_KA_COUNTRY": "UK", "PHARMALIGN_KA_REGION": ""}


def test_defaults_are_the_uae_texts():
    assert country.is_default({})
    assert country.localise("UAE law", {}) == "UAE law"
    assert answer.WHOSE_LAW_UAE in answer.SYSTEM_UAE


def test_another_country_never_sees_uae_or_the_gulf(monkeypatch):
    for k, v in UK.items():
        monkeypatch.setenv(k, v)
    text = answer.system_prompt()
    assert "UAE" not in text and "GCC" not in text and "Gulf" not in text
    assert "not UK law" in text
    assert answer.jurisdiction_label({"jurisdiction": "UK"}, frozenset({"uk"})) == "UK"
    assert answer.jurisdiction_label({"jurisdiction": "-", "issuer": "GCC"}, frozenset({"uk"})) == "not UK"


def test_no_suggestion_lists_written_for_the_uae_elsewhere(monkeypatch):
    from app.chat.topics import suggestions_for

    assert suggestions_for(["Which narcotic medicines are controlled?"])
    monkeypatch.setenv("PHARMALIGN_KA_COUNTRY", "UK")
    assert suggestions_for(["Which narcotic medicines are controlled?"]) == ()
