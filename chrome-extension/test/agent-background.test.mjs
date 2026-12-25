// The apply agent's background loop (agent_bg.bundle.js), driven end to end
// against a fake chrome.* and fake pages.
//
// What this proves: the state machine's sequencing — a run follows the tab its
// click opened, lets the model judge each careers-site page (which control is
// the way in, which form is the application), fills only the form it named,
// fills a known ATS's form without asking, and ends at the page that would
// submit WITHOUT clicking it — never before an application was filled. What it does not prove: real Chrome event
// timing or real pages. That is the manual pass in the plan's verification.
//
// Slow by design (~20 s): it runs the loop's real settle and tab-wait timers.
//
// Run: npm run build && node test/agent-background.test.mjs

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import vm from 'node:vm';
import { test, run, ok, eq, deepEq } from './harness.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const BUNDLE = readFileSync(resolve(HERE, '../agent_bg.bundle.js'), 'utf8');

function listeners() {
  const fns = [];
  return { addListener: fn => fns.push(fn), fire: (...a) => Promise.all(fns.map(fn => fn(...a))) };
}

/** A fake Chrome: storage, per-tab pages, and the events the loop listens to. */
function fakeChrome(pages, modelAnswers) {
  const store = {};
  const sent = [];       // [tabId, msg.type, id?]
  let nextTab = 100;
  const chrome = {
    storage: { session: {
      get: async k => (k in store ? { [k]: JSON.parse(JSON.stringify(store[k])) } : {}),
      set: async o => { for (const [k, v] of Object.entries(o)) store[k] = JSON.parse(JSON.stringify(v)); },
      remove: async k => { for (const key of [].concat(k)) delete store[key]; },
    } },
    tabs: {
      onUpdated: listeners(),
      onRemoved: listeners(),
      sendMessage: async (tabId, msg) => {
        const p = pages[tabId];
        sent.push([tabId, msg.type, msg.id || msg.formId || '']);
        if (!p) throw new Error('no receiver');
        return p.handle(msg);
      },
      create: async ({ url }) => {
        const id = nextTab++;
        setTimeout(() => chrome.tabs.onUpdated.fire(id, { status: 'complete' }), 50);
        return { id, url };
      },
      update: async () => ({}),
    },
    webNavigation: { onCreatedNavigationTarget: listeners() },
  };
  const env = { calls: 0, bodies: [] };
  const fetch = async (url, opts) => {
    env.calls += 1;
    try { env.bodies.push(JSON.parse(opts.body)); } catch (_) { /* not JSON */ }
    // A page that changes while the model reads it.
    if (env.onFetch) env.onFetch(env.calls);
    const answer = modelAnswers.shift();
    return { ok: true, status: 200, json: async () => answer };
  };
  return Object.assign(env, { chrome, store, sent, fetch });
}

function loadBundle(env) {
  const ctx = {
    // The loop's page-drawing waits, shortened: real ones are 15 s and 2 min.
    self: { __TCV_ENV: { BASE_URL: 'http://test' },
            __TCV_AGENT_TIMING: { READ_MS: 300, LOAD_WAIT_MS: 2500, LOADING_RECHECK_MS: 500, LOADING_WATCH_MS: 20000,
                                  INJECT_SETTLE_MS: 20 } },
    chrome: env.chrome,
    fetch: env.fetch,
    setTimeout, clearTimeout, console, URL, Date, JSON, Promise,
  };
  vm.createContext(ctx);
  vm.runInContext(BUNDLE, ctx);
  return ctx.self.__tcvAgent;
}

/** A page: a list of snapshots it moves through, and what clicks and fills do. */
function fakePage(states, reactions) {
  let at = 0;
  const page = {
    get state() { return at; },
    go(n) { at = n; },
    handle: async (msg) => {
      if (msg.type === 'AGENT_PING') return { ok: true, filling: false };
      if (msg.type === 'AGENT_SNAPSHOT') return { snapshot: states[at] };
      if (msg.type === 'AGENT_RENDER') { page.lastView = msg.run; return { ok: true }; }
      if (msg.type === 'AGENT_CLICK') {
        const react = reactions.click && reactions.click(msg.id, at, msg);
        if (react && react.next != null) at = react.next;
        return (react && react.result) || { ok: true, label: msg.id };
      }
      if (msg.type === 'AGENT_FILL') {
        if (reactions.fill) setTimeout(() => reactions.fill(at), 30);
        return { started: true };
      }
      return {};
    },
  };
  return page;
}

const waitFor = async (cond, ms, what) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await cond()) return;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
};

// A drawn page has words; a blank one (text: '') is still loading.
const WORDS = 'We are hiring an engineer to build payments infrastructure across our platform. '.repeat(4);
const snap = (over) => Object.assign({
  url: 'https://acme.com/jobs/1', title: '', headings: [], text: WORDS, step: '',
  elements: [], form: { present: false, fieldCount: 0, ats: 'generic' }, flags: {},
}, over);

test('LinkedIn → company tab → the model finds Apply, fills only the application, stops at Submit (Abbott)', async () => {
  const LINKEDIN = snap({ url: 'https://www.linkedin.com/jobs/view/1/',
    elements: [{ id: 'e1', text: 'Apply', apply: true }] });
  // The posting: APPLY NOW, and a newsletter box whose Submit made the old
  // rules fill it with the person's email and call this the review page.
  const NEWS = { id: 'f1', region: 'footer', heading: 'Stay up to date with Acme', fieldCount: 1,
                 fields: [{ label: 'Email', type: 'email' }], buttons: ['e2'], hasEmail: true, pipeline: true };
  const POSTING = snap({
    elements: [{ id: 'e1', text: 'Apply now', apply: true }, { id: 'e2', text: 'Submit', forbidden: 'submit', form: 'f1' }],
    forms: [NEWS], form: { present: true, fieldCount: 1, ats: 'generic', certain: false }, flags: { looksFinal: true } });
  const APP = { id: 'f1', region: 'main', heading: 'Your application', fieldCount: 6, pipeline: true };
  const FORM = snap({ url: 'https://acme.com/jobs/1/apply', form: { present: true, fieldCount: 6, ats: 'generic', certain: false },
    forms: [APP], elements: [{ id: 'e1', text: 'Next', form: 'f1' }, { id: 'e2', text: 'Back' }] });
  const REVIEW = snap({ url: 'https://acme.com/jobs/1/apply/review',
    elements: [{ id: 'e1', text: 'Submit application', forbidden: 'submit' }, { id: 'e2', text: 'Back' }],
    flags: { looksFinal: true } });

  const pages = {};
  const env = fakeChrome(pages, [
    { page: 'job_posting', forms: { f1: 'newsletter' }, action: 'click', id: 'e1', confidence: 'high', reason: 'The posting’s Apply.' },
    { page: 'application_form', forms: { f1: 'application' }, action: 'fill_form', form: 'f1', confidence: 'high', reason: 'The application.' },
    { page: 'application_form', forms: { f1: 'application' }, action: 'click', id: 'e1', confidence: 'high', reason: 'Next moves on.' },
    { page: 'review', forms: {}, action: 'done', confidence: 'high', reason: 'The review page.' },
  ]);
  const agent = loadBundle(env);

  pages[1] = fakePage([LINKEDIN], {});
  let fills = 0;
  pages[2] = fakePage([POSTING, FORM, REVIEW], {
    click: (id, at) => (at === 0 && id === 'e1' ? { next: 1, result: { ok: true, label: 'Apply now' } }
      : at === 1 && id === 'e1' ? { next: 2, result: { ok: true, label: 'Next' } } : null),
    fill: (at) => {
      fills++;
      eq(at, 1, 'filled on the application page, never on the posting');
      agent.handleMessage({ type: 'AGENT_EVENT', kind: 'fill_done', filled: 6 }, { tab: { id: 2 } });
    },
  });

  // The person clicks Start; content.js pressed LinkedIn's Apply in that click.
  await agent.handleMessage({ type: 'AGENT_START', job: { role: 'Engineer', company: 'Acme' },
                              clicked: { label: 'Apply' }, fp: 'pre-click' }, { tab: { id: 1 } });
  // LinkedIn's handler opens the company's page in a new tab.
  await env.chrome.webNavigation.onCreatedNavigationTarget.fire({ sourceTabId: 1, tabId: 2, url: 'https://acme.com/jobs/1' });
  ok(!env.store['tcv_agent:1'], 'the run left the LinkedIn tab');
  ok(env.store['tcv_agent:2'], 'and moved to the company tab');
  await env.chrome.tabs.onUpdated.fire(2, { status: 'complete' });

  await waitFor(() => env.store['tcv_agent:2'] && env.store['tcv_agent:2'].status === 'done', 25000, 'done');

  const clicks2 = env.sent.filter(([t, type]) => t === 2 && type === 'AGENT_CLICK').map(([, , id]) => id);
  deepEq(clicks2, ['e1', 'e1'], 'Apply now, then Next — nothing else');
  eq(fills, 1, 'the form was filled once');
  deepEq(env.sent.filter(([t, type]) => t === 2 && type === 'AGENT_FILL').map(([, , f]) => f), ['f1'],
         'the fill names the form the model called the application');
  eq(pages[2].state, 2, 'ended on the review page');
  ok(!env.sent.some(([t, type]) => t === 1 && type === 'AGENT_CLICK'), 'never clicked on LinkedIn from the worker');
  const run = env.store['tcv_agent:2'];
  ok(run.steps.some(s => s.kind === 'open'), 'the hop to the new tab is in the log');
  eq(run.filledPages, 1);
  eq(pages[2].lastView.status, 'done');
});

test('a sign-in page goes to the model; its Sign In waits for the password, then Continue clicks it', async () => {
  const FORM = { id: 'f1', heading: 'Sign in', fieldCount: 2, hasEmail: true, hasPassword: true, passwordEmpty: true };
  const els = [{ id: 'e1', tag: 'button', text: 'Sign In', form: 'f1' }, { id: 'e2', tag: 'a', text: 'Create Account' }];
  const EMPTY = snap({ url: 'https://careers.acme.com/login', flags: { password: true, signIn: true },
    forms: [FORM], elements: els });
  const TYPED = snap({ url: 'https://careers.acme.com/login', flags: { password: true, signIn: true },
    forms: [Object.assign({}, FORM, { passwordEmpty: false })], elements: els });
  const AFTER = snap({ url: 'https://careers.acme.com/jobs/1', elements: [{ id: 'e1', text: 'Apply now', apply: true }] });
  const signIn = { page: 'sign_in', forms: { f1: 'sign_in' }, action: 'click', id: 'e1', confidence: 'high', reason: 'Sign in.' };
  const pages = {};
  const env = fakeChrome(pages, [signIn, signIn, { page: 'job_posting', action: 'wait_for_user', reason: 'Stop here.' }]);
  const agent = loadBundle(env);
  pages[5] = fakePage([EMPTY, TYPED, AFTER], { click: id => (id === 'e1' ? { next: 2 } : null) });

  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 5 } });
  await waitFor(() => env.store['tcv_agent:5'].status === 'paused', 8000, 'pause');
  eq(env.store['tcv_agent:5'].message, 'Sign in on this page, then press Continue.');
  eq(env.calls, 1, 'the model judged the page');
  eq(env.sent.filter(([, type]) => type === 'AGENT_CLICK').length, 0, 'nothing sent with no password');

  pages[5].go(1);   // the person typed it
  await agent.handleMessage({ type: 'AGENT_CONTINUE' }, { tab: { id: 5 } });
  await waitFor(() => env.store['tcv_agent:5'].message === 'Stop here.', 10000, 'past the sign-in');
  eq(env.sent.filter(([, type, id]) => type === 'AGENT_CLICK' && id === 'e1').length, 1, 'Sign In pressed once');
});

test('Submit before any application was filled asks the person; after a fill it is done — nothing clicked', async () => {
  const PAGE = snap({ url: 'https://acme.com/apply', elements: [
    { id: 'e1', text: 'Send', forbidden: '' }, { id: 'e2', text: 'Submit', forbidden: 'submit' },
    { id: 'e3', text: 'Next' },
  ] });
  let pages = {};
  let env = fakeChrome(pages, [{ action: 'click', id: 'e2', confidence: 'high' }]);
  let agent = loadBundle(env);
  pages[7] = fakePage([PAGE], {});
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 7 } });
  await waitFor(() => env.store['tcv_agent:7'].status === 'paused', 8000, 'pause');
  ok(/hasn’t filled one yet/.test(env.store['tcv_agent:7'].message), env.store['tcv_agent:7'].message);
  eq(env.sent.filter(([, type]) => type === 'AGENT_CLICK').length, 0);

  // A known ATS's application: filled without asking, then the model's Submit is "done".
  const LEVER = snap({ url: 'https://jobs.lever.co/acme/1/apply',
    form: { present: true, fieldCount: 8, ats: 'lever', certain: true },
    forms: [{ id: 'f1', heading: 'Submit your application', fieldCount: 8, pipeline: true }],
    elements: [{ id: 'e1', text: 'Submit application', forbidden: 'submit', form: 'f1' }] });
  pages = {};
  env = fakeChrome(pages, [{ page: 'review', action: 'click', id: 'e1', confidence: 'high' }]);
  agent = loadBundle(env);
  pages[8] = fakePage([LEVER], {
    fill: () => agent.handleMessage({ type: 'AGENT_EVENT', kind: 'fill_done', filled: 8 }, { tab: { id: 8 } }),
  });
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 8 } });
  await waitFor(() => env.store['tcv_agent:8'].status === 'done', 8000, 'done');
  deepEq(env.sent.filter(([, type]) => type === 'AGENT_FILL').map(([, , f]) => f), ['f1']);
  eq(env.sent.filter(([, type]) => type === 'AGENT_CLICK').length, 0);
});

test('Stop ends the run and tells a filling page to stop', async () => {
  const FORM = snap({ url: 'https://jobs.lever.co/acme/1/apply',
    form: { present: true, fieldCount: 3, ats: 'lever', certain: true },
    forms: [{ id: 'f1', fieldCount: 3, pipeline: true }] });
  const pages = {};
  const env = fakeChrome(pages, []);
  const agent = loadBundle(env);
  pages[9] = fakePage([FORM], {});   // never reports the fill
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 9 } });
  await waitFor(() => env.store['tcv_agent:9'].status === 'filling', 8000, 'filling');
  await agent.handleMessage({ type: 'AGENT_STOP' }, { tab: { id: 9 } });
  eq(env.store['tcv_agent:9'].status, 'stopped');
  ok(env.sent.some(([t, type]) => t === 9 && type === 'AGENT_STOP_FILL'));
  // A late report from the page does not revive it.
  await agent.handleMessage({ type: 'AGENT_EVENT', kind: 'fill_done' }, { tab: { id: 9 } });
  eq(env.store['tcv_agent:9'].status, 'stopped');
});

// JPMorgan: the browser said "loaded" while the posting was still blank; the
// model, shown nothing, said it could see nothing, and the run paused on a
// page that showed APPLY NOW a moment later.
const BLANK = snap({ url: 'https://jpmc.example/job/1', text: '', elements: [] });
const LATE_POSTING = snap({ url: 'https://jpmc.example/job/1',
  elements: [{ id: 'e1', text: 'APPLY NOW', apply: true, region: 'main' }] });
const CLICK_APPLY = { page: 'job_posting', forms: {}, action: 'click', id: 'e1', confidence: 'high' };

test('a page that draws late is waited for, then judged once — no pause (JPMorgan)', async () => {
  const pages = {};
  const env = fakeChrome(pages, [CLICK_APPLY]);
  const agent = loadBundle(env);
  pages[13] = fakePage([BLANK, LATE_POSTING], {});
  setTimeout(() => pages[13].go(1), 1200);   // draws within the wait
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 13 } });
  await waitFor(() => env.sent.some(([t, type]) => t === 13 && type === 'AGENT_CLICK'), 8000, 'the Apply click');
  eq(env.calls, 1, 'the model was asked once, about the drawn page');
  ok(!env.store['tcv_agent:13'].steps.some(s => s.kind === 'pause'), 'never paused');
  await agent.handleMessage({ type: 'AGENT_STOP' }, { tab: { id: 13 } });
});

test('a page that stays blank pauses without the model, and carries on by itself once it draws', async () => {
  const pages = {};
  const env = fakeChrome(pages, [CLICK_APPLY]);
  const agent = loadBundle(env);
  pages[15] = fakePage([BLANK, LATE_POSTING], {});
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 15 } });
  await waitFor(() => env.store['tcv_agent:15'].status === 'paused', 8000, 'the loading pause');
  ok(/still loading/.test(env.store['tcv_agent:15'].message), env.store['tcv_agent:15'].message);
  eq(env.calls, 0, 'a blank page is never sent to the model');
  // It draws, with no load event and no Continue: the watch notices.
  pages[15].go(1);
  await waitFor(() => env.sent.some(([t, type]) => t === 15 && type === 'AGENT_CLICK'), 8000, 'the Apply click');
  eq(env.calls, 1);
  ok(env.store['tcv_agent:15'].steps.some(s => s.label === 'The page finished loading'));
  await agent.handleMessage({ type: 'AGENT_STOP' }, { tab: { id: 15 } });
});

test('other pauses still wait for the person when the page reloads', async () => {
  const LOGIN = snap({ url: 'https://acme.com/login', flags: { codeInput: true },
    elements: [{ id: 'e1', text: 'Verify' }] });
  const pages = {};
  const env = fakeChrome(pages, []);
  const agent = loadBundle(env);
  pages[17] = fakePage([LOGIN], {});
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 17 } });
  await waitFor(() => env.store['tcv_agent:17'].status === 'paused', 8000, 'the code pause');
  await env.chrome.tabs.onUpdated.fire(17, { status: 'complete' });
  await new Promise(r => setTimeout(r, 2000));
  eq(env.store['tcv_agent:17'].status, 'paused');
  eq(env.calls, 0);
});

test('a Workday / Oracle hand-off that pauses and resumes is reported as such — the panel never shows a stale "filling"', async () => {
  const ORACLE = snap({ url: 'https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/1/apply/email',
    form: { present: true, fieldCount: 2, ats: 'oracle', certain: true },
    forms: [{ id: 'f1', heading: 'Enter your email address.', fieldCount: 2, pipeline: true }] });
  const pages = {};
  const env = fakeChrome(pages, []);
  const agent = loadBundle(env);
  pages[19] = fakePage([ORACLE], {});   // the loop runs in the page; it reports by events
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 19 } });
  await waitFor(() => env.store['tcv_agent:19'].status === 'filling', 8000, 'filling');

  let res = await agent.handleMessage({ type: 'AGENT_EVENT', kind: 'paused', message: 'Enter the code', blockers: [] }, { tab: { id: 19 } });
  eq(res.data.status, 'paused', 'the page gets the paused record back');
  ok(res.data.steps.some(s => s.kind === 'pause' && s.label === 'Enter the code'));

  res = await agent.handleMessage({ type: 'AGENT_EVENT', kind: 'resumed' }, { tab: { id: 19 } });
  eq(res.data.status, 'filling');
  ok(res.data.steps.some(s => s.label === 'Carrying on'));

  res = await agent.handleMessage({ type: 'AGENT_EVENT', kind: 'final' }, { tab: { id: 19 } });
  eq(res.data.status, 'done');
  eq(env.calls, 0, 'no model call: Oracle\'s own loop drove it');
});

test('every filled page\'s answers are kept with the run, and shown only once it is done', async () => {
  const WD = snap({ url: 'https://pwc.wd3.myworkdayjobs.com/en-US/Global_Experienced_Careers/job/1/apply',
    form: { present: true, fieldCount: 6, ats: 'workday', certain: true },
    forms: [{ id: 'f1', heading: 'My Information', fieldCount: 6, pipeline: true }] });
  const pages = {};
  const env = fakeChrome(pages, []);
  const agent = loadBundle(env);
  pages[21] = fakePage([WD], {});
  const tab = { tab: { id: 21 } };
  await agent.handleMessage({ type: 'AGENT_START', job: { role: 'Analyst', company: 'PwC' } }, tab);
  await waitFor(() => env.store['tcv_agent:21'].status === 'filling', 8000, 'filling');
  const page = (key, title, rows) => ({ type: 'AGENT_EVENT', kind: 'page_answers', page: { key, title, rows } });
  const row = (label, value, action, source) => ({ label, value, action: action || 'fill', source: source || 'profile', reason: '' });

  let res = await agent.handleMessage(page('wd#My Information', 'My Information', [row('Legal Name', 'Ada Lovelace')]), tab);
  deepEq(res.data.pages, [], 'mid-run renders carry no answers');
  await agent.handleMessage(page('wd#Application Questions', 'Application Questions',
    [row('Notice period', '30 days', 'suggest', 'ai')]), tab);
  // The same page again (a refill): replaced, not added.
  await agent.handleMessage(page('wd#My Information', 'My Information',
    [row('Legal Name', 'Ada Lovelace'), row('Phone', '+91 9876543210')]), tab);
  // Nothing to keep: a page with no answers.
  await agent.handleMessage(page('wd#Review', 'Review', []), tab);
  const kept = env.store['tcv_agent:21'].pages;
  deepEq(kept.map(p => [p.key, p.rows.length]), [['wd#My Information', 2], ['wd#Application Questions', 1]]);

  res = await agent.handleMessage({ type: 'AGENT_EVENT', kind: 'final' }, tab);
  eq(res.data.status, 'done');
  deepEq(res.data.pages.map(p => p.title), ['My Information', 'Application Questions'], 'the done view lists every page, oldest first');
  eq(res.data.pages[1].rows[0].source, 'ai');
});

test('closing the tab drops the run', async () => {
  const pages = {};
  const env = fakeChrome(pages, []);
  const agent = loadBundle(env);
  pages[11] = fakePage([snap({ flags: { easyApplyOnly: true } })], {});
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 11 } });
  await waitFor(() => env.store['tcv_agent:11'].status === 'paused', 8000, 'easy apply pause');
  await env.chrome.tabs.onRemoved.fire(11);
  await waitFor(() => !env.store['tcv_agent:11'], 2000, 'drop');
});

test('picking another LinkedIn job drops the paused run quietly, and a fresh Start runs the new job', async () => {
  const VASTIKA = 'https://www.linkedin.com/jobs/search-results/?currentJobId=111&keywords=ml';
  const pages = {};
  const env = fakeChrome(pages, []);
  const agent = loadBundle(env);
  pages[21] = fakePage([snap({ url: VASTIKA, flags: { easyApplyOnly: true } })], {});
  const started = await agent.handleMessage({ type: 'AGENT_START', job: { role: 'ML Engineer', company: 'Vastika Inc', url: VASTIKA } },
                                            { tab: { id: 21 } });
  eq(started.data.job.url, VASTIKA, 'the page can tell which posting the run belongs to');
  await waitFor(() => env.store['tcv_agent:21'].status === 'paused', 8000, 'easy apply pause');

  const renders = env.sent.filter(([t, type]) => t === 21 && type === 'AGENT_RENDER').length;
  const res = await agent.handleMessage({ type: 'AGENT_DROP' }, { tab: { id: 21 } });
  eq(res.data, null);
  eq(env.store['tcv_agent:21'], undefined, 'the run is gone');
  eq(env.sent.filter(([t, type]) => t === 21 && type === 'AGENT_RENDER').length, renders, 'no "Stopped" card drawn over the new job');
  eq((await agent.handleMessage({ type: 'AGENT_STATUS' }, { tab: { id: 21 } })).data, null);

  const GOLDEN = 'https://www.linkedin.com/jobs/search-results/?currentJobId=222&keywords=ml';
  pages[21] = fakePage([snap({ url: GOLDEN, elements: [{ id: 'e1', text: 'Apply', apply: true, region: 'main' }] })], {});
  const fresh = await agent.handleMessage({ type: 'AGENT_START', job: { role: 'AI Engineer', company: 'GoldenSource', url: GOLDEN },
                                            clicked: { url: 'https://www.thegoldensource.com/company/careers/' } },
                                          { tab: { id: 21 } });
  eq(fresh.data.job.company, 'GoldenSource');
  ok(!fresh.data.steps.some(s => /Vastika|Easy Apply/.test(s.label)), 'none of the old job\'s steps');
  await agent.handleMessage({ type: 'AGENT_STOP' }, { tab: { id: 21 } });
});

// ── sign-up → profile → application, with no help but the password ─────────

test('a job board: sign up (password typed by the person), finish the profile, fill the application, stop at its Submit', async () => {
  const NEWS = { id: 'f2', region: 'footer', heading: 'Get job alerts', fieldCount: 1, hasEmail: true };
  const SIGNUP_FORM = { id: 'f1', heading: 'Create your account', fieldCount: 4, hasEmail: true,
                        hasPassword: true, passwordEmpty: true };
  const signupEls = [{ id: 'e1', tag: 'button', text: 'Create account', form: 'f1' },
                     { id: 'e2', tag: 'button', text: 'Subscribe', form: 'f2' }];
  const SIGNUP = snap({ url: 'https://jobs.board.example/signup', flags: { password: true, signIn: true },
    forms: [SIGNUP_FORM, NEWS], elements: signupEls });
  const SIGNUP_TYPED = snap({ url: 'https://jobs.board.example/signup', flags: { password: true, signIn: true },
    forms: [Object.assign({}, SIGNUP_FORM, { passwordEmpty: false }), NEWS], elements: signupEls });
  const PROFILE = snap({ url: 'https://jobs.board.example/onboarding/jobseeker',
    form: { present: true, fieldCount: 9, ats: 'generic', certain: false },
    forms: [{ id: 'f1', heading: 'Complete your profile', fieldCount: 9 }, NEWS],
    elements: [{ id: 'e1', tag: 'button', text: 'Finish', form: 'f1', forbidden: 'submit' },
               { id: 'e2', tag: 'button', text: 'Subscribe', form: 'f2' }] });
  const APPLICATION = snap({ url: 'https://jobs.board.example/jobs/42/apply',
    form: { present: true, fieldCount: 6, ats: 'generic', certain: false },
    forms: [{ id: 'f1', heading: 'Apply for AI Engineer', fieldCount: 6 }],
    elements: [{ id: 'e1', tag: 'button', text: 'Submit application', form: 'f1', forbidden: 'submit' }] });

  const pages = {};
  const answers = [
    { page: 'sign_in', forms: { f1: 'account', f2: 'job_alert' }, action: 'fill_form', form: 'f1', confidence: 'high' },
    { page: 'sign_in', forms: { f1: 'account', f2: 'job_alert' }, action: 'click', id: 'e1', confidence: 'high' },
    { page: 'sign_in', forms: { f1: 'account', f2: 'job_alert' }, action: 'click', id: 'e1', confidence: 'high' },
    { page: 'other', forms: { f1: 'profile', f2: 'job_alert' }, action: 'fill_form', form: 'f1', confidence: 'high' },
    // A profile filled is not an application: "done" here must not end the run.
    { page: 'other', forms: { f1: 'profile', f2: 'job_alert' }, action: 'done', confidence: 'high' },
  ];
  const env = fakeChrome(pages, answers);
  const agent = loadBundle(env);
  const fills = [];
  const finishes = [];
  const done = (filled) => agent.handleMessage({ type: 'AGENT_EVENT', kind: 'fill_done', filled }, { tab: { id: 30 } });
  pages[30] = fakePage([SIGNUP, SIGNUP_TYPED, PROFILE, APPLICATION], {
    fill: at => { fills.push(at); done(at === 0 ? 3 : 8); },
    click: (id, at, msg) => {
      if (at === 1 && id === 'e1') return { next: 2 };
      if (at === 2 && id === 'e1') { finishes.push(msg.finishForm); return { next: 3 }; }
      return null;
    },
  });

  await agent.handleMessage({ type: 'AGENT_START', job: { role: 'AI Engineer' } }, { tab: { id: 30 } });
  // 1. The sign-up is filled (not the job-alert box), 2. its send waits for the password.
  await waitFor(() => env.store['tcv_agent:30'].status === 'paused', 10000, 'the password pause');
  const r1 = env.store['tcv_agent:30'];
  ok(/Type a password for your new account/.test(r1.message), r1.message);
  deepEq(fills, [0]);
  eq(r1.filledPages, 0, 'a sign-up is not the application');
  eq(r1.profilePages, 1);
  ok(r1.steps.some(s => s.label.startsWith('Filled the sign-up form')));
  eq(env.sent.filter(([, type]) => type === 'AGENT_CLICK').length, 0);

  // 3. The person types the password and presses Continue: Create account is pressed.
  pages[30].go(1);
  await agent.handleMessage({ type: 'AGENT_CONTINUE' }, { tab: { id: 30 } });
  // 4. The profile is filled, and "done" there is refused (nothing applied for yet).
  await waitFor(() => env.store['tcv_agent:30'].status === 'paused', 12000, 'the profile-only pause');
  const r2 = env.store['tcv_agent:30'];
  ok(/hasn’t filled one yet/.test(r2.message), r2.message);
  deepEq(fills, [0, 2]);
  eq(r2.profilePages, 2);
  eq(r2.filledPages, 0);

  // 5. Continue: the profile's Finish is pressed as a finish of its own form.
  answers.push(
    { page: 'other', forms: { f1: 'profile', f2: 'job_alert' }, action: 'click', id: 'e1', confidence: 'high' },
    { page: 'application_form', forms: { f1: 'application' }, action: 'fill_form', form: 'f1', confidence: 'high' },
    { page: 'application_form', forms: { f1: 'application' }, action: 'click', id: 'e1', confidence: 'high' },
  );
  await agent.handleMessage({ type: 'AGENT_CONTINUE' }, { tab: { id: 30 } });
  await waitFor(() => ['done', 'paused'].includes(env.store['tcv_agent:30'].status)
                      && env.store['tcv_agent:30'].message !== r2.message, 15000, 'the end');
  const r3 = env.store['tcv_agent:30'];
  eq(r3.status, 'done', r3.message);
  deepEq(finishes, ['f1'], 'Finish carried its form');
  deepEq(fills, [0, 2, 3], 'the application filled; the job-alert box never');
  eq(r3.filledPages, 1);
  eq(env.sent.filter(([, type]) => type === 'AGENT_CLICK').length, 2,
    'Create account and Finish pressed; the application\'s Submit never');
});


test('the model is told which consents are ticked and that nothing required is left (Abbott), never a value', async () => {
  const CONSENT = snap({ url: 'https://jobs.abbott/us/en/apply?step=1&stepname=Consent',
    form: { present: true, fieldCount: 3, ats: 'generic' },
    forms: [
      { id: 'f1', heading: 'Consent', fieldCount: 3, requiredEmpty: 0, fields: [
        { label: 'Yes, I agree to the processing of my personal information', type: 'checkbox', required: true, filled: true },
        { label: 'I agree', type: 'checkbox', filled: false }] },
      { id: 'frame', heading: 'Application form embedded', fieldCount: 4, framed: true, fields: [] },
    ],
    elements: [{ id: 'e1', tag: 'button', text: 'Next', form: 'f1' }] });
  const pages = {};
  const env = fakeChrome(pages, [{ page: 'application_form', forms: { f1: 'application' }, action: 'wait_for_user', reason: 'Stop.' }]);
  const agent = loadBundle(env);
  pages[40] = fakePage([CONSENT], {});
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 40 } });
  await waitFor(() => env.bodies.length === 1, 8000, 'the model call');
  const [consent, frame] = env.bodies[0].forms;
  deepEq(consent.fields.map(f => f.filled), [true, false]);
  eq(consent.requiredEmpty, 0);
  eq(frame.requiredEmpty, null, 'an embedded form\'s state is unknown, not "nothing left"');
  await agent.handleMessage({ type: 'AGENT_STOP' }, { tab: { id: 40 } });
});

// Abbott's My Information, every required field answered: Next disabled for a
// few seconds, then enabled by the page itself (Dec 2026).
const ABBOTT_INFO = (busy) => snap({ url: 'https://www.jobs.abbott/us/en/apply?step=1&stepname=personalInformation',
  form: { present: true, fieldCount: 14, ats: 'generic' },
  forms: [{ id: 'f1', heading: 'My Information', fieldCount: 14, requiredEmpty: 0,
    fields: [{ label: 'First Name', type: 'text', required: true, filled: true }] }],
  elements: [{ id: 'e1', tag: 'button', text: 'Next', form: 'f1', disabled: !!busy }],
  busy });

test('a busy page is not judged until it is ready: Next disabled over an answered form (Abbott)', async () => {
  const pages = {};
  const env = fakeChrome(pages, [{ page: 'application_form', forms: { f1: 'application' }, action: 'wait_for_user', reason: 'Stop.' }]);
  const agent = loadBundle(env);
  pages[41] = fakePage([ABBOTT_INFO('next_disabled'), ABBOTT_INFO('')], {});
  setTimeout(() => pages[41].go(1), 1200);
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 41 } });
  await waitFor(() => env.bodies.length === 1, 8000, 'the model call');
  eq(env.bodies[0].elements[0].disabled, false, 'the model saw Next enabled, not the busy page');
  ok(!('busy' in env.bodies[0]), 'busy is the worker\'s own, not sent');
  await agent.handleMessage({ type: 'AGENT_STOP' }, { tab: { id: 41 } });
});

test('a page busy past the load wait is judged as it is, not waited on forever', async () => {
  const pages = {};
  const env = fakeChrome(pages, [{ page: 'application_form', forms: { f1: 'application' }, action: 'wait_for_user', reason: 'Stop.' }]);
  const agent = loadBundle(env);
  pages[42] = fakePage([ABBOTT_INFO('loading')], {});
  const start = Date.now();
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 42 } });
  await waitFor(() => env.bodies.length === 1, 8000, 'the model call');
  ok(Date.now() - start >= 2400, 'it waited the load wait (2.5 s in tests) first');
  await agent.handleMessage({ type: 'AGENT_STOP' }, { tab: { id: 42 } });
});

// Abbott's posting (payload, Dec 2026): first only the careers shell — top bar,
// talent community, footer — then the job with APPLY NOW.
const ABBOTT_POSTING_URL = 'https://www.jobs.abbott/us/en/job/ABLAUS31164947ENUSEXTERNAL/AI-Engineer';
const ABBOTT_SHELL = snap({ url: ABBOTT_POSTING_URL, title: 'AI Engineer job at Abbott | Abbott Careers',
  headings: ['CREATING POSSIBILITIES', "WE'RE RECOGNIZED AROUND THE WORLD", 'JOIN OUR TALENT COMMUNITY'],
  elements: [{ id: 'e1', tag: 'a', text: 'JOIN NOW' }, { id: 'e2', tag: 'a', text: 'EEO (ENGLISH)' },
    { id: 'e3', tag: 'a', text: 'Skip to main content' }, { id: 'e4', tag: 'a', text: 'Careers', region: 'header' }] });
const ABBOTT_POSTING = snap({ url: ABBOTT_POSTING_URL, title: 'AI Engineer job at Abbott | Abbott Careers',
  headings: ['AI ENGINEER', 'Job Description', 'JOIN OUR TALENT COMMUNITY'],
  elements: [{ id: 'e1', tag: 'a', text: 'APPLY NOW', apply: true }, { id: 'e2', tag: 'button', text: 'SAVE JOB' },
    { id: 'e3', tag: 'a', text: 'JOIN NOW' }] });
const NO_APPLY = { page: 'other', forms: {}, action: 'wait_for_user',
  reason: 'The page shows no application link or job details; please help locate the Apply button.' };

test('a page that drew while the model read it is judged again, not paused on (Abbott posting)', async () => {
  const pages = {};
  const env = fakeChrome(pages, [NO_APPLY,
    { page: 'job_posting', forms: {}, action: 'click', id: 'e1', reason: 'Apply now.' }]);
  const agent = loadBundle(env);
  pages[43] = fakePage([ABBOTT_SHELL, ABBOTT_POSTING], { click: () => ({ next: 1 }) });
  env.onFetch = n => { if (n === 1) pages[43].go(1); };
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 43 } });
  await waitFor(() => env.sent.some(([, type, id]) => type === 'AGENT_CLICK' && id === 'e1'), 10000, 'the click on APPLY NOW');
  eq(env.calls, 2, 'asked once about the shell, once about the posting');
  eq(env.bodies[1].elements[0].text, 'APPLY NOW');
  const run = JSON.parse(JSON.stringify(env.store['tcv_agent:43']));
  ok(run.steps.some(s => /changed while it was being read/.test(s.label)), 'the panel says why it looked again');
  ok(!run.steps.some(s => /no application link/.test(s.label)), 'no pause');
  await agent.handleMessage({ type: 'AGENT_STOP' }, { tab: { id: 43 } });
});

test('a page that did not change pauses on the model\'s answer, with one model call', async () => {
  const pages = {};
  const env = fakeChrome(pages, [NO_APPLY, { page: 'job_posting', forms: {}, action: 'click', id: 'e1', reason: 'never asked' }]);
  const agent = loadBundle(env);
  pages[44] = fakePage([ABBOTT_SHELL], {});
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 44 } });
  await waitFor(() => (env.store['tcv_agent:44'] || {}).status === 'paused', 8000, 'the pause');
  await new Promise(r => setTimeout(r, 1500));
  eq(env.calls, 1);
  ok(/no application link/.test(env.store['tcv_agent:44'].message));
  await agent.handleMessage({ type: 'AGENT_STOP' }, { tab: { id: 44 } });
});

// Abbott's Next (trace, Dec 2026): a spinner over the old step for longer than
// the click wait, then the next step. Two such steps paused the run as "didn't
// change" on pages that had moved on.
const ABBOTT_STEP = (stepname, busy) => snap({ url: `https://www.jobs.abbott/us/en/apply?step=1&stepname=${stepname}`,
  headings: [stepname], form: { present: true, fieldCount: 5, ats: 'generic' },
  forms: [{ id: 'f1', heading: stepname, fieldCount: 5, requiredEmpty: 0 }],
  elements: [{ id: 'e1', tag: 'button', text: 'Next', form: 'f1' }, { id: 'e2', tag: 'button', text: 'Back' }],
  busy });
const NEXT = { page: 'application_form', forms: { f1: 'application' }, action: 'click', id: 'e1', confidence: 'high' };

test('two slow Next presses in a row, each under a spinner past the click wait, do not pause the run (Abbott)', async () => {
  const pages = {};
  const env = fakeChrome(pages, [NEXT, NEXT, { page: 'review', forms: {}, action: 'wait_for_user', reason: 'Stop here.' }]);
  const agent = loadBundle(env);
  // Past the click's 1.5 s settle + 4 s wait; inside that plus the 2.5 s test load wait.
  const SLOW_MS = 6800;
  pages[45] = fakePage([
    ABBOTT_STEP('applicationQuestions', ''), ABBOTT_STEP('applicationQuestions', 'loading'),
    ABBOTT_STEP('voluntaryDisclosures', ''), ABBOTT_STEP('voluntaryDisclosures', 'loading'),
    ABBOTT_STEP('applicationReview', ''),
  ], {
    click: (id, at) => {
      if (id !== 'e1' || (at !== 0 && at !== 2)) return null;
      setTimeout(() => pages[45].go(at + 2), SLOW_MS);
      return { next: at + 1 };   // the spinner, over the step just left
    },
  });
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 45 } });
  await waitFor(() => (env.store['tcv_agent:45'] || {}).status === 'paused', 30000, 'the pause');
  const run = env.store['tcv_agent:45'];
  eq(run.message, 'Stop here.', 'reached the review step by itself');
  eq(pages[45].state, 4);
  ok(!run.steps.some(s => /Nothing changed|didn’t change/.test(s.label)), 'no slow step counted as a failed click');
  eq(env.sent.filter(([, type]) => type === 'AGENT_CLICK').length, 2, 'each Next pressed once');
});

test('a Next that never changes the page is still noted and not pressed forever', async () => {
  const pages = {};
  const env = fakeChrome(pages, [NEXT, NEXT, NEXT]);
  const agent = loadBundle(env);
  pages[46] = fakePage([ABBOTT_STEP('applicationQuestions', '')], {});
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 46 } });
  await waitFor(() => (env.store['tcv_agent:46'] || {}).status === 'paused', 15000, 'the pause');
  const run = env.store['tcv_agent:46'];
  ok(run.steps.some(s => /^Nothing changed after/.test(s.label)), `the dead click is in the log: ${run.steps.map(s => s.label).join(' | ')}`);
  ok(/repeat a click|didn’t change/.test(run.message), run.message);
  eq(env.sent.filter(([, type]) => type === 'AGENT_CLICK').length, 1, 'pressed once, not again on the same page');
});

// ── access: the one-time Allow, and loading TailorCV where the agent goes ──

/**
 * The access parts of Chrome the loop uses (src/agent/access.js): optional
 * permissions, script loading, the Allow window. `pages` lose their script on a
 * new document (delete pages[n]); executeScript puts it back.
 */
function withAccess(env, pages, granted) {
  const access = { granted, windows: [], injected: [], registered: [] };
  const c = env.chrome;
  c.permissions = {
    contains: async () => access.granted,
    remove: async () => { access.granted = false; return true; },
    onAdded: listeners(), onRemoved: listeners(),
  };
  c.scripting = {
    executeScript: async ({ target, files, func }) => {
      access.injected.push({ tabId: target.tabId, allFrames: !!target.allFrames, frameIds: target.frameIds || null,
                             files: files || [], func: !!func });
      if (access.restore && access.restore[target.tabId] && files && files.includes('content.js')) {
        pages[target.tabId] = access.restore[target.tabId];
      }
      return [];
    },
    registerContentScripts: async (list) => { access.registered.push(...list); },
    unregisterContentScripts: async ({ ids }) => { access.registered = access.registered.filter(s => !ids.includes(s.id)); },
    getRegisteredContentScripts: async ({ ids }) => access.registered.filter(s => ids.includes(s.id)),
  };
  c.windows = { create: async (o) => { access.windows.push(o.url); return { id: 9 }; } };
  c.runtime = { getURL: path => `chrome-extension://tcv/${path}` };
  c.webNavigation.onDOMContentLoaded = listeners();
  c.webNavigation.onCompleted = listeners();
  return access;
}

test('access: the agent asks for it once, from the Allow window, and the asking tab hears the answer', async () => {
  const pages = { 1: fakePage([snap({})], {}) };
  const env = fakeChrome(pages, []);
  const access = withAccess(env, pages, false);
  const agent = loadBundle(env);
  const asked = await agent.handleMessage({ type: 'AGENT_ACCESS' }, { tab: { id: 1 } });
  eq(asked.data.granted, false);
  deepEq(access.windows, ['chrome-extension://tcv/grant.html?tab=1'], 'the Allow window, naming the tab');
  eq(access.registered.length, 0, 'nothing loads on job pages before Allow');
  access.granted = true;                                   // the person clicked Allow, Chrome confirmed
  const answer = await agent.handleMessage({ type: 'AGENT_GRANTED', tabId: 1, granted: true }, {});
  eq(answer.data.granted, true);
  ok(env.sent.some(([t, type]) => t === 1 && type === 'AGENT_ACCESS_RESULT'), 'the tab that asked is told');
  deepEq(access.registered.map(r => r.id).sort(), ['tcv-job-frames', 'tcv-job-pages'], 'job pages of any site, from now on');
  ok(access.registered.every(r => r.excludeMatches.includes('https://*.linkedin.com/*')), 'not where the manifest already loads it');
  const again = await agent.handleMessage({ type: 'AGENT_ACCESS' }, { tab: { id: 1 } });
  eq(again.data.granted, true);
  eq(access.windows.length, 1, 'never asked twice');
  // Taken back from the account menu: the job-page loading goes with it.
  await agent.handleMessage({ type: 'AGENT_ACCESS_REMOVE' }, { tab: { id: 1 } });
  eq(access.registered.length, 0);
});

/** A run in tab 2, paused (the model said wait): something for the loader to follow. */
async function runInTab2(granted) {
  const pages = { 2: fakePage([snap({})], {}) };
  const env = fakeChrome(pages, [{ page: 'other', forms: {}, action: 'wait_for_user', reason: 'Stop.' }]);
  const access = withAccess(env, pages, granted);
  const agent = loadBundle(env);
  await agent.handleMessage({ type: 'AGENT_START', job: { role: 'Engineer', company: 'Wipro' } }, { tab: { id: 2 } });
  await waitFor(() => env.store['tcv_agent:2'] && env.store['tcv_agent:2'].status === 'paused', 5000, 'the pause');
  access.injected.length = 0;
  return { pages, env, access, agent };
}

test('access: the agent loads TailorCV in the tab it drives on any site, and in no other tab', async () => {
  const { pages, env, access } = await runInTab2(true);
  // A new document on the company's careers site: no script there yet.
  access.restore = { 2: pages[2] };
  delete pages[2];
  await env.chrome.webNavigation.onDOMContentLoaded.fire({ tabId: 2, frameId: 0, url: 'https://wipro-limited.contactrh.com/jobs/3172' });
  deepEq(access.injected.map(i => [i.tabId, i.allFrames, i.files.join(',')]), [
    [2, true, 'autofill.bundle.js'],
    [2, false, 'env.js,analytics.bundle.js,styles.bundle.js,jobsource.js,content.js'],
  ], 'the filler in every frame, then the panel in the top frame, in the manifest\'s order');
  // Loaded already (Chrome's job-page loading got there first): not again.
  access.injected.length = 0;
  await env.chrome.webNavigation.onDOMContentLoaded.fire({ tabId: 2, frameId: 0, url: 'https://wipro-limited.contactrh.com/jobs/3172' });
  eq(access.injected.length, 0, 'a page that answers is left alone');
  // An embedded form's frame in that tab gets the filler.
  await env.chrome.webNavigation.onDOMContentLoaded.fire({ tabId: 2, frameId: 7, url: 'https://forms.contactrh.com/apply/1' });
  deepEq(access.injected.map(i => [i.tabId, (i.frameIds || []).join(','), i.files.join(',')]), [[2, '7', 'autofill.bundle.js']]);
  // A listed site is the manifest's to load, and another tab is never touched.
  access.injected.length = 0;
  delete pages[2];
  await env.chrome.webNavigation.onDOMContentLoaded.fire({ tabId: 2, frameId: 0, url: 'https://career55.sapsf.eu/careers?company=wipro' });
  await env.chrome.webNavigation.onDOMContentLoaded.fire({ tabId: 5, frameId: 0, url: 'https://www.youtube.com/watch?v=1' });
  await env.chrome.webNavigation.onDOMContentLoaded.fire({ tabId: 6, frameId: 0, url: 'https://careers.acme.com/jobs/1' });
  eq(access.injected.length, 0, `nothing loaded: ${JSON.stringify(access.injected)}`);
});

test('access: taken away mid-run, the run pauses there and the Allow window opens', async () => {
  const { pages, env, access } = await runInTab2(false);
  env.store['tcv_agent:2'].status = 'running';             // moving on when the page changed
  delete pages[2];
  await env.chrome.webNavigation.onDOMContentLoaded.fire({ tabId: 2, frameId: 0, url: 'https://wipro-limited.contactrh.com/jobs/3172' });
  const run = env.store['tcv_agent:2'];
  eq(run.status, 'paused');
  eq(run.pauseKind, 'access');
  ok(/needs access to wipro-limited\.contactrh\.com/.test(run.message), run.message);
  deepEq(access.windows, ['chrome-extension://tcv/grant.html?tab=2']);
  eq(access.injected.length, 0, 'nothing can be loaded without it');
});

await run('agent background');
