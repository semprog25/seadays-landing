'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { parse } = require('node-html-parser');
const policies = require('./routes-003b.json');
const { selectBatch } = require('./batch');
const { sha, read } = require('./inventory');
const { checkCoverage } = require('./coverage');
const { applyEdits, restore, replaceText } = require('./replace');
const { splitRoute, splitBody, approvedOverlay, applyOverlay } = require('./port-review');

const rows = Object.entries(policies).map(([route, policy]) => ({
  route, priority: policy.rank, kind: 'ports', batch: policy.batch, status: 'hold', publicationAllowed: false,
}));
const select = records => selectBatch(records, 'CONTENT-003B',
  '70fc95266a4866bf9b9026e118e8040fb89dc4ef5f7518f68c4573396d0e86ed');

test('rank interval includes the P01 split landing and binds the correct route and authority', () => {
  const scope = select([...rows].reverse());
  assert.equal(scope.length, 20);
  assert.equal(scope[1].row.route, splitRoute);
  assert.equal(scope[1].row.batch, 'P01');
  assert(scope.every(a => /^[a-f0-9]{64}$/.test(a.evidence)));
  assert.equal(scope.filter(a => a.digest).length, 5);
  assert(scope.every(a => /^[a-f0-9]{64}$/.test(a.historicalPreview)));
  assert.equal(new Set(scope.map(a => a.historicalPreview)).size, 20);
  assert.deepEqual(scope.filter(a => a.hosts.has('malagacruiseport.com')).map(a => a.row.priority), [32]);
  const wrong = structuredClone(rows);
  wrong[1].batch = 'P03';
  assert.throws(() => select(wrong), /Unexpected batch/);
  const swapped = structuredClone(rows);
  [swapped[2].route, swapped[3].route] = [swapped[3].route, swapped[2].route];
  assert.throws(() => select(swapped), /Wrong reviewed route/);
});

test('split landing edits only the introduction and requires both original child routes', () => {
  const html = read(splitRoute.slice(1) + 'index.html');
  const { lead } = splitBody(parse(html));
  assert.equal(lead.length, 1);
  assert(!lead[0].querySelector('a'));
  assert.throws(() => splitBody(parse(html.replace('/ports/trieste-italy/', '/ports/'))));
  assert.throws(() => splitBody(parse(html.replace('<body>', '<body><main></main>'))));
});

test('a pinned private overlay rejects cross-port reuse, authority drift and unsupported totals', () => {
  const route = '/ports/malaga-spain/';
  const source = { url: 'https://malagacruiseport.com/port/', checked: '2025-01-01', sha256: 'a'.repeat(64) };
  const overlay = { route, source, citation: 'port', access: 'Check the assigned pier.',
    cards: [{ id: 'a', title: 'Terminal A', kind: 'terminal', metadata: ['Arrival', 'Transport'] }],
    official: { total: 3, official: ['a', 'b', 'el-palmeral'] } };
  const policy = { digest: sha(JSON.stringify(overlay)), hosts: new Set(['malagacruiseport.com']) };
  const evidence = { port: source };
  const inventory = approvedOverlay(policy, route, overlay, evidence);
  assert.throws(() => approvedOverlay(policy, splitRoute, overlay, evidence));
  assert.throws(() => approvedOverlay(policy, route, { ...overlay, official: null }, evidence));
  assert.throws(() => approvedOverlay({ ...policy, hosts: new Set() }, route, overlay, evidence));
  assert.throws(() => approvedOverlay(policy, route, overlay, { port: { ...source, sha256: 'b'.repeat(64) } }));
  const original = read(route.slice(1) + 'index.html');
  const dom = parse(original), edits = [];
  applyOverlay(dom, overlay, inventory, edits, (el, value) => {
    edits.push({ start: el.range[0], end: el.range[1], value: replaceText(el, value, original) });
  });
  const html = applyEdits(original, edits);
  const citation = '<aside data-research><a href="' + source.url + '">Port</a></aside>';
  checkCoverage(parse(html + citation), inventory);
  assert.throws(() => checkCoverage(parse(html), inventory), /citation/);
  assert.throws(() => checkCoverage(parse(html + citation)), /Unverified/);
  assert.equal(restore(html, edits, sha(original)), original);
});
