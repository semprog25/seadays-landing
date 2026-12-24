#!/usr/bin/env node
'use strict';

const assert = require('assert');
const path = require('path');
const { loadReleaseGuard, evaluatePushReleaseGuard, samePathSet } = require('./lib/ciGenerationReleaseGuard');
const { classifyChangedFiles, resolveGenerationPlan } = require('./lib/ciClassifyGeneration');

const REPO = path.join(__dirname, '..');

const RELEASE_EXACT_PATHS = [
  '.github/ci-generation-release-guard.json',
  '.github/scripts/test-blog-structured-text.js',
  '.github/scripts/test-port-day-planner.js',
  'data/landing-cruise-content-overrides.json',
  'data/reports/fact-cache/ship-celebrity-solstice.json',
  'package.json',
  'scripts/lib/appCruiseDataset.js',
  'scripts/lib/landingCruiseContentOverrides.js',
  'scripts/lib/seoShipPortPages.js',
  'scripts/lib/shipPassengerTips.json',
  'scripts/test-celebrity-solstice-recovery.js',
  'scripts/test-celebrity-solstice-release-guard.js',
  'scripts/test-ci-classify-generation.js',
  'scripts/test-ci-generation-release-guard.js',
  'ships/celebrity-solstice/index.html',
  'sitemap.xml',
].sort();

// These snapshot assertions apply only to this particular release.
const ROOT = REPO;
const { execFileSync } = require('node:child_process');
const read = (rel) => require('node:fs').readFileSync(path.join(ROOT, rel), 'utf8');
const URL = 'https://seadays.app/ships/celebrity-solstice/';
const SITEMAP_BASE_REF = '44909abe6c81944227ac21e84cf2803300371367';
const file = 'ships/celebrity-solstice/index.html';
const original = execFileSync('git', ['show', `${SITEMAP_BASE_REF}:${file}`], { cwd: ROOT, encoding: 'utf8' });
const candidate = read(file);
assert.match(original, /<meta name="robots" content="noindex, follow">/);
assert.match(original, /<h2>Overview<\/h2>/);
for (const pattern of [
  /<figure class="seo-hero">[\s\S]*?<\/figure>/g,
  /<section class="seadays-contextual-cta"[\s\S]*?<\/section>/g,
  /<link rel="canonical"[^>]+>/g,
]) {
  const prior = original.match(pattern);
  assert.equal(prior?.length, 1, String(pattern));
  assert.deepEqual(candidate.match(pattern), prior);
}
const { regenerateShipEditorial } = require('./regenerate-ship-editorial');
const slug = 'celebrity-solstice';
const override = require('../data/landing-cruise-content-overrides.json').ships[slug];
assert.throws(() => regenerateShipEditorial(original, slug, override), /not eligible/);
assert.equal(regenerateShipEditorial(candidate, slug, override), candidate);
const overview = candidate.match(/<h2>Overview<\/h2><article class="seo-body">([\s\S]*?)<\/article>/);
assert.ok(overview);
assert.deepEqual([...overview[1].matchAll(/<p>(.*?)<\/p>/g)].map(m => m[1]), override.editorialOverview);
const page = [...candidate.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
  .map(m => JSON.parse(m[1])).find(x => x['@type'] === 'WebPage');
assert.equal(page.description, override.editorialOverview.join(' '));
assert.equal(page.url, URL);
assert.deepEqual(page.about, { '@type': 'Thing', name: 'Celebrity Solstice', url: URL });
const subject = JSON.stringify(page.about);
for (const changed of [
  candidate.replace(subject, JSON.stringify({ ...page.about, name: 'Another ship' })),
  candidate.replace(subject, JSON.stringify({ ...page.about, url: URL + 'wrong/' })),
  candidate.replace('<dd>Celebrity Cruises</dd>', '<dd>Another operator</dd>'),
  candidate.replace('<dt>Cruise line</dt>', '<dt>Other</dt>'),
]) {
  assert.notEqual(changed, candidate);
  assert.throws(() => regenerateShipEditorial(changed, slug, override), /layout or identity/);
}
const sitemapBefore = execFileSync('git', ['show', `${SITEMAP_BASE_REF}:sitemap.xml`], { cwd: ROOT, encoding: 'utf8' });
const urlsBefore = [...sitemapBefore.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const sitemapAfter = read('sitemap.xml');
const urlsAfter = [...sitemapAfter.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const restoredPort = 'https://seadays.app/ports/molde-norway/';
assert.equal(urlsAfter.filter((u) => u === restoredPort).length, 1);
const haugesund = 'https://seadays.app/ports/haugesund-norway/';
assert.equal(urlsAfter.filter((u) => u === haugesund).length, 1);
assert.deepEqual(urlsAfter, [...urlsBefore, URL, restoredPort, haugesund]);
assert.equal(urlsAfter.filter((u) => u === URL).length, 1);
for (const url of urlsBefore) {
  assert.ok(urlsAfter.includes(url), `prior sitemap URL must survive: ${url}`);
}
const INAUGURAL_SLUGS = [
  'carnival-festivale',
  'norwegian-aura',
  'margaritaville-at-sea-beachcomber',
  'seven-seas-prestige',
];
for (const inaugural of INAUGURAL_SLUGS) {
  const baseHtml = execFileSync('git', ['show', `${SITEMAP_BASE_REF}:ships/${inaugural}/index.html`], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  const currentHtml = read(`ships/${inaugural}/index.html`);
  assert.equal(currentHtml, baseHtml, `${inaugural} inaugural guide must be byte-identical to origin/main`);
}

function main() {
  const guard = loadReleaseGuard(REPO);
  assert.strictEqual(guard.profile, 'celebrity-solstice-recovery-20261224');
  const manifest = guard.exactPaths.slice().sort();
  assert.strictEqual(manifest.length, RELEASE_EXACT_PATHS.length);
  assert.deepStrictEqual(manifest, RELEASE_EXACT_PATHS);

  const verdict = evaluatePushReleaseGuard(manifest, { repoRoot: REPO });
  assert.strictEqual(verdict.action, 'suppress');
  assert.match(verdict.reason, /exact-path-match/);

  const plan = resolveGenerationPlan({ eventName: 'push', changedFiles: manifest });
  assert.strictEqual(plan.skip, true);
  assert.strictEqual(plan.channel, 'skip');

  const partial = manifest.filter((p) => p !== 'sitemap.xml');
  const cataloguePlan = classifyChangedFiles(partial);
  assert.strictEqual(cataloguePlan.channel, 'catalogue', 'guard is required when catalogue paths change');

  assert.ok(
    samePathSet(manifest, guard.exactPaths),
    'manifest must match committed guard exactPaths exactly',
  );

  console.log('test-celebrity-solstice-release-guard: PASS', { exactPaths: manifest.length });
}

main();
