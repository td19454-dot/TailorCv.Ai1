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
import { snapshot, resolve, formRoot } from '../src/agent/snapshot.js';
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

test('snapshot: Oracle\'s code page is a code input by its words; an email step is not', () => {
  // Six round boxes with no name, maxlength or autocomplete of their own.
  let snap = snapshot(page(`<h1>Confirm Your Identity</h1>
    <p>The verification code was sent to this email address. Type the code into the field.</p>
    ${'<input type="text" class="pin">'.repeat(6)}<button>Verify</button>`,
  'https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/1/apply/email'));
  ok(snap.flags.codeInput);
  snap = snapshot(page(`<h1>Enter your email address.</h1><p>To get started, enter your email address.</p>
    <input type="email"><input type="checkbox"><button>Next</button>`, 'https://jpmc.fa.oraclecloud.com/x/apply/email'));
  notOk(snap.flags.codeInput);
  // A long application that happens to mention a code is not a code page.
  snap = snapshot(page(`<p>Enter the code from your referral letter if you have one.</p>
    ${'<input type="text">'.repeat(12)}<button>Next</button>`, 'https://acme.com/apply'));
  notOk(snap.flags.codeInput);
});

test('snapshot: external links report their host, through the redirector', () => {
  const snap = snapshot(page('<a href="/safety/go?url=https%3A%2F%2Facme.com%2Fapply">Apply on company website</a>'));
  eq(snap.elements[0].hrefHost, 'acme.com');
  ok(snap.elements[0].external);
});

// The page that started this: a posting with APPLY NOW, and an email box for
// "updates" with its own Submit. Filled as the application, and its Submit
// taken for the review page, by the rules that ran before the model.
const ABBOTT_POSTING = `
  <header><nav><a href="/">Home</a><a href="/careers">Careers</a></nav></header>
  <main>
    <h1>AI Engineer</h1>
    <button>Save job</button>
    <a href="https://abbott.wd5.myworkdayjobs.com/abbottcareers/job/Mumbai/AI-Engineer/apply">Apply now</a>
    <p>For years, Abbott's medical device businesses have offered technologies that are faster.</p>
  </main>
  <section class="signup">
    <h2>Stay up to date with Abbott</h2>
    <form><label for="em">Email address</label><input id="em" type="email" required>
      <button type="submit">Submit</button></form>
  </section>
  <footer><a href="/privacy">Privacy</a></footer>`;

test('snapshot: each form is described by its words, fields and buttons (Abbott)', () => {
  const doc = page(ABBOTT_POSTING, 'https://www.jobs.abbott/us/en/job/31112887/AI-Engineer');
  const snap = snapshot(doc, { pipelineRoot: doc.querySelector('form') });
  eq(snap.forms.length, 1);
  const f = snap.forms[0];
  eq(f.id, 'f1');
  eq(f.heading, 'Stay up to date with Abbott');
  deepEq(f.fields, [{ label: 'Email address', type: 'email', required: true, filled: false }]);
  ok(f.hasEmail && !f.hasFile && !f.hasPassword);
  ok(f.pipeline, 'the form autofill would have filled is marked');
  const submit = snap.elements.find(e => e.text === 'Submit');
  eq(submit.form, 'f1');
  eq(submit.forbidden, 'submit');
  deepEq(f.buttons, [submit.id]);
  eq(snap.elements.find(e => e.text === 'Apply now').form, '', 'Apply is not part of the newsletter');
  eq(formRoot('f1'), doc.querySelector('form'));
  eq(formRoot('f9'), null);
});

test('snapshot: an application built from divs stays one form; the footer signup is another', () => {
  const doc = page(`
    <main><div id="app">
      <section><h2>Personal details</h2><input aria-label="First name"><input aria-label="Phone" type="tel"></section>
      <section><h2>Experience</h2><textarea aria-label="Summary"></textarea></section>
      <button>Next</button>
    </div></main>
    <footer><form><input type="email" placeholder="Your email"><button>Sign up</button></form></footer>`,
  'https://careers.acme.com/apply/7');
  const snap = snapshot(doc, { pipelineRoot: doc.getElementById('app') });
  eq(snap.forms.length, 2);
  eq(snap.forms[0].fieldCount, 3, 'both sections in one form');
  eq(snap.forms[0].region, 'main');
  eq(snap.forms[1].region, 'footer');
  eq(snap.forms[1].fields[0].label, 'Your email');
  eq(snap.elements.find(e => e.text === 'Next').form, 'f1');
  eq(snap.elements.find(e => e.text === 'Sign up').form, 'f2');
});

test('snapshot: loose fields are described by what holds them, not the whole page', () => {
  const doc = page(`<h1>Careers at Acme</h1><p>Lots of page words.</p>
    <div id="box"><h3>Get job alerts</h3><input type="email" aria-label="Email"><button>Notify me</button></div>`,
  'https://careers.acme.com/');
  const snap = snapshot(doc);
  eq(snap.forms.length, 1);
  eq(snap.forms[0].heading, 'Get job alerts');
  notOk(snap.forms[0].text.includes('Lots of page words'));
  eq(formRoot('f1'), doc.getElementById('box'));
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

const APP_FORM = { id: 'f1', heading: 'Your application', pipeline: true, fieldCount: 8 };
const NEWSLETTER_FORM = { id: 'f2', heading: 'Stay up to date', region: 'footer', fieldCount: 1 };

test('policy: a known ATS\'s application is filled without the model, once', () => {
  const run = runOf();
  const snap = snapOf({ url: 'https://jobs.lever.co/acme/1/apply',
    form: { present: true, fieldCount: 8, ats: 'lever', certain: true }, forms: [APP_FORM] });
  const move = P.decide(run, snap, NOW);
  eq(move.type, 'fill');
  eq(move.formId, 'f1');
  run.filled[move.key] = 1;
  eq(P.decide(run, snap, NOW).type, 'ask_model', 'after the fill, where the page stands is the model\'s call');
});

test('policy: a careers site\'s own form is never filled on a guess (Abbott)', () => {
  // The posting has an email box for updates. It counts as "a form present";
  // only the model may say it is not the application.
  const snap = snapOf({ url: 'https://www.jobs.abbott/us/en/job/31112887/AI-Engineer',
    form: { present: true, fieldCount: 1, ats: 'generic', certain: false },
    forms: [Object.assign({}, NEWSLETTER_FORM, { pipeline: true })],
    elements: [{ id: 'e1', text: 'APPLY NOW', apply: true }, { id: 'e2', text: 'Submit', forbidden: 'submit', form: 'f2' }],
    flags: { looksFinal: true } });
  eq(P.decide(runOf(), snap, NOW).type, 'ask_model');
});

test('policy: a final-looking page is not "done" by rule; the ATS\'s own review step is', () => {
  eq(P.decide(runOf(), snapOf({ flags: { looksFinal: true } }), NOW).type, 'ask_model');
  eq(P.decide(runOf(), snapOf({ flags: { atsFinal: true } }), NOW).type, 'done');
});

test('policy: Workday steps on one URL are different steps', () => {
  const a = snapOf({ url: 'https://x.wd5.myworkdayjobs.com/apply', step: 'My Information' });
  const b = snapOf({ url: 'https://x.wd5.myworkdayjobs.com/apply', step: 'My Experience' });
  notOk(P.stepKey(a) === P.stepKey(b));
});

test('policy: which control is the way in is the model\'s call, one Apply or several', () => {
  eq(P.decide(runOf(), snapOf({ elements: [{ id: 'e1', text: 'Apply now', apply: true }] }), NOW).type, 'ask_model');
  eq(P.decide(runOf(), snapOf({ elements: [
    { id: 'e1', text: 'Apply', apply: true }, { id: 'e2', text: 'Apply now', apply: true },
  ] }), NOW).type, 'ask_model');
});

test('policy: a code box pauses (Continue on that same page lets it through); a password page asks the model', () => {
  const run = runOf();
  const snap = snapOf({ flags: { codeInput: true } });
  eq(P.decide(run, snap, NOW).message, P.MSG.code);
  run.gateClearedFp = P.fingerprint(snap);
  eq(P.decide(run, snap, NOW).type, 'ask_model');
  // A sign-up is filled by the agent; only its send waits for the password.
  eq(P.decide(runOf(), snapOf({ flags: { password: true, signIn: true } }), NOW).type, 'ask_model');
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
  const filled = () => Object.assign(runOf(), { filledPages: 1 });
  eq(P.fromModel(runOf(), snap, { action: 'click', id: 'e1' }).type, 'click');
  eq(P.fromModel(filled(), snap, { action: 'click', id: 'e2' }).type, 'done', 'submit becomes done');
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

test('policy: nothing is "done" before an application page was filled', () => {
  // Abbott: the newsletter's Submit, chosen or declared final, on the posting.
  const snap = snapOf({ elements: [{ id: 'e2', text: 'Submit', forbidden: 'submit', form: 'f2' }] });
  for (const resp of [{ action: 'click', id: 'e2' }, { action: 'done', page: 'review' }]) {
    const move = P.fromModel(runOf(), snap, resp);
    eq(move.type, 'pause');
    eq(move.message, P.MSG.notFilled);
  }
  eq(P.fromModel(Object.assign(runOf(), { filledPages: 1 }), snap, { action: 'done' }).type, 'done');
});

test('policy: fill_form fills only a listed form the model called the application, at most twice', () => {
  const run = runOf();
  const snap = snapOf({ forms: [APP_FORM, NEWSLETTER_FORM] });
  const labels = { f1: 'application', f2: 'newsletter' };
  eq(P.fromModel(run, snapOf(), { action: 'fill_form', form: 'f1', forms: labels }).message, P.MSG.noForm);
  eq(P.fromModel(run, snap, { action: 'fill_form', form: 'f9', forms: labels }).type, 'pause');
  eq(P.fromModel(run, snap, { action: 'fill_form', form: 'f2', forms: labels }).message, P.MSG.notApplication);
  eq(P.fromModel(run, snap, { action: 'fill_form', form: 'f1' }).message, P.MSG.notApplication, 'unlabelled');
  const move = P.fromModel(run, snap, { action: 'fill_form', form: 'f1', forms: labels });
  eq(move.type, 'fill');
  eq(move.formId, 'f1');
  run.filled[move.key] = P.MAX_FILLS_PER_STEP;
  eq(P.fromModel(run, snap, { action: 'fill_form', form: 'f1', forms: labels }).type, 'pause');
});

test('policy: a page still drawing is not readable; a drawn one is (JPMorgan)', () => {
  const WORDS = 'Commercial & Investment Bank - Applied AI & Machine Learning - Associate. '.repeat(4);
  // What the agent read: the browser said "loaded", the page had drawn nothing.
  notOk(P.readable(snapOf({ text: '' })));
  notOk(P.readable(snapOf({ text: 'JPMorganChase', elements: [{ id: 'e1', text: 'Share', region: 'main' }] })));
  notOk(P.readable(snapOf({ text: WORDS, elements: [{ id: 'e1', text: 'Careers', region: 'nav' }] })), 'only site furniture');
  notOk(P.readable(null));
  // Drawn: an Apply, a form, or real words with a control outside the header.
  ok(P.readable(snapOf({ elements: [{ id: 'e1', text: 'APPLY NOW', apply: true }] })));
  ok(P.readable(snapOf({ forms: [APP_FORM] })));
  ok(P.readable(snapOf({ text: WORDS, elements: [{ id: 'e1', text: 'Back', region: 'main' }] })));
  ok(P.readable(snapOf({ flags: { password: true } })), 'a sign-in page is judged, not waited on');
});

test('policy: a low-confidence answer asks the person instead', () => {
  const snap = snapOf({ elements: [{ id: 'e1', text: 'Apply now', apply: true }] });
  const move = P.fromModel(runOf(), snap, { action: 'click', id: 'e1', confidence: 'low', reason: 'Two ways to apply here.' });
  eq(move.type, 'pause');
  eq(move.message, 'Two ways to apply here.');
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
  deepEq(Object.keys(view).sort(), ['blockers', 'job', 'message', 'pages', 'pauseSource', 'status', 'stepCount', 'steps']);
  eq(P.historyFor(run).length, 8);
});

// ── sign-up, profile, and their last buttons ───────────────────────────────

const SIGNUP = { id: 'f1', heading: 'Create your account', fieldCount: 5, hasPassword: true, passwordEmpty: true };
const PROFILE = { id: 'f1', heading: 'Complete your profile', fieldCount: 9 };
const signupSnap = over => snapOf(Object.assign({
  url: 'https://www.sourcingxpress.com/onboarding/jobseeker',
  form: { present: true, ats: 'generic' },
  forms: [SIGNUP, NEWSLETTER_FORM],
  elements: [
    { id: 'e1', tag: 'button', text: 'Create account', form: 'f1' },
    { id: 'e2', tag: 'a', text: 'Already have an account? Log in', form: 'f1' },
    { id: 'e3', tag: 'button', text: 'Subscribe', form: 'f2' },
  ],
}, over));

test('policy: a profile or sign-up form is filled; newsletter, contact and sign-in forms never', () => {
  const snap = snapOf({ forms: [APP_FORM, NEWSLETTER_FORM] });
  for (const purpose of ['profile', 'account', 'application']) {
    const move = P.fromModel(runOf(), snap, { action: 'fill_form', form: 'f1', forms: { f1: purpose } });
    eq(move.type, 'fill', purpose);
    eq(move.purpose, purpose);
  }
  for (const purpose of ['newsletter', 'contact', 'sign_in', 'job_alert', 'search', 'other']) {
    eq(P.fromModel(runOf(), snap, { action: 'fill_form', form: 'f2', forms: { f2: purpose } }).message,
      P.MSG.notApplication, purpose);
  }
});

test('policy: a known ATS form is filled as the application', () => {
  const snap = snapOf({ url: 'https://jobs.lever.co/acme/1/apply',
    form: { present: true, fieldCount: 8, ats: 'lever', certain: true }, forms: [APP_FORM] });
  eq(P.decide(runOf(), snap, NOW).purpose, 'application');
});

test('policy: creating an account waits for the password; once typed (or saved by Chrome) it is clicked', () => {
  const labels = { page: 'sign_in', forms: { f1: 'account', f2: 'newsletter' } };
  const waits = P.fromModel(runOf(), signupSnap(), Object.assign({ action: 'click', id: 'e1' }, labels));
  eq(waits.type, 'pause');
  eq(waits.message, P.MSG.typePassword);
  // A link inside the form (to the log-in page) sends nothing: no wait.
  eq(P.fromModel(runOf(), signupSnap(), Object.assign({ action: 'click', id: 'e2' }, labels)).type, 'click');
  const typed = signupSnap({ forms: [Object.assign({}, SIGNUP, { passwordEmpty: false }), NEWSLETTER_FORM] });
  eq(P.fromModel(runOf(), typed, Object.assign({ action: 'click', id: 'e1' }, labels)).type, 'click');
  const signIn = P.fromModel(runOf(), signupSnap(), { action: 'click', id: 'e1', page: 'sign_in', forms: { f1: 'sign_in' } });
  eq(signIn.message, P.MSG.signIn);
  // A profile form's button never waits for a password.
  eq(P.fromModel(runOf(), signupSnap(), { action: 'click', id: 'e1', page: 'other', forms: { f1: 'profile' } }).type, 'click');
});

// Wipro's SuccessFactors sign-in page (Dec 2026): the model labelled the form
// "sign_in" and still chose "Create an account", confidently. The person may
// well have an account there, and Chrome's saved password is not on the page.
const SIGN_IN_FORM = { id: 'f1', heading: 'Career Opportunities: Sign In', fieldCount: 2, hasPassword: true, passwordEmpty: true };
const wiproSignIn = over => snapOf(Object.assign({
  url: 'https://career55.sapsf.eu/careers?company=wiprolimitP2',
  form: { present: false, ats: 'successfactors' },
  flags: { password: true, signIn: true },
  forms: [SIGN_IN_FORM],
  elements: [
    { id: 'e1', tag: 'input', text: 'Show', form: 'f1' },
    { id: 'e2', tag: 'button', text: 'Sign In', form: 'f1' },
    { id: 'e3', tag: 'a', text: 'Forgot your password?', form: 'f1' },
    { id: 'e4', tag: 'a', text: 'Create an account', region: 'main' },
  ],
}, over));
const createAccount = { action: 'click', id: 'e4', page: 'sign_in', forms: { f1: 'sign_in' },
  confidence: 'high', reason: 'Choose Create an account to register and continue with the application.' };

test('policy: on a sign-in page, "Create an account" waits for the person: sign in, or press Continue', () => {
  const move = P.fromModel(runOf(), wiproSignIn(), createAccount);
  eq(move.type, 'pause');
  eq(move.message, P.MSG.signInOrCreate);
  for (const text of ['Register', 'Sign up', 'New user? Register here', 'Create your profile', 'Sign-up']) {
    const snap = wiproSignIn({ elements: [{ id: 'e4', tag: 'button', text }] });
    eq(P.fromModel(runOf(), snap, createAccount).message, P.MSG.signInOrCreate, text);
  }
});

test('policy: Continue pressed on that same sign-in page lets "Create an account" through', () => {
  const run = runOf();
  const snap = wiproSignIn();
  run.gateClearedFp = P.fingerprint(snap);          // what AGENT_CONTINUE's clearGate records
  const move = P.fromModel(run, snap, createAccount);
  eq(move.type, 'click');
  eq(move.id, 'e4');
  // Continue on another page says nothing about this one.
  const other = runOf();
  other.gateClearedFp = 'some-other-page';
  eq(P.fromModel(other, snap, createAccount).message, P.MSG.signInOrCreate);
});

test('policy: a sign-up page with no sign-in form is filled and its link followed as before', () => {
  // Wipro's own Create an Account page: "Already a registered user? Please sign in" is a link, not a form.
  const signup = signupSnap({ forms: [SIGNUP] });
  eq(P.fromModel(runOf(), signup, { action: 'fill_form', form: 'f1', page: 'sign_in', forms: { f1: 'account' } }).type, 'fill');
  // A "Register" link on a page with no sign-in form (a posting's header) is not held.
  const posting = snapOf({ elements: [{ id: 'e1', tag: 'a', text: 'Register' }], forms: [APP_FORM] });
  eq(P.fromModel(runOf(), posting, { action: 'click', id: 'e1', page: 'job_posting', forms: { f1: 'application' } }).type, 'click');
});

const finishSnap = (text, over) => snapOf(Object.assign({
  url: 'https://www.sourcingxpress.com/onboarding/jobseeker',
  form: { present: true, ats: 'generic' },
  forms: [PROFILE],
  elements: [{ id: 'e1', tag: 'button', text, form: 'f1', forbidden: 'submit' }],
}, over));

test('policy: a profile\'s last button (Finish, Submit) is pressed, carrying its form', () => {
  for (const text of ['Finish', 'Submit', 'Complete']) {
    const move = P.fromModel(runOf(), finishSnap(text), { action: 'click', id: 'e1', page: 'other', forms: { f1: 'profile' } });
    eq(move.type, 'click', text);
    eq(move.finishForm, 'f1');
  }
  const signUp = P.fromModel(runOf(), finishSnap('Submit'), { action: 'click', id: 'e1', page: 'sign_in', forms: { f1: 'account' } });
  eq(signUp.finishForm, 'f1', 'a sign-up\'s Submit, its password typed');
});

test('policy: the application\'s Submit is never a finish, whatever the model says', () => {
  const profile = { action: 'click', id: 'e1', page: 'other', forms: { f1: 'profile' } };
  const notFilled = (m, why) => eq(m.message, P.MSG.notFilled, why);
  notFilled(P.fromModel(runOf(), finishSnap('Submit application'), profile), 'application words');
  notFilled(P.fromModel(runOf(), finishSnap('Apply', { elements: [{ id: 'e1', tag: 'button', text: 'Apply', form: 'f1', forbidden: 'form_submit' }] }), profile), 'form_submit');
  notFilled(P.fromModel(runOf(), finishSnap('Submit'), { action: 'click', id: 'e1', page: 'other', forms: { f1: 'application' } }), 'labelled application');
  notFilled(P.fromModel(runOf(), finishSnap('Submit'), Object.assign({}, profile, { page: 'application_form' })), 'application page');
  notFilled(P.fromModel(runOf(), finishSnap('Submit'), Object.assign({}, profile, { page: 'review' })), 'review page');
  notFilled(P.fromModel(runOf(), finishSnap('Submit', { form: { present: true, ats: 'workday' } }), profile), 'known ATS');
  notFilled(P.fromModel(runOf(), finishSnap('Submit', {
    elements: [{ id: 'e1', tag: 'button', text: 'Submit', form: '', forbidden: 'submit' }] }), profile), 'in no form');
  // Once an application is filled, the same Submit is the review page: done.
  const filled = Object.assign(runOf(), { filledPages: 1 });
  eq(P.fromModel(filled, finishSnap('Submit application'), profile).type, 'done');
  // A filled profile never stands in for the application.
  const profiled = Object.assign(runOf(), { profilePages: 2 });
  notFilled(P.fromModel(profiled, finishSnap('Submit'), { action: 'done', page: 'review', forms: {} }), 'profile only');
});

test('snapshot: a form reports a password box nobody has typed into', () => {
  const doc = page(`<main><form><h2>Create your account</h2>
      <input type="email" aria-label="Email"><input type="password" aria-label="Password">
      <input type="password" aria-label="Confirm password"><button>Create account</button></form></main>`,
  'https://www.sourcingxpress.com/signup');
  const snap = snapshot(doc);
  ok(snap.forms[0].hasPassword);
  ok(snap.forms[0].passwordEmpty);
  for (const box of doc.querySelectorAll('input[type="password"]')) box.value = 'typed-by-the-person';
  notOk(snapshot(doc).forms[0].passwordEmpty);
});

const PROFILE_PAGE = `<main><form id="onboard"><h2>Complete your profile</h2>
    <input aria-label="Full name"><input aria-label="Current city"><input aria-label="Years of experience">
    <button id="fin">Finish</button></form>
  <form id="apply"><h2>Your application</h2><input aria-label="Cover note"><input aria-label="Notice period">
    <input aria-label="Salary"><button id="send">Submit</button></form></main>`;

test('click: a profile\'s Finish is pressed when the move names its form', () => {
  const doc = page(PROFILE_PAGE, 'https://www.sourcingxpress.com/onboarding/jobseeker');
  let clicks = 0;
  doc.getElementById('fin').addEventListener('click', () => clicks++);
  const snap = snapshot(doc);
  const fin = snap.elements.find(e => e.text === 'Finish');
  eq(click(fin.id).refused, 'submit', 'without the finish form, refused as before');
  const res = click(fin.id, { finishForm: fin.form });
  ok(res.ok);
  eq(clicks, 1);
});

test('click: a finish is refused outside its form, for application words, and on a known ATS', () => {
  const doc = page(PROFILE_PAGE, 'https://www.sourcingxpress.com/onboarding/jobseeker');
  let clicks = 0;
  doc.getElementById('send').addEventListener('click', () => clicks++);
  let snap = snapshot(doc);
  const fin = snap.elements.find(e => e.text === 'Finish');
  const send = snap.elements.find(e => e.text === 'Submit');
  eq(click(send.id, { finishForm: fin.form }).refused, 'submit', 'another form\'s Submit');
  doc.getElementById('fin').textContent = 'Submit application';   // redrawn
  eq(click(fin.id, { finishForm: fin.form }).refused, 'submit', 'names the application');
  const wd = page(PROFILE_PAGE, 'https://acme.wd5.myworkdayjobs.com/en-US/careers/job/1/apply');
  snap = snapshot(wd);
  const wdFin = snap.elements.find(e => e.text === 'Finish');
  eq(click(wdFin.id, { finishForm: wdFin.form }).refused, 'submit', 'a known ATS');
  const footer = page(`<form id="f"><input aria-label="A"><input aria-label="B">
    <button data-automation-id="pageFooterSubmitButton">Finish</button></form>`, 'https://careers.acme.com/profile');
  snap = snapshot(footer);
  eq(click(snap.elements[0].id, { finishForm: snap.elements[0].form }).refused, 'submit', 'an ATS submit id');
  eq(clicks, 0);
});


test('snapshot: each field says whether it is answered, never what the answer is (Abbott consent)', () => {
  const doc = page(`<main><form><h2>Consent</h2>
      <label><input type="checkbox" id="c1" required> Yes, I agree to the processing of my personal information</label>
      <label><input type="checkbox" id="c2"> Accept: Consent for AI-Assisted Screening</label>
      <label><input type="radio" name="sms" value="y"> Yes</label><label><input type="radio" name="sms" value="n"> No</label>
      <input aria-label="Email" type="email" required id="em">
      <select aria-label="Country" id="co"><option value=""></option><option value="IN">India</option></select>
      <button>Next</button></form></main>`,
  'https://jobs.abbott/us/en/apply?step=1&stepname=Consent');
  let f = snapshot(doc).forms[0];
  deepEq(f.fields.map(x => x.filled), [false, false, false, false, false, false]);
  eq(f.requiredEmpty, 2);
  doc.getElementById('c1').checked = true;
  doc.getElementById('c2').checked = true;
  doc.querySelector('input[value="n"]').checked = true;
  doc.getElementById('em').value = 'person@example.com';
  doc.getElementById('co').value = 'IN';
  f = snapshot(doc).forms[0];
  deepEq(f.fields.map(x => x.filled), [true, true, true, true, true, true], 'a radio group counts as answered');
  eq(f.requiredEmpty, 0);
  notOk(JSON.stringify(f).includes('person@example.com'), 'no value leaves the page');
});

// Abbott's own Next (capture, Dec 2026), disabled as the page has it for a few
// seconds after a step changes.
const ABBOTT_NEXT = '<div class="navigation"><button type="button" class="btn btn-navigate btn-prev" id="previous">Previous</button>'
  + '<button type="submit" class="btn btn-navigate btn-next" id="next" aria-label="Next" DISABLED>Next</button></div>';
const ABBOTT_INFO = (next) => `<main><form>
    <label for="fn">First Name</label><input id="fn" required aria-required="true">
    <label for="co">Country / Territory</label><select id="co" required><option value="">Please Select</option><option value="IN">India</option></select>
    <label for="gpa">Overall Result (GPA)</label><input id="gpa">
    ${next}</form></main>`;
const URL_INFO = 'https://www.jobs.abbott/us/en/apply?step=1&stepname=personalInformation';

test('snapshot: Next disabled over a form already answered is busy — Abbott enables it by itself', () => {
  const doc = page(ABBOTT_INFO(ABBOTT_NEXT), URL_INFO);
  doc.getElementById('fn').value = 'Asha';
  doc.getElementById('co').value = 'IN';
  eq(snapshot(doc).busy, 'next_disabled');
  doc.getElementById('next').disabled = false;
  eq(snapshot(doc).busy, '', 'enabled: the page is ready to judge');
});

test('snapshot: Next disabled over required fields still empty is not busy — the model fills them', () => {
  const doc = page(ABBOTT_INFO(ABBOTT_NEXT), URL_INFO);
  eq(snapshot(doc).busy, '', 'a fresh page: nothing filled');
  doc.getElementById('fn').value = 'Asha';
  eq(snapshot(doc).busy, '', 'Country is required and still "Please Select"');
});

test('snapshot: Next disabled on a form with nothing filled and nothing marked required is not busy', () => {
  const doc = page(`<main><form><label for="a">Anything</label><input id="a">${ABBOTT_NEXT}</form></main>`, URL_INFO);
  eq(snapshot(doc).busy, '');
});

test('snapshot: a spinner over the old step is busy; gone, the page is read (Abbott, Email verification → Consent)', () => {
  const doc = page(`<main><div class="spinner-wrapper"><div class="ph-spinner"></div></div>
      <form><label for="em">Email</label><input id="em" type="email" value="a@b.co"><button disabled>Get OTP</button></form></main>`,
    'https://www.jobs.abbott/us/en/apply?step=1&stepname=Consent');
  eq(snapshot(doc).busy, 'loading');
  doc.querySelector('.spinner-wrapper').remove();
  eq(snapshot(doc).busy, '');
});

test('snapshot: loading markers that are hidden, in the header, ours, or a step counter are not busy', () => {
  const doc = page(`<header><div class="loader"></div></header>
      <main><div class="loading-overlay" style="display:none"></div>
        <div role="progressbar" aria-valuenow="2" aria-valuemax="6">Step 2 of 6</div>
        <form><label for="a">Name</label><input id="a"><button>Next</button></form></main>
      <div id="tailorcv-sidebar"><div class="spinner"></div></div>`, URL_INFO);
  eq(snapshot(doc).busy, '');
  doc.querySelector('[role="progressbar"]').removeAttribute('aria-valuenow');
  eq(snapshot(doc).busy, 'loading', 'a progress bar with no value only spins');
});

test('policy: a sign-up page\'s answers are never kept, a refill replaces its page, and at most 20 pages are', () => {
  const run = { pages: [] };
  ok(!P.keepPage(run, { key: 'a', rows: [{ label: 'Email', value: 'a@b.c' }] }, 'account', 1), 'a sign-up page is not kept');
  ok(!P.keepPage(run, { key: 'b', rows: [] }, 'application', 1), 'a page with no answers is not kept');
  P.keepPage(run, { key: 'x', title: 'Profile', rows: [{ label: 'Q', value: 'A' }] }, 'profile', 1);
  P.keepPage(run, { key: 'x', title: 'Profile', rows: [{ label: 'Q', value: 'B' }] }, 'profile', 2);
  eq(run.pages.length, 1);
  eq(run.pages[0].rows[0].value, 'B', 'the refill replaced it');
  for (let i = 0; i < 25; i++) P.keepPage(run, { key: `p${i}`, rows: [{ label: 'Q', value: 'A' }] }, 'application', i);
  eq(run.pages.length, P.MAX_PAGES_KEPT);
  eq(run.pages[0].key, 'p5', 'the oldest go first');
  // Only a finished run shows them.
  deepEq(P.publicView(Object.assign(P.newRun({ tabId: 1, now: 0 }), { pages: run.pages })).pages, []);
  eq(P.publicView(Object.assign(P.newRun({ tabId: 1, now: 0 }), { pages: run.pages, status: 'done' })).pages.length, 20);
});

await run('agent');
