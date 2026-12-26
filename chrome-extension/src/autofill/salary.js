// Salary: the profile's one stored answer, shaped for the field in front of us.
//
// The profile stores "INR 1800000 per year" (static/salary_field.js canonical()).
// parseSalary below must read exactly what that file's parse() reads — older
// free text ("12 LPA", "$90,000", "90k USD") included — so keep the two equal.
//
// Fixed rules only, never the model: salary is a sensitive answer. Anything a
// rule cannot settle — a form asking in another currency, per hour against a
// yearly figure, a range list with no range that fits — goes back to the person
// rather than being converted or guessed. Exchange rates move, and pay for a job
// abroad is a different answer, not a converted one.

const CODES = new Set(('AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD ' +
  'CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP ' +
  'GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD ' +
  'KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN ' +
  'NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP ' +
  'SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND ' +
  'VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG').split(' '));
// Currencies written with a bare "$": a form showing only "$" may mean any of them.
const DOLLARS = new Set(['USD', 'CAD', 'AUD', 'SGD', 'HKD', 'NZD', 'TWD', 'MXN', 'BSD', 'BBD', 'BZD', 'BMD',
  'BND', 'FJD', 'GYD', 'JMD', 'KYD', 'LRD', 'NAD', 'SBD', 'SRD', 'TTD', 'XCD']);

const CANON_RE = /^([A-Z]{3}) (\d+(?:\.\d+)?) per (year|month|hour)$/;
const MARKS = [
  [/\bus\$|\busd\b|\bus dollars?\b/i, 'USD'], [/\bc\$|\bca\$|\bcad\b/i, 'CAD'], [/\ba\$|\bau\$|\baud\b/i, 'AUD'],
  [/\bs\$|\bsgd\b/i, 'SGD'], [/\bhk\$|\bhkd\b/i, 'HKD'], [/\bnz\$|\bnzd\b/i, 'NZD'],
  [/₹|\brs\.?(?=\s|\d|$)|\binr\b|\brupees?\b|\blpa\b|\blakhs?\b|\blacs?\b|\bcrores?\b|\bctc\b/i, 'INR'],
  [/€|\beur\b|\beuros?\b/i, 'EUR'], [/£|\bgbp\b|\bpounds?\b/i, 'GBP'],
  [/\bcn¥|\brmb\b|\byuan\b|\bcny\b/i, 'CNY'], [/¥|\byen\b|\bjpy\b/i, 'JPY'],
  [/\baed\b|\bdirhams?\b/i, 'AED'], [/₩|\bkrw\b|\bwon\b/i, 'KRW'], [/₱|\bphp\b|\bpesos? \(ph\)/i, 'PHP'],
  [/₦|\bngn\b|\bnaira\b/i, 'NGN'], [/\$/, 'USD'],
];
const RANGE_RE = /\d\s*[kKlLmM]?\s*(?:-|–|—|\bto\b)\s*\d/;
const AMOUNT_RE = /(\d+(?:\.\d+)?)\s*(k\b|m\b|mn\b|million\b|l\b|lpa\b|lakhs?\b|lacs?\b|cr\b|crores?\b)?/i;

function currencyIn(text) {
  const code = String(text).match(/\b([A-Z]{3})\b/);
  if (code && CODES.has(code[1])) return code[1];
  for (const [re, cur] of MARKS) if (re.test(text)) return cur;
  return '';
}

function scaled(n, unit) {
  const u = String(unit || '').toLowerCase();
  if (u === 'k') return n * 1e3;
  if (u === 'm' || u === 'mn' || u === 'million') return n * 1e6;
  if (/^(l|lpa|lakhs?|lacs?)$/.test(u)) return n * 1e5;
  if (/^(cr|crores?)$/.test(u)) return n * 1e7;
  return n;
}

/** { cur, amount, period } from a stored or typed salary, or null. cur may be ''. */
export function parseSalary(text) {
  const t = String(text == null ? '' : text).trim();
  if (!t) return null;
  const m = t.match(CANON_RE);
  if (m && CODES.has(m[1])) return { cur: m[1], amount: +m[2], period: m[3] };
  let cur = currencyIn(t);
  if (RANGE_RE.test(t)) return null;
  const n = t.replace(/(\d),(?=\d)/g, '$1').match(AMOUNT_RE);
  if (!n) return null;
  const unit = (n[2] || '').toLowerCase();
  const amount = scaled(+n[1], unit);
  if (/^(l|lpa|lakhs?|lacs?|cr|crores?)$/.test(unit)) cur = cur || 'INR';
  if (!(amount > 0)) return null;
  const period = /\b(per\s*month|monthly|\/\s*month|\/\s*mo\b|p\.?\s?m\.?\b|a month)\b/i.test(t) ? 'month'
    : /\b(per\s*hour|hourly|\/\s*h(ou)?r\b|an hour)\b/i.test(t) ? 'hour' : 'year';
  return { cur, amount: Math.round(amount * 100) / 100, period };
}

// ── what the field asks for ─────────────────────────────────────

function periodAsked(text) {
  if (/\b(per\s*hour|hourly|\/\s*h(ou)?r\b|hour rate|hourly rate)\b/i.test(text)) return 'hour';
  if (/\b(per\s*month|monthly|\/\s*month|p\.?\s?m\.?\b|month)\b/i.test(text)) return 'month';
  if (/\b(per\s*annum|p\.?\s?a\.?\b|annual|annually|yearly|per\s*year|\/\s*year|lpa|ctc)\b/i.test(text)) return 'year';
  return '';
}

/** The currency a label or its options name: a code, 'DOLLAR' for a bare "$", or ''. */
function currencyAsked(text) {
  const t = String(text || '');
  const code = t.match(/\b([A-Z]{3})\b/);
  if (code && CODES.has(code[1])) return code[1];
  for (const [re, cur] of MARKS) {
    if (!re.test(t)) continue;
    // "$" alone could be any dollar.
    return cur === 'USD' && !/\bus\$|\busd\b|\bus dollars?\b/i.test(t) ? 'DOLLAR' : cur;
  }
  return '';
}

/** The unit a box counts in: lakhs ("Expected CTC (in LPA)"), thousands, or ones. */
function unitAsked(text) {
  if (/\b(lpa|lakhs?|lacs?)\b/i.test(text)) return 1e5;
  if (/\bin\s*(thousands|k)\b|\('000\)|\bk\s*\)|\(k\)/i.test(text)) return 1e3;
  return 1;
}

function inPeriod(amount, from, to) {
  if (from === to) return amount;
  if (from === 'year' && to === 'month') return amount / 12;
  if (from === 'month' && to === 'year') return amount * 12;
  return null;   // hourly against a salary: hours worked is a guess
}

const round = (n) => Math.round(n * 100) / 100;

function phrase(cur, amount, period) {
  let money;
  try {
    money = new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency', currency: cur, currencyDisplay: 'narrowSymbol', maximumFractionDigits: amount % 1 ? 2 : 0,
    }).format(amount);
  } catch (e) { money = `${cur} ${amount}`; }
  const per = period === 'month' ? 'per month' : period === 'hour' ? 'per hour' : 'per year';
  if (cur === 'INR' && period === 'year' && amount >= 1e5) return `${money} ${per} (${round(amount / 1e5)} LPA)`;
  return `${money} ${per} (${cur})`;
}

/** An option as a range [lo, hi) in whole currency units, or null. */
function optionRange(label) {
  const t = String(label || '').replace(/(\d),(?=\d)/g, '$1');
  const lakhs = /\b(lpa|lakhs?|lacs?)\b/i.test(t);
  const nums = [];
  const re = /(\d+(?:\.\d+)?)\s*(k\b|m\b|mn\b|million\b|l\b|lpa\b|lakhs?\b|lacs?\b|cr\b|crores?\b)?/gi;
  let m;
  while ((m = re.exec(t))) {
    let v = scaled(+m[1], m[2]);
    if (!m[2] && lakhs && +m[1] < 1000) v = +m[1] * 1e5;   // "10 - 15 LPA": both numbers are lakhs
    nums.push(v);
  }
  if (!nums.length) return null;
  if (/\b(under|below|less than|up to|upto|<)\b|^</i.test(t)) return [0, nums[0]];
  if (/\b(above|over|more than|greater than|and above|or more)\b|\+\s*$|>/i.test(t)) return [nums[0], Infinity];
  if (nums.length >= 2) return [Math.min(nums[0], nums[1]), Math.max(nums[0], nums[1])];
  return null;
}

/**
 * The stored salary as this field wants it: { value }, { ask: reason }, or
 * null to leave the field to the usual rules (an older answer this cannot read).
 */
export function salaryForField(stored, row) {
  const s = parseSalary(stored);
  if (!s || !s.cur) return null;
  const label = String((row && row.label) || '');
  const hints = (row && row.hints) || {};
  const options = ((row && row.options) || []).map(o => (typeof o === 'string' ? o : (o && o.label) || '')).filter(Boolean);
  const context = `${label} ${hints.placeholder || ''}`;

  // Currency: the label's, else one its options agree on.
  let asked = currencyAsked(context);
  if (!asked && options.length) {
    const seen = new Set(options.map(currencyAsked).filter(Boolean));
    if (seen.size === 1) asked = [...seen][0];
  }
  if (asked && asked !== s.cur && !(asked === 'DOLLAR' && DOLLARS.has(s.cur))) {
    const shown = asked === 'DOLLAR' ? 'dollars' : asked;
    return { ask: `this form asks in ${shown}; your salary is saved in ${s.cur} — type it here` };
  }

  const wanted = periodAsked(`${context} ${options.join(' ')}`) || (s.period === 'hour' ? 'hour' : 'year');
  const amount = inPeriod(s.amount, s.period, wanted);
  if (amount === null) {
    return { ask: `this form asks ${wanted === 'hour' ? 'per hour' : 'per ' + wanted}; your salary is saved per ${s.period} — type it here` };
  }

  // A list of ranges: the one the amount falls in, or the person's choice.
  if (options.length) {
    const ranges = options.map(o => ({ o, r: optionRange(o) })).filter(x => x.r);
    if (ranges.length < 2) return null;   // not a range list ("Yes" / "No"): the usual rules
    const hit = ranges.find(x => amount >= x.r[0] && amount < x.r[1])
      || ranges.find(x => amount === x.r[1]);   // "80,000 - 100,000" holds 100,000
    return hit ? { value: hit.o } : { ask: 'none of the ranges here fit your saved salary — choose your answer' };
  }

  const unit = unitAsked(context);
  const bare = String(round(amount / unit));
  // A number box, or a box whose label already names the currency or unit: the number.
  const numeric = hints.type === 'number' || hints.inputmode === 'numeric' || hints.inputmode === 'decimal'
    || (hints.pattern && /\\d|\[0-9\]/.test(hints.pattern));
  if (numeric || asked || unit !== 1) return { value: bare };
  // Free text: spelled out, so no employer misreads the currency or period.
  return { value: phrase(s.cur, round(amount), wanted) };
}
