"""The chat must know the portfolio and must not deny companies it does not know."""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("ANTHROPIC_API_KEY", "test")

import app as chat  # noqa: E402


@pytest.mark.parametrize("lang,guard", [("cs", "není úplný"), ("en", "not complete")])
def test_prompt_knows_hiring_companies_and_admits_the_list_is_partial(lang, guard):
    for company in ("BANDITS", "YASAN", "Anex", "Boski", "Knihobot", "Camperguru", "ACE"):
        assert company in chat.SYSTEM[lang]
    assert guard in chat.SYSTEM[lang]
