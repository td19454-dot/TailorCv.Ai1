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
  const env = { calls: 0 };
  const fetch = async () => {
    env.calls += 1;
    const answer = modelAnswers.shift();
    return { ok: true, status: 200, json: async () => answer };
  };
  return Object.assign(env, { chrome, store, sent, fetch });
}

function loadBundle(env) {
  const ctx = {
    // The loop's page-drawing waits, shortened: real ones are 15 s and 2 min.
    self: { __TCV_ENV: { BASE_URL: 'http://test' },
            __TCV_AGENT_TIMING: { READ_MS: 300, LOAD_WAIT_MS: 2500, LOADING_RECHECK_MS: 500, LOADING_WATCH_MS: 20000 } },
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
        const react = reactions.click && reactions.click(msg.id, at);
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

test('a password page pauses; Continue on that same page goes on to the model', async () => {
  const LOGIN = snap({ url: 'https://acme.wd5.myworkdayjobs.com/login', flags: { password: true, signIn: true },
    elements: [{ id: 'e1', text: 'Sign In' }, { id: 'e2', text: 'Create Account' }] });
  const pages = {};
  const env = fakeChrome(pages, [{ action: 'wait_for_user', reason: 'Sign in first.' }]);
  const agent = loadBundle(env);
  pages[5] = fakePage([LOGIN], {});

  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 5 } });
  await waitFor(() => env.store['tcv_agent:5'].status === 'paused', 8000, 'pause');
  ok(/Sign in or create your account/.test(env.store['tcv_agent:5'].message));
  eq(env.sent.filter(([, type]) => type === 'AGENT_CLICK').length, 0, 'nothing clicked on a sign-in page');

  await agent.handleMessage({ type: 'AGENT_CONTINUE' }, { tab: { id: 5 } });
  // Past the gate now, so the model is asked; it says the person must act.
  await waitFor(() => env.store['tcv_agent:5'].status === 'paused'
                      && env.store['tcv_agent:5'].message === 'Sign in first.', 8000, 'model pause');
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
  const LOGIN = snap({ url: 'https://acme.com/login', flags: { password: true },
    elements: [{ id: 'e1', text: 'Sign In' }] });
  const pages = {};
  const env = fakeChrome(pages, []);
  const agent = loadBundle(env);
  pages[17] = fakePage([LOGIN], {});
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 17 } });
  await waitFor(() => env.store['tcv_agent:17'].status === 'paused', 8000, 'the sign-in pause');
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

await run('agent background');
