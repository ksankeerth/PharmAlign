"""Which language a message is written in, from the script alone, with no model call. Nothing is refused for its language.

Rule: a message is Arabic when more than 30% of its letters are Arabic script. A short Arabic term inside an English
sentence does not make it Arabic. Arabic written in Latin letters (Arabizi) is not detected here: it gets English fixed
replies, and the answer model is told to answer in the language of the question.
"""

ARABIC = (
    (0x0600, 0x06FF),
    (0x0750, 0x077F),
    (0x08A0, 0x08FF),
    (0xFB50, 0xFDFF),
    (0xFE70, 0xFEFF),
)
THRESHOLD = 0.30


def _is_arabic(char: str) -> bool:
    code = ord(char)
    return any(low <= code <= high for low, high in ARABIC)


def arabic_share(text: str) -> float:
    """Arabic-script letters divided by all letters. 0.0 when there are no letters."""
    letters = [c for c in text if c.isalpha()]
    if not letters:
        return 0.0
    return sum(1 for c in letters if _is_arabic(c)) / len(letters)


def is_arabic(text: str) -> bool:
    return arabic_share(text) > THRESHOLD
