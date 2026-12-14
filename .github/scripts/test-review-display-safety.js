'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const guestReviews = require('../../scripts/lib/guestReviewsSection');
const {
  buildPortDetailHtml,
  buildSeoPortRecords,
  buildSeoShipRecords,
  buildShipDetailHtml,
} = require('../../scripts/lib/seoShipPortPages');
const { buildShipDirectoryRatingHtml } = require('../../scripts/generateBlogs');
const { buildPortsIndexHtml } = require('../../scripts/lib/portsDirectoryIndex');

const repoRoot = path.resolve(__dirname, '../..');
const ship = { id: 'test-ship', slug: 'test-ship', name: 'Test Ship', cruise_line: 'Test Line' };
const port = {
  id: 'test-port', slug: 'test-port', name: 'Test Port', displayName: 'Test Port',
  country: 'Canada', region: 'Atlantic Canada', searchAliases: 'test',
};
const options = { baseUrl: 'https://seadays.app', defaultImage: '/logo.png', indexStyles: '', runtimeGuardScript: '' };
const portOptions = {
  ...options,
  repoRoot,
  portGuide: { portInfo: { description: 'Guide lead for the test port.' } },
  affiliate: { privateIsland: true },
};
const aggregate = { rating: 4.36, reviewCount: 2 };

function renderShip(entity = ship) {
  return buildShipDetailHtml(entity, [], [], [], options);
}

function renderPort(entity = port) {
  return buildPortDetailHtml(entity, [], [], [], portOptions);
}

function renderPortIndex(entity = port) {
  return buildPortsIndexHtml({ repoRoot, ports: [entity], indexStyles: '', runtimeGuardScript: '' });
}

function assertSuppressed(shipEntity = ship, portEntity = port) {
  for (const html of [renderShip(shipEntity), renderPort(portEntity)]) {
    assert.doesNotMatch(html, /id="guest-reviews(?:-heading)?"|href="#guest-reviews"|"aggregateRating"|verified guest submissions/);
  }
  assert.equal(buildShipDirectoryRatingHtml(shipEntity), '');
  const index = renderPortIndex(portEntity);
  assert.match(index, /data-item="test-port"[^>]+data-rating="" data-reviews="0"/);
  assert.doesNotMatch(index, /<span class="rating-pill">/);
}

const invalidRatings = [undefined, null, '', '4.4', true, [4.4], NaN, Infinity, -Infinity, -1, 0, 0.99, 5.01, 6];
const invalidCounts = [
  undefined, null, '', '2', true, [2], NaN, Infinity, -Infinity, -1, 0, 0.2, 1.5, Number.MAX_SAFE_INTEGER + 1,
];
const invalidAggregates = [
  ...invalidRatings.map((rating) => ({ rating, reviewCount: 2 })),
  ...invalidCounts.map((reviewCount) => ({ rating: 4.4, reviewCount })),
];

test('the strict contract accepts 1–5 and positive safe-integer counts without coercion', () => {
  for (const rating of [1, 4.36, 5]) {
    const value = { rating, reviewCount: Number.MAX_SAFE_INTEGER };
    assert.deepEqual(guestReviews.validateGuestReviewAggregate(value), value);
  }
  for (const value of [undefined, {}, ...invalidAggregates]) {
    assert.equal(guestReviews.validateGuestReviewAggregate(value), null);
  }
});

test('the public gate withholds raw, stale, withdrawn and mismatched records', () => {
  for (const fields of [
    {},
    aggregate,
    { ...aggregate, eligibility: 'published', expiresAt: '2020-01-01T00:00:00Z' },
    { ...aggregate, eligibility: 'withdrawn' },
    { ...aggregate, eligibility: 'published', appId: 'different-entity' },
    { ...aggregate, eligibility: 'published', freshness: 'current', provenance: 'unproven' },
  ]) {
    assertSuppressed({ ...ship, ...fields }, { ...port, ...fields });
  }
  for (const [normalize, entity] of [[buildSeoShipRecords, ship], [buildSeoPortRecords, port]]) {
    const [record] = normalize([{ ...entity, rating: '4.36', reviewCount: 1.5 }]);
    assert.equal(Object.hasOwn(record, 'rating'), false);
    assert.equal(Object.hasOwn(record, 'reviewCount'), false);
  }
});

test('invalid input at the publication seam cannot appear on any rating surface', (t) => {
  const resolve = t.mock.method(guestReviews, 'getPublicGuestReviewAggregate');
  for (const value of invalidAggregates) {
    resolve.mock.mockImplementation(() => value);
    assertSuppressed();
  }
});

test('one isolated valid fixture drives visible ratings, jump and ship schema together', (t) => {
  t.mock.method(guestReviews, 'getPublicGuestReviewAggregate', () => aggregate);
  const shipHtml = renderShip();
  const portHtml = renderPort();
  for (const [html, precedingHeading] of [[shipHtml, 'Key facts'], [portHtml, 'Quick facts']]) {
    assert.equal([...html.matchAll(/id="guest-reviews"/g)].length, 1);
    assert.ok(html.indexOf(precedingHeading) < html.indexOf('id="guest-reviews"'));
    assert.match(html, /<strong>4\.4<\/strong> · 2 guest reviews/);
    assert.match(html, /Ratings from SeaDays app reviews\./);
    assert.doesNotMatch(html, /verified guest submissions/);
  }
  assert.match(portHtml, /href="#guest-reviews">Guest reviews<\/a>/);
  assert.doesNotMatch(portHtml, /"aggregateRating"/);
  const schema = [...shipHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(([, json]) => JSON.parse(json))
    .find((entry) => entry['@type'] === 'WebPage');
  assert.deepEqual(schema.about.aggregateRating, {
    '@type': 'AggregateRating', ratingValue: 4.4, reviewCount: 2, bestRating: 5, worstRating: 1,
  });
  assert.match(buildShipDirectoryRatingHtml(ship), /4\.4 \/ 5/);
  assert.match(renderPortIndex(), /<span class="rating-pill">4\.4 ★ · 2 reviews<\/span>/);
});

test('the checked-in ship and port controls contain no public guest review or aggregate schema', () => {
  for (const file of ['ships/index.html', 'ships/icon-of-the-seas/index.html', 'ports/index.html',
    'ports/halifax-ns-canada/index.html', 'ports/aalborg-denmark/index.html']) {
    const html = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    assert.doesNotMatch(html, /id="guest-reviews"|href="#guest-reviews"|"aggregateRating"|<span class="rating-pill">|verified guest submissions/, file);
  }
});
