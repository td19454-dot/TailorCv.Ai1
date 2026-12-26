/* Salary as currency + amount + period, for the profile page and onboarding.
 *
 * Stored in the existing text columns as "INR 1800000 per year" (canonical()):
 * readable as it stands for anything that prints it, and read back exactly by
 * parse() here and by the extension (chrome-extension/src/autofill/salary.js,
 * which keeps its own copy of parse — the two must agree).
 *
 * Older free text ("12 LPA", "$90,000", "90k USD") is read the same way; what
 * cannot be read is kept as written and shown, never thrown away.
 *
 *   TCV_SALARY.mount(container, { hidden, defaultCurrency })  draws the field
 *   TCV_SALARY.sync(hidden)       re-reads the hidden input after a code change
 *   TCV_SALARY.display(text)      "₹18,00,000 per year (18 LPA)" for read-only views
 *   TCV_SALARY.parse(text)        { cur, amount, period } | null
 *   TCV_SALARY.currencyFor(country)
 */
(function () {
  "use strict";

  // The 154 active ISO 4217 currencies (Dec 2026): no funds, metals or test codes, and
  // none retired (BGN → EUR in 2026, ANG → XCG in 2025, HRK → EUR in 2023).
  var CODES = ("AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD " +
    "CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP " +
    "GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD " +
    "KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN " +
    "NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP " +
    "SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND " +
    "VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG").split(" ");
  var COMMON = ["USD", "EUR", "GBP", "INR", "CAD", "AUD", "SGD", "AED", "JPY", "CNY"];

  // Every country in the profile's country list (routers/profile_page.py
  // COUNTRY_OPTIONS) → the currency salaries there are quoted in.
  var BY_COUNTRY = {
    "Afghanistan": "AFN", "Albania": "ALL", "Algeria": "DZD", "Andorra": "EUR", "Angola": "AOA",
    "Antigua and Barbuda": "XCD", "Argentina": "ARS", "Armenia": "AMD", "Australia": "AUD", "Austria": "EUR",
    "Azerbaijan": "AZN", "Bahamas": "BSD", "Bahrain": "BHD", "Bangladesh": "BDT", "Barbados": "BBD",
    "Belarus": "BYN", "Belgium": "EUR", "Belize": "BZD", "Benin": "XOF", "Bhutan": "BTN", "Bolivia": "BOB",
    "Bosnia and Herzegovina": "BAM", "Botswana": "BWP", "Brazil": "BRL", "Brunei": "BND", "Bulgaria": "EUR",
    "Burkina Faso": "XOF", "Burundi": "BIF", "Cabo Verde": "CVE", "Cambodia": "KHR", "Cameroon": "XAF",
    "Canada": "CAD", "Central African Republic": "XAF", "Chad": "XAF", "Chile": "CLP", "China": "CNY",
    "Colombia": "COP", "Comoros": "KMF", "Congo": "XAF", "Democratic Republic of the Congo": "CDF",
    "Costa Rica": "CRC", "Cote d'Ivoire": "XOF", "Croatia": "EUR", "Cuba": "CUP", "Cyprus": "EUR",
    "Czech Republic": "CZK", "Denmark": "DKK", "Djibouti": "DJF", "Dominica": "XCD", "Dominican Republic": "DOP",
    "Ecuador": "USD", "Egypt": "EGP", "El Salvador": "USD", "Equatorial Guinea": "XAF", "Eritrea": "ERN",
    "Estonia": "EUR", "Eswatini": "SZL", "Ethiopia": "ETB", "Fiji": "FJD", "Finland": "EUR", "France": "EUR",
    "Gabon": "XAF", "Gambia": "GMD", "Georgia": "GEL", "Germany": "EUR", "Ghana": "GHS", "Greece": "EUR",
    "Grenada": "XCD", "Guatemala": "GTQ", "Guinea": "GNF", "Guinea-Bissau": "XOF", "Guyana": "GYD",
    "Haiti": "HTG", "Honduras": "HNL", "Hong Kong": "HKD", "Hungary": "HUF", "Iceland": "ISK", "India": "INR",
    "Indonesia": "IDR", "Iran": "IRR", "Iraq": "IQD", "Ireland": "EUR", "Israel": "ILS", "Italy": "EUR",
    "Jamaica": "JMD", "Japan": "JPY", "Jordan": "JOD", "Kazakhstan": "KZT", "Kenya": "KES", "Kiribati": "AUD",
    "Kosovo": "EUR", "Kuwait": "KWD", "Kyrgyzstan": "KGS", "Laos": "LAK", "Latvia": "EUR", "Lebanon": "LBP",
    "Lesotho": "LSL", "Liberia": "LRD", "Libya": "LYD", "Liechtenstein": "CHF", "Lithuania": "EUR",
    "Luxembourg": "EUR", "Macau": "MOP", "Madagascar": "MGA", "Malawi": "MWK", "Malaysia": "MYR",
    "Maldives": "MVR", "Mali": "XOF", "Malta": "EUR", "Marshall Islands": "USD", "Mauritania": "MRU",
    "Mauritius": "MUR", "Mexico": "MXN", "Micronesia": "USD", "Moldova": "MDL", "Monaco": "EUR",
    "Mongolia": "MNT", "Montenegro": "EUR", "Morocco": "MAD", "Mozambique": "MZN", "Myanmar": "MMK",
    "Namibia": "NAD", "Nauru": "AUD", "Nepal": "NPR", "Netherlands": "EUR", "New Zealand": "NZD",
    "Nicaragua": "NIO", "Niger": "XOF", "Nigeria": "NGN", "North Korea": "KPW", "North Macedonia": "MKD",
    "Norway": "NOK", "Oman": "OMR", "Pakistan": "PKR", "Palau": "USD", "Palestine": "ILS", "Panama": "USD",
    "Papua New Guinea": "PGK", "Paraguay": "PYG", "Peru": "PEN", "Philippines": "PHP", "Poland": "PLN",
    "Portugal": "EUR", "Puerto Rico": "USD", "Qatar": "QAR", "Romania": "RON", "Russia": "RUB",
    "Rwanda": "RWF", "Saint Kitts and Nevis": "XCD", "Saint Lucia": "XCD",
    "Saint Vincent and the Grenadines": "XCD", "Samoa": "WST", "San Marino": "EUR",
    "Sao Tome and Principe": "STN", "Saudi Arabia": "SAR", "Senegal": "XOF", "Serbia": "RSD",
    "Seychelles": "SCR", "Sierra Leone": "SLE", "Singapore": "SGD", "Slovakia": "EUR", "Slovenia": "EUR",
    "Solomon Islands": "SBD", "Somalia": "SOS", "South Africa": "ZAR", "South Korea": "KRW",
    "South Sudan": "SSP", "Spain": "EUR", "Sri Lanka": "LKR", "Sudan": "SDG", "Suriname": "SRD",
    "Sweden": "SEK", "Switzerland": "CHF", "Syria": "SYP", "Taiwan": "TWD", "Tajikistan": "TJS",
    "Tanzania": "TZS", "Thailand": "THB", "Timor-Leste": "USD", "Togo": "XOF", "Tonga": "TOP",
    "Trinidad and Tobago": "TTD", "Tunisia": "TND", "Turkey": "TRY", "Turkmenistan": "TMT", "Tuvalu": "AUD",
    "Uganda": "UGX", "Ukraine": "UAH", "United Arab Emirates": "AED", "United Kingdom": "GBP",
    "United States": "USD", "Uruguay": "UYU", "Uzbekistan": "UZS", "Vanuatu": "VUV", "Vatican City": "EUR",
    "Venezuela": "VES", "Vietnam": "VND", "Yemen": "YER", "Zambia": "ZMW", "Zimbabwe": "ZWG"
  };
  var PERIODS = [["year", "per year"], ["month", "per month"], ["hour", "per hour"]];

  // ── names, symbols, formatting: from the browser ───────────────
  var names = null;
  try { names = new Intl.DisplayNames(["en"], { type: "currency" }); } catch (e) { names = null; }
  function nameOf(cur) {
    try { return (names && names.of(cur)) || cur; } catch (e) { return cur; }
  }
  function symbolOf(cur) {
    try {
      var parts = new Intl.NumberFormat("en", { style: "currency", currency: cur, currencyDisplay: "narrowSymbol" }).formatToParts(0);
      for (var i = 0; i < parts.length; i++) if (parts[i].type === "currency") return parts[i].value;
    } catch (e) {}
    return cur;
  }
  function money(cur, amount) {
    try {
      return new Intl.NumberFormat(cur === "INR" ? "en-IN" : "en-US", {
        style: "currency", currency: cur, currencyDisplay: "narrowSymbol",
        maximumFractionDigits: amount % 1 ? 2 : 0
      }).format(amount);
    } catch (e) { return cur + " " + amount; }
  }
  var countriesOf = {};
  Object.keys(BY_COUNTRY).forEach(function (c) { (countriesOf[BY_COUNTRY[c]] = countriesOf[BY_COUNTRY[c]] || []).push(c); });
  var ENTRIES = CODES.map(function (c) {
    return { code: c, name: nameOf(c), symbol: symbolOf(c),
             hay: (c + " " + nameOf(c) + " " + symbolOf(c) + " " + (countriesOf[c] || []).join(" ")).toLowerCase() };
  });
  var BY_CODE = {};
  ENTRIES.forEach(function (e) { BY_CODE[e.code] = e; });

  function currencyFor(country) {
    var c = String(country || "").trim();
    if (BY_COUNTRY[c]) return BY_COUNTRY[c];
    var low = c.toLowerCase();
    for (var k in BY_COUNTRY) if (k.toLowerCase() === low) return BY_COUNTRY[k];
    return "";
  }

  // ── reading a stored or typed salary ───────────────────────────
  var CANON_RE = /^([A-Z]{3}) (\d+(?:\.\d+)?) per (year|month|hour)$/;
  // Symbols and words that name a currency, most specific first.
  var MARKS = [
    [/\bus\$|\busd\b|\bus dollars?\b/i, "USD"], [/\bc\$|\bca\$|\bcad\b/i, "CAD"], [/\ba\$|\bau\$|\baud\b/i, "AUD"],
    [/\bs\$|\bsgd\b/i, "SGD"], [/\bhk\$|\bhkd\b/i, "HKD"], [/\bnz\$|\bnzd\b/i, "NZD"],
    [/₹|\brs\.?(?=\s|\d|$)|\binr\b|\brupees?\b|\blpa\b|\blakhs?\b|\blacs?\b|\bcrores?\b|\bctc\b/i, "INR"],
    [/€|\beur\b|\beuros?\b/i, "EUR"], [/£|\bgbp\b|\bpounds?\b/i, "GBP"],
    [/\bcn¥|\brmb\b|\byuan\b|\bcny\b/i, "CNY"], [/¥|\byen\b|\bjpy\b/i, "JPY"],
    [/\baed\b|\bdirhams?\b/i, "AED"], [/₩|\bkrw\b|\bwon\b/i, "KRW"], [/₱|\bphp\b|\bpesos? \(ph\)/i, "PHP"],
    [/₦|\bngn\b|\bnaira\b/i, "NGN"], [/\$/, "USD"]
  ];
  function parse(text) {
    var t = String(text == null ? "" : text).trim();
    if (!t) return null;
    var m = t.match(CANON_RE);
    if (m && BY_CODE[m[1]]) return { cur: m[1], amount: +m[2], period: m[3] };
    var cur = "";
    var code = t.match(/\b([A-Z]{3})\b/);
    if (code && BY_CODE[code[1]]) cur = code[1];
    for (var i = 0; !cur && i < MARKS.length; i++) if (MARKS[i][0].test(t)) cur = MARKS[i][1];
    // A range ("80k-100k", "10 to 12 LPA") is two answers: leave it to the person.
    if (/\d\s*[kKlLmM]?\s*(?:-|–|—|\bto\b)\s*\d/.test(t)) return null;
    var n = t.replace(/(\d),(?=\d)/g, "$1").match(/(\d+(?:\.\d+)?)\s*(k\b|m\b|mn\b|million\b|l\b|lpa\b|lakhs?\b|lacs?\b|cr\b|crores?\b)?/i);
    if (!n) return null;
    var amount = +n[1], unit = (n[2] || "").toLowerCase();
    if (unit === "k") amount *= 1e3;
    else if (unit === "m" || unit === "mn" || unit === "million") amount *= 1e6;
    else if (/^(l|lpa|lakhs?|lacs?)$/.test(unit)) { amount *= 1e5; cur = cur || "INR"; }
    else if (/^(cr|crores?)$/.test(unit)) { amount *= 1e7; cur = cur || "INR"; }
    if (!(amount > 0)) return null;
    var period = /\b(per\s*month|monthly|\/\s*month|\/\s*mo\b|p\.?\s?m\.?\b|a month)\b/i.test(t) ? "month"
      : /\b(per\s*hour|hourly|\/\s*h(ou)?r\b|an hour)\b/i.test(t) ? "hour" : "year";
    return { cur: cur, amount: Math.round(amount * 100) / 100, period: period };
  }
  function canonical(cur, amount, period) {
    return cur && amount > 0 ? cur + " " + (Math.round(amount * 100) / 100) + " per " + (period || "year") : "";
  }
  function display(text) {
    var p = parse(text);
    if (!p || !p.cur) return String(text || "").trim();
    var out = money(p.cur, p.amount) + " " + periodLabel(p.period);
    if (p.cur === "INR" && p.period === "year" && p.amount >= 1e5) out += " (" + lakhs(p.amount) + " LPA)";
    else if (p.cur !== "INR") out += " (" + p.cur + ")";
    return out;
  }
  function lakhs(a) { return String(Math.round(a / 1e3) / 100); }
  function periodLabel(p) { return p === "month" ? "per month" : p === "hour" ? "per hour" : "per year"; }

  // ── the field ──────────────────────────────────────────────────
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function injectCss() {
    if (document.getElementById("tcv-sal-css")) return;
    var st = document.createElement("style");
    st.id = "tcv-sal-css";
    st.textContent =
      ".tcv-sal{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1.3fr) minmax(0,1fr);gap:8px}" +
      ".tcv-sal-cur{position:relative;min-width:0}" +
      ".tcv-sal-list{position:absolute;left:0;top:calc(100% + 6px);z-index:30;width:max(100%,280px);max-height:280px;" +
      "overflow:auto;margin:0;padding:6px;list-style:none;border-radius:12px;background:rgba(22,12,60,.97);" +
      "border:1px solid rgba(255,255,255,.14);box-shadow:0 18px 40px -12px rgba(0,0,0,.75)}" +
      ".tcv-sal-list[hidden]{display:none}" +
      ".tcv-sal-list li{padding:8px 10px;border-radius:8px;font-size:.9rem;color:#fff;cursor:pointer;display:flex;gap:8px}" +
      ".tcv-sal-list li b{min-width:38px}.tcv-sal-list li span{opacity:.75}" +
      ".tcv-sal-list li.on,.tcv-sal-list li:hover{background:rgba(124,58,237,.3)}" +
      ".tcv-sal-list .tcv-sal-sep{padding:4px 10px;font-size:.7rem;letter-spacing:.06em;text-transform:uppercase;opacity:.5;cursor:default}" +
      ".tcv-sal-list .tcv-sal-sep:hover{background:none}" +
      ".tcv-sal-hint{display:block;margin-top:6px;font-size:.8rem;opacity:.75}" +
      "@media (max-width:560px){.tcv-sal{grid-template-columns:1fr 1fr}.tcv-sal-amt{grid-column:1/-1;order:-1}}";
    document.head.appendChild(st);
  }

  function mount(container, opts) {
    injectCss();
    var hidden = opts.hidden;
    container.classList.add("tcv-sal-host");
    container.innerHTML =
      '<div class="tcv-sal">' +
        '<div class="tcv-sal-cur"><input class="tcv-sal-cur-input" role="combobox" aria-expanded="false" aria-autocomplete="list" ' +
          'aria-label="Currency" autocomplete="off" spellcheck="false" placeholder="Currency">' +
          '<ul class="tcv-sal-list" role="listbox" hidden></ul></div>' +
        '<input class="tcv-sal-amt" inputmode="decimal" autocomplete="off" aria-label="Amount" placeholder="Amount">' +
        '<select class="tcv-sal-per" aria-label="Per">' +
          PERIODS.map(function (p) { return '<option value="' + p[0] + '">' + p[1] + '</option>'; }).join("") +
        '</select>' +
      '</div><small class="tcv-sal-hint"></small>';
    var curIn = container.querySelector(".tcv-sal-cur-input"), list = container.querySelector(".tcv-sal-list");
    var amt = container.querySelector(".tcv-sal-amt"), per = container.querySelector(".tcv-sal-per");
    var hint = container.querySelector(".tcv-sal-hint");
    var state = { cur: "", legacy: "" };

    function showCur() { curIn.value = state.cur ? state.cur + " · " + (BY_CODE[state.cur] ? BY_CODE[state.cur].symbol : "") : ""; }
    function amountValue() {
      var p = parse(amt.value);   // "18 LPA", "90k" and "1.2 cr" typed into the box work too
      return p ? p : null;
    }
    function updateHint() {
      var p = amountValue();
      if (state.legacy && !amt.value.trim()) {
        hint.textContent = "Saved as \u201c" + state.legacy + "\u201d. Enter the amount above so forms can use it.";
        return;
      }
      if (!p || !state.cur) { hint.textContent = state.cur ? "" : "Choose the currency."; return; }
      hint.textContent = "= " + display(canonical(state.cur, p.amount, per.value)) +
        (state.cur === "INR" && per.value === "year" && p.amount < 1000 ? " \u2014 for lakhs, type " + p.amount + " LPA" : "");
    }
    function write() {
      var p = amountValue();
      var before = hidden.value;
      if (p && state.cur) { hidden.value = canonical(state.cur, p.amount, per.value); state.legacy = ""; }
      else if (!amt.value.trim() && !state.legacy) hidden.value = "";
      if (hidden.value !== before) {
        hidden.dispatchEvent(new Event("input", { bubbles: true }));
        hidden.dispatchEvent(new Event("change", { bubbles: true }));
      }
      updateHint();
    }
    function load() {
      var raw = String(hidden.value || "").trim(), p = parse(raw);
      state.legacy = "";
      if (p) {
        state.cur = p.cur || state.cur || (opts.defaultCurrency && opts.defaultCurrency()) || "";
        amt.value = fmtAmount(p.amount, state.cur);
        per.value = p.period;
        if (!p.cur) state.legacy = raw;   // a bare number: the currency is a guess until confirmed
        // An older answer read in full ("12 LPA"): saved in the new form next time.
        else hidden.value = canonical(p.cur, p.amount, p.period);
      } else {
        state.cur = state.cur || (opts.defaultCurrency && opts.defaultCurrency()) || "";
        amt.value = "";
        per.value = "year";
        if (raw) state.legacy = raw;
      }
      showCur();
      updateHint();
    }
    function fmtAmount(a, cur) {
      try { return new Intl.NumberFormat(cur === "INR" ? "en-IN" : "en-US", { maximumFractionDigits: 2 }).format(a); }
      catch (e) { return String(a); }
    }

    // currency search
    var active = -1, shown = [];
    function render(q) {
      q = String(q || "").trim().toLowerCase();
      var hits = q ? ENTRIES.filter(function (e) { return e.hay.indexOf(q) >= 0; })
        .sort(function (a, b) { return (a.code.toLowerCase().indexOf(q) === 0 ? 0 : 1) - (b.code.toLowerCase().indexOf(q) === 0 ? 0 : 1); })
        : null;
      var html = "";
      shown = [];
      function row(e) { shown.push(e.code); return '<li role="option" data-code="' + e.code + '"><b>' + e.code + '</b>' + esc(e.name) + ' <span>' + esc(e.symbol) + '</span></li>'; }
      if (hits) html = hits.length ? hits.map(row).join("") : '<li class="tcv-sal-sep">No currency matches</li>';
      else {
        html = '<li class="tcv-sal-sep">Common</li>' + COMMON.map(function (c) { return row(BY_CODE[c]); }).join("") +
          '<li class="tcv-sal-sep">All currencies</li>' +
          ENTRIES.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(row).join("");
      }
      list.innerHTML = html;
      active = -1;
    }
    function open() { render(""); list.hidden = false; curIn.setAttribute("aria-expanded", "true"); }
    function close() { list.hidden = true; curIn.setAttribute("aria-expanded", "false"); showCur(); }
    function pick(code) { state.cur = code; close(); write(); amt.focus(); }
    function mark(i) {
      var items = list.querySelectorAll("li[data-code]");
      if (!items.length) return;
      active = (i + items.length) % items.length;
      Array.prototype.forEach.call(items, function (li, n) { li.classList.toggle("on", n === active); });
      if (items[active].scrollIntoView) items[active].scrollIntoView({ block: "nearest" });
    }
    curIn.addEventListener("focus", function () { curIn.value = ""; open(); });
    curIn.addEventListener("input", function () { render(curIn.value); list.hidden = false; if (curIn.value.trim()) mark(0); });
    curIn.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") { e.preventDefault(); if (list.hidden) open(); mark(active + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); mark(active - 1); }
      else if (e.key === "Enter") {
        var on = list.querySelectorAll("li[data-code]")[active];
        if (on) { e.preventDefault(); pick(on.getAttribute("data-code")); }
      } else if (e.key === "Escape") { close(); curIn.blur(); }
    });
    curIn.addEventListener("blur", function () { setTimeout(close, 150); });
    list.addEventListener("mousedown", function (e) {
      var li = e.target.closest("li[data-code]");
      if (li) { e.preventDefault(); pick(li.getAttribute("data-code")); }
    });

    // amount: digits, separators, and the short forms people type
    amt.addEventListener("input", write);
    amt.addEventListener("blur", function () {
      var p = amountValue();
      if (p) {
        if (p.cur && !state.cur) { state.cur = p.cur; showCur(); }
        if (/[a-z]/i.test(amt.value) && p.period !== per.value && /month|hour/i.test(amt.value)) per.value = p.period;
        amt.value = fmtAmount(p.amount, state.cur);
      }
      write();
    });
    per.addEventListener("change", write);

    hidden._tcvSalarySync = load;
    load();
  }

  window.TCV_SALARY = {
    CODES: CODES, COMMON: COMMON, BY_COUNTRY: BY_COUNTRY,
    parse: parse, canonical: canonical, display: display, currencyFor: currencyFor, mount: mount,
    sync: function (hidden) { if (hidden && hidden._tcvSalarySync) hidden._tcvSalarySync(); }
  };
})();
