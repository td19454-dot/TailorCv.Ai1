// What the apply agent sees of a page: a compact, numbered description.
//
// The background worker decides what to do next from this, sometimes with the
// model's help, and then asks for one element by its id. The ids are only
// meaningful until the next snapshot: each call rebuilds the registry, so a
// stale id resolves to nothing rather than to the wrong control.
//
// Nothing here reads a field's VALUE. The server only ever learns the page's
// visible words, the controls' labels, and where links point.

import { isNodeVisible, isVisible } from '../autofill/discover.js';
import { APPLY_TEXT, EASY_APPLY, controlName, easyApplyOnly, unwrapRedirect } from './apply.js';
import { NEXT_TEXT, isForbiddenClick, looksFinal } from './guard.js';

export const MAX_ELEMENTS = 100;
export const MAX_TEXT = 3000;
const MAX_HEADINGS = 10;

const OWN_UI = '#tailorcv-sidebar, #tailorcv-launcher, #tailorcv-changes-frame';
const CLICKABLE = 'a[href], button, [role="button"], [role="link"], input[type="submit"], input[type="button"]';
const SKIP_TEXT_IN = 'script, style, noscript, template, svg';
const DIALOG = 'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
const SIGN_IN = /\b(sign\s*in|log\s*in|create\s+(an\s+|your\s+)?account|sign\s*up|register)\b/i;
const CODE_HINT = /\b(otp|one[\s-]?time|verification\s+code|security\s+code|passcode|enter\s+(the\s+)?code)\b/i;

const FILLABLE = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="image"]):not([type="reset"]), select, textarea';
// Where a field outside any <form> belongs: the nearest part of the page with a
// purpose of its own.
const LANDMARK = 'dialog, [role="dialog"], [role="search"], aside, footer, header, nav, section, article, main';
export const MAX_FORMS = 8;
const MAX_FORM_FIELDS = 12;

let registry = new Map();
let formRegistry = new Map();

function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

function region(el) {
  if (el.closest(DIALOG)) return 'dialog';
  if (el.closest('header, [role="banner"]')) return 'header';
  if (el.closest('nav, [role="navigation"]')) return 'nav';
  if (el.closest('footer, [role="contentinfo"]')) return 'footer';
  if (el.closest('main, [role="main"], article')) return 'main';
  return '';
}

function hrefInfo(el, loc) {
  const a = el.tagName === 'A' ? el : null;
  const href = a && a.getAttribute('href');
  if (!href || href.startsWith('#') || /^javascript:/i.test(href)) return { host: '', external: false };
  const url = unwrapRedirect(href, loc.href);
  if (!url) return { host: '', external: false };
  try {
    const host = new URL(url).host;
    return { host, external: host !== loc.host, url };
  } catch (_) {
    return { host: '', external: false };
  }
}

/** Higher first: the controls that move an application on, then the page's main content. */
function score(e) {
  let s = 0;
  if (e.apply) s += 50;
  if (NEXT_TEXT.test(e.text)) s += 40;
  if (e.region === 'dialog') s += 25;
  if (e.region === 'main') s += 10;
  if (e.tag === 'button' || e.tag === 'input') s += 5;
  if (e.region === 'nav' || e.region === 'footer' || e.region === 'header') s -= 20;
  if (e.forbidden) s += 15;   // shown, so the model knows the page can send — and never picks it
  return s;
}

function visibleText(doc) {
  const body = doc.body;
  if (!body) return '';
  const view = doc.defaultView || globalThis;
  const walker = doc.createTreeWalker(body, view.NodeFilter.SHOW_TEXT);
  const seenParent = new Map();
  let out = '';
  let node;
  while ((node = walker.nextNode()) && out.length < MAX_TEXT) {
    const parent = node.parentElement;
    if (!parent) continue;
    const t = node.nodeValue.replace(/\s+/g, ' ').trim();
    if (!t) continue;
    let ok = seenParent.get(parent);
    if (ok === undefined) {
      ok = !parent.closest(OWN_UI) && !parent.closest(SKIP_TEXT_IN) && isNodeVisible(parent);
      seenParent.set(parent, ok);
    }
    if (ok) out += (out ? ' ' : '') + t;
  }
  return out.slice(0, MAX_TEXT);
}

function visibleInputs(doc, sel) {
  return [...doc.querySelectorAll(sel)].filter(el => !el.closest(OWN_UI) && isNodeVisible(el));
}

/**
 * A password box nobody has typed into yet. Chrome hides the value it fills in
 * from page scripts until the person touches the page, so its autofill mark
 * counts as filled: a saved password needs no pause.
 */
function passwordEmpty(el) {
  if (el.value) return false;
  for (const sel of [':autofill', ':-webkit-autofill']) {
    try { if (el.matches(sel)) return false; } catch (_) { /* engine without it */ }
  }
  return true;
}

// A code page is small: a few boxes and a button, not an application.
const CODE_PAGE_MAX_INPUTS = 8;
const CODE_PAGE_WORDS = 'h1, h2, h3, h4, p, label, legend, [role="heading"]';

/**
 * A box for a one-time code: marked as one, named as one, a row of
 * single-character boxes, or a small page that says it is asking for a code
 * (Oracle's "Confirm Your Identity: the verification code was sent to…", whose
 * six round boxes carry no name of their own).
 */
export function hasCodeInput(doc) {
  const d = doc || globalThis.document;
  if (visibleInputs(d, 'input[autocomplete="one-time-code"]').length) return true;
  const typed = visibleInputs(d, 'input[type="text"], input[type="tel"], input[type="number"], input:not([type])');
  for (const el of typed) {
    const words = [el.name, el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')].join(' ');
    if (CODE_HINT.test(words)) return true;
  }
  // A row of single-character boxes is a code entry.
  if (visibleInputs(d, 'input[maxlength="1"]').length >= 4) return true;
  if (!typed.length || visibleInputs(d, 'input:not([type="hidden"]), select, textarea').length > CODE_PAGE_MAX_INPUTS) return false;
  for (const el of d.querySelectorAll(CODE_PAGE_WORDS)) {
    if (el.closest(OWN_UI) || !isNodeVisible(el)) continue;
    if (CODE_HINT.test(el.textContent || '')) return true;
  }
  return false;
}

// ── the page's forms ───────────────────────────────────────────────────────
//
// A careers page often holds more than one form: site search, a newsletter or
// job-alert signup, a login box, and the application itself. Which is which is
// a judgement made from their words — "Stay up to date with Abbott" above an
// email box — so each is described here and the model labels it. Code never
// guesses the purpose from field counts; the fill is then pointed at the one
// form the model called the application (discover.js useFormRoot).

function fieldLabel(el) {
  const d = el.ownerDocument;
  const aria = el.getAttribute('aria-label');
  if (aria && aria.trim()) return aria;
  const by = el.getAttribute('aria-labelledby');
  if (by) {
    const t = by.split(/\s+/).map(id => d.getElementById(id)).filter(Boolean).map(n => n.textContent).join(' ');
    if (t.trim()) return t;
  }
  const own = el.labels && el.labels[0];
  if (own && own.textContent.trim()) return own.textContent;
  const wrap = el.closest('label');
  if (wrap && wrap.textContent.trim()) return wrap.textContent;
  return el.getAttribute('placeholder') || el.getAttribute('name') || el.id || '';
}

function fieldType(el) {
  const tag = el.tagName.toLowerCase();
  if (tag !== 'input') return tag;
  return (el.getAttribute('type') || 'text').toLowerCase();
}

/**
 * Whether a field holds an answer: a box ticked, a choice made, words typed.
 * Only that yes or no goes to the model, never the value. Without it the model
 * could not tell a ticked consent from an empty one, and paused on Abbott's
 * Consent page after every Continue, with both boxes already ticked.
 */
function fieldFilled(el) {
  const type = fieldType(el);
  if (type === 'checkbox') return !!el.checked;
  if (type === 'radio') {
    if (!el.name) return !!el.checked;
    const root = el.form || el.ownerDocument;
    return [...root.querySelectorAll('input[type="radio"]')].some(r => r.name === el.name && r.checked);
  }
  if (type === 'file') return !!(el.files && el.files.length);
  return !!String(el.value || '').trim();
}

function fieldRequired(el) {
  return !!(el.required || el.getAttribute('aria-required') === 'true');
}

const HEADING = 'h1, h2, h3, h4, h5, [role="heading"], legend';

/** What the form calls itself, or the heading just above it. */
function formHeading(container) {
  const d = container.ownerDocument;
  const aria = container.getAttribute && container.getAttribute('aria-label');
  if (aria && aria.trim()) return aria;
  const by = container.getAttribute && container.getAttribute('aria-labelledby');
  if (by) {
    const t = by.split(/\s+/).map(id => d.getElementById(id)).filter(Boolean).map(n => n.textContent).join(' ');
    if (t.trim()) return t;
  }
  const inside = container.querySelector(HEADING);
  if (inside && inside.textContent.trim()) return inside.textContent;
  let node = container;
  for (let up = 0; up < 3 && node && node !== d.body; up++) {
    let prev = node.previousElementSibling;
    for (let i = 0; i < 3 && prev; i++, prev = prev.previousElementSibling) {
      const h = prev.matches(HEADING) ? prev : prev.querySelector(HEADING);
      if (h && h.textContent.trim()) return h.textContent;
    }
    node = node.parentElement;
  }
  return '';
}

/** The words inside the form (never a typed value: inputs hold those, not text nodes). */
function formText(container) {
  const view = container.ownerDocument.defaultView || globalThis;
  const walker = container.ownerDocument.createTreeWalker(container, view.NodeFilter.SHOW_TEXT);
  let out = '';
  let node;
  while ((node = walker.nextNode()) && out.length < 400) {
    const parent = node.parentElement;
    if (!parent || parent.closest('select, option, script, style, noscript, template, svg')) continue;
    const t = node.nodeValue.replace(/\s+/g, ' ').trim();
    if (t && isNodeVisible(parent)) out += (out ? ' ' : '') + t;
  }
  return out;
}

/** The smallest element holding every field (a lone field: its parent). */
function tightest(fields) {
  let node = fields[0];
  for (const f of fields.slice(1)) {
    while (node && !node.contains(f)) node = node.parentElement;
  }
  if (node && fields.length === 1 && node === fields[0]) node = node.parentElement;
  return node || fields[0].ownerDocument.body;
}

function regionRank(r) {
  return r === 'dialog' ? 0 : r === 'main' ? 1 : r === '' ? 2 : 3;
}

/**
 * The forms on the page, each with an id (f1, f2…) for the model to name.
 * `rows` are the snapshot's clickable controls, still holding their elements:
 * each learns which form it belongs to.
 */
function describeForms(d, rows, pipelineRoot) {
  const groups = new Map();
  for (const el of d.querySelectorAll(FILLABLE)) {
    if (el.closest(OWN_UI) || !isVisible(el)) continue;
    const container = el.closest('form')
      || (pipelineRoot && pipelineRoot.contains && pipelineRoot.contains(el) ? pipelineRoot : null)
      || el.closest(LANDMARK)
      || d.body;
    if (!groups.has(container)) groups.set(container, []);
    groups.get(container).push(el);
  }
  const isPipeline = c => !!pipelineRoot && (c === pipelineRoot || c.contains(pipelineRoot) || pipelineRoot.contains(c));
  const list = [...groups.entries()].map(([found, fields]) => {
    // Fields in no form and no landmark: describe (and fill) the part of the
    // page that holds them, not <body> with the whole page's words.
    const container = found === d.body ? tightest(fields) : found;
    return { container, fields, region: region(container), pipeline: isPipeline(container) };
  });
  list.sort((a, b) => (b.pipeline - a.pipeline) || (regionRank(a.region) - regionRank(b.region))
    || (b.fields.length - a.fields.length));

  return list.slice(0, MAX_FORMS).map((g, i) => {
    const id = `f${i + 1}`;
    formRegistry.set(id, g.container);
    const has = sel => { try { return !!g.container.querySelector(sel); } catch (_) { return false; } };
    const buttons = [];
    for (const r of rows) {
      if (g.container.contains(r.el)) {
        r.form = r.form || id;
        if (buttons.length < 6) buttons.push(r);
      }
    }
    return {
      id,
      region: g.region,
      heading: clip(formHeading(g.container), 120),
      text: clip(formText(g.container), 300),
      fields: g.fields.slice(0, MAX_FORM_FIELDS).map(el => ({
        label: clip(fieldLabel(el), 60),
        type: fieldType(el),
        required: fieldRequired(el),
        filled: fieldFilled(el),
      })),
      fieldCount: g.fields.length,
      // Over every field, not just the ones listed: whether anything required is left.
      requiredEmpty: g.fields.filter(el => fieldRequired(el) && !fieldFilled(el)).length,
      buttons,
      hasFile: has('input[type="file"]'),
      hasEmail: g.fields.some(el => /email/i.test(`${el.type} ${el.name} ${el.getAttribute('autocomplete') || ''}`)),
      hasPassword: has('input[type="password"]'),
      // The person types passwords: a click that sends this form waits for one.
      passwordEmpty: [...g.container.querySelectorAll('input[type="password"]')]
        .some(el => isNodeVisible(el) && passwordEmpty(el)),
      pipeline: g.pipeline,
    };
  });
}

/**
 * Describe the page. Resets the id registries.
 *
 * Returns { url, title, headings, text, elements, forms, flags }. The caller
 * (content.js) adds `form` and `step`, which it already knows better than this
 * module does. `opts.pipelineRoot`: the container autofill's own detection
 * would fill, so the model knows which form that is.
 */
export function snapshot(doc, opts) {
  const d = doc || globalThis.document;
  const loc = (d.defaultView && d.defaultView.location) || globalThis.location;
  registry = new Map();
  formRegistry = new Map();

  const rows = [];
  const seen = new Set();
  for (const el of d.querySelectorAll(CLICKABLE)) {
    if (seen.has(el) || el.closest(OWN_UI)) continue;
    seen.add(el);
    if (!isNodeVisible(el)) continue;
    const text = clip(controlName(el), 80);
    const aria = clip(el.getAttribute('aria-label') || '', 80);
    if (!text && !aria) continue;
    const link = hrefInfo(el, loc);
    const e = {
      el,
      tag: el.tagName.toLowerCase(),
      text,
      aria: aria && aria !== text ? aria : '',
      hrefHost: link.host,
      external: link.external,
      inForm: !!el.closest('form'),
      inModal: !!el.closest(DIALOG),
      region: region(el),
      disabled: !!(el.disabled || el.getAttribute('aria-disabled') === 'true'),
      forbidden: isForbiddenClick(el),
      apply: APPLY_TEXT.test(text) && !EASY_APPLY.test(text),
    };
    rows.push(e);
  }
  // Stable: equal scores keep document order.
  rows.sort((a, b) => score(b) - score(a));
  const kept = rows.slice(0, MAX_ELEMENTS);
  kept.forEach((e, i) => { e.id = `e${i + 1}`; e.form = ''; registry.set(e.id, e.el); });
  const forms = describeForms(d, kept, opts && opts.pipelineRoot);
  for (const f of forms) f.buttons = f.buttons.map(r => r.id);
  const elements = kept.map(e => {
    const { el, id, ...plain } = e;   // eslint-disable-line no-unused-vars
    return Object.assign({ id }, plain);
  });

  const headings = [];
  for (const h of d.querySelectorAll('h1, h2, h3, [role="heading"]')) {
    if (h.closest(OWN_UI) || !isNodeVisible(h)) continue;
    const t = clip(h.textContent, 100);
    if (t && !headings.includes(t)) headings.push(t);
    if (headings.length >= MAX_HEADINGS) break;
  }

  const busy = pageBusy(d, elements, forms);

  const password = visibleInputs(d, 'input[type="password"]').length > 0;
  const headingWords = headings.join(' ');
  const flags = {
    password,
    codeInput: hasCodeInput(d),
    signIn: password || SIGN_IN.test(headingWords),
    easyApplyOnly: /(^|\.)linkedin\.com$/i.test(loc.hostname) && easyApplyOnly(d),
    looksFinal: looksFinal(elements),
  };

  return {
    url: loc.href,
    title: clip(d.title, 200),
    headings,
    text: visibleText(d),
    elements,
    forms,
    flags,
    busy,
  };
}

// A loading indicator: a spinner, a loader, a busy region, or a progress bar
// with no value (one that only spins, unlike a "step 2 of 6" bar).
const LOADING = '[aria-busy="true"], [role="progressbar"]:not([aria-valuenow]), '
  + '[class*="spinner" i], [class*="loader" i], [class*="loading" i]';

/**
 * Whether the page is still busy, so not yet the page to judge: 'loading',
 * 'next_disabled', or ''. The background worker waits while this is set (up to
 * its load wait) before the model sees the page.
 *
 * - 'loading': a loading indicator is drawn in the page's content. Between two
 *   steps Abbott's apply page (Phenom) leaves the old step on screen under a
 *   spinner; read then, the model saw Email verification on the Consent step
 *   and paused, "stuck on email verification" (Dec 2026).
 * - 'next_disabled': the Next / Continue is disabled though every required
 *   field of its form is answered and something is filled. Abbott disables Next
 *   for a few seconds after a step changes and enables it by itself; read
 *   inside that window, the model answered "The Next button is disabled even
 *   though all required fields appear filled" and the run paused on every step
 *   (Dec 2026). A page whose required fields are still empty is not busy: the
 *   model fills it.
 */
function pageBusy(d, elements, forms) {
  for (const el of d.querySelectorAll(LOADING)) {
    if (el.closest(OWN_UI) || el.closest('header, nav, footer, [role="banner"], [role="navigation"], [role="contentinfo"]')) continue;
    if (isNodeVisible(el)) return 'loading';
  }
  const next = elements.find(e => e.disabled && NEXT_TEXT.test(e.text || ''));
  if (!next) return '';
  const own = forms.find(f => f.id === next.form);
  const scope = own ? [own] : forms.filter(f => f.region === 'main' || f.region === '');
  if (!scope.length || !scope.every(f => f.requiredEmpty === 0)) return '';
  return scope.some(f => f.fields.some(x => x.filled)) ? 'next_disabled' : '';
}

/** The container behind a form id from the last snapshot, or null. */
export function formRoot(id) {
  const el = formRegistry.get(String(id));
  return el && el.isConnected ? el : null;
}

/** The live element behind an id from the last snapshot, or null. */
export function resolve(id) {
  const el = registry.get(String(id));
  return el && el.isConnected ? el : null;
}

/** The plain description of an id from the last snapshot (for click results). */
export function describeId(id) {
  const el = resolve(id);
  return el ? clip(controlName(el), 80) : '';
}
