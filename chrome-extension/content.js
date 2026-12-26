// ═══════════════════════════════════════════════════════
// TailorCV — AI Resume Optimizer — job page content script
//
// Runs automatically on the job boards declared in the manifest, and on demand
// (via the toolbar button + activeTab) on any other site. The injected sidebar
// is the extension's only UI surface: login check, base-resume check, skill
// match score, and the Tailor & Download / Cover Letter actions.
//
// The job description is read in four layers, cheapest and most reliable first:
//   1. schema.org JobPosting JSON-LD  — a spec, so it survives redesigns
//   2. a per-site adapter             — for boards that ship no JSON-LD
//   3. a generic content heuristic    — for the long tail of career pages
//   4. the user pastes/selects it     — so we are never useless on any page
// ═══════════════════════════════════════════════════════

(function () {
  'use strict';

  if (window.__tailorcvInjected) return;   // toolbar click on an auto-injected page
  window.__tailorcvInjected = true;

  // Top frame only. The sidebar must never paint inside an iframe, and the
  // job-description heuristic below walks every div on the page — running it in
  // every ad frame on LinkedIn would be a visible bug and a real slowdown. The
  // manifest already scopes this file to the top frame; this is the belt to that
  // braces, because the toolbar-click injection path is a separate code path.
  // (autofill.bundle.js, which DOES load in every frame, has no UI of its own.)
  if (window.top !== window) return;

  // env.js is loaded before this file (see the manifest's content_scripts, and
  // the toolbar-click injection chain in background.js). The fallback is the
  // production URL, so a missing env.js degrades to shipping behaviour.
  const BASE_URL = (window.__TCV_ENV && window.__TCV_ENV.BASE_URL) || 'https://thetailorcv.com';
  // Pointed at a local backend: shows developer-only tools (the delayed capture).
  const IS_DEV_BUILD = BASE_URL.indexOf('thetailorcv.com') === -1;
  const MIN_JD_LENGTH = 200;
  // Where the application profile (name, address, eligibility, EEO answers) is
  // viewed and edited: the dedicated profile page.
  const PROFILE_URL = `${BASE_URL}/profile`;

  // The autofill bundle, loaded before this file by the manifest. Feature-checked
  // at every call site so a bundle that failed to load leaves the extension
  // behaving exactly as it did before autofill existed.
  const AF = window.__tcvAutofill || null;
  // The application form in THIS document, or null. Set by refreshApplyMode().
  let applyForm = null;
  // The sub-frame that holds the form, when it isn't in this document — Greenhouse
  // and Lever embed theirs on company-branded domains. {frameId, fieldCount, ats}.
  let applyFrame = null;
  // The context the answer tiers need (answer bank, blockers, quota), fetched
  // once per browser session by the background worker.
  let applyCtx = null;
  let applyBusy = false;
  // Which view #tcvBody is showing: 'loading' | 'blocked' (login, no resume,
  // upgrade) | 'reading' | 'manual' | 'job' | 'apply' | 'running' | 'results'.
  // The form watcher only repaints the views it is safe to repaint — never the
  // login form, never a run in progress, never results the user is reviewing.
  let currentView = 'loading';
  // The job last shown by renderReady, so the watcher can redraw that view with
  // the Autofill button added, without re-running extraction.
  let lastJob = null;

  // analytics.bundle.js (loaded before this file, see manifest.json) installs
  // these globals — guarded in case it failed to load on some page.
  function track(event, props) {
    if (typeof window.__tcvTrack === 'function') window.__tcvTrack(event, props);
  }
  const PROGRESS_CIRCUMFERENCE = 2 * Math.PI * 30; // r=30 in the SVG below
  const MATCH_RING_R = 26;                           // the job view's skill-match ring
  const MATCH_RING_C = 2 * Math.PI * MATCH_RING_R;
  // The lock-check.svg loop is 4.7s at 30fps (141 frames). Frame 74 is the last
  // moment before it starts turning green / drawing the checkmark, so looping
  // [0, 74) reads as a pure "spinning lock" — the tick only plays once we know
  // login actually succeeded.
  const LOCK_FPS = 30;
  const LOCK_LOOP_END = 74 / LOCK_FPS;   // seconds
  const LOCK_TOTAL_DUR = 4.7;            // seconds, matches the SVG's dur="4.7s"
  // The icon itself is scaled to 0 at t=0 and only reaches full size around
  // t≈0.33s (baked into the SVG's own animation) — resetting the loop to a
  // point just past that instead of literal 0 keeps the icon visible on every
  // lap instead of periodically flashing blank on each restart.
  const LOCK_LOOP_START = 0.35;          // seconds

  let tcvBusy = false;
  let tcvBusyWhat = '';   // 'tailor' or 'cover': what the busy button says it is doing
  let sb, body, launcher, globalStatus, progressWrap, progressBar, progressPct, progressTimer;
  let accountBtn, accountMenu, accountEmailEl, tabsEl, resultsEl;
  // Base resume's filename, shown in the job view's Resume card.
  let baseResumeName = '';
  let successTick, scoreCard, scoreBeforeEl, scoreAfterEl, successTickTimer;
  let sessionReady = false;
  // True only while renderNoBaseResume() is on screen — lets reopening the
  // panel (togglePanel) recheck without disturbing an in-progress login form.
  let noBaseResumeShown = false;
  // False until the user finishes or skips /onboarding (the server's
  // `onboarded`): the panel then offers to set the profile up.
  let profileOnboarded = true;
  let manualJd = '';   // set when the user pastes or selects the JD themselves
  let lockSvgEl = null;
  let lockLoopTimer = null;
  // Once the free quota is hit, every job switch shows the upgrade prompt
  // directly instead of a tailor button that's guaranteed to 402 again.
  let quotaExceeded = false;
  // The panel's "Apply with tailored resume" switch: on unless the person
  // turned it off (kept across sessions). See resumeForFill().
  const USE_TAILORED_KEY = 'tcvUseTailored';
  let useTailored = true;
  let tailoredLookup = null;   // this page's TAILORED_FIND answer, for the line under the switch
  let recallTriedFor = '';     // the page whose posting jobsForResume() already looked up
  try {
    chrome.storage.local.get(USE_TAILORED_KEY, (got) => {
      if (got && got[USE_TAILORED_KEY] === false) {
        useTailored = false;
        const input = document.getElementById('tcvUseTailored');
        if (input) { input.checked = false; paintResumeToggle(); }
      }
    });
  } catch (e) { /* no storage: the default stands */ }

  // ── Utilities ────────────────────────────────────────

  function textOf(selectors, root = document) {
    for (const sel of selectors) {
      let el;
      try { el = root.querySelector(sel); } catch (_) { continue; }
      if (el && el.innerText && el.innerText.trim()) return el.innerText.trim();
    }
    return '';
  }

  function htmlToText(html) {
    if (!html) return '';
    const d = document.createElement('div');
    d.innerHTML = html;
    return (d.innerText || d.textContent || '').trim();
  }

  function clean(s) {
    return (s || '').replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // LinkedIn (and similar boards) sometimes render the follower/employee/connection
  // count right next to the company name with no separating space in the DOM text,
  // so a naive innerText read glues them into one string, e.g.
  // "Tata Consultancy Services19,209,861 followers". Strip that suffix off rather
  // than pass it to the tailoring backend as part of the company name.
  function cleanCompany(s) {
    if (!s) return s;
    return s
      .replace(/[\d][\d,.]*\s*[KkMm]?\+?\s*(followers?|connections?|employees?)\b[\s\S]*$/i, '')
      .replace(/[·•|,-]\s*$/, '')
      .trim();
  }

  // Never throws. Two failures land here otherwise, both reported by Chrome as
  // uncaught errors against this line:
  //   * "Extension context invalidated": the extension was reloaded or updated
  //     while this tab kept the old script, so the call itself throws;
  //   * "message port closed" / "could not establish connection": the worker
  //     restarted mid-call, reported through runtime.lastError, which Chrome
  //     logs whenever the callback does not read it.
  // Both resolve to { error } like any other failed request.
  const RELOADED_MSG = 'TailorCV was updated — refresh this page to keep using it.';
  function sendMessage(msg) {
    return new Promise(resolve => {
      try {
        chrome.runtime.sendMessage(msg, res => {
          const err = chrome.runtime.lastError;
          if (err) { resolve({ error: err.message || 'extension_unavailable' }); return; }
          resolve(res || {});
        });
      } catch (e) {
        const text = String((e && e.message) || e);
        resolve({ error: /context invalidated/i.test(text) ? RELOADED_MSG : text });
      }
    });
  }

  function esc(s) {
    const d = document.createElement('div');
    d.textContent = s == null ? '' : String(s);
    return d.innerHTML;
  }

  // ── Layer 1: schema.org JobPosting ───────────────────
  // Indeed, Greenhouse, Lever, Workday, Naukri and most ATS platforms embed this
  // because Google Jobs requires it. It is a published spec rather than a class
  // name, so it does not break when they restyle the page.

  function walkForJobPosting(node, depth = 0) {
    if (!node || depth > 4) return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const hit = walkForJobPosting(item, depth + 1);
        if (hit) return hit;
      }
      return null;
    }
    if (typeof node !== 'object') return null;

    const type = node['@type'];
    const isJob = type === 'JobPosting' ||
                  (Array.isArray(type) && type.includes('JobPosting'));
    if (isJob && node.description) return node;

    if (node['@graph']) return walkForJobPosting(node['@graph'], depth + 1);
    return null;
  }

  function fromJsonLd() {
    const blocks = document.querySelectorAll('script[type="application/ld+json"]');
    for (const block of blocks) {
      let parsed;
      try { parsed = JSON.parse(block.textContent); } catch (_) { continue; }

      const job = walkForJobPosting(parsed);
      if (!job) continue;

      const org = job.hiringOrganization;
      const ldRole = clean(htmlToText(job.title || ''));
      return {
        jd_string: clean(htmlToText(job.description)),
        role: looksLikeRole(ldRole) ? ldRole : guessRole(),
        company: cleanCompany(clean(typeof org === 'string' ? org : (org && org.name) || '')),
        source: 'jsonld',
      };
    }
    return null;
  }

  // ── Layer 2: per-site adapters ───────────────────────
  // Only for boards that ship no usable JSON-LD. Each is a few selectors, and a
  // miss here falls through to the heuristic rather than dead-ending.

  const ADAPTERS = [
    {
      host: /(^|\.)linkedin\.com$/i,
      jd: ['.jobs-description__content', '.jobs-box__html-content', '#job-details',
           '.jobs-description-content__text', '[class*="jobs-description"]'],
      role: ['.job-details-jobs-unified-top-card__job-title', '.jobs-unified-top-card__job-title', 'h1'],
      company: ['.job-details-jobs-unified-top-card__company-name', '.jobs-unified-top-card__company-name',
                '[class*="company-name"]'],
    },
    {
      host: /(^|\.)indeed\.com$/i,
      jd: ['#jobDescriptionText', '.jobsearch-JobComponent-description'],
      role: ['[data-testid="jobsearch-JobInfoHeader-title"]', '.jobsearch-JobInfoHeader-title', 'h1'],
      company: ['[data-testid="inlineHeader-companyName"]', '[data-company-name]', '.jobsearch-CompanyInfoContainer a'],
    },
    {
      // Naukri ships React with hashed class names — styles_JDC__dang-inner-html__h0K4t
      // — and that trailing hash changes on every deploy of theirs. So match on the
      // stable substring instead of the whole class, or this adapter dies weekly.
      host: /(^|\.)naukri\.com$/i,
      jd: ['[class*="dang-inner-html"]', '[class*="job-desc"]', '[class*="JDC"] [class*="inner-html"]',
           'section[class*="job-desc"]', '#jobDescription'],
      role: ['[class*="jd-header-title"]', 'h1'],
      company: ['[class*="jd-header-comp-name"] a', '[class*="jd-header-comp-name"]', '[class*="comp-name"] a'],
    },
    {
      host: /(^|\.)(greenhouse\.io|job-boards\.greenhouse\.io)$/i,
      jd: ['#content', '.job__description', '.section-wrapper .body'],
      role: ['.app-title', 'h1.section-header', 'h1'],
      company: ['.company-name', '#header .company-name'],
    },
    {
      host: /(^|\.)lever\.co$/i,
      jd: ['.section-wrapper.page-full-width', '.posting-page .section-wrapper', '[data-qa="job-description"]'],
      role: ['.posting-headline h2', 'h2'],
      company: ['.main-header-logo img', '.posting-headline .sort-by-time'],
    },
    {
      host: /(^|\.)(myworkdayjobs\.com|workday\.com|wd1\.myworkdaysite\.com|wd5\.myworkdayjobs\.com)$/i,
      jd: ['[data-automation-id="jobPostingDescription"]', '[data-automation-id="job-posting-details"]'],
      role: ['[data-automation-id="jobPostingHeader"]', 'h1', 'h2'],
      company: ['[data-automation-id="companyName"]'],
    },
    {
      host: /(^|\.)ashbyhq\.com$/i,
      jd: ['._descriptionText_4fqrp_201', '[class*="descriptionText"]', '.ashby-job-posting-content'],
      role: ['h1', '[class*="jobPostingHeader"] h1'],
      company: ['[class*="companyName"]'],
    },
    {
      host: /(^|\.)glassdoor\.(com|co\.in|co\.uk)$/i,
      jd: ['.JobDetails_jobDescription__uW_fK', '[class*="jobDescriptionContent"]', '#JobDescriptionContainer'],
      role: ['[data-test="job-title"]', 'h1'],
      company: ['[data-test="employer-name"]'],
    },
    {
      host: /(^|\.)(ziprecruiter\.com|monster\.com|simplyhired\.com|dice\.com|wellfound\.com|angel\.co)$/i,
      jd: ['[class*="jobDescription"]', '[class*="job-description"]', '[data-testid="viewJobBodyJobFullDescriptionContent"]',
           '#jobDescriptionText'],
      role: ['h1'],
      company: ['[class*="companyName"]', '[class*="company-name"]'],
    },
  ];

  function adapterForHost() {
    return ADAPTERS.find(a => a.host.test(location.hostname)) || null;
  }

  function fromAdapter() {
    const a = adapterForHost();
    if (!a) return null;
    const jd = textOf(a.jd);
    if (!jd || jd.length < MIN_JD_LENGTH) return null;
    let jdEl = null;
    for (const sel of a.jd) {
      try { jdEl = document.querySelector(sel); } catch (_) { continue; }
      if (jdEl && (jdEl.innerText || '').trim()) break;
      jdEl = null;
    }
    const card = linkedInTopCard();
    return {
      jd_string: clean(jd),
      role: guessRole(jdEl),
      company: (card && card.company) || cleanCompany(clean(textOf(a.company))),
      source: 'adapter',
    };
  }

  // ── Layer 2.5: heading-label scan ────────────────────
  // Sites redesign their markup constantly, but the human-visible section
  // labels barely change. Find one of these labels and walk up to whichever
  // ancestor actually holds the JD-sized text — resilient to class/id
  // renames in a way no hardcoded selector list can be (see the Naukri
  // adapter note above: guessing another brittle selector just rots again).

  const HEADING_LABEL_PATTERNS = [
    /^about the job$/i, /^about this role$/i, /^about the role$/i,
    /^role description$/i, /^job description$/i, /^position summary$/i,
    /^job summary$/i, /^the role$/i, /^what you.ll do$/i, /^what you.ll be doing$/i,
    /^responsibilit(y|ies)\s*:?$/i, /^requirements?\s*:?$/i, /^qualifications?\s*:?$/i,
    /^who you are$/i, /^your role$/i,
  ];

  // Some LinkedIn layouts (e.g. the jobs/collections views) render the
  // description collapsed behind a "…see more" toggle, so the text actually in
  // the DOM at read time can be too short/thin to pass as a JD. Expand it before
  // reading. Scoped to a container we've already matched via a real section
  // label, and to button-like elements only (never <a>, so this can't trigger
  // an actual navigation) — not safe to run this broadly across the whole page.
  function expandTruncatedText(container) {
    for (const el of container.querySelectorAll('button, [role="button"]')) {
      const label = (el.textContent || '').trim().toLowerCase();
      if (/^(see|show)\s+more$/.test(label)) {
        try { el.click(); } catch (_) { /* best effort */ }
      }
    }
  }

  function fromHeadingLabel() {
    // Real <h1-h5>/<strong>/<b> tags are the exception, not the rule — most job
    // boards (LinkedIn included) render section labels as a plain, CSS-bolded
    // span/div/p with no semantic tag at all. So the candidate pool is "any leaf
    // element with short text," filtered on the cheap `children.length` check
    // before we ever touch `textContent`, to keep this affordable on a page with
    // thousands of nodes.
    const candidates = document.querySelectorAll('h1, h2, h3, h4, h5, strong, b, p, span, div, li, [role="heading"]');
    for (const el of candidates) {
      if (el.children.length > 0) continue;   // only leaf nodes carry just the label text
      if (el.closest('#tailorcv-sidebar')) continue;   // never match our own panel
      const label = (el.textContent || '').trim();
      if (!label || label.length > 60) continue;
      if (!HEADING_LABEL_PATTERNS.some(p => p.test(label))) continue;

      let container = el.closest('section, article, div') || el;
      for (let i = 0; i < 6 && container; i++) {
        if (container === document.body || container === document.documentElement) break;
        expandTruncatedText(container);
        const text = (container.innerText || '').trim();
        if (text.length >= MIN_JD_LENGTH && text.length <= 25000 && jdScore(text) >= 3) {
          return { jd_string: clean(text), role: clean(guessRole(container)), company: cleanCompany(clean(guessCompany(container))), source: 'heading' };
        }
        container = container.parentElement;
      }
    }
    return null;
  }

  // ── Layer 3: generic heuristic ───────────────────────
  // Score every sizeable text block by how much it reads like a job description,
  // and take the tightest-fitting winner. Catches company career pages and the
  // job boards nobody has written an adapter for.

  const JD_SIGNALS = [
    'responsibilit', 'requirement', 'qualification', 'what you.ll do', 'what you.ll bring',
    'about the role', 'about this role', 'about the job', 'who you are', 'your role',
    'experience', 'skills', 'we are looking for', 'we.re looking for', 'the ideal candidate',
    'benefits', 'preferred', 'must have', 'nice to have', 'job description', 'minimum',
  ];

  function jdScore(text) {
    const lower = text.toLowerCase();
    let score = 0;
    for (const sig of JD_SIGNALS) {
      if (new RegExp(sig).test(lower)) score += 1;
    }
    // Long enough to be a real posting, not so long it swallowed the whole page.
    if (text.length > 600) score += 1;
    if (text.length > 1500) score += 1;
    if (text.length > 12000) score -= 2;
    return score;
  }

  function fromHeuristic() {
    const nodes = document.querySelectorAll(
      'article, main, section, div[class*="descri"], div[class*="job"], div[id*="job"], div[class*="content"], div'
    );

    // Shortlist on textContent, which is free. innerText is what we actually want
    // to score (it respects line breaks and hidden elements) but every read forces
    // a layout reflow — on a heavy careers page, reading it for every div would
    // visibly jank the tab. So pay for it only on plausible blocks.
    const shortlist = [];
    for (const el of nodes) {
      if (el.closest('#tailorcv-sidebar')) continue;   // never score our own panel
      const len = (el.textContent || '').length;
      if (len < 400 || len > 25000) continue;
      shortlist.push(el);
    }
    // Score the tightest blocks first and cap the reflow budget there. Capping while
    // *collecting* would be a bug: on a deeply nested page the description is often
    // far down the node list, and we would drop it before ever scoring it.
    shortlist.sort((a, b) => (a.textContent || '').length - (b.textContent || '').length);
    const budget = shortlist.slice(0, 150);

    let best = null;
    let bestEl = null;
    let bestScore = 0;

    for (const el of budget) {
      const text = (el.innerText || '').trim();
      if (text.length < 400 || text.length > 25000) continue;

      const score = jdScore(text);
      if (score < 4) continue;

      // Prefer the tightest block at a given score: a child that still scores as
      // well as its parent is the description itself, not the page around it.
      if (score > bestScore || (score === bestScore && best && text.length < best.length)) {
        best = text;
        bestEl = el;
        bestScore = score;
      }
    }

    if (!best) return null;
    return {
      jd_string: clean(best),
      role: clean(guessRole(bestEl)),
      company: cleanCompany(clean(guessCompany(bestEl))),
      source: 'heuristic',
    };
  }

  // ── Job title ────────────────────────────────────────
  // This used to be "take the first <h1> and call it the role", which on
  // LinkedIn is regularly not the job title at all: the premium upsell card
  // ("Add this job to view your Match Score and tailor your resume.") and the
  // section heading right above the description ("About the job") both render
  // ahead of — or inside — the job pane, and each of them shipped to the panel
  // as the job title. Every candidate now has to look like a title before we
  // accept it, and structured sources are tried before any heading scan.

  // Page furniture that appears in headings on job boards but is never a role.
  // LinkedIn's company panel below the description ("Company photos",
  // "Trending employee content", …) is headings too: "Started — Company photos
  // at Abbott" was the agent's step log when the title element was missing.
  const ROLE_NOISE = /(match score|premium insight|premium|sign ?in|sign ?up|log ?in|join now|create (a )?job alert|job alert|set alert|save this job|jobs? you (may|might)|recommended for you|people also viewed|people you can reach|meet the hiring team|similar jobs|more jobs|top job picks|search results|apply now|easy apply|share this|cookie|your profile|upgrade|try .* free|company photos|trending employee content|interested in working with us|benefits found in job post|job activity)/i;

  // Section labels *inside* the posting. "About the job" is the heading above
  // the description, not the job's title — it reached the panel because the
  // scoped heading scan below looks inside the JD container, which is exactly
  // where these labels live. HEADING_LABEL_PATTERNS (used by the layer-2.5
  // scan) already enumerates most of them, so reuse it rather than keeping a
  // second list that drifts.
  const ROLE_SECTION_LABEL = /^(about (the |this )?(job|role|company|us|the team)|job (description|details|summary|type|function|overview)|description|overview|summary|responsibilit(y|ies)|requirements?|qualifications?|skills?|benefits?|perks?|compensation|salary|base pay( range)?|seniority level|employment type|industries|location|posted|how to apply|apply|share|related|experience|education)\s*:?$/i;

  // Board names only count as noise when they're the *whole* string (a tab-title
  // segment, say) — "LinkedIn Outreach Specialist" is a real job title.
  const SITE_NAME = /^(linkedin|indeed(\.com)?|glassdoor|naukri(\.com)?|ziprecruiter|monster|simplyhired|dice|wellfound|greenhouse|lever|workday|ashby)$/i;

  function looksLikeRole(text) {
    const t = (text || '').trim();
    if (t.length < 2 || t.length > 90) return false;
    if (t.split(/\s+/).length > 10) return false;   // titles are phrases, not sentences
    if (/[.!?]$/.test(t)) return false;             // ditto: a full stop means prose
    if (/\n/.test(t)) return false;
    if (/^\d+$/.test(t)) return false;
    if (ROLE_NOISE.test(t)) return false;
    if (ROLE_SECTION_LABEL.test(t)) return false;
    if (HEADING_LABEL_PATTERNS.some(p => p.test(t))) return false;
    if (SITE_NAME.test(t)) return false;
    // Generic page/tab names. Harmless to exclude — nobody's job title is "Careers".
    if (/^(careers?|jobs?|job (search|openings?)|open positions?|home|welcome|dashboard|loading|untitled)$/i.test(t)) return false;
    return true;
  }

  // First element text matching any selector that also passes looksLikeRole.
  // Unlike textOf(), a selector whose first hit is junk doesn't poison the
  // result — we keep scanning that selector's other matches and the later
  // selectors. That is what makes the 'h1' fallbacks in ADAPTERS safe.
  function firstRoleLike(selectors, root = document) {
    for (const sel of selectors) {
      let els;
      try { els = root.querySelectorAll(sel); } catch (_) { continue; }
      for (const el of els) {
        if (el.closest('#tailorcv-sidebar')) continue;
        const text = clean((el.innerText || '').trim());
        if (looksLikeRole(text)) return text;
      }
    }
    return '';
  }

  // JSON-LD is the one source that *names* the field, so it wins even when the
  // description itself came from a different layer.
  function roleFromJsonLd() {
    try {
      for (const block of document.querySelectorAll('script[type="application/ld+json"]')) {
        let parsed;
        try { parsed = JSON.parse(block.textContent); } catch (_) { continue; }
        const job = walkForJobPosting(parsed);
        const title = job && clean(htmlToText(job.title || ''));
        if (looksLikeRole(title)) return title;
      }
    } catch (_) { /* never let this kill detection */ }
    return '';
  }

  // Boards write the tab title to a handful of shapes:
  //   "(3) Senior Backend Engineer | Acme | LinkedIn"
  //   "Acme hiring Senior Backend Engineer in Bengaluru | LinkedIn"
  //   "Senior Backend Engineer - Acme - Indeed.com"
  // Strip the unread-count prefix, unwrap "<company> hiring <role> in <place>",
  // then take the first segment that survives looksLikeRole.
  function roleFromDocumentTitle() {
    // On LinkedIn's search and collections pages the tab title is the search
    // ("machine learning engineer | LinkedIn"), never the open job.
    if (LINKEDIN_HOST.test(location.hostname) && !/^\/jobs\/view\/\d+/.test(location.pathname)) return '';
    const t = (document.title || '').replace(/^\(\d+\+?\)\s*/, '').trim();
    if (!t) return '';

    const hiring = t.match(/\bhiring\s+(.+?)(?:\s+in\s+.+)?$/i);
    if (hiring) {
      const role = clean(hiring[1].split(/[|–—]/)[0].trim());
      if (looksLikeRole(role)) return role;
    }

    for (const part of t.split(/\s[|–—]\s|[|–—]|\s-\s/)) {
      const role = clean(part.trim());
      if (looksLikeRole(role)) return role;
    }
    return '';
  }

  const LINKEDIN_HOST = /(^|\.)linkedin\.com$/i;

  /** The LinkedIn posting this page shows: ?currentJobId= on a list, /jobs/view/<id> alone. */
  function linkedInJobId() {
    if (!LINKEDIN_HOST.test(location.hostname)) return '';
    return new URLSearchParams(location.search).get('currentJobId')
      || (location.pathname.match(/^\/jobs\/view\/(\d+)/) || [])[1] || '';
  }

  /**
   * The open job's card on LinkedIn, read by what its redesigns keep rather
   * than by class names (hashed — "dpfj6u" — since Dec 2026): the title is a
   * link to /jobs/view/<this job's id>, and the company a /company/ link in the
   * same card as the job's Apply. With no title element left, the tab title
   * gave "machine learning engineer" — the search box — as the role, and the
   * company was "Visit LinkedIn". { role, company } or null.
   */
  function linkedInTopCard() {
    const id = linkedInJobId();
    if (!id) return null;
    const ours = el => !el.closest('#tailorcv-sidebar, [hidden], [aria-hidden="true"]');
    const titleOf = a => clean((a.textContent || '').replace(/\s+/g, ' ').trim());
    const links = Array.from(document.querySelectorAll(`a[href*="/jobs/view/${id}"]`))
      .filter(a => ours(a) && looksLikeRole(titleOf(a)));
    if (!links.length) return null;
    // The card holding the job's own Apply: the results list beside it links to
    // the same job, inside a card of its own.
    let card = null;
    let title = null;
    const applies = Array.from(document.querySelectorAll('a[href], button'))
      .filter(el => ours(el) && /^\s*(easy\s+)?apply\s*$/i.test(el.textContent || ''));
    for (const apply of applies) {
      let node = apply.parentElement;
      for (let i = 0; i < 10 && node && node !== document.body && !title; i++, node = node.parentElement) {
        title = links.find(a => node.contains(a)) || null;
        if (title) card = node;
      }
      if (title) break;
    }
    // A closed posting has no Apply: its title outside the results list.
    if (!title) title = links.find(a => !a.closest('li')) || links[0];
    let company = '';
    for (const a of card ? card.querySelectorAll('a[href*="/company/"]') : companyLinksNear(title)) {
      const aria = ((a.getAttribute('aria-label') || '').match(/^company,\s*(.+?)\.?$/i) || [])[1] || '';
      company = companyFromLink(a) || aria.trim();
      if (company) break;
    }
    return { role: titleOf(title), company: cleanCompany(company) };
  }

  // scopeEl is the JD container we already matched. Headings inside it (or in
  // its nearest few ancestors) belong to *this* posting; anything the page-wide
  // scan finds afterwards may belong to some other job card on the page.
  function guessRole(scopeEl) {
    const fromLd = roleFromJsonLd();
    if (fromLd) return fromLd;

    const card = linkedInTopCard();
    if (card && card.role) return card.role;

    const adapter = adapterForHost();
    if (adapter) {
      const fromAdapterSel = firstRoleLike(adapter.role);
      if (fromAdapterSel) return fromAdapterSel;
    }

    const HEADINGS = ['h1', 'h2', '[role="heading"]'];
    let node = scopeEl || null;
    for (let i = 0; i < 4 && node; i++) {
      if (node === document.body || node === document.documentElement) break;
      const scoped = firstRoleLike(HEADINGS, node);
      if (scoped) return scoped;
      node = node.parentElement;
    }

    const fromTitle = roleFromDocumentTitle();
    if (fromTitle) return fromTitle;

    return firstRoleLike(HEADINGS);
  }

  // A link to /company/... is LinkedIn's own URL-routing convention for "this is
  // the hiring company," not a CSS class — far more stable than guessing at
  // selectors. scopeEl (when given) is the JD container we already matched, so
  // walking up from it keeps the search inside the selected job's own detail
  // pane instead of finding some *other* job card's company link.
  function guessCompany(scopeEl) {
    // Not every /company/ link is the employer's name: LinkedIn's own controls
    // ("Show Premium Insights", "Follow", "See all jobs") point there too, and
    // one of those is what put "at Show Premium Insights" on screen next to the
    // job title. Drop anything that reads as a button rather than a name
    // (COMPANY_NOISE, shared with enrichJob below).
    const pickLink = (root) => {
      for (const a of root.querySelectorAll('a[href*="/company/"]')) {
        if (a.closest('#tailorcv-sidebar')) continue;
        const text = (a.textContent || '').trim();
        if (!text || text.length > 80) continue;
        if (COMPANY_NOISE.test(text)) continue;
        return text;
      }
      return null;
    };

    let node = scopeEl || null;
    for (let i = 0; i < 6 && node; i++) {
      const found = pickLink(node);
      if (found) return found;
      node = node.parentElement;
    }

    // No reliable signal found. Guessing from meta[og:site_name] or the hostname
    // used to fill this in, but both name the *site* (e.g. "LinkedIn"), not
    // necessarily the hiring company — a wrong guess is worse than no company
    // name at all, since renderReady()/label building already treat an empty
    // company as "omit the 'at <company>' part" rather than showing a blank.
    return '';
  }

  // ── Company and logo, whichever layer found the job ────────────────────
  //
  // A layer can find the description and the title and still miss the
  // employer: LinkedIn's redesign replaced every class the adapter named with
  // hashed ones, and guessCompany() without a scope element had nothing to
  // search from. So once any layer has the job, these fill in what it missed.

  // Names of job boards and ATSs — a site's name, never the hiring company.
  const SITE_NAMES = /^(linkedin|indeed|glassdoor|naukri(\.com)?|monster|dice|ziprecruiter|wellfound|angellist|simplyhired|greenhouse|lever|workday|ashby|icims|smartrecruiters|jobvite|bamboohr|workable|careers?|jobs?|job search|home)$/i;

  // The element showing this job's title, found by its text. The /company/
  // link and logo sit beside it on LinkedIn (and most boards) in every layout
  // so far, whatever the classes are called this month.
  function titleElement(role) {
    const want = (role || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!want || !document.body) return null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const t = (node.nodeValue || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (t !== want) continue;
      const el = node.parentElement;
      if (!el || el.closest('#tailorcv-sidebar, script, style, title')) continue;
      return el;
    }
    return null;
  }

  const COMPANY_NOISE = /^(show|see|view|follow|unfollow|about|more|less|jobs?|all jobs|company page|premium|save|apply)\b|premium insight|\bfollowers?\b/i;

  // The employer named by a /company/ link: its text, or its logo's alt text.
  function companyFromLink(a) {
    const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
    if (text && text.length <= 80 && !COMPANY_NOISE.test(text)) return text;
    const img = a.querySelector('img[alt]');
    const alt = img ? (img.getAttribute('alt') || '').replace(/\s+logo$/i, '').trim() : '';
    return alt && alt.length <= 80 && !COMPANY_NOISE.test(alt) ? alt : '';
  }

  // The nearest /company/ link around the title, climbing a few levels.
  function companyLinksNear(el) {
    let node = el;
    for (let i = 0; i < 8 && node && node !== document.body; i++) {
      const links = Array.from(node.querySelectorAll('a[href*="/company/"]'))
        .filter(a => !a.closest('#tailorcv-sidebar'));
      if (links.length) return links;
      node = node.parentElement;
    }
    return [];
  }

  // "Data Scientist I | Bank of America | LinkedIn", "Role - Company", or
  // "Job Application for Role at Company": the part that is neither the role
  // nor the site. On LinkedIn's search view the title is the SEARCH, not the
  // job, which is why the page itself is read first.
  function companyFromTitle(role) {
    const t = (document.title || '').replace(/^\(\d+\+?\)\s*/, '').trim();
    if (!t) return '';
    const at = t.match(/\bat\s+([^|–—]{2,60}?)\s*(?:[|–—]|$)/i);
    if (at && !SITE_NAMES.test(at[1].trim())) return at[1].trim();
    const want = (role || '').trim().toLowerCase();
    const parts = t.split(/\s[|–—]\s|[|–—]|\s-\s/).map(p => p.trim()).filter(Boolean);
    if (parts.length < 2 || !want || parts[0].toLowerCase() !== want) return '';
    const next = parts[1];
    if (!next || SITE_NAMES.test(next) || next.length > 60) return '';
    // "Senior Data Scientist - Payments | Airbnb Careers": "Payments" is the rest
    // of the title, not the employer. If the page's own heading carries the
    // two joined, the second half belongs to the role.
    const joined = `${parts[0]} - ${next}`.toLowerCase();
    for (const h of document.querySelectorAll('h1, h2')) {
      if ((h.textContent || '').replace(/\s+/g, ' ').toLowerCase().includes(joined)) return '';
    }
    return next;
  }

  // A company's own careers site names itself: "Airbnb Careers" -> "Airbnb".
  // Never trusted on a job board or ATS, whose site name is theirs, not the employer's.
  function companyFromSiteName() {
    if (adapterForHost() || /icims|greenhouse|lever|workday|ashby|smartrecruiters|jobvite|bamboohr|workable/i.test(location.hostname)) return '';
    const meta = document.querySelector('meta[property="og:site_name"]');
    const name = ((meta && meta.getAttribute('content')) || '')
      .replace(/\s*(careers?|jobs?|job openings|work with us)\s*$/i, '').trim();
    return name && !SITE_NAMES.test(name) && name.length <= 60 ? name : '';
  }

  function absoluteHttps(src) {
    try {
      const u = new URL(src, location.href);
      return u.protocol === 'https:' ? u.href : '';
    } catch (_) { return ''; }
  }

  function logoFromJsonLd() {
    for (const block of document.querySelectorAll('script[type="application/ld+json"]')) {
      let parsed;
      try { parsed = JSON.parse(block.textContent); } catch (_) { continue; }
      const job = walkForJobPosting(parsed);
      const org = job && job.hiringOrganization;
      const logo = org && typeof org === 'object' ? org.logo : null;
      const url = typeof logo === 'string' ? logo : (logo && (logo.url || logo.contentUrl)) || '';
      if (url) return absoluteHttps(url);
    }
    return '';
  }

  // The employer's logo: never the site's own (LinkedIn's, Greenhouse's).
  function resolveLogo(company, anchor) {
    const fromLd = logoFromJsonLd();
    if (fromLd) return fromLd;
    const usable = img => img && !img.closest('#tailorcv-sidebar')
      && absoluteHttps(img.currentSrc || img.getAttribute('src') || '');
    for (const a of anchor ? companyLinksNear(anchor) : []) {
      const img = a.querySelector('img');
      const src = usable(img);
      if (src) return src;
    }
    const name = (company || '').trim().toLowerCase();
    if (name) {
      for (const img of document.querySelectorAll('img[alt]')) {
        const alt = (img.getAttribute('alt') || '').toLowerCase();
        if (/logo/.test(alt) && alt.includes(name)) {
          const src = usable(img);
          if (src) return src;
        }
      }
    }
    // LinkedIn's preview image for a posting is the employer's logo.
    const og = document.querySelector('meta[property="og:image"]');
    const ogUrl = og ? absoluteHttps(og.getAttribute('content') || '') : '';
    if (ogUrl && /company-logo/i.test(ogUrl)) return ogUrl;
    // On a company's own careers site, its icon is its logo.
    if (companyFromSiteName()) {
      const icon = document.querySelector('link[rel~="apple-touch-icon"], link[rel~="icon"]');
      const href = icon ? absoluteHttps(icon.getAttribute('href') || '') : '';
      if (href) return href;
    }
    return '';
  }

  function enrichJob(job) {
    if (!job) return job;
    // LinkedIn's open card names its own job, whichever layer read the text.
    const card = job.source === 'manual' ? null : linkedInTopCard();
    if (card && card.role) job.role = card.role;
    if (card && card.company) job.company = card.company;
    const anchor = titleElement(job.role);
    if (!job.company) {
      let fromLink = '';
      for (const a of anchor ? companyLinksNear(anchor) : []) {
        fromLink = companyFromLink(a);
        if (fromLink) break;
      }
      // A careers site's own name before the tab title: it is the employer by
      // definition, while titles mix the role, the team and the site together.
      job.company = cleanCompany(fromLink || companyFromSiteName()
        || companyFromTitle(job.role) || companyFromPage());
    }
    if (!job.logo) job.logo = resolveLogo(job.company, anchor);
    return job;
  }

  // ── The pipeline ─────────────────────────────────────

  function extractJob() {
    if (manualJd && manualJd.length >= MIN_JD_LENGTH) {
      return enrichJob({ jd_string: manualJd, role: guessRole(), company: cleanCompany(guessCompany()), source: 'manual' });
    }
    for (const layer of [fromJsonLd, fromAdapter, fromHeadingLabel, fromHeuristic]) {
      let job = null;
      try { job = layer(); } catch (_) { /* a broken layer must not kill the panel */ }
      if (job && job.jd_string && job.jd_string.length >= MIN_JD_LENGTH) return enrichJob(job);
    }
    return null;
  }

  // When every layer misses, print what we saw. A site's real class names are worth
  // more than any amount of guessing from outside the browser — paste this at us and
  // the adapter becomes a one-line fix.
  function logDiagnostics() {
    const a = adapterForHost();
    const blocks = document.querySelectorAll('script[type="application/ld+json"]');

    console.groupCollapsed('%c[TailorCV] could not read this job page — diagnostics', 'color:#7c3aed;font-weight:700');
    console.log('host:', location.hostname);
    console.log('layer 1 — JSON-LD blocks on page:', blocks.length,
                '| JobPosting found:', !!fromJsonLd());
    console.log('layer 2 — site adapter:', a ? 'matched this host' : 'none for this host');
    if (a) {
      a.jd.forEach(sel => {
        let el = null;
        try { el = document.querySelector(sel); } catch (_) {}
        console.log(`   jd selector ${sel} →`, el ? `${(el.innerText || '').trim().length} chars` : 'no match');
      });
    }
    console.log('layer 2.5 — heading-label scan: found match:', !!fromHeadingLabel());

    const top = [...document.querySelectorAll('div, section, article')]
      .filter(el => {
        const len = (el.textContent || '').length;
        return len > 400 && len < 25000 && !el.closest('#tailorcv-sidebar');
      })
      .sort((x, y) => (x.textContent || '').length - (y.textContent || '').length)
      .slice(0, 6)
      .map(el => ({
        tag: el.tagName.toLowerCase(),
        id: el.id || '',
        class: (typeof el.className === 'string' ? el.className : '').slice(0, 80),
        chars: (el.textContent || '').length,
        score: jdScore(el.textContent || ''),
      }));
    console.log('layer 3 — best text blocks we could see (need score ≥ 4):');
    console.table(top);
    console.groupEnd();
  }

  // ── Panel shell ──────────────────────────────────────

  // sidebar.css is bundled into styles.bundle.js (loaded before this file —
  // see manifest.json) and inserted here as a real <style> node, rather than
  // declared in manifest.json's content_scripts.css (or chrome.scripting.
  // insertCSS): those inject rules straight into the render engine with no
  // backing DOM node, which session-replay tools like rrweb/PostHog can't
  // discover, so the panel recorded as unstyled markup (see
  // https://github.com/PostHog/posthog/issues/23765). A runtime fetch of
  // sidebar.css was tried instead, but content-script fetches to
  // chrome-extension:// origins are subject to the host page's CSP
  // connect-src, and LinkedIn's blocks it — hence bundling the CSS in ahead
  // of time instead of fetching it live.
  let stylesReady = null;
  function ensureStyles() {
    if (stylesReady) return stylesReady;
    if (!document.getElementById('tailorcv-styles') && window.__tcvSidebarCss) {
      const style = document.createElement('style');
      style.id = 'tailorcv-styles';
      style.textContent = window.__tcvSidebarCss;
      document.head.appendChild(style);
    }
    stylesReady = Promise.resolve();
    return stylesReady;
  }

  // The launcher tab slides up and down the right edge: drag it out of the
  // page's way, and it stays where it was left, on every site. A press that
  // moves under 5px is still a click.
  const LAUNCHER_TOP_KEY = 'tcvLauncherTop';
  function placeLauncher(el, top) {
    const max = Math.max(8, window.innerHeight - el.offsetHeight - 8);
    const y = Math.min(Math.max(8, Math.round(top)), max);
    el.style.setProperty('top', `${y}px`, 'important');
    return y;
  }
  function makeLauncherDraggable(el) {
    try {
      chrome.storage.local.get(LAUNCHER_TOP_KEY, (got) => {
        const top = got && Number(got[LAUNCHER_TOP_KEY]);
        if (top > 0) placeLauncher(el, top);
      });
    } catch (e) { /* storage unavailable: stays at the default spot */ }
    let startY = 0, startTop = 0, moving = false, pressed = false;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      pressed = true; moving = false;
      startY = e.clientY; startTop = el.getBoundingClientRect().top;
      try { el.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
    });
    el.addEventListener('pointermove', (e) => {
      if (!pressed) return;
      if (!moving && Math.abs(e.clientY - startY) < 5) return;
      moving = true;
      el.classList.add('tcv-dragging');
      placeLauncher(el, startTop + e.clientY - startY);
    });
    const end = () => {
      if (!pressed) return;
      pressed = false;
      el.classList.remove('tcv-dragging');
      if (!moving) return;
      el.dataset.tcvDragged = '1';            // swallow the click this release fires
      const y = placeLauncher(el, el.getBoundingClientRect().top);
      try { chrome.storage.local.set({ [LAUNCHER_TOP_KEY]: y }); } catch (x) { /* ignore */ }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    window.addEventListener('resize', () => {
      const top = parseFloat(el.style.getPropertyValue('top'));
      if (top > 0) placeLauncher(el, top);
    });
  }

  async function createPanel() {
    if (document.getElementById('tailorcv-sidebar')) return;
    await ensureStyles();
    if (document.getElementById('tailorcv-sidebar')) return;   // re-check: async gap may race a second call

    launcher = document.createElement('button');
    launcher.id = 'tailorcv-launcher';
    launcher.title = 'Open TailorCV';
    launcher.innerHTML = `<img src="${chrome.runtime.getURL('icons/icon48.png')}" alt="TailorCV">`;
    document.body.appendChild(launcher);

    sb = document.createElement('div');
    sb.id = 'tailorcv-sidebar';
    sb.innerHTML = `
      <div class="tcv-header">
        <div class="tcv-brand">
          <img class="tcv-logo-icon" src="${chrome.runtime.getURL('icons/icon48.png')}" alt="">
          <span class="tcv-logo">TailorCV</span>
        </div>
        <div class="tcv-header-actions">
          ${IS_DEV_BUILD ? '<button class="tcv-dev-capture" id="tcvDevCapture" type="button" title="Dev build: capture the page structure after a 5-second delay, so an open dropdown is included">Capture in 5s</button>' : ''}
          <button class="tcv-account-btn" id="tcvAccountBtn" title="Account"></button>
          <button class="tcv-toggle" title="Minimize">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>
          </button>
        </div>
        <div class="tcv-account-menu" id="tcvAccountMenu">
          <div class="tcv-account-email" id="tcvAccountEmail"></div>
          <label class="tcv-account-item tcv-account-switch" title="Every tailor adds all the skills the job lists that your resume doesn't show, without asking">
            <span>Add missing skills automatically</span>
            <input type="checkbox" id="tcvAutoSkills">
            <span class="tcv-switch-track" aria-hidden="true"></span>
          </label>
          <label class="tcv-account-item tcv-account-switch" title="TailorCV on job pages of every company's careers site, and the agent following your application there. Never on other sites you visit.">
            <span>Run on every company careers site</span>
            <input type="checkbox" id="tcvBroadAccess">
            <span class="tcv-switch-track" aria-hidden="true"></span>
          </label>
          <a class="tcv-account-item" href="${BASE_URL}/extension#ext-base-resume" target="_blank">Change base resume</a>
          <a class="tcv-account-item" href="${BASE_URL}/extension#ext-resume-template" target="_blank">Change resume template</a>
          <a class="tcv-account-item" href="${BASE_URL}/extension#ext-cover-template" target="_blank">Change cover letter template</a>
          <a class="tcv-account-item" href="${PROFILE_URL}" target="_blank">Application profile (name, address…)</a>
          <a class="tcv-account-item" href="${BASE_URL}/extension" target="_blank">Extension settings</a>
          <button class="tcv-account-item" id="tcvCopyStructure" type="button">Copy page structure for TailorCV</button>
          <button class="tcv-account-item tcv-account-logout" id="tcvAccountLogout" type="button">Log out</button>
        </div>
      </div>
      <div class="tcv-tabs" id="tcvTabs" role="tablist">
        <button class="tcv-tab" type="button" data-tab="tailor">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 17l.8 2.2L22 20l-2.2.8L19 23l-.8-2.2L16 20l2.2-.8z"/></svg>
          Tailor
        </button>
        <button class="tcv-tab" type="button" data-tab="autofill">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>
          Autofill
        </button>
        <button class="tcv-tab" type="button" data-tab="profile">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>
          Profile
        </button>
      </div>
      <div class="tcv-scroll">
      <div id="tcvBody"></div>
      <div class="tcv-results" id="tcvResults">
      <div class="tcv-progress-wrap" id="tcvProgressWrap">
        <div class="tcv-progress-circle">
          <svg class="tcv-progress-ring" width="88" height="88" viewBox="0 0 88 88">
            <defs>
              <linearGradient id="tcvProgressGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#4f7fff"></stop>
                <stop offset="100%" stop-color="#c9b8ff"></stop>
              </linearGradient>
            </defs>
            <circle class="tcv-progress-track" cx="44" cy="44" r="30"></circle>
            <circle class="tcv-progress-bar" id="tcvProgressBar" cx="44" cy="44" r="30"></circle>
          </svg>
          <span class="tcv-progress-pct" id="tcvProgressPct">0%</span>
        </div>
      </div>
      <div class="tcv-success-tick" id="tcvSuccessTick"></div>
      <div class="tcv-score-card" id="tcvScoreCard">
        <div class="tcv-score-item">
          <span class="tcv-score-num" id="tcvScoreBefore">--%</span>
          <span class="tcv-score-label">Before</span>
        </div>
        <span class="tcv-score-arrow">→</span>
        <div class="tcv-score-item">
          <span class="tcv-score-num tcv-score-after" id="tcvScoreAfter">--%</span>
          <span class="tcv-score-label">After</span>
        </div>
      </div>
      <div class="tcv-status-text" id="tcvGlobalStatus"></div>
      </div>
      </div>
    `;
    document.body.appendChild(sb);

    // Auto-injected on a declared job board (page load, no explicit user
    // action yet): start icon-only. Auth + base-resume + JD detection still
    // run immediately in the background (refreshFull() below doesn't check
    // collapse state), so by the time the user clicks the icon the panel is
    // usually already sitting on the ready state. A toolbar click is an
    // explicit "open it now" request, so that path starts expanded instead.
    const openedFromToolbar = window.__tailorcvFromToolbar === true;
    if (!openedFromToolbar) {
      sb.classList.add('tcv-collapsed');
      launcher.classList.add('tcv-visible');
    } else {
      track('panel_opened', { host: location.hostname, via: 'toolbar' });
    }

    // While the panel is open the page is pushed aside (narrowed by the
    // panel's width) instead of sitting under it, so the form is never
    // covered; collapsed, the page gets its full width back. One observer on
    // the panel's class covers every open/close path. Narrow windows keep the
    // panel floating: 380px off them would leave the page unusable. A data
    // attribute, not a class, so a site rewriting <html>'s className can't
    // drop it.
    const PUSH_MIN_WIDTH = 900;
    const syncPagePush = () => {
      const open = !sb.classList.contains('tcv-collapsed');
      document.documentElement.setAttribute('data-tcv-pushed', open && window.innerWidth >= PUSH_MIN_WIDTH ? '1' : '0');
    };
    new MutationObserver(syncPagePush).observe(sb, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('resize', syncPagePush);
    syncPagePush();

    body = sb.querySelector('#tcvBody');
    // These live outside #tcvBody so they survive per-job re-renders — an
    // in-flight tailor request stays visible even after switching jobs.
    globalStatus = sb.querySelector('#tcvGlobalStatus');
    progressWrap = sb.querySelector('#tcvProgressWrap');
    progressBar = sb.querySelector('#tcvProgressBar');
    progressPct = sb.querySelector('#tcvProgressPct');
    successTick = sb.querySelector('#tcvSuccessTick');
    scoreCard = sb.querySelector('#tcvScoreCard');
    scoreBeforeEl = sb.querySelector('#tcvScoreBefore');
    scoreAfterEl = sb.querySelector('#tcvScoreAfter');
    accountBtn = sb.querySelector('#tcvAccountBtn');
    accountMenu = sb.querySelector('#tcvAccountMenu');
    accountEmailEl = sb.querySelector('#tcvAccountEmail');
    progressBar.style.strokeDasharray = String(PROGRESS_CIRCUMFERENCE);
    progressBar.style.strokeDashoffset = String(PROGRESS_CIRCUMFERENCE);

    // Every render replaces #tcvBody's children, so watching that one node keeps
    // the tab bar in step with currentView without touching each renderer.
    tabsEl = sb.querySelector('#tcvTabs');
    tabsEl.addEventListener('click', (e) => {
      const tab = e.target.closest('.tcv-tab');
      if (!tab || tab.disabled) return;
      onTabClick(tab.dataset.tab);
    });
    resultsEl = sb.querySelector('#tcvResults');
    new MutationObserver(() => { syncTabs(); placeResults(); }).observe(body, { childList: true });
    syncTabs();

    sb.querySelector('.tcv-toggle').addEventListener('click', () => {
      sb.classList.add('tcv-collapsed');
      launcher.classList.add('tcv-visible');
      accountMenu.classList.remove('tcv-visible');
    });
    makeLauncherDraggable(launcher);
    launcher.addEventListener('click', () => {
      if (launcher.dataset.tcvDragged === '1') { launcher.dataset.tcvDragged = ''; return; }
      sb.classList.remove('tcv-collapsed');
      launcher.classList.remove('tcv-visible');
      track('panel_opened', { host: location.hostname, via: 'launcher' });
    });

    accountBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      accountMenu.classList.toggle('tcv-visible');
    });
    document.addEventListener('click', (e) => {
      if (accountMenu.classList.contains('tcv-visible') && !accountMenu.contains(e.target) && e.target !== accountBtn) {
        accountMenu.classList.remove('tcv-visible');
      }
    });
    const autoSkillsInput = sb.querySelector('#tcvAutoSkills');
    autoSkillsInput.addEventListener('change', async () => {
      const want = autoSkillsInput.checked;
      autoSkillsInput.disabled = true;
      const res = await sendMessage({ type: 'SET_AUTO_ADD_SKILLS', value: want });
      autoSkillsInput.disabled = false;
      if (res.error) {
        autoSkillsInput.checked = !want;   // server didn't take it — show the real state
        globalStatus.className = 'tcv-status-text tcv-error';
        globalStatus.textContent = `✗ ${res.error}`;
        return;
      }
      autoSkillsInput.checked = !!(res.data && res.data.autoAddSkills);
      track('auto_add_skills_toggled', { enabled: autoSkillsInput.checked, via: 'account_menu' });
    });

    // The optional access (src/agent/access.js): on opens the Allow window,
    // off gives it back. Shows the real state, whatever was asked.
    const broadInput = sb.querySelector('#tcvBroadAccess');
    sendMessage({ type: 'AGENT_ACCESS_STATE' }).then(res => syncBroadSwitch(!!(res && res.data && res.data.granted)));
    broadInput.addEventListener('change', async () => {
      const want = broadInput.checked;
      broadInput.disabled = true;
      const res = await sendMessage({ type: want ? 'AGENT_ACCESS' : 'AGENT_ACCESS_REMOVE' });
      broadInput.disabled = false;
      syncBroadSwitch(!!(res && res.data && res.data.granted));
      track('broad_access_toggled', { enabled: want, via: 'account_menu' });
    });

    sb.querySelector('#tcvCopyStructure').addEventListener('click', async () => {
      accountMenu.classList.remove('tcv-visible');
      await copyPageStructure();
      syncDevCaptureBtn();
    });
    const devCaptureBtn = sb.querySelector('#tcvDevCapture');
    if (devCaptureBtn) devCaptureBtn.addEventListener('click', onDevCaptureClick);

    sb.querySelector('#tcvAccountLogout').addEventListener('click', async () => {
      const logoutBtn = sb.querySelector('#tcvAccountLogout');
      accountMenu.classList.remove('tcv-visible');
      logoutBtn.disabled = true;
      logoutBtn.textContent = 'Logging out…';
      await sendMessage({ type: 'LOGOUT' });
      logoutBtn.disabled = false;
      logoutBtn.textContent = 'Log out';
      accountBtn.classList.remove('tcv-visible');
      refreshFull();
    });

    refreshFull();
    startFormWatcher();
  }

  function togglePanel() {
    if (!document.getElementById('tailorcv-sidebar')) { createPanel(); return; }
    const wasCollapsed = sb.classList.contains('tcv-collapsed');
    sb.classList.toggle('tcv-collapsed');
    launcher.classList.toggle('tcv-visible');

    // The auto-injected panel starts its ~8s auto-detect window right on page
    // load, often before LinkedIn (and similar SPAs) have finished painting the
    // job pane — so it can land on the manual-paste fallback before the user
    // has even looked at the panel. Opening it is a natural moment to give
    // detection another shot, as long as we're not stomping on text the user
    // already typed into that same box.
    if (wasCollapsed && sessionReady && !tcvBusy) {
      const ta = body.querySelector('#tcvManualJd');
      if (ta && !ta.value.trim()) renderJobFromPage();
    } else if (wasCollapsed && noBaseResumeShown && !tcvBusy) {
      // Reopening is also a natural moment to recheck a base resume that may
      // have been set up (in another tab) since this state was last shown —
      // a cheap fallback alongside the push notification and retry link.
      refreshFull();
    }
  }

  // The progress ring, success tick, score card and status line are built once
  // and outlive every re-render, so a tailor in flight survives switching views.
  // The job view gives them a slot between the Resume card and Cover Letter;
  // every other view has them after the body. Moved, never rebuilt, so the
  // ring's progress and any skills panel inside go with them.
  function placeResults() {
    if (!resultsEl) return;
    const slot = body.querySelector('#tcvResultSlot');
    if (slot) {
      if (resultsEl.parentNode !== slot) slot.appendChild(resultsEl);
    } else if (resultsEl.previousElementSibling !== body) {
      body.after(resultsEl);
    }
  }

  // ── "Copy page structure for TailorCV" ─────────────────────
  // The form's markup, scrubbed of the person's data (src/autofill/capture.js),
  // copied to the clipboard to paste to TailorCV — how ATS adapters and their
  // tests get built from real pages instead of screenshots.
  // A chat message holds ~50,000 characters and an Oracle step is bigger than
  // that, so a large capture is copied in parts: each click copies the next
  // part of the same capture until all are copied, then the next click starts
  // a fresh capture.
  const CAPTURE_PART_CHARS = 45000;
  let captureParts = null;   // { parts, next, url }

  function splitCapture(text) {
    const parts = [];
    let rest = text;
    while (rest.length > CAPTURE_PART_CHARS) {
      let cut = rest.lastIndexOf('\n', CAPTURE_PART_CHARS);
      if (cut < CAPTURE_PART_CHARS / 2) cut = CAPTURE_PART_CHARS;
      parts.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    parts.push(rest);
    return parts.length === 1 ? parts
      : parts.map((p, i) => `<!-- TailorCV capture part ${i + 1} of ${parts.length} -->\n${p}`);
  }

  function capturePending() {
    return !!(captureParts && captureParts.url === location.href
              && captureParts.next < captureParts.parts.length);
  }

  async function copyPageStructure() {
    if (!AF || !AF.capturePageStructure) return;
    if (capturePending()) return copyCapturePart();
    await takeCapture();
    return copyCapturePart();
  }

  // Reads the page into captureParts without touching it — no click, no focus
  // change — so a dropdown the person opened stays open while it is read.
  async function takeCapture() {
    let values = [];
    try {
      const ctx = await ensureApplyContext();
      const bank = (ctx && ctx.answerBank) || {};
      values = Object.values(bank).filter(v => typeof v === 'string');
    } catch (e) { values = []; }
    const email = accountEmailEl && accountEmailEl.textContent;
    if (email) values.push(email);

    let text = '';
    if (!applyForm && applyFrame) {
      const res = await toFrame({ type: 'AF_FRAME_CAPTURE', profileValues: values });
      text = (res && res.text) || '';
    }
    if (!text) text = AF.capturePageStructure(document, values);
    captureParts = { parts: splitCapture(text), next: 0, url: location.href };
  }

  // Dev builds only: a capture button in the header. Any click outside a page's
  // dropdown closes it, so the capture cannot be started by a click while the
  // list is open. Instead: click, open the dropdown within 5 seconds, and the
  // capture is taken on its own; the next clicks copy it (a click is needed
  // for the clipboard anyway).
  const DEV_CAPTURE_DELAY_S = 5;
  let devCaptureTimer = null;

  function syncDevCaptureBtn() {
    const btn = sb && sb.querySelector('#tcvDevCapture');
    if (!btn) return;
    if (devCaptureTimer) return;
    btn.textContent = capturePending()
      ? `Copy ${captureParts.next + 1}/${captureParts.parts.length}`
      : `Capture in ${DEV_CAPTURE_DELAY_S}s`;
  }

  async function onDevCaptureClick() {
    if (!AF || !AF.capturePageStructure || devCaptureTimer) return;
    if (capturePending()) {
      await copyCapturePart();
      syncDevCaptureBtn();
      return;
    }
    const btn = sb.querySelector('#tcvDevCapture');
    let left = DEV_CAPTURE_DELAY_S;
    const tick = () => {
      btn.textContent = `Capturing in ${left}…`;
      globalStatus.className = 'tcv-status-text';
      globalStatus.textContent = `Open the dropdown on the page now — capturing in ${left}s`;
    };
    tick();
    devCaptureTimer = setInterval(async () => {
      left -= 1;
      if (left > 0) { tick(); return; }
      clearInterval(devCaptureTimer);
      await takeCapture();
      devCaptureTimer = null;
      const open = document.querySelector('[aria-expanded="true"][aria-controls]');
      globalStatus.className = 'tcv-status-text tcv-ok';
      globalStatus.textContent = `✓ Captured${open ? ' with a list open' : ' (no list was open)'} — `
        + `click "Copy 1/${captureParts.parts.length}" and paste each part to TailorCV`;
      syncDevCaptureBtn();
    }, 1000);
  }

  async function copyCapturePart() {
    const { parts } = captureParts;
    const index = captureParts.next;
    const text = parts[index];

    let copied = false;
    try { await navigator.clipboard.writeText(text); copied = true; } catch (e) { copied = false; }
    if (!copied) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
      document.body.appendChild(ta);
      ta.select();
      try { copied = document.execCommand('copy'); } catch (e) { copied = false; }
      ta.remove();
    }
    if (copied) captureParts.next = index + 1;
    const more = parts.length - (index + 1);
    const partNote = parts.length > 1 ? ` part ${index + 1} of ${parts.length}` : '';
    globalStatus.className = copied ? 'tcv-status-text tcv-ok' : 'tcv-status-text tcv-error';
    globalStatus.textContent = !copied
      ? '✗ Could not copy — your browser blocked clipboard access'
      : more > 0
        ? `✓ Page structure${partNote} copied — paste it to TailorCV (one part per message), then copy part ${index + 2}`
        : `✓ Page structure${partNote} copied (personal details removed) — paste it to TailorCV`;
  }

  // ── Tabs ─────────────────────────────────────────────
  // Tailor and Autofill are two views of the same page, not separate modes:
  // they only pick which renderer draws #tcvBody. Profile lives on the website.

  const TAB_FOR_VIEW = {
    reading: 'tailor', manual: 'tailor', job: 'tailor',
    apply: 'autofill', running: 'autofill', results: 'autofill',
  };

  function syncTabs() {
    if (!tabsEl) return;
    const active = TAB_FOR_VIEW[currentView];
    // Login, no resume, upgrade, and the auth animation have nothing to switch to.
    tabsEl.classList.toggle('tcv-hidden', !active);
    const hasForm = !!(AF && (applyForm || applyFrame));
    tabsEl.querySelectorAll('.tcv-tab').forEach((t) => {
      t.classList.toggle('tcv-active', t.dataset.tab === active);
      if (t.dataset.tab === 'autofill') {
        t.disabled = !hasForm;
        t.title = hasForm ? '' : 'No application form on this page';
      }
    });
  }

  function onTabClick(tab) {
    if (tab === 'profile') { window.open(PROFILE_URL, '_blank'); return; }
    if (applyBusy || tab === TAB_FOR_VIEW[currentView]) return;
    if (tab === 'autofill') {
      renderApplyReady();
    } else if (lastJob) {
      if (lastJob === applicationJob) renderJobReview(applicationJob);
      else renderReady(lastJob);
    } else if (hasForm()) {
      renderTailorForApplication();   // an apply page with no posting on it
    } else {
      renderJobFromPage();
    }
  }

  // ── Tailoring from a page that only holds the application ────────────
  //
  // Workday step 2, Oracle ".../apply/section/1", a Lever "/apply": the form is
  // here, the description is not. It is found (background.js JOB_RECALL /
  // JOB_FETCH): first the posting the person came from, remembered this
  // session; then the ATS's own posting data, via this page's "Back to Job
  // Posting" link or its URL. Only when all of that misses is the person asked
  // to paste it.

  let applicationJob = null;    // found once per page; steps 2..N reuse it
  let rememberedJd = '';
  const BACK_TO_POSTING_RE =
    /^\s*(back to (the )?job( posting| description| details)?|view (the )?job( posting| description| details)?|job details|view posting)\s*$/i;

  function rememberPosting(job, extraUrls) {
    if (!job || !job.jd_string) return;
    if (['manual', 'remembered', 'posting'].includes(job.source)) return;
    if (rememberedJd === job.jd_string && !extraUrls) return;   // re-renders: once is enough
    rememberedJd = job.jd_string;
    sendMessage({ type: 'JOB_REMEMBER',
                  job: { role: job.role, company: job.company, jd_string: job.jd_string, url: location.href },
                  urls: [location.href].concat(extraUrls || []) });
  }

  function backToPostingHref() {
    for (const a of document.querySelectorAll('a[href]')) {
      if (a.closest('#tailorcv-sidebar')) continue;
      if (!BACK_TO_POSTING_RE.test(a.textContent || '')) continue;
      try { return new URL(a.getAttribute('href'), location.href).href; } catch (e) { /* next */ }
    }
    return '';
  }

  async function findJobForApplication() {
    if (applicationJob) return applicationJob;
    const urls = [backToPostingHref(), location.href].filter(Boolean);
    const title = jobContext().jobTitle;
    let res = await sendMessage({ type: 'JOB_RECALL', urls, title });
    let found = res && res.data && res.data.job ? res.data : null;
    if (!found) {
      res = await sendMessage({ type: 'JOB_FETCH', urls });
      found = res && res.data && res.data.job ? res.data : null;
    }
    if (!found) return null;
    applicationJob = enrichJob(Object.assign({}, found.job, { source: found.source }));
    return applicationJob;
  }

  async function renderTailorForApplication() {
    currentView = 'job';
    const ctx = jobContext();
    body.innerHTML = `
      <div class="tcv-card tcv-job-card">
        <div class="tcv-job-main">
          <div class="tcv-job-avatar">${esc((ctx.jobCompany || ctx.jobTitle || '?').trim().charAt(0).toUpperCase() || '?')}</div>
          <div class="tcv-job-text">
            <div class="tcv-job-title">${esc(ctx.jobTitle || 'This application')}</div>
            <div class="tcv-job-meta">${ctx.jobCompany ? esc(ctx.jobCompany) + ' · ' : ''}Finding the job description…</div>
          </div>
        </div>
      </div>`;
    const job = await findJobForApplication();
    // The person may have moved on (Autofill tab) while this was looking.
    if (currentView !== 'job' || !document.getElementById('tailorcv-sidebar')) return;
    if (job) { renderJobReview(job); return; }
    // Nothing found: the same form, with the description left for them.
    const tp = globalThis.TCVJobSource;
    applicationJob = { role: ctx.jobTitle || '', company: ctx.jobCompany || '', jd_string: '',
                       url: tp ? tp.postingUrl(location.href) : location.href, source: 'manual' };
    renderJobReview(applicationJob, { missing: true });
  }

  const REVIEW_BANNER = {
    remembered: 'Job details are ready to review — from the posting you came from.',
    posting: 'Job details are ready to review — read from the job posting.',
  };

  // The job this application is for, as an editable form: title, the posting's
  // URL, company, description — then Tailor. Whatever the person corrects here
  // is what gets tailored, and it stays corrected when they come back.
  function renderJobReview(job, opts) {
    currentView = 'job';
    lastJob = job;
    const missing = !!(opts && opts.missing) || !job.jd_string;
    body.innerHTML = `
      <div class="tcv-review-banner${missing ? ' tcv-review-warn' : ''}">${missing
        ? "We couldn't find this job's description — paste it below."
        : esc(REVIEW_BANNER[job.source] || 'Job details are ready to review.')}</div>
      <label class="tcv-field-label" for="tcvRvTitle">Job title *</label>
      <input id="tcvRvTitle" class="tcv-input" value="${esc(job.role || '')}" placeholder="e.g. Data Scientist">
      <label class="tcv-field-label" for="tcvRvUrl">URL of the original posting</label>
      <input id="tcvRvUrl" class="tcv-input" value="${esc(job.url || '')}" placeholder="https://…">
      <label class="tcv-field-label" for="tcvRvCompany">Company name *</label>
      <div class="tcv-review-company">
        ${job.logo ? `<img src="${esc(job.logo)}" alt="" referrerpolicy="no-referrer">` : ''}
        <input id="tcvRvCompany" class="tcv-input" value="${esc(job.company || '')}">
      </div>
      <label class="tcv-field-label" for="tcvRvJd">Job description *</label>
      <textarea id="tcvRvJd" class="tcv-textarea tcv-review-jd" rows="10"
                placeholder="Paste the job description here…">${esc(job.jd_string || '')}</textarea>
      <div class="tcv-error" id="tcvRvError"></div>
      <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvRvTailor">${tcvBusy
        ? 'Working on another job…' : 'Tailor my resume <span aria-hidden="true">▸</span>'}</button>
      <button class="tcv-btn tcv-btn-ghost" id="tcvRvCover">✉ Write a cover letter</button>
      <div id="tcvResultSlot"></div>`;

    const logo = body.querySelector('.tcv-review-company img');
    if (logo) logo.addEventListener('error', () => logo.remove(), { once: true });

    // Read the form back into the job, so a correction survives a redraw.
    const readForm = () => Object.assign(job, {
      role: body.querySelector('#tcvRvTitle').value.trim(),
      url: body.querySelector('#tcvRvUrl').value.trim(),
      company: body.querySelector('#tcvRvCompany').value.trim(),
      jd_string: body.querySelector('#tcvRvJd').value.trim(),
    });
    const collect = () => {
      const edited = readForm();
      const err = body.querySelector('#tcvRvError');
      if (!edited.role) { err.textContent = 'Add the job title.'; return null; }
      if (edited.jd_string.length < MIN_JD_LENGTH) {
        err.textContent = `Add the job description — at least ${MIN_JD_LENGTH} characters.`;
        return null;
      }
      err.textContent = '';
      return edited;
    };
    for (const id of ['#tcvRvTitle', '#tcvRvUrl', '#tcvRvCompany', '#tcvRvJd']) {
      body.querySelector(id).addEventListener('change', readForm);
    }

    const tailorBtn = body.querySelector('#tcvRvTailor');
    const coverBtn = body.querySelector('#tcvRvCover');
    if (tcvBusy) { tailorBtn.disabled = true; coverBtn.disabled = true; return; }
    const labelOf = j => `${j.role || 'this job'}${j.company ? ' at ' + j.company : ''}`;
    tailorBtn.addEventListener('click', () => {
      const j = collect();
      if (j) runTailor(j, labelOf(j));
    });
    coverBtn.addEventListener('click', () => {
      const j = collect();
      if (j) runCoverLetter(j, labelOf(j));
    });
  }

  // After a tailor or cover letter: the view it started from.
  function refreshJobView() {
    if (lastJob && lastJob === applicationJob) renderJobReview(applicationJob);
    else renderJobFromPage();
  }

  // ── State renderers ──────────────────────────────────

  // An <img>-loaded SVG can't be scripted (isolated rendering context), so to
  // control playback — loop only the spinning-lock portion while we wait, then
  // let the green-tick ending play once login is confirmed — the SVG has to be
  // inlined into the page DOM instead.
  async function renderLoading() {
    if (agentOwnsPanel()) { drawAgent(); return; }
    currentView = 'loading';
    body.innerHTML = `
      <div class="tcv-loading-anim" id="tcvLoadingAnim"></div>
      <div class="tcv-loading-label">Authenticating</div>
    `;
    const container = body.querySelector('#tcvLoadingAnim');
    lockSvgEl = null;
    clearInterval(lockLoopTimer);
    const svgUrl = chrome.runtime.getURL('icons/lock-check.svg');
    try {
      const res = await fetch(svgUrl);
      if (!res.ok) throw new Error(`fetch ${svgUrl} → HTTP ${res.status}`);
      const svgText = await res.text();
      if (!container.isConnected) return; // state already moved on while we were fetching
      container.innerHTML = svgText;
      const svgEl = container.querySelector('svg');
      if (!svgEl || typeof svgEl.setCurrentTime !== 'function') {
        throw new Error('lock-check.svg did not parse into a scriptable <svg> root');
      }
      lockSvgEl = svgEl;
      svgEl.setCurrentTime(0); // play the one-time scale-up intro on first show
      lockLoopTimer = setInterval(() => {
        if (svgEl.getCurrentTime() >= LOCK_LOOP_END) svgEl.setCurrentTime(LOCK_LOOP_START);
      }, 50);
    } catch (e) {
      // Frame-accurate looping needs the inline, scriptable SVG above. If that
      // failed for any reason, fall back to a plain <img> so the loading state
      // still animates — it just can't be cut off at frame 74 this way.
      console.warn('[TailorCV] lock animation fallback (frame control unavailable):', e);
      if (container.isConnected) {
        container.innerHTML = `<img src="${svgUrl}" alt="">`;
      }
    }
  }

  // Stops re-looping the lock so the SVG's own timeline keeps playing forward
  // into the unlock + green-tick ending. Returns how much longer that takes,
  // so the caller can let a real network call run in parallel instead of
  // tacking the wait on afterward.
  function finishLockAnimation() {
    clearInterval(lockLoopTimer);
    if (!lockSvgEl) return 0;
    return Math.max(0, (LOCK_TOTAL_DUR - lockSvgEl.getCurrentTime()) * 1000);
  }

  function renderLogin(errorMsg) {
    currentView = 'blocked';
    body.innerHTML = `
      <div class="tcv-msg">Log in to TailorCV to tailor your resume.</div>
      <form id="tcvLoginForm">
        <label class="tcv-field-label" for="tcvEmail">Email</label>
        <input type="email" id="tcvEmail" class="tcv-input" placeholder="you@example.com" required autocomplete="username">
        <label class="tcv-field-label" for="tcvPassword">Password</label>
        <input type="password" id="tcvPassword" class="tcv-input" placeholder="Your password" required autocomplete="current-password">
        <button type="submit" class="tcv-btn tcv-btn-start" id="tcvLoginBtn">Log in</button>
        <div class="tcv-error" id="tcvLoginError">${esc(errorMsg || '')}</div>
      </form>
      <div class="tcv-divider"><span>or</span></div>
      <a class="tcv-btn tcv-btn-outline tcv-btn-link" href="${BASE_URL}/login?ext=1" target="_blank">Continue with Google →</a>
      <div class="tcv-login-links">
        <a class="tcv-link" href="${BASE_URL}/login?ext=1" target="_blank">Forgot password?</a>
        <a class="tcv-link" href="#" id="tcvLoginRetry">Already logged in? Retry</a>
      </div>
    `;
    body.querySelector('#tcvLoginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = body.querySelector('#tcvEmail').value.trim();
      const password = body.querySelector('#tcvPassword').value;
      const btn = body.querySelector('#tcvLoginBtn');
      btn.disabled = true;
      btn.textContent = 'Logging in…';
      const res = await sendMessage({ type: 'LOGIN', email, password });
      if (res.error) {
        btn.disabled = false;
        btn.textContent = 'Log in';
        body.querySelector('#tcvLoginError').textContent = res.error;
        return;
      }
      refreshFull();
    });
    body.querySelector('#tcvLoginRetry').addEventListener('click', (e) => {
      e.preventDefault();
      refreshFull();
    });
  }

  // The one-time profile setup. The cached profile is dropped first, so the
  // panel asks again (and stops offering setup) once the user is back.
  function openOnboarding() {
    sendMessage({ type: 'PROFILE_REFRESH' });
    window.open(`${BASE_URL}/onboarding`, '_blank');
  }

  function renderNoBaseResume() {
    currentView = 'blocked';
    body.innerHTML = `
      <div class="tcv-empty-state">
        <div class="tcv-doc-wrap">
          <svg viewBox="0 0 120 140" width="130" height="152" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="10" y="8" width="82" height="104" rx="7" fill="#E8ECF4" stroke="#B8C3D8" stroke-width="2.5" />
            <path d="M72 8 L92 28 L72 28 Z" fill="#B8C3D8" />
            <path d="M72 8 L72 28 L92 28" stroke="#B8C3D8" stroke-width="2.5" stroke-linejoin="round" />
            <rect x="22" y="42" width="46" height="5" rx="2.5" fill="#C8D0E4" />
            <rect x="22" y="55" width="38" height="5" rx="2.5" fill="#C8D0E4" />
            <rect x="22" y="68" width="42" height="5" rx="2.5" fill="#C8D0E4" />
            <g class="tcv-doc-badge" style="transform-origin: 82px 98px;">
              <circle cx="82" cy="98" r="22" fill="url(#tcvBadgeGrad)" />
              <text x="82" y="106" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif"
                    font-weight="700" font-size="28" fill="white" letter-spacing="-1">?</text>
            </g>
            <defs>
              <radialGradient id="tcvBadgeGrad" cx="38%" cy="32%" r="68%">
                <stop offset="0%" stop-color="#E82040" />
                <stop offset="100%" stop-color="#A00820" />
              </radialGradient>
            </defs>
          </svg>
        </div>
      </div>
      ${profileOnboarded ? `
      <div class="tcv-msg tcv-empty-msg">No base resume set yet.</div>
      <a class="tcv-btn tcv-btn-start tcv-btn-link" href="${BASE_URL}/extension#ext-base-resume" target="_blank">Set one up on TailorCV →</a>` : `
      <div class="tcv-msg tcv-empty-msg">Set up your profile to start. Upload your resume and we fill in the rest.</div>
      <a class="tcv-btn tcv-btn-start tcv-btn-link" href="${BASE_URL}/onboarding" target="_blank" id="tcvSetupProfileLink">Set up my profile →</a>`}
      <a class="tcv-link tcv-retry-link" href="#" id="tcvNoResumeRetry">Already set one up? Retry</a>
    `;
    noBaseResumeShown = true;
    const setup = body.querySelector('#tcvSetupProfileLink');
    if (setup) setup.addEventListener('click', () => { sendMessage({ type: 'PROFILE_REFRESH' }); });
    body.querySelector('#tcvNoResumeRetry').addEventListener('click', async (e) => {
      e.preventDefault();
      if (!profileOnboarded) await sendMessage({ type: 'PROFILE_REFRESH' });
      refreshFull({ fresh: true });
    });
  }

  function renderUpgradePrompt() {
    currentView = 'blocked';
    body.innerHTML = `
      <div class="tcv-upgrade-box">
        <div class="tcv-msg">You've used all your free resume tailors for this month.</div>
        <a class="tcv-btn tcv-btn-start tcv-btn-link" href="${BASE_URL}/pricing" target="_blank">⚡ Upgrade to Pro →</a>
        <a class="tcv-link tcv-retry-link" id="tcvRetryAfterUpgrade" href="#">Already upgraded? Retry</a>
      </div>
    `;
    body.querySelector('#tcvRetryAfterUpgrade').addEventListener('click', (e) => {
      e.preventDefault();
      quotaExceeded = false;
      renderJobFromPage();
    });
  }

  // Layer 4. The page beat every extractor, so let the user hand us the text —
  // this is what keeps the extension useful on login-gated SPAs and odd career pages.
  function renderManual(prefill, note) {
    if (agentOwnsPanel()) { drawAgent(); return; }
    currentView = 'manual';
    // No prefill means this is the auto-fallback (every extractor missed), not
    // the user deliberately opening "not right? edit" on an already-found job —
    // only that case gets a retry link, so we don't offer to overwrite an
    // in-progress edit of a job that WAS detected.
    const showRetry = !prefill;
    body.innerHTML = `
      ${note ? `<div class="tcv-af-note">${esc(note)}</div>` : ''}
      <div class="tcv-msg">Paste the job description, or select it on the page and click Use&nbsp;selection.</div>
      <textarea id="tcvManualJd" class="tcv-textarea" rows="7"
                placeholder="Paste the job description here…">${esc(prefill || '')}</textarea>
      <button class="tcv-btn tcv-btn-ghost" id="tcvUseSelection">Use selection from page</button>
      <button class="tcv-btn tcv-btn-start" id="tcvManualGo">Use this description</button>
      <div class="tcv-error" id="tcvManualError"></div>
      ${showRetry ? '<a class="tcv-link tcv-retry-link" id="tcvRetryDetect" href="#">Job description visible now? Retry detection</a>' : ''}
    `;

    const ta = body.querySelector('#tcvManualJd');
    const err = body.querySelector('#tcvManualError');

    body.querySelector('#tcvUseSelection').addEventListener('click', () => {
      const sel = (window.getSelection() || '').toString().trim();
      if (!sel) {
        err.textContent = 'Select the job description on the page first, then click again.';
        return;
      }
      ta.value = sel;
      err.textContent = '';
    });

    body.querySelector('#tcvManualGo').addEventListener('click', () => {
      const text = ta.value.trim();
      if (text.length < MIN_JD_LENGTH) {
        err.textContent = `That is too short — paste at least ${MIN_JD_LENGTH} characters of the job description.`;
        return;
      }
      manualJd = text;
      renderJobFromPage();
    });

    if (showRetry) {
      body.querySelector('#tcvRetryDetect').addEventListener('click', (e) => {
        e.preventDefault();
        renderJobFromPage();
      });
    }
  }

  function renderReady(job) {
    if (agentOwnsPanel()) { drawAgent(); return; }
    if (quotaExceeded) { renderUpgradePrompt(); return; }
    currentView = 'job';
    lastJob = job;
    rememberPosting(job);
    const label = `${job.role || 'this job'}${job.company ? ' at ' + job.company : ''}`;
    const initial = (job.company || job.role || '?').trim().charAt(0).toUpperCase() || '?';
    const tailorLabel = tcvBusyWhat === 'cover' ? 'Writing your cover letter…' : 'Tailoring your resume…';
    // One loud button that moves the application forward: autofill when this
    // page is the form, otherwise Start Application, which follows the
    // posting's own Apply button out to the company's ATS. Tailoring lives in
    // the Resume card either way.
    body.innerHTML = `
      <div class="tcv-card tcv-job-card">
        <div class="tcv-job-main">
          <div class="tcv-job-avatar${job.logo ? ' tcv-has-logo' : ''}" id="tcvJobAvatar">${job.logo
            ? `<img src="${esc(job.logo)}" alt="" referrerpolicy="no-referrer">` : esc(initial)}</div>
          <div class="tcv-job-text">
            <div class="tcv-job-title">${esc(job.role || 'This job')}</div>
            ${job.company ? `<div class="tcv-job-meta tcv-job-company">${esc(job.company)}</div>` : ''}
          </div>
        </div>
      </div>
      ${profileOnboarded ? '' : `
      <div class="tcv-af-note tcv-af-setup">
        Set up your profile once (about 5 minutes) — autofill answers every
        application from it. <a href="#" id="tcvAfSetupProfile">Set up profile →</a>
      </div>`}
      ${hasForm() ? `
      <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvAfFillBtn">Autofill this application <span aria-hidden="true">▸</span></button>` : `
      <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvStartAppBtn">Start Application <span aria-hidden="true">▸</span></button>`}
      <div class="tcv-card tcv-resume-card">
        <div class="tcv-card-head">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>
          <span>Resume</span>
        </div>
        <a class="tcv-resume-file" href="${BASE_URL}/extension#ext-base-resume" target="_blank" title="Change base resume">
          <span class="tcv-resume-name">${esc(baseResumeName || 'Base resume')}</span>
          <span class="tcv-chev" aria-hidden="true">›</span>
        </a>
        <div class="tcv-match" id="tcvMatch">
          <div class="tcv-ring-wrap">
            <svg class="tcv-ring" width="64" height="64" viewBox="0 0 64 64">
              <defs>
                <linearGradient id="tcvMatchGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stop-color="#4f7fff"></stop>
                  <stop offset="100%" stop-color="#c9b8ff"></stop>
                </linearGradient>
              </defs>
              <circle class="tcv-ring-track" cx="32" cy="32" r="${MATCH_RING_R}"></circle>
              <circle class="tcv-ring-bar" id="tcvMatchRing" cx="32" cy="32" r="${MATCH_RING_R}"
                      style="stroke-dasharray:${MATCH_RING_C};stroke-dashoffset:${MATCH_RING_C}"></circle>
            </svg>
            <span class="tcv-match-value" id="tcvMatchBefore">…</span>
          </div>
          <div class="tcv-match-text">
            <div class="tcv-match-verdict" id="tcvMatchVerdict">Checking your match…</div>
            <div class="tcv-match-sub" id="tcvMatchSub">Skill match for this job</div>
          </div>
        </div>
        <button class="tcv-btn tcv-btn-outline-accent" id="tcvTailorBtn">${tcvBusy ? tailorLabel : '<span class="tcv-dl-circle" aria-hidden="true"><svg class="tcv-dl-arrow" viewBox="0 0 384 512"><path d="M169.4 470.6c12.5 12.5 32.8 12.5 45.3 0l160-160c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L224 370.8 224 64c0-17.7-14.3-32-32-32s-32 14.3-32 32l0 306.7L54.6 265.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3l160 160z"/></svg><span class="tcv-dl-tray"></span></span><span>Download tailored resume</span>'}</button>
      </div>
      <div id="tcvResultSlot"></div>
      <button class="tcv-card tcv-row-card" id="tcvCoverBtn" type="button">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H6a2 2 0 00-2 2v12a2 2 0 002 2h12a2 2 0 002-2v-5"/><path d="M17.5 2.5a2.1 2.1 0 013 3L12 14l-4 1 1-4z"/></svg>
        <span class="tcv-row-title">Cover Letter</span>
        <span class="tcv-row-meta">Write one <span class="tcv-chev" aria-hidden="true">›</span></span>
      </button>
    `;

    // On a page that is BOTH a posting and an application form, autofill leads
    // and the resume actions stay where they were — one view, no mode switch.
    // A logo that fails to load (moved, blocked) falls back to the initial.
    const logoImg = body.querySelector('#tcvJobAvatar img');
    if (logoImg) {
      logoImg.addEventListener('error', () => {
        const box = logoImg.parentElement;
        if (!box) return;
        box.classList.remove('tcv-has-logo');
        box.textContent = initial;
      }, { once: true });
    }

    const fillBtn = body.querySelector('#tcvAfFillBtn');
    if (fillBtn) fillBtn.addEventListener('click', () => runAutofill());
    const startBtn = body.querySelector('#tcvStartAppBtn');
    if (startBtn) startBtn.addEventListener('click', () => startApplication());
    mountResumeToggle(fillBtn || startBtn);
    const setupLink = body.querySelector('#tcvAfSetupProfile');
    if (setupLink) setupLink.addEventListener('click', (e) => { e.preventDefault(); openOnboarding(); });


    // Both actions run off the same JD and the same stored base resume, so the cover
    // letter costs the user nothing extra to set up — it is the same click, once more.
    const btn = body.querySelector('#tcvTailorBtn');
    const coverBtn = body.querySelector('#tcvCoverBtn');
    if (tcvBusy) {
      btn.disabled = true;
      coverBtn.disabled = true;
    } else {
      btn.addEventListener('click', () => runTailor(job, label));
      coverBtn.addEventListener('click', () => runCoverLetter(job, label));
    }
    loadBeforeScore(job);
    if (!hasForm()) onFrameFormFound();
  }

  // ── Start Application ────────────────────────────────
  // Starts the apply agent (src/agent/): it presses the posting's Apply,
  // follows it to the company's site, fills each page, and stops at the review
  // page. The posting's Apply is found by src/agent/apply.js — looked up at
  // click time, because LinkedIn paints the top card's buttons after the
  // description and swaps them without a reload when the job changes.

  function startApplication() {
    if (!AF || !AF.agent) {
      globalStatus.className = 'tcv-status-text tcv-error';
      globalStatus.textContent = "✗ Couldn't start the application here — use the Apply button on the page.";
      track('start_application_missing', { host: location.hostname });
      return;
    }
    startAgent({ fromPosting: true });
  }

  // ── Applying with the tailored resume ────────────────────────────────
  //
  // With the panel's switch on, an application gets the resume tailored for
  // its job: one already tailored (on this page or on the posting it came
  // from), or one tailored now. The worker keeps them (background.js,
  // "Tailored resumes") and hands the upload the right file. Never another
  // job's, and a tailor that fails falls back to the base resume, said plainly.

  /** The job this page is for, every way we know it: this page, the posting it came from. */
  async function jobsForResume() {
    const urls = [location.href, backToPostingHref()].filter(Boolean);
    const out = [];
    const add = (job) => {
      if (!job || !job.jd_string || out.some(j => j.jd_string === job.jd_string)) return;
      out.push({ jd_string: job.jd_string, role: job.role || '', company: job.company || '',
                 url: job.url || location.href, urls: urls.concat(job.url ? [job.url] : []) });
    };
    // This page first. lastJob only when this page shows none: it may be a
    // posting the person has since left, and its resume must not go up here.
    let here = null;
    try { here = extractJob(); } catch (_) { here = null; }
    add(here || lastJob);
    add(applicationJob);
    // Looked up once per page: a miss can mean fetching the page again.
    if (!out.length && recallTriedFor !== location.href) {
      recallTriedFor = location.href;
      try { add(await findJobForApplication()); } catch (_) { /* nothing found */ }
    }
    return out;
  }

  /** Worth starting a tailor from: the page has an upload, or its form is in a frame we can't see into. */
  function pageTakesUpload() {
    return !!(document.querySelector('input[type="file"]') || (!applyForm && applyFrame));
  }

  function tailorFailNote(code) {
    if (!code) return '';
    if (code === 'upgrade_required') return 'No tailors left, so your base resume was used.';
    if (code === 'not_logged_in') return 'Signed out of TailorCV, so your base resume was used.';
    if (code === 'no_job') return 'No job description was found here, so your base resume was used.';
    return "Couldn't tailor your resume for this job, so your base resume was used.";
  }

  /**
   * Which resume this fill uploads: { id, pending } for a tailored one (still
   * being made when pending — the upload waits for it), or { id: null, note }
   * for the base resume. `agent`: the agent's run, which may use the tailor its
   * Start Application began.
   */
  async function resumeForFill(agent) {
    if (!useTailored) return { id: null, note: '' };
    try {
      const jobs = await jobsForResume();
      let res = await sendMessage({ type: 'TAILORED_FIND', jobs, agent: !!agent });
      let hit = res && res.data;
      if (!hit && jobs.length && pageTakesUpload()) {
        res = await sendMessage({ type: 'TAILOR_FOR_APPLY', job: jobs[0] });
        hit = res && res.data;
      }
      if (hit && (hit.ready || hit.pending)) return { id: hit.id, pending: !!hit.pending, note: '' };
      return { id: null, note: tailorFailNote(hit ? hit.code : (jobs.length ? '' : 'no_job')) };
    } catch (e) {
      console.warn('[TailorCV] could not pick the tailored resume —', e && e.message);
      return { id: null, note: tailorFailNote('failed') };
    }
  }

  /**
   * Start Application / Apply with agent: begin tailoring now, so the resume
   * is ready by the time the agent reaches the upload (it clicks Apply, signs
   * up and fills the profile meanwhile). `extraUrl`: where Apply leads.
   */
  async function tailorAheadForAgent(extraUrl) {
    if (!useTailored) return;
    try {
      const jobs = await jobsForResume();
      if (!jobs.length) return;
      const job = jobs[0];
      if (extraUrl) job.urls.push(extraUrl);
      sendMessage({ type: 'TAILOR_FOR_APPLY', job, handoff: true });
    } catch (e) {
      console.warn('[TailorCV] could not start tailoring for the agent —', e && e.message);
    }
  }

  // The switch, drawn under the main Start Application / Autofill button.
  function mountResumeToggle(afterEl) {
    if (!afterEl || !afterEl.parentNode) return;
    const holder = document.createElement('div');
    holder.innerHTML = `
      <label class="tcv-resume-toggle" title="Upload a resume tailored for this job instead of your base resume">
        <span class="tcv-resume-toggle-text">
          <span class="tcv-resume-toggle-title">Apply with tailored resume</span>
          <span class="tcv-resume-toggle-sub" id="tcvTailoredSub"></span>
        </span>
        <input type="checkbox" id="tcvUseTailored"${useTailored ? ' checked' : ''}>
        <span class="tcv-switch-track" aria-hidden="true"></span>
      </label>`;
    const label = holder.firstElementChild;
    afterEl.parentNode.insertBefore(label, afterEl.nextSibling);
    const input = label.querySelector('#tcvUseTailored');
    input.addEventListener('change', () => {
      useTailored = input.checked;
      try { chrome.storage.local.set({ [USE_TAILORED_KEY]: useTailored }); } catch (e) { /* kept for this page */ }
      track('tailored_resume_toggled', { enabled: useTailored });
      paintResumeToggle();
    });
    tailoredLookup = null;
    paintResumeToggle();
    jobsForResume()
      .then(jobs => sendMessage({ type: 'TAILORED_FIND', jobs }).then(res => ({ jobs: jobs.length, hit: res && res.data })))
      .then((found) => { tailoredLookup = found; paintResumeToggle(); })
      .catch(() => {});
  }

  function paintResumeToggle() {
    const sub = document.getElementById('tcvTailoredSub');
    if (!sub) return;
    const hit = tailoredLookup && tailoredLookup.hit;
    let text;
    if (!useTailored) text = 'Your base resume will be uploaded';
    else if (!tailoredLookup) text = 'Checking for a tailored resume…';
    else if (hit && hit.ready) text = '✓ Tailored for this job';
    else if (hit && hit.pending) text = 'Tailoring for this job…';
    else if (hit && hit.failed) {
      text = hit.code === 'upgrade_required'
        ? 'No tailors left — your base resume will be uploaded'
        : 'Tailoring failed — your base resume will be uploaded';
    } else if (!tailoredLookup.jobs) text = 'No job description here — your base resume will be uploaded';
    else text = 'Tailors your resume for this job first';
    sub.textContent = text;
  }

  // Fires immediately whenever a job is detected — deterministic and LLM-free
  // server-side, so this should resolve within a second or two, well before
  // the user has decided whether to click "Tailor & Download."
  function loadBeforeScore(job) {
    const matchEl = body.querySelector('#tcvMatchBefore');
    sendMessage({ type: 'GET_SKILL_MATCH', jd_string: job.jd_string }).then((res) => {
      if (!matchEl.isConnected) return; // user already moved to a different job/state
      if (res.code === 'no_base_resume') {
        // The base resume was there when the panel loaded but has since been
        // deleted (e.g. from the website in another tab) — the Tailor/Cover
        // Letter buttons on screen would just fail, so send the user straight
        // to the real "set one up" page instead of a stale, broken job view.
        sessionReady = false;
        renderNoBaseResume();
        return;
      }
      const score = res.data && typeof res.data.score === 'number' ? res.data.score : null;
      if (score === null) {
        // The scorer found no named hard skills in this posting (common on
        // founder / generalist / "culture" JDs), so there is nothing to match
        // against. Say so plainly instead of leaving a broken-looking empty bar.
        paintMatchUnavailable();
        return;
      }
      job.beforeScore = score;
      paintMatch(score);
    });
  }

  // The bar and its colour carry the verdict, so the number does not have to: a bare
  // "38%" leaves the user guessing whether that is bad. Red < 40, amber < 70, green up.
  function paintMatch(score) {
    const wrap = body.querySelector('#tcvMatch');
    const valueEl = body.querySelector('#tcvMatchBefore');
    const ringEl = body.querySelector('#tcvMatchRing');
    const verdictEl = body.querySelector('#tcvMatchVerdict');
    if (!wrap || !valueEl || !ringEl) return;
    const level = score < 40 ? 'low' : score < 70 ? 'mid' : 'high';
    wrap.classList.remove('tcv-na', 'tcv-low', 'tcv-mid', 'tcv-high');
    wrap.classList.add('tcv-' + level);
    valueEl.textContent = String(score);
    if (verdictEl) verdictEl.textContent = { low: 'Low', mid: 'Medium', high: 'High' }[level] + ' Resume Match';
    const pct = Math.max(2, Math.min(100, score));
    requestAnimationFrame(() => { ringEl.style.strokeDashoffset = String(MATCH_RING_C * (1 - pct / 100)); });
  }

  function paintMatchUnavailable() {
    const wrap = body.querySelector('#tcvMatch');
    const valueEl = body.querySelector('#tcvMatchBefore');
    if (!wrap || !valueEl) return;
    wrap.classList.remove('tcv-low', 'tcv-mid', 'tcv-high');
    wrap.classList.add('tcv-na');
    valueEl.textContent = '–';
    // Say why the ring is empty so the card does not read as a bug.
    const verdictEl = body.querySelector('#tcvMatchVerdict');
    const subEl = body.querySelector('#tcvMatchSub');
    if (verdictEl) verdictEl.textContent = 'No skills to match';
    if (subEl) subEl.textContent = 'This posting lists no specific skills — you can still tailor to it.';
  }

  // The backend gives no incremental progress events for a single tailor
  // request, so this eases toward ~92% over the typical request duration and
  // snaps to 100% the moment the response actually comes back — reads as
  // real progress (ring + live number) without lying about a completion
  // time we can't know in advance.
  function setProgress(pct) {
    const clamped = Math.max(0, Math.min(100, pct));
    progressBar.style.strokeDashoffset = String(PROGRESS_CIRCUMFERENCE * (1 - clamped / 100));
    progressPct.textContent = Math.round(clamped) + '%';
  }

  // Clears whatever the previous run left showing (tick / score card), so a
  // fresh tailor request starts from a clean slate.
  function hideSuccessExtras() {
    clearTimeout(successTickTimer);
    successTick.classList.remove('tcv-visible');
    scoreCard.classList.remove('tcv-visible');
  }

  function startProgress() {
    hideSuccessExtras();
    progressWrap.classList.add('tcv-visible');
    progressBar.style.transition = 'stroke-dashoffset 0.2s linear';
    setProgress(0);
    const startedAt = performance.now();
    clearInterval(progressTimer);
    progressTimer = setInterval(() => {
      const elapsedSeconds = (performance.now() - startedAt) / 1000;
      setProgress(92 * (1 - Math.exp(-elapsedSeconds / 7.5))); // eases toward 92% (2x speed), never quite reaches it
    }, 150);
  }

  function finishProgress(success) {
    clearInterval(progressTimer);
    progressBar.style.transition = 'stroke-dashoffset 0.4s ease';
    setProgress(100);
    // Let the ring visibly finish filling, then fade it out — the success tick
    // (if any) takes over from here; runTailor() triggers that separately once
    // it knows the before/after scores.
    setTimeout(() => progressWrap.classList.remove('tcv-visible'), success ? 500 : 700);
  }

  // An <img>-loaded SVG can't be scripted, but we don't need to control this
  // one's playback frame-by-frame like the lock — it just needs to play once
  // and go away, so inlining is only needed for the fallback-detection pattern
  // shared with the other icons in this file (fetch, fall back to <img> on
  // any failure rather than showing nothing).
  async function showSuccessTick(beforeScore, afterScore) {
    successTick.classList.add('tcv-visible');
    successTick.innerHTML = '';
    const svgUrl = chrome.runtime.getURL('icons/success-check.svg');
    try {
      const res = await fetch(svgUrl);
      if (!res.ok) throw new Error(`fetch ${svgUrl} → HTTP ${res.status}`);
      const svgText = await res.text();
      if (!successTick.isConnected) return;
      successTick.innerHTML = svgText;
    } catch (e) {
      console.warn('[TailorCV] success tick fallback:', e);
      if (successTick.isConnected) successTick.innerHTML = `<img src="${svgUrl}" alt="">`;
    }
    clearTimeout(successTickTimer);
    successTickTimer = setTimeout(() => {
      successTick.classList.remove('tcv-visible');
      showScoreCard(beforeScore, afterScore);
    }, 2200);
  }

  function showScoreCard(beforeScore, afterScore) {
    if (typeof afterScore !== 'number') return; // nothing meaningful to show
    scoreBeforeEl.textContent = typeof beforeScore === 'number' ? beforeScore + '%' : '—';
    scoreAfterEl.textContent = afterScore + '%';
    scoreCard.classList.add('tcv-visible');
  }

  /* Skills this job asked for that the resume evidences nowhere.
     The optimizer refuses to write these in — claiming a tool the candidate has
     never touched clears the filter and then collapses in the interview. But it
     is information the candidate needs: some of these they genuinely have and
     simply never wrote down. The website lets them tick those; the extension
     used to discard the list entirely, so they never even knew. */
  function showSkillPanel(added, gaps, auto) {
    const host = document.getElementById('tcv-skill-gaps');
    if (host) host.remove();

    // Which list to show depends on the server's policy. By default every skill
    // the job asks for is written straight onto the resume, so there is nothing
    // to ASK about — but the user should still see what changed. If the site is
    // switched back to confirm-first, `gaps` is what comes through instead.
    const showingAdded = Array.isArray(added) && added.length > 0;
    const skills = showingAdded ? added : (Array.isArray(gaps) ? gaps : []);
    if (!skills.length) return;

    const box = document.createElement('div');
    box.id = 'tcv-skill-gaps';
    box.className = 'tcv-skill-gaps';

    const title = document.createElement('div');
    title.className = 'tcv-skill-gaps-title';
    // Gaps are NOT additions. This branch runs when nothing was added and what
    // came through is `gaps` - skills this job asks for that the resume does
    // not evidence, which we deliberately withheld. Titling them "Skills
    // Added" told the candidate we had put them on the resume; they would find
    // out otherwise in a screening call, which is the precise failure the
    // evidence gate exists to prevent.
    title.textContent = showingAdded
      ? `Added ${skills.length} skill${skills.length === 1 ? '' : 's'} from this job`
      : `This job also asks for ${skills.length} skill${skills.length === 1 ? '' : 's'}`;
    box.appendChild(title);

    const list = document.createElement('div');
    list.className = 'tcv-skill-gaps-pills';
    skills.slice(0, 8).forEach(function (skill) {
      const pill = document.createElement('span');
      pill.className = 'tcv-skill-gap-pill' + (showingAdded ? ' added' : '');
      pill.textContent = skill;          // textContent, never innerHTML
      list.appendChild(pill);
    });
    box.appendChild(list);

    const note = document.createElement('div');
    note.className = 'tcv-skill-gaps-note';
    note.textContent = showingAdded
      ? (auto
          ? 'Added automatically — you turned this on. Switch it off in your account menu to be asked instead.'
          : 'Added to your resume. Remove any you would rather not be asked about in the interview.')
      : 'Not added — your resume does not show these. If you do have any, add them ' +
        'once on thetailorcv.com and every future tailor will include them.';
    box.appendChild(note);

    if (scoreCard && scoreCard.parentNode) {
      scoreCard.parentNode.insertBefore(box, scoreCard.nextSibling);
    }
  }

  // Compact bullet-level diff for the sidebar. Only reworded/new bullets are
  // shown (unchanged ones add no information and the sidebar is narrow); the
  // roomier "See what changed" modal on the web editor shows the full picture
  // with word-level highlighting.
  // "See what changed", full size, over the page — the same modal the website's
  // editor opens (static/changes_modal.js, copied in by the build). It runs in
  // an extension page inside a full-viewport frame rather than in this
  // document: the host page's CSS (LinkedIn resets aggressively) can't reach
  // it, and its styles can't leak onto the host page.
  let changesFrame = null;

  function openChangesOverlay(preview) {
    closeChangesOverlay();
    const url = chrome.runtime.getURL('changes.html');
    const frame = document.createElement('iframe');
    frame.id = 'tailorcv-changes-frame';
    frame.src = url;
    frame.setAttribute('title', 'What changed in your resume');
    frame.setAttribute('allowtransparency', 'true');
    frame.style.cssText = 'position:fixed!important;inset:0!important;width:100vw!important;' +
      'height:100vh!important;border:0!important;margin:0!important;padding:0!important;' +
      'z-index:2147483647!important;background:transparent!important;color-scheme:normal!important;';
    frame.addEventListener('load', () => {
      frame.contentWindow.postMessage({ type: 'tcv-changes-open', preview }, new URL(url).origin);
    });
    document.documentElement.appendChild(frame);
    changesFrame = frame;
    track('changes_opened', { host: location.hostname });
  }

  function closeChangesOverlay() {
    if (changesFrame) { changesFrame.remove(); changesFrame = null; }
  }

  window.addEventListener('message', (e) => {
    if (!changesFrame || e.source !== changesFrame.contentWindow) return;
    if (e.data && e.data.type === 'tcv-changes-closed') closeChangesOverlay();
  });

  function showChangesPanel(changes, preview) {
    const existing = document.getElementById('tcv-changes-panel');
    if (existing) existing.remove();
    if (!changes || typeof changes !== 'object') return;

    const entries = Array.isArray(changes.entries) ? changes.entries : [];
    const summary = changes.summary || null;
    const summaryChanged = summary && summary.status !== 'unchanged';
    const entriesWithNotableBullets = entries
      .map(function (e) {
        const bullets = (e.bullets || []).filter(function (b) {
          return b.status === 'reworded' || b.status === 'new';
        });
        return { label: e.label, bullets: bullets };
      })
      .filter(function (e) { return e.bullets.length > 0; });

    if (!summaryChanged && !entriesWithNotableBullets.length) return;

    const panel = document.createElement('div');
    panel.id = 'tcv-changes-panel';
    panel.className = 'tcv-changes-panel';

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'tcv-changes-toggle';
    const toggleLabel = document.createElement('span');
    toggleLabel.textContent = 'See what changed';
    const chevron = document.createElement('span');
    chevron.className = 'tcv-changes-chevron';
    // With the rendered resume in hand, open the editor's full "See what
    // changed" view over the page; without it, expand the short list below.
    chevron.textContent = preview ? '↗' : '▾';
    toggle.append(toggleLabel, chevron);
    toggle.addEventListener('click', function () {
      if (preview) { openChangesOverlay(preview); return; }
      panel.classList.toggle('tcv-changes-open');
    });
    panel.appendChild(toggle);

    const body = document.createElement('div');
    body.className = 'tcv-changes-body';

    function addBulletRow(status, before, after) {
      const row = document.createElement('div');
      row.className = 'tcv-changes-bullet';
      const tag = document.createElement('span');
      tag.className = 'tcv-changes-tag';
      tag.textContent = status;          // textContent, never innerHTML
      row.appendChild(tag);
      if (before) {
        const beforeLine = document.createElement('div');
        beforeLine.className = 'tcv-changes-before';
        beforeLine.textContent = before; // textContent, never innerHTML
        row.appendChild(beforeLine);
      }
      const afterLine = document.createElement('div');
      afterLine.className = 'tcv-changes-after';
      afterLine.textContent = after;     // textContent, never innerHTML
      row.appendChild(afterLine);
      body.appendChild(row);
    }

    if (summaryChanged) {
      const label = document.createElement('div');
      label.className = 'tcv-changes-entry-label';
      label.textContent = 'Summary';
      body.appendChild(label);
      addBulletRow(summary.status, summary.before, summary.after);
    }

    entriesWithNotableBullets.forEach(function (e) {
      const label = document.createElement('div');
      label.className = 'tcv-changes-entry-label';
      label.textContent = e.label || '';  // textContent, never innerHTML
      body.appendChild(label);
      e.bullets.forEach(function (b) {
        addBulletRow(b.status, b.before, b.after);
      });
    });

    panel.appendChild(body);

    const anchor = document.getElementById('tcv-skill-gaps') || scoreCard;
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(panel, anchor.nextSibling);
    }
  }

  async function runCoverLetter(job, label) {
    if (tcvBusy || !job) return;
    tcvBusy = true;
    tcvBusyWhat = 'cover';
    refreshJobView();
    globalStatus.className = 'tcv-status-text';
    globalStatus.textContent = `Writing a cover letter for "${label}"…`;
    startProgress();
    track('cover_letter_started', { job_source: job.source });

    const res = await sendMessage({
      type: 'COVER_LETTER',
      payload: {
        jd_string: job.jd_string,
        role: job.role,
        company: job.company,
        url: window.location.href,
      },
    });

    finishProgress(!res.error);
    tcvBusy = false;

    if (res.code === 'upgrade_required') {
      quotaExceeded = true;
      globalStatus.className = 'tcv-status-text';
      globalStatus.textContent = '';
      track('cover_letter_upgrade_required');
      renderUpgradePrompt();
      return;
    }

    if (res.code === 'no_base_resume') {
      sessionReady = false;
      globalStatus.className = 'tcv-status-text';
      globalStatus.textContent = '';
      renderNoBaseResume();
      return;
    }

    globalStatus.className = res.error ? 'tcv-status-text tcv-error' : 'tcv-status-text tcv-ok';
    globalStatus.textContent = res.error
      ? `✗ ${label}: ${res.error}`
      : `✓ Downloaded cover letter for "${label}"`;
    // No skill-match score for a cover letter — showSuccessTick() with no
    // afterScore plays the tick and simply skips the score card afterward.
    if (!res.error) showSuccessTick();
    track(res.error ? 'cover_letter_failed' : 'cover_letter_downloaded', { error: res.error });

    if (sessionReady) refreshJobView();
  }

  async function runTailor(job, label) {
    if (tcvBusy || !job) return;
    const jobUrl = window.location.href; // snapshot now — navigation shouldn't retag this request
    tcvBusy = true;
    tcvBusyWhat = 'tailor';
    refreshJobView(); // re-render current button as disabled/"busy"
    globalStatus.className = 'tcv-status-text';
    globalStatus.textContent = `Tailoring "${label}"… this can take up to a minute.`;
    startProgress();
    track('tailor_started', { job_source: job.source });

    const res = await sendMessage({
      type: 'TAILOR_AND_DOWNLOAD',
      payload: {
        jd_string: job.jd_string,
        role: job.role,
        company: job.company,
        url: jobUrl,
      },
    });

    finishProgress(!res.error);
    tcvBusy = false;

    if (res.code === 'upgrade_required') {
      quotaExceeded = true;
      globalStatus.className = 'tcv-status-text';
      globalStatus.textContent = '';
      track('tailor_upgrade_required');
      renderUpgradePrompt();
      return;
    }

    if (res.code === 'no_base_resume') {
      sessionReady = false;
      globalStatus.className = 'tcv-status-text';
      globalStatus.textContent = '';
      renderNoBaseResume();
      return;
    }

    if (res.error) {
      globalStatus.className = 'tcv-status-text tcv-error';
      globalStatus.textContent = `✗ ${label}: ${res.error}`;
      track('tailor_failed', { error: res.error });
    } else if (res.data && res.data.pendingSkillChoice) {
      // Download is held until the user answers the skills pop-up. Stay busy so
      // a second tailor can't start underneath it.
      tcvBusy = true;
      globalStatus.className = 'tcv-status-text';
      globalStatus.textContent = `Almost done — pick the skills to add for "${label}".`;
      const gaps = Array.isArray(res.data.skillGaps) ? res.data.skillGaps : [];
      track('skill_prompt_shown', { skill_gap_count: gaps.length });
      showSkillPrompt(gaps, res.data, (added, error, rerendered) => {
        tcvBusy = false;
        if (error) {
          globalStatus.className = 'tcv-status-text tcv-error';
          globalStatus.textContent = `✗ ${label}: ${error}`;
        } else {
          // Skills were added: the preview is the re-rendered resume, same scores.
          if (rerendered && res.data.preview) {
            res.data.preview = Object.assign({}, res.data.preview, rerendered);
          }
          finishTailorSuccess(job, label, res.data, added, false);
        }
        if (sessionReady) refreshJobView();
      });
    } else {
      const added = (res.data && Array.isArray(res.data.skillsAdded)) ? res.data.skillsAdded : [];
      finishTailorSuccess(job, label, res.data, added, !!(res.data && res.data.autoAddSkills));
    }

    // Refresh whichever job is on screen now that we're free to tailor again.
    if (sessionReady) refreshJobView();
  }

  function finishTailorSuccess(job, label, data, added, auto) {
    globalStatus.className = 'tcv-status-text tcv-ok';
    globalStatus.textContent = `✓ Downloaded resume for "${label}"`;
    const after = data && typeof data.afterScore === 'number' ? data.afterScore : null;
    showSuccessTick(job.beforeScore, after);
    showSkillPanel(added, [], auto);
    showChangesPanel(data && data.changes, data && data.preview);
    track('tailor_downloaded', {
      before_score: job.beforeScore,
      after_score: after,
      skills_added_count: added.length,
      auto_add_skills: auto,
    });
  }

  function setAutoSkillsSwitch(on) {
    const input = sb && sb.querySelector('#tcvAutoSkills');
    if (input) input.checked = !!on;
  }

  /* Post-tailor skills pop-up — the extension's version of the website editor's
     "tick the skills you have" dialog. The optimizer never writes a JD skill
     the resume doesn't evidence; this is where the candidate adds the ones they
     genuinely have. The PDF download waits on the answer, so the file they get
     is the final one. `done(added, error)` fires once, after the download. */
  function showSkillPrompt(gaps, data, done) {
    const old = document.getElementById('tcv-skill-prompt');
    if (old) old.remove();
    const oldPanel = document.getElementById('tcv-skill-gaps');
    if (oldPanel) oldPanel.remove();

    const selected = new Set();
    const box = document.createElement('div');
    box.id = 'tcv-skill-prompt';
    box.className = 'tcv-skill-prompt';

    const title = document.createElement('div');
    title.className = 'tcv-skill-prompt-title';
    title.textContent = `This job asks for ${gaps.length} skill${gaps.length === 1 ? '' : 's'} your resume doesn't show`;
    const sub = document.createElement('div');
    sub.className = 'tcv-skill-prompt-sub';
    sub.textContent = 'Tick the ones you genuinely have and could defend in an interview — we\'ll add them to your resume.';
    box.append(title, sub);

    const pills = document.createElement('div');
    pills.className = 'tcv-skill-prompt-pills';
    gaps.forEach(function (skill) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'tcv-skill-prompt-pill';
      pill.setAttribute('aria-pressed', 'false');
      pill.textContent = skill;          // textContent, never innerHTML
      pill.addEventListener('click', function () {
        const on = pill.getAttribute('aria-pressed') === 'true';
        pill.setAttribute('aria-pressed', on ? 'false' : 'true');
        if (on) selected.delete(skill); else selected.add(skill);
        refresh();
      });
      pills.appendChild(pill);
    });
    box.appendChild(pills);

    const actions = document.createElement('div');
    actions.className = 'tcv-skill-prompt-actions';
    const addSel = makeBtn('tcv-skill-btn tcv-skill-btn-primary', 'Add skills');
    const addAll = makeBtn('tcv-skill-btn', 'Add all skills');
    const addAuto = makeBtn('tcv-skill-btn', 'Add all skills automatically');
    actions.append(addSel, addAll, addAuto);
    box.appendChild(actions);

    const note = document.createElement('div');
    note.className = 'tcv-skill-gaps-note';
    note.textContent = '"Automatically" adds every missing skill on all future tailors without asking. ' +
      'Turn it off any time from your account menu.';
    box.appendChild(note);

    const notNow = makeBtn('tcv-skill-notnow', 'Not now — download without adding');
    box.appendChild(notNow);

    const buttons = [addSel, addAll, addAuto, notNow];
    function makeBtn(cls, text) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.textContent = text;
      return b;
    }
    function refresh() {
      addSel.disabled = selected.size === 0;
      addSel.textContent = selected.size
        ? `Add ${selected.size} skill${selected.size === 1 ? '' : 's'}`
        : 'Add skills';
    }
    function setBusy(busy) { buttons.forEach(function (b) { b.disabled = busy; }); if (!busy) refresh(); }

    async function submit(skills, enableAuto, btn, via) {
      const original = btn.textContent;
      setBusy(true);
      btn.textContent = 'Adding…';
      const res = await sendMessage({
        type: 'ADD_SKILLS',
        payload: { saved_resume_id: data.savedResumeId, skills: skills, enable_auto: enableAuto },
      });
      if (res.error) {
        btn.textContent = original;
        setBusy(false);
        note.className = 'tcv-skill-gaps-note tcv-error';
        note.textContent = res.error;
        return;
      }
      if (enableAuto) setAutoSkillsSwitch(true);
      track('skill_prompt_added', { via: via, count: skills.length, enable_auto: enableAuto });
      box.remove();
      done((res.data && res.data.added) || skills, null, res.data && res.data.preview);
    }

    addSel.addEventListener('click', function () { submit(Array.from(selected), false, addSel, 'selected'); });
    addAll.addEventListener('click', function () { submit(gaps.slice(), false, addAll, 'all'); });
    addAuto.addEventListener('click', function () { submit(gaps.slice(), true, addAuto, 'auto'); });
    notNow.addEventListener('click', async function () {
      setBusy(true);
      const res = await sendMessage({ type: 'DOWNLOAD_PDF', pdfBase64: data.pdfBase64, filename: data.filename });
      track('skill_prompt_skipped', { skill_gap_count: gaps.length });
      box.remove();
      done([], res.error || null);
    });

    refresh();
    globalStatus.parentNode.insertBefore(box, globalStatus.nextSibling);
    // The download waits on this, so make sure the buttons are on screen.
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // ── State machine ────────────────────────────────────

  // Sites like Naukri, Workday and most gig platforms paint the description with
  // JavaScript after the page loads, so a single read a second in finds nothing and
  // would strand the user on the paste box. Keep re-reading for a few seconds first.
  // extractGen invalidates an in-flight retry chain when the user navigates to
  // another posting, so a late result can't overwrite the new page's panel.
  let extractGen = 0;
  const EXTRACT_TRIES = 10;      // ~8s of watching before we ask the user
  const EXTRACT_EVERY = 800;

  // LinkedIn's /jobs/collections view (list + detail panel) never renders the
  // detail pane's JD on this soft nav — confirmed by diagnostic logging (every
  // extractor layer still misses after a full 32s watch), so unlike every other
  // board here, waiting longer buys nothing on this one path. A hard reload
  // reliably lands on a warmer render instead — confirmed by hand. Given a
  // reload after only a couple of tries (~2.4s, past LinkedIn's own
  // pushState/currentJobId routing settle time — see the 1200ms debounce on
  // the URL-change observer below) rather than the normal EXTRACT_TRIES budget,
  // since sitting through the full ~8s here would just be a longer wait for
  // the same, already-known outcome. Deliberately scoped to just this one
  // path: every other declared board (manifest.json) matches its entire
  // domain, not just single-posting pages, so a broader gate here (e.g. "any
  // declared adapter host") previously also reloaded Workday application
  // forms mid-fill (wiping answers) and Wellfound-style job LIST pages
  // (disruptive mid-browse reload) whenever there was nothing to find. Only
  // ever fires once per exact URL (sessionStorage, survives the reload) so a
  // job that's genuinely unreadable falls through to the manual-paste screen
  // instead of reloading forever.
  const LINKEDIN_COLLECTIONS_RELOAD = /^\/jobs\/collections(\/|$)/;
  const LINKEDIN_COLLECTIONS_TRIES = 3;   // ~2.4s, vs the normal ~8s
  function isLinkedInCollectionsPage() {
    return /(^|\.)linkedin\.com$/i.test(location.hostname) && LINKEDIN_COLLECTIONS_RELOAD.test(location.pathname);
  }
  function tryAutoRefreshOnce() {
    if (!isLinkedInCollectionsPage()) return false;
    // Never reload a page holding an application form. On a half-filled form that
    // throws away the user's work — and ours — and it is the single worst thing
    // this extension could do. The LinkedIn collections check above already makes
    // this unreachable in practice; asserted anyway because the cost of being
    // wrong is unrecoverable.
    if (hasForm()) return false;
    const key = 'tailorcv_auto_refreshed:' + location.href;
    try {
      if (sessionStorage.getItem(key)) return false;
      sessionStorage.setItem(key, '1');
    } catch (_) {
      return false;   // sessionStorage unavailable — don't reload blind
    }
    location.reload();
    return true;
  }

  // ── Application autofill ─────────────────────────────────
  //
  // Additive by design. Every function below is new, and the only changes to the
  // existing state machine are: one extra button in renderReady(), and one
  // branch in renderJobFromPage() that shows the apply panel instead of the
  // paste-the-JD box when the page is an application form with no readable
  // description. The four extraction layers are untouched.

  /** Cheap, synchronous: is there an application form in THIS document? */
  function refreshApplyMode() {
    if (!AF) { applyForm = null; return null; }
    try {
      applyForm = AF.isApplicationPage();
    } catch (err) {
      console.warn('[TailorCV] form detection failed —', err && err.message);
      applyForm = null;
    }
    syncTabs();
    return applyForm || (applyFrame ? { fields: new Array(applyFrame.fieldCount), ats: applyFrame.ats, framed: true } : null);
  }

  /**
   * Look for an application form in a sub-frame.
   *
   * Greenhouse and Lever serve the form in an iframe when a company fronts the
   * board with its own domain, so the top document has no form at all and the
   * sync check above finds nothing. The frames announce themselves to the
   * background worker as they load (see discoverFormFrames there), so this is a
   * cheap lookup rather than a broadcast — but it is async, hence separate.
   */
  /** An application form here — in this document, or in a frame (Greenhouse
   *  embedded on careers.airbnb.com, Lever on a company domain). */
  function hasForm() {
    return !!(AF && (applyForm || applyFrame));
  }

  // A frame's form usually renders after this panel has drawn the job view, so
  // the frame announcing it (background.js recordFormFrame) is pushed here and
  // the current view is redrawn with Autofill in it.
  async function onFrameFormFound() {
    if (applyForm || !AF) return;
    const had = !!applyFrame;
    if (!(await checkFrameForm()) || had) return;
    if (!document.getElementById('tailorcv-sidebar')) return;
    if (currentView === 'job' && lastJob) renderReady(lastJob);
    else if (currentView === 'manual' || currentView === 'reading') renderApplyReady();
    syncTabs();
  }

  async function checkFrameForm() {
    if (!AF || applyForm) return null;
    const res = await sendMessage({ type: 'AF_FRAME_DISCOVER' });
    const frames = (res && res.data) || [];
    if (!frames.length) return null;
    applyFrame = frames[0];
    return applyFrame;
  }

  /** Send a message to the frame that holds the form. */
  async function toFrame(payload) {
    if (!applyFrame) return { error: 'no_frame' };
    const res = await sendMessage({
      type: 'AF_FRAME_SEND', frameId: applyFrame.frameId, payload,
    });
    if (res.error) return { error: res.error };
    return res.data || {};
  }

  async function ensureApplyContext() {
    if (applyCtx) return applyCtx;
    const res = await sendMessage({ type: 'AF_GET_CONTEXT' });
    if (res.error) return { error: res.error, code: res.code };
    applyCtx = res.data;
    return applyCtx;
  }

  /** The "form detected" view, for an apply page with no job description. */
  function renderApplyReady(extra) {
    if (agentOwnsPanel()) { drawAgent(); return; }
    currentView = 'apply';
    if (!lastStep) lastStep = stepMarker();
    const page = (extra && extra.page) || 0;
    // A later step of an application we are already filling may have nothing to
    // fill yet; it still gets this view (and its button), not the paste-a-JD box.
    if (!hasForm() && !page) { renderManual(); return; }
    // An agent run paused on an earlier page (a password the user typed, then
    // pressed the form's own Next): its Continue leads, and reads this page.
    const agentPaused = agentPausedHere();
    AF.ui.renderReady(body, applyForm || refreshApplyMode() || { fields: [], ats: 'generic' }, applyCtx, {
      onFill: () => runAutofill(),
      onAutoApply: () => startAutoApply(),
      onAgent: AF.agent ? () => startAgent({}) : null,
      onAgentContinue: agentPaused ? () => agentContinue() : null,
      onTailor: () => renderTailorForApplication(),
      onOpenProfile: () => window.open(PROFILE_URL, '_blank'),
      onSetupProfile: profileOnboarded ? null : () => openOnboarding(),
      onUpgrade: () => window.open(`${BASE_URL}/#pricing`, '_blank'),
    }, { page });
    mountResumeToggle(body.querySelector(agentPaused ? '#tcvAfAgentContinueBtn' : '#tcvAfFillBtn')
      || body.querySelector('#tcvAfFillBtn'));

    // Fetch the context in the background and repaint once. It carries the
    // blockers ("upload your base resume first") and the quota state, and both
    // are worth telling the user BEFORE they click Autofill and wait — finding
    // out afterwards that no resume was on file wastes the click and reads as a
    // failure rather than as something they can fix.
    if (!applyCtx) {
      const gen = extractGen;
      ensureApplyContext().then((ctx) => {
        if (gen !== extractGen || applyBusy || currentView !== 'apply') return;
        if (!ctx || ctx.error) return;
        if (!document.getElementById('tailorcv-sidebar')) return;
        renderApplyReady(extra);
      });
    }
  }

  // ── The form watcher ─────────────────────────────────────
  //
  // Detection used to run exactly once, about a second after the page loaded.
  // That is fine for a static careers page and wrong for Workday, which renders
  // its application seconds later and then moves between steps (My Information,
  // My Experience, Questions…) WITHOUT changing the URL. The single check ran
  // before the form existed and never ran again; the posting's JSON-LD was still
  // on the page, so the panel showed the job view with no Autofill button at all.
  //
  // So the page is watched. Cheaply: mutations are debounced and throttled, and
  // each check first compares a signature built from plain attribute reads (no
  // layout, no field description). Only when that changes is the form actually
  // re-detected and described.

  const WATCH_DEBOUNCE_MS = 700;
  const WATCH_MIN_INTERVAL_MS = 1500;
  const DIAGNOSE_AFTER_MS = 8000;

  let watcherStarted = false;
  let watchTimer = null;
  let lastWatchRun = 0;
  let cheapSignature = '';
  let formSignature = '';
  // The field keys the form had when the last fill finished. A later form whose
  // keys barely overlap with these is the application's next step.
  let lastFillKeys = null;
  let diagnosedUrl = '';

  function startFormWatcher() {
    if (!AF || watcherStarted || !document.body) return;
    watcherStarted = true;
    new MutationObserver(scheduleFormCheck)
      .observe(document.body, { childList: true, subtree: true });
    scheduleFormCheck();
    scheduleDiagnostics();
  }

  function scheduleFormCheck() {
    if (watchTimer) return;
    const sinceLast = Date.now() - lastWatchRun;
    const wait = Math.max(WATCH_DEBOUNCE_MS, WATCH_MIN_INTERVAL_MS - sinceLast);
    watchTimer = setTimeout(() => {
      watchTimer = null;
      lastWatchRun = Date.now();
      try { checkForm(); } catch (err) {
        console.warn('[TailorCV] form watcher error —', err && err.message);
      }
    }, wait);
  }

  /** Attribute-only fingerprint of the fillable controls. No layout reads. */
  // The step a Workday application is on, by its heading ("My Information",
  // "My Experience"). Workday swaps steps without changing the URL, and a step
  // can hold no fields at all until "Add" is pressed — so the field list alone
  // cannot tell the watcher it moved on. '' where there is no such heading.
  //
  // The progress bar's active step first ("current step 4 of 5 Voluntary
  // Disclosures"), then a step heading. Never the <h2> Workday gives the JOB
  // TITLE (data-automation-id="jobTitleHeading"): read as the step, every page
  // had the same "step" ("Senior Associate", PwC Oct 2026), so a real new page
  // was taken for the same one and the sidebar stayed on the last page's results.
  //
  // Oracle names no step in a heading. Its page menu marks the current page, and
  // the URL ends in /apply/section/N; a flow with neither has no marker.
  function stepMarker() {
    const text = el => (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    try {
      if (isOracleFlow()) {
        const pages = oraclePages();
        const section = location.pathname.match(/\/apply\/section\/(\d+)/);
        const at = pages ? pages.at : section && section[1];
        return at ? `page ${at}` : '';
      }
      const active = document.querySelector('[data-automation-id="progressBarActiveStep"]');
      if (active && text(active)) return text(active);
      const scope = '[data-automation-id="applyFlowPage"], [data-automation-id*="applyFlow" i]';
      for (const sel of ['h2:not([data-automation-id="jobTitleHeading"])', 'h3']) {
        const h = document.querySelector(scope.split(', ').map(s => `${s} ${sel}`).join(', '));
        if (h && text(h)) return text(h);
      }
    } catch (e) { /* no marker */ }
    return '';
  }
  let lastStep = '';

  function fillableFingerprint() {
    const sel = window.__tcvFieldProbe && window.__tcvFieldProbe.FILLABLE_SEL;
    if (!sel) return '';
    let nodes;
    try { nodes = document.querySelectorAll(sel); } catch (e) { return ''; }
    let out = stepMarker() + '#' + String(nodes.length);
    for (let i = 0; i < nodes.length && i < 80; i++) {
      const n = nodes[i];
      if (n.closest && n.closest('#tailorcv-sidebar')) continue;
      out += '|' + (n.getAttribute('data-automation-id') || n.getAttribute('name')
                   || n.id || n.tagName);
    }
    return out;
  }

  function fieldKeysOf(form) {
    try {
      return AF.describeFields(form).map(r => r.key).filter(Boolean);
    } catch (e) { return []; }
  }

  function checkForm() {
    if (!document.getElementById('tailorcv-sidebar')) return;
    // Nothing is repainted while a fill runs, or while the user is typing an
    // answer into the panel — a redraw would throw away what they typed.
    // Nor while auto-apply is moving through the steps: it shows each page itself.
    if (applyBusy) return;
    if (auto && auto.active && !auto.paused) return;
    const active = document.activeElement;
    if (active && active.closest && active.closest('#tailorcv-sidebar')
        && /^(input|textarea|select)$/i.test(active.tagName)) return;

    const fp = fillableFingerprint();
    if (fp === cheapSignature) return;
    cheapSignature = fp;

    // A new Workday step after a fill: show it, form or not. Before this, a
    // step with nothing to fill yet ("My Experience": only Add buttons) left
    // the sidebar on the previous page's results with no way forward.
    const step = stepMarker();
    const prevStep = lastStep;
    lastStep = step;
    if (step && prevStep && step !== prevStep
        && (currentView === 'results' || currentView === 'apply')) {
      refreshApplyMode();
      const keysNow = applyForm ? fieldKeysOf(applyForm) : [];
      formSignature = keysNow.slice().sort().join('|');
      onNextStep();
      return;
    }

    const had = !!applyForm;
    refreshApplyMode();
    const keys = applyForm ? fieldKeysOf(applyForm) : [];
    const sig = keys.slice().sort().join('|');
    const changed = sig !== formSignature;
    formSignature = sig;
    if (!applyForm) return;
    // A form with no visible field (SuccessFactors, every section closed) reads
    // the same empty signature before and after it appears: not "changed", and
    // the panel stayed on the paste-a-description box.
    if (!changed) {
      if (!had) onFormAppeared();
      return;
    }

    // Workday passes through a moment with no form between steps (the old one
    // is torn down before the next renders), so the next step arrives as a form
    // "appearing" — and onFormAppeared() leaves the results view alone. Checked
    // first: after a fill, a mostly-new set of fields is the next step, however
    // it arrived. Before this, the sidebar kept page 1's results and only a tab
    // switch redrew it.
    // Where Workday names the step ("My Experience") and the name has not
    // changed, it is the same step however many fields it gained — the page
    // says so, and that outranks a guess from the field list.
    const sameNamedStep = !!step && step === prevStep;
    if (currentView === 'results' && lastFillKeys && !sameNamedStep && isNewStep(lastFillKeys, keys)) {
      onNextStep();
      return;
    }
    if (!had) onFormAppeared();
  }

  /**
   * Whether `now` is a different step of the application rather than the same
   * step with a field or two revealed by an answer. A new step replaces most of
   * the form; a conditional field adds to it. Treating the second as the first
   * would announce "Page 2" every time the user picked "Yes" on something.
   */
  function isNewStep(before, now) {
    const a = new Set(before);
    const shared = now.filter(k => a.has(k)).length;
    return shared / Math.max(before.length, now.length, 1) < 0.5;
  }

  function onFormAppeared() {
    if (currentView === 'job' && lastJob) {
      renderReady(lastJob);             // same job view, now with the button
    } else if (currentView === 'manual' || currentView === 'reading') {
      renderApplyReady();
    }
    // Any other view is left alone: the login form, a run in progress, and
    // results the user is reviewing all take priority over a new button.
  }

  async function onNextStep() {
    let page = 0;
    try { page = await AF.nextPage(); } catch (e) { page = 0; }
    lastFillKeys = null;
    renderApplyReady({ page: page || 2 });
    globalStatus.className = 'tcv-status-text';
    globalStatus.textContent = `Page ${page || 2} of this application — ready to autofill`;
  }

  /**
   * On an apply-shaped URL where no form turns up, print what the page looked
   * like, once. Mirrors logDiagnostics() for the job-description reader: a real
   * page's own markup is worth more than any amount of guessing from outside,
   * and this turns the next unsupported ATS into a one-line fix. console is
   * shared between the page and this script, so it shows in the ordinary
   * DevTools console with no context switching.
   */
  function scheduleDiagnostics() {
    setTimeout(() => {
      if (!AF || applyForm || applyFrame) return;
      if (diagnosedUrl === location.href) return;
      if (!AF.looksLikeApplyUrl || !AF.looksLikeApplyUrl(location.href)) return;
      diagnosedUrl = location.href;
      try {
        const report = AF.diagnose();
        console.groupCollapsed('%c[TailorCV] autofill could not find a form — diagnostics',
                               'color:#7c3aed;font-weight:700');
        console.log(report.summary);
        if (report.roots.length) console.table(report.roots);
        if (report.fields.length) console.table(report.fields);
        if (report.uncovered.length) {
          console.log('controls that look interactive but are not handled:');
          console.table(report.uncovered);
        }
        console.groupEnd();
      } catch (err) {
        console.warn('[TailorCV] diagnostics failed —', err && err.message);
      }
    }, DIAGNOSE_AFTER_MS);
  }

  // `opts.auto`: a page of auto-apply. The result is returned instead of drawn —
  // the auto-apply loop decides whether to move on or pause — and every way out
  // returns { error } so the loop can stop with the reason.
  async function runAutofill(opts) {
    const isAuto = !!(opts && opts.auto);
    if (!AF || applyBusy) return { error: 'busy', decisions: [], counts: {} };
    const form = refreshApplyMode();
    if (!form) {
      globalStatus.className = 'tcv-status-text tcv-error';
      globalStatus.textContent = '✗ No application form found on this page.';
      return { error: 'no_form', decisions: [], counts: {} };
    }

    applyBusy = true;
    currentView = 'running';
    AF.ui.renderRunning(body, AF.ui.PHASE_TEXT.scanning, isAuto ? autoRunningInfo() : null);
    globalStatus.className = 'tcv-status-text';
    globalStatus.textContent = '';
    // No percentage ring here: the scanning view is the progress indicator.
    track('autofill_started', { host: location.hostname, ats: form.ats });

    const runStartedAt = performance.now();
    const ctx = await ensureApplyContext();
    const ctxMs = Math.round(performance.now() - runStartedAt);
    if (!ctx || ctx.error) {
      finishProgress(false);
      applyBusy = false;
      const error = (ctx && ctx.error) || 'Could not load your profile.';
      if (ctx && ctx.code === 'not_logged_in') { refreshFull(); return { error, decisions: [], counts: {} }; }
      globalStatus.className = 'tcv-status-text tcv-error';
      globalStatus.textContent = `✗ ${error}`;
      if (!isAuto) renderApplyReady();
      return { error, decisions: [], counts: {} };
    }

    // The job this form is for, so motivation questions ("Why Anthropic?") are
    // written for it. A copy: the cached context is shared across pages.
    // A manual fill answers the required questions left from the resume, for
    // review; auto-apply's loop makes that same pass itself, once per step.
    // `opts.agent`: the apply agent is driving, and a required Terms box stands
    // between it and the next page (plan.js ticks those, never a marketing box).
    // The resume this fill uploads: tailored for this job when the switch is on.
    const resume = await resumeForFill(!!(opts && opts.agent));
    // `opts.resumePass`: agentFill's fill makes the resume pass inside the run,
    // so it happens in whichever frame holds the form — its own pass needed live
    // decisions and skipped embedded forms (Databricks' Greenhouse, Dec 2026).
    // Not the Workday / Oracle loop's fills: that loop makes the pass itself.
    const agentRun = !!(opts && opts.agent);
    const runCtx = Object.assign({}, ctx, jobContext(), {
      resumePass: !isAuto || !!(opts && opts.resumePass), agentRun,
      resumeId: resume.id || '', resumePending: !!resume.pending,
    });

    // The agent's Stop, pressed while the profile and resume were being read.
    if (agentRun && agentStopRequested) {
      finishProgress(false);
      applyBusy = false;
      return { error: 'stopped', decisions: [], counts: {} };
    }

    let result;
    try {
      // opts.frame: the agent chose the embedded form over a form in this page
      // (a newsletter box beside an embedded Greenhouse application).
      if (applyForm && !(opts && opts.frame && applyFrame)) {
        result = await AF.runAutofill(runCtx, (p) => {
          const text = AF.ui.PHASE_TEXT[p.phase];
          if (text) {
            AF.ui.setPhase(body, p.total && p.done != null
              ? `${text} (${p.done}/${p.total})` : text);
          }
        });
      } else {
        // The form lives in a sub-frame. It runs the identical code path there
        // and sends back serialized decisions — there is no progress streaming
        // across the boundary, so the panel just says what it is doing.
        AF.ui.setPhase(body, AF.ui.PHASE_TEXT.filling);
        result = await toFrame({ type: 'AF_FRAME_APPLY', ctx: runCtx });
      }
    } catch (err) {
      console.error('[TailorCV] autofill failed', err);
      result = { error: String((err && err.message) || err), decisions: [], counts: {} };
    }

    finishProgress(!result.error);
    applyBusy = false;

    // Stopped by the person: not a failure, and nothing to say about it here.
    if (result.error === 'stopped') {
      globalStatus.className = 'tcv-status-text';
      globalStatus.textContent = '';
      return result;
    }

    if (result.error) {
      // A frame that reloaded (iCIMS after a resume upload) is not a failure:
      // what was filled may well be there, so it isn't shown as one.
      const reloaded = frameReloaded(result.error);
      globalStatus.className = reloaded ? 'tcv-status-text' : 'tcv-status-text tcv-error';
      globalStatus.textContent = reloaded
        ? humanFillError(result.error) : `✗ ${humanFillError(result.error)}`;
      track('autofill_failed', { error: result.error, host: location.hostname });
      if (!isAuto) renderApplyReady();
      return result;
    }

    const counts = result.counts || {};
    const filled = (counts.fill || 0) + (counts.document || 0);
    globalStatus.className = result.extensionReloaded ? 'tcv-status-text tcv-error' : 'tcv-status-text tcv-ok';
    // The resume and the AI answers could not be reached: the count would mislead.
    // Which resume went up, when one did: the tailored one, or — wanted but
    // not available — the base one and why.
    const resumeNote = result.resumeUsed === 'tailored' ? ' · tailored resume uploaded'
      : result.resumeUsed === 'base' && useTailored
        ? `. ${resume.note || tailorFailNote(result.resumeFallback) || ''}`.replace(/\. $/, '')
        : '';
    globalStatus.textContent = result.extensionReloaded
      ? '✗ The extension was reloaded — refresh this page, then autofill again.'
      : `✓ Filled ${filled} field${filled === 1 ? '' : 's'}${resumeNote}`;
    track('autofill_completed', {
      host: location.hostname,
      ats: result.ats,
      resume: result.resumeUsed || '',
      field_count: (result.decisions || []).length,
      filled,
      review: counts.suggest || 0,
      ask: counts.ask || 0,
      profile: counts.profile || 0,
      page: result.page || 1,
      duration_ms: Math.round(performance.now() - runStartedAt),
      ctx_ms: ctxMs,
      ...autofillTimingProps(result.timing),
    });
    // Remember what this step looked like, so the watcher can tell the next
    // Workday step (most fields replaced) from the same step gaining a field.
    // Also resynchronise its signatures: the fill itself mutated the DOM, and that
    // must not read as "the form changed".
    // Read from the page AS IT IS NOW, not the form found before the run: the
    // run itself adds blocks (Workday's Work Experience / Education "Add"), and
    // compared with the pre-run field list those read as a whole new step —
    // the results were replaced by "Page 2 — ready to autofill" (NVIDIA).
    refreshApplyMode();
    if (applyForm) {
      lastFillKeys = fieldKeysOf(applyForm);
      formSignature = lastFillKeys.slice().sort().join('|');
      cheapSignature = fillableFingerprint();
    }
    // The step just filled. Recorded here, not only by the watcher: a form that
    // arrived by another path never passed through it, and without a previous
    // step the move to the next one went unnoticed.
    lastStep = stepMarker();
    if (!isAuto) renderApplyResults(result);
    return result;
  }

  // ── Auto-apply ──────────────────────────────────────────────
  //
  // Workday and Oracle: fill the page, check nothing required is left, press
  // Save and Continue (Oracle: Next), wait for the next step, repeat — until the
  // page that submits, where it STOPS. It never presses Submit: that is the one
  // step that can't be undone, and the person sends the application themselves.
  // It pauses, listing what is blocking, when a required field is left, the form
  // shows an error, or the page doesn't move on; "Continue auto-apply" picks up
  // from there.

  const AUTO_MAX_PAGES = 12;
  const AUTO_STEP_WAIT_MS = 20000;
  const AUTO_FORM_WAIT_MS = 6000;
  const AUTO_NO_FORM_RETRIES = 2;
  let auto = null;   // { active, paused, stop, pages, result, pausedStep }

  function autoRunningInfo() {
    // The agent's fill, on any site: its Stop ends the run at once, at the
    // fill's next stage (AF.requestStop), not after the page.
    if (agentDriven || agentFilling) {
      return { page: auto && auto.active ? auto.pages : 0, onStop: () => agentStop(),
               stopLabel: 'Stop', stoppingLabel: 'Stopping…' };
    }
    return auto ? { page: auto.pages, onStop: () => stopAutoApply() } : null;
  }

  function autoBanner(state, message, blockers) {
    return {
      state, message, blockers: blockers || [],
      onContinue: () => continueAutoApply(),
      onStop: () => stopAutoApply(),
    };
  }

  async function startAutoApply(fromAgent) {
    if (!AF || applyBusy || (auto && auto.active && !auto.paused)) return;
    agentDriven = !!fromAgent;
    auto = { active: true, paused: false, stop: false, pages: 1, result: null, pausedStep: '', stepFills: 0 };
    track('auto_apply_started', { host: location.hostname, ats: (applyForm || {}).ats });
    await autoLoop(true);
  }

  async function continueAutoApply(opts) {
    if (!AF || applyBusy || !auto) return;
    stopCodeWatch();
    auto.active = true;
    auto.stop = false;
    let forceMoved = !!(opts && opts.moved);
    // Pressed while the code page is still up (Verify takes a few seconds):
    // wait for the page after it, rather than seeing the code boxes and
    // pausing again on the spot.
    if (codeStep()) {
      currentView = 'running';
      applyBusy = true;
      AF.ui.renderRunning(body, 'Waiting for the page after Verify…', autoRunningInfo());
      const until = Date.now() + AFTER_VERIFY_WAIT_MS;
      while (Date.now() < until && !auto.stop && !(await movedPastCode())) {
        await new Promise(r => setTimeout(r, CODE_POLL_MS));
      }
      applyBusy = false;
      if (auto.stop) return finishAuto('stopped', 'Stopped. Carry on by hand, or start auto-apply again.');
      if (codeStep()) return pauseAuto(CODE_STEP_MSG, [], { code: true });
      forceMoved = true;
    }
    // Pressed mid-load: let the new page draw before judging it.
    await waitForStepForm();
    if (agentDriven) agentSync({ kind: 'resumed' });
    // What the person answered on the page during the pause is remembered, so
    // the same question fills itself next time instead of pausing again.
    // Never blocks the resume: a failed save is only logged.
    try {
      const learnable = AF.learnableAnswers((auto.result && auto.result.decisions) || []);
      if (learnable.length) {
        AF.rememberAnswers(learnable).catch(err =>
          console.warn('[TailorCV] auto-apply: could not save answers —', err && err.message));
      }
    } catch (err) {
      console.warn('[TailorCV] auto-apply: could not save answers —', err && err.message);
    }
    // Moved on by hand while paused: this is a new page — fill it first.
    const moved = forceMoved || stepMarker() !== auto.pausedStep;
    if (moved) auto.stepFills = 0;
    await autoLoop(moved);
  }

  function stopAutoApply() {
    if (!auto) return;
    stopCodeWatch();
    auto.stop = true;
    if (auto.paused) finishAuto('stopped', 'Stopped. Carry on by hand, or start auto-apply again.');
  }

  async function autoLoop(fillFirst) {
    auto.paused = false;
    try {
      for (;;) {
        if (auto.stop) return finishAuto('stopped', 'Stopped. Carry on by hand, or start auto-apply again.');
        // A one-time code only the person has (Oracle's "Confirm Your
        // Identity" after the email step): nothing here can fill it, and its
        // button is Verify, not Next — so say so now, not after looking for Next.
        if (codeStep()) return pauseAuto(CODE_STEP_MSG, [], { code: true });
        // Also when the page holds fields the last fill never saw: Workday moves
        // the progress bar first and draws the page a moment later, so a fill
        // can land on a page still empty (NVIDIA: "0 filled", then the gender
        // question appeared). Twice per page at most.
        if (fillFirst || (unfilledFieldsShown() && auto.stepFills < 2)) {
          // A step with nothing to fill (only Add buttons, or the Review page)
          // is checked and moved past as it is.
          let result = hasForm() ? await runAutofill({ auto: true, agent: agentDriven }) : { decisions: [], counts: {} };
          // A page just changed can read as no form for a moment: Barclays
          // paused here on Application Questions, and "Autofill this page" then
          // filled it (Nov 2026). Looked for again before anything pauses.
          for (let again = 0; result.error === 'no_form' && again < AUTO_NO_FORM_RETRIES && !auto.stop; again++) {
            globalStatus.textContent = '';
            await waitForStepForm();
            result = await runAutofill({ auto: true, agent: agentDriven });
          }
          auto.result = result;
          auto.stepFills++;
          if (auto.retryPending) {
            auto.retryPending = false;
            auto.retryChanged = filledCount(result) > 0;
          }
          // The agent's Stop, which ended the fill at its next stage.
          if (auto.stop) return finishAuto('stopped', 'Stopped. Carry on by hand, or start auto-apply again.');
          if (result.error) return pauseAuto(humanFillError(result.error), []);
          if (unfilledFieldsShown() && auto.stepFills < 2) {
            await waitForStepForm();
            fillFirst = true;
            continue;
          }
        }
        fillFirst = false;

        const decisions = (auto.result && auto.result.decisions) || [];
        let blockers = AF.pageBlockers(decisions);
        // Required questions the AI skipped: asked once more per page, with
        // the instruction to answer them, before anything pauses.
        if (blockers.length && auto.forcedStep !== stepKey()) {
          auto.forcedStep = stepKey();
          currentView = 'running';
          applyBusy = true;
          AF.ui.renderRunning(body, 'Answering the required questions left…', autoRunningInfo());
          try {
            const ctx = await ensureApplyContext();
            const forced = await AF.forceAnswers(Object.assign({}, ctx, jobContext()), decisions);
            if (forced.error) console.warn('[TailorCV] auto-apply: forced answers failed —', forced.error);
          } finally {
            applyBusy = false;
          }
          blockers = AF.pageBlockers(decisions);
        }
        if (blockers.length) {
          return pauseAuto('Fill these in — here or on the page — then continue.', blockers);
        }
        if (isFinalStep()) {
          return finishAuto('done', 'Everything is filled. Review the application on this page, then click Submit yourself.');
        }
        if (auto.stop) return finishAuto('stopped', 'Stopped. Carry on by hand, or start auto-apply again.');
        if (auto.pages >= AUTO_MAX_PAGES) {
          return pauseAuto(`Stopped after ${AUTO_MAX_PAGES} pages — check where the application is.`, []);
        }

        const next = await waitForNextButton();
        if (!next) return pauseAuto(`Couldn't find ${nextName()} on this page.`, []);
        // The page drew its fields while we waited for the button: fill them first.
        if (unfilledFieldsShown() && auto.stepFills < 2) { fillFirst = true; continue; }
        // Refused once without a word, and filling the page again changed
        // nothing: a second press would only wait out the same 20 seconds
        // (JPMC's email step). A refusal that said something is pressed again
        // as before — a pick committed late goes through then (Visa).
        if (auto.retriedStep === stepKey() && auto.retrySilent && auto.retryChanged === false) return refusedPause(null);
        // This page as it is left, for the agent's finished screen.
        if (agentDriven) await sendPage(auto.result);
        currentView = 'running';
        applyBusy = true;          // the watcher must not repaint mid-move
        AF.ui.renderRunning(body, 'Saving and moving to the next page…', autoRunningInfo());
        const before = stepKey();
        const shownBefore = pageErrors();   // the click handler may add errors synchronously
        pressButton(next);
        const moved = await waitForNextStep(before, shownBefore);
        applyBusy = false;
        if (!moved.ok) {
          // Refused — with Workday's errors or without a word. Usually a field
          // the fill could not settle in time: the page drawn after the fill,
          // or a pick committed after the press (Visa: "School or University is
          // required" beside a box showing the school). Fill the page again and
          // press once more, once per page; Save and Continue never submits.
          if (auto.retriedStep !== before) {
            auto.retriedStep = before;
            auto.retryErrors = moved.errors || [];
            auto.retrySilent = !auto.retryErrors.length && !invalidFields().length;
            auto.retryPending = true;
            auto.retryChanged = null;
            auto.stepFills = 0;
            auto.forcedStep = null;
            await waitForStepForm();
            fillFirst = true;
            continue;
          }
          return refusedPause(moved.errors);
        }
        auto.pages++;
        auto.retriedStep = null;
        auto.retryChanged = null;
        auto.stepFills = 0;
        fillFirst = true;
        await waitForStepForm();
        lastStep = stepMarker();
        cheapSignature = fillableFingerprint();
      }
    } catch (err) {
      applyBusy = false;
      console.error('[TailorCV] auto-apply failed', err);
      return pauseAuto(`Something went wrong: ${(err && err.message) || err}`, []);
    }
  }

  const CODE_STEP_MSG = 'Enter the verification code you were sent and press Verify on the page — auto-apply carries on by itself once the next page loads.';
  // After a code pause: how often, and how long, to look for the page after
  // Verify; and how long Continue, pressed while the code page is still up,
  // waits for it.
  const CODE_POLL_MS = 1000;
  const CODE_WATCH_MS = 10 * 60 * 1000;
  const AFTER_VERIFY_WAIT_MS = 30000;
  let codeWatch = null;

  function codeStep() {
    try { return !!(AF.agent && AF.agent.hasCodeInput(document)); } catch (e) { return false; }
  }

  /** The code page is gone and the next one has drawn: its Next, its fields, or Review. */
  async function movedPastCode() {
    if (codeStep()) return false;
    refreshApplyMode();
    return !!(nextButton() || isFinalStep() || (applyForm && fieldKeysOf(applyForm).length));
  }

  function stopCodeWatch() {
    if (codeWatch) clearInterval(codeWatch);
    codeWatch = null;
  }

  /**
   * Paused for a code: the person types it and presses Verify on the page.
   * The run carries on by itself once the page after it has drawn — JPMC's
   * "Confirm Your Identity" led to Personal Info, and a Continue pressed while
   * Verify was still loading saw the code boxes, paused again, and stayed.
   */
  function watchForVerify() {
    stopCodeWatch();
    const until = Date.now() + CODE_WATCH_MS;
    let checking = false;
    codeWatch = setInterval(async () => {
      if (!auto || !auto.paused || auto.stop || Date.now() > until) { stopCodeWatch(); return; }
      if (checking || applyBusy) return;
      checking = true;
      try {
        if (await movedPastCode()) {
          stopCodeWatch();
          continueAutoApply({ moved: true });
        }
      } finally {
        checking = false;
      }
    }, CODE_POLL_MS);
  }

  /**
   * Tell the agent's worker how auto-apply stands, and take its record back:
   * the panel's agent view must say "paused" when the loop is paused, not the
   * "filling" it last heard.
   */
  function agentSync(evt) {
    return agentEmit(evt).then((res) => {
      if (res && res.data) agentView = res.data;
      return res;
    }).catch(() => null);
  }

  function filledCount(result) {
    const counts = (result && result.counts) || {};
    return (counts.fill || 0) + (counts.document || 0);
  }

  /** Next was refused, twice or after a refill that changed nothing: say why. */
  function refusedPause(errorsNow) {
    // The same banner again is no NEW error to the second press: the first
    // one's, still on the page, is what Workday is saying.
    const shown = pageErrors();
    const errors = errorsNow || (auto.retryErrors || []).filter(t => shown.includes(t));
    if (errors.length) {
      return pauseAuto(`${atsName()} did not accept this page:`, errors.map(t => ({ label: t, reason: 'fix on the page' })));
    }
    const invalid = invalidFields();
    return invalid.length
      ? pauseAuto(`${atsName()} did not move on — these fields need attention:`,
                  invalid.map(t => ({ label: t, reason: `${atsName()} marked this` })))
      : pauseAuto(`The page didn't move on after ${nextName()} — check it, then continue.`, []);
  }

  function pauseAuto(message, blockers, opts) {
    auto.paused = true;
    auto.pausedStep = stepMarker();
    if (opts && opts.code) watchForVerify();
    if (agentDriven) {
      if (auto.result) sendPage(auto.result);
      agentSync({ kind: 'paused', message, blockers: (blockers || []).map(b => b.label) });
    }
    track('auto_apply_paused', { host: location.hostname, page: auto.pages, blockers: (blockers || []).length });
    renderApplyResults(auto.result || { decisions: [], counts: {} }, autoBanner('paused', message, blockers));
  }

  async function finishAuto(state, message) {
    stopCodeWatch();
    auto.active = false;
    auto.paused = false;
    track(state === 'done' ? 'auto_apply_done' : 'auto_apply_stopped', { host: location.hostname, page: auto.pages });
    const result = auto.result || { decisions: [], counts: {} };
    let banner = autoBanner(state, message, []);
    // The agent's Stop: its own Stopped card, as on any other site.
    if (agentDriven && state === 'stopped' && agentStopRequested && agentView) {
      currentView = 'agent';
      drawAgent();
      globalStatus.textContent = '';
      return;
    }
    if (agentDriven) {
      // The Review page's own answers (usually none) join the earlier pages'
      // before the worker is told it is done; its reply carries them all.
      if (state === 'done' && auto.result) await sendPage(auto.result);
      await agentSync({ kind: state === 'done' ? 'final' : 'stopped' });
      if (state === 'done') banner = agentDoneExtras(banner);
    }
    renderApplyResults(result, banner);
    globalStatus.className = 'tcv-status-text tcv-ok';
    globalStatus.textContent = state === 'done' ? '✓ Ready to submit — review and click Submit' : '';
  }

  // Both of Workday's names for the footer's forward button.
  const NEXT_SEL = '[data-automation-id="pageFooterNextButton"], [data-automation-id="bottom-navigation-next-button"]';

  // Oracle Candidate Experience's footer, from a JPMC capture. Back and Next share
  // a class and only Submit has its own, so Next is known by its name: a button
  // called anything else is never pressed, and that page pauses instead.
  const ORACLE_FOOTER_BUTTON_SEL = '.apply-flow-pagination__button';
  const ORACLE_SUBMIT_SEL = '.apply-flow-pagination__submit-button';
  const ORACLE_NEXT_RE = /^(next|continue|save and continue)\b/i;

  function isOracleFlow() {
    return !!AF && AF.detectAts(location.href) === 'oracle';
  }

  function atsName() { return isOracleFlow() ? 'Oracle' : 'Workday'; }
  function nextName() { return isOracleFlow() ? 'Next' : 'Save and Continue'; }

  /** The page menu ("Application flow: page 4 of 4") as { at, of }, or null. */
  function oraclePages() {
    const links = [...document.querySelectorAll('.apply-flow-navigation-pages__link')];
    const at = links.findIndex(a => a.classList.contains('apply-flow-navigation-pages__link--current'));
    return at < 0 ? null : { at: at + 1, of: links.length };
  }

  /** Oracle's Next, enabled or not. Never Submit, whatever it is called. */
  function oracleNext() {
    for (const b of document.querySelectorAll(ORACLE_FOOTER_BUTTON_SEL)) {
      if (b.matches(ORACLE_SUBMIT_SEL) || !AF.isNodeVisible(b)) continue;
      const name = (b.getAttribute('aria-label') || b.textContent || '').replace(/\s+/g, ' ').trim();
      if (ORACLE_NEXT_RE.test(name) && !/submit/i.test(name)) return b;
    }
    return null;
  }

  /** The last page, by either sign. Checked before any press, so it outranks Next. */
  function oracleIsFinal() {
    const submit = document.querySelector(ORACLE_SUBMIT_SEL);
    if (submit && AF.isNodeVisible(submit)) return true;
    const pages = oraclePages();
    return !!pages && pages.at === pages.of;
  }

  /** The button that moves on ("Save and Continue") — never one that would submit. */
  function nextButton() {
    if (isOracleFlow()) {
      if (oracleIsFinal()) return null;
      const next = oracleNext();
      const off = !next || next.disabled || next.classList.contains('apply-flow-pagination__button--disabled');
      return off ? null : next;
    }
    const b = document.querySelector(NEXT_SEL);
    if (!b || b.closest('#tailorcv-sidebar') || b.disabled) return null;
    return /submit/i.test(b.textContent || '') ? null : b;
  }

  /** The Review page: the footer button submits, or the progress bar says Review. */
  function isFinalStep() {
    if (isOracleFlow()) return oracleIsFinal();
    const b = document.querySelector(NEXT_SEL);
    if (b && /submit/i.test(b.textContent || '')) return true;
    if (document.querySelector('[data-automation-id="pageFooterSubmitButton"]')) return true;
    const active = document.querySelector('[data-automation-id="progressBarActiveStep"]');
    return !!(active && /\breview\b/i.test(active.textContent || ''));
  }

  /**
   * Oracle's steps before the application: /apply/email ("Enter your email
   * address" and the terms), with no page list and no /apply/section/N. Its
   * Next sends that small email form to Oracle — no application exists yet —
   * and the press below that cancels any submit left it doing nothing: JPMC's
   * email step sat 50 s and paused, then moved on at once to "Confirm Your
   * Identity" when pressed by hand.
   */
  function oraclePreApplication() {
    return isOracleFlow() && !oraclePages()
      && /\/apply\/(?!section\/)[^/]+/.test(location.pathname);
  }

  function pressButton(el) {
    // Oracle's buttons sit inside the application <form>: a press that can't
    // also submit it. Not before the application exists (see above): there a
    // press is the person's click.
    if (isOracleFlow() && !oraclePreApplication()) { AF.press(el); return; }
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      try { el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window })); } catch (e) {}
    }
    el.click();
  }

  /** What identifies the current step: its marker, or the fields where there is none. */
  function stepKey() {
    return stepMarker() || fillableFingerprint();
  }

  // Workday's role="alert" regions also carry good news ("resume.pdf
  // successfully uploaded"), and it stays on the page.
  const NOT_AN_ERROR_RE = /\b(success(fully)?|uploaded|saved|added|removed|deleted)\b/i;
  const ERROR_WORD_RE = /\b(error|required|invalid|fail(ed|s)?)\b/i;

  /**
   * Workday's error banner / field errors after Save and Continue, as text.
   * `baseline`: what was already on the page before the press — not its errors.
   */
  function pageErrors(baseline) {
    // Oracle has no banner: Next outlines the fields, each with the same "This
    // information is required." So its errors are the fields it outlined.
    if (isOracleFlow()) return invalidFields().filter(t => !(baseline && baseline.includes(t)));
    const sel = '[data-automation-id="errorBanner"], [data-automation-id="errorMessage"], '
      + '[data-automation-id="inputAlert"], [data-automation-id="applyFlowPage"] [role="alert"]';
    const out = [];
    for (const n of document.querySelectorAll(sel)) {
      if (n.closest('#tailorcv-sidebar')) continue;
      const t = (n.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160);
      if (!t || out.includes(t) || (baseline && baseline.includes(t))) continue;
      if (NOT_AN_ERROR_RE.test(t) && !ERROR_WORD_RE.test(t)) continue;
      out.push(t);
      if (out.length >= 6) break;
    }
    return out;
  }

  /** The fields Workday outlined as invalid, by label — when it says nothing else. */
  function invalidFields() {
    const out = [];
    // Oracle's pill questions outline the row and have no aria-invalid of their own.
    for (const el of document.querySelectorAll('[aria-invalid="true"], .input-row--invalid')) {
      if (el.closest('#tailorcv-sidebar') || !AF.isNodeVisible(el)) continue;
      const field = el.closest('[data-automation-id^="formField"], .input-row');
      let label = field && field.querySelector('label, legend');
      if (!label && el.id) label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      const t = ((label && label.textContent) || el.getAttribute('aria-label') || '')
        .replace(/\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
      if (t && !out.includes(t)) out.push(t);
      if (out.length >= 6) break;
    }
    return out;
  }

  function waitForNextStep(before, baseline) {
    return new Promise((resolve) => {
      const start = Date.now();
      const tick = () => {
        const now = stepKey();
        if (now && now !== before) { resolve({ ok: true }); return; }
        // Oracle marks the page while Next validates it: no verdict yet.
        const validating = !!document.querySelector('.apply-flow-page--blocked');
        const errors = Date.now() - start > 800 && !validating ? pageErrors(baseline) : [];
        if (errors.length) { resolve({ errors }); return; }
        if (Date.now() - start > AUTO_STEP_WAIT_MS) { resolve({ ok: false }); return; }
        setTimeout(tick, 250);
      };
      setTimeout(tick, 300);
    });
  }

  /**
   * The new step, drawn: its footer button and its fields (or the Review page).
   * The progress bar moves before the rest is drawn, so the step change alone
   * is not "ready" — a step may hold no fields, so the footer is what counts.
   */
  async function waitForStepForm() {
    const until = Date.now() + AUTO_FORM_WAIT_MS;
    const footer = () => document.querySelector(`${NEXT_SEL}, .apply-flow-pagination`);
    // The live page, not the form cached from the last step: Workday keeps the
    // footer across steps, so with the cache this ended at once on NVIDIA and
    // the Voluntary Disclosures fill ran on a page not drawn yet.
    const ready = () => { refreshApplyMode(); return footer() && (hasForm() || isFinalStep()); };
    while (Date.now() < until && !ready()) {
      await new Promise(r => setTimeout(r, 250));
    }
    // A step with no fields at all: the footer alone, once it is there.
    while (Date.now() < until && !footer()) await new Promise(r => setTimeout(r, 250));
    try { await AF.waitForQuiet(document.body); } catch (e) { /* best effort */ }
    refreshApplyMode();
  }

  /** Save and Continue, given a few seconds to be drawn. */
  async function waitForNextButton() {
    const until = Date.now() + 8000;
    for (;;) {
      const b = nextButton();
      if (b || isFinalStep() || Date.now() >= until) return b;
      await new Promise(r => setTimeout(r, 250));
    }
  }

  /**
   * The last fill found nothing, and the page has fields now: it was drawn
   * after the fill ran. Only that case — comparing field by field would refill
   * (and pay for another plan) every Workday Experience page, whose blocks are
   * filled as whole jobs rather than field by field.
   */
  function unfilledFieldsShown() {
    const decisions = (auto && auto.result && auto.result.decisions) || [];
    if (decisions.length) return false;
    refreshApplyMode();
    return !!(applyForm && fieldKeysOf(applyForm).length);
  }

  // ── Apply agent (page side) ─────────────────────────────────
  //
  // The run itself lives in the background worker (src/agent/background.js),
  // because this script is destroyed on every navigation and a run follows the
  // person from LinkedIn to the company's site in another tab. This side only
  // answers it: what the page looks like, one guarded click, a fill, and the
  // panel. It never submits — the guard (src/agent/guard.js) refuses the click
  // that would, and the worker stops at the review page.

  let agentView = null;         // the worker's last view of the run in this tab
  let agentDriven = false;      // auto-apply was started by the agent, so it reports back
  let agentFilling = false;
  let agentStopRequested = false;
  const AGENT_OWNING = ['running', 'filling', 'paused', 'done'];

  // While a run is live here its view owns the panel: the page detection that
  // normally redraws it (job view, apply view, paste-a-JD) is held off, or it
  // would replace the agent's progress mid-run. The form's own running and
  // results views still take precedence: they are part of the run.
  function agentOwnsPanel() {
    return !!(agentView && AGENT_OWNING.includes(agentView.status))
      && currentView !== 'running' && currentView !== 'results';
  }

  // ── the agent's one-time access (src/agent/access.js, grant.html) ──
  let agentAccessWait = null;   // the start that waits for the Allow window: its opts

  const ACCESS_CARD = {
    asked: {
      title: 'Allow the agent to follow your application',
      msg: 'The application moves from here to the company’s own careers site. Chrome needs your OK once, so the agent can work there: click Allow in the TailorCV window that opened.',
      primary: 'Open the window again', secondary: 'Cancel',
    },
    granted: {
      title: 'Allowed',
      msg: 'The agent can now follow your applications from site to site. You won’t be asked again.',
      primary: 'Start the agent ▸', secondary: 'Cancel',
    },
    refused: {
      title: 'Not allowed',
      msg: 'Without it the agent can’t follow the application onto the company’s site. Autofill still works here and on the major job sites.',
      primary: 'Ask again', secondary: 'Back',
    },
  };

  /** The card while the agent waits for its one-time access: asked, granted or refused. */
  function drawAgentAccess(state) {
    if (!body) return;
    const c = ACCESS_CARD[state] || ACCESS_CARD.asked;
    currentView = 'access';
    body.innerHTML = `
      <div class="tcv-af-panel">
        <div class="tcv-af-auto tcv-af-auto-${state === 'refused' ? 'stopped' : 'paused'}" id="tcvAgentAccess">
          <div class="tcv-af-auto-title">${esc(c.title)}</div>
          <div class="tcv-af-auto-msg">${esc(c.msg)}</div>
          <div class="tcv-af-auto-actions">
            <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvAgentAccessGo">${esc(c.primary)}</button>
            <button class="tcv-btn tcv-btn-outline-accent" id="tcvAgentAccessBack">${esc(c.secondary)}</button>
          </div>
        </div>
        <div class="tcv-af-note tcv-af-note-quiet">
          TailorCV runs only on job pages and in the tab the agent is driving, never on other sites you visit.
        </div>
      </div>`;
    body.querySelector('#tcvAgentAccessGo').addEventListener('click', () => startAgent(agentAccessWait || {}));
    body.querySelector('#tcvAgentAccessBack').addEventListener('click', () => {
      agentAccessWait = null;
      if (hasForm()) renderApplyReady();
      else if (lastJob) renderReady(lastJob);
      else refreshFull();
    });
  }

  /** The account menu's "every careers site" switch, to the access Chrome holds. */
  function syncBroadSwitch(granted) {
    const input = sb && sb.querySelector('#tcvBroadAccess');
    if (input) input.checked = !!granted;
  }

  /** This tab's agent run is paused, waiting for the user to continue it. */
  function agentPausedHere() {
    return !!(AF.agent && agentView && agentView.status === 'paused');
  }

  function agentHandlers() {
    return {
      onContinue: () => agentContinue(),
      onStop: () => agentStop(),
    };
  }

  function drawAgent() {
    if (!body || !agentView) return;
    // Done on the page the last fill was on, with its form still there: the
    // form's own results, every question editable, with the earlier pages and
    // the step log under them — not the step log alone.
    if (agentView.status === 'done' && lastFillOnScreen()) {
      const banner = agentDoneExtras(Object.assign(autoBanner('done', agentView.message || '', []),
        { onContinue: null, onStop: null }));
      renderApplyResults(agentLastResult.result, banner);
      return;
    }
    currentView = 'agent';
    AF.ui.renderAgent(body, agentView, agentHandlers());
  }

  /** The last fill was on this page, and its form is still here to edit. */
  function lastFillOnScreen() {
    if (!agentLastResult || agentLastResult.key !== pageKey()) return false;
    const decisions = (agentLastResult.result && agentLastResult.result.decisions) || [];
    if (!decisions.length) return false;
    const row = decisions[0].row;
    if (!row) return true;   // an embedded form: its frame holds the fields
    return !!(row.el && row.el.isConnected);
  }

  /** The finished card's extras: the job, every page's answers, the steps. */
  function agentDoneExtras(banner) {
    const view = agentView || {};
    return Object.assign({}, banner, {
      job: view.job || null,
      pages: view.pages || [],
      steps: view.steps || [],
      currentKey: pageKey(),
    });
  }

  function agentEmit(evt) {
    return sendMessage(Object.assign({ type: 'AGENT_EVENT' }, evt));
  }

  // ── every page's answers, for the finished screen ──
  // A page's answers live in this script, which a multi-page form's next page
  // destroys. Each filled page is handed to the agent's worker, which keeps it
  // with the run (policy.keepPage); at "done" the panel lists them all, the page
  // on screen in full and the earlier ones read-only.
  let agentLastResult = null;   // { key, result }: this page's last fill

  /** This page as the worker keys it (policy.stepKey): its path and its step. */
  function pageKey() {
    return `${location.origin}${location.pathname}#${stepKey()}`;
  }

  /** What to call this page: Workday's step, else the form's own heading. */
  function pageTitle() {
    // Workday's active step reads "current step 2 of 5 Application Questions".
    const marker = stepMarker().replace(/^current\s+step\s+\d+\s+of\s+\d+\s*/i, '').trim();
    if (marker && !/^page \d+$/i.test(marker)) return marker;
    const text = el => (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    try {
      for (const scope of [applyForm && applyForm.root, document]) {
        if (!scope || !scope.querySelectorAll) continue;
        for (const h of scope.querySelectorAll('h1, h2, h3')) {
          if (h.closest('#tailorcv-sidebar')) continue;
          if (h.getAttribute('data-automation-id') === 'jobTitleHeading') continue;
          if (text(h)) return text(h);
        }
      }
    } catch (e) { /* no heading */ }
    return '';
  }

  /** Hand this page's answers to the worker. Never fails the run. */
  async function sendPage(result) {
    if (!result || !AF || !AF.pageRecord) return;
    const key = pageKey();
    agentLastResult = { key, result };
    try {
      await agentEmit({ kind: 'page_answers', page: AF.pageRecord(result.decisions || [], { key, title: pageTitle() }) });
    } catch (e) {
      console.warn('[TailorCV] could not keep this page\'s answers —', e && e.message);
    }
  }

  async function agentContinue() {
    agentStopRequested = false;
    // Answers typed in the panel during the pause changed this page's
    // decisions in place: sent again while the run is still paused.
    if (agentLastResult && agentLastResult.key === pageKey() && !(auto && auto.active)) {
      await sendPage(agentLastResult.result);
    }
    return sendMessage({ type: 'AGENT_CONTINUE' });
  }

  async function agentStop() {
    const fillShown = currentView === 'running';
    haltAgentFill();
    const res = await sendMessage({ type: 'AGENT_STOP' });
    if (res && res.data) agentView = res.data;
    // Pressed on the fill's progress screen, which holds the panel against the
    // worker's redraws: the run is over, so its Stopped card takes it now. A
    // pause's results stay: they list what went in. Already on the agent's card
    // (Workday's loop drew it as it stopped): redrawn with the worker's word.
    if ((fillShown || currentView === 'agent') && agentView) {
      currentView = 'agent';
      drawAgent();
    }
    return res;
  }

  /** The agent's fill on this page stops at its next stage (run.js stopRequested). */
  function haltAgentFill() {
    agentStopRequested = true;
    if (AF.requestStop) AF.requestStop();
    if (agentFilling && applyFrame) toFrame({ type: 'AF_FRAME_STOP' }).catch(() => {});
    AF.agent.useFormRoot(null);
    if (auto && auto.active) stopAutoApply();
  }

  /** The LinkedIn posting a URL shows: ?currentJobId= on a list, /jobs/view/<id> alone. */
  function linkedInPostingId(url) {
    try {
      const u = new URL(url, location.href);
      return u.searchParams.get('currentJobId') || (u.pathname.match(/^\/jobs\/view\/(\d+)/) || [])[1] || '';
    } catch (_) {
      return '';
    }
  }

  /**
   * Picking another job on the LinkedIn page a run started from ends that run,
   * so the new job's own view — with its Start Application — takes the panel.
   * Kept, the run's card held the panel and Continue resumed the old job: a
   * switch from an Easy Apply posting to an off-site one still said Easy Apply.
   * A run that has moved on to the company's site is in another tab and untouched.
   */
  async function leaveRunForOtherJob() {
    if (!agentView || !AGENT_OWNING.includes(agentView.status)) return false;
    if (!/(^|\.)linkedin\.com$/i.test(location.hostname)) return false;
    const started = linkedInPostingId((agentView.job && agentView.job.url) || '');
    const now = linkedInPostingId(location.href);
    if (!started || !now || started === now) return false;
    agentStopRequested = true;
    try { await sendMessage({ type: 'AGENT_DROP' }); } catch (_) { /* the worker is gone: nothing to end */ }
    agentView = null;
    if (currentView === 'agent') currentView = '';
    return true;
  }

  function agentJob() {
    const ctx = jobContext();
    return { role: ctx.jobTitle, company: ctx.jobCompany, jd: ctx.jdExcerpt, url: location.href };
  }

  /** The page as the worker sees it: the module's snapshot plus what this script knows. */
  function agentSnapshot() {
    refreshApplyMode();
    const snap = AF.agent.snapshot(document, { pipelineRoot: applyForm && applyForm.root });
    const ats = (applyForm && applyForm.ats) || (applyFrame && applyFrame.ats)
      || AF.detectAts(location.href) || 'generic';
    const fieldCount = applyForm ? (applyForm.fields || []).length : (applyFrame ? (applyFrame.fieldCount || 0) : 0);
    const present = hasForm()
      && (fieldCount > 0 || !!(applyForm && (applyForm.tilesOnly || applyForm.sectionsClosed)));
    const framed = !applyForm && !!applyFrame;
    // A form in a sub-frame (Greenhouse or Lever embedded on a company's own
    // domain) is not in this document, but it is one form all the same — listed
    // even when this page has a form of its own, which may be a newsletter box.
    if (applyFrame) {
      snap.forms.unshift({
        id: 'frame', region: 'main', heading: `Application form embedded from ${applyFrame.ats || 'a job board'}`,
        text: '', fields: [], fieldCount: applyFrame.fieldCount || 0, buttons: [],
        hasFile: false, hasEmail: false, hasPassword: false, framed: true, pipeline: framed,
      });
    }
    // Code fills without asking only a known ATS's own application: its domain
    // and an application URL (or Workday / Oracle, whose flows content.js
    // already drives). Anything else — a careers site's own pages, with a
    // newsletter box beside the Apply button — is the model's to read.
    const certain = present && ats !== 'generic'
      && (framed || ats === 'workday' || ats === 'oracle' || !!(AF.looksLikeApplyUrl && AF.looksLikeApplyUrl(location.href)));
    snap.form = { present, framed, fieldCount, ats, certain };
    snap.step = stepKey();
    snap.flags.atsFinal = (ats === 'workday' || isOracleFlow()) ? isFinalStep() : false;
    return snap;
  }

  async function startAgent(opts) {
    if (!AF || !AF.agent || applyBusy) return;
    // The agent follows the application onto sites the install did not grant
    // (the company's careers site, its ATS): asked for once, before anything
    // is pressed, or the Apply below would open a site it cannot follow. Still
    // inside the person's click: Chrome's activation outlasts this short wait.
    const access = await sendMessage({ type: 'AGENT_ACCESS' });
    if (access && access.data && !access.data.granted) {
      agentAccessWait = opts || {};
      drawAgentAccess('asked');
      return;
    }
    agentAccessWait = null;
    const fromPosting = !!(opts && opts.fromPosting) && !hasForm();
    let clicked = null;
    let fp = '';
    if (fromPosting) {
      const target = AF.agent.findApplyTarget(document, { skipEasyApply: true });
      if (target) {
        // The page as it was before the click, so the worker can tell whether it moved.
        try { fp = AF.agent.fingerprint(agentSnapshot()); } catch (e) { fp = ''; }
        const label = (AF.agent.controlName(target.el) || 'Apply').slice(0, 80);
        if (target.url) {
          clicked = { label, url: target.url };
        } else if (!AF.agent.guard.isForbiddenClick(target.button)) {
          // Pressed here, inside the person's own click, so a window.open the
          // page makes in response still counts as their gesture (LinkedIn's
          // off-site Apply is a <button> that opens the ATS from its handler).
          pressButton(target.button);
          clicked = { label };
        }
      }
      if (lastJob) rememberPosting(lastJob, clicked && clicked.url ? [clicked.url] : undefined);
    }
    // With "Apply with tailored resume" on, tailoring starts now and runs while
    // the agent clicks Apply, signs up and fills the profile; the upload waits
    // for it only if it isn't done by then.
    tailorAheadForAgent(clicked && clicked.url);
    agentStopRequested = false;
    const job = agentJob();
    agentView = { status: 'running', message: 'Starting…', steps: [], blockers: [],
                  job: { role: job.role, company: job.company } };
    drawAgent();
    track('agent_started', { host: location.hostname, via: clicked ? (clicked.url ? 'link' : 'button') : 'none' });
    const res = await sendMessage({ type: 'AGENT_START', job, clicked, fp });
    if (res && res.error) {
      agentView = Object.assign({}, agentView, { status: 'stopped', message: res.error });
      drawAgent();
    }
  }

  /** Fill this page for the agent, and tell the worker how it went. */
  async function agentFill(formId) {
    agentFilling = true;
    try {
      // The fill draws its progress in the panel, which a tab the agent just
      // opened may not have yet.
      if (!document.getElementById('tailorcv-sidebar')) await createPanel();
      // Fill the form the agent chose and nothing else on the page: not the
      // newsletter box or job-alert signup beside it. 'frame' is an embedded
      // form, which the fill reaches through its frame as it always has.
      if (formId && formId !== 'frame') {
        const root = AF.agent.formRoot(formId);
        if (!root) {
          agentEmit({ kind: 'error', message: 'The form changed before it could be filled. Press Continue to look again.' });
          return;
        }
        AF.agent.useFormRoot(root);
      }
      refreshApplyMode();
      const ats = (applyForm && applyForm.ats) || AF.detectAts(location.href);
      if (ats === 'workday' || ats === 'oracle') {
        // Auto-apply already moves through these page by page and stops at
        // Review; its pauseAuto / finishAuto report to the worker.
        await startAutoApply(true);
        return;
      }
      agentDriven = false;
      const result = await runAutofill({ auto: true, agent: true, resumePass: true, frame: formId === 'frame' });
      if (agentStopRequested) return;
      if (result.error) {
        if (result.error === 'no_form' || result.error === 'no_fields') {
          agentEmit({ kind: 'fill_done', filled: 0, noForm: true });
        } else {
          agentEmit({ kind: 'error', message: humanFillError(result.error) });
        }
        return;
      }
      const decisions = result.decisions || [];
      // The run already made the resume pass (runCtx.resumePass), in this
      // frame or the form's. An embedded form's decisions are copies with no
      // element to read, so its frame sends its blockers along.
      const framed = decisions.length > 0 && !decisions[0].row;
      const blockers = framed
        ? (result.blockers || []).map(b => ({ label: b.label, reason: b.reason, decision: decisions[b.index] }))
        : AF.pageBlockers(decisions);
      await sendPage(result);
      if (agentStopRequested) return;
      if (blockers.length) {
        const message = 'Fill these in — here or on the page — then continue.';
        renderApplyResults(result, {
          state: 'paused', message, blockers,
          onContinue: () => agentContinue(),
          onStop: () => agentStop(),
        });
        // agentSync, not agentEmit: the panel must know the run is paused, so
        // the form's next page offers "Continue with agent" (agentPaused).
        await agentSync({ kind: 'paused', message, blockers: blockers.map(b => b.label) });
        return;
      }
      const counts = result.counts || {};
      const filled = (counts.fill || 0) + (counts.document || 0);
      currentView = 'agent';
      if (agentView) {
        agentView = Object.assign({}, agentView, {
          status: 'running', message: `Filled ${filled} field${filled === 1 ? '' : 's'} — moving on…`,
        });
        drawAgent();
      }
      agentEmit({ kind: 'fill_done', filled });
    } catch (err) {
      console.error('[TailorCV] agent fill failed', err);
      agentEmit({ kind: 'error', message: `Something went wrong while filling: ${(err && err.message) || err}` });
    } finally {
      agentFilling = false;
      // An auto fill leaves the panel on its running view. Unless results took
      // over, the agent's next view must not be held off by it.
      if (currentView === 'running' && !(auto && auto.active && !auto.paused)) currentView = 'agent';
    }
  }

  async function renderAgentView(view) {
    if (!view) return;
    agentView = view;
    // The form's own results (a pause on its blockers, Workday's Review) say
    // more than the step log, and a fill in progress draws its own progress.
    if (view.pauseSource === 'fill' && currentView === 'results') return;
    if (currentView === 'running') return;
    if (!document.getElementById('tailorcv-sidebar')) await createPanel();
    if (sb && launcher && AGENT_OWNING.includes(view.status)) {
      sb.classList.remove('tcv-collapsed');
      launcher.classList.remove('tcv-visible');
    }
    drawAgent();
  }

  async function handleAgentMessage(msg) {
    switch (msg.type) {
      case 'AGENT_PING':
        return { ok: !!(AF && AF.agent), filling: agentFilling || !!(auto && auto.active && !auto.paused) };
      case 'AGENT_SNAPSHOT':
        if (!applyForm) await checkFrameForm();
        return { snapshot: agentSnapshot() };
      case 'AGENT_CLICK':
        return AF.agent.click(msg.id, {
          oracle: isOracleFlow() && !oraclePreApplication(),
          finishForm: String(msg.finishForm || ''),
        });
      case 'AGENT_FILL':
        if (agentFilling || applyBusy) return { started: false, error: 'A fill is already running on this page.' };
        agentStopRequested = false;
        agentFill(msg.formId || '');
        return { started: true };
      case 'AGENT_STOP_FILL':
        haltAgentFill();
        return { ok: true };
      case 'AGENT_RENDER':
        await renderAgentView(msg.run);
        return { ok: true };
      case 'AGENT_ACCESS_RESULT':
        // The Allow window's answer: the start waiting for it can go on.
        if (agentAccessWait) drawAgentAccess(msg.granted ? 'granted' : 'refused');
        syncBroadSwitch(!!msg.granted);
        return { ok: true };
      default:
        return null;
    }
  }

  // A run's timing as flat analytics properties. Field labels stay in the
  // console: only the slowest field's kind and duration are sent.
  function autofillTimingProps(timing) {
    if (!timing) return {};
    const props = { fill_ms: timing.totalMs };
    for (const [phase, ms] of Object.entries(timing.phases || {})) props[`t_${phase}_ms`] = ms;
    const waits = timing.quietWaits || [];
    props.quiet_waits = waits.length;
    props.quiet_capped = waits.filter(w => w.capped).length;
    const slowest = (timing.slowFields || [])[0];
    if (slowest) {
      props.slowest_field_kind = slowest.kind;
      props.slowest_field_ms = slowest.ms;
    }
    return props;
  }

  // ATS URLs carry the company as a slug: job-boards.greenhouse.io/anthropic,
  // jobs.lever.co/acme, jobs.ashbyhq.com/acme, acme.wd5.myworkdayjobs.com.
  function companyFromPage() {
    const title = document.title || '';
    const at = title.match(/\bat\s+([^|–—-]{2,60}?)\s*(?:[|–—-]|$)/i);
    if (at) return at[1].trim();
    const host = location.hostname;
    const first = location.pathname.split('/').filter(Boolean)[0] || '';
    let slug = '';
    if (/(^|\.)greenhouse\.io$|(^|\.)lever\.co$|(^|\.)ashbyhq\.com$/i.test(host)) slug = first;
    else if (/\.myworkdayjobs\.com$/i.test(host)) slug = host.split('.')[0];
    return slug
      ? slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
      : '';
  }

  function jobContext() {
    // This page first: lastJob may belong to a posting the user has since left.
    let job = null;
    try { job = extractJob(); } catch (_) { job = null; }
    job = job || lastJob;
    return {
      jobTitle: (job && job.role) || guessRole() || '',
      jobCompany: (job && job.company) || companyFromPage(),
      jdExcerpt: String((job && job.jd_string) || '').slice(0, 2000),
    };
  }

  // ── Continue to the next page ───────────────────────────────
  // After a fill on a multi-page form: one press of the form's own Next /
  // Continue. Never a button that submits or applies. The watcher above sees
  // the new step and shows it, exactly as when the person presses it by hand.
  const PAGE_NEXT_RE = /^(next|continue|save (and|&) continue|save (and|&) next|next step|next page|proceed)\b/i;
  const PAGE_FINAL_RE = /submit|apply|send|finish|complete/i;

  function pageNextButton() {
    if (isFinalStep()) return null;
    const known = nextButton();
    if (known || isOracleFlow()) return known;
    const sel = 'button, input[type="button"], input[type="submit"], a[role="button"], [role="button"]';
    for (const b of document.querySelectorAll(sel)) {
      if (b.closest('#tailorcv-sidebar') || b.disabled || b.getAttribute('aria-disabled') === 'true') continue;
      if (!AF.isNodeVisible(b)) continue;
      const name = (b.value || b.getAttribute('aria-label') || b.textContent || '').replace(/\s+/g, ' ').trim();
      if (!name || name.length > 40 || PAGE_FINAL_RE.test(name)) continue;
      if (PAGE_NEXT_RE.test(name)) return b;
    }
    return null;
  }

  async function continueToNextPage() {
    const next = pageNextButton();
    if (!next) {
      globalStatus.className = 'tcv-status-text tcv-error';
      globalStatus.textContent = '✗ Could not find the next-page button on this page.';
      return { ok: false };
    }
    const before = stepKey();
    const shownBefore = pageErrors();
    globalStatus.className = 'tcv-status-text';
    globalStatus.textContent = 'Moving to the next page…';
    pressButton(next);
    const moved = await waitForNextStep(before, shownBefore);
    if (moved.ok) { globalStatus.textContent = ''; return { ok: true }; }
    globalStatus.className = 'tcv-status-text tcv-error';
    globalStatus.textContent = moved.errors && moved.errors.length
      ? `✗ The page did not move on: ${moved.errors[0]}`
      : '✗ The page did not move on — check it for missing answers.';
    return { ok: false };
  }

  function renderApplyResults(result, autoInfo) {
    currentView = 'results';
    // Only a form in this page can be pressed on; a paused or finished
    // auto-apply has its own Continue.
    const canNext = !!applyForm && !(autoInfo && autoInfo.state) && !!pageNextButton();
    AF.ui.renderResults(body, result, applyCtx, {
      onFill: () => runAutofill(),
      onNext: canNext ? () => continueToNextPage() : null,
      // Re-render in place after the user answers a field, so the row moves out
      // of "needs your answer" and into "filled" without re-running anything.
      // A paused auto-apply re-reads what is still blocking.
      onRefresh: () => renderApplyResults(result, autoInfo && autoInfo.state === 'paused'
        ? Object.assign({}, autoInfo, { blockers: AF.pageBlockers(result.decisions || []) })
        : autoInfo),
      auto: autoInfo || null,
      onOpenProfile: () => window.open(PROFILE_URL, '_blank'),
      onUpgrade: () => window.open(`${BASE_URL}/#pricing`, '_blank'),
      // These only fire for a framed form; a local run acts on the live
      // decision objects directly and never calls them.
      onAnswer: async (index, value, remember) => {
        const res = await toFrame({ type: 'AF_FRAME_ANSWER', index, value, remember });
        if (res && res.decision) result.decisions[index] = res.decision;
        return res;
      },
      onForget: async (index) => {
        const res = await toFrame({ type: 'AF_FRAME_FORGET', index });
        if (res && res.decision) result.decisions[index] = res.decision;
        return res;
      },
      onJump: (index) => toFrame({ type: 'AF_FRAME_JUMP', index }),
      onRemember: (items) => toFrame({ type: 'AF_FRAME_REMEMBER', items }),
    });
  }

  // Chrome's wording when the frame we were waiting on went away mid-reply.
  function frameReloaded(code) {
    return /message (channel|port) closed/i.test(String(code));
  }

  function humanFillError(code) {
    if (code === 'no_form') return 'No application form found on this page.';
    if (code === 'no_fields') return 'We could not read any fields on this form.';
    if (frameReloaded(code)) {
      return 'The form reloaded while we were filling it. Check the fields, and click Autofill again if any are empty.';
    }
    return code;
  }

  function renderJobFromPage(attempt = 0, gen = ++extractGen) {
    if (gen !== extractGen) return;   // a newer page took over
    if (agentOwnsPanel()) { drawAgent(); return; }
    if (quotaExceeded) { renderUpgradePrompt(); return; }

    // Checked before extraction so renderReady() knows whether to offer the
    // autofill button. Deterministic and synchronous — no network, no LLM.
    refreshApplyMode();

    // A SuccessFactors application is the form itself, with no posting on it:
    // the extractor read its "Job-Specific Information" section title as a job,
    // and offered "Start Application" on the application (ExxonMobil, Oct 2026).
    if (applyForm && applyForm.ats === 'successfactors') {
      renderApplyReady();
      return;
    }

    const job = extractJob();
    if (job) {
      if (attempt > 0) console.log(`[TailorCV] job description found after ${attempt} retries (${job.source})`);
      renderReady(job);
      return;
    }

    // An application page usually has no job description on it — that lived on
    // the posting the user came from. Retrying the extractor ten times and then
    // showing a paste-the-JD box would be the wrong answer to the wrong
    // question, so an unambiguous form short-circuits to the apply panel.
    // Any attempt, not only the first: a SPA form that finishes rendering during
    // the retry window must stop the retries, or the next one overwrites the
    // apply panel with "Reading the job description…".
    if (applyForm) {
      renderApplyReady();
      return;
    }

    const maxTries = isLinkedInCollectionsPage() ? LINKEDIN_COLLECTIONS_TRIES : EXTRACT_TRIES;
    if (attempt >= maxTries) {
      if (applyForm) { renderApplyReady(); return; }
      if (tryAutoRefreshOnce()) return;   // page is reloading — nothing left to render
      // Last resort before the paste box: the form may be in an iframe, which
      // only an async lookup can see. Checked here rather than up front so a
      // normal posting never pays for it.
      checkFrameForm().then((frame) => {
        if (gen !== extractGen) return;
        if (frame) { refreshApplyMode(); renderApplyReady(); return; }
        logDiagnostics();
        renderManual();
      });
      return;
    }

    currentView = 'reading';
    body.innerHTML = `<div class="tcv-status-text">Reading the job description…</div>`;
    setTimeout(() => renderJobFromPage(attempt + 1, gen), EXTRACT_EVERY);
  }

  // How long the login check may take before "Authenticating" is shown. Every
  // full page load (a new careers site, unlike LinkedIn's in-page navigation)
  // starts this script afresh and checks again, but after the first page in a
  // browsing session the answer comes from background.js's auth cache in a few
  // milliseconds. Playing the ~4.7s lock animation for that — and then waiting
  // for it to finish — made every new site look like it was logging in again.
  // Only a real network check is slow enough to deserve the animation.
  const AUTH_ANIMATION_DELAY_MS = 250;

  // fresh: bypass background.js's cached base-resume answer (the Retry link).
  async function refreshFull({ fresh = false } = {}) {
    sessionReady = false;
    noBaseResumeShown = false;
    quotaExceeded = false;

    const profileReq = sendMessage({ type: 'GET_PROFILE' });
    const quick = await Promise.race([
      profileReq,
      new Promise((resolve) => setTimeout(() => resolve(null), AUTH_ANIMATION_DELAY_MS)),
    ]);
    const animated = !quick;
    if (animated) await renderLoading();
    const profileRes = quick || await profileReq;
    if (profileRes.error || !profileRes.data) {
      clearInterval(lockLoopTimer); // not authenticated — cut the loop, no unlock flourish
      accountBtn.classList.remove('tcv-visible');
      renderLogin();
      return;
    }

    const email = profileRes.data.email || '';
    accountEmailEl.textContent = email;
    accountBtn.textContent = email.trim().charAt(0).toUpperCase() || '?';
    accountBtn.classList.add('tcv-visible');
    setAutoSkillsSwitch(!!profileRes.data.auto_add_skills);
    profileOnboarded = profileRes.data.onboarded !== false;
    if (typeof window.__tcvIdentify === 'function') window.__tcvIdentify(profileRes.data.id);

    // Login confirmed: let the lock finish unlocking (green tick) while the
    // base-resume check runs at the same time, so the flourish adds no extra
    // wait beyond whichever of the two actually takes longer.
    const remainingMs = animated ? finishLockAnimation() : 0;
    const [baseRes] = await Promise.all([
      sendMessage({ type: 'GET_BASE_RESUME', fresh }),
      new Promise((resolve) => setTimeout(resolve, remainingMs)),
    ]);
    if (baseRes.error || !baseRes.data || !baseRes.data.has_base_resume) { renderNoBaseResume(); return; }
    baseResumeName = baseRes.data.filename || '';

    sessionReady = true;
    renderJobFromPage();
  }

  // ── Init ─────────────────────────────────────────────
  // On the boards we declare, only inject where the URL looks like a posting, so
  // we stay out of the way while someone browses. When the user opens us from the
  // toolbar (activeTab), that is an explicit request — inject regardless.

  const JOB_URL_HINT = /(job|career|opening|position|vacanc|posting|gig|apply)/i;

  // LinkedIn's whole /jobs/* tree matches the manifest (needed for both the
  // classic single-posting view and the collections/search list-with-detail
  // view), but the bare /jobs/ home and a search/collections list with no job
  // picked yet aren't actually showing a job — nothing to detect, so the panel
  // shouldn't fire there at all. A specific job is only genuinely on screen at
  // /jobs/view/<id>, or once the user picks one from a list view, which
  // LinkedIn signals by adding ?currentJobId=<id> to the URL (no full nav).
  const LINKEDIN_JOB_VIEW = /^\/jobs\/view\/\d+/;

  function looksLikeJobPage() {
    if (/(^|\.)linkedin\.com$/i.test(location.hostname)) {
      return LINKEDIN_JOB_VIEW.test(location.pathname) || /[?&]currentJobId=/.test(location.search);
    }
    return JOB_URL_HINT.test(location.pathname + location.search) || !!adapterForHost();
  }

  const openedFromToolbar = window.__tailorcvFromToolbar === true;
  if (openedFromToolbar || looksLikeJobPage()) {
    setTimeout(createPanel, openedFromToolbar ? 0 : 1200);
  } else {
    // An application page often fails looksLikeJobPage(): its URL is
    // /application or /apply, not a posting, and there may be no per-host
    // adapter. The form itself is the signal, so check for one once the page has
    // had a chance to render — this is the only reason the panel appears on a
    // page the JD heuristic would have skipped, and it appears collapsed.
    setTimeout(async () => {
      if (document.getElementById('tailorcv-sidebar')) return;
      if (!refreshApplyMode()) {
        // Nothing in this document — the form may be inside an iframe.
        if (!(await checkFrameForm())) return;
        refreshApplyMode();
      }
      createPanel();
    }, 1600);
  }

  // A multi-step application navigates between pages, which destroys this script
  // every time. Picking the run back up means the panel says "page 2 of this
  // application" and keeps the record of what was already filled, instead of
  // presenting each step as an unrelated form.
  if (AF) {
    setTimeout(async () => {
      try {
        const page = await AF.resumeIfContinuing();
        if (page > 1 && document.getElementById('tailorcv-sidebar')) {
          globalStatus.className = 'tcv-status-text';
          globalStatus.textContent = `Continuing — page ${page} of this application`;
        }
      } catch (err) {
        console.warn('[TailorCV] could not resume the autofill run —', err && err.message);
      }
    }, 1800);
  }

  if (AF && AF.agent) {
    setTimeout(async () => {
      try {
        const res = await sendMessage({ type: 'AGENT_STATUS' });
        const view = res && res.data;
        if (view && ['running', 'filling', 'paused'].includes(view.status)) renderAgentView(view);
      } catch (err) {
        console.warn('[TailorCV] could not read the agent run —', err && err.message);
      }
    }, 1000);
  }

  // These boards are client-routed SPAs — re-read the page when the URL changes.
  //
  // Driven from THREE places, all funnelling into handleUrlChange(), which is
  // idempotent because it returns early when the URL has not actually moved:
  //
  //   * webNavigation in the worker (URL_CHANGED) — the real signal, and the
  //     only one that fires for a pushState route change that mutates nothing
  //     this observer would see;
  //   * popstate / hashchange — free, and they arrive before the worker's
  //     message on a back/forward;
  //   * the MutationObserver below — kept as the fallback for a build where
  //     the webNavigation permission is absent or refused.
  let lastUrl = location.href;

  function handleUrlChange() {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    manualJd = '';   // a new posting: never carry the last one's text over
    // Same reasoning for the form: a different URL is a different form, and a
    // stale frameId would route a fill at whatever now occupies that frame.
    applyForm = null;
    applyFrame = null;
    lastFillKeys = null;
    cheapSignature = '';
    formSignature = '';
    scheduleDiagnostics();
    setTimeout(async () => {
      if (!document.getElementById('tailorcv-sidebar')) {
        if (looksLikeJobPage()) { createPanel(); return; }
        // An application STEP inside an SPA is not job-shaped by URL — the
        // form is the only signal, the same as on first load. Without this a
        // multi-step application that never reloads showed the panel on step
        // one and nothing afterwards.
        if (refreshApplyMode() || await checkFrameForm()) {
          refreshApplyMode();
          createPanel();
        }
        return;
      }
      if (!looksLikeJobPage()) return;   // e.g. LinkedIn nav'd back to a list with no job picked — nothing to (re-)detect
      await leaveRunForOtherJob();
      if (sessionReady) renderJobFromPage();
      else refreshFull();
    }, 1200);
  }

  window.addEventListener('popstate', handleUrlChange);
  window.addEventListener('hashchange', handleUrlChange);
  new MutationObserver(handleUrlChange)
    .observe(document.body, { childList: true, subtree: true });

  // The apply agent's worker talks to this frame only (frameId 0) and waits for
  // an answer, unlike the one-way messages below.
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('AGENT_')) return undefined;
    if (!AF || !AF.agent) { sendResponse({ error: 'no_agent' }); return undefined; }
    handleAgentMessage(msg).then(
      res => sendResponse(res || {}),
      err => sendResponse({ error: String((err && err.message) || err) }));
    return true;
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'TOGGLE_PANEL') {
      togglePanel();
    } else if (msg.type === 'AF_FRAME_FOUND') {
      onFrameFormFound();
    } else if (msg.type === 'URL_CHANGED') {
      // webNavigation saw a pushState/replaceState/#fragment route change in
      // this tab's top frame. handleUrlChange() re-checks location itself, so
      // a duplicate with the observer below costs one string compare.
      handleUrlChange();
    } else if (msg.type === 'REFRESH_AUTH') {
      // The login tab we opened (Continue with Google / Forgot password, both
      // carry ?ext=1) told background.js it succeeded via externally_connectable
      // — see tailorCvFinishLogin() in login.html — which broadcasts this to
      // every open tab. Re-check auth so the panel updates itself instead of
      // the user having to click "Already logged in? Retry".
      //
      // Also fired when the application profile is saved on the website. The
      // panel's in-memory copy of it is dropped either way, so the next fill
      // reads the new name/address. But a profile edit does not repaint over a
      // fill in progress or results the user is reviewing — those stay, and the
      // new values apply from the next "Scan again".
      applyCtx = null;
      if (!document.getElementById('tailorcv-sidebar')) return;
      if (msg.reason === 'tailorcv-profile-updated'
          && (currentView === 'results' || currentView === 'running')) return;
      refreshFull();
    }
  });

})();
