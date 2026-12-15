// The apply agent's background loop (agent_bg.bundle.js), driven end to end
// against a fake chrome.* and fake pages.
//
// What this proves: the state machine's sequencing — a run follows the tab its
// click opened, presses the posting's Apply without the model, fills a form it
// has not filled, asks the model only where it must, and ends at the page that
// would submit WITHOUT clicking it. What it does not prove: real Chrome event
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
        sent.push([tabId, msg.type, msg.id || '']);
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
  const fetch = async () => {
    const answer = modelAnswers.shift();
    return { ok: true, status: 200, json: async () => answer };
  };
  return { chrome, store, sent, fetch };
}

function loadBundle(env) {
  const ctx = {
    self: { __TCV_ENV: { BASE_URL: 'http://test' } },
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

const snap = (over) => Object.assign({
  url: 'https://acme.com/jobs/1', title: '', headings: [], text: '', step: '',
  elements: [], form: { present: false, fieldCount: 0, ats: 'generic' }, flags: {},
}, over);

test('LinkedIn → company tab → Apply now → fill → Next → stops at Submit, never clicking it', async () => {
  const LINKEDIN = snap({ url: 'https://www.linkedin.com/jobs/view/1/',
    elements: [{ id: 'e1', text: 'Apply', apply: true }] });
  const POSTING = snap({ elements: [{ id: 'e1', text: 'Apply now', apply: true }, { id: 'e2', text: 'Share' }] });
  const FORM = snap({ url: 'https://acme.com/jobs/1/apply', form: { present: true, fieldCount: 6, ats: 'generic' },
    elements: [{ id: 'e1', text: 'Next' }, { id: 'e2', text: 'Back' }] });
  const REVIEW = snap({ url: 'https://acme.com/jobs/1/apply/review',
    elements: [{ id: 'e1', text: 'Submit application', forbidden: 'submit' }, { id: 'e2', text: 'Back' }],
    flags: { looksFinal: true } });

  const pages = {};
  const env = fakeChrome(pages, [{ action: 'click', id: 'e1', reason: 'Next moves on.' }]);
  const agent = loadBundle(env);

  pages[1] = fakePage([LINKEDIN], {});
  let fills = 0;
  pages[2] = fakePage([POSTING, FORM, REVIEW], {
    click: (id, at) => (at === 0 && id === 'e1' ? { next: 1, result: { ok: true, label: 'Apply now' } }
      : at === 1 && id === 'e1' ? { next: 2, result: { ok: true, label: 'Next' } } : null),
    fill: () => {
      fills++;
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
  eq(pages[2].state, 2, 'ended on the review page');
  ok(!env.sent.some(([t, type]) => t === 1 && type === 'AGENT_CLICK'), 'never clicked on LinkedIn from the worker');
  const run = env.store['tcv_agent:2'];
  ok(run.steps.some(s => s.kind === 'open'), 'the hop to the new tab is in the log');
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

test('a model that picks Submit ends the run as done, and nothing is clicked', async () => {
  const PAGE = snap({ url: 'https://acme.com/apply', elements: [
    { id: 'e1', text: 'Send', forbidden: '' }, { id: 'e2', text: 'Submit', forbidden: 'submit' },
    { id: 'e3', text: 'Next' },
  ] });
  const pages = {};
  const env = fakeChrome(pages, [{ action: 'click', id: 'e2' }]);
  const agent = loadBundle(env);
  pages[7] = fakePage([PAGE], {});
  await agent.handleMessage({ type: 'AGENT_START', job: {} }, { tab: { id: 7 } });
  await waitFor(() => env.store['tcv_agent:7'].status === 'done', 8000, 'done');
  eq(env.sent.filter(([, type]) => type === 'AGENT_CLICK').length, 0);
});

test('Stop ends the run and tells a filling page to stop', async () => {
  const FORM = snap({ form: { present: true, fieldCount: 3, ats: 'generic' } });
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
