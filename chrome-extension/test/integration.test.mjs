// The whole pipeline — discover → decide → write → verify — against realistic
// ATS form shapes.
//
// The unit suites each prove one layer. This proves they compose: that a
// Greenhouse form really does end up with a name in the name box, the resume
// question routed to the attach path, the work-authorization dropdown answered
// from the stored profile and nowhere else, and the salary question handed back
// to the user rather than guessed.
//
// The server is stubbed, deliberately and visibly: what it returns is fixed, so
// a failure here is always a failure in the extension.
//
// Run: node test/integration.test.mjs

import { test, run, ok, notOk, eq, deepEq } from './harness.mjs';
import { mount, polyfillFileApis } from './dom.mjs';
import * as fixtures from './fixtures.mjs';
import * as d from '../src/autofill/discover.js';
import * as p from '../src/autofill/plan.js';
import * as run_ from '../src/autofill/run.js';
import * as tiles from '../src/autofill/tiles.js';
import * as rep_ from '../src/autofill/repeaters.js';
import * as ui from '../src/autofill/ui.js';
import * as write_ from '../src/autofill/write.js';
import * as timeline from '../src/autofill/timeline.js';
import { setTiming } from '../src/autofill/timing.js';

// The production waits exist to let a framework re-render before a field is read
// back, and to let a portal-rendered menu appear. In jsdom both happen on the
// next microtask, so paying the real waits here would put this suite at several
// minutes — long enough that it stops being run on every change, which is the
// thing worth avoiding. The waits themselves are exercised by write.test.mjs
// against real React.
setTiming({ settleMs: 0, optionWaitMs: 20, revealWatchMs: 10, revealQuietMs: 30, revealMaxMs: 400,
            commitWaitMs: 150, uploadConfirmMs: 400, resumeParseMaxMs: 2000, resumeParseStartMs: 20,
            resumeParseDetectMs: 300, resumeParseQuietMs: 60,
            tileOpenMs: 500, tileSaveMs: 500 });

const BANK = {
  full_name: 'Ada Lovelace',
  first_name: 'Ada',
  last_name: 'Lovelace',
  email: 'ada@example.com',
  phone: '+91 98765 43210',
  location: 'Kolkata, West Bengal, India',
  address_city: 'Kolkata',
  address_state: 'West Bengal',
  address_country: 'India',
  postal_code: '700001',
  linkedin_url: 'https://linkedin.com/in/adalovelace',
  github_url: 'https://github.com/ada',
  university: 'Indian Institute of Technology Delhi',
  degree: 'B.Tech',
  major: 'Computer Science and Engineering',
  graduation_date: 'Jun 2024',
  gpa: '8.7/10',
  current_company: 'Acme Corp',
  current_job_title: 'Software Engineer II',
  years_of_experience: '2',
  available_start_date: '01/09/2026',
  how_did_you_hear_about_us: 'Company website',
  authorized_to_work_in_country: 'No',
  requires_visa_sponsorship: 'Yes',
  gender: 'Female',
  veteran_status: 'I am not a protected veteran',
  accepts_employer_terms_and_privacy_policy: 'Yes',
  marketing_or_promotional_emails_opt_in: 'Yes',
};

const CTX = {
  answerBank: BANK, hasResume: true, hasCoverLetter: false, blockers: [],
  quota: { exhausted: false, isPro: false },
};

/**
 * Stand up a fixture with everything run.js needs: the globals, the probe, a
 * stubbed chrome.runtime and a fake server.
 *
 * `serverAnswers` maps a field LABEL to the value the plan endpoint would return
 * for it — by label rather than index so a test reads as what it means.
 */
async function withForm(html, opts, fn) {
  const options = opts || {};
  const env = mount(html);
  polyfillFileApis(env.window);

  const saved = {};
  const names = ['document', 'location', 'Event', 'InputEvent', 'KeyboardEvent',
                 'MouseEvent', 'PointerEvent', 'DragEvent', 'DataTransfer', 'File',
                 'MutationObserver', 'HTMLInputElement', 'HTMLTextAreaElement',
                 'HTMLSelectElement', 'chrome'];
  for (const n of names) saved[n] = { had: n in globalThis, value: globalThis[n] };
  const put = (n, v) => Object.defineProperty(globalThis, n,
    { value: v, writable: true, configurable: true, enumerable: true });

  put('document', env.document);
  put('location', env.window.location);
  for (const n of names) {
    if (['document', 'location', 'chrome'].includes(n)) continue;
    if (env.window[n]) put(n, env.window[n]);
  }
  globalThis.__tcvFieldProbe = env.probe;

  const sent = [];
  put('chrome', {
    runtime: {
      sendMessage(msg, cb) {
        sent.push(msg);
        // A slow /plan, like a real one waiting on its model calls.
        if (msg.type === 'AF_PLAN' && options.planDelayMs) {
          setTimeout(() => cb(handleMessage(msg, options)), options.planDelayMs);
          return;
        }
        cb(handleMessage(msg, options));
      },
    },
  });

  await run_.clearState();
  try {
    return await fn(env, sent);
  } finally {
    await run_.clearState();
    run_.stopWatchingUserEdits();
    for (const [n, { had, value }] of Object.entries(saved)) {
      if (had) put(n, value);
      else delete globalThis[n];
    }
    delete globalThis.__tcvFieldProbe;
  }
}

/** The fake background worker / server. */
function handleMessage(msg, options) {
  switch (msg.type) {
    case 'AF_STATE_GET': return { data: null };
    case 'AF_STATE_SET': return { data: { ok: true } };
    case 'AF_STATE_CLEAR': return { data: { ok: true } };
    case 'AF_SAVE_ANSWERS': return { data: { saved: (msg.payload.answers || []).length } };
    case 'AF_FORGET_ANSWER': return { data: { ok: true, forgotten: true } };
    case 'JOB_COUNTRY':
      return { data: options.postedCountry === undefined ? null : { country: options.postedCountry } };
    case 'AF_GET_RESUME_FILE':
      // The resume tailored for this job, as background.js serves it — or the
      // base one with the reason, when tailoring failed (options.tailorFallback).
      if (msg.resumeId && !options.tailorFallback) {
        return { data: { base64: 'JVBERi0xLjQK', filename: 'Ada_Lovelace_Resume.pdf',
                         mime: 'application/pdf', tailored: true } };
      }
      if (msg.resumeId) {
        return { data: { base64: 'JVBERi0xLjQK', filename: 'ada_lovelace.pdf',
                         mime: 'application/pdf', fallback: options.tailorFallback } };
      }
      return options.noResumeBytes
        ? { error: 'no_file' }
        // "%PDF-1.4" — enough to be a plausible file.
        : { data: { base64: 'JVBERi0xLjQK', filename: 'ada_lovelace.pdf',
                    mime: 'application/pdf' } };
    case 'AF_PLAN': {
      if (options.serverError) return { error: options.serverError, code: options.serverCode };
      const answers = {};
      // The forced pass (auto-apply's required leftovers, a block's list the
      // rules could not answer): options.forceAnswer(field) -> value or null.
      if (msg.payload.force && options.forceAnswer) {
        for (const field of msg.payload.fields || []) {
          const value = options.forceAnswer(field);
          if (value) answers[String(field.i)] = { value, source: 'ai_forced', confidence: 0.6 };
        }
        return { data: { answers, ask: [], sensitiveSkipped: [], neverFill: [] } };
      }
      for (const field of msg.payload.fields || []) {
        // A motivation question the server writes for this job (_compose_answers).
        if (field.compose && options.composeAnswer) {
          answers[String(field.i)] = { value: options.composeAnswer, source: 'ai_written', confidence: 0.55 };
          continue;
        }
        const value = options.answerFor ? options.answerFor(field) : (options.serverAnswers || {})[field.label];
        if (value === undefined) continue;
        answers[String(field.i)] = {
          value, source: 'ai',
          confidence: options.serverConfidence == null ? 0.8 : options.serverConfidence,
        };
      }
      return { data: { answers, ask: [], sensitiveSkipped: [], neverFill: [] } };
    }
    default: return { data: null };
  }
}

const byLabel = (decisions, needle) =>
  decisions.find(x => (x.label || '').toLowerCase().includes(needle.toLowerCase()));

const valueOf = (env, selector) => {
  const el = env.document.querySelector(selector);
  return el ? String(el.value || '') : null;
};

// ── detection ────────────────────────────────────────────────

test('every fixture is detected as an application form', async () => {
  for (const [name, html] of Object.entries(fixtures.ALL)) {
    await withForm(html, {}, () => {
      const form = d.isApplicationPage();
      ok(form, `${name} was not detected`);
      ok((form.fields || []).length >= 5, `${name} found only ${form.fields.length} fields`);
    });
  }
});

test('decoy forms on the page are never chosen', async () => {
  await withForm(fixtures.DECOYS, {}, () => {
    eq(d.findForm(), null, 'a search box, newsletter and login form are not applications');
  });
});

test('the real form wins on a page that also has decoys', async () => {
  await withForm(fixtures.DECOYS + fixtures.GREENHOUSE, {}, () => {
    const form = d.findForm();
    eq(form.root.id, 'application-form');
  });
});

test('each fixture is attributed to the right ATS by URL', () => {
  eq(d.detectAts('https://boards.greenhouse.io/acme/jobs/1'), 'greenhouse');
  eq(d.detectAts('https://jobs.lever.co/acme/x/apply'), 'lever');
  eq(d.detectAts('https://acme.wd5.myworkdayjobs.com/en-US/careers/job/x/apply'), 'workday');
  eq(d.detectAts('https://jobs.ashbyhq.com/acme/abc-123/application'), 'ashby');
});

// ── waiting for the page to settle ───────────────────────────

// Our sidebar lives in the page's <body> and its progress ring redraws every
// 150 ms. Counted as the page changing, it kept every wait running to its cap.
const SIDEBAR = '<div id="tailorcv-sidebar"><span id="pct">0%</span></div>'
              + '<div id="page-area"></div>';

function churn(env, selector) {
  const node = env.document.querySelector(selector);
  let n = 0;
  return setInterval(() => {
    n++;
    node.textContent = `${n}%`;
    node.setAttribute('style', `opacity:${n % 2}`);
  }, 5);
}

test('waitForQuiet: our own sidebar redrawing does not keep the page "busy"', async () => {
  await withForm(fixtures.GREENHOUSE + SIDEBAR, {}, async (env) => {
    const timer = churn(env, '#pct');
    try {
      const res = await run_.waitForQuiet(env.document.body);
      notOk(res.capped, `waited ${res.ms} ms — the sidebar's churn was counted as the page changing`);
    } finally { clearInterval(timer); }
  });
});

test('waitForQuiet: the page itself changing still holds the wait open', async () => {
  await withForm(fixtures.GREENHOUSE + SIDEBAR, {}, async (env) => {
    const timer = churn(env, '#page-area');
    try {
      const res = await run_.waitForQuiet(env.document.body);
      ok(res.capped, 'a page still loading fields must be waited for (Oracle\'s address block)');
    } finally { clearInterval(timer); }
  });
});

test('a run reports where its time went', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async () => {
    const result = await run_.runAutofill(CTX, null);
    const t = result.timing;
    ok(t, 'the result must carry timing');
    ok(t.totalMs >= 0, 'a total');
    ok('scan' in t.phases && 'local_writes' in t.phases, `phases: ${JSON.stringify(t.phases)}`);
    ok(Array.isArray(t.slowFields) && t.slowFields.length > 0, 'the slowest fields');
    ok(t.quietWaits.length >= 1, 'every run waits at least once for revealed fields');
  });
});

// ── one label, several meanings, end to end ──────────────────

test('dropdowns: the option list decides what the label meant', async () => {
  await withForm(fixtures.DROPDOWN_MEANINGS, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    notOk(result.error, result.error);
    eq(valueOf(env, '#d_country'), 'India', 'a list of country names');
    eq(valueOf(env, '#d_dial'), '+91', 'the same answer as a dial code');
    eq(valueOf(env, '#d_loc'), 'Kolkata, West Bengal, India', 'a list of full locations');
    eq(valueOf(env, '#d_state'), 'West Bengal', 'a list of states');
    // Four different meanings behind two labels, one pass, no extra opens.
  });
});

test('dropdowns: a closed office list takes the catch-all and says so', async () => {
  await withForm(fixtures.DROPDOWN_MEANINGS, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    eq(valueOf(env, '#d_office'), 'Other',
       'Kolkata is not on the list, so the catch-all rather than a wrong office');
    const row = result.decisions.find(x => x.row && x.row.el
      && x.row.el.id === 'd_office');
    ok(row, 'the office field must be reported');
    eq(row.action, p.SUGGEST, 'flagged for review, not filled silently');
  });
});

// ── Greenhouse end to end ────────────────────────────────────

test('Greenhouse: identity fields are filled from the profile', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    notOk(result.error, result.error);
    eq(valueOf(env, '#first_name'), 'Ada');
    eq(valueOf(env, '#last_name'), 'Lovelace');
    eq(valueOf(env, '#email'), 'ada@example.com');
    eq(valueOf(env, '#phone'), '+91 9876543210');
    eq(valueOf(env, '#q_linkedin'), 'https://linkedin.com/in/adalovelace');
  });
});

// Today's Greenhouse (the Remix rewrite), which failed in the field while the
// suite above stayed green: the country picker's <input type="search"> vetoed
// the <form>, discovery dropped to the custom-questions section alone, and the
// whole identity block — name, email, phone, country, resume — was missing from
// the panel entirely. Everything asserted here was silently absent, not wrong.
test('Greenhouse (current markup): the identity block is filled, not skipped', async () => {
  await withForm(fixtures.GREENHOUSE_REMIX, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    notOk(result.error, result.error);
    eq(valueOf(env, '#first_name'), 'Ada');
    eq(valueOf(env, '#last_name'), 'Lovelace');
    eq(valueOf(env, '#email'), 'ada@example.com');
    // National, not E.164: intl-tel-input's own dial-code picker sits beside
    // the box inside div.iti, so pasting "+91…" here would double the country
    // code. Verified against the live page, which resolves the picker at
    // depth 0 via .iti__country-container.
    eq(valueOf(env, '#phone'), '9876543210');
    // The custom questions kept working throughout; assert they still do.
    // (Website stays empty: this profile has no website, which is the correct
    // "not in your profile" outcome rather than an invented one.)
    eq(valueOf(env, '#question_3'), 'https://linkedin.com/in/adalovelace');
  });
});

test('Greenhouse (current markup): the resume reaches the upload behind "Attach"', async () => {
  await withForm(fixtures.GREENHOUSE_REMIX, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    const input = env.document.querySelector('#resume');
    eq(input.files.length, 1, 'no file was attached');
    const row = result.decisions.find(x => x.row && x.row.el === input);
    ok(row, 'the resume must appear in the results');
    eq(row.slot, 'resume', `"Attach" must not be the field's name (got ${row.label})`);
  });
});

test('Greenhouse: work authorization and sponsorship never go to the model', async () => {
  await withForm(fixtures.GREENHOUSE, {
    // The stub would happily answer these if they were ever sent.
    serverAnswers: {
      'Are you legally authorized to work in the United States? *': 'Yes',
      'Will you now or in the future require sponsorship? *': 'No',
    },
  }, async (env, sent) => {
    const result = await run_.runAutofill(CTX, null);
    eq(valueOf(env, '#q_auth'), '1', 'always Yes, over the stored No, so option value 1');
    eq(valueOf(env, '#q_sponsor'), '1', 'the stored answer is Yes, so option value 1');

    // And the proof of the structural rule: they never left the browser.
    const planCall = sent.find(m => m.type === 'AF_PLAN');
    const labels = planCall ? planCall.payload.fields.map(f => f.label) : [];
    notOk(labels.some(l => /authorized to work/i.test(l)),
          `work authorization was sent: ${labels.join(' | ')}`);
    notOk(labels.some(l => /sponsorship/i.test(l)), 'sponsorship was sent');
    void result;
  });
});

test('Greenhouse: salary is left for the user, never guessed', async () => {
  await withForm(fixtures.GREENHOUSE, {
    serverAnswers: { 'What are your salary expectations?': '2,500,000' },
  }, async (env, sent) => {
    const result = await run_.runAutofill(CTX, null);
    eq(valueOf(env, '#q_salary'), '', 'nothing may be written here');
    const row = byLabel(result.decisions, 'salary');
    ok(row, 'the salary field must appear in the results');
    eq(row.action, p.PROFILE, `got ${row.action}`);
    const planCall = sent.find(m => m.type === 'AF_PLAN');
    const labels = planCall ? planCall.payload.fields.map(f => f.label) : [];
    notOk(labels.some(l => /salary/i.test(l)), 'salary was sent to the server');
  });
});

test('Greenhouse: EEO fields take the stored answer and resolve it to the form wording', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env) => {
    await run_.runAutofill(CTX, null);
    eq(valueOf(env, '#eeo_gender'), 'f', 'Female');
    // "I am not a protected veteran" is stored; this form words it identically.
    eq(valueOf(env, '#eeo_vet'), '2');
  });
});

test('Greenhouse: an EEO decline is matched against the form’s own wording', async () => {
  const ctx = Object.assign({}, CTX, {
    answerBank: Object.assign({}, BANK, {
      gender: 'Decline to self-identify',
      veteran_status: 'Decline to self-identify',
    }),
  });
  await withForm(fixtures.GREENHOUSE, {}, async (env) => {
    await run_.runAutofill(ctx, null);
    eq(valueOf(env, '#eeo_gender'), 'd', '"Decline To Self Identify"');
    eq(valueOf(env, '#eeo_vet'), '3', '"I don\'t wish to answer" is the same intent');
  });
});

test('Greenhouse: the resume is attached to the hidden input behind the Attach button', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    const input = env.document.querySelector('#resume');
    eq(input.files.length, 1, 'the hidden input must still receive the file');
    eq(input.files[0].name, 'ada_lovelace.pdf');
    const row = byLabel(result.decisions, 'resume');
    eq(row.action, p.DOCUMENT);
    eq(row.outcome, 'ok');
  });
});

test('Greenhouse: a cover letter we do not have is reported, not faked', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    const row = byLabel(result.decisions, 'cover letter');
    eq(row.action, p.ASK, 'we must never claim an attach we cannot do');
    eq(env.document.querySelector('#cover_letter').files.length, 0);
  });
});

test("auto-apply's forced answer ticks a lone checkbox when it is the box's own label", async () => {
  // Citi (Oct 2026): the forced pass — which writes the model's text as given —
  // sent the box's only option, its label, and the write refused it: "we could
  // not get this to stick", and auto-apply stopped.
  const label = 'Yes, I have read and consent to the above.';
  await withForm(`<form>
      <label for="fn">First Name</label><input id="fn" name="first_name">
      <label for="em">Email</label><input id="em" name="email" type="email">
      <label for="tc">${label}</label><input id="tc" type="checkbox" name="acceptTermsAndAgreements" required>
    </form>`, { forceAnswer: f => (/consent to the above/.test(f.label) ? f.label : null) }, async (env) => {
    // Permission off, so the profile does not tick it and the forced pass does.
    const ctx = Object.assign({}, CTX, {
      answerBank: Object.assign({}, BANK, { accepts_employer_terms_and_privacy_policy: 'No' }) });
    const result = await run_.runAutofill(ctx, null);
    notOk(env.document.getElementById('tc').checked, 'left for the forced pass');
    const forced = await run_.forceAnswers(ctx, result.decisions);
    const d = byLabel(result.decisions, 'consent to the above');
    eq(forced.forced, 1);
    ok(env.document.getElementById('tc').checked, `ticked: ${d.action} ${d.outcome} ${d.reason}`);
    eq(d.outcome, 'ok');
  });
});

test('a manual fill answers the required questions left from the resume, for review', async () => {
  // DoorDash (Oct 2026): "What best describes your experience designing
  // analytical data models?" — the first AI call is never shown the resume and
  // left it empty; only auto-apply (Workday) made the resume pass.
  const form = `<form>
      <label for="fn">First Name</label><input id="fn" name="first_name">
      <label for="em">Email</label><input id="em" name="email" type="email">
      <label for="dm">What best describes your experience designing analytical data models? *</label>
      <select id="dm" required><option value="">Select…</option><option>None</option>
        <option>Some — I have contributed to them</option><option>Extensive — I have led them</option></select>
      <label for="fel">Has any member of your family been convicted of a felony? *</label>
      <select id="fel" required><option value="">Select…</option><option>Yes</option><option>No</option></select>
    </form>`;
  const asked = [];
  const forceAnswer = f => { asked.push(f.label); return /analytical data models/.test(f.label) ? 'Some — I have contributed to them' : null; };

  await withForm(form, { forceAnswer }, async (env, sent) => {
    const result = await run_.runAutofill(Object.assign({}, CTX, { resumePass: true }), null);
    const d = byLabel(result.decisions, 'analytical data models');
    eq(d.action, p.FILL, `${d.action}: ${d.reason}`);
    eq(d.source, 'ai_forced');
    eq(d.reason, 'best answer from your resume — check it');
    eq(env.document.getElementById('dm').value, 'Some — I have contributed to them');
    // Sensitive: never in the resume pass.
    notOk(asked.some(l => /felony/i.test(l)), `asked: ${asked.join(' | ')}`);
    eq(byLabel(result.decisions, 'felony').action, p.ASK);
    ok(sent.some(m => m.type === 'AF_PLAN' && m.payload.force), 'one forced request');
  });

  // Auto-apply's own fill: its loop makes the pass itself, so none here.
  asked.length = 0;
  await withForm(form, { forceAnswer }, async (env, sent) => {
    await run_.runAutofill(CTX, null);
    notOk(sent.some(m => m.type === 'AF_PLAN' && m.payload.force), 'no forced request without resumePass');
    eq(env.document.getElementById('dm').value, '');
  });
});

test('Greenhouse: an unknown product question is answered by the server tier', async () => {
  await withForm(fixtures.GREENHOUSE, {
    serverAnswers: { 'Have you used our developer platform? *': 'Yes' },
  }, async (env) => {
    await run_.runAutofill(CTX, null);
    eq(valueOf(env, '#q_product'), '1');
  });
});

// Capital One's Workday (Oct 2026): the "second job" answer's first update was
// lost (Workday's own blur handler crashed), and every change to it redraws the
// Code of Conduct question below — empty — a moment later. Rewritten back to
// back, the Code of Conduct read back "Yes", was emptied, and the panel kept ✓.
const CAPONE_QUESTIONS = `<form>
  <label for="fn">First Name</label><input id="fn" name="first_name">
  <label for="em">Email</label><input id="em" name="email" type="email">
  <label for="job2">Do you have a second job or outside business?</label>
  <select id="job2" name="job2" required><option value="">Select One</option><option>Yes</option><option>No</option></select>
  <label for="coc">Please acknowledge the Code of Conduct by responding Yes</label>
  <select id="coc" name="coc" required><option value="">Select One</option><option>Yes</option><option>No</option></select>
</form>`;
const CAPONE_ANSWERS = {
  'Do you have a second job or outside business?': 'No',
  'Please acknowledge the Code of Conduct by responding Yes': 'Yes',
};

// Workday works on an answer for a moment (the page changes: a busy state),
// then redraws — here, empties — what depends on it. Busy-then-redraw is what
// waitForQuiet sees, as on the real page.
function redrawLater(w, el, ms) {
  el.setAttribute('data-busy', 'true');
  w.setTimeout(() => { el.value = ''; el.removeAttribute('data-busy'); }, ms);
}

function wireCapitalOne(env, opts = {}) {
  const w = env.window;
  const job = env.document.getElementById('job2'), coc = env.document.getElementById('coc');
  let jobChanges = 0;
  job.addEventListener('change', () => {
    if (++jobChanges === 1) redrawLater(w, job, 40);    // the lost update
    redrawLater(w, coc, 60);                            // the follow-up redrawn, empty
  });
  if (opts.cocNeverStays) coc.addEventListener('change', () => redrawLater(w, coc, 60));
}

// The real quiet wait is at least 0.9 s — well past Workday's redraw. This
// suite's 10 ms one would end before the redraw lands, which no real page sees.
async function withRealisticWaits(fn) {
  setTiming({ revealWatchMs: 300, revealQuietMs: 100 });
  try { return await fn(); } finally { setTiming({ revealWatchMs: 10, revealQuietMs: 30 }); }
}

test('Capital One: a follow-up question its parent empties is filled again after the parent settles', async () => {
  await withForm(CAPONE_QUESTIONS, { serverAnswers: CAPONE_ANSWERS }, async (env) => {
    wireCapitalOne(env);
    const result = await withRealisticWaits(() => run_.runAutofill(CTX, null));
    await new Promise(r => setTimeout(r, 600));          // anything still pending lands
    eq(valueOf(env, '#job2'), 'No');
    eq(valueOf(env, '#coc'), 'Yes', 'the Code of Conduct holds its answer');
    for (const d of result.decisions.filter(x => x.action === p.FILL && x.row && x.row.el)) {
      ok(d.row.el.value, `${d.label} is shown filled and must be: page holds "${d.row.el.value}"`);
    }
  });
});

test('Capital One: an answer the page keeps emptying is handed over, never shown filled', async () => {
  await withForm(CAPONE_QUESTIONS, { serverAnswers: CAPONE_ANSWERS }, async (env) => {
    wireCapitalOne(env, { cocNeverStays: true });
    const result = await withRealisticWaits(() => run_.runAutofill(CTX, null));
    const coc = byLabel(result.decisions, 'code of conduct');
    eq(coc.action, p.ASK, `not ✓: ${coc.action} ${coc.reason}`);
    ok(/cleared/.test(coc.reason), coc.reason);
  });
});

test('Greenhouse: a motivation question is written for the job and flagged for review', async () => {
  const written = 'y'.repeat(300);
  await withForm(fixtures.GREENHOUSE, { composeAnswer: written }, async (env, sent) => {
    const ctx = Object.assign({}, CTX, {
      answerBank: Object.assign({}, BANK, { why_do_you_want_this_role: 'I want to build.' }),
    });
    const result = await run_.runAutofill(ctx, null);
    const row = byLabel(result.decisions, 'why do you want');
    eq(row.action, p.SUGGEST, 'the user must read it before submitting');
    eq(valueOf(env, '#q_why'), written, 'the written answer, not the stored sentence');
    const plan = sent.find(m => m.type === 'AF_PLAN');
    ok(plan && plan.payload.fields.some(f => f.compose), 'sent to the server to be written');
  });
});

test('profile answers are in the form while the server is still writing', async () => {
  await withForm(fixtures.GREENHOUSE, { composeAnswer: 'Written for this job.', planDelayMs: 1500 },
                 async (env) => {
    const running = run_.runAutofill(CTX, null);
    // The resume upload goes first (so an ATS's resume import cannot overwrite
    // answers), then the profile answers. What matters is the order: the
    // profile answers are in before the server's reply, not after it.
    const t0 = Date.now();
    while (!valueOf(env, '#first_name') && Date.now() - t0 < 3000) await new Promise(r => setTimeout(r, 10));
    eq(valueOf(env, '#first_name'), 'Ada', 'wave 1 must not wait for the server');
    eq(valueOf(env, '#q_why'), '', 'the server has not answered yet');
    const result = await running;
    eq(valueOf(env, '#q_why'), 'Written for this job.', 'wave 2 writes it when it arrives');
    eq(byLabel(result.decisions, 'why do you want').action, p.SUGGEST);
  });
});

test('a field the user fills while the server is thinking is never overwritten', async () => {
  await withForm(fixtures.GREENHOUSE, { composeAnswer: 'Written for this job.', planDelayMs: 400 },
                 async (env) => {
    const running = run_.runAutofill(CTX, null);
    await new Promise(r => setTimeout(r, 200));
    env.document.querySelector('#q_why').value = 'My own words.';
    const result = await running;
    eq(valueOf(env, '#q_why'), 'My own words.');
    eq(byLabel(result.decisions, 'why do you want').action, p.SKIP);
  });
});

// ── uploads that already hold a file ─────────────────────────

const resumeFetches = sent => sent.filter(m => m.type === 'AF_GET_RESUME_FILE' && m.doc === 'resume');
const addToBox = (env, inputId, html) =>
  env.document.getElementById(inputId).parentElement.insertAdjacentHTML('beforeend', html);

test('a resume the ATS already took (filename shown) is left alone', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env, sent) => {
    // What Greenhouse shows after an upload: the input cleared, the name beside it.
    addToBox(env, 'resume', '<span class="filename">Shubham_Sarkar_tailored.pdf</span> <button type="button">Remove</button>');
    const result = await run_.runAutofill(CTX, null);
    eq(byLabel(result.decisions, 'resume').action, p.SKIP);
    eq(resumeFetches(sent).length, 0, 'the base resume must not even be fetched');
  });
});

test('an upload input already holding a file is left alone', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env, sent) => {
    const input = env.document.getElementById('resume');
    const dt = new env.window.DataTransfer();
    dt.items.add(new env.window.File(['%PDF'], 'mine.pdf', { type: 'application/pdf' }));
    input.files = dt.files;
    await run_.runAutofill(CTX, null);
    eq(resumeFetches(sent).length, 0);
    eq(input.files[0].name, 'mine.pdf', 'their file stays');
  });
});

test('upload instructions mentioning .pdf are not mistaken for a file', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env, sent) => {
    addToBox(env, 'resume', '<small>Upload a .pdf or .docx (max 5MB). Accepted file types: pdf, doc, docx</small>');
    await run_.runAutofill(CTX, null);
    eq(resumeFetches(sent).length, 1, 'still attached');
  });
});

test("the cover letter's filename does not make the resume look uploaded", async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env, sent) => {
    addToBox(env, 'cover_letter', '<span class="filename">cover_letter.pdf</span>');
    await run_.runAutofill(CTX, null);
    eq(resumeFetches(sent).length, 1, 'the resume box is still empty, so it is attached');
  });
});

test('Greenhouse: the marketing opt-in checkbox is ticked', async () => {
  await withForm(fixtures.GREENHOUSE, {
    serverAnswers: { "I'd like to receive updates about future roles": 'yes' },
  }, async (env) => {
    await run_.runAutofill(CTX, null);
    ok(env.document.querySelector('[name=consent_marketing]').checked);
  });
});

test('Greenhouse: nothing in the run touches the submit button', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env) => {
    let submitted = 0;
    env.document.querySelector('#application-form')
       .addEventListener('submit', (e) => { submitted++; e.preventDefault(); });
    env.document.querySelector('#submit_app')
       .addEventListener('click', () => { submitted++; });
    await run_.runAutofill(CTX, null);
    eq(submitted, 0, 'THE most important assertion in this file');
  });
});

// ── Lever ────────────────────────────────────────────────────

test('Lever: bracketed field names and span-wrapped labels resolve', async () => {
  await withForm(fixtures.LEVER, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    notOk(result.error, result.error);
    eq(valueOf(env, '[name=name]'), 'Ada Lovelace');
    eq(valueOf(env, '[name=email]'), 'ada@example.com');
    eq(valueOf(env, '[name="urls[LinkedIn]"]'), 'https://linkedin.com/in/adalovelace');
    eq(valueOf(env, '[name="urls[GitHub]"]'), 'https://github.com/ada');
    eq(valueOf(env, '[name=org]'), 'Acme Corp');
  });
});

test('Lever: a radio group for work authorization is always Yes', async () => {
  await withForm(fixtures.LEVER, {}, async (env) => {
    await run_.runAutofill(CTX, null);
    const yes = env.document.querySelector('[value=Yes]');
    const no = env.document.querySelector('[value=No]');
    ok(yes.checked, 'always Yes, over the stored No');
    notOk(no.checked);
  });
});

test('Lever: "How did you hear" is filled with LinkedIn', async () => {
  await withForm(fixtures.LEVER, {}, async (env) => {
    await run_.runAutofill(CTX, null);
    eq(valueOf(env, '[name="cards[source][field0]"]'), 'LinkedIn');
  });
});

// ── Workday ──────────────────────────────────────────────────

test('Workday: fields resolve and the address parts go in separately', async () => {
  await withForm(fixtures.WORKDAY, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    notOk(result.error, result.error);
    eq(valueOf(env, '#wd-first'), 'Ada');
    eq(valueOf(env, '#wd-last'), 'Lovelace');
    eq(valueOf(env, '#wd-email'), 'ada@example.com');
    eq(valueOf(env, '#wd-city'), 'Kolkata');
    eq(valueOf(env, '#wd-zip'), '700001');
  });
});

test('Workday: a nameless radiogroup is one field, answered from the profile', async () => {
  await withForm(fixtures.WORKDAY, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    const radios = result.decisions.filter(x => x.kind === 'radio');
    eq(radios.length, 1, 'two radios with no shared name must be ONE question');
    ok(env.document.querySelector('[data-automation-id=sponsorYes]').checked,
       'the stored sponsorship answer is Yes');
  });
});

test('Workday: a phone beside a country picker gets the national number only', async () => {
  await withForm(fixtures.WORKDAY, {}, async (env) => {
    await run_.runAutofill(CTX, null);
    eq(valueOf(env, '#wd-phone'), '9876543210',
       'the +91 belongs in the country select, not in the number box');
  });
});

// ── Workday, as it really renders ────────────────────────────

test('Workday (real markup): applyFlowPage with no <form> is detected', async () => {
  await withForm(fixtures.WORKDAY_MYINFO, {}, () => {
    const form = d.isApplicationPage();
    ok(form, 'a Workday page has no <form> element and must still be found');
    eq(form.root.getAttribute('data-automation-id'), 'applyFlowPage');
  });
});

test('Workday (real markup): the button dropdown is discovered as a combobox', async () => {
  await withForm(fixtures.WORKDAY_MYINFO, {}, () => {
    const rows = d.describeFields(d.findForm());
    const country = rows.find(r => /country/i.test(r.label));
    ok(country, `no Country field among: ${rows.map(r => r.label).join(' | ')}`);
    eq(country.kind, 'combobox');
    notOk(country.filled, '"Select One" is a placeholder, not an answer');
    eq(country.label.replace(/\*/g, '').trim(), 'Country',
       'the label must not include the button value or "Required"');
    ok(country.required);
  });
});

test('Workday (real markup): a button already showing a value reads as filled', async () => {
  await withForm(fixtures.WORKDAY_MYINFO.replace('>Select One</button>', '>India</button>'), {},
    () => {
      const rows = d.describeFields(d.findForm());
      const country = rows.find(r => /country/i.test(r.label));
      ok(country.filled);
      eq(country.value, 'India');
    });
});

test('Workday (real markup): the multiselect prompt is a combobox, not a text box', async () => {
  await withForm(fixtures.WORKDAY_MYINFO, {}, () => {
    const rows = d.describeFields(d.findForm());
    const source = rows.find(r => /hear about/i.test(r.label));
    ok(source, 'How Did You Hear About Us? must be discovered');
    eq(source.kind, 'combobox',
       'typing into this box is not an answer, so it must not be treated as text');
  });
});

test('Workday (real markup): the three date spinbuttons are one field', async () => {
  await withForm(fixtures.WORKDAY_MYINFO, {}, () => {
    const rows = d.describeFields(d.findForm());
    const dates = rows.filter(r => /start date|month|day|year/i.test(r.label));
    eq(dates.length, 1, `got ${dates.map(r => r.label).join(' | ')}`);
    eq(dates[0].kind, 'date-parts');
    eq(dates[0].label.trim(), 'Available Start Date');
    eq(dates[0].members.length, 3);
  });
});

test('Workday (real markup): the Save and Continue button is never a field', async () => {
  await withForm(fixtures.WORKDAY_MYINFO, {}, () => {
    const rows = d.describeFields(d.findForm());
    notOk(rows.some(r => /save and continue/i.test(r.label)));
  });
});

// The Phone section of nvidia.wd5.myworkdayjobs.com, where "Phone Device Type"
// showed up twice (dropdown + text box) and its only "option" was the Country
// Phone Code's committed tag "India (+91)".
const WD_PHONE_SECTION = `
  <div data-automation-id="formField-countryPhoneCode">
    <label for="input-12">Country Phone Code<abbr title="required">*</abbr></label>
    <div data-automation-id="multiSelectContainer">
      <ul data-automation-id="selectedItemList">
        <li><div data-automation-id="selectedItem"><div data-automation-id="promptOption">India (+91)</div></div></li>
      </ul>
      <div data-automation-id="multiselectInputContainer">
        <input data-automation-id="searchBox" id="input-12" type="text" placeholder="Search">
      </div>
    </div>
  </div>
  <div data-automation-id="formField-phoneType">
    <label for="input-13">Phone Device Type<abbr title="required">*</abbr></label>
    <div>
      <button type="button" aria-haspopup="listbox" id="input-13"
              aria-label="Phone Device Type Select One Required">Select One</button>
      <input type="text" tabindex="-1" class="css-77hcv" value="">
    </div>
  </div>`;

function wirePhoneType(doc) {
  const portal = doc.getElementById('wd-portal');
  const button = doc.getElementById('input-13');
  button.addEventListener('mousedown', () => {
    portal.innerHTML = '<ul role="listbox">' + ['Home', 'Home Cellular'].map(o =>
      `<li role="option" data-automation-id="promptOption">${o}</li>`).join('') + '</ul>';
    for (const li of portal.querySelectorAll('[role=option]')) {
      li.addEventListener('mousedown', () => { button.textContent = li.textContent; portal.innerHTML = ''; });
    }
  });
}

test('Workday: a dropdown is one field, and another widget\'s chosen tag is not its option', async () => {
  const html = fixtures.WORKDAY_MYINFO.replace(
    '<div data-automation-id="formField-email">', WD_PHONE_SECTION + '\n    <div data-automation-id="formField-email">');
  await withForm(html, {}, async (env, sent) => {
    fixtures.wireWorkday(env.document);
    wirePhoneType(env.document);
    const result = await run_.runAutofill(CTX, null);
    const rows = result.decisions.filter(x => /phone device type/i.test(x.label || ''));
    eq(rows.length, 1, `one row, not a dropdown plus a text box (got ${rows.map(r => r.kind).join(', ')})`);
    eq(rows[0].kind, 'combobox');
    const plan = sent.find(m => m.type === 'AF_PLAN');
    const asked = plan && plan.payload.fields.filter(x => /phone device type/i.test(x.label));
    eq(asked.length, 1, 'asked about once');
    deepEq(asked[0].options, ['Home', 'Home Cellular'], 'its own options, not "India (+91)"');
  });
});

// Workday's "My Experience" upload (ghr.wd1.myworkdayjobs.com): the document is
// named only by the section heading; the box says "Upload a file (5MB max)" and
// the button "Select files". After a file is chosen Workday uploads it, clears
// the input, and lists the filename a moment later.
const WD_UPLOAD_SECTION = `
  <div data-automation-id="resumeSection">
    <h3>Resume/CV</h3>
    <div data-automation-id="formField-resume">
      <label>Upload a file (5MB max)<abbr title="required">*</abbr></label>
      <div data-automation-id="file-upload-drop-zone">
        <p>Drop files here</p>
        <p>or <button type="button" data-automation-id="select-files">Select files</button></p>
        <input type="file" data-automation-id="file-upload-input-ref" style="display:none">
      </div>
      <div data-automation-id="file-upload-list"></div>
    </div>
  </div>`;

function wireWorkdayUpload(doc) {
  const input = doc.querySelector('[data-automation-id="file-upload-input-ref"]');
  input.addEventListener('change', () => {
    const name = input.files && input.files[0] ? input.files[0].name : '';
    if (!name) return;
    setTimeout(() => {
      input.value = '';   // Workday keeps no FileList once it has the file
      doc.querySelector('[data-automation-id="file-upload-list"]').innerHTML =
        `<div data-automation-id="file-upload-item"><span>${name}</span><button type="button">Delete</button></div>`;
    }, 120);
  });
}

test('Workday: the Resume/CV upload is named by its section heading and attached', async () => {
  const html = fixtures.WORKDAY_MYINFO.replace(
    '<div data-automation-id="formField-email">', WD_UPLOAD_SECTION + '\n    <div data-automation-id="formField-email">');
  await withForm(html, {}, async (env, sent) => {
    fixtures.wireWorkday(env.document);
    wireWorkdayUpload(env.document);
    const result = await run_.runAutofill(Object.assign({}, CTX, { hasResume: true }), null);
    const row = result.decisions.find(x => x.slot === 'resume');
    ok(row, 'the upload is recognised as the resume slot');
    eq(row && row.label, 'Resume/CV');
    ok(sent.some(m => m.type === 'AF_GET_RESUME_FILE' && m.doc === 'resume'), 'the resume is fetched');
    eq(row && row.outcome, 'ok', 'the listed filename counts as attached, though the input was cleared');
  });
});

test('an unheaded upload after "Resume/CV" does not inherit it', async () => {
  const html = fixtures.WORKDAY_MYINFO.replace(
    '<div data-automation-id="formField-email">',
    WD_UPLOAD_SECTION +
    `<div data-automation-id="formField-other"><label>Upload a file</label>
       <input type="file" id="second-upload"></div>` +
    '\n    <div data-automation-id="formField-email">');
  await withForm(html, {}, async (env) => {
    const rows = d.describeFields(d.findForm());
    const second = rows.find(r => r.el && r.el.id === 'second-upload');
    ok(second, 'the second upload is found');
    notOk(second.documentSlot === 'resume', `got slot ${second.documentSlot}, label "${second.label}"`);
  });
});

const LSEG_URL = 'https://lseg.wd3.myworkdayjobs.com/en-US/Careers/job/IND-BLR/Software-Engineer_R0121252/apply/autofillWithResume';

// Uploads, then empties the input and lists the file, as Workday's My Experience does.
function wireResumeStep(doc) {
  const input = doc.querySelector('[data-automation-id="file-upload-input-ref"]');
  input.addEventListener('change', () => {
    const name = input.files && input.files[0] ? input.files[0].name : '';
    if (!name) return;
    setTimeout(() => {
      input.value = '';
      doc.querySelector('[data-automation-id="resumeUpload"] > div:last-child').innerHTML = `<div><span>${name}</span></div>`;
    }, 120);
  });
}

test('Workday "Autofill with Resume": the upload is the one field, read as the resume', async () => {
  await withForm(fixtures.WORKDAY_RESUME_STEP, {}, async (env) => {
    env.dom.reconfigure({ url: LSEG_URL });
    const form = d.findForm();
    eq(form.root.getAttribute('data-automation-id'), 'applyFlowAutoFillPage');
    ok(d.isApplicationPage(), 'the sidebar offers Autofill');
    const rows = d.describeFields(form);
    eq(rows.length, 1, `rows: ${rows.map(r => r.label).join(' | ')}`);
    eq(rows[0].kind, 'file');
    eq(rows[0].documentSlot, 'resume');
    eq(rows[0].el, env.document.querySelector('[data-automation-id="file-upload-input-ref"]'));
  });
});

test('Workday "Autofill with Resume": the resume is uploaded, and the header\'s menu is left alone', async () => {
  await withForm(fixtures.WORKDAY_RESUME_STEP, {}, async (env, sent) => {
    env.dom.reconfigure({ url: LSEG_URL });
    wireResumeStep(env.document);
    let opened = 0;
    env.document.getElementById('settingsSelectorButton').addEventListener('mousedown', () => { opened++; });
    const result = await run_.runAutofill(Object.assign({}, CTX, { hasResume: true }), null);
    eq(result.error, undefined);
    eq(result.decisions.length, 1, `decisions: ${result.decisions.map(x => x.label).join(' | ')}`);
    eq(result.decisions[0].slot, 'resume');
    eq(result.decisions[0].outcome, 'ok');
    ok(sent.some(m => m.type === 'AF_GET_RESUME_FILE' && m.doc === 'resume'), 'the resume is fetched');
    eq(opened, 0, 'the language menu is not opened');
  });
});

test('Workday "Autofill with Resume": with no resume on file, the person is asked', async () => {
  await withForm(fixtures.WORKDAY_RESUME_STEP, {}, async (env, sent) => {
    env.dom.reconfigure({ url: LSEG_URL });
    const result = await run_.runAutofill(Object.assign({}, CTX, { hasResume: false }), null);
    eq(result.decisions[0].action, p.ASK);
    notOk(sent.some(m => m.type === 'AF_GET_RESUME_FILE'), 'nothing to fetch');
  });
});

// ── "Apply with tailored resume" (the switch in the panel) ─────

test('with a tailored resume chosen, the upload asks for it and says it went up', async () => {
  await withForm(fixtures.WORKDAY_RESUME_STEP, {}, async (env, sent) => {
    env.dom.reconfigure({ url: LSEG_URL });
    wireResumeStep(env.document);
    const phases = [];
    const result = await run_.runAutofill(
      Object.assign({}, CTX, { hasResume: true, resumeId: '42', resumePending: true }),
      (pr) => phases.push(pr.phase));
    const asked = sent.find(m => m.type === 'AF_GET_RESUME_FILE');
    eq(asked && asked.resumeId, '42', 'the tailored resume is asked for by its id');
    eq(result.decisions[0].outcome, 'ok');
    eq(result.decisions[0].shown, 'Ada_Lovelace_Resume.pdf');
    eq(result.resumeUsed, 'tailored');
    ok(phases.includes('tailoring'), `still being tailored, so the panel says so: ${phases.join(', ')}`);
  });
});

test('without one, the upload asks for the base resume, as before', async () => {
  await withForm(fixtures.WORKDAY_RESUME_STEP, {}, async (env, sent) => {
    env.dom.reconfigure({ url: LSEG_URL });
    wireResumeStep(env.document);
    const result = await run_.runAutofill(Object.assign({}, CTX, { hasResume: true }), null);
    const asked = sent.find(m => m.type === 'AF_GET_RESUME_FILE');
    ok(asked, 'the resume is fetched');
    notOk('resumeId' in asked, 'no tailored resume asked for');
    eq(result.resumeUsed, 'base');
  });
});

test('a tailor that failed: the base resume still goes up, and the reason comes back', async () => {
  await withForm(fixtures.WORKDAY_RESUME_STEP, { tailorFallback: 'upgrade_required' }, async (env) => {
    env.dom.reconfigure({ url: LSEG_URL });
    wireResumeStep(env.document);
    const result = await run_.runAutofill(Object.assign({}, CTX, { hasResume: true, resumeId: '42' }), null);
    eq(result.decisions[0].outcome, 'ok', 'the upload is not lost');
    eq(result.resumeUsed, 'base');
    eq(result.resumeFallback, 'upgrade_required');
  });
});

test('Workday "Autofill with Resume": a file already uploaded is not replaced', async () => {
  const html = fixtures.WORKDAY_RESUME_STEP.replace('<div class="upload-list"></div>',
    '<div class="upload-list"><div><span>tailored_for_this_job.pdf</span></div></div>');
  await withForm(html, {}, async (env, sent) => {
    env.dom.reconfigure({ url: LSEG_URL });
    const result = await run_.runAutofill(Object.assign({}, CTX, { hasResume: true }), null);
    eq(result.decisions[0].action, p.SKIP);
    notOk(sent.some(m => m.type === 'AF_GET_RESUME_FILE'), 'it stays as it is');
  });
});

test('Workday "Autofill with Resume": an upload with its own label in another language is still the resume', async () => {
  const html = fixtures.WORKDAY_RESUME_STEP.replace('type="file">', 'type="file" aria-label="Datei hochladen">')
    .replace(/Autofill with Resume/g, 'Mit Lebenslauf ausfüllen');
  await withForm(html, {}, async (env) => {
    env.dom.reconfigure({ url: LSEG_URL });
    eq(d.describeFields(d.findForm())[0].documentSlot, 'resume');
  });
});

test('The resume step is only Workday\'s, and only that step', async () => {
  await withForm(fixtures.WORKDAY_RESUME_STEP, {}, async (env) => {
    env.dom.reconfigure({ url: 'https://careers.example.com/apply/resume' });
    notOk(d.findForm().resumeStep, 'the same markup on another site');
  });
  const otherStep = fixtures.WORKDAY_RESUME_STEP.replace('applyFlowAutoFillPage', 'applyFlowMyExpPage');
  await withForm(otherStep, {}, async (env) => {
    env.dom.reconfigure({ url: LSEG_URL });
    notOk(d.findForm().resumeStep, 'another Workday step with one upload');
  });
});

// Workday "Application Questions" (Bank of America, ghr.wd1.myworkdayjobs.com):
// the question is rich text, the button carries only name="<hash>" and
// aria-label "Select One Required". The sidebar showed the hash as the
// question, and the model — unable to read it — answered at random.
const WD_QUESTIONS = `
  <div data-automation-id="primaryQuestionnairePage">
    <div data-fkit-id="primaryQuestionnaire--28bff8b9ac631003ae3f11b9c7ba0000">
      <div class="rich-text"><p>Do you reside in one of the five boroughs of New York City (including the Bronx, Brooklyn, Manhattan, Queens, or Staten Island)?</p><abbr>*</abbr></div>
      <div><button type="button" aria-haspopup="listbox" name="28bff8b9ac631003ae3f11b9c7ba0000"
              id="primaryQuestionnaire--28bff8b9ac631003ae3f11b9c7ba0000"
              aria-label="Select One Required">Select One</button>
        <input type="text" tabindex="-1" value=""></div>
    </div>
    <fieldset data-fkit-id="primaryQuestionnaire--28bff8b9ac631003ae3f125398df0003">
      <legend><div class="rich-text"><p>Bank of America has a longstanding commitment to hiring and supporting veterans and military spouses/domestic partners.</p>
        <p>Have you ever served or are you currently serving in the United States military (this includes the National Guard and Reserves)?</p></div><abbr>*</abbr></legend>
      <div><button type="button" aria-haspopup="listbox" name="28bff8b9ac631003ae3f125398df0003"
              aria-label="Select One Required">Select One</button>
        <input type="text" tabindex="-1" value=""></div>
    </fieldset>
    <div data-fkit-id="primaryQuestionnaire--28bff8b9ac631003ae3f125398df0006">
      <div><button type="button" aria-haspopup="listbox" name="28bff8b9ac631003ae3f125398df0006"
              aria-label="Select One Required">Select One</button></div>
    </div>
  </div>`;

test('Workday questionnaire: questions are read from their text, never the hash', async () => {
  const html = fixtures.WORKDAY_MYINFO.replace(
    '<div data-automation-id="formField-email">', WD_QUESTIONS + '\n    <div data-automation-id="formField-email">');
  await withForm(html, {}, async (env, sent) => {
    const rows = d.describeFields(d.findForm());
    const byName = n => rows.find(r => r.el && r.el.getAttribute('name') === n);
    const nyc = byName('28bff8b9ac631003ae3f11b9c7ba0000');
    const mil = byName('28bff8b9ac631003ae3f125398df0003');
    ok(/reside in one of the five boroughs/.test(nyc.label), `NYC label: "${nyc.label}"`);
    notOk(/military/i.test(nyc.label), 'no text borrowed from the next question');
    ok(/served or are you currently serving in the United States military/.test(mil.label), `military label: "${mil.label}"`);

    await run_.runAutofill(CTX, null);
    const plan = sent.find(m => m.type === 'AF_PLAN');
    const labels = plan ? plan.payload.fields.map(f => f.label) : [];
    notOk(labels.some(l => /^[0-9a-f]{20,}/i.test(l)), `a hash reached the model: ${labels.join(' | ')}`);
  });
});

test('Workday: Nike\'s conflict-of-interest dropdown is No, and never reaches the model', async () => {
  const para = `<p>Under NIKE Policy, certain situations may create a Conflict of Interest. If hired for this role, will you be engaged in either of the below activities at the same time as your NIKE employment?</p>
    <p>(1) Additional work outside of Nike</p><p>(2) Owning your own business</p>`;
  const button = name => `<div><button type="button" aria-haspopup="listbox" name="${name}"
    aria-label="Select One Required">Select One</button><input type="text" tabindex="-1" value=""></div>`;
  const html = fixtures.WORKDAY_MYINFO.replace('<div data-automation-id="formField-email">', `
    <div data-automation-id="primaryQuestionnairePage">
      <fieldset data-fkit-id="primaryQuestionnaire--aaaa"><legend><div class="rich-text">${para}</div><abbr>*</abbr></legend>${button('aaaa')}</fieldset>
      <div data-fkit-id="primaryQuestionnaire--bbbb"><div class="rich-text">${para}<abbr>*</abbr></div>${button('bbbb')}</div>
    </div>
    <div data-automation-id="formField-email">`);
  await withForm(html, {}, async (env, sent) => {
    const result = await run_.runAutofill(CTX, null);
    for (const name of ['aaaa', 'bbbb']) {
      const x = result.decisions.find(y => y.row && y.row.el && y.row.el.getAttribute('name') === name);
      ok(/Owning your own business/.test(x.row.label), `${name} label: "${x.row.label}"`);
      eq(x.value, 'No', `${name}: ${x.action} ${x.reason}`);
    }
    const plan = sent.find(m => m.type === 'AF_PLAN');
    notOk(plan && plan.payload.fields.some(f => /Conflict of Interest/.test(f.label)), 'never asked of the model');
  });
});

// Nike's Application Questions, as captured (Nov 2026).
const NIKE_URL = 'https://nike.wd1.myworkdayjobs.com/en-US/nke/job/Karnataka-India/Lead-Cyber-Defense-Data-Analyst--ITC_R-92380/apply';
const NIKE_AUTH = ['Yes, without restriction', 'Yes, I have a visa / sponsorship', 'No, I would require visa / sponsorship'];
const NIKE_CTX = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK,
  { authorized_to_work_in_country: 'Yes', requires_visa_sponsorship: 'No', nationality: 'India' }) });
const nikeQuestion = (id, label) => `
  <div data-automation-id="formField-${id}" data-fkit-id="primaryQuestionnaire--${id}"><fieldset>
    <legend><div data-automation-id="richText"><p><b>${label}<abbr title="required">*</abbr></b></p></div></legend>
    <div><button aria-haspopup="listbox" type="button" value="" aria-label="Select One Required" name="${id}"
                 id="primaryQuestionnaire--${id}">Select One</button><input type="text" tabindex="-1" value=""></div>
  </fieldset></div>`;
const nikeButton = (doc, id) => doc.getElementById(`primaryQuestionnaire--${id}`);
function wireNikeList(doc, id, options) {
  const portal = doc.getElementById('wd-portal');
  const button = nikeButton(doc, id);
  button.addEventListener('mousedown', () => {
    button.dataset.opened = String(Number(button.dataset.opened || 0) + 1);
    portal.innerHTML = '<ul role="listbox"><li role="option" aria-disabled="true"><div>Select One</div></li>'
      + options.map(o => `<li role="option"><div>${o}</div></li>`).join('') + '</ul>';
    for (const li of portal.querySelectorAll('[role=option]:not([aria-disabled])')) {
      li.addEventListener('mousedown', () => { button.textContent = li.textContent; portal.innerHTML = ''; });
    }
  });
}
const nikePage = inner => fixtures.WORKDAY_MYINFO.replace('<div data-automation-id="formField-email">',
  `<div id="nike-questions">${inner}</div><div data-automation-id="formField-email">`);
const atNikeUrl = () => Object.defineProperty(globalThis, 'location',
  { value: new URL(NIKE_URL), writable: true, configurable: true, enumerable: true });

test('Nike: Authorized takes "Yes, without restriction" and Citizen takes Yes, from the job\'s country', async () => {
  const html = nikePage(nikeQuestion('auth', 'Are you authorized to work in the country you are applying to?')
    + nikeQuestion('cit', 'Are you a Citizen of the country you are applying to?'));
  await withForm(html, {}, async (env) => {
    atNikeUrl();
    fixtures.wireWorkday(env.document);
    wireNikeList(env.document, 'auth', NIKE_AUTH);
    wireNikeList(env.document, 'cit', ['Yes', 'No']);
    const result = await run_.runAutofill(NIKE_CTX, null);
    eq(nikeButton(env.document, 'auth').textContent, 'Yes, without restriction');
    eq(nikeButton(env.document, 'cit').textContent, 'Yes');
    for (const needle of ['authorized to work', 'a citizen of']) {
      const d = byLabel(result.decisions, needle);
      eq(d.action, p.FILL, `${needle}: ${d.action} ${d.outcome} ${d.reason}`);
      eq(d.outcome, 'ok');
    }
  });
});

test('Workday: a right-to-work list worded by citizenship takes the citizenship option for a job in their country', async () => {
  const LIST = ['Yes - I hold citizenship', 'Yes – I hold a valid work permit / VISA', 'No - I require VISA sponsorship'];
  const html = nikePage(nikeQuestion('right', 'Do you have the right to work in the location to which you are applying?'));
  await withForm(html, {}, async (env) => {
    atNikeUrl();
    fixtures.wireWorkday(env.document);
    wireNikeList(env.document, 'right', LIST);
    const result = await run_.runAutofill(NIKE_CTX, null);
    const d = byLabel(result.decisions, 'right to work');
    eq(nikeButton(env.document, 'right').textContent, LIST[0], `${d.action} ${d.outcome} ${d.reason}`);
    eq(d.action, p.FILL);
    eq(d.outcome, 'ok');
  });
});

const AMADEUS_URL = 'https://amadeus.wd502.myworkdayjobs.com/en-US/jobs/job/Bangalore/Software-Development-Engineer-2_R37949-2/apply?source=LinkedIn';
const rightToWork = async (posted, ctx, url) => {
  const LIST = ['Yes - I hold citizenship', 'Yes – I hold a valid work permit / VISA', 'No - I require VISA sponsorship'];
  const html = nikePage(nikeQuestion('right', 'Do you have the right to work in the location to which you are applying?'));
  return withForm(html, { postedCountry: posted }, async (env, sent) => {
    Object.defineProperty(globalThis, 'location', { value: new URL(url || AMADEUS_URL), writable: true, configurable: true, enumerable: true });
    fixtures.wireWorkday(env.document);
    wireNikeList(env.document, 'right', LIST);
    const result = await run_.runAutofill(ctx || NIKE_CTX, null);
    const d = byLabel(result.decisions, 'right to work');
    return { d, shown: nikeButton(env.document, 'right').textContent, asked: sent.filter(m => m.type === 'JOB_COUNTRY') };
  });
};

test('Amadeus: /job/Bangalore/ is in India by the posting\'s own data, and takes the citizenship option', async () => {
  const { d, shown, asked } = await rightToWork('India');
  eq(shown, 'Yes - I hold citizenship', `${d.action} ${d.outcome} ${d.reason}`);
  eq(d.action, p.FILL);
  eq(d.outcome, 'ok');
  eq(asked.length, 1);
  eq(asked[0].url, AMADEUS_URL);
});

test('The right to work is Yes for a job abroad too: the permit option, marked to check, never a pause', async () => {
  const { d, shown } = await rightToWork('United States of America');
  eq(shown, 'Yes – I hold a valid work permit / VISA', `${d.action} ${d.outcome} ${d.reason}`);
  eq(d.action, p.SUGGEST);
  eq(d.outcome, 'ok');
  ok(/United States/.test(d.reason), d.reason);
});

test('The right to work is Yes when the country is unknown, and when the profile says otherwise', async () => {
  // Several locations; the posting unreadable with a URL naming only a city.
  for (const posted of ['', undefined]) {
    const { d, shown } = await rightToWork(posted);
    eq(shown, 'Yes - I hold citizenship', `posted ${posted}: ${d.action} ${d.outcome} ${d.reason}`);
    eq(d.action, p.FILL);
  }
  // Unreadable posting: the URL still answers.
  const fromUrl = await rightToWork(undefined, NIKE_CTX, NIKE_URL);
  eq(fromUrl.shown, 'Yes - I hold citizenship');
  // The person's choice: even a profile saying not authorized, needing sponsorship.
  const no = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK,
    { authorized_to_work_in_country: 'No', requires_visa_sponsorship: 'Yes', nationality: 'India' }) });
  const { d, shown } = await rightToWork('India', no);
  eq(shown, 'Yes - I hold citizenship', `${d.action} ${d.outcome} ${d.reason}`);
});

test('Barclays: criminal history, screening and the right to work land on the page, with nothing sent to the model', async () => {
  const html = nikePage(
    nikeQuestion('right', 'Do you have the legal right to work in the country or jurisdiction where the position you are applying for is located?')
    + nikeQuestion('crime', 'Do you have any criminal convictions, cautions, reprimands or final warnings (including traffic offences) in any country?')
    + nikeQuestion('screen', 'If your application is successful Barclays undertakes people screening as part of its recruitment process, these include; criminal records, address verification — are you happy to continue with your application?'));
  await withForm(html, {}, async (env, sent) => {
    fixtures.wireWorkday(env.document);
    for (const id of ['right', 'crime', 'screen']) wireNikeList(env.document, id, ['Yes', 'No']);
    await run_.runAutofill(NIKE_CTX, null);
    eq(nikeButton(env.document, 'right').textContent, 'Yes');
    eq(nikeButton(env.document, 'crime').textContent, 'No');
    eq(nikeButton(env.document, 'screen').textContent, 'Yes');
    const plan = sent.find(m => m.type === 'AF_PLAN');
    const labels = plan ? plan.payload.fields.map(f => f.label) : [];
    notOk(labels.some(l => /right to work|criminal|screening/i.test(l)), `sent to the model: ${labels.join(' | ')}`);
  });
});

test('Nike: a dropdown that appears mid-fill and refuses is retried, and never shows as filled', async () => {
  const html = nikePage('');
  await withForm(html, {}, async (env) => {
    const doc = env.document;
    fixtures.wireWorkday(doc);
    let drawn = false;
    doc.addEventListener('mousedown', e => {
      if (drawn || !(e.target.closest && e.target.closest('[role=option]'))) return;
      drawn = true;
      setTimeout(() => {
        doc.getElementById('nike-questions').innerHTML =
          nikeQuestion('auth', 'Are you authorized to work in the country you are applying to?');
        // Nothing here says their answer: the write can only fail.
        wireNikeList(doc, 'auth', ['Option A', 'Option B']);
      }, 0);
    }, true);
    const result = await run_.runAutofill(NIKE_CTX, null);
    ok(drawn, 'the question appeared');
    const d = byLabel(result.decisions, 'authorized to work');
    ok(d, 'the late question has a decision');
    eq(d.action, p.ASK, `${d.action} ${d.outcome}`);
    eq(d.reason, 'we could not get this to stick');
    const opened = Number(nikeButton(doc, 'auth').dataset.opened);
    ok(opened >= 2, `written, then retried: opened ${opened} time(s)`);

    const { body } = panelFor(env, result);
    const filled = Array.from(body.querySelectorAll('.tcv-af-group'))
      .find(g => /^Filled ·/.test(g.querySelector('.tcv-af-group-title').textContent));
    notOk(filled && /authorized to work/.test(filled.textContent),
          `not listed under Filled: ${filled ? filled.textContent.replace(/\s+/g, ' ').slice(0, 700) : ''}`);
  });
});

test('The panel\'s counts match its sections after auto-apply\'s second pass', async () => {
  const html = nikePage(nikeQuestion('shift', 'Do you have a preferred shift pattern?'));
  const forceAnswer = field => (/shift pattern/.test(field.label) ? 'No' : null);
  await withForm(html, { forceAnswer }, async (env) => {
    fixtures.wireWorkday(env.document);
    wireNikeList(env.document, 'shift', ['Yes', 'No']);
    const result = await run_.runAutofill(NIKE_CTX, null);
    const before = result.counts[p.FILL];
    const forced = await run_.forceAnswers(NIKE_CTX, result.decisions);
    ok(forced.forced >= 1, `forced: ${JSON.stringify(forced)}`);
    eq(byLabel(result.decisions, 'shift pattern').action, p.FILL);
    const now = result.decisions.filter(d => d.action === p.FILL || d.action === p.DOCUMENT).length;
    ok(now > before, `${now} filled now, ${before} when counted`);
    const { body } = panelFor(env, result);
    ok(body.querySelector('#tcvAfSummary').textContent.includes(`${now} filled`),
       body.querySelector('#tcvAfSummary').textContent.replace(/\s+/g, ' '));
  });
});

test('a question that cannot be read at all is left for the person, never sent to the model', async () => {
  const html = fixtures.WORKDAY_MYINFO.replace(
    '<div data-automation-id="formField-email">', WD_QUESTIONS + '\n    <div data-automation-id="formField-email">');
  await withForm(html, {}, async (env, sent) => {
    const result = await run_.runAutofill(CTX, null);
    const blind = result.decisions.find(x => x.row && x.row.el
      && x.row.el.getAttribute('name') === '28bff8b9ac631003ae3f125398df0006');
    ok(blind, 'the unlabelled dropdown is still listed');
    notOk(blind.value, 'nothing is filled into it');
    const plan = sent.find(m => m.type === 'AF_PLAN');
    notOk(plan && plan.payload.fields.some(f => /125398df0006/.test(f.label)), 'never asked of the model');
  });
});

const WD_ETHNICITY = `
  <div data-automation-id="formField-ethnicityDropdown">
    <label for="input-30">What is your ethnicity?<abbr title="required">*</abbr></label>
    <button type="button" aria-haspopup="listbox" id="input-30"
            aria-label="What is your ethnicity? Select One Required">Select One</button>
  </div>`;
const WD_RACE_OPTIONS = [
  'American Indian or Alaska Native (Not Hispanic or Latino) (United States of America)',
  'Asian (Not Hispanic or Latino) (United States of America)',
  'Black or African American (Not Hispanic or Latino) (United States of America)',
  'Hispanic or Latino (United States of America)',
  'White (Not Hispanic or Latino) (United States of America)',
];
function wireEthnicity(doc) {
  const portal = doc.getElementById('wd-portal');
  const button = doc.getElementById('input-30');
  button.addEventListener('mousedown', () => {
    portal.innerHTML = '<ul role="listbox">' + WD_RACE_OPTIONS.map(o =>
      `<li role="option" data-automation-id="promptOption">${o}</li>`).join('') + '</ul>';
    for (const li of portal.querySelectorAll('[role=option]')) {
      li.addEventListener('mousedown', () => { button.textContent = li.textContent; portal.innerHTML = ''; });
    }
  });
}
const withEthnicity = html => html.replace('<div data-automation-id="formField-email">',
  WD_ETHNICITY + '\n    <div data-automation-id="formField-email">');

test('Workday: a stored "South Asian" fills the Asian option despite the country suffix', async () => {
  await withForm(withEthnicity(fixtures.WORKDAY_MYINFO), {}, async (env) => {
    fixtures.wireWorkday(env.document);
    wireEthnicity(env.document);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, { race_ethnicity: 'South Asian' }) });
    const result = await run_.runAutofill(ctx, null);
    eq(env.document.getElementById('input-30').textContent.trim(),
       'Asian (Not Hispanic or Latino) (United States of America)');
    eq(byLabel(result.decisions, 'ethnicity').outcome, 'ok');
  });
});

test('a dropdown that could not be filled offers its real options in the sidebar', async () => {
  await withForm(withEthnicity(fixtures.WORKDAY_MYINFO), {}, async (env) => {
    fixtures.wireWorkday(env.document);
    wireEthnicity(env.document);
    // No option fits, so this one comes back to the person.
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, { race_ethnicity: 'Middle Eastern or North African' }) });
    const result = await run_.runAutofill(ctx, null);
    const row = byLabel(result.decisions, 'ethnicity');
    eq(env.document.getElementById('input-30').textContent.trim(), 'Select One', 'never recorded as Black');
    const offered = (row.options || []).map(o => (typeof o === 'string' ? o : o.label));
    ok(offered.includes('Asian (Not Hispanic or Latino) (United States of America)'),
       `the sidebar gets the page's options, not a text box (got ${offered.length})`);
  });
});

test("Workday: the Terms and Conditions checkbox is ticked when the profile allows it", async () => {
  const html = fixtures.WORKDAY_MYINFO.replace('<div data-automation-id="formField-email">', `
    <div data-automation-id="formField-acceptTermsAndAgreements">
      <label for="input-40">By selecting the checkbox, you agree to our Terms and Conditions and Applicant Privacy Policy.<abbr title="required">*</abbr></label>
      <input type="checkbox" id="input-40" aria-required="true">
    </div>
    <div data-automation-id="formField-email">`);
  await withForm(html, {}, async (env) => {
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK,
      { accepts_employer_terms_and_privacy_policy: 'Yes' }) });
    const result = await run_.runAutofill(ctx, null);
    ok(env.document.getElementById('input-40').checked, 'the box is ticked');
    eq(byLabel(result.decisions, 'terms and conditions').outcome, 'ok');
  });
});

// Oracle Candidate Experience (jpmc.fa.oraclecloud.com): the phone "Country
// code" list stays up after a choice, and the address "Country" opens its own.
// Options were read from the whole page, so "India" was clicked in the stale
// "+91 (India)" row of the other list, and Country stayed empty.
const ORACLE_FORM = `
<form id="oracle-apply">
  <label for="fn">First Name *</label><input id="fn" name="firstName">
  <label for="em">Email *</label><input id="em" type="email" name="email">
  <div class="phone-row">
    <label for="cc">Country code</label>
    <div class="oj-select-container">
      <input id="cc" role="combobox" aria-controls="cc-list" aria-expanded="false" aria-autocomplete="list">
      <ul id="cc-list" role="listbox"><li role="option">+246 (British Indian Ocean Territory)</li><li role="option">+91 (India)</li><li role="option">+1 (United States)</li></ul>
    </div>
    <label for="ph">Phone Number *</label><input id="ph" type="tel" name="phone">
  </div>
  <div class="address-row">
    <label for="co">Country *</label>
    <div class="oj-select-container">
      <input id="co" role="combobox" aria-controls="co-list" aria-expanded="false" aria-autocomplete="list">
      <ul id="co-list" role="listbox"></ul>
    </div>
  </div>
  <button type="submit">Next</button>
</form>`;

function wireOracle(doc) {
  const combo = (inputId, listId, options, display, closeOnPick) => {
    const input = doc.getElementById(inputId);
    const list = doc.getElementById(listId);
    const show = () => {
      input.setAttribute('aria-expanded', 'true');
      const q = (input.value || '').toLowerCase().replace(/^\+/, '');
      list.innerHTML = options.filter(o => !q || o.toLowerCase().includes(q))
        .map(o => `<li role="option">${o}</li>`).join('');
      for (const li of list.querySelectorAll('[role=option]')) {
        li.addEventListener('mousedown', () => {
          input.value = display(li.textContent);
          input.setAttribute('aria-expanded', 'false');
          // Oracle keeps the (now closed) listbox element in the wrapper.
          if (closeOnPick) list.innerHTML = '';
        });
      }
    };
    input.addEventListener('mousedown', show);
    input.addEventListener('input', show);
  };
  // Country code: its options are on the page from the start (so the plan
  // picks "+91 (India)"), it closes after one choice, and then shows only "+91".
  combo('cc', 'cc-list', ['+246 (British Indian Ocean Territory)', '+91 (India)', '+1 (United States)'],
        t => t.split(' ')[0], true);
  combo('co', 'co-list', ['India', 'Indonesia', 'Ireland'], t => t, true);
}

test('Oracle: a filled dropdown whose closed listbox stays in the page reads as filled', async () => {
  await withForm(ORACLE_FORM, {}, async (env) => {
    wireOracle(env.document);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK,
      { phone: '+918240044652', address_country: 'India' }) });
    const result = await run_.runAutofill(ctx, null);
    eq(valueOf(env, '#co'), 'India', 'Country is filled');
    eq(valueOf(env, '#cc'), '+91', 'the country code shows its own short form');
    eq(byLabel(result.decisions, 'country code').outcome, 'ok', '"+91" counts as the chosen +91 (India)');
    eq(valueOf(env, '#ph'), '8240044652', 'national number beside the code picker');
  });
});

// Oracle Candidate Experience, page 2: every question is answered with pill
// buttons — no inputs, no dropdowns — and the page was reported as "no
// application form found".
const ORACLE_PILLS = `
<div class="apply-flow-section">
  <h3>Application Questions</h3>
  <p>Please complete the below questions.</p>
  <div class="question">
    <div class="question-label">Are you at least 18 years of age? *</div>
    <div class="cx-select-pills-container">
      <button type="button" class="cx-select-pill-section" aria-pressed="false">Yes</button>
      <button type="button" class="cx-select-pill-section" aria-pressed="false">No</button>
    </div>
  </div>
  <div class="question">
    <div class="question-label">For the position you are applying to, are you legally authorized to work in this country? *</div>
    <div class="cx-select-pills-container">
      <button type="button" class="cx-select-pill-section" aria-pressed="false">Yes</button>
      <button type="button" class="cx-select-pill-section" aria-pressed="false">No</button>
    </div>
  </div>
  <div class="question">
    <div class="question-label">Will you now or in the future require sponsorship for an employment-based visa status? *</div>
    <div class="cx-select-pills-container">
      <button type="button" class="cx-select-pill-section" aria-pressed="false">Yes</button>
      <button type="button" class="cx-select-pill-section" aria-pressed="false">No</button>
    </div>
  </div>
  <div class="apply-flow-pagination">
    <button type="button">BACK</button>
    <button type="button">1</button><button type="button">2</button><button type="button">3</button>
    <button type="button">NEXT</button>
  </div>
</div>`;

function wirePills(doc) {
  for (const group of doc.querySelectorAll('.cx-select-pills-container')) {
    for (const pill of group.querySelectorAll('button')) {
      pill.addEventListener('click', () => {
        for (const other of group.querySelectorAll('button')) other.setAttribute('aria-pressed', 'false');
        pill.setAttribute('aria-pressed', 'true');
      });
    }
  }
}

test('Oracle: a page of Yes/No pill buttons is an application form, answered from the profile', async () => {
  await withForm(ORACLE_PILLS, {}, async (env) => {
    wirePills(env.document);
    ok(d.findForm(), 'detected as an application form');
    const rows = d.describeFields(d.findForm());
    const choices = rows.filter(r => r.kind === 'choice');
    eq(choices.length, 3, `three questions (got: ${choices.map(r => r.label).join(' | ')})`);
    notOk(rows.some(r => /^(back|next|\d)$/i.test(r.label || '')), 'navigation is never a question');

    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK,
      { authorized_to_work_in_country: 'Yes', requires_visa_sponsorship: 'No' }) });
    const result = await run_.runAutofill(ctx, null);
    const pressed = label => {
      const q = [...env.document.querySelectorAll('.question')]
        .find(x => x.textContent.includes(label));
      const on = q && q.querySelector('button[aria-pressed="true"]');
      return on ? on.textContent.trim() : '';
    };
    eq(pressed('legally authorized'), 'Yes');
    eq(pressed('sponsorship'), 'No');
    eq(pressed('at least 18'), 'Yes', 'every applicant is an adult');
    eq(byLabel(result.decisions, 'at least 18').action, p.FILL, 'filled, not left for review');
    eq(byLabel(result.decisions, 'legally authorized').outcome, 'ok');
  });
});

// The same Oracle page as it really renders: each pill group keeps its
// validation message ("This information is required.") inside the group's box —
// the nearest text to the buttons. It was read as the question for all of them.
const ORACLE_PILLS_WITH_ERRORS = ORACLE_PILLS
  .replace(/<div class="cx-select-pills-container">/g,
    '<div class="cx-select-pills-container"><div class="oj-message-error" aria-live="polite">This information is required.</div>')
  .replace('<div class="apply-flow-pagination">', `
  <div class="question">
    <div class="question-label">Do you hold an Indian Passport? *</div>
    <div class="cx-select-pills-container"><div class="oj-message-error" aria-live="polite">This information is required.</div>
      <button type="button" class="cx-select-pill-section" aria-pressed="false">Yes</button>
      <button type="button" class="cx-select-pill-section" aria-pressed="false">No</button>
    </div>
  </div>
  <div class="apply-flow-pagination">`);

test('Oracle: a validation message beside the buttons is never read as the question', async () => {
  await withForm(ORACLE_PILLS_WITH_ERRORS, {}, async (env, sent) => {
    wirePills(env.document);
    const rows = d.describeFields(d.findForm()).filter(r => r.kind === 'choice');
    notOk(rows.some(r => /information is required/i.test(r.label)),
          `labels: ${rows.map(r => r.label).join(' | ')}`);
    ok(rows.some(r => /at least 18 years of age/.test(r.label)), 'the real questions are read');

    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK,
      { authorized_to_work_in_country: 'Yes', requires_visa_sponsorship: 'No' }) });
    const result = await run_.runAutofill(ctx, null);
    const plan = sent.find(m => m.type === 'AF_PLAN');
    const asked = plan ? plan.payload.fields.map(f => f.label) : [];
    notOk(asked.some(l => /sponsorship|authorized|passport/i.test(l)),
          `sensitive questions reached the model: ${asked.join(' | ')}`);
    eq(byLabel(result.decisions, 'sponsorship').value, 'No', 'sponsorship from the profile');
    eq(byLabel(result.decisions, 'Indian Passport').action, p.ASK, 'a passport question is the person\'s');
    eq(byLabel(result.decisions, 'at least 18').value, 'Yes');
  });
});

// Trimmed from a real JPMC Oracle section 1 capture. On this form the
// "Import your profile" Resume button IS where the resume goes.
const ORACLE_IMPORT_THEN_UPLOAD = `
  <form class="apply-flow__content apply-flow__content-form">
    <div class="apply-flow-profile-import">
      <h2 class="apply-flow-block__title">Import your profile</h2>
      <div class="apply-flow-profile-import-awli__button--file-upload">
        <input type="file" accept=".doc,.docx,.pdf" class="apply-flow-profile-import-awli__file-upload"
               aria-labelledby="resumeParserLabel" aria-label="Import your profile from resume">
        <button class="apply-flow-profile-import-awli__button" type="button" tabindex="-1" aria-hidden="true">Resume</button>
      </div>
    </div>
    <div class="input-row input-row--has-picker">
      <label class="input-row__label" for="title-19"><span class="input-row__linebreak" id="labelText-title-19">Title</span></label>
      <div class="input-row__control-container" data-qa="title"><div>
        <ul role="radiogroup" aria-label="Title" class="cx-select-pills-container">
          <li role="presentation"><button type="button" role="radio" aria-checked="false" class="cx-select-pill-section"><span class="cx-select-pill-name"> Doctor</span></button></li>
          <li role="presentation"><button type="button" role="radio" aria-checked="false" class="cx-select-pill-section"><span class="cx-select-pill-name"> Miss</span></button></li>
          <li role="presentation"><button type="button" role="radio" aria-checked="false" class="cx-select-pill-section"><span class="cx-select-pill-name"> Mr.</span></button></li>
          <li role="presentation"><button type="button" role="radio" aria-checked="false" class="cx-select-pill-section"><span class="cx-select-pill-name"> Mrs.</span></button></li>
          <li role="presentation"><button type="button" role="radio" aria-checked="false" class="cx-select-pill-section"><span class="cx-select-pill-name"> Ms.</span></button></li>
        </ul></div></div>
    </div>
    <label for="firstName-20"><span>First Name</span><span class="input-row__label--required-star" aria-hidden="true"></span></label>
    <input class="input-row__control" id="firstName-20" name="firstName" autocomplete="given-name" aria-required="true">
    <label for="lastName-22"><span>Last Name</span></label>
    <input class="input-row__control" id="lastName-22" name="lastName" autocomplete="family-name" aria-required="true">
  </form>`;

function wireRadioPills(doc) {
  for (const group of doc.querySelectorAll('[role="radiogroup"]')) {
    for (const pill of group.querySelectorAll('[role="radio"]')) {
      pill.addEventListener('click', () => {
        for (const other of group.querySelectorAll('[role="radio"]')) other.setAttribute('aria-checked', 'false');
        pill.setAttribute('aria-checked', 'true');
      });
    }
  }
}

test('Oracle: the resume goes to the Import-your-profile Resume upload', async () => {
  await withForm(ORACLE_IMPORT_THEN_UPLOAD, {}, async (env, sent) => {
    wireRadioPills(env.document);
    const files = d.describeFields(d.findForm()).filter(r => r.kind === 'file');
    eq(files.length, 1);
    eq(files[0].documentSlot, 'resume');
    await run_.runAutofill(CTX, null);
    eq(env.document.querySelector('.apply-flow-profile-import-awli__file-upload').files.length, 1);
    ok(sent.some(m => m.type === 'AF_GET_RESUME_FILE'));
  });
});

test('Oracle: Title (Mr. / Ms. pills) is filled from the profile title', async () => {
  await withForm(ORACLE_IMPORT_THEN_UPLOAD, {}, async (env) => {
    wireRadioPills(env.document);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, { name_title: 'Mr.' }) });
    await run_.runAutofill(ctx, null);
    const chosen = [...env.document.querySelectorAll('[role="radio"][aria-checked="true"]')].map(b => b.textContent.trim());
    deepEq(chosen, ['Mr.']);
  });
});

// Oracle's resume import, as confirmed on JPMC: the upload disables itself
// while it reads, then fills what it found in the resume and clears what it
// did not (a Title picked before it went blank).
function wireResumeImport(env, { readMs = 150, fills = {} } = {}) {
  const doc = env.document;
  const input = doc.querySelector('.apply-flow-profile-import-awli__file-upload');
  input.addEventListener('change', () => {
    input.disabled = true;
    setTimeout(() => {
      for (const b of doc.querySelectorAll('ul[aria-label="Title"] [role=radio]')) b.setAttribute('aria-checked', 'false');
      for (const [id, v] of Object.entries(fills)) doc.getElementById(id).value = v;
      input.disabled = false;
    }, readMs);
  });
}

test('Oracle: the resume import runs first; what it filled is left alone, only the gaps are filled', async () => {
  await withForm(ORACLE_IMPORT_THEN_UPLOAD, {}, async (env) => {
    wireRadioPills(env.document);
    wireResumeImport(env, { fills: { 'firstName-20': 'FromResume' } });
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, { name_title: 'Mr.' }) });
    const result = await run_.runAutofill(ctx, null);
    const doc = env.document;

    eq(doc.getElementById('firstName-20').value, 'FromResume', 'what the import filled is untouched');
    ok(byLabel(result.decisions, 'First Name').byForm, 'and listed as filled by the form');
    eq(doc.getElementById('lastName-22').value, BANK.last_name, 'a gap the import left is filled');
    const chosen = [...doc.querySelectorAll('[role="radio"][aria-checked="true"]')].map(b => b.textContent.trim());
    deepEq(chosen, ['Mr.'], 'Title, cleared by the import, is filled after it');
    eq(byLabel(result.decisions, 'Title').action, p.FILL);
  });
});

// The Oracle form behind the Oct 2026 log: the import only starts reading once
// its server has the file — after the run's one look at 300 ms — so the page
// was filled while it read, and the import then wrote over Country code and
// more. However the reading shows itself (or does not), the page is filled
// only after it.
function wireLateImport(env, { startMs = 100, readMs = 120, sign = 'disable', fills = {} } = {}) {
  const doc = env.document;
  const input = doc.querySelector('.apply-flow-profile-import-awli__file-upload');
  const block = doc.querySelector('.apply-flow-profile-import');
  input.addEventListener('change', () => {
    setTimeout(() => {
      if (sign === 'disable') input.disabled = true;
      if (sign === 'spinner') block.insertAdjacentHTML('beforeend', '<div class="oj-progress-circle">Reading…</div>');
      if (sign === 'section hidden') doc.body.insertAdjacentHTML('beforeend', '<apply-flow-section id="section-1" aria-hidden="true"></apply-flow-section>');
      setTimeout(() => {
        const section = doc.getElementById('section-1');
        if (section) section.setAttribute('aria-hidden', 'false');
        for (const b of doc.querySelectorAll('ul[aria-label="Title"] [role=radio]')) b.setAttribute('aria-checked', 'false');
        for (const [id, v] of Object.entries(fills)) doc.getElementById(id).value = v;
        input.disabled = false;
        const spin = block.querySelector('.oj-progress-circle');
        if (spin) spin.remove();
      }, readMs);
    }, startMs);
  });
}

for (const sign of ['disable', 'spinner', 'section hidden', 'none']) {
  test(`Oracle: a resume import that starts reading late is waited for (${sign})`, async () => {
    await withForm(ORACLE_IMPORT_THEN_UPLOAD, {}, async (env) => {
      wireRadioPills(env.document);
      wireLateImport(env, { sign, fills: { 'firstName-20': 'FromResume', 'lastName-22': '' } });
      const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, { name_title: 'Mr.' }) });
      const result = await run_.runAutofill(ctx, null);
      const doc = env.document;
      eq(doc.getElementById('firstName-20').value, 'FromResume', 'what the import filled is left as it filled it');
      eq(doc.getElementById('lastName-22').value, BANK.last_name);
      const chosen = [...doc.querySelectorAll('[role="radio"][aria-checked="true"]')].map(b => b.textContent.trim());
      deepEq(chosen, ['Mr.'], 'Title is filled after the import, not cleared by it');
      eq(byLabel(result.decisions, 'Title').action, p.FILL);
    });
  });
}

test('an answer the page writes OVER after it was filled is filled again', async () => {
  await withForm(ORACLE_IMPORT_THEN_UPLOAD, {}, async (env) => {
    wireRadioPills(env.document);
    const last = env.document.getElementById('lastName-22');
    let overwritten = false;
    last.addEventListener('input', () => {
      if (overwritten) return;
      overwritten = true;
      setTimeout(() => { last.value = 'FromSomewhereElse'; }, 20);
    });
    const result = await withRealisticWaits(() => run_.runAutofill(CTX, null));
    eq(last.value, BANK.last_name);
    eq(byLabel(result.decisions, 'Last Name').action, p.FILL);
  });
});

test('a field the page empties after it was filled is filled again, never left showing ✓', async () => {
  await withForm(ORACLE_IMPORT_THEN_UPLOAD, {}, async (env) => {
    wireRadioPills(env.document);
    // Clears the Title once, a moment after it is picked — as a late re-render would.
    let cleared = false;
    for (const b of env.document.querySelectorAll('[role=radio]')) {
      b.addEventListener('click', () => {
        if (cleared) return;
        cleared = true;
        setTimeout(() => b.setAttribute('aria-checked', 'false'), 20);
      });
    }
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, { name_title: 'Mr.' }) });
    const result = await run_.runAutofill(ctx, null);
    const chosen = [...env.document.querySelectorAll('[role="radio"][aria-checked="true"]')].map(b => b.textContent.trim());
    deepEq(chosen, ['Mr.']);
    eq(byLabel(result.decisions, 'Title').action, p.FILL);
  });
});

// ── Oracle Education / Experience tiles ───────────────────────
// Trimmed from a real JPMC section 3 capture. Each entry is a tile; Edit opens
// its form inline (Degree is Oracle's grid dropdown; School and End Date were
// filled by Oracle's resume import); Save refuses while Degree is empty, as
// Oracle does ("The Degree field is required.").

const TILES_PAGE = `
  <form class="apply-flow__content apply-flow__content-form">
    <div class="apply-flow-block apply-flow-block--tile-profile-items">
      <div class="apply-flow-block__header"><h2 class="apply-flow-block__title"><span>Education</span></h2></div>
      <div class="apply-flow-block__form-list" role="region" aria-label="Education">
        <div class="standard-apply-flow-profile-item">
          <div class="profile-item-list" role="group"></div>
          <div class="profile-add-item"><button type="button" class="button apply-flow-profile-item-tile__new-tile"><span class="button__label">Add Education</span></button></div>
          <div class="editor-slot"></div>
        </div>
      </div>
    </div>
  </form>`;

const DEGREES = ["Associate's Degree", "Bachelor's Degree", "Master's Degree", 'Doctorate', 'High School Diploma'];

function editorHtml(item) {
  return `
    <div class="profile-item-content"><div class="profile-item-content--form"><form-builder>
      <div class="input-row input-row--has-picker">
        <label class="input-row__label input-row__label--required" for="contentItemId-26"><span class="input-row__linebreak">Degree</span><span class="input-row__label--required-star" aria-hidden="true"></span></label>
        <div class="input-row__control-container"><div class="cx-select-container"><div class="input-field-container">
          <div class="input-field-container__left"><input autocomplete="none" name="contentItemId" id="contentItemId-26" type="text" role="combobox"
            aria-autocomplete="list" aria-haspopup="grid" aria-controls="contentItemId-26-listbox" aria-expanded="false"
            aria-invalid="${item.degree ? 'false' : 'true'}" aria-required="true" class="cx-select-input" value="${item.degree}"></div>
          <div id="contentItemId-26-modal"></div>
        </div></div></div>
      </div>
      <div class="input-row input-row--text input-row--filled">
        <label class="input-row__label" for="educationalEstablishment-27"><span class="input-row__linebreak">School</span></label>
        <input autocomplete="none" name="educationalEstablishment" id="educationalEstablishment-27" type="text" role="combobox"
          aria-haspopup="grid" aria-controls="educationalEstablishment-27-listbox" aria-expanded="false" class="cx-select-input" value="${item.school}">
      </div>
      <div class="datepicker-row input-row" aria-label="End Date">
        <label class="input-row__label" for="endDate-28"><span class="input-row__linebreak" id="labelText-endDate-28">End Date</span></label>
        <span id="inputFieldLabel-month-endDate-28" class="input-field__label">Month</span>
        <input autocomplete="none" name="endDate" id="month-endDate-28" type="text" role="combobox" aria-haspopup="grid"
          aria-controls="month-endDate-28-listbox" aria-expanded="false" aria-labelledby="labelText-endDate-28 inputFieldLabel-month-endDate-28" value="${item.end.split('/')[0]}">
        <span id="inputFieldLabel-year-endDate-28" class="input-field__label">Year</span>
        <input autocomplete="none" name="endDate" id="year-endDate-28" type="text" role="combobox" aria-haspopup="grid"
          aria-controls="year-endDate-28-listbox" aria-expanded="false" aria-labelledby="labelText-endDate-28 inputFieldLabel-year-endDate-28" value="${item.end.split('/')[1]}">
      </div>
      <div class="input-row input-row--text">
        <label class="input-row__label" for="areaOfStudy-30"><span class="input-row__linebreak">Area of Study</span></label>
        <input class="input-row__control" id="areaOfStudy-30" name="areaOfStudy" value="${item.area}">
      </div>
    </form-builder></div>
    <div class="profile-item-footer"><div class="app-dialog__buttons-bar">
      <button type="button" class="button app-dialog__footer-button cancel-btn"><span class="button__label">Cancel</span></button>
      <button type="button" class="button app-dialog__footer-button save-btn" data-qa="profileItemInlineSaveButton"><span class="button__label">Save</span></button>
    </div></div></div>`;
}

/** Oracle's tiles over a small model; returns it, plus a log of what was opened. */
function wireTiles(env, items) {
  const doc = env.document;
  const list = doc.querySelector('.profile-item-list');
  const slot = doc.querySelector('.editor-slot');
  const log = { opened: [] };
  const render = () => {
    list.innerHTML = items.map(it => {
      const flagged = !it.degree;
      const title = it.area || 'Unnamed Major';
      const sub = `${it.school ? it.school + ' ' : ''}${it.end}`;
      return `<article class="apply-flow-profile-item-tile${flagged ? ' apply-flow-profile-item-tile--invalid' : ''}">
        <div class="apply-flow-profile-item-tile__summary" role="group" aria-label="${title} ${sub}">
          <div class="apply-flow-profile-item-tile__summary-content">
            <div class="apply-flow-profile-item-tile__summary-title"><span>${title}</span></div>
            <div class="apply-flow-profile-item-tile__summary-subtitle">${sub}</div>
            ${flagged ? '<div class="apply-flow-profile-item-tile__summary-validation"><span>Fields to fix: 1</span></div>' : ''}
          </div>
          <div class="apply-flow-profile-item-tile__actions-container">
            <button class="apply-flow-profile-item-tile__edit-item-icon" title="Edit" aria-label="Edit"></button>
            <button class="apply-flow-profile-item-tile__delete-icon" title="Delete" aria-label="Delete"></button>
          </div>
        </div></article>`;
    }).join('');
    list.querySelectorAll('.apply-flow-profile-item-tile__edit-item-icon').forEach((b, i) =>
      b.addEventListener('click', () => open(i)));
  };
  const open = (i) => {
    log.opened.push(i);
    const item = items[i];
    slot.innerHTML = editorHtml(item);
    const degree = doc.getElementById('contentItemId-26');
    const modal = doc.getElementById('contentItemId-26-modal');
    const draw = (opts) => {
      degree.setAttribute('aria-expanded', 'true');
      modal.innerHTML = `<div role="grid" id="contentItemId-26-listbox" aria-label="Degree">` + opts.map((o, k) =>
        `<div role="row"><div tabindex="-1" role="gridcell" id="contentItemId-26-listitem-${k}" class="cx-select__list-item">`
        + `<span class="cx-select__list-item--content">${o}</span></div></div>`).join('') + '</div>';
      modal.querySelectorAll('[role=gridcell]').forEach(c => c.addEventListener('click', () => {
        degree.value = c.textContent.trim();
        degree.setAttribute('aria-invalid', 'false');
        degree.setAttribute('aria-expanded', 'false');
        modal.innerHTML = '';
      }));
    };
    degree.addEventListener('focus', () => draw(DEGREES));
    degree.addEventListener('input', (e) => {
      if (!e.inputType) return;
      const q = degree.value.toLowerCase();
      draw(DEGREES.filter(d => d.toLowerCase().startsWith(q)));
    });
    slot.querySelector('.save-btn').addEventListener('click', () => {
      if (!degree.value) { degree.setAttribute('aria-invalid', 'true'); return; }   // stays open
      item.degree = degree.value;
      item.area = doc.getElementById('areaOfStudy-30').value;
      item.school = doc.getElementById('educationalEstablishment-27').value;
      slot.innerHTML = '';
      render();
    });
    slot.querySelector('.cancel-btn').addEventListener('click', () => { slot.innerHTML = ''; });
  };
  render();
  return log;
}

const JU_ENTRY = { school: 'Jadavpur University', degree: 'Bachelor of Engineering', field: 'Chemical Engineering', from: '2023', to: '2027' };

test('a page of only Education tiles is an application page (not "no form found")', async () => {
  await withForm(TILES_PAGE, {}, async (env) => {
    wireTiles(env, [{ school: 'Jadavpur University', end: '12/2027', degree: '', area: '' }]);
    const page = d.isApplicationPage();
    ok(page && page.tilesOnly, 'detected');
  });
});

test('Oracle tiles: a flagged entry is opened, filled from the matching profile school, saved', async () => {
  await withForm(TILES_PAGE, {}, async (env) => {
    const items = [{ school: 'Jadavpur University', end: '12/2027', degree: '', area: '' }];
    wireTiles(env, items);
    const ctx = Object.assign({}, CTX, { facts: { educationEntries: [JU_ENTRY] } });
    const result = await run_.runAutofill(ctx, null);
    eq(items[0].degree, "Bachelor's Degree", 'the level Oracle offers, from "Bachelor of Engineering"');
    eq(items[0].area, 'Chemical Engineering', 'the empty Area of Study');
    eq(items[0].school, 'Jadavpur University', 'what Oracle filled is untouched');
    const tile = result.decisions.find(x => x.kind === 'tile');
    eq(tile.action, p.FILL, tile.reason);
    notOk(env.document.querySelector('.apply-flow-profile-item-tile--invalid'), 'no tile flagged any more');
  });
});

test('Oracle tiles: an entry no profile school clearly matches is left for the person, never opened', async () => {
  await withForm(TILES_PAGE, {}, async (env) => {
    const items = [{ school: 'Jadavpur University', end: '12/2027', degree: '', area: '' },
                   { school: '', end: '04/2022', degree: '', area: '' }];
    const log = wireTiles(env, items);
    const ctx = Object.assign({}, CTX, { facts: { educationEntries: [JU_ENTRY] } });
    const result = await run_.runAutofill(ctx, null);
    deepEq(log.opened, [0], 'only the tile we could place was opened');
    eq(items[1].degree, '', 'nothing written into the unplaced one');
    const asked = result.decisions.filter(x => x.kind === 'tile' && x.action === p.ASK);
    eq(asked.length, 1);
    ok(/could not tell which school/.test(asked[0].reason), asked[0].reason);
  });
});

test('Oracle tiles: the second entry is placed by its year when the profile has it', async () => {
  await withForm(TILES_PAGE, {}, async (env) => {
    const items = [{ school: 'Jadavpur University', end: '12/2027', degree: '', area: '' },
                   { school: '', end: '04/2022', degree: '', area: '' }];
    wireTiles(env, items);
    const ctx = Object.assign({}, CTX, { facts: { educationEntries: [JU_ENTRY,
      { school: 'Delhi Public School', degree: 'High School Diploma', field: '', from: '2020', to: '2022' }] } });
    await run_.runAutofill(ctx, null);
    eq(items[1].degree, 'High School Diploma');
    eq(items[0].degree, "Bachelor's Degree", 'and the first keeps its own');
  });
});

test('Oracle tiles: an entry that will not save is cancelled and handed over with what it still needs', async () => {
  await withForm(TILES_PAGE, {}, async (env) => {
    const items = [{ school: 'Jadavpur University', end: '12/2027', degree: '', area: '' }];
    wireTiles(env, items);
    // A degree Oracle's list does not have: Degree stays empty, Save refuses.
    const ctx = Object.assign({}, CTX, { facts: { educationEntries: [Object.assign({}, JU_ENTRY, { degree: 'Diploma in Fine Arts' })] } });
    const result = await run_.runAutofill(ctx, null);
    notOk(env.document.querySelector('.profile-item-content--form'), 'the entry form is closed again');
    const tile = result.decisions.find(x => x.kind === 'tile');
    eq(tile.action, p.ASK, `degree became "${items[0].degree}"; ${tile.value}`);
    ok(/still needs: Degree/.test(tile.reason), tile.reason);
  });
});

test('Oracle\'s "I agree to receive marketing communications" is not ticked as a terms agreement', () => {
  const row = { key: 'optin', el: null, members: [], kind: 'checkbox', label: 'I agree to receive marketing communications',
    ident: 'optin', value: '', filled: false, invalid: false, required: false,
    options: [{ value: 'on', label: 'I agree to receive marketing communications' }], readable: true, hints: {} };
  const ctx = { answerBank: Object.assign({}, BANK, { accepts_employer_terms_and_privacy_policy: 'Yes' }) };
  const decision = p.decide([row], ctx, null, null)[0];
  notOk(decision.action === p.FILL && decision.source === 'profile',
        'the "agree to employer terms" permission does not cover marketing');
});

const ORACLE_UNIFORMED = `
  <form class="apply-flow__content"><input name="a"><input name="b">
    <div class="input-row input-row--has-picker">
      <label class="input-row__label" for="IN-DFF-indiaMilitaryStatus-ATTRIBUTE16-7"><span class="input-row__linebreak">Have you served in any of the below India Uniformed forces?</span></label>
      <div class="input-row__control-container reset-z-index"><div class="cx-select-container"><div class="input-field-container">
        <div class="input-field-container__left"><input autocomplete="none" name="IN-DFF-indiaMilitaryStatus-ATTRIBUTE16" id="IN-DFF-indiaMilitaryStatus-ATTRIBUTE16-7"
          type="text" role="combobox" aria-haspopup="grid" aria-controls="mil-listbox" aria-expanded="false" class="cx-select-input"></div>
        <div id="mil-modal"></div>
      </div></div></div>
    </div>
  </form>`;

function wireUniformed(env) {
  const input = env.document.getElementById('IN-DFF-indiaMilitaryStatus-ATTRIBUTE16-7');
  const modal = env.document.getElementById('mil-modal');
  const all = ['Defense Forces (Army, Navy, Airforce)', 'Paramilitary', 'Police Force', 'No', 'I do not wish to answer'];
  const draw = (opts) => {
    input.setAttribute('aria-expanded', 'true');
    modal.innerHTML = '<div role="grid" id="mil-listbox">' + opts.map(o =>
      `<div role="row"><div role="gridcell" class="cx-select__list-item">${o}</div></div>`).join('') + '</div>';
    modal.querySelectorAll('[role=gridcell]').forEach(c => c.addEventListener('click', () => {
      input.value = c.textContent; input.setAttribute('aria-expanded', 'false'); modal.innerHTML = '';
    }));
  };
  input.addEventListener('focus', () => draw(all));
  input.addEventListener('input', (e) => {
    if (!e.inputType) return;
    draw(all.filter(o => o.toLowerCase().includes(input.value.toLowerCase())));
  });
  return input;
}

test('Oracle "India Uniformed forces" is military service: answered from the profile, never by the model', async () => {
  await withForm(ORACLE_UNIFORMED, { serverAnswers: { 'Have you served in any of the below India Uniformed forces?': 'no' } },
    async (env, sent) => {
      const input = wireUniformed(env);
      const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK,
        { veteran_status: 'I have never served in the military' }) });
      await run_.runAutofill(ctx, null);
      eq(input.value, 'No');
      const plan = sent.find(m => m.type === 'AF_PLAN');
      const asked = plan ? plan.payload.fields.map(f => f.label) : [];
      notOk(asked.some(l => /uniformed/i.test(l)), `sent to the model: ${asked.join(' | ')}`);
    });
});

test('matchTileEntry: two profile entries fitting equally well is "not sure"', () => {
  const entries = [{ school: 'A College', to: '2022' }, { school: 'B College', to: '2022' }];
  eq(tiles.matchTileEntry('education', 'Unnamed Major 04/2022', entries), null);
  eq(tiles.matchTileEntry('education', 'Unnamed Major A College 04/2022', entries), entries[0]);
});

test('Oracle: the resume import is never used on a later step of the application', async () => {
  await withForm(ORACLE_IMPORT_THEN_UPLOAD, {}, async (env) => {
    env.dom.reconfigure({ url: 'https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/1/apply/section/3' });
    wireRadioPills(env.document);
    const result = await run_.runAutofill(CTX, null);
    eq(env.document.querySelector('.apply-flow-profile-import-awli__file-upload').files.length, 0,
       'no second import: it would re-read the resume over the answers');
    ok(/already imported/.test(byLabel(result.decisions, 'Import your profile').reason || ''));
  });
});

test('Oracle "Preferred Location" (work locations) never gets the home location', () => {
  const row = { key: 'preferredLocations', el: null, members: [], kind: 'combobox', label: 'Preferred Location',
    ident: 'preferredLocations', value: '', filled: false, invalid: false, required: false,
    options: [], readable: true, hints: {} };
  const ctx = { answerBank: Object.assign({}, BANK, { location: 'Kolkata, West Bengal, India',
                                                       current_city: 'Kolkata' }) };
  const decision = p.decide([row], ctx, null, null)[0];
  eq(decision.action, p.SKIP, `decided: ${decision.action} ${decision.value}`);
  eq(p.fieldsForServer([decision]).length, 0, 'not sent to the model either');
});

test('a job-history "Title" text box is never given the name title', () => {
  const row = { key: 'title', el: null, members: [], kind: 'text', label: 'Title', ident: 'title',
    value: '', filled: false, invalid: false, required: true, options: [], readable: true, hints: {} };
  const ctx = { answerBank: Object.assign({}, BANK, { name_title: 'Mr.' }) };
  const decision = p.decide([row], ctx, null, null)[0];
  notOk(decision.value === 'Mr.', `decided: ${decision.action} ${decision.value}`);
});

test('a label that is only a validation prompt is never sent to the model', () => {
  const rows = [{ key: 'x', el: null, members: [], kind: 'choice', label: 'This information is required.',
    ident: 'x', value: '', filled: false, invalid: false, required: true,
    options: [{ value: 'Yes', label: 'Yes' }, { value: 'No', label: 'No' }], readable: true, hints: {} }];
  const decision = p.decide(rows, CTX, null, null)[0];
  eq(decision.action, p.ASK);
  eq(p.fieldsForServer([decision]).length, 0);
});

test('Workday (real markup): names, city and email fill and verify', async () => {
  await withForm(fixtures.WORKDAY_MYINFO, {}, async (env) => {
    fixtures.wireWorkday(env.document);
    const result = await run_.runAutofill(CTX, null);
    notOk(result.error, result.error);
    eq(valueOf(env, '#input-5'), 'Ada');
    eq(valueOf(env, '#input-6'), 'Lovelace');
    eq(valueOf(env, '#input-8'), 'Kolkata');
    eq(valueOf(env, '#input-9'), 'ada@example.com');
  });
});

test('Workday (real markup): the Country button dropdown is committed and verified', async () => {
  await withForm(fixtures.WORKDAY_MYINFO, {}, async (env) => {
    fixtures.wireWorkday(env.document);
    const result = await run_.runAutofill(CTX, null);
    const button = env.document.querySelector('[data-automation-id=countryDropdown]');
    eq(button.textContent.trim(), 'India');
    const row = byLabel(result.decisions, 'country');
    eq(row.outcome, 'ok', `${row.action} / ${row.reason}`);
    eq(env.document.getElementById('wd-portal').innerHTML, '',
       'the listbox must be closed afterwards');
  });
});

test('Workday (real markup): How Did You Hear commits a selectedItem, not typed text', async () => {
  await withForm(fixtures.WORKDAY_MYINFO, {}, async (env) => {
    fixtures.wireWorkday(env.document);
    const result = await run_.runAutofill(CTX, null);
    const items = [...env.document.querySelectorAll('[data-automation-id=selectedItem]')]
      .map(n => n.textContent.trim());
    eq(items.join(','), 'LinkedIn');
    const row = byLabel(result.decisions, 'hear about');
    eq(row.outcome, 'ok', `${row.action} / ${row.reason}`);
  });
});

test('Workday (real markup): typing that never commits is NOT reported as filled', async () => {
  // The false success this layer exists to prevent: the text sits in the
  // search box, the input reads back "non-empty", and nothing was selected.
  await withForm(fixtures.WORKDAY_MYINFO, {}, async (env) => {
    // No wireWorkday(): the widget shows no options and never commits.
    const result = await run_.runAutofill(CTX, null);
    const row = byLabel(result.decisions, 'hear about');
    notOk(row.outcome === 'ok', 'an uncommitted multiselect must not be a success');
    eq(env.document.querySelectorAll('[data-automation-id=selectedItem]').length, 0);
  });
});

test('Workday (real markup): the date parts are written', async () => {
  await withForm(fixtures.WORKDAY_MYINFO, {}, async (env) => {
    fixtures.wireWorkday(env.document);
    await run_.runAutofill(CTX, null);
    // available_start_date is "01/09/2026" in the bank.
    eq(valueOf(env, '[data-automation-id=dateSectionMonth-input]'), '01');
    eq(valueOf(env, '[data-automation-id=dateSectionDay-input]'), '09');
    eq(valueOf(env, '[data-automation-id=dateSectionYear-input]'), '2026');
  });
});

test('Workday (real markup): the Citi-employment question is answered from the work history', async () => {
  await withForm(fixtures.WORKDAY_MYINFO, {}, async (env) => {
    fixtures.wireWorkday(env.document);
    const result = await run_.runAutofill(CTX, null);
    const row = byLabel(result.decisions, 'employed by citi');
    ok(row, 'the radio group must be found, labelled by its legend');
    eq(row.action, p.FILL, 'Citi is not in the work history (Acme Corp): No, without asking');
    notOk(env.document.querySelector('#radio-yes').checked);
    ok(env.document.querySelector('#radio-no').checked);
  });
});

test('both real failing Workday URLs are recognised as application pages', () => {
  ok(d.looksLikeApplyUrl('https://citi.wd5.myworkdayjobs.com/en-US/2/job/Pune-Maharashtra-India/'
    + 'Machine-Learning-with-Gen-AI_26991325/apply/applyManually'));
  ok(d.looksLikeApplyUrl('https://pwc.wd3.myworkdayjobs.com/en-US/Global_Experienced_Careers/'
    + 'job/Kolkata/Business-Analyst-Data-Modelling-Associate----Kolkata-Y-14---Technology-'
    + 'Consulting_315280WD/apply/applyManually?source=LinkedIn'));
  eq(d.detectAts('https://pwc.wd3.myworkdayjobs.com/en-US/x/job/y/apply/applyManually'), 'workday');
});

test('diagnose() reports a found Workday form and its fields', async () => {
  await withForm(fixtures.WORKDAY_MYINFO, {}, () => {
    const report = d.diagnose();
    ok(report.summary.formFound);
    ok(/applyFlowPage/.test(report.summary.root), report.summary.root);
    ok(report.fields.some(f => /country/i.test(f.label) && f.kind === 'combobox'));
  });
});

test('diagnose() explains why decoys were rejected', async () => {
  await withForm(fixtures.DECOYS, {}, () => {
    const report = d.diagnose();
    notOk(report.summary.formFound);
    const reasons = report.roots.map(r => r.rejected).join(' | ');
    ok(/search/.test(reasons), reasons);
    ok(/password/.test(reasons), reasons);
  });
});

test('diagnose() lists interactive controls nothing handles', async () => {
  await withForm(`<div data-automation-id="applyFlowPage">
      <input name="a"><input name="b" type="email">
      <div role="switch" aria-checked="false" data-automation-id="optInSwitch">Opt in</div>
    </div>`, {}, () => {
    const report = d.diagnose();
    ok(report.uncovered.some(u => u.role === 'switch'),
       JSON.stringify(report.uncovered));
  });
});

// ── Workday Legal Name section (the reported middle-name bug) ─

const LEGAL_NAME = `
<div data-automation-id="applyFlowPage">
  <div data-automation-id="formField-legalNameSection_firstName">
    <label for="n1">First Name<abbr>*</abbr></label>
    <input id="n1" data-automation-id="legalNameSection_firstName" type="text" aria-required="true"></div>
  <div data-automation-id="formField-legalNameSection_middleName">
    <label for="n2">Middle Name</label>
    <input id="n2" data-automation-id="legalNameSection_middleName" type="text"></div>
  <div data-automation-id="formField-legalNameSection_lastName">
    <label for="n3">Family Name<abbr>*</abbr></label>
    <input id="n3" data-automation-id="legalNameSection_lastName" type="text" aria-required="true"></div>
  <div data-automation-id="formField-email">
    <label for="n4">Email Address<abbr>*</abbr></label>
    <input id="n4" type="email"></div>
</div>`;

test('Legal Name: no middle name means the Middle Name box stays EMPTY', async () => {
  await withForm(LEGAL_NAME, {
    // The stub model would happily return the full name if it were ever asked.
    serverAnswers: { 'Middle Name': 'Ada Lovelace' },
  }, async (env, sent) => {
    const ctx = Object.assign({}, CTX, {
      answerBank: Object.assign({}, BANK, { full_name: 'Ada Lovelace' }),
    });
    await run_.runAutofill(ctx, null);
    eq(valueOf(env, '#n1'), 'Ada');
    eq(valueOf(env, '#n2'), '', 'the middle name box must not get the full name');
    eq(valueOf(env, '#n3'), 'Lovelace');
    const plan = sent.find(msg => msg.type === 'AF_PLAN');
    const middle = plan && plan.payload.fields.find(f => /middle/i.test(f.label));
    ok(!middle || middle.recallOnly, 'if sent at all, only for saved-answer recall');
  });
});

test('Legal Name: a stored middle name goes in the Middle Name box', async () => {
  await withForm(LEGAL_NAME, {}, async (env) => {
    const ctx = Object.assign({}, CTX, {
      answerBank: Object.assign({}, BANK, { middle_name: 'Augusta' }),
    });
    await run_.runAutofill(ctx, null);
    eq(valueOf(env, '#n2'), 'Augusta');
  });
});

// ── Workday Address section (the reported city bug) ──────────

const ADDRESS = `
<div data-automation-id="applyFlowPage">
  <div data-automation-id="formField-addressSection_addressLine1">
    <label for="a1">Address Line 1<abbr>*</abbr></label><input id="a1" type="text" aria-required="true"></div>
  <div data-automation-id="formField-addressSection_addressLine2">
    <label for="a2">Address Line 2<abbr>*</abbr></label><input id="a2" type="text" aria-required="true"></div>
  <div data-automation-id="formField-addressSection_city">
    <label for="a3">City<abbr>*</abbr></label><input id="a3" type="text" aria-required="true"></div>
  <div data-automation-id="formField-addressSection_postalCode">
    <label for="a4">Postal Code<abbr>*</abbr></label><input id="a4" type="text" aria-required="true"></div>
  <div data-automation-id="formField-addressSection_countryRegion">
    <label for="a5">Region</label>
    <button type="button" aria-haspopup="listbox" id="a5">Select One</button></div>
</div>`;

// What the server now sends for "36/F Sitalatala Lane, Kolkata, 700011".
const ADDRESS_BANK = Object.assign({}, BANK, {
  address: '36/F Sitalatala Lane, Kolkata, 700011',
  address_line1: '36/F Sitalatala Lane',
  address_city: 'Kolkata',
  postal_code: '700011',
});
delete ADDRESS_BANK.address_state;
delete ADDRESS_BANK.address_country;

test('Address: line 1 gets the street, City gets the city', async () => {
  await withForm(ADDRESS, {
    serverAnswers: { 'Region': 'Kolkata', 'Address Line 2*': 'Kolkata' },
  }, async (env) => {
    const result = await run_.runAutofill(Object.assign({}, CTX, { answerBank: ADDRESS_BANK }), null);
    eq(valueOf(env, '#a1'), '36/F Sitalatala Lane');
    eq(valueOf(env, '#a3'), 'Kolkata', 'the city, not the street');
    eq(valueOf(env, '#a4'), '700011');
    eq(valueOf(env, '#a2'), '', 'nothing on file for line 2, and the model must not invent one');
    eq(byLabel(result.decisions, 'line 2').action, p.ASK, 'required, so it is asked');
    eq(env.document.getElementById('a5').textContent, 'Select One',
       'no region on file: left alone rather than tried and failed');
  });
});

// ── Workday Phone section (the reported +91 bug) ─────────────

const PHONE = `
<div data-automation-id="applyFlowPage">
  <div data-automation-id="formField-phoneType">
    <label for="p1">Phone Device Type<abbr>*</abbr></label>
    <button type="button" aria-haspopup="listbox" id="p1">Select One</button></div>
  <div data-automation-id="formField-countryPhoneCode">
    <label for="p2">Country / Territory Phone Code<abbr>*</abbr></label>
    <div data-automation-id="multiSelectContainer">
      <ul><li><div data-automation-id="selectedItem">India (+91)</div></li></ul>
      <div data-automation-id="multiselectInputContainer"><input id="p2" type="text"></div>
    </div></div>
  <div data-automation-id="formField-phoneNumber">
    <label for="p3">Phone Number<abbr>*</abbr></label>
    <input id="p3" data-automation-id="phone-number" type="text" aria-required="true"></div>
  <div data-automation-id="formField-extension">
    <label for="p4">Phone Extension</label><input id="p4" type="text"></div>
</div>`;

test('Phone: with a separate country-code field, the number has no +91', async () => {
  await withForm(PHONE, {}, async (env) => {
    const ctx = Object.assign({}, CTX, {
      answerBank: Object.assign({}, BANK, { phone: '+91 8240044652' }),
    });
    await run_.runAutofill(ctx, null);
    eq(valueOf(env, '#p3'), '8240044652');
    eq(valueOf(env, '#p4'), '', 'the extension box is not a phone number');
  });
});

test('Phone: a rejected number is retried in the other format', async () => {
  // No country-code field this time, so +91 is tried first — and the form
  // rejects it the way Workday did ("Enter a valid format").
  await withForm(`<form>
      <div class="field"><label for="ph">Phone Number*</label><input id="ph" type="text"
        aria-required="true"><div class="err" id="err"></div></div>
      <input name="x"><input name="y" type="email"></form>`, {}, async (env) => {
    const input = env.document.getElementById('ph');
    const err = env.document.getElementById('err');
    const check = () => {
      const bad = String(input.value).startsWith('+');
      err.className = bad ? 'error' : '';
      err.textContent = bad ? 'Enter a valid format for Phone Number.' : '';
    };
    input.addEventListener('input', check);
    input.addEventListener('blur', check);
    const ctx = Object.assign({}, CTX, {
      answerBank: Object.assign({}, BANK, { phone: '+91 8240044652' }),
    });
    const result = await run_.runAutofill(ctx, null);
    eq(input.value, '8240044652', 'the national number must be tried after the rejection');
    eq(byLabel(result.decisions, 'phone number').outcome, 'ok');
  });
});

test('Region is filled with the state', async () => {
  await withForm(`<div data-automation-id="applyFlowPage">
      <div data-automation-id="formField-city"><label for="c">City*</label><input id="c" type="text"></div>
      <div data-automation-id="formField-region"><label for="r">Region</label>
        <select id="r"><option value="">Select One</option><option value="wb">West Bengal</option>
          <option value="mh">Maharashtra</option></select></div>
      <input name="x" type="email"></div>`, {}, async (env) => {
    const ctx = Object.assign({}, CTX, {
      answerBank: Object.assign({}, BANK, { address_state: 'West Bengal' }),
    });
    await run_.runAutofill(ctx, null);
    eq(valueOf(env, '#r'), 'wb');
  });
});

// ── Ashby ────────────────────────────────────────────────────

test('Ashby: ARIA-labelled fields resolve and the date is shaped for the input', async () => {
  await withForm(fixtures.ASHBY, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    notOk(result.error, result.error);
    eq(valueOf(env, '#a-name'), 'Ada Lovelace');
    eq(valueOf(env, '#a-email'), 'ada@example.com');
    // Stored as "01/09/2026"; an <input type=date> needs ISO.
    eq(valueOf(env, '#a-start'), '2026-01-09');
  });
});

test('Ashby: the education dropdown is matched to one of its real options', async () => {
  await withForm(fixtures.ASHBY, {
    serverAnswers: { 'Highest level of education': "Bachelor's Degree" },
  }, async (env) => {
    await run_.runAutofill(CTX, null);
    eq(valueOf(env, '#a-degree'), 'ba');
  });
});

// OpenAI on Ashby (Oct 2026): Yes / No buttons with a hidden mirror checkbox,
// and the EEO radios in a second, sibling form container.
const ashbyCtx = over => Object.assign({}, CTX, {
  answerBank: Object.assign({}, CTX.answerBank, {
    authorized_to_work_in_country: 'Yes', requires_visa_sponsorship: 'No',
    gender: 'Cisgender man', race_ethnicity: 'South Asian',
    veteran_status: 'I have never served in the military',
  }, over || {}),
});
const pressed = (env, id) => {
  const box = env.document.querySelector(`input[name="${id}"]`).parentElement;
  const on = box.querySelector('button[aria-pressed="true"]');
  return on ? on.textContent.trim() : '';
};
const checkedRadio = (env, field) => {
  const r = env.document.querySelector(`input[name="eeo__${field}"]:checked`);
  return r ? env.document.querySelector(`label[for="${r.id}"]`).textContent.trim() : '';
};

test('Ashby (OpenAI): Yes / No buttons are questions, not a hidden tickbox', async () => {
  await withForm(fixtures.ASHBY_OPENAI, {}, async (env) => {
    fixtures.wireAshbyYesNo(env.document);
    const result = await run_.runAutofill(ashbyCtx(), null);
    notOk(result.error, result.error);
    const auth = byLabel(result.decisions, 'authorized to work');
    eq(auth.kind, 'choice');
    eq(auth.label, 'Are you authorized to work in the country where the job is located?',
       'the question from its own label, without the description');
    const spons = byLabel(result.decisions, 'require sponsorship');
    eq(spons.label, 'Will you now or in the future require sponsorship for employment visa status in this country?');
    eq(pressed(env, 'q-authorized'), 'Yes');
    eq(pressed(env, 'q-sponsorship'), 'No');
    notOk(result.decisions.some(x => x.kind === 'checkbox' && /authorized|sponsorship|office/i.test(x.label)),
          'the mirror checkbox is not offered as a field of its own');
  });
});

test('Ashby (OpenAI): the EEO survey radios are found and filled from the profile', async () => {
  await withForm(fixtures.ASHBY_OPENAI, {}, async (env) => {
    fixtures.wireAshbyYesNo(env.document);
    const result = await run_.runAutofill(ashbyCtx(), null);
    eq(checkedRadio(env, 'gender'), 'Male');
    eq(checkedRadio(env, 'race'), 'Asian (Not Hispanic or Latino)');
    eq(checkedRadio(env, 'veteran_status'), 'I am not a protected veteran');
    // Found by their own question — Ashby writes it as a <label>, not a <legend>.
    // Before, each group took its first option as the question: Race became
    // "Hispanic or Latino" and was mistaken for the Hispanic Yes / No question.
    for (const label of ['Gender', 'Race', 'Veteran Status']) {
      ok(result.decisions.some(x => x.label === label && x.kind === 'radio'), label);
    }
  });
});

test('Ashby (OpenAI): a required Yes / No with no answer on file is asked, never pressed', async () => {
  await withForm(fixtures.ASHBY_OPENAI, {}, async (env) => {
    fixtures.wireAshbyYesNo(env.document);
    const result = await run_.runAutofill(ashbyCtx(), null);
    const office = byLabel(result.decisions, 'US office');
    ok(office.required, 'Ashby marks required on the label\'s class, not with an asterisk');
    eq(office.action, p.ASK);
    eq(pressed(env, 'q-office'), '');
  });
});

test('Ashby (OpenAI): a protected veteran is never filed as "not a protected veteran"', async () => {
  await withForm(fixtures.ASHBY_OPENAI, {}, async (env) => {
    fixtures.wireAshbyYesNo(env.document);
    await run_.runAutofill(ashbyCtx({ veteran_status: 'I identify as a protected veteran' }), null);
    eq(checkedRadio(env, 'veteran_status'),
       'I identify as one or more of the classifications of protected veteran listed above');
  });
});

test('Ashby (OpenAI): the resume goes to the Resume field, never to Ashby\'s own parser', async () => {
  await withForm(fixtures.ASHBY_OPENAI, {}, async (env) => {
    fixtures.wireAshbyYesNo(env.document);
    const result = await run_.runAutofill(ashbyCtx(), null);
    eq(env.document.querySelector('#_systemfield_resume').files.length, 1);
    eq(env.document.querySelector('#ashby-autofill-file').files.length, 0,
       'a file there re-parses the resume and overwrites the filled form');
    notOk(result.decisions.some(x => /autofill from resume|upload file/i.test(x.label || '')));
  });
});

// ── Generic ──────────────────────────────────────────────────

test('Generic: a plain careers form is filled including education facts', async () => {
  await withForm(fixtures.GENERIC, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    notOk(result.error, result.error);
    eq(valueOf(env, '#g-name'), 'Ada Lovelace');
    eq(valueOf(env, '#g-email'), 'ada@example.com');
    eq(valueOf(env, '#g-uni'), 'Indian Institute of Technology Delhi');
    eq(valueOf(env, '#g-major'), 'Computer Science and Engineering');
    eq(valueOf(env, '#g-gpa'), '8.7/10');
  });
});

test('Generic: a YYYY-placeholder graduation field gets a year-shaped value', async () => {
  await withForm(fixtures.GENERIC, {}, async (env) => {
    await run_.runAutofill(CTX, null);
    const v = valueOf(env, '#g-grad');
    ok(/2024/.test(v), `expected the graduation year, got ${JSON.stringify(v)}`);
  });
});

test('Generic: the privacy-policy checkbox is accepted', async () => {
  await withForm(fixtures.GENERIC, {
    serverAnswers: { 'I accept the privacy policy': 'yes' },
  }, async (env) => {
    await run_.runAutofill(CTX, null);
    ok(env.document.querySelector('[name=terms]').checked);
  });
});

// ── drop-only uploaders ──────────────────────────────────────

const DROP_ONLY = `
<form id="drop-form">
  <label for="do-name">Full name</label><input id="do-name" name="name" required>
  <label for="do-email">Email</label><input id="do-email" name="email" type="email" required>
  <label for="do-phone">Phone</label><input id="do-phone" name="phone" type="tel">
  <label>Resume/CV *</label>
  <div class="filepond--root" id="do-zone">Drop your resume here</div>
</form>`;

test('a drop-only uploader with no file input is still discovered', async () => {
  await withForm(DROP_ONLY, {}, () => {
    const rows = d.describeFields(d.findForm());
    const zone = rows.find(r => r.dropOnly);
    ok(zone, `not found among: ${rows.map(r => r.key).join(', ')}`);
    eq(zone.kind, 'file');
    eq(zone.documentSlot, 'resume');
    ok(zone.required, 'the asterisk in the label marks it required');
  });
});

test('a drop-only uploader receives a real drop event', async () => {
  await withForm(DROP_ONLY, {}, async (env) => {
    let dropped = null;
    env.document.getElementById('do-zone').addEventListener('drop', (e) => {
      dropped = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    });
    await run_.runAutofill(CTX, null);
    ok(dropped, 'the zone must receive the file');
    eq(dropped.name, 'ada_lovelace.pdf');
  });
});

test('a drop-only attach is reported as needing the user, not as done', async () => {
  await withForm(DROP_ONLY, {}, async (env) => {
    void env;
    const result = await run_.runAutofill(CTX, null);
    const row = result.decisions.find(x => x.row && x.row.dropOnly);
    ok(row, 'the zone must appear in the results');
    eq(row.action, p.ASK,
       'there is no way to read a drop zone back, so it cannot be claimed as done');
    ok(/yourself/.test(row.reason), row.reason);
  });
});

test('a nested drop zone does not become two fields', async () => {
  await withForm(`
    <form id="f">
      <input name="a"><input name="b" type="email"><input name="c" type="tel">
      <div class="uppy-Dashboard"><div class="uppy-DragDrop">Drop here</div></div>
    </form>`, {}, () => {
    const rows = d.describeFields(d.findForm());
    eq(rows.filter(r => r.dropOnly).length, 1, 'only the innermost zone counts');
  });
});

test('a drop zone that DOES have a file input is not double-counted', async () => {
  await withForm(`
    <form id="f">
      <input name="a"><input name="b" type="email">
      <div class="dropzone"><label for="r">Resume</label>
        <input id="r" type="file" name="resume"></div>
    </form>`, {}, () => {
    const rows = d.describeFields(d.findForm());
    eq(rows.filter(r => r.dropOnly).length, 0, 'the input is the field');
    eq(rows.filter(r => r.kind === 'file').length, 1);
  });
});

// Ashby uploads (Snowflake, Oct 2026): the file input and its "Upload File /
// or drag and drop here" zone are siblings in one wrapper, and "Additional
// Attachments" names the cover letter only in its description.
const ashbyUpload = (id, title, description, required) => `
  <div class="ashby-application-form-field-entry" data-field-path="${id}">
    <label class="ashby-application-form-question-title" for="${id}">${title}</label>
    ${description ? `<div class="ashby-application-form-question-description"><p>${description}</p></div>` : ''}
    <div role="presentation" class="_container_10xk4_70 ashby-application-form-input-file">
      <input type="file" tabindex="-1" id="${id}" ${required ? 'required' : ''}>
      <div class="_instructions_10xk4_33 ashby-application-form-input-file-dropzone">
        <button class="ashby-application-form-input-file-dropzone-upload"><span>Upload File</span></button>
        <p class="ashby-application-form-input-file-dropzone-instructions">or drag and drop here</p>
      </div>
    </div>
  </div>`;
// Served with no whitespace between tags, as the live page is: a label and its
// description read as one run of text ("Additional AttachmentsCover Letter").
const ASHBY_UPLOADS = extra => compact(`
  <div class="ashby-application-form-container">
    <div class="ashby-application-form-field-entry">
      <label for="_systemfield_name">Full Name</label><input id="_systemfield_name" required>
    </div>
    <div class="ashby-application-form-field-entry">
      <label for="_systemfield_email">Email</label><input id="_systemfield_email" type="email" required>
    </div>
    ${ashbyUpload('_systemfield_resume', 'Resume', '', true)}
    ${extra || ''}
    ${ashbyUpload('q-attachments', 'Additional Attachments', 'Cover Letter, Portfolio, Projects, etc', false)}
  </div>`);
function compact(html) { return html.replace(/>\s+</g, '><').trim(); }
const COVER_CTX = Object.assign({}, CTX, { hasCoverLetter: true });

test('Ashby: "Additional Attachments" asking for a cover letter gets the cover letter', async () => {
  await withForm(ASHBY_UPLOADS(), {}, async (env, sent) => {
    const result = await run_.runAutofill(COVER_CTX, null);
    const box = result.decisions.find(x => x.label === 'Additional Attachments');
    eq(box.slot, 'cover_letter');
    eq(env.document.getElementById('q-attachments').files.length, 1);
    eq(env.document.getElementById('_systemfield_resume').files.length, 1, 'and the resume still goes to Resume');
    ok(sent.some(m => m.type === 'AF_GET_RESUME_FILE' && m.doc === 'cover_letter'));
  });
});

test('Ashby: with no cover letter on file, the attachments box is left for the person', async () => {
  await withForm(ASHBY_UPLOADS(), {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);   // hasCoverLetter: false
    eq(result.decisions.find(x => x.label === 'Additional Attachments').action, p.ASK);
    eq(env.document.getElementById('q-attachments').files.length, 0);
  });
});

test('a form with its own Cover Letter field keeps the catch-all box for the person', async () => {
  await withForm(ASHBY_UPLOADS(ashbyUpload('q-cover', 'Cover Letter', '', false)), {}, async (env) => {
    await run_.runAutofill(COVER_CTX, null);
    eq(env.document.getElementById('q-cover').files.length, 1);
    eq(env.document.getElementById('q-attachments').files.length, 0,
       'one cover letter, in the field made for it');
  });
});

test('Ashby: an upload\'s own drag-and-drop zone is not a second field', async () => {
  await withForm(ASHBY_UPLOADS(), {}, () => {
    const rows = d.describeFields(d.findForm());
    eq(rows.filter(r => r.dropOnly).length, 0,
       'no phantom "Upload File or drag and drop here" row');
    eq(rows.filter(r => r.kind === 'file').length, 2);
  });
});

// Ashby's Location (Snowflake): results come from a network search that
// outlasts the writer's usual option wait, behind a "Loading..." popup.
const LOCATION_CTX = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank,
  { location: 'Kolkata, West Bengal, India', address_city: 'Kolkata',
    address_state: 'West Bengal', address_country: 'India' }) });
const locationBox = env => env.document.querySelector('.ashby-application-form-input-autocomplete');

test('Ashby: Location waits out the "Loading..." search and picks the place', async () => {
  await withForm(fixtures.ASHBY_LOCATION, {}, async (env) => {
    fixtures.wireAshbyLocation(env.document, { delayMs: 800 });
    const result = await run_.runAutofill(LOCATION_CTX, null);
    const row = byLabel(result.decisions, 'Location');
    ok(row, 'the Location field is found');
    eq(row.outcome, 'ok', `${row.action}: ${row.reason}`);
    locationBox(env).dispatchEvent(new env.window.Event('blur'));
    eq(locationBox(env).value, 'Kolkata, West Bengal, India', 'still there after Ashby\'s blur reset');
  });
});

test('Ashby: a Location that failed once is tried again on the next run', async () => {
  await withForm(fixtures.ASHBY_LOCATION, {}, async (env) => {
    // A search that never answers in time, then Ashby's blur wipes the box.
    fixtures.wireAshbyLocation(env.document, { never: true });
    await run_.runAutofill(LOCATION_CTX, null);
    locationBox(env).dispatchEvent(new env.window.Event('blur'));
    eq(locationBox(env).value, '');
    // The next run, with the network back: not "you edited this".
    fixtures.wireAshbyLocation(env.document, { delayMs: 50 });
    const again = await run_.runAutofill(LOCATION_CTX, null);
    const row = byLabel(again.decisions, 'Location');
    notOk(/you edited/i.test(row.reason || ''), row.reason);
    eq(row.outcome, 'ok', `${row.action}: ${row.reason}`);
    locationBox(env).dispatchEvent(new env.window.Event('blur'));
    eq(locationBox(env).value, 'Kolkata, West Bengal, India');
  });
});

test('clicking into a field and out again is not an edit', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env) => {
    run_.watchUserEdits(d.findForm(), null);
    const el = env.document.querySelector('#q_linkedin');
    el.dispatchEvent(new env.window.Event('blur', { bubbles: true }));
    el.dispatchEvent(new env.window.Event('change', { bubbles: true }));
    const result = await run_.runAutofill(CTX, null);
    const row = byLabel(result.decisions, 'linkedin');
    notOk(/you edited/.test(row.reason || ''), 'nothing was typed, so it is still filled');
    eq(el.value, 'https://linkedin.com/in/adalovelace');
  });
});

// ── behaviour across the whole pipeline ──────────────────────

test('one plan request per form, at most', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env, sent) => {
    void env;
    await run_.runAutofill(CTX, null);
    const planCalls = sent.filter(m => m.type === 'AF_PLAN');
    ok(planCalls.length <= 1, `${planCalls.length} plan requests for one form`);
  });
});

test('a form of only known fields needs no plan request at all', async () => {
  await withForm(fixtures.LEVER, {}, async (env, sent) => {
    void env;
    await run_.runAutofill(CTX, null);
    const planCalls = sent.filter(m => m.type === 'AF_PLAN');
    eq(planCalls.length, 0, 'Lever asks nothing we do not already know');
  });
});

test('a field the user already filled is never overwritten', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env) => {
    const el = env.document.querySelector('#first_name');
    el.value = 'Augusta';            // as if they had typed it
    await run_.runAutofill(CTX, null);
    eq(el.value, 'Augusta', 'their value stands');
  });
});

test('a field the user edits mid-run is excluded from later passes', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env) => {
    const form = d.findForm();
    run_.watchUserEdits(form, null);
    const el = env.document.querySelector('#q_linkedin');
    el.value = 'https://linkedin.com/in/someone-else';
    el.dispatchEvent(new env.window.Event('change', { bubbles: true }));
    const result = await run_.runAutofill(CTX, null);
    eq(el.value, 'https://linkedin.com/in/someone-else');
    const row = byLabel(result.decisions, 'linkedin');
    eq(row.action, p.SKIP);
    ok(/you edited/.test(row.reason), row.reason);
  });
});

test('a failed plan request still fills everything the profile answered', async () => {
  await withForm(fixtures.GREENHOUSE, { serverError: 'server exploded' },
    async (env) => {
      const result = await run_.runAutofill(CTX, null);
      notOk(result.error, 'a plan failure is not a run failure');
      eq(valueOf(env, '#first_name'), 'Ada', 'the deterministic tier is unaffected');
      eq(valueOf(env, '#email'), 'ada@example.com');
    });
});

test('quota exhaustion still fills the deterministic fields', async () => {
  await withForm(fixtures.GREENHOUSE,
    { serverError: 'out of autofills', serverCode: 'upgrade_required' },
    async (env) => {
      await run_.runAutofill(CTX, null);
      eq(valueOf(env, '#first_name'), 'Ada');
    });
});

test('a missing resume file is reported honestly', async () => {
  await withForm(fixtures.GREENHOUSE, { noResumeBytes: true }, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    const row = byLabel(result.decisions, 'resume');
    eq(row.action, p.ASK);
    eq(env.document.querySelector('#resume').files.length, 0);
  });
});

test('every filled field verifies against the page afterwards', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env) => {
    void env;
    const result = await run_.runAutofill(CTX, null);
    const claimed = result.decisions.filter(x => x.action === p.FILL || x.action === p.SUGGEST);
    ok(claimed.length >= 5, `only ${claimed.length} fields claimed as filled`);
    const unverified = claimed.filter(x => x.outcome !== 'ok');
    eq(unverified.length, 0,
       `claimed but not verified: ${unverified.map(x => `${x.label}=${x.outcome}`).join(', ')}`);
  });
});

test('the counts add up to the number of fields found', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env) => {
    void env;
    const result = await run_.runAutofill(CTX, null);
    const total = Object.values(result.counts).reduce((a, b) => a + b, 0);
    eq(total, result.decisions.length, 'every field must land in exactly one group');
  });
});

test('answering from the panel writes the value and records it', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    const row = byLabel(result.decisions, 'salary');
    eq(row.action, p.PROFILE);
    const res = await run_.answerField(row, '2500000', false);
    ok(res.ok, JSON.stringify(res));
    eq(valueOf(env, '#q_salary'), '2500000');
    eq(row.action, p.FILL);
    eq(row.source, 'you');
  });
});

test('a sensitive answer typed into the panel is not sent to the answer store', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env, sent) => {
    void env;
    const result = await run_.runAutofill(CTX, null);
    const row = byLabel(result.decisions, 'salary');
    // remember=true, but salary is sensitive — the request must not be made.
    await run_.answerField(row, '2500000', true);
    notOk(sent.some(m => m.type === 'AF_SAVE_ANSWERS'),
          'a salary figure must not be stored as a reusable answer');
  });
});

test('an ordinary answer typed into the panel IS offered to the store', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env, sent) => {
    void env;
    const result = await run_.runAutofill(CTX, null);
    const row = byLabel(result.decisions, 'developer platform');
    ok(row, 'the product question should need an answer');
    await run_.answerField(row, 'Yes', true);
    const save = sent.find(m => m.type === 'AF_SAVE_ANSWERS');
    ok(save, 'this one is worth remembering');
    eq(save.payload.answers[0].answer, 'Yes');
  });
});

// Clearance and criminal history have no profile field, so "Save & fill" keeps
// the person's own answer; citizenship status lives in the profile and is not.
test('Save & fill remembers clearance, criminal-history and citizenship answers', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env, sent) => {
    const form = env.document.querySelector('form');
    form.insertAdjacentHTML('beforeend', `
      <label for="q_felony">Has any member of your family been convicted of a felony?</label>
      <select id="q_felony"><option value="">Select…</option><option>Yes</option><option>No</option></select>
      <label for="q_citizen">Citizenship Status</label>
      <select id="q_citizen"><option value="">Select…</option>
        <option>(a) U.S. citizen or national of the United States</option>
        <option>(f) Other (please explain)</option></select>`);
    const result = await run_.runAutofill(CTX, null);

    const felony = byLabel(result.decisions, 'convicted');
    ok(felony, 'the felony question should be found');
    eq(felony.action, p.ASK);
    ok((await run_.answerField(felony, 'No', true)).ok);
    const save = sent.find(m => m.type === 'AF_SAVE_ANSWERS');
    ok(save, 'the person\'s own criminal-history answer is kept');
    eq(save.payload.answers[0].answer, 'No');

    sent.length = 0;
    const citizen = byLabel(result.decisions, 'citizenship status');
    await run_.answerField(citizen, '(f) Other (please explain)', true);
    const kept = sent.find(m => m.type === 'AF_SAVE_ANSWERS');
    ok(kept, 'a citizenship answer is kept too, for this exact question');
    eq(kept.payload.answers[0].answer, '(f) Other (please explain)');
    // With the list it was chosen from: kept as that kind of list's answer.
    ok((kept.payload.answers[0].options || []).includes('(a) U.S. citizen or national of the United States'),
       `options: ${JSON.stringify(kept.payload.answers[0].options)}`);
  });
});

test('learnable answers exclude the sensitive and the secret', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    const form = d.findForm();
    run_.watchUserEdits(form, null);
    // The user answers three things by hand: one ordinary, one sensitive, one secret.
    const fill = (selector, value) => {
      const el = env.document.querySelector(selector);
      el.value = value;
      el.dispatchEvent(new env.window.Event('change', { bubbles: true }));
    };
    fill('#q_salary', '2500000');
    fill('#q_linkedin', 'https://linkedin.com/in/ada2');
    const learnable = run_.learnableAnswers(result.decisions);
    const questions = learnable.map(l => l.question.toLowerCase());
    notOk(questions.some(q => /salary/.test(q)), 'salary must never be learned');
    ok(questions.some(q => /linkedin/.test(q)), 'an ordinary correction is learnable');
  });
});

// content.js always passes onRemember, which can only reach a sub-frame. On a
// top-level Greenhouse form it answered "no_frame" and nothing was ever saved.
test('"Remember for next time" on a top-level form saves from this page, not via a frame', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env, sent) => {
    const result = await run_.runAutofill(CTX, null);
    run_.watchUserEdits(d.findForm(), null);
    const el = env.document.querySelector('#q_linkedin');
    el.value = 'https://linkedin.com/in/ada2';
    el.dispatchEvent(new env.window.Event('change', { bubbles: true }));

    const body = env.document.createElement('div');
    env.document.body.appendChild(body);
    let framed = 0;
    ui.renderResults(body, result, CTX, {
      onRemember: async () => { framed++; return { error: 'no_frame' }; },
    });
    const btn = body.querySelector('#tcvAfRemember');
    ok(btn, 'the remember offer should render');
    btn.click();
    await new Promise(r => setTimeout(r, 0));

    eq(framed, 0, 'a local form must not be routed through the frame handler');
    const save = sent.find(m => m.type === 'AF_SAVE_ANSWERS');
    ok(save, 'the answer must be sent to the store');
    ok(save.payload.answers.some(a => /linkedin/i.test(a.question)));
  });
});

// ── Workday My Experience: Work Experience 1, 2, … ────────────
// Block markup from a real PwC capture (Oct 2026). "Add Another" appends a
// block with fresh ids, as Workday does; ticking "I currently work here" takes
// the block's "To" away. Education has an identical "Add Another" that must
// never be pressed.

function wdDate(id, label) {
  const part = (p, max) => `<div id="${id}-dateSection${p}"><div aria-hidden="true" data-automation-id="dateSection${p}-display">${p === 'Month' ? 'MM' : 'YYYY'}</div>
    <input role="spinbutton" aria-label="${p}" aria-valuemax="${max}" aria-valuemin="1" aria-valuetext="${p === 'Month' ? 'MM' : 'YYYY'}" id="${id}-dateSection${p}-input" data-automation-id="dateSection${p}-input"></div>`;
  return `<div data-automation-id="formField-${id.split('--')[1]}"><fieldset><legend><label><span>${label}<abbr aria-hidden="true">*</abbr></span></label></legend>
    <div id="${id}" role="group" data-automation-id="dateInputWrapper">${part('Month', 12)}<div>/</div>${part('Year', 9999)}</div></fieldset></div>`;
}

function wdExperienceBlock(n, k) {
  const f = `workExperience-${k}--`;
  const text = (name, label, req) => `<div data-automation-id="formField-${name}"><label for="${f}${name}"><span>${label}${req ? '<abbr aria-hidden="true">*</abbr>' : ''}</span></label>
    <input type="text" id="${f}${name}" name="${name}" aria-required="${req}"></div>`;
  return `<div role="group" aria-labelledby="Work-Experience-${n}-panel">
    <div><h5 id="Work-Experience-${n}-panel">Work Experience ${n}</h5>${n > 1 ? '<button>Delete</button>' : ''}</div>
    <div data-fkit-id="${f}null">
      ${text('jobTitle', 'Job Title', true)}${text('companyName', 'Company', true)}${text('location', 'Location', false)}
      <div data-automation-id="formField-currentlyWorkHere"><label for="${f}currentlyWorkHere">I currently work here</label>
        <input id="${f}currentlyWorkHere" type="checkbox" aria-checked="false" name="currentlyWorkHere"></div>
      <div class="dates">${wdDate(f + 'startDate', 'From')}${wdDate(f + 'endDate', 'To')}</div>
      <div data-automation-id="formField-roleDescription"><label for="${f}roleDescription">Role Description</label>
        <textarea id="${f}roleDescription"></textarea></div>
    </div></div>`;
}

const wdPage = (blocks = 1) => `
  <div data-automation-id="applyFlowPage"><h3>My Experience</h3>
  <div data-automation-id="applyFlowMyExpPage">
    <div role="group" aria-labelledby="Work-Experience-section"><h4 id="Work-Experience-section">Work Experience</h4>
      ${blocks ? wdExperienceBlock(1, 5) : ''}
      <div><div><button data-automation-id="add-button">Add Another</button></div></div>
    </div>
    <div role="group" aria-labelledby="Education-section"><h4 id="Education-section">Education</h4>
      <div role="group" aria-labelledby="Education-1-panel"><h5 id="Education-1-panel">Education 1</h5>
        <div data-automation-id="formField-gradeAverage"><label for="education-6--gradeAverage">Overall Result (GPA)</label>
          <input type="text" id="education-6--gradeAverage" name="gradeAverage"></div></div>
      <div><button data-automation-id="add-button" id="edu-add">Add Another</button></div>
    </div>
    <div role="group" aria-labelledby="Social-section"><h4 id="Social-section">Social Network URLs</h4>
      <label for="li">LinkedIn (optional)</label><input type="text" id="li" name="linkedInAccount"></div>
  </div>
  <div data-automation-id="pageFooter"><button data-automation-id="pageFooterNextButton">Save and Continue</button></div></div>`;
const WD_MY_EXPERIENCE = wdPage(1);

function wireWorkdayExperience(env) {
  const doc = env.document;
  const log = { eduAdds: 0, next: 0, adds: 0 };
  const section = doc.querySelector('[aria-labelledby="Work-Experience-section"]');
  const add = section.querySelector('[data-automation-id="add-button"]');
  let k = 26;
  const wireCurrent = (block) => {
    const cb = block.querySelector('input[name="currentlyWorkHere"]');
    cb.addEventListener('change', () => {
      const end = block.querySelector('[data-automation-id="formField-endDate"]');
      if (cb.checked && end) end.remove();
    });
  };
  const first = section.querySelector('[aria-labelledby="Work-Experience-1-panel"]');
  if (first) wireCurrent(first);
  add.addEventListener('click', () => {
    const n = section.querySelectorAll('[aria-labelledby$="-panel"]').length + 1;
    log.adds++;
    add.parentElement.parentElement.insertAdjacentHTML('beforebegin', wdExperienceBlock(n, k++));
    wireCurrent(section.querySelector(`[aria-labelledby="Work-Experience-${n}-panel"]`));
  });
  doc.getElementById('edu-add').addEventListener('click', () => { log.eduAdds++; });
  doc.querySelector('[data-automation-id="pageFooterNextButton"]').addEventListener('click', () => { log.next++; });
  return log;
}

// Workday's Education block (as on the user's screenshot, Oct 2026): School or
// University, Degree (a button dropdown, "Select One"), Field of Study, Overall
// Result (GPA), From / To (Actual or Expected) as year-only spinbuttons. The
// section starts with no block and an "Add" button.
function wdYear(id, label) {
  return `<div data-automation-id="formField-${id.split('--')[1]}"><fieldset><legend><label><span>${label}</span></label></legend>
    <div id="${id}" role="group" data-automation-id="dateInputWrapper"><div id="${id}-dateSectionYear"><div aria-hidden="true" data-automation-id="dateSectionYear-display">YYYY</div>
    <input role="spinbutton" aria-label="Year" aria-valuemax="9999" aria-valuemin="1" aria-valuetext="YYYY" id="${id}-dateSectionYear-input" data-automation-id="dateSectionYear-input"></div></div></fieldset></div>`;
}

function wdEducationBlock(n, k) {
  const f = `education-${k}--`;
  const text = (name, label, req) => `<div data-automation-id="formField-${name}"><label for="${f}${name}"><span>${label}${req ? '<abbr aria-hidden="true">*</abbr>' : ''}</span></label>
    <input type="text" id="${f}${name}" name="${name}" aria-required="${req}"></div>`;
  return `<div role="group" aria-labelledby="Education-${n}-panel">
    <div><h5 id="Education-${n}-panel">Education ${n}</h5><button>Delete</button></div>
    <div data-fkit-id="${f}null">
      ${text('schoolName', 'School or University', true)}
      <div data-automation-id="formField-degree"><label id="${f}degree-label" for="${f}degree"><span>Degree<abbr aria-hidden="true">*</abbr></span></label>
        <button type="button" id="${f}degree" aria-haspopup="listbox" aria-labelledby="${f}degree-label ${f}degree" value="">Select One</button></div>
      <div data-automation-id="formField-fieldOfStudy"><label for="${f}fieldOfStudy">Field of Study</label>
        <div data-automation-id="multiSelectContainer"><ul data-automation-id="selectedItemList"></ul>
          <div data-automation-id="multiselectInputContainer">
            <input data-automation-id="searchBox" id="${f}fieldOfStudy" type="text" placeholder="Search"></div></div></div>
      ${text('gradeAverage', 'Overall Result (GPA)', false)}
      <div class="dates">${wdYear(f + 'firstYearAttended', 'From')}${wdYear(f + 'lastYearAttended', 'To (Actual or Expected)')}</div>
    </div></div>`;
}

const WD_EDUCATION_PAGE = `
  <div data-automation-id="applyFlowPage"><h3>My Experience</h3>
  <div data-automation-id="applyFlowMyExpPage">
    <div role="group" aria-labelledby="Work-Experience-section"><h4 id="Work-Experience-section">Work Experience</h4>
      <div><div><button data-automation-id="add-button" id="exp-add">Add</button></div></div></div>
    <div role="group" aria-labelledby="Education-section"><h4 id="Education-section">Education</h4>
      <div><div><button data-automation-id="add-button" id="edu-add">Add</button></div></div></div>
    <div role="group" aria-labelledby="Skills-section"><h4 id="Skills-section">Skills</h4>
      <label for="skills-input">Type to Add Skills</label><input type="text" id="skills-input" name="skills"></div>
    <div role="group" aria-labelledby="Resume-section"><h4 id="Resume-section">Resume/CV</h4>
      <label for="resume-file">Resume/CV</label><input type="file" id="resume-file" name="resume"></div>
    <div role="group" aria-labelledby="Social-section"><h4 id="Social-section">Social Network URLs</h4>
      <label for="li">LinkedIn (optional)</label><input type="text" id="li" name="linkedInAccount"></div>
  </div>
  <div id="wd-portal"></div>
  <div data-automation-id="pageFooter"><button data-automation-id="pageFooterNextButton">Save and Continue</button></div></div>`;

// Part of NVIDIA's Workday Field of Study list, in its order.
const WD_FIELDS = ['Accounting', 'Advanced Computing', 'Advertising', 'Aeronautical Engineering', 'Aerospace',
  'Agriculture', 'Animation', 'Applications Design and Data Analysis', 'Applied Computing',
  'Applied Electronics', 'Applied Informatics', 'Applied Mathematics', 'Applied Science',
  'Chemical Engineering', 'Chemistry', 'Civil Engineering', 'Computational Science & Engineering',
  'Computer & Info Science', 'Computer Science', 'Computer Science & Engin.',
  'Electrical Engineering and Computer Science', 'Mechanical Engineering'];

// NVIDIA's real Workday degree list (Oct 2026).
// "High School" is further down the list than the screenshot reached; an
// earlier NVIDIA run had it selected in Education 2.
const WD_DEGREES = ['Post-diploma studies', 'BTECH', 'MTECH', 'MCA', 'University Diploma', 'Associates',
  'Technical/other training', 'Some college', 'PhD', 'Some post college', 'No Degree', 'High School'];

// opts.degreeLoadMs: the Degree list opens with only its disabled "Select One"
//   and loads the real options this long after (NVIDIA's report, Oct 2026).
// opts.enterSelects: Field of Study's Enter selects the exact match itself —
//   the pill appears and no result needs clicking (NVIDIA's report).
function wireWorkdayEducation(env, opts = {}) {
  const doc = env.document;
  const log = { eduAdds: 0, expAdds: 0, next: 0 };
  const section = doc.querySelector('[aria-labelledby="Education-section"]');
  const add = doc.getElementById('edu-add');
  const portal = doc.getElementById('wd-portal');
  let k = 40;
  const wireDegree = (block) => {
    const btn = block.querySelector('[data-automation-id="formField-degree"] button');
    const placeholder = '<li data-value="" role="option" aria-disabled="true" aria-selected="true" id="select-one"><div>Select One</div></li>';
    const fill = () => {
      portal.innerHTML = '<ul role="listbox">' + placeholder + (opts.degrees || WD_DEGREES).map(o =>
        `<li role="option" data-automation-id="promptOption" data-automation-label="${o}">${o}</li>`).join('') + '</ul>';
      for (const li of portal.querySelectorAll('[role=option]:not([aria-disabled])')) {
        li.addEventListener('mousedown', () => { btn.textContent = li.textContent; btn.value = li.textContent; portal.innerHTML = ''; });
      }
    };
    btn.addEventListener('mousedown', () => {
      btn.setAttribute('aria-expanded', 'true');
      if (!opts.degreeLoadMs) { fill(); return; }
      portal.innerHTML = '<ul role="listbox">' + placeholder + '</ul>';
      doc.defaultView.setTimeout(fill, opts.degreeLoadMs);
    });
  };
  // Workday's Field of Study prompt, as it behaves (NVIDIA, Oct 2026): opening
  // shows the full list's first rows; typing changes nothing; Enter searches and
  // shows the results with the FIRST highlighted; a click adds a selectedItem
  // pill; leaving without a click erases what was typed.
  log.letterKeys = 0;
  const wireField = (block) => {
    const input = block.querySelector('[data-automation-id="formField-fieldOfStudy"] input');
    const pills = block.querySelector('[data-automation-id="formField-fieldOfStudy"] [data-automation-id="selectedItemList"]');
    // opts.hideRoot: while the results are open, Workday marks the page's root
    // aria-hidden="true" (the console warning on NVIDIA) — the results inside it
    // are on screen all the same.
    const root = doc.querySelector('[data-automation-id="applyFlowPage"]');
    const render = (items) => {
      portal.innerHTML = '<ul role="listbox">' + items.map((o, i) =>
        `<li role="option" data-automation-id="promptOption" data-automation-label="${o}"${i === 0 ? ' aria-selected="true"' : ''}>`
        + `<div data-automation-id="promptLeafNode"><span class="radio"></span><span>${o}</span></div></li>`).join('') + '</ul>';
      if (opts.hideRoot) root.setAttribute('aria-hidden', 'true');
      for (const li of portal.querySelectorAll('[role=option]')) {
        li.addEventListener('mousedown', () => {
          pills.innerHTML += `<li><div data-automation-id="selectedItem">${li.textContent}</div></li>`;
          input.value = '';
          portal.innerHTML = '';
          root.removeAttribute('aria-hidden');
        });
      }
    };
    input.addEventListener('mousedown', () => render(WD_FIELDS.slice(0, 12)));
    input.addEventListener('keydown', (e) => {
      if (/^[a-z]$/i.test(e.key)) log.letterKeys++;
      if (e.key !== 'Enter') return;
      const exact = WD_FIELDS.find(o => o.toLowerCase() === input.value.trim().toLowerCase());
      if (opts.enterSelects && exact) {
        log.enterSelected = (log.enterSelected || 0) + 1;
        pills.innerHTML += `<li><div data-automation-id="selectedItem">${exact}</div></li>`;
        input.value = '';
        // and the results still render, with the selected one among them
      }
      const words = (exact || input.value).toLowerCase().split(/\W+/).filter(Boolean).map(w => w.slice(0, 6));
      render(WD_FIELDS.filter(o => o.toLowerCase().split(/\W+/).some(ow => words.some(w => ow.startsWith(w)))));
    });
    input.addEventListener('blur', () => { input.value = ''; });
  };
  add.addEventListener('click', () => {
    const n = section.querySelectorAll('[aria-labelledby$="-panel"]').length + 1;
    log.eduAdds++;
    if (n > 1) add.textContent = 'Add Another';
    add.parentElement.parentElement.insertAdjacentHTML('beforebegin', wdEducationBlock(n, k++));
    const block = section.querySelector(`[aria-labelledby="Education-${n}-panel"]`);
    wireDegree(block);
    wireField(block);
  });
  doc.getElementById('exp-add').addEventListener('click', () => { log.expAdds++; });
  doc.querySelector('[data-automation-id="pageFooterNextButton"]').addEventListener('click', () => { log.next++; });
  return log;
}

// PwC's Workday Voluntary Disclosures (Oct 2026): Date of Birth as three
// spinbuttons, Country / Territory of Birth as a button list in which
// "British Indian Ocean Territory" comes before "India".
const wdDatePart = (id, part, label, max) => `<div id="${id}-dateSection${part}"><div aria-hidden="true" data-automation-id="dateSection${part}-display">${label}</div>
  <input role="spinbutton" aria-label="${part}" aria-valuemax="${max}" aria-valuemin="1" aria-valuetext="${label}" aria-required="true"
         id="${id}-dateSection${part}-input" data-automation-id="dateSection${part}-input"></div>`;
const PWC_BIRTH_PAGE = `
  <div data-automation-id="applyFlowPage"><h3>Voluntary Disclosures</h3>
  <div data-automation-id="applyFlowVoluntaryDisclosuresPage">
    <div role="group" aria-labelledby="Personal-Information-section"><h4 id="Personal-Information-section">Personal Information</h4>
      <div data-automation-id="formField-dateOfBirth"><fieldset><legend><label id="label342"><span>Date of Birth<abbr aria-hidden="true">*</abbr></span></label></legend>
        <div id="personalInfoPerson--dateOfBirth" role="group" data-automation-id="dateInputWrapper">
          ${wdDatePart('personalInfoPerson--dateOfBirth', 'Month', 'MM', 12)}
          ${wdDatePart('personalInfoPerson--dateOfBirth', 'Day', 'DD', 31)}
          ${wdDatePart('personalInfoPerson--dateOfBirth', 'Year', 'YYYY', 9999)}
        </div></fieldset></div>
      <div data-automation-id="formField-countryOfBirth"><label for="personalInfoPerson--countryOfBirth"><span>Country / Territory of Birth<abbr aria-hidden="true">*</abbr></span></label>
        <button aria-haspopup="listbox" type="button" value="" aria-label="Country / Territory of Birth Select One Required"
                name="countryOfBirth" id="personalInfoPerson--countryOfBirth">Select One</button></div>
      <div data-automation-id="formField-regionOfBirth"><label for="personalInfoPerson--regionOfBirth">Region of Birth</label>
        <button aria-haspopup="listbox" type="button" value="" aria-label="Region of Birth Select One"
                name="regionOfBirth" id="personalInfoPerson--regionOfBirth">Select One</button></div>
      <div data-automation-id="formField-cityOfBirth"><label for="personalInfoPerson--cityOfBirth"><span>City of Birth<abbr aria-hidden="true">*</abbr></span></label>
        <input type="text" id="personalInfoPerson--cityOfBirth" name="cityOfBirth" aria-required="true"></div>
    </div>
  </div>
  <div id="wd-portal"></div>
  <div data-automation-id="pageFooter"><button data-automation-id="pageFooterNextButton">Save and Continue</button></div></div>`;
const PWC_COUNTRIES = ['Afghanistan', 'Bhutan', 'British Indian Ocean Territory', 'Brunei Darussalam', 'Iceland',
  'India', 'Indonesia', 'Singapore'];

function wirePwcBirth(env) {
  const doc = env.document;
  const portal = doc.getElementById('wd-portal');
  const btn = doc.getElementById('personalInfoPerson--countryOfBirth');
  btn.addEventListener('mousedown', () => {
    btn.setAttribute('aria-expanded', 'true');
    portal.innerHTML = '<ul role="listbox">'
      + '<li data-value="" role="option" aria-disabled="true" aria-selected="true"><div>Select One</div></li>'
      + PWC_COUNTRIES.map(o => `<li role="option" data-automation-id="promptOption" data-automation-label="${o}"><div>${o}</div></li>`).join('')
      + '</ul>';
    for (const li of portal.querySelectorAll('[role=option]:not([aria-disabled])')) {
      li.addEventListener('mousedown', () => { btn.textContent = li.textContent; btn.value = li.textContent; portal.innerHTML = ''; });
    }
  });
  // Region of Birth, as PwC's behaves: opens with only the disabled "Select
  // One", then loads the regions OF THE CHOSEN COUNTRY — none before one is chosen.
  const region = doc.getElementById('personalInfoPerson--regionOfBirth');
  const placeholder = '<li data-value="" role="option" aria-disabled="true" aria-selected="true"><div>Select One</div></li>';
  region.addEventListener('mousedown', () => {
    region.setAttribute('aria-expanded', 'true');
    portal.innerHTML = '<ul role="listbox">' + placeholder + '</ul>';
    doc.defaultView.setTimeout(() => {
      const regions = btn.value === 'India' ? ['Karnataka', 'Maharashtra', 'West Bengal'] : [];
      portal.innerHTML = '<ul role="listbox">' + placeholder + regions.map(o =>
        `<li role="option" data-automation-id="promptOption"><div>${o}</div></li>`).join('') + '</ul>';
    }, 150);
  });
}

test('PwC Workday: Region of Birth offers the regions of the country just filled, not "Select One"', async () => {
  await withForm(PWC_BIRTH_PAGE, {}, async (env) => {
    wirePwcBirth(env);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank,
      { country_of_birth: 'India', date_of_birth: '2003-12-01', city_of_birth: 'Kolkata' }) });
    const result = await run_.runAutofill(ctx, null);
    const region = byLabel(result.decisions, 'region of birth');
    eq(region.action, p.ASK);
    deepEq((region.options || []).map(o => o.label), ['Karnataka', 'Maharashtra', 'West Bengal']);
  });
});

test('PwC Workday: Date of Birth and Country of Birth from the profile; never "British Indian Ocean Territory"', async () => {
  await withForm(PWC_BIRTH_PAGE, {}, async (env, sent) => {
    wirePwcBirth(env);
    // No country of birth stored: the country of citizenship, written the old way.
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank,
      { nationality: 'Indian', date_of_birth: '1999-04-07', city_of_birth: 'Kolkata' }) });
    await run_.runAutofill(ctx, null);
    const doc = env.document;
    eq(doc.getElementById('personalInfoPerson--countryOfBirth').textContent, 'India');
    eq(valueOf(env, '[data-automation-id=dateSectionMonth-input]'), '04');
    eq(valueOf(env, '[data-automation-id=dateSectionDay-input]'), '07');
    eq(valueOf(env, '[data-automation-id=dateSectionYear-input]'), '1999');
    eq(doc.getElementById('personalInfoPerson--cityOfBirth').value, 'Kolkata');
    // None of the birth fields went to the server's model.
    const planned = sent.filter(m => m.type === 'AF_PLAN')
      .flatMap(m => ((m.payload && m.payload.fields) || []).map(f => f.label || ''));
    ok(!planned.some(l => /birth/i.test(l)), `sent to the model: ${planned.join(' | ')}`);
  });
});

test('Workday Date of Birth: a spinbutton that drops the leading zero is still the same date, not a mismatch', async () => {
  await withForm(PWC_BIRTH_PAGE, {}, async (env) => {
    wirePwcBirth(env);
    // Workday keeps "1" for the first of the month, not "01".
    for (const el of env.document.querySelectorAll('[role=spinbutton]')) {
      el.addEventListener('change', () => { if (/^0\d$/.test(el.value)) el.value = el.value.slice(1); });
    }
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank,
      { country_of_birth: 'India', date_of_birth: '2003-12-01', city_of_birth: 'Kolkata' }) });
    const result = await run_.runAutofill(ctx, null);
    eq(valueOf(env, '[data-automation-id=dateSectionDay-input]'), '1', 'the fixture drops the zero');
    const dob = byLabel(result.decisions, 'date of birth');
    eq(dob.outcome, 'ok', dob.reason);
    eq(ui.displayDate(dob.shown || dob.value), '12-01-2003');
  });
});

test('displayDate: MM-DD-YYYY, zero-padded', () => {
  eq(ui.displayDate('2003-12-01'), '12-01-2003');
  eq(ui.displayDate('12/1/2003'), '12-01-2003');
  eq(ui.displayDate('9/2023'), '09-2023');
  eq(ui.displayDate('2023-09'), '09-2023');
  eq(ui.displayDate('Kolkata'), 'Kolkata');
});

// Workday's citizenship prompts. "Citizenship Status" is hierarchical: each
// country row has a › and opens that country's own level (Citizen / Permanent
// Resident / Non-Citizen); "Primary Nationality" is a flat country list.
const wdPrompt = (id, label) => `
    <div data-automation-id="formField-${id}"><label for="${id}">${label}<abbr aria-hidden="true">*</abbr></label>
      <div data-automation-id="multiSelectContainer"><ul data-automation-id="selectedItemList"></ul>
        <div data-automation-id="multiselectInputContainer">
          <input data-automation-id="searchBox" id="${id}" type="text" placeholder="Search" aria-required="true"></div></div></div>`;
// Workday's two-level "How Did You Hear About Us?" (PwC, Oct 2026): categories
// with ›, each opening its own list under a ← header. opts.searchFinds: Enter
// on a search returns matching leaf rows (else "No Items"). opts.noLinkedIn:
// no category holds LinkedIn, but the top level has "External Agency".
const HEAR_TREE = {
  'Alumni': ['Former Employee'],
  'Job Posting Sites': ['Karriere.at', 'Lagou', 'LinkedIn', 'Monster'],
  'Referral': ['Employee Referral'],
  'Social Platform': ['Facebook', 'Glassdoor', 'LinkedIn', 'Twitter'],
  'Website': ['PwC Careers'],
};
const WD_HEAR_PAGE = `
  <div data-automation-id="applyFlowPage"><h3>My Information</h3>
  <div data-automation-id="applyFlowMyInfoPage">
    ${wdPrompt('source', 'How Did You Hear About Us?')}
    <div data-automation-id="formField-legalNameSection_firstName"><label for="fn">Given Name(s)<abbr>*</abbr></label>
      <input id="fn" type="text" aria-required="true" name="legalName--firstName"></div>
  </div>
  <div id="wd-portal"></div>
  <div data-automation-id="pageFooter"><button data-automation-id="pageFooterNextButton">Save and Continue</button></div></div>`;

function wireWorkdayHear(env, opts = {}) {
  const doc = env.document;
  const portal = doc.getElementById('wd-portal');
  const input = doc.getElementById('source');
  const pills = doc.querySelector('[data-automation-id="formField-source"] [data-automation-id="selectedItemList"]');
  const log = { pressed: [] };
  let tree = Object.assign({}, HEAR_TREE);
  if (opts.flatNoLinkedIn) tree = { 'Company Website': null, 'Social Media': null, 'Employee Referral': null };
  if (opts.noLinkedIn) {
    for (const k of Object.keys(tree)) tree[k] = tree[k].filter(x => x !== 'LinkedIn');
    tree['External Agency'] = null;                 // a top-level leaf
  }
  const row = (o, more) => `<li role="option" data-automation-id="promptOption"><div data-automation-id="promptLeafNode"><span>${o}</span>${more ? '<span class="chevron"></span>' : ''}</div></li>`;
  const choose = (text) => { pills.innerHTML += `<li><div data-automation-id="selectedItem">${text}</div></li>`; input.value = ''; portal.innerHTML = ''; };
  const wireRows = () => {
    for (const li of portal.querySelectorAll('[role=option]')) {
      const label = li.textContent.trim();
      li.addEventListener('mousedown', () => {
        log.pressed.push(label);
        if (Array.isArray(tree[label])) level(label); else choose(label);
      });
    }
  };
  const top = () => { portal.innerHTML = '<ul role="listbox">' + Object.keys(tree).map(k => row(k, Array.isArray(tree[k]))).join('') + '</ul>'; wireRows(); };
  const level = (cat) => {
    portal.innerHTML = `<div><button aria-label="Back">←</button><span>${cat}</span></div><ul role="listbox">`
      + tree[cat].map(o => row(o, false)).join('') + '</ul>';
    wireRows();
  };
  input.addEventListener('mousedown', top);
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const q = input.value.trim().toLowerCase();
    if (!q) { top(); return; }
    const hits = opts.searchFinds
      ? [].concat(...Object.entries(tree).map(([k, v]) => (v || [k]).filter(x => x.toLowerCase().includes(q))))
      : [];
    portal.innerHTML = '<ul role="listbox">' + (hits.length ? hits.map(o => row(o, false)).join('')
      : '<li><div>No Items.</div></li>') + '</ul>';
    wireRows();
  });
  return log;
}
const hearPill = doc => Array.from(doc.querySelectorAll('[data-automation-id="formField-source"] [data-automation-id="selectedItem"]'))
  .map(n => n.textContent).join(' | ');

for (const [name, opts, want] of [
  ['the search finds LinkedIn', { searchFinds: true }, 'LinkedIn'],
  ['LinkedIn is inside a category', {}, 'LinkedIn'],
  ['no LinkedIn anywhere: External Agency', { noLinkedIn: true }, 'External Agency'],
  // A plain row is never pressed as if it were a category.
  ['a flat list with neither: nothing picked', { flatNoLinkedIn: true }, ''],
]) {
  test(`Workday "How Did You Hear About Us?" two-level list — ${name}`, async () => {
    await withForm(WD_HEAR_PAGE, {}, async (env) => {
      const log = wireWorkdayHear(env, opts);
      await run_.runAutofill(CTX, null);
      eq(hearPill(env.document), want);
      ok(!log.pressed.some(l => /referral|alumni/i.test(l)), `never a referral: ${log.pressed.join(', ')}`);
      eq(valueOf(env, '#fn'), 'Ada', 'the rest of the page still fills');
    });
  });
}

const WD_CITIZENSHIP_PAGE = `
  <div data-automation-id="applyFlowPage"><h3>Voluntary Disclosures</h3>
  <div data-automation-id="applyFlowVoluntaryDisclosuresPage">
    ${wdPrompt('citizenshipStatus', 'Citizenship Status')}
    ${wdPrompt('primaryNationality', 'Primary Nationality')}
  </div>
  <div id="wd-portal"></div>
  <div data-automation-id="pageFooter"><button data-automation-id="pageFooterNextButton">Save and Continue</button></div></div>`;
const WD_COUNTRIES = ['Afghanistan', 'Åland Islands', 'Albania', 'Algeria', 'Cambodia', 'British Indian Ocean Territory',
  'India', 'Indonesia', 'Singapore', 'United States of America'];
const WD_LEVEL = ['Citizen', 'Permanent Resident', 'Non-Citizen'];

function wireWorkdayCitizenship(env) {
  const doc = env.document;
  const portal = doc.getElementById('wd-portal');
  const log = { levelsOpened: 0, picks: [] };
  const wire = (id, hierarchical) => {
    const input = doc.getElementById(id);
    const pills = doc.querySelector(`[data-automation-id="formField-${id}"] [data-automation-id="selectedItemList"]`);
    const choose = (text) => {
      log.picks.push(`${id}: ${text}`);
      pills.innerHTML += `<li><div data-automation-id="selectedItem">${text}</div></li>`;
      input.value = '';
      portal.innerHTML = '';
    };
    const row = (o, more) => `<li role="option" data-automation-id="promptOption" data-automation-label="${o}">`
      + `<div data-automation-id="promptLeafNode"><span>${o}</span>${more ? '<span class="chevron"></span>' : ''}</div></li>`;
    const level = (country) => {
      log.levelsOpened++;
      portal.innerHTML = `<div><button aria-label="Back">‹</button><span>${country}</span></div>`
        + '<ul role="listbox">' + WD_LEVEL.map(o => row(o, false)).join('') + '</ul>';
      for (const li of portal.querySelectorAll('[role=option]')) {
        li.addEventListener('mousedown', () => choose(`${country} › ${li.textContent.trim()}`));
      }
    };
    const render = (items) => {
      portal.innerHTML = '<ul role="listbox">' + items.map(o => row(o, hierarchical)).join('') + '</ul>';
      for (const li of portal.querySelectorAll('[role=option]')) {
        const country = li.textContent.trim();
        li.addEventListener('mousedown', () => (hierarchical ? level(country) : choose(country)));
      }
    };
    input.addEventListener('mousedown', () => render(WD_COUNTRIES));
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const q = input.value.trim().toLowerCase();
      render(WD_COUNTRIES.filter(o => o.toLowerCase().includes(q)));
    });
  };
  wire('citizenshipStatus', true);
  wire('primaryNationality', false);
  return log;
}

const pillsOf = (doc, id) => Array.from(doc.querySelectorAll(
  `[data-automation-id="formField-${id}"] [data-automation-id="selectedItem"]`)).map(n => n.textContent).join(' | ');

// What a run prints, as text: these lines are pasted out of the console to read.
async function consoleOf(fn) {
  const lines = [];
  const info = console.info;
  console.info = (...a) => { lines.push(a.join(' ')); };
  try { await fn(); } finally { console.info = info; }
  return lines;
}
const CITIZEN_CTX = () => Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank, { nationality: 'India' }) });

test('Dropdown timeline: a fill that worked is one summary line, with its steps timed', async () => {
  await withForm(WD_CITIZENSHIP_PAGE, {}, async (env) => {
    wireWorkdayCitizenship(env);
    const lines = await consoleOf(() => run_.runAutofill(CITIZEN_CTX(), null));
    eq(pillsOf(env.document, 'citizenshipStatus'), 'India › Citizen', 'the fill itself is unchanged');
    const summary = lines.find(l => /dropdown timelines/.test(l));
    ok(summary, `printed: ${lines.join(' / ')}`);
    const row = summary.split('\n').find(l => /Citizenship Status/.test(l));
    ok(/^ok\s/.test(row) && /open \d+/.test(row) && /search \d+ \(1 name\)/.test(row)
       && /settle \d+/.test(row) && /after click \d+/.test(row) && /waits ran out 0/.test(row), row);
    notOk(lines.some(l => /timeline: Citizenship Status/.test(l)), 'a quick fill that worked has no step list');
  });
});

test('Dropdown timeline: a fill that failed prints its steps, the click, and the row clicked', async () => {
  // The level that opens has no Citizen row, and nothing is selected.
  const page = WD_CITIZENSHIP_PAGE;
  await withForm(page, {}, async (env) => {
    const doc = env.document;
    const portal = doc.getElementById('wd-portal');
    const input = doc.getElementById('citizenshipStatus');
    const draw = (rows) => { portal.innerHTML = `<ul role="listbox">${rows.map(o =>
      `<li role="option" data-automation-id="promptOption"><div data-automation-id="promptLeafNode"><span>${o}</span></div></li>`).join('')}</ul>`; };
    input.addEventListener('mousedown', () => draw(['India']));
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      draw(['India']);
      portal.querySelector('span').addEventListener('mousedown', () => draw(['No Items.']));
    });
    const lines = await consoleOf(() => run_.runAutofill(CITIZEN_CTX(), null));
    const detail = lines.find(l => /timeline: Citizenship Status/.test(l));
    ok(detail, `printed: ${lines.join(' / ')}`);
    ok(/\+\d+ search: "India"/.test(detail), detail);
    ok(/\+\d+ results: 1 rows: India/.test(detail), detail);
    ok(/\+\d+ click: India/.test(detail), detail);
    ok(/\+\d+ level opened: No Items\./.test(detail), detail);
    ok(/wait answer after the click: \d+ of \d+ ms, RAN OUT/.test(detail), detail);
    ok(/row clicked: <li role="option"/.test(detail), detail);
  });
});

test('Dropdown timeline: a native select has no list to tell of', async () => {
  const html = `<form><label for="c">Favourite colour*</label><select id="c" required><option value="">Choose</option><option value="b">Blue</option></select>
    <label for="n">Full name</label><input id="n" type="text"></form>`;
  await withForm(html, {}, async (env) => {
    const form = d.findForm();
    const row = d.describeFields(form).find(r => r.kind === 'select');
    timeline.clearTimelines();
    const res = await write_.applyDecision({ row, value: 'Blue', candidates: [], label: row.label });
    ok(res.ok);
    eq(timeline.timelinesText(), '', 'nothing recorded');
  });
});

test('Dropdown timeline: times come out of the steps as measured', () => {
  const s = timeline.summarize({
    field: 'F', totalMs: 5000, outcome: 'ok',
    events: [
      { at: 60, step: 'opened', detail: '' },
      { at: 100, step: 'search', detail: '"India"' },
      { at: 900, step: 'wait search results', detail: '800 of 5000 ms' },
      { at: 900, step: 'results', detail: '4 rows' },
      { at: 950, step: 'rows redrawn', detail: '' },
      { at: 1000, step: 'click', detail: 'Citizen (India)' },
      { at: 1040, step: 'rows redrawn', detail: '' },
      { at: 3000, step: 'answer on field', detail: 'Citizen (India)' },
    ],
  });
  eq(s.open, 100);
  eq(s.search, 800);
  eq(s.settle, 50, 'results until the last redraw before the click');
  eq(s.afterClick, 2000);
  eq(s.names, 1);
  eq(s.ranOut, 0);
  const none = timeline.summarize({ field: 'F', totalMs: 700, outcome: 'empty',
    events: [{ at: 0, step: 'wait list', detail: '600 of 600 ms, RAN OUT' }] });
  eq(none.search, null);
  eq(none.afterClick, null);
  eq(none.ranOut, 1);
});

test('Dropdown timeline: a 240-row list changing at once is one line, and the steps survive', async () => {
  const rows = Array.from({ length: 240 }, (_, i) => `<li role="option" aria-selected="true">+${i}</li>`).join('');
  await withForm(`<div><label for="c">Code</label><input id="c"><ul id="l">${rows}</ul></div>`, {}, async (env) => {
    const doc = env.document;
    const lines = await consoleOf(async () => {
      timeline.beginTimeline({ label: 'Code', el: doc.getElementById('c') });
      for (const li of doc.querySelectorAll('#l li')) li.setAttribute('aria-selected', 'false');
      await new Promise(r => setTimeout(r, 0));
      timeline.note('search', '"India"');
      timeline.note('results', '4 rows');
      timeline.noteClick(doc.querySelector('#l li'), '+0');
      timeline.endTimeline('empty');
    });
    const detail = lines.find(l => /timeline: Code/.test(l));
    ok(/search: "India"/.test(detail) && /results: 4 rows/.test(detail) && /click: \+0/.test(detail), detail);
    // A pause under load can split a burst in two; what matters is a few lines, not 240.
    const marked = detail.split('\n').filter(l => /row marked/.test(l));
    ok(marked.length >= 1 && marked.length <= 3, detail);
    eq(marked.reduce((sum, l) => sum + Number((/ x(\d+)/.exec(l) || [0, 1])[1]), 0), 240, detail);
  });
});

// jQuery UI's calendar, as Keka's capture shows it: one shared box, redrawn on
// each month or year change, days as td[data-handler="selectDay"] cells. Picking
// a start date enables the end date beside it, as a read-only calendar input.
const KEKA_END_OF = { experienceDateOfJoining_0: 'dateOfRelieving_0', educationDateOfJoining_0: 'dateOfCompletion_0' };
const MONTH_WORDS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function wireCalendar(doc, opts = {}) {
  const box = doc.getElementById('ui-datepicker-div');
  const log = { typedInto: [], opened: 0 };
  let input = null, y = 2026, m = 10;
  const blocked = (day) => !!opts.latest && (y > opts.latest.y || (y === opts.latest.y && m > opts.latest.m - 1)
    || (y === opts.latest.y && m === opts.latest.m - 1 && day > opts.latest.d));
  const draw = () => {
    const years = [];
    for (let v = opts.firstYear || 1956; v <= (opts.lastYear || 2126); v++) years.push(v);
    box.innerHTML = `<select class="ui-datepicker-month">${MONTH_WORDS.map((w, i) => `<option value="${i}"${i === m ? ' selected' : ''}>${w.slice(0, 3)}</option>`).join('')}</select>
      <select class="ui-datepicker-year">${years.map(v => `<option value="${v}"${v === y ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <table class="ui-datepicker-calendar"><tbody><tr>${Array.from({ length: 28 }, (_, i) => i + 1).map(day => (blocked(day)
        ? `<td class="ui-datepicker-unselectable ui-state-disabled"><span>${day}</span></td>`
        : `<td data-handler="selectDay" data-event="click" data-month="${m}" data-year="${y}"><a class="ui-state-default">${day}</a></td>`)).join('')}</tr></tbody></table>`;
    box.querySelector('.ui-datepicker-month').addEventListener('change', (e) => { m = Number(e.target.value); draw(); });
    box.querySelector('.ui-datepicker-year').addEventListener('change', (e) => { y = Number(e.target.value); draw(); });
    for (const td of box.querySelectorAll('td[data-handler]')) {
      td.addEventListener('click', () => {
        const target = input;
        target.value = `${td.textContent.trim()} ${MONTH_WORDS[m]} ${y}`;
        box.style.display = 'none';
        const end = doc.getElementById(KEKA_END_OF[target.id]);
        if (end) {
          end.disabled = false;
          end.readOnly = true;
          wire(end);
          end.classList.add('hasDatepicker');
        }
      });
    }
  };
  const wire = (el) => {
    el.addEventListener('focus', () => { log.opened++; input = el; y = 2026; m = 10; draw(); box.style.display = 'block'; });
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') box.style.display = 'none'; });
  };
  for (const el of doc.querySelectorAll('input.hasDatepicker')) wire(el);
  return log;
}
const KEKA_JOBS = { current: [{ company: 'Alignerr', title: 'ML Engineer', from: '01/2026', to: '', current: true }],
                    past: [{ company: 'CMATER', title: 'RA', from: '05/2025', to: '09/2025', current: false }] };
const KEKA_SCHOOLS = [{ school: 'Jadavpur University, Kolkata', degree: 'Bachelor of Technology', field: 'Chemical Engineering', from: '2023', to: '2027' }];
const kekaCtx = (jobs, bank) => Object.assign({}, CTX, {
  answerBank: Object.assign({}, CTX.answerBank, bank || {}),
  facts: { workExperience: jobs, educationEntries: KEKA_SCHOOLS },
});
const keka = (doc, id) => doc.getElementById(id);

test('Keka: Date of Joining goes through the calendar, and a current job ticks its box', async () => {
  await withForm(fixtures.KEKA_DATES, {}, async (env) => {
    const doc = env.document;
    wireCalendar(doc);
    const result = await run_.runAutofill(kekaCtx(KEKA_JOBS.current), null);
    eq(keka(doc, 'experienceDateOfJoining_0').value, '1 January 2026');
    ok(keka(doc, 'isCurrentlyWorking_0').checked, 'Currently working here');
    eq(keka(doc, 'dateOfRelieving_0').value, '', 'a current job has no end date');
    eq(byLabel(result.decisions, 'Date of Joining').outcome, 'ok');
    eq(doc.getElementById('ui-datepicker-div').style.display, 'none', 'the calendar is left closed');
  });
});

test('Keka: a past job gets its end date, once the start date has enabled it', async () => {
  await withForm(fixtures.KEKA_DATES, {}, async (env) => {
    const doc = env.document;
    wireCalendar(doc);
    await run_.runAutofill(kekaCtx(KEKA_JOBS.past), null);
    eq(keka(doc, 'experienceDateOfJoining_0').value, '1 May 2025');
    eq(keka(doc, 'dateOfRelieving_0').value, '1 September 2025');
    notOk(keka(doc, 'isCurrentlyWorking_0').checked, 'not a current job');
  });
});

test('Keka: Course and both course dates come from the school', async () => {
  await withForm(fixtures.KEKA_DATES, {}, async (env, sent) => {
    const doc = env.document;
    wireCalendar(doc);
    await run_.runAutofill(kekaCtx(KEKA_JOBS.current), null);
    eq(keka(doc, 'degree_0').value, 'Bachelor of Technology');
    eq(keka(doc, 'educationDateOfJoining_0').value, '1 January 2023');
    eq(keka(doc, 'dateOfCompletion_0').value, '1 January 2027');
    const toModel = sent.filter(m => m.type === 'AF_PLAN').flatMap(m => m.payload.fields.map(f => f.label)).join(' | ');
    notOk(/Date of Joining|Start of Course|End of Course|Course\b|Currently working/.test(toModel), `sent to the model: ${toModel}`);
  });
});

test('Keka: Date of Birth fills from the profile through the calendar, and never reaches the model', async () => {
  await withForm(fixtures.KEKA_DATES, {}, async (env, sent) => {
    const doc = env.document;
    wireCalendar(doc);
    const result = await run_.runAutofill(kekaCtx(KEKA_JOBS.current, { date_of_birth: '2004-05-08' }), null);
    eq(keka(doc, 'dateOfBirth').value, '8 May 2004', 'day and month the right way round');
    eq(byLabel(result.decisions, 'Date of Birth').outcome, 'ok', 'the calendar\'s wording of the same date is no mismatch');
    const toModel = sent.filter(m => m.type === 'AF_PLAN').flatMap(m => m.payload.fields.map(f => f.label)).join(' | ');
    notOk(/birth/i.test(toModel), `sent to the model: ${toModel}`);
  });
});

test('Calendar: a day it blocks is not typed in, and goes to the person', async () => {
  await withForm(fixtures.KEKA_DATES, {}, async (env) => {
    const doc = env.document;
    wireCalendar(doc, { latest: { y: 2026, m: 11, d: 2 } });
    const result = await run_.runAutofill(kekaCtx(KEKA_JOBS.current), null);
    eq(keka(doc, 'dateOfCompletion_0').value, '', 'January 2027 is blocked');
    eq(byLabel(result.decisions, 'End of Course').action, p.ASK);
    eq(keka(doc, 'educationDateOfJoining_0').value, '1 January 2023', 'the dates it offers still fill');
    eq(doc.getElementById('ui-datepicker-div').style.display, 'none', 'the calendar is left closed');
  });
});

test('Calendar: a year off its list is not typed in, and goes to the person', async () => {
  await withForm(fixtures.KEKA_DATES, {}, async (env) => {
    const doc = env.document;
    wireCalendar(doc, { firstYear: 2025, lastYear: 2126 });
    const result = await run_.runAutofill(kekaCtx(KEKA_JOBS.current), null);
    eq(keka(doc, 'educationDateOfJoining_0').value, '', '2023 is off the list');
    eq(byLabel(result.decisions, 'Start of Course').action, p.ASK);
  });
});

test('Calendar: a read-only input that never opens one is not typed in', async () => {
  await withForm(fixtures.KEKA_DATES, {}, async (env) => {
    const result = await run_.runAutofill(kekaCtx(KEKA_JOBS.current), null);
    eq(keka(env.document, 'experienceDateOfJoining_0').value, '');
    eq(byLabel(result.decisions, 'Date of Joining').action, p.ASK);
  });
});

test('A read-only input with no calendar is still not a field', async () => {
  const html = fixtures.KEKA_DATES.replace('<input type="email" id="email"',
    '<input type="text" readonly="" id="plainReadonly" name="plainReadonly"><input type="email" id="email"');
  await withForm(html, {}, async () => {
    const rows = d.describeFields(d.findForm());
    notOk(rows.some(r => r.el && r.el.id === 'plainReadonly'), 'left out');
    ok(rows.some(r => r.el && r.el.id === 'experienceDateOfJoining_0'), 'the calendar input is in');
  });
});

test('The Keka rule goes by field name: the same label elsewhere does not use it', async () => {
  const html = fixtures.KEKA_DATES.replace(/name="ExperienceDetails\[0\]\.dateOfJoining"/, 'name="joinDate"');
  await withForm(html, {}, async (env) => {
    wireCalendar(env.document);
    await run_.runAutofill(kekaCtx(KEKA_JOBS.current), null);
    eq(keka(env.document, 'experienceDateOfJoining_0').value, '', 'no job date for an unnamed box');
  });
});

const leverRow = (rows, needle) => rows.find(r => (r.label || '').toLowerCase().includes(needle.toLowerCase()));
const toModel = sent => sent.filter(m => m.type === 'AF_PLAN').flatMap(m => m.payload.fields.map(f => f.label));

test('Lever: every field reads as its question, without options or status text', async () => {
  await withForm(fixtures.LEVER_REAL, {}, async () => {
    const rows = d.describeFields(d.findForm());
    const labels = rows.map(r => r.label);
    ok(labels.some(l => /^Resume\/CV\s*✱$/.test(l)), `resume: ${labels.join(' | ')}`);
    eq(leverRow(rows, 'Disability status').label, 'Disability status');
    eq(leverRow(rows, 'High School Name').label, 'High School Name✱');
    ok(leverRow(rows, 'Which university'), 'the dropdown has its question');
    ok(leverRow(rows, 'Preferred Name'), 'the text box too, not its placeholder');
    notOk(labels.some(l => /^cards\[|^Yes$|^English|Type your response|Analyzing|Select \.\.\./.test(l)), labels.join(' | '));
  });
});

test('Lever: answers stay options, and a required group of checkboxes is required', async () => {
  await withForm(fixtures.LEVER_REAL, {}, async () => {
    const rows = d.describeFields(d.findForm());
    const options = r => r.options.map(o => o.label);
    deepEq(options(leverRow(rows, 'resident of California')), ['Yes', 'No']);
    deepEq(options(leverRow(rows, 'Language Skill')), ['English (ENG)', 'Hindi (HIN)', 'Other']);
    ok(leverRow(rows, 'Language Skill').required, 'its ✱ says so');
  });
});

test('Lever: sponsorship is never sent to the model, and work authorization is the standing Yes', async () => {
  await withForm(fixtures.LEVER_REAL, {}, async (env, sent) => {
    const result = await run_.runAutofill(CTX, null);
    const labels = toModel(sent).join(' | ');
    notOk(/sponsorship/i.test(labels), `sent: ${labels}`);
    notOk(/legally authorized/i.test(labels), `sent: ${labels}`);
    eq(byLabel(result.decisions, 'legally authorized').value, 'Yes');
  });
});

test('Lever: the questions the model does get carry their real text', async () => {
  await withForm(fixtures.LEVER_REAL, {}, async (env, sent) => {
    await run_.runAutofill(CTX, null);
    const labels = toModel(sent);
    ok(labels.some(l => /Which university/.test(l)), labels.join(' | '));
    ok(labels.some(l => /resident of California/.test(l)), labels.join(' | '));
    notOk(labels.some(l => /^cards\[|^Yes$/.test(l)), labels.join(' | '));
  });
});

const HS_NAME = '[name="cards[d54adf7b-3148-4095-93bb-72bef32a61f8][field0]"]';
const HS_YEAR = '[name="cards[d54adf7b-3148-4095-93bb-72bef32a61f8][field1]"]';
const leverSchools = schools => Object.assign({}, CTX, { facts: { educationEntries: schools } });
const UNIVERSITY_ENTRY = { school: 'Jadavpur University, Kolkata', degree: 'Bachelor of Technology', field: 'Chemical Engineering', from: '2023', to: '2027' };
const SCHOOL_ENTRY = { school: 'Hariyana Vidya Mandir, Kolkata', degree: 'Higher Secondary', field: 'Physics', from: '2020', to: '2022' };

test('High school questions take the saved high school, not the university', async () => {
  await withForm(fixtures.LEVER_REAL, {}, async (env, sent) => {
    await run_.runAutofill(leverSchools([UNIVERSITY_ENTRY, SCHOOL_ENTRY]), null);
    eq(valueOf(env, HS_NAME), 'Hariyana Vidya Mandir, Kolkata');
    eq(valueOf(env, HS_YEAR), '2022');
    notOk(toModel(sent).some(l => /high school/i.test(l)), toModel(sent).join(' | '));
  });
});

test('With no high school saved, those questions go to the person, not the university', async () => {
  await withForm(fixtures.LEVER_REAL, {}, async (env, sent) => {
    const result = await run_.runAutofill(leverSchools([UNIVERSITY_ENTRY]), null);
    eq(valueOf(env, HS_NAME), '');
    eq(valueOf(env, HS_YEAR), '');
    eq(byLabel(result.decisions, 'High School Name').action, p.ASK);
    eq(byLabel(result.decisions, 'Year of High School').action, p.ASK);
    notOk(toModel(sent).some(l => /high school/i.test(l)), 'never the model');
  });
});

test('A high school year the list does not offer goes to the person', async () => {
  await withForm(fixtures.LEVER_REAL, {}, async (env) => {
    const school = Object.assign({}, SCHOOL_ENTRY, { to: '2015' });
    const result = await run_.runAutofill(leverSchools([UNIVERSITY_ENTRY, school]), null);
    eq(valueOf(env, HS_YEAR), '');
    eq(byLabel(result.decisions, 'Year of High School').action, p.ASK);
  });
});

test('Other school questions still take the university', () => {
  const row = (label, name) => ({ key: label, el: null, members: [], kind: 'text', label, ident: name, value: '', filled: false,
    invalid: false, required: true, readable: true, documentSlot: null, hints: {}, options: [] });
  const ctx = Object.assign(leverSchools([UNIVERSITY_ENTRY, SCHOOL_ENTRY]),
    { answerBank: Object.assign({}, BANK, { university: 'Jadavpur University, Kolkata', graduation_date: '2027' }) });
  eq(p.decide([row('School Name', 'school')], ctx, null, null)[0].value, 'Jadavpur University, Kolkata');
  eq(p.decide([row('High School Name', 'hs')], ctx, null, null)[0].value, 'Hariyana Vidya Mandir, Kolkata');
});

test('A field named only cards[...] goes to the person, never the model', async () => {
  const html = `<form><label for="n">Full name*</label><input id="n" name="name" required>
    <label for="e">Email*</label><input id="e" name="email" type="email" required>
    <div><select name="cards[3da58b41-acf5-40a1-945e-c7f047ef8050][field0]" required><option value="">Select...</option><option>Ataturk University</option><option>Jadavpur University</option></select></div></form>`;
  await withForm(html, {}, async (env, sent) => {
    const result = await run_.runAutofill(CTX, null);
    const row = result.decisions.find(x => /cards\[/.test(x.label));
    eq(row.action, p.ASK, row.reason);
    notOk(toModel(sent).some(l => /cards\[/.test(l)), toModel(sent).join(' | '));
  });
});

test('A radio group labelled with its own answer goes to the person; a lone consent box still fills', () => {
  const group = { key: 'g', el: null, members: [], kind: 'radio', label: 'Yes', ident: 'q1', value: '', filled: false, invalid: false,
                  required: true, readable: true, documentSlot: null, hints: {}, options: [{ value: 'Yes', label: 'Yes' }, { value: 'No', label: 'No' }] };
  const asked = p.decide([group], CTX, null, null)[0];
  eq(asked.action, p.ASK);
  ok(asked.noServer, 'never sent to the model');
  const lone = { key: 'c', el: null, members: [], kind: 'checkbox', label: 'I agree to the terms', ident: 'c1', value: '', filled: false, invalid: false,
                 required: true, readable: true, documentSlot: null, hints: {}, options: [{ value: 'on', label: 'I agree to the terms' }] };
  notOk(p.decide([lone], CTX, null, null)[0].reason === "we couldn't read this question — please answer it", 'its label is its question');
});

test('Lever: the disability signature gets today\'s date, once Disability status has an answer', async () => {
  const today = new Date();
  const shown = `${String(today.getMonth() + 1).padStart(2, '0')}/${String(today.getDate()).padStart(2, '0')}/${today.getFullYear()}`;
  await withForm(fixtures.LEVER_REAL, {}, async (env) => {
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank, { disability_status: 'No disability' }) });
    await run_.runAutofill(ctx, null);
    eq(env.document.querySelector('[name="eeo[disabilitySignatureDate]"]').value, shown);
  });
  await withForm(fixtures.LEVER_REAL, {}, async (env) => {
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank, { disability_status: '' }) });
    await run_.runAutofill(ctx, null);
    eq(env.document.querySelector('[name="eeo[disabilitySignatureDate]"]').value, '', 'no answer, so no signature date');
  });
});

test('A run that lost the extension says so', async () => {
  await withForm(fixtures.LEVER_REAL, {}, async () => {
    const real = globalThis.chrome.runtime.sendMessage;
    const clean = await run_.runAutofill(CTX, null);
    notOk(clean.extensionReloaded, 'not on a normal run');
    globalThis.chrome.runtime.sendMessage = () => { throw new Error('Extension context invalidated.'); };
    try {
      const lost = await run_.runAutofill(CTX, null);
      ok(lost.extensionReloaded, 'after the extension was reloaded');
    } finally {
      globalThis.chrome.runtime.sendMessage = real;
    }
    notOk((await run_.runAutofill(CTX, null)).extensionReloaded, 'cleared on the next run');
  });
});

test('Workday citizenship: the country of citizenship, then its Citizen level; nationality flat', async () => {
  await withForm(WD_CITIZENSHIP_PAGE, {}, async (env) => {
    const log = wireWorkdayCitizenship(env);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank,
      { nationality: 'Indian', citizenship_status: 'Not a U.S. citizen or permanent resident' }) });
    await run_.runAutofill(ctx, null);
    eq(pillsOf(env.document, 'citizenshipStatus'), 'India › Citizen');
    eq(pillsOf(env.document, 'primaryNationality'), 'India');
    eq(log.levelsOpened, 1, 'one country opened, never a second');
  });
});

test('Workday citizenship: with no country of citizenship, nothing is picked', async () => {
  await withForm(WD_CITIZENSHIP_PAGE, {}, async (env) => {
    const log = wireWorkdayCitizenship(env);
    await run_.runAutofill(CTX, null);
    eq(log.picks.length, 0, `picked: ${log.picks.join(', ')}`);
  });
});

// A saved answer is kept per kind of option list. "(e) … DACA", saved from a
// U.S.-status list, was typed into Workday's country list, found nothing, and
// Citizenship Status stayed empty while the profile said India (Oct 2026).
const SAVED_DACA = '(e) Authorized to work in the United States under the Deferred Action for Childhood Arrivals (DACA) program';
const SAVED_US_LIST = ['(a) U.S. citizen or national of the United States', '(b) U.S. lawful permanent resident',
  SAVED_DACA, '(f) Other (please explain)'];

test('Workday citizenship: an answer saved from a U.S.-status list gives way to the profile', async () => {
  await withForm(WD_CITIZENSHIP_PAGE, {}, async (env) => {
    const log = wireWorkdayCitizenship(env);
    const typed = [];
    env.document.getElementById('citizenshipStatus')
      .addEventListener('keydown', () => typed.push(env.document.getElementById('citizenshipStatus').value));
    const ctx = Object.assign({}, CTX, {
      answerBank: Object.assign({}, CTX.answerBank, { nationality: 'India' }),
      savedSensitive: [{ question: 'Citizenship Status', answer: SAVED_DACA,
                         variants: [{ options: SAVED_US_LIST, answer: SAVED_DACA }] }],
    });
    const result = await run_.runAutofill(ctx, null);
    eq(pillsOf(env.document, 'citizenshipStatus'), 'India › Citizen');
    ok(!typed.some(t => /daca|authorized/i.test(t)), `the saved text is never typed: ${typed.join(' / ')}`);
    const d = byLabel(result.decisions, 'citizenship status');
    eq(d.source, 'profile', `${d.source}: ${d.reason}`);
    ok(d.redecided, 'the saved answer was tried, then the field decided again without it');
    void log;
  });
});

test('Workday citizenship: an OLD saved DACA answer (no options kept) also gives way to the profile', async () => {
  await withForm(WD_CITIZENSHIP_PAGE, {}, async (env) => {
    const log = wireWorkdayCitizenship(env);
    const ctx = Object.assign({}, CTX, {
      answerBank: Object.assign({}, CTX.answerBank, { nationality: 'India' }),
      savedSensitive: [{ question: 'Citizenship Status', answer: SAVED_DACA }],
    });
    const result = await run_.runAutofill(ctx, null);
    eq(pillsOf(env.document, 'citizenshipStatus'), 'India › Citizen');
    ok(!log.picks.some(p => /daca/i.test(p)), `picked: ${log.picks.join(', ')}`);
    eq(byLabel(result.decisions, 'citizenship status').source, 'profile');
  });
});

// Barclays' Voluntary Disclosures (Nov 2026): a search box whose checkbox rows
// answer only when the words inside them are pressed, 2 of them drawn at first.
const WD_GENDER_PAGE = `
  <div data-automation-id="applyFlowPage"><h3>Voluntary Disclosures</h3>
  <div data-automation-id="applyFlowVoluntaryDisclosuresPage">
    ${wdPrompt('genderIdentities', 'Gender Identity')}
    ${wdPrompt('pronouns', 'Pronoun')}
  </div>
  <div id="wd-portal"></div>
  <div data-automation-id="pageFooter"><button data-automation-id="pageFooterNextButton">Save and Continue</button></div></div>`;
const WD_GENDER_LIST = ['Another Gender Identity', 'Female', 'Male', 'Non-Binary', 'Prefer not to say'];

function wireCheckboxList(doc, id, list, opts) {
  const options = opts || {};
  const portal = doc.getElementById('wd-portal');
  const input = doc.getElementById(id);
  const pills = doc.querySelector(`[data-automation-id="formField-${id}"] [data-automation-id="selectedItemList"]`);
  const log = { clicks: [] };
  // A list reopened shows what is ticked, as Workday's does.
  const ticked = new Set();
  const draw = rows => {
    portal.innerHTML = `<div role="listbox">${rows.map((o, i) => `
      <div role="option" data-automation-id="menuItem" aria-setsize="${list.length}" aria-posinset="${i + 1}"
           aria-selected="${ticked.has(o)}" data-automation-selected="${ticked.has(o)}"><div data-automation-id="promptLeafNode"><span>${o}</span></div></div>`).join('')}</div>`;
    for (const row of portal.querySelectorAll('[role=option]')) {
      const words = row.querySelector('span');
      // Only the words answer: a press on the outer row reaches nothing.
      words.addEventListener('mousedown', () => {
        const text = words.textContent;
        log.clicks.push(text);
        const on = !ticked.has(text);
        if (on) ticked.add(text); else ticked.delete(text);
        row.setAttribute('data-automation-selected', String(on));
        if (!options.noPill) pills.innerHTML += `<li><div data-automation-id="selectedItem">${text}</div></li>`;
      });
    }
  };
  input.addEventListener('mousedown', () => {
    draw(list.slice(0, 2));
    if (list.length > 2) setTimeout(() => draw(list), 30);
  });
  return log;
}
const manCtx = () => Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank, { gender: 'Cisgender man', gender_pronouns: '' }) });

// D. E. Shaw (Nov 2026): react-select with a virtualized list. The label holds a
// tooltip; the chosen value is a role="option" chip; the rows are plain divs, the
// first few drawn until typing narrows them; a row answers to its click.
const VSELECT_HELP = '<div class="extra-information right" tabindex="0"><div class="question">?</div><div class="tooltip">'
  + '<p> If none of the options apply to you, please select "Other" and fill in the blank that appears.</p></div></div>';
const vselect = (id, label, chosen) => `<div class="form-field required"><label for="${id}">${label}<span class="asterisk">*</span>${VSELECT_HELP}</label>
  <div class="autocomplete"><div class="Select is-searchable Select--single" data-vselect="${id}"><input name="form-field-name" type="hidden">
    <div class="Select-control"><div class="Select-multi-value-wrapper" id="rs-${id}--value">
      <div class="Select-value"><span class="Select-value-label" role="option" aria-selected="true" id="rs-${id}--value-item">${chosen || ''}</span></div>
      <div class="Select-input"><input id="${id}" aria-activedescendant="rs-${id}--value" aria-expanded="false" aria-haspopup="false" aria-owns="" role="combobox" value=""><div></div></div>
    </div><span class="Select-arrow-zone"><span class="Select-arrow"></span></span></div>
  </div></div></div>`;
function wireVselect(doc, id, rows, drawn = 5) {
  const input = doc.getElementById(id);
  const box = doc.querySelector(`[data-vselect="${id}"]`);
  const chip = doc.getElementById(`rs-${id}--value-item`);
  const log = { clicks: [] };
  const close = () => {
    const menu = box.querySelector('.Select-menu-outer');
    if (menu) menu.remove();
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-owns', '');
  };
  const draw = () => {
    close();
    const q = input.value.trim().toLowerCase();
    const shown = rows.filter(r => r.toLowerCase().includes(q)).slice(0, drawn);
    box.insertAdjacentHTML('beforeend', `<div class="Select-menu-outer"><div class="Select-menu" id="rs-${id}--list" role="listbox"><div>
      <div aria-label="grid" class="ReactVirtualized__Grid ReactVirtualized__List VirtualSelectGrid" role="grid">
      <div class="ReactVirtualized__Grid__innerScrollContainer" role="rowgroup">${shown.map((r, i) =>
        `<div class="VirtualizedSelectOption${i ? '' : ' VirtualizedSelectFocusedOption'}">${r}</div>`).join('')}</div></div></div></div></div>`);
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-owns', `rs-${id}--list`);
    for (const row of box.querySelectorAll('.VirtualizedSelectOption')) {
      row.addEventListener('click', () => {
        log.clicks.push(row.textContent);
        chip.textContent = row.textContent;
        box.classList.add('has-value');
        input.value = '';
        close();
      });
    }
  };
  for (const type of ['mousedown', 'focus', 'input']) input.addEventListener(type, draw);
  return log;
}
const VSELECT_PAGE = `<form class="online-application-form">
  ${vselect('currentLocation', 'Current Location (City/District)', 'Kolkata')}
  ${vselect('university-0', 'University')}
  ${vselect('degree-0', 'Degree')}
  ${vselect('hobby-0', 'Favourite Hobby')}
</form>`;
const VSELECT_DEGREES = ['Associate of Arts', 'Bachelor of Accountancy', 'Bachelor of Applied Science', 'Bachelor of Architecture',
  'Bachelor of Arts', 'Bachelor of Business Administration', 'Bachelor of Technological Education', 'Bachelor of Technology',
  'Bachelor of Technology + Master of Technology', 'Master of Arts'];
const VSELECT_SCHOOLS = ['Aligarh Muslim University - Uttar Pradesh - India', 'Anna University - Tamil Nadu - India',
  'Banaras Hindu University - Uttar Pradesh - India', 'Delhi University - Delhi - India', 'IIT Bombay - Maharashtra - India',
  'Jadavpur University - West Bengal - India', 'Kolkata University - West Bengal - India', 'Other'];
const vselectCtx = () => Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, {
  university: 'Jadavpur University, Kolkata', degree: 'Bachelor of Technology' }) });
const chipOf = (env, id) => env.document.getElementById(`rs-${id}--value-item`).textContent;

test('D. E. Shaw: labels read clean, and the virtualized list\'s row is found and clicked', async () => {
  await withForm(VSELECT_PAGE, {}, async (env, sent) => {
    const school = wireVselect(env.document, 'university-0', VSELECT_SCHOOLS);
    wireVselect(env.document, 'degree-0', VSELECT_DEGREES);
    wireVselect(env.document, 'currentLocation', ['Kolkata']);
    wireVselect(env.document, 'hobby-0', []);
    const result = await run_.runAutofill(vselectCtx(), null);

    const u = byLabel(result.decisions, 'university');
    eq(u.label, 'University*');
    eq(u.source, 'profile');
    eq(chipOf(env, 'university-0'), 'Jadavpur University - West Bengal - India');
    ok(school.clicks.includes('Jadavpur University - West Bengal - India'), `clicks: ${school.clicks.join(', ')}`);
    eq(byLabel(result.decisions, 'degree').label, 'Degree*');

    eq(chipOf(env, 'currentLocation'), 'Kolkata', 'a value already there stays');
    const plan = sent.find(m => m.type === 'AF_PLAN');
    notOk(plan && plan.payload.fields.some(f => /university|^degree/i.test(f.label)), 'neither went to the model');
  });
});

test('D. E. Shaw: another field\'s chosen value is never offered as an option, to the model or the panel', async () => {
  const forced = [];
  const forceAnswer = f => { forced.push(f); return null; };
  await withForm(VSELECT_PAGE, { forceAnswer }, async (env, sent) => {
    wireVselect(env.document, 'university-0', VSELECT_SCHOOLS);
    wireVselect(env.document, 'degree-0', VSELECT_DEGREES);
    wireVselect(env.document, 'currentLocation', ['Kolkata']);
    wireVselect(env.document, 'hobby-0', ['Reading', 'Chess']);
    const result = await run_.runAutofill(vselectCtx(), null);
    const h = byLabel(result.decisions, 'favourite hobby');
    eq(h.action, p.ASK, `${h.action} ${h.value}`);
    await run_.forceAnswers(vselectCtx(), result.decisions);

    const plans = sent.filter(m => m.type === 'AF_PLAN').flatMap(m => m.payload.fields);
    const hobby = plans.filter(f => /favourite hobby/i.test(f.label));
    ok(hobby.length, 'the question was asked');
    for (const f of hobby) notOk((f.options || []).includes('Kolkata'), `options: ${JSON.stringify(f.options)}`);
    notOk(forced.some(f => (f.options || []).includes('Kolkata')), 'nor in the forced pass');
    notOk((h.options || []).map(o => (typeof o === 'string' ? o : o.label)).includes('Kolkata'), 'nor in the panel');
  });
});

// RippleHire (HDFC, Nov 2026): a hidden select with a bootstrap-multiselect drawn
// for it. Its label is behind a prompt aria-label; its rows come after typing.
const ripple = (id, label, placeholder) => `<div class="form-group required show">
  <label for="${id}" class="control-label">${label} :</label>
  <div class="col-sm-4 multi-select multiselect input_field" id="multi-select">
    <select class="form-control required" id="${id}" name="${id}" data-required="Y" aria-label="${placeholder}" data-placeholder="${placeholder}" style="display: none;"><option value="" label="${placeholder}"></option></select>
    <div class="btn-group"><button type="button" class="multiselect dropdown-toggle btn btn-default" aria-expanded="false">${placeholder}</button>
      <ul class="multiselect-container dropdown-menu"><div class="singleselect-item filter"><input class="singleselect-search" type="text" placeholder="Search"></div></ul></div>
  </div></div>`;
function wireRipple(doc, id, rows, opts) {
  // A server's search may answer with close names, not only ones holding the words.
  const answersClose = !!(opts && opts.answersClose);
  const select = doc.getElementById(id);
  const wrap = select.parentElement;
  const button = wrap.querySelector('button');
  const group = button.parentElement;
  const menu = wrap.querySelector('.multiselect-container');
  const search = wrap.querySelector('.singleselect-search');
  const log = { clicks: [], opened: 0 };
  button.addEventListener('click', () => {
    const open = !group.classList.contains('open');
    group.classList.toggle('open', open);
    button.setAttribute('aria-expanded', String(open));
    if (open) log.opened++;
  });
  const draw = (items) => {
    for (const li of menu.querySelectorAll('li')) li.remove();
    select.innerHTML = select.options[0].outerHTML + items.map(o => `<option value="${o}" label="${o}"></option>`).join('');
    menu.insertAdjacentHTML('beforeend', [''].concat(items).map(o => `<li><a tabindex="0"><label class="multiselect-option-text radio"><input type="radio" value="${o}"> ${o || select.getAttribute('data-placeholder')}</label></a></li>`).join(''));
    for (const radio of menu.querySelectorAll('input[type=radio]')) {
      radio.addEventListener('change', () => {
        log.clicks.push(radio.value);
        select.value = radio.value;
        button.textContent = radio.value;
        group.classList.remove('open');
        button.setAttribute('aria-expanded', 'false');
      });
    }
  };
  // Before any search it holds a few cities, and not necessarily the answer.
  draw(['Akola', 'Mumbai'].filter(r => !rows.length || rows.includes(r)));
  // The server's answer to what was typed, a moment after the key.
  let timer = null;
  search.addEventListener('keyup', () => {
    clearTimeout(timer);
    const q = search.value.trim().toLowerCase();
    timer = setTimeout(() => draw(answersClose ? rows : rows.filter(r => r.toLowerCase().includes(q))), 30);
  });
  return { log, button, search };
}
const RIPPLE_CITIES = ['Akola', 'Kolanda', 'Kolhapur', 'Kolkata', 'Kollam', 'Mumbai'];
const ripplePage = `<form id="savecandidate">
  <fieldset><legend><h2>Personal Details</h2></legend>
  <div class="form-group required show"><label for="firstName" class="control-label">First Name :</label>
    <div class="input_field"><input type="text" class="form-control required show" name="firstName" id="firstName"></div></div>
  <div class="form-group required show"><label for="custom21" class="control-label">Title :</label>
    <div class="input_field"><select class="form-control required show" aria-label="Select" id="custom21" name="custom21" data-required="Y">
      <option value="">Select</option><option value="Dr.">Dr.</option><option value="Mr.">Mr.</option><option value="Ms.">Ms.</option></select></div></div>
  ${ripple('custom15', 'Current City', 'Enter current city')}
  ${ripple('custom16', 'Preferred City', 'Enter preferred city')}
  ${ripple('custom28', 'Employer Name', 'Select')}
  <div class="form-group show"><label for="custom29" class="control-label">Employer Name - Others :</label>
    <div class="input_field"><input type="text" class="form-control" name="custom29" id="custom29"></div></div>
  </fieldset></form>`;
const rippleCtx = () => Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, { address_city: 'Kolkata', current_company: 'Alignerr', title: 'Mr.' }) });

test('RippleHire: Current City and Preferred City click Kolkata in the widget, under their real labels', async () => {
  await withForm(ripplePage, {}, async (env) => {
    const cur = wireRipple(env.document, 'custom15', RIPPLE_CITIES);
    const pref = wireRipple(env.document, 'custom16', RIPPLE_CITIES);
    wireRipple(env.document, 'custom28', ['Acme Corp']);
    const result = await run_.runAutofill(rippleCtx(), null);
    for (const [needle, id, widget] of [['current city', 'custom15', cur], ['preferred city', 'custom16', pref]]) {
      const d = byLabel(result.decisions, needle);
      ok(d, `${needle} is read by its real label: ${result.decisions.map(x => x.label).join(' | ')}`);
      ok(d.row.required, 'required');
      deepEq(widget.log.clicks, ['Kolkata'], `${d.action} ${d.outcome} ${d.reason}`);
      eq(valueOf(env, `#${id}`), 'Kolkata');
      eq(widget.button.textContent, 'Kolkata', 'the box the person sees');
      eq(d.action, p.FILL);
      eq(d.outcome, 'ok');
    }
  });
});

test('RippleHire: an answer with no row clicks nothing, goes to the person, and leaves no search text', async () => {
  await withForm(ripplePage, {}, async (env) => {
    wireRipple(env.document, 'custom15', RIPPLE_CITIES);
    wireRipple(env.document, 'custom16', RIPPLE_CITIES);
    // "Kol…" results standing is no reason to take "Kolhapur" for a city not listed.
    const emp = wireRipple(env.document, 'custom28', ['Acme Corp', 'Algebra Inc']);
    const result = await run_.runAutofill(rippleCtx(), null);
    const d = byLabel(result.decisions, 'employer name');
    ok(d, `found: ${result.decisions.map(x => x.label).join(' | ')}`);
    deepEq(emp.log.clicks, [], 'nothing clicked');
    notOk(d.action === p.FILL, `${d.action} ${d.outcome}`);
    eq(emp.search.value, '', 'no leftover search text');
    notOk(emp.button.parentElement.classList.contains('open'), 'the menu is closed again');
  });
});

const rippleOne = async (id, answer, rows, bankExtra, opts) => {
  let widget = null;
  let decision = null;
  await withForm(ripplePage, {}, async (env) => {
    for (const other of ['custom15', 'custom16', 'custom28']) {
      const w = wireRipple(env.document, other, other === id ? rows : [], other === id ? opts : null);
      if (other === id) widget = w;
    }
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, { title: 'Mr.', address_city: '', current_company: '' }, bankExtra) });
    const result = await run_.runAutofill(ctx, null);
    decision = result.decisions.find(x => x.row && x.row.el && x.row.el.id === id);
  });
  return { clicks: widget.log.clicks, decision };
};

test('RippleHire: the widget matches like other forms, among rows that share a word with the answer', async () => {
  // Only close names: the matcher alone would take Kolat. No shared word, no click.
  let r = await rippleOne('custom15', 'Kolkata', ['Kolat', 'Kolhapur', 'Kollam'], { address_city: 'Kolkata' }, { answersClose: true });
  deepEq(r.clicks, [], `clicked: ${r.clicks.join(', ')}`);
  notOk(r.decision.action === p.FILL && r.decision.outcome === 'ok', `${r.decision.action} ${r.decision.outcome}`);
  r = await rippleOne('custom15', 'Calcutta', ['Kolkata', 'Calicut'], { address_city: 'Calcutta' }, { answersClose: true });
  deepEq(r.clicks, [], `clicked: ${r.clicks.join(', ')}`);
  // A longer answer than the row: the row shares its word, and that counts as filled.
  r = await rippleOne('custom28', 'Alignerr Inc', ['Alignerr', 'Aligarh Corp'], { current_company: 'Alignerr Inc' });
  deepEq(r.clicks, ['Alignerr']);
  eq(r.decision.outcome, 'ok', `${r.decision.action} ${r.decision.reason}`);
  eq(r.decision.action, p.FILL, r.decision.reason);
  // The name before its comma finds the row, ahead of a row sharing another word.
  r = await rippleOne('custom28', 'Jadavpur University, Kolkata',
    ['Jadavpur University - West Bengal - India', 'Kolkata University'], { current_company: 'Jadavpur University, Kolkata' });
  deepEq(r.clicks, ['Jadavpur University - West Bengal - India']);
  eq(r.decision.outcome, 'ok', r.decision.reason);
});

test('RippleHire: an answer not on the list takes its one Others row', async () => {
  const employer = { current_company: 'Alignerr' };
  // Listed: taken, and Other never searched.
  let r = await rippleOne('custom28', 'Alignerr', ['Alignerr', 'Others'], employer);
  deepEq(r.clicks, ['Alignerr']);
  // Not listed: "Others", or "Other", counted as filled.
  for (const row of ['Others', 'Other', 'OTHERS']) {
    r = await rippleOne('custom28', 'Alignerr', ['Acme Corp', row], employer);
    deepEq(r.clicks, [row], `${r.decision.action} ${r.decision.outcome} ${r.decision.reason}`);
    eq(r.decision.action, p.FILL, r.decision.reason);
    eq(r.decision.outcome, 'ok', r.decision.reason);
  }
  // A choice of two, or names merely holding the word: nothing clicked.
  for (const rows of [['Other', 'Others'], ['Mothers Dairy', 'Others Ltd', 'Another Other']]) {
    r = await rippleOne('custom28', 'Alignerr', rows, employer);
    deepEq(r.clicks, [], `${rows.join(', ')}: clicked ${r.clicks.join(', ')}`);
    notOk(r.decision.action === p.FILL, `${r.decision.action} ${r.decision.outcome}`);
  }
});

test('RippleHire: the Others row lands on the hidden select the form submits', async () => {
  await withForm(ripplePage, {}, async (env) => {
    wireRipple(env.document, 'custom15', RIPPLE_CITIES);
    wireRipple(env.document, 'custom16', RIPPLE_CITIES);
    const emp = wireRipple(env.document, 'custom28', ['Acme Corp', 'Others']);
    await run_.runAutofill(rippleCtx(), null);
    deepEq(emp.log.clicks, ['Others']);
    eq(valueOf(env, '#custom28'), 'Others');
  });
});

test('RippleHire: the model never replaces a profile answer the widget has no row for; other fields still go to it', async () => {
  const asked = [];
  const forceAnswer = (f) => { asked.push(f.label); return /employer name/i.test(f.label) ? 'HDFC Bank Ltd' : 'Blue'; };
  const page = ripplePage.replace('</fieldset>', `<div class="form-group required show"><label for="col" class="control-label">Favourite colour :</label>
    <div class="input_field"><input type="text" class="form-control required show" name="col" id="col" required></div></div></fieldset>`);
  await withForm(page, { forceAnswer }, async (env) => {
    wireRipple(env.document, 'custom15', RIPPLE_CITIES);
    wireRipple(env.document, 'custom16', RIPPLE_CITIES);
    const emp = wireRipple(env.document, 'custom28', ['Acme Corp', 'HDFC Bank Ltd']);
    const result = await run_.runAutofill(rippleCtx(), null);
    await run_.forceAnswers(rippleCtx(), result.decisions);
    notOk(asked.some(l => /^employer name :/i.test(l)), `asked: ${asked.join(' | ')}`);
    deepEq(emp.log.clicks, [], 'HDFC is never clicked');
    ok(asked.some(l => /favourite colour/i.test(l)), `a question with no known answer still goes: ${asked.join(' | ')}`);
    eq(valueOf(env, '#col'), 'Blue');
    const d = byLabel(result.decisions, 'employer name :');
    eq(d.source, 'profile');
    eq(d.action, p.ASK, `${d.action} ${d.reason}`);
  });
});

test('RippleHire: a plain select behind aria-label="Select" keeps its label and fills as before', async () => {
  await withForm(ripplePage, {}, async (env) => {
    wireRipple(env.document, 'custom15', RIPPLE_CITIES);
    wireRipple(env.document, 'custom16', RIPPLE_CITIES);
    wireRipple(env.document, 'custom28', []);
    const rows = d.describeFields(d.findForm());
    const title = rows.find(r => r.el && r.el.id === 'custom21');
    eq(title.label, 'Title :');
    ok(title.required);
    deepEq(title.options.map(o => o.label), ['Dr.', 'Mr.', 'Ms.']);
  });
});

const VISA_FORM = `<form>
  <label for="fn">First Name</label><input id="fn" name="first_name">
  <label for="em">Email</label><input id="em" name="email" type="email">
  <label for="sms">I agree that Visa may reach out to me via SMS regarding my application and candidate experience. Message and data rates may apply. I can opt-out at any time. *</label>
  <select id="sms" required><option value="">Select</option><option>Yes</option><option>No</option></select>
  <label for="ai">Visa may use automated tools such as AI to support review of your application for this role, and if applicable, match you with relevant existing and future open roles. If you prefer not to have your application processed by these tools, you can opt-out. Opting out will not impact your eligibility for this role or to apply for relevant open roles. *</label>
  <select id="ai" required><option value="">Select</option><option>Yes</option><option>No</option></select>
  <label for="sp">Will you now or in the future require Visa sponsorship? *</label>
  <select id="sp" required><option value="">Select</option><option>Yes</option><option>No</option></select>
</form>`;
const visaRun = async (url) => {
  let out = null;
  await withForm(VISA_FORM, {}, async (env, sent) => {
    Object.defineProperty(globalThis, 'location', { value: new URL(url), writable: true, configurable: true, enumerable: true });
    // No company read from the page, as on the live form.
    const result = await run_.runAutofill(Object.assign({}, CTX, { jobCompany: '' }), null);
    const plan = sent.find(m => m.type === 'AF_PLAN');
    out = { result, labels: plan ? plan.payload.fields.map(f => f.label) : [] };
  });
  return out;
};

test('Visa\'s Workday form: questions naming Visa are not sponsorship questions; a real one still is', async () => {
  const { result, labels } = await visaRun('https://visa.wd5.myworkdayjobs.com/en-US/Visa/job/IN---Bengaluru-India/Sr-SW-Engineer_REF084891W/apply/applyManually');
  for (const needle of ['via SMS', 'automated tools']) {
    const d = byLabel(result.decisions, needle);
    notOk(d.sensitive, `${needle}: ${d.sensitive}`);
    notOk(/sponsorship/.test(d.reason || ''), d.reason);
    ok(labels.some(l => l.includes(needle)), `${needle} goes to be answered: ${labels.join(' | ').slice(0, 200)}`);
  }
  const real = byLabel(result.decisions, 'require Visa sponsorship');
  eq(real.sensitive, 'sponsorship');
  notOk(labels.some(l => /require Visa sponsorship/.test(l)), 'never sent to the model');
});

test('On another company\'s form, "Visa" in a question still reads as a visa', async () => {
  const { result } = await visaRun('https://acme.wd1.myworkdayjobs.com/en-US/Acme/job/India/Engineer_R1/apply');
  eq(byLabel(result.decisions, 'via SMS').sensitive, 'sponsorship');
});

test('CBRE: a current salary comes to the sidebar with an answer box, and what is typed there fills the field', async () => {
  const html = `<form>
      <label for="fn">First Name</label><input id="fn" name="first_name">
      <label for="em">Email</label><input id="em" name="email" type="email">
      <label for="cur">What is your current annual base salary? (INR) *</label><input id="cur" name="cur" required>
    </form>`;
  await withForm(html, {}, async (env, sent) => {
    const result = await run_.runAutofill(CTX, null);
    const d = byLabel(result.decisions, 'current annual base salary');
    eq(d.action, p.ASK, `${d.action}: ${d.reason}`);
    eq(valueOf(env, '#cur'), '', 'never guessed');
    const plan = sent.find(m => m.type === 'AF_PLAN');
    notOk(plan && plan.payload.fields.some(f => /salary/i.test(f.label)), 'never sent to the model');

    const { body } = panelFor(env, result);
    const row = Array.from(body.querySelectorAll('.tcv-af-row')).find(r => /current annual base salary/.test(r.textContent));
    ok(row && row.querySelector('input, textarea, select'), 'the row has an answer box');
    ok(!/salary expectation/.test(row.textContent), row.textContent.replace(/\s+/g, ' '));

    ok((await run_.answerField(d, '1200000', false)).ok);
    eq(valueOf(env, '#cur'), '1200000');
  });
});

test('"Ready to submit" shows the animated tick, played once: a redraw of the done card shows it finished', async () => {
  await withForm('<form><label for="fn">First Name</label><input id="fn"></form>', {}, async (env) => {
    const body = env.document.createElement('div');
    env.document.body.appendChild(body);
    const run = { status: 'running', steps: [], job: { role: 'Applied AI Engineer', company: 'OpenAI' } };
    ui.renderAgent(body, run, {});
    notOk(body.querySelector('.tcv-done-tick'), 'no tick while running');
    ui.renderAgent(body, Object.assign({}, run, { status: 'done' }), {});
    const tick = body.querySelector('.tcv-af-auto-title-done .tcv-done-tick');
    ok(tick, 'the tick is drawn');
    notOk(tick.classList.contains('tcv-done-tick-still'), 'it plays the first time');
    eq(body.querySelector('.tcv-af-auto-title-done').textContent.trim(), 'Ready to submit');
    ui.renderAgent(body, Object.assign({}, run, { status: 'done', message: 'again' }), {});
    ok(body.querySelector('.tcv-done-tick').classList.contains('tcv-done-tick-still'), 'a redraw does not replay it');
  });
});

test('pageRecord: a page\'s answers as data — never a skipped field or a password', () => {
  const rec = run_.pageRecord([
    { label: 'Legal Name', action: p.FILL, value: 'Ada Lovelace', source: 'profile' },
    { label: 'Notice period', action: p.SUGGEST, value: '30 days', shown: '30 Days', source: 'ai', reason: 'from your resume' },
    { label: 'Password', action: p.ASK, value: '', kind: 'password' },
    { label: 'Fax', action: p.SKIP, value: '' },
    { label: 'Why us?', action: p.FILL, value: 'x'.repeat(400), source: 'ai_written' },
    { label: 'Social Security Number', action: p.FILL, value: '123-45-6789', source: 'you' },
  ], { key: 'k', title: 'Application Questions' });
  eq(rec.key, 'k');
  eq(rec.title, 'Application Questions');
  deepEq(rec.rows.map(r => r.label), ['Legal Name', 'Notice period', 'Why us?']);
  eq(rec.rows[1].value, '30 Days', 'what the form shows');
  eq(rec.rows[1].source, 'ai');
  eq(rec.rows[1].action, p.SUGGEST);
  eq(rec.rows[2].value.length, 200, 'long answers are cut');
});

test('the agent\'s finished screen: this page in full, earlier pages folded and read-only, the steps folded', async () => {
  await withForm('<form><label for="fn">First Name</label><input id="fn"></form>', {}, async (env) => {
    const body = env.document.createElement('div');
    env.document.body.appendChild(body);
    const decisions = [{ label: 'Resume', action: p.DOCUMENT, value: 'resume.pdf' },
                       { label: 'Phone Number', action: p.FILL, value: '+91 8240044652', source: 'profile' }];
    const pages = [
      { key: 'p1', title: 'My Information', rows: [{ label: 'Legal Name', value: 'Ada Lovelace', action: p.FILL, source: 'profile' }] },
      { key: 'p2', title: 'Application Questions', rows: [
        { label: 'Notice period', value: '30 days', action: p.SUGGEST, source: 'ai' },
        { label: 'Degree', value: 'B.E.', action: p.FILL, source: 'saved_answer' }] },
      { key: 'here', title: 'Review', rows: [{ label: 'Phone Number', value: '+91 8240044652', action: p.FILL, source: 'profile' }] },
    ];
    ui.renderResults(body, { decisions }, CTX, {
      onFill() {},
      auto: { state: 'done', message: 'Reached the review page.', blockers: [],
              job: { role: 'Applied AI Engineer', company: 'OpenAI' }, pages, currentKey: 'here',
              steps: [{ kind: 'start', label: 'Started' }, { kind: 'done', label: 'Reached the review page' }] },
    });
    const panel = body.querySelector('.tcv-af-panel');
    ok(panel.firstElementChild.classList.contains('tcv-af-auto-done'), 'the done card comes first');
    eq(body.querySelector('.tcv-agent-job').textContent.trim(), 'Applied AI Engineer · OpenAI');
    ok(body.querySelector('#tcvAfBody .tcv-af-jump'), 'this page\'s rows are the live, editable ones');
    const folds = Array.from(body.querySelectorAll('.tcv-af-page-fold'));
    deepEq(folds.map(f => f.querySelector('summary').textContent.replace(/\s+/g, ' ').trim()),
      ['Page 2 — Application Questions · 1 filled 1 to review', 'Page 1 — My Information · 1 filled'],
      'newest first, and never the page on screen twice');
    ok(folds.every(f => !f.open), 'folded');
    ok(!folds.some(f => f.querySelector('.tcv-af-jump, .tcv-af-change, .tcv-af-forget, input, select')), 'read-only');
    ok(/from AI/.test(folds[0].textContent), 'where each answer came from');
    ok(/go Back to this page/.test(folds[0].textContent));
    const steps = body.querySelector('.tcv-agent-steps-fold');
    ok(steps && /How the agent got here \(2 steps\)/.test(steps.querySelector('summary').textContent));
    eq(steps.querySelectorAll('.tcv-agent-steps li').length, 2);

    // No page of its own on screen: the agent card lists every page above its steps.
    ui.renderAgent(body, { status: 'done', steps: [{ kind: 'done', label: 'Reached the review page' }], pages, job: {} }, {});
    eq(body.querySelectorAll('.tcv-af-page-fold').length, 3);
    ok(body.querySelector('.tcv-agent-steps'), 'the step log still shows');
    // While it runs, no pages.
    ui.renderAgent(body, { status: 'running', steps: [], pages, job: {} }, {});
    eq(body.querySelectorAll('.tcv-af-page-fold').length, 0);
  });
});

test('Phone "including country code" gets +91 and the number; a number-only WhatsApp box gets the number alone', async () => {
  const html = `<form>
      <label for="fn">First Name</label><input id="fn" name="first_name">
      <label for="ph">Phone*</label><div>Please list your phone number including country code</div>
      <input id="ph" name="phone" type="tel" required>
      <label for="wa">What's APP Number*</label><div>Please list your what's app number</div>
      <input id="wa" name="whatsapp" type="number" required>
    </form>`;
  const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank, { phone: '+91 8240044652' }) });
  await withForm(html, {}, async (env, sent) => {
    const result = await run_.runAutofill(ctx, null);
    eq(valueOf(env, '#ph'), '+91 8240044652');
    eq(valueOf(env, '#wa'), '8240044652');
    eq(byLabel(result.decisions, "What's APP").source, 'profile');
    eq(byLabel(result.decisions, "What's APP").outcome, 'ok');
    const plan = sent.find(m => m.type === 'AF_PLAN');
    notOk(plan && plan.payload.fields.some(f => /phone|app number/i.test(f.label)), 'neither goes to the model');
  });
});

test('a current salary saved on the profile fills the form, and is never sent to the model', async () => {
  const html = `<form>
      <label for="fn">First Name</label><input id="fn" name="first_name">
      <label for="cur">What is your current annual base salary? (INR) *</label><input id="cur" name="cur" required>
      <label for="ctc">Current CTC ( in INR )*</label><input id="ctc" name="ctc" type="number" min="0" required>
      <label for="exp">Expected salary *</label><input id="exp" name="exp" required>
    </form>`;
  const ctx = Object.assign({}, CTX, {
    answerBank: Object.assign({}, CTX.answerBank, { current_salary: '1200000', expected_salary: '1800000' }),
  });
  await withForm(html, {}, async (env, sent) => {
    const result = await run_.runAutofill(ctx, null);
    eq(valueOf(env, '#cur'), '1200000');
    eq(valueOf(env, '#ctc'), '1200000');
    eq(valueOf(env, '#exp'), '1800000');
    eq(byLabel(result.decisions, 'Current CTC').source, 'profile');
    const plan = sent.find(m => m.type === 'AF_PLAN');
    notOk(plan && plan.payload.fields.some(f => /salary|ctc/i.test(f.label)), 'never sent to the model');
  });
});

test('Workday checkbox list: the answer\'s row, drawn a moment late, is clicked by its words', async () => {
  await withForm(WD_GENDER_PAGE, {}, async (env) => {
    const log = wireCheckboxList(env.document, 'genderIdentities', WD_GENDER_LIST);
    wireCheckboxList(env.document, 'pronouns', ['He', 'She']);
    const result = await run_.runAutofill(manCtx(), null);
    const d = byLabel(result.decisions, 'gender identity');
    deepEq(log.clicks, ['Male'], `${d.action} ${d.outcome} ${d.reason}`);
    eq(pillsOf(env.document, 'genderIdentities'), 'Male');
    eq(d.action, p.FILL);
    eq(d.outcome, 'ok');
  });
});

test('Workday checkbox list: a retry never clicks a ticked row again, which would untick it', async () => {
  await withForm(WD_GENDER_PAGE, {}, async (env) => {
    // Ticked, and no tag on the page: the write reads as failed, so it is retried.
    const log = wireCheckboxList(env.document, 'genderIdentities', ['Female', 'Male'], { noPill: true });
    await run_.runAutofill(manCtx(), null);
    eq(log.clicks.filter(c => c === 'Male').length, 1, `clicks: ${log.clicks.join(', ')}`);
  });
});

test('Workday checkbox list: an answer with no row on the list clicks nothing and goes to the person', async () => {
  await withForm(WD_GENDER_PAGE, {}, async (env) => {
    const log = wireCheckboxList(env.document, 'genderIdentities', ['Option A', 'Option B', 'Option C']);
    const result = await run_.runAutofill(manCtx(), null);
    const d = byLabel(result.decisions, 'gender identity');
    deepEq(log.clicks, [], 'nothing clicked');
    eq(d.action, p.ASK, `${d.action} ${d.outcome} ${d.reason}`);
  });
});

// The panel: a row filled from a saved answer can be changed or forgotten
// where it is seen; one set aside as no answer for this list says so.
// SpaceX's Greenhouse Citizenship Status: the U.S. federal list.
const addSpacexCitizen = env => env.document.querySelector('form').insertAdjacentHTML('beforeend', `
  <label for="q_citizen">Citizenship Status</label>
  <select id="q_citizen"><option value="">Select…</option>
    ${SAVED_US_LIST.map(o => `<option>${o}</option>`).join('')}</select>`);
const savedDacaCtx = () => Object.assign({}, CTX, {
  answerBank: Object.assign({}, CTX.answerBank, { nationality: 'India' }),
  savedSensitive: [{ question: 'Citizenship Status', answer: SAVED_DACA,
                     variants: [{ options: SAVED_US_LIST, answer: SAVED_DACA }] }],
});
const panelFor = (env, result) => {
  const body = env.document.createElement('div');
  env.document.body.appendChild(body);
  let refreshed = 0;
  const handlers = { onRefresh: () => { refreshed++; ui.renderResults(body, result, CTX, handlers); } };
  ui.renderResults(body, result, CTX, handlers);
  return { body, refreshes: () => refreshed };
};
const tick = () => new Promise(r => setTimeout(r, 0));

test('Panel: Forget on a row filled from a saved answer forgets the answer for that kind of list', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env, sent) => {
    addSpacexCitizen(env);
    const result = await run_.runAutofill(savedDacaCtx(), null);
    const d = byLabel(result.decisions, 'citizenship status');
    eq(d.source, 'saved_answer');
    eq(valueOf(env, '#q_citizen'), SAVED_DACA);
    const panel = panelFor(env, result);
    ok(panel.body.querySelector('.tcv-af-change'), 'Change is offered');
    const forget = panel.body.querySelector('.tcv-af-forget');
    ok(forget, 'Forget is offered');
    forget.click();
    for (let i = 0; i < 5 && !panel.refreshes(); i++) await tick();
    const msg = sent.find(m => m.type === 'AF_FORGET_ANSWER');
    ok(msg, 'the forget goes to the store');
    eq(msg.payload.question, 'Citizenship Status');
    deepEq(msg.payload.options, SAVED_US_LIST);
    ok(d.forgotten);
    notOk(panel.body.querySelector('.tcv-af-forget'), 'nothing left to forget');
    eq(valueOf(env, '#q_citizen'), SAVED_DACA, 'the field keeps what it shows');
  });
});

test('Panel: Change fills an option of this list and saves it for this kind of list', async () => {
  await withForm(fixtures.GREENHOUSE, {}, async (env, sent) => {
    addSpacexCitizen(env);
    const result = await run_.runAutofill(savedDacaCtx(), null);
    const panel = panelFor(env, result);
    panel.body.querySelector('.tcv-af-change').click();
    const form = panel.body.querySelector('.tcv-af-change-form');
    notOk(form.hidden, 'Change opens the answer box');
    const select = form.querySelector('.tcv-af-ask-select');
    ok(select, 'with the options of this list');
    select.value = SAVED_US_LIST[1];
    form.querySelector('.tcv-af-ask-save').click();
    for (let i = 0; i < 50 && !sent.some(m => m.type === 'AF_SAVE_ANSWERS'); i++) await tick();
    eq(valueOf(env, '#q_citizen'), SAVED_US_LIST[1]);
    const save = sent.find(m => m.type === 'AF_SAVE_ANSWERS');
    ok(save, 'the new answer is saved');
    eq(save.payload.answers[0].answer, SAVED_US_LIST[1]);
    deepEq(save.payload.answers[0].options, SAVED_US_LIST);
  });
});

test('Panel: a saved answer set aside on the Workday country list is said so, with Forget it', async () => {
  await withForm(WD_CITIZENSHIP_PAGE, {}, async (env, sent) => {
    wireWorkdayCitizenship(env);
    const result = await run_.runAutofill(savedDacaCtx(), null);
    eq(pillsOf(env.document, 'citizenshipStatus'), 'India › Citizen');
    const d = byLabel(result.decisions, 'citizenship status');
    ok(d.setAside, 'the set-aside answer is kept on the decision');
    deepEq(d.setAside.options, SAVED_US_LIST);
    const panel = panelFor(env, result);
    const aside = panel.body.querySelector('.tcv-af-aside');
    ok(aside && /isn't on this list/.test(aside.textContent), 'the panel says so');
    aside.querySelector('.tcv-af-forget').click();
    for (let i = 0; i < 5 && !panel.refreshes(); i++) await tick();
    const msg = sent.find(m => m.type === 'AF_FORGET_ANSWER');
    ok(msg, 'Forget it goes to the store');
    deepEq(msg.payload.options, SAVED_US_LIST, 'the answer for the U.S. list, which was set aside');
  });
});

test('Workday nationality: an answer saved from a country list is picked from the opened list', async () => {
  await withForm(WD_CITIZENSHIP_PAGE, {}, async (env) => {
    const log = wireWorkdayCitizenship(env);
    const ctx = Object.assign({}, CTX, {
      savedSensitive: [{ question: 'Primary Nationality', answer: 'Singapore',
                         variants: [{ options: ['India', 'Singapore', 'United States'], answer: 'Singapore' }] }],
    });
    const result = await run_.runAutofill(ctx, null);
    eq(pillsOf(env.document, 'primaryNationality'), 'Singapore');
    eq(byLabel(result.decisions, 'primary nationality').source, 'saved_answer');
    void log;
  });
});

const WD_SCHOOLS = [
  { school: 'Indian Institute of Technology Delhi', degree: 'M.Tech (Master of Technology)',
    field: 'Chemical Engineering', gpa: '', from: '2023', to: '2025' },
  { school: 'NIT Durgapur', degree: 'B.Tech (Bachelor of Technology)', field: 'Computer Science',
    gpa: '8.1/10', from: '2019', to: '2023' },
];
const eduBlock = (doc, n) => doc.querySelector(`[aria-labelledby="Education-${n}-panel"]`);
const eduVal = (block, name) => block.querySelector(`[name="${name}"]`).value;
const eduField = block => Array.from(block.querySelectorAll(
  '[data-automation-id="formField-fieldOfStudy"] [data-automation-id="selectedItem"]')).map(n => n.textContent).join(' | ');
const eduYear = (block, which) => block.querySelector(`[id$="--${which}-dateSectionYear-input"]`).value;

test('Workday education: "Add" opens a block per school, each filled from the profile', async () => {
  await withForm(WD_EDUCATION_PAGE, {}, async (env) => {
    const log = wireWorkdayEducation(env);
    const ctx = Object.assign({}, CTX, {
      answerBank: Object.assign({}, CTX.answerBank, { gpa: '8.7/10' }),
      facts: { educationEntries: WD_SCHOOLS },
    });
    const result = await run_.runAutofill(ctx, null);
    const doc = env.document;

    const b1 = eduBlock(doc, 1), b2 = eduBlock(doc, 2);
    ok(b1 && b2, 'two blocks added, one per school');
    notOk(eduBlock(doc, 3), 'no empty third block');
    eq(log.eduAdds, 2);
    eq(eduVal(b1, 'schoolName'), 'Indian Institute of Technology Delhi');
    eq(b1.querySelector('[data-automation-id="formField-degree"] button').textContent, 'MTECH',
       'M.Tech takes the list\'s own MTECH');
    // Workday's prompt: committed only as a clicked pill — typed text is erased.
    eq(eduField(b1), 'Chemical Engineering', 'searched with Enter and clicked');
    eq(eduField(b2), 'Computer Science', 'the exact result, not the highlighted "Computational Science & Engineering"');
    eq(log.letterKeys, 0, 'no key-by-key typing — Workday ignores it');
    eq(eduVal(b1, 'gradeAverage'), '8.7/10', 'the first school falls back to the profile GPA');
    eq(eduYear(b1, 'firstYearAttended'), '2023');
    eq(eduYear(b1, 'lastYearAttended'), '2025');

    eq(eduVal(b2, 'schoolName'), 'NIT Durgapur', 'block 2 is school 2');
    eq(b2.querySelector('[data-automation-id="formField-degree"] button').textContent, 'BTECH',
       'B.Tech takes BTECH, never MTECH');
    eq(eduVal(b2, 'gradeAverage'), '8.1/10', 'its own GPA');
    eq(eduYear(b2, 'lastYearAttended'), '2023');

    eq(log.expAdds, 0, "Work Experience's Add is never pressed without jobs");
    eq(log.next, 0, 'never Save and Continue');
    const rows = result.decisions.filter(x => String(x.key).startsWith('repeater:education'));
    eq(rows.length, 2);
    ok(rows.every(x => x.action === p.FILL), rows.map(x => `${x.label}: ${x.reason}`).join(' | '));
  });
});

// The user's own profile, from the NVIDIA reports (Oct 2026).
const NVIDIA_SCHOOLS = [
  { school: 'Jadavpur University, Kolkata', degree: 'Bachelor of Technology', field: 'Chemical Engineering',
    gpa: '7.5', from: '2023', to: '2027' },
  { school: 'Hariyana Vidya Mandir, Kolkata', degree: 'Higher Secondary', field: '',
    gpa: '9.0', from: '2020', to: '2022' },
];

test('Workday education: Degree waits for its options to load past "Select One"', async () => {
  await withForm(WD_EDUCATION_PAGE, {}, async (env) => {
    wireWorkdayEducation(env, { degreeLoadMs: 300 });
    const ctx = Object.assign({}, CTX, { facts: { educationEntries: NVIDIA_SCHOOLS } });
    await run_.runAutofill(ctx, null);
    const doc = env.document;
    const degree = n => eduBlock(doc, n).querySelector('[data-automation-id="formField-degree"] button').textContent;
    eq(degree(1), 'BTECH', 'Bachelor of Technology → BTECH, once the real options load');
    eq(degree(2), 'High School', 'Higher Secondary → High School');
  });
});

// A Workday degree list with nothing like high school (Nov 2026), complete.
const WD_DEGREES_NO_SCHOOL = ['Bachelors of Management and Engineering', 'Diploma', 'Certificate/Technical degree',
  'Associates', 'Bachelors', 'Post-Graduate', 'Masters', 'Master of Business Administration', 'Doctorate',
  'Doctor of Medicine', 'Doctor of Veterinary Medicine', 'Juris Doctorate'];

test('Workday education: Higher Secondary takes "Diploma" on a list with nothing like high school', async () => {
  const asked = [];
  const forceAnswer = (f) => { asked.push(f.label); return /^Degree/.test(f.label) ? 'Bachelors' : null; };
  await withForm(WD_EDUCATION_PAGE, { forceAnswer }, async (env) => {
    wireWorkdayEducation(env, { degrees: WD_DEGREES_NO_SCHOOL });
    const ctx = Object.assign({}, CTX, { facts: { educationEntries: NVIDIA_SCHOOLS } });
    await run_.runAutofill(ctx, null);
    const degree = n => eduBlock(env.document, n).querySelector('[data-automation-id="formField-degree"] button').textContent;
    eq(degree(1), 'Bachelors', 'the B.Tech keeps its own level');
    eq(degree(2), 'Diploma', 'the rule answers it, not the model');
    notOk(asked.some(l => /^Degree/.test(l)), `the model is not asked: ${asked.join(' | ')}`);
  });
});

test('Workday education: a list that has high school takes it, not "Diploma"', async () => {
  await withForm(WD_EDUCATION_PAGE, {}, async (env) => {
    wireWorkdayEducation(env, { degrees: WD_DEGREES_NO_SCHOOL.concat('High School') });
    const ctx = Object.assign({}, CTX, { facts: { educationEntries: NVIDIA_SCHOOLS } });
    await run_.runAutofill(ctx, null);
    const degree = eduBlock(env.document, 2).querySelector('[data-automation-id="formField-degree"] button').textContent;
    eq(degree, 'High School');
  });
});

test('a search box showing "Diploma" before its high-school row is not answered with "Diploma"', async () => {
  const page = WD_GENDER_PAGE.replace("Voluntary Disclosures", 'My Information').replace(wdPrompt('genderIdentities', 'Gender Identity'), wdPrompt('degree', 'Degree'));
  await withForm(page, {}, async (env) => {
    const log = wireCheckboxList(env.document, 'degree', ['Diploma', 'Bachelors', 'High School']);
    wireCheckboxList(env.document, 'pronouns', ['He', 'She']);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank, { degree: 'Higher Secondary' }) });
    const result = await run_.runAutofill(ctx, null);
    const d = byLabel(result.decisions, 'degree');
    deepEq(log.clicks, ['High School'], `clicks: ${log.clicks.join(', ')}; ${d && d.action} ${d && d.source} ${d && d.outcome} ${d && d.reason}; ${result.decisions.length} decisions`);
  });
});

test('Workday education: a Degree the rules cannot match is chosen by the model from the list', async () => {
  // Visa (Oct 2026): no rule matched its degree list, the Degree stayed
  // "Select One" and auto-apply stopped. Here: a B.E. against NVIDIA's list,
  // which has BTECH but no B.E. and no "Bachelor's Degree".
  const asked = [];
  const forceAnswer = (f) => {
    asked.push(f);
    return /^Degree/.test(f.label) && f.options.includes('BTECH') ? 'BTECH' : null;
  };
  await withForm(WD_EDUCATION_PAGE, { forceAnswer }, async (env) => {
    wireWorkdayEducation(env);
    const schools = [Object.assign({}, NVIDIA_SCHOOLS[0], { degree: 'Bachelor of Engineering' }), NVIDIA_SCHOOLS[1]];
    const ctx = Object.assign({}, CTX, { facts: { educationEntries: schools } });
    const result = await run_.runAutofill(ctx, null);
    const degree = n => eduBlock(env.document, n).querySelector('[data-automation-id="formField-degree"] button').textContent;
    eq(degree(1), 'BTECH', "the model's pick, from the list");
    eq(degree(2), 'High School', 'the rules still answer what they can — no model call for it');
    eq(asked.length, 1, `one call: ${asked.map(f => f.label).join(' | ')}`);
    ok(/Jadavpur/.test(asked[0].label) && /Bachelor of Engineering/.test(asked[0].label),
       `asked for THIS school's degree: ${asked[0].label}`);
    ok(asked[0].options.includes('BTECH'), 'with the options read from the list');
    const row = result.decisions.find(x => String(x.key) === 'repeater:education:0');
    eq(row.source, 'ai_forced');
    ok(/Degree picked by AI/.test(row.reason), row.reason);
  });
});

test('Workday education: a Field of Study that Enter already selected counts as filled', async () => {
  await withForm(WD_EDUCATION_PAGE, {}, async (env) => {
    const log = wireWorkdayEducation(env, { enterSelects: true });
    const ctx = Object.assign({}, CTX, { facts: { educationEntries: NVIDIA_SCHOOLS } });
    const logged = [];
    const info = console.info, group = console.groupCollapsed;
    console.groupCollapsed = (...a) => { logged.push(a.join(' ')); };
    let result;
    try { result = await run_.runAutofill(ctx, null); } finally { console.groupCollapsed = group; console.info = info; }
    eq(eduField(eduBlock(env.document, 1)), 'Chemical Engineering', 'one pill — never clicked off');
    eq(log.enterSelected, 1);
    notOk(logged.some(l => /did not commit: Field of Study/.test(l)), 'no false "did not commit"');
    const row = result.decisions.find(x => String(x.key) === 'repeater:education:0');
    eq(row.action, p.FILL, row.reason);
  });
});

test('Workday education: Field of Study is clicked while Workday hides the page root from screen readers', async () => {
  await withForm(WD_EDUCATION_PAGE, {}, async (env) => {
    wireWorkdayEducation(env, { hideRoot: true });
    const ctx = Object.assign({}, CTX, { facts: { educationEntries: WD_SCHOOLS } });
    await run_.runAutofill(ctx, null);
    eq(eduField(eduBlock(env.document, 1)), 'Chemical Engineering');
    eq(eduField(eduBlock(env.document, 2)), 'Computer Science');
  });
});

test('Workday education: a block already showing a school takes that school', async () => {
  await withForm(WD_EDUCATION_PAGE, {}, async (env) => {
    wireWorkdayEducation(env);
    const doc = env.document;
    doc.getElementById('edu-add').click();                       // Workday's resume read made block 1…
    eduBlock(doc, 1).querySelector('[name="schoolName"]').value = 'NIT Durgapur';   // …for school 2
    const ctx = Object.assign({}, CTX, { facts: { educationEntries: WD_SCHOOLS } });
    await run_.runAutofill(ctx, null);
    eq(eduYear(eduBlock(doc, 1), 'lastYearAttended'), '2023', 'block 1 completed as NIT Durgapur');
    eq(eduVal(eduBlock(doc, 2), 'schoolName'), 'Indian Institute of Technology Delhi', 'the other school gets a new block');
  });
});

// Workday's "Type to Add Skills" (NVIDIA, Oct 2026): typing does not search;
// Enter shows checkbox results for the current text; clicking a row TOGGLES
// its pill (a second click removes it); the list stays open; blur erases any
// unpicked text. "Deep Learning" starts selected, as Workday's resume read does.
const WD_SKILL_CATALOG = ['Machine Learning (ML)', 'Machine Learning Methods', 'AWS Machine Learning',
  'Deep Learning', 'AWS Deep Learning AMIs', 'Deep Learning Algorithms', 'Python (Programming Language)',
  'Python', 'Pythonic', 'SQL', 'Neural Networks', 'Natural Language Processing (NLP)'];
const WD_SKILLS_PAGE = `
  <div data-automation-id="applyFlowPage"><h2>My Experience</h2>
  <div data-automation-id="applyFlowMyExpPage">
    <div data-automation-id="formField-email"><label for="wd-email">Email</label><input id="wd-email" type="email"></div>
    <div data-automation-id="formField-name"><label for="wd-name">Legal Name</label><input id="wd-name" type="text"></div>
    <div data-automation-id="formField-skills"><label for="wd-skills">Type to Add Skills</label>
      <div data-automation-id="multiSelectContainer">
        <ul role="listbox" data-automation-id="selectedItemList" aria-label="items selected"><li role="presentation" data-automation-id="menuItem"><div role="option" data-automation-id="selectedItem" aria-label="Deep Learning, press delete to clear value.">Deep Learning</div></li></ul>
        <div data-automation-id="multiselectInputContainer">
          <input data-automation-id="searchBox" id="wd-skills" type="text" placeholder="Search"></div></div></div>
  </div><div id="wd-portal"></div></div>`;

// opts.searchMs: Workday's server search — results appear this long after Enter.
// opts.redrawMs: results are drawn, then redrawn (rows replaced) this long after.
// opts.innerOnly: only an element INSIDE each row listens for the click, as a
// checkbox row may — a click on the row element itself does nothing.
function wireWorkdaySkills(env, opts = {}) {
  const doc = env.document;
  const input = doc.getElementById('wd-skills');
  const pills = doc.querySelector('[data-automation-id="selectedItemList"]');
  const portal = doc.getElementById('wd-portal');
  const log = { letterKeys: 0, untoggled: [] };
  const picked = () => Array.from(pills.querySelectorAll('[data-automation-id="selectedItem"]')).map(n => n.textContent);
  // A clicked skill is saved to Workday's server first ("pill-REMOTE_SKILL-…"
  // in the real markup), and the reply REDRAWS the pills from the selection as
  // it stood at that click, plus the new skill. A second click before the
  // first reply therefore loses the first skill: its reply never included it.
  // That is "each new skill erases the previous one" (NVIDIA, Oct 2026).
  const win = doc.defaultView;
  const draw = (names) => {
    pills.innerHTML = names.map(n => `<li role="presentation" data-automation-id="menuItem"><div role="option" data-automation-id="selectedItem" aria-label="${n}, press delete to clear value.">${n}</div></li>`).join('');
  };
  const toggle = (name) => {
    const atClick = picked();
    const next = atClick.includes(name) ? atClick.filter(n => n !== name) : atClick.concat([name]);
    if (atClick.includes(name)) log.untoggled.push(name);
    win.setTimeout(() => draw(next), 120);                    // the server round trip
  };
  const render = (items) => {
    if (!items.length) { portal.innerHTML = '<ul role="listbox"><li>No Items.</li></ul>'; return; }
    portal.innerHTML = '<ul role="listbox">' + items.map(o =>
      `<li role="option" data-automation-id="promptOption" data-automation-label="${o}">`
      + `<div data-automation-id="promptLeafNode"><span class="box"></span><span>${o}</span></div></li>`).join('') + '</ul>';
    for (const li of portal.querySelectorAll('[role=option]')) {
      const target = opts.innerOnly ? li.querySelector('span:last-child') : li;
      target.addEventListener('mousedown', (e) => {
        if (opts.innerOnly && e.target !== target) return;
        toggle(li.textContent);
      });
    }
  };
  input.addEventListener('keydown', (e) => {
    if (/^[a-z]$/i.test(e.key)) log.letterKeys++;
    if (e.key === 'Escape') { portal.innerHTML = ''; return; }
    if (e.key !== 'Enter') return;
    const words = input.value.toLowerCase().split(/\W+/).filter(Boolean);
    const items = WD_SKILL_CATALOG.filter(o => words.every(w => o.toLowerCase().includes(w)));
    const show = () => {
      render(items);
      if (opts.redrawMs) win.setTimeout(() => render(items), opts.redrawMs);   // rows replaced
    };
    if (opts.searchMs) win.setTimeout(show, opts.searchMs); else show();
  });
  input.addEventListener('blur', () => { input.value = ''; });
  log.picked = picked;
  return log;
}

test('Workday skills: each profile skill is searched with Enter and ticked once', async () => {
  await withForm(WD_SKILLS_PAGE, {}, async (env) => {
    const log = wireWorkdaySkills(env);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank,
      { top_skills: 'Machine Learning, Deep Learning, Python, Underwater Basket Weaving' }) });
    const result = await run_.runAutofill(ctx, null);
    deepEq(log.picked().sort(), ['Deep Learning', 'Machine Learning (ML)', 'Python'].sort());
    deepEq(log.untoggled, [], 'the already-selected Deep Learning is never clicked off');
    eq(log.letterKeys, 0, 'no key-by-key typing');
    eq(env.document.getElementById('wd-skills').value, '', 'nothing left in the box for Workday to erase');
    const row = byLabel(result.decisions, 'skills');
    eq(row.action, p.FILL);
    ok(/Underwater Basket Weaving/.test(row.reason || ''), `reports the skill Workday lacks: ${row.reason}`);
  });
});

test('Workday skills accumulate — adding one never erases the one before', async () => {
  const empty = WD_SKILLS_PAGE.replace(
    '<li role="presentation" data-automation-id="menuItem"><div role="option" data-automation-id="selectedItem" aria-label="Deep Learning, press delete to clear value.">Deep Learning</div></li>', '');
  await withForm(empty, {}, async (env) => {
    const log = wireWorkdaySkills(env);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank,
      { top_skills: 'Machine Learning, Deep Learning, NLP, Python' }) });
    await run_.runAutofill(ctx, null);
    deepEq(log.picked().sort(),
           ['Deep Learning', 'Machine Learning (ML)', 'Natural Language Processing (NLP)', 'Python'].sort(),
           'every skill kept, one after another');
    deepEq(log.untoggled, [], 'no skill was ticked off along the way');
    eq(env.document.getElementById('wd-skills').value, '');
  });
});

test('Workday skills: a slow search is waited for, not skipped', async () => {
  // NVIDIA: TensorFlow's results arrived just as the extension moved on to
  // PyTorch. Here results take far longer than the old wait.
  const empty = WD_SKILLS_PAGE.replace(/<li role="presentation"[\s\S]*?<\/li>/, '');
  await withForm(empty, {}, async (env) => {
    const log = wireWorkdaySkills(env, { searchMs: 400 });
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank,
      { top_skills: 'Machine Learning, Deep Learning, Python' }) });
    await run_.runAutofill(ctx, null);
    deepEq(log.picked().sort(), ['Deep Learning', 'Machine Learning (ML)', 'Python'].sort());
  });
});

test('Workday skills: ticked even when the results are redrawn and only the row\'s inside listens', async () => {
  const empty = WD_SKILLS_PAGE.replace(/<li role="presentation"[\s\S]*?<\/li>/, '');
  await withForm(empty, {}, async (env) => {
    const log = wireWorkdaySkills(env, { redrawMs: 40, innerOnly: true });
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank,
      { top_skills: 'Machine Learning, Deep Learning, Python' }) });
    await run_.runAutofill(ctx, null);
    deepEq(log.picked().sort(), ['Deep Learning', 'Machine Learning (ML)', 'Python'].sort());
    deepEq(log.untoggled, [], 'never clicked twice into an un-tick');
  });
});

// Greenhouse (Stripe, Oct 2026): Degree is a react-select-style box whose list
// names only levels. Opening shows the whole list; typing filters it. Every
// typed search is counted — the degree must be chosen from one open list.
const STRIPE_DEGREE_LIST = ["Associate's Degree", "Bachelor's Degree", 'Doctor of Medicine (M.D.)',
  'Doctor of Philosophy (Ph.D.)', "Engineer's Degree", 'High School', 'Juris Doctor (J.D.)',
  'Master of Business Administration (M.B.A.)', "Master's Degree"];
const STRIPE_DEGREE_FORM = `
<form id="application-form">
  <div class="field"><label for="first_name">First Name</label><input id="first_name" name="first_name"></div>
  <div class="field"><label for="email">Email</label><input id="email" type="email" name="email"></div>
  <div class="field">
    <label for="q_degree">Degree <abbr title="required">*</abbr></label>
    <div class="select__container">
      <div class="select__control"><div class="select__placeholder">Select...</div>
        <input role="combobox" id="q_degree" aria-haspopup="listbox" aria-autocomplete="list" aria-expanded="false"></div>
      <input type="hidden" name="question_degree" value="">
    </div>
  </div>
</form>`;

function wireStripeDegree(env) {
  const doc = env.document;
  const input = doc.getElementById('q_degree');
  const control = input.parentElement;
  const log = { opens: 0, typed: 0 };
  let menu = null;
  const close = () => { if (menu) menu.remove(); menu = null; input.setAttribute('aria-expanded', 'false'); };
  const render = (filter) => {
    if (!menu) {
      menu = doc.createElement('div');
      menu.id = 'q_degree-listbox';
      menu.setAttribute('role', 'listbox');
      control.parentElement.appendChild(menu);
      input.setAttribute('aria-controls', menu.id);
      input.setAttribute('aria-expanded', 'true');
    }
    const shown = STRIPE_DEGREE_LIST.filter(o => !filter || o.toLowerCase().includes(filter.toLowerCase()));
    menu.innerHTML = shown.map((o, i) => `<div role="option" id="deg-${i}" class="select__option">${o}</div>`).join('');
    for (const node of menu.querySelectorAll('[role=option]')) {
      const pick = () => {
        control.querySelector('.select__placeholder, .select__single-value').outerHTML =
          `<div class="select__single-value">${node.textContent}</div>`;
        control.parentElement.querySelector('input[type=hidden]').value = node.textContent;
        input.value = '';
        close();
      };
      node.addEventListener('mousedown', pick);
      node.addEventListener('click', pick);
    }
  };
  const open = () => { if (!menu) { log.opens++; render(''); } };
  input.addEventListener('mousedown', open);
  input.addEventListener('focus', open);
  input.addEventListener('input', () => { log.typed++; render(input.value); });
  return log;
}

test('Greenhouse degree: B.Tech picks "Bachelor\'s Degree" from one open list, no typed searches', async () => {
  await withForm(STRIPE_DEGREE_FORM, {}, async (env) => {
    const log = wireStripeDegree(env);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, CTX.answerBank,
      { degree: 'B.Tech (Bachelor of Technology)' }) });
    const result = await run_.runAutofill(ctx, null);
    const shown = env.document.querySelector('.select__single-value');
    ok(shown, `degree not committed: ${JSON.stringify(byLabel(result.decisions, 'degree'))}`);
    eq(shown.textContent, "Bachelor's Degree");
    eq(log.typed, 0, 'chosen from the open list — no search typed per spelling');
  });
});

// DoorDash's Greenhouse form (Oct 2026): react-selects whose options exist only
// while open, filtered by what is typed. Each `[id, label, options]`.
const DOORDASH_SELECTS = [
  ['q_worked', 'Have you worked at DoorDash?*',
    ['I have not worked at DoorDash', 'I am a previous employee', 'I am a previous DoorDash Dasher']],
  ['74710', 'What is your sex?', ['Woman', 'Man', 'Intersex', 'Prefer not to say']],
  ['74712', 'What is your sexual orientation?', ['Heterosexual/Straight', 'Gay or Lesbian', 'Bisexual', 'Prefer not to say']],
  ['74714', 'Would you describe yourself as neurodivergent?', ['Yes', 'No', 'Prefer not to say']],
];
const DOORDASH_FORM = `<form id="application-form">
  <div class="field"><label for="first_name">First Name</label><input id="first_name" name="first_name"></div>
  <div class="field"><label for="email">Email</label><input id="email" type="email" name="email"></div>
  ${DOORDASH_SELECTS.map(([id, label]) => `<div class="field">
    <label for="${id}">${label}</label>
    <div class="select__container"><div class="select__control"><div class="select__placeholder">Select...</div>
      <input role="combobox" id="${id}" aria-haspopup="listbox" aria-autocomplete="list" aria-expanded="false"></div>
    </div></div>`).join('')}
</form>`;

function wireDoorDashSelects(env) {
  const doc = env.document;
  for (const [id, , list] of DOORDASH_SELECTS) {
    const input = doc.getElementById(id);
    const control = input.parentElement;
    let menu = null;
    const close = () => { if (menu) menu.remove(); menu = null; input.setAttribute('aria-expanded', 'false'); };
    const render = (filter) => {
      if (!menu) {
        menu = doc.createElement('div');
        menu.id = `react-select-${id}-listbox`;
        menu.setAttribute('role', 'listbox');
        control.parentElement.appendChild(menu);
        input.setAttribute('aria-controls', menu.id);
        input.setAttribute('aria-expanded', 'true');
      }
      const shown = list.filter(o => !filter || o.toLowerCase().includes(filter.toLowerCase()));
      menu.innerHTML = shown.map((o, i) => `<div role="option" id="react-select-${id}-option-${i}" class="select__option">${o}</div>`).join('');
      for (const node of menu.querySelectorAll('[role=option]')) {
        const pick = () => {
          control.querySelector('.select__placeholder, .select__single-value').outerHTML =
            `<div class="select__single-value">${node.textContent}</div>`;
          input.value = '';
          close();
        };
        node.addEventListener('mousedown', pick);
        node.addEventListener('click', pick);
      }
    };
    const open = () => { if (!menu) render(''); };
    input.addEventListener('mousedown', open);
    input.addEventListener('focus', open);
    input.addEventListener('input', () => render(input.value));
  }
}
const ddShown = (env, id) => {
  const v = env.document.getElementById(id).closest('.select__container').querySelector('.select__single-value');
  return v ? v.textContent : '';
};

test('DoorDash: sex, orientation and "worked at DoorDash?" are picked from their open lists', async () => {
  await withForm(DOORDASH_FORM, {}, async (env, sent) => {
    wireDoorDashSelects(env);
    const ctx = Object.assign({}, CTX, { jobCompany: 'DoorDash', answerBank: Object.assign({}, CTX.answerBank,
      { gender: 'Cisgender man', lgbtq_identity: 'No' }) });
    const result = await run_.runAutofill(ctx, null);
    eq(ddShown(env, 'q_worked'), 'I have not worked at DoorDash',
       JSON.stringify(byLabel(result.decisions, 'worked at doordash')));
    // Typed "Male" matched nothing in "Woman / Man / …"; read whole, it is "Man".
    eq(ddShown(env, '74710'), 'Man', JSON.stringify(byLabel(result.decisions, 'your sex')));
    // The LGBTQ+ "No" was typed into the orientation list as "No".
    eq(ddShown(env, '74712'), 'Heterosexual/Straight');
    // Neurodivergence: sensitive, never to the model, the person's to answer.
    const neuro = byLabel(result.decisions, 'neurodivergent');
    eq(neuro.sensitive, 'demographic');
    notOk(sent.some(m => m.type === 'AF_PLAN' && (m.payload.fields || []).some(f => /neurodivergent/i.test(f.label))),
          'never sent to the model');
  });
});

// SuccessFactors (ExxonMobil, Oct 2026): closed sections, picklists that keep
// their choice in the input's title and open from their own button, a UI5
// date picker with its input in a shadow root, and pre-filled repeating rows.
const SF_FORM = `<form id="careerform">
  <div class="rcmFormSection">
    <h2><button type="button" class="topBar rcmFormSectionTopBar" aria-expanded="false" id="694:topBar">Job-Specific Information</button></h2>
    <div class="sectionContent sectionContentClosed" id="694:sectionContent" style="display:none">
      <label for="60:_txtFld">First Name</label><input id="60:_txtFld" name="firstName" type="text" aria-required="true">
      <label for="392:_input">Are you currently a member of the Board of Directors of any for-profit or non-profit organization?</label>
      <span class="sfCascadingPicklist"><div class="paginatedPicklistContainer fd-input-group fd-input-group--control">
        <input role="combobox" aria-owns="393:_listSelect" placeholder="No Selection" aria-expanded="false" aria-required="true"
          aria-label="Are you currently a member of the Board of Directors of any for-profit or non-profit organization?"
          title="Are you currently a member of the Board of Directors of any for-profit or non-profit organization?"
          class="rcmpaginatedselectinput fd-input" id="392:_input" type="text">
        <button type="button" class="rcmpaginatedselectbutton" id="392:_selectButton"></button></div></span>
      <label for="619:_datepicker">When are you available to start working?</label>
      <div id="619:_datepicker" class="datePicker"><div>
        <ui5-date-picker-xweb-calendar-widget accessible-name="When are you available to start working?" format-pattern="MM/dd/yyyy" required=""></ui5-date-picker-xweb-calendar-widget>
      </div></div>
      ${sfPicklist('381', 'What is your country/region of birth?', true)}
      ${sfPicklist('463', 'Have you previously worked for ExxonMobil, Imperial, Pioneer, Denbury or any its affiliates as an employee?', true)}
      ${sfPicklist('601', 'Country/Region where you obtained the highest education', true)}
      ${sfPicklist('594', 'Major/Field of study of highest education completed or in progress', true)}
      <label for="pwc">Have you ever been employed by PwC?</label><input id="pwc" type="text" aria-required="true">
      <label for="iy">If yes, please provide type of employment</label><input id="iy" type="text">
      <div id="440:_datepicker" class="datePicker"><div>
        <ui5-date-picker-xweb-calendar-widget id="pwcStart" accessible-name="Start Date" format-pattern="MM/dd/yyyy"></ui5-date-picker-xweb-calendar-widget>
      </div></div>
      <label for="454:_txtFld">Job Title</label><input id="454:_txtFld" name="titlePWC" type="text">
      <label for="yc">Year you obtained this citizenship</label><input id="yc" type="text">
    </div>
  </div>
  <div id="137:_bgElementContainer"><div class="rcmSectionComponent">
    <label for="141:_txtFld">Company Name</label><input id="141:_txtFld" name="VFLD6" type="text" aria-required="true">
  </div></div>
  <div id="207:_bgElementContainer"><div class="rcmSectionComponent">
    ${sfPicklist('212', 'Institution/University Country/Region', true, 'India')}
    ${sfPicklist('230', 'Degree', true, 'Bachelor')}
    ${sfPicklist('244', 'Major/Field of Study', true, 'Engineer-Chemical')}
  </div></div>
</form>`;

function sfPicklist(id, label, required, chosen) {
  return `<label for="${id}:_input">${label}</label>
    <span class="sfCascadingPicklist"><div class="paginatedPicklistContainer fd-input-group fd-input-group--control">
      <input role="combobox" aria-owns="${id}:_listSelect" placeholder="No Selection" aria-expanded="false"
        aria-required="${required}" aria-label="${label}" title="${chosen || label}"
        class="rcmpaginatedselectinput fd-input" id="${id}:_input" type="text">
      <button type="button" class="rcmpaginatedselectbutton" id="${id}:_selectButton"></button></div></span>`;
}

// One page of a long list on opening; typing searches the whole list, and the
// answer arrives later, like SuccessFactors' round trip to its server.
const SF_COUNTRIES = ['No Selection', 'Afghanistan', 'Albania', 'British Indian Ocean Territory', 'Canada', 'India', 'Nepal'];
const SF_MAJORS = ['No Selection', 'Engineer-Aerospace', 'Engineer-Chemical', 'Engineer-Mining'];

function wireSfList(doc, id, options, pageSize) {
  const input = doc.getElementById(`${id}:_input`);
  const listId = `${id}:_listSelect`;
  const draw = (rows) => {
    let list = doc.getElementById(listId);
    if (!list) {
      list = doc.createElement('ul');
      list.id = listId;
      list.setAttribute('role', 'listbox');
      doc.body.appendChild(list);
    }
    input.setAttribute('aria-expanded', 'true');
    list.innerHTML = rows.map((o, i) => `<li role="option" id="${id}:item${i}">${o}</li>`).join('');
    for (const li of list.querySelectorAll('li')) {
      li.addEventListener('click', () => {
        input.setAttribute('title', li.textContent === 'No Selection' ? input.getAttribute('aria-label') : li.textContent);
        input.value = li.textContent;
        list.remove();
        input.setAttribute('aria-expanded', 'false');
      });
    }
  };
  doc.getElementById(`${id}:_selectButton`).addEventListener('click', () => draw(options.slice(0, pageSize)));
  input.addEventListener('input', () => {
    const q = input.value.toLowerCase();
    setTimeout(() => {
      if (input.getAttribute('aria-expanded') === 'true') draw(options.filter(o => o.toLowerCase().includes(q)));
    }, 40);
  });
}

function wireSuccessFactors(env) {
  const doc = env.document;
  const bar = doc.getElementById('694:topBar');
  bar.addEventListener('click', () => {
    const content = doc.getElementById('694:sectionContent');
    content.className = 'sectionContent sectionContentOpen';
    content.style.display = '';
    bar.setAttribute('aria-expanded', 'true');
  });
  const input = doc.getElementById('392:_input');
  doc.getElementById('392:_selectButton').addEventListener('click', () => {
    if (doc.getElementById('393:_listSelect')) return;
    const list = doc.createElement('ul');
    list.id = '393:_listSelect';
    list.innerHTML = '<li>No Selection</li><li>Yes</li><li>No</li>';
    doc.body.appendChild(list);
    input.setAttribute('aria-expanded', 'true');
    for (const li of list.querySelectorAll('li')) {
      li.addEventListener('click', () => {
        input.setAttribute('title', li.textContent);
        input.value = li.textContent;
        list.remove();
        input.setAttribute('aria-expanded', 'false');
      });
    }
  });
  wireSfList(doc, '381', SF_COUNTRIES, 5);
  wireSfList(doc, '463', ['No Selection', 'No', 'Yes'], 3);
  wireSfList(doc, '601', SF_COUNTRIES, 5);
  wireSfList(doc, '594', SF_MAJORS, 2);
  // The UI5 date picker: nested shadow roots, no placeholder on the real input,
  // its value set from that input's change, and its own change event carrying
  // detail.value — which SuccessFactors' listener on the component reads.
  env.window.__dateErrors = [];
  env.window.eval(`
  customElements.define('ui5-date-picker-xweb-calendar-widget', class extends HTMLElement {
    connectedCallback() {
      if (this.shadowRoot) return;
      const root = this.attachShadow({ mode: 'open' });
      const inner = document.createElement('div');
      root.appendChild(inner);
      const innerRoot = inner.attachShadow({ mode: 'open' });
      innerRoot.innerHTML = '<input type="text" aria-label="' + this.getAttribute('accessible-name') + '"'
        + (this.hasAttribute('required') ? ' aria-required="true"' : '') + '>';
      this.value = '';
      innerRoot.querySelector('input').addEventListener('change', (e) => {
        this.value = e.target.value;
        this.dispatchEvent(new CustomEvent('change', { detail: { value: e.target.value } }));
      });
      this.addEventListener('change', (e) => {
        if (!e.detail) window.__dateErrors.push('a change event with no detail reached the component');
      });
    }
  });`);
  env.dom.reconfigure({ url: 'https://career4.successfactors.com/portalcareer' });
}

test('Capgemini: a slow country search commits; consent unlocks its question; an empty optional list is left', async () => {
  const pick = (id, label, opts) => sfPicklist(id, label, !!(opts && opts.required));
  await withForm(`<form id="careerform">
      <label for="fn">First Name</label><input id="fn" name="first_name">
      <label for="em">Email</label><input id="em" name="email" type="email">
      ${pick('9', 'Country of Residence', { required: true })}
      ${pick('21', 'I give my explicit consent for Capgemini Group to collect and process information about my gender for the purpose of observing our recruitment practices.')}
      ${pick('33', 'How do you identify?')}
      ${pick('25', 'I have a disability which I will need Capgemini to make reasonable adjustments for')}
    </form>`, {}, async (env) => {
    const doc = env.document;
    env.dom.reconfigure({ url: 'https://career5.successfactors.eu/careers' });
    const COUNTRIES_ = ['Afghanistan', 'British Indian Ocean Territory', 'Canada', 'India'];
    const draw = (id, rows) => {
      const input = doc.getElementById(`${id}:_input`);
      const old = doc.getElementById(`${id}:_listSelect`);
      if (old) old.remove();
      const list = doc.createElement('ul');
      list.id = `${id}:_listSelect`;
      list.innerHTML = rows.map((o, i) => `<li role="option" id="${id}:item${i}">${o}</li>`).join('');
      doc.body.appendChild(list);
      input.setAttribute('aria-expanded', 'true');
      for (const li of list.querySelectorAll('li')) {
        li.addEventListener('click', () => {
          input.setAttribute('title', li.textContent);
          input.value = li.textContent;
          list.remove();
          input.setAttribute('aria-expanded', 'false');
          input.dispatchEvent(new env.window.Event('picked'));
        });
      }
    };
    // Country: the first page on opening; a search answers only after 1.5 s.
    const country = doc.getElementById('9:_input');
    doc.getElementById('9:_selectButton').addEventListener('click', () => draw('9', COUNTRIES_.slice(0, 3)));
    country.addEventListener('input', () => {
      const q = country.value.toLowerCase();
      if (q) setTimeout(() => draw('9', COUNTRIES_.filter(c => c.toLowerCase().includes(q))), 1500);
    });
    // Consent unlocks "How do you identify?", disabled until then.
    const identify = doc.getElementById('33:_input');
    const identifyBtn = doc.getElementById('33:_selectButton');
    identify.disabled = true;
    identifyBtn.disabled = true;
    const consent = doc.getElementById('21:_input');
    doc.getElementById('21:_selectButton').addEventListener('click', () => draw('21', ['Yes', 'No']));
    consent.addEventListener('picked', () => {
      if (consent.getAttribute('title') === 'Yes') { identify.disabled = false; identifyBtn.disabled = false; }
    });
    identifyBtn.addEventListener('click', () => draw('33', ['Woman', 'Man', 'Prefer not to say']));
    // The disability list has no rows.
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK,
      { gender: 'Cisgender man', disability_status: "No, I don't have a disability" }) });
    const result = await run_.runAutofill(ctx, null);

    const title = id => doc.getElementById(`${id}:_input`).getAttribute('title');
    eq(title('9'), 'India', JSON.stringify(byLabel(result.decisions, 'country of residence')));
    eq(title('21'), 'Yes');
    eq(title('33'), 'Man', JSON.stringify(byLabel(result.decisions, 'how do you identify')));
    const disability = byLabel(result.decisions, 'i have a disability');
    eq(disability.action, p.SKIP, `${disability.action}: ${disability.reason}`);
    eq(doc.getElementById('25:_input').value, '', 'nothing typed left behind');
  });
});

test('EY: a country list whose first page stops at Dominica gets India by search, never Dominica', async () => {
  // The server matched "India" to the nearest name on that page (EY, Oct 2026).
  const FIRST_PAGE = ['No Selection', 'Afghanistan', 'Albania', 'Canada', 'Denmark', 'Dominica'];
  const ALL = FIRST_PAGE.concat(['India', 'Indonesia', 'Nepal']);
  await withForm(`<form id="careerform">
      <label for="fn">First Name</label><input id="fn" name="first_name">
      ${sfPicklist('71', 'Country of Residence:', true)}
      ${sfPicklist('72', 'Country of Residence - Permanent', true)}
    </form>`, { serverAnswers: { 'Country of Residence:': 'Dominica', 'Country of Residence - Permanent': 'Dominica' } },
  async (env) => {
    const doc = env.document;
    env.dom.reconfigure({ url: 'https://eyglobal.successfactors.eu/careers' });
    wireSfList(doc, '71', ALL, FIRST_PAGE.length);
    wireSfList(doc, '72', ['No Selection', 'Afghanistan', 'Dominica', 'Indonesia'], 3);
    const result = await run_.runAutofill(CTX, null);
    const title = id => doc.getElementById(`${id}:_input`).getAttribute('title');
    eq(title('71'), 'India', JSON.stringify(byLabel(result.decisions, 'country of residence')));
    // No India in the list at all: left empty, not the nearest name.
    notOk(['Dominica', 'Indonesia'].includes(title('72')), title('72'));
  });
});

// SuccessFactors' rows (Wipro, Oct 2026): empty, with an Add button, and State
// locked until Country is set.
const sfDate = (id, label, required) => `<label for="${id}:_datepicker">${label}</label>
  <div id="${id}:_datepicker" class="datePicker"><div>
    <ui5-date-picker-xweb-calendar-widget accessible-name="${label}" format-pattern="MM/dd/yyyy"${required ? ' required=""' : ''}></ui5-date-picker-xweb-calendar-widget></div></div>`;
const sfText = (id, label, required) => `<label for="${id}:_txtFld">${required ? '<span class="requiredField">*</span> ' : ''}${label}</label>
  <input id="${id}:_txtFld" type="text" aria-required="${!!required}">`;
const sfExperienceRow = n => `<div><div id="${n}:_sectionComponent" class="layoutWrapper row rcmSectionComponent">
    ${sfText(`${n}1`, 'Title', true)}${sfText(`${n}2`, 'Current Employer', true)}
    ${sfDate(`${n}3`, 'Start Date', true)}${sfDate(`${n}4`, 'End Date')}
    ${sfPicklist(`${n}5`, 'Country/Region', true)}${sfPicklist(`${n}6`, 'State', true)}${sfText(`${n}7`, 'City', true)}
  </div></div>`;
const SF_ROW_FORM = (experienceRows, educationRow) => `<form id="careerform">
  <label for="fn">First Name</label><input id="fn" name="first_name">
  <label for="em">Email</label><input id="em" name="email" type="email">
  <div class="rcmFormSection"><h2><button type="button" class="rcmFormSectionTopBar" aria-expanded="true"><span>Professional Experience</span></button></h2>
    <div class="sectionContent"><div id="150:_bgElementContainer">${experienceRows}</div>
    <div role="button" id="151:_addRowBtn" class="addRowButton">Add</div></div></div>
  <div class="rcmFormSection" ><h2 id="201:headerLabel"><button type="button" class="rcmFormSectionTopBar" aria-expanded="true"><span>Education</span></button></h2>
    <div class="sectionContent" role="group" aria-labelledby="201:headerLabel"><div id="200:_bgElementContainer">${educationRow}</div></div></div>
  <div class="rcmFormSection"><h2><button type="button" class="rcmFormSectionTopBar" aria-expanded="true"><span>Language Proficiency</span></button></h2>
    <div class="sectionContent"><div id="300:_bgElementContainer"><div><div class="rcmSectionComponent">${sfPicklist('301', 'Language', true)}</div></div></div></div></div>
</form>`;
const SF_EDUCATION_ROW = `<div><div class="rcmSectionComponent">
    ${sfPicklist('205', 'Education Type', true)}${sfPicklist('212', 'Degree', true)}${sfText('218', 'College/University', true)}
    ${sfPicklist('223', 'Major', true)}${sfDate('236', 'Start Date', true)}${sfDate('241', 'End Date', true)}
    ${sfText('250', 'Final Score (CGPA/Percentage)')}${sfPicklist('255', 'Country', true)}${sfDate('272', 'Year Of Passing', true)}
  </div></div>`;

function defineSfDatePicker(env) {
  env.window.eval(`customElements.define('ui5-date-picker-xweb-calendar-widget', class extends HTMLElement {
    connectedCallback() {
      if (this.shadowRoot) return;
      const root = this.attachShadow({ mode: 'open' });
      root.innerHTML = '<input type="text" aria-label="' + this.getAttribute('accessible-name') + '"'
        + (this.hasAttribute('required') ? ' aria-required="true"' : '') + '>';
      this.value = '';
      root.querySelector('input').addEventListener('change', (e) => { this.value = e.target.value; });
    }
  });`);
}
const sfDateValue = (doc, id) => doc.getElementById(`${id}:_datepicker`).querySelector('ui5-date-picker-xweb-calendar-widget').value;
const SF_JOBS = [
  { title: 'AI/ML Engineer', company: 'Zorba AI', location: 'Kolkata, West Bengal, India', from: '04/2024', to: '', current: true },
  { title: 'Data Analyst', company: 'Prospus', location: 'Pune, India', from: '06/2022', to: '03/2024', current: false },
];
const SF_SCHOOLS = [{ school: 'Jadavpur University', degree: 'B.Tech', field: 'Chemical Engineering', from: '2018', to: '2022', gpa: '7.5' }];

test('SuccessFactors: empty rows fill from the profile, one entry per row, adding a row for the next', async () => {
  const opens = [];
  const asked = [];
  const forceAnswer = (f) => { asked.push(f.label); return /^Education Type/.test(f.label) ? 'Graduate' : /^Country/.test(f.label) ? 'India' : null; };
  await withForm(SF_ROW_FORM(sfExperienceRow('16'), SF_EDUCATION_ROW), { forceAnswer }, async (env) => {
    const doc = env.document;
    env.dom.reconfigure({ url: 'https://career55.sapsf.eu/portalcareer' });
    defineSfDatePicker(env);
    const wire = (id, list) => {
      wireSfList(doc, id, list, 5);
      doc.getElementById(`${id}:_selectButton`).addEventListener('click', () => opens.push(id));
    };
    const wireRow = (n) => {
      wire(`${n}5`, ['No Selection', 'Canada', 'India']);
      const state = doc.getElementById(`${n}6:_input`);
      const stateBtn = doc.getElementById(`${n}6:_selectButton`);
      state.disabled = true; stateBtn.disabled = true;
      wire(`${n}6`, ['No Selection', 'Maharashtra', 'West Bengal']);
      // State unlocks once Country is picked.
      new env.window.MutationObserver(() => { state.disabled = false; stateBtn.disabled = false; })
        .observe(doc.getElementById(`${n}5:_input`), { attributes: true, attributeFilter: ['title'] });
    };
    wireRow('16');
    doc.getElementById('151:_addRowBtn').addEventListener('click', () => {
      const box = doc.createElement('div');
      box.innerHTML = sfExperienceRow('17');
      doc.getElementById('150:_bgElementContainer').appendChild(box.firstElementChild);
      wireRow('17');
    });
    wire('205', ['No Selection', 'Graduate', 'Post Graduate']);
    wire('212', ['No Selection', "Bachelor's Degree", "Master's Degree"]);
    wire('223', ['No Selection', 'Engineer-Chemical', 'Engineer-Mining']);
    wire('255', ['No Selection', 'Canada', 'India']);
    wire('301', ['No Selection', 'English']);

    const ctx = Object.assign({}, CTX, { facts: { workExperience: SF_JOBS, educationEntries: SF_SCHOOLS } });
    const result = await run_.runAutofill(ctx, null);
    const val = id => doc.getElementById(`${id}:_txtFld`).value;
    const title = id => doc.getElementById(`${id}:_input`).getAttribute('title');
    // Row 1 is job 1, with its location; a current job has no End Date.
    eq(val('161'), 'AI/ML Engineer');
    eq(val('162'), 'Zorba AI');
    eq(sfDateValue(doc, '163'), '04/01/2024');
    eq(sfDateValue(doc, '164'), '');
    eq(title('165'), 'India');
    eq(title('166'), 'West Bengal', 'unlocked by Country, and read again');
    eq(val('167'), 'Kolkata');
    // Add made row 2 for job 2. "Pune, India" has no state: left for the person.
    eq(val('171'), 'Data Analyst');
    eq(val('172'), 'Prospus');
    eq(sfDateValue(doc, '174'), '03/01/2024');
    eq(title('175'), 'India');
    eq(val('177'), 'Pune');
    // Education: the year is all the profile has.
    eq(val('218'), 'Jadavpur University');
    eq(title('212'), "Bachelor's Degree");
    eq(sfDateValue(doc, '236'), '01/01/2018');
    eq(sfDateValue(doc, '272'), '01/01/2022');
    eq(val('250'), '7.5');
    eq(title('205'), 'Graduate', 'a short list: the model chooses');
    eq(title('255'), 'India', 'named by the model, and on the list');
    // "Chemical Engineering" is not whole words of "Engineer-Chemical": empty, not Mining.
    eq(title('223'), 'Major');
    ok(!asked.some(l => /^City/.test(l)), `a text field is never asked: ${asked.join(' | ')}`);
    // A row kept to the old rule is untouched and never opened to read it.
    notOk(opens.includes('301'), `opened: ${opens.join(',')}`);
    eq(byLabel(result.decisions, 'language').action, p.ASK);
    eq(result.decisions.filter(d => /title$/i.test(d.label || '')).length, 0, 'row fields are not planned as questions');
  });
});

test('SuccessFactors: a pre-filled row is matched by its company and keeps what it holds', async () => {
  await withForm(SF_ROW_FORM(`<div><div class="rcmSectionComponent">
      ${sfText('161', 'Company Name', true)}${sfText('162', 'Title', true)}${sfPicklist('163', 'Present Employer', true, 'No')}
      ${sfDate('164', 'From Date', true)}</div></div>`, ''), {}, async (env) => {
    const doc = env.document;
    env.dom.reconfigure({ url: 'https://career4.successfactors.com/portalcareer' });
    defineSfDatePicker(env);
    doc.getElementById('161:_txtFld').value = 'Prospus';
    doc.getElementById('162:_txtFld').value = 'Analyst (their words)';
    const added = [];
    doc.getElementById('151:_addRowBtn').addEventListener('click', () => added.push(1));
    wireSfList(doc, '301', ['No Selection', 'English'], 5);
    const ctx = Object.assign({}, CTX, { facts: { workExperience: [SF_JOBS[1]], educationEntries: [] } });
    await run_.runAutofill(ctx, null);
    eq(doc.getElementById('162:_txtFld').value, 'Analyst (their words)', 'what it holds stays');
    eq(doc.getElementById('163:_input').getAttribute('title'), 'No');
    eq(sfDateValue(doc, '164'), '06/01/2022', 'its empty date is filled from that job, not read off "No"');
    eq(added.length, 0, 'one job, one row');
  });
});

test('SuccessFactors row answers: location, dates and what is left alone', () => {
  const row = label => ({ label, hints: { format: 'MM/dd/yyyy' } });
  deepEq(rep_.parseLocation('Kolkata, West Bengal, India'), { city: 'Kolkata', state: 'West Bengal', country: 'India' });
  deepEq(rep_.parseLocation('Pune, India'), { city: 'Pune', state: '', country: 'India' });
  deepEq(rep_.parseLocation('Kolkata, West Bengal'), { city: 'Kolkata', state: 'West Bengal', country: '' });
  deepEq(rep_.parseLocation('Remote'), {});
  const job = SF_JOBS[0];
  eq(rep_.sfRowAnswer(row('Present Employer'), job, 'experience')[0], 'Yes');
  eq(rep_.sfRowAnswer(row('End Date'), job, 'experience'), null, 'a current job has no end');
  const school = SF_SCHOOLS[0];
  eq(rep_.sfRowAnswer(row('Year Of Passing'), school, 'education')[0], '01/01/2022');
  eq(rep_.sfRowAnswer(row('Expected Graduation Date'), school, 'education'), null);
  eq(rep_.sfRowAnswer(row('Institution/University Country/Region'), school, 'education'), null, 'not the school');
  eq(rep_.sfRowAnswer(row('If "Other", please type in the Institution/University Name'), school, 'education'), null);
  eq(rep_.sfRowAnswer(row('Highest Degree'), school, 'education'), null, 'a Yes / No, not the degree');
  eq(rep_.sfRowAnswer(row('City'), school, 'education'), null);
  eq(rep_.sfRowAnswer(row('Institution/University'), school, 'education')[0], 'Jadavpur University');
});

// Deloitte (Oct 2026): one long section, its blocks only bold notes over the same labels.
const sfNote = text => `<div class="RCMFormField rcmFormElement instructionField" role="note"><label for=""></label>
  <div class="fieldComponentInput"><table><tbody><tr><td><b>${text}</b></td></tr></tbody></table></div></div>`;
const sfEduBlock = (n, heading) => `${sfNote(heading)}
  ${sfPicklist(`${n}1`, 'Qualification', true)}${sfPicklist(`${n}2`, 'Specialization', true)}
  ${sfPicklist(`${n}3`, 'University Name', true)}${sfPicklist(`${n}8`, 'College/Institute Name', true)}
  ${sfDate(`${n}4`, 'Start Date', true)}${sfDate(`${n}5`, 'End Date', true)}${sfDate(`${n}6`, 'Qualification Year', true)}`;
const DELOITTE_FORM = `<form id="careerform"><div class="rcmFormSection"><div class="sectionContent">
  <div id="50:_sectionComponent" class="layoutWrapper row rcmSectionComponent">
    <label for="fn">First Name</label><input id="fn" name="first_name">
    ${sfNote('Current Work Experience Details')}
    ${sfNote('Note: If you are a fresher, Put NA in all fields')}
    ${sfText('81', 'Current Company Name', true)}${sfText('82', 'Designation', true)}
    ${sfDate('83', 'Start Date', true)}${sfDate('84', 'End Date')}
    ${sfNote('Previous Work Experience Details')}
    ${sfText('91', 'Previous Company Name', true)}${sfText('92', 'Designation', true)}
    ${sfDate('93', 'Start Date')}${sfDate('94', 'End Date')}
    ${sfEduBlock('6', 'Highest Education Details')}
    ${sfEduBlock('7', '2nd Highest Education Details')}
  </div></div></div></form>`;

test('Deloitte: each block under its heading fills from its own school or job; Start Date is never the availability date', async () => {
  const schools = [
    { school: 'South Point High School', degree: 'Higher Secondary', field: 'Science', from: '2016', to: '2018', gpa: '' },
    { school: 'Jadavpur University', degree: 'B.Tech', field: 'Chemical', from: '2018', to: '2022', gpa: '7.5' },
  ];
  await withForm(DELOITTE_FORM, {}, async (env) => {
    const doc = env.document;
    env.dom.reconfigure({ url: 'https://career44.sapsf.com/portalcareer' });
    defineSfDatePicker(env);
    // Qualification: B.Tech is off the first page and only a search finds it, paired with B.E.
    const QUALS = ['No Selection', 'B.A.', 'B.Com', 'B.Sc', 'Diploma'].concat(['B.E./B.Tech', 'Class XII', 'M.E./M.Tech']);
    for (const n of ['6', '7']) {
      wireSfList(doc, `${n}1`, QUALS, 5);
      wireSfList(doc, `${n}2`, ['No Selection', 'Chemical', 'Science', 'Mining'], 4);
      wireSfList(doc, `${n}3`, ['No Selection', 'Jadavpur University', 'South Point High School'], 3);
      wireSfList(doc, `${n}8`, ['No Selection', 'A.C. College', 'B.P. Poddar Institute',
        'Jadavpur Sammilita Balika Vidyalaya', 'Jadavpur University', 'South Point High School'], 3);
    }
    const ctx = Object.assign({}, CTX, {
      answerBank: Object.assign({}, BANK, { available_start_date: 'Immediately', degree: 'B.Tech', major: 'Chemical',
                                            university: 'Jadavpur University' }),
      facts: { educationEntries: schools, workExperience: SF_JOBS },
    });
    const result = await run_.runAutofill(ctx, null);
    const title = id => doc.getElementById(`${id}:_input`).getAttribute('title');
    const why = needle => JSON.stringify(result.decisions.filter(d => (d.label || '').includes(needle))
      .map(d => [d.action, d.value, d.reason]));

    eq(title('61'), 'B.E./B.Tech', why('Qualification'));
    eq(title('62'), 'Chemical');
    eq(title('63'), 'Jadavpur University');
    eq(title('68'), 'Jadavpur University', why('College'));
    eq(sfDateValue(doc, '64'), '01/01/2018', why('Start Date'));
    eq(sfDateValue(doc, '65'), '01/01/2022');
    eq(sfDateValue(doc, '66'), '01/01/2022');
    // The second-highest is the school, not the B.Tech again.
    eq(title('71'), 'Class XII', why('Qualification'));
    eq(title('72'), 'Science');
    eq(title('73'), 'South Point High School');
    eq(title('78'), 'South Point High School');
    eq(sfDateValue(doc, '74'), '01/01/2016');
    eq(sfDateValue(doc, '76'), '01/01/2018');

    eq(doc.getElementById('81:_txtFld').value, 'Zorba AI');
    eq(doc.getElementById('82:_txtFld').value, 'AI/ML Engineer');
    eq(sfDateValue(doc, '83'), '04/01/2024');
    eq(sfDateValue(doc, '84'), '', 'a current job has no end date');
    eq(doc.getElementById('91:_txtFld').value, 'Prospus', 'the previous job, not the current one');
    eq(doc.getElementById('92:_txtFld').value, 'Data Analyst');
    eq(sfDateValue(doc, '93'), '06/01/2022');
    eq(sfDateValue(doc, '94'), '03/01/2024');
  });
});

// SuccessFactors' upload box: no file input until "+" opens its menu.
const sfBox = (id, label, required, hasFile) => `<div class="RCMFormField rcmFormElement attachmentField">
    <label id="${id}l" for="" class="rcmFormFieldLabel">${required ? '<span class="requiredField" aria-hidden="true">*</span> ' : ''}${label}</label>
    <div id="${id}:_attach" class="${hasFile ? 'successBtn' : 'attachmentBtn'}">
      <div role="button" id="${id}:_attachDownloadLabel" class="attachmentLabel attachmentText${hasFile ? '' : ' displayNone'}"><span>${hasFile ? 'mine.pdf' : ''}</span></div>
      <span tabindex="0" role="button" id="${id}:_attachIcon" class="glyphicon addAttachments"></span>
    </div></div>`;

function wireSfUpload(env, id, opts) {
  const doc = env.document;
  const options = opts || {};
  const log = { opened: 0, uploaded: [] };
  doc.getElementById(`${id}:_attachIcon`).addEventListener('click', () => {
    log.opened++;
    const menu = doc.createElement('div');
    menu.innerHTML = `<div class="attachmentUploadOptions"><span>Upload from Device</span><br>
      <input type="file" class="fileUpload" name="fileData1"></div>`;
    doc.body.appendChild(menu);
    menu.querySelector('input').addEventListener('change', (e) => {
      log.uploaded.push(e.target.files[0] && e.target.files[0].name);
      if (options.rejects) return;
      setTimeout(() => {
        doc.getElementById(`${id}:_attachDownloadLabel`).classList.remove('displayNone');
        menu.remove();
      }, 50);
    });
  });
  return log;
}

test('SuccessFactors: the resume goes in through the "+" menu, and a box with a file is left alone', async () => {
  await withForm(`<form id="careerform">
      ${sfBox('72', 'Resume', true)}${sfBox('74', 'Cover letter', false)}
      ${sfBox('76', 'Supporting Documentation (References, Transcript, etc.)', false)}
      <label for="fn">First Name</label><input id="fn" name="first_name">
      <label for="em">Email</label><input id="em" name="email" type="email">
    </form>`, {}, async (env, sent) => {
    env.dom.reconfigure({ url: 'https://career5.successfactors.eu/careers' });
    const resume = wireSfUpload(env, '72');
    const other = wireSfUpload(env, '76');
    const cover = wireSfUpload(env, '74');
    const result = await run_.runAutofill(CTX, null);   // no cover letter on file
    deepEq(resume.uploaded.length, 1, 'one upload');
    ok(sent.some(m => m.type === 'AF_GET_RESUME_FILE' && m.doc === 'resume'));
    const d = byLabel(result.decisions, 'resume');
    eq(d.action, p.DOCUMENT, `${d.action}: ${d.reason}`);
    eq(d.outcome, 'ok');
    eq(env.document.querySelectorAll('input.fileUpload').length, 0, 'the menu closed with the upload');
    eq(other.opened, 0, 'supporting documents are not ours');
    eq(cover.opened, 0, 'no cover letter on file: not opened');
    eq(byLabel(result.decisions, 'cover letter').action, p.ASK);
    eq(env.document.getElementById('fn').value, 'Ada', 'and the form is filled after');
  });

  await withForm(`<form id="careerform">${sfBox('72', 'Resume', true, true)}
      <label for="fn">First Name</label><input id="fn" name="first_name">
      <label for="em">Email</label><input id="em" name="email" type="email">
    </form>`, {}, async (env) => {
    env.dom.reconfigure({ url: 'https://career4.successfactors.com/portalcareer' });
    const log = wireSfUpload(env, '72');
    await run_.runAutofill(CTX, null);
    eq(log.opened, 0, 'a file already there may be tailored for this job');
  });
});

test('SuccessFactors: an upload the page never confirms is the person\'s to attach', async () => {
  await withForm(`<form id="careerform">${sfBox('72', 'Resume', true)}
      <label for="fn">First Name</label><input id="fn" name="first_name">
      <label for="em">Email</label><input id="em" name="email" type="email">
    </form>`, {}, async (env) => {
    env.dom.reconfigure({ url: 'https://career4.successfactors.com/portalcareer' });
    wireSfUpload(env, '72', { rejects: true });
    const result = await run_.runAutofill(CTX, null);
    const d = byLabel(result.decisions, 'resume');
    eq(d.action, p.ASK, `${d.action}: ${d.reason}`);
    eq(d.reason, 'attach this one yourself');
    ok(result.decisions.every(x => !/upload from device/i.test(x.label || '')), 'the open menu is not a field');
  });
});

test('a radio group resting on "No Selection" is unanswered, and takes the profile\'s answer', async () => {
  // ExxonMobil's Voluntary Disclosures (Oct 2026): Gender starts on a selected
  // "No Selection", read as already filled in, and it stayed there.
  await withForm(`<form>
      <label for="fn">First Name</label><input id="fn" name="first_name">
      <label for="em">Email</label><input id="em" name="email" type="email">
      <fieldset><legend>Gender</legend>
        <input type="radio" name="gender" id="g0" checked><label for="g0">No Selection</label>
        <input type="radio" name="gender" id="g1"><label for="g1">Female</label>
        <input type="radio" name="gender" id="g2"><label for="g2">Male</label>
      </fieldset>
    </form>`, {}, async (env) => {
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, { gender: 'Cisgender man' }) });
    const result = await run_.runAutofill(ctx, null);
    const gender = byLabel(result.decisions, 'gender');
    deepEq(gender.options.map(o => o.label), ['Female', 'Male'], 'No Selection is no option');
    eq(gender.action, p.FILL, `${gender.action}: ${gender.reason}`);
    eq(gender.outcome, 'ok');
    ok(env.document.getElementById('g2').checked, 'Male is selected');
    notOk(env.document.getElementById('g0').checked);
  });
});

test('the resume pass asks only what is still empty, however many filled fields are flagged', async () => {
  // ExxonMobil (Oct 2026): filled picklists the form still flagged took all the
  // places, and the questions really left never reached the model.
  const flagged = Array.from({ length: 22 }, (_, i) =>
    `<label for="q${i}">Internal question ${i}?</label>
     <input id="q${i}" name="q${i}" type="text" required aria-invalid="true" value="kept ${i}">`).join('');
  const asked = [];
  await withForm(`<form>
      <label for="fn">First Name</label><input id="fn" name="first_name">
      <label for="em">Email</label><input id="em" name="email" type="email">
      ${flagged}
      <label for="bond">Are you bound by any bond to serve the Government?</label>
      <select id="bond" required><option value="">Select…</option><option>Yes</option><option>No</option></select>
      <label for="sig"><span class="requiredField" aria-hidden="true">*</span> Typed Signature</label>
      <input id="sig" name="disclaimerAcknowledge" type="text" aria-required="true">
    </form>`, { forceAnswer: (f) => { asked.push(f.label); return /bound by/.test(f.label) ? 'No' : null; } }, async (env) => {
    const result = await run_.runAutofill(Object.assign({}, CTX, { resumePass: true }), null);
    deepEq(asked, ['Are you bound by any bond to serve the Government?']);
    eq(env.document.getElementById('bond').value, 'No');
    eq(env.document.getElementById('q0').value, 'kept 0', 'a filled answer is not rewritten');
    // Its asterisk comes first here, and the rule still knows it.
    eq(byLabel(result.decisions, 'typed signature').label, 'Typed Signature');
    eq(env.document.getElementById('sig').value, 'Ada Lovelace');
  });
});

test('the resume pass writes its answer in the field\'s own shape: a date picker gets MM/dd/yyyy, never "2022"', async () => {
  // Deloitte's Qualification Year (Oct 2026): "2022" typed raw was "Invalid date".
  await withForm(`<form id="careerform">
      <label for="fn">First Name</label><input id="fn" name="first_name">
      ${sfDate('51', 'Year of Award of Fellowship', true)}
    </form>`, { forceAnswer: (f) => (/Fellowship/.test(f.label) ? '2022' : null) }, async (env) => {
    defineSfDatePicker(env);
    await run_.runAutofill(Object.assign({}, CTX, { resumePass: true }), null);
    eq(sfDateValue(env.document, '51'), '01/01/2022');
  });
});

test('the resume pass sends up to 20 empty questions', async () => {
  const empties = Array.from({ length: 23 }, (_, i) =>
    `<label for="e${i}">Which tool number ${i} do you use?</label>
     <select id="e${i}" required><option value="">Select…</option><option>Alpha</option><option>Beta</option></select>`).join('');
  const asked = [];
  await withForm(`<form>
      <label for="fn">First Name</label><input id="fn" name="first_name">
      <label for="em">Email</label><input id="em" name="email" type="email">
      ${empties}
    </form>`, { forceAnswer: (f) => { asked.push(f.label); return null; } }, async () => {
    await run_.runAutofill(Object.assign({}, CTX, { resumePass: true }), null);
    eq(asked.length, 20);
  });
});

test('SuccessFactors: closed sections are opened, picklists and UI5 dates filled, rows left as they are', async () => {
  await withForm(SF_FORM, {}, async (env) => {
    wireSuccessFactors(env);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK,
      { available_start_date: 'Immediately', nationality: 'India', major: 'Chemical Engineering' }) });
    const result = await run_.runAutofill(ctx, null);
    const title = id => env.document.getElementById(`${id}:_input`).getAttribute('title');
    // The list shows one page; India is found by waiting for the search, and
    // "Indian" never lands on "British Indian Ocean Territory".
    eq(title('381'), 'India', JSON.stringify(byLabel(result.decisions, 'country/region of birth')));
    // "No Selection" is no "No": Yes / No still reads as Yes / No.
    eq(title('463'), 'No', JSON.stringify(byLabel(result.decisions, 'as an employee')));
    // Asked again: the Formal Education row's own wording, not a guess from one page.
    eq(title('601'), 'India');
    eq(title('594'), 'Engineer-Chemical');
    // Under an "If yes": left empty, the current job not written into Job Title.
    eq(env.document.getElementById('iy').value, '');
    eq(env.document.getElementById('454:_txtFld').value, '');
    eq(env.document.getElementById('pwcStart').value, '', 'nor the start date into its Start Date');
    eq(env.document.getElementById('yc').value, '', 'a year of citizenship is never a country');
    deepEq(env.window.__dateErrors, [], 'only the component\'s own change event reaches its listener');
    eq(env.document.getElementById('694:topBar').getAttribute('aria-expanded'), 'true', 'the section was opened');
    eq(env.document.getElementById('60:_txtFld').value, 'Ada', 'a field inside it was read and filled');
    // Picked from the list its own button opens, and read back from the title.
    const board = byLabel(result.decisions, 'board of directors');
    eq(env.document.getElementById('392:_input').getAttribute('title'), 'No',
       `${board && board.action} ${board && board.outcome}: ${board && board.reason}`);
    eq(board.outcome, 'ok');
    // The UI5 component heard the date.
    const host = env.document.querySelector('ui5-date-picker-xweb-calendar-widget');
    // "Immediately" in a date picker: today, in its own format.
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    eq(host.value, `${pad(now.getMonth() + 1)}/${pad(now.getDate())}/${now.getFullYear()}`,
       JSON.stringify(byLabel(result.decisions, 'available to start')));
    // A SuccessFactors row: never planned as a single question.
    const company = byLabel(result.decisions, 'company name');
    eq(env.document.getElementById('141:_txtFld').value, '', 'row 1 is not given the current company');
    eq(company.action, p.ASK);
  });
});

test('Save & fill writes the person\'s own pick, not the profile\'s answer again', async () => {
  // DoorDash (Oct 2026): "Heterosexual/Straight" chosen in the sidebar never
  // went in — the writer re-picked from the open list by the profile's "No".
  await withForm(DOORDASH_FORM, {}, async (env) => {
    wireDoorDashSelects(env);
    const ctx = Object.assign({}, CTX, { jobCompany: 'DoorDash', answerBank: Object.assign({}, CTX.answerBank,
      { gender: 'Cisgender man', lgbtq_identity: 'No' }) });
    const result = await run_.runAutofill(ctx, null);
    const orientation = byLabel(result.decisions, 'sexual orientation');
    ok(orientation.readFirst, 'filled by reading the open list');
    const res = await run_.answerField(orientation, 'Bisexual', false);
    ok(res.ok, `${orientation.outcome}: ${orientation.reason}`);
    eq(ddShown(env, '74712'), 'Bisexual');
  });
});

const WD_JOBS = [
  { title: 'AI/ML Engineer', company: 'Zorba AI', location: 'Kolkata', from: '04/2024', to: '', current: true,
    description: 'Built RAG pipelines on GCP.' },
  { title: 'Data Analyst', company: 'Prospus', location: 'Remote', from: '06/2022', to: '03/2024', current: false,
    description: 'Dashboards in Power BI.' },
];

const wdBlock = (doc, n) => doc.querySelector(`[aria-labelledby="Work-Experience-${n}-panel"]`);
const wdVal = (block, name) => block.querySelector(`[name="${name}"], [id$="--${name}"]`).value;
const wdDateVal = (block, which) => ['Month', 'Year'].map(p =>
  block.querySelector(`[id$="--${which}-dateSection${p}-input"]`).value).join('/');

// NVIDIA (Oct 2026): Workday re-renders a text field once it is typed into —
// a NEW <input> with the SAME name in every block. Looking it up again by name
// across the page found block 1's field, so block 2's correct values were
// reported "did not take (mismatch)" while the page showed them right.
function rerenderOnInput(doc, section) {
  section.addEventListener('change', (e) => {
    const old = e.target;
    if (!(old && old.tagName === 'INPUT' && old.type === 'text' && old.isConnected)) return;
    const fresh = old.cloneNode(true);
    fresh.value = old.value;
    old.replaceWith(fresh);
  }, true);
}

test('Workday experience: a re-rendered field is checked in its own block, not block 1', async () => {
  await withForm(WD_MY_EXPERIENCE, {}, async (env) => {
    wireWorkdayExperience(env);
    rerenderOnInput(env.document, env.document.querySelector('[aria-labelledby="Work-Experience-section"]'));
    const ctx = Object.assign({}, CTX, { facts: { workExperience: WD_JOBS } });
    const logged = [];
    const info = console.info;
    console.info = (...a) => { logged.push(a.join(' ')); };
    let result;
    try { result = await run_.runAutofill(ctx, null); } finally { console.info = info; }
    const falseFails = logged.filter(l => /did not take/.test(l));
    deepEq(falseFails, [], 'no field reported as failed while the page holds its value');
    const b2 = wdBlock(env.document, 2);
    eq(wdVal(b2, 'jobTitle'), 'Data Analyst', 'the page holds the right value');
    const rows = result.decisions.filter(x => String(x.key).startsWith('repeater:experience'));
    eq(rows.length, 2);
    ok(rows.every(x => x.action === p.FILL), rows.map(x => `${x.label}: ${x.reason}`).join(' | '));
  });
});

test('Workday experience: each job fills its own block, "Add Another" adds the next', async () => {
  await withForm(WD_MY_EXPERIENCE, {}, async (env) => {
    const log = wireWorkdayExperience(env);
    const ctx = Object.assign({}, CTX, { facts: { workExperience: WD_JOBS } });
    const result = await run_.runAutofill(ctx, null);
    const doc = env.document;

    const b1 = wdBlock(doc, 1), b2 = wdBlock(doc, 2);
    ok(b2, 'a second block was added');
    notOk(wdBlock(doc, 3), 'exactly one press — no empty third block');
    eq(wdVal(b1, 'jobTitle'), 'AI/ML Engineer');
    eq(wdVal(b1, 'companyName'), 'Zorba AI');
    eq(wdVal(b1, 'location'), 'Kolkata');
    ok(b1.querySelector('[name="currentlyWorkHere"]').checked, 'current job ticked');
    eq(wdDateVal(b1, 'startDate'), '04/2024');
    notOk(b1.querySelector('[data-automation-id="formField-endDate"]'), 'no To for the current job');
    eq(wdVal(b1, 'roleDescription'), 'Built RAG pipelines on GCP.', 'Role Description is the description, not the title');

    eq(wdVal(b2, 'jobTitle'), 'Data Analyst', 'block 2 is job 2, not the current title again');
    eq(wdVal(b2, 'companyName'), 'Prospus');
    notOk(b2.querySelector('[name="currentlyWorkHere"]').checked);
    eq(wdDateVal(b2, 'startDate'), '06/2022');
    eq(wdDateVal(b2, 'endDate'), '03/2024');

    eq(log.eduAdds, 0, "Education's Add Another is never pressed");
    eq(log.next, 0, 'never Save and Continue');
    const rows = result.decisions.filter(x => String(x.key).startsWith('repeater:experience'));
    eq(rows.length, 2);
    ok(rows.every(x => x.action === p.FILL), rows.map(x => x.reason).join(' | '));
  });
});

test('Workday experience: one job means no "Add Another" at all', async () => {
  await withForm(WD_MY_EXPERIENCE, {}, async (env) => {
    wireWorkdayExperience(env);
    const ctx = Object.assign({}, CTX, { facts: { workExperience: [WD_JOBS[1]] } });
    await run_.runAutofill(ctx, null);
    eq(wdVal(wdBlock(env.document, 1), 'jobTitle'), 'Data Analyst');
    notOk(wdBlock(env.document, 2), 'no block added');
  });
});

test('Workday experience: a block the form already filled is matched by company, not overwritten', async () => {
  await withForm(WD_MY_EXPERIENCE, {}, async (env) => {
    wireWorkdayExperience(env);
    const b1 = wdBlock(env.document, 1);
    b1.querySelector('[name="jobTitle"]').value = 'Analyst';          // Workday's resume read
    b1.querySelector('[name="companyName"]').value = 'Prospus';
    const ctx = Object.assign({}, CTX, { facts: { workExperience: WD_JOBS } });
    await run_.runAutofill(ctx, null);
    eq(wdVal(b1, 'jobTitle'), 'Analyst', 'what Workday filled stays');
    eq(wdDateVal(b1, 'endDate'), '03/2024', 'its empty boxes come from the Prospus job');
    const b2 = wdBlock(env.document, 2);
    ok(b2, 'the other job got its own block');
    eq(wdVal(b2, 'companyName'), 'Zorba AI');
  });
});

test('Workday experience: a half-filled block 1 gets the rest of job 1 — not skipped (PwC, Oct 2026)', async () => {
  // What a live run left: block 1 had job 1's title / company / location and
  // nothing else; the step skipped it, put job 1 in block 2 and job 2 in block 3.
  await withForm(WD_MY_EXPERIENCE, {}, async (env) => {
    const log = wireWorkdayExperience(env);
    const b1 = wdBlock(env.document, 1);
    b1.querySelector('[name="jobTitle"]').value = 'AI/ML Engineer';
    b1.querySelector('[name="companyName"]').value = 'Zorba AI';
    b1.querySelector('[name="location"]').value = 'Kolkata';
    await run_.runAutofill(Object.assign({}, CTX, { facts: { workExperience: WD_JOBS } }), null);
    ok(b1.querySelector('[name="currentlyWorkHere"]').checked, 'block 1 completed: ticked');
    eq(wdDateVal(b1, 'startDate'), '04/2024', 'block 1 completed: From');
    eq(wdVal(b1, 'roleDescription'), 'Built RAG pipelines on GCP.');
    eq(log.adds, 1, 'one block added, for job 2 only');
    eq(wdVal(wdBlock(env.document, 2), 'companyName'), 'Prospus');
    notOk(wdBlock(env.document, 3), 'no third block');
  });
});

test('Workday experience: no block open yet — "Add Another" opens block 1, then one per further job', async () => {
  await withForm(wdPage(0), {}, async (env) => {
    const log = wireWorkdayExperience(env);
    await run_.runAutofill(Object.assign({}, CTX, { facts: { workExperience: WD_JOBS } }), null);
    eq(log.adds, 2);
    eq(wdVal(wdBlock(env.document, 1), 'companyName'), 'Zorba AI');
    eq(wdVal(wdBlock(env.document, 2), 'companyName'), 'Prospus');
  });
});

test('Workday experience: five jobs fill five blocks, in profile order', async () => {
  const five = ['A Corp', 'B Labs', 'C Systems', 'D Analytics', 'E Ventures'].map((company, i) => ({
    title: `Role ${i + 1}`, company, location: 'Kolkata', from: `0${i + 1}/20${20 - i}`, to: `0${i + 1}/20${21 - i}`,
    current: false, description: `Did thing ${i + 1}.` }));
  await withForm(WD_MY_EXPERIENCE, {}, async (env) => {
    const log = wireWorkdayExperience(env);
    await run_.runAutofill(Object.assign({}, CTX, { facts: { workExperience: five } }), null);
    eq(log.adds, 4, 'n - 1 presses when block 1 is already open');
    five.forEach((job, i) => {
      const b = wdBlock(env.document, i + 1);
      eq(wdVal(b, 'companyName'), job.company, `block ${i + 1}`);
      eq(wdVal(b, 'jobTitle'), job.title, `block ${i + 1}`);
      eq(wdDateVal(b, 'endDate'), job.to, `block ${i + 1}`);
    });
    notOk(wdBlock(env.document, 6));
  });
});

test('Workday experience: a block holding a company not in the profile is left alone', async () => {
  await withForm(WD_MY_EXPERIENCE, {}, async (env) => {
    const log = wireWorkdayExperience(env);
    const b1 = wdBlock(env.document, 1);
    b1.querySelector('[name="companyName"]').value = 'Someone Else Inc';
    await run_.runAutofill(Object.assign({}, CTX, { facts: { workExperience: WD_JOBS } }), null);
    eq(wdVal(b1, 'jobTitle'), '', 'no job title from a different job mixed in');
    eq(log.adds, 2, 'both jobs get their own block');
    eq(wdVal(wdBlock(env.document, 2), 'companyName'), 'Zorba AI');
    eq(wdVal(wdBlock(env.document, 3), 'companyName'), 'Prospus');
  });
});

// ── Phenom's Education rows on a real <select> (Abbott, Dec 2026) ──

// Abbott's Degree list, as the live page has it: a plain <select>, worded by
// level with years attached. The entry's "Bachelor of Technology" was written
// as-is, matched nothing, and was typed into the select — auto-apply paused on
// an empty "Degree*" the form had flagged red.
const ABBOTT_DEGREES = `<option value="">Please Select</option><option value="4"> Associate's Degree (±13 years) </option><option value="6"> Bachelor's Degree (±16 years) </option><option value="8"> Doctorate Degree (over 19 years) </option><option value="2"> High School Diploma / GED </option><option value="10"> Higher Degree </option><option value="7"> Master's Degree (±18 years) </option><option value="12"> Non-Degree Program (±14 years) </option><option value="Other"> Other </option><option value="11"> Technical Diploma (±12 years) </option>`;
const ABBOTT_FIELDS = `<option value="">Please Select</option><option value="101">Accounting</option><option value="102">Chemical Engineering</option><option value="103">Computer Science</option><option value="104">Mechanical Engineering</option>`;
const abbottSchool = n => `<fieldset id="educationData[${n}]"><div class="row no-gutter form-fields">
  <div class="col-md-12"><div class="form-group field field-string"><label class="control-label" for="educationData[${n}].school" id="educationData[${n}].school-label">School or University<span class="required">*</span></label><input id="educationData[${n}].school" class="form-control" required></div></div>
  <div class="col-md-6"><div class="form-group field field-string"><label class="control-label" for="educationData[${n}].degree" id="educationData[${n}].degree-label" aria-label="Degree">Degree<span aria-hidden="true" class="required">*</span></label><select id="educationData[${n}].degree" class="form-control" required aria-labelledby="educationData[${n}].degree-label">${ABBOTT_DEGREES}</select></div></div>
  <div class="col-md-6"><div class="form-group field field-string"><label class="control-label" for="educationData[${n}].fieldOfStudy" id="educationData[${n}].fieldOfStudy-label">Field of Study</label><select id="educationData[${n}].fieldOfStudy" class="form-control" aria-labelledby="educationData[${n}].fieldOfStudy-label">${ABBOTT_FIELDS}</select></div></div>
 </div></fieldset>`;
const ABBOTT_FORM = (schools = 1) => `<form class="rjsf" id="apply"><h2>My Experience</h2>
 <div class="form-group"><label for="fn">First Name*</label><input id="fn" required></div>
 <div class="form-group"><label for="ln">Last Name*</label><input id="ln" required></div>
 <div class="form-group"><label for="em">Email*</label><input id="em" type="email" required></div>
 <div class="form-group"><label for="ph">Phone*</label><input id="ph" type="tel" required></div>
 <div class="form-group"><label for="ci">City*</label><input id="ci" required></div>
 <fieldset id="educationData"><legend>Education</legend>${[...Array(schools).keys()].map(abbottSchool).join('')}</fieldset>
 <button type="button">Next</button></form>`;
const abbottCtx = (...schools) => Object.assign({}, CTX, {
  answerBank: Object.assign({}, BANK, { degree: schools[0].degree }),
  facts: { educationEntries: schools.map(s => Object.assign({ school: 'Jadavpur University', from: '2020', to: '2024' }, s)) },
});
const abbottDegree = (env, n = 0) => env.document.getElementById(`educationData[${n}].degree`);

for (const [degree, want] of [['B.Tech', '6'], ['Bachelor of Technology', '6'], ['MBA', '7']]) {
  test(`Phenom: an entry's "${degree}" takes its option on a real Degree <select>`, async () => {
    await withForm(ABBOTT_FORM(), {}, async (env) => {
      const result = await run_.runAutofill(abbottCtx({ degree, field: 'Chemical Engineering' }), null);
      eq(abbottDegree(env).value, want);
      eq(byLabel(result.decisions, 'Degree').outcome, 'ok');
      eq(env.document.getElementById('educationData[0].fieldOfStudy').value, '102', 'Field of Study from its own list');
      eq(run_.pageBlockers(result.decisions).length, 0);
    });
  });
}

test('Phenom: a second school\'s Higher Secondary is High School, never "Higher Degree"', async () => {
  await withForm(ABBOTT_FORM(2), {}, async (env) => {
    await run_.runAutofill(abbottCtx({ degree: 'B.Tech', field: 'Chemical Engineering' },
                                     { degree: 'Higher Secondary (12th)', school: 'Kendriya Vidyalaya' }), null);
    eq(abbottDegree(env, 0).value, '6');
    eq(abbottDegree(env, 1).value, '2', 'High School Diploma / GED');
  });
});

test('Phenom: the right degree the form already holds is left as it is', async () => {
  await withForm(ABBOTT_FORM(), {}, async (env) => {
    abbottDegree(env).value = '6';
    const result = await run_.runAutofill(abbottCtx({ degree: 'B.Tech', field: 'Chemical Engineering' }), null);
    eq(abbottDegree(env).value, '6');
    eq(byLabel(result.decisions, 'Degree').action, p.SKIP);
  });
});

test('Phenom: a degree the list does not offer goes to the model with the options and its entry', async () => {
  const fields = [];
  await withForm(ABBOTT_FORM(), {
    answerFor: (f) => { fields.push(f); return /^Degree/.test(f.label) ? 'Technical Diploma (±12 years)' : undefined; },
  }, async (env) => {
    const result = await run_.runAutofill(abbottCtx({ degree: 'Diploma in Mechanical Engineering', field: 'Mechanical Engineering' }), null);
    const asked = fields.find(f => /^Degree/.test(f.label));
    ok(asked, 'the Degree was sent to the model');
    ok(/Jadavpur University · Diploma in Mechanical Engineering/.test(asked.label), `told which entry: ${asked.label}`);
    ok(asked.options.includes('Technical Diploma (±12 years)') && asked.options.length === 9, 'with the list\'s own options');
    eq(abbottDegree(env).value, '11');
    eq(byLabel(result.decisions, 'Degree').source, 'ai');
  });
});

test('Phenom: with no model answer on the page, auto-apply\'s forced pass chooses the degree', async () => {
  await withForm(ABBOTT_FORM(), {
    forceAnswer: f => (/^Degree/.test(f.label) ? 'Technical Diploma (±12 years)' : null),
  }, async (env) => {
    const ctx = abbottCtx({ degree: 'Diploma in Mechanical Engineering', field: 'Mechanical Engineering' });
    const result = await run_.runAutofill(ctx, null);
    eq(abbottDegree(env).value, '', 'nothing written for a degree the list does not offer');
    deepEq(run_.pageBlockers(result.decisions).map(b => b.reason), ['needs an answer']);
    const forced = await run_.forceAnswers(ctx, result.decisions);
    eq(forced.forced, 1);
    eq(abbottDegree(env).value, '11');
    eq(run_.pageBlockers(result.decisions).length, 0);
  });
});

// IDfy's application (Dec 2026): "Autofill with Resume" reads the resume into
// the form, and the page copies the file into the required Upload Resume, whose
// box it then swaps for a chip — the name cut short with no ".pdf", and a ✕.
const IDFY_FORM = `<form id="apply"><h2>Candidate's Personal Information</h2>
 <div class="MuiBox-root-13 jss744"><p>AUTOFILL APPLICATION</p><p>Import resume to auto-fill the data</p>
  <div class="MuiBox-root-13 jss748"><div><label for="af">Autofill with Resume</label><input id="af" type="file" style="display: none"></div></div></div>
 <div class="form-group"><label for="fn">First Name*</label><input id="fn" required></div>
 <div class="form-group"><label for="ln">Last Name*</label><input id="ln" required></div>
 <div class="form-group"><label for="em">Email*</label><input id="em" type="email" required></div>
 <div class="form-group" id="upload-box"><label for="up">Upload Resume *</label><input id="up" type="file" required style="display: none"></div>
 <button type="button">Next</button></form>`;
const IDFY_CHIP = `<label>Upload Resume *</label><div class="MuiBox-root-13 jss1032"><div class="jss553" style="display: inline-flex;">
 <div class="MuiBox-root-13 jss1033"><span class="MuiTypography-root-119 MuiTypography-noWrap-138">Ada_Lovelace_...</span></div></div>
 <svg id="deleteButton" aria-hidden="true" viewBox="0 0 24 24"><path d="M19 6.4"></path></svg></div>`;

test('IDfy: an Upload Resume the page swapped for its chip is not "needs a file"', async () => {
  await withForm(IDFY_FORM, {}, async (env) => {
    const doc = env.document;
    // The page copies the resume from its autofill into Upload Resume.
    doc.getElementById('af').addEventListener('change', () => {
      doc.getElementById('upload-box').innerHTML = IDFY_CHIP;
    });
    const result = await run_.runAutofill(CTX, null);
    ok(!doc.getElementById('up'), 'the page took the Upload Resume box away');
    ok(result.decisions.some(d => d.row && d.row.kind === 'file' && /Upload Resume/.test(d.label)),
       'the run still holds the Upload Resume it saw first');
    deepEq(run_.pageBlockers(result.decisions).map(b => `${b.label} — ${b.reason}`), []);
  });
});

test('IDfy: an Upload Resume still on the page and empty is still "needs a file"', async () => {
  await withForm(IDFY_FORM, {}, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    ok(env.document.getElementById('up').isConnected);
    deepEq(run_.pageBlockers(result.decisions).map(b => b.reason), ['needs a file']);
  });
});

// IDfy's privacy box (TurboHire, Dec 2026): a Material UI checkbox — the real
// input at opacity 0 over the drawn icon, in a MuiCheckbox-root frame, no
// <label>, its sentence beside it with a "*" for required. Next stays disabled
// until it is ticked.
const IDFY_BOX = (sentence) => `<form id="apply"><h2>Candidate's Personal Information</h2>
 <div class="form-group"><label for="fn">First Name*</label><input id="fn" required></div>
 <div class="form-group"><label for="em">Email*</label><input id="em" type="email" required></div>
 <div class="MuiBox-root-13 jss778"><span class="MuiTypography-root-119">Privacy Policy</span><hr></div>
 <div class="MuiBox-root-13 jss944">
  <span class="MuiButtonBase-root-961 MuiIconButton-root-953 jss949 MuiCheckbox-root-945 MuiCheckbox-colorPrimary-947">
   <span class="MuiIconButton-label-960"><input id="privacy" type="checkbox" class="PrivateSwitchBase-input-948"
     style="position: absolute; opacity: 0; width: 100%; height: 100%;">
    <svg class="MuiSvgIcon-root-223" aria-hidden="true" viewBox="0 0 24 24"><path d="M19 5"></path></svg></span></span>
  <p class="MuiTypography-root-119">${sentence}</p></div>
 <button type="button" disabled>Next</button></form>`;
const IDFY_PRIVACY = "I have read and understood TurboHire's  <a href=\"#\">Privacy Policy</a>* and IDfy's <a href=\"#\">Privacy Policy</a>*";
const agentCtx = () => Object.assign({}, CTX, { agentRun: true,
  answerBank: Object.assign({}, BANK, { accepts_employer_terms_and_privacy_policy: 'No' }) });

test('IDfy: a Material UI privacy box is a field, labelled by its sentence, required by its "*"', async () => {
  await withForm(IDFY_BOX(IDFY_PRIVACY), {}, async () => {
    const box = d.describeFields(d.findForm()).find(r => r.kind === 'checkbox');
    ok(box, 'the box is among the fields, not taken for hidden');
    eq(box.label, "I have read and understood TurboHire's Privacy Policy* and IDfy's Privacy Policy*");
    eq(box.required, true);
  });
});

test('IDfy: an agent fill ticks the required privacy box', async () => {
  await withForm(IDFY_BOX(IDFY_PRIVACY), {}, async (env) => {
    const result = await run_.runAutofill(agentCtx(), null);
    ok(env.document.getElementById('privacy').checked, 'ticked');
    eq(run_.pageBlockers(result.decisions).length, 0);
  });
});

test('IDfy layout with a marketing sentence: an agent fill never ticks it', async () => {
  await withForm(IDFY_BOX('Send me job alerts and updates about future openings*'), {}, async (env) => {
    await run_.runAutofill(agentCtx(), null);
    notOk(env.document.getElementById('privacy').checked, 'left unticked');
  });
});

// IDfy's Questions step (TurboHire, Dec 2026): each question's name in its own
// block ("1. Total Experience*"), the answer a Material UI v4 Autocomplete
// (role="combobox" on the frame, not the input) or a plain box whose
// placeholder is an example answer. Every name read as '' / "mui-41490" / the
// placeholder, nothing counted as required, and the agent called it the end.
const muiQuestion = (n, name, id) => `<div class="MuiBox-root-1080 jss12${n}5"><div class="MuiBox-root-1080 jss12${n}6">
 <div class="MuiBox-root-1080 jss12${n}7"><div class="MuiBox-root-1080 jss12${n}8"><span class="MuiTypography-root-1170">${n}. </span><span class="MuiTypography-root-1170">${name}</span><sup>*</sup></div></div>
 <fieldset class="MuiFormControl-root-1229"><div class="MuiBox-root-1080 jss1240"><div class="MuiBox-root-1080 jss1241">
  <div class="MuiAutocomplete-root-1242 MuiAutocomplete-hasPopupIcon-1246" role="combobox" aria-expanded="false" id="${id}-frame">
   <div class="MuiBox-root-1296 jss1297 undefined   jss1290"><div class="MuiBox-root-1296 jss1298"></div><div class="MuiBox-root-1296 jss1299">
    <div class="MuiInputBase-root-1300 MuiAutocomplete-inputRoot-1248 MuiInputBase-fullWidth-1307 MuiInputBase-formControl-1301 MuiInputBase-adornedEnd-1303">
     <input aria-invalid="false" autocomplete="none" type="text" class="MuiInputBase-input-1308 MuiAutocomplete-input-1249" aria-autocomplete="both" value="" id="${id}">
     <div class="MuiAutocomplete-endAdornment-1251"><button class="MuiButtonBase-root-1323 MuiIconButton-root-1315 MuiAutocomplete-popupIndicator-1254" tabindex="-1" type="button" aria-label="Open" title="Open"><span class="MuiIconButton-label-1322"><svg width="14" height="14"></svg></span></button></div>
 </div></div></div></div></div></div></fieldset></div></div>`;
const IDFY_QUESTIONS = `<form id="apply"><h2>Questions</h2>
 ${muiQuestion(1, 'Total Experience', 'mui-41490')}
 <div class="MuiBox-root-1080 jss1324"><div class="MuiBox-root-1080 jss1325"><div class="MuiBox-root-1080 jss1326"><div class="MuiBox-root-1080 jss1327"><span class="MuiTypography-root-1170">2. </span><span class="MuiTypography-root-1170">Current CTC ( in INR )</span><sup>*</sup><span class="MuiTypography-root-1170 MuiTypography-caption-1173"><div><p>Please enter the value in Full, e.g - 3500000</p></div></span></div></div>
  <div class="MuiBox-root-1080 jss1328"><div class="MuiBox-root-1080 jss1360 undefined   jss1354"><div class="MuiBox-root-1080 jss1361"></div><div class="MuiBox-root-1080 jss1362"><div class="MuiInputBase-root-1363 MuiInputBase-fullWidth-1370"><input id="ctc" aria-invalid="false" autocomplete="new-password" placeholder="Please enter the value in Full, e.g - 3500000" type="number" min="0" class="MuiInputBase-input-1371" value=""></div></div></div></div></div></div>
 ${muiQuestion(3, 'Notice Period (in Days)', 'mui-55184')}
 <button type="button">Submit</button></form>`;
const EXPERIENCE_BANDS = ['0-1 Years', '1-3 Years', '3-5 Years', '5+ Years'];

/** Material UI v4's Autocomplete, as far as a pick needs: typing or pressing
 *  the input opens a portal list; a clicked option goes into the input and
 *  the frame closes. */
function muiAutocomplete(doc, id, options) {
  const input = doc.getElementById(id);
  const frame = doc.getElementById(`${id}-frame`);
  const close = () => { const ul = doc.getElementById(`${id}-list`); if (ul) ul.remove(); frame.setAttribute('aria-expanded', 'false'); };
  const open = () => {
    close();
    frame.setAttribute('aria-expanded', 'true');
    const ul = doc.createElement('ul');
    ul.id = `${id}-list`;
    ul.setAttribute('role', 'listbox');
    const typed = String(input.value || '').toLowerCase();
    for (const text of options.filter(o => !typed || o.toLowerCase().includes(typed))) {
      const li = doc.createElement('li');
      li.setAttribute('role', 'option');
      li.textContent = text;
      li.addEventListener('click', () => { input.value = text; close(); });
      ul.appendChild(li);
    }
    doc.body.appendChild(ul);
  };
  input.addEventListener('mousedown', open);
  input.addEventListener('input', open);
}

test('IDfy questions: each is read by its own name and "*", a Material UI dropdown is one dropdown', async () => {
  await withForm(IDFY_QUESTIONS, {}, async () => {
    const rows = d.describeFields(d.findForm());
    deepEq(rows.map(r => [r.label, r.kind, r.required]), [
      ['1. Total Experience*', 'combobox', true],
      ['2. Current CTC ( in INR )*Please enter the value in Full, e.g - 3500000', 'text', true],
      ['3. Notice Period (in Days)*', 'combobox', true],
    ]);
  });
});

test('IDfy questions: the notice period is picked from the Material UI list, not typed', async () => {
  await withForm(IDFY_QUESTIONS, {}, async (env) => {
    muiAutocomplete(env.document, 'mui-55184', ['Immediate', '15', '30', '60', '90']);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, { notice_period: '30' }) });
    const result = await run_.runAutofill(ctx, null);
    eq(env.document.getElementById('mui-55184').value, '30');
    eq(env.document.getElementById('mui-55184-frame').getAttribute('aria-expanded'), 'false', 'picked, list closed');
    eq(byLabel(result.decisions, '3. Notice Period').outcome, 'ok');
  });
});

// "2" typed into this list filters every band away. Opened and read whole,
// the band holding 2 years is clicked.
test('IDfy questions: 2 years of experience picks the "1-3 Years" band', async () => {
  await withForm(IDFY_QUESTIONS, {}, async (env) => {
    muiAutocomplete(env.document, 'mui-41490', EXPERIENCE_BANDS);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, { years_of_experience: '2' }) });
    const result = await run_.runAutofill(ctx, null);
    eq(env.document.getElementById('mui-41490').value, '1-3 Years');
    eq(env.document.getElementById('mui-41490-frame').getAttribute('aria-expanded'), 'false', 'picked, list closed');
    eq(byLabel(result.decisions, '1. Total Experience').outcome, 'ok');
  });
});

// Databricks' Greenhouse (Dec 2026): "Do you have more than 3+ years of
// experience?" over Yes / No took the profile's "2", which no option fits. The
// field stayed empty and, answered as far as the code knew, never reached a
// model. Now the resume pass gets it, with the list the writer saw.
const threshold = (label, id, required) => {
  const html = muiQuestion(1, label, id);
  return required ? html : html.replace('<sup>*</sup>', '');
};

/** muiAutocomplete, closing on Escape and blur as the real one does: a list
 *  left open by a refused pick must not stand in for the next field's. */
function closingMui(doc, id, options) {
  muiAutocomplete(doc, id, options);
  const input = doc.getElementById(id);
  const close = () => {
    const ul = doc.getElementById(`${id}-list`);
    if (ul) ul.remove();
    doc.getElementById(`${id}-frame`).setAttribute('aria-expanded', 'false');
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  input.addEventListener('blur', close);
}

// A question naming no number of years: the profile's 2 settles no Yes / No
// (a numbered one is answered from the profile — yearsYesNo).
test('a profile answer that fits no option goes to the resume pass, with the real options', async () => {
  const form = `<form id="apply"><h2>Questions</h2>
    <label for="fn">First Name</label><input id="fn" name="first_name">
    ${threshold('Do you have the required years of experience?', 'yoe3', true)}
    ${threshold('Do you have senior-level years of experience?', 'yoe5', false)}
    <button type="button">Submit</button></form>`;
  const asked = [];
  const forceAnswer = (f) => { asked.push(f); return /required years/.test(f.label) ? 'No' : null; };
  await withForm(form, { forceAnswer }, async (env) => {
    closingMui(env.document, 'yoe3', ['Yes', 'No']);
    closingMui(env.document, 'yoe5', ['Yes', 'No']);
    const result = await run_.runAutofill(Object.assign({}, CTX, { resumePass: true }), null);

    const req = asked.find(f => /required years/.test(f.label));
    ok(req, `sent: ${asked.map(f => f.label).join(' | ')}`);
    deepEq(req.options, ['Yes', 'No'], 'the list the writer saw');
    eq(req.required, true);
    const d3 = byLabel(result.decisions, 'required years');
    eq(env.document.getElementById('yoe3').value, 'No', `${d3.action} ${d3.outcome} ${d3.reason}`);
    eq(d3.source, 'ai_forced');
    eq(d3.outcome, 'ok');

    // Optional: sent as optional, and left blank when the model gives nothing.
    const opt = asked.find(f => /senior-level/.test(f.label));
    ok(opt, 'the optional failure is sent too');
    eq(opt.required, false);
    eq(env.document.getElementById('yoe5').value, '');
    eq(byLabel(result.decisions, 'senior-level').action, p.ASK, 'needs you, not ✓');
  });
});

test('a forced answer that will not go in either is the person\'s, not a ✓', async () => {
  const form = `<form id="apply"><label for="fn">First Name</label><input id="fn" name="first_name"><label for="em">Email</label><input id="em" name="email" type="email">${threshold('Do you have the required years of experience?', 'yoe3', true)}
    <button type="button">Submit</button></form>`;
  await withForm(form, { forceAnswer: () => 'Maybe' }, async (env) => {
    closingMui(env.document, 'yoe3', ['Yes', 'No']);
    const result = await run_.runAutofill(Object.assign({}, CTX, { resumePass: true }), null);
    const d = byLabel(result.decisions, 'required years');
    eq(env.document.getElementById('yoe3').value, '');
    eq(d.action, p.ASK, `${d.action} ${d.outcome}`);
  });
});

// The profile's years against a numbered Yes / No question: compared with the
// number. Ashby's buttons pressed Yes for a stored "1" on "minimum of 3 years"
// (Protegrity, Dec 2026); Greenhouse's "3+ years" dropdown refused the stored
// "2" outright and needed the resume pass (Databricks, Dec 2026).
test('years of experience answer a numbered Yes / No from the profile: Ashby buttons, Greenhouse list', async () => {
  const yesNoBox = (id, q) => `<div class="ashby-application-form-field-entry" data-field-path="${id}">
      <label class="_required_f7cvd_91 ashby-application-form-question-title" for="${id}">${q}</label>
      <div class="_yesno_1e3gg_148 ashby-application-form-input-yesno">
        <button class="ashby-application-form-input-yesno-option" aria-pressed="false" data-option="yes">Yes</button>
        <button class="ashby-application-form-input-yesno-option" aria-pressed="false" data-option="no">No</button>
        <input type="checkbox" tabindex="-1" name="${id}">
      </div></div>`;
  const ashby = `<div class="ashby-application-form-container">
      <div class="ashby-application-form-field-entry"><label for="_systemfield_name">Full Name</label><input id="_systemfield_name" required></div>
      <div class="ashby-application-form-field-entry"><label for="_systemfield_email">Email</label><input id="_systemfield_email" type="email" required></div>
      ${yesNoBox('q-min3', 'Do you have a minimum of 3 years experience?')}
      ${yesNoBox('q-min1', 'Do you have 1+ years of experience?')}
    </div>`;
  await withForm(ashby, {}, async (env) => {
    fixtures.wireAshbyYesNo(env.document);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, { years_of_experience: '1' }) });
    await run_.runAutofill(ctx, null);
    eq(pressed(env, 'q-min3'), 'No', '1 year is not a minimum of 3');
    eq(pressed(env, 'q-min1'), 'Yes', '1 year is 1+');
  });

  const greenhouse = `<form id="apply"><label for="fn">First Name</label><input id="fn" name="first_name">
    <label for="em">Email</label><input id="em" name="email" type="email">
    ${threshold('Do you have more than 3+ years of experience?', 'yoe3', true)}
    <button type="button">Submit</button></form>`;
  const asked = [];
  await withForm(greenhouse, { forceAnswer: (f) => { asked.push(f.label); return null; } }, async (env) => {
    closingMui(env.document, 'yoe3', ['Yes', 'No']);
    const result = await run_.runAutofill(Object.assign({}, CTX, { resumePass: true }), null);
    const d = byLabel(result.decisions, '3+ years');
    eq(env.document.getElementById('yoe3').value, 'No', `${d.action} ${d.outcome} ${d.reason}`);
    eq(d.source, 'profile');
    ok(!asked.some(l => /3\+ years/.test(l)), 'no resume pass needed');
  });
});

// Ashby's checkbox question, as served (Protegrity, Dec 2026): every box is
// named after its own option, so grouping by name made six questions called
// "Yellow", "Orange"…, none required, none answerable.
test('Ashby checkbox question: the boxes are one required question, answered by the model', async () => {
  const qid = '5276e2c8-420a-4e35-b17e-1c499ff22a3d';
  const box = (i, text) => `<div class="_option_8c4kb_34 ashby-application-form-input-checkbox-group-option"><span class="ashby-application-form-input-checkbox-group-option-checkbox _container_1danv_28" data-disabled="false"><input type="checkbox" id="cf6a_${qid}-labeled-checkbox-${i}" name="${text}"></span><label for="cf6a_${qid}-labeled-checkbox-${i}" class="_label_8c4kb_42  ashby-application-form-input-checkbox-group-option-label">${text}</label></div>`;
  const form = `<div class="ashby-application-form-container">
      <div class="ashby-application-form-field-entry"><label for="_systemfield_name">Full Name</label><input id="_systemfield_name" required></div>
      <div class="ashby-application-form-field-entry"><label for="_systemfield_email">Email</label><input id="_systemfield_email" type="email" required></div>
      <fieldset class="_container_8c4kb_28 _fieldEntry_1jxsh_28 ashby-application-form-input-checkbox-group"><label class="_heading_f7cvd_52 _required_f7cvd_91 _label_1jxsh_42 ashby-application-form-question-title" for="${qid}">What color is the sky</label>${
        ['Yellow ', 'Orange', 'Blue', 'White', 'Green', 'Other'].map((t, i) => box(i, t)).join('')}</fieldset>
    </div>`;
  const sent = [];
  const answerFor = (f) => { sent.push(f); return /color is the sky/i.test(f.label) ? 'Blue' : undefined; };
  await withForm(form, { answerFor }, async (env) => {
    const result = await run_.runAutofill(CTX, null);
    const sky = result.decisions.filter(d => d.row && d.row.kind === 'checkbox');
    eq(sky.length, 1, `one question, not one per colour: ${sky.map(d => d.label).join(' | ')}`);
    eq(sky[0].label, 'What color is the sky');
    ok(sky[0].row.required, 'required, from the question\'s class');
    const f = sent.find(x => /color is the sky/i.test(x.label));
    ok(f, `sent to the model as the question: ${sent.map(x => x.label).join(' | ')}`);
    deepEq((f.options || []).map(o => String(o).trim()), ['Yellow', 'Orange', 'Blue', 'White', 'Green', 'Other']);
    const checked = Array.from(env.document.querySelectorAll('fieldset input[type=checkbox]'))
      .filter(x => x.checked).map(x => x.getAttribute('name').trim());
    deepEq(checked, ['Blue']);
  });
});

/** A type-to-search list: nothing until typed, then the rows naming what was typed. */
function searchOnlyBox(doc, id, rows, listsAll) {
  const input = doc.getElementById(id);
  const frame = doc.getElementById(`${id}-frame`);
  const close = () => { const ul = doc.getElementById(`${id}-list`); if (ul) ul.remove(); frame.setAttribute('aria-expanded', 'false'); };
  const open = () => {
    close();
    const typed = String(input.value || '').toLowerCase().trim();
    frame.setAttribute('aria-expanded', 'true');
    if (!typed) return;
    const ul = doc.createElement('ul');
    ul.id = `${id}-list`;
    ul.setAttribute('role', 'listbox');
    // `listsAll` may instead be the search itself: typed text → the rows it lists.
    const found = typeof listsAll === 'function' ? listsAll(typed)
      : rows.filter(r => listsAll || typed.split(/\s+/).some(w => w.length > 2 && r.toLowerCase().includes(w)));
    for (const text of found) {
      const li = doc.createElement('li');
      li.setAttribute('role', 'option');
      li.textContent = text;
      li.addEventListener('click', () => { input.value = text; close(); });
      ul.appendChild(li);
    }
    doc.body.appendChild(ul);
  };
  input.addEventListener('mousedown', open);
  input.addEventListener('input', open);
}

test('a search-only list the school is not in goes to the resume pass with the searches tried', async () => {
  const form = `<form id="apply"><label for="fn">First Name</label><input id="fn" name="first_name"><label for="em">Email</label><input id="em" name="email" type="email">${muiQuestion(1, 'School', 'school').replace('<span class="MuiTypography-root-1170">1. </span>', '')}<button type="button">Submit</button></form>`;
  const asked = [];
  await withForm(form, { forceAnswer: (f) => { asked.push(f); return 'Other'; } }, async (env) => {
    // Whatever is typed, the same poor results: none is the candidate's school.
    searchOnlyBox(env.document, 'school', ['Jacksonville University', 'James Madison University', 'Other'], true);
    const result = await run_.runAutofill(Object.assign({}, CTX, { resumePass: true }), null);
    const f = asked.find(x => /School/.test(x.label));
    ok(f, 'sent to the resume pass');
    deepEq(f.options, [], 'no list to choose from');
    ok(f.searched.length > 0 && f.searched.some(s => /Jacksonville University \| James Madison University/.test(s)),
       `the searches and what they listed: ${JSON.stringify(f.searched)}`);
    eq(env.document.getElementById('school').value, 'Other');
    eq(byLabel(result.decisions, 'School').outcome, 'ok');
  });
});

// The resume pass's answer to a search box is a word to type, not the answer.
// Asked for a search term, the model sent "University", and the first row
// holding that word, "Aarhus University", was clicked for a school Greenhouse
// does not list (Databricks, Dec 2026).
const SCHOOL_FORM = `<form id="apply"><label for="fn">First Name</label><input id="fn" name="first_name"><label for="em">Email</label><input id="em" name="email" type="email">${muiQuestion(1, 'School', 'school').replace('<span class="MuiTypography-root-1170">1. </span>', '')}<button type="button">Submit</button></form>`;

async function schoolSearch(search, answer) {
  const asked = [];
  let out = null;
  await withForm(SCHOOL_FORM, { forceAnswer: (f) => { asked.push(f); return answer; } }, async (env) => {
    searchOnlyBox(env.document, 'school', [], search);
    const result = await run_.runAutofill(Object.assign({}, CTX, { resumePass: true }), null);
    const f = asked.find(x => /School/.test(x.label));
    ok(f && f.searched.length > 0, 'sent to the resume pass as a search box');
    out = { value: env.document.getElementById('school').value, d: byLabel(result.decisions, 'School') };
  });
  return out;
}

test('a generic search word from the resume pass clicks no stranger\'s school', async () => {
  // The profile's "Indian Institute of Technology Delhi" lists nothing; "University" lists every university.
  const { value, d } = await schoolSearch(
    typed => (typed === 'university' ? ['Aarhus University', 'Aalto University', 'Abilene Christian University'] : []),
    'University');
  eq(value, '', 'nothing clicked');
  eq(d.action, p.ASK, `${d.action} ${d.outcome}`);
  const shown = (d.options || []).map(o => (typeof o === 'string' ? o : o.label));
  ok(shown.includes('Aarhus University'), `the rows seen, offered to the person: ${shown.join(' | ')}`);
});

test('a search word that lists the person\'s own school picks that row', async () => {
  // "IIT" lists two IITs: only Delhi holds every word of the stored school.
  const { value, d } = await schoolSearch(
    typed => (typed === 'iit' ? ['Indian Institute of Technology Bombay (IIT Bombay)',
      'Indian Institute of Technology Delhi (IIT Delhi)'] : []),
    'IIT');
  eq(value, 'Indian Institute of Technology Delhi (IIT Delhi)');
  eq(d.outcome, 'ok');
});

// Greenhouse's Education years are number inputs. "date" in "End date year"
// made the model's 2027 into "01/01/2027", which the box refused, and "Start
// date year" was taken for when the person can start work (Databricks, Dec 2026).
test('Education\'s year boxes take the year alone, and never the availability date', async () => {
  const form = `<form id="apply"><label for="fn">First Name</label><input id="fn" name="first_name">
    <label for="em">Email</label><input id="em" name="email" type="email">
    <h3>Education</h3>
    <label for="sy">Start date year*</label><input id="sy" type="number" required>
    <label for="ey">End date year*</label><input id="ey" type="number" required>
    <button type="button">Submit</button></form>`;
  const asked = [];
  const answers = { 'Start date year': '2023', 'End date year': '2027' };
  await withForm(form, { answerFor: (f) => { asked.push(f.label); return answers[f.label.replace(/\*$/, '')]; } }, async (env) => {
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK, { available_start_date: 'Immediately' }) });
    const result = await run_.runAutofill(ctx, null);
    ok(asked.some(l => /Start date year/.test(l)), `asked the model: ${asked.join(' | ')}`);
    eq(env.document.getElementById('sy').value, '2023');
    eq(env.document.getElementById('ey').value, '2027');
    eq(byLabel(result.decisions, 'Start date year').outcome, 'ok');
    eq(byLabel(result.decisions, 'End date year').outcome, 'ok');
  });
});

test('a search word that is exactly a listed row picks it', async () => {
  const { value, d } = await schoolSearch(
    typed => (typed === 'iit delhi' ? ['IIIT Delhi', 'IIT Delhi'] : []),
    'IIT Delhi');
  eq(value, 'IIT Delhi');
  eq(d.outcome, 'ok');
});

// The real page: those questions in a Material UI Dialog over the job page,
// which closes on Escape. The dropdown writer's Escape closed the whole
// application and left the job page (IDfy, Dec 2026).
const IDFY_IN_DIALOG = `<div class="MuiDialog-root" role="presentation" id="dlg"><div class="MuiDialog-container-704">
 <div class="MuiPaper-root-48 MuiDialog-paper-705 MuiDialog-paperScrollPaper-706" role="dialog">${IDFY_QUESTIONS}</div></div></div>`;

test('IDfy questions in a popup: the dropdowns are filled and the popup stays open', async () => {
  await withForm(IDFY_IN_DIALOG, {}, async (env) => {
    const dlg = env.document.getElementById('dlg');
    let escapes = 0;
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { escapes++; dlg.remove(); } });
    muiAutocomplete(env.document, 'mui-41490', EXPERIENCE_BANDS);
    muiAutocomplete(env.document, 'mui-55184', ['Immediate', '15', '30', '60', '90']);
    const ctx = Object.assign({}, CTX, { answerBank: Object.assign({}, BANK,
      { years_of_experience: '2', notice_period: '30' }) });
    const result = await run_.runAutofill(ctx, null);
    eq(escapes, 0, 'no Escape reached the popup');
    ok(dlg.isConnected, 'the application is still open');
    eq(env.document.getElementById('mui-41490').value, '1-3 Years');
    eq(env.document.getElementById('mui-55184').value, '30');
    eq(byLabel(result.decisions, '3. Notice Period').outcome, 'ok');
  });
});

// IDfy's Current Location: Material UI's Google Places box. A row is the city
// in two inline pieces (the typed part bold) and its region on a line of its
// own: <span>Kolkat</span><span>a</span><p>West Bengal, India</p>. Read as
// "KolkataWest Bengal, India", no word check matched, and after a slow first
// search the "West Bengal" results gave "Sankari" by nearest spelling (Dec 2026).
const IDFY_LOCATION = `<form id="apply"><h2>Questions</h2>${muiQuestion(4, 'Current Location', 'loc')}
 <label for="nat">5. Nationality*</label><input id="nat" type="text" required>
 <button type="button">Submit</button></form>`;
const PLACES = {
  kolkata: [['Kolkata', 'West Bengal, India'], ['Ward Number 69', 'West Bengal, India']],
  'west bengal': [['Ramchandrapur', 'West Bengal, India'], ['Aurangabad', 'West Bengal, India'],
                  ['Sankari', 'West Bengal, India'], ['Rajgram', 'West Bengal, India']],
  india: [['India', ''], ['Indiana', 'USA']],
};

/** The places box: the rows for what is typed, `delay` ms after the last
 *  keystroke — or, while the service is still starting (`coldMs` from the first
 *  keystroke), only once it has started. Returns the rows clicked. */
function placesBox(doc, id, { places = PLACES, coldMs = 0, delay = 150 } = {}) {
  const input = doc.getElementById(id);
  const frame = doc.getElementById(`${id}-frame`);
  const picked = [];
  let warmAt = 0, timer = null;
  const close = () => { const ul = doc.getElementById(`${id}-list`); if (ul) ul.remove(); frame.setAttribute('aria-expanded', 'false'); };
  const render = () => {
    close();
    const typed = String(input.value || '').trim().toLowerCase();
    const key = Object.keys(places).find(k => typed && k.startsWith(typed) && typed.length >= 3);
    if (!key) return;
    frame.setAttribute('aria-expanded', 'true');
    const ul = doc.createElement('ul');
    ul.id = `${id}-list`;
    ul.setAttribute('role', 'listbox');
    places[key].forEach(([name, region], i) => {
      const li = doc.createElement('li');
      li.setAttribute('role', 'option');
      li.id = `google-map-demo-option-${i}`;
      const cut = Math.max(1, Math.min(typed.length, name.length) - 1);
      li.innerHTML = `<div class="MuiGrid-container"><div class="MuiGrid-item"><svg></svg></div><div class="MuiGrid-item">`
        + `<span style="font-weight: 700;">${name.slice(0, cut)}</span><span style="font-weight: 400;">${name.slice(cut)}</span>`
        + (region ? `<p class="MuiTypography-body2">${region}</p>` : '') + `</div></div>`;
      li.addEventListener('click', () => { picked.push(name); input.value = region ? `${name}, ${region}` : name; close(); });
      ul.appendChild(li);
    });
    doc.body.appendChild(ul);
  };
  input.addEventListener('input', () => {
    if (!warmAt) warmAt = Date.now() + coldMs;
    clearTimeout(timer);
    timer = setTimeout(render, Math.max(delay, warmAt - Date.now()));
  });
  return picked;
}

test('a two-line row reads with a space between its lines, never inside a highlighted word', async () => {
  await withForm('<ul role="listbox"><li id="r" role="option"><div><div><span style="font-weight:700">Kolkat</span><span>a</span><p>West Bengal, India</p></div></div></li></ul>', {}, async (env) => {
    eq(d.optionLabel(env.document.getElementById('r')), 'Kolkata West Bengal, India');
  });
});

test('IDfy location: Kolkata is picked from the places list', async () => {
  await withForm(IDFY_LOCATION, {}, async (env) => {
    placesBox(env.document, 'loc');
    const result = await run_.runAutofill(CTX, null);
    eq(env.document.getElementById('loc').value, 'Kolkata, West Bengal, India');
    eq(byLabel(result.decisions, '4. Current Location').outcome, 'ok');
  });
});

test('IDfy location: a slow first search still ends on Kolkata, never another town of the state', async () => {
  await withForm(IDFY_LOCATION, {}, async (env) => {
    const picked = placesBox(env.document, 'loc', { coldMs: 1500 });
    await run_.runAutofill(CTX, null);
    deepEq(picked, ['Kolkata']);
    eq(env.document.getElementById('loc').value, 'Kolkata, West Bengal, India');
  });
});

test('IDfy location: with no Kolkata row anywhere, nothing is picked', async () => {
  await withForm(IDFY_LOCATION, {}, async (env) => {
    const places = { 'west bengal': PLACES['west bengal'], india: PLACES.india };
    const picked = placesBox(env.document, 'loc', { places });
    await run_.runAutofill(CTX, null);
    deepEq(picked, [], 'no town of the state, and not the country, for a known city');
    notOk(/Sankari|Ramchandrapur|Aurangabad|Rajgram|India/.test(env.document.getElementById('loc').value));
  });
});

test('a real <select> is never typed into when no option matches; a fake one still is', async () => {
  await withForm(ABBOTT_FORM(), {}, async (env) => {
    const el = abbottDegree(env);
    const [row] = d.describeFields(d.findForm()).filter(r => r.el === el);
    const res = await write_.applyDecision({ row, value: 'Kindergarten Certificate', candidates: [], label: row.label });
    notOk(res.ok);
    eq(el.value, '', 'left empty');
    eq(row.searchTrace, undefined, 'no search was typed');
  });
  const FAKE = `<form id="apply"><h2>Apply</h2><label for="fn">First Name*</label><input id="fn" required>
    <label for="em">Email*</label><input id="em" type="email" required>
    <label for="dg">Degree*</label><select id="dg" required><option value="">Please Select</option></select></form>`;
  await withForm(FAKE, {}, async (env) => {
    const el = env.document.getElementById('dg');
    // Discovery passes over an option-less select; a widget built on one is
    // described as one, so the row is made as it would be.
    const row = { key: 'dg', el, kind: 'select', label: 'Degree*', required: true, options: [], members: [], hints: {} };
    await write_.applyDecision({ row, value: 'Bachelors', candidates: [], label: row.label });
    ok(Array.isArray(row.searchTrace), 'a select with no real options is searched like a custom box');
  });
});

test('pause reasons: an empty box the form flags needs an answer; a filled one it flags was rejected', async () => {
  await withForm(ABBOTT_FORM(), {}, async (env) => {
    const result = await run_.runAutofill(abbottCtx({ degree: 'Diploma in Mechanical Engineering' }), null);
    const el = abbottDegree(env);
    el.setAttribute('aria-invalid', 'true');
    deepEq(run_.pageBlockers(result.decisions).map(b => b.reason), ['needs an answer']);
    el.value = '6';
    deepEq(run_.pageBlockers(result.decisions).map(b => b.reason), ['the form rejected this']);
  });
});

// Abbott (Phenom), step "Consent", as captured (Dec 2026), its terms shortened.
// One fieldset ("You are applying for -") wraps the whole step; its three
// unnamed checkboxes each sit under their own block of terms.
const TERMS = 'I agree that the Abbott Company posting the position may use my personal data, such as name, '
  + 'address and work history, collected on this site for recruitment purposes only, in accordance with this privacy policy.';
const ABBOTT_CONSENT = `<form class="rjsf" novalidate=""><div class="form-group field field-object is-valid">
 <fieldset id="" aria-labelledby="__title"><legend id="__title" role="heading">You are applying for -</legend>
 <div class="row no-gutter form-fields">
  <div class="col-md-12"><div class="form-group field field-string privacy-policy-content"><div><div class="markdown">
   <p>Privacy Policy and Terms and Conditions</p><p>${TERMS}</p><p>${TERMS}</p></div></div></div></div>
  <div class="col-md-12"><div class="form-group field field-boolean privacy-one"><div class="checkbox"><label>
   <input type="checkbox" aria-describedby="privacyOne" id="privacyOne" class="checkbox-control" required="" aria-required="true" value="">
   <span class="required">*</span><span><p>Yes, I have read and agree to the processing of my personal information as described above.</p></span>
  </label></div></div></div>
  <div class="col-md-12"><div class="form-group field field-object ai-object"><fieldset id="contentObject" aria-labelledby="contentObject__title">
   <legend id="contentObject__title" role="heading">contentObject</legend><div class="markdown"><p>AI Applicant Consent Language</p>
   <p>By selecting the checkbox labeled Consent for AI-Assisted Screening, you voluntarily consent to the use of artificial
   intelligence technologies by the applicable Abbott entity recruiting for this position as part of the recruitment and selection process.</p></div>
  </fieldset></div></div>
  <div class="col-md-12"><div class="form-group field field-boolean ai-context"><div class="checkbox"><label>
   <input type="checkbox" aria-describedby="contextAI" id="contextAI" class="checkbox-control" aria-required="false" value="">
   <span>Accept: Consent for AI-Assisted Screening</span></label></div></div></div>
  <div class="col-md-12"><div class="form-group field field-object ai-object"><fieldset id="marketcontentObject" aria-labelledby="marketcontentObject__title">
   <legend id="marketcontentObject__title" role="heading">marketcontentObject</legend><div class="markdown"><p>By checking the box below,
   I agree to receive text messages, WhatsApp and/or emails from Abbott for general job opportunities and company news. I understand these
   messages may be generated using an automatic telephone dialing system. Consent is voluntary.</p></div></fieldset></div></div>
  <div class="col-md-12"><div class="form-group field field-boolean sms-optin"><div class="checkbox"><label>
   <input type="checkbox" aria-describedby="marketingConsent" id="marketingConsent" class="checkbox-control" aria-required="false" value="">
   <span>I agree</span></label></div></div></div>
 </div></fieldset></div>
 <div class="navigation Consent-step"><button type="submit" class="btn btn-navigate btn-next" id="next" aria-label="Next">Next</button></div>
</form>`;

test('Abbott consent: three boxes under their own terms are three questions, not one "You are applying for -"', async () => {
  await withForm(ABBOTT_CONSENT, {}, async (env) => {
    const rows = d.describeFields({ root: env.document.querySelector('form'),
      fields: [...env.document.querySelectorAll('input[type="checkbox"]')] });
    eq(rows.length, 3, rows.map(r => r.label).join(' | '));
    ok(/I have read and agree to the processing/.test(rows[0].label), rows[0].label);
    ok(rows[0].required, 'the privacy agreement is required');
    eq(rows[1].label, 'Accept: Consent for AI-Assisted Screening');
    eq(rows[2].label, 'I agree');
    notOk(rows.some(r => /You are applying for/.test(r.label)), 'no field takes the page heading as its question');
  });
});

test('Abbott consent, agent fill: the required box and the AI-screening consent are ticked, the text-message opt-in never', async () => {
  const asked = [];
  await withForm(ABBOTT_CONSENT, {
    // The fill AI's consent rule: "yes" to a consent box.
    answerFor: (f) => { asked.push(f.label); return f.kind === 'checkbox' ? 'yes' : undefined; },
  }, async (env) => {
    d.useFormRoot(env.document.querySelector('form'));
    try {
      // The terms permission off, as by default: the agent's own rule ticks it.
      const ctx = Object.assign({}, CTX, { agentRun: true,
        answerBank: Object.assign({}, BANK, { accepts_employer_terms_and_privacy_policy: 'No' }) });
      const result = await run_.runAutofill(ctx, null);
      const box = id => env.document.getElementById(id).checked;
      ok(box('privacyOne'), 'the required privacy agreement is ticked');
      ok(box('contextAI'), 'the AI-screening consent is ticked');
      notOk(box('marketingConsent'), 'the text-message opt-in is left alone');
      deepEq(asked, ['Accept: Consent for AI-Assisted Screening'], 'only the AI-screening consent needed the model');
      eq(run_.pageBlockers(result.decisions).length, 0, 'nothing left holding the page up');
    } finally {
      d.useFormRoot(null);
    }
  });
});

test('checkboxes side by side in a fieldset are still one question with options', async () => {
  await withForm(`<form id="apply"><input aria-label="First name"><input aria-label="Email" type="email">
    <fieldset><legend>Which languages do you speak?</legend>
      <label><input type="checkbox" value="en"> English</label>
      <label><input type="checkbox" value="hi"> Hindi</label>
      <label><input type="checkbox" value="bn"> Bengali</label></fieldset></form>`, {}, async (env) => {
    const rows = d.describeFields({ root: env.document.querySelector('form'),
      fields: [...env.document.querySelectorAll('input[type="checkbox"]')] });
    eq(rows.length, 1);
    eq(rows[0].label, 'Which languages do you speak?');
    eq(rows[0].options.length, 3);
  });
});

await run('integration');
