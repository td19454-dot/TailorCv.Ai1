// The apply agent's decisions, as pure functions over a run record and a page
// snapshot. No DOM, no chrome.*, no network: every rule below is assertable
// from plain `node` (test/agent.test.mjs).
//
// Code decides only what it cannot get wrong; every judgement goes to the model:
//
//   limits        too many steps, too long                    -> pause
//   easy apply    LinkedIn's own form is the only way in       -> pause (out of scope)
//   known form    a known ATS's application, not yet filled   -> fill it
//   ats final     Workday / Oracle's own review step          -> done (the person submits)
//   gate          verification code                           -> pause
//   otherwise                                                 -> ask the model
//
// A sign-up or a site's candidate profile in front of the application is filled
// too (the model labels it "account" / "profile"), and its own last button
// pressed; the person only types the password. A newsletter, job-alert,
// contact or search form never is.
//
// What a page is — a posting, the application, a newsletter box beside it, the
// review page — is the model's call (fromModel checks its answer). Rules that
// guessed it from field counts and button words filled Abbott's newsletter
// signup with the person's email, took its "Submit" for the review page, and
// never pressed APPLY NOW.
//
// A run never ends in a submitted application. "done" means "at the review
// page"; the guard (guard.js) refuses the submit click whatever is decided here.

export const MAX_STEPS = 30;
export const MAX_RUN_MS = 20 * 60 * 1000;
// Clicks in a row that changed nothing before the run pauses.
export const MAX_NO_PROGRESS = 2;
// Fills of the same step (the model may ask for a second one; not a third).
export const MAX_FILLS_PER_STEP = 2;
const MAX_STEPS_KEPT = 40;

export const MSG = {
  done: 'Reached the review page. Check everything, then click Submit yourself.',
  easyApply: 'This job uses LinkedIn Easy Apply. The agent only handles applications on the company’s own site — fill this one on LinkedIn.',
  typePassword: 'Type a password for your new account (in both boxes if asked), then press Continue — the agent creates the account.',
  signIn: 'Sign in on this page, then press Continue.',
  signInOrCreate: 'Sign in here if you already have an account. No account yet? Press Continue and I’ll create one.',
  code: 'Enter the verification code you were sent, then press Continue.',
  steps: `Stopped after ${MAX_STEPS} steps — check where the application is, then press Continue.`,
  time: 'This application has been running for 20 minutes — check where it is, then press Continue.',
  stuck: 'The page didn’t change after the last clicks. Move it on by hand, then press Continue.',
  repeat: 'The agent was about to repeat a click that didn’t help. Move the page on by hand, then press Continue.',
  unsure: 'The agent wasn’t sure what to do on this page. Move it on by hand, then press Continue.',
  noForm: 'The agent expected a form here and found none. Move the page on by hand, then press Continue.',
  notFilled: 'This page would send an application, but the agent hasn’t filled one yet. Check the page, then press Continue.',
  notApplication: 'The agent wasn’t sure which form on this page is the application. Fill it by hand, then press Continue.',
  loading: 'This page is still loading. The agent will carry on when it appears — or press Continue.',
};

// Page words below this, with no form and no Apply, are a page still drawing.
const MIN_READABLE_TEXT = 200;
const CHROME_REGIONS = ['header', 'nav', 'footer'];

/**
 * Whether a page has drawn enough to be judged. Careers sites render with
 * script after the browser's "loaded" event: JPMorgan's posting was read while
 * still blank, the model rightly said it could see nothing, and the run paused
 * on a page that showed APPLY NOW a moment later. A blank page is never sent
 * to the model; the loop waits for this instead.
 */
export function readable(snap) {
  if (!snap) return false;
  const flags = snap.flags || {};
  if (flags.password || flags.codeInput || flags.easyApplyOnly || flags.atsFinal) return true;
  if ((snap.forms && snap.forms.length) || (snap.form && snap.form.present)) return true;
  const elements = snap.elements || [];
  if (elements.some(e => e.apply && !e.forbidden)) return true;
  return String(snap.text || '').length >= MIN_READABLE_TEXT
    && elements.some(e => !CHROME_REGIONS.includes(e.region));
}

export function newRun({ tabId, job, now }) {
  return {
    v: 1,
    tabId,
    status: 'running',        // running | filling | paused | done | stopped
    message: '',
    blockers: [],
    pauseSource: '',          // 'fill' when the form's own results view shows the pause
    pauseKind: '',            // 'loading': the run resumes by itself once the page draws
    pausedAt: 0,
    job: job || {},
    startedAt: now,
    stepCount: 0,
    steps: [],
    filled: {},               // formKey -> fills
    filledPages: 0,           // application pages filled so far: "done" needs one
    profilePages: 0,          // sign-up / profile pages filled: never count towards "done"
    clicked: {},              // clickKey -> 1
    noProgress: 0,
    gateClearedFp: '',
    fillPurpose: '',          // what the fill under way is: application | profile | account
    pending: null,            // { kind: 'click', fp, label, at, expectTab } | { kind: 'fill', key, at }
    pages: [],                // each filled page's answers, for the finished screen (keepPage)
  };
}

function urlNoHash(url) {
  return String(url || '').split('#')[0];
}

function hash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** What identifies "this page as it stands": URL, step, and its leading controls. */
export function fingerprint(snap) {
  const els = ((snap && snap.elements) || []).slice(0, 15).map(e => e.text || e.aria).join('/');
  return hash(`${urlNoHash(snap && snap.url)}|${(snap && snap.step) || ''}|${els}`);
}

/**
 * Whether the page is not the one a snapshot showed: its controls (fingerprint),
 * its headings, or its forms differ. Not its words, which a carousel or a clock
 * changes on a page that is otherwise the same.
 */
export function pageChanged(a, b) {
  if (!a || !b) return false;
  if (fingerprint(a) !== fingerprint(b)) return true;
  if ((a.headings || []).join('|') !== (b.headings || []).join('|')) return true;
  const forms = s => (s.forms || []).map(f => `${f.id}:${f.fieldCount || 0}`).join('|');
  return forms(a) !== forms(b);
}

/** Which application step a fill belongs to. Workday keeps one URL for every step. */
export function stepKey(snap) {
  let path = '';
  try { const u = new URL(snap.url); path = u.origin + u.pathname; } catch (_) { path = urlNoHash(snap && snap.url); }
  return `${path}#${(snap && snap.step) || ''}`;
}

/** A fill of one form on one step. */
export function formKey(snap, formId) {
  return `${stepKey(snap)}|${formId || ''}`;
}

export function clickKey(fp, el) {
  return `${fp}|${(el && (el.text || el.aria)) || ''}`;
}

export function record(run, kind, label, detail, now) {
  run.steps.push({ at: now || 0, kind, label: String(label || '').slice(0, 160), detail: String(detail || '').slice(0, 200) });
  if (run.steps.length > MAX_STEPS_KEPT) run.steps.splice(0, run.steps.length - MAX_STEPS_KEPT);
}

const pause = message => ({ type: 'pause', message });

/** The form code may fill without asking: a known ATS's own application. */
function knownForm(snap) {
  if (!(snap && snap.form && snap.form.certain)) return null;
  return ((snap && snap.forms) || []).find(f => f.pipeline) || null;
}

/** "done", once the run has filled an application; until then, a question for the person. */
function reachedEnd(run) {
  return run.filledPages > 0 ? { type: 'done', message: MSG.done } : pause(MSG.notFilled);
}

/** The next move for this page, or { type: 'ask_model' }. */
export function decide(run, snap, now) {
  if (run.stepCount >= MAX_STEPS) return pause(MSG.steps);
  if (now - run.startedAt > MAX_RUN_MS) return pause(MSG.time);
  const flags = (snap && snap.flags) || {};
  if (flags.easyApplyOnly) return pause(MSG.easyApply);

  const known = knownForm(snap);
  if (known) {
    const key = formKey(snap, known.id);
    if (!run.filled[key]) return { type: 'fill', key, formId: known.id, label: known.heading || '', purpose: 'application' };
  }
  if (flags.atsFinal) return { type: 'done', message: MSG.done };

  // A password page goes to the model: a sign-up is filled, and only the click
  // that would send it waits for the person's password (fromModel).
  if (flags.codeInput && run.gateClearedFp !== fingerprint(snap)) return pause(MSG.code);
  return { type: 'ask_model' };
}

// Forms the agent fills: the application and what stands in front of it.
// Mirrors routers/extension_agent.py FILLABLE / FINISH_PURPOSES.
export const FILLABLE = ['application', 'profile', 'account'];
const FINISH_PURPOSES = ['profile', 'account'];
const NOT_FINISH_PAGES = ['application_form', 'review', 'confirmation'];
export const APPLICATION_WORDS = /\b(application|apply)\b/i;

/**
 * Whether a submit-worded control is a profile's or sign-up's own last button
 * ("Finish", "Submit" under SourcingXpress's onboarding), which the agent
 * presses, rather than the application's Submit, which it never does. Every
 * condition must hold; act.js checks them again on the live element.
 */
export function finishAllowed(el, snap, resp) {
  const forms = (resp && resp.forms) || {};
  if (!el || el.forbidden !== 'submit' || el.disabled || !el.form) return false;
  if (!FINISH_PURPOSES.includes(forms[el.form])) return false;
  if (NOT_FINISH_PAGES.includes(resp && resp.page)) return false;
  if (APPLICATION_WORDS.test(`${el.text || ''} ${el.aria || ''}`)) return false;
  return String((snap && snap.form && snap.form.ats) || 'generic').toLowerCase() === 'generic';
}

/** The pause before a click that would send a sign-up or sign-in with no password typed. */
function passwordPause(el, snap, resp) {
  if (!el.form || el.tag === 'a') return null;
  const purpose = ((resp && resp.forms) || {})[el.form];
  if (purpose !== 'account' && purpose !== 'sign_in') return null;
  const form = ((snap && snap.forms) || []).find(f => f.id === el.form);
  if (!form || !form.passwordEmpty) return null;
  return pause(purpose === 'account' ? MSG.typePassword : MSG.signIn);
}

// A control that starts a new account: "Create an account", "Register",
// "Sign up", "New user". Wipro's sign-in page (Dec 2026).
const CREATE_ACCOUNT_RE = /\b(create\s+(an\s+|your\s+|a\s+new\s+|new\s+)?(account|profile)|register|sign\s*-?\s*up|new\s+(user|candidate)|join\s+now)\b/i;

/**
 * The pause before leaving a sign-in page for a new account. The model read
 * Wipro's "Sign In" form as one and still chose "Create an account" (Dec
 * 2026): it cannot know whether the person already has an account there, and
 * the browser's saved email and password are not on the page it reads. So the
 * person decides: they sign in, or press Continue on this same page, which
 * lets the click through (gateClearedFp).
 */
function signInFirst(run, el, snap, resp) {
  if (!CREATE_ACCOUNT_RE.test(`${el.text || ''} ${el.aria || ''}`)) return null;
  const purposes = Object.values((resp && resp.forms) || {});
  if (!purposes.includes('sign_in')) return null;
  if (run && run.gateClearedFp && run.gateClearedFp === fingerprint(snap)) return null;
  return pause(MSG.signInOrCreate);
}

/**
 * The model's answer, checked against the page it was given. Mirrors the
 * server's own check (routers/extension_agent.py sanitize_decision) so a
 * response that slipped past it still cannot click what the page forbids, fill
 * a form it did not call the application, or stop before anything was filled.
 */
export function fromModel(run, snap, resp) {
  const r = resp || {};
  const reason = String(r.reason || '').slice(0, 200);
  if (r.confidence === 'low' && r.action !== 'wait_for_user') return pause(reason || MSG.unsure);
  if (r.action === 'click') {
    const el = ((snap && snap.elements) || []).find(e => e.id === r.id);
    if (!el) return pause(MSG.unsure);
    const finish = finishAllowed(el, snap, r);
    if (!finish && (el.forbidden === 'submit' || el.forbidden === 'form_submit')) return reachedEnd(run);
    if ((el.forbidden && !finish) || el.disabled) return pause(MSG.unsure);
    const waitForPassword = passwordPause(el, snap, r);
    if (waitForPassword) return waitForPassword;
    const askFirst = signInFirst(run, el, snap, r);
    if (askFirst) return askFirst;
    if (run.clicked[clickKey(fingerprint(snap), el)]) return pause(MSG.repeat);
    const move = { type: 'click', id: el.id, label: el.text || el.aria, reason };
    if (finish) move.finishForm = el.form;
    return move;
  }
  if (r.action === 'fill_form') {
    const form = ((snap && snap.forms) || []).find(f => f.id === r.form);
    if (!form) return pause(MSG.noForm);
    const purpose = r.forms && r.forms[form.id];
    if (!FILLABLE.includes(purpose)) return pause(MSG.notApplication);
    const key = formKey(snap, form.id);
    if ((run.filled[key] || 0) >= MAX_FILLS_PER_STEP) return pause(reason || MSG.unsure);
    return { type: 'fill', key, formId: form.id, label: form.heading || '', reason, purpose };
  }
  if (r.action === 'done') return reachedEnd(run);
  if (r.action === 'wait_for_user') return pause(reason || MSG.unsure);
  return pause(MSG.unsure);
}

/**
 * After a click: did the page move? Updates the no-progress counter and
 * remembers the click so it is not tried again on an unchanged page.
 * Returns 'moved' | 'same' | 'stuck'.
 */
export function noteClickOutcome(run, snap) {
  const p = run.pending;
  if (!p || p.kind !== 'click') return 'moved';
  const fp = fingerprint(snap);
  if (fp !== p.fp) {
    run.noProgress = 0;
    return 'moved';
  }
  run.noProgress += 1;
  return run.noProgress >= MAX_NO_PROGRESS ? 'stuck' : 'same';
}

export const MAX_PAGES_KEPT = 20;
const MAX_ROWS_KEPT = 150;

/**
 * Keep one filled page's answers (content.js sends them as 'page_answers'):
 * the page's own script is gone once the form moves on, and the finished
 * screen lists every page. A page filled again replaces its record. Sign-up
 * pages are not kept: nothing on them to review, and they may hold an email
 * and a password. The run is in chrome.storage.session, so these never leave
 * the browser and go with the run.
 */
export function keepPage(run, page, purpose, now) {
  if (!run || !page || purpose === 'account') return false;
  const key = String(page.key || '');
  const rows = Array.isArray(page.rows) ? page.rows.slice(0, MAX_ROWS_KEPT) : [];
  if (!key || !rows.length) return false;
  if (!Array.isArray(run.pages)) run.pages = [];
  const record = { key, title: String(page.title || '').slice(0, 80), purpose: purpose || 'application', rows, at: now || 0 };
  const at = run.pages.findIndex(p => p.key === key);
  if (at >= 0) run.pages[at] = record;
  else run.pages.push(record);
  if (run.pages.length > MAX_PAGES_KEPT) run.pages.splice(0, run.pages.length - MAX_PAGES_KEPT);
  return true;
}

/** What the sidebar shows of a run. */
export function publicView(run) {
  if (!run) return null;
  return {
    status: run.status,
    message: run.message,
    blockers: run.blockers || [],
    pauseSource: run.pauseSource || '',
    job: { role: (run.job && run.job.role) || '', company: (run.job && run.job.company) || '',
           url: (run.job && run.job.url) || '' },
    steps: run.steps.slice(-12),
    stepCount: run.stepCount,
    // Every page's answers, only once it is done: renders mid-run stay small.
    pages: run.status === 'done' ? (run.pages || []) : [],
  };
}

/** The recent steps as the server's history. */
export { reachedEnd };

export function historyFor(run) {
  return run.steps.slice(-8).map(s => ({ kind: s.kind, label: s.label, detail: s.detail }));
}
