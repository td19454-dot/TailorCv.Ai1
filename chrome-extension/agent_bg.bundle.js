(() => {
  // src/agent/policy.js
  var MAX_STEPS = 30;
  var MAX_RUN_MS = 20 * 60 * 1e3;
  var MAX_NO_PROGRESS = 2;
  var MAX_FILLS_PER_STEP = 2;
  var MAX_STEPS_KEPT = 40;
  var MSG = {
    done: "Reached the review page. Check everything, then click Submit yourself.",
    easyApply: "This job uses LinkedIn Easy Apply. The agent only handles applications on the company\u2019s own site \u2014 fill this one on LinkedIn.",
    typePassword: "Type a password for your new account (in both boxes if asked), then press Continue \u2014 the agent creates the account.",
    signIn: "Sign in on this page, then press Continue.",
    signInOrCreate: "Sign in here if you already have an account. No account yet? Press Continue and I\u2019ll create one.",
    code: "Enter the verification code you were sent, then press Continue.",
    steps: `Stopped after ${MAX_STEPS} steps \u2014 check where the application is, then press Continue.`,
    time: "This application has been running for 20 minutes \u2014 check where it is, then press Continue.",
    stuck: "The page didn\u2019t change after the last clicks. Move it on by hand, then press Continue.",
    repeat: "The agent was about to repeat a click that didn\u2019t help. Move the page on by hand, then press Continue.",
    unsure: "The agent wasn\u2019t sure what to do on this page. Move it on by hand, then press Continue.",
    noForm: "The agent expected a form here and found none. Move the page on by hand, then press Continue.",
    notFilled: "This page would send an application, but the agent hasn\u2019t filled one yet. Check the page, then press Continue.",
    notApplication: "The agent wasn\u2019t sure which form on this page is the application. Fill it by hand, then press Continue.",
    loading: "This page is still loading. The agent will carry on when it appears \u2014 or press Continue."
  };
  var MIN_READABLE_TEXT = 200;
  var CHROME_REGIONS = ["header", "nav", "footer"];
  function readable(snap) {
    if (!snap) return false;
    const flags = snap.flags || {};
    if (flags.password || flags.codeInput || flags.easyApplyOnly || flags.atsFinal) return true;
    if (snap.forms && snap.forms.length || snap.form && snap.form.present) return true;
    const elements = snap.elements || [];
    if (elements.some((e) => e.apply && !e.forbidden)) return true;
    return String(snap.text || "").length >= MIN_READABLE_TEXT && elements.some((e) => !CHROME_REGIONS.includes(e.region));
  }
  function newRun({ tabId, job, now }) {
    return {
      v: 1,
      tabId,
      status: "running",
      // running | filling | paused | done | stopped
      message: "",
      blockers: [],
      pauseSource: "",
      // 'fill' when the form's own results view shows the pause
      pauseKind: "",
      // 'loading': the run resumes by itself once the page draws
      pausedAt: 0,
      job: job || {},
      startedAt: now,
      stepCount: 0,
      steps: [],
      filled: {},
      // formKey -> fills
      filledPages: 0,
      // application pages filled so far: "done" needs one
      profilePages: 0,
      // sign-up / profile pages filled: never count towards "done"
      clicked: {},
      // clickKey -> 1
      noProgress: 0,
      gateClearedFp: "",
      fillPurpose: "",
      // what the fill under way is: application | profile | account
      pending: null,
      // { kind: 'click', fp, label, at, expectTab } | { kind: 'fill', key, at }
      pages: []
      // each filled page's answers, for the finished screen (keepPage)
    };
  }
  function urlNoHash(url) {
    return String(url || "").split("#")[0];
  }
  function hash(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = (h << 5) + h + s.charCodeAt(i) | 0;
    return (h >>> 0).toString(36);
  }
  function fingerprint(snap) {
    const els = (snap && snap.elements || []).slice(0, 15).map((e) => e.text || e.aria).join("/");
    return hash(`${urlNoHash(snap && snap.url)}|${snap && snap.step || ""}|${els}`);
  }
  function pageChanged(a, b) {
    if (!a || !b) return false;
    if (fingerprint(a) !== fingerprint(b)) return true;
    if ((a.headings || []).join("|") !== (b.headings || []).join("|")) return true;
    const forms = (s) => (s.forms || []).map((f) => `${f.id}:${f.fieldCount || 0}`).join("|");
    return forms(a) !== forms(b);
  }
  function stepKey(snap) {
    let path = "";
    try {
      const u = new URL(snap.url);
      path = u.origin + u.pathname;
    } catch (_) {
      path = urlNoHash(snap && snap.url);
    }
    return `${path}#${snap && snap.step || ""}`;
  }
  function formKey(snap, formId) {
    return `${stepKey(snap)}|${formId || ""}`;
  }
  function clickKey(fp, el) {
    return `${fp}|${el && (el.text || el.aria) || ""}`;
  }
  function record(run, kind, label, detail, now) {
    run.steps.push({ at: now || 0, kind, label: String(label || "").slice(0, 160), detail: String(detail || "").slice(0, 200) });
    if (run.steps.length > MAX_STEPS_KEPT) run.steps.splice(0, run.steps.length - MAX_STEPS_KEPT);
  }
  var pause = (message) => ({ type: "pause", message });
  function knownForm(snap) {
    if (!(snap && snap.form && snap.form.certain)) return null;
    return (snap && snap.forms || []).find((f) => f.pipeline) || null;
  }
  function reachedEnd(run) {
    return run.filledPages > 0 ? { type: "done", message: MSG.done } : pause(MSG.notFilled);
  }
  function decide(run, snap, now) {
    if (run.stepCount >= MAX_STEPS) return pause(MSG.steps);
    if (now - run.startedAt > MAX_RUN_MS) return pause(MSG.time);
    const flags = snap && snap.flags || {};
    if (flags.easyApplyOnly) return pause(MSG.easyApply);
    const known = knownForm(snap);
    if (known) {
      const key2 = formKey(snap, known.id);
      if (!run.filled[key2]) return { type: "fill", key: key2, formId: known.id, label: known.heading || "", purpose: "application" };
    }
    if (flags.atsFinal) return { type: "done", message: MSG.done };
    if (flags.codeInput && run.gateClearedFp !== fingerprint(snap)) return pause(MSG.code);
    return { type: "ask_model" };
  }
  var FILLABLE = ["application", "profile", "account"];
  var FINISH_PURPOSES = ["profile", "account"];
  var NOT_FINISH_PAGES = ["application_form", "review", "confirmation"];
  var APPLICATION_WORDS = /\b(application|apply)\b/i;
  function finishAllowed(el, snap, resp) {
    const forms = resp && resp.forms || {};
    if (!el || el.forbidden !== "submit" || el.disabled || !el.form) return false;
    if (!FINISH_PURPOSES.includes(forms[el.form])) return false;
    if (NOT_FINISH_PAGES.includes(resp && resp.page)) return false;
    if (APPLICATION_WORDS.test(`${el.text || ""} ${el.aria || ""}`)) return false;
    return String(snap && snap.form && snap.form.ats || "generic").toLowerCase() === "generic";
  }
  function passwordPause(el, snap, resp) {
    if (!el.form || el.tag === "a") return null;
    const purpose = (resp && resp.forms || {})[el.form];
    if (purpose !== "account" && purpose !== "sign_in") return null;
    const form = (snap && snap.forms || []).find((f) => f.id === el.form);
    if (!form || !form.passwordEmpty) return null;
    return pause(purpose === "account" ? MSG.typePassword : MSG.signIn);
  }
  var CREATE_ACCOUNT_RE = /\b(create\s+(an\s+|your\s+|a\s+new\s+|new\s+)?(account|profile)|register|sign\s*-?\s*up|new\s+(user|candidate)|join\s+now)\b/i;
  function signInFirst(run, el, snap, resp) {
    if (!CREATE_ACCOUNT_RE.test(`${el.text || ""} ${el.aria || ""}`)) return null;
    const purposes = Object.values(resp && resp.forms || {});
    if (!purposes.includes("sign_in")) return null;
    if (run && run.gateClearedFp && run.gateClearedFp === fingerprint(snap)) return null;
    return pause(MSG.signInOrCreate);
  }
  function fromModel(run, snap, resp) {
    const r = resp || {};
    const reason = String(r.reason || "").slice(0, 200);
    if (r.confidence === "low" && r.action !== "wait_for_user") return pause(reason || MSG.unsure);
    if (r.action === "click") {
      const el = (snap && snap.elements || []).find((e) => e.id === r.id);
      if (!el) return pause(MSG.unsure);
      const finish = finishAllowed(el, snap, r);
      if (!finish && (el.forbidden === "submit" || el.forbidden === "form_submit")) return reachedEnd(run);
      if (el.forbidden && !finish || el.disabled) return pause(MSG.unsure);
      const waitForPassword = passwordPause(el, snap, r);
      if (waitForPassword) return waitForPassword;
      const askFirst = signInFirst(run, el, snap, r);
      if (askFirst) return askFirst;
      if (run.clicked[clickKey(fingerprint(snap), el)]) return pause(MSG.repeat);
      const move = { type: "click", id: el.id, label: el.text || el.aria, reason };
      if (finish) move.finishForm = el.form;
      return move;
    }
    if (r.action === "fill_form") {
      const form = (snap && snap.forms || []).find((f) => f.id === r.form);
      if (!form) return pause(MSG.noForm);
      const purpose = r.forms && r.forms[form.id];
      if (!FILLABLE.includes(purpose)) return pause(MSG.notApplication);
      const key2 = formKey(snap, form.id);
      if ((run.filled[key2] || 0) >= MAX_FILLS_PER_STEP) return pause(reason || MSG.unsure);
      return { type: "fill", key: key2, formId: form.id, label: form.heading || "", reason, purpose };
    }
    if (r.action === "done") return reachedEnd(run);
    if (r.action === "wait_for_user") return pause(reason || MSG.unsure);
    return pause(MSG.unsure);
  }
  function noteClickOutcome(run, snap) {
    const p = run.pending;
    if (!p || p.kind !== "click") return "moved";
    const fp = fingerprint(snap);
    if (fp !== p.fp) {
      run.noProgress = 0;
      return "moved";
    }
    run.noProgress += 1;
    return run.noProgress >= MAX_NO_PROGRESS ? "stuck" : "same";
  }
  var MAX_PAGES_KEPT = 20;
  var MAX_ROWS_KEPT = 150;
  function keepPage(run, page, purpose, now) {
    if (!run || !page || purpose === "account") return false;
    const key2 = String(page.key || "");
    const rows = Array.isArray(page.rows) ? page.rows.slice(0, MAX_ROWS_KEPT) : [];
    if (!key2 || !rows.length) return false;
    if (!Array.isArray(run.pages)) run.pages = [];
    const record2 = { key: key2, title: String(page.title || "").slice(0, 80), purpose: purpose || "application", rows, at: now || 0 };
    const at = run.pages.findIndex((p) => p.key === key2);
    if (at >= 0) run.pages[at] = record2;
    else run.pages.push(record2);
    if (run.pages.length > MAX_PAGES_KEPT) run.pages.splice(0, run.pages.length - MAX_PAGES_KEPT);
    return true;
  }
  function publicView(run) {
    if (!run) return null;
    return {
      status: run.status,
      message: run.message,
      blockers: run.blockers || [],
      pauseSource: run.pauseSource || "",
      job: {
        role: run.job && run.job.role || "",
        company: run.job && run.job.company || "",
        url: run.job && run.job.url || ""
      },
      steps: run.steps.slice(-12),
      stepCount: run.stepCount,
      // Every page's answers, only once it is done: renders mid-run stay small.
      pages: run.status === "done" ? run.pages || [] : []
    };
  }
  function historyFor(run) {
    return run.steps.slice(-8).map((s) => ({ kind: s.kind, label: s.label, detail: s.detail }));
  }

  // src/agent/access.js
  var DOMAINS = [
    "thetailorcv.com",
    // Job boards (content.js ADAPTERS)
    "linkedin.com",
    "indeed.com",
    "naukri.com",
    "glassdoor.com",
    "glassdoor.co.in",
    "glassdoor.co.uk",
    "ziprecruiter.com",
    "monster.com",
    "simplyhired.com",
    "dice.com",
    "wellfound.com",
    "angel.co",
    // Application systems (discover.js detectAts) and their posting APIs (jobsource.js)
    "greenhouse.io",
    "lever.co",
    "ashbyhq.com",
    "myworkdayjobs.com",
    "myworkdaysite.com",
    "workday.com",
    "smartrecruiters.com",
    "workable.com",
    "icims.com",
    "jobvite.com",
    "bamboohr.com",
    "taleo.net",
    "successfactors.com",
    "successfactors.eu",
    "sapsf.com",
    "sapsf.eu",
    "oraclecloud.com"
  ];
  var HOST_MATCHES = DOMAINS.map((d) => `https://*.${d}/*`);
  var JOB_WORDS = ["job", "career", "opening", "position", "vacanc", "posting", "apply", "recruit", "talent"];
  var JOB_URL_MATCHES = JOB_WORDS.map((w) => `https://*/*${w}*`);
  var BROAD = { origins: ["<all_urls>"] };
  var TOP_FILES = ["env.js", "analytics.bundle.js", "styles.bundle.js", "autofill.bundle.js", "jobsource.js", "content.js"];
  var FRAME_FILES = ["autofill.bundle.js"];
  var JOB_SCRIPT_IDS = ["tcv-job-pages", "tcv-job-frames"];
  function hostOf(url) {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch (_) {
      return "";
    }
  }
  function isListedUrl(url) {
    const host = hostOf(url);
    return !!host && DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  }
  async function hasBroadAccess(chrome2) {
    try {
      return !!await chrome2.permissions.contains(BROAD);
    } catch (_) {
      return false;
    }
  }
  async function injectInto(chrome2, tabId, opts) {
    const o = opts || {};
    if (o.before) await chrome2.scripting.executeScript({ target: { tabId }, func: o.before });
    await chrome2.scripting.executeScript({ target: { tabId, allFrames: true }, files: FRAME_FILES });
    await chrome2.scripting.executeScript({ target: { tabId }, files: TOP_FILES.filter((f) => !FRAME_FILES.includes(f)) });
  }
  async function injectFrame(chrome2, tabId, frameId) {
    await chrome2.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: FRAME_FILES });
  }
  async function syncJobPageScripts(chrome2) {
    if (!chrome2.scripting || !chrome2.scripting.registerContentScripts) return false;
    const has = await hasBroadAccess(chrome2);
    let registered = [];
    try {
      registered = (await chrome2.scripting.getRegisteredContentScripts({ ids: JOB_SCRIPT_IDS })).map((s) => s.id);
    } catch (_) {
      registered = [];
    }
    if (!has) {
      if (registered.length) await chrome2.scripting.unregisterContentScripts({ ids: registered });
      return false;
    }
    if (registered.length === JOB_SCRIPT_IDS.length) return true;
    if (registered.length) await chrome2.scripting.unregisterContentScripts({ ids: registered });
    await chrome2.scripting.registerContentScripts([
      {
        id: "tcv-job-pages",
        matches: JOB_URL_MATCHES,
        excludeMatches: HOST_MATCHES,
        js: TOP_FILES,
        runAt: "document_idle",
        persistAcrossSessions: true
      },
      {
        id: "tcv-job-frames",
        matches: JOB_URL_MATCHES,
        excludeMatches: HOST_MATCHES,
        js: FRAME_FILES,
        allFrames: true,
        runAt: "document_idle",
        persistAcrossSessions: true
      }
    ]);
    return true;
  }

  // src/agent/background.js
  var BASE_URL = self.__TCV_ENV && self.__TCV_ENV.BASE_URL || "https://thetailorcv.com";
  var SETTLE_MS = 900;
  var CLICK_SETTLE_MS = 1500;
  var CLICK_WAIT_MS = 4e3;
  var TAB_WAIT_MS = 6e3;
  var ADOPT_WINDOW_MS = 15e3;
  var PING_TRIES = 24;
  var PING_MS = 500;
  var TIMING = Object.assign({
    READ_MS: 700,
    LOAD_WAIT_MS: 15e3,
    LOADING_RECHECK_MS: 3e3,
    LOADING_WATCH_MS: 2 * 60 * 1e3,
    // After a page's HTML is ready, before the agent loads TailorCV into it:
    // Chrome's own job-page loading runs at document idle, just after.
    INJECT_SETTLE_MS: 600
  }, typeof self !== "undefined" && self.__TCV_AGENT_TIMING || {});
  var RELOOKS = 2;
  var key = (tabId) => `tcv_agent:${tabId}`;
  var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  var marks = /* @__PURE__ */ new Map();
  function mark(tabId, why) {
    if (tabId == null) return;
    marks.set(tabId, Date.now());
    console.info(`[TailorCV agent] \u2500\u2500 ${why} (tab ${tabId}) \u2014 timing from here`);
  }
  function tlog(tabId, msg) {
    const t0 = marks.get(tabId);
    console.info(`[TailorCV agent] ${t0 ? `+${((Date.now() - t0) / 1e3).toFixed(1)}s ` : ""}${msg}`);
  }
  function snapLine(snap) {
    if (!snap) return "no snapshot";
    const f = snap.form || {};
    const form = f.present ? `form: ${f.ats || "?"}${f.framed ? " in a frame" : ""}, ${f.fieldCount || 0} fields, ${f.certain ? "recognised" : "not recognised"}` : "no form yet";
    return `${form}; ${(snap.elements || []).length} controls${snap.busy ? `; busy (${snap.busy})` : ""}`;
  }
  async function load(tabId) {
    if (tabId == null) return null;
    const stored = await chrome.storage.session.get(key(tabId));
    return stored[key(tabId)] || null;
  }
  async function save(run) {
    await chrome.storage.session.set({ [key(run.tabId)]: run });
  }
  async function drop(tabId) {
    await chrome.storage.session.remove(key(tabId));
  }
  function toTab(tabId, msg) {
    return chrome.tabs.sendMessage(tabId, msg, { frameId: 0 });
  }
  async function render(run, override) {
    const view = Object.assign(publicView(run), override || {});
    try {
      await toTab(run.tabId, { type: "AGENT_RENDER", run: view });
    } catch (_) {
    }
  }
  var timers = /* @__PURE__ */ new Map();
  var busy = /* @__PURE__ */ new Set();
  function schedule(tabId, ms) {
    clearTimeout(timers.get(tabId));
    timers.set(tabId, setTimeout(() => {
      timers.delete(tabId);
      advance(tabId).catch((err) => console.warn("[TailorCV agent] step failed \u2014", err && err.message));
    }, ms));
  }
  async function pageReady(tabId) {
    for (let i = 0; i < PING_TRIES; i++) {
      try {
        const res = await toTab(tabId, { type: "AGENT_PING" });
        if (res && res.ok) return res;
      } catch (_) {
      }
      await sleep(PING_MS);
    }
    return null;
  }
  async function snapshotOf(tabId) {
    try {
      const res = await toTab(tabId, { type: "AGENT_SNAPSHOT" });
      return res && res.snapshot ? res.snapshot : null;
    } catch (_) {
      return null;
    }
  }
  async function pauseRun(run, message, extra) {
    run.status = "paused";
    run.message = message;
    run.pending = null;
    run.pauseSource = extra && extra.source || "";
    run.pauseKind = extra && extra.kind || "";
    run.pausedAt = Date.now();
    run.blockers = extra && extra.blockers || [];
    record(run, "pause", message, "", Date.now());
    await save(run);
    await render(run);
  }
  async function finishRun(run, message) {
    run.status = "done";
    run.message = message || MSG.done;
    run.pending = null;
    record(run, "done", "Reached the review page", "", Date.now());
    await save(run);
    await render(run);
  }
  function hostOf2(url) {
    try {
      return new URL(url).host;
    } catch (_) {
      return "";
    }
  }
  async function adopt(run, fromTab, toTabId, url) {
    if (fromTab === toTabId) return;
    const host = hostOf2(url) || "the new tab";
    mark(toTabId, `opened ${host}`);
    await render(run, { status: "moved", message: `Continuing in the ${host} tab.` });
    run.tabId = toTabId;
    run.pending = null;
    run.noProgress = 0;
    record(run, "open", `Opened ${host}`, "", Date.now());
    await drop(fromTab);
    await save(run);
    try {
      await chrome.tabs.update(toTabId, { active: true });
    } catch (_) {
    }
    schedule(toTabId, 3e3);
  }
  async function openInNewTab(run, url) {
    const from = run.tabId;
    let tab;
    try {
      tab = await chrome.tabs.create({ url, openerTabId: from, active: true });
    } catch (e) {
      await pauseRun(run, `Couldn't open ${hostOf2(url) || "the application"} \u2014 open it by hand, then press Continue.`);
      return;
    }
    await adopt(run, from, tab.id, url);
  }
  async function settled(tabId, first) {
    let snap = first;
    let prevFp = null;
    const deadline = Date.now() + TIMING.LOAD_WAIT_MS;
    for (; ; ) {
      const fp = fingerprint(snap);
      if (readable(snap) && fp === prevFp && !snap.busy) {
        tlog(tabId, "page settled (two reads agree)");
        return snap;
      }
      if (Date.now() >= deadline) {
        tlog(tabId, `stopped waiting for the page to settle (${TIMING.LOAD_WAIT_MS / 1e3}s)`);
        return readable(snap) ? snap : null;
      }
      prevFp = fp;
      await sleep(TIMING.READ_MS);
      const fresh = await load(tabId);
      if (!fresh || fresh.status !== "running") return "gone";
      snap = await snapshotOf(tabId) || snap;
      tlog(tabId, `read \u2014 ${snapLine(snap)}${fingerprint(snap) === fp ? "" : " (changed since the last read)"}`);
    }
  }
  async function resumeIfDrawn(run) {
    const snap = await snapshotOf(run.tabId);
    if (snap && readable(snap)) {
      run.status = "running";
      run.pauseKind = "";
      run.message = "";
      record(run, "note", "The page finished loading", "", Date.now());
      await save(run);
      await render(run);
      return true;
    }
    if (Date.now() - (run.pausedAt || 0) < TIMING.LOADING_WATCH_MS) schedule(run.tabId, TIMING.LOADING_RECHECK_MS);
    return false;
  }
  async function advance(tabId) {
    if (busy.has(tabId)) {
      schedule(tabId, 700);
      return;
    }
    busy.add(tabId);
    try {
      let run = await load(tabId);
      if (!run) return;
      if (run.status === "paused" && run.pauseKind === "loading" && !await resumeIfDrawn(run)) return;
      if (run.status !== "running") return;
      tlog(tabId, "step starts");
      if (!await pageReady(tabId)) {
        await pauseRun(run, "This page didn\u2019t load TailorCV. Reload it, then press Continue.");
        return;
      }
      let snap = await snapshotOf(tabId);
      tlog(tabId, `first read \u2014 ${snapLine(snap)}`);
      if (!snap) {
        await pauseRun(run, MSG.unsure);
        return;
      }
      const afterClick = !!(run.pending && run.pending.kind === "click");
      const expectTab = afterClick && !!run.pending.expectTab;
      if (afterClick) {
        const deadline = Date.now() + (expectTab ? TAB_WAIT_MS : CLICK_WAIT_MS);
        while ((expectTab || fingerprint(snap) === run.pending.fp) && Date.now() < deadline) {
          await sleep(700);
          const fresh = await load(tabId);
          if (!fresh || fresh.status !== "running") return;
          snap = await snapshotOf(tabId) || snap;
        }
        tlog(tabId, `click wait over \u2014 the page ${fingerprint(snap) === run.pending.fp ? "looks unchanged" : "changed"}`);
      }
      const drawn = await settled(tabId, snap);
      if (drawn === "gone") return;
      if (afterClick) {
        run = await load(tabId) || run;
        if (!run.pending) return;
        const judged = drawn || snap;
        const label = run.pending.label;
        if (expectTab) run.clicked[clickKey(fingerprint(judged), { text: label })] = 1;
        const outcome = noteClickOutcome(run, judged);
        run.pending = null;
        if (outcome === "stuck") {
          await pauseRun(run, MSG.stuck);
          return;
        }
        if (outcome === "same") record(run, "note", `Nothing changed after \u201C${label}\u201D`, "", Date.now());
      }
      if (!drawn) {
        await pauseRun(run, MSG.loading, { kind: "loading" });
        schedule(tabId, TIMING.LOADING_RECHECK_MS);
        return;
      }
      snap = drawn;
      if (run.clearGate) {
        run.gateClearedFp = fingerprint(snap);
        run.clearGate = false;
      }
      let move = decide(run, snap, Date.now());
      if (move.type !== "ask_model") tlog(tabId, `decided in code, no AI call: ${move.type}`);
      for (let look = 0; move.type === "ask_model"; look++) {
        await render(run, { message: "Reading the page\u2026" });
        tlog(tabId, "asking the AI\u2026");
        const askedAt = Date.now();
        const res = await askModel(run, snap);
        move = res.error ? { type: "pause", message: res.error } : fromModel(run, snap, res.data);
        tlog(tabId, `AI answered in ${((Date.now() - askedAt) / 1e3).toFixed(1)}s: ${move.type}`);
        if (res.error || move.type !== "pause" || look >= RELOOKS) break;
        const now = await load(tabId);
        if (!now || now.status !== "running") return;
        const fresh = await snapshotOf(tabId);
        if (!fresh || !pageChanged(snap, fresh)) break;
        const redrawn = await settled(tabId, fresh);
        if (redrawn === "gone") return;
        if (!redrawn) break;
        snap = redrawn;
        record(run, "note", "The page changed while it was being read \u2014 looking again", "", Date.now());
        move = decide(run, snap, Date.now());
      }
      await execute(run, snap, move);
    } finally {
      busy.delete(tabId);
    }
  }
  var FILLING = {
    application: "Filling the application form",
    profile: "Filling the profile",
    account: "Filling the sign-up form"
  };
  var FILLED = { application: "Filled this page", profile: "Filled the profile", account: "Filled the sign-up form" };
  async function execute(run, snap, move) {
    const now = Date.now();
    if (move.type === "pause") {
      await pauseRun(run, move.message);
      return;
    }
    if (move.type === "done") {
      await finishRun(run, move.message);
      return;
    }
    if (move.type === "fill") {
      run.stepCount += 1;
      run.filled[move.key] = (run.filled[move.key] || 0) + 1;
      run.status = "filling";
      run.fillPurpose = move.purpose || "application";
      run.pending = { kind: "fill", key: move.key, at: now };
      record(
        run,
        "fill",
        move.label ? `Filling \u201C${move.label}\u201D` : FILLING[run.fillPurpose] || FILLING.application,
        move.reason || "",
        now
      );
      await save(run);
      await render(run);
      let res = null;
      try {
        res = await toTab(run.tabId, { type: "AGENT_FILL", formId: move.formId || "" });
      } catch (_) {
        res = null;
      }
      if (!res || !res.started) {
        run.status = "running";
        await pauseRun(run, res && res.error || "Couldn\u2019t start filling this page. Fill it by hand, then press Continue.");
      }
      return;
    }
    if (move.type === "click") {
      run.stepCount += 1;
      const fp = fingerprint(snap);
      run.clicked[clickKey(fp, { text: move.label })] = 1;
      let res = null;
      try {
        res = await toTab(run.tabId, { type: "AGENT_CLICK", id: move.id, finishForm: move.finishForm || "" });
      } catch (_) {
        res = null;
      }
      if (!res || !res.ok) {
        if (res && (res.refused === "submit" || res.refused === "form_submit")) {
          const end = reachedEnd(run);
          if (end.type === "done") await finishRun(run);
          else await pauseRun(run, end.message);
          return;
        }
        if (res && res.error === "stale" && !run.staleRetry) {
          run.staleRetry = true;
          await save(run);
          schedule(run.tabId, 300);
          return;
        }
        await pauseRun(run, res && res.refused ? `The agent won\u2019t click \u201C${res.label || move.label}\u201D. Carry on by hand, then press Continue.` : MSG.unsure);
        return;
      }
      run.staleRetry = false;
      if (res.href) {
        record(run, "click", res.label || move.label, move.reason, now);
        await save(run);
        await openInNewTab(run, res.href);
        return;
      }
      record(run, "click", res.label || move.label, move.reason, now);
      run.pending = { kind: "click", fp, label: res.label || move.label, at: now, expectTab: false };
      await save(run);
      await render(run);
      mark(run.tabId, `clicked \u201C${res.label || move.label}\u201D`);
      schedule(run.tabId, CLICK_SETTLE_MS);
    }
  }
  function elementForServer(e) {
    return {
      id: e.id,
      tag: e.tag,
      text: e.text,
      aria: e.aria || "",
      hrefHost: e.hrefHost || "",
      external: !!e.external,
      region: e.region || "",
      inForm: !!e.inForm,
      inModal: !!e.inModal,
      disabled: !!e.disabled,
      forbidden: e.forbidden || "",
      apply: !!e.apply,
      form: e.form || ""
    };
  }
  function formForServer(f) {
    return {
      id: f.id,
      region: f.region || "",
      heading: f.heading || "",
      text: f.text || "",
      fields: (f.fields || []).slice(0, 12).map((x) => ({
        label: x.label || "",
        type: x.type || "",
        required: !!x.required,
        filled: typeof x.filled === "boolean" ? x.filled : null
      })),
      fieldCount: f.fieldCount || 0,
      buttons: (f.buttons || []).slice(0, 6),
      // Unknown (an embedded frame's form) is null, never 0: "nothing left" would be a guess.
      requiredEmpty: typeof f.requiredEmpty === "number" ? f.requiredEmpty : null,
      hasFile: !!f.hasFile,
      hasEmail: !!f.hasEmail,
      hasPassword: !!f.hasPassword,
      passwordEmpty: !!f.passwordEmpty,
      framed: !!f.framed,
      pipeline: !!f.pipeline
    };
  }
  async function askModel(run, snap) {
    const job = run.job || {};
    const payload = {
      jobTitle: String(job.role || "").slice(0, 300),
      jobCompany: String(job.company || "").slice(0, 300),
      jdExcerpt: String(job.jd || "").slice(0, 2e3),
      url: String(snap.url || "").slice(0, 2e3),
      title: snap.title || "",
      headings: (snap.headings || []).slice(0, 12),
      text: String(snap.text || "").slice(0, 4e3),
      elements: (snap.elements || []).slice(0, 120).map(elementForServer),
      forms: (snap.forms || []).slice(0, 10).map(formForServer),
      filledPages: run.filledPages || 0,
      form: snap.form || { present: false },
      flags: snap.flags || {},
      history: historyFor(run)
    };
    let res;
    try {
      res = await fetch(`${BASE_URL}/api/extension/agent/step`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    } catch (_) {
      return { error: "The agent couldn\u2019t reach TailorCV. Press Continue to try again." };
    }
    if (res.status === 401) return { error: "Log in to TailorCV (open the panel), then press Continue." };
    if (res.status === 402) return { error: "You've used your free autofills. Upgrade to Pro at thetailorcv.com to keep going." };
    if (res.status === 429) return { error: "Too many steps in a short time. Wait a minute, then press Continue." };
    if (!res.ok) return { error: "The agent couldn\u2019t work out this page. Move it on by hand, then press Continue." };
    try {
      return { data: await res.json() };
    } catch (_) {
      return { error: MSG.unsure };
    }
  }
  async function handleMessage(msg, sender) {
    if (msg.type === "AGENT_GRANTED") return onGranted(Number(msg.tabId), !!msg.granted);
    const tabId = sender && sender.tab && sender.tab.id;
    if (tabId == null) return { error: "no_tab" };
    const now = Date.now();
    if (msg.type === "AGENT_ACCESS") {
      if (await hasBroadAccess(chrome)) return { data: { granted: true } };
      await openGrantWindow(tabId);
      return { data: { granted: false, asked: true } };
    }
    if (msg.type === "AGENT_ACCESS_STATE") return { data: { granted: await hasBroadAccess(chrome) } };
    if (msg.type === "AGENT_ACCESS_REMOVE") {
      try {
        await chrome.permissions.remove(BROAD);
      } catch (_) {
      }
      await syncJobPageScripts(chrome);
      return { data: { granted: await hasBroadAccess(chrome) } };
    }
    if (msg.type === "AGENT_START") {
      const job = msg.job || {};
      const run2 = newRun({ tabId, job: {
        role: String(job.role || "").slice(0, 300),
        company: String(job.company || "").slice(0, 300),
        jd: String(job.jd || "").slice(0, 2e3),
        url: String(job.url || "").slice(0, 2e3)
      }, now });
      record(run2, "start", job.role ? `Started \u2014 ${job.role}${job.company ? ` at ${job.company}` : ""}` : "Started", "", now);
      const clicked = msg.clicked;
      if (clicked && clicked.url) {
        run2.stepCount += 1;
        record(run2, "click", clicked.label || "Apply", "the posting\u2019s Apply link", now);
        await save(run2);
        await openInNewTab(run2, clicked.url);
      } else if (clicked) {
        run2.stepCount += 1;
        record(run2, "click", clicked.label || "Apply", "the posting\u2019s Apply button", now);
        run2.pending = { kind: "click", fp: String(msg.fp || ""), label: clicked.label || "Apply", at: now, expectTab: true };
        await save(run2);
        await render(run2);
        mark(tabId, `clicked \u201C${clicked.label || "Apply"}\u201D on the posting`);
        schedule(tabId, CLICK_SETTLE_MS);
      } else {
        await save(run2);
        await render(run2);
        schedule(tabId, 50);
      }
      return { data: publicView(run2) };
    }
    if (msg.type === "AGENT_DROP") {
      clearTimeout(timers.get(tabId));
      timers.delete(tabId);
      await drop(tabId);
      return { data: null };
    }
    const run = await load(tabId);
    if (msg.type === "AGENT_STATUS") return { data: publicView(run) };
    if (!run) return { error: "no_run" };
    if (msg.type === "AGENT_CONTINUE") {
      run.status = "running";
      run.message = "";
      run.blockers = [];
      run.pauseSource = "";
      run.pauseKind = "";
      run.pending = null;
      run.noProgress = 0;
      run.clearGate = true;
      run.clicked = {};
      if (run.stepCount >= MAX_STEPS) run.stepCount = MAX_STEPS - 10;
      if (now - run.startedAt > MAX_RUN_MS) run.startedAt = now;
      record(run, "continue", "Continued", "", now);
      await save(run);
      await render(run);
      schedule(tabId, 50);
      return { data: publicView(run) };
    }
    if (msg.type === "AGENT_STOP") {
      const wasFilling = run.status === "filling";
      run.status = "stopped";
      run.message = "Stopped. Carry on by hand, or start the agent again.";
      run.pending = null;
      record(run, "stop", "Stopped", "", now);
      await save(run);
      if (wasFilling) {
        try {
          await toTab(tabId, { type: "AGENT_STOP_FILL" });
        } catch (_) {
        }
      }
      await render(run);
      return { data: publicView(run) };
    }
    if (msg.type === "AGENT_EVENT") {
      if (run.status !== "filling" && run.status !== "paused") return { data: publicView(run) };
      if (msg.kind === "page_answers") {
        if (keepPage(run, msg.page, run.fillPurpose || "application", now)) await save(run);
        return { data: publicView(run) };
      }
      if (msg.kind === "fill_done") {
        run.status = "running";
        run.pending = null;
        run.pauseSource = "";
        const n = Number(msg.filled) || 0;
        const purpose = run.fillPurpose || "application";
        if (!msg.noForm) {
          if (purpose === "application") run.filledPages = (run.filledPages || 0) + 1;
          else run.profilePages = (run.profilePages || 0) + 1;
        }
        run.fillPurpose = "";
        record(run, "filled", `${FILLED[purpose] || FILLED.application}${n ? ` (${n} field${n === 1 ? "" : "s"})` : ""}`, "", now);
        await save(run);
        tlog(tabId, `fill finished (${n} fields)`);
        mark(tabId, "fill finished");
        schedule(tabId, SETTLE_MS);
      } else if (msg.kind === "final") {
        run.pauseSource = "fill";
        await finishRun(run, MSG.done);
      } else if (msg.kind === "paused") {
        run.status = "paused";
        run.pauseSource = "fill";
        run.pauseKind = "";
        run.message = String(msg.message || "").slice(0, 300);
        run.blockers = (msg.blockers || []).slice(0, 12).map((b) => String(b).slice(0, 160));
        run.pending = null;
        record(run, "pause", run.message || "Paused on the form", "", now);
        await save(run);
      } else if (msg.kind === "resumed") {
        if (run.status === "paused" && run.pauseSource === "fill") {
          run.status = "filling";
          run.pauseSource = "";
          run.pauseKind = "";
          run.message = "";
          run.blockers = [];
          record(run, "continue", "Carrying on", "", now);
          await save(run);
        }
      } else if (msg.kind === "stopped") {
        run.status = "stopped";
        run.message = "Stopped. Carry on by hand, or start the agent again.";
        run.pending = null;
        record(run, "stop", "Stopped", "", now);
        await save(run);
      } else if (msg.kind === "error") {
        run.status = "running";
        await pauseRun(run, String(msg.message || MSG.unsure).slice(0, 300));
      }
      return { data: publicView(run) };
    }
    return { error: "Unknown agent message" };
  }
  var GRANT_PAGE = "grant.html";
  async function openGrantWindow(tabId) {
    const url = chrome.runtime.getURL(`${GRANT_PAGE}?tab=${encodeURIComponent(tabId)}`);
    try {
      await chrome.windows.create({ url, type: "popup", width: 460, height: 540, focused: true });
    } catch (_) {
      await chrome.tabs.create({ url, active: true });
    }
  }
  async function onGranted(tabId, granted) {
    const has = await hasBroadAccess(chrome);
    await syncJobPageScripts(chrome);
    if (!Number.isFinite(tabId)) return { data: { granted: has } };
    const run = await load(tabId);
    if (has && run && run.pauseKind === "access") {
      try {
        await injectInto(chrome, tabId);
      } catch (_) {
      }
      await sleep(PING_MS);
      await render(run);
    }
    try {
      await toTab(tabId, { type: "AGENT_ACCESS_RESULT", granted: has && granted });
    } catch (_) {
    }
    return { data: { granted: has } };
  }
  async function answers(tabId) {
    try {
      return !!await toTab(tabId, { type: "AGENT_PING" });
    } catch (_) {
      return false;
    }
  }
  async function loadInRunTab(d) {
    if (!d || d.tabId == null || d.tabId < 0 || !/^https?:/.test(d.url || "") || isListedUrl(d.url)) return;
    const run = await load(d.tabId);
    if (!run) return;
    if (!await hasBroadAccess(chrome)) {
      if (d.frameId !== 0 || run.status !== "running") return;
      await pauseRun(run, `TailorCV needs access to ${hostOf2(d.url)} to carry on. Allow it in the window that opened, then press Continue.`, { kind: "access" });
      await openGrantWindow(d.tabId);
      return;
    }
    await sleep(TIMING.INJECT_SETTLE_MS);
    try {
      if (d.frameId === 0) {
        if (await answers(d.tabId)) return;
        await injectInto(chrome, d.tabId);
        tlog(d.tabId, `loaded TailorCV on ${hostOf2(d.url)}`);
      } else {
        await injectFrame(chrome, d.tabId, d.frameId);
      }
    } catch (e) {
      tlog(d.tabId, `could not load TailorCV on ${hostOf2(d.url)}: ${e && e.message}`);
    }
  }
  if (chrome.webNavigation && chrome.webNavigation.onDOMContentLoaded) {
    chrome.webNavigation.onDOMContentLoaded.addListener((d) => loadInRunTab(d).catch((err) => console.warn("[TailorCV agent] load failed \u2014", err && err.message)));
  }
  if (chrome.permissions && chrome.permissions.onAdded) {
    chrome.permissions.onAdded.addListener(() => {
      syncJobPageScripts(chrome).catch(() => {
      });
    });
    chrome.permissions.onRemoved.addListener(() => {
      syncJobPageScripts(chrome).catch(() => {
      });
    });
  }
  if (chrome.permissions) syncJobPageScripts(chrome).catch(() => {
  });
  if (chrome.webNavigation && chrome.webNavigation.onCreatedNavigationTarget) {
    chrome.webNavigation.onCreatedNavigationTarget.addListener(async (d) => {
      const run = await load(d.sourceTabId);
      if (!run || run.status !== "running" || !run.pending || run.pending.kind !== "click") return;
      if (Date.now() - run.pending.at > ADOPT_WINDOW_MS) return;
      await adopt(run, d.sourceTabId, d.tabId, d.url);
    });
  }
  if (chrome.webNavigation && chrome.webNavigation.onDOMContentLoaded) {
    const where = (d) => `${d.frameId === 0 ? "page" : "frame"} ${hostOf2(d.url) || d.url}`;
    const watched = (d) => marks.has(d.tabId) && /^https?:/.test(d.url || "");
    chrome.webNavigation.onDOMContentLoaded.addListener((d) => {
      if (watched(d)) tlog(d.tabId, `${where(d)}: HTML ready`);
    });
    chrome.webNavigation.onCompleted.addListener((d) => {
      if (watched(d)) tlog(d.tabId, `${where(d)}: fully loaded`);
    });
  }
  chrome.tabs.onUpdated.addListener(async (tabId, info) => {
    if (info.status !== "complete") return;
    if (marks.has(tabId)) tlog(tabId, "Chrome: the tab finished loading");
    const run = await load(tabId);
    if (!run) return;
    if (run.status === "running" || run.status === "paused" && run.pauseKind === "loading") {
      schedule(tabId, SETTLE_MS);
      return;
    }
    if (run.status === "filling") {
      await sleep(SETTLE_MS);
      const ping = await pageReady(tabId);
      const again = await load(tabId);
      if (ping && !ping.filling && again && again.status === "filling") {
        again.status = "running";
        again.pending = null;
        record(again, "note", "The page moved on during the fill", "", Date.now());
        await save(again);
        schedule(tabId, 50);
      }
    }
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    clearTimeout(timers.get(tabId));
    timers.delete(tabId);
    drop(tabId).catch(() => {
    });
  });
  self.__tcvAgent = { handleMessage };
  self.__tcvAccess = { injectInto: (tabId, opts) => injectInto(chrome, tabId, opts) };
})();
