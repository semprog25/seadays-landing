'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { blankPlan, calculatePlan, restorePlan, formatTime } = require('../../port-day-planner/js/planner');
const { getAnalyticsHeadHtml, injectAnalyticsHead } = require('../../scripts/lib/analyticsSnippet');
const { isNoindexHtml } = require('../../scripts/lib/sitemapIndexability');
const { runInChrome } = require('./run-chrome-regression');

const root = path.resolve(__dirname, '../..');
const relative = 'port-day-planner/index.html';
const site = process.env.SEADAYS_BROWSER_TEST_SITE
  ? path.resolve(process.env.SEADAYS_BROWSER_TEST_SITE) : root;

function plan(overrides = {}) {
  return {
    ...blankPlan(),
    arrival: '2027-02-08T09:00',
    allAboard: '2027-02-08T17:00',
    departure: '2027-02-08T18:00',
    outbound: '30',
    returnTravel: '35',
    buffer: '60',
    activities: [
      { name: 'Museum', duration: '90', transfer: '' },
      { name: 'Lunch', duration: '60', transfer: '15' },
    ],
    ...overrides,
  };
}

test('return target, last-stop cutoff, transfers and sequential activities use entered estimates', () => {
  const result = calculatePlan(plan());
  assert.equal(formatTime(result.leave, 0), '8 Feb 2027 · 15:25');
  assert.equal(formatTime(result.shipReturn, 0), '8 Feb 2027 · 12:50');
  assert.equal(formatTime(result.target, 0), '8 Feb 2027 · 16:00');
  assert.equal(result.spare, 190);
  assert.deepEqual(result.stops.map(stop => [
    stop.name, formatTime(stop.start, 0), formatTime(stop.end, 0),
  ]), [
    ['Museum', '8 Feb 2027 · 09:30', '8 Feb 2027 · 11:00'],
    ['Lunch', '8 Feb 2027 · 11:15', '8 Feb 2027 · 12:15'],
  ]);
});

test('overnights use explicit dates and exact boundaries preserve the selected buffer', () => {
  const overnight = {
    arrival: '2027-02-08T23:35',
    allAboard: '2027-02-09T01:00',
    departure: '2027-02-09T01:00',
    outbound: '15',
    returnTravel: '20',
    buffer: '10',
    activities: [{ name: 'Walk', duration: '40', transfer: '700' }],
  };
  const result = calculatePlan(plan(overnight));
  assert.equal(result.spare, 0);
  assert.equal(formatTime(result.stops[0].end, 0), '9 Feb 2027 · 00:30');
  assert.equal(calculatePlan(plan({ ...overnight, returnTravel: '21' })).spare, -1);
  assert.equal(calculatePlan(plan({ ...overnight, buffer: '200', activities: [] })).spare, -150);
  assert.equal(calculatePlan(plan({ ...overnight, allAboard: '2027-02-08T01:00' })).field, 'allAboard');
});

test('uses elapsed time through clock changes, fractional offsets and the date line', () => {
  const spring = calculatePlan(plan({
    useOffsets: true, arrival: '2027-03-14T01:30', arrivalOffset: '-05:00',
    allAboard: '2027-03-14T04:30', allAboardOffset: '-04:00',
    departure: '2027-03-14T05:00', departureOffset: '-04:00',
    outbound: '0', returnTravel: '0', buffer: '30', activities: [],
  }));
  assert.equal(spring.spare, 90);
  assert.equal(formatTime(spring.shipReturn, spring.displayOffset), '14 Mar 2027 · 02:30');

  const fall = calculatePlan(plan({
    useOffsets: true, arrival: '2027-11-07T01:45', arrivalOffset: '−04:00',
    allAboard: '2027-11-07T01:30', allAboardOffset: '-05:00',
    departure: '2027-11-07T02:00', departureOffset: '-05:00',
    outbound: '0', returnTravel: '0', buffer: '1', activities: [],
  }));
  assert.equal(fall.spare, 44);

  const crossing = calculatePlan(plan({
    useOffsets: true, arrival: '2027-02-09T07:00', arrivalOffset: '+13:45',
    allAboard: '2027-02-08T12:15', allAboardOffset: '-10:00',
    departure: '2027-02-09T12:30', departureOffset: '+14:00',
    outbound: '15', returnTravel: '0', buffer: '1', activities: [],
  }));
  assert.equal(crossing.spare, 284);
  assert.equal(formatTime(crossing.shipReturn, crossing.displayOffset), '8 Feb 2027 · 07:30');
});

test('rejects invalid civil times, missing travel, bad buffers and impossible chronology', () => {
  for (const [field, value] of [
    ['arrival', '2027-02-29T08:00'], ['arrival', '2027-02-08T24:00'],
    ['arrival', ''], ['departure', '2027-02-08T16:59'],
    ['outbound', ''], ['outbound', '-1'], ['outbound', '10000'], ['outbound', '0x10'],
    ['returnTravel', '2.5'], ['returnTravel', '1e2'], ['buffer', '0'],
  ]) {
    assert.equal(calculatePlan(plan({ [field]: value })).field, field);
  }
  for (const offset of ['', '04:00', '+14:01', '-12:30', '+05:60']) {
    assert.equal(calculatePlan(plan({ useOffsets: true, arrivalOffset: offset })).field, 'arrivalOffset');
  }
  const trip = plan();
  trip.activities[1].transfer = '';
  assert.equal(calculatePlan(trip).field, 'activity-1-transfer');
  trip.activities[1].transfer = '0';
  trip.activities[1].name = ' ';
  assert.equal(calculatePlan(trip).field, 'activity-1-name');
  trip.activities[1].name = 'Dinner';
  trip.activities[1].duration = '0';
  assert.equal(calculatePlan(trip).field, 'activity-1-duration');
});

test('storage restores unfinished estimates and discards malformed plans without computing from them', () => {
  const draft = plan({ buffer: '0', departure: '' });
  assert.deepEqual(restorePlan(JSON.stringify(draft)), { plan: draft, recovered: false });
  assert.deepEqual(restorePlan(null), { plan: blankPlan(), recovered: false });
  for (const raw of ['{', 'null', '[]', '{}', JSON.stringify(plan({ activities: [null] })),
    JSON.stringify(plan({ 'port-name': 'a'.repeat(16_000) }))]) {
    assert.deepEqual(restorePlan(raw), { plan: blankPlan(), recovered: true });
  }
});

test('Meet Saili and the planner stay ad free, existing guide anchors resolve and the planner stays out of search', () => {
  const read = relativePath => fs.readFileSync(path.join(site, relativePath), 'utf8');
  const html = read(relative);
  const meet = read('meet-saili/index.html');
  const tags = /google-adsense-account|adsbygoogle|googletagmanager|__SEADAYS_GOOGLE_CMP|seadays-(?:analytics|ads|google-cmp)\.js|data-ad-slot|gtag\(/i;
  assert.match(meet, /href="\/port-day-planner\/">/);
  assert.match(meet, /href="\/checklist\/#packing-assistant">/);
  assert.doesNotMatch(html + meet, tags);
  assert.ok(isNoindexHtml(html));
  assert.equal(injectAnalyticsHead(html, relative), html);
  const stale = html.replace(/<meta name="apple-itunes-app"[^>]+>/, getAnalyticsHeadHtml());
  assert.doesNotMatch(injectAnalyticsHead(stale, relative), tags);
  const sitemap = read('sitemap.xml');
  const sitemapUrls = Array.from(sitemap.matchAll(/<loc>(.*?)<\/loc>/g), (m) => m[1]);
  assert.equal(sitemapUrls.length, 186);
  assert.equal(new Set(sitemapUrls).size, 186);
  assert.equal(sitemapUrls.filter((url) => url === 'https://seadays.app/ports/molde-norway/').length, 1);
  assert.equal(sitemapUrls.filter((url) => url === 'https://seadays.app/ports/haugesund-norway/').length, 1);
  assert.equal(sitemapUrls.filter((url) => url === 'https://seadays.app/ships/celebrity-solstice/').length, 1);
  assert.equal(sitemapUrls.filter((url) => url !== 'https://seadays.app/ships/celebrity-solstice/').length, 179);
  assert.equal(sitemap.split('<loc>https://seadays.app/ships/carnival-festivale/</loc>').length - 1, 1);
  assert.equal(sitemap.split('<loc>https://seadays.app/ships/norwegian-aura/</loc>').length - 1, 1);
  assert.equal(sitemap.split('<loc>https://seadays.app/ships/margaritaville-at-sea-beachcomber/</loc>').length - 1, 1);
  assert.equal(sitemap.split('<loc>https://seadays.app/ships/seven-seas-prestige/</loc>').length - 1, 1);
  for (const slug of ['miami-fl-united-states', 'port-canaveral-fl-united-states']) {
    const url = 'https://seadays.app/ports/' + slug + '/';
    const guide = read('ports/' + slug + '/index.html');
    assert.equal(sitemap.split('<loc>' + url + '</loc>').length - 1, 1);
    assert.ok(guide.includes('<link rel="canonical" href="' + url + '">'));
    assert.ok(guide.includes('<meta name="robots" content="index, follow">'));
    assert.ok(!isNoindexHtml(guide));
  }
  assert.doesNotMatch(sitemap, /\/port-day-planner\//);
  const guideLinks = [...html.matchAll(/href="\/(ports\/[^"/]+\/)#([^"]+)"/g)];
  assert.equal(guideLinks.length, 3);
  for (const [, guide, anchor] of guideLinks) {
    assert.ok(read(guide + 'index.html').includes('id="' + anchor + '"'));
    assert.ok(sitemap.includes('https://seadays.app/' + guide));
  }
});

async function exercisePlanner() {
  const iframe = document.createElement('iframe');
  iframe.width = 390;
  iframe.height = 760;
  document.body.append(iframe);
  const key = 'seadays_port_day_plan_v1';
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  let frame;
  let page;
  const find = id => page.getElementById(id);
  const text = id => find(id).textContent;
  const change = (id, value) => {
    const input = find(id);
    if (typeof value === 'boolean') input.checked = value;
    else input.value = value;
    input.dispatchEvent(new frame.Event('input', { bubbles: true }));
  };
  const open = async (suffix = '') => {
    await new Promise(resolve => {
      iframe.addEventListener('load', resolve, { once: true });
      iframe.src = '/port-day-planner/' + suffix;
    });
    frame = iframe.contentWindow;
    page = iframe.contentDocument;
  };
  const submit = () => find('port-plan').requestSubmit();
  const fillSchedule = () => {
    change('port-name', 'Test port');
    change('arrival', '2027-02-08T20:00');
    change('allAboard', '2027-02-08T23:00');
    change('departure', '2027-02-09T00:00');
    change('outbound', '20');
    change('returnTravel', '15');
    change('buffer', '30');
  };

  try {
    localStorage.removeItem(key);
    await open('?cmp=on');
    check(!find('port-plan').hidden, 'planner initializes');
    check(find('outbound').value === '', 'no transport estimate is prefilled');
    submit();
    check(page.activeElement === find('arrival'), 'invalid date receives focus');
    fillSchedule();
    find('port-add').click();
    check(page.activeElement.id === 'activity-0-name', 'adding an activity focuses its name');
    change('activity-0-name', '<img src=x>');
    change('activity-0-duration', '60');
    find('port-add').click();
    change('activity-1-name', 'Second stop');
    change('activity-1-duration', '30');
    submit();
    check(find('activity-1-transfer').getAttribute('aria-invalid') === 'true', 'missing transfer is invalid');
    change('activity-1-transfer', '10');
    submit();
    check(!find('port-projection').hidden && text('port-return').includes('22:15'), 'overnight port call yields estimated return');
    check(text('port-status').includes('15 min'), 'additional buffer is calculated');
    check(!find('port-stops').querySelector('img') && text('port-stops').includes('<img src=x>'), 'names stay as text');
    check(frame.packingTestAnalytics.length === 0, 'no tracking events with CMP flag enabled');

    change('buffer', '75');
    check(find('port-projection').hidden && text('port-status').startsWith('Plan changed'), 'stale results cleared when edited');
    submit();
    check(find('port-projection').hidden && text('port-status').includes('30 min past'), 'infeasible plan withholds timeline');
    await open('?cmp=on&restored=yes');
    check(find('buffer').value === '75' && find('activity-1-name').value === 'Second stop', 'draft restored on reload');
    page.querySelector('[aria-label="Remove activity 1"]').click();
    check(find('activity-0-transfer').disabled && page.activeElement.id === 'activity-0-name', 'removal reflows travel estimates and focus');
    submit();
    check(!find('port-projection').hidden, 'removing a stop can make the itinerary fit');
    change('useOffsets', true);
    check(!find('port-offsets').hidden, 'clock offset inputs surface on request');
    submit();
    check(find('arrivalOffset').getAttribute('aria-invalid') === 'true', 'missing offset prevents calculation');
    change('arrivalOffset', '+01:00');
    change('allAboardOffset', '+02:00');
    change('departureOffset', '+02:00');
    change('buffer', '15');
    submit();
    check(text('port-basis').includes('UTC+02:00') && text('port-return').includes('22:05'), 'results label the chosen clock reference');
    frame.confirm = () => false;
    find('port-clear').click();
    check(find('port-name').value === 'Test port', 'cancel clear preserves the draft');
    frame.confirm = () => true;
    find('port-clear').click();
    check(find('port-name').value === '' && localStorage.getItem(key) === null, 'confirmed clear removes only this draft');
    localStorage.setItem(key, '{');
    await open('?malformed=yes');
    check(text('port-storage').includes('could not be read'), 'malformed storage leaves a usable form');

    for (const mode of ['blocked', 'quota']) {
      await open('?storage=' + mode);
      fillSchedule();
      submit();
      check(!find('port-projection').hidden, 'calculation works with ' + mode + ' storage');
      check(text('port-storage').includes('could not save'), 'save failure is visible for ' + mode);
    }
    document.body.dataset.result = 'passed';
  } catch (error) {
    document.body.dataset.result = error.message;
  }
}

test('browser validates, updates, saves, restores and clears itinerary drafts', async () => {
  await runInChrome(site, exercisePlanner);
});
