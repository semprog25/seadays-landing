#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { test } = require('node:test');
const { regenerateShipEditorial } = require('./regenerate-ship-editorial');
const { applyShipContentOverride, loadLandingCruiseContentOverrides } = require('./lib/landingCruiseContentOverrides');
const { buildSeoShipRecords, buildShipDetailHtml } = require('./lib/seoShipPortPages');
const { extractJsonLdScriptTagByType } = require('./lib/publishedPortHtmlPreserve');

const ROOT = path.join(__dirname, '..');
const BASE = 'ee3f0e03813ac2f59d22268c40c118875669a666';
const BASE_URL = 'https://seadays.app';
const CONTROL = 'koningsdam';
const HELD = new Set(['island-princess', 'sky-princess', 'pride-of-america', 'spirit-of-adventure', 'volendam']);
const BLOCK = /      <h2>(Overview|Onboard planning)<\/h2><article class="seo-body">([\s\S]*?)<\/article>\n/g;
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const baseline = (file) => execFileSync('git', ['show', `${BASE}:${file}`], { cwd: ROOT, encoding: 'utf8' });
const schema = (html, type) => JSON.parse(extractJsonLdScriptTagByType(html, type).replace(/^<script[^>]*>|<\/script>$/g, ''));
const visibleFaq = (html) => [...html.matchAll(/<details class="seo-faq-item"><summary>(.*?)<\/summary><p>(.*?)<\/p><\/details>/g)]
  .map(([, question, answer]) => [question, answer]);
const decode = (text) => text.replace(/&(amp|quot|lt|gt|#39);/g, (_, entity) =>
  ({ amp: '&', quot: '"', lt: '<', gt: '>', '#39': "'" })[entity]);

const sitemap = read('sitemap.xml');
const slugs = [...sitemap.matchAll(/<loc>https:\/\/seadays\.app\/ships\/([^/<]+)\/<\/loc>/g)]
  .map(([, slug]) => slug).filter((slug) => slug !== CONTROL).sort();
const overrides = loadLandingCruiseContentOverrides().ships;

test('source changes only add planning copy for the 29 audited indexable ships', () => {
  assert.equal(slugs.length, 29);
  assert.deepEqual(slugs, Object.keys(overrides).filter((slug) => overrides[slug].editorialOverview).sort());
  assert.equal(sitemap, baseline('sitemap.xml'));
  assert.equal(read('data/audit-holdback.json'), baseline('data/audit-holdback.json'));
  assert.equal(read(`ships/${CONTROL}/index.html`), baseline(`ships/${CONTROL}/index.html`));
  const file = 'data/landing-cruise-content-overrides.json';
  const after = JSON.parse(read(file));
  for (const slug of slugs) delete after.ships[slug].editorialOverview;
  assert.deepEqual(after, JSON.parse(baseline(file)));
  const sentences = slugs.flatMap((slug) => overrides[slug].editorialOverview.flatMap((p) => p.split(/(?<=[.!?])\s+/)));
  assert.equal(new Set(sentences).size, sentences.length, 'no repeated editorial sentences');
});

for (const slug of slugs) {
  test(`${slug}: reviewed planning, normal generator parity and byte-level release protection`, () => {
    const file = `ships/${slug}/index.html`;
    const before = baseline(file);
    const after = read(file);
    assert.doesNotMatch(before, /<h2>(Overview|Onboard planning)<\/h2>/);
    const [block, ...unexpected] = [...after.matchAll(BLOCK)];
    assert.ok(block);
    assert.equal(unexpected.length, 0);
    assert.equal(block[1], HELD.has(slug) ? 'Onboard planning' : 'Overview');

    const beforeWebPage = schema(before, 'WebPage');
    const afterWebPage = schema(after, 'WebPage');
    const paragraphs = [...block[2].matchAll(/<p>(.*?)<\/p>/g)].map(([, p]) => decode(p));
    assert.deepEqual(paragraphs, overrides[slug].editorialOverview);
    assert.equal(afterWebPage.description, paragraphs.join(' '));
    assert.equal(new URL(afterWebPage.url).pathname, `/ships/${slug}/`);
    const protectedHtml = after.replace(block[0], '').replace(
      extractJsonLdScriptTagByType(after, 'WebPage'),
      () => extractJsonLdScriptTagByType(before, 'WebPage')
    );
    assert.equal(protectedHtml, before);
    assert.deepEqual(afterWebPage, { ...beforeWebPage, description: afterWebPage.description });
    const faq = schema(after, 'FAQPage').mainEntity.map((item) => [item.name, item.acceptedAnswer.text]);
    assert.deepEqual(visibleFaq(after).map((pair) => pair.map(decode)), faq);
    assert.equal(regenerateShipEditorial(before, slug, overrides[slug]), after);
    assert.equal(regenerateShipEditorial(after, slug, overrides[slug]), after);

    const record = applyShipContentOverride({
      slug,
      name: beforeWebPage.about.name,
      cruise_line: beforeWebPage.about.brand.name,
    }, overrides[slug]);
    const [ship] = buildSeoShipRecords([{ ...record, description: `${record.name} serves ${record.cruise_line}. Legacy test description.` }]);
    const full = buildShipDetailHtml(ship, [], [], [], { baseUrl: BASE_URL, defaultImage: '' });
    assert.ok(full.includes(block[0]));
    assert.equal(schema(full, 'WebPage').description, afterWebPage.description);
    if (HELD.has(slug)) {
      assert.doesNotMatch(full, /<h2>Overview<\/h2>|Legacy test description/);
      const legacy = buildShipDetailHtml({ ...ship, editorialOverview: undefined }, [], [], [], {
        baseUrl: BASE_URL,
        defaultImage: '',
      });
      assert.doesNotMatch(legacy, /<h2>(Overview|Onboard planning)<\/h2>|Legacy test description/);
    }
  });
}

test('wrong ship copy, unexpected placement and missing reviewed copy fail closed', () => {
  const slug = 'carnival-breeze';
  const before = baseline(`ships/${slug}/index.html`);
  assert.throws(() => regenerateShipEditorial(before, slug, overrides['carnival-dream']), /Invalid editorial overview/);
  assert.throws(() => regenerateShipEditorial(before.replace('<h2>Key facts', '<h2>Facts'), slug, overrides[slug]),
    /Unexpected published ship layout/);
  assert.throws(() => regenerateShipEditorial(before, slug, {}), /No reviewed editorial overview/);
  const noindex = before.replace('<head>', '<head><meta name="robots" content="noindex">');
  assert.throws(() => regenerateShipEditorial(noindex, slug, overrides[slug]), /not eligible/);
});
