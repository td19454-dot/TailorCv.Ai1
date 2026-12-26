// "Apply with tailored resume" — the worker's side (background.js): which
// tailored resume an application gets, and what happens when there is none.
//
// background.js is a classic service-worker script, so it runs here in a vm
// context with a fake chrome.* and a fake server, and is driven through its
// own onMessage listener exactly as the panel drives it.
//
// Run: node test/tailored.test.mjs

import { test, run, ok, notOk, eq } from './harness.mjs';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const JD_A = 'We are hiring a Junior iOS Engineer to build trading apps in Swift and SwiftUI. '.repeat(6);
const JD_B = 'Backend engineer for payments: Go, Postgres, Kafka, and on-call for the ledger service. '.repeat(6);
const JOB_A = { jd_string: JD_A, role: 'Jr Engineer - Software (iOS)', company: 'Interactive Brokers',
                url: 'https://www.linkedin.com/jobs/view/111/' };
const JOB_B = { jd_string: JD_B, role: 'Backend Engineer, Payments', company: 'Stripe',
                url: 'https://www.linkedin.com/jobs/view/222/' };

const TAILORED_PDF = 'VEFJTE9SRUQ=';   // "TAILORED"
const BASE_PDF_BYTES = new TextEncoder().encode('BASE');

function response(status, body, { headers = {}, bytes = null } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: n => headers[n.toLowerCase()] || null },
    json: async () => body,
    arrayBuffer: async () => (bytes || new Uint8Array()).buffer,
  };
}

/** A fresh worker. `server.tailor(payload)` -> [status, body], optionally after `server.tailorMs`. */
function worker(server = {}) {
  const store = { local: {}, session: {} };
  const area = (name) => ({
    async get(keys) {
      const all = store[name];
      if (keys == null) return { ...all };
      const out = {};
      for (const k of [].concat(keys)) if (k in all) out[k] = all[k];
      return out;
    },
    async set(obj) { Object.assign(store[name], JSON.parse(JSON.stringify(obj))); },
    async remove(keys) { for (const k of [].concat(keys)) delete store[name][k]; },
  });
  const listeners = {};
  const listen = name => ({ addListener: fn => { listeners[name] = fn; } });
  const calls = { tailor: 0, base: 0, downloads: [] };

  const fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('/api/extension/tailor-resume')) {
      calls.tailor++;
      const payload = JSON.parse(init.body || '{}');
      if (server.tailorMs) await new Promise(r => setTimeout(r, server.tailorMs));
      const [status, body] = server.tailor ? server.tailor(payload) : [200, {
        pdf_base64: TAILORED_PDF, saved_resume_id: 41 + calls.tailor,
        resume_data: { name: 'Ada Lovelace' }, filename: 'tailored_resume.pdf',
      }];
      return response(status, body);
    }
    if (u.includes('/api/extension/add-skills')) {
      return response(200, { pdf_base64: 'V0lUSFNLSUxMUw==', added: ['Swift'] });   // "WITHSKILLS"
    }
    if (u.includes('/api/extension/base-resume/file')) {
      calls.base++;
      return response(200, null, { bytes: BASE_PDF_BYTES,
        headers: { 'content-disposition': 'attachment; filename="ada_base.pdf"', 'content-type': 'application/pdf' } });
    }
    return response(200, {});
  };

  const ctx = {
    console: { log() {}, info() {}, warn() {}, error() {} },
    setTimeout, clearTimeout, setInterval, clearInterval, Promise, URL, TextEncoder,
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    atob: s => Buffer.from(s, 'base64').toString('binary'),
    fetch,
    chrome: {
      storage: { local: area('local'), session: area('session') },
      runtime: { onMessage: listen('message'), onMessageExternal: listen('external'), sendMessage: async () => {} },
      action: { onClicked: listen('action') },
      tabs: { onUpdated: listen('tabUpdated'), onRemoved: listen('tabRemoved'),
              query: async () => [], sendMessage: async () => {} },
      cookies: { get: async () => null },
      downloads: { download: async (d) => { calls.downloads.push(d); } },
      scripting: { executeScript: async () => [] },
    },
  };
  ctx.self = ctx;
  ctx.globalThis = ctx;
  ctx.importScripts = (file) => {
    if (file === 'agent_bg.bundle.js') throw new Error('not in this test');
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8'), ctx, { filename: 'background.js' });

  const send = (msg, sender = { tab: { id: 7 }, frameId: 0 }) => new Promise((resolve) => {
    listeners.message(msg, sender, resolve);
  });
  const external = (msg) => new Promise((resolve) => listeners.external(msg, {}, resolve));
  return { send, external, calls, store };
}

/** The job as the panel describes it (content.js jobsForResume). */
const asPage = (job, extra = {}) => Object.assign({ urls: [job.url] }, job, extra);

// ── A resume tailored with the Tailor button ──────────────────

test('a resume tailored with the Tailor button is uploaded on that job\'s application', async () => {
  const w = worker();
  const t = await w.send({ type: 'TAILOR_AND_DOWNLOAD', payload: { ...JOB_A } });
  ok(t.data && t.data.success, 'the tailor itself still works');
  eq(w.calls.downloads.length, 1, 'and still downloads');
  const found = (await w.send({ type: 'TAILORED_FIND', jobs: [asPage(JOB_A)] })).data;
  ok(found && found.ready, `found: ${JSON.stringify(found)}`);
  const file = (await w.send({ type: 'AF_GET_RESUME_FILE', doc: 'resume', resumeId: found.id })).data;
  eq(file.base64, TAILORED_PDF);
  ok(file.tailored, 'marked as the tailored one');
  eq(file.filename, 'Ada_Lovelace_Resume.pdf', 'named for the person, not "tailored_resume.pdf"');
});

test('another job\'s application never gets it', async () => {
  const w = worker();
  await w.send({ type: 'TAILOR_AND_DOWNLOAD', payload: { ...JOB_A } });
  const found = (await w.send({ type: 'TAILORED_FIND', jobs: [asPage(JOB_B)] })).data;
  eq(found, null);
});

test('the same job on the company\'s site: same title, the company worded differently', async () => {
  const w = worker();
  await w.send({ type: 'TAILOR_AND_DOWNLOAD', payload: { ...JOB_A } });
  const onSite = { jd_string: 'Their own careers-page wording of the role, quite different. '.repeat(6),
                   role: 'Jr Engineer - Software (iOS)', company: 'Interactive Brokers LLC',
                   url: 'https://careers.ibkr.com/jobs/123' };
  ok((await w.send({ type: 'TAILORED_FIND', jobs: [asPage(onSite)] })).data, 'found by title and company');
  const otherRole = Object.assign({}, onSite, { role: 'Senior Data Analyst' });
  eq((await w.send({ type: 'TAILORED_FIND', jobs: [asPage(otherRole)] })).data, null,
     'the same company, another role: not this resume');
});

test('the posting the application came from: the same description, whatever the title', async () => {
  const w = worker();
  await w.send({ type: 'TAILOR_AND_DOWNLOAD', payload: { ...JOB_A } });
  const recalled = { jd_string: `  ${JD_A.replace(/ /g, '  ')}\n`, role: '', company: '', url: 'https://x.example/apply' };
  ok((await w.send({ type: 'TAILORED_FIND', jobs: [asPage(recalled)] })).data, 'found by the description');
});

test('"Add skills" after a tailor: the application gets the final resume', async () => {
  const w = worker();
  await w.send({ type: 'TAILOR_AND_DOWNLOAD', payload: { ...JOB_A } });
  const found = (await w.send({ type: 'TAILORED_FIND', jobs: [asPage(JOB_A)] })).data;
  await w.send({ type: 'ADD_SKILLS', payload: { saved_resume_id: Number(found.id), skills: ['Swift'] } });
  const file = (await w.send({ type: 'AF_GET_RESUME_FILE', doc: 'resume', resumeId: found.id })).data;
  eq(file.base64, 'V0lUSFNLSUxMUw==');
});

test('without a tailored resume asked for, the base resume goes up as before', async () => {
  const w = worker();
  await w.send({ type: 'TAILOR_AND_DOWNLOAD', payload: { ...JOB_A } });
  const file = (await w.send({ type: 'AF_GET_RESUME_FILE', doc: 'resume' })).data;
  eq(file.filename, 'ada_base.pdf');
  notOk(file.tailored);
  notOk(file.fallback, 'nothing was wanted, so nothing fell back');
});

// ── Tailoring for an application ──────────────────────────────

test('tailoring for an application: one tailor per job, and the upload waits for it', async () => {
  const w = worker({ tailorMs: 60 });
  const first = (await w.send({ type: 'TAILOR_FOR_APPLY', job: asPage(JOB_A) })).data;
  ok(first.pending, 'returns at once, still tailoring');
  const again = (await w.send({ type: 'TAILOR_FOR_APPLY', job: asPage(JOB_A) })).data;
  eq(again.id, first.id, 'a second request joins the first');
  const file = (await w.send({ type: 'AF_GET_RESUME_FILE', doc: 'resume', resumeId: first.id })).data;
  eq(file.base64, TAILORED_PDF, 'the upload got the tailored resume once it was ready');
  eq(w.calls.tailor, 1, 'tailored once');
  eq(w.calls.downloads.length, 0, 'nothing downloaded: it is for the application');
  const later = (await w.send({ type: 'TAILOR_FOR_APPLY', job: asPage(JOB_A) })).data;
  ok(later.ready, 'afterwards it is simply there');
  eq(w.calls.tailor, 1, 'and not tailored again');
});

test('no tailors left: the base resume goes up, and it says why', async () => {
  const w = worker({ tailor: () => [402, { error: 'upgrade_required' }] });
  const started = (await w.send({ type: 'TAILOR_FOR_APPLY', job: asPage(JOB_A) })).data;
  const file = (await w.send({ type: 'AF_GET_RESUME_FILE', doc: 'resume', resumeId: started.id })).data;
  eq(file.filename, 'ada_base.pdf', 'the base resume, so the upload is not lost');
  eq(file.fallback, 'upgrade_required');
  const found = (await w.send({ type: 'TAILORED_FIND', jobs: [asPage(JOB_A)] })).data;
  ok(found && found.failed && found.code === 'upgrade_required', 'the next page knows it failed');
  await w.send({ type: 'TAILOR_FOR_APPLY', job: asPage(JOB_A) });
  eq(w.calls.tailor, 1, 'and does not try (and pay) again');
});

test('the agent\'s run uses the tailor its Start Application began, however the site names the job', async () => {
  const w = worker({ tailorMs: 30 });
  const started = (await w.send({ type: 'TAILOR_FOR_APPLY', job: asPage(JOB_A), handoff: true })).data;
  const site = { jd_string: 'Apply now. '.repeat(40), role: 'Application', company: 'IBKR Careers', url: 'https://ibkr.example/apply' };
  const forAgent = (await w.send({ type: 'TAILORED_FIND', jobs: [asPage(site)], agent: true })).data;
  eq(forAgent && forAgent.id, started.id, 'the agent finds it');
  eq((await w.send({ type: 'TAILORED_FIND', jobs: [asPage(site)] })).data, null,
     'a fill the person starts on that page does not');
  const file = (await w.send({ type: 'AF_GET_RESUME_FILE', doc: 'resume', resumeId: forAgent.id })).data;
  ok(file.tailored);
});

test('logging out forgets the tailored resumes', async () => {
  const w = worker();
  await w.send({ type: 'TAILOR_AND_DOWNLOAD', payload: { ...JOB_A } });
  await w.send({ type: 'LOGOUT' });
  eq((await w.send({ type: 'TAILORED_FIND', jobs: [asPage(JOB_A)] })).data, null);
  notOk(w.store.local.tcv_tailored, 'nothing left in storage');
});

test('a new login, or a new base resume, forgets them too', async () => {
  for (const type of ['tailorcv-login-success', 'tailorcv-base-resume-updated']) {
    const w = worker();
    await w.send({ type: 'TAILOR_AND_DOWNLOAD', payload: { ...JOB_A } });
    await w.external({ type });
    eq((await w.send({ type: 'TAILORED_FIND', jobs: [asPage(JOB_A)] })).data, null, type);
  }
});

test('a cover letter upload is never swapped for a tailored resume', async () => {
  const w = worker();
  await w.send({ type: 'TAILOR_AND_DOWNLOAD', payload: { ...JOB_A } });
  const found = (await w.send({ type: 'TAILORED_FIND', jobs: [asPage(JOB_A)] })).data;
  const file = (await w.send({ type: 'AF_GET_RESUME_FILE', doc: 'cover_letter', resumeId: found.id })).data;
  notOk(file.tailored);
});

await run('tailored resume (worker)');
