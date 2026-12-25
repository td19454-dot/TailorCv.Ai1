"""Which users have a base cover letter being written right now.

Uploading a resume answers as soon as the resume is saved; the master cover
letter it gets is written afterwards, in the background (~30 s: an LLM call and
a PDF render). The profile page reads this to show "being written" on its
Cover Letter card and to know when to stop waiting.

In memory, in this process. That holds because the app runs as one uvicorn
process (Procfile, render.yaml). A restart mid-letter loses the entry: the
page then offers "Create cover letter" again, which is the right fallback.
With several workers this would have to move to the database.
"""

from __future__ import annotations

import time

WRITING = "writing"
FAILED = "failed"

# A letter still "writing" after this long is a task that died without a word.
STALE_AFTER_S = 5 * 60

_jobs: dict[int, dict] = {}


def start(user_id: int) -> None:
    """A letter is being written for this user from now."""
    _jobs[int(user_id)] = {"state": WRITING, "at": time.time()}


def finish(user_id: int) -> None:
    """Written (or no longer wanted): nothing to wait for."""
    _jobs.pop(int(user_id), None)


def fail(user_id: int, message: str = "") -> None:
    """Writing failed: the page says so until the next attempt."""
    _jobs[int(user_id)] = {"state": FAILED, "at": time.time(), "message": message}


def state(user_id: int) -> str:
    """'writing', 'failed' or '' for this user."""
    job = _jobs.get(int(user_id))
    if not job:
        return ""
    if job["state"] == WRITING and time.time() - job["at"] > STALE_AFTER_S:
        _jobs.pop(int(user_id), None)
        return ""
    return job["state"]


def message(user_id: int) -> str:
    """Why the last attempt failed, when it did."""
    job = _jobs.get(int(user_id)) or {}
    return job.get("message", "") if job.get("state") == FAILED else ""
