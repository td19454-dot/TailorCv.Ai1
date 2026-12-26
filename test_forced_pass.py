"""The forced (resume) pass of the extension's autofill.

It now gets, besides the required fields still empty, any answer that would not
go into the form, optional ones included: "Do you have more than 3+ years of
experience?" refused the profile's "2" against Yes / No and was never shown to
a model (Databricks, Dec 2026). Optional fields may be left blank; a
type-to-search list (School) arrives with the searches tried instead of options.

No API key, no database. Run: python test_forced_pass.py
"""

import sys
import traceback

from routers.extension_autofill import (
    _FORCED_ANSWER_PROMPT, _fields_block, _forced_fields_block, _resolve_against_options,
)
from schemas import AutofillField, AutofillPlanRequest


def _field(**kw):
    base = {"i": 0, "label": "Question"}
    base.update(kw)
    return AutofillField(**base)


def test_required_and_optional_are_marked():
    block = _forced_fields_block([
        _field(i=3, label="Do you have more than 3+ years of experience?", required=True,
               options=["Yes", "No"]),
        _field(i=7, label="Pronouns", required=False, options=["He/him", "She/her"]),
    ])
    lines = block.splitlines()
    assert lines[0].startswith("3: Do you have more than 3+ years of experience? (required)"), lines[0]
    assert "[OPTIONS — pick exactly one of these: Yes | No]" in lines[0]
    assert lines[1].startswith("7: Pronouns (optional)"), lines[1]


def test_a_search_box_lists_the_searches_tried():
    searched = ['"Jadavpur University" → Jacksonville University | James Madison University',
                '"Jadavpur" → nothing']
    block = _forced_fields_block([_field(i=2, label="School", required=True, searched=searched)])
    assert "[SEARCH BOX — searches tried: " in block, block
    assert "Jacksonville University" in block and '"Jadavpur" → nothing' in block
    assert "OPTIONS" not in block


def test_options_win_over_searches():
    block = _forced_fields_block([_field(label="Degree", options=["Bachelor's"], searched=['"B" → x'])])
    assert "OPTIONS" in block and "SEARCH BOX" not in block


def test_the_first_call_block_is_unchanged():
    block = _fields_block([_field(i=1, label="Pronouns", required=False, searched=['"x" → y'])])
    assert block == "1: Pronouns", block


def test_prompt_carries_the_optional_and_search_rules():
    p = _FORCED_ANSWER_PROMPT
    assert "(optional): answer only when the resume or CANDIDATE_DATA clearly gives the answer" in p
    assert "do not\n  skip any" in p
    assert "[SEARCH BOX ...]" in p
    # A search word is another name for their own entry, never a generic word:
    # "University" filled School with "Aarhus University" (Databricks, Dec 2026).
    assert "only when it IS the candidate's own" in p
    assert 'Never a generic word ("University"' in p and "a city, or another institution's name" in p
    # Unchanged: skill questions follow the resume.
    assert "Years of experience with\n  Python?" in p
    p.format(job="j", candidate_json="{}", resume="r", fields_block="b")   # placeholders intact


def test_a_search_answer_reaches_the_writer_unchanged():
    f = _field(label="School", searched=['"Jadavpur" → Other'])
    assert _resolve_against_options("Other", f) == "Other"


def test_searched_is_bounded():
    try:
        AutofillPlanRequest(fields=[{"i": 0, "label": "School", "searched": ["a"] * 5}])
    except Exception:
        pass
    else:
        raise AssertionError("five searches accepted")
    try:
        _field(searched=["x" * 601])
    except Exception:
        pass
    else:
        raise AssertionError("a 601-character search line accepted")
    assert _field().searched == []


tests = [
    test_required_and_optional_are_marked,
    test_a_search_box_lists_the_searches_tried,
    test_options_win_over_searches,
    test_the_first_call_block_is_unchanged,
    test_prompt_carries_the_optional_and_search_rules,
    test_a_search_answer_reaches_the_writer_unchanged,
    test_searched_is_bounded,
]


def main():
    passed, failures = 0, []
    for t in tests:
        try:
            t()
            passed += 1
            print(f"  PASS  {t.__name__}")
        except Exception:
            failures.append(t.__name__)
            print(f"  FAIL  {t.__name__}")
            traceback.print_exc()
    print(f"\ntest_forced_pass: {passed}/{len(tests)} passed, {len(failures)} failed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
