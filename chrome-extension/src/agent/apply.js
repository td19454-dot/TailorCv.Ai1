// Finding a job posting's own Apply control.
//
// Moved here from content.js so the manual "Start Application" button and the
// apply agent read the page the same way. The posting's Apply control is the
// source of truth for where the application lives, and it is looked up at click
// time: LinkedIn paints the top card's buttons after the description, and
// switching jobs in a list view swaps them without a reload.

export const APPLY_SELECTORS = [
  '.jobs-apply-button',                       // LinkedIn (both <a> and <button> variants)
  '[data-live-test-job-apply-button]',
  '.jobs-s-apply a', '.jobs-s-apply button',
  '#indeedApplyButton', '[data-testid="indeedApplyButton"]',
  '#applyButtonLinkContainer a',              // Indeed "Apply on company site"
  '[data-automation-id="adventureButton"]',   // Workday
  'a[href*="/apply"]',
];

export const APPLY_TEXT = /^\s*(easy\s+)?apply(\s+now|\s+on\s+company\s+(site|website)|\s+for\s+this\s+(job|position|role)|\s+manually|\s+here|\s+today)?\s*$/i;

// LinkedIn's own in-page application. Out of scope for the agent: LinkedIn's
// terms forbid automated applying, so the agent never opens or fills it.
export const EASY_APPLY = /\beasy\s+apply\b/i;

const OWN_UI = '#tailorcv-sidebar, #tailorcv-launcher';

/** The words a control shows: its text, else its accessible name. */
export function controlName(el) {
  if (!el) return '';
  const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
  const aria = (el.getAttribute && (el.getAttribute('aria-label') || '')).replace(/\s+/g, ' ').trim();
  const value = el.tagName === 'INPUT' ? String(el.value || '').trim() : '';
  return text || aria || value || ((el.getAttribute && el.getAttribute('title')) || '').trim();
}

/** LinkedIn and others route outbound links through their own redirector. */
export function unwrapRedirect(href, base) {
  try {
    const u = new URL(href, base || globalThis.location.href);
    if (/\/(safety\/go|redir\/redirect|redirect)\/?$/i.test(u.pathname)) {
      const inner = u.searchParams.get('url') || u.searchParams.get('u');
      if (inner) return new URL(inner).href;
    }
    return u.href;
  } catch (_) {
    return null;
  }
}

function laidOut(el) {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function isEasyApplyControl(el) {
  return EASY_APPLY.test(controlName(el)) || EASY_APPLY.test((el.getAttribute('aria-label') || ''));
}

/**
 * Every control on the page that looks like the posting's Apply.
 * `skipEasyApply`: leave out LinkedIn's Easy Apply (the agent's view).
 */
export function applyCandidates(doc, opts) {
  const d = doc || globalThis.document;
  const skipEasy = !!(opts && opts.skipEasyApply);
  const seen = new Set();
  const out = [];
  const add = (el) => {
    if (!el || seen.has(el) || (el.closest && el.closest(OWN_UI))) return;
    seen.add(el);
    if (skipEasy && isEasyApplyControl(el)) return;
    out.push(el);
  };
  APPLY_SELECTORS.forEach((sel) => {
    try { d.querySelectorAll(sel).forEach(add); } catch (_) { /* bad selector on an old engine */ }
  });
  d.querySelectorAll('a[href], button, [role="button"]').forEach((el) => {
    if (APPLY_TEXT.test(el.textContent || '') || APPLY_TEXT.test(el.getAttribute('aria-label') || '')) add(el);
  });
  return out;
}

/** True when the page offers LinkedIn's Easy Apply and no other way to apply. */
export function easyApplyOnly(doc) {
  const d = doc || globalThis.document;
  const all = applyCandidates(d);
  return all.some(isEasyApplyControl) && !applyCandidates(d, { skipEasyApply: true }).length;
}

/**
 * The Apply control to use: { url } for a real outbound link, { button } for a
 * control whose destination we can't see, or null.
 */
export function findApplyTarget(doc, opts) {
  const d = doc || globalThis.document;
  const loc = (d.defaultView && d.defaultView.location) || globalThis.location;
  const isVisible = (opts && opts.isVisible) || laidOut;
  const candidates = applyCandidates(d, opts);
  const visible = candidates.filter(isVisible);
  const pool = visible.length ? visible : candidates;
  // A real outbound link beats a button whose destination we can't see.
  for (const el of pool) {
    const a = el.tagName === 'A' ? el : el.querySelector('a[href]');
    const href = a && a.getAttribute('href');
    if (!href || href.startsWith('#') || /^javascript:/i.test(href)) continue;
    const url = unwrapRedirect(href, loc.href);
    // Same-site links (LinkedIn's Easy Apply) open in-page flows; press those instead.
    if (url && new URL(url).host !== loc.host) return { url, el };
  }
  return pool.length ? { button: pool[0], el: pool[0] } : null;
}
