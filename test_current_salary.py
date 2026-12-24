"""Current salary: a profile answer, carried to the extension's answer bank.

Forms ask "Current CTC" / "Current salary" as often as the expected one, and
the profile held only the expected. The extension now fills a current-salary
question from this answer alone — never the expected salary, never a guess.

Run: python test_current_salary.py
"""
import asyncio
import pathlib
import sys
import traceback

from auto_apply.profile import _profile_to_dict, answer_bank, build_applicant_profile
from models import UserApplyProfile


def _bank(profile):
    snap = {"name": "A B", "email": "a@example.com", "resume_text": "",
            "profile": profile, "qa_entries": []}
    return answer_bank(asyncio.run(build_applicant_profile(snap, narrative=False)))


def test_the_column_exists():
    assert "current_salary" in UserApplyProfile.__table__.columns
    assert UserApplyProfile.__table__.columns["current_salary"].type.length == 60


def test_startup_adds_the_column_to_an_existing_table():
    # No Alembic: _ensure_apply_profile_columns must ALTER it in, or production breaks.
    src = pathlib.Path(__file__).with_name("main.py").read_text(encoding="utf-8")
    start = src.index("def _ensure_apply_profile_columns")
    body = src[start:src.index("\ndef ", start + 10)]
    assert '"current_salary" not in cols' in body
    assert "ADD COLUMN current_salary VARCHAR(60)" in body


def test_the_profile_page_has_the_field_next_to_expected_salary():
    from routers.profile_page import ALL_SPECS, SECTIONS
    spec = ALL_SPECS["currentSalary"]
    assert spec.column == "current_salary"
    assert spec.label == "Current salary"
    availability = next(specs for key, _, specs in SECTIONS if key == "availability")
    keys = [s.key for s in availability]
    assert keys.index("currentSalary") == keys.index("expectedSalary") + 1, keys


def test_a_saved_row_reaches_the_answer_bank():
    prof = UserApplyProfile(current_salary="8 LPA", expected_salary="12 LPA")
    snap = _profile_to_dict(prof)
    assert snap["current_salary"] == "8 LPA"
    bank = _bank(snap)
    assert bank["current_salary"] == "8 LPA"
    assert bank["expected_salary"] == "12 LPA"


def test_nothing_saved_is_never_filled_in():
    bank = _bank({"expected_salary": "12 LPA"})
    assert not bank.get("current_salary"), "never the expected salary, never a guess"


def main() -> int:
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    passed, failures = 0, []
    for t in tests:
        try:
            t()
            passed += 1
            print(f"  PASS  {t.__name__}")
        except Exception as exc:  # noqa: BLE001 - report every failure
            failures.append((t.__name__, exc))
            print(f"  FAIL  {t.__name__}: {exc}")
            traceback.print_exc()
    print(f"\n{passed}/{len(tests)} passed, {len(failures)} failed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
