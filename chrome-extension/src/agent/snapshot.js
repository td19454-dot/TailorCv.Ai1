// What the apply agent sees of a page: a compact, numbered description.
//
// The background worker decides what to do next from this, sometimes with the
// model's help, and then asks for one element by its id. The ids are only
// meaningful until the next snapshot: each call rebuilds the registry, so a
// stale id resolves to nothing rather than to the wrong control.
//
// Nothing here reads a field's VALUE. The server only ever learns the page's
// visible words, the controls' labels, and where links point.

import { isNodeVisible } from '../autofill/discover.js';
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

let registry = new Map();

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

function hasCodeInput(doc) {
  if (visibleInputs(doc, 'input[autocomplete="one-time-code"]').length) return true;
  for (const el of visibleInputs(doc, 'input[type="text"], input[type="tel"], input[type="number"], input:not([type])')) {
    const words = [el.name, el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')].join(' ');
    if (CODE_HINT.test(words)) return true;
  }
  // A row of single-character boxes is a code entry.
  const singles = visibleInputs(doc, 'input[maxlength="1"]');
  return singles.length >= 4;
}

/**
 * Describe the page. Resets the id registry.
 *
 * Returns { url, title, headings, text, elements, flags }. The caller (content.js)
 * adds `form` and `step`, which it already knows better than this module does.
 */
export function snapshot(doc) {
  const d = doc || globalThis.document;
  const loc = (d.defaultView && d.defaultView.location) || globalThis.location;
  registry = new Map();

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
  const elements = rows.slice(0, MAX_ELEMENTS).map((e, i) => {
    const id = `e${i + 1}`;
    registry.set(id, e.el);
    const { el, ...plain } = e;   // eslint-disable-line no-unused-vars
    return Object.assign({ id }, plain);
  });

  const headings = [];
  for (const h of d.querySelectorAll('h1, h2, h3, [role="heading"]')) {
    if (h.closest(OWN_UI) || !isNodeVisible(h)) continue;
    const t = clip(h.textContent, 100);
    if (t && !headings.includes(t)) headings.push(t);
    if (headings.length >= MAX_HEADINGS) break;
  }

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
    flags,
  };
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
