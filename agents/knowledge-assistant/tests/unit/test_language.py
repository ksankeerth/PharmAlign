from app.chat.language import arabic_share, is_arabic


def test_arabic_question_is_arabic():
    assert is_arabic("ما هي مدة صلاحية الموافقة التسويقية للدواء؟")


def test_english_with_a_quoted_arabic_term_passes():
    assert not is_arabic("What does it cost to bring in raw materials (المواد الخام) under an import permit?")


def test_no_letters_pass():
    assert not is_arabic("hi")
    assert not is_arabic("")
    assert not is_arabic("12345 ???")
    assert arabic_share("") == 0.0


def test_boundary_is_above_thirty_percent():
    assert arabic_share("abcdefg" + "ابج") == 0.3
    assert not is_arabic("abcdefg" + "ابج")
    assert is_arabic("abcdef" + "ابجد")
