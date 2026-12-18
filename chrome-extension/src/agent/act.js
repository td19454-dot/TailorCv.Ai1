// The apply agent's hands: one click, re-checked on the live element.
//
// The background worker picked an id from the last snapshot. Between that
// snapshot and this click the page may have redrawn, and the server or the
// model may have been wrong, so the guard runs again here, on the element that
// is actually about to receive the click.

import { press } from '../autofill/tiles.js';
import { controlName, unwrapRedirect } from './apply.js';
import { detectAts } from '../autofill/discover.js';
import { SUBMIT_SELECTORS, isForbiddenClick } from './guard.js';
import { APPLICATION_WORDS } from './policy.js';
import { formRoot, resolve } from './snapshot.js';

/** The pointer sequence a framework listens for, then the click itself. */
export function pressLike(el) {
  const view = (el.ownerDocument && el.ownerDocument.defaultView) || globalThis.window || null;
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
    try { el.dispatchEvent(new view.MouseEvent(type, { bubbles: true, cancelable: true, view })); } catch (e) { /* ignore */ }
  }
  el.click();
}

/**
 * Click the element behind `id`.
 *
 * Returns:
 *   { ok: true, label }                  clicked
 *   { ok: true, label, href }            NOT clicked: a link to another site,
 *                                        which the background opens itself so
 *                                        no popup blocker can swallow it
 *   { ok: false, refused, label }        the guard said no
 *   { ok: false, error }                 stale id, or a disabled control
 *
 * `opts.oracle`: Oracle's buttons sit inside the application <form>, so they get
 * the press that cannot also submit it (tiles.js press), as content.js does.
 *
 * `opts.finishForm`: the model and the server agreed this submit-worded control
 * is the last button of a sign-up or profile form (that form's id), not the
 * application's Submit. The guard still refuses it unless, on the live page, it
 * sits inside that form, is no ATS's own submit, names no application, and the
 * site is no known ATS.
 */
export function finishAllowedHere(el, finishForm) {
  if (!finishForm) return false;
  const root = formRoot(finishForm);
  if (!root || !root.contains(el)) return false;
  for (const sel of SUBMIT_SELECTORS) {
    try { if (el.matches(sel) || el.closest(sel)) return false; } catch (_) { /* old engine */ }
  }
  if (APPLICATION_WORDS.test(`${controlName(el)} ${el.getAttribute('aria-label') || ''}`)) return false;
  const doc = el.ownerDocument || globalThis.document;
  const loc = (doc.defaultView && doc.defaultView.location) || globalThis.location;
  return detectAts(loc.href) === 'generic';
}

export function click(id, opts) {
  const el = resolve(id);
  if (!el) return { ok: false, error: 'stale' };
  const label = controlName(el).slice(0, 80);
  const refused = isForbiddenClick(el);
  if (refused && !(refused === 'submit' && finishAllowedHere(el, opts && opts.finishForm))) {
    return { ok: false, refused, label };
  }
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') return { ok: false, error: 'disabled', label };

  const doc = el.ownerDocument || globalThis.document;
  const loc = (doc.defaultView && doc.defaultView.location) || globalThis.location;
  const a = el.tagName === 'A' ? el : null;
  const raw = a && a.getAttribute('href');
  if (raw && !raw.startsWith('#') && !/^javascript:/i.test(raw)) {
    const url = unwrapRedirect(raw, loc.href);
    try {
      if (url && new URL(url).host !== loc.host && /^https?:$/i.test(new URL(url).protocol)) {
        return { ok: true, label, href: url };
      }
    } catch (_) { /* fall through to a click */ }
  }

  try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* no layout */ }
  if (opts && opts.oracle) press(el);
  else pressLike(el);
  return { ok: true, label };
}
