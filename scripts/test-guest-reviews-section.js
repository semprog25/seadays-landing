#!/usr/bin/env node
'use strict';

const assert = require('assert');
const {
  buildGuestReviewsSectionHtml,
  hasRatedGuestReviews,
} = require('./lib/guestReviewsSection');
const { buildShipDetailHtml, buildPortDetailHtml } = require('./lib/seoShipPortPages');

function test(name, fn) {
  fn();
  console.log('PASS', name);
}

const pageOpts = {
  baseUrl: 'https://seadays.app',
  defaultImage: 'https://seadays.app/logo.png',
  indexStyles: '',
  runtimeGuardScript: '',
  appRoot: '',
  slugToAppPortId: new Map(),
  knownAffiliatePortIds: new Set(),
};

const ship = {
  id: 'x',
  slug: 'test-ship',
  name: 'Test Ship',
  cruise_line: 'Test Line',
  shipClass: 'Test',
};
const port = {
  id: 'p1',
  slug: 'test-port',
  name: 'Test Port',
  country: 'Canada',
  region: 'Atlantic',
  highlights: [],
  description: 'A cruise port used for testing.',
};
const portOpts = {
  ...pageOpts,
  portGuide: { portInfo: { description: 'Guide lead for the port.' } },
  portTerminals: [],
  affiliate: { privateIsland: true },
};

function readStructuredData(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(([, json]) => JSON.parse(json));
}

function assertNoGuestReviews(html) {
  assert.doesNotMatch(html, /id="guest-reviews(?:-heading)?"|href="#guest-reviews"|No guest reviews yet/);
}

test('absent or invalid review aggregates render no section', () => {
  for (const ratings of [
    {},
    { rating: null, reviewCount: 0 },
    { rating: 4.5, reviewCount: 0 },
    { rating: null, reviewCount: 2 },
    { rating: Infinity, reviewCount: 1 },
  ]) {
    assert.strictEqual(hasRatedGuestReviews(ratings), false);
    assert.strictEqual(buildGuestReviewsSectionHtml({ name: 'Test', ...ratings }), '');
  }
});

test('rated aggregate shows stars and count', () => {
  const html = buildGuestReviewsSectionHtml({ name: 'Rated Ship', rating: 4.2, reviewCount: 12 });
  assert.ok(html.includes('★'));
  assert.ok(html.includes('4.2'));
  assert.ok(html.includes('12 guest reviews'));
  assert.ok(!html.includes('No guest reviews yet'));
});

test('unrated ship stays without guest reviews or aggregateRating on repeat rendering', () => {
  const render = () => buildShipDetailHtml(ship, [], [], [], pageOpts);
  const html = render();
  assert.strictEqual(render(), html);
  assertNoGuestReviews(html);
  assert.match(html, /<title>Test Ship Cruise Ship Guide \| Test Line<\/title>/);
  assert.ok(readStructuredData(html).length > 0);
  assert.doesNotMatch(html, /aggregateRating/);
});

test('rated ship keeps its section and valid aggregateRating after key facts', () => {
  const html = buildShipDetailHtml({ ...ship, rating: 4.2, reviewCount: 12 }, [], [], [], pageOpts);
  assert.strictEqual((html.match(/id="guest-reviews"/g) || []).length, 1);
  const keyFactsIdx = html.indexOf('<h2>Key facts</h2>');
  const guestIdx = html.indexOf('id="guest-reviews"');
  assert.ok(keyFactsIdx >= 0 && guestIdx > keyFactsIdx);
  assert.ok(html.includes('12 guest reviews'));
  const aggregate = readStructuredData(html).find((row) => row['@type'] === 'WebPage')?.about.aggregateRating;
  assert.deepStrictEqual(aggregate, {
    '@type': 'AggregateRating',
    ratingValue: 4.2,
    reviewCount: 12,
    bestRating: 5,
    worstRating: 1,
  });
});

test('unrated port keeps its jump menu without a review link on repeat rendering', () => {
  const render = () => buildPortDetailHtml(port, [], [], [], portOpts);
  const html = render();
  assert.strictEqual(render(), html);
  assertNoGuestReviews(html);
  assert.ok(html.includes('class="port-jump"'));
  assert.ok(html.includes('href="#quick-facts"'));
  assert.ok(readStructuredData(html).length > 0);
  assert.doesNotMatch(html, /aggregateRating/);
});

test('rated port keeps one review section after quick facts and its jump link', () => {
  const html = buildPortDetailHtml({ ...port, rating: 3.8, reviewCount: 2 }, [], [], [], portOpts);
  assert.strictEqual((html.match(/id="guest-reviews"/g) || []).length, 1);
  const quickIdx = html.indexOf('id="quick-facts"');
  const guestIdx = html.indexOf('id="guest-reviews"');
  assert.ok(quickIdx >= 0 && guestIdx > quickIdx);
  assert.ok(html.includes('2 guest reviews'));
  assert.ok(html.includes('<a href="#guest-reviews">Guest reviews</a>'));
  assert.match(html, /<link rel="canonical" href="https:\/\/seadays\.app\/ports\/test-port\/">/);
  assert.ok(readStructuredData(html).length > 0);
});

console.log('guest reviews section tests: ok');
