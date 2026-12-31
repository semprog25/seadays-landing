'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('node-html-parser');
const { checkDescription, checkRepetition, checkHolds, pendingLinks, checkLinks, readingTime, sourcesFor } = require('./review');

const route = '/new/';
const proposal = { route: '/old/', action: 'proposed-301', target: route };
const dom = parse('<div class="article-body"><a href="/old/">A</a></div><a href="/old/">B</a>');

test('count every pending self-link, including related links outside the article', () => {
  const links = pendingLinks(dom, route, [proposal]);
  assert.deepEqual(links.map(l => l.placement), ['body', 'related']);
  assert.throws(() => checkLinks(dom, { route }, [proposal], []), /Unaccounted/);
  assert.deepEqual(checkLinks(dom, { route }, [], []), []);
});

test('detect chains, cycles and absolute URLs without counting external pages', () => {
  const page = parse('<a href="https://seadays.app/old/?x=1#top">A</a><a href="https://example.org/old/">B</a>');
  const via = { ...proposal, target: '/middle/' };
  const last = { ...proposal, route: via.target };
  assert.equal(pendingLinks(page, route, [via, last]).length, 1);
  assert.throws(() => pendingLinks(page, route, [via, { ...last, target: via.route }]), /cycle/);
});

test('descriptions must match both the reviewed lead and rendered text', () => {
  checkDescription({ description: 'Today' }, 'Today', 'Read Today');
  assert.throws(() => checkDescription({ description: 'Before' }, 'Today', 'Today'), /Stale/);
  assert.throws(() => checkDescription({ description: 'Today' }, 'Today', 'Before'), /Stale/);
});

test('a protected fact can remain in the catalogue but cannot enter new copy', () => {
  const holds = [{ reason: 'Unconfirmed', status: 'hold', exclude: ['10,001'], preserve: '10,001 GT' }];
  checkHolds(holds, ['Review the deck plan'], '10,001 GT', '10,001 GT');
  assert.throws(() => checkHolds(holds, ['10 001 GT'], '10,001 GT', '10,001 GT'), /Held claim/);
  assert.throws(() => checkHolds(holds, [], '10,001 GT', '10,000 GT'), /Protected/);
  assert.throws(() => checkHolds([], [], '', ''), /Missing/);
});

test('source coverage requires an attributed section and primary records', () => {
  const refs = [{ sources: ['baseline', 'one'] }];
  const one = { label: 'Test', findings: 'Example', checked: '2024-02-29', sha256: 'a'.repeat(64), url: 'https://www.faa.gov/' };
  assert.deepEqual(sourcesFor(refs, { one }), [one]);
  assert.throws(() => sourcesFor([...refs, { sources: [] }], { one }), /Unattributed/);
  assert.throws(() => sourcesFor([{ sources: ['baseline'] }], {}), /No primary/);
  assert.throws(() => sourcesFor(refs, {}), /Missing evidence/);
  for (const invalid of [{ checked: '2025-02-29' }, { url: 'https://www.faa.gov.example.org/' }, { sha256: 'x' }]) {
    assert.throws(() => sourcesFor(refs, { one: { ...one, ...invalid } }));
  }
});

test('flag repeated passages within and across paragraphs despite punctuation', () => {
  const passage = 'One two three four five six seven eight nine ten.';
  checkRepetition([passage, 'A different checklist']);
  assert.throws(() => checkRepetition([passage, 'See ' + passage.toUpperCase().replace(' ', ', ')]), /Repeated/);
  assert.throws(() => checkRepetition([passage + ' ' + passage]), /Repeated/);
});

test('reading estimate counts words including compounds and rounds up', () => {
  assert.equal(readingTime('day-bag '.repeat(200)).minutes, 1);
  assert.deepEqual(readingTime('day-bag '.repeat(201)), { words: 201, wordsPerMinute: 200, minutes: 2 });
});
