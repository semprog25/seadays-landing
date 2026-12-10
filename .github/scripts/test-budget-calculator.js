'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { runInChrome } = require('./run-chrome-regression');
const { parseCount, parseAmount, calculateBudget, currencyFormatter, restoreDraft } = require('../../cruise-budget-planner/js/budget');
const { FEATURE_PAGES, buildFeatureLandingPageHtml } = require('../../scripts/lib/seoFeatureLandingPages');
const { getAnalyticsHeadHtml, injectAnalyticsHead } = require('../../scripts/lib/analyticsSnippet');

const root = path.resolve(process.env.SEADAYS_BROWSER_TEST_SITE || process.env.PACKING_TEST_SITE || path.join(__dirname, '../..'));
const relative = 'cruise-budget-planner/index.html';

function blankBudget() {
  return {
    currency: 'USD', passengers: '3', nights: '7',
    expenses: Object.fromEntries(['fare', 'taxes', 'transfers', 'accommodation', 'drinks',
      'dining', 'excursions', 'wifi', 'other'].map(id => [id, { amount: '', mode: 'party' }])),
  };
}

test('mixed party charges, individual charges and included costs are counted once', () => {
  const draft = blankBudget();
  Object.assign(draft.expenses, {
    fare: { amount: '299.99', mode: 'person' },
    taxes: { amount: '80', mode: 'included' },
    transfers: { amount: '75.05', mode: 'party' },
    accommodation: { amount: '120.25', mode: 'party' },
    drinks: { amount: '25.10', mode: 'person' },
    dining: { amount: '40.00', mode: 'party' },
    excursions: { amount: '51.25', mode: 'person' },
    wifi: { amount: '18.50', mode: 'party' },
    other: { amount: '22.38', mode: 'party' },
  });
  const result = calculateBudget(draft, 2);
  assert.equal(result.ready, true);
  assert.deepEqual([result.party, result.person, result.night], [140520n, 46840n, 20074n]);
  assert.equal(result.entries.find(entry => entry.id === 'taxes').partyCost, 0n);
});

test('round the party quote only when splitting a total, at the currency minor unit', () => {
  const draft = blankBudget();
  draft.passengers = '2';
  draft.nights = '6';
  draft.expenses.fare.amount = '0.03';
  assert.deepEqual([calculateBudget(draft, 2).person, calculateBudget(draft, 2).night], [2n, 1n]);
  draft.expenses.fare.amount = '5';
  assert.equal(calculateBudget(draft, 0).person, 3n);
  draft.expenses.fare.amount = '0.001';
  assert.equal(calculateBudget(draft, 3).person, 1n);
});

test('minor units and large amounts stay exact in USD, JPY and KWD', () => {
  assert.equal(parseAmount('0.1', 2) + parseAmount('0.2', 2), 30n);
  assert.equal(parseAmount(' .5 ', 2), 50n);
  assert.equal(parseAmount(',017', 3), 17n);
  for (const [currency, digits, expected] of [['USD', 2, '0.01'], ['JPY', 0, '1'], ['KWD', 3, '0.001']]) {
    const formatter = currencyFormatter(currency);
    assert.equal(formatter.digits, digits);
    assert.ok(formatter.money(1n).endsWith(expected));
  }
  assert.equal(currencyFormatter('USD').money(900719925474099301n).replace(/\s/g, ' '), 'USD 9,007,199,254,740,993.01');
  const draft = blankBudget();
  draft.passengers = '999';
  draft.expenses.fare = { amount: '999999999999.999', mode: 'person' };
  assert.equal(calculateBudget(draft, 3).party, 998999999999999001n);
});

test('invalid input blocks totals and blank charges differ from an explicit zero', () => {
  for (const value of ['-1', '+1', 'Infinity', '1e3', '1,200.49', '0.001', '5.', '1234567890123', '0x10', '5.1.1']) {
    assert.equal(parseAmount(value, 2), null, value);
  }
  for (const value of ['0', '1000', '1.5', '2e1', '-2', '', 'abc']) {
    assert.equal(parseCount(value), null, value);
  }
  const draft = blankBudget();
  assert.equal(calculateBudget(draft, 2).ready, false);
  draft.expenses.fare.amount = '0';
  assert.equal(calculateBudget(draft, 2).party, 0n);
  draft.nights = '0';
  assert.equal(calculateBudget(draft, 2).party, null);
  draft.nights = '4';
  draft.expenses.dining.amount = '-1';
  assert.equal(calculateBudget(draft, 2).party, null);
  draft.expenses.dining.mode = 'included';
  assert.equal(calculateBudget(draft, 2).party, 0n);
});

test('stored state validates each field and salvages usable entries', () => {
  const defaults = blankBudget();
  const draft = blankBudget();
  draft.expenses.fare = { amount: '500.99', mode: 'person' };
  draft.currency = 'JPY';
  draft.passengers = '6';
  assert.deepEqual(restoreDraft(JSON.stringify(draft), defaults, ['USD', 'JPY']), { draft, recovered: false });
  for (const raw of ['{', 'null', '[]', '{}', '{"expenses":[]}']) {
    assert.deepEqual(restoreDraft(raw, defaults, ['USD', 'JPY']), { draft: defaults, recovered: true });
  }
  draft.expenses.fare.amount = '<img>';
  draft.expenses.taxes = { amount: '40', mode: 'included' };
  draft.nights = '0';
  draft.currency = 'ZZZ';
  const restore = restoreDraft(JSON.stringify(draft), defaults, ['USD', 'JPY']);
  assert.equal(restore.recovered, true);
  assert.equal(restore.draft.passengers, '6');
  assert.equal(restore.draft.nights, '7');
  assert.equal(restore.draft.currency, 'USD');
  assert.deepEqual(restore.draft.expenses.fare, { amount: '', mode: 'party' });
  assert.deepEqual(restore.draft.expenses.taxes, { amount: '40', mode: 'included' });
});

test('feature generator and analytics postprocessor preserve the ad-free calculator', async () => {
  const page = FEATURE_PAGES.find(page => page.slug === 'cruise-budget-planner');
  const generated = buildFeatureLandingPageHtml(page);
  const shipped = await fs.readFile(path.join(root, relative), 'utf8');
  assert.equal(shipped, generated);
  const tags = /google-adsense-account|adsbygoogle|googletagmanager|__SEADAYS_GOOGLE_CMP|seadays-(?:analytics|ads|google-cmp)\.js|data-ad-slot|gtag\(/i;
  assert.doesNotMatch(shipped, tags);
  assert.equal(injectAnalyticsHead(shipped, relative), shipped);
  const stale = shipped.replace(/<meta name="apple-itunes-app"[^>]+>/, getAnalyticsHeadHtml());
  assert.doesNotMatch(injectAnalyticsHead(stale, relative), tags);
  assert.match(shipped, /rel="canonical" href="https:\/\/seadays\.app\/cruise-budget-planner\//);
  assert.equal((shipped.match(/data-budget-expense=/g) || []).length, 9);
  const result = buildFeatureLandingPageHtml(FEATURE_PAGES.find(page => page.slug === 'cruise-drink-calculator'));
  assert.match(result, tags);
  assert.doesNotMatch(result, /budget-workspace/);
});

async function exerciseBudget() {
  const iframe = document.createElement('iframe');
  iframe.width = 380;
  iframe.height = 760;
  document.body.append(iframe);
  let page;
  let frame;
  const key = 'seadays_cruise_budget_v1';
  const q = id => page.getElementById('budget-' + id);
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const open = async (suffix = '') => {
    await new Promise(resolve => {
      iframe.addEventListener('load', resolve, { once: true });
      iframe.src = '/cruise-budget-planner/' + suffix;
    });
    frame = iframe.contentWindow;
    page = iframe.contentDocument;
  };
  const input = (id, value) => {
    q(id).value = value;
    q(id).dispatchEvent(new frame.Event('input', { bubbles: true }));
  };
  const mode = (id, value) => {
    const select = page.querySelector('[data-budget-expense="' + id + '"] select');
    select.value = value;
    select.dispatchEvent(new frame.Event('input', { bubbles: true }));
  };
  const amount = id => q(id).textContent.replace(/\s/g, ' ');
  const assertAdFree = () => {
    check(!page.querySelector('[data-ad-slot], ins.adsbygoogle, .seadays-ad-slot'), 'Ad slot appeared');
    const remote = frame.performance.getEntriesByType('resource').filter(resource => {
      const url = new URL(resource.name);
      return url.origin !== frame.location.origin || /\/api\/|seadays-(?:analytics|ads|google-cmp)\.js/.test(url.pathname);
    });
    check(!remote.length && !frame.adsbygoogle && !frame.googlefc && frame.packingTestAnalytics.length === 0, 'External, ad or analytics request');
  };

  try {
    localStorage.removeItem(key);
    const consent = 'seadays_consent_prefs_v2';
    for (const cmp of [false, true]) {
      for (const prefs of [null, ['denied', 'denied'], ['granted', 'denied'], ['denied', 'granted'], ['granted', 'granted']]) {
        if (prefs) localStorage.setItem(consent, JSON.stringify({ analytics: prefs[0], advertising: prefs[1] }));
        else localStorage.removeItem(consent);
        await open(cmp ? '?cmp=on' : '');
        assertAdFree();
      }
    }
    check(!page.querySelector('.budget-workspace').hidden && q('fare').value === '' && q('print').disabled, 'Blank budget was prefilled or disabled');
    check(page.documentElement.scrollWidth <= frame.innerWidth, 'Budget overflows at mobile width');

    input('passengers', '2');
    input('nights', '7');
    input('fare', '400.01');
    mode('fare', 'person');
    input('taxes', '60');
    mode('taxes', 'included');
    check(q('taxes').disabled, 'Included charge can still be counted');
    input('accommodation', '120.50');
    input('wifi', '19.99');
    check(amount('party-total') === 'USD 940.51' && amount('person-total') === 'USD 470.26' &&
      amount('night-total') === 'USD 134.36', 'Mixed price totals are incorrect');

    input('accommodation', 'bad');
    check(amount('party-total') === '—' && q('accommodation').getAttribute('aria-invalid') && q('print').disabled, 'Invalid amount leaves a misleading total');
    check(q('accommodation').getAttribute('aria-describedby') === 'budget-accommodation-error', 'Invalid amount has no accessible description');
    await open();
    check(!q('accommodation').hasAttribute('aria-describedby') && !q('passengers').hasAttribute('aria-describedby'), 'Valid fields keep stale error descriptions');
    check(q('accommodation').value === '120.50', 'Invalid edit overwrote the last saved budget');
    check(q('fare').value === '400.01' && q('taxes').value === '60' && q('taxes').disabled, 'Amount or inclusion missing after reload');
    input('currency', 'EUR');
    check(q('fare').value === '400.01' && amount('party-total') === 'EUR 940.51', 'Currency switch applied a conversion');
    input('currency', 'JPY');
    check(q('fare').value === '400.01' && amount('party-total') === '—' && q('fare').getAttribute('aria-invalid'), 'JPY silently rounded a decimal input');
    input('currency', 'KWD');
    input('wifi', '19,999');
    check(amount('party-total') === 'KWD 940.519', 'Three-decimal currency is incorrect');
    input('nights', '0');
    check(amount('night-total') === '—' && q('nights').getAttribute('aria-invalid'), 'Zero nights allowed');
    input('nights', '7');

    frame.print = () => { frame.printed = true; };
    q('print').click();
    check(frame.printed && !q('print-sheet').hidden && q('print-rows').textContent.includes('Included elsewhere') &&
      q('print-totals').textContent.includes('940.519'), 'Print view omitted amounts or treatment');
    frame.confirm = () => false;
    q('reset').click();
    check(q('fare').value === '400.01', 'Cancelling reset lost data');
    frame.confirm = () => true;
    q('reset').click();
    await open();
    check(!localStorage.getItem(key) && q('fare').value === '' && q('currency').value === 'USD', 'Reset did not persist');

    localStorage.setItem(key, '{');
    await open();
    check(q('storage').textContent.includes('couldn’t be read') && q('fare').value === '', 'Invalid JSON broke the calculator');
    input('fare', '42');
    check(JSON.parse(localStorage.getItem(key)).expenses.fare.amount === '42', 'Calculator could not recover and save');
    assertAdFree();

    await open('?storage=quota');
    input('fare', '99');
    check(amount('party-total') === 'USD 99.00' && q('storage').textContent.includes('couldn’t be saved'), 'Quota failure broke calculation');
    await open('?storage=blocked');
    check(q('fare').value === '' && q('storage').textContent.includes('unavailable'), 'Storage denial blocked startup');
    input('fare', '10');
    check(amount('party-total') === 'USD 10.00' && q('storage').textContent.includes('couldn’t be saved'), 'Denied storage blocked calculation');
    document.body.dataset.result = 'passed';
  } catch (error) {
    document.body.dataset.result = 'failed';
    document.body.append(error.stack);
  }
}

test('budget browser arithmetic, storage, print and consent matrix', async () => {
  await runInChrome(root, exerciseBudget);
});
