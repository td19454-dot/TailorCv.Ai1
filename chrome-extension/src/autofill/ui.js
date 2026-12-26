// The autofill panel and the in-page highlighting.
//
// Renders into the existing sidebar's #tcvBody, following the conventions
// already established there: a template literal assigned to innerHTML, then
// listeners bound by re-querying — no framework, no diffing. Every interpolated
// string goes through esc().
//
// The results view is the whole point of v1. Filling a form is only useful if
// the person can see what went in, what needs a second look, and what still
// needs them — so the four groups are the deliverable, not decoration.

import { ASK, DOCUMENT, FILL, PROFILE, SKIP, SUGGEST, summarize } from './plan.js';
import { answerField, learnableAnswers, rememberAnswers, forgetSaved } from './run.js';
import { STORABLE_SENSITIVE } from './match.js';

const probe = () => globalThis.__tcvFieldProbe;

const HIGHLIGHT_STYLE_ID = 'tailorcv-af-styles';

// Injected as a <style> node from a bundled string rather than fetched, for the
// same reason the sidebar's own CSS is (see ensureStyles in content.js):
// LinkedIn's connect-src blocks chrome-extension:// requests, and rules added
// through the engine are invisible to session replay.
const HIGHLIGHT_CSS = `
.tcv-af-hl { outline: 2px solid rgba(79,127,255,0.9) !important;
  outline-offset: 2px !important; border-radius: 4px !important; }
.tcv-af-hl-ok { outline-color: rgba(74,222,128,0.9) !important; }
.tcv-af-hl-review { outline-color: rgba(252,211,77,0.95) !important; }
.tcv-af-hl-ask { outline-color: rgba(96,165,250,0.95) !important; }
.tcv-af-hl-bad { outline-color: rgba(248,113,113,0.95) !important; }
@keyframes tcvAfPulse {
  0%, 100% { outline-color: rgba(79,127,255,0.25); }
  50% { outline-color: rgba(79,127,255,1); }
}
.tcv-af-pulse { animation: tcvAfPulse 0.6s ease-in-out 2 !important; }
`;

function ensureHighlightStyles() {
  const doc = globalThis.document;
  if (doc.getElementById(HIGHLIGHT_STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = HIGHLIGHT_STYLE_ID;
  style.textContent = HIGHLIGHT_CSS;
  (doc.head || doc.documentElement).appendChild(style);
}

function esc(s) {
  const d = globalThis.document.createElement('div');
  d.textContent = s == null ? '' : String(s);
  return d.innerHTML;
}

// ── highlighting ─────────────────────────────────────────────

let highlighted = [];

const HL_CLASS = {
  [FILL]: 'tcv-af-hl-ok',
  [SUGGEST]: 'tcv-af-hl-review',
  [ASK]: 'tcv-af-hl-ask',
  [PROFILE]: 'tcv-af-hl-ask',
  [DOCUMENT]: 'tcv-af-hl-ok',
};

/**
 * Outline each field with what happened to it.
 *
 * The class goes on the WRAPPER, not the control: react-select's real input is
 * zero-size, so an outline on it would be invisible. Nothing is reparented and
 * no element is inserted into the form — moving host DOM around breaks React's
 * reconciliation, and an autofill that corrupts the page it filled is worse than
 * one that does nothing.
 */
export function highlight(decisions) {
  clearHighlights();
  ensureHighlightStyles();
  const p = probe();
  for (const d of decisions || []) {
    if (d.action === SKIP) continue;
    const el = d.row && d.row.el;
    if (!el || !el.isConnected) continue;
    const node = (p && p.fieldWrapper(el)) || el;
    const cls = d.outcome && d.outcome !== 'ok' && d.value ? 'tcv-af-hl-bad' : HL_CLASS[d.action];
    if (!cls) continue;
    node.classList.add('tcv-af-hl', cls);
    highlighted.push([node, cls]);
  }
}

export function clearHighlights() {
  for (const [node, cls] of highlighted) {
    try { node.classList.remove('tcv-af-hl', cls, 'tcv-af-pulse'); } catch (e) { /* ignore */ }
  }
  highlighted = [];
}

function jumpTo(decision) {
  const p = probe();
  const el = decision.row && decision.row.el;
  if (!el || !el.isConnected) return;
  const node = (p && p.fieldWrapper(el)) || el;
  try { node.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
  ensureHighlightStyles();
  node.classList.add('tcv-af-hl', 'tcv-af-pulse');
  setTimeout(() => {
    try { node.classList.remove('tcv-af-pulse'); } catch (e) {}
  }, 1400);
}

// ── the panel ────────────────────────────────────────────────

const GROUPS = [
  { action: FILL, title: 'Filled', badge: 'ok', icon: '✓' },
  { action: SUGGEST, title: 'Needs your review', badge: 'review', icon: '!' },
  { action: DOCUMENT, title: 'Attached', badge: 'ok', icon: '✓' },
  { action: ASK, title: 'Needs your answer', badge: 'ask', icon: '?' },
  { action: PROFILE, title: 'Set once in your profile', badge: 'ask', icon: '?' },
  // Left exactly as the ATS filled them from the resume (Oracle's profile
  // import). Listed so a misread value is easy to spot; never overwritten.
  { title: 'Filled by the form from your resume — check these', badge: 'review', icon: '✓',
    match: d => d.byForm },
];

const SOURCE_LABEL = {
  profile: 'your profile',
  saved_answer: 'a saved answer',
  ai: 'AI',
  ai_written: 'AI, written for this job',
  ai_forced: 'AI, from your resume',
  standard: 'a standard answer',
  you: 'you',
};

/**
 * Draw the "ready to fill" view: what we found, and the button.
 * `onFill` runs the autofill; `onTailor` falls through to the resume flow.
 */
export function renderReady(body, form, ctx, handlers, extra) {
  const count = ((form && form.fields) || []).length;
  const blockers = (ctx && ctx.blockers) || [];
  const quotaOut = ctx && ctx.quota && ctx.quota.exhausted;
  const page = (extra && extra.page) || 0;

  body.innerHTML = `
    <div class="tcv-af-panel">
      <div class="tcv-card tcv-job-card">
        <div class="tcv-job-main">
          <div class="tcv-job-avatar">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>
          </div>
          <div class="tcv-job-text">
            <div class="tcv-job-title">${page > 1
              ? `Page ${esc(page)} of this application`
              : 'Application form detected'}</div>
            <div class="tcv-job-meta">${form && form.sectionsClosed
              ? 'Questions in closed sections'
              : `${esc(count)} field${count === 1 ? '' : 's'} on this page`}${
              form && form.ats && form.ats !== 'generic' ? ` · ${esc(form.ats)}` : ''}</div>
          </div>
        </div>
      </div>
      ${form && form.tilesOnly ? `
        <div class="tcv-af-note">
          This step lists your Education and Experience entries. Autofill opens
          each one the form marks as needing a fix, fills it from your profile,
          and saves it.
        </div>` : form && form.sectionsClosed ? `
        <div class="tcv-af-note">
          This form keeps its questions in closed sections. Autofill opens them,
          then fills what it can.
        </div>` : !count ? `
        <div class="tcv-af-note">
          No fields found on this step yet. If a section opens with <b>Add</b>
          (Work Experience, Education), open it first, then autofill this page.
        </div>` : ''}
      ${handlers.onSetupProfile ? `
        <div class="tcv-af-note tcv-af-setup">
          Set up your profile once (about 5 minutes) — autofill answers every
          application from it. <a href="#" id="tcvAfSetupProfile">Set up profile →</a>
        </div>` : ''}
      ${quotaOut ? `
        <div class="tcv-af-note">
          You've used your free autofills. <a href="#" id="tcvAfUpgrade">Upgrade to Pro →</a>
        </div>` : handlers.onAgentContinue ? `
        <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvAfAgentContinueBtn">Continue with agent <span aria-hidden="true">▸</span></button>
        <button class="tcv-btn tcv-btn-outline-accent" id="tcvAfFillBtn">${page > 1
          ? 'Autofill this page' : 'Autofill this application'}</button>` : `
        <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvAfFillBtn">${page > 1
          ? 'Autofill this page' : 'Autofill this application'} <span aria-hidden="true">▸</span></button>
        ${handlers.onAgent && !(form && (form.ats === 'workday' || form.ats === 'oracle')) ? `
        <button class="tcv-btn tcv-btn-outline-accent" id="tcvAfAgentBtn">⏩ Apply with agent</button>` : form && (form.ats === 'workday' || form.ats === 'oracle') && handlers.onAutoApply ? `
        <button class="tcv-btn tcv-btn-outline-accent" id="tcvAfAutoBtn">⏩ Auto-apply all pages</button>` : ''}`}
      <button class="tcv-btn tcv-btn-outline-accent" id="tcvAfTailorBtn"><svg class="tcv-ico" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg>Tailor my resume for this job</button>
    </div>`;

  const fill = body.querySelector('#tcvAfFillBtn');
  if (fill) fill.addEventListener('click', () => handlers.onFill());
  const auto = body.querySelector('#tcvAfAutoBtn');
  if (auto) auto.addEventListener('click', () => handlers.onAutoApply());
  const agent = body.querySelector('#tcvAfAgentBtn');
  if (agent) agent.addEventListener('click', () => handlers.onAgent());
  const agentGo = body.querySelector('#tcvAfAgentContinueBtn');
  if (agentGo) agentGo.addEventListener('click', () => {
    agentGo.disabled = true;
    handlers.onAgentContinue();
  });
  const tailor = body.querySelector('#tcvAfTailorBtn');
  if (tailor) tailor.addEventListener('click', (e) => { e.preventDefault(); handlers.onTailor(); });
  bindLink(body, '#tcvAfProfileLink', handlers.onOpenProfile);
  bindLink(body, '#tcvAfSetupProfile', handlers.onSetupProfile);
  bindLink(body, '#tcvAfUpgrade', handlers.onUpgrade);
}

function bindLink(body, selector, fn) {
  const el = body.querySelector(selector);
  if (el && typeof fn === 'function') {
    el.addEventListener('click', (e) => { e.preventDefault(); fn(); });
  }
}

/**
 * Draw the results of a run.
 *
 * Works for a run in this frame and for one in an embedded frame. The difference
 * is only in `handlers`: a local run gets handlers that act on the live decision
 * objects, a framed run gets ones that message the frame by index. Everything
 * the view itself reads — label, action, value, reason, options — is present in
 * both shapes, so there is one results view rather than two.
 */
export function renderResults(body, result, ctx, handlers) {
  const decisions = result.decisions || [];
  // From the decisions as they stand: auto-apply's second pass changes them
  // after the run counted them, and the top said 5 filled over a list of 9.
  const counts = decisions.length ? summarize(decisions) : (result.counts || {});
  const filled = (counts[FILL] || 0) + (counts[DOCUMENT] || 0);
  const byForm = decisions.filter(d => d.byForm).length;
  const still = wasDone(body);

  const auto = handlers.auto || null;
  const doneFirst = !!(auto && auto.state === 'done');
  body.innerHTML = `
    <div class="tcv-af-panel">
      ${doneFirst ? autoBannerHtml(auto, decisions, still) : ''}
      ${summaryHtml(filled, decisions.length, [
        byForm ? pill('review', `${byForm} from your resume`) : '',
        counts[SUGGEST] ? pill('review', `${counts[SUGGEST]} to review`) : '',
        counts[ASK] ? pill('ask', `${counts[ASK]} need you`) : '',
        counts[PROFILE] ? pill('ask', `${counts[PROFILE]} for your profile`) : '',
      ])}
      ${result.page > 1 ? `<div class="tcv-source">Page ${esc(result.page)} of this application</div>` : ''}
      ${doneFirst ? '' : autoBannerHtml(auto, decisions, still)}
      <button class="tcv-btn tcv-btn-start" id="tcvAfRerun"><svg class="tcv-ico" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 11-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>Autofill this page</button>
      ${result.serverError ? `<div class="tcv-af-note">${esc(result.serverError)}</div>` : ''}
      ${result.opaqueHosts ? `<div class="tcv-af-note tcv-af-note-quiet">
        ${esc(result.opaqueHosts)} field group(s) on this page are built in a way
        we can't read — check those by hand.</div>` : ''}
      <div id="tcvAfBody">${GROUPS.map(g => groupHtml(g, decisions)).join('')}</div>
      ${auto && auto.pages ? earlierPagesHtml(auto.pages, auto.currentKey) : ''}
      ${auto && auto.steps && auto.steps.length ? stepsFoldHtml(auto.steps) : ''}
      ${handlers.onNext ? `<div class="tcv-af-next-bar">
        <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvAfNext">Continue to the next page <span aria-hidden="true">▸</span></button>
      </div>` : ''}
    </div>`;

  const bar = body.querySelector('.tcv-af-sum-bar span');
  if (bar) bar.style.setProperty('width', `${bar.dataset.pct || 0}%`, 'important');
  const nextBtn = body.querySelector('#tcvAfNext');
  if (nextBtn) {
    nextBtn.addEventListener('click', async () => {
      nextBtn.disabled = true;
      nextBtn.textContent = 'Moving to the next page…';
      const res = await handlers.onNext();
      // Moved: the watcher has already drawn the new page. Not moved: try again.
      if (!res || !res.ok) {
        nextBtn.disabled = false;
        nextBtn.innerHTML = 'Continue to the next page <span aria-hidden="true">▸</span>';
      }
    });
  }
  wireRows(body, decisions, ctx, handlers);
  wireAutoBanner(body, handlers.auto);
  const rerun = body.querySelector('#tcvAfRerun');
  if (rerun) rerun.addEventListener('click', () => handlers.onFill());
  bindLink(body, '#tcvAfEditProfile', handlers.onOpenProfile);
  // Only a local run can highlight: the fields of an embedded form are not in
  // this document, so the frame highlights its own when it fills them.
  if (decisions.length && decisions[0].row) highlight(decisions);
  offerToRemember(body, result, handlers);
}

/**
 * Auto-apply's state above the results: paused (what is blocking, with Continue
 * and Stop), stopped (why), or done (the Review page — the person submits).
 */
function autoBannerHtml(auto, decisions, still) {
  if (!auto) return '';
  const blockers = auto.blockers || [];
  const list = blockers.length ? `<ul class="tcv-af-auto-list">${blockers.map(b => {
    const i = decisions.indexOf(b.decision);
    return `<li>${esc(b.label)} — ${esc(b.reason)}${i >= 0
      ? ` <a href="#" class="tcv-af-jump" data-index="${i}">show</a>` : ''}</li>`;
  }).join('')}</ul>` : '';
  const title = auto.state === 'done' ? '✓ Ready to submit'
    : auto.state === 'paused' ? `⏸ Auto-apply paused${blockers.length
      ? ` — ${blockers.length} field${blockers.length === 1 ? '' : 's'} need${blockers.length === 1 ? 's' : ''} you` : ''}`
      : 'Auto-apply stopped';
  return `
    <div class="tcv-af-auto tcv-af-auto-${esc(auto.state || 'paused')}" id="tcvAfAuto">
      ${cardTitle(auto.state === 'done', title, still)}
      ${auto.job && auto.job.role ? `<div class="tcv-af-auto-msg tcv-agent-job">${esc(auto.job.role)}${
        auto.job.company ? ` · ${esc(auto.job.company)}` : ''}</div>` : ''}
      ${auto.message ? `<div class="tcv-af-auto-msg">${esc(auto.message)}</div>` : ''}
      ${list}
      ${auto.state === 'paused' ? `
        <div class="tcv-af-auto-actions">
          <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvAfAutoContinue">Continue auto-apply ▸</button>
          <button class="tcv-btn tcv-btn-outline-accent" id="tcvAfAutoStop">Stop</button>
        </div>` : ''}
    </div>`;
}

function wireAutoBanner(body, auto) {
  if (!auto) return;
  const go = body.querySelector('#tcvAfAutoContinue');
  if (go && auto.onContinue) go.addEventListener('click', () => auto.onContinue());
  const stop = body.querySelector('#tcvAfAutoStop');
  if (stop && auto.onStop) stop.addEventListener('click', () => auto.onStop());
}

function pill(kind, text) {
  return `<span class="tcv-af-summary-pill tcv-af-${esc(kind)}">${esc(text)}</span>`;
}

/** "14 filled of 19 fields · 74%", a bar, and the other counts as small dots. */
function summaryHtml(filled, total, pills) {
  const pct = total ? Math.round((filled / total) * 100) : 0;
  const rest = pills.filter(Boolean).join('');
  return `
      <div class="tcv-af-summary" id="tcvAfSummary">
        <div class="tcv-af-sum-line">
          <span><b>${esc(filled)} filled</b> of ${esc(total)} field${total === 1 ? '' : 's'}</span>
          <span class="tcv-af-sum-pct">${esc(pct)}%</span>
        </div>
        <div class="tcv-af-sum-bar"><span data-pct="${esc(pct)}"></span></div>
        ${rest ? `<div class="tcv-af-sum-rest">${rest}</div>` : ''}
      </div>`;
}

function groupHtml(group, decisions) {
  const rows = decisions.filter(group.match || (d => d.action === group.action));
  if (!rows.length) return '';
  return `
    <div class="tcv-af-group tcv-af-group-${esc(group.badge)}">
      <div class="tcv-af-group-title">${esc(group.title)} · ${rows.length}</div>
      ${rows.map(d => rowHtml(group, d, decisions.indexOf(d))).join('')}
    </div>`;
}

/** A split date as people read it: "2003-12-01" or "12/1/2003" -> "12-01-2003" (MM-DD-YYYY). */
export function displayDate(text) {
  const s = String(text || '').trim();
  const pad = n => String(n).padStart(2, '0');
  let m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(s);
  if (m) return m[3] ? `${pad(m[2])}-${pad(m[3])}-${m[1]}` : `${pad(m[2])}-${m[1]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return `${pad(m[1])}-${pad(m[2])}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return `${pad(m[1])}-${m[2]}`;
  return s;
}

function rowHtml(group, d, index) {
  const needsInput = d.action === ASK && d.kind !== 'file' && !d.slot;
  const value = d.kind === 'date-parts' ? displayDate(d.shown || d.value) : (d.shown || d.value);
  return `
    <div class="tcv-af-row" data-index="${index}">
      <div class="tcv-af-row-head">
        <span class="tcv-af-badge tcv-af-${esc(group.badge)}">${esc(group.icon)}</span>
        <span class="tcv-af-row-label">${esc(d.label || '(unlabelled field)')}</span>
        <a href="#" class="tcv-af-jump" data-index="${index}">show</a>
      </div>
      ${value ? `<div class="tcv-af-row-value">${esc(truncate(value, 120))}</div>` : ''}
      ${d.source ? `<div class="tcv-af-row-src">from ${esc(SOURCE_LABEL[d.source] || d.source)}${
        d.reason ? ` · ${esc(d.reason)}` : ''}</div>`
        : (d.reason ? `<div class="tcv-af-row-src">${esc(d.reason)}</div>` : '')}
      ${savedControlsHtml(d, index)}
      ${needsInput ? askFormHtml(d, index) : ''}
    </div>`;
}

// A row filled from a saved answer can be put right where it is seen: Change
// picks this list's right option (it fills, and becomes the answer saved for
// this kind of list), Forget drops the saved one. A saved answer that was no
// answer for this list is said so, with Forget — it may be wrong for every list.
function savedControlsHtml(d, index) {
  if (d.forgotten) return '';
  const fromSaved = d.source === 'saved_answer' && (d.action === FILL || d.action === SUGGEST) && d.savedFrom;
  return `${fromSaved ? `
      <div class="tcv-af-row-src tcv-af-saved">
        <a href="#" class="tcv-af-change" data-index="${index}">Change</a> ·
        <a href="#" class="tcv-af-forget" data-index="${index}">Forget</a>
      </div>
      <div class="tcv-af-change-form" data-index="${index}" hidden>${askFormHtml(d, index)}</div>` : ''}${
    d.setAside && !fromSaved ? `
      <div class="tcv-af-row-src tcv-af-aside">
        Your saved answer "${esc(truncate(d.setAside.answer, 60))}" isn't on this list — kept for
        forms with the list you saved it on. ·
        <a href="#" class="tcv-af-forget" data-index="${index}">Forget it</a>
      </div>` : ''}`;
}

function askFormHtml(d, index) {
  const options = (d.options || []).map(o => (typeof o === 'string' ? o : o.label)).filter(Boolean);
  const control = options.length && options.length <= 40
    ? `<select class="tcv-af-ask-select" data-index="${index}">
         <option value="">Choose…</option>
         ${options.map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join('')}
       </select>`
    : `<input class="tcv-af-ask-input" data-index="${index}" type="text"
              placeholder="Your answer">`;
  // Remembering defaults ON for an ordinary question. Most sensitive ones are
  // never remembered — answerField refuses them — so they get no checkbox that
  // would pretend otherwise. Clearance and criminal history have no profile
  // field, so the person's own answer may be kept, for this exact question.
  const neverSaved = d.sensitive && !STORABLE_SENSITIVE.has(d.sensitive);
  return `
    <div class="tcv-af-ask-form">
      ${control}
      ${neverSaved ? `
      <div class="tcv-af-remember">Used on this form only — never saved.</div>` : `
      <label class="tcv-af-remember">
        <input type="checkbox" class="tcv-af-remember-box" data-index="${index}" checked>
        Remember this answer
      </label>`}
      <button class="tcv-btn tcv-btn-outline tcv-af-ask-save" data-index="${index}">
        Save &amp; fill
      </button>
    </div>`;
}

function truncate(s, n) {
  const t = String(s == null ? '' : s);
  return t.length <= n ? t : `${t.slice(0, n - 1)}…`;
}

function wireRows(body, decisions, ctx, handlers) {
  for (const link of body.querySelectorAll('.tcv-af-change')) {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const form = body.querySelector(`.tcv-af-change-form[data-index="${link.dataset.index}"]`);
      if (form) form.hidden = !form.hidden;
    });
  }
  for (const link of body.querySelectorAll('.tcv-af-forget')) {
    link.addEventListener('click', async (e) => {
      e.preventDefault();
      const index = Number(link.dataset.index);
      const d = decisions[index];
      if (!d || link.dataset.busy) return;
      link.dataset.busy = '1';
      link.textContent = 'Forgetting…';
      const res = d.row ? await forgetSaved(d) : await handlers.onForget(index);
      if (res && res.ok) {
        handlers.onRefresh();
        return;
      }
      delete link.dataset.busy;
      link.textContent = 'Forget';
      const note = globalThis.document.createElement('div');
      note.className = 'tcv-af-row-src';
      note.textContent = (res && res.error) || 'Could not forget that answer.';
      link.parentNode.appendChild(note);
    });
  }
  for (const link of body.querySelectorAll('.tcv-af-jump')) {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const index = Number(link.dataset.index);
      const d = decisions[index];
      if (!d) return;
      // A live decision is scrolled to directly; a serialized one belongs to
      // another frame, which has to do the scrolling itself.
      if (d.row) jumpTo(d);
      else if (handlers.onJump) handlers.onJump(index);
    });
  }
  for (const btn of body.querySelectorAll('.tcv-af-ask-save')) {
    btn.addEventListener('click', async () => {
      const index = Number(btn.dataset.index);
      const d = decisions[index];
      if (!d) return;
      const input = body.querySelector(
        `.tcv-af-ask-input[data-index="${index}"], .tcv-af-ask-select[data-index="${index}"]`);
      const value = input ? String(input.value || '').trim() : '';
      if (!value) return;
      const rememberBox = body.querySelector(`.tcv-af-remember-box[data-index="${index}"]`);
      const remember = rememberBox ? rememberBox.checked : false;
      btn.disabled = true;
      btn.textContent = 'Saving…';
      const res = d.row
        ? await answerField(d, value, remember)
        : await handlers.onAnswer(index, value, remember);
      if (res && res.ok) {
        handlers.onRefresh();
      } else {
        btn.disabled = false;
        btn.textContent = 'Save & fill';
        const row = btn.closest('.tcv-af-row');
        if (row) {
          const note = globalThis.document.createElement('div');
          note.className = 'tcv-af-row-src';
          note.textContent = (res && res.reason) || d.reason
            || 'That did not take — try filling it directly.';
          row.appendChild(note);
        }
      }
    });
  }
  void ctx;
}

/**
 * Offer to remember answers the user typed into the page themselves.
 *
 * Offered, never automatic. Silently uploading everything someone types into a
 * third-party form is a privacy problem regardless of intent, and it would also
 * bake a typo in as their permanent answer to a question. One row, one button.
 */
function offerToRemember(body, result, handlers) {
  const decisions = result.decisions || [];
  // A local run computes this from live rows; a framed run had the frame compute
  // it and send the list along, since only the frame can read its own fields.
  const local = !!(decisions.length && decisions[0].row);
  const learnable = result.learnable || (local ? learnableAnswers(decisions) : []);
  if (!learnable.length) return;
  const host = body.querySelector('#tcvAfBody');
  if (!host) return;
  const box = globalThis.document.createElement('div');
  box.className = 'tcv-af-group';
  box.innerHTML = `
    <div class="tcv-af-group-title">Remember for next time · ${learnable.length}</div>
    <div class="tcv-af-row">
      <div class="tcv-af-row-src">
        You answered ${learnable.length} question${learnable.length === 1 ? '' : 's'} we
        didn't have. Save ${learnable.length === 1 ? 'it' : 'them'} for future applications?
      </div>
      <div class="tcv-af-row-value">${
        learnable.map(l => esc(truncate(l.question, 70))).join('<br>')}</div>
      <button class="tcv-btn tcv-btn-outline" id="tcvAfRemember">Save ${
        learnable.length === 1 ? 'answer' : 'answers'}</button>
    </div>`;
  host.appendChild(box);
  const btn = box.querySelector('#tcvAfRemember');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Saving…';
    // The same split as "Save & fill": a form in this document saves from here.
    // content.js always passes onRemember, and it can only reach a sub-frame —
    // on a top-level form (most Greenhouse boards) it failed with "no_frame".
    const res = !local && handlers && handlers.onRemember
      ? await handlers.onRemember(learnable)
      : await rememberAnswers(learnable);
    if (res && res.saved) {
      const toProfile = (res.profile_filled || []).length;
      btn.textContent = `✓ Saved ${res.saved}` + (toProfile ? ` · ${toProfile} to your profile` : '');
      return;
    }
    btn.textContent = 'Could not save';
    // Say why: a refusal (sensitive question), a sign-out and a server error
    // each need something different from the person.
    const why = res && res.error ? res.error
      : res && res.rejected ? "We don't store answers to sensitive questions — set these in your profile."
      : 'Nothing was saved.';
    const note = globalThis.document.createElement('div');
    note.className = 'tcv-af-row-src';
    note.textContent = why;
    btn.after(note);
  });
}

export { jumpTo };

// A page of placeholder lines with a blue line sweeping down it: the form
// being read.
const SCAN_DOC = `<div class="tcv-af-doc" role="progressbar" aria-label="Scanning">
  <i class="tcv-af-doc-h"></i>
  <i class="tcv-af-doc-l"></i><i class="tcv-af-doc-l"></i><i class="tcv-af-doc-l tcv-af-doc-s"></i>
  <i class="tcv-af-doc-f"></i><i class="tcv-af-doc-f"></i><i class="tcv-af-doc-f"></i>
  <i class="tcv-af-doc-b"></i>
  <span class="tcv-af-doc-scan"></span>
</div>`;

/**
 * The "we're working" view, for the duration of a run.
 * `auto`: { page, onStop } for auto-apply, whose Stop waits for the page to
 * finish; the agent's adds stopLabel / stoppingLabel, as its Stop is at once.
 * A page of 0 (the agent on a one-page form) keeps the scanning title.
 */
export function renderRunning(body, phase, auto) {
  body.innerHTML = `
    <div class="tcv-af-panel tcv-af-scan">
      ${SCAN_DOC}
      <div class="tcv-af-scan-title">${auto && auto.page
        ? `AI is applying · page ${esc(auto.page)}`
        : 'AI is scanning this page'}</div>
      <div class="tcv-af-scan-sub" id="tcvAfPhase">${esc(phase || 'Reading the form…')}</div>
      ${auto && auto.onStop ? `<button class="tcv-btn tcv-btn-outline-accent" id="tcvAfAutoStop">${esc(auto.stopLabel || 'Stop after this page')}</button>` : ''}
    </div>`;
  const stop = body.querySelector('#tcvAfAutoStop');
  if (stop) {
    stop.addEventListener('click', () => {
      stop.disabled = true;
      stop.textContent = auto.stoppingLabel || 'Stopping after this page…';
      auto.onStop();
    });
  }
}

/** The agent's step log. */
function stepsHtml(steps) {
  if (!steps || !steps.length) return '';
  return `<ol class="tcv-agent-steps">${steps.map(s => `
        <li><span class="tcv-agent-step-icon" aria-hidden="true">${esc(AGENT_ICON[s.kind] || '·')}</span>
          <span>${esc(s.label)}${s.detail ? `<span class="tcv-agent-step-why">${esc(s.detail)}</span>` : ''}</span></li>`).join('')}
      </ol>`;
}

/** The step log folded under the finished card's answers. */
function stepsFoldHtml(steps) {
  return `
      <details class="tcv-af-fold tcv-agent-steps-fold">
        <summary>How the agent got here (${steps.length} step${steps.length === 1 ? '' : 's'})</summary>
        ${stepsHtml(steps)}
      </details>`;
}

/**
 * The earlier pages of an agent run, each folded, newest first: what was asked,
 * what went in, and where it came from (policy.keepPage's records). Read-only —
 * their fields are on a page no longer loaded — so no show / Change / Forget,
 * and a word on how to change one. `currentKey`: the page on screen, which the
 * full results above already show.
 */
function earlierPagesHtml(pages, currentKey) {
  const list = (pages || []).map((p, i) => ({ p, n: i + 1 })).filter(x => x.p && x.p.key !== currentKey);
  if (!list.length) return '';
  return `
      <div class="tcv-af-pages">
        <div class="tcv-af-group-title">Earlier pages · ${list.length}</div>
        ${list.reverse().map(({ p, n }) => pageFoldHtml(p, n)).join('')}
      </div>`;
}

function pageFoldHtml(page, n) {
  const rows = page.rows || [];
  const filled = rows.filter(r => r.action === FILL || r.action === DOCUMENT).length;
  const review = rows.filter(r => r.action === SUGGEST || r.byForm).length;
  const need = rows.filter(r => r.action === ASK || r.action === PROFILE).length;
  const groups = GROUPS.map((g) => {
    const mine = rows.filter(g.match || (r => r.action === g.action && !(g.action === FILL && r.byForm)));
    if (!mine.length) return '';
    return `
          <div class="tcv-af-group tcv-af-group-${esc(g.badge)}">
            <div class="tcv-af-group-title">${esc(g.title)} · ${mine.length}</div>
            ${mine.map(r => `
            <div class="tcv-af-row tcv-af-row-past">
              <div class="tcv-af-row-head">
                <span class="tcv-af-badge tcv-af-${esc(g.badge)}">${esc(g.icon)}</span>
                <span class="tcv-af-row-label">${esc(r.label)}</span>
              </div>
              ${r.value ? `<div class="tcv-af-row-value">${esc(r.value)}</div>` : ''}
              ${r.source ? `<div class="tcv-af-row-src">from ${esc(SOURCE_LABEL[r.source] || r.source)}</div>`
                : (r.reason ? `<div class="tcv-af-row-src">${esc(r.reason)}</div>` : '')}
            </div>`).join('')}
          </div>`;
  }).join('');
  return `
        <details class="tcv-af-fold tcv-af-page-fold">
          <summary>Page ${esc(n)}${page.title ? ` — ${esc(page.title)}` : ''} · ${esc(filled)} filled${
            review ? ` <span class="tcv-af-summary-pill tcv-af-review">${esc(review)} to review</span>` : ''}${
            need ? ` <span class="tcv-af-summary-pill tcv-af-ask">${esc(need)} need you</span>` : ''}</summary>
          ${groups}
          <div class="tcv-af-note tcv-af-note-quiet">To change one, go Back to this page on the form.</div>
        </details>`;
}

/**
 * The "Ready to submit" tick: a green disc pops in, overshoots and settles, then
 * a white tick sweeps across it. Redrawn from icons/success-tick.lottie.json (a
 * LottieFiles animation, 56×56 at 48 fps) as SVG + CSS, so no player library
 * ships: the geometry and timing are that file's (see .tcv-done-tick in
 * sidebar.css). `still` draws it finished — the panel redraws on every update,
 * and the tick plays once, when the card first turns done.
 */
function doneTick(still) {
  return `<svg class="tcv-done-tick${still ? ' tcv-done-tick-still' : ''}" viewBox="0 0 56 56" width="32" height="32" aria-hidden="true" focusable="false">
      <circle class="tcv-done-tick-disc" cx="28" cy="28" r="24.23"/>
      <path class="tcv-done-tick-mark" d="M18.39 27.17 26.2 33.88 40.73 18.99" pathLength="100"/>
    </svg>`;
}

/** The card's title, with the animated tick when it is done. */
function cardTitle(done, text, still) {
  if (!done) return `<div class="tcv-af-auto-title">${esc(text)}</div>`;
  return `<div class="tcv-af-auto-title tcv-af-auto-title-done">${doneTick(still)}<span>${esc(text.replace(/^✓\s*/, ''))}</span></div>`;
}

/** Was this body already showing the done card before this redraw? */
function wasDone(body) {
  try { return !!(body && body.querySelector('.tcv-af-auto-done')); } catch (e) { return false; }
}

const AGENT_TITLE = {
  running: '⏩ Applying',
  filling: '⏩ Applying — filling this page',
  paused: '⏸ Paused — needs you',
  done: '✓ Ready to submit',
  stopped: 'Agent stopped',
  moved: '↗ Continuing in another tab',
};

const AGENT_ICON = {
  start: '▸', click: '↳', open: '↗', fill: '✎', filled: '✓', note: '·', pause: '⏸',
  continue: '▸', done: '✓', stop: '■',
};

/**
 * The apply agent's view: where it is, what it did, and Stop / Continue.
 * `run` is policy.publicView() from the background worker.
 */
export function renderAgent(body, run, handlers) {
  const state = (run && run.status) || 'running';
  const steps = (run && run.steps) || [];
  const job = (run && run.job) || {};
  const live = state === 'running' || state === 'filling';
  const blockers = (run && run.blockers) || [];
  const still = wasDone(body);
  body.innerHTML = `
    <div class="tcv-af-panel">
      <div class="tcv-af-auto tcv-af-auto-${esc(state === 'filling' ? 'running' : state)}" id="tcvAgentCard">
        ${cardTitle(state === 'done', AGENT_TITLE[state] || AGENT_TITLE.running, still)}
        ${job.role ? `<div class="tcv-af-auto-msg tcv-agent-job">${esc(job.role)}${job.company ? ` · ${esc(job.company)}` : ''}</div>` : ''}
        ${run && run.message ? `<div class="tcv-af-auto-msg" id="tcvAgentMsg">${esc(run.message)}</div>` : ''}
        ${blockers.length ? `<ul class="tcv-af-auto-list">${blockers.map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
        ${state === 'paused' ? `
          <div class="tcv-af-auto-actions">
            <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvAgentContinue">Continue ▸</button>
            <button class="tcv-btn tcv-btn-outline-accent" id="tcvAgentStop">Stop</button>
          </div>` : live ? `
          <div class="tcv-af-auto-actions">
            <button class="tcv-btn tcv-btn-outline-accent" id="tcvAgentStop">Stop</button>
          </div>` : ''}
      </div>
      ${state === 'done' && run && run.pages && run.pages.length ? earlierPagesHtml(run.pages, '') : ''}
      ${stepsHtml(steps)}
      <div class="tcv-af-note tcv-af-note-quiet">
        The agent never submits. It stops at the review page, and you click Submit.
      </div>
    </div>`;
  const go = body.querySelector('#tcvAgentContinue');
  if (go && handlers.onContinue) {
    go.addEventListener('click', () => { go.disabled = true; handlers.onContinue(); });
  }
  const stop = body.querySelector('#tcvAgentStop');
  if (stop && handlers.onStop) {
    stop.addEventListener('click', () => { stop.disabled = true; handlers.onStop(); });
  }
}

export function setPhase(body, text) {
  const el = body.querySelector('#tcvAfPhase');
  if (el) el.textContent = text;
}

export const PHASE_TEXT = {
  scanning: 'Reading the form…',
  reading: 'Checking what the dropdowns offer…',
  thinking: 'Working out the answers…',
  filling: 'Filling the form…',
  repairing: 'Fixing what didn’t take…',
  resume: 'Answering the required questions left, from your resume…',
  tailoring: 'Finishing your tailored resume for this job…',
};
