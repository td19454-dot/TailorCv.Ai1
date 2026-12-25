// Where TailorCV runs, and the access it holds there.
//
// The install grants the job sites below and nothing else (manifest.json:
// host_permissions and the static content_scripts carry the same list; the
// manifest test holds them to this file). Anything wider is optional, asked
// for once from grant.html, the first time someone starts the agent:
//
//   - the agent then loads the scripts in the tab it drives, on whatever site
//     the application moves to (LinkedIn → the company's careers site → its
//     ATS: a different domain for every company, Wipro's contactrh.com);
//   - and Chrome loads them on job-looking pages of any site (JOB_URL_MATCHES),
//     as every page got them before.
//
// Nothing else ever loads them: YouTube, ChatGPT and email get no script even
// with the access granted. The toolbar click still works anywhere, for that
// tab only (activeTab).
//
// Pure data and functions over a passed-in `chrome`, so the tests drive it.

/** The job boards and application systems granted at install. */
export const DOMAINS = [
  'thetailorcv.com',
  // Job boards (content.js ADAPTERS)
  'linkedin.com', 'indeed.com', 'naukri.com',
  'glassdoor.com', 'glassdoor.co.in', 'glassdoor.co.uk',
  'ziprecruiter.com', 'monster.com', 'simplyhired.com', 'dice.com', 'wellfound.com', 'angel.co',
  // Application systems (discover.js detectAts) and their posting APIs (jobsource.js)
  'greenhouse.io', 'lever.co', 'ashbyhq.com',
  'myworkdayjobs.com', 'myworkdaysite.com', 'workday.com',
  'smartrecruiters.com', 'workable.com', 'icims.com', 'jobvite.com', 'bamboohr.com', 'taleo.net',
  'successfactors.com', 'successfactors.eu', 'sapsf.com', 'sapsf.eu',
  'oraclecloud.com',
];

/** DOMAINS as match patterns: `*.` covers the bare domain and every subdomain. */
export const HOST_MATCHES = DOMAINS.map(d => `https://*.${d}/*`);

// The words a job page's address carries: content.js JOB_URL_HINT's, and the
// ATS words careers sites use for their apply pages.
export const JOB_WORDS = ['job', 'career', 'opening', 'position', 'vacanc', 'posting', 'apply', 'recruit', 'talent'];
export const JOB_URL_MATCHES = JOB_WORDS.map(w => `https://*/*${w}*`);

/** The optional access grant.html asks for. */
export const BROAD = { origins: ['<all_urls>'] };

/** The manifest's top-frame scripts, in its order. */
export const TOP_FILES = ['env.js', 'analytics.bundle.js', 'styles.bundle.js', 'autofill.bundle.js', 'jobsource.js', 'content.js'];
/** What every frame gets: the filler, which answers the top frame's messages. */
export const FRAME_FILES = ['autofill.bundle.js'];

const JOB_SCRIPT_IDS = ['tcv-job-pages', 'tcv-job-frames'];

function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch (_) { return ''; }
}

/** Whether a URL is on a site granted at install (the static scripts load there). */
export function isListedUrl(url) {
  const host = hostOf(url);
  return !!host && DOMAINS.some(d => host === d || host.endsWith(`.${d}`));
}

/** Whether the person granted the optional access. */
export async function hasBroadAccess(chrome) {
  try { return !!(await chrome.permissions.contains(BROAD)); } catch (_) { return false; }
}

/**
 * Load TailorCV into a tab: the filler in every frame, then the panel's scripts
 * in the top frame, in the manifest's order. A second load is harmless:
 * content.js stops at window.__tailorcvInjected, the filler's frame listener at
 * __tcvFrameListening. `before` runs first in the top frame (the toolbar's flag).
 */
export async function injectInto(chrome, tabId, opts) {
  const o = opts || {};
  if (o.before) await chrome.scripting.executeScript({ target: { tabId }, func: o.before });
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: FRAME_FILES });
  await chrome.scripting.executeScript({ target: { tabId }, files: TOP_FILES.filter(f => !FRAME_FILES.includes(f)) });
}

/** Load the filler into one frame of a tab (an embedded form on a careers page). */
export async function injectFrame(chrome, tabId, frameId) {
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: FRAME_FILES });
}

/**
 * Chrome's own loading on job-looking pages of any site, kept in step with the
 * access: registered while it is held, removed when it is taken away. The
 * listed sites are left to the manifest's static scripts.
 */
export async function syncJobPageScripts(chrome) {
  if (!chrome.scripting || !chrome.scripting.registerContentScripts) return false;
  const has = await hasBroadAccess(chrome);
  let registered = [];
  try {
    registered = (await chrome.scripting.getRegisteredContentScripts({ ids: JOB_SCRIPT_IDS })).map(s => s.id);
  } catch (_) { registered = []; }
  if (!has) {
    if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: registered });
    return false;
  }
  if (registered.length === JOB_SCRIPT_IDS.length) return true;
  if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: registered });
  await chrome.scripting.registerContentScripts([
    {
      id: 'tcv-job-pages', matches: JOB_URL_MATCHES, excludeMatches: HOST_MATCHES,
      js: TOP_FILES, runAt: 'document_idle', persistAcrossSessions: true,
    },
    {
      id: 'tcv-job-frames', matches: JOB_URL_MATCHES, excludeMatches: HOST_MATCHES,
      js: FRAME_FILES, allFrames: true, runAt: 'document_idle', persistAcrossSessions: true,
    },
  ]);
  return true;
}
