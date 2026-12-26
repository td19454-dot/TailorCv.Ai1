"""Backend for the Chrome extension's client-side application autofill.

The extension fills a form in the user's own tab; this router is only the brain.
The split is deliberate and is the whole security model:

  * The BROWSER owns everything about the DOM — finding fields, writing values,
    verifying them. No page content is ever sent here beyond field labels and
    the option lists those fields offer.
  * The SERVER owns everything about the user — the answer bank, the learned
    answers, the quota, and the rule that a sensitive question can only be
    answered from a value the user themselves stored.

Endpoints:
  GET  /api/extension/apply-context      what we know about the user (cacheable)
  POST /api/extension/autofill/plan      field labels in, answers out (1 LLM call)
  POST /api/extension/autofill/answers   save an answer the user typed
  POST /api/extension/autofill/answers/forget   forget one saved answer
  GET  /api/extension/base-resume/file   the resume bytes, for the file input

One plan call per form page is the performance contract. The context is cached
in the extension for the browser session, so a typical application costs one
request.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse

import document_store
from database import SessionLocal
from models import User, UserApplyProfile
from schemas import ApplyAnswersRequest, AutofillPlanRequest, ForgetAnswerRequest

logger = logging.getLogger(__name__)
router = APIRouter()

# Long-form prose is never written into a form silently, however confident the
# model is — the v1 promise is that the user reviews before submitting, and a
# paragraph they did not read is the one thing they cannot review at a glance.
PROSE_KEYS = {"cover_letter", "why_do_you_want_this_role"}
# Never shown to the model, even as context: the extension fills these from the
# profile itself, and the profile page promises they are never sent to the AI.
PRIVATE_KEYS = {"date_of_birth", "country_of_birth", "city_of_birth",
                "is_government_official", "family_government_official",
                "has_criminal_history"}

MAX_FIELDS_PER_PLAN = 120
# A country list is about 250 rows, alphabetical: at 60 the model never saw India,
# and its answer was checked against the first 60 alone (Capgemini, Oct 2026).
MAX_OPTIONS_PER_FIELD = 300


def _require_user(request: Request, db):
    user_id = request.session.get("user_id")
    if not user_id:
        raise HTTPException(status_code=401, detail="Not logged in")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="Not logged in")
    return user


# ── GET /api/extension/apply-context ──────────────────────────────────────

@router.get("/api/extension/apply-context")
async def apply_context(request: Request):
    """Everything the extension needs to answer a form deterministically.

    Safe method, so CSRF does not apply. Cached client-side against
    profileVersion: the extension re-fetches only when that string changes,
    which is what keeps a second application on the same site at one request.
    """
    from main import is_pro, quota_exhausted
    from auto_apply import resume_facts as rf
    from auto_apply.profile import (
        answer_bank,
        build_applicant_profile,
        snapshot_user,
        validate_profile,
    )

    db = SessionLocal()
    try:
        user = _require_user(request, db)
        prof = db.query(UserApplyProfile).filter(UserApplyProfile.user_id == user.id).first()

        # Restored from storage if a deploy wiped the disk — before the snapshot,
        # whose validate_profile() checks the resume file exists.
        resume_ok = bool((user.base_resume_path or "").strip()
                         and await document_store.ensure_file_async(user.base_resume_path))
        cover_ok = bool((user.base_cover_letter_path or "").strip()
                        and await document_store.ensure_file_async(user.base_cover_letter_path))

        # Parse the resume into structured facts if we haven't already, or if the
        # resume changed. This is the one place that happens — the upload path
        # deliberately only invalidates, so it never grows an LLM call.
        facts = rf.load_cached_facts(db, user)
        if facts is None and (user.base_resume_text or "").strip():
            facts = await rf.build_resume_facts(user.base_resume_text)
            try:
                rf.store_facts(db, user, facts)
            except Exception:
                logger.warning("could not cache resume facts for user %s", user.id, exc_info=True)
                db.rollback()
        facts = facts or rf.empty_facts()

        snap = _context_snapshot(user, prof, facts)
        # narrative=False: no LLM call, so this endpoint stays fast enough to sit
        # on the critical path of the Autofill click.
        profile = await build_applicant_profile(snap, narrative=False)
        bank = answer_bank(profile)
        blockers = validate_profile(profile, snap)

        return {
            "profileVersion": _profile_version(user, prof, facts),
            "answerBank": bank,
            "facts": {
                "education": facts.get("education") or [],
                "workHistory": facts.get("work_history") or [],
                # The profile's job list (saved, else from the resume) in
                # Workday's My Experience shape, for experience repeaters.
                "workExperience": profile.work_experience,
                "educationEntries": profile.education_entries,
                "address": facts.get("address") or {},
            },
            # Which sensitive categories the user has actually answered. The
            # extension shows "set this once in your profile" for the rest
            # instead of offering a free-text box, because these are answers
            # that belong on file, not per-application guesses.
            "sensitiveAnswered": {
                "workAuth": bool(bank.get("authorized_to_work_in_country")),
                "sponsorship": bool(bank.get("requires_visa_sponsorship")),
                "salary": bool(bank.get("expected_salary")),
                "eeo": bool(bank.get("gender") or bank.get("race_ethnicity")
                            or bank.get("veteran_status") or bank.get("disability_status")),
            },
            "blockers": blockers,
            # The person's own answers to clearance / criminal-history questions,
            # saved from a form they answered. The extension reuses one only for
            # the SAME question (exact signature) — never a similar one, and
            # never through the model.
            "savedSensitive": _saved_sensitive_answers(db, user.id),
            "hasResume": resume_ok,
            "resumeFilename": user.base_resume_filename or "resume.pdf",
            "hasCoverLetter": cover_ok,
            "coverLetterFilename": user.base_cover_letter_filename or "cover_letter.pdf",
            "quota": {
                "exhausted": quota_exhausted(db, user, "autofills"),
                "isPro": is_pro(user),
            },
        }
    finally:
        db.close()


def _saved_sensitive_answers(db, user_id: int) -> list[dict]:
    from auto_apply import qa_store
    from auto_apply.match_guard import STORABLE_SENSITIVE, classify_sensitive

    return [
        {"question": a["question"], "answer": a["answer"], "variants": a["variants"]}
        for a in qa_store.load_answers(db, user_id)
        if classify_sensitive(a["question"]) in STORABLE_SENSITIVE
    ]


def _context_snapshot(user, prof, facts: dict) -> dict:
    """snapshot_user()'s shape, without a job.

    snapshot_user itself requires a JobListing row, because the server engine
    always applies to a job it ingested. The extension applies to whatever page
    the user is on, which is usually not in our database at all — so the job
    fields are simply absent, and nothing downstream needs them: the answer bank
    is per-user, and narrative generation (the only job-dependent part) is off.
    """
    from auto_apply.profile import _profile_to_dict

    return {
        "user_id": user.id,
        "name": user.name or "",
        "email": user.email or "",
        "resume_path": user.base_resume_path or "",
        "resume_filename": user.base_resume_filename or "",
        "resume_text": user.base_resume_text or "",
        "cover_letter_path": user.base_cover_letter_path or "",
        "cover_letter_filename": user.base_cover_letter_filename or "",
        "profile": _profile_to_dict(prof),
        "resume_facts": facts,
        # The plan endpoint does QA recall itself, with embeddings; putting the
        # whole answer list in the bank as well would duplicate it into every
        # prompt for no gain.
        "qa_entries": [],
    }


def _profile_version(user, prof, facts: dict) -> str:
    """Changes whenever anything in the context could have changed.

    The extension's cache key. Deliberately includes the resume hash rather than
    a timestamp: an in-place re-upload of a same-named file leaves every
    timestamp we have untouched.
    """
    import hashlib

    from auto_apply.resume_facts import resume_text_hash

    parts = [
        str(getattr(prof, "updated_at", "") or ""),
        resume_text_hash(user.base_resume_text or "")[:16],
        str(user.base_cover_letter_path or ""),
        str(facts.get("version") or 0),
        str(user.name or ""),
        str(user.email or ""),
    ]
    return hashlib.sha1("|".join(parts).encode("utf-8")).hexdigest()[:20]


# ── POST /api/extension/autofill/plan ─────────────────────────────────────

@router.post("/api/extension/autofill/plan")
async def autofill_plan(request: Request, payload: AutofillPlanRequest):
    """Answers for the fields the extension found. One LLM call, at most.

    Fields the extension could already answer from the deterministic tier are
    not sent here at all, so this only ever sees the remainder.
    """
    from main import enforce_quota, refund_quota
    from auto_apply.match_guard import classify_sensitive, is_never_fill
    from auto_apply.profile import answer_bank, build_applicant_profile

    db = SessionLocal()
    charged_user_id = None
    try:
        user = _require_user(request, db)
        prof = db.query(UserApplyProfile).filter(UserApplyProfile.user_id == user.id).first()

        fields = list(payload.fields or [])[:MAX_FIELDS_PER_PLAN]
        if not fields:
            return {"answers": {}, "ask": [], "sensitiveSkipped": []}

        # Re-derive the locks here rather than trusting what the request says. A
        # client claiming sensitive=false about "Are you legally authorized to
        # work in the United States?" must not get an answer for it; the flags
        # are OR'd, so the request can only ever add caution, never remove it.
        for f in fields:
            f.sensitive = bool(f.sensitive) or bool(classify_sensitive(f.label, payload.jobCompany))
            f.neverFill = bool(is_never_fill(f.label))

        # Auto-apply's second pass on a page already planned (and charged): the
        # required fields still empty, answered rather than skipped, and any
        # answer that would not go into the form (optional ones may stay blank,
        # see _FORCED_ANSWER_PROMPT). Not charged
        # again; bounded by _force_targets.
        if payload.force:
            return await _forced_plan(db, user, prof, fields, payload)

        # Charged before the work, refunded if the work fails — the same shape
        # every other metered feature here uses. 402 carries the code the
        # extension's existing upgrade-prompt path already handles.
        enforce_quota(db, user, "autofills")
        charged_user_id = user.id

        from auto_apply import resume_facts as rf

        facts = rf.load_cached_facts(db, user) or rf.empty_facts()
        snap = _context_snapshot(user, prof, facts)
        profile = await build_applicant_profile(snap, narrative=False)
        bank = answer_bank(profile)

        answers: dict[str, dict] = {}
        ask: list[int] = []

        # ── Tier 3a: write the motivation answers for this job ──
        # Started first and awaited last. It is the slowest call here (it writes
        # paragraphs) and depends on nothing below, so recall and the mapping
        # call run while it does; the request costs the slower of the two model
        # calls rather than their sum.
        compose_targets = [f for f in fields
                           if f.compose and not f.sensitive and not f.neverFill]
        # The resume text is read here, not inside the task: the task must not
        # touch the DB session that recall is using.
        resume_text = user.base_resume_text or ""
        compose_task = (asyncio.create_task(
                            _compose_answers(resume_text, bank, compose_targets, payload))
                        if compose_targets else None)
        try:
            await _recall_and_map(db, user, bank, fields, payload, answers)
        except BaseException:
            if compose_task:
                compose_task.cancel()
            raise
        composed = await _settle(compose_task)
        for f in compose_targets:
            text = str(composed.get(str(f.i)) or "").strip()
            if text:
                # Prose: always offered for review, never filled silently.
                answers[str(f.i)] = {"value": text, "source": "ai_written",
                                     "confidence": 0.55}

        # Anything required that nothing answered is the user's to fill in. A
        # sensitive field with no stored answer is always asked, required or not:
        # leaving it blank is the honest outcome, and the sidebar points the user
        # at their profile rather than offering a free-text box.
        for f in fields:
            if str(f.i) in answers or f.neverFill:
                continue
            if f.required or f.sensitive:
                ask.append(f.i)

        return {
            "answers": answers,
            "ask": ask,
            "sensitiveSkipped": [f.i for f in fields if f.sensitive],
            "neverFill": [f.i for f in fields if f.neverFill],
        }
    except HTTPException:
        if charged_user_id:
            refund_quota(db, charged_user_id, "autofills")
        raise
    except Exception:
        if charged_user_id:
            refund_quota(db, charged_user_id, "autofills")
        logger.exception("autofill plan failed")
        raise HTTPException(status_code=500, detail="Could not build an autofill plan.")
    finally:
        db.close()


FORCE_MAX_FIELDS = 20   # chrome-extension/src/autofill/run.js MAX_FORCED holds the same


def _force_targets(fields) -> list:
    """The fields a forced pass may answer: never sensitive, never-fill, an
    upload, a field the profile names but holds nothing for (recallOnly: Middle
    Name for someone with none), or a motivation answer. At most FORCE_MAX_FIELDS."""
    return [f for f in fields
            if not f.sensitive and not getattr(f, "neverFill", False)
            and not f.documentSlot and not f.recallOnly and not f.compose][:FORCE_MAX_FIELDS]


async def _forced_plan(db, user, prof, fields, payload) -> dict:
    from auto_apply import resume_facts as rf
    from auto_apply.profile import answer_bank, build_applicant_profile

    targets = _force_targets(fields)
    answers: dict[str, dict] = {}
    if targets:
        facts = rf.load_cached_facts(db, user) or rf.empty_facts()
        profile = await build_applicant_profile(_context_snapshot(user, prof, facts), narrative=False)
        bank = answer_bank(profile)
        try:
            forced = await _forced_answers(bank, user.base_resume_text or "", targets, payload)
        except Exception:
            logger.exception("autofill plan: forced-answer LLM call failed")
            forced = {}
        for f in targets:
            raw = forced.get(str(f.i))
            if raw is None or not str(raw).strip():
                continue
            value = _resolve_against_options(str(raw), f)
            if value is None:
                continue
            answers[str(f.i)] = {"value": value, "source": "ai_forced", "confidence": 0.6}
    return {
        "answers": answers,
        "ask": [f.i for f in fields if str(f.i) not in answers],
        "sensitiveSkipped": [f.i for f in fields if f.sensitive],
        "neverFill": [f.i for f in fields if getattr(f, "neverFill", False)],
    }


_FORCED_ANSWER_PROMPT = """You are completing the questions left unanswered on one page of a job application, on
behalf of the candidate. Each is marked (required) or (optional).
- (required): the form will not move on until it has an answer, so answer every one — do not
  skip any.
- (optional): answer only when the resume or CANDIDATE_DATA clearly gives the answer; otherwise
  leave its index out. A blank optional field is better than a guess.

THE JOB: {job}

CANDIDATE_DATA (the candidate's own profile answers):
{candidate_json}

THE CANDIDATE'S RESUME:
{resume}

FIELDS (index: question):
{fields_block}

Rules:
- A field with [OPTIONS ...] must get exactly one listed option, copied verbatim.
- A field with [SEARCH BOX ...] is a list that only shows entries once something is typed; the
  searches already tried and what each listed are given. Answer with one entry those searches
  listed, copied verbatim, only when it IS the candidate's own; otherwise with ONE short search
  term that is another name for the candidate's own entry: a short form, an older name, or its
  distinctive word ("Jadavpur" for Jadavpur University, "IIT Delhi" for Indian Institute of
  Technology Delhi, "CSE" for Computer Science and Engineering), or "Other" for a school or
  subject the list does not have. Never a generic word ("University", "College", "Institute",
  "School", "Engineering", "Science"), a city, or another institution's name: the search term
  is typed into the box, and only a listed entry that is the candidate's own is chosen.
- Experience or skill questions ("Do you have experience with SQL?", "Years of experience with
  Python?") follow the resume: Yes / an estimate from the resume's dates when it shows it, No / 0
  when it does not.
- Preference or willingness questions — working onsite or hybrid, travel, shifts, weekends,
  overtime, background or reference checks, drug screening, notice or start-date flexibility,
  following company policies — answer Yes / the agreeable option.
- A licence, certification, clearance, degree, membership or employer the resume does not show
  is No. Never claim one the resume does not show.
- Free text: one short, factual line drawn from the resume or CANDIDATE_DATA.

Return ONLY a JSON object: {{"answers": {{"<index>": "<value>"}}}}
"""


async def _forced_answers(bank: dict, resume_text: str, fields, payload) -> dict:
    """One call that answers every given field (auto-apply's second pass)."""
    from functions import get_resume_response

    candidate = {k: v for k, v in bank.items() if k not in PROSE_KEYS and k not in PRIVATE_KEYS}
    job = " at ".join(x for x in (payload.jobTitle, payload.jobCompany) if x) or "(not given)"
    prompt = _FORCED_ANSWER_PROMPT.format(
        job=job,
        candidate_json=json.dumps(candidate, ensure_ascii=False, indent=1),
        resume=(resume_text or "(none on file)")[:6000],
        fields_block=_forced_fields_block(fields),
    )
    raw = await get_resume_response(prompt)
    parsed = json.loads(raw)
    answers = parsed.get("answers") if isinstance(parsed, dict) else None
    return answers if isinstance(answers, dict) else {}


async def _settle(task) -> dict:
    """The compose task's answers, or {} if there was none or it failed."""
    if task is None:
        return {}
    try:
        return await task
    except Exception:
        logger.exception("autofill plan: compose LLM call failed")
        return {}


async def _recall_and_map(db, user, bank: dict, fields, payload, answers: dict) -> None:
    """Tiers 2 and 3b: stored answers, then one mapping call for the rest.

    Fills `answers` in place. Runs while _compose_answers is in flight.
    """
    from auto_apply import qa_store

    # ── Tier 2: recall a stored answer, exactly or semantically ──
    from auto_apply.match_guard import classify_sensitive

    # A saved clearance / criminal-history answer is reused only for that exact
    # question, by the extension. Never as a "similar" match for anything else.
    stored = [a for a in qa_store.load_answers(db, user.id)
              if not classify_sensitive(a["question"])]
    # Motivation questions are never recalled: the stored answer to "Why
    # Robinhood?" is exactly the wrong answer to "Why Anthropic?".
    recall_targets = [f for f in fields
                      if not f.sensitive and not f.neverFill and not f.compose]
    label_vectors: list[list[float]] = []
    if stored and recall_targets:
        await qa_store.backfill_embeddings(db, user.id, stored)
        label_vectors = await _embed_quietly([f.label for f in recall_targets])

    for idx, f in enumerate(recall_targets):
        vector = label_vectors[idx] if idx < len(label_vectors) else []
        hit = qa_store.recall(f.label, vector, stored)
        if not hit:
            continue
        options = list(f.options or [])[:MAX_OPTIONS_PER_FIELD]
        if options:
            # The answer saved over this KIND of list, as one of its options —
            # or none, and the mapping call below answers it instead.
            value = qa_store.pick_saved(hit, options)
            if value is None:
                continue
        else:
            value = hit["answer"]
        answers[str(f.i)] = {
            "value": value,
            "source": "saved_answer",
            "confidence": 0.85 if hit["confident"] else 0.6,
            "matchedQuestion": hit["question"],
        }
        # A list not read yet (Workday's prompt): the extension picks from it
        # once it is open, by the same rule.
        if not options and hit.get("variants"):
            answers[str(f.i)]["variants"] = hit["variants"]

    # ── Tier 3b: one LLM call for whatever is left ──
    # What the model is allowed to see. Everything sensitive, every
    # never-fill identifier and every document slot is absent, so there is no
    # index it could return for one of those.
    remaining = [f for f in fields
                 if str(f.i) not in answers
                 and not f.sensitive and not f.neverFill and not f.documentSlot
                 and not f.compose
                 # Identified but empty in the profile (Middle Name for
                 # someone with none): the model could only borrow a
                 # neighbouring value, e.g. the full name.
                 and not f.recallOnly]
    if remaining:
        try:
            llm = await _llm_answers(bank, remaining, payload)
        except Exception:
            logger.exception("autofill plan: answer-mapping LLM call failed")
            llm = {}
        for f in remaining:
            raw = llm.get(str(f.i))
            if raw is None or not str(raw).strip():
                continue
            value = _resolve_against_options(str(raw), f)
            if value is None:
                continue
            key = _bank_key_for(value, bank)
            exact_option = bool(f.options) and _is_listed_option(value, f)
            prose = key in PROSE_KEYS or len(str(value)) > 180
            # A Yes/No the model chose about the candidate ("Do you reside in
            # NYC?", "Have you attended a community college?") is a claim made in
            # their name. Being a listed option proves only that it is a valid
            # choice, not a true one — so it is written for review, never
            # silently. Consent boxes are the exception: "yes" is the rule there.
            personal_yes_no = _is_yes_no(value) and not _looks_like_consent(f.label)
            answers[str(f.i)] = {
                "value": value,
                "source": "ai",
                # Verifiable (the value is one of the options the form
                # itself offers) earns autofill; prose never does.
                "confidence": 0.55 if prose else (
                    0.6 if personal_yes_no else (0.8 if exact_option else 0.65)),
            }


async def _embed_quietly(labels: list[str]) -> list[list[float]]:
    try:
        from functions import embed_texts

        return await embed_texts(labels)
    except Exception:
        logger.warning("could not embed field labels; exact recall still works", exc_info=True)
        return []


_YES_NO = {"yes", "no", "y", "n", "true", "false"}
_CONSENT_RE = None


def _is_yes_no(value: str) -> bool:
    return str(value or "").strip().lower() in _YES_NO


def _looks_like_consent(label: str) -> bool:
    """Consent / opt-in / terms questions, where "yes" is the standing answer."""
    import re

    global _CONSENT_RE
    if _CONSENT_RE is None:
        _CONSENT_RE = re.compile(
            r"\bconsent\b|\bi agree\b|\bagree to\b|\baccept\b|\backnowledge\b|\bcertify\b"
            r"|\bprivacy (policy|notice)\b|\bterms\b|\bopt[ -]?in\b|\bsubscribe\b|\bmarketing\b",
            re.IGNORECASE)
    return bool(_CONSENT_RE.search(label or ""))


def _is_listed_option(value: str, f) -> bool:
    from auto_apply.browser import _normalize_option_text

    target = _normalize_option_text(value)
    return any(_normalize_option_text(o) == target for o in (f.options or []))


def _resolve_against_options(value: str, f):
    """Coerce a value onto one of the field's real options, or refuse.

    Returns None when the field offers a fixed set and nothing in it matches.
    Refusing is the point: the same stored value cannot be expected to fit two
    employers' dropdowns for the "same" question — one company's location field
    is a country list, another's is "USA / Canada / Elsewhere" — so a value that
    is not on this form's menu must become a question for the user rather than a
    wrong selection.
    """
    from auto_apply.browser import _best_option_match

    text = str(value or "").strip()
    if not text:
        return None
    options = list(f.options or [])[:MAX_OPTIONS_PER_FIELD]
    if not options:
        return text
    match = _best_option_match(text, [{"value": o, "label": o} for o in options])
    return match["label"] if match else None


def _bank_key_for(value: str, bank: dict) -> str:
    """Which answer-bank key a value came from, if any — used to spot prose."""
    for key, stored in bank.items():
        if isinstance(stored, str) and stored and stored == value:
            return key
    return ""


def _fields_block(fields) -> str:
    lines = []
    for f in fields:
        line = f"{f.i}: {f.label}"
        options = list(f.options or [])[:MAX_OPTIONS_PER_FIELD]
        if options:
            line += ("  [OPTIONS — pick exactly one of these: "
                     + " | ".join(str(o) for o in options) + "]")
        lines.append(line)
    return "\n".join(lines)


def _forced_fields_block(fields) -> str:
    """The forced pass's field list: _fields_block's lines, each marked required
    or optional, and a type-to-search list with the searches already tried.

    Separate from _fields_block so the first call's prompt is unchanged. The
    extension now sends this pass any answer that would not go into the form,
    optional ones included, and those may be left unanswered."""
    lines = []
    for f in fields:
        line = f"{f.i}: {f.label} ({'required' if f.required else 'optional'})"
        options = list(f.options or [])[:MAX_OPTIONS_PER_FIELD]
        searched = [str(s) for s in (getattr(f, "searched", None) or []) if str(s).strip()]
        if options:
            line += ("  [OPTIONS — pick exactly one of these: "
                     + " | ".join(str(o) for o in options) + "]")
        elif searched:
            line += "  [SEARCH BOX — searches tried: " + " ; ".join(searched) + "]"
        lines.append(line)
    return "\n".join(lines)


async def _llm_answers(bank: dict, fields, payload) -> dict:
    """The single answer-mapping call.

    Reuses the server engine's _FIELD_ANSWER_PROMPT verbatim rather than writing
    a second one. That prompt already carries the rules this needs and the
    reasons they exist — the pick-exactly-one-listed-option constraint with its
    worked "Kolkata, India" -> "Elsewhere" example, the consent/marketing
    answer-yes rule, and the refusal to invent anything absent from
    CANDIDATE_DATA. Two prompts would drift, and the extension would slowly
    relearn bugs this one has already had fixed.

    Note what is NOT in `fields` by the time it gets here: every sensitive field
    was removed by the caller. The model cannot return an index it was never
    shown, which is what makes "never guess work authorization" a property of
    the code rather than a line of prompt text the model might ignore.
    """
    from auto_apply.browser import _FIELD_ANSWER_PROMPT
    from functions import get_resume_response

    # Without the stored "why" text: given it, the model adapted that one
    # sentence into any free-text box it could not otherwise answer ("If you
    # answered Yes, please explain" got "I want to build."). Motivation
    # questions are written separately, per job, by _compose_answers.
    candidate = {k: v for k, v in bank.items() if k not in PROSE_KEYS and k not in PRIVATE_KEYS}
    if payload.jobTitle:
        candidate["_applying_for"] = payload.jobTitle
    if payload.jobCompany:
        candidate["_company"] = payload.jobCompany

    prompt = _FIELD_ANSWER_PROMPT.format(
        candidate_json=json.dumps(candidate, ensure_ascii=False, indent=1),
        fields_block=_fields_block(fields),
    )
    raw = await get_resume_response(prompt)
    parsed = json.loads(raw)
    answers = parsed.get("answers") if isinstance(parsed, dict) else None
    return answers if isinstance(answers, dict) else {}


_COMPOSE_PROMPT = """You are helping a job candidate answer the free-text questions on ONE job application.
Write each answer in the candidate's own first-person voice, as they would type it.

THE JOB
Title: {title}
Company: {company}
Application page: {url}
Job description (may be partial or empty):
{jd}

THE CANDIDATE'S RESUME
{resume}

THE CANDIDATE'S OWN NOTE ON WHAT THEY WANT (their angle — build on it, do not quote it verbatim):
{seed}

QUESTIONS (index: question):
{questions}

Rules:
- Tie the candidate's REAL experience from the resume to what this role and company need. Name
  specific projects, skills or results from the resume; never invent experience, employers,
  numbers or credentials that are not in it.
- Say something specific about this company or role only if it is supported by the job
  description, the page, or the question itself. Never invent company facts, products, values,
  news or people. If the description is empty, stay specific about the role and the candidate.
- If the company is not given, infer it from the question ("Why Anthropic?") or the page URL.
- Length: 80-150 words for a "why" / motivation question; 150-220 words for a cover letter or
  "tell us about yourself". No greeting or sign-off unless it is a cover letter.
- Plain, direct, confident, no clichés ("I am passionate about", "I have always dreamed", "a
  perfect fit"). No placeholders like [Company].

Return ONLY a JSON object: {{"answers": {{"<index>": "<answer>"}}}}
"""


async def _compose_answers(resume_text: str, bank: dict, fields, payload) -> dict:
    """Write the motivation answers for this one job.

    Separate from _llm_answers on purpose. That call maps stored facts onto
    fields and is told never to invent; this one is asked to WRITE, from the
    resume and the job. Each answer comes back as a suggestion the user reviews
    before submitting — the extension never submits.
    """
    from functions import get_resume_response

    resume = (resume_text or "").strip()
    if not resume:
        return {}
    prompt = _COMPOSE_PROMPT.format(
        title=payload.jobTitle or "(not given)",
        company=payload.jobCompany or "(not given)",
        url=payload.url or "",
        jd=(payload.jdExcerpt or "(none)")[:2000],
        resume=resume[:8000],
        seed=str(bank.get("why_do_you_want_this_role") or "(none)")[:1000],
        questions="\n".join(f"{f.i}: {f.label[:500]}" for f in fields),
    )
    raw = await get_resume_response(prompt, temperature=0.4)
    parsed = json.loads(raw)
    answers = parsed.get("answers") if isinstance(parsed, dict) else None
    return answers if isinstance(answers, dict) else {}


# ── POST /api/extension/autofill/answers ──────────────────────────────────
# Not /api/extension/apply-answers: that path belongs to main.py's endpoint for
# the Naukri/Internshala "TailorCV Auto Apply" extension, which asks for AI
# answers — a different contract. Sharing the path let this router shadow it.

@router.post("/api/extension/autofill/answers")
async def save_apply_answers(request: Request, payload: ApplyAnswersRequest):
    """Remember an answer the user typed, for next time.

    Shares its storage with the dashboard's answer-and-retry modal, so an answer
    learned here immediately improves the server-side auto-apply engine too.
    """
    from auto_apply import qa_store
    from auto_apply.match_guard import is_never_store

    db = SessionLocal()
    try:
        user = _require_user(request, db)
        items = [
            {"question": a.question.strip(), "answer": a.answer.strip(), "options": a.options,
             "profile_key": a.profile_key.strip()}
            for a in (payload.answers or [])
            if a.question.strip() and a.answer.strip()
        ]
        # Server-side refusal, not merely a client-side filter: a secret must
        # never be storable by a request that claims it is an ordinary answer.
        kept = [i for i in items if not is_never_store(i["question"], i["answer"])]
        rejected = len(items) - len(kept)
        if not kept:
            return {"ok": True, "saved": 0, "rejected": rejected}

        vectors = await _embed_quietly([i["question"] for i in kept])
        embeddings = {
            i["question"]: v for i, v in zip(kept, vectors) if v
        }
        saved = qa_store.upsert_answers(
            db, user.id, [{k: i[k] for k in ("question", "answer", "options")} for i in kept], embeddings)
        # The answer also fills the profile's own box when that box is empty, so
        # the next form gets it from the profile whatever its wording.
        from routers.profile_page import write_back_answers
        profile_filled = write_back_answers(db, user.id, kept)
        return {"ok": True, "saved": saved, "rejected": rejected, "profile_filled": profile_filled}
    finally:
        db.close()


@router.post("/api/extension/autofill/answers/forget")
async def forget_apply_answer(request: Request, payload: ForgetAnswerRequest):
    """Forget a saved answer the panel showed as wrong — for the kind of list it
    was used on only; the question's answers for other lists stay."""
    from auto_apply import qa_store

    db = SessionLocal()
    try:
        user = _require_user(request, db)
        forgotten = qa_store.forget_answer(db, user.id, payload.question.strip(), payload.options)
        return {"ok": True, "forgotten": forgotten}
    finally:
        db.close()


# ── GET /api/extension/base-resume/file ───────────────────────────────────

@router.get("/api/extension/base-resume/file")
async def base_resume_file(request: Request, doc: str = "resume"):
    """The raw bytes of the user's base resume or cover letter.

    The extension needs the actual file to build a File object and put it on the
    page's <input type=file> — there is no way to attach a document without it.
    Existence is checked rather than trusted: Render's disk is ephemeral, so a
    path in the database is not proof of a file, and every other resume call
    site checks the same way.
    """
    db = SessionLocal()
    try:
        user = _require_user(request, db)
        if doc == "cover_letter":
            path = user.base_cover_letter_path or ""
            filename = user.base_cover_letter_filename or "cover_letter.pdf"
        else:
            path = user.base_resume_path or ""
            filename = user.base_resume_filename or "resume.pdf"
        if not path or not await document_store.ensure_file_async(path):
            raise HTTPException(status_code=404, detail="No file on file.")
        return FileResponse(path, media_type="application/pdf", filename=filename)
    finally:
        db.close()
