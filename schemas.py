from typing import Annotated, Literal

from pydantic import BaseModel, EmailStr, Field


class UserSignup(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    code: str = Field(min_length=4, max_length=12)


class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class UserLoginVerify(BaseModel):
    email: EmailStr
    code: str = Field(min_length=4, max_length=12)


class SignupCodeRequest(BaseModel):
    email: EmailStr


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    email: EmailStr
    code: str = Field(min_length=4, max_length=12)
    password: str = Field(min_length=6, max_length=128)


class SaveJobRequest(BaseModel):
    jobId: int


class LogApplicationRequest(BaseModel):
    jobId: int
    method: Literal["manual", "auto"]


class AutoApplyRequest(BaseModel):
    jobId: int


class ApplyProfileRequest(BaseModel):
    """The answer bank auto-apply fills forms from. Every field is optional here
    so the modal can be saved incrementally; validate_profile() decides which
    ones a run actually requires."""
    # Optional (None) rather than "" so a client that doesn't send them — an
    # older cached copy of the modal — leaves stored names alone instead of
    # blanking them.
    firstName: str | None = Field(default=None, max_length=80)
    middleName: str | None = Field(default=None, max_length=80)
    lastName: str | None = Field(default=None, max_length=80)

    # Postal address in parts; None = not sent (leave stored values alone).
    addressLine1: str | None = Field(default=None, max_length=200)
    addressLine2: str | None = Field(default=None, max_length=200)
    city: str | None = Field(default=None, max_length=100)
    state: str | None = Field(default=None, max_length=100)
    postalCode: str | None = Field(default=None, max_length=20)
    country: str | None = Field(default=None, max_length=80)

    phone: str = Field(default="", max_length=40)
    location: str = Field(default="", max_length=160)
    linkedinUrl: str = Field(default="", max_length=300)
    githubUrl: str = Field(default="", max_length=300)
    portfolioUrl: str = Field(default="", max_length=300)

    workAuthorized: Literal["", "yes", "no"] = ""
    requiresSponsorship: Literal["", "yes", "no"] = ""
    visaStatus: str = Field(default="", max_length=60)
    willingToRelocate: Literal["", "yes", "no"] = ""
    remotePreference: Literal["", "remote", "hybrid", "onsite", "flexible"] = ""
    yearsExperience: str = Field(default="", max_length=20)
    currentTitle: str = Field(default="", max_length=120)
    noticePeriod: str = Field(default="", max_length=60)
    expectedSalary: str = Field(default="", max_length=60)
    availableStartDate: str = Field(default="", max_length=60)
    howDidYouHear: str = Field(default="", max_length=120)
    whyThisRole: str = Field(default="", max_length=2000)

    nationality: str = Field(default="", max_length=80)
    gender: str = Field(default="", max_length=60)
    raceEthnicity: str = Field(default="", max_length=80)
    veteranStatus: str = Field(default="", max_length=80)
    disabilityStatus: str = Field(default="", max_length=80)
    genderPronouns: str = Field(default="", max_length=40)
    lgbtqIdentity: str = Field(default="", max_length=60)

    agreeToEmployerTerms: bool = False
    consent: bool = False


class QAAnswerItem(BaseModel):
    """One answer to a question a job application form asked that auto-apply
    couldn't resolve from the fixed profile fields — saved to UserApplyQA so
    the same (or a similarly-worded) question resolves automatically next time.
    Real EEO/compliance questions run well past a "label"-length string —
    e.g. a real Robinhood conflict-of-interest question observed in practice
    was 538 characters — so this is bounded generously, not tightly."""
    question: str = Field(min_length=1, max_length=2000)
    answer: str = Field(min_length=1, max_length=2000)
    # The options the form offered when this answer was chosen, if it was a
    # choice: the answer is kept for that KIND of list (UserApplyQA.variants).
    # Bounded like AutofillField.options — a country list is ~250 rows.
    options: list[str] = Field(default_factory=list, max_length=300)
    # The extension's field key when the field is one the profile has a box for
    # ("notice_period"): the answer also fills that box if it is empty
    # (profile_page.write_back_answers). Empty for any other question.
    profile_key: str = Field(default="", max_length=60)


class RunAnswersRequest(BaseModel):
    answers: list[QAAnswerItem] = Field(min_length=1, max_length=25)


class ApplyAnswersRequest(BaseModel):
    """Answers the user typed into the Chrome extension's autofill panel.

    Separate from RunAnswersRequest, which is tied to an auto_apply_runs row
    that must be in needs_input state; a client-side fill has no run at all.
    Same storage, same per-item bounds.
    """
    answers: list[QAAnswerItem] = Field(min_length=1, max_length=25)


class ForgetAnswerRequest(BaseModel):
    """Forget a saved answer from the extension's panel: the stored question,
    and the options of the kind of list it was used on — only that kind's
    answer goes (see qa_store.forget_answer)."""
    question: str = Field(min_length=1, max_length=2000)
    options: list[str] = Field(default_factory=list, max_length=300)


class AutofillField(BaseModel):
    """One form field the extension found and could not answer for itself.

    `label`, `kind` and `options` are all the server ever learns about the page —
    never a value read out of it. `sensitive` is advisory: the server re-derives
    it (auto_apply/match_guard.classify_sensitive) and ORs the two, so a request
    cannot unlock a field by claiming it is ordinary.
    """
    i: int = Field(ge=0, le=999)
    label: str = Field(min_length=1, max_length=2000)
    kind: str = Field(default="text", max_length=40)
    required: bool = False
    sensitive: bool = False
    neverFill: bool = False
    # A field the client identified exactly (Middle Name, GitHub URL) but has no
    # value for: stored answers may be recalled for it, the LLM is never asked.
    recallOnly: bool = False
    # A motivation question ("Why Anthropic?", "Why do you want this role?", a
    # cover-letter box): answered by a model writing for THIS job from the
    # resume, never by recalling another company's answer or pasting a stored one.
    compose: bool = False
    documentSlot: str | None = Field(default=None, max_length=40)
    # Bounded generously: a country picker legitimately has ~250 entries, and the
    # server truncates to what it will actually put in the prompt.
    options: list[str] = Field(default_factory=list, max_length=300)
    # A type-to-search list (School, City) on the forced pass: it shows no
    # options until typed into, so what each search the extension tried listed,
    # one line per search: '"Jadavpur" → Jacksonville University | …'.
    searched: list[Annotated[str, Field(max_length=600)]] = Field(default_factory=list, max_length=4)


class AutofillPlanRequest(BaseModel):
    url: str = Field(default="", max_length=2000)
    host: str = Field(default="", max_length=253)
    ats: str = Field(default="generic", max_length=40)
    jobTitle: str = Field(default="", max_length=300)
    jobCompany: str = Field(default="", max_length=300)
    jdExcerpt: str = Field(default="", max_length=2000)
    fields: list[AutofillField] = Field(default_factory=list, max_length=200)
    # Auto-apply's second pass on one page: the required fields still empty,
    # which the model must answer (best reading of the resume) rather than skip.
    force: bool = False


class AgentElement(BaseModel):
    """One clickable control on the page the apply agent is on.

    `forbidden` is the extension's own guard verdict (chrome-extension/src/agent/
    guard.js). Advisory here, like AutofillField.sensitive: the server re-checks
    the words itself and can only add caution."""
    id: str = Field(min_length=1, max_length=12)
    tag: str = Field(default="", max_length=12)
    text: str = Field(default="", max_length=200)
    aria: str = Field(default="", max_length=200)
    hrefHost: str = Field(default="", max_length=253)
    external: bool = False
    region: str = Field(default="", max_length=20)
    inForm: bool = False
    inModal: bool = False
    disabled: bool = False
    forbidden: str = Field(default="", max_length=20)
    apply: bool = False
    form: str = Field(default="", max_length=12)


class AgentForm(BaseModel):
    present: bool = False
    framed: bool = False
    fieldCount: int = Field(default=0, ge=0, le=2000)
    ats: str = Field(default="generic", max_length=40)
    certain: bool = False


class AgentFormField(BaseModel):
    label: str = Field(default="", max_length=120)
    type: str = Field(default="", max_length=20)
    required: bool = False
    # Whether it holds an answer (a box ticked, a choice made) — never the value.
    # None: not reported (an older extension, an embedded frame).
    filled: bool | None = None


class AgentFormGroup(BaseModel):
    """One form on the page — the application, or a newsletter, search or login
    box beside it. The model says which; its words are untrusted page text."""
    id: str = Field(min_length=1, max_length=12)
    region: str = Field(default="", max_length=20)
    heading: str = Field(default="", max_length=200)
    text: str = Field(default="", max_length=400)
    fields: list[AgentFormField] = Field(default_factory=list, max_length=12)
    fieldCount: int = Field(default=0, ge=0, le=2000)
    # Required fields still without an answer, over the whole form. None: unknown.
    requiredEmpty: int | None = Field(default=None, ge=0, le=2000)
    buttons: list[str] = Field(default_factory=list, max_length=6)
    hasFile: bool = False
    hasEmail: bool = False
    hasPassword: bool = False
    passwordEmpty: bool = False
    framed: bool = False
    pipeline: bool = False


class AgentFlags(BaseModel):
    password: bool = False
    codeInput: bool = False
    signIn: bool = False
    easyApplyOnly: bool = False
    looksFinal: bool = False
    atsFinal: bool = False


class AgentHistoryItem(BaseModel):
    kind: str = Field(default="", max_length=20)
    label: str = Field(default="", max_length=200)
    detail: str = Field(default="", max_length=240)


class AgentStepRequest(BaseModel):
    """What the apply agent sees of one page: its words and its controls, never
    a value typed into a field."""
    jobTitle: str = Field(default="", max_length=300)
    jobCompany: str = Field(default="", max_length=300)
    jdExcerpt: str = Field(default="", max_length=2000)
    url: str = Field(default="", max_length=2000)
    title: str = Field(default="", max_length=300)
    headings: list[str] = Field(default_factory=list, max_length=12)
    text: str = Field(default="", max_length=4000)
    elements: list[AgentElement] = Field(default_factory=list, max_length=120)
    forms: list[AgentFormGroup] = Field(default_factory=list, max_length=10)
    filledPages: int = Field(default=0, ge=0, le=100)
    form: AgentForm = Field(default_factory=AgentForm)
    flags: AgentFlags = Field(default_factory=AgentFlags)
    history: list[AgentHistoryItem] = Field(default_factory=list, max_length=12)
