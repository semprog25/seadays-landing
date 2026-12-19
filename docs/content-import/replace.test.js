'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('node-html-parser');
const { sha, read } = require('./inventory');
const { pilot } = require('./preview');
const { applyEdits, restore, replaceText, checkSource, groups, renderReplacement } = require('./replace');

const lines = ['## Example\n', 'Body\n', '\n', 'Decision\n'];
const source = { first: 1, last: 4, sha256: sha(lines.join('')) };
const decision = { section: 'Example', status: 'consolidated', from: 1, to: 4, reason: 'Reviewed fixture' };

test('require an exact disposition for every non-empty source line', () => {
  checkSource({ source }, lines, [decision]);
  for (const invalid of [[{ ...decision, to: 2 }], [decision, decision], [{ ...decision, status: 'publish' }]]) {
    assert.throws(() => checkSource({ source }, lines, invalid));
  }
  assert.throws(() => checkSource({ source }, ['edited'], [decision]), /drift/);
});

test('preserve links and emphasis, reject stripped or reordered inline elements', () => {
  const raw = '<p><strong>Title</strong> <a href="/blog/">Read</a></p>';
  const p = parse(raw).querySelector('p');
  assert.equal(replaceText(p, '@0 & @1', raw), raw.replace('</strong> ', '</strong> &amp; '));
  for (const bad of ['@1 @0', '@0', '@0 @1 @2', '<div>@0 @1', '@0 @1 noindex']) {
    assert.throws(() => replaceText(p, bad, raw));
  }
});

test('variable-length edits invert exactly and reject tampering inside and outside the body', () => {
  const edits = [{ start: 5, end: 6, value: 'longer' }, { start: 1, end: 3, value: 'x' }];
  const raw = 'ABCDEFG';
  const after = applyEdits(raw, edits);
  assert.equal(after, 'AxDElongerG');
  assert.equal(restore(after, edits, sha(raw)), raw);
  assert.throws(() => restore(after.replace('longer', 'change'), edits, sha(raw)));
  assert.throws(() => restore(after + '!', edits, sha(raw)));
  assert.throws(() => applyEdits(raw, [...edits, { start: 2, end: 4, value: 'overlap' }]), /Overlapping/);
});

function fixture(route) {
  const raw = read(route.slice(1) + 'index.html');
  const kind = route.split('/')[1];
  const row = { route, kind, source, status: 'preview-only', publicationAllowed: false, baseline: { sha256: sha(raw) } };
  const sections = {};
  let i = 0;
  for (const [section, nodes] of Object.entries(groups(parse(raw).querySelector('main'), kind))) {
    const copy = section === 'overview'
      ? Array.from({ length: 10 }, (_, n) => ({ title: 'Topic ' + n, paragraphs: ['Body ' + n] }))
      : nodes.map(node => ['Replacement ' + i++, ...node.childNodes.filter(n => n.tagName).map((_, j) => '@' + j)].join(' '));
    sections[section] = { copy, reason: 'Fixture', sources: ['baseline'], status: 'replaced' };
  }
  return [row, { before: sha(raw), sections, proposed: [decision], missing: [], preserved: [
    { section: 'Navigation', status: 'retained', reason: 'Protected' },
  ] }, lines, {}];
}

for (const route of pilot) test('replace and recover all prose at ' + route, () => {
  const input = fixture(route);
  const a = renderReplacement(...input);
  assert.deepEqual(renderReplacement(...input), a);
  assert.equal(restore(a.html, a.edits, a.report.baseline), a.original);
  assert(!a.html.includes('data-content-draft'));
  const h = parse(a.html);
  const scripts = h.querySelectorAll('script[type="application/ld+json"]').map(s => JSON.parse(s.innerHTML));
  if (route.startsWith('/blog')) {
    assert(scripts.find(s => s['@type'] === 'Article').articleBody.includes('Replacement 39'));
  } else if (route.startsWith('/ports')) {
    assert(scripts.find(s => s['@type'] === 'FAQPage').mainEntity.every(q => q.acceptedAnswer.text.startsWith('Replacement')));
  } else {
    assert.equal(h.querySelectorAll('article.seo-body h3').length, 10);
    assert.equal(h.querySelectorAll('article.seo-body').length, 1);
  }
  const first = Object.keys(input[1].sections)[0];
  input[1].sections[first].copy.pop();
  assert.throws(() => renderReplacement(...input), /Incomplete section/);
});

test('reject incomplete, duplicated or unbound decisions', () => {
  const input = fixture(pilot[0]);
  const { sections } = input[1];
  sections.plans.copy[1] = sections.plans.copy[0];
  assert.throws(() => renderReplacement(...input), /Duplicate paragraph/);
  sections.lead.sources = ['unreviewed'];
  assert.throws(() => renderReplacement(...input), /Missing source/);
  delete sections.lead;
  assert.throws(() => renderReplacement(...input), /Section mismatch/);
  input[0].publicationAllowed = true;
  assert.throws(() => renderReplacement(...input));
});
