/* First-run setup for the extension (templates/onboarding.html).

   start   — upload a resume (read once, then every page opens filled in) or
             fill it in by hand.
   pages   — details, address, experience, education, skills, preferences,
             work authorization, voluntary EEO. The list comes from the page's
             step dots (ONBOARDING_STEPS in routers/profile_page.py).
   done    — saves the profile row (so /profile stops sending people here) and
             lists the important answers still missing.

   Every page is drawn from the profile model: each field's value and its
   source — "saved", "suggested" (read from the resume, not yet confirmed) or
   empty. Suggested values carry a "From your resume" tag; important fields
   still empty are outlined until filled. Saving goes through POST
   /api/profile, the same request and validation the profile page uses. */
(function () {
  "use strict";

  var D = window.TCV_ONBOARDING || {};
  var fields = D.fields || {};
  var OPT = D.options || {};
  var $ = function (id) { return document.getElementById(id); };

  var DOTS = Array.prototype.slice.call(document.querySelectorAll(".ob-dot"));
  var PAGES = DOTS.map(function (d) { return d.getAttribute("data-step"); });
  var LABEL = {};
  DOTS.forEach(function (d) { LABEL[d.getAttribute("data-step")] = d.querySelector("span").textContent; });

  var COPY = {
    start: ["Set up your profile", ""],
    details: ["Let's start with you.",
              "Your name and how employers reach you. Every application asks for these."],
    address: ["Where are you based?",
              "Forms ask for your address in parts. We keep it that way, so every box gets the right piece."],
    experience: ["Your work experience.",
                 "Most recent first. The more detail here, the better your tailored resumes and filled applications."],
    education: ["Your education.",
                "Most recent first. Years only — “To” can be your expected graduation year."],
    skills: ["Your skills.",
             "Every skill here can be added to the skill boxes on application forms."],
    preferences: ["What are you looking for?",
                  "Salary, notice period and start date are only ever filled from your answers here — never guessed."],
    authorization: ["Work authorization.",
                    "Almost every application asks these. Autofill answers them only from here — never guessed."],
    eeo: ["Voluntary self-identification.",
          "Optional. Anything left as “Not set” is answered “Decline to self-identify”. Never sent to the AI."],
    done: ["Your profile is ready.",
           "Open any job application and press Autofill in the TailorCV panel."]
  };

  // Answers applications can't do without: outlined until filled.
  var NEED = {
    details: ["nameTitle", "firstName", "lastName", "phone", "dateOfBirth"],
    experience: ["yearsExperience"],
    education: ["educationHistory"],
    address: ["city", "country"],
    authorization: ["workAuthorized", "requiresSponsorship", "nationality"]
  };
  var NEED_LABEL = {
    firstName: "First name", lastName: "Last name", phone: "Phone number", city: "City",
    country: "Country", workAuthorized: "Authorized to work", requiresSponsorship: "Visa sponsorship",
    nationality: "Country of citizenship", dateOfBirth: "Date of birth", nameTitle: "Title", yearsExperience: "Total years of experience",
    educationHistory: "Education (every box)"
  };
  var PRE = D.hasResume ? "From your resume" : "Pre-filled";

  var card = $("ob-card"), body = $("ob-body"), errEl = $("ob-error");
  var nextBtn = $("ob-next"), skipBtn = $("ob-skip"), backBtn = $("ob-back");
  var step = D.step === "start" || D.step === "done" || PAGES.indexOf(D.step) >= 0 ? D.step : "start";
  var busy = false;

  function csrfToken() {
    var m = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : "";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function val(key) { var f = fields[key]; return f ? f.value : ""; }
  function src(key) { var f = fields[key]; return f ? f.source : ""; }
  function hasValue(key) {
    var v = val(key);
    if (key === "educationHistory") {
      return Array.isArray(v) && v.length > 0 && v.every(function (e) {
        return LISTS.education.cols.every(function (c) { return String((e || {})[c[0]] || "").trim(); });
      });
    }
    if (v && typeof v === "object" && !Array.isArray(v)) return !!String(v.number || "").trim();
    if (Array.isArray(v)) return v.length > 0;
    return !!String(v || "").trim();
  }
  function showError(text) { errEl.textContent = text || ""; errEl.hidden = !text; }
  function detail(data, fallback) {
    if (data && typeof data.detail === "string") return data.detail;
    if (data && Array.isArray(data.detail) && data.detail.length) return data.detail.map(function (d) { return d.msg; }).join(" ");
    return fallback;
  }

  // ── saving ─────────────────────────────────────────────────
  function saveValues(values) {
    return fetch("/api/profile", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRFToken": csrfToken() },
      body: JSON.stringify({ values: values })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) throw new Error(r.status === 401 ? "Your session expired. Please log in again."
                                                    : detail(data, "Could not save. Please try again."));
        if (data && data.fields) fields = data.fields;
        return data;
      });
    });
  }

  function skipAll() {
    // Saving nothing still creates the profile, so this setup isn't shown again.
    busy = true;
    saveValues({}).catch(function () { /* the profile page still opens */ })
      .then(function () { location.href = "/profile"; });
  }

  // ── field builders ─────────────────────────────────────────
  // Every field is wrapped with its key, so the "From your resume" tag and the
  // "Please fill this in" outline work the same way on every page.
  function tag(key) { return src(key) === "suggested" ? '<em class="ob-tag">' + PRE + '</em>' : ""; }
  function wrap(key, label, control, o) {
    o = o || {};
    return '<label class="ob-field' + (o.wide ? " wide" : "") + (src(key) === "suggested" ? " pre" : "") +
      '" data-key="' + key + '"><span class="ob-label">' + esc(label) +
      (o.optional ? ' <small>optional</small>' : "") + tag(key) + '</span>' + control +
      (o.help ? '<small class="ob-help">' + esc(o.help) + '</small>' : "") +
      '<small class="ob-need-msg">Please fill this in</small></label>';
  }
  function text(key, label, o) {
    o = o || {};
    return wrap(key, label, '<input id="f-' + key + '" value="' + esc(val(key)) + '"' +
      (o.ph ? ' placeholder="' + esc(o.ph) + '"' : "") + (o.attrs || "") + '>', o);
  }
  function sel(key, label, options, o) {
    var v = val(key);
    return wrap(key, label, '<select id="f-' + key + '">' + (options || []).map(function (op) {
      return '<option value="' + esc(op[0]) + '"' + (op[0] === v ? " selected" : "") + '>' + esc(op[1]) + '</option>';
    }).join("") + '</select>', o);
  }
  // Years of experience: 0 to 40. The field is free text on the profile page, so a value
  // saved there that isn't a whole number in range ("2.5", "5+") stays as its own option
  // rather than being wiped on save.
  function yearOptions() {
    var opts = [["", "Select"]], v = String(val("yearsExperience") || "").trim();
    for (var n = 0; n <= 40; n++) opts.push([String(n), n === 1 ? "1 year" : n + " years"]);
    if (v && !opts.some(function (o) { return o[0] === v; })) opts.splice(1, 0, [v, v]);
    return opts;
  }
  // Notice period: the choices application forms offer. A value typed on the profile
  // page that isn't one of them stays as its own option, so saving doesn't wipe it.
  function noticeOptions() {
    var opts = [["", "Select"], ["Immediately", "Immediately"], ["1 week", "1 week"], ["2 weeks", "2 weeks"],
                ["15 days", "15 days"], ["30 days", "30 days (1 month)"], ["45 days", "45 days"],
                ["60 days", "60 days (2 months)"], ["90 days", "90 days (3 months)"], ["More than 90 days", "More than 90 days"]];
    var v = String(val("noticePeriod") || "").trim();
    if (v && !opts.some(function (o) { return o[0] === v; })) opts.splice(1, 0, [v, v]);
    return opts;
  }
  // Start date as ISO (2026-09-01): what a calendar input gives, and the one shape the
  // autofill reads without guessing day-first or month-first. Older free-text values are
  // converted the way the autofill reads them (match.js parseLooseDate: month first
  // unless the first number can only be a day).
  function toIsoDate(t) {
    var m, p2 = function (n) { return ("0" + n).slice(-2); };
    t = String(t || "").trim();
    if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return m[1] + "-" + p2(m[2]) + "-" + p2(m[3]);
    if ((m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/))) {
      var a = +m[1], b = +m[2], mo = a > 12 ? b : a, d = a > 12 ? a : b;
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return m[3] + "-" + p2(mo) + "-" + p2(d);
    }
    return "";
  }
  function startDateField() {
    var raw = String(val("availableStartDate") || "").trim(), iso = toIsoDate(raw);
    var today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    return wrap("availableStartDate", "Earliest start date",
      '<input id="f-availableStartDate" type="date" min="' + today + '" value="' + esc(iso) + '">',
      { help: raw && !iso ? "Saved as \u201c" + raw + "\u201d. Pick a date to replace it." : "" });
  }
  // Salary: currency + amount + period (static/salary_field.js), stored as
  // "INR 1800000 per year" in the hidden box that saving reads.
  function salaryField(key, label, o) {
    return wrap(key, label, '<input type="hidden" id="f-' + key + '" data-main value="' + esc(val(key)) + '">' +
                            '<div class="ob-sal" data-sal-for="' + key + '"></div>', o);
  }
  function mountSalaries() {
    if (!window.TCV_SALARY) return;
    Array.prototype.forEach.call(body.querySelectorAll("[data-sal-for]"), function (box) {
      window.TCV_SALARY.mount(box, {
        hidden: $("f-" + box.getAttribute("data-sal-for")),
        // The country from the Address page picks the currency to start with.
        defaultCurrency: function () { return window.TCV_SALARY.currencyFor(val("country")); }
      });
    });
  }
  function yesNo(key, question) {
    var v = val(key);
    return '<div class="ob-q" data-key="' + key + '"><span class="ob-q-text">' + esc(question) + '</span>' +
      '<div class="ob-choice">' + ["yes", "no"].map(function (c) {
        return '<button type="button" class="ob-pick' + (v === c ? " on" : "") + '" data-v="' + c + '">' + (c === "yes" ? "Yes" : "No") + '</button>';
      }).join("") + '</div><small class="ob-need-msg">Please answer</small></div>';
  }
  function sub(title) { return '<h3 class="ob-sub">' + esc(title) + '</h3>'; }
  function grid(html) { return '<div class="ob-grid">' + html + '</div>'; }

  function readKeys(keys) {
    var out = {};
    keys.forEach(function (k) { var el = $("f-" + k); if (el) out[k] = el.value.trim(); });
    return out;
  }
  function picks() {
    var out = {};
    Array.prototype.forEach.call(body.querySelectorAll(".ob-q"), function (q) {
      var on = q.querySelector(".ob-pick.on");
      out[q.getAttribute("data-key")] = on ? on.getAttribute("data-v") : "";
    });
    return out;
  }

  // ── important fields: outlined while empty, and the line under the title ──
  function filled(node) {
    if (node.classList.contains("ob-q")) return !!node.querySelector(".ob-pick.on");
    var el = node.querySelector("[data-main]") || node.querySelector("input, select, textarea");
    return !!(el && String(el.value || "").trim());
  }
  function refreshNeeds() {
    var need = NEED[step] || [], missing = 0;
    Array.prototype.forEach.call(body.querySelectorAll("[data-key]"), function (node) {
      var important = need.indexOf(node.getAttribute("data-key")) >= 0;
      var empty = important && !filled(node);
      node.classList.toggle("need", empty);
      if (empty) missing++;
    });
    // Boxes inside a list entry whose every box is required (education).
    Array.prototype.forEach.call(body.querySelectorAll(".ob-field[data-req]"), function (node) {
      var empty = !node.closest("[hidden]") && !filled(node);
      node.classList.toggle("need", empty);
      if (empty) missing++;
    });
    var pre = body.querySelectorAll(".pre").length + (body.querySelector(".ob-note-pre") ? 1 : 0);
    var parts = [];
    if (pre) parts.push('<span class="ob-tally-pre">✓ ' + (D.hasResume ? "Filled " + pre + (pre === 1 ? " field" : " fields") + " from your resume — check them"
                                                                     : pre + " pre-filled") + '</span>');
    if (missing) parts.push('<span class="ob-tally-need">' + missing + (missing === 1 ? " field still needs" : " fields still need") + ' you</span>');
    var tally = $("ob-tally");
    tally.innerHTML = parts.join("");
    tally.hidden = !parts.length;
  }

  // ── list editors (education, experience) ───────────────────
  var LISTS = {
    education: {
      key: "educationHistory", noun: "Education", required: true,
      cols: [["school", "School or university", "wide"], ["degree", "Degree", ""], ["field", "Field of study", ""],
             ["from", "From (year)", "year"], ["to", "To (year, or expected)", "year"], ["gpa", "GPA / percentage", "gpa"]]
    },
    experience: {
      key: "workExperience", noun: "Work experience",
      cols: [["title", "Position title", "wide"], ["company", "Company", ""], ["location", "Location", ""],
             ["from", "Start (MM/YYYY)", "my", "06/2024"], ["to", "End (MM/YYYY)", "my", "05/2025"],
             ["current", "I currently work here", "check"], ["description", "Description", "area"]]
    }
  };

  function entryHtml(spec, e, n) {
    return '<div class="ob-entry"><div class="ob-entry-head"><b>' + spec.noun + ' ' + (n + 1) + '</b>' +
      '<button type="button" class="ob-del" aria-label="Remove">' +
      '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button></div>' +
      '<div class="ob-grid">' + spec.cols.map(function (c) {
        var v = e[c[0]];
        if (c[2] === "check") {
          return '<label class="ob-check wide"><input type="checkbox" data-f="' + c[0] + '"' + (v ? " checked" : "") + '> ' + esc(c[1]) + '</label>';
        }
        if (c[2] === "area") {
          return '<label class="ob-field wide"><span class="ob-label">' + esc(c[1]) + '</span><textarea data-f="' + c[0] + '" rows="5">' + esc(v) + '</textarea></label>';
        }
        var req = spec.required ? " data-req" : "", needMsg = spec.required ? '<small class="ob-need-msg">Please fill this in</small>' : "";
        if (c[2] === "year") {
          return '<label class="ob-field"' + req + '><span class="ob-label">' + esc(c[1]) + '</span>' +
            '<select data-f="' + c[0] + '">' + yearList(v).map(function (o) {
              return '<option value="' + esc(o[0]) + '"' + (o[0] === String(v || "") ? " selected" : "") + '>' + esc(o[1]) + '</option>';
            }).join("") + '</select>' + needMsg + '<small class="ob-bad-msg"></small></label>';
        }
        if (c[2] === "gpa") {
          var g = splitGpa(v);
          return '<label class="ob-field"' + req + '><span class="ob-label">' + esc(c[1]) + '</span>' +
            '<div class="ob-gpa"><select data-f="gpaScale" aria-label="Grade type">' + g.scales.map(function (o) {
              return '<option value="' + esc(o[0]) + '"' + (o[0] === g.scale ? " selected" : "") + '>' + esc(o[1]) + '</option>';
            }).join("") + '</select>' +
            '<input data-f="gpa" data-main inputmode="decimal" maxlength="6" autocomplete="off" value="' + esc(g.num) +
            '" placeholder="' + gpaHint(g.scale) + '" aria-label="Score"></div>' +
            needMsg + '<small class="ob-bad-msg"></small></label>';
        }
        if (c[2] === "my") {
          var ended = c[0] === "to" && e.current;
          return '<label class="ob-field"><span class="ob-label">' + esc(c[1]) + '</span>' +
            '<input data-f="' + c[0] + '" data-date="my" inputmode="numeric" maxlength="7" autocomplete="off" value="' +
            (ended ? "" : esc(v)) + '" placeholder="' + (ended ? "Present" : esc(c[3])) + '"' + (ended ? " disabled" : "") + '>' +
            '<small class="ob-bad-msg"></small></label>';
        }
        return '<label class="ob-field' + (c[2] === "wide" ? " wide" : "") + '"' + (spec.required ? " data-req" : "") +
          '><span class="ob-label">' + esc(c[1]) + '</span>' +
          '<input data-f="' + c[0] + '" value="' + esc(v) + '" placeholder="' + esc(c[3] || "") + '">' +
          (spec.required ? '<small class="ob-need-msg">Please fill this in</small>' : "") + '</label>';
      }).join("") + '</div></div>';
  }

  function listHtml(spec) {
    var entries = val(spec.key);
    var fromResume = src(spec.key) === "suggested" && Array.isArray(entries) && entries.length;
    if (!Array.isArray(entries) || !entries.length) entries = [{}];
    return (fromResume ? '<div class="ob-note ob-note-pre">✓ ' + (D.hasResume ? "Filled in from your resume" : "Pre-filled") +
                         ' — check the titles and dates, then save.</div>' : "") +
      '<div class="ob-list" data-list="' + spec.key + '">' + entries.map(function (e, n) { return entryHtml(spec, e, n); }).join("") + '</div>' +
      '<button type="button" class="ob-add">+ Add ' + spec.noun.toLowerCase() + '</button>';
  }

  function readList(spec) {
    return Array.prototype.map.call(body.querySelectorAll(".ob-entry"), function (node) {
      var e = {};
      spec.cols.forEach(function (c) {
        var el = node.querySelector('[data-f="' + c[0] + '"]');
        if (!el) return;
        if (c[2] === "gpa") { e.gpa = joinGpa(node); return; }
        e[c[0]] = c[2] === "check" ? el.checked : el.value.trim();
      });
      return e;
    }).filter(function (e) {
      return Object.keys(e).some(function (k) { return k !== "current" && e[k]; });
    });
  }

  function wireList(spec) {
    function renumber() {
      Array.prototype.forEach.call(body.querySelectorAll(".ob-entry-head b"), function (b, n) { b.textContent = spec.noun + " " + (n + 1); });
    }
    body.addEventListener("click", function (e) {
      var del = e.target.closest(".ob-del");
      if (del) { del.closest(".ob-entry").remove(); renumber(); refreshNeeds(); return; }
      if (e.target.closest(".ob-add")) {
        var list = body.querySelector(".ob-list");
        list.insertAdjacentHTML("beforeend", entryHtml(spec, {}, list.children.length));
        var first = list.lastElementChild.querySelector("input");
        if (first) first.focus();
        refreshNeeds();
      }
    });
  }

  // ── education: year lists and GPA ───────────────────────────
  // Years newest first, as application forms list them; "To" may be an expected year.
  function yearList(v) {
    var top = new Date().getFullYear() + 8, opts = [["", "Select year"]];
    for (var y = top; y >= 1970; y--) opts.push([String(y), String(y)]);
    v = String(v || "").trim();
    if (v && !opts.some(function (o) { return o[0] === v; })) opts.splice(1, 0, [v, v]);  // keep an odd saved value
    return opts;
  }
  // A saved GPA ("8.5/10", "85%", "3.8/4", "8.5") as a scale and a number.
  function splitGpa(v) {
    var t = String(v || "").trim(), scales = [["10", "GPA out of 10"], ["4", "GPA out of 4"], ["%", "Percentage"]], m;
    var out = { scale: "10", num: t, scales: scales };
    if ((m = t.match(/^(\d+(?:\.\d+)?)\s*%$/))) { out.scale = "%"; out.num = m[1]; }
    else if ((m = t.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/))) {
      out.num = m[1]; out.scale = m[2] === "100" ? "%" : m[2];
      if (!scales.some(function (o) { return o[0] === out.scale; })) scales.push([out.scale, "GPA out of " + out.scale]);  // e.g. a saved 4.5/5
    }
    else if (/^\d+(?:\.\d+)?$/.test(t) && +t > 10) out.scale = "%";
    return out;
  }
  function gpaHint(scale) { return scale === "%" ? "85" : scale === "4" ? "3.6" : scale === "10" ? "8.5" : ""; }
  function joinGpa(node) {
    var num = node.querySelector('[data-f="gpa"]').value.trim(), scale = node.querySelector('[data-f="gpaScale"]').value;
    return num ? (scale === "%" ? num + "%" : num + "/" + scale) : "";
  }
  function setBad(el, msg) {
    var f = el.closest(".ob-field");
    f.classList.toggle("bad", !!msg);
    f.querySelector(".ob-bad-msg").textContent = msg;
    return msg;
  }
  function eduProblems(entry) {     // marks one school's boxes; the first bad one, or null
    var bad = null;
    var from = entry.querySelector('[data-f="from"]'), to = entry.querySelector('[data-f="to"]');
    if (to && setBad(to, from.value && to.value && +to.value < +from.value ? "Ends before it starts." : "")) bad = bad || to;
    var num = entry.querySelector('[data-f="gpa"]');
    if (num) {
      var scale = entry.querySelector('[data-f="gpaScale"]').value, max = scale === "%" ? 100 : +scale, v = num.value.trim(), msg = "";
      if (v && !(/^\d+(\.\d{1,2})?$/.test(v) && +v > 0 && +v <= max)) {
        msg = scale === "%" ? "Enter a percentage up to 100, like 85." : "Enter a GPA up to " + max + ", like " + gpaHint(scale) + ".";
      }
      if (setBad(num, msg)) bad = bad || num;
    }
    return bad;
  }
  function checkEducation() {
    var bad = null;
    Array.prototype.forEach.call(body.querySelectorAll(".ob-entry"), function (en) {
      var b = eduProblems(en);
      if (b && !bad) bad = b;
    });
    return bad;
  }
  function wireEducation() {
    body.addEventListener("input", function (e) {
      var el = e.target;
      if (!el.matches || !el.matches('[data-f="gpa"]')) return;
      var parts = el.value.replace(/[^\d.]/g, "").split(".");               // digits and one dot
      var clean = parts.shift() + (parts.length ? "." + parts.join("") : "");
      if (clean !== el.value) el.value = clean;
      if (el.closest(".ob-field").classList.contains("bad")) eduProblems(el.closest(".ob-entry"));
    });
    body.addEventListener("focusout", function (e) {
      if (e.target.matches && e.target.matches('[data-f="gpa"]')) eduProblems(e.target.closest(".ob-entry"));
    });
    body.addEventListener("change", function (e) {
      var el = e.target;
      if (!el.matches || !el.matches('[data-f="from"], [data-f="to"], [data-f="gpaScale"]')) return;
      if (el.matches('[data-f="gpaScale"]')) el.closest(".ob-gpa").querySelector("input").placeholder = gpaHint(el.value);
      eduProblems(el.closest(".ob-entry"));
    });
    Array.prototype.forEach.call(body.querySelectorAll(".ob-entry"), eduProblems);
  }

  // ── job dates: MM/YYYY only ─────────────────────────────────
  // The server rejects anything else (routers/profile_page.py _validated_experience),
  // so the boxes take digits only, add the slash themselves, and say what's wrong
  // next to the box instead of after Save.
  var MY_RE = /^(0[1-9]|1[0-2])\/(19|20)\d{2}$/;
  var MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  function toMonthYear(t) {           // a pasted "Jan 2024" / "2024-01" / "1/2024" → "01/2024"
    var m = t.match(/^\s*([A-Za-z]{3,9})\.?,?\s*'?(\d{4})\s*$/);
    if (m && MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) >= 0)
      return ("0" + (MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1)).slice(-2) + "/" + m[2];
    m = t.match(/^\s*(\d{4})\s*[\/.-]\s*(\d{1,2})\s*$/);
    if (m && +m[2] >= 1 && +m[2] <= 12) return ("0" + m[2]).slice(-2) + "/" + m[1];
    m = t.match(/^\s*(\d{1,2})\s*[\/.-]\s*(\d{4})\s*$/);
    if (m && +m[1] >= 1 && +m[1] <= 12) return ("0" + m[1]).slice(-2) + "/" + m[2];
    return "";
  }
  function maskMonthYear(el) {
    var raw = el.value, whole = toMonthYear(raw);
    if (whole) { if (whole !== raw) el.value = whole; return; }
    if (/^\d[\/.\-\s]/.test(raw)) raw = "0" + raw;   // "6/" → month 06
    var d = raw.replace(/\D/g, "").slice(0, 6);
    if (/^[2-9]/.test(d)) d = ("0" + d).slice(0, 6);  // no month starts with 2-9
    var out = d.length > 2 ? d.slice(0, 2) + "/" + d.slice(2) : d;
    if (out !== el.value) el.value = out;
  }
  function ym(v) { var p = v.split("/"); return +p[1] * 12 + +p[0]; }
  function dateProblem(el) {
    var v = el.value.trim();
    if (!v || el.disabled) return "";
    if (/^\d{4}$/.test(v)) return "Add the month: MM/YYYY, like 06/" + v + ".";
    if (!MY_RE.test(v)) return "Use MM/YYYY, like 06/2024.";
    if (el.getAttribute("data-f") === "to") {
      var from = el.closest(".ob-entry").querySelector('[data-f="from"]');
      if (from && MY_RE.test(from.value.trim()) && ym(v) < ym(from.value.trim())) return "End is before start.";
    }
    return "";
  }
  function markDate(el) {
    var msg = dateProblem(el), f = el.closest(".ob-field");
    f.classList.toggle("bad", !!msg);
    f.querySelector(".ob-bad-msg").textContent = msg;
    return msg;
  }
  function checkDates() {             // the first bad date box, or null
    var bad = null;
    Array.prototype.forEach.call(body.querySelectorAll('[data-date="my"]'), function (el) {
      if (markDate(el) && !bad) bad = el;
    });
    return bad;
  }
  function wireDates() {
    body.addEventListener("input", function (e) {
      var el = e.target;
      if (!el.matches || !el.matches('[data-date="my"]')) return;
      maskMonthYear(el);
      // Clear a warning as soon as the box is fixed; new ones wait for blur.
      if (el.closest(".ob-field").classList.contains("bad") || MY_RE.test(el.value)) markDate(el);
      var to = el.getAttribute("data-f") === "from" && el.closest(".ob-entry").querySelector('[data-f="to"]');
      if (to && to.closest(".ob-field").classList.contains("bad")) markDate(to);
    });
    body.addEventListener("focusout", function (e) {
      if (e.target.matches && e.target.matches('[data-date="my"]')) markDate(e.target);
    });
    body.addEventListener("change", function (e) {
      if (!e.target.matches || !e.target.matches('[data-f="current"]')) return;
      var to = e.target.closest(".ob-entry").querySelector('[data-f="to"]');
      if (!to) return;
      to.disabled = e.target.checked;
      if (e.target.checked) to.value = "";
      to.placeholder = e.target.checked ? "Present" : "05/2025";
      markDate(to);
    });
    // Resume dates without a month ("2021") are flagged straight away.
    Array.prototype.forEach.call(body.querySelectorAll('[data-date="my"]'), function (el) { if (el.value) markDate(el); });
  }

  function wirePicks() {
    body.addEventListener("click", function (e) {
      var b = e.target.closest(".ob-pick");
      if (!b) return;
      var on = b.classList.contains("on");
      Array.prototype.forEach.call(b.parentNode.children, function (x) { x.classList.remove("on"); });
      if (!on) b.classList.add("on");
      refreshNeeds();
    });
  }

  // ── pages ──────────────────────────────────────────────────
  var ICON = {
    upload: '<svg viewBox="0 0 24 24"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 17v-6M9 14l3-3 3 3"/></svg>',
    pen: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    file: '<svg viewBox="0 0 24 24"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M8 13h8M8 17h5"/></svg>'
  };

  var STEP = {
    start: {
      html: function () {
        var onFile = D.hasResume
          ? '<div class="ob-onfile">' + ICON.file + '<div><b>' + esc(D.resumeFilename) + '</b><small>Resume on file' +
            (D.resumeUploaded ? " · uploaded " + esc(D.resumeUploaded) : "") + '</small></div>' +
            '<button type="button" class="ob-onfile-go" id="ob-use-file">Continue with it →</button></div>'
          : "";
        return '<div class="ob-start">' +
          '<label class="ob-choice-card is-rec" id="ob-drop">' +
            '<input type="file" id="ob-file" accept="application/pdf,.pdf" hidden>' +
            '<span class="ob-badge">Recommended</span>' +
            '<span class="ob-cc-ico">' + ICON.upload + '</span>' +
            '<b>Upload my resume</b>' +
            '<span class="ob-cc-text">We read it and fill in most of your profile. You check it and add what\'s missing.</span>' +
            '<small id="ob-drop-text">PDF up to 10 MB · click, or drop it here</small>' +
          '</label>' +
          '<button type="button" class="ob-choice-card" id="ob-manual">' +
            '<span class="ob-cc-ico">' + ICON.pen + '</span>' +
            '<b>Fill it in myself</b>' +
            '<span class="ob-cc-text">Go page by page and type your details. You can upload a resume later on your profile.</span>' +
            '<small>About 8 minutes</small>' +
          '</button>' +
        '</div>' + onFile +
        '<button type="button" class="ob-link" id="ob-skip-all">Skip setup for now</button>';
      },
      wire: function () {
        var drop = $("ob-drop"), file = $("ob-file");
        function take(f) {
          if (!f || busy) return;
          if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") { showError("Please upload a PDF."); return; }
          if (f.size > 10 * 1024 * 1024) { showError("That PDF is over 10 MB — please upload a smaller file."); return; }
          showError("");
          $("ob-drop-text").textContent = "✓ " + f.name;
          drop.classList.add("has-file");
          readResume(f).catch(function (err) { showError(err.message); });
        }
        file.addEventListener("change", function () { take(file.files && file.files[0]); file.value = ""; });
        ["dragenter", "dragover"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
        ["dragleave", "drop"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
        drop.addEventListener("drop", function (e) { take(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]); });
        $("ob-manual").addEventListener("click", function () { go("details"); });
        if ($("ob-use-file")) $("ob-use-file").addEventListener("click", function () {
          if (!busy) readResume(null).catch(function (err) { showError(err.message); });
        });
        $("ob-skip-all").addEventListener("click", skipAll);
      }
    },

    details: {
      html: function () {
        var ph = val("phone") || {};
        var today = new Date().toISOString().slice(0, 10);
        return grid(
          sel("nameTitle", "Title", OPT.title) +
          text("firstName", "First name", { attrs: ' autocomplete="given-name"' }) +
          text("middleName", "Middle name", { optional: true, attrs: ' autocomplete="additional-name"' }) +
          text("lastName", "Last name", { attrs: ' autocomplete="family-name"' }) +
          wrap("email", "Email", '<input id="f-email" value="' + esc(val("email")) + '" readonly>', { help: "Your account email." }) +
          wrap("phone", "Phone", '<div class="ob-phone"><input id="f-phone-code" value="' + esc(ph.code || "") +
               '" placeholder="+91" maxlength="6" inputmode="tel" aria-label="Country code">' +
               '<input id="f-phone-number" data-main value="' + esc(ph.number || "") +
               '" maxlength="20" inputmode="tel" autocomplete="tel-national" aria-label="Phone number"></div>') +
          text("dateOfBirth", "Date of birth", { attrs: ' type="date" max="' + today + '"',
                                                 help: "Only for forms that ask. Never sent to the AI." })) +
          sub("Links") +
          grid(text("linkedinUrl", "LinkedIn", { ph: "linkedin.com/in/…" }) +
               text("githubUrl", "GitHub", { ph: "github.com/…", optional: true }) +
               text("portfolioUrl", "Portfolio / website", { ph: "https://…", optional: true, wide: true }));
      },
      save: function () {
        var v = readKeys(["nameTitle", "firstName", "middleName", "lastName", "dateOfBirth",
                          "linkedinUrl", "githubUrl", "portfolioUrl"]);
        v.phone = { code: $("f-phone-code").value.trim(), number: $("f-phone-number").value.trim() };
        return saveValues(v);
      }
    },

    address: {
      html: function () {
        var countries = (OPT.country || []).filter(function (c) { return c[0]; })
          .map(function (c) { return '<option value="' + esc(c[1]) + '">'; }).join("");
        return grid(
          text("addressLine1", "Address line 1", { ph: "House / flat, street", wide: true, attrs: ' autocomplete="address-line1"' }) +
          text("addressLine2", "Address line 2", { ph: "Area, landmark", wide: true, optional: true, attrs: ' autocomplete="address-line2"' }) +
          text("city", "City", { attrs: ' autocomplete="address-level2"' }) +
          text("state", "State / region", { attrs: ' autocomplete="address-level1"' }) +
          text("postalCode", "Postal code", { attrs: ' autocomplete="postal-code"' }) +
          text("country", "Country", { attrs: ' list="ob-countries" autocomplete="country-name"' }) +
          text("location", "Location in one line", { ph: "City, Country", wide: true,
                                                     help: "For “Where are you based?” questions." })) +
          '<datalist id="ob-countries">' + countries + '</datalist>';
      },
      save: function () {
        return saveValues(readKeys(["addressLine1", "addressLine2", "city", "state", "postalCode", "country", "location"]));
      }
    },

    experience: {
      html: function () {
        return '<label class="ob-check ob-check-card"><input type="checkbox" id="ob-first-job"> I\'m looking for my first job — no work experience yet</label>' +
          listHtml(LISTS.experience) +
          '<div class="ob-grid ob-grid-after">' + sel("yearsExperience", "Total years of experience", yearOptions()) + '</div>';
      },
      wire: function () {
        wireList(LISTS.experience);
        wireDates();
        $("ob-first-job").addEventListener("change", function () {
          var off = this.checked;
          Array.prototype.forEach.call(body.querySelectorAll(".ob-list, .ob-add, .ob-note-pre"), function (n) { n.hidden = off; });
          // No experience yet: the required years field is 0, not a blank to chase.
          var years = $("f-yearsExperience");
          if (off && !years.value.trim()) years.value = "0";
        });
      },
      save: function () {
        var v = readKeys(["yearsExperience"]);
        if (!$("ob-first-job").checked) {
          var bad = checkDates();
          if (bad) { bad.focus(); throw new Error("Fix the dates marked in red. Use MM/YYYY, like 06/2024."); }
        }
        v.workExperience = $("ob-first-job").checked ? [] : readList(LISTS.experience);
        return saveValues(v);
      }
    },

    education: {
      html: function () { return listHtml(LISTS.education); },
      wire: function () { wireList(LISTS.education); wireEducation(); },
      save: function () {
        var bad = checkEducation();
        if (bad) { bad.focus(); throw new Error("Fix the boxes marked in red."); }
        return saveValues({ educationHistory: readList(LISTS.education) });
      }
    },

    skills: {
      html: function () {
        return '<label class="ob-field wide' + (src("skills") === "suggested" ? " pre" : "") + '" data-key="skills">' +
          '<span class="ob-label">Search and add your skills' + tag("skills") + '</span>' +
          '<div class="ob-combo"><input id="ob-skill-input" placeholder="Search all skills…" autocomplete="off" ' +
          'role="combobox" aria-expanded="false" aria-controls="ob-skill-list" aria-autocomplete="list">' +
          '<svg class="ob-combo-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>' +
          '<ul class="ob-combo-list" id="ob-skill-list" role="listbox" hidden></ul></div></label>' +
          sub("Your skills") + '<div class="ob-chips" id="ob-chips"></div>';
      },
      wire: function () {
        var list = String(val("skills") || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
        var chips = $("ob-chips"), inp = $("ob-skill-input"), menu = $("ob-skill-list");
        var catalog = [], shown = [], active = -1;
        var has = function (s) { return list.some(function (x) { return x.toLowerCase() === s.toLowerCase(); }); };

        function draw() {
          chips.innerHTML = list.length ? list.map(function (s, i) {
            return '<span class="ob-chip">' + esc(s) + '<button type="button" data-i="' + i + '" aria-label="Remove ' + esc(s) + '">×</button></span>';
          }).join("") : '<p class="ob-muted">No skills yet — search above, or type your own and press Enter.</p>';
        }
        function add(s) {
          s = String(s || "").trim();
          if (s && !has(s)) list.push(s);
          draw();
        }
        // The whole list, filtered as you type: names starting with the query first.
        function open() {
          var q = inp.value.trim().toLowerCase();
          var pool = catalog.filter(function (s) { return !has(s); });
          if (q) {
            var starts = pool.filter(function (s) { return s.toLowerCase().indexOf(q) === 0; });
            var inside = pool.filter(function (s) { var i = s.toLowerCase().indexOf(q); return i > 0; });
            pool = starts.concat(inside);
          }
          shown = pool.slice(0, 200);
          active = shown.length ? 0 : -1;
          var custom = q && !catalog.some(function (s) { return s.toLowerCase() === q; }) && !has(inp.value.trim());
          menu.innerHTML = shown.map(function (s, i) {
            return '<li role="option" data-i="' + i + '"' + (i === active ? ' class="on" aria-selected="true"' : "") + '>' + esc(s) + '</li>';
          }).join("") + (custom ? '<li role="option" class="ob-combo-custom" data-custom="1">+ Add “' + esc(inp.value.trim()) + '”</li>' : "") +
            (!shown.length && !custom ? '<li class="ob-combo-empty">No matching skills</li>' : "");
          menu.hidden = false;
          inp.setAttribute("aria-expanded", "true");
        }
        function close() { menu.hidden = true; inp.setAttribute("aria-expanded", "false"); }
        function move(d) {
          var items = menu.querySelectorAll("li[data-i]");
          if (!items.length) return;
          active = (active + d + items.length) % items.length;
          Array.prototype.forEach.call(items, function (li, i) { li.classList.toggle("on", i === active); });
          items[active].scrollIntoView({ block: "nearest" });
        }
        function pick(li) {
          if (!li) return;
          add(li.getAttribute("data-custom") ? inp.value : shown[Number(li.getAttribute("data-i"))]);
          inp.value = "";
          open();
          inp.focus();
        }

        inp.addEventListener("focus", open);
        inp.addEventListener("input", open);
        inp.addEventListener("keydown", function (e) {
          if (e.key === "ArrowDown") { e.preventDefault(); if (menu.hidden) open(); else move(1); }
          else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
          else if (e.key === "Escape") { close(); }
          else if (e.key === "Enter") {
            e.preventDefault();
            var on = menu.querySelector("li.on");
            if (on && !menu.hidden) pick(on);
            else if (inp.value.trim()) { add(inp.value); inp.value = ""; open(); }
          }
        });
        menu.addEventListener("mousedown", function (e) {
          e.preventDefault();   // keep the focus in the box
          pick(e.target.closest("li[data-i], li[data-custom]"));
        });
        document.addEventListener("click", function (e) { if (!e.target.closest(".ob-combo")) close(); });
        chips.addEventListener("click", function (e) {
          var b = e.target.closest("button[data-i]");
          if (b) { list.splice(Number(b.getAttribute("data-i")), 1); draw(); if (!menu.hidden) open(); }
        });

        fetch("/static/skills_catalog.json?v=1", { credentials: "same-origin" })
          .then(function (r) { return r.ok ? r.json() : []; })
          .catch(function () { return []; })
          .then(function (data) { catalog = Array.isArray(data) ? data : []; if (!menu.hidden) open(); });

        STEP.skills.list = function () { if (inp.value.trim()) { add(inp.value); inp.value = ""; } return list; };
        draw();
      },
      save: function () { return saveValues({ skills: STEP.skills.list().join(", ") }); }
    },

    preferences: {
      html: function () {
        return yesNo("willingToRelocate", "Are you willing to relocate?") +
          grid(sel("remotePreference", "Work arrangement", OPT.remote) +
               sel("noticePeriod", "Notice period", noticeOptions()) +
               startDateField() +
               salaryField("expectedSalary", "Expected salary", { wide: true }) +
               salaryField("currentSalary", "Current salary", { wide: true, optional: true,
                                                              help: "Leave empty if you are not working." }));
      },
      wire: function () {
        wirePicks();
        mountSalaries();
      },
      save: function () {
        var v = readKeys(["remotePreference", "noticePeriod", "availableStartDate", "expectedSalary", "currentSalary"]);
        // A saved start date the calendar can't show ("Immediately") is kept until a date is picked.
        var oldStart = String(val("availableStartDate") || "").trim();
        if (!v.availableStartDate && oldStart && !toIsoDate(oldStart)) v.availableStartDate = oldStart;
        v.willingToRelocate = picks().willingToRelocate;
        return saveValues(v);
      }
    },

    authorization: {
      html: function () {
        return yesNo("workAuthorized", "Are you authorized to work in the countries you apply to?") +
          yesNo("requiresSponsorship", "Will you now or in the future need visa sponsorship?") +
          grid(sel("nationality", "Country of citizenship", OPT.country) +
               text("visaStatus", "Visa status", { ph: "e.g. H-1B, F-1 OPT, Citizen", optional: true }) +
               sel("citizenshipStatus", "U.S. immigration status", OPT.citizenship,
                   { optional: true, wide: true, help: "Only if you hold U.S. citizenship, a green card, refugee or asylee status, or DACA." }));
      },
      wire: wirePicks,
      save: function () {
        var v = readKeys(["nationality", "visaStatus", "citizenshipStatus"]);
        var p = picks();
        v.workAuthorized = p.workAuthorized;
        v.requiresSponsorship = p.requiresSponsorship;
        return saveValues(v);
      }
    },

    eeo: {
      html: function () {
        return '<div class="ob-note">Employers in some countries are required to ask these. Your answers never affect autofill of anything else.</div>' +
          grid(sel("gender", "Gender", OPT.gender) +
               sel("raceEthnicity", "Race / ethnicity", OPT.race) +
               sel("veteranStatus", "Military / veteran status", OPT.veteran) +
               sel("disabilityStatus", "Disability", OPT.disability) +
               sel("lgbtqIdentity", "Do you identify as LGBTQ+?", OPT.lgbtq) +
               sel("genderPronouns", "Pronouns", OPT.pronouns));
      },
      save: function () {
        return saveValues(readKeys(["gender", "raceEthnicity", "veteranStatus", "disabilityStatus",
                                    "lgbtqIdentity", "genderPronouns"]));
      }
    },

    done: {
      html: function () {
        var missing = [];
        PAGES.forEach(function (p) {
          (NEED[p] || []).forEach(function (k) { if (!hasValue(k)) missing.push([p, k]); });
        });
        return '<div class="ob-done-art" aria-hidden="true"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg></div>' +
          (missing.length
            ? '<div class="ob-missing"><b>A few answers would help applications go through:</b><ul>' +
              missing.map(function (m) {
                return '<li><button type="button" class="ob-missing-go" data-step="' + m[0] + '">' + esc(NEED_LABEL[m[1]] || m[1]) +
                  '<span>' + esc(LABEL[m[0]] || "") + ' →</span></button></li>';
              }).join("") + '</ul></div>'
            : '<p class="ob-done-all">Everything important is filled in. You can change any answer on your profile.</p>') +
          '<div class="ob-done-actions"><a class="ob-next" href="/profile">Open my profile</a>' +
          '<button type="button" class="ob-skip" id="ob-close">Close this tab</button></div>' +
          '<p class="ob-muted ob-close-note" id="ob-close-note" hidden>You can close this tab now.</p>';
      },
      wire: function () {
        // Saving nothing creates the profile row, so /profile stops sending people here.
        saveValues({}).catch(function () { /* the profile page still works */ });
        body.addEventListener("click", function (e) {
          var b = e.target.closest(".ob-missing-go");
          if (b) go(b.getAttribute("data-step"));
        });
        $("ob-close").addEventListener("click", function () {
          window.close();
          setTimeout(function () { $("ob-close-note").hidden = false; }, 300);
        });
      }
    }
  };

  // ── resume: upload (or use the one on file), read it, open the pages filled in ──
  var STATUS = ["Reading your experience…", "Reading your education…", "Picking out your skills…",
                "Filling in your details…", "Almost done…"];

  function readResume(f) {
    busy = true;
    showError("");
    card.hidden = true;
    $("ob-progress").hidden = true;
    $("ob-parse").hidden = false;
    var status = $("ob-parse-status"), fill = $("ob-parse-fill");
    var pct = 0, s = 0, statusTimer = null;
    status.textContent = f ? "Uploading your resume…" : STATUS[0];
    var bar = setInterval(function () {
      pct = Math.min(92, pct + Math.max(0.4, (92 - pct) / 30));
      fill.style.width = pct + "%";
    }, 400);
    function reading() {
      status.textContent = STATUS[0];
      statusTimer = setInterval(function () {
        s = Math.min(STATUS.length - 1, s + 1);
        status.textContent = STATUS[s];
      }, 4500);
    }
    function stop() { clearInterval(bar); clearInterval(statusTimer); }

    var upload;
    if (f) {
      var fd = new FormData();
      fd.set("file", f);
      fd.set("template_id", String(D.templateId || 1));
      fd.set("style_id", String(D.styleId || 1));
      fd.set("cover_template", D.coverTemplate || "classic");
      upload = fetch("/api/extension/base-resume", {
        method: "POST", body: fd, credentials: "same-origin", headers: { "X-CSRFToken": csrfToken() }
      }).then(function (r) {
        if (!r.ok) return r.json().catch(function () { return {}; }).then(function (d) {
          throw new Error(detail(d, "Could not upload your resume. Please try again."));
        });
      });
    } else {
      upload = Promise.resolve();
    }
    return upload.then(function () {
      reading();
      // Read once now, so every page opens filled in.
      return fetch("/api/profile/resume-projects", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRFToken": csrfToken() }, body: "{}"
      }).catch(function () { /* the pages still open; the profile page reads it later */ });
    }).then(function () {
      stop();
      fill.style.width = "100%";
      status.textContent = "Done — opening your profile…";
      // Reload on the first page: the page arrives with everything just read.
      location.href = "/onboarding?step=details";
      return new Promise(function () {});   // navigating away
    }, function (err) {
      stop();
      busy = false;
      $("ob-parse").hidden = true;
      card.hidden = false;
      $("ob-progress").hidden = false;
      render();
      throw err;
    });
  }

  // ── frame ──────────────────────────────────────────────────
  var shownPct = 0, countTimer = null;
  function setProgress() {
    var i = PAGES.indexOf(step), n = PAGES.length;
    var pct = step === "done" ? 100 : (i < 0 ? 0 : Math.round(i / n * 100));
    $("ob-progress-label").textContent = step === "start" ? "Getting started"
      : step === "done" ? "All done" : "Step " + (i + 1) + " of " + n + " · " + LABEL[step];
    $("ob-progress-fill").style.width = pct + "%";
    // Count up (or down) to the new percentage.
    clearInterval(countTimer);
    var el = $("ob-progress-pct");
    countTimer = setInterval(function () {
      if (shownPct === pct) { clearInterval(countTimer); return; }
      shownPct += shownPct < pct ? 1 : -1;
      el.textContent = shownPct;
    }, 14);
    DOTS.forEach(function (d, n2) {
      var done = step === "done" || n2 < i;
      d.classList.toggle("on", n2 === i);
      d.classList.toggle("done", done);
      d.querySelector("i").textContent = done ? "✓" : String(n2 + 1);
      if (n2 === i) d.setAttribute("aria-current", "step"); else d.removeAttribute("aria-current");
    });
  }

  function render() {
    var i = PAGES.indexOf(step);
    setProgress();
    $("ob-title").textContent = COPY[step][0];
    $("ob-lead").textContent = COPY[step][1];
    $("ob-lead").hidden = !COPY[step][1];
    card.classList.toggle("is-start", step === "start");
    card.classList.toggle("is-done", step === "done");
    // A fresh body element, so listeners from the previous page don't pile up.
    var fresh = body.cloneNode(false);
    body.parentNode.replaceChild(fresh, body);
    body = fresh;
    body.innerHTML = STEP[step].html();
    if (STEP[step].wire) STEP[step].wire();
    body.addEventListener("input", refreshNeeds);
    body.addEventListener("change", refreshNeeds);
    refreshNeeds();

    $("ob-actions").hidden = step === "start" || step === "done";
    backBtn.hidden = i < 0;
    nextBtn.textContent = i === PAGES.length - 1 ? "Finish" : "Save and continue";
    nextBtn.disabled = skipBtn.disabled = backBtn.disabled = false;

    card.classList.remove("ob-enter");
    void card.offsetWidth;   // restart the entrance animation
    card.classList.add("ob-enter");
  }

  function go(next) {
    showError("");
    step = next;
    history.replaceState(null, "", "/onboarding?step=" + step);
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Leaving a page by Back, Next or a step dot saves it first; a failed save
  // keeps you on the page with the reason. Skip leaves without saving.
  function saveThen(target) {
    if (busy) return;
    if (!STEP[step].save) { go(target); return; }
    showError("");
    busy = true;
    nextBtn.disabled = skipBtn.disabled = backBtn.disabled = true;
    var label = nextBtn.textContent;
    nextBtn.textContent = "Saving…";
    Promise.resolve().then(function () { return STEP[step].save(); })
      .then(function () { busy = false; go(target); })
      .catch(function (err) {
        busy = false;
        showError(err && err.message ? err.message : "Could not save. Please try again.");
        nextBtn.disabled = skipBtn.disabled = backBtn.disabled = false;
        nextBtn.textContent = label;
      });
  }
  function after(s) { var i = PAGES.indexOf(s); return i < PAGES.length - 1 ? PAGES[i + 1] : "done"; }
  function before(s) { var i = PAGES.indexOf(s); return i > 0 ? PAGES[i - 1] : "start"; }

  nextBtn.addEventListener("click", function () { saveThen(after(step)); });
  skipBtn.addEventListener("click", function () { if (!busy) go(after(step)); });
  backBtn.addEventListener("click", function () { saveThen(before(step)); });
  DOTS.forEach(function (d) {
    d.addEventListener("click", function () {
      var target = d.getAttribute("data-step");
      if (target !== step) saveThen(target);
    });
  });

  $("ob-progress").hidden = false;
  render();
})();
