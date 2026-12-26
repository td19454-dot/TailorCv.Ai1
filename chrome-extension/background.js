// TailorCV — AI Resume Optimizer — Background Service Worker

// The backend URL lives in env.js so there is exactly one place to switch it —
// see the comments there. importScripts is available because this worker is not
// declared as a module; the fallback keeps the worker alive if env.js is ever
// missing from a package, rather than failing to register at all.
try {
  importScripts('env.js');
} catch (e) {
  console.error('TailorCV: env.js failed to load, falling back to production —', e);
}
const BASE_URL = (self.__TCV_ENV && self.__TCV_ENV.BASE_URL) || 'https://thetailorcv.com';

// Maps an application URL to its job posting (jobsource.js, shared with the
// content scripts). Optional: without it, tailoring on a form-only page falls
// back to pasting the description, exactly as before.
try {
  importScripts('jobsource.js');
} catch (e) {
  console.error('TailorCV: jobsource.js failed to load —', e);
}

// The apply agent's loop (src/agent/background.js, bundled by `npm run build`).
// Loaded here, at the top, because it registers its tab and navigation listeners
// as it loads, and a service worker only receives events for listeners added in
// its first synchronous run. Optional: without it, AGENT_* messages answer with
// an error and the panel's Start Application reports it.
try {
  importScripts('agent_bg.bundle.js');
} catch (e) {
  console.error('TailorCV: agent_bg.bundle.js failed to load —', e);
}

// ── Job descriptions for application pages ──────────────────────────────────
//
// A page holding only the application (Workday step 2, Oracle ".../apply/
// section/1") has no description on it. The posting the person came from
// usually does, and the extension read it there — so it is remembered for the
// session, keyed by the posting's ATS job id, and handed to the application.
// When nothing was remembered, the posting is fetched from the ATS's own data.
const JOBS_KEY = 'tcv_jobs';
const JOBS_TTL_MS = 2 * 60 * 60 * 1000;
const JOBS_MAX = 25;
const HANDOFF_TTL_MS = 15 * 60 * 1000;

async function readJobs() {
  const stored = await chrome.storage.session.get(JOBS_KEY);
  const jobs = stored[JOBS_KEY] || { byKey: {}, handoff: null };
  const now = Date.now();
  for (const [k, v] of Object.entries(jobs.byKey)) {
    if (!v || now - v.at > JOBS_TTL_MS) delete jobs.byKey[k];
  }
  return jobs;
}

async function writeJobs(jobs) {
  const entries = Object.entries(jobs.byKey).sort((a, b) => b[1].at - a[1].at).slice(0, JOBS_MAX);
  jobs.byKey = Object.fromEntries(entries);
  await chrome.storage.session.set({ [JOBS_KEY]: jobs });
}

function keysFor(urls) {
  const J = self.TCVJobSource;
  if (!J) return [];
  return (urls || []).map(u => J.jobKey(u)).filter(Boolean);
}

function slimJob(job) {
  return { role: String(job.role || ''), company: String(job.company || ''),
           url: String(job.url || ''), jd_string: String(job.jd_string || '').slice(0, 20000) };
}

async function rememberJob(job, urls) {
  if (!job || !job.jd_string) return;
  const jobs = await readJobs();
  const entry = { job: slimJob(job), at: Date.now() };
  for (const k of keysFor(urls)) jobs.byKey[k.key] = entry;
  jobs.handoff = entry;
  await writeJobs(jobs);
}

async function recallJob(urls, title) {
  const jobs = await readJobs();
  for (const k of keysFor(urls)) {
    const hit = jobs.byKey[k.key];
    if (hit) return { job: hit.job, source: 'remembered' };
  }
  // Nothing under this job's id: the posting it came from may have had no id
  // we can read (a LinkedIn Apply button). Accepted only if recent AND the
  // same job by title — never a different application from earlier.
  const h = jobs.handoff;
  const J = self.TCVJobSource;
  if (h && Date.now() - h.at < HANDOFF_TTL_MS && J && J.sameRole(h.job.role, title)) {
    return { job: h.job, source: 'remembered' };
  }
  return {};
}

async function fetchJob(urls) {
  const J = self.TCVJobSource;
  if (!J) return {};
  for (const url of urls || []) {
    const k = J.jobKey(url);
    try {
      let job = null;
      if (k) {
        const res = await fetch(k.api, { credentials: 'include', headers: { Accept: 'application/json' } });
        if (res.ok) job = J.parsePosting(k.ats, await res.json());
      } else if (/^https:\/\//.test(String(url))) {
        const res = await fetch(url, { credentials: 'include' });
        if (res.ok) job = J.jobPostingFromHtml(await res.text());
      }
      if (job && job.jd_string) {
        if (!job.url) job.url = J.postingUrl(url);
        if (k) {
          const jobs = await readJobs();
          jobs.byKey[k.key] = { job: slimJob(job), at: Date.now() };
          await writeJobs(jobs);
        }
        if (!job.url) job.url = J.postingUrl(url);
        return { job: slimJob(job), source: 'posting' };
      }
    } catch (e) {
      console.warn('[TailorCV] could not read the job posting at', url, '—', e && e.message);
    }
  }
  return {};
}

// ── Tailored resumes, for applying ──────────────────────────────────────────
//
// The panel's "Apply with tailored resume" switch. A resume tailored for a job
// is kept here with what identifies that job, and the autofill uploads it on
// that job's application — never on another job's: a resume written for the
// wrong posting is worse than the base one. Kept in local storage (a tailor on
// Monday still counts on Tuesday), the newest few only, and wiped on logout and
// login, since it is one person's resume.
const TAILORED_KEY = 'tcv_tailored';
const TAILORED_MAX = 6;
const TAILORED_TTL_MS = 14 * 24 * 60 * 60 * 1000;
// A tailor that failed (no credits left, an error) is not retried for this long:
// each page of a multi-page application would otherwise try, and pay, again.
const TAILOR_FAIL_TTL_MS = 10 * 60 * 1000;
// How long an upload waits for a tailor still running before it takes the base resume.
const TAILOR_WAIT_MS = 150 * 1000;
// The last tailor started by Start Application. The agent's fills on the
// company's site use it even where that site names the job differently.
const TAILOR_HANDOFF_TTL_MS = 30 * 60 * 1000;

const tailorRuns = new Map();   // id -> { meta, promise, result, at }
const failedTailors = [];       // { meta, code, error, at }
let tailorHandoff = null;       // { id, at }

/** A fingerprint of a job description: the same text, however it was spaced. */
function jdHash(jd) {
  const s = String(jd || '').slice(0, 20000).replace(/\s+/g, ' ').trim().toLowerCase();
  if (s.length < 200) return '';
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `${(h >>> 0).toString(36)}:${s.length}`;
}

function companyCore(c) {
  return String(c || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\b(inc|llc|llp|ltd|limited|pvt|private|corp|corporation|co|company|plc|gmbh|ag|sa|group|careers|jobs)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

/** "Interactive Brokers" and "Interactive Brokers LLC"; "Emkay Global" and "Emkay Global Financial Services Ltd". */
function sameCompany(a, b) {
  const x = companyCore(a), y = companyCore(b);
  if (x.length < 2 || y.length < 2) return false;
  return x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `);
}

function tailoredMeta(job) {
  return {
    jdHash: jdHash(job && job.jd_string),
    keys: keysFor([].concat((job && job.urls) || [], (job && job.url) || []).filter(Boolean)).map(k => k.key),
    role: String((job && job.role) || ''),
    company: String((job && job.company) || ''),
  };
}

/** The same job: the same description, the same posting id, or the same title at the same company. */
function sameTailoredJob(a, b) {
  if (!a || !b) return false;
  if (a.jdHash && a.jdHash === b.jdHash) return true;
  if ((a.keys || []).some(k => (b.keys || []).includes(k))) return true;
  const J = self.TCVJobSource;
  return !!(J && J.sameRole(a.role, b.role) && sameCompany(a.company, b.company));
}

/** The file name a recruiter sees: "Shubham_Sarkar_Resume.pdf", not "tailored_resume.pdf". */
function resumeFilename(data) {
  const name = String(((data && data.resume_data) || {}).name || '')
    .replace(/[^A-Za-z0-9 .'-]/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 4).join('_');
  return name ? `${name}_Resume.pdf` : 'Resume.pdf';
}

async function readTailored() {
  const stored = await chrome.storage.local.get(TAILORED_KEY);
  const now = Date.now();
  return (stored[TAILORED_KEY] || []).filter(e => e && e.base64 && now - e.at < TAILORED_TTL_MS);
}

/** Keep one, newest first. A new tailor for the same job replaces the old one. */
async function saveTailored(entry) {
  const list = (await readTailored()).filter(e => e.id !== entry.id && !sameTailoredJob(e.meta, entry.meta));
  list.unshift(entry);
  await chrome.storage.local.set({ [TAILORED_KEY]: list.slice(0, TAILORED_MAX) });
}

/** "Add skills" re-renders a tailored resume: the one kept is the final one. */
async function updateTailoredPdf(id, base64) {
  if (!id || !base64) return;
  const list = await readTailored();
  const hit = list.find(e => e.id === String(id));
  if (!hit) return;
  hit.base64 = base64;
  hit.at = Date.now();
  await chrome.storage.local.set({ [TAILORED_KEY]: list });
}

async function forgetTailored() {
  tailorRuns.clear();
  failedTailors.length = 0;
  tailorHandoff = null;
  await chrome.storage.local.remove(TAILORED_KEY);
}

/** Kept from a tailor response, for the job it was tailored for. */
async function keepTailored(job, data, fallbackId) {
  if (!data || !data.pdf_base64) return null;
  const entry = {
    id: String(data.saved_resume_id || fallbackId || `t${Date.now().toString(36)}`),
    meta: tailoredMeta(job),
    base64: data.pdf_base64,
    filename: resumeFilename(data),
    at: Date.now(),
  };
  await saveTailored(entry);
  return entry;
}

/**
 * The tailored resume for one of these jobs (the page's own, the posting it
 * came from): { id, ready } or { id, pending }, { failed, code } after a tailor
 * that failed, or null. `agent`: the agent's run may use the tailor its Start
 * Application began, even where the company's site words the job differently.
 */
async function findTailored(jobs, agent) {
  const metas = (jobs || []).filter(Boolean).map(tailoredMeta);
  const now = Date.now();
  if (agent && tailorHandoff && now - tailorHandoff.at < TAILOR_HANDOFF_TTL_MS) {
    const run = tailorRuns.get(tailorHandoff.id);
    if (run && !run.result) return { id: tailorHandoff.id, pending: true };
    if (run && run.result && run.result.ready) return run.result;
    const kept = (await readTailored()).find(e => e.id === tailorHandoff.id);
    if (kept) return { id: kept.id, ready: true, filename: kept.filename };
  }
  if (!metas.length) return null;
  for (const [id, run] of tailorRuns) {
    if (!run.result && metas.some(m => sameTailoredJob(run.meta, m))) return { id, pending: true };
  }
  for (const e of await readTailored()) {
    if (metas.some(m => sameTailoredJob(e.meta, m))) return { id: e.id, ready: true, filename: e.filename };
  }
  const failed = failedTailors.find(f => now - f.at < TAILOR_FAIL_TTL_MS && metas.some(m => sameTailoredJob(f.meta, m)));
  return failed ? { failed: true, code: failed.code, error: failed.error } : null;
}

/**
 * Tailor the resume for this job without downloading it, for an application.
 * Returns at once with { id, pending }; the upload waits on it (waitTailored).
 * One tailor per job: a run already going, or one kept, is returned instead.
 */
async function startTailorForApply(job, handoff) {
  if (!job || !job.jd_string) return { failed: true, code: 'no_job', error: 'No job description to tailor against.' };
  const found = await findTailored([job], false);
  if (found && !found.failed) {
    if (handoff) tailorHandoff = { id: found.id, at: Date.now() };
    return found;
  }
  if (found && found.failed) return found;
  const meta = tailoredMeta(job);
  for (const [id, run] of tailorRuns) {     // started while the lookup above ran
    if (!run.result && sameTailoredJob(run.meta, meta)) return { id, pending: true };
  }
  const now = Date.now();
  for (const [id, run] of tailorRuns) if (now - run.at > 60 * 60 * 1000) tailorRuns.delete(id);
  const id = `p${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const run = { meta, at: now, result: null, promise: null };
  run.promise = (async () => {
    try {
      const res = await fetch(`${BASE_URL}/api/extension/tailor-resume`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jd_string: job.jd_string, role: job.role || '', company: job.company || '',
                               url: job.url || '' }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const code = res.status === 401 ? 'not_logged_in'
          : (res.status === 402 || data.error === 'upgrade_required') ? 'upgrade_required'
            : res.status === 404 ? 'no_base_resume' : 'failed';
        if (code === 'not_logged_in' || code === 'no_base_resume') await clearAuthCache();
        throw Object.assign(new Error(detailText(data.detail, 'Could not tailor your resume.')), { code });
      }
      // A tailor that would ask which missing skills to add returns the resume
      // without them, which is the one used: nothing waits on the pop-up.
      const entry = await keepTailored(job, await res.json(), id);
      if (!entry) throw Object.assign(new Error('The tailored resume came back empty.'), { code: 'failed' });
      // Its own id from now on; the run's id still finds it.
      run.result = { id: entry.id, ready: true, filename: entry.filename };
      if (tailorHandoff && tailorHandoff.id === id) tailorHandoff = { id: entry.id, at: tailorHandoff.at };
    } catch (e) {
      const code = (e && e.code) || 'failed';
      failedTailors.unshift({ meta, code, error: (e && e.message) || String(e), at: Date.now() });
      failedTailors.length = Math.min(failedTailors.length, 10);
      run.result = { failed: true, code, error: (e && e.message) || String(e) };
      console.warn('[TailorCV] tailoring for the application failed —', run.result.error);
    }
    return run.result;
  })();
  tailorRuns.set(id, run);
  if (handoff) tailorHandoff = { id, at: now };
  return { id, pending: true };
}

/** The finished tailor { id, ready } — or { failed } once it fails or takes too long. */
async function waitTailored(id) {
  const run = tailorRuns.get(String(id || ''));
  if (!run) {
    const kept = (await readTailored()).find(e => e.id === String(id || ''));
    return kept ? { id: kept.id, ready: true, filename: kept.filename } : { failed: true, code: 'gone' };
  }
  if (run.result) return run.result;
  let timer;
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => resolve({ failed: true, code: 'timeout', error: 'Tailoring took too long.' }), TAILOR_WAIT_MS);
  });
  try {
    return await Promise.race([run.promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// The job's country, from a Workday posting's own data: its URL may name only
// a city (/job/Bangalore/…). { country } when the posting was read, '' if it
// doesn't settle it; null when it couldn't be read.
async function fetchJobCountry(url) {
  const J = self.TCVJobSource;
  const k = J && J.jobKey(url);
  if (!k || k.ats !== 'workday') return null;
  try {
    const res = await fetch(k.api, { credentials: 'include', headers: { Accept: 'application/json' } });
    return res.ok ? { country: J.postingCountry(k.ats, await res.json()) } : null;
  } catch (e) {
    console.warn('[TailorCV] could not read the job posting at', url, '—', e && e.message);
    return null;
  }
}

async function getCsrfToken() {
  // Make sure a csrftoken cookie exists (the server sets one on every response),
  // then read it back — the double-submit CSRF pattern needs it echoed as a header.
  await fetch(`${BASE_URL}/api/auth/me`, { credentials: 'include' }).catch(() => {});
  const cookie = await chrome.cookies.get({ url: BASE_URL, name: 'csrftoken' });
  return cookie ? cookie.value : '';
}

// Service workers have no DOM (no URL.createObjectURL), so build a data URL.
async function downloadPdfBase64(pdfBase64, filename) {
  await chrome.downloads.download({
    url: `data:application/pdf;base64,${pdfBase64}`,
    filename: filename || 'tailored_resume.pdf',
    saveAs: false,
  });
}

// What the "See what changed" pop-up needs (changes_modal.js): the rendered
// resume, the structured data its edits are marked from, and both scores.
function previewOf(data) {
  if (!data || !data.html) return null;
  return {
    html: data.html,
    resumeData: data.resume_data || { changes: data.changes || {} },
    before: typeof data.skill_match_before === 'number' ? data.skill_match_before : null,
    after: typeof data.skill_match_after === 'number' ? data.skill_match_after : null,
  };
}

function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

// Session-scoped cache for GET_PROFILE / GET_BASE_RESUME — every content-script
// injection (new tab, hard reload) used to redo both real network calls even
// though the answer rarely changes within a browsing session. chrome.storage.
// session (not .local) survives this service worker being killed/restarted
// between messages, but is wiped the moment the browser fully closes — that
// caps worst-case staleness to "one browser session" for free. Explicit
// invalidation (login, logout, base-resume-save, and a live 401/404 from any
// uncached call) keeps it correct sooner than that; AUTH_CACHE_TTL_MS is only
// a backstop for a session cookie silently expiring with none of those firing.
const AUTH_CACHE_KEY = 'tcv_auth_cache';

const AF_CONTEXT_KEY = 'tcv_autofill_context';
const AF_FILE_KEY = 'tcv_autofill_file';
// Short relative to the auth cache: the answer bank changes whenever the user
// edits their profile or saves an answer, and both of those happen mid-session.
// Explicit invalidation (below) is what keeps it correct sooner than this.
const AF_CONTEXT_TTL_MS = 10 * 60 * 1000;
const AF_FILE_TTL_MS = 30 * 60 * 1000;

// 30 minutes: one real check covers a job-hunting session across many careers
// sites. Staleness is bounded by the explicit invalidation above, not by this.
const AUTH_CACHE_TTL_MS = 30 * 60 * 1000;

// FastAPI's `detail` is a string for an HTTPException but a list of error
// objects for a 422 validation failure. Passed straight to the panel, the list
// rendered as "[object Object]". The website has tcvErrorMessage() in
// static/auth_nav.js for this; the service worker can't load it.
function detailText(detail, fallback) {
  if (typeof detail === 'string' && detail) return detail;
  if (Array.isArray(detail) && detail.length) {
    return detail.map((d) => (d && d.msg) || '').filter(Boolean).join(' ') || fallback;
  }
  return fallback;
}

async function readAuthCache() {
  const stored = await chrome.storage.session.get(AUTH_CACHE_KEY);
  const cache = stored[AUTH_CACHE_KEY];
  if (!cache || (Date.now() - cache.cachedAt) > AUTH_CACHE_TTL_MS) return null;
  return cache;
}

async function writeAuthCacheField(field, value) {
  const stored = await chrome.storage.session.get(AUTH_CACHE_KEY);
  const existing = stored[AUTH_CACHE_KEY];
  const cache = (existing && (Date.now() - existing.cachedAt) <= AUTH_CACHE_TTL_MS)
    ? { ...existing } : { cachedAt: Date.now() };
  cache[field] = value;
  cache.cachedAt = Date.now();
  await chrome.storage.session.set({ [AUTH_CACHE_KEY]: cache });
}

async function clearAuthCache() {
  // The autofill context is a per-user artifact too — it carries the answer bank
  // and the quota state — so anything that invalidates the auth cache
  // invalidates it as well. Keeping them separate once let a logged-out user's
  // panel keep offering the previous user's answers.
  await chrome.storage.session.remove([AUTH_CACHE_KEY, AF_CONTEXT_KEY, AF_FILE_KEY]);
}

// Clicking the toolbar icon toggles the sidebar (no popup — the sidebar is the
// extension's only UI surface). On the job boards we declare in the manifest the
// content script is already there, so we just toggle it. On ANY other site —
// Mercor, Outlier, Alignerr, a company careers page — nothing is loaded yet, so
// the click itself grants us that one tab via activeTab and we inject on demand.
// That is what lets the extension work everywhere without asking every user for
// "read your data on all websites" at install time.
// ── SPA navigation ───────────────────────────────────────────
//
// A client-routed board (LinkedIn, Workday, Ashby, most careers sites built on
// React) changes the URL with history.pushState and never reloads, so the
// content script is never re-run and its view of "which job is this?" goes
// stale. It already noticed by comparing location.href inside a
// MutationObserver, which works only when the route change happens to mutate
// the DOM, and pays a callback on every mutation of every page we now run on.
//
// webNavigation reports the navigation itself. onHistoryStateUpdated covers
// pushState AND replaceState; onReferenceFragmentUpdated covers #fragment
// routing, which is how several older ATS SPAs page through an application.
//
// Top frame only (frameId 0): the sidebar lives there, and an embedded ATS
// iframe routing internally is the filler's business, not the panel's.
function notifyUrlChanged(details) {
  if (!details || details.frameId !== 0 || !details.tabId || details.tabId < 0) return;
  chrome.tabs.sendMessage(
    details.tabId, { type: 'URL_CHANGED', url: details.url }, { frameId: 0 },
  ).catch(() => { /* no content script in that tab (chrome://, the store) */ });
}

if (chrome.webNavigation) {
  chrome.webNavigation.onHistoryStateUpdated.addListener(notifyUrlChanged);
  chrome.webNavigation.onReferenceFragmentUpdated.addListener(notifyUrlChanged);
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;

  // TOP FRAME ONLY. chrome.tabs.sendMessage broadcasts to every frame in the
  // tab, and the filler registers its own onMessage listener in each one
  // (src/autofill.js) — so on a company careers page that embeds its ATS form
  // in an iframe (Stripe embeds Greenhouse), the click could be answered by
  // that iframe, which ignores TOGGLE_PANEL. The result was a click that did
  // nothing at all: the top frame never got the message and never got the
  // content script either. frameId 0 addresses the page itself, so the reply
  // can only come from the frame that owns the sidebar.
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_PANEL' }, { frameId: 0 });
    return;   // content script was already running — toggled it
  } catch (_) {
    // Nothing listening in the top frame: inject now.
  }

  // The agent's loader (src/agent/access.js), when its bundle loaded: the same
  // files in the same order the agent puts into a careers site.
  if (self.__tcvAccess) {
    try {
      await self.__tcvAccess.injectInto(tab.id, { before: () => { window.__tailorcvFromToolbar = true; } });
    } catch (e) {
      console.warn('TailorCV: cannot run on this page —', e.message);
    }
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => { window.__tailorcvFromToolbar = true; },
    });
    // The filler goes into EVERY frame: Greenhouse and Lever embed their form in
    // an iframe on company-branded domains, and the form is what we need to
    // reach. The sidebar and the job-description reader stay in the top frame
    // only — injecting those into every frame would paint a panel inside ad
    // iframes and run the div-walking JD heuristic dozens of times per page.
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true }, files: ['autofill.bundle.js'],
    });
    // env.js before content.js, mirroring the manifest's script order — this is
    // the other place BASE_URL gets decided and it is easy to forget.
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['env.js'] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['analytics.bundle.js'] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['styles.bundle.js'] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['jobsource.js'] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  } catch (e) {
    // chrome:// pages, the Web Store and PDF viewers can never be injected into.
    console.warn('TailorCV: cannot run on this page —', e.message);
  }
});

// The login page (opened with ?ext=1 — see content.js) calls
// chrome.runtime.sendMessage(EXTENSION_ID, ...) directly once login succeeds,
// via the "externally_connectable" channel declared in the manifest. This is
// deliberately NOT window.opener + postMessage: that approach broke because
// Google's Identity Services script severs window.opener as a side effect of
// its own COOP/popup handling, regardless of which login method was used.
// externally_connectable doesn't depend on any window relationship at all, so
// it isn't affected by that. We don't know which tab originally opened the
// login flow (there's no window reference here), so broadcast to every open
// tab the extension runs on — content.js only acts on it if its own sidebar
// is actually showing the logged-out state.
// Same channel as the login flow above, fired instead by the "Set up your
// extension" page (see templates/extension.html) once a base resume is
// actually saved — so a panel stuck on "no base resume set" catches up on
// its own instead of the user having to notice and refresh it by hand.
chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  // tailorcv-profile-updated: the application profile was saved on the website,
  // so the cached answer bank (see AF_GET_CONTEXT) is stale.
  if (!msg || !['tailorcv-login-success', 'tailorcv-base-resume-updated',
                'tailorcv-profile-updated'].includes(msg.type)) return;
  (async () => {
    // Clear before broadcasting so every tab that reacts to REFRESH_AUTH is
    // guaranteed a fresh fetch instead of racing a cache write that hasn't
    // landed yet.
    await clearAuthCache();
    // A login may be someone else's; a new base resume makes the tailored
    // copies of the old one out of date.
    if (msg.type === 'tailorcv-login-success' || msg.type === 'tailorcv-base-resume-updated') {
      await forgetTailored();
    }
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id) {
        chrome.tabs.sendMessage(tab.id, { type: 'REFRESH_AUTH', reason: msg.type }).catch(() => {});
      }
    }
    sendResponse({ ok: true });
  })();
  return true; // keep the message channel open for the async response
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === 'GET_ANALYTICS_ID') {
        // One stable id per install, shared across every tab/site the content
        // script runs on — chrome.storage.local (not localStorage, which is
        // partitioned per-site and would fragment identity across job boards).
        const stored = await chrome.storage.local.get('tcv_distinct_id');
        let id = stored.tcv_distinct_id;
        if (!id) {
          id = crypto.randomUUID();
          await chrome.storage.local.set({ tcv_distinct_id: id });
        }
        sendResponse({ id });

      } else if (msg.type === 'PROFILE_REFRESH') {
        // The user went to set up their profile: ask the server again next time.
        await writeAuthCacheField('profile', null);
        sendResponse({ ok: true });

      } else if (msg.type === 'GET_PROFILE') {
        const cached = await readAuthCache();
        if (cached && cached.profile) {
          sendResponse(cached.profile);
          return;
        }
        const res = await fetch(`${BASE_URL}/api/extension/profile`, {
          credentials: 'include',
        });
        if (!res.ok) {
          const result = { error: 'Not logged in to TailorCV.' };
          await writeAuthCacheField('profile', result);
          sendResponse(result);
          return;
        }
        const result = { data: await res.json() };
        await writeAuthCacheField('profile', result);
        sendResponse(result);

      } else if (msg.type === 'LOGIN') {
        try {
          const csrfToken = await getCsrfToken();
          const res = await fetch(`${BASE_URL}/api/login`, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'X-CSRFToken': csrfToken,
              'X-Requested-With': 'XMLHttpRequest',
            },
            body: JSON.stringify({ email: msg.email, password: msg.password }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            // A 422 (e.g. a password under the 6-char minimum) gets the same
            // message as a wrong password, so the form doesn't reveal which
            // check failed.
            sendResponse({ error: res.status === 422
              ? 'Invalid email or password.'
              : detailText(data.detail, 'Login failed. Check your email and password.') });
            return;
          }
          await clearAuthCache();
          sendResponse({ data });
        } catch (e) {
          sendResponse({ error: e.message });
        }

      } else if (msg.type === 'LOGOUT') {
        try {
          // Clear unconditionally, even if the fetch below throws — content.js
          // calls refreshFull() right after LOGOUT regardless of outcome, and a
          // stale "logged in" cache in *other* open tabs is the main new risk
          // this caching layer introduces.
          await clearAuthCache();
          await forgetTailored();   // one person's resumes, not the next person's
          const csrfToken = await getCsrfToken();
          await fetch(`${BASE_URL}/logout`, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'X-CSRFToken': csrfToken,
              'X-Requested-With': 'XMLHttpRequest',
            },
          });
          sendResponse({ data: { success: true } });
        } catch (e) {
          sendResponse({ error: e.message });
        }

      } else if (msg.type === 'GET_BASE_RESUME') {
        // msg.fresh: the panel's "Already set one up? Retry" link — the user is
        // telling us the cached answer is wrong, so it must reach the server.
        const cached = msg.fresh ? null : await readAuthCache();
        if (cached && cached.baseResume) {
          sendResponse(cached.baseResume);
          return;
        }
        const res = await fetch(`${BASE_URL}/api/extension/base-resume`, { credentials: 'include' });
        if (!res.ok) {
          sendResponse({ error: 'Not logged in to TailorCV.' });
          return;
        }
        const result = { data: await res.json() };
        // Only a positive answer is cached. "No base resume" is exactly the state
        // the user is about to fix in another tab, and a cached "no" outlived the
        // upload whenever the base-resume-updated ping couldn't reach this
        // extension (an unpacked build's id isn't the published one).
        if (result.data && result.data.has_base_resume) {
          await writeAuthCacheField('baseResume', result);
        }
        sendResponse(result);

      } else if (msg.type === 'GET_SKILL_MATCH') {
        try {
          const res = await fetch(`${BASE_URL}/api/extension/skill-match`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jd_string: msg.jd_string }),
          });
          if (!res.ok) {
            const code = res.status === 404 ? 'no_base_resume' : res.status === 401 ? 'not_logged_in' : null;
            if (code) await clearAuthCache();   // live call disproved the cached auth/base-resume state
            sendResponse({ error: 'Could not compute match score.', code });
            return;
          }
          sendResponse({ data: await res.json() });
        } catch (e) {
          sendResponse({ error: e.message });
        }

      } else if (msg.type === 'COVER_LETTER') {
        try {
          const res = await fetch(`${BASE_URL}/api/extension/cover-letter`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(msg.payload),
          });

          if (!res.ok) {
            let detail = 'Could not write your cover letter.';
            let code = null;
            try {
              const data = await res.json();
              if (res.status === 401) {
                detail = 'Not logged in to TailorCV. Open the TailorCV panel to log in.';
                code = 'not_logged_in';
              } else if (res.status === 402 || data.error === 'upgrade_required') {
                detail = 'Free cover letter used. Upgrade to Pro at thetailorcv.com.';
                code = 'upgrade_required';
              } else if (res.status === 404) {
                detail = 'No base resume set. Set one up at thetailorcv.com/extension.';
                code = 'no_base_resume';
              } else {
                detail = detailText(data.detail, detail);
              }
            } catch (_) { /* keep the default */ }
            if (code) await clearAuthCache();   // live call disproved the cached auth/base-resume state
            sendResponse({ error: detail, code });
            return;
          }

          const buffer = await res.arrayBuffer();
          const dataUrl = `data:application/pdf;base64,${arrayBufferToBase64(buffer)}`;
          await chrome.downloads.download({
            url: dataUrl,
            filename: 'cover_letter.pdf',
            saveAs: false,
          });
          sendResponse({ data: { success: true } });
        } catch (e) {
          sendResponse({ error: e.message });
        }

      } else if (msg.type === 'TAILOR_AND_DOWNLOAD') {
        try {
          const res = await fetch(`${BASE_URL}/api/extension/tailor-resume`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(msg.payload),
          });

          if (!res.ok) {
            let detail = 'Could not tailor your resume.';
            let code = null;
            try {
              const data = await res.json();
              if (res.status === 401) {
                detail = 'Not logged in to TailorCV. Open the TailorCV panel to log in.';
                code = 'not_logged_in';
              } else if (res.status === 402 || data.error === 'upgrade_required') {
                detail = 'Free tailoring limit reached.';
                code = 'upgrade_required';
              } else if (res.status === 404) {
                detail = 'No base resume set. Set one up at thetailorcv.com/extension.';
                code = 'no_base_resume';
              } else {
                detail = detailText(data.detail, detail);
              }
            } catch (_) { /* ignore parse errors, use default detail */ }
            if (code) await clearAuthCache();   // live call disproved the cached auth/base-resume state
            sendResponse({ error: detail, code });
            return;
          }

          // The endpoint returns JSON now (not a raw PDF) so the "See what
          // changed" diff and the skill lists can travel alongside the PDF —
          // a response header cannot carry bullet-level before/after text.
          const data = await res.json();
          // Kept for this job's application ("Apply with tailored resume"). If
          // the skills pop-up adds skills, ADD_SKILLS swaps in the final PDF.
          try {
            const p = msg.payload || {};
            await keepTailored({ jd_string: p.jd_string, role: p.role, company: p.company, url: p.url }, data);
          } catch (e) {
            console.warn('[TailorCV] could not keep the tailored resume for applying —', e && e.message);
          }
          const afterScore = typeof data.skill_match_after === 'number' ? data.skill_match_after : null;
          // Skills this job asked for that the resume shows no evidence of. The
          // website shows these so the candidate can tick the ones they really
          // have; without this the extension silently dropped them and the user
          // never knew the job wanted something they might well be able to claim.
          const skillsAdded = Array.isArray(data.skills_added) ? data.skills_added : [];
          const skillGaps = Array.isArray(data.skill_gaps) ? data.skill_gaps : [];
          const changes = data.changes || {};

          // Missing skills to ask about: hold the download. content.js shows the
          // skills pop-up and then downloads either the re-rendered PDF
          // (ADD_SKILLS) or this one unchanged ("Not now" -> DOWNLOAD_PDF).
          if (data.pending_skill_choice && skillGaps.length) {
            sendResponse({ data: {
              success: true, pendingSkillChoice: true, afterScore, skillsAdded, skillGaps, changes,
              preview: previewOf(data),
              savedResumeId: data.saved_resume_id,
              pdfBase64: data.pdf_base64,
              filename: data.filename || 'tailored_resume.pdf',
            } });
            return;
          }

          await downloadPdfBase64(data.pdf_base64, data.filename);
          sendResponse({ data: { success: true, afterScore, skillsAdded, skillGaps, changes,
                                 autoAddSkills: !!data.auto_add_skills, preview: previewOf(data) } });
        } catch (e) {
          sendResponse({ error: e.message });
        }

      } else if (msg.type === 'ADD_SKILLS') {
        try {
          const res = await fetch(`${BASE_URL}/api/extension/add-skills`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(msg.payload),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            sendResponse({ error: detailText(data.detail, 'Could not add those skills.') });
            return;
          }
          // The profile carries auto_add_skills for the account-menu switch.
          if (msg.payload && msg.payload.enable_auto) await clearAuthCache();
          await updateTailoredPdf(msg.payload && msg.payload.saved_resume_id, data.pdf_base64).catch(() => {});
          await downloadPdfBase64(data.pdf_base64, data.filename);
          sendResponse({ data: { success: true, added: data.added || [],
                                 preview: data.html ? { html: data.html, resumeData: data.resume_data || {} } : null } });
        } catch (e) {
          sendResponse({ error: e.message });
        }

      } else if (msg.type === 'DOWNLOAD_PDF') {
        try {
          await downloadPdfBase64(msg.pdfBase64, msg.filename);
          sendResponse({ data: { success: true } });
        } catch (e) {
          sendResponse({ error: e.message });
        }

      } else if (msg.type === 'SET_AUTO_ADD_SKILLS') {
        try {
          const res = await fetch(`${BASE_URL}/api/extension/settings`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ auto_add_skills: !!msg.value }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            sendResponse({ error: detailText(data.detail, 'Could not save that setting.') });
            return;
          }
          await clearAuthCache();
          sendResponse({ data: { autoAddSkills: !!data.auto_add_skills } });
        } catch (e) {
          sendResponse({ error: e.message });
        }

      // ── Client-side application autofill ──────────────────────────────
      //
      // The content script owns the DOM; these four just move data. Note what
      // is NOT here: no endpoint that submits anything. The extension has no
      // code path that sends an application.

      } else if (msg.type === 'AF_GET_CONTEXT') {
        // Cached for the browser session and keyed on profileVersion, so a
        // second application on the same site costs one request, not three.
        const cached = await readAutofillContext();
        if (cached) {
          sendResponse({ data: cached });
          return;
        }
        const res = await fetch(`${BASE_URL}/api/extension/apply-context`, {
          credentials: 'include',
        });
        if (!res.ok) {
          sendResponse({
            error: res.status === 401
              ? 'Not logged in to TailorCV. Open the TailorCV panel to log in.'
              : 'Could not load your profile.',
            code: res.status === 401 ? 'not_logged_in' : null,
          });
          return;
        }
        const data = await res.json();
        await writeAutofillContext(data);
        sendResponse({ data });

      } else if (msg.type === 'AF_PLAN') {
        const res = await fetch(`${BASE_URL}/api/extension/autofill/plan`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(msg.payload || {}),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          const detail = data.detail || {};
          if (res.status === 402 || detail.error === 'upgrade_required') {
            sendResponse({
              error: "You've used your free autofills. Upgrade to Pro at thetailorcv.com.",
              code: 'upgrade_required',
            });
            return;
          }
          if (res.status === 401) {
            await clearAuthCache();
            await clearAutofillContext();
            sendResponse({ error: 'Not logged in to TailorCV.', code: 'not_logged_in' });
            return;
          }
          sendResponse({ error: 'Could not work out the answers for this form.' });
          return;
        }
        sendResponse({ data: await res.json() });

      } else if (msg.type === 'AF_SAVE_ANSWERS') {
        const res = await fetch(`${BASE_URL}/api/extension/autofill/answers`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(msg.payload || {}),
        });
        if (!res.ok) {
          // The status and the server's reason go back to the panel: a bare
          // "could not save" left a 401, a 422 and an outage looking the same.
          const data = await res.json().catch(() => ({}));
          console.warn('[TailorCV] saving answers failed', res.status, data);
          sendResponse({
            error: res.status === 401 ? 'You are signed out of TailorCV — sign in and try again.'
              : `${detailText(data.detail, 'Could not save that answer.')} (HTTP ${res.status})`,
            code: res.status,
          });
          return;
        }
        // A saved answer changes what the next form can be filled from.
        await clearAutofillContext();
        const saved = await res.json();
        // An answer written into the profile too: the cached profile is stale.
        if (saved && Array.isArray(saved.profile_filled) && saved.profile_filled.length) {
          await writeAuthCacheField('profile', null);
        }
        sendResponse({ data: saved });

      } else if (msg.type === 'AF_FORGET_ANSWER') {
        // The panel's Forget on a row filled from a saved answer: that kind of
        // list's answer only (see qa_store.forget_answer).
        const res = await fetch(`${BASE_URL}/api/extension/autofill/answers/forget`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(msg.payload || {}),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          sendResponse({
            error: res.status === 401 ? 'You are signed out of TailorCV — sign in and try again.'
              : `${detailText(data.detail, 'Could not forget that answer.')} (HTTP ${res.status})`,
            code: res.status,
          });
          return;
        }
        await clearAutofillContext();
        sendResponse({ data: await res.json() });

      } else if (msg.type === 'AF_GET_RESUME_FILE') {
        // Fetched here and passed as base64 rather than as a blob URL: MV3
        // service workers have no URL.createObjectURL (the same constraint the
        // download helper above works around), and a URL minted here would not
        // be fetchable from a content script anyway.
        const doc = msg.doc === 'cover_letter' ? 'cover_letter' : 'resume';
        // The resume tailored for this job, when the panel's switch asked for
        // it. Waited for while it is still being tailored; if that fails, the
        // base resume goes up instead and `fallback` says why.
        let fallback = '';
        if (doc === 'resume' && msg.resumeId) {
          const done = await waitTailored(msg.resumeId);
          const kept = done && done.ready ? (await readTailored()).find(e => e.id === done.id) : null;
          if (kept) {
            sendResponse({ data: { base64: kept.base64, filename: kept.filename, mime: 'application/pdf', tailored: true } });
            return;
          }
          fallback = (done && done.code) || 'gone';
        }
        const sendBase = (payload) => sendResponse({ data: fallback ? Object.assign({}, payload, { fallback }) : payload });
        const cached = await readResumeFile(doc);
        if (cached) {
          sendBase(cached);
          return;
        }
        const res = await fetch(`${BASE_URL}/api/extension/base-resume/file?doc=${doc}`, {
          credentials: 'include',
        });
        if (!res.ok) {
          sendResponse({ error: res.status === 404 ? 'no_file' : 'fetch_failed' });
          return;
        }
        const buffer = await res.arrayBuffer();
        const payload = {
          base64: arrayBufferToBase64(buffer),
          filename: filenameFromResponse(res, doc),
          mime: res.headers.get('content-type') || 'application/pdf',
        };
        await writeResumeFile(doc, payload);
        sendBase(payload);

      } else if (msg.type === 'AF_STATE_GET') {
        // Keyed on the sender's own tab id, which comes from Chrome and not from
        // the page, so one tab's run state can never be read or spoofed by
        // another. Wiped when the browser closes, like the auth cache.
        const key = autofillStateKey(sender);
        if (!key) { sendResponse({ data: null }); return; }
        const stored = await chrome.storage.session.get(key);
        sendResponse({ data: stored[key] || null });

      } else if (msg.type === 'AF_STATE_SET') {
        const key = autofillStateKey(sender);
        if (key) await chrome.storage.session.set({ [key]: msg.data });
        sendResponse({ data: { ok: true } });

      } else if (msg.type === 'AF_STATE_CLEAR') {
        const key = autofillStateKey(sender);
        if (key) await chrome.storage.session.remove(key);
        sendResponse({ data: { ok: true } });

      } else if (msg.type === 'AF_FRAME_ANNOUNCE') {
        recordFormFrame(sender, msg);
        sendResponse({ data: { ok: true } });

      } else if (msg.type === 'JOB_REMEMBER') {
        await rememberJob(msg.job, msg.urls);
        sendResponse({ data: { ok: true } });

      } else if (msg.type === 'JOB_RECALL') {
        sendResponse({ data: await recallJob(msg.urls, msg.title) });

      } else if (msg.type === 'JOB_FETCH') {
        sendResponse({ data: await fetchJob(msg.urls) });

      } else if (msg.type === 'TAILORED_FIND') {
        sendResponse({ data: await findTailored(msg.jobs, !!msg.agent) });

      } else if (msg.type === 'TAILOR_FOR_APPLY') {
        sendResponse({ data: await startTailorForApply(msg.job, !!msg.handoff) });

      } else if (msg.type === 'JOB_COUNTRY') {
        sendResponse({ data: await fetchJobCountry(msg.url) });

      } else if (msg.type === 'AF_FRAME_DISCOVER') {
        sendResponse({ data: discoverFormFrames(sender) });

      } else if (msg.type === 'AF_FRAME_SEND') {
        const tabId = sender.tab && sender.tab.id;
        if (!tabId) { sendResponse({ error: 'no_tab' }); return; }
        try {
          const res = await chrome.tabs.sendMessage(
            tabId, msg.payload || {}, { frameId: msg.frameId });
          sendResponse({ data: res });
        } catch (e) {
          sendResponse({ error: e.message });
        }

      } else if (typeof msg.type === 'string' && msg.type.startsWith('AGENT_')) {
        // The apply agent. Keyed on sender.tab, which Chrome sets, so a page can
        // only ever reach the run in its own tab.
        sendResponse(self.__tcvAgent
          ? await self.__tcvAgent.handleMessage(msg, sender)
          : { error: 'The apply agent is not available in this build.' });

      } else {
        sendResponse({ error: 'Unknown message type' });
      }
    } catch (e) {
      sendResponse({ error: e.message });
    }
  })();
  return true; // keep channel open for async response
});

// ── Autofill caches and helpers ────────────────────────────────────────────

async function readAutofillContext() {
  const stored = await chrome.storage.session.get(AF_CONTEXT_KEY);
  const entry = stored[AF_CONTEXT_KEY];
  if (!entry || (Date.now() - entry.cachedAt) > AF_CONTEXT_TTL_MS) return null;
  return entry.data;
}

async function writeAutofillContext(data) {
  await chrome.storage.session.set({
    [AF_CONTEXT_KEY]: { cachedAt: Date.now(), data },
  });
}

async function clearAutofillContext() {
  await chrome.storage.session.remove([AF_CONTEXT_KEY, AF_FILE_KEY]);
}

async function readResumeFile(doc) {
  const stored = await chrome.storage.session.get(AF_FILE_KEY);
  const entry = stored[AF_FILE_KEY];
  if (!entry || (Date.now() - entry.cachedAt) > AF_FILE_TTL_MS) return null;
  return entry[doc] || null;
}

async function writeResumeFile(doc, payload) {
  const stored = await chrome.storage.session.get(AF_FILE_KEY);
  const entry = stored[AF_FILE_KEY] || {};
  const fresh = (Date.now() - (entry.cachedAt || 0)) <= AF_FILE_TTL_MS
    ? { ...entry } : {};
  fresh[doc] = payload;
  fresh.cachedAt = Date.now();
  await chrome.storage.session.set({ [AF_FILE_KEY]: fresh });
}

function filenameFromResponse(res, doc) {
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  if (match) {
    try { return decodeURIComponent(match[1]); } catch (_) { return match[1]; }
  }
  return doc === 'cover_letter' ? 'cover_letter.pdf' : 'resume.pdf';
}

function autofillStateKey(sender) {
  const tabId = sender && sender.tab && sender.tab.id;
  return tabId ? `tcv_af:${tabId}` : null;
}

/**
 * Which frames of the sender's tab contain an application form.
 *
 * ANNOUNCE-based, and that shape is forced by two constraints. Enumerating
 * frames would need the webNavigation permission, which is a new install-time
 * prompt and a harder store review for one feature. And broadcasting an AF_PING
 * with chrome.tabs.sendMessage and no frameId fans out to every frame but only
 * ever resolves with the FIRST reply — which on a page full of ad iframes is
 * reliably the wrong one.
 *
 * So instead each sub-frame that finds a form announces itself once on load, and
 * Chrome stamps the announcement with a frameId the page cannot forge. This map
 * is the collected result.
 */
const formFrames = new Map();   // tabId -> Map(frameId -> {fieldCount, url, ats, at})

function recordFormFrame(sender, info) {
  const tabId = sender && sender.tab && sender.tab.id;
  const frameId = sender && sender.frameId;
  if (tabId == null || frameId == null) return;
  if (!formFrames.has(tabId)) formFrames.set(tabId, new Map());
  formFrames.get(tabId).set(frameId, {
    fieldCount: Number(info.fieldCount) || 0,
    url: String(info.url || ''),
    ats: String(info.ats || 'generic'),
    at: Date.now(),
  });
  // Tell the top frame now: an embedded form (Greenhouse on careers.airbnb.com)
  // renders after the panel has drawn, and nothing else would make it look again.
  if (frameId !== 0) {
    chrome.tabs.sendMessage(tabId, { type: 'AF_FRAME_FOUND' }, { frameId: 0 }).catch(() => {});
  }
}

function discoverFormFrames(sender) {
  const tabId = sender && sender.tab && sender.tab.id;
  if (tabId == null) return [];
  const frames = formFrames.get(tabId);
  if (!frames) return [];
  const out = [];
  for (const [frameId, info] of frames) {
    // Skip the top frame: the caller already knows whether it has a form of its
    // own, and it fills that one in-process with no messaging at all.
    if (frameId === 0) continue;
    out.push(Object.assign({ frameId }, info));
  }
  // The frame with the most fields is the application; an ad iframe with a
  // two-field newsletter box never wins.
  out.sort((a, b) => b.fieldCount - a.fieldCount);
  return out;
}

// A navigation replaces the frames, so their announcements are stale.
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') formFrames.delete(tabId);
});
chrome.tabs.onRemoved.addListener((tabId) => {
  formFrames.delete(tabId);
  chrome.storage.session.remove(`tcv_af:${tabId}`).catch(() => {});
});
