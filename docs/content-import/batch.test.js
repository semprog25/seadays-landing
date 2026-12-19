'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('node-html-parser');
const { ranked, selectBatch, checkLinks, checkFindings } = require('./batch');
const { groups } = require('./replace');
const { sourcesFor } = require('./review');

const rows = Array.from({ length: 20 }, (_, i) => ({
  kind: 'ports', route: '/ports/test-' + i + '/', priority: i + 1,
  batch: 'P02', status: 'hold', publicationAllowed: false,
}));
const digest = '70fc95266a4866bf9b9026e118e8040fb89dc4ef5f7518f68c4573396d0e86ed';
const batch = records => selectBatch(records, 'CONTENT-003A', digest);

test('rank first, independent of source order, batch labels or unranked records', () => {
  const shuffled = [{ kind: 'ships', priority: 1 }, { kind: 'ports', priority: null },
    { kind: 'ports', priority: 21, batch: 'P01' }, ...rows.slice().reverse()];
  assert.deepEqual(ranked(shuffled, 1, 20), rows);
  assert.deepEqual(batch(shuffled).map(item => item.row), rows);
});

test('reject gaps, duplicate routes, collisions and wrong batches', () => {
  assert.throws(() => batch(rows.slice(1)), /Incomplete/);
  for (const change of [{ priority: 2 }, { route: rows[1].route }, { batch: 'P01' },
    { publicationAllowed: true }, { status: 'approved' }, { priority: '1' }]) {
    assert.throws(() => batch([{ ...rows[0], ...change }, ...rows.slice(1)]));
  }
});

test('approval cannot be extended by changing the input or the scope name', () => {
  assert.throws(() => selectBatch(rows, 'larger', digest), /Unapproved/);
  assert.throws(() => selectBatch(rows, 'CONTENT-003A', '0'.repeat(64)), /Unapproved/);
  assert.equal(batch(rows).filter(r => r.expected).length, 2);
});

test('primary evidence hosts are checked for the specific destination', () => {
  const records = [{ sources: ['port'] }];
  const evidence = { port: { url: 'https://www.porteverglades.net/', checked: '2024-01-01',
    findings: 'Test', label: 'Test source', sha256: 'a'.repeat(64) } };
  const scope = batch(rows);
  assert.equal(sourcesFor(records, evidence, scope[2].hosts).length, 1);
  assert.throws(() => sourcesFor(records, evidence, scope[3].hosts));
  assert.throws(() => sourcesFor(records, evidence));
});

test('compact transport cards are editable, optional groups may be absent, incomplete cards fail', () => {
  const html = '<p class="pg-lead-guide">Lead</p><p class="pg-call-plan-body">Walk</p>' +
    '<section id="things-to-do"><ul><li>Stop</li></ul></section><p class="pg-cruise-tip-body">Tip</p>' +
    '<div class="pg-qa-card"><p>Answer</p></div><section id="getting-there"><dl class="pg-facts">' +
    '<dd>Arrival</dd><dd>Distance</dd><dd>Transit</dd></dl></section>';
  const result = groups(parse(html), 'ports');
  assert.equal(result.transport.length, 3);
  assert(!result.weather && !result.terminals);
  assert.throws(() => groups(parse(html.replace('<dd>Transit</dd>', '')), 'ports'), /compact/);
  assert.throws(() => groups(parse(html.replace('pg-lead-guide', 'unknown')), 'ports'), /core group/);
});

test('links check actual local targets and fragments, including absolute same-site URLs', () => {
  const root = parse('<a href="/page/?a=1#item">One</a><a href="#here" id="here">Two</a>' +
    '<a href="https://seadays.app/page/">Three</a><a href="https://example.org/">External</a>');
  const lookup = url => url === '/page/' && parse('<div id="item">Target</div>');
  assert.equal(checkLinks(root, '/source/', lookup).length, 3);
  assert.throws(() => checkLinks(root, '/source/', () => false), /destination/);
  assert.throws(() => checkLinks(root, '/source/', () => parse('')), /fragment/);
});

test('reconcile all flags on the same line and require prose decisions', () => {
  const notes = [{ line: 12, flags: 2, expanded: 1 }, { line: 16, flags: 0, expanded: 0 }];
  const review = notes.map(n => ({ ...n, reason: 'Reviewed', evidence: ['a'], status: 'partial' }));
  checkFindings({ notes }, review, ['a']);
  assert.throws(() => checkFindings({ notes }, review.slice(0, 1), ['a']));
  for (const change of [{ flags: 1 }, { expanded: 0 }, { reason: '' }, { evidence: [] }, { evidence: ['other'] }]) {
    assert.throws(() => checkFindings({ notes }, [{ ...review[0], ...change }, review[1]], ['a']));
  }
});
