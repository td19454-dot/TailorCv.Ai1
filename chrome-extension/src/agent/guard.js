// What the apply agent may never click.
//
// The extension's one unbreakable rule (run.js, top of file) is that it never
// submits an application: the person reviews it and sends it themselves. The
// agent chooses controls with a model's help, so this rule is enforced here, in
// code, on the live element, immediately before every click. The server applies
// the same check to the model's answer, and the model is told it too; this is
// the layer that holds if both of those are wrong.
//
// Judged by the control's words and known ATS ids, NOT by type="submit": most
// ATS "Next" and "Save and Continue" buttons are type="submit", and refusing
// those would stop every multi-page application on page one.

import { APPLY_TEXT, EASY_APPLY, controlName } from './apply.js';

// "Submit", "Submit application", "Review and submit", "Send application".
export const SUBMIT_TEXT = /\bsubmit\b|\bsend\s+(my\s+|your\s+|the\s+)?application\b/i;
// "Finish", "Complete application", "Confirm and apply".
export const FINISH_TEXT = /^\s*(finish|complete|confirm)\b|\b(finish|complete)\s+(my\s+|your\s+|the\s+)?application\b|\bconfirm\s+(and|&)\s+(apply|send)\b/i;
// Controls that undo or leave: never part of moving an application forward.
export const DANGER_TEXT = /\b(sign\s*out|log\s*out|delete|withdraw|remove\s+(my\s+)?(application|profile|account)|cancel\s+(my\s+|this\s+|the\s+)?application|discard)\b/i;
// Moving on without sending anything.
export const NEXT_TEXT = /^\s*(next|continue|proceed|save\s*(and|&)\s*continue|save\s*(and|&)\s*next|next\s+step|continue\s+to\s+next\s+step)\b/i;

// The ATS footers' own submit controls, known by id rather than by words.
export const SUBMIT_SELECTORS = [
  '[data-automation-id="pageFooterSubmitButton"]',            // Workday
  '[data-automation-id="bottom-navigation-submit-button"]',   // Workday (newer footer)
  '.apply-flow-pagination__submit-button',                    // Oracle Candidate Experience
];

const OWN_UI = '#tailorcv-sidebar, #tailorcv-launcher';
const EASY_APPLY_MODAL = '.jobs-easy-apply-modal, .jobs-easy-apply-content, [data-test-modal-id="easy-apply-modal"]';
const FILLABLE = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="image"]):not([type="reset"]), select, textarea';

function matchesAny(el, selectors) {
  for (const sel of selectors) {
    try { if (el.matches(sel) || el.closest(sel)) return true; } catch (_) { /* old engine */ }
  }
  return false;
}

/**
 * Why `el` must not be clicked, or '' when it may be.
 *
 *   own_ui      the TailorCV sidebar
 *   submit      it sends the application
 *   form_submit an "Apply" that is really a filled form's send button
 *   easy_apply  LinkedIn's Easy Apply (out of scope)
 *   danger      it signs out, deletes, withdraws or cancels
 */
export function isForbiddenClick(el) {
  if (!el || !el.closest) return 'missing';
  if (el.closest(OWN_UI)) return 'own_ui';
  if (matchesAny(el, SUBMIT_SELECTORS)) return 'submit';
  const name = controlName(el);
  const aria = el.getAttribute('aria-label') || '';
  const words = `${name} ${aria}`;
  if (SUBMIT_TEXT.test(words) || FINISH_TEXT.test(name)) return 'submit';
  if (EASY_APPLY.test(words) || el.closest(EASY_APPLY_MODAL)) return 'easy_apply';
  if (DANGER_TEXT.test(words)) return 'danger';
  // An "Apply" button at the bottom of a form the person has been filling is
  // that form's send button, not a posting's way in (single-page applications
  // on custom careers sites end with exactly this).
  if (APPLY_TEXT.test(name)) {
    const form = el.closest('form');
    if (form && form.querySelectorAll(FILLABLE).length >= 3) return 'form_submit';
  }
  return '';
}

/**
 * Whether the page is the application's last step: something here would send
 * it, and nothing moves on without sending. The agent stops on such a page.
 */
export function looksFinal(elements) {
  const list = elements || [];
  const sends = list.some(e => e.forbidden === 'submit' || e.forbidden === 'form_submit');
  const moves = list.some(e => !e.forbidden && NEXT_TEXT.test(e.text || e.aria || ''));
  return sends && !moves;
}
