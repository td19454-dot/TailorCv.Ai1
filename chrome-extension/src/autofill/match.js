// Pure matching / normalisation logic. No DOM, no network, no chrome.* —
// which is what makes every rule in here assertable from plain `node`
// (test/match.test.mjs) instead of only by loading a form in a browser.
//
// Most of this is a deliberate port of the server-side auto-apply engine's
// equivalents in auto_apply/browser.py and auto_apply/runner.py. Where a
// function looks needlessly fussy, the comment says which real failure it is
// fussy about — those were paid for once already and must not be re-learned.

// ── normalisation ────────────────────────────────────────────

/** auto_apply/profile.py question_signature(): the canonical key for a label. */
export function questionSignature(text) {
  let s = String(text == null ? '' : text).toLowerCase().trim();
  s = s.replace(/[^a-z0-9\s]/g, ' ');
  return s.replace(/\s+/g, ' ').trim().slice(0, 160);
}

/** browser.py _normalize_option_text(). */
export function normalizeOptionText(text) {
  let s = String(text == null ? '' : text).toLowerCase().trim();
  s = s.replace(/[^a-z0-9\s]/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

// ── option matching ──────────────────────────────────────────

export const OPTION_MATCH_THRESHOLD = 0.55;

/**
 * An option with its trailing region qualifier removed, for comparison only.
 *
 * Workday appends the country to every self-identification option: "Asian (Not
 * Hispanic or Latino) (United States of America)". Compared as written, that
 * suffix made the option match neither the curated phrasing "Asian (Not
 * Hispanic or Latino)" nor the person's own "South Asian", so a stored answer
 * never filled. Only qualifiers that say nothing about the answer go: "(Not
 * Hispanic or Latino)", "(non-Hispanic)", "(alone)" carry meaning and stay.
 */
export function stripRegionSuffix(label) {
  let s = String(label == null ? '' : label).trim();
  for (let i = 0; i < 3; i++) {
    const m = s.match(/^(.*\S)\s*\(([^()]*)\)\s*$/);
    if (!m || /hispanic|latin|not\b|non\b|only|alone|origin|\d/i.test(m[2])) break;
    s = m[1].trim();
  }
  return s;
}

const PLACEHOLDER_OPTION_RE = /^(select|choose|please select)\b.*\.{0,3}$|^--+$|^no selection$/i;

/** Whether an option label is a placeholder rather than a real answer. */
export function isPlaceholderOption(label) {
  return PLACEHOLDER_OPTION_RE.test(String(label == null ? '' : label).trim());
}

/**
 * browser.py _commit_matches(): does the widget's displayed text actually
 * represent the option we asked for?
 *
 * Deliberately whole-word subset comparison, NOT a substring test and NOT a
 * similarity ratio. Both of those are far too loose for exactly the values
 * that go wrong: "india" is a substring of "british INDIAn ocean territory",
 * and "Austria" scores 0.75 against "Australia". The displayed text
 * legitimately carries extra decoration (a dial code, a flag, the label echoed
 * beside the value), so either side is allowed to carry extras.
 */
export function commitMatches(wanted, shown) {
  const want = new Set(normalizeOptionText(wanted).split(' ').filter(Boolean));
  const got = new Set(normalizeOptionText(shown).split(' ').filter(Boolean));
  if (!want.size) return true;
  if (!got.size) return false;
  return isSubset(want, got) || isSubset(got, want);
}

function isSubset(small, large) {
  for (const t of small) if (!large.has(t)) return false;
  return true;
}

/**
 * Python difflib.SequenceMatcher(None, a, b).ratio(), reimplemented.
 *
 * This has to be difflib's actual measure (Ratcliff-Obershelp: recursively sum
 * the longest CONTIGUOUS matching blocks), not a more convenient stand-in. The
 * first version here used a longest-common-SUBSEQUENCE ratio, which is a
 * strictly more permissive metric — it disagreed with difflib on 114 of 515
 * sampled pairs and scored "canada" against "india" at 0.55 where difflib says
 * 0.18. Since OPTION_MATCH_THRESHOLD (0.55) was tuned against difflib on the
 * server, reusing that number with a looser metric silently turns "no option
 * fits, leave it for the user" into a confidently wrong click.
 *
 * difflib's autojunk heuristic is deliberately not implemented: it only
 * engages for sequences of 200+ elements, and these are form-option labels.
 */
export function similarity(a, b) {
  const s = String(a == null ? '' : a), t = String(b == null ? '' : b);
  if (!s.length && !t.length) return 1;
  if (!s.length || !t.length) return 0;
  return (2 * matchingBlockTotal(s, t)) / (s.length + t.length);
}

function matchingBlockTotal(a, b) {
  // Index of every position each character occupies in b, as difflib's b2j.
  const b2j = new Map();
  for (let j = 0; j < b.length; j++) {
    const arr = b2j.get(b[j]);
    if (arr) arr.push(j); else b2j.set(b[j], [j]);
  }

  // difflib.find_longest_match: the longest contiguous block, preferring the
  // earliest i, then the earliest j.
  const findLongest = (alo, ahi, blo, bhi) => {
    let besti = alo, bestj = blo, bestsize = 0;
    let j2len = new Map();
    for (let i = alo; i < ahi; i++) {
      const next = new Map();
      const indices = b2j.get(a[i]);
      if (indices) {
        for (let x = 0; x < indices.length; x++) {
          const j = indices[x];
          if (j < blo) continue;
          if (j >= bhi) break;
          const k = (j2len.get(j - 1) || 0) + 1;
          next.set(j, k);
          if (k > bestsize) { besti = i - k + 1; bestj = j - k + 1; bestsize = k; }
        }
      }
      j2len = next;
    }
    return [besti, bestj, bestsize];
  };

  let total = 0;
  const queue = [[0, a.length, 0, b.length]];
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop();
    const [i, j, k] = findLongest(alo, ahi, blo, bhi);
    if (!k) continue;
    total += k;
    if (alo < i && blo < j) queue.push([alo, i, blo, j]);
    if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
  }
  return total;
}

export const DECLINE_OPTION_MARKERS = [
  'decline', 'prefer not', 'rather not', 'not disclose',
  'not wish to', "don't wish to", 'not want to', "don't want to",
  'not to answer',
];

/**
 * browser.py _looks_like_decline(): a "prefer not to answer"-style non-answer.
 *
 * Matches on the shared "not ... answer" core rather than one fixed phrase per
 * variant — GitLab's real wording is "I do not want to answer", which an
 * earlier list covering only "do not wish" missed entirely. New phrasings for
 * the same underlying option should not need a marker added by hand each time
 * a different employer's copywriter words it slightly differently.
 */
export function looksLikeDecline(text) {
  const lowered = String(text == null ? '' : text).toLowerCase();
  return DECLINE_OPTION_MARKERS.some(m => lowered.includes(m));
}

export function findDeclineOption(options) {
  for (const opt of options || []) {
    if (looksLikeDecline(optLabel(opt))) return opt;
  }
  return null;
}

function optLabel(opt) {
  if (opt == null) return '';
  return typeof opt === 'string' ? opt : String(opt.label == null ? '' : opt.label);
}

/**
 * browser.py _best_option_match(): the option whose text best matches `value`,
 * or null when nothing clears OPTION_MATCH_THRESHOLD.
 *
 * Returning null on a weak match is the point — a non-match must never become
 * a wrong click. Exact normalised equality wins outright; otherwise the best
 * similarity ratio, with a 0.75 floor for containment either way (which is
 * what lets "Decline to self-identify" match a form's slightly differently
 * worded real option).
 *
 * `options` may be strings or {value,label} objects; the matching element is
 * returned in whatever shape it came in.
 */
/**
 * The score a raw substring containment earns, or 0.
 *
 * A plain `label.includes(value)` used to force 0.75 either way round, which is
 * how the value "India" selected the option "Kolkata, West Bengal, India" — the
 * first CITY that happens to end in the country. It was right for a candidate
 * in Kolkata and silently wrong for one in Bengaluru, which is the worst shape
 * a bug can have: a confident wrong answer on a form someone submits.
 *
 * Token coverage instead, in the two directions that mean different things:
 *
 *   option ⊆ value   — we hold "Kolkata, West Bengal, India" and the list
 *                      offers "Kolkata". Picking the less specific option is
 *                      safe: everything it says, we also say.
 *   value  ⊂ option  — the list is MORE specific than we are. Safe only when
 *                      what we hold covers most of it ("West Bengal" of "West
 *                      Bengal, India"), never when it is a lone qualifier of a
 *                      much longer label ("India" of a full city address).
 */
const CONTAINMENT_MIN_COVERAGE = 0.5;

function tokenSet(text) {
  return new Set(String(text || '').split(' ').filter(Boolean));
}

function containmentScore(normValue, normLabel) {
  const want = tokenSet(normValue);
  const got = tokenSet(normLabel);
  if (!want.size || !got.size) return 0;
  if (isSubset(got, want)) return 0.75;              // option ⊆ value
  if (isSubset(want, got)) {                          // value ⊂ option
    return (want.size / got.size) >= CONTAINMENT_MIN_COVERAGE ? 0.75 : 0;
  }
  return 0;
}

export function bestOptionMatch(value, options) {
  const normValue = normalizeOptionText(value);
  const list = options || [];
  if (!normValue || !list.length) return null;

  for (const opt of list) {
    if (normalizeOptionText(optLabel(opt)) === normValue) return opt;
  }
  let best = null, bestScore = 0;
  for (const opt of list) {
    const normLabel = normalizeOptionText(optLabel(opt));
    if (!normLabel) continue;
    let score = Math.max(similarity(normValue, normLabel),
                         containmentScore(normValue, normLabel));
    if (score > bestScore) { best = opt; bestScore = score; }
  }
  return bestScore >= OPTION_MATCH_THRESHOLD ? best : null;
}

// ── label equivalence ────────────────────────────────────────

// runner.py _LABEL_STOPWORDS: words carrying no identifying weight, so they
// don't count toward "these two labels name the same question".
export const LABEL_STOPWORDS = new Set((`
a an and any are as at be by can do does for from have has how i if in is it
me my no not of on or please provide select that the their this to us was we
what when where which who will with would you your now future
`).trim().split(/\s+/));

export function distinctive(label) {
  return new Set(
    questionSignature(label).split(' ').filter(t => t && !LABEL_STOPWORDS.has(t)));
}

/**
 * runner.py _labels_match(): whether two form labels name the same question.
 *
 * Deliberately NOT a similarity ratio. The EEO block is a set of labels that
 * differ by a single word — "What is your military status?" vs "What is your
 * disability status?" scores 0.85 on a ratio, and conflating those would fill
 * one with the other's answer. Token containment has no such failure: neither
 * is a subset of the other.
 *
 * At least two distinctive words are required, so a stopword-only or one-word
 * label can never match broadly.
 */
export function labelsMatch(a, b) {
  const na = questionSignature(a), nb = questionSignature(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const da = distinctive(a), db = distinctive(b);
  if (!da.size || !db.size) return false;
  const [small, large] = da.size <= db.size ? [da, db] : [db, da];
  return small.size >= 2 && isSubset(small, large);
}

// ── document slots ───────────────────────────────────────────

// runner.py _DOCUMENT_FIELD_MARKERS.
export const DOCUMENT_FIELD_MARKERS = [
  'cover letter', 'resume', 'cv', 'writing sample', 'attach', 'upload', 'document',
];

// runner.py _DOCUMENT_SLOT_MARKERS. Only these two are ever attached
// automatically; a Portfolio or Writing Sample label stays unmatched and is
// reported to the user as needing them.
const DOCUMENT_SLOT_MARKERS = [
  ['cover_letter', ['cover letter', 'coverletter']],
  ['resume', ['resum', 'cv', 'curriculum']],
];

export function documentSlotFor(label) {
  const lowered = String(label == null ? '' : label).toLowerCase();
  for (const [slot, markers] of DOCUMENT_SLOT_MARKERS) {
    if (markers.some(m => lowered.includes(m))) return slot;
  }
  return null;
}

// ── sensitive questions: the structural safety rule ──────────
//
// These categories are NEVER answered by inference, by an LLM, or by a fuzzy
// label match. They are answered only from a value the user themselves stored,
// looked up by an explicit synonym table, or else handed back to the user.
//
// This is the client-side half of the invariant stated in the module docstring
// of auto_apply/profile.py: a fabricated answer to "are you authorized to work
// in the US?" is a false declaration filed under the user's name, and a
// guessed salary figure or disability status is nobody's to guess. The server
// re-derives this classification independently and drops these fields from the
// LLM prompt entirely, so the model is never shown a field it could answer.

// Order matters only for which label the UI shows; every branch is equally
// locked. Note the deliberate \w* suffixes — an earlier version anchored on
// \bexpect\b and so missed "What are your salary expectations?", the single
// most common phrasing of the one question in here with a number for an answer.
export const SENSITIVE_PATTERNS = [
  // category, matcher (against the normalised signature)
  // \bopt\b is OPT, the US work authorisation — NOT the "opt" of "opt in".
  // Without the lookahead, "Do you opt-in to receive WhatsApp messages?"
  // classified as an immigration question, so a marketing checkbox was locked
  // behind the sponsorship tier and reported as "add your sponsorship answer
  // to your profile".
  ['sponsorship', /\bsponsor\w*|\bvisa\b|\bh1b\b|\bh 1b\b|\bwork permit\b|\bimmigration status\b|\bopt\b(?!\s+(in|out)\b)|\bcpt\b/],
  ['work_authorization', new RegExp([
    /\bright to work\b/.source,                       // standalone, UK phrasing
    /\bwork (authori\w*|eligib\w*|status)\b/.source,   // "work authorization"
    /\bemployment eligib\w*/.source,
    /\b(authori[sz]\w*|eligib\w*) to (work|be employed)\b/.source,
    // The general shape: an eligibility word somewhere before a work word.
    /\b(authori[sz]\w*|eligib\w*|legal\w*)\b[\s\S]*\b(work|employ\w*)\b/.source,
  ].join('|'))],
  ['citizenship', /\bcitizen\w*|\bnationality\b|\bpermanent resident\b|\bgreen card\b|\bpassports?\b/],
  // Date and place of birth: the profile's own answer or nothing — never the
  // model, which answered PwC's "Country / Territory of Birth" from a
  // nationality. After citizenship, so "citizen by birth" stays citizenship.
  // "year of birth" too (ExxonMobil, Oct 2026): unflagged, it went to the
  // model, which is never shown the date of birth.
  ['birth', /\b(date|country|territory|city|town|place|region|state|province|year) of birth\b|\bbirth ?(date|day|place|country|city|year)\b|\bdob\b|\bborn\b/],
  ['clearance', /\bsecurity clearance\b|\bclearance level\b|\bpolygraph\b/],
  ['criminal', /\b(convict\w*|criminal|felony|misdemeanor|background check)\b/],
  // Medical history — "Have you ever been treated for drug and/or alcohol
  // abuse?" (ExxonMobil). Answered by the standing-No rule; a wording it
  // misses is the person's, never the model's.
  ['health', /\b(drug|alcohol|substance)\w*\b[\s\S]*\b(abuse|misuse|treat\w*|rehab\w*|dependen\w*|addict\w*)\b/],
  // Anti-bribery declarations: "Are you (or have you been within the last 12
  // months) a Government Official?", "Are any of your immediate family members
  // Government Officials?" (Walmart, Oct 2026). Answered from the profile's two
  // answers only (governmentOfficialAnswer in plan.js). Ahead of
  // 'government_employment': their definitions say "employee of any government
  // agency", and "Are you a government official?" has no employment word at all —
  // it was not sensitive, and went to the model.
  ['government_official', /\b(government|public|foreign) officials?\b|\bofficials? (or employees? )?of (a|an|any|the) (government|public|foreign)\b|\bpolitically exposed\b/],
  // Employment by a government, the military, a state-owned enterprise
  // (Snowflake: "Have you ever been directly employed by (1) any government or
  // military entity, state-owned enterprise…"). An employment-history question,
  // not military SERVICE — read as the veteran question it had no profile
  // answer and could not be saved. Needs BOTH an employment word and a
  // government word, and sits ahead of 'demographic' so "served in the
  // military" stays a veteran question.
  ['government_employment', /\b(employ\w*|worked for|working for)\b[\s\S]*\b(government|military|state owned|publicly funded|public sector|civil service)\b|\b(government|military|state owned|public sector)\b[\s\S]*\bemploy\w*/],
  // Not "rate" or "pay" with present / last / previous: "Please rate your last project".
  ['salary', /\b(salary|compensation|pay|wage|rate|ctc)\b[\s\S]*\b(expect\w*|desir\w*|requir\w*|range|current|minimum)\b|\b(expect\w*|desir\w*|current|minimum)\b[\s\S]*\b(salary|compensation|pay|wage|rate|ctc)\b|\b(present|last|previous|existing)\b[\s\S]*\b(salary|compensation|wages?|ctc)\b|\b(salary|compensation|wages?|ctc)\b[\s\S]*\b(present|last|previous|existing)\b/],
  // The EEO block. browser.py _EEO_FIELD_MARKERS, as alternations.
  // "sex" too: "What is your sex?" was no EEO question without it, and went to
  // the model (Oct 2026). \bsex\b, so "sexual" is not it.
  // "How do you identify?": Capgemini's gender question, with no gender word.
  ['demographic', /\bgender\b|\bsex\b|\bhow do you identify\b|\brac(e|ial)\b|\bethnic\w*|\bveteran\b|\bmilitary\b|\bdisab\w*|\bpronoun\w*/],
  // Military service asked without the word "military": Oracle's India form
  // asks "Have you served in any of the below India Uniformed forces?" and the
  // model answered it.
  ['demographic', /\b(armed|uniformed|defen[cs]e) forces?\b|\bparamilitary\b/],
  // Neurodivergence is disability data (DoorDash's survey, Oct 2026) — it went
  // to the model without this.
  ['demographic', /\bhispanic\b|\blatino\b|\blgbtq?\b|\bsexual orientation\b|\btransgender\b|\bneuro\s?diver\w*/],
];

// Sensitive categories with no profile field, whose answer the person may save
// from a form they answered (match_guard.py STORABLE_SENSITIVE). Reused only
// for the same question — see savedEntry() in plan.js.
// Citizenship included: its questions ("Which best describes your 'U.S. person'
// status?") are worded too variously for the profile's one status to answer
// them all, so the person's own answer to the exact question is kept too.
// Birth too: Region of Birth has no profile field (match_guard.py, same set).
// Demographic too (Oct 2026): the profile answers these, but a wording the
// rules cannot place ("Would you say you have a disability?") went back to the
// person on every form. Their own answer to that exact wording is kept, and
// used only after the profile (plan.js), which they may change later.
export const STORABLE_SENSITIVE = new Set(['clearance', 'criminal', 'citizenship', 'government_employment', 'birth',
  'government_official', 'demographic']);

// browser.py _EEO_FIELD_MARKERS — kept separately because EEO fields have a
// behaviour the other sensitive categories don't: a stored "Decline to
// self-identify" is itself a legitimate answer, resolved against whatever
// wording this particular form offers.
export const EEO_FIELD_MARKERS = [
  'gender', 'race', 'ethnic', 'veteran', 'military', 'disab', 'pronoun',
  'hispanic', 'latino',
];

export function looksLikeEeoField(label) {
  const lowered = String(label == null ? '' : label).toLowerCase();
  return EEO_FIELD_MARKERS.some(m => lowered.includes(m));
}

// An employer whose NAME is a sensitive word. On Visa's application every
// question naming the company — "I agree that Visa may reach out to me via
// SMS", "Have you ever worked for Visa Inc.?" — read as a visa question and was
// sent to the profile's sponsorship answer (Oct 2026). The name is set aside
// before classifying, except where it sits in visa wording ("work Visa",
// "Visa sponsorship", "Visa status"). Mirrored in match_guard.without_employer.
const EMPLOYER_SUFFIX_RE = /[\s,]+(inc|incorporated|corp|corporation|co|company|ltd|limited|llc|plc)\.?$/i;
const VISA_WORDING_BEFORE_RE = /\b(work|h-?1b|student|employment|immigration|immigrant|nonimmigrant|tourist|business|dependent|valid|current|sponsored|a|an|your|any|which|what|l-?1|o-?1|tn|e-?3|f-?1|j-?1|opt)\s*$/i;
const VISA_WORDING_AFTER_RE = /^\s*(sponsor\w*|status|type|holder|category|categories|transfer|requirement|support|application|petition|stamp|expir\w*)/i;

/** `label` with the employer's name — when that name is itself sensitive — replaced by "the company". */
export function withoutEmployer(label, employer) {
  const text = String(label == null ? '' : label);
  let name = String(employer || '').trim();
  while (EMPLOYER_SUFFIX_RE.test(name)) name = name.replace(EMPLOYER_SUFFIX_RE, '').trim();
  if (!name || !classifySensitive(name)) return text;
  const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
  return text.replace(re, (m, at) => {
    // A name is written capitalised; "visa" in lower case is the document.
    if (!/^[A-Z]/.test(m)) return m;
    if (VISA_WORDING_BEFORE_RE.test(text.slice(0, at))) return m;
    if (VISA_WORDING_AFTER_RE.test(text.slice(at + m.length))) return m;
    return 'the company';
  });
}

/**
 * The sensitive category this label falls into, or null. `employer`, when
 * given, is the company the form belongs to — see withoutEmployer.
 *
 * Errs toward flagging: a false positive costs the user one question they
 * answer once and we remember forever, while a false negative is a fabricated
 * legal declaration. That asymmetry decides every borderline case here.
 */
export function classifySensitive(label, employer) {
  const sig = questionSignature(employer ? withoutEmployer(label, employer) : label);
  if (!sig) return null;
  for (const [category, re] of SENSITIVE_PATTERNS) {
    if (re.test(sig)) return category;
  }
  return null;
}

// Fields we must never fill from any source, however confident. Unlike the
// sensitive categories these are not "ask the user in the sidebar" either —
// the extension simply has no business touching them.
const NEVER_FILL_PATTERNS = [
  /\bssn\b|\bsocial security\b|\bnational insurance\b|\btax id\b|\bpan (card|number)\b|\baadhaar\b/,
  /\biban\b|\bswift\b|\bsort code\b|\bcvv\b|\bcredit card\b|\bcard number\b/,
  /\b(bank|routing|account) (number|no|details)\b/,
  /\bpassword\b|\bpasscode\b|\bone time (code|password)\b|\botp\b/,
  // Date of birth is no longer here: it is the 'birth' sensitive category,
  // filled from the profile's own answer only.
];

/**
 * A "label" that is really an internal identifier: Workday's question hash
 * ("28bff8b9ac631003ae3f11b9c7ba0000"), a UUID, a field name. One unbroken
 * token with digits in it, no spaces. Nobody can answer that — the model
 * least of all, which is how "Do you reside in NYC?" got a random Yes.
 */
export function looksLikeOpaqueId(label) {
  // A validation prompt standing in for the question is just as unreadable.
  // Subject-less only: Walmart's real question "Please select your gender."
  // was read as a prompt by an open "please select …" tail (Oct 2026).
  if (/^\s*(this (information|field|question) is required|(this )?(field )?is required|required|please (select|choose|make a selection|answer)(\s+(one|an?\s+(option|value|answer|response|item)|this (question|field)))?(\s+(from (the|this|a) (list|dropdown|options)|below))?|select (one|an option)|choose one)\s*[.*!]*\s*$/i
      .test(String(label || ''))) return true;
  const t = String(label || '').replace(/\*+\s*$/, '').trim();
  // Brackets too: Lever's cards[3da58b41-acf5-…][field0] went to the model as a
  // question, and came back "Ataturk University" (Palantir, Nov 2026).
  if (t.length < 12 || /\s/.test(t) || !/^[\w.:[\]-]+$/.test(t)) return false;
  // A hash or UUID: a long hex run with real digits in it — not a field name
  // like "address_line_2", which the synonym table can still make sense of.
  const hex = t.match(/[0-9a-f]{10,}/ig) || [];
  return hex.some(run => (run.match(/\d/g) || []).length >= 3) || /\d{8,}/.test(t);
}

export function isNeverFill(label) {
  const sig = questionSignature(label);
  return NEVER_FILL_PATTERNS.some(re => re.test(sig));
}

/** Values that must never be captured into the learned-answers store. */
const SECRET_VALUE_PATTERNS = [
  /^\d{3}-?\d{2}-?\d{4}$/,                 // US SSN
  /^(?:\d[ -]*?){13,19}$/,                 // card-shaped
  /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/i,       // IBAN
];

export function looksSecret(value) {
  const v = String(value == null ? '' : value).trim();
  if (!v) return false;
  return SECRET_VALUE_PATTERNS.some(re => re.test(v));
}

// ── value shaping ────────────────────────────────────────────

/**
 * Split a phone number into its dial code and the national number.
 *
 * Needed because a form with a separate country-code widget rejects the full
 * "+91 98765 43210" pasted into the number box, and one without a widget needs
 * the whole thing. Only the leading "+<digits>" is treated as a dial code —
 * a number stored without one is returned unchanged rather than having a
 * country inferred for it.
 */
export function splitPhone(phone) {
  const raw = String(phone == null ? '' : phone).trim();
  const out = { dialCode: '', national: raw, e164: raw };
  if (!raw.startsWith('+')) return out;
  const digits = raw.slice(1).replace(/\D/g, '');
  if (!digits) return out;
  // Longest-first so +1 doesn't shadow +1-none and +91 isn't read as +9.
  const KNOWN = ['1', '7', '20', '27', '30', '31', '32', '33', '34', '36', '39',
    '40', '41', '43', '44', '45', '46', '47', '48', '49', '51', '52', '54', '55',
    '56', '57', '58', '60', '61', '62', '63', '64', '65', '66', '81', '82', '84',
    '86', '90', '91', '92', '93', '94', '95', '98', '211', '212', '213', '234',
    '254', '353', '358', '359', '370', '371', '372', '380', '420', '421', '852',
    '880', '886', '966', '971', '972', '974', '977'];
  let dial = '';
  for (const code of KNOWN.slice().sort((a, b) => b.length - a.length)) {
    if (digits.startsWith(code)) { dial = code; break; }
  }
  if (!dial) return out;
  out.dialCode = '+' + dial;
  out.national = digits.slice(dial.length);
  out.e164 = '+' + digits;
  return out;
}

// "Phone — Please list your phone number including country code": the number,
// asked whole, not the country-code box beside it.
const WHOLE_NUMBER_RE = /\b(with|including|incl|include)\b[^.]{0,16}?\b(country|dial(l?ing)?|isd|calling)\s+code\b/i;
const NATIONAL_ONLY_RE = /\bwithout\b[^.]{0,16}?\b(country|dial(l?ing)?|isd|calling)\s+code\b|\bno\s+(country|isd)\s+code\b|\b(10|ten)[\s-]?digits?\b/i;
const PHONE_WORDS_RE = /\b(phone|mobile|telephone|whats\s?app)\b|\bwhat'?\s?s\s+app\b/i;

/**
 * A box for a phone NUMBER: "Phone", "Mobile", "What's APP Number" — not its
 * extension, device type or country-code box. Pure: the row's label and hints.
 */
export function isPhoneNumberField(row) {
  if (!row) return false;
  const label = String(row.label || '');
  if (/extension|\bext\b|device|type|code/i.test(label) && !WHOLE_NUMBER_RE.test(label)) return false;
  return (row.hints && row.hints.type === 'tel') || PHONE_WORDS_RE.test(label);
}

/** The label names a phone number (WhatsApp included), whatever else it says. */
export function namesPhone(label) {
  return PHONE_WORDS_RE.test(String(label || ''));
}

/**
 * A phone box that takes the number without its dial code: a number-only input
 * (no "+", no spaces — a WhatsApp number box), or one whose label or
 * placeholder says "without country code" / "10 digit". One that says "with /
 * including country code" takes the whole number.
 */
export function wantsNationalNumber(row) {
  const hints = (row && row.hints) || {};
  if (hints.type === 'number') return true;
  const text = `${(row && row.label) || ''} ${hints.placeholder || ''}`;
  if (WHOLE_NUMBER_RE.test(text)) return false;
  return NATIONAL_ONLY_RE.test(text);
}

/** The box's own limits (maxlength, pattern) accept this value. */
export function phoneFits(value, hints) {
  const h = hints || {};
  if (h.maxLength && value.length > h.maxLength) return false;
  if (h.pattern) {
    let re = null;
    for (const flags of ['v', 'u', '']) {
      try { re = new RegExp(`^(?:${h.pattern})$`, flags); break; } catch (e) { re = null; }
    }
    if (re && !re.test(value)) return false;
  }
  return true;
}

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

/** "04/2023" / "2023-04" → "2023-04-01" for the split-date writer; else ''. */
export function isoMonth(v) {
  const s = String(v || '').trim();
  let m = s.match(/^(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[2]}-${m[1].padStart(2, '0')}-01`;
  m = s.match(/^(\d{4})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-01`;
  return '';
}

/** "2023" → "2023-01-01": the split-date writer fills only the boxes a date has. */
export function isoYear(v) {
  const y = (String(v || '').match(/\b(19|20)\d{2}\b/) || [])[0];
  return y ? `${y}-01-01` : '';
}

/** Parse the date shapes resumes and profiles actually contain. Null if unsure. */
export function parseLooseDate(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return null;
  if (/^(present|current|now|immediately|asap)$/i.test(raw)) return null;

  let m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);            // 2024-06-01
  if (m) return ymd(+m[1], +m[2], +m[3]);

  m = raw.match(/^(\d{4})-(\d{1,2})$/);                          // 2024-06
  if (m) return ymd(+m[1], +m[2], 1);

  m = raw.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/);          // 06/01/2024
  if (m) {
    // Ambiguous by design. A value > 12 in the first position can only be a
    // day; otherwise assume month-first, which is what US-hosted ATS forms
    // (the overwhelming majority) mean by it.
    const a = +m[1], bb = +m[2];
    return a > 12 ? ymd(+m[3], bb, a) : ymd(+m[3], a, bb);
  }

  m = raw.match(/^(\d{1,2})[/.](\d{4})$/);                       // 06/2024
  if (m) return ymd(+m[2], +m[1], 1);

  m = raw.match(/^([A-Za-z]{3,9})\.?,?\s+(\d{4})$/);             // Jun 2024
  if (m && MONTHS[m[1].toLowerCase()]) return ymd(+m[2], MONTHS[m[1].toLowerCase()], 1);

  m = raw.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/); // June 1, 2024
  if (m && MONTHS[m[1].toLowerCase()]) return ymd(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);

  m = raw.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/); // 1 June 2024
  if (m && MONTHS[m[2].toLowerCase()]) return ymd(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);

  m = raw.match(/^(\d{4})$/);                                    // 2024
  if (m) return ymd(+m[1], 1, 1);

  return null;
}

function ymd(y, mo, d) {
  if (!y || y < 1900 || y > 2100) return null;
  if (!mo || mo < 1 || mo > 12) return null;
  if (!d || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}

const pad = n => String(n).padStart(2, '0');

/**
 * Render a date the way THIS field wants it, or '' when we cannot tell.
 *
 * Returning '' rather than a best guess matters: a garbage string in a date box
 * is worse than an empty one, because the form accepts it and the user does
 * not notice. The empty case is surfaced as "needs your answer" instead.
 */
export function formatDateForField(value, hints) {
  const d = parseLooseDate(value);
  if (!d) return '';
  const h = hints || {};
  const type = String(h.type || '').toLowerCase();

  if (type === 'date') return `${d.y}-${pad(d.m)}-${pad(d.d)}`;   // ISO, per spec
  if (type === 'month') return `${d.y}-${pad(d.m)}`;
  // A number box, or one shown as just "YYYY", holds the year alone:
  // "01/01/2027" in a number input is refused (Databricks, Dec 2026).
  if (type === 'number' || /^\s*yyyy\s*$/i.test(String(h.placeholder || ''))) return String(d.y);

  // Take the shape from whatever the field advertises.
  const hint = `${h.placeholder || ''} ${h.pattern || ''} ${h.format || ''}`.toLowerCase();
  if (/yyyy[-/.]mm[-/.]dd|iso/.test(hint)) return `${d.y}-${pad(d.m)}-${pad(d.d)}`;
  if (/dd[-/.]mm[-/.]yyyy/.test(hint)) return `${pad(d.d)}/${pad(d.m)}/${d.y}`;
  if (/mm[-/.]yyyy/.test(hint)) return `${pad(d.m)}/${d.y}`;
  if (/mm[-/.]dd[-/.]yyyy/.test(hint)) return `${pad(d.m)}/${pad(d.d)}/${d.y}`;

  // No stated shape: MM/DD/YYYY, matching the US-hosted ATS majority.
  return `${pad(d.m)}/${pad(d.d)}/${d.y}`;
}

// Gender, veteran and disability status: short stored answers ("Male", "Not a
// veteran", "No disability") that forms spell as sentences ("Cisgender man",
// "I have never served in the military", "No, I don't have a disability").
// Those share too few words with the stored text for the fuzzy matcher, so
// each answer carries the phrasings forms actually use.
//
// `test` recognises the answer in EITHER the stored value or an option; the
// guard then only lets an option in the SAME group through. That is what keeps
// "Not a veteran" off "I identify as a non-protected veteran" and "No
// disability" off "Yes, I have a disability" — each pair shares the words a
// similarity score would latch onto. `not` excludes look-alikes the test would
// otherwise catch. Groups are checked in order, so the negative answers come
// before the affirmative ones whose words they contain.
const DECLINE_WORDS = /\b(decline|prefer not|don'?t wish|do not wish|not wish to|rather not|choose not)\b/i;

export const EEO_GROUPS = {
  gender: [
    { test: /\b(trans(gender)?\s*(woman|female)|trans\s*fem\w*|mtf)\b/i,
      shapes: ['Transgender woman', 'Trans woman'] },
    { test: /\b(trans(gender)?\s*(man|male)|trans\s*masc\w*|ftm)\b/i,
      shapes: ['Transgender man', 'Trans man'] },
    { test: /\b(non[\s-]?binary|genderqueer|gender\s*non[\s-]?conforming|enby)\b/i,
      shapes: ['Non-binary', 'Nonbinary', 'Non-binary / non-conforming', 'Genderqueer'] },
    { test: /^(?!.*\btrans)(?=.*\b(female|woman|women|girl)\b)/i,
      shapes: ['Female', 'Woman', 'Cisgender woman', 'Cis woman'] },
    { test: /^(?!.*\btrans)(?=.*\b(male|man|men|boy)\b)/i,
      shapes: ['Male', 'Man', 'Cisgender man', 'Cis man'] },
  ],
  veteran_status: [
    // Before the veteran rows: "not a protected veteran" contains "protected veteran".
    { test: /\b(never served|not (a |an )?(protected )?veteran|non[\s-]?veteran|no military|have not served|haven'?t served|not served)\b|^\s*no\b/i,
      not: /\bnon[\s-]?protected veteran\b/i,
      shapes: ['I am not a protected veteran', 'I am not a veteran', 'Not a veteran',
               'I have never served in the military', 'No'] },
    { test: /\bnon[\s-]?protected veteran\b|\bveteran,? but not (a )?protected\b/i,
      // One-way: on a form that only asks protected-or-not, "not a protected
      // veteran" is true of them. "Never served" is not, so no group-level merge.
      widensTo: /^\s*(i am )?not a protected veteran\s*$/i,
      shapes: ['I identify as a non-protected veteran', 'Non-protected veteran',
               'I am not a protected veteran'] },
    { test: /\b(protected veteran|disabled veteran|recently separated|armed forces service medal)\b/i,
      shapes: ['I identify as one or more of the classifications of protected veteran',
               'I identify as a protected veteran', 'Protected veteran'] },
    { test: /\b(active duty)\b/i, shapes: ['I am on active duty', 'Active duty'] },
    { test: /\b(national guard|reserves?)\b/i,
      shapes: ['I am part of the national guard or on reserve', 'National Guard or Reserve'] },
  ],
  disability_status: [
    { test: /\b(no disability|not disabled|(don'?t|do not) have a disability|without a disability)\b|^\s*no\b/i,
      shapes: ["No, I don't have a disability", 'No, I do not have a disability',
               "No, I don't have a disability and have not had one in the past",
               'No disability', 'No'] },
    { test: /\b(have (had )?a disability|disabled|with a disability)\b|^\s*yes\b/i,
      not: /\b(don'?t|do not|not) (have|had)\b|\bnot disabled\b/i,
      shapes: ['Yes, I have a disability (or previously had a disability)',
               'Yes, I have a disability', 'Yes'] },
  ],
  // No profile field: read off the LGBTQ+ answer "No" (plan.js), so the only
  // group ever asked for is heterosexual / straight.
  sexual_orientation: [
    { test: /\b(hetero\w*|straight)\b/i, not: /\bnot\b/i,
      shapes: ['Heterosexual/Straight', 'Heterosexual / Straight', 'Heterosexual or Straight',
               'Straight/Heterosexual', 'Heterosexual', 'Straight'] },
  ],
};

/**
 * May `option` answer the stored EEO value in group `want`? The same group, or
 * an option that group explicitly widens to.
 */
export function eeoOptionAllowed(key, want, option) {
  if (want < 0) return true;
  if (eeoGroup(key, option) === want) return true;
  const g = (EEO_GROUPS[key] || [])[want];
  return !!(g && g.widensTo && g.widensTo.test(String(option || '')));
}

/** The index of the EEO group `text` belongs to under `key`, or -1. */
export function eeoGroup(key, text) {
  const t = String(text || '');
  if (!t || DECLINE_WORDS.test(t)) return -1;   // declines have their own fallback
  return (EEO_GROUPS[key] || []).findIndex(g => g.test.test(t) && !(g.not && g.not.test(t)));
}

export function eeoShapes(key, text) {
  const i = eeoGroup(key, text);
  return i < 0 ? [] : EEO_GROUPS[key][i].shapes;
}

// ── questions an AI writes an answer to ──────────────────────
//
// "Why Anthropic?", "Why do you want to work here?", "What excites you about
// this role?", a cover-letter box. No stored value answers these well: the
// right answer depends on the company and the job, so they are written per
// application from the resume (routers/extension_autofill.py _compose_answers)
// and always offered for review.
const MOTIVATION_RE = [
  /\bwhy\b[^?]{0,60}\b(join|work|interested|interest|apply|applying|want|us|role|position|company|team|opportunity|here)\b/i,
  /^\s*why\s+[^\s?][^?]{0,40}\?\s*\*?\s*$/i,            // "Why Anthropic?" / "Why Robinhood?*"
  /\bwhat (excites|interests|draws|attracts|motivates) you\b/i,
  /\bwhat about (this|the) (role|position|company|team|job)\b/i,
  /\bmotivat(ion|es|ed)\b/i,
  /\bcover letter\b/i,
  /\btell us (about yourself|why)\b/i,
];
const CHOICE_KINDS = new Set(['select', 'combobox', 'radio', 'checkbox', 'file', 'date-parts']);

/** Should this field's answer be written for this job rather than filled from the profile? */
export function isMotivationQuestion(label, kind) {
  if (kind && CHOICE_KINDS.has(kind)) return false;   // listed answers; nothing to write
  const text = String(label || '');
  return MOTIVATION_RE.some(re => re.test(text));
}

/**
 * A box that only applies when an earlier question was answered a certain way:
 * "If you answered 'Yes' to the above question, please provide additional
 * information". Left empty — autofill answered that earlier question itself
 * and has nothing true to add here, and anything it wrote would be invented.
 */
export function isConditionalFollowUp(label) {
  const text = String(label || '').replace(/[“”"']/g, '');
  return /^\s*(if|where) (you (answered|selected|chose|checked|said)|yes|so|applicable|the answer)\b/i.test(text)
      || /\bif you answered yes\b/i.test(text)
      || /^\s*(please )?(explain|elaborate|specify|provide details)\b[^.?]{0,40}\bif (yes|so|applicable)\b/i.test(text);
}

// The self-identification dropdowns. Their lists are short and closed, and
// they filter by substring as you type, so typing the stored answer hides the
// option that means it ("Male" filters out "Cisgender man", "South Asian"
// filters out "Asian"). The writer opens these and reads the whole list before
// typing anything. Long or search-as-you-type lists (city, school, country)
// are NOT in here: opening those shows nothing, or only the first rows of a
// virtualised list, so for them typing is how the right option appears.
export const READ_FIRST_KEYS = new Set([
  'gender', 'race_ethnicity', 'veteran_status', 'disability_status',
  'gender_pronouns', 'lgbtq_identity', 'citizenship_status', 'sexual_orientation',
]);

// ── field synonyms: label -> answer-bank key ─────────────────
//
// The deterministic tier. Each entry maps one answer_bank() key (see
// auto_apply/profile.py answer_bank) to the label wordings that mean it.
// Matching goes through labelsMatch(), so a synonym only needs to carry the
// distinctive words — "First Name" matches "What is your first name?" without
// an entry for the question form.
//
// `sensitive` entries are still listed: that is HOW a sensitive field gets
// answered at all, from a stored value and nothing else.
// The words a label asking for a name may hold besides the name's own words:
// "Name of current/most recent employer", "Please enter your current employer".
const NAME_FIELD_WORDS = ['name', 'current', 'currently', 'most', 'recent', 'present', 'latest', 'last',
  'previous', 'enter', 'if', 'any', 'applicable', 'who'];

export const FIELD_SYNONYMS = [
  // identity
  { key: 'first_name', labels: ['first name', 'given name', 'forename', 'legal first name'] },
  { key: 'middle_name', labels: ['middle name', 'middle names', 'middle initial', 'legal middle name'] },
  { key: 'last_name', labels: ['last name', 'surname', 'family name', 'legal last name'] },
  { key: 'full_name', labels: ['full name', 'your name', 'name', 'legal name', 'candidate name'] },
  { key: 'preferred_name', labels: ['preferred name', 'nickname', 'preferred first name'] },
  // Mr. / Ms. / Dr. A bare "Title" also means job title, so plan.js fills this
  // only into a field whose options are honorifics (hasHonorificOptions).
  { key: 'name_title', labels: ['title', 'salutation', 'name prefix', 'honorific', 'prefix'] },
  { key: 'email', labels: ['email', 'email address', 'e mail', 'contact email'] },
  // A WhatsApp number is the person's phone number (shaped for its box by
  // shapePhone: a number-only box gets it without the dial code).
  { key: 'phone', labels: ['phone', 'phone number', 'mobile', 'mobile number', 'telephone', 'contact number', 'cell',
                           'whatsapp number', 'whatsapp mobile number', 'whatsapp contact number', 'whatsapp phone number',
                           'whats app number', 'what s app number'] },

  // location
  { key: 'location', labels: ['location', 'current location', 'where are you based', 'where do you live'] },
  // Where the person would like to WORK (Oracle: "Select up to 3 work
  // locations"). Not where they live, and no profile value answers it — listed
  // so "Preferred Location" stops matching the home location above through the
  // "preferred" qualifier. plan.js leaves it to the person.
  { key: 'preferred_work_location', labels: ['preferred location', 'preferred locations', 'preferred work location', 'preferred work locations', 'location preference', 'desired location', 'desired work location'] },
  // Line 1 / line 2 are their own keys. "address line 1" used to map to the
  // whole-address key, which held city+state+country — so a street box got a
  // place name.
  { key: 'address_line1', labels: ['address line 1', 'address line1', 'address 1', 'street address', 'street', 'street line 1'] },
  { key: 'address_line2', labels: ['address line 2', 'address line2', 'address 2', 'apartment', 'suite', 'street line 2'] },
  { key: 'address', labels: ['address', 'mailing address', 'full address', 'residential address', 'postal address'] },
  { key: 'address_city', labels: ['city', 'town', 'current city', 'city of residence'] },
  { key: 'address_state', labels: ['state', 'province', 'region', 'state province'] },
  // The phone's dial code, asked on its own ("Country code" beside the number
  // on Oracle, "Country Phone Code" on Workday). Answered from the stored phone
  // number — before this it matched nothing, went to the model, and Oracle's
  // picker was left empty, so the form rejected the number beside it.
  // Never "Phone — … your phone number including country code": that is the
  // whole number (notRe; see WHOLE_NUMBER_RE).
  { key: 'phone_country_code', notRe: /\b(with|including|incl|include)\b.*\bcode\b/, labels: ['country code', 'phone country code', 'country phone code', 'dial code', 'dialing code', 'calling code', 'country calling code', 'phone code'] },
  // "Country of Application": the country of residence (the person's choice, Oct 2026).
  { key: 'address_country', labels: ['country', 'country of residence', 'country of application'] },
  { key: 'postal_code', labels: ['zip', 'zip code', 'postal code', 'postcode', 'pin code'] },

  // links
  { key: 'linkedin_url', labels: ['linkedin', 'linkedin profile', 'linkedin url'] },
  { key: 'github_url', labels: ['github', 'github profile', 'github url'] },
  { key: 'portfolio_or_website', labels: ['portfolio', 'website', 'personal website', 'portfolio url', 'personal site', 'web site'] },

  // experience
  // Name fields: matched only when the label asks for the name itself — its
  // other words must be in `only`. "How much notice must you provide your
  // current employer before leaving?" holds "current employer", and the
  // employer's name was written into a notice-period box; "Why are you leaving
  // your current employer?" and "How long have you been in your current role?"
  // were the same mistake waiting to happen.
  { key: 'current_job_title', labels: ['current title', 'current job title', 'current role', 'job title', 'most recent title', 'occupation',
    'professional title', 'current designation', 'designation', 'current position'],
    only: NAME_FIELD_WORDS.concat(['job', 'title', 'role', 'position', 'designation', 'occupation', 'company', 'employer', 'professional', 'your']) },
  { key: 'current_company', labels: ['current company', 'current employer', 'most recent company', 'most recent employer', 'company name', 'employer'],
    only: NAME_FIELD_WORDS.concat(['company', 'employer', 'organization', 'organisation', 'business']) },
  { key: 'years_of_experience', labels: ['years of experience', 'total experience', 'years experience', 'how many years of experience', 'relevant experience years'] },
  // "Type to Add Skills": Workday's skills prompt (NVIDIA). The bare "skills"
  // is one word and may only absorb one extra; this label has two.
  { key: 'top_skills', labels: ['skills', 'key skills', 'technical skills', 'core skills', 'add skills', 'type to add skills'] },

  // education
  { key: 'university', labels: ['university', 'college', 'school', 'institution', 'school name', 'university name', 'alma mater'] },
  { key: 'degree', labels: ['degree', 'degree type', 'highest degree', 'qualification', 'level of education'] },
  { key: 'major', labels: ['major', 'field of study', 'discipline', 'specialization', 'course of study', 'branch'] },
  { key: 'graduation_date', labels: ['graduation date', 'graduation year', 'year of graduation', 'expected graduation', 'end date of education', 'completion date'] },
  { key: 'gpa', labels: ['gpa', 'cgpa', 'grade point average', 'percentage marks', 'academic score'] },

  // logistics
  { key: 'notice_period', labels: ['notice period', 'how much notice', 'notice'] },
  { key: 'available_start_date', labels: ['start date', 'available start date', 'when can you start', 'earliest start date', 'availability date',
    // ExxonMobil (Oct 2026): "When are you available to start working?",
    // "…when is the earliest you will be able to start employment?"
    'available to start', 'earliest start'],
    // Never a year or month alone: "Start date year" is Greenhouse's Education
    // start year, which "start date" claimed (Databricks, Dec 2026).
    not: ['year', 'month'] },
  { key: 'willing_to_relocate', labels: ['relocate', 'willing to relocate', 'open to relocation'] },
  { key: 'remote_work_preference', labels: ['remote preference', 'work preference', 'work arrangement', 'onsite or remote', 'hybrid preference'] },
  { key: 'how_did_you_hear_about_us', labels: ['how did you hear', 'how did you find', 'referral source', 'where did you hear about us', 'source'] },

  // narrative
  { key: 'why_do_you_want_this_role', labels: ['why this role', 'why do you want to work here', 'why are you interested', 'why us', 'why this company', 'motivation'] },
  // Not "additional information" / "anything else": those are mostly follow-ups
  // ("If you answered Yes, please provide additional information") and got the
  // stored motivation sentence pasted into them.
  { key: 'cover_letter', labels: ['cover letter', 'tell us about yourself', 'introduce yourself'] },

  // sensitive — stored answers only, never inferred
  { key: 'authorized_to_work_in_country', sensitive: true, labels: ['authorized to work', 'legally authorized to work', 'work authorization', 'eligible to work', 'employment eligibility', 'right to work'] },
  { key: 'requires_visa_sponsorship', sensitive: true, labels: ['require sponsorship', 'need sponsorship', 'visa sponsorship', 'require visa', 'sponsorship now or in the future', 'sponsor work permit', 'sponsor work visa', 'sponsor employment visa'] },
  { key: 'visa_status', sensitive: true, labels: ['visa status', 'immigration status', 'work permit status', 'current visa'] },
  // Sensitive on purpose. Nationality sits beside the right-to-work questions,
  // and a guess from a dial code or an address would be an immigration-adjacent
  // declaration the person never made.
  // The US status question (citizen / permanent resident / refugee / …), not a
  // country. Matched before 'nationality' because exact signatures win first.
  { key: 'citizenship_status', sensitive: true, labels: ['citizenship status', 'citizen status', 'us citizenship status', 'citizenship immigration status'] },
  { key: 'nationality', sensitive: true, labels: ['nationality', 'citizenship', 'country of citizenship', 'nationality or citizenship', 'what is your nationality', 'indicate your nationality'] },
  // Birth details: the profile's own answers, never the model's.
  { key: 'date_of_birth', sensitive: true, labels: ['date of birth', 'birth date', 'birthdate', 'dob', 'birthday'] },
  { key: 'country_of_birth', sensitive: true, labels: ['country of birth', 'country territory of birth', 'birth country', 'country where you were born'] },
  { key: 'city_of_birth', sensitive: true, labels: ['city of birth', 'place of birth', 'birth city', 'town of birth', 'birthplace'] },
  { key: 'expected_salary', sensitive: true, labels: ['expected salary', 'salary expectation', 'desired salary', 'compensation expectation', 'expected ctc', 'desired compensation'] },
  // What the person earns now — the profile's own answer, never the expected one.
  { key: 'current_salary', sensitive: true, labels: ['current salary', 'current ctc', 'present salary', 'present ctc', 'current compensation', 'current annual salary', 'current base salary', 'last drawn salary', 'existing ctc'] },
  { key: 'gender', sensitive: true, labels: ['gender', 'gender identity', 'gender do you identify as', 'gender you identify with', 'gender identify', 'sex'] },
  // "identify your race": the bare 'race' is one word, and one-word synonyms
  // absorb only one extra word — Greenhouse's "Please identify your race" has two.
  { key: 'race_ethnicity', sensitive: true, labels: ['race', 'ethnicity', 'race ethnicity', 'racial identity', 'hispanic or latino', 'identify your race', 'identify your ethnicity'] },
  // "Have you ever served or are you currently serving in the United States
  // military?" — the same fact as veteran status, asked as a Yes/No.
  { key: 'veteran_status', sensitive: true, labels: ['veteran status', 'military status', 'protected veteran', 'military service', 'served in the military', 'serving in the military', 'served military', 'serving military', 'uniformed forces', 'armed forces', 'defence forces', 'defense forces'] },
  { key: 'disability_status', sensitive: true, labels: ['disability status', 'disability', 'disabled'] },
  { key: 'gender_pronouns', sensitive: true, labels: ['pronouns', 'preferred pronouns'] },
  { key: 'lgbtq_identity', sensitive: true, labels: ['lgbtq', 'sexual orientation', 'transgender'] },
];

/**
 * Whether a synonym names the same thing as a form label.
 *
 * Deliberately NOT labelsMatch(). That function requires two distinctive words
 * on both sides, which is right for its job (reconciling a form's own
 * missing-field list, where the EEO labels differ by exactly one word) but
 * makes every one-word key here — University, City, Degree, GPA, Country —
 * permanently unmatchable against anything but itself.
 *
 * The rule instead: the synonym's distinctive words must all appear in the
 * label, and a ONE-word synonym additionally requires the label to be
 * essentially just that field name (at most one extra distinctive word). So
 * "University" matches "University / College" and "Current City", but not
 * "Name of your previous university supervisor" — which falls through to the
 * LLM tier rather than being answered with the wrong value.
 */
function synonymMatches(syn, label, entry) {
  const ds = distinctive(syn), dl = distinctive(label);
  if (!ds.size || !dl.size) return false;
  if (!isSubset(ds, dl)) return false;
  // A name field takes only a label asking for the name (see FIELD_SYNONYMS).
  if (entry && entry.only && [...dl].some(w => !ds.has(w) && !entry.only.includes(w))) return false;
  if (ds.size === 1) {
    // A one-word synonym may only absorb ONE extra word, and only a word that
    // does not change what is being asked for: a harmless qualifier ("Current
    // City", "Legal Name") or another word this same entry already accepts
    // ("University / College"). The earlier rule accepted ANY one extra word,
    // so the bare synonym "name" claimed "Middle Name" and filled it with the
    // person's full name — and would have done the same to "Manager Name",
    // "Reference Name" and "Company Name".
    if (dl.size > 2) return false;
    if (dl.size === 2) {
      const [word] = ds;
      const extra = [...dl].find(w => w !== word);
      const siblings = new Set();
      for (const s of (entry && entry.labels) || []) {
        for (const w of distinctive(s)) siblings.add(w);
      }
      if (!NEUTRAL_QUALIFIERS.has(extra) && !siblings.has(extra)) return false;
    }
  }
  return true;
}

// Words that can sit next to a one-word field name without changing the field.
const NEUTRAL_QUALIFIERS = new Set([
  'current', 'present', 'primary', 'legal', 'full', 'official', 'home', 'permanent',
  'personal', 'contact', 'main', 'preferred',
]);

/**
 * The answer-bank key this label asks for, or null.
 *
 * Exact-signature hits are taken first across ALL entries before any
 * containment match is considered. Without that ordering a bare "Country"
 * label can be claimed by a longer entry that merely contains it, and — worse
 * — "gender" would match before "gender identity" purely on list order.
 */
const HONORIFIC_RE = /^(mr|mrs|ms|miss|mx|dr|doctor|prof|professor|sir|madam)\.?$/i;

/** True when most of a field's options are honorifics: the Title of a name. */
export function hasHonorificOptions(options) {
  const labels = (options || []).map(o => String((o && (o.label || o.value)) || '').trim())
    .filter(l => l && !/^(select|choose|none|--)/i.test(l));
  if (labels.length < 2) return false;
  return labels.filter(l => HONORIFIC_RE.test(l)).length / labels.length >= 0.6;
}

// A form's own "(optional)" / "(required)" marker: says nothing about what is
// asked. Workday labels its Social Network URLs "LinkedIn (optional)", and the
// extra word "optional" put that label past every LinkedIn synonym.
const OPTIONALITY_RE = /\(\s*(optional|required)\s*\)|\s+[-–—]?\s*optional\s*$/ig;

// British spellings, read as the American ones every synonym is written in.
// "Are you legally authorised to work in the country…" (UK/EU/APAC forms)
// matched no synonym, so the stored work-authorization answer was never read
// and the person was told to add to their profile what was already there.
// Word stems only, never a blanket -ise → -ize ("promise", "exercise").
const BRITISH_SPELLINGS = [
  [/\bauthoris(e|ed|es|ing|ation|ations)\b/gi, 'authoriz$1'],
  [/\borganis(e|ed|es|ing|ation|ations)\b/gi, 'organiz$1'],
  [/\brecognis(e|ed|es|ing)\b/gi, 'recogniz$1'],
  [/\bspecialis(e|ed|es|ing|ation|ations)\b/gi, 'specializ$1'],
  [/\blabour\b/gi, 'labor'],
  [/\bprogramme(s)?\b/gi, 'program$1'],
  [/\bcentre(s)?\b/gi, 'center$1'],
  [/\blicence(s)?\b/gi, 'license$1'],
];

/** An entry whose `not` words appear in the label is no answer for it. */
function ruledOut(entry, sig) {
  if (!entry) return false;
  if (entry.notRe && entry.notRe.test(String(sig || ''))) return true;
  if (!entry.not) return false;
  const words = new Set(String(sig || '').split(' '));
  return entry.not.some(w => words.has(w));
}

export function matchFieldKey(label, entries) {
  label = String(label || '').replace(OPTIONALITY_RE, ' ').trim();
  for (const [re, us] of BRITISH_SPELLINGS) label = label.replace(re, us);
  const sig = questionSignature(label);
  if (!sig) return null;
  const pool = (entries || FIELD_SYNONYMS).filter(e => !ruledOut(e, sig));

  for (const entry of pool) {
    for (const syn of entry.labels) {
      if (questionSignature(syn) === sig) return entry;
    }
  }
  // Containment: prefer the most specific synonym that matches, measured by how
  // many distinctive words it pins down. Ties go to the earlier entry, so the
  // list order is the tiebreak and the more specific keys are listed first
  // within each group.
  let best = null, bestWeight = -1;
  for (const entry of pool) {
    for (const syn of entry.labels) {
      if (!synonymMatches(syn, label, entry)) continue;
      const weight = distinctive(syn).size;
      if (weight > bestWeight) { best = entry; bestWeight = weight; }
    }
  }
  return best;
}

const SELF_ID_RE = /\b(voluntary\s+)?self[\s-]*identification(\s+of)?\b|\bvoluntary\s+disclosures?(\s+of)?\b/gi;

// The stored answers each sensitive category may be answered from.
const CATEGORY_KEYS = {
  sponsorship: ['requires_visa_sponsorship', 'visa_status'],
  work_authorization: ['authorized_to_work_in_country'],
  citizenship: ['citizenship_status', 'nationality'],
  birth: ['date_of_birth', 'country_of_birth', 'city_of_birth'],
  salary: ['expected_salary', 'current_salary'],
  demographic: ['gender', 'race_ethnicity', 'veteran_status', 'disability_status',
                'gender_pronouns', 'lgbtq_identity'],
};

/**
 * The stored answer a SENSITIVE question asks for, or null.
 *
 * Its own category's answers first. The open synonym search alone matched "Will
 * you require company sponsorship now or in the future to maintain or extend
 * your current work authorization status?" to current_company — it holds
 * "current" and "company" — so the stored "No" was never read. Nor is any
 * sensitive answer good enough: the same question holds "work authorization",
 * and the authorized-to-work "Yes" filed as the sponsorship answer would be the
 * opposite of what the person said. Failing that, the open search as before,
 * but only ever a sensitive entry.
 */
export function matchSensitiveKey(label, category) {
  // Workday's section names: "Self-Identification of Gender", "Voluntary
  // Self-Identification of Disability". The wrapper words left "gender" two
  // extra words to absorb, so the stored gender was never read and auto-apply
  // paused on it (NVIDIA, Oct 2026).
  label = String(label || '').replace(SELF_ID_RE, ' ').trim() || label;
  const keys = CATEGORY_KEYS[category];
  if (keys) {
    const own = matchFieldKey(label, FIELD_SYNONYMS.filter(e => keys.includes(e.key)));
    if (own) return own;
  }
  const any = matchFieldKey(label);
  if (any && any.sensitive) return any;
  // A sponsorship question in words no synonym carries: "Will you now or in
  // the future require Notion to SPONSOR an immigration case in order to employ
  // you?" — every synonym says "sponsorship", so it matched nothing and was
  // sent to the profile that already holds the answer. Last, after the open
  // search, so "authorized to work … without sponsorship" keeps its
  // authorized-to-work answer.
  if (category === 'sponsorship' && /\bsponsor/.test(questionSignature(label))) {
    return FIELD_SYNONYMS.find(e => e.key === 'requires_visa_sponsorship') || null;
  }
  // A category with one profile answer names it, whatever the wording: "your
  // current status regarding eligibility to work in India" and "your expected
  // total annual compensation" matched no synonym, and the sidebar said to add
  // to the profile answers it already held (DoorDash, Oct 2026). Never the
  // EXPECTED salary for a current / last one: that is the current salary's.
  if (category === 'work_authorization') {
    return FIELD_SYNONYMS.find(e => e.key === 'authorized_to_work_in_country') || null;
  }
  if (category === 'salary') {
    const current = /\b(current|present|last|previous|existing)\b/.test(questionSignature(label));
    return FIELD_SYNONYMS.find(e => e.key === (current ? 'current_salary' : 'expected_salary')) || null;
  }
  // An EEO question in words no synonym carries — "Would you say you have a
  // disability?" took four extra words, and went back to the person on every
  // form (Oct 2026). By the one EEO subject it names: exactly one, or nothing.
  // A spouse's service is no answer of theirs ("military spouse").
  if (category === 'demographic') {
    const sig = questionSignature(label);
    if (/\bspouses?\b|\bpartners?\b/.test(sig)) return null;
    const keys = EEO_SUBJECTS.filter(([, re]) => re.test(sig)).map(([key]) => key);
    if (keys.length === 1) return FIELD_SYNONYMS.find(e => e.key === keys[0]) || null;
  }
  return null;
}

// The EEO subject a question names, for matchSensitiveKey's last resort.
const EEO_SUBJECTS = [
  ['disability_status', /\bdisab\w*/],
  ['veteran_status', /\bveteran\w*|\bmilitary\b|\b(armed|uniformed|defen[cs]e) forces?\b|\bparamilitary\b/],
  ['gender_pronouns', /\bpronoun\w*/],
  ['lgbtq_identity', /\blgbtq?\w*|\bsexual orientation\b|\btransgender\b/],
  ['race_ethnicity', /\brac(e|ial)\b|\bethnic\w*|\bhispanic\b|\blatin[oax]\b/],
  ['gender', /\bgender\b|\bsex\b|\bhow do you identify\b/],
];
