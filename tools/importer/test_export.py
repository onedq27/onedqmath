import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from export_youtube import clean_statement, topic_for

D001 = """A square of side 2 and two quarter circles drawn from opposite corners.
What is the area where they overlap? Pause and try it before the solution appears."""
D020 = """Count every triangle in the picture — big ones too.
Write your answer in the comments!"""


def test_clean_statement_001():
    assert clean_statement(D001) == (
        "A square of side 2 and two quarter circles drawn from opposite corners. "
        "What is the area where they overlap?"
    )


def test_clean_statement_020():
    assert clean_statement(D020) == "Count every triangle in the picture — big ones too."


def test_clean_statement_drops_both_sentences():
    out = clean_statement(D001 + " Write your answer in the comments!")
    assert "Pause and try it" not in out
    assert "Write your answer" not in out


def test_topic_for():
    assert topic_for(["geometry", "math", "shorts"]) == "Geometry"
    assert topic_for(["algebra", "math"]) == "Algebra"
    assert topic_for(["puzzle", "math", "matchstick"]) == "Puzzles"
