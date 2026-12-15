// The apply agent's decisions, as pure functions over a run record and a page
// snapshot. No DOM, no chrome.*, no network: every rule below is assertable
// from plain `node` (test/agent.test.mjs).
//
// Deterministic first, the model only where that can't settle it:
//
//   limits      too many steps, too long          -> pause
//   easy apply  LinkedIn's own form only          -> pause (out of scope)
//   form        fields here, not yet filled        -> fill
//   final       the page can only send             -> done (the person submits)
//   gate        password / verification code      -> pause (Phase 2 automates parts)
//   one apply   a single plain Apply, no form      -> click it
//   otherwise                                     -> ask the model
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
  password: 'Sign in or create your account on this page, then press Continue.',
  code: 'Enter the verification code you were sent, then press Continue.',
  steps: `Stopped after ${MAX_STEPS} steps — check where the application is, then press Continue.`,
  time: 'This application has been running for 20 minutes — check where it is, then press Continue.',
  stuck: 'The page didn’t change after the last clicks. Move it on by hand, then press Continue.',
  repeat: 'The agent was about to repeat a click that didn’t help. Move the page on by hand, then press Continue.',
  unsure: 'The agent wasn’t sure what to do on this page. Move it on by hand, then press Continue.',
  noForm: 'The agent expected a form here and found none. Move the page on by hand, then press Continue.',
};

export function newRun({ tabId, job, now }) {
  return {
    v: 1,
    tabId,
    status: 'running',        // running | filling | paused | done | stopped
    message: '',
    blockers: [],
    pauseSource: '',          // 'fill' when the form's own results view shows the pause
    job: job || {},
    startedAt: now,
    stepCount: 0,
    steps: [],
    filled: {},               // stepKey -> fills
    clicked: {},              // clickKey -> 1
    noProgress: 0,
    gateClearedFp: '',
    pending: null,            // { kind: 'click', fp, label, at, expectTab } | { kind: 'fill', key, at }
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

/** Which application step a fill belongs to. Workday keeps one URL for every step. */
export function stepKey(snap) {
  let path = '';
  try { const u = new URL(snap.url); path = u.origin + u.pathname; } catch (_) { path = urlNoHash(snap && snap.url); }
  return `${path}#${(snap && snap.step) || ''}`;
}

export function clickKey(fp, el) {
  return `${fp}|${(el && (el.text || el.aria)) || ''}`;
}

export function record(run, kind, label, detail, now) {
  run.steps.push({ at: now || 0, kind, label: String(label || '').slice(0, 160), detail: String(detail || '').slice(0, 200) });
  if (run.steps.length > MAX_STEPS_KEPT) run.steps.splice(0, run.steps.length - MAX_STEPS_KEPT);
}

const pause = message => ({ type: 'pause', message });

/** The next move for this page, or { type: 'ask_model' }. */
export function decide(run, snap, now) {
  if (run.stepCount >= MAX_STEPS) return pause(MSG.steps);
  if (now - run.startedAt > MAX_RUN_MS) return pause(MSG.time);
  const flags = (snap && snap.flags) || {};
  const form = (snap && snap.form) || {};
  if (flags.easyApplyOnly) return pause(MSG.easyApply);

  const key = stepKey(snap);
  if (form.present && !run.filled[key]) return { type: 'fill', key };
  if (flags.atsFinal || flags.looksFinal) return { type: 'done', message: MSG.done };

  const fp = fingerprint(snap);
  if (run.gateClearedFp !== fp) {
    if (flags.codeInput) return pause(MSG.code);
    if (flags.password) return pause(MSG.password);
  }

  if (!form.present) {
    const applies = ((snap && snap.elements) || []).filter(e => e.apply && !e.forbidden && !e.disabled);
    if (applies.length === 1 && !run.clicked[clickKey(fp, applies[0])]) {
      return { type: 'click', id: applies[0].id, label: applies[0].text || applies[0].aria, reason: 'the posting’s Apply button' };
    }
  }
  return { type: 'ask_model' };
}

/**
 * The model's answer, checked against the page it was given. Mirrors the
 * server's own check (routers/extension_agent.py sanitize_decision) so a
 * response that slipped past it still cannot click what the page forbids.
 */
export function fromModel(run, snap, resp) {
  const r = resp || {};
  const reason = String(r.reason || '').slice(0, 200);
  const form = (snap && snap.form) || {};
  if (r.action === 'click') {
    const el = ((snap && snap.elements) || []).find(e => e.id === r.id);
    if (!el) return pause(MSG.unsure);
    if (el.forbidden === 'submit' || el.forbidden === 'form_submit') return { type: 'done', message: MSG.done };
    if (el.forbidden || el.disabled) return pause(MSG.unsure);
    if (run.clicked[clickKey(fingerprint(snap), el)]) return pause(MSG.repeat);
    return { type: 'click', id: el.id, label: el.text || el.aria, reason };
  }
  if (r.action === 'fill_form') {
    if (!form.present) return pause(MSG.noForm);
    const key = stepKey(snap);
    if ((run.filled[key] || 0) >= MAX_FILLS_PER_STEP) return pause(reason || MSG.unsure);
    return { type: 'fill', key };
  }
  if (r.action === 'done') return { type: 'done', message: MSG.done };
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

/** What the sidebar shows of a run. */
export function publicView(run) {
  if (!run) return null;
  return {
    status: run.status,
    message: run.message,
    blockers: run.blockers || [],
    pauseSource: run.pauseSource || '',
    job: { role: (run.job && run.job.role) || '', company: (run.job && run.job.company) || '' },
    steps: run.steps.slice(-12),
    stepCount: run.stepCount,
  };
}

/** The recent steps as the server's history. */
export function historyFor(run) {
  return run.steps.slice(-8).map(s => ({ kind: s.kind, label: s.label, detail: s.detail }));
}
