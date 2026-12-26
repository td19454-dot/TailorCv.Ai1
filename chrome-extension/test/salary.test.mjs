// src/autofill/salary.js — the stored salary, shaped per field.
//
// Also checks that the site's reader (static/salary_field.js) reads every case
// exactly as the extension does: the profile writes what the extension reads.
//
// Run: node test/salary.test.mjs

import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test, run, eq, deepEq } from './harness.mjs';
import { parseSalary, salaryForField } from '../src/autofill/salary.js';

const site = (() => {
  const ctx = { window: {}, Intl, document: undefined };
  vm.runInNewContext(readFileSync(new URL('../../static/salary_field.js', import.meta.url), 'utf8'), ctx);
  return ctx.window.TCV_SALARY;
})();

const PARSE = [
  ['INR 1800000 per year', { cur: 'INR', amount: 1800000, period: 'year' }],
  ['USD 90000 per year', { cur: 'USD', amount: 90000, period: 'year' }],
  ['JPY 6000000 per year', { cur: 'JPY', amount: 6000000, period: 'year' }],
  ['EUR 4500 per month', { cur: 'EUR', amount: 4500, period: 'month' }],
  ['12 LPA', { cur: 'INR', amount: 1200000, period: 'year' }],
  ['18 lakhs', { cur: 'INR', amount: 1800000, period: 'year' }],
  ['1.2 crore', { cur: 'INR', amount: 12000000, period: 'year' }],
  ['₹15,00,000', { cur: 'INR', amount: 1500000, period: 'year' }],
  ['Rs 50,000 per month', { cur: 'INR', amount: 50000, period: 'month' }],
  ['$90,000', { cur: 'USD', amount: 90000, period: 'year' }],
  ['90k USD', { cur: 'USD', amount: 90000, period: 'year' }],
  ['C$85,000', { cur: 'CAD', amount: 85000, period: 'year' }],
  ['£40,000 a year', { cur: 'GBP', amount: 40000, period: 'year' }],
  ['€50k', { cur: 'EUR', amount: 50000, period: 'year' }],
  ['¥6,000,000', { cur: 'JPY', amount: 6000000, period: 'year' }],
  ['30000 RMB monthly', { cur: 'CNY', amount: 30000, period: 'month' }],
  ['$45/hour', { cur: 'USD', amount: 45, period: 'hour' }],
  ['1800000', { cur: '', amount: 1800000, period: 'year' }],
  ['80k-100k', null],
  ['10 to 12 LPA', null],
  ['negotiable', null],
  ['', null],
];
for (const [text, want] of PARSE) {
  test(`parse "${text}"`, () => {
    deepEq(parseSalary(text), want);
    deepEq(site.parse(text), want, 'the site reads it the same way');
  });
}

test('the site writes what the extension reads', () => {
  for (const [cur, amount, period] of [['INR', 1800000, 'year'], ['USD', 92500.5, 'year'], ['JPY', 500000, 'month']]) {
    deepEq(parseSalary(site.canonical(cur, amount, period)), { cur, amount, period });
  }
});

test('the site picks the currency from the country', () => {
  eq(site.currencyFor('India'), 'INR');
  eq(site.currencyFor('Japan'), 'JPY');
  eq(site.currencyFor('germany'), 'EUR');
  eq(site.currencyFor('Ecuador'), 'USD');
  eq(site.currencyFor('Bulgaria'), 'EUR');
  eq(site.currencyFor('Atlantis'), '');
});

test('every profile country has a currency, and every currency is on the list', () => {
  const countries = readFileSync(new URL('../../routers/profile_page.py', import.meta.url), 'utf8')
    .split('COUNTRY_OPTIONS = ')[1].split('for c in [')[1].split(']]')[0].match(/"([^"]+)"/g).map(s => s.slice(1, -1)).filter(c => c !== 'Not set');
  eq(countries.length, 200);
  const missing = countries.filter(c => !site.currencyFor(c));
  deepEq(missing, []);
  const codes = new Set(site.CODES);
  deepEq(Object.values(site.BY_COUNTRY).filter(c => !codes.has(c)), []);
  eq(site.CODES.length, 154);
});

const field = (label, extra = {}) => Object.assign({ label, kind: 'text', options: [], hints: {} }, extra);

test('free text: spelled out with currency and period', () => {
  eq(salaryForField('INR 1800000 per year', field('Expected salary')).value, '₹18,00,000 per year (18 LPA)');
  eq(salaryForField('USD 90000 per year', field('Desired compensation')).value, '$90,000 per year (USD)');
  eq(salaryForField('JPY 6000000 per year', field('Expected salary')).value, '¥6,000,000 per year (JPY)');
});

test('a number box: the plain number', () => {
  eq(salaryForField('USD 90000 per year', field('Desired salary', { hints: { type: 'number' } })).value, '90000');
});

test('a box in lakhs or thousands: counted in that unit', () => {
  eq(salaryForField('INR 1800000 per year', field('Expected CTC (in LPA)')).value, '18');
  eq(salaryForField('INR 1250000 per year', field('Current CTC in lakhs')).value, '12.5');
  eq(salaryForField('USD 90000 per year', field("Expected salary (USD, in thousands)")).value, '90');
});

test('a box that names the currency: the number', () => {
  eq(salaryForField('USD 90000 per year', field('Expected salary (USD)')).value, '90000');
  eq(salaryForField('CAD 85000 per year', field('Salary expectations ($)')).value, '85000');
});

test('monthly vs yearly: converted by 12', () => {
  eq(salaryForField('INR 1800000 per year', field('Expected monthly salary', { hints: { type: 'number' } })).value, '150000');
  eq(salaryForField('EUR 4000 per month', field('Expected annual salary (EUR)')).value, '48000');
});

test('another currency: asked, never converted', () => {
  const r = salaryForField('INR 1800000 per year', field('Expected salary (USD)'));
  eq(r.ask, 'this form asks in USD; your salary is saved in INR — type it here');
  eq(salaryForField('INR 1800000 per year', field('Salary expectation ($)')).ask,
     'this form asks in dollars; your salary is saved in INR — type it here');
  eq(salaryForField('GBP 40000 per year', field('Expected salary', { kind: 'select',
    options: ['€30,000 - €40,000', '€40,000 - €50,000'] })).ask,
     'this form asks in EUR; your salary is saved in GBP — type it here');
});

test('hourly against a salary: asked', () => {
  eq(salaryForField('USD 90000 per year', field('Desired hourly rate')).ask,
     'this form asks per hour; your salary is saved per year — type it here');
  eq(salaryForField('USD 45 per hour', field('Hourly rate', { hints: { type: 'number' } })).value, '45');
});

test('a range list: the range the amount falls in', () => {
  const opts = ['Under $50,000', '$50,000 - $75,000', '$75,000 - $100,000', '$100,000+'];
  eq(salaryForField('USD 90000 per year', field('Salary range', { kind: 'select', options: opts })).value, '$75,000 - $100,000');
  eq(salaryForField('USD 40000 per year', field('Salary range', { kind: 'select', options: opts })).value, 'Under $50,000');
  eq(salaryForField('USD 150000 per year', field('Salary range', { kind: 'select', options: opts })).value, '$100,000+');
  eq(salaryForField('USD 100000 per year', field('Range', { kind: 'select', options: ['$50k-$100k', '$100k-$150k'] })).value, '$100k-$150k');
  const lpa = ['0-5 LPA', '5-10 LPA', '10-15 LPA', '15-20 LPA', '20+ LPA'];
  eq(salaryForField('INR 1800000 per year', field('Expected CTC', { kind: 'select', options: lpa })).value, '15-20 LPA');
});

test('a list that is not ranges: left to the usual rules', () => {
  eq(salaryForField('USD 90000 per year', field('Is your expected salary within our range?', { kind: 'radio', options: ['Yes', 'No'] })), null);
});

test('an older answer it cannot read: left to the usual rules', () => {
  eq(salaryForField('negotiable', field('Expected salary')), null);
  eq(salaryForField('1800000', field('Expected salary')), null);   // no currency: never assumed
});

await run('salary.js');
