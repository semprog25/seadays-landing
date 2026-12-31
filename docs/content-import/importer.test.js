'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { root, sha, read, bind, parseMaster, snapshot } = require('./inventory');
const { render, pilot, undo, prepare, rehearse, writePreview, external } = require('./preview');
const { run } = require('./cli');

function fixture(route = pilot[2], n = 12) {
  const lines = ['## Example\n', ...Array.from({ length: n }, (_, i) => 'Planning example ' + (i + 1) + '.\n')];
  const baseline = snapshot(route, new Set([...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1])));
  const row = { route, kind: route.split('/')[1], baseline,
    source: { first: 1, last: lines.length, sha256: sha(lines.join('')) } };
  const decision = { sourceSHA256: row.source.sha256, baselineSHA256: baseline.sha256,
    heading: 'Planning', withheld: 'Other material held',
    blocks: lines.slice(1).map((s, i) => ({ line: i + 2, quote: s.trim(), sources: ['example'] })) };
  const evidence = { example: { url: 'https://www.royalcaribbean.com/', checked: '2000-01-01',
    label: 'Synthetic fixture', findings: 'Synthetic test only', sha256: sha('synthetic') } };
  return [row, lines, decision, evidence];
}

test('production and unknown modes are disabled', () => {
  for (const mode of ['apply', 'deploy', 'overwrite']) assert.throws(() => run([mode]), /disabled/);
  assert.throws(() => external(root), /outside/);
  assert.throws(() => external(__filename), /outside/);
});

test('reject unknowns and hidden aliases, resolve reviewed identities', () => {
  assert.throws(() => bind('ships', 'Unknown ship'), /Unknown/);
  assert.throws(() => bind('ports', 'Unknown', '/ports/vizag-india/'), /Unknown/);
  assert.equal(bind('ships', 'Celebrity Xpedition').route, '/ships/celebrity-xpedition/');
  assert.equal(bind('ships', 'Icon of the Seas — Example').mapping, 'unique-name');
});

test('fail on duplicate guides, incomplete programme and unsupported table operations', () => {
  const one = '# SHIPS — ships-batch-01.md\n## Carnival Breeze\nbody\n';
  assert.throws(() => parseMaster(one + one), /Duplicate mapping/);
  assert.throws(() => parseMaster(one), /112/);
  assert.throws(() => parseMaster('| /blog/example/ | delete | - | why |'), /Unsupported/);
  assert.throws(() => parseMaster('| /blog/example/ | 301 → F11 | /blog/missing/ | why |'), /target/);
});

test('ship previews preserve every paragraph beyond the legacy limit', () => {
  const f = fixture();
  const a = render(...f), b = render(...f);
  assert.deepEqual(a, b);
  assert.equal(f[0].review.blocks.length, 12);
  assert.match(a.fragment, /Planning example 12\./);
  assert.equal(undo(a.html, a.fragment), a.original);
  assert.throws(() => undo(a.html + a.fragment, a.fragment), /repeated/);
});

test('reject directives, unsafe markup, unbound excerpts and missing evidence', () => {
  for (const change of [{ html: 'new body' }, { revision: 'noindex this' },
    { revision: '[bio placeholder]' }, { revision: '<b>test</b>' }, { quote: 'fabricated' },
    { revision: 'Some text', sources: ['absent'] }, { revision: 'Test', line: 999 }]) {
    const f = fixture();
    f[2].blocks[0] = { line: 2, sources: ['example'], ...change };
    assert.throws(() => render(...f));
  }
  for (const field of ['sourceSHA256', 'baselineSHA256']) {
    const f = fixture();
    f[2][field] = sha('changed');
    assert.throws(() => render(...f), /binding changed/);
  }
});

test('explicit holds are isolated and do not release the other pages', () => {
  const fs = pilot.map(route => fixture(route));
  const inventory = { lines: fs[0][1], manifest: { records: fs.map(f => ({ ...f[0], issues: [], status: 'hold' })) } };
  const plan = { masterSHA256: '', baseline: '', deployed: '', sitemapSHA256: '', blockers: {},
    productionDelta: {}, openPRs: {}, evidence: fs[0][3], pages: Object.fromEntries(fs.map(f => [f[0].route, f[2]])) };
  plan.pages[pilot[1]] = { hold: 'Unresolved' };
  const result = prepare(inventory, plan);
  assert.equal(result.size, 4);
  assert(!result.has(pilot[1]));
  assert.equal(inventory.manifest.records[1].status, 'hold');
  plan.pages['/other/'] = {};
  assert.throws(() => prepare(inventory, plan), /scope/);
});

test('rehearsal restores original files and never clobbers previous output', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-test-'));
  try {
    const map = new Map(pilot.map(p => [p, render(...fixture(p))]));
    const report = rehearse(temp, map);
    assert.equal(report.length, 5);
    assert(report.every(r => r.before === r.restored && r.preview !== r.before));
    assert.deepEqual(fs.readdirSync(temp), []);
    const dir = path.join(temp, 'new');
    writePreview(dir, map);
    assert.throws(() => writePreview(dir, map), /EEXIST/);
    const first = map.get(pilot[0]);
    first.html = first.html.replace('<main', '<main data-unexpected');
    assert.throws(() => rehearse(temp, map), /Rollback mismatch/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
