// The orchestrator: scan, plan, apply, verify, repair, report.
//
// One invariant governs this file and is worth stating before the code: THERE IS
// NO PATH HERE THAT SUBMITS AN APPLICATION. Nothing clicks a submit button,
// nothing presses Enter on a form, and there is no fallback that might. The
// user reviews what we filled and submits it themselves. That is what makes
// every other failure in here recoverable — a wrong value is something they can
// see and fix, not something already sent under their name.
//
// Sequencing notes:
//   * One /plan request per page. The deterministic tier runs first and locally,
//     so a form of ordinary identity fields costs no network call at all.
//   * That request is NOT waited on before writing. The profile answers are
//     typed while it is in flight, and the server's answers (including the
//     slow, AI-written ones) are written when they arrive — see fillInTwoWaves.
//   * Exactly one repair sweep, and it costs no LLM call: it retries only the
//     fields the page disagreed about, using the other mechanism.
//   * Fields that appear in response to an answer get one extra round, capped.

import { describeFields, findForm, isApplicationPage, readComboboxOptions, reprobe, hasUploadedFile,
         profileTileBlocks, detectAts, picklistButton }
  from './discover.js';
import { fillProfileTiles, tileFlagged } from './tiles.js';
import { expandSections, inRepeatingRow, markFollowUps, educationFromRows, noteBlocks,
         attachmentBoxes, boxHasFile, openUploadInput, waitForUpload } from './successfactors.js';
import { experienceSection, fillExperienceSection, educationSection, fillEducationSection, inSection,
         sfExperienceSection, sfEducationSection }
  from './repeaters.js';
import { decide, coerce, fieldsForServer, summarize, jobCountryFromUrl, visaEmployer, FILL, SUGGEST, ASK, PROFILE, DOCUMENT, SKIP }
  from './plan.js';
import { countryOf } from './countries.js';
import { applyDecision, attachFile, dropFile, findDropZone, fileFromBase64, settlesTo, setText, heldNow, multiselectWidget } from './write.js';
import { questionSignature, isNeverFill, looksSecret, classifySensitive, splitPhone,
  STORABLE_SENSITIVE, isPhoneNumberField } from './match.js';

/** May this question's answer go to the answer store? (match_guard.is_never_store) */
function storable(label, sensitive, employer) {
  const category = sensitive || classifySensitive(label, employer);
  return !category || STORABLE_SENSITIVE.has(category);
}
import { TIMING, sleep, startClock } from './timing.js';
import { clearTimelines, printTimelines } from './timeline.js';

const MAX_REPAIR_SWEEPS = 1;
const MAX_REVEAL_ROUNDS = 2;
const MAX_PAGES = 4;
const STATE_TTL_MS = 30 * 60 * 1000;
// A dropdown's real options are only read for fields we intend to answer, and
// reading one costs a click plus a render wait, so the count is bounded.
const MAX_DROPDOWNS_TO_OPEN = 25;

// The current run's timings (see startClock). Replaced at the start of each run;
// the initial one only absorbs measurements from writes made outside a run.
let clock = startClock();


// This run lost the extension: it was reloaded, and this tab kept the old script.
let extensionReloaded = false;

// The agent's Stop, pressed while a run is under way. Checked between the run's
// stages (after the documents, after each wave, before the repairs, the reveal
// rounds and the resume pass), never per field: a batch being written finishes,
// and nothing after it starts. Cleared when the next run begins.
let stopRequested = false;

/** Stop the run under way at its next stage. */
export function requestStop() {
  stopRequested = true;
}

/** What a stopped run returns: what it wrote so far, under error 'stopped'. */
function stoppedRun(decisions) {
  console.info('[TailorCV] autofill stopped by the person');
  return { error: 'stopped', decisions, counts: summarize(decisions) };
}

/** Messages to the background worker. */
function send(msg) {
  return new Promise(resolve => {
    try {
      globalThis.chrome.runtime.sendMessage(msg, res => resolve(res || {}));
    } catch (e) {
      const error = String((e && e.message) || e);
      if (/context invalidated/i.test(error)) extensionReloaded = true;
      resolve({ error });
    }
  });
}

// ── run state, across page navigations ───────────────────────

let state = {
  registry: {},      // key -> value we wrote and verified
  userEdited: [],    // keys the person typed in themselves
  answeredByUser: {},// key -> answer they gave in the sidebar
  imported: {},      // application -> when the resume went into its profile import
  page: 1,
  startedAt: 0,
  origin: '',
};

export function getState() {
  return state;
}

async function loadState() {
  const res = await send({ type: 'AF_STATE_GET' });
  const saved = res && res.data;
  const origin = globalThis.location.origin;
  if (!saved || saved.origin !== origin) return false;
  if (!saved.startedAt || Date.now() - saved.startedAt > STATE_TTL_MS) return false;
  state = Object.assign(state, saved);
  return true;
}

async function saveState() {
  await send({ type: 'AF_STATE_SET', data: {
    v: 1,
    origin: state.origin,
    page: state.page,
    startedAt: state.startedAt,
    registry: state.registry,
    userEdited: state.userEdited,
    answeredByUser: state.answeredByUser,
    imported: state.imported,
  } });
}

export async function clearState() {
  state = { registry: {}, userEdited: [], answeredByUser: {}, imported: {}, page: 1, startedAt: 0, origin: '' };
  await send({ type: 'AF_STATE_CLEAR' });
}

/**
 * Resume a run in progress after the form navigated to its next page.
 *
 * Returns the restored page number, or 0 when there is nothing to resume.
 * Multi-step applications destroy the content script on every navigation, so
 * without this each page would look like a fresh form and the user would be
 * told "12 fields filled" four times with no sense of progress.
 */
export async function resumeIfContinuing() {
  const form = isApplicationPage();
  if (!form) return 0;
  if (!(await loadState())) return 0;
  if (state.page >= MAX_PAGES) return 0;
  state.page += 1;
  await saveState();
  return state.page;
}

/**
 * Advance to the next step of an application that did NOT navigate.
 *
 * Workday moves between steps by swapping the form in place, so the content
 * script survives and resumeIfContinuing (which runs on a fresh load) never
 * fires. The registry is kept: it is what stops a field that persists across
 * steps from being overwritten, and what tells the user it was already filled.
 */
export async function nextPage() {
  if (!state.startedAt) {
    state.startedAt = Date.now();
    state.origin = globalThis.location.origin;
  }
  if (state.page < MAX_PAGES) state.page += 1;
  await saveState();
  return state.page;
}

// ── watching what the user types ─────────────────────────────

let editWatcher = null;

/**
 * Record which fields the person edits themselves.
 *
 * Capture phase and passive: this must never interfere with the page's own
 * handlers. Nothing is transmitted — the keys are used locally to stop us
 * overwriting their work, and the values only ever leave the browser if they
 * explicitly click Save on the offer to remember an answer.
 */
export function watchUserEdits(form, onEdit) {
  stopWatchingUserEdits();
  if (!form || !form.root) return;
  const rows = new Map();
  // What each field held when watching began. An edit is a field now holding
  // a value it did not hold then — not merely a change or blur event. Leaving
  // a field fires blur with nothing changed, and a widget may empty itself:
  // Ashby's location box wipes an unpicked search on blur. Both were recorded
  // as the person's edit, so every later run skipped the field ("you edited
  // this") and Location was never filled again. An emptied field holds
  // nothing of theirs that a refill could overwrite, so it is not an edit.
  const before = new Map();
  for (const row of describeFields(form)) {
    for (const el of row.members || []) rows.set(el, row);
    if (row.key) before.set(row.key, currentValue(row));
  }
  const handler = (event) => {
    const row = rows.get(event.target);
    if (!row || !row.key) return;
    const value = currentValue(row);
    if (!value || value === before.get(row.key)) return;
    if (!state.userEdited.includes(row.key)) state.userEdited.push(row.key);
    if (typeof onEdit === 'function') {
      try { onEdit(row, event); } catch (e) { /* the UI must not break the page */ }
    }
  };
  editWatcher = { root: form.root, handler };
  for (const type of ['change', 'blur']) {
    form.root.addEventListener(type, handler, { capture: true, passive: true });
  }
}

/** The value a field shows right now, '' when it holds none. */
function currentValue(row) {
  const now = reprobe(row);
  return now && now.filled ? String(now.value || '') : '';
}

export function stopWatchingUserEdits() {
  if (!editWatcher) return;
  for (const type of ['change', 'blur']) {
    try {
      editWatcher.root.removeEventListener(type, editWatcher.handler, { capture: true });
    } catch (e) { /* ignore */ }
  }
  editWatcher = null;
}

/**
 * Answers worth offering to remember: ones the user typed into a field we could
 * not answer. Filtered here as well as on the server, because the cheapest way
 * to keep a password out of the answer store is never to consider it.
 */
export function learnableAnswers(decisions) {
  const out = [];
  for (const d of decisions || []) {
    if (!state.userEdited.includes(d.key)) continue;
    const after = reprobe(d.row);
    const value = (after && after.value) || '';
    if (!value || !after.filled) continue;
    if (!storable(d.label, d.sensitive, d.employer)) continue;
    if (isNeverFill(d.label) || looksSecret(value)) continue;
    if (d.row.kind === 'file') continue;
    const type = (d.row.hints && d.row.hints.type) || '';
    if (type === 'password') continue;
    const autocomplete = (d.row.hints && d.row.hints.autocomplete) || '';
    if (/^cc-|one-time-code/.test(autocomplete)) continue;
    if (!questionSignature(d.label)) continue;
    out.push({ key: d.key, question: d.label, answer: value, options: optionLabels(d),
               profile_key: d.profileKey || '' });
  }
  return out;
}

const PAGE_MAX_ROWS = 150;

/**
 * One page's answers as plain data, for the agent's finished screen: what was
 * asked, what went in, and where it came from. The page's own script is gone
 * once the form moves on, so the agent's worker keeps this record instead (see
 * src/agent/background.js, 'page_answers'). Reads only label / value / action
 * / source / reason, so an embedded form's copies (no element) work too.
 * Never a skipped field, and never a password or anything that looks secret.
 */
export function pageRecord(decisions, meta) {
  const cut = (s, n) => {
    const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return t.length <= n ? t : `${t.slice(0, n - 1)}…`;
  };
  const rows = [];
  for (const d of decisions || []) {
    if (!d || d.action === SKIP) continue;
    const kind = d.kind || (d.row && d.row.kind) || '';
    if (kind === 'password') continue;
    const value = d.shown || d.value || '';
    if (looksSecret(value)) continue;
    rows.push({
      label: cut(d.label || '(unlabelled field)', 160),
      value: cut(value, 200),
      action: d.action || '',
      source: d.source || '',
      reason: cut(d.reason || '', 160),
      byForm: !!d.byForm,
    });
    if (rows.length >= PAGE_MAX_ROWS) break;
  }
  return {
    key: String((meta && meta.key) || ''),
    title: cut((meta && meta.title) || '', 80),
    rows,
  };
}

/**
 * What stops this page from being sent on, read from the page as it is NOW
 * (the person may have fixed things by hand since the run).
 *
 * Only REQUIRED fields that are empty, rejected, or a required upload with no
 * file. An optional field left blank, or an AI-written answer awaiting review,
 * is not a blocker: auto-apply moves on past those (the person's choice).
 */
export function pageBlockers(decisions) {
  const out = [];
  const seen = new Set();
  for (const d of decisions || []) {
    const row = d && d.row;
    // An Education / Experience tile still flagged: Oracle's Next refuses the
    // page over it. Read live, so fixing it by hand during a pause clears it
    // (saving redraws the tile, and the old element leaves the page).
    if (row && row.kind === 'tile') {
      if (d.action === ASK && row.el.isConnected && tileFlagged(row.el) && !seen.has(d.key)) {
        seen.add(d.key);
        out.push({ key: d.key, label: d.label, reason: d.reason || 'fix this entry', decision: d });
      }
      continue;
    }
    if (!row || !row.required || seen.has(d.key)) continue;
    let reason = '';
    if (row.kind === 'file') {
      // Gone from the page, like any other field below. IDfy swaps its Upload
      // Resume box for a chip ("Shubham_Sarkar_...", cut short, no ".pdf")
      // once it holds the file; the box we kept, off the page, read as empty
      // and auto-apply paused on "needs a file" over an attached resume (Dec
      // 2026). An empty box the page puts back is a new field the next scan finds.
      if (!row.el || !row.el.isConnected) continue;
      if (!hasUploadedFile(row.el)) reason = 'needs a file';
    } else {
      const now = reprobe(row);
      if (!now) continue;                       // gone from the page
      // A form flags every required box still empty once Next is pressed
      // (Abbott's red "Select Degree"): that is a missing answer, not a refused one.
      if (!now.filled) reason = 'needs an answer';
      else if (now.invalid) reason = 'the form rejected this';
    }
    if (reason) {
      seen.add(d.key);
      out.push({ key: d.key, label: d.label || '(unlabelled field)', reason, decision: d });
    }
  }
  return out;
}

// The person's choice (Oct 2026). routers/extension_autofill.py FORCE_MAX_FIELDS holds the same.
const MAX_FORCED = 20;

/**
 * What the second pass answers: the required fields still empty (pageBlockers),
 * and any answer — profile, saved or AI — that would not go into the form and
 * left its field empty, required or not. "Do you have more than 3+ years of
 * experience?" took the profile's "2" against Yes / No, refused it, and was
 * never shown to the model, which would have read the resume and said No
 * (Databricks, Dec 2026). Never a sensitive question, a never-fill one, an
 * upload, or a field the profile names but holds nothing for (an invented
 * middle name is worse than a pause).
 */
export function forceTargets(decisions) {
  // Still EMPTY, and not one kept from the model (noServer). A filled field the
  // form flags is no question for it: SuccessFactors flags every picklist opened
  // while empty and clears that later, and those filled ones took the places
  // ahead of the questions really left (ExxonMobil, Oct 2026).
  const isEmpty = (d) => { const now = reprobe(d.row); return !!now && !now.filled; };
  // Nor a profile answer a search-box widget has no row for: the model filled
  // Employer Name with the company being applied to (HDFC, Nov 2026).
  const knownAnswer = d => !!(d.value && d.source === 'profile' && multiselectWidget(d.row.el));
  const blockers = pageBlockers(decisions).map(b => b.decision);
  const failed = (decisions || []).filter(d => d && d.row && d.outcome && d.outcome !== 'ok'
    && !blockers.includes(d));
  return blockers.concat(failed).filter(d =>
    d.row && d.row.kind !== 'file' && d.row.kind !== 'tile' && !d.slot && !d.knownEmpty && !d.sensitive && !d.noServer
    && !classifySensitive(d.label, d.employer) && !isNeverFill(d.label) && isEmpty(d) && !knownAnswer(d)).slice(0, MAX_FORCED);
}

// The searches a type-to-search box was given and what each listed, for the
// model: such a list has no options to send until something is typed.
const MAX_SEARCH_STEPS = 4;

function searchesTried(row) {
  return ((row && row.searchTrace) || []).filter(s => s && s.typed).slice(0, MAX_SEARCH_STEPS).map(s => {
    const found = (s.offered || s.firstOffered || []).filter(Boolean);
    return `"${String(s.typed).slice(0, 80)}" → ${found.length ? found.join(' | ') : 'nothing'}`.slice(0, 600);
  });
}

/**
 * The second pass on a page: forceTargets(), sent back with `force` so the
 * model answers them from the resume. Required ones it must answer — a skipped
 * required question stopped the whole run; optional ones only when the resume
 * or profile clearly says. Answers are written and marked to be checked.
 * Returns { forced } or { error }.
 */
export async function forceAnswers(ctx, decisions, onProgress) {
  const progress = typeof onProgress === 'function' ? onProgress : () => {};
  const targets = forceTargets(decisions);
  if (!targets.length) return { forced: 0 };

  for (const d of targets) {
    if (d.kind === 'combobox' && !(d.options && d.options.length)) {
      const labels = await readComboboxOptions(d.row);
      if (labels.length) {
        d.row.options = labels.map(l => ({ value: l, label: l }));
        d.options = d.row.options;
        d.optionsAfterSearch = typedInto(d.row);
      }
    }
  }
  const searchBoxes = new Set();
  const fields = targets.map(d => {
    // A list read after a search is that search's results: sent as such.
    const options = d.optionsAfterSearch ? []
      : (d.options || []).map(o => (typeof o === 'string' ? o : o.label)).filter(Boolean).slice(0, 300);
    const searched = d.kind === 'combobox' && !options.length ? searchesTried(d.row) : [];
    if (searched.length) searchBoxes.add(d);
    return {
      i: decisions.indexOf(d),
      label: d.block ? `${d.label} (${d.block})` : d.label,
      kind: d.kind,
      required: !!d.row.required,
      sensitive: false,
      recallOnly: false,
      compose: false,
      documentSlot: null,
      options,
      // A list that shows nothing until typed into: what the searches found.
      searched,
    };
  });
  const res = await send({
    type: 'AF_PLAN',
    payload: {
      url: globalThis.location.href,
      host: globalThis.location.hostname,
      ats: (findForm() || {}).ats || 'generic',
      jobTitle: (ctx && ctx.jobTitle) || '',
      jobCompany: (ctx && ctx.jobCompany) || '',
      jdExcerpt: String((ctx && ctx.jdExcerpt) || '').slice(0, 2000),
      force: true,
      fields,
    },
  });
  if (res.error) {
    console.info(`[TailorCV] resume pass: sent ${targets.length} (${targets.map(d => d.label).join(', ')}) — request failed: ${res.error}`);
    return { error: res.error };
  }
  const answers = (res.data && res.data.answers) || {};
  const answered = [];
  const rawOf = new Map();
  for (const d of targets) {
    const a = answers[String(decisions.indexOf(d))];
    if (!a || !String(a.value || '').trim()) continue;
    rawOf.set(d, String(a.value));
    // A typed field takes its own shape, as every other answer does: "2022" in
    // a MM/dd/yyyy date picker was "Invalid date" (Deloitte, Oct 2026). A
    // choice goes as given: the writer matches the model's text to the options
    // (a lone checkbox's own label ticks it).
    const typed = d.kind === 'text' || d.kind === 'textarea';
    const value = typed ? coerce(String(a.value), d.row) : String(a.value);
    if (value === null) continue;
    // A search box's answer is a word to TYPE, not the answer itself: the row
    // clicked must be the person's own. Asked for a search term, the model sent
    // "University", and the first row holding that word, "Aarhus University",
    // was clicked for a school Greenhouse does not list (Databricks, Dec 2026).
    // `own` is the answer that failed (their stored school), if there was one.
    if (searchBoxes.has(d)) {
      const own = d.source !== 'ai_forced' && d.value
        ? [String(d.value)].concat((d.candidates || []).map(String)) : [];
      d.searchOnly = { own: own.filter(s => s.trim()) };
    }
    d.value = value;
    d.action = FILL;
    d.source = 'ai_forced';
    d.confidence = Number(a.confidence) || 0.6;
    d.candidates = [];
    // The model's answer, as given — not the profile's shapes of the answer
    // that failed. A field answered from the profile kept its read-first target
    // (years_of_experience, stored "2"), so the writer looked for "2" again in
    // Yes / No and refused the model's "No" too. As answerField does.
    // (`place` stays: it only acts when the answer names the profile's city,
    // and then it is what keeps a nearest-spelling town out.)
    if (d.readFirst) d.readFirst = { key: '', stored: value };
    d.reason = ctx && ctx.resumePass
      ? 'best answer from your resume — check it'
      : 'best answer from your resume, so auto-apply could continue — check it';
    answered.push(d);
  }
  if (answered.length) {
    // The edit watcher would take our own writes for the person's (they fire
    // change events) and "Continue" would then save these guesses as their
    // answers. Off while writing; back on with these as the starting values.
    stopWatchingUserEdits();
    try {
      await writeAll(answered, ctx, progress, true);
    } finally {
      watchUserEdits(findForm(), null);
    }
    // One that still would not go in is the person's, never a ✓.
    handBackFailed(answered);
  }
  logResumePass(fields, targets, rawOf, answered);
  return { forced: answered.filter(d => d.action === FILL).length };
}

/**
 * One console line per resume pass: what was sent (with the list or searches
 * the model saw), what it answered, and whether each answer went in. School was
 * sent, the model answered nothing, and that was visible only in the service
 * worker's network tab (Databricks, Dec 2026).
 */
function logResumePass(fields, targets, rawOf, answered) {
  try {
    const short = (s, n) => { const t = String(s == null ? '' : s); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
    const sent = targets.map((d, k) => {
      const f = fields[k] || {};
      const seen = f.options && f.options.length ? `options: ${short(f.options.join(' | '), 80)}`
        : f.searched && f.searched.length ? `search box: ${short(f.searched.join(' ; '), 80)}` : 'typed';
      return `  ${f.required ? 'required' : 'optional'}  ${short(d.label, 60)}  [${seen}]`;
    });
    const got = answered.map((d) => {
      const raw = rawOf.get(d);
      const shaped = String(d.value) !== raw ? ` → written as "${short(d.value, 40)}"` : '';
      return `  "${short(raw, 40)}"${shaped} → ${d.outcome || 'not written'}  ${short(d.label, 60)}`;
    });
    const none = targets.filter(d => !answered.includes(d)).map(d => {
      const raw = rawOf.get(d);
      return `  ${short(d.label, 60)}${raw ? `  (answered "${short(raw, 40)}", which does not fit this field)` : ''}`;
    });
    console.info([
      `[TailorCV] resume pass: sent ${targets.length}, answered ${answered.length}`,
      'sent:', ...sent,
      ...(got.length ? ['answered:', ...got] : []),
      ...(none.length ? ['no answer:', ...none] : []),
    ].join('\n'));
  } catch (e) { /* a log line must never break the run */ }
}

/**
 * The model's choice for one list in an Education / Experience block the rules
 * could not answer (Visa's ISCED-worded Degree): one option, verbatim, chosen
 * for that block's entry. The forced path — never charged, never a sensitive
 * question (the server re-checks). Null when it gives none.
 */
function askBlockField(ctx) {
  return async (row, entryText, options) => {
    const label = String(row.label || '').replace(/\s*\*+\s*$/, '');
    const res = await send({
      type: 'AF_PLAN',
      payload: {
        url: globalThis.location.href,
        host: globalThis.location.hostname,
        ats: (findForm() || {}).ats || 'generic',
        jobTitle: (ctx && ctx.jobTitle) || '',
        jobCompany: (ctx && ctx.jobCompany) || '',
        jdExcerpt: '',
        force: true,
        fields: [{
          i: 0, label: entryText ? `${label} — for: ${entryText}` : label, kind: row.kind,
          required: true, sensitive: false, recallOnly: false, compose: false, documentSlot: null,
          options: options.slice(0, 300),
        }],
      },
    });
    const a = !res.error && res.data && res.data.answers && res.data.answers['0'];
    const value = a && String(a.value || '').trim();
    // No options: a country or state on a paged list, named by the model.
    return value && (!options.length || options.includes(value)) ? value : null;
  };
}

// ── the run ──────────────────────────────────────────────────

/**
 * Fill the application on this page.
 *
 * `onProgress({phase, done, total, detail})` is called as it goes; the sidebar
 * uses it for the progress ring. Returns the decision list, which is what the
 * results view renders.
 */
export async function runAutofill(ctx, onProgress) {
  const progress = (phase, extra) => {
    if (typeof onProgress === 'function') {
      try { onProgress(Object.assign({ phase }, extra || {})); } catch (e) { /* ignore */ }
    }
  };

  clock = startClock();
  clearTimelines();
  extensionReloaded = false;
  stopRequested = false;
  ctx = Object.assign({}, ctx, {
    jobCountry: await jobCountry(globalThis.location.href),
    jobCompany: visaEmployer(globalThis.location.href, ctx && ctx.jobCompany),
  });

  // SuccessFactors keeps most of its form in closed sections: open them first,
  // or their fields are hidden and never read.
  if (detectAts(globalThis.location.href) === 'successfactors' && expandSections()) {
    progress('scanning', { detail: 'opening the form’s sections' });
    clock.quiet(await waitForQuiet(globalThis.document.body));
  }

  // A page of only Education / Experience tiles (Oracle) has no fillable box
  // until an entry is opened; it is still an application page with work to do.
  let form = findForm();
  if (!form) {
    const page = isApplicationPage();
    if (page && page.tilesOnly) form = page;
  }
  if (!form) return { error: 'no_form', decisions: [], counts: summarize([]) };
  const hasTiles = profileTileBlocks().some(b => b.kind);

  if (!state.startedAt) {
    state.startedAt = Date.now();
    state.origin = globalThis.location.origin;
  }

  attachedThisRun.clear();
  resumeUsed = { kind: '', fallback: '' };
  const isSf = form.ats === 'successfactors' || detectAts(globalThis.location.href) === 'successfactors';
  // Before the form is read: there is no file input until a box is opened, and
  // a form that reads the resume does so as soon as it lands.
  const sfDocuments = isSf ? await clock.time('documents', () => attachSfDocuments(ctx, progress)) : [];
  if (sfDocuments.length) clock.quiet(await waitForQuiet(globalThis.document.body));
  progress('scanning');
  let rows = await clock.time('scan', () => describeFields(form));
  // A menu left open by an upload that failed: its input is not a field.
  if (isSf) rows = rows.filter(r => !(r.el && r.el.classList && r.el.classList.contains('fileUpload')));
  if (!rows.length && !hasTiles) return { error: 'no_fields', decisions: [], counts: summarize([]) };

  // Documents first, then the form as it stands AFTER them. Oracle's "Import
  // your profile" upload reads the resume and fills name, country, state… and
  // clears what it did not find (a Title picked earlier went blank while the
  // panel said filled). So the upload goes first, the form reads it, and only
  // then is the form read and planned: what the ATS filled is left as it filled
  // it (plan.js skips a filled, valid field) and only the gaps are ours.
  let decisions = [];
  const fileRows = rows.filter(r => r.kind === 'file');
  const docsStart = clock.now();
  if (fileRows.length) {
    const filledBefore = new Set(rows.filter(r => r.filled).map(r => r.key));
    // Decided locally: which file goes where never needs the server, and waiting
    // on it here would hold every profile answer back behind the model.
    decisions = decide(fileRows, ctx, null, state);
    // Oracle keeps its "Import your profile" upload on every step. Importing
    // the resume again on a later step would re-read it into the form and undo
    // what was filled and fixed since — so it goes in once per application.
    const app = applicationKey();
    const step = Number((globalThis.location.pathname.match(/\/section\/(\d+)/) || [])[1] || 1);
    for (const d of decisions) {
      if (d.action === DOCUMENT && isProfileImport(d.row)
          && ((state.imported && state.imported[app]) || step > 1)) {
        d.action = SKIP;
        d.reason = 'your resume was already imported on an earlier page of this application';
      }
    }
    await writeAll(decisions, ctx, progress);
    if (decisions.some(d => d.action === DOCUMENT && d.outcome === 'ok' && isProfileImport(d.row))) {
      state.imported = Object.assign({}, state.imported, { [app]: Date.now() });
    }
    if (decisions.some(d => d.action === DOCUMENT && d.outcome === 'ok')) {
      // The form read the resume (Oracle): let it finish redrawing what it
      // filled — the address block reloads for the country it found.
      if (decisions.some(d => d.formRead)) {
        progress('scanning', { detail: 'letting the form read your resume' });
        clock.quiet(await waitForQuiet(form.root));
      }
      rows = describeFields(findForm() || form);
      // Only what the upload filled: a value already there before it (the
      // account email, a country the page pre-set) did not come from the resume.
      for (const r of rows) {
        if (r.kind !== 'file' && r.filled && !r.invalid && !filledBefore.has(r.key)) r.filledByForm = true;
      }
    }
    clock.add('documents', clock.now() - docsStart);
  }
  decisions = sfDocuments.concat(decisions);
  if (stopRequested) return stoppedRun(decisions);
  // Workday's Work Experience blocks belong to fillExperienceSection, which
  // fills block N from job N. Planned as ordinary questions, every block's Job
  // Title got the current job. Only taken over when there are jobs to put in.
  const jobs = (ctx && ctx.facts && ctx.facts.workExperience) || [];
  // SuccessFactors' rows are their own shape: its "Education" is also a labelled
  // group, which the Workday filler took for its own and then found nothing in.
  const expSection = jobs.length ? (isSf ? sfExperienceSection() : experienceSection()) : null;
  // Education N blocks likewise, from the profile's school list.
  const schools = (ctx && ctx.facts && ctx.facts.educationEntries) || [];
  const eduSection = schools.length ? (isSf ? sfEducationSection() : educationSection()) : null;
  const inRepeater = r => inSection(expSection, r) || inSection(eduSection, r) || inRepeatingRow(r);
  if (isSf) {
    markFollowUps(rows.filter(r => !inRepeatingRow(r)));
    noteBlocks(rows, schools, jobs);
    ctx = Object.assign({}, ctx, { sfEducation: educationFromRows(rows) });
  }
  const fieldRows = rows.filter(r => r.kind !== 'file' && !inRepeater(r));
  decisions = decisions.concat(await fillInTwoWaves(await planFor(fieldRows, ctx, progress), ctx, progress));
  if (stopRequested) return stoppedRun(decisions);
  // SuccessFactors' Previous Employment / Formal Education rows: as it filled
  // them from the candidate profile. An empty required one is the person's.
  const sfRows = rows.filter(r => r.kind !== 'file' && inRepeatingRow(r)
                                  && !inSection(expSection, r) && !inSection(eduSection, r));
  if (sfRows.length) {
    decisions = decisions.concat(decide(sfRows, ctx, null, state).map(d => {
      d.noServer = true;
      if (d.row.filled) { d.action = SKIP; d.value = d.row.value; d.reason = 'as SuccessFactors filled it from your profile'; }
      else {
        d.action = d.row.required ? ASK : SKIP;
        d.value = '';
        d.reason = 'a SuccessFactors row — fill it in on the page';
      }
      return d;
    }));
  }
  if (stopRequested) return stoppedRun(decisions);
  if (expSection) {
    // Workday reads the resume uploaded on this step and fills Work Experience
    // itself — title, company, location, usually not dates. That lands a few
    // seconds later; reading the blocks before it settles meant planning
    // against a block 1 that then filled in underneath us.
    await clock.time('experience', async () => {
      clock.quiet(await waitForQuiet(form.root));
      decisions = decisions.concat(await fillExperienceSection(ctx, progress, undefined, askBlockField(ctx), isSf));
    });
  }
  if (eduSection) {
    await clock.time('education', async () => {
      clock.quiet(await waitForQuiet(form.root));
      decisions = decisions.concat(await fillEducationSection(ctx, progress, undefined, askBlockField(ctx), isSf));
    });
  }
  for (const d of decisions) {
    if (d.row && d.row.filledByForm && d.action === SKIP) {
      d.byForm = true;
      d.reason = 'filled by the form from your resume — check it';
    }
  }

  if (stopRequested) return stoppedRun(decisions);
  await redecideFailedSaved(decisions, ctx, progress);

  const repairStart = clock.now();
  await repairSweeps(decisions, ctx, progress);
  clock.add('repair', clock.now() - repairStart);

  // Fields revealed by an answer we just gave (a "Yes" that opens a follow-up).
  const revealStart = clock.now();
  let revealed = 0;
  while (revealed < MAX_REVEAL_ROUNDS) {
    if (stopRequested) return stoppedRun(decisions);
    const before = new Set(rows.map(r => r.key));
    clock.quiet(await waitForQuiet(form.root));
    const fresh = describeFields(findForm() || form);
    if (ctx && ctx.sfEducation !== undefined) {
      markFollowUps(fresh.filter(r => !inRepeatingRow(r)));
      noteBlocks(fresh, (ctx.facts && ctx.facts.educationEntries) || [], (ctx.facts && ctx.facts.workExperience) || []);
    }
    // Never the profile import: it was handled (or deliberately skipped) above.
    // Nor the blocks "Add Another" created: fillExperienceSection filled them.
    const added = fresh.filter(r => r.key && !before.has(r.key) && !(r.kind === 'file' && isProfileImport(r))
                                    && !inRepeater(r));
    if (!added.length) break;
    revealed++;
    progress('scanning', { detail: `${added.length} new field(s) appeared` });
    const extra = await fillInTwoWaves(await planFor(added, ctx, progress), ctx, progress);
    if (stopRequested) return stoppedRun(decisions.concat(extra));
    // As for the fields seen first: these were written once and never checked
    // again, so a dropdown that refused stayed ✓ (Nike, Nov 2026).
    await redecideFailedSaved(extra, ctx, progress);
    await repairSweeps(extra, ctx, progress);
    decisions = decisions.concat(extra);
    rows = fresh;
  }
  clock.add('reveal', clock.now() - revealStart);

  // Education / Experience entries the form flags (Oracle's tiles): opened,
  // filled from the matching profile entry, saved, and checked.
  if (stopRequested) return stoppedRun(decisions);
  if (hasTiles) {
    const tiled = await clock.time('tiles', () => fillProfileTiles(ctx, progress));
    decisions = decisions.concat(tiled);
  }

  if (stopRequested) return stoppedRun(decisions);
  await clock.time('refill', () => refillCleared(decisions, progress, form.root));
  handBackFailed(decisions);
  await clock.time('reread_options', () => rereadEmptyLists(decisions));

  // Required questions nothing answered: "What best describes your experience
  // designing analytical data models?" — the profile cannot say, and the first
  // AI call is never shown the resume. Answered from the resume by the pass
  // auto-apply makes, for review (DoorDash, Oct 2026). Not on auto-apply's own
  // fill: its loop makes this pass itself, once per step.
  // Also any answer that would not go into the form: see forceTargets.
  if (stopRequested) return stoppedRun(decisions);
  if (ctx && ctx.resumePass && forceTargets(decisions).length) {
    progress('resume', {});
    const forced = await clock.time('resume_pass', () => forceAnswers(ctx, decisions, progress));
    if (forced && forced.error) console.warn('[TailorCV] resume pass failed —', forced.error);
  }

  await saveState();
  watchUserEdits(form, null);

  const timing = clock.summary();
  console.info(`[TailorCV] autofill took ${timing.totalMs} ms`);
  console.table(timing.phases);
  if (timing.slowFields.length) console.table(timing.slowFields);
  if (timing.quietWaits.length) console.table(timing.quietWaits);
  printTimelines();

  return {
    timing,
    decisions,
    counts: summarize(decisions),
    serverError: decisions.serverError || '',
    extensionReloaded,
    page: state.page,
    opaqueHosts: form.opaqueHosts || 0,
    ats: form.ats,
    // Which resume went up on this page: 'tailored', 'base', or '' (none did).
    resumeUsed: resumeUsed.kind,
    resumeFallback: resumeUsed.fallback,
  };
}

// A slow posting must not hold the form back: past this, the URL decides.
const JOB_COUNTRY_WAIT_MS = 3000;

/**
 * The country this Workday job is in, or '': its posting's own data, which also
 * knows /job/Bangalore/… is in India. Only if that can't be read, its URL. A
 * posting read that doesn't settle it (several locations) stays unsettled.
 */
async function jobCountry(url) {
  if (detectAts(url) !== 'workday') return '';
  let timer = null;
  const res = await Promise.race([
    send({ type: 'JOB_COUNTRY', url }),
    new Promise(resolve => { timer = setTimeout(() => resolve({}), JOB_COUNTRY_WAIT_MS); }),
  ]);
  clearTimeout(timer);
  const posted = res && res.data;
  return posted && typeof posted.country === 'string' ? countryOf(posted.country) : jobCountryFromUrl(url);
}

/** One repair sweep, no LLM: retry only what the page disagreed about. */
async function repairSweeps(decisions, ctx, progress) {
  for (let sweep = 0; sweep < MAX_REPAIR_SWEEPS; sweep++) {
    let broken = decisions.filter(d => d.outcome && d.outcome !== 'ok' && d.value && !d.redecided);
    if (!broken.length) break;
    // Re-read before retrying. A pick can land after its check gave up — on
    // Oracle, Country took, the address block redrew, and the "repair" then typed
    // the dial code "+91" over a Country that already read India.
    await sleep(TIMING.settleMs);
    for (const d of broken) {
      const shapes = [d.value].concat(d.candidates || []);
      if (d.row && d.row.kind !== 'file' && await settlesTo(d.row, shapes, 0)) {
        const now = reprobe(d.row);
        d.outcome = 'ok';
        d.shown = (now && now.value) || d.value;
        if (d.key) state.registry[d.key] = d.value;
      }
    }
    broken = broken.filter(d => d.outcome !== 'ok');
    if (!broken.length) break;
    // A phone number the form rejected is retried in the OTHER shape, not the
    // same one again: some forms want "+918240044652", others (with their own
    // country-code field) only "8240044652", and the markup does not always say
    // which. The form's own validation error is what settles it.
    for (const d of broken) {
      if (d.row && isPhoneRow(d.row)) {
        const alt = alternatePhone(d.value, ctx);
        // Beside a country-code picker the box wants the national number, and
        // a rejection there means the PICKER is empty, not that the format is
        // wrong — switching to "+91…" only made it worse (Oracle).
        if (d.row.hasCountryWidget && String(alt).startsWith('+')) continue;
        // A number-only box never takes a "+".
        if (d.row.hints && d.row.hints.type === 'number' && String(alt).startsWith('+')) continue;
        if (alt && alt !== d.value) d.value = alt;
        continue;
      }
      // A dropdown that did not take is retried with the NEXT shape of the
      // answer, not the same string again — re-sending "India" to a list of
      // dial codes fails exactly as it did the first time. The writer tries
      // every remaining shape against the open list, so this costs one open.
      const next = nextCandidate(d);
      if (next) {
        d.candidates = d.candidates.filter(c => c !== d.value);
        d.value = next;
      }
    }
    progress('repairing', { total: broken.length });
    await writeAll(broken, ctx, progress, true);
  }
}

/** The last word before the panel: a write that failed is the person's, whichever path made it. */
function handBackFailed(decisions) {
  for (const d of decisions) {
    if ((d.action === FILL || d.action === SUGGEST) && d.outcome && d.outcome !== 'ok') {
      d.action = ASK;
      d.reason = outcomeReason(d);
    }
  }
}

function isPhoneRow(row) {
  return isPhoneNumberField(row);
}

/** One application across its steps: Oracle's URL ends in /apply/section/N. */
function applicationKey() {
  const loc = globalThis.location;
  return `${loc.origin}${loc.pathname.replace(/\/section\/\d+\/?$/, '').replace(/\/+$/, '')}`;
}

/** An upload that feeds the ATS's resume reader (Oracle's "Import your profile"). */
function isProfileImport(row) {
  if (!row) return false;
  if (/\bimport\b|\bpars(e|er|ing)\b/i.test(row.label || '')) return true;
  const cls = (row.el && row.el.className) || '';
  return /profile-import/i.test(String(cls));
}

/**
 * The last look before the panel says "filled": every field we filled is read
 * again, and one the page has since EMPTIED is filled once more — or, if it
 * will not stay, handed to the person. A page can clear an answer after it was
 * checked (Oracle's resume import cleared Title and the panel still said Mr.).
 * Only emptied fields: one the page reformatted ("+91" for "+91 (India)", a
 * spaced phone number) still holds the answer and is left alone, and a field
 * the person changed is theirs.
 */
//
// Each rewrite is given time for the page's reaction before the next. Capital
// One's Workday redraws the Code of Conduct question, empty, whenever the
// "second job" answer above it changes: rewritten back to back, the Code of
// Conduct read back "Yes", was then emptied by second-job's redraw, and the
// panel showed it filled while the page said "Select One" (Oct 2026). Two
// rounds; what still will not stay is the person's, never a ✓.
const REFILL_ROUNDS = 2;

// Not only EMPTIED: Oracle's resume import, finishing after a field was filled,
// writes its own reading over it, and a field showing something else is as
// lost as an empty one (Oct 2026). "Something else" is judged as the write was
// (heldNow), so a reformatted answer is left alone.
async function refillCleared(decisions, progress, root) {
  const emptied = () => decisions.filter(d => {
    if (!(d.action === FILL || d.action === SUGGEST) || d.outcome !== 'ok') return false;
    if (!d.row || d.row.kind === 'file' || d.row.kind === 'tile') return false;
    if (d.key && state.userEdited.includes(d.key)) return false;
    const held = heldNow(d);
    return held === 'empty' || held === 'changed';
  });
  for (let round = 0; round < REFILL_ROUNDS; round++) {
    const lost = emptied();
    if (!lost.length) return;
    console.info(`[TailorCV] the form emptied or changed ${lost.length} answer(s) after they were filled — filling again:`,
                 lost.map(d => d.label).join(' | '));
    progress('repairing', { total: lost.length, detail: 'the form cleared some answers — filling them again' });
    for (const d of lost) {
      const result = await applyDecision(d);
      d.outcome = result.outcome;
      d.shown = result.shown;
      if (!result.ok) {
        d.action = ASK;
        d.reason = 'the form cleared this after we filled it';
      }
      // The page's reaction to this answer (a question below redrawn) lands
      // before the next one is written.
      clock.quiet(await waitForQuiet(root));
    }
  }
  for (const d of emptied()) {
    d.action = ASK;
    d.outcome = 'cleared';
    d.reason = 'the form cleared this after it was filled — choose it again';
  }
}

/**
 * Wait for fields an answer reveals: at least revealWatchMs, then for as long
 * as the page keeps changing (until revealQuietMs pass with no change), capped
 * at revealMaxMs. Oracle builds Address Line 1 / Pin Code / City / State only
 * after Country is picked, loading them from its server ("dependency fields
 * loading" → "Address form loaded"); a single look at 900 ms could miss them.
 * A page that is not changing still costs only revealWatchMs.
 *
 * Our own sidebar does not count as the page changing. It sits in the page's
 * <body>, and its progress ring redraws every 150 ms for the whole run — so
 * with it counted, the page never went quiet and every wait ran the full
 * revealMaxMs (5 s), once or more on every page.
 *
 * Resolves with { ms, capped } — how long it waited, and whether it gave up.
 */
const OWN_UI = '#tailorcv-sidebar, #tailorcv-launcher';

function isOwnUi(node) {
  const el = node && (node.nodeType === 1 ? node : node.parentElement);
  try { return !!(el && el.closest && el.closest(OWN_UI)); } catch (e) { return false; }
}

export function waitForQuiet(root) {
  const doc = (root && root.ownerDocument) || globalThis.document;
  const target = (doc && doc.body) || root;
  return new Promise(resolve => {
    const start = Date.now();
    let last = start;
    let obs = null;
    try {
      obs = new globalThis.MutationObserver(records => {
        if (records.some(r => !isOwnUi(r.target))) last = Date.now();
      });
      obs.observe(target, { childList: true, subtree: true, attributes: true });
    } catch (e) { obs = null; }
    const tick = () => {
      const now = Date.now();
      const waited = now - start;
      const quiet = now - last;
      const capped = waited >= TIMING.revealMaxMs;
      if (capped
          || (waited >= TIMING.revealWatchMs && (quiet >= TIMING.revealQuietMs || last === start))) {
        try { if (obs) obs.disconnect(); } catch (e) { /* ignore */ }
        resolve({ ms: waited, capped });
        return;
      }
      setTimeout(tick, 100);
    };
    setTimeout(tick, Math.min(100, TIMING.revealWatchMs));
  });
}

/** The next shape of the answer this row has not tried yet, or ''. */
function nextCandidate(d) {
  if (!d || !d.candidates || d.candidates.length < 2) return '';
  const current = String(d.value || '').toLowerCase();
  const next = d.candidates.find(c => String(c).toLowerCase() !== current);
  return next || '';
}

/** The same number in the other shape: E.164 <-> national. */
function alternatePhone(value, ctx) {
  const stored = String((ctx && ctx.answerBank && ctx.answerBank.phone) || value || '');
  const parts = splitPhone(stored);
  if (!parts.dialCode) return '';
  return String(value).startsWith('+') ? parts.national : parts.e164;
}

function decisionsToWrite(decisions) {
  return decisions.filter(d => (d.action === FILL || d.action === SUGGEST || d.action === DOCUMENT));
}

// Dropdowns left for the person whose list read empty before the fill.
const MAX_REREADS = 8;

/**
 * Read again, once everything is filled, the lists of the dropdowns left for
 * the person that had no options when they were first read. A list that hangs
 * off another answer is empty until that answer is in: PwC's Region of Birth
 * lists the regions of the Country of Birth, which this run fills — so read
 * before the fill it held only "Select One", and the sidebar offered nothing
 * to choose from.
 */
async function rereadEmptyLists(decisions) {
  const empty = decisions.filter(d => (d.action === ASK || d.action === PROFILE)
    && d.kind === 'combobox' && d.row && d.row.el && d.row.el.isConnected
    // Opening a SuccessFactors row's empty picklist flags it "is required" in red.
    && !inRepeatingRow(d.row)
    && !(d.options && d.options.length)).slice(0, MAX_REREADS);
  for (const d of empty) {
    const now = reprobe(d.row);
    if (now && now.filled) continue;
    const labels = await readComboboxOptions(d.row);
    if (labels.length) {
      d.row.options = labels.map(l => ({ value: l, label: l }));
      d.options = d.row.options;
      d.optionsAfterSearch = typedInto(d.row);
    }
  }
}

/**
 * The writer typed into this box. Opened now, it lists what that search still
 * holds, not the whole list: the leftover "Indian Institute of Technology
 * Delhi" showed only Jacksonville / James Madison — given to the resume pass as
 * the options to pick one of, a required School could get a stranger's.
 */
function typedInto(row) {
  return !!(row && row.searchTrace && row.searchTrace.length);
}

/** Decide a batch of rows, reading dropdown options and calling the server once. */
async function planFor(rows, ctx, progress) {
  // First pass with no server help. This is what answers a plain identity form
  // offline, and it also tells us which dropdowns are worth opening.
  let decisions = decide(rows, ctx, null, state);

  // Read the real options of the dropdowns we still need help with. Only for
  // fields we intend to answer and that are NOT already filled: react-select
  // filters its menu against the current selection, so re-reading a filled
  // field returns fewer options or none — and losing the list is how a correct
  // "I am not a military Veteran" became "I do not wish to answer" on a later
  // pass of the server engine.
  const needOptions = decisions.filter(d =>
    (d.action === ASK || d.action === PROFILE)
    && (d.kind === 'combobox' || (d.kind === 'select' && !d.options.length))
    && !d.row.filled).slice(0, MAX_DROPDOWNS_TO_OPEN);

  if (needOptions.length) {
    progress('reading', { total: needOptions.length });
    await clock.time('read_options', async () => {
      for (const d of needOptions) {
        const labels = await readComboboxOptions(d.row);
        if (labels.length) {
          d.row.options = labels.map(l => ({ value: l, label: l }));
          d.options = d.row.options;
        }
      }
    });
    // Re-decide: a stored answer that had nothing to match against may now match.
    decisions = decide(rows, ctx, null, state);
  }

  const toAsk = fieldsForServer(decisions);
  if (!toAsk.length) return { decisions, server: null };

  // Started here, awaited by fillInTwoWaves only after the local answers are in.
  return { decisions, server: askServer(rows, ctx, decisions, toAsk) };
}

/** The /plan request. Resolves to the full re-decided list, never rejects. */
async function askServer(rows, ctx, decisions, toAsk) {
  const res = await send({
    type: 'AF_PLAN',
    payload: {
      url: globalThis.location.href,
      host: globalThis.location.hostname,
      ats: (findForm() || {}).ats || 'generic',
      jobTitle: (ctx && ctx.jobTitle) || '',
      jobCompany: (ctx && ctx.jobCompany) || '',
      jdExcerpt: String((ctx && ctx.jdExcerpt) || '').slice(0, 2000),
      fields: toAsk,
    },
  });
  if (res.error) {
    // A failed plan is not a failed run: everything the deterministic tier
    // answered has already been decided, and the rest becomes "needs you".
    decisions.forEach(d => { if (d.action === ASK && !d.reason) d.reason = res.error; });
    decisions.serverError = res.error;
    decisions.quotaExhausted = res.code === 'upgrade_required';
    return decisions;
  }
  return decide(rows, ctx, res.data || {}, state);
}

/**
 * Write a plan's answers in two waves.
 *
 * Wave 1 is everything decided locally — the profile, EEO, documents — written
 * immediately, while the /plan request (and its AI calls, which take seconds)
 * is still in flight. Wave 2 is whatever the server answered, written when it
 * arrives. Nothing clashes: wave 2 only ever writes fields wave 1 left alone.
 *
 * The person is looking at the form during wave 1 and may start typing. A field
 * they filled while we waited is theirs, so it is re-read before wave 2 writes.
 */
async function fillInTwoWaves(plan, ctx, progress) {
  const local = plan.decisions;
  progress('filling', { done: 0, total: decisionsToWrite(local).length });
  await clock.time('local_writes', () => writeAll(local, ctx, progress));
  if (!plan.server) return local;

  progress('thinking');
  // Only the part of the request still outstanding after wave 1: that is the
  // time the person actually spends waiting on the server.
  const answered = await clock.time('server_wait', () => plan.server);
  if (stopRequested) return local;
  const wroteLocally = new Set(decisionsToWrite(local));
  const merged = answered.map((d, i) => (wroteLocally.has(local[i]) ? local[i] : d));
  merged.serverError = answered.serverError;
  merged.quotaExhausted = answered.quotaExhausted;

  const wave2 = merged.filter((d, i) => d !== local[i] && decisionsToWrite([d]).length);
  for (const d of wave2) {
    const now = reprobe(d.row);
    if (now && now.filled && !d.row.filled) {
      d.action = SKIP;
      d.reason = 'you filled this while we were writing';
      if (d.key && !state.userEdited.includes(d.key)) state.userEdited.push(d.key);
    }
  }
  await clock.time('server_writes', () => writeAll(wave2, ctx, progress));
  return merged;
}

/** Write a batch of decisions and record what the page did with each. */
async function writeAll(decisions, ctx, progress, isRepair) {
  const todo = isRepair ? decisions : decisionsToWrite(decisions);
  let done = 0;
  for (const d of todo) {
    progress(isRepair ? 'repairing' : 'filling',
             { done, total: todo.length, detail: d.label });
    done++;
    const fieldStart = clock.now();
    if (d.action === DOCUMENT) {
      const result = await attachDocument(d, ctx, progress);
      clock.field({ label: d.label, kind: 'file', ms: clock.now() - fieldStart, outcome: result.ok ? 'ok' : 'failed' });
      d.outcome = result.ok ? 'ok' : 'failed';
      d.shown = result.shown || '';
      d.formRead = !!result.formRead;
      if (!result.ok) {
        d.action = ASK;
        d.reason = 'attach this one yourself';
      }
      continue;
    }
    const result = await applyDecision(d);
    clock.field({ label: d.label, kind: d.row && d.row.kind, ms: clock.now() - fieldStart,
                  outcome: result.outcome });
    d.outcome = result.outcome;
    d.shown = result.shown;
    keepListRead(d);
    if (result.ok) {
      if (d.key) state.registry[d.key] = d.value;
    } else if (!isRepair) {
      // Left as-is for the repair sweep; the final action is set below.
    }
  }
  // After the last attempt, a field the page did not accept is the user's.
  if (isRepair) {
    for (const d of todo) {
      if (d.outcome !== 'ok') {
        d.action = ASK;
        d.reason = outcomeReason(d);
        const picklist = d.row && picklistButton(d.row.el);
        if (picklist) {
          // What was typed to search is no answer, though it looks like one:
          // Country of Residence showed "India" while the form said required.
          setText(d.row.el, '');
          // Optional, and nothing on the list fits: nobody's problem.
          if (!d.row.required) {
            d.action = SKIP;
            d.value = '';
            d.reason = 'optional — nothing to choose from on this form';
          }
        }
      }
    }
  }
  return decisions;
}

/**
 * A saved answer the form did not take is no answer here: each such field is
 * decided again as if nothing were saved — the profile, else the person; a
 * required one left empty still gets the resume pass. The repair sweep retried
 * the same saved text instead: Workday's Citizenship Status, a country list,
 * got "(e) … DACA" from a U.S. form twice and stayed empty, while the profile
 * said India (Oct 2026). Replaces the decisions in place.
 */
async function redecideFailedSaved(decisions, ctx, progress) {
  const failed = decisions.filter(d => d.source === 'saved_answer' && d.outcome && d.outcome !== 'ok' && d.row);
  if (!failed.length) return;
  const toWrite = [];
  await sleep(TIMING.settleMs);
  for (const d of failed) {
    // A pick that landed after its check gave up is the saved answer, taken.
    const shapes = [d.value].concat(d.readFirst && d.readFirst.picked ? [d.readFirst.picked] : []);
    if (await settlesTo(d.row, shapes, 0)) {
      d.outcome = 'ok';
      if (d.key) state.registry[d.key] = d.value;
      continue;
    }
    const sig = questionSignature(d.row.label);
    const others = ((ctx && ctx.savedSensitive) || []).filter(s => questionSignature(s.question) !== sig);
    const [fresh] = decide([d.row], Object.assign({}, ctx, { savedSensitive: others }), null, state);
    fresh.redecided = true;
    // Told in the panel, with Forget: the saved answer is kept for the kind of
    // list it was saved on, and was no answer for this one.
    if (d.savedFrom) fresh.setAside = d.savedFrom;
    if (!(fresh.options && fresh.options.length) && d.options && d.options.length) fresh.options = d.options;
    decisions[decisions.indexOf(d)] = fresh;
    if (fresh.action === FILL || fresh.action === SUGGEST) {
      toWrite.push(fresh);
    } else if (picklistButton(d.row.el)) {
      // What was typed to search is no answer, though it looks like one.
      setText(d.row.el, '');
    }
  }
  if (toWrite.length) await writeAll(toWrite, ctx, progress, true);
}

/**
 * A list the writer opened and read (Workday's prompt, unread when planned):
 * its options become the decision's, for the panel's dropdown and for saving
 * an answer with the list it was chosen from. A saved answer the writer picked
 * from it is the one Forget takes.
 */
function keepListRead(d) {
  const rf = d.readFirst;
  if (!rf) return;
  if (rf.labels && rf.labels.length && !(d.options && d.options.length)) {
    d.options = rf.labels.map(l => ({ value: l, label: l }));
  }
  if (rf.variant && d.savedFrom) d.savedFrom = Object.assign({}, d.savedFrom, { options: rf.variant.options });
}

/**
 * Forget the saved answer a panel row was filled from (or that was set aside
 * as no answer for this list) — for that kind of list only. The field keeps
 * what it shows; the next form asks, or the profile answers.
 */
export async function forgetSaved(decision) {
  const from = decision && (decision.savedFrom || decision.setAside);
  if (!from || !from.question) return { ok: false, error: 'There is no saved answer to forget here.' };
  const res = await send({ type: 'AF_FORGET_ANSWER', payload: {
    question: from.question, options: (from.options || []).slice(0, 300) } });
  if (!res || !res.data) {
    const error = res && res.error;
    return { ok: false, error: !error || /context invalidated/i.test(error)
      ? 'The extension was reloaded — refresh this page and try again.' : error };
  }
  decision.savedFrom = null;
  decision.setAside = null;
  decision.forgotten = true;
  decision.reason = "forgotten — this answer won't be used again";
  return { ok: true };
}

function outcomeReason(d) {
  switch (d.outcome) {
    case 'rejected': return `the form rejected "${d.value}"`;
    case 'empty': return 'we could not get this to stick';
    case 'mismatch': return `the form shows "${d.shown}" instead`;
    default: return 'we could not fill this one';
  }
}

// Documents already sent to an upload field during this run, by slot. Workday
// redraws the upload box after taking a file — a new <input type=file>, the
// filename only listed once its server has the file — and the pass that looks
// for fields revealed by an answer saw that redrawn box as a new, empty upload
// and attached the resume a second time. One document goes up once per run;
// "Autofill this page" starts a new run, where the filled-upload check applies.
const attachedThisRun = new Set();

// Which resume this run uploaded, for the panel: { kind: 'tailored' | 'base' | '',
// fallback: why a tailored one wasn't used, when it was wanted }.
let resumeUsed = { kind: '', fallback: '' };

async function attachDocument(decision, ctx, progress) {
  const slot = decision.slot;
  if (slot && attachedThisRun.has(slot)) {
    console.info(`[TailorCV] ${slot} already attached this run — skipping "${decision.label}"`);
    return { ok: true, shown: 'already attached' };
  }
  console.info(`[TailorCV] attaching ${slot || 'a document'} to "${decision.label}"`);
  // ctx.resumeId: the resume tailored for this job, chosen by content.js (the
  // panel's "Apply with tailored resume" switch). Still being tailored when
  // ctx.resumePending: the worker waits for it, and falls back to the base
  // resume if it fails, so an upload is never lost to a failed tailor.
  const tailored = slot === 'resume' && ctx && ctx.resumeId ? String(ctx.resumeId) : '';
  if (tailored && ctx.resumePending && typeof progress === 'function') progress('tailoring', {});
  const res = await send(tailored
    ? { type: 'AF_GET_RESUME_FILE', doc: slot, resumeId: tailored }
    : { type: 'AF_GET_RESUME_FILE', doc: slot });
  if (res.error || !res.data || !res.data.base64) {
    return { ok: false, shown: '' };
  }
  if (slot === 'resume') {
    resumeUsed = { kind: res.data.tailored ? 'tailored' : 'base', fallback: res.data.fallback || '' };
  }
  const { base64, filename, mime } = res.data;
  let file;
  try {
    file = fileFromBase64(base64, filename, mime);
  } catch (e) {
    return { ok: false, shown: '' };
  }

  const target = decision.row.el;
  void ctx;
  // Oracle's import: watched from before the file goes in, so what was already
  // on the page is not taken for the form reading it.
  // Likewise a resume upload the page reads into the form: Phenom rewrote Work
  // Experience and Education a few seconds after we had filled them (Quest
  // Global, Nov 2026).
  const reading = isProfileImport(decision.row) || (decision.slot === 'resume' && formReadsResume(target))
    ? watchResumeReading(target) : null;

  // A drop-target with no file input of its own. There is nothing to write to,
  // so the drop event IS the mechanism — and there is also nothing to read back,
  // so success cannot be verified the way an input's .files can be. Reported as
  // needing the user's eyes rather than as done, because an unverifiable attach
  // claimed as successful is exactly the lie this whole layer avoids.
  if (decision.row.dropOnly) {
    const dropped = dropFile(target, file);
    if (slot && dropped) attachedThisRun.add(slot);
    await sleep(TIMING.settleMs + 120);
    return { ok: false, shown: dropped ? `${file.name} (check it attached)` : '' };
  }

  const set = attachFile(target, file);
  if (slot) attachedThisRun.add(slot);

  // Uppy, Dropzone and FilePond listen for `drop` and never for `change`, so
  // the zone is the fallback — but only when the input write itself failed.
  // An input that took the file and is now empty was EMPTIED BY THE PAGE, which
  // is how Workday says "got it"; dropping the file on the zone as well
  // uploaded the resume twice.
  if (!set) {
    const zone = findDropZone(target);
    if (zone) dropFile(zone, file);
  }
  // Taken when the input still holds it, or when the page shows its name —
  // Workday uploads first, then clears the input and lists the file, so
  // reading the input alone reported a finished upload as a failure.
  const deadline = Date.now() + TIMING.uploadConfirmMs;
  let attached = false;
  await sleep(TIMING.settleMs + 120);
  for (;;) {
    attached = !!(target.files && target.files.length) || hasUploadedFile(target);
    if (attached || Date.now() >= deadline) break;
    await sleep(150);
  }
  const formRead = reading ? await reading.wait() : await waitWhileReadingResume(target);
  // What the page shows is the verdict, however the file got there.
  return { ok: attached, shown: attached ? file.name : '', formRead };
}

/**
 * SuccessFactors' Resume and Cover Letter boxes: opened, given the file, and
 * checked on the page itself. A box already holding a file is left alone — it may
 * be tailored for this job. Decided by the same rules as any other upload, so a
 * cover letter the person has none of is theirs to attach.
 */
async function attachSfDocuments(ctx, progress) {
  const out = [];
  for (const box of attachmentBoxes()) {
    if (boxHasFile(box.field)) continue;
    const row = {
      key: `sf-document-${box.slot}`, el: box.field, members: [], kind: 'file', label: box.label, ident: box.label,
      value: '', filled: false, invalid: false, required: box.required, options: [], readable: true,
      documentSlot: box.slot, hints: {},
    };
    const [d] = decide([row], ctx, null, state);
    out.push(d);
    if (d.action !== DOCUMENT) continue;
    progress('filling', { detail: box.label });
    const input = await openUploadInput(box.field);
    let ok = false;
    if (input) {
      row.el = input;
      await writeAll([d], ctx, progress);
      // The input takes any file; only the page says the upload worked. Longer
      // than an input's check: this waits on the upload to its server.
      ok = d.outcome === 'ok' && await waitForUpload(box.field, TIMING.uploadConfirmMs * 5);
    }
    // The box stays the field: the input goes with the menu.
    row.el = box.field;
    if (!ok) {
      d.action = ASK;
      d.outcome = 'failed';
      d.reason = 'attach this one yourself';
    }
  }
  return out;
}

/**
 * Some ATSs read an uploaded resume and pre-fill the form from it. Oracle's
 * "Import your profile" upload does, and disables itself while it reads
 * (`disable: isResumeParsingInProgress` in its markup). Confirmed on JPMC:
 * uploading the resume by hand filled name, country and state, and cleared a
 * Title picked before it. The run reads the form only after this returns, so
 * what the import filled is left alone and only the gaps are filled.
 * An upload that never disables itself costs a 300 ms look. Returns whether
 * the form read the resume.
 */
async function waitWhileReadingResume(input) {
  await sleep(TIMING.resumeParseStartMs);
  if (!input || !input.isConnected || !input.disabled) return false;
  console.info('[TailorCV] the form is reading the resume — waiting for it to finish before filling on');
  const deadline = Date.now() + TIMING.resumeParseMaxMs;
  while (input.isConnected && input.disabled && Date.now() < deadline) await sleep(250);
  await sleep(TIMING.settleMs + 300);    // let it write what it read
  return true;
}

/**
 * Oracle's "Import your profile" reads the resume only once its server has the
 * file — seconds after the attach. One look at 300 ms never saw it begin: the
 * page was filled while it read, and the import then wrote over Country code
 * and more as the run ended (Oct 2026). So, from before the file goes in, watch
 * for up to resumeParseDetectMs for any sign of the reading:
 *  - the upload, or a button beside it, disabled;
 *  - a busy marker, spinner or progress bar beside it;
 *  - the form's fields changing — nothing else is filling them yet, since
 *    documents go first.
 * Once seen, wait for those signs to clear and the fields to stand still for
 * resumeParseQuietMs (all within resumeParseMaxMs). `wait()` resolves with
 * whether the form read the resume.
 */
function watchResumeReading(input) {
  const doc = (input && input.ownerDocument) || globalThis.document;
  const block = (input && input.closest && input.closest('.apply-flow-profile-import'))
    || ancestor(input, 3);
  const root = (input && input.closest && input.closest('form')) || doc.body;
  // What already shows before the file goes in is no sign of reading.
  const before = new Set(readingSigns(input, block));
  const values = fieldSnapshot(root);
  const signNow = () => readingSigns(input, block).some(el => !before.has(el));
  return {
    async wait() {
      const start = Date.now();
      let seen = '';
      while (Date.now() - start < TIMING.resumeParseDetectMs) {
        if (signNow()) { seen = 'it shows it is busy'; break; }
        if (fieldSnapshot(root) !== values) { seen = 'its fields are changing'; break; }
        await sleep(150);
      }
      if (!seen) {
        console.info(`[TailorCV] no sign of the form reading the resume in ${Date.now() - start} ms — filling on`);
        return false;
      }
      console.info(`[TailorCV] the form is reading the resume (${seen}, after ${Date.now() - start} ms) — `
        + 'waiting for it to finish before filling on');
      const deadline = start + TIMING.resumeParseMaxMs;
      while (signNow() && Date.now() < deadline) await sleep(250);
      // Then until what it writes stands still.
      let last = fieldSnapshot(root);
      let stillSince = Date.now();
      while (Date.now() < deadline && Date.now() - stillSince < TIMING.resumeParseQuietMs) {
        await sleep(150);
        const now = fieldSnapshot(root);
        if (now !== last) { last = now; stillSince = Date.now(); }
      }
      console.info(`[TailorCV] the form finished reading the resume after ${Date.now() - start} ms`);
      return true;
    },
  };
}

// "This will auto-fill the fields below" (Keka), "we'll parse your resume".
const AUTOFILL_HINT_RE = /\bauto-?\s?fill|\bpre-?\s?fill|\bpars(e|es|ing)\b|\bpopulate/i;

/**
 * Does this page read an uploaded resume into its own fields? Phenom's apply
 * page (its "Upload Resume" button beside a hidden input) always does; others
 * say so beside the upload. Only these pay the wait for the reading to show.
 */
function formReadsResume(input) {
  if (!input) return false;
  try {
    if (input.closest('.resume-upload-wrapper')) return true;
    const doc = input.ownerDocument || globalThis.document;
    if (doc.querySelector('[atm-id="resume-button"]')) return true;
  } catch (e) { /* fall through */ }
  const near = ancestor(input, 4);
  return !!near && AUTOFILL_HINT_RE.test(String(near.textContent || '').slice(0, 2000));
}

function ancestor(el, levels) {
  let node = el;
  for (let i = 0; i < levels && node && node.parentElement; i++) node = node.parentElement;
  return node || null;
}

const BUSY_SELECTOR = '[aria-busy="true"], [role="progressbar"], [class*="spinner" i], [class*="loading" i], '
  + '[class*="progress" i], button[disabled], input[disabled]';

/** Elements that say the upload is being read: the upload disabled, or a busy
 *  marker / spinner / disabled button beside it, as drawn now. */
function readingSigns(input, block) {
  const out = [];
  if (input && input.isConnected && input.disabled) out.push(input);
  // Oracle binds each section's aria-hidden to isProfileImportLoading: it says
  // outright that the import is running, wherever the upload itself sits.
  const doc = (input && input.ownerDocument) || globalThis.document;
  const reading = doc.querySelector('apply-flow-section[aria-hidden="true"]');
  if (reading) out.push(reading);
  if (!block || !block.isConnected) return out;
  for (const el of block.querySelectorAll(BUSY_SELECTOR)) {
    if (el !== input && drawn(el)) out.push(el);
  }
  if (block.getAttribute && block.getAttribute('aria-busy') === 'true') out.push(block);
  return out;
}

function drawn(el) {
  if (el.closest('[hidden]')) return false;
  try {
    const style = (el.ownerDocument.defaultView || globalThis).getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  } catch (e) {
    return true;
  }
}

/** Every field's value on the form (and which pills are chosen), as one string. */
function fieldSnapshot(root) {
  if (!root) return '';
  const parts = [];
  for (const el of root.querySelectorAll('input, select, textarea')) {
    const type = (el.type || '').toLowerCase();
    if (type === 'file' || type === 'hidden' || isOwnUi(el)) continue;
    parts.push(type === 'checkbox' || type === 'radio' ? (el.checked ? '1' : '0') : String(el.value || ''));
  }
  for (const el of root.querySelectorAll('[aria-checked="true"], [aria-selected="true"]')) {
    if (!isOwnUi(el)) parts.push((el.textContent || '').trim());
  }
  return parts.join('\u0001');
}

// ── answering a field from the sidebar ───────────────────────

/**
 * Write an answer the user typed into the panel, and optionally remember it.
 *
 * Remembering is opt-in per answer and defaults off for anything sensitive —
 * those belong in their profile as one deliberate answer, not captured from
 * whatever they typed into one employer's form.
 */
export async function answerField(decision, value, remember) {
  decision.value = String(value == null ? '' : value);
  // The person's own choice, as chosen. The planner's shapes of the PROFILE's
  // answer must not re-pick it: the writer re-chose from the open list by the
  // stored LGBTQ+ "No", found nothing, and "Heterosexual/Straight" — picked
  // in the sidebar — never went in (DoorDash, Oct 2026). Still read the whole
  // list first where the planner did: EEO lists filter by substring as you type.
  if (decision.readFirst) decision.readFirst = { key: '', stored: decision.value };
  decision.candidates = [];
  decision.place = null;   // their own pick may be another city
  decision.drill = null;
  decision.hierarchy = null;
  const result = await applyDecision(decision);
  decision.outcome = result.outcome;
  decision.shown = result.shown;
  if (result.ok) {
    decision.action = FILL;
    decision.source = 'you';
    decision.confidence = 1;
    decision.reason = 'you answered this';
    if (decision.key) {
      state.registry[decision.key] = decision.value;
      state.answeredByUser[decision.key] = decision.value;
      if (!state.userEdited.includes(decision.key)) state.userEdited.push(decision.key);
    }
    await saveState();
  } else {
    decision.reason = outcomeReason(decision);
  }

  if (remember && result.ok
      && storable(decision.label, decision.sensitive, decision.employer)
      && !isNeverFill(decision.label) && !looksSecret(decision.value)) {
    const res = await send({ type: 'AF_SAVE_ANSWERS', payload: { answers: [
      { question: decision.label, answer: decision.value, options: optionLabels(decision),
        profile_key: decision.profileKey || '' },
    ] } });
    const filled = (res && res.data && res.data.profile_filled) || [];
    if (decision.profileKey && filled.includes(decision.profileKey)) {
      decision.reason = 'you answered this · saved to your profile';
      await saveState();
    }
  }
  return result;
}

// The options an answer was chosen from: it is kept as that kind of list's
// answer (UserApplyQA.variants), and reused only on the same kind.
function optionLabels(d) {
  const options = (d.options && d.options.length) ? d.options : ((d.row && d.row.options) || []);
  return options.map(o => (typeof o === 'string' ? o : (o && o.label) || '')).filter(Boolean).slice(0, 300);
}

/** Save answers the user has already typed into the page themselves. */
export async function rememberAnswers(items) {
  const answers = (items || [])
    .filter(i => i && i.question && i.answer)
    .map(i => ({ question: i.question, answer: i.answer, options: i.options || [],
                 profile_key: i.profile_key || '' }))
    .slice(0, 25);
  if (!answers.length) return { saved: 0 };
  const res = await send({ type: 'AF_SAVE_ANSWERS', payload: { answers } });
  if (res && res.data) return res.data;
  // No response at all means the message never reached the background worker
  // (an extension reload orphans this page's script) — not a server refusal.
  const reloaded = 'The extension was reloaded — refresh this page and try again.';
  const error = res && res.error;
  return { saved: 0, error: !error || /context invalidated/i.test(error) ? reloaded : error };
}

export { FILL, SUGGEST, ASK, PROFILE, DOCUMENT, SKIP };
