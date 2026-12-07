"""Repeated page headers and footers are found even when a mixed English-Arabic footer maps its Arabic letters differently per page."""
from app.knowledge.layout import _margin_key


def test_mixed_footer_variants_share_one_key():
    good = "Emirates Drug Establishment, Abu Dhabi, United Arab Emirates | المتحدة العربية الإمارات ، أبوظبي للدواء"
    broken = "Emirates Drug Establishment, Abu Dhabi, United Arab Emirates | المتحدة ةᘭᗖᖁالع الإمارات ، ᢝᢔᣎأبوظ للدواء"
    assert _margin_key(good) == _margin_key(broken)


def test_english_and_arabic_lines_keep_their_whole_text():
    assert _margin_key("Page 3 of 10 - Annex A") == "page # of # - annex a"
    assert _margin_key("Annex B") != _margin_key("Annex C")
    assert _margin_key("مؤسسة الإمارات للدواء 12") == "مؤسسة الإمارات للدواء #"
    assert _margin_key("وزارة الصحة") != _margin_key("وزارة الداخلية")


def test_a_short_latin_word_does_not_switch_to_latin_only():
    assert _margin_key("مؤسسة EDE الإمارات") != _margin_key("وزارة EDE الصحة")


def test_font_bullets_read_as_bullets():
    from app.knowledge.layout import _clean

    assert _clean("help applicants:  Apply  Save") == "help applicants: • Apply • Save"
    assert _clean(" stays") == " stays"  # other private-use codes are still caught by the quality gate
