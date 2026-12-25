// Where TailorCV runs (src/agent/access.js) and what the manifest grants at
// install. The manifest names the job sites only; anything wider is optional,
// asked once from grant.html. These hold the two to the same list, so a site
// added to one and not the other fails here rather than in the store review.
//
// Run: node test/access.test.mjs

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { test, run, ok, eq, deepEq } from './harness.mjs';
import * as A from '../src/agent/access.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const manifest = JSON.parse(readFileSync(resolve(ROOT, 'manifest.json'), 'utf8'));
const DEV = /^https?:\/\/(localhost|127\.0\.0\.1)\//;
const notDev = list => (list || []).filter(p => !DEV.test(p));

/** A Chrome match pattern as a regex: `*` in the host is a label, in the path anything. */
function matches(pattern, url) {
  const m = pattern.match(/^(\*|https?):\/\/([^/]*)(\/.*)$/);
  if (!m) return false;
  const [, scheme, host, path] = m;
  const u = new URL(url);
  if (scheme !== '*' && `${scheme}:` !== u.protocol) return false;
  const h = u.hostname;
  const hostOk = host === '*' || (host.startsWith('*.') ? (h === host.slice(2) || h.endsWith(host.slice(1))) : h === host);
  const pathRe = new RegExp(`^${path.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  return hostOk && pathRe.test(u.pathname + u.search);
}

test('the install grants the job sites, by the same list access.js holds, and never every site', () => {
  deepEq(notDev(manifest.host_permissions), A.HOST_MATCHES);
  for (const entry of manifest.content_scripts) deepEq(notDev(entry.matches), A.HOST_MATCHES);
  deepEq(manifest.optional_host_permissions, ['<all_urls>'], 'wider access is optional');
  const required = [...manifest.host_permissions, ...manifest.content_scripts.flatMap(e => e.matches)];
  ok(!required.includes('<all_urls>'), 'no all-sites grant at install');
  ok(!required.some(p => /^(\*|https?):\/\/\*\//.test(p)), 'no any-host pattern at install');
  ok(manifest.host_permissions.includes('https://*.thetailorcv.com/*'), 'its own site, for the login cookie');
});

const LISTED = [
  'https://www.linkedin.com/jobs/view/123/', 'https://in.indeed.com/viewjob?jk=1', 'https://www.naukri.com/job-listings-x',
  'https://www.glassdoor.co.in/job-listing/x', 'https://wellfound.com/jobs/1',
  'https://boards.greenhouse.io/acme/jobs/1', 'https://job-boards.greenhouse.io/acme/jobs/1', 'https://boards-api.greenhouse.io/v1/boards/acme/jobs/1',
  'https://jobs.lever.co/acme/1', 'https://api.eu.lever.co/v0/postings/acme/1', 'https://jobs.ashbyhq.com/acme/1',
  'https://nvidia.wd5.myworkdayjobs.com/en-US/External/job/x', 'https://wd1.myworkdaysite.com/recruiting/x',
  'https://jobs.smartrecruiters.com/Acme/1', 'https://apply.workable.com/acme/j/1', 'https://careers-acme.icims.com/jobs/1/job',
  'https://jobs.jobvite.com/acme/job/1', 'https://acme.bamboohr.com/careers/1', 'https://acme.taleo.net/careersection/1',
  'https://career55.sapsf.eu/careers?company=wiprolimitP2', 'https://career4.successfactors.com/career?company=x',
  'https://eeho.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/jobsearch/job/1', 'https://thetailorcv.com/extension',
];
const NOT_LISTED = ['https://www.youtube.com/watch?v=1', 'https://chatgpt.com/c/1', 'https://mail.google.com/mail/u/0/',
  'https://wipro-limited.contactrh.com/jobs/3172', 'https://careers.wipro.com/job/1', 'https://notlinkedin.com/jobs'];

test('every board and application system the panel knows is granted at install', () => {
  for (const url of LISTED) {
    ok(A.isListedUrl(url), url);
    ok(A.HOST_MATCHES.some(p => matches(p, url)), `the manifest's patterns cover ${url}`);
  }
  for (const url of NOT_LISTED) {
    ok(!A.isListedUrl(url), url);
    ok(!A.HOST_MATCHES.some(p => matches(p, url)), `not granted at install: ${url}`);
  }
});

test('after Allow, Chrome loads it on job-looking pages of any site, and not on YouTube, ChatGPT or email', () => {
  for (const url of ['https://careers.wipro.com/job/1', 'https://wipro-limited.contactrh.com/jobs/3172',
    'https://www.apple.com/careers/in/', 'https://acme.com/en/vacancies/12', 'https://acme.com/apply/form?id=1',
    'https://acme.com/talent/opening/7']) {
    ok(A.JOB_URL_MATCHES.some(p => matches(p, url)), url);
  }
  for (const url of ['https://www.youtube.com/watch?v=1', 'https://chatgpt.com/c/1', 'https://mail.google.com/mail/u/0/',
    'https://www.amazon.in/dp/B0', 'https://news.ycombinator.com/item?id=1']) {
    ok(!A.JOB_URL_MATCHES.some(p => matches(p, url)), url);
  }
});

function fakeChrome(granted) {
  const calls = [];
  let registered = [];
  return {
    calls,
    get registered() { return registered; },
    permissions: { contains: async () => granted },
    scripting: {
      executeScript: async (o) => { calls.push(o); return []; },
      registerContentScripts: async (list) => { registered.push(...list); },
      unregisterContentScripts: async ({ ids }) => { registered = registered.filter(s => !ids.includes(s.id)); },
      getRegisteredContentScripts: async ({ ids }) => registered.filter(s => ids.includes(s.id)),
    },
  };
}

test('loading a tab: the filler in every frame, then the panel in the manifest\'s order (the toolbar\'s flag first)', async () => {
  const chrome = fakeChrome(true);
  const flag = () => {};
  await A.injectInto(chrome, 4, { before: flag });
  eq(chrome.calls.length, 3);
  eq(chrome.calls[0].func, flag);
  deepEq(chrome.calls[1].target, { tabId: 4, allFrames: true });
  deepEq(chrome.calls[1].files, ['autofill.bundle.js']);
  deepEq(chrome.calls[2].files, ['env.js', 'analytics.bundle.js', 'styles.bundle.js', 'jobsource.js', 'content.js']);
  // The manifest's own top-frame list, so a script added there is added here too.
  deepEq(A.TOP_FILES, manifest.content_scripts[0].js);
});

test('the job-page loading follows the access: registered while held, removed when taken back', async () => {
  const held = fakeChrome(true);
  ok(await A.syncJobPageScripts(held));
  deepEq(held.registered.map(s => s.id), ['tcv-job-pages', 'tcv-job-frames']);
  ok(held.registered.every(s => s.persistAcrossSessions && s.excludeMatches.length === A.HOST_MATCHES.length));
  await A.syncJobPageScripts(held);
  eq(held.registered.length, 2, 'not registered twice');
  const gone = fakeChrome(false);
  await gone.scripting.registerContentScripts([{ id: 'tcv-job-pages' }, { id: 'tcv-job-frames' }]);
  ok(!(await A.syncJobPageScripts(gone)));
  eq(gone.registered.length, 0);
});

test('the Allow window ships, runs no inline script, and asks for the optional access only', () => {
  const pkg = readFileSync(resolve(ROOT, 'scripts/package.mjs'), 'utf8');
  for (const f of ['grant.html', 'grant.js']) {
    ok(existsSync(resolve(ROOT, f)), `${f} exists`);
    ok(pkg.includes(`'${f}'`), `${f} is in SHIPPED`);
  }
  const html = readFileSync(resolve(ROOT, 'grant.html'), 'utf8');
  ok(/<script src="grant\.js"><\/script>/.test(html));
  eq((html.match(/<script(?![^>]*src=)/g) || []).length, 0, 'no inline script: extension pages refuse it');
  const js = readFileSync(resolve(ROOT, 'grant.js'), 'utf8');
  ok(js.includes("origins: ['<all_urls>']"));
  ok(js.includes('AGENT_GRANTED'));
});

await run('access');
