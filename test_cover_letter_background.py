"""A resume upload answers at once; its cover letter is written afterwards.

The upload used to wait for the master cover letter (an LLM call and a PDF,
~30 s) before answering, so the profile page said "Uploading…" for half a
minute about a resume that was saved in a second. Now the letter is written
after the response, and the profile page's Cover Letter card shows it being
written until it lands.

Locks down:
  - the upload route hands the letter to a background task, never awaits it;
  - the status endpoint says "writing", then the letter, or "failed";
  - a background letter is thrown away if, by the time it is written, the
    resume was replaced or the person uploaded their own letter (onboarding
    allows exactly that, right after the resume) — it must never overwrite it;
  - a failure leaves an earlier letter where it was.

No API key, no database, no files outside a temp folder: main's database,
LLM, PDF and storage calls are replaced with fakes.
Run:  python test_cover_letter_background.py
"""

import asyncio
import inspect
import json
import os
import sys
import tempfile
import time
import traceback
import types
from pathlib import Path

import cover_letter_jobs
import main

ROOT = Path(__file__).resolve().parent
TMP = tempfile.mkdtemp(prefix="tcv_cover_test_")


class FakeUser:
    def __init__(self):
        self.id = 4242
        self.base_resume_path = os.path.join(TMP, "resume_a.pdf")
        self.base_cover_template = "classic"
        self.base_cover_letter_path = None
        self.base_cover_letter_filename = None
        self.base_cover_letter_generated_at = None


class FakeQuery:
    def __init__(self, user):
        self.user = user

    def filter(self, *a, **k):
        return self

    def first(self):
        return self.user


class FakeDB:
    def __init__(self, user):
        self.user = user

    def query(self, *a, **k):
        return FakeQuery(self.user)

    def commit(self):
        pass

    def close(self):
        pass


class FakeHTML:
    def __init__(self, string="", base_url=None):
        self.string = string

    def write_pdf(self, path):
        Path(path).write_bytes(b"%PDF-1.4 fake letter")


def setup(user, on_llm=None, llm_fails=False):
    """Fakes for everything _write_base_cover_letter reaches outside itself."""
    removed = []

    async def ensure_file_async(path):
        return True

    async def get_resume_response(prompt, model=None, temperature=None):
        if on_llm:
            on_llm(user)
        if llm_fails:
            raise RuntimeError("model down")
        return json.dumps({"cover_letter": "Dear team, ...", "name": "A B", "email": "a@b.c", "location": "Kolkata"})

    main.get_db = lambda: FakeDB(user)
    main.document_store.ensure_file_async = ensure_file_async
    main.document_store.store_file = lambda path: None
    main.document_store.remove_file = lambda path: removed.append(path)
    main.extract_pdf_text = lambda path: "Experienced engineer. " * 10
    main.get_resume_response = get_resume_response
    main._render_cover_letter_html = lambda *a, **k: "<p>letter</p>"
    main.resumes_dir = TMP
    main.request_semaphore = asyncio.Semaphore(5)
    sys.modules["weasyprint"] = types.SimpleNamespace(HTML=FakeHTML)
    cover_letter_jobs.finish(user.id)
    return removed


def run_bg(user):
    asyncio.run(main._write_base_cover_letter_in_background(user.id))


def status(user):
    req = types.SimpleNamespace(session={"user_id": user.id})
    res = asyncio.run(main.get_base_cover_letter(req))
    return json.loads(res.body)


def test_the_upload_route_never_waits_for_the_letter():
    src = inspect.getsource(main.set_extension_base_resume)
    assert "await _write_base_cover_letter" not in src, "the letter must not hold the upload's answer"
    assert "BackgroundTask(_write_base_cover_letter_in_background, user_id)" in src
    assert "cover_letter_jobs.start(user_id)" in src, "marked writing before the page reloads and asks"
    assert '"cover_letter": "writing"' in src


def test_written_in_the_background_it_lands_and_the_wait_ends():
    user = FakeUser()
    setup(user)
    cover_letter_jobs.start(user.id)
    assert status(user)["writing"] is True
    run_bg(user)
    assert user.base_cover_letter_path and user.base_cover_letter_path.startswith(TMP)
    assert os.path.exists(user.base_cover_letter_path)
    s = status(user)
    assert s["writing"] is False and s["failed"] is False and s["has_base_cover_letter"] is True, s


def test_a_resume_replaced_while_it_was_written_throws_the_letter_away():
    user = FakeUser()
    removed = setup(user, on_llm=lambda u: setattr(u, "base_resume_path", os.path.join(TMP, "resume_b.pdf")))
    run_bg(user)
    assert user.base_cover_letter_path is None, "a letter for the old resume must not be stored"
    assert removed, "its stored copy is removed"
    assert not any(os.path.exists(p) for p in removed)
    assert cover_letter_jobs.state(user.id) == ""


def test_their_own_letter_uploaded_meanwhile_is_never_overwritten():
    user = FakeUser()
    own = os.path.join(TMP, "my_own_letter.pdf")

    def they_upload_their_own(u):
        u.base_cover_letter_path = own
        cover_letter_jobs.finish(u.id)       # what upload_base_cover_letter does

    setup(user, on_llm=they_upload_their_own)
    run_bg(user)
    assert user.base_cover_letter_path == own
    assert status(user)["writing"] is False


def test_a_failure_says_so_and_leaves_the_earlier_letter():
    user = FakeUser()
    earlier = os.path.join(TMP, "earlier_letter.pdf")
    user.base_cover_letter_path = earlier
    setup(user, llm_fails=True)
    run_bg(user)
    assert user.base_cover_letter_path == earlier
    s = status(user)
    assert s["failed"] is True and s["writing"] is False, s
    assert "cover letter" in s["error"].lower()


def test_a_failure_after_their_own_upload_is_not_reported():
    user = FakeUser()

    def they_upload_their_own(u):
        u.base_cover_letter_path = os.path.join(TMP, "own.pdf")
        cover_letter_jobs.finish(u.id)

    setup(user, on_llm=they_upload_their_own, llm_fails=True)
    run_bg(user)
    assert status(user)["failed"] is False, "their letter is in place: nothing failed for them"


def test_a_letter_still_writing_after_the_limit_is_given_up():
    cover_letter_jobs.start(77)
    cover_letter_jobs._jobs[77]["at"] = time.time() - cover_letter_jobs.STALE_AFTER_S - 1
    assert cover_letter_jobs.state(77) == ""


def test_the_profile_card_shows_it_being_written():
    html = (ROOT / "templates" / "profile.html").read_text(encoding="utf-8")
    assert "{% if cover_writing %}" in html
    assert "Your cover letter is being written from your resume" in html
    js = (ROOT / "static" / "profile_page.js").read_text(encoding="utf-8")
    assert "watchCoverLetter()" in js
    assert "writing a matching cover letter — about half a minute" not in js, "the upload no longer waits on it"
    router = (ROOT / "routers" / "profile_page.py").read_text(encoding="utf-8")
    assert '"cover_writing": cover_letter_jobs.state(user.id) == cover_letter_jobs.WRITING' in router


tests = [
    test_the_upload_route_never_waits_for_the_letter,
    test_written_in_the_background_it_lands_and_the_wait_ends,
    test_a_resume_replaced_while_it_was_written_throws_the_letter_away,
    test_their_own_letter_uploaded_meanwhile_is_never_overwritten,
    test_a_failure_says_so_and_leaves_the_earlier_letter,
    test_a_failure_after_their_own_upload_is_not_reported,
    test_a_letter_still_writing_after_the_limit_is_given_up,
    test_the_profile_card_shows_it_being_written,
]

if __name__ == "__main__":
    failed = 0
    for t in tests:
        try:
            t()
            print(f"PASS  {t.__name__}")
        except Exception:
            failed += 1
            print(f"FAIL  {t.__name__}")
            traceback.print_exc()
    print(f"\n{len(tests) - failed}/{len(tests)} passed")
    sys.exit(1 if failed else 0)
