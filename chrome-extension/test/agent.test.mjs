// The apply agent: its guard, its view of a page, its one click, and its
// decisions (src/agent/*).
//
// The guard gets the most cases: it is what keeps "TailorCV never submits an
// application" true when a model chooses the controls. jsdom has no layout, so
// geometric visibility is not exercised here (isNodeVisible fails open); hidden
// controls are hidden with display:none / aria-hidden instead.
//
// Run: node test/agent.test.mjs

import { JSDOM } from 'jsdom';
import { test, run, ok, notOk, eq, deepEq } from './harness.mjs';
import { isForbiddenClick, looksFinal } from '../src/agent/guard.js';
import { findApplyTarget, easyApplyOnly, unwrapRedirect, applyCandidates } from '../src/agent/apply.js';
import { snapshot, resolve } from '../src/agent/snapshot.js';
import { click } from '../src/agent/act.js';
import * as P from '../src/agent/policy.js';

function page(html, url) {
  const dom = new JSDOM(`<!doctype html><html><head><title>Job</title></head><body>${html}</body></html>`, {
    url: url || 'https://www.linkedin.com/jobs/view/123/',
    pretendToBeVisual: true,
  });
  const g = globalThis;
  // act.js / tiles.js read these globals, as they do in a content script.
  g.window = dom.window;
  g.document = dom.window.document;
  g.location = dom.window.location;
  g.MouseEvent = dom.window.MouseEvent;
  return dom.window.document;
}

function el(html, selector, url) {
  const doc = page(html, url);
  const found = doc.querySelector(selector || 'button, a, input');
  if (!found) throw new Error(`fixture has no ${selector}`);
  return found;
}

// ── guard ────────────────────────────────────────────────────────────────

const MUST_REFUSE = [
  ['<button>Submit</button>', 'submit'],
  ['<button>Submit application</button>', 'submit'],
  ['<button>Review and Submit</button>', 'submit'],
  ['<button type="button">Send application</button>', 'submit'],
  ['<button aria-label="Submit your application"><span>→</span></button>', 'submit'],
  ['<input type="submit" value="Submit">', 'submit'],
  ['<button>Finish</button>', 'submit'],
  ['<button>Complete application</button>', 'submit'],
  ['<button>Confirm and apply</button>', 'submit'],
  ['<button data-automation-id="pageFooterSubmitButton">Next</button>', 'submit'],
  ['<button data-automation-id="bottom-navigation-submit-button">Continue</button>', 'submit'],
  ['<div class="apply-flow-pagination"><button class="apply-flow-pagination__submit-button">Next</button></div>', 'submit'],
  ['<button>Easy Apply</button>', 'easy_apply'],
  ['<button aria-label="Easy Apply to Acme">Apply</button>', 'easy_apply'],
  ['<div class="jobs-easy-apply-modal"><button>Next</button></div>', 'easy_apply'],
  ['<button>Sign out</button>', 'danger'],
  ['<button>Withdraw application</button>', 'danger'],
  ['<button>Delete</button>', 'danger'],
  ['<button>Cancel application</button>', 'danger'],
  ['<div id="tailorcv-sidebar"><button>Next</button></div>', 'own_ui'],
];

for (const [html, why] of MUST_REFUSE) {
  test(`guard refuses ${html.replace(/<[^>]+>/g, ' ').trim() || html} (${why})`, () => {
    eq(isForbiddenClick(el(html, 'button, input')), why);
  });
}

const MUST_ALLOW = [
  '<button type="submit">Next</button>',
  '<form><input name="a"><input name="b"><input name="c"><button type="submit">Save and Continue</button></form>',
  '<button>Continue</button>',
  '<button class="jobs-apply-button">Apply</button>',
  '<a href="https://acme.com/careers/1/apply">Apply now</a>',
  '<button>Accept all cookies</button>',
  '<button>Apply manually</button>',
];

for (const html of MUST_ALLOW) {
  test(`guard allows ${html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}`, () => {
    eq(isForbiddenClick(el(html, 'button, a')), '');
  });
}

test('guard: an "Apply" at the bottom of a filled form is that form\'s send button', () => {
  const button = el(`<form>
      <input name="first"><input name="last"><input name="email" type="email">
      <button type="submit">Apply</button></form>`, 'button');
  eq(isForbiddenClick(button), 'form_submit');
});

test('guard: an "Apply" in a search box form is not', () => {
  const button = el('<form><input name="q"><button>Apply</button></form>', 'button');
  eq(isForbiddenClick(button), '');
});

test('looksFinal: a page that can only send', () => {
  ok(looksFinal([{ text: 'Back' }, { text: 'Submit application', forbidden: 'submit' }]));
  notOk(looksFinal([{ text: 'Next' }, { text: 'Submit', forbidden: 'submit' }]));
  notOk(looksFinal([{ text: 'Apply now' }]));
});

// ── apply finder ─────────────────────────────────────────────────────────

test('apply: an off-site link through LinkedIn\'s redirector is unwrapped', () => {
  const doc = page(`<div class="jobs-apply-button--top-card">
      <a class="jobs-apply-button" href="/redir/redirect?url=https%3A%2F%2Fboards.greenhouse.io%2Facme%2Fjobs%2F9">Apply</a>
    </div>`);
  const t = findApplyTarget(doc, { isVisible: () => true });
  eq(t.url, 'https://boards.greenhouse.io/acme/jobs/9');
});

test('apply: a button with no URL is returned as a button', () => {
  const doc = page('<button class="jobs-apply-button" aria-label="Apply to Acme on company website">Apply</button>');
  const t = findApplyTarget(doc, { isVisible: () => true });
  ok(t && t.button && !t.url);
});

test('apply: Easy Apply is skipped for the agent, and recognised as the only option', () => {
  const doc = page('<button class="jobs-apply-button" aria-label="Easy Apply to Acme">Easy Apply</button>');
  eq(findApplyTarget(doc, { skipEasyApply: true, isVisible: () => true }), null);
  ok(easyApplyOnly(doc));
  ok(findApplyTarget(doc, { isVisible: () => true }), 'the manual path still sees it');
});

test('apply: an off-site Apply beside Easy Apply is not "Easy Apply only"', () => {
  const doc = page(`<button aria-label="Easy Apply">Easy Apply</button>
    <a class="jobs-apply-button" href="https://acme.com/jobs/1">Apply</a>`);
  notOk(easyApplyOnly(doc));
});

test('apply: the sidebar\'s own buttons are never a candidate', () => {
  const doc = page('<div id="tailorcv-sidebar"><button>Apply now</button></div>');
  eq(applyCandidates(doc).length, 0);
});

test('apply: unwrapRedirect leaves ordinary links alone', () => {
  eq(unwrapRedirect('https://acme.com/a?b=1', 'https://x.com/'), 'https://acme.com/a?b=1');
  eq(unwrapRedirect('/jobs/2', 'https://acme.com/careers'), 'https://acme.com/jobs/2');
});

// ── snapshot ─────────────────────────────────────────────────────────────

const COMPANY_POSTING = `
  <header><nav><a href="/">Home</a><a href="/careers">Careers</a><button>Sign in</button></nav></header>
  <main>
    <h1>Senior Backend Engineer</h1>
    <p>We build payments infrastructure.</p>
    <a href="/jobs/42/apply">Apply now</a>
    <button>Share</button>
    <button style="display:none">Hidden thing</button>
  </main>
  <footer><a href="/privacy">Privacy</a></footer>
  <div id="tailorcv-sidebar"><button>Apply now</button><p>Sidebar words</p></div>`;

test('snapshot: Apply ranks first, nav and footer last, hidden and sidebar excluded', () => {
  const snap = snapshot(page(COMPANY_POSTING, 'https://acme.com/jobs/42'));
  eq(snap.elements[0].text, 'Apply now');
  ok(snap.elements[0].apply);
  ok(!snap.elements.some(e => e.text === 'Hidden thing'), 'display:none excluded');
  eq(snap.elements.filter(e => e.text === 'Apply now').length, 1, 'the sidebar copy is not listed');
  const last = snap.elements[snap.elements.length - 1];
  ok(['nav', 'footer', 'header'].includes(last.region), `last is ${last.region}`);
  ok(snap.headings.includes('Senior Backend Engineer'));
  ok(snap.text.includes('payments infrastructure'));
  notOk(snap.text.includes('Sidebar words'), 'the sidebar\'s text is not page text');
});

test('snapshot: ids resolve to the live element until the next snapshot', () => {
  const doc = page(COMPANY_POSTING, 'https://acme.com/jobs/42');
  const snap = snapshot(doc);
  const apply = snap.elements.find(e => e.text === 'Apply now');
  eq(resolve(apply.id), doc.querySelector('main a'));
  page('<button>Other</button>', 'https://acme.com/');
  snapshot(document);
  eq(resolve('e99'), null);
});

test('snapshot: a submit button is listed, marked, and makes the page final', () => {
  const snap = snapshot(page(`<form><input name="a"><input name="b"><input name="c">
    <button type="submit">Submit application</button></form>`, 'https://jobs.lever.co/acme/1/apply'));
  const send = snap.elements.find(e => e.text === 'Submit application');
  eq(send.forbidden, 'submit');
  ok(snap.flags.looksFinal);
});

test('snapshot: password, code boxes and Easy Apply only are flagged', () => {
  let snap = snapshot(page('<h2>Sign in</h2><input type="email"><input type="password"><button>Sign in</button>',
    'https://acme.wd5.myworkdayjobs.com/login'));
  ok(snap.flags.password && snap.flags.signIn);
  snap = snapshot(page('<label>Enter the code</label><input autocomplete="one-time-code"><button>Verify</button>',
    'https://acme.com/verify'));
  ok(snap.flags.codeInput);
  snap = snapshot(page('<button aria-label="Easy Apply to Acme">Easy Apply</button>'));
  ok(snap.flags.easyApplyOnly);
});

test('snapshot: external links report their host, through the redirector', () => {
  const snap = snapshot(page('<a href="/safety/go?url=https%3A%2F%2Facme.com%2Fapply">Apply on company website</a>'));
  eq(snap.elements[0].hrefHost, 'acme.com');
  ok(snap.elements[0].external);
});

// ── click ────────────────────────────────────────────────────────────────

test('click: presses an allowed button', () => {
  const doc = page('<button id="b">Continue</button>', 'https://acme.com/apply/1');
  let clicks = 0;
  doc.getElementById('b').addEventListener('click', () => clicks++);
  const snap = snapshot(doc);
  const res = click(snap.elements[0].id);
  ok(res.ok);
  eq(clicks, 1);
});

test('click: re-checks the live element and refuses a submit', () => {
  const doc = page('<button id="b">Continue</button>', 'https://acme.com/apply/1');
  const snap = snapshot(doc);
  let clicks = 0;
  const b = doc.getElementById('b');
  b.addEventListener('click', () => clicks++);
  b.textContent = 'Submit application';   // redrawn between snapshot and click
  const res = click(snap.elements[0].id);
  notOk(res.ok);
  eq(res.refused, 'submit');
  eq(clicks, 0);
});

test('click: an off-site link is handed back, not clicked', () => {
  const doc = page('<a id="a" href="https://boards.greenhouse.io/acme/jobs/9">Apply</a>');
  let clicks = 0;
  doc.getElementById('a').addEventListener('click', () => clicks++);
  const snap = snapshot(doc);
  const res = click(snap.elements[0].id);
  ok(res.ok);
  eq(res.href, 'https://boards.greenhouse.io/acme/jobs/9');
  eq(clicks, 0);
});

test('click: a stale id and a disabled control are reported, not pressed', () => {
  const doc = page('<button id="b" disabled>Next</button>', 'https://acme.com/apply');
  const snap = snapshot(doc);
  eq(click(snap.elements[0].id).error, 'disabled');
  doc.getElementById('b').remove();
  eq(click(snap.elements[0].id).error, 'stale');
});

// ── policy ───────────────────────────────────────────────────────────────

const NOW = 1_000_000;
function snapOf(over) {
  return Object.assign({
    url: 'https://acme.com/jobs/1',
    step: '',
    elements: [],
    form: { present: false },
    flags: {},
  }, over);
}
const runOf = () => P.newRun({ tabId: 1, job: { role: 'Engineer' }, now: NOW });

test('policy: a form not yet filled on this step is filled first — even on a final page', () => {
  const snap = snapOf({ form: { present: true, fieldCount: 8 }, flags: { looksFinal: true } });
  eq(P.decide(runOf(), snap, NOW).type, 'fill');
});

test('policy: once filled, a final page is done', () => {
  const run = runOf();
  const snap = snapOf({ form: { present: true, fieldCount: 8 }, flags: { looksFinal: true } });
  run.filled[P.stepKey(snap)] = 1;
  eq(P.decide(run, snap, NOW).type, 'done');
});

test('policy: Workday steps on one URL are different steps', () => {
  const a = snapOf({ url: 'https://x.wd5.myworkdayjobs.com/apply', step: 'My Information' });
  const b = snapOf({ url: 'https://x.wd5.myworkdayjobs.com/apply', step: 'My Experience' });
  notOk(P.stepKey(a) === P.stepKey(b));
});

test('policy: a single plain Apply on a page with no form is clicked without the model', () => {
  const snap = snapOf({ elements: [
    { id: 'e1', text: 'Apply now', apply: true },
    { id: 'e2', text: 'Share' },
  ] });
  const move = P.decide(runOf(), snap, NOW);
  eq(move.type, 'click');
  eq(move.id, 'e1');
});

test('policy: two Apply candidates go to the model', () => {
  const snap = snapOf({ elements: [
    { id: 'e1', text: 'Apply', apply: true },
    { id: 'e2', text: 'Apply now', apply: true },
  ] });
  eq(P.decide(runOf(), snap, NOW).type, 'ask_model');
});

test('policy: an Apply already clicked on this same page is not clicked again', () => {
  const run = runOf();
  const snap = snapOf({ elements: [{ id: 'e1', text: 'Apply now', apply: true }] });
  run.clicked[P.clickKey(P.fingerprint(snap), { text: 'Apply now' })] = 1;
  eq(P.decide(run, snap, NOW).type, 'ask_model');
});

test('policy: password and code boxes pause; Continue on that same page lets it through', () => {
  const run = runOf();
  const snap = snapOf({ flags: { password: true } });
  const move = P.decide(run, snap, NOW);
  eq(move.type, 'pause');
  eq(move.message, P.MSG.password);
  run.gateClearedFp = P.fingerprint(snap);
  eq(P.decide(run, snap, NOW).type, 'ask_model');
  eq(P.decide(runOf(), snapOf({ flags: { codeInput: true } }), NOW).message, P.MSG.code);
});

test('policy: Easy Apply only pauses with its own message', () => {
  eq(P.decide(runOf(), snapOf({ flags: { easyApplyOnly: true } }), NOW).message, P.MSG.easyApply);
});

test('policy: step and time limits pause', () => {
  const run = runOf();
  run.stepCount = P.MAX_STEPS;
  eq(P.decide(run, snapOf(), NOW).message, P.MSG.steps);
  eq(P.decide(runOf(), snapOf(), NOW + P.MAX_RUN_MS + 1).message, P.MSG.time);
});

test('policy: the model\'s click is checked against the page', () => {
  const snap = snapOf({ elements: [
    { id: 'e1', text: 'Next' },
    { id: 'e2', text: 'Submit application', forbidden: 'submit' },
    { id: 'e3', text: 'Sign out', forbidden: 'danger' },
  ] });
  eq(P.fromModel(runOf(), snap, { action: 'click', id: 'e1' }).type, 'click');
  eq(P.fromModel(runOf(), snap, { action: 'click', id: 'e2' }).type, 'done', 'submit becomes done');
  eq(P.fromModel(runOf(), snap, { action: 'click', id: 'e3' }).type, 'pause');
  eq(P.fromModel(runOf(), snap, { action: 'click', id: 'e9' }).type, 'pause', 'unknown id');
  eq(P.fromModel(runOf(), snap, { action: 'launch_rockets' }).type, 'pause');
  eq(P.fromModel(runOf(), snap, null).type, 'pause');
});

test('policy: the model never repeats a click that changed nothing', () => {
  const run = runOf();
  const snap = snapOf({ elements: [{ id: 'e1', text: 'Next' }] });
  run.clicked[P.clickKey(P.fingerprint(snap), { text: 'Next' })] = 1;
  const move = P.fromModel(run, snap, { action: 'click', id: 'e1' });
  eq(move.type, 'pause');
  eq(move.message, P.MSG.repeat);
});

test('policy: fill_form only with a form, and at most twice per step', () => {
  const run = runOf();
  eq(P.fromModel(run, snapOf(), { action: 'fill_form' }).type, 'pause');
  const snap = snapOf({ form: { present: true } });
  eq(P.fromModel(run, snap, { action: 'fill_form' }).type, 'fill');
  run.filled[P.stepKey(snap)] = P.MAX_FILLS_PER_STEP;
  eq(P.fromModel(run, snap, { action: 'fill_form' }).type, 'pause');
});

test('policy: a click that changes nothing twice in a row is stuck', () => {
  const run = runOf();
  const snap = snapOf({ elements: [{ id: 'e1', text: 'Next' }] });
  run.pending = { kind: 'click', fp: P.fingerprint(snap), label: 'Next' };
  eq(P.noteClickOutcome(run, snap), 'same');
  eq(P.noteClickOutcome(run, snap), 'stuck');
  const moved = snapOf({ url: 'https://acme.com/jobs/1/apply', elements: [{ id: 'e1', text: 'Next' }] });
  eq(P.noteClickOutcome(run, moved), 'moved');
  eq(run.noProgress, 0);
});

test('policy: the step log is bounded and the public view carries no ids or fingerprints', () => {
  const run = runOf();
  for (let i = 0; i < 60; i++) P.record(run, 'click', `step ${i}`, '', NOW);
  ok(run.steps.length <= 40);
  const view = P.publicView(run);
  eq(view.steps.length, 12);
  deepEq(Object.keys(view).sort(), ['blockers', 'job', 'message', 'pauseSource', 'status', 'stepCount', 'steps']);
  eq(P.historyFor(run).length, 8);
});

await run('agent');
