#!/usr/bin/env node
'use strict';

const assert = require('assert');
const {
  buildGuestReviewsSectionHtml,
  validateGuestReviewAggregate,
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
    assert.strictEqual(validateGuestReviewAggregate(ratings), null);
    assert.strictEqual(buildGuestReviewsSectionHtml({ name: 'Test' }, ratings), '');
  }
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

test('rating and count on a ship record cannot publish a review section or schema', () => {
  const html = buildShipDetailHtml({ ...ship, rating: 4.2, reviewCount: 12 }, [], [], [], pageOpts);
  assertNoGuestReviews(html);
  assert.doesNotMatch(html, /aggregateRating/);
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

test('rating and count on a port record cannot publish a section or jump link', () => {
  const html = buildPortDetailHtml({ ...port, rating: 3.8, reviewCount: 2 }, [], [], [], portOpts);
  assertNoGuestReviews(html);
  assert.match(html, /<a href="#quick-facts">Quick facts<\/a>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/seadays\.app\/ports\/test-port\/">/);
});

console.log('guest reviews section tests: ok');
