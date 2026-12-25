// The apply agent's loop, in the background service worker.
//
// Bundled to agent_bg.bundle.js and loaded by background.js with importScripts.
// It lives here, not in the page, because the page script is destroyed on every
// navigation and a run has to follow the person from LinkedIn to the company's
// site in another tab.
//
// The loop is a state machine, not one long async function: a service worker is
// stopped after ~30 s idle, so the run is a record in chrome.storage.session and
// each event (a page finishing loading, a click landing, a fill reporting back)
// reads it, takes one step, and writes it back. A worker that restarts mid-run
// picks the record up on the next event.
//
// It never submits. "done" is the review page; the page-side guard refuses the
// submit click even if everything here were wrong.

import * as P from './policy.js';
import * as A from './access.js';

const BASE_URL = (self.__TCV_ENV && self.__TCV_ENV.BASE_URL) || 'https://thetailorcv.com';

const SETTLE_MS = 900;          // after a load completes, before reading the page
const CLICK_SETTLE_MS = 1500;   // after a click, before reading the page
const CLICK_WAIT_MS = 4000;     // how long a click gets to change the page
const TAB_WAIT_MS = 6000;       // ... when it should have opened a tab
const ADOPT_WINDOW_MS = 15000;  // a new tab this soon after our click is ours
const PING_TRIES = 24;
const PING_MS = 500;
// Pages that draw after "loaded": read again until there is something to judge,
// two reads agree and the page is not busy, for up to LOAD_WAIT_MS. Then pause, and look again every
// LOADING_RECHECK_MS for LOADING_WATCH_MS, carrying on by itself if it draws.
// Tests shorten these through self.__TCV_AGENT_TIMING.
const TIMING = Object.assign({
  READ_MS: 700,
  LOAD_WAIT_MS: 15000,
  LOADING_RECHECK_MS: 3000,
  LOADING_WATCH_MS: 2 * 60 * 1000,
  // After a page's HTML is ready, before the agent loads TailorCV into it:
  // Chrome's own job-page loading runs at document idle, just after.
  INJECT_SETTLE_MS: 600,
}, (typeof self !== 'undefined' && self.__TCV_AGENT_TIMING) || {});

// How many times a page that changed while the model read it is judged again
// before the run pauses: each look is one more model call.
const RELOOKS = 2;

const key = tabId => `tcv_agent:${tabId}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── timing log ─────────────────────────────────────────────────────────────
// One line per event in this worker's console, timed from the agent's last
// action (a tab opened, a click, a fill finished), so a slow step splits into
// the page loading, its frames loading, the agent's own waits and the AI call.
const marks = new Map();
function mark(tabId, why) {
  if (tabId == null) return;
  marks.set(tabId, Date.now());
  console.info(`[TailorCV agent] ── ${why} (tab ${tabId}) — timing from here`);
}
function tlog(tabId, msg) {
  const t0 = marks.get(tabId);
  console.info(`[TailorCV agent] ${t0 ? `+${((Date.now() - t0) / 1000).toFixed(1)}s ` : ''}${msg}`);
}
function snapLine(snap) {
  if (!snap) return 'no snapshot';
  const f = snap.form || {};
  const form = f.present
    ? `form: ${f.ats || '?'}${f.framed ? ' in a frame' : ''}, ${f.fieldCount || 0} fields, ${f.certain ? 'recognised' : 'not recognised'}`
    : 'no form yet';
  return `${form}; ${(snap.elements || []).length} controls${snap.busy ? `; busy (${snap.busy})` : ''}`;
}

async function load(tabId) {
  if (tabId == null) return null;
  const stored = await chrome.storage.session.get(key(tabId));
  return stored[key(tabId)] || null;
}
async function save(run) {
  await chrome.storage.session.set({ [key(run.tabId)]: run });
}
async function drop(tabId) {
  await chrome.storage.session.remove(key(tabId));
}

function toTab(tabId, msg) {
  return chrome.tabs.sendMessage(tabId, msg, { frameId: 0 });
}

async function render(run, override) {
  const view = Object.assign(P.publicView(run), override || {});
  try { await toTab(run.tabId, { type: 'AGENT_RENDER', run: view }); } catch (_) { /* page not ready */ }
}

// ── scheduling ─────────────────────────────────────────────────────────────

const timers = new Map();
const busy = new Set();

function schedule(tabId, ms) {
  clearTimeout(timers.get(tabId));
  timers.set(tabId, setTimeout(() => {
    timers.delete(tabId);
    advance(tabId).catch(err => console.warn('[TailorCV agent] step failed —', err && err.message));
  }, ms));
}

async function pageReady(tabId) {
  for (let i = 0; i < PING_TRIES; i++) {
    try {
      const res = await toTab(tabId, { type: 'AGENT_PING' });
      if (res && res.ok) return res;
    } catch (_) { /* content script not there yet */ }
    await sleep(PING_MS);
  }
  return null;
}

async function snapshotOf(tabId) {
  try {
    const res = await toTab(tabId, { type: 'AGENT_SNAPSHOT' });
    return res && res.snapshot ? res.snapshot : null;
  } catch (_) {
    return null;
  }
}

// ── state changes ──────────────────────────────────────────────────────────

async function pauseRun(run, message, extra) {
  run.status = 'paused';
  run.message = message;
  run.pending = null;
  run.pauseSource = (extra && extra.source) || '';
  run.pauseKind = (extra && extra.kind) || '';
  run.pausedAt = Date.now();
  run.blockers = (extra && extra.blockers) || [];
  P.record(run, 'pause', message, '', Date.now());
  await save(run);
  await render(run);
}

async function finishRun(run, message) {
  run.status = 'done';
  run.message = message || P.MSG.done;
  run.pending = null;
  P.record(run, 'done', 'Reached the review page', '', Date.now());
  await save(run);
  await render(run);
}

function hostOf(url) {
  try { return new URL(url).host; } catch (_) { return ''; }
}

/** Move a run to the tab its click opened. */
async function adopt(run, fromTab, toTabId, url) {
  if (fromTab === toTabId) return;
  const host = hostOf(url) || 'the new tab';
  mark(toTabId, `opened ${host}`);
  await render(run, { status: 'moved', message: `Continuing in the ${host} tab.` });
  run.tabId = toTabId;
  run.pending = null;
  run.noProgress = 0;
  P.record(run, 'open', `Opened ${host}`, '', Date.now());
  await drop(fromTab);
  await save(run);
  try { await chrome.tabs.update(toTabId, { active: true }); } catch (_) { /* closed already */ }
  // The load-complete event normally drives the next step; this is the fallback.
  schedule(toTabId, 3000);
}

async function openInNewTab(run, url) {
  const from = run.tabId;
  let tab;
  try {
    tab = await chrome.tabs.create({ url, openerTabId: from, active: true });
  } catch (e) {
    await pauseRun(run, `Couldn't open ${hostOf(url) || 'the application'} — open it by hand, then press Continue.`);
    return;
  }
  await adopt(run, from, tab.id, url);
}

// ── waiting for a page to draw ─────────────────────────────────────────────

/**
 * The page once it has drawn: something to judge (P.readable), the same on two
 * reads in a row, and not busy (snap.busy: a spinner showing, or Next disabled
 * over a form already answered — see snapshot.js pageBusy). A page frozen under
 * a spinner reads the same twice; judged then, the model saw the step before.
 * Returns the snapshot, null if it never drew within LOAD_WAIT_MS, or 'gone' if
 * the run stopped or moved meanwhile. A page still busy at LOAD_WAIT_MS is
 * judged as it is: the model then sees what holds it up, and a loading marker
 * that never goes away costs one wait, not the run.
 */
async function settled(tabId, first) {
  let snap = first;
  let prevFp = null;
  const deadline = Date.now() + TIMING.LOAD_WAIT_MS;
  for (;;) {
    const fp = P.fingerprint(snap);
    if (P.readable(snap) && fp === prevFp && !snap.busy) { tlog(tabId, 'page settled (two reads agree)'); return snap; }
    if (Date.now() >= deadline) {
      tlog(tabId, `stopped waiting for the page to settle (${TIMING.LOAD_WAIT_MS / 1000}s)`);
      return P.readable(snap) ? snap : null;
    }
    prevFp = fp;
    await sleep(TIMING.READ_MS);
    const fresh = await load(tabId);
    if (!fresh || fresh.status !== 'running') return 'gone';
    snap = (await snapshotOf(tabId)) || snap;
    tlog(tabId, `read — ${snapLine(snap)}${P.fingerprint(snap) === fp ? '' : ' (changed since the last read)'}`);
  }
}

/**
 * A run paused because its page was still blank: has the page drawn now? If
 * so the run is running again; if not, another look is scheduled while the
 * watch lasts. Returns whether to go on with the step.
 */
async function resumeIfDrawn(run) {
  const snap = await snapshotOf(run.tabId);
  if (snap && P.readable(snap)) {
    run.status = 'running';
    run.pauseKind = '';
    run.message = '';
    P.record(run, 'note', 'The page finished loading', '', Date.now());
    await save(run);
    await render(run);
    return true;
  }
  if (Date.now() - (run.pausedAt || 0) < TIMING.LOADING_WATCH_MS) schedule(run.tabId, TIMING.LOADING_RECHECK_MS);
  return false;
}

// ── the step ───────────────────────────────────────────────────────────────

async function advance(tabId) {
  if (busy.has(tabId)) { schedule(tabId, 700); return; }
  busy.add(tabId);
  try {
    let run = await load(tabId);
    if (!run) return;
    if (run.status === 'paused' && run.pauseKind === 'loading' && !(await resumeIfDrawn(run))) return;
    if (run.status !== 'running') return;
    tlog(tabId, 'step starts');

    if (!(await pageReady(tabId))) {
      await pauseRun(run, 'This page didn’t load TailorCV. Reload it, then press Continue.');
      return;
    }
    let snap = await snapshotOf(tabId);
    tlog(tabId, `first read — ${snapLine(snap)}`);
    if (!snap) {
      await pauseRun(run, P.MSG.unsure);
      return;
    }

    // After a click: give the page time to react before deciding it didn't.
    const afterClick = !!(run.pending && run.pending.kind === 'click');
    const expectTab = afterClick && !!run.pending.expectTab;
    if (afterClick) {
      // A click expected to open a tab (the posting's Apply) gets its whole
      // window unless the tab is adopted first: LinkedIn redraws its own page
      // as it opens one, and deciding on that redraw meant pressing Apply twice.
      const deadline = Date.now() + (expectTab ? TAB_WAIT_MS : CLICK_WAIT_MS);
      while ((expectTab || P.fingerprint(snap) === run.pending.fp) && Date.now() < deadline) {
        await sleep(700);
        const fresh = await load(tabId);
        if (!fresh || fresh.status !== 'running') return;   // adopted by another tab, or stopped
        snap = (await snapshotOf(tabId)) || snap;
      }
      tlog(tabId, `click wait over — the page ${P.fingerprint(snap) === run.pending.fp ? 'looks unchanged' : 'changed'}`);
    }

    // Judge the page only once it has drawn. A blank page never goes to the
    // model: it can only say it sees nothing, and the run paused on that.
    const drawn = await settled(tabId, snap);
    if (drawn === 'gone') return;

    // Whether the click moved the page is decided on the page as it settled,
    // not as it stood when the click wait ran out. Abbott's Next shows a
    // spinner over the old step for longer than CLICK_WAIT_MS: each slow step
    // was counted as "nothing changed" though the next step then loaded and
    // was filled, and two of them paused the run as stuck on pages that had
    // moved on (Dec 2026). settled() waits out the spinner (snap.busy).
    if (afterClick) {
      run = (await load(tabId)) || run;
      if (!run.pending) return;   // another event handled it meanwhile
      const judged = drawn || snap;
      const label = run.pending.label;
      // No tab came: this Apply is not to be pressed again on this page. The
      // model sees it in the history and picks what the page now offers.
      if (expectTab) run.clicked[P.clickKey(P.fingerprint(judged), { text: label })] = 1;
      const outcome = P.noteClickOutcome(run, judged);
      run.pending = null;
      if (outcome === 'stuck') { await pauseRun(run, P.MSG.stuck); return; }
      if (outcome === 'same') P.record(run, 'note', `Nothing changed after “${label}”`, '', Date.now());
    }

    if (!drawn) {
      await pauseRun(run, P.MSG.loading, { kind: 'loading' });
      schedule(tabId, TIMING.LOADING_RECHECK_MS);
      return;
    }
    snap = drawn;

    if (run.clearGate) {
      run.gateClearedFp = P.fingerprint(snap);
      run.clearGate = false;
    }

    let move = P.decide(run, snap, Date.now());
    if (move.type !== 'ask_model') tlog(tabId, `decided in code, no AI call: ${move.type}`);
    for (let look = 0; move.type === 'ask_model'; look++) {
      await render(run, { message: 'Reading the page…' });
      tlog(tabId, 'asking the AI…');
      const askedAt = Date.now();
      const res = await askModel(run, snap);
      move = res.error ? { type: 'pause', message: res.error } : P.fromModel(run, snap, res.data);
      tlog(tabId, `AI answered in ${((Date.now() - askedAt) / 1000).toFixed(1)}s: ${move.type}`);
      if (res.error || move.type !== 'pause' || look >= RELOOKS) break;
      // About to stop and ask the person. A page still drawing when it was read
      // looks like nothing to do: Abbott's posting showed only its careers shell
      // (top bar, talent community, footer) for a moment, the model answered "no
      // application link", and the run paused with APPLY NOW on screen (Dec
      // 2026). If the page has changed since, it is judged again instead.
      const now = await load(tabId);
      if (!now || now.status !== 'running') return;
      const fresh = await snapshotOf(tabId);
      if (!fresh || !P.pageChanged(snap, fresh)) break;
      const redrawn = await settled(tabId, fresh);
      if (redrawn === 'gone') return;
      if (!redrawn) break;
      snap = redrawn;
      P.record(run, 'note', 'The page changed while it was being read — looking again', '', Date.now());
      move = P.decide(run, snap, Date.now());
    }
    await execute(run, snap, move);
  } finally {
    busy.delete(tabId);
  }
}

const FILLING = {
  application: 'Filling the application form',
  profile: 'Filling the profile',
  account: 'Filling the sign-up form',
};
const FILLED = { application: 'Filled this page', profile: 'Filled the profile', account: 'Filled the sign-up form' };

async function execute(run, snap, move) {
  const now = Date.now();
  if (move.type === 'pause') { await pauseRun(run, move.message); return; }
  if (move.type === 'done') { await finishRun(run, move.message); return; }

  if (move.type === 'fill') {
    run.stepCount += 1;
    run.filled[move.key] = (run.filled[move.key] || 0) + 1;
    run.status = 'filling';
    run.fillPurpose = move.purpose || 'application';
    run.pending = { kind: 'fill', key: move.key, at: now };
    P.record(run, 'fill', move.label ? `Filling “${move.label}”` : FILLING[run.fillPurpose] || FILLING.application,
      move.reason || '', now);
    await save(run);
    await render(run);
    let res = null;
    try { res = await toTab(run.tabId, { type: 'AGENT_FILL', formId: move.formId || '' }); } catch (_) { res = null; }
    if (!res || !res.started) {
      run.status = 'running';
      await pauseRun(run, (res && res.error) || 'Couldn’t start filling this page. Fill it by hand, then press Continue.');
    }
    return;
  }

  if (move.type === 'click') {
    run.stepCount += 1;
    const fp = P.fingerprint(snap);
    run.clicked[P.clickKey(fp, { text: move.label })] = 1;
    let res = null;
    try {
      res = await toTab(run.tabId, { type: 'AGENT_CLICK', id: move.id, finishForm: move.finishForm || '' });
    } catch (_) { res = null; }
    if (!res || !res.ok) {
      if (res && (res.refused === 'submit' || res.refused === 'form_submit')) {
        const end = P.reachedEnd(run);
        if (end.type === 'done') await finishRun(run); else await pauseRun(run, end.message);
        return;
      }
      if (res && res.error === 'stale' && !run.staleRetry) {
        // The page redrew between the snapshot and the click: read it again, once.
        run.staleRetry = true;
        await save(run);
        schedule(run.tabId, 300);
        return;
      }
      await pauseRun(run, res && res.refused
        ? `The agent won’t click “${res.label || move.label}”. Carry on by hand, then press Continue.`
        : P.MSG.unsure);
      return;
    }
    run.staleRetry = false;
    if (res.href) {
      P.record(run, 'click', res.label || move.label, move.reason, now);
      await save(run);
      await openInNewTab(run, res.href);
      return;
    }
    P.record(run, 'click', res.label || move.label, move.reason, now);
    run.pending = { kind: 'click', fp, label: res.label || move.label, at: now, expectTab: false };
    await save(run);
    await render(run);
    mark(run.tabId, `clicked “${res.label || move.label}”`);
    schedule(run.tabId, CLICK_SETTLE_MS);
  }
}

// ── the model ──────────────────────────────────────────────────────────────

function elementForServer(e) {
  return {
    id: e.id, tag: e.tag, text: e.text, aria: e.aria || '', hrefHost: e.hrefHost || '',
    external: !!e.external, region: e.region || '', inForm: !!e.inForm, inModal: !!e.inModal,
    disabled: !!e.disabled, forbidden: e.forbidden || '', apply: !!e.apply, form: e.form || '',
  };
}

function formForServer(f) {
  return {
    id: f.id, region: f.region || '', heading: f.heading || '', text: f.text || '',
    fields: (f.fields || []).slice(0, 12).map(x => ({
      label: x.label || '', type: x.type || '', required: !!x.required,
      filled: typeof x.filled === 'boolean' ? x.filled : null })),
    fieldCount: f.fieldCount || 0, buttons: (f.buttons || []).slice(0, 6),
    // Unknown (an embedded frame's form) is null, never 0: "nothing left" would be a guess.
    requiredEmpty: typeof f.requiredEmpty === 'number' ? f.requiredEmpty : null,
    hasFile: !!f.hasFile, hasEmail: !!f.hasEmail, hasPassword: !!f.hasPassword,
    passwordEmpty: !!f.passwordEmpty,
    framed: !!f.framed, pipeline: !!f.pipeline,
  };
}

async function askModel(run, snap) {
  const job = run.job || {};
  const payload = {
    jobTitle: String(job.role || '').slice(0, 300),
    jobCompany: String(job.company || '').slice(0, 300),
    jdExcerpt: String(job.jd || '').slice(0, 2000),
    url: String(snap.url || '').slice(0, 2000),
    title: snap.title || '',
    headings: (snap.headings || []).slice(0, 12),
    text: String(snap.text || '').slice(0, 4000),
    elements: (snap.elements || []).slice(0, 120).map(elementForServer),
    forms: (snap.forms || []).slice(0, 10).map(formForServer),
    filledPages: run.filledPages || 0,
    form: snap.form || { present: false },
    flags: snap.flags || {},
    history: P.historyFor(run),
  };
  let res;
  try {
    res = await fetch(`${BASE_URL}/api/extension/agent/step`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (_) {
    return { error: 'The agent couldn’t reach TailorCV. Press Continue to try again.' };
  }
  if (res.status === 401) return { error: 'Log in to TailorCV (open the panel), then press Continue.' };
  if (res.status === 402) return { error: "You've used your free autofills. Upgrade to Pro at thetailorcv.com to keep going." };
  if (res.status === 429) return { error: 'Too many steps in a short time. Wait a minute, then press Continue.' };
  if (!res.ok) return { error: 'The agent couldn’t work out this page. Move it on by hand, then press Continue.' };
  try {
    return { data: await res.json() };
  } catch (_) {
    return { error: P.MSG.unsure };
  }
}

// ── events ─────────────────────────────────────────────────────────────────

async function handleMessage(msg, sender) {
  // grant.html's answer: an extension page, not a tab, so it names the tab
  // that asked.
  if (msg.type === 'AGENT_GRANTED') return onGranted(Number(msg.tabId), !!msg.granted);
  const tabId = sender && sender.tab && sender.tab.id;
  if (tabId == null) return { error: 'no_tab' };
  const now = Date.now();

  if (msg.type === 'AGENT_ACCESS') {
    // Asked before the agent's first step, and before anything is pressed: an
    // Apply pressed without the access would open a careers site the agent
    // could not follow.
    if (await A.hasBroadAccess(chrome)) return { data: { granted: true } };
    await openGrantWindow(tabId);
    return { data: { granted: false, asked: true } };
  }
  if (msg.type === 'AGENT_ACCESS_STATE') return { data: { granted: await A.hasBroadAccess(chrome) } };
  if (msg.type === 'AGENT_ACCESS_REMOVE') {
    try { await chrome.permissions.remove(A.BROAD); } catch (_) { /* not held */ }
    await A.syncJobPageScripts(chrome);
    return { data: { granted: await A.hasBroadAccess(chrome) } };
  }

  if (msg.type === 'AGENT_START') {
    const job = msg.job || {};
    const run = P.newRun({ tabId, job: {
      role: String(job.role || '').slice(0, 300),
      company: String(job.company || '').slice(0, 300),
      jd: String(job.jd || '').slice(0, 2000),
      url: String(job.url || '').slice(0, 2000),
    }, now });
    P.record(run, 'start', job.role ? `Started — ${job.role}${job.company ? ` at ${job.company}` : ''}` : 'Started', '', now);
    const clicked = msg.clicked;
    if (clicked && clicked.url) {
      run.stepCount += 1;
      P.record(run, 'click', clicked.label || 'Apply', 'the posting’s Apply link', now);
      await save(run);
      await openInNewTab(run, clicked.url);
    } else if (clicked) {
      // content.js pressed the posting's Apply inside the person's own click, so
      // the page's window.open still counts as their gesture. It may open a tab
      // (adopted below) or change this one.
      run.stepCount += 1;
      P.record(run, 'click', clicked.label || 'Apply', 'the posting’s Apply button', now);
      run.pending = { kind: 'click', fp: String(msg.fp || ''), label: clicked.label || 'Apply', at: now, expectTab: true };
      await save(run);
      await render(run);
      mark(tabId, `clicked “${clicked.label || 'Apply'}” on the posting`);
      schedule(tabId, CLICK_SETTLE_MS);
    } else {
      await save(run);
      await render(run);
      schedule(tabId, 50);
    }
    return { data: P.publicView(run) };
  }

  if (msg.type === 'AGENT_DROP') {
    // The person picked another job on the page the run started from: that
    // run is over, and the new job's own Start takes it from here. Dropped
    // without a word, so the panel shows that job rather than a "Stopped" card.
    clearTimeout(timers.get(tabId));
    timers.delete(tabId);
    await drop(tabId);
    return { data: null };
  }

  const run = await load(tabId);

  if (msg.type === 'AGENT_STATUS') return { data: P.publicView(run) };
  if (!run) return { error: 'no_run' };

  if (msg.type === 'AGENT_CONTINUE') {
    run.status = 'running';
    run.message = '';
    run.blockers = [];
    run.pauseSource = '';
    run.pauseKind = '';
    run.pending = null;
    run.noProgress = 0;
    run.clearGate = true;        // the person handled what was on this page
    run.clicked = {};            // the page may have changed under the person's hands
    if (run.stepCount >= P.MAX_STEPS) run.stepCount = P.MAX_STEPS - 10;
    if (now - run.startedAt > P.MAX_RUN_MS) run.startedAt = now;
    P.record(run, 'continue', 'Continued', '', now);
    await save(run);
    await render(run);
    schedule(tabId, 50);
    return { data: P.publicView(run) };
  }

  if (msg.type === 'AGENT_STOP') {
    const wasFilling = run.status === 'filling';
    run.status = 'stopped';
    run.message = 'Stopped. Carry on by hand, or start the agent again.';
    run.pending = null;
    P.record(run, 'stop', 'Stopped', '', now);
    await save(run);
    if (wasFilling) { try { await toTab(tabId, { type: 'AGENT_STOP_FILL' }); } catch (_) { /* gone */ } }
    await render(run);
    return { data: P.publicView(run) };
  }

  if (msg.type === 'AGENT_EVENT') {
    if (run.status !== 'filling' && run.status !== 'paused') return { data: P.publicView(run) };
    if (msg.kind === 'page_answers') {
      // A filled page's answers, kept for the finished screen.
      if (P.keepPage(run, msg.page, run.fillPurpose || 'application', now)) await save(run);
      return { data: P.publicView(run) };
    }
    if (msg.kind === 'fill_done') {
      run.status = 'running';
      run.pending = null;
      run.pauseSource = '';
      const n = Number(msg.filled) || 0;
      // Only an application counts towards "done": a sign-up or profile filled
      // on the way is not the application's review page.
      const purpose = run.fillPurpose || 'application';
      if (!msg.noForm) {
        if (purpose === 'application') run.filledPages = (run.filledPages || 0) + 1;
        else run.profilePages = (run.profilePages || 0) + 1;
      }
      run.fillPurpose = '';
      P.record(run, 'filled', `${FILLED[purpose] || FILLED.application}${n ? ` (${n} field${n === 1 ? '' : 's'})` : ''}`, '', now);
      await save(run);
      tlog(tabId, `fill finished (${n} fields)`);
      mark(tabId, 'fill finished');
      schedule(tabId, SETTLE_MS);
    } else if (msg.kind === 'final') {
      // Workday / Oracle's own loop reached Review and drew its results there.
      run.pauseSource = 'fill';
      await finishRun(run, P.MSG.done);
    } else if (msg.kind === 'paused') {
      // The form's results view shows the blockers and its own Continue.
      run.status = 'paused';
      run.pauseSource = 'fill';
      run.pauseKind = '';
      run.message = String(msg.message || '').slice(0, 300);
      run.blockers = (msg.blockers || []).slice(0, 12).map(b => String(b).slice(0, 160));
      run.pending = null;
      P.record(run, 'pause', run.message || 'Paused on the form', '', now);
      await save(run);
    } else if (msg.kind === 'resumed') {
      // Workday / Oracle's loop carried on from its own pause: by the person's
      // Continue, or by itself once the page after a code's Verify drew.
      if (run.status === 'paused' && run.pauseSource === 'fill') {
        run.status = 'filling';
        run.pauseSource = '';
        run.pauseKind = '';
        run.message = '';
        run.blockers = [];
        P.record(run, 'continue', 'Carrying on', '', now);
        await save(run);
      }
    } else if (msg.kind === 'stopped') {
      run.status = 'stopped';
      run.message = 'Stopped. Carry on by hand, or start the agent again.';
      run.pending = null;
      P.record(run, 'stop', 'Stopped', '', now);
      await save(run);
    } else if (msg.kind === 'error') {
      run.status = 'running';
      await pauseRun(run, String(msg.message || P.MSG.unsure).slice(0, 300));
    }
    return { data: P.publicView(run) };
  }

  return { error: 'Unknown agent message' };
}

// ── access (access.js) ─────────────────────────────────────────────────────

const GRANT_PAGE = 'grant.html';

/** The one-time Allow window: Chrome only asks from a click in the extension's own page. */
async function openGrantWindow(tabId) {
  const url = chrome.runtime.getURL(`${GRANT_PAGE}?tab=${encodeURIComponent(tabId)}`);
  try {
    await chrome.windows.create({ url, type: 'popup', width: 460, height: 540, focused: true });
  } catch (_) {
    await chrome.tabs.create({ url, active: true });
  }
}

/**
 * The person answered the Allow window. Granted: Chrome loads TailorCV on job
 * pages from now on, and a run paused for the access has its scripts loaded
 * where it stands. Either way the tab that asked is told.
 */
async function onGranted(tabId, granted) {
  const has = await A.hasBroadAccess(chrome);
  await A.syncJobPageScripts(chrome);
  if (!Number.isFinite(tabId)) return { data: { granted: has } };
  const run = await load(tabId);
  if (has && run && run.pauseKind === 'access') {
    try { await A.injectInto(chrome, tabId); } catch (_) { /* the page went away */ }
    await sleep(PING_MS);
    await render(run);
  }
  try { await toTab(tabId, { type: 'AGENT_ACCESS_RESULT', granted: has && granted }); } catch (_) { /* no panel there */ }
  return { data: { granted: has } };
}

/** Whether the top frame of a tab already runs TailorCV. */
async function answers(tabId) {
  try { return !!(await toTab(tabId, { type: 'AGENT_PING' })); } catch (_) { return false; }
}

/**
 * A page in a run's tab, on a site the install did not grant: the agent loads
 * TailorCV there itself, so the run can follow the application from the
 * careers site to its ATS. Only in a tab holding a run; nowhere else.
 */
async function loadInRunTab(d) {
  if (!d || d.tabId == null || d.tabId < 0 || !/^https?:/.test(d.url || '') || A.isListedUrl(d.url)) return;
  const run = await load(d.tabId);
  if (!run) return;
  if (!(await A.hasBroadAccess(chrome))) {
    if (d.frameId !== 0 || run.status !== 'running') return;
    await pauseRun(run, `TailorCV needs access to ${hostOf(d.url)} to carry on. Allow it in the window that opened, then press Continue.`, { kind: 'access' });
    await openGrantWindow(d.tabId);
    return;
  }
  // Chrome's own job-page registration may load it at document idle, just
  // after this: given the moment, and checked, before loading it again.
  await sleep(TIMING.INJECT_SETTLE_MS);
  try {
    if (d.frameId === 0) {
      if (await answers(d.tabId)) return;
      await A.injectInto(chrome, d.tabId);
      tlog(d.tabId, `loaded TailorCV on ${hostOf(d.url)}`);
    } else {
      await A.injectFrame(chrome, d.tabId, d.frameId);
    }
  } catch (e) {
    tlog(d.tabId, `could not load TailorCV on ${hostOf(d.url)}: ${e && e.message}`);
  }
}

if (chrome.webNavigation && chrome.webNavigation.onDOMContentLoaded) {
  chrome.webNavigation.onDOMContentLoaded.addListener(d => loadInRunTab(d)
    .catch(err => console.warn('[TailorCV agent] load failed —', err && err.message)));
}

// Chrome's job-page loading follows the access: on worker start, and whenever
// it is granted or taken away (chrome://extensions, the account menu).
if (chrome.permissions && chrome.permissions.onAdded) {
  chrome.permissions.onAdded.addListener(() => { A.syncJobPageScripts(chrome).catch(() => {}); });
  chrome.permissions.onRemoved.addListener(() => { A.syncJobPageScripts(chrome).catch(() => {}); });
}
if (chrome.permissions) A.syncJobPageScripts(chrome).catch(() => {});

// A tab the run's own click opened: the run moves there.
if (chrome.webNavigation && chrome.webNavigation.onCreatedNavigationTarget) {
  chrome.webNavigation.onCreatedNavigationTarget.addListener(async (d) => {
    const run = await load(d.sourceTabId);
    if (!run || run.status !== 'running' || !run.pending || run.pending.kind !== 'click') return;
    if (Date.now() - run.pending.at > ADOPT_WINDOW_MS) return;
    await adopt(run, d.sourceTabId, d.tabId, d.url);
  });
}

// Page and frame loads, for the timing log only: the HTML ready (DOMContentLoaded)
// and everything loaded, per frame, so an embedded form's own load shows apart
// from its host page's.
if (chrome.webNavigation && chrome.webNavigation.onDOMContentLoaded) {
  const where = d => `${d.frameId === 0 ? 'page' : 'frame'} ${hostOf(d.url) || d.url}`;
  const watched = d => marks.has(d.tabId) && /^https?:/.test(d.url || '');
  chrome.webNavigation.onDOMContentLoaded.addListener(d => { if (watched(d)) tlog(d.tabId, `${where(d)}: HTML ready`); });
  chrome.webNavigation.onCompleted.addListener(d => { if (watched(d)) tlog(d.tabId, `${where(d)}: fully loaded`); });
}

chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.status !== 'complete') return;
  if (marks.has(tabId)) tlog(tabId, 'Chrome: the tab finished loading');
  const run = await load(tabId);
  if (!run) return;
  // A load in a tab paused on a blank page (a redirect to the real careers
  // site, say) is a reason to look again; other pauses wait for the person.
  if (run.status === 'running' || (run.status === 'paused' && run.pauseKind === 'loading')) {
    schedule(tabId, SETTLE_MS);
    return;
  }
  if (run.status === 'filling') {
    // A full navigation during a fill destroys the script doing it, and it
    // will never report back. A fresh script says it is not filling.
    await sleep(SETTLE_MS);
    const ping = await pageReady(tabId);
    const again = await load(tabId);
    if (ping && !ping.filling && again && again.status === 'filling') {
      again.status = 'running';
      again.pending = null;
      P.record(again, 'note', 'The page moved on during the fill', '', Date.now());
      await save(again);
      schedule(tabId, 50);
    }
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  clearTimeout(timers.get(tabId));
  timers.delete(tabId);
  drop(tabId).catch(() => {});
});

self.__tcvAgent = { handleMessage };
// The toolbar click's loading (background.js), the same as the agent's.
self.__tcvAccess = { injectInto: (tabId, opts) => A.injectInto(chrome, tabId, opts) };
