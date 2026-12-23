'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { mergePublishedPortHtmlPreservation: merge } = require('../../scripts/lib/publishedPortHtmlPreserve');
const { resolveGenerationPlan } = require('../../scripts/lib/ciClassifyGeneration');
const { evaluatePushReleaseGuard } = require('../../scripts/lib/ciGenerationReleaseGuard');
const site = process.env.SEADAYS_BROWSER_TEST_SITE || '.';
const paths = ['galveston-tx', 'miami-fl', 'port-canaveral-fl'].map(id =>
  'ports/' + id + '-united-states/index.html');

test('only the exact committed editorial release suppresses regeneration', () => {
  const files = ['.github/ci-generation-release-guard.json', ...paths,
    'scripts/lib/publishedPortHtmlPreserve.js', '.github/scripts/test-reviewed-ports.js', '.github/scripts/test-directory-discovery.js'];
  const guard = require('../ci-generation-release-guard.json');
  // The profile rotates with later releases. Keep testing its exact-path contract.
  const current = guard.profile === 'reviewed-us-port-guides' ? files : guard.exactPaths;
  assert.equal(evaluatePushReleaseGuard(current).action, 'suppress');
  assert.equal(resolveGenerationPlan({ changedFiles: current }).skip, true);
  for (const required of current) {
    assert.equal(evaluatePushReleaseGuard(current.filter(file => file !== required)), null, required);
  }
  // The guard compares sets. Repeating an approved homepage path adds no new file.
  const extra = current.includes('index.html') ? 'unexpected-release-file.html' : 'index.html';
  assert.ok(!current.includes(extra));
  assert.equal(evaluatePushReleaseGuard([...current, extra]), null);
  assert.equal(evaluatePushReleaseGuard([...current, current[0]]).action, 'suppress');
  assert.throws(() => resolveGenerationPlan({ changedFiles: [...files, 'index.html'] }), /unexpected paths/);
});

for (const path of paths) {
  const reviewed = fs.readFileSync(site + '/' + path, 'utf8');
  const reordered = reviewed.replace('<aside data-research aria-label="Research sources"',
    '<aside aria-label="Research sources" data-research');
  test(path + ' preserves reordered sources and fails on missing or stale copy', () => {
    assert.notEqual(reordered, reviewed);
    assert.equal(merge(reviewed, reordered), reordered);
    for (const bad of [reordered.replace('Sources checked', 'Outdated'),
      reviewed.replace('data-research', 'data-missing'),
      reviewed.replace('pg-lead-guide">', 'pg-lead-guide">Unreviewed '),
      reviewed.replace('<aside data-research', '<aside data-research></aside><aside data-research')]) {
      assert.throws(() => merge(reviewed, bad), /Review changed/);
      assert.throws(() => merge(bad, reviewed), /Review changed/);
    }
  });
  test(path + ' retains generator changes outside reviewed sections', () => {
    const next = reviewed.replace('<h1>', '<h1 lang="en">');
    assert.notEqual(next, reviewed);
    assert.equal(merge(next, reviewed), next);
  });
}

test('Miami refreshes coordinates without authorizing changed terminal identities', () => {
  const reviewed = fs.readFileSync(site + '/' + paths[1], 'utf8');
  const updated = reviewed.replace(/"lat":([0-9.]+)/, (_, lat) => '"lat":' + (Number(lat) + 0.000001).toFixed(6));
  assert.notEqual(updated, reviewed);
  assert.equal(merge(updated, reviewed), updated);
  assert.equal(merge(updated, updated), updated);
  assert.throws(() => merge(updated.replace('portmiami-terminal-d', 'different-terminal'), reviewed), /Review changed/);
});

test('Venice gateway regenerates with both distinct destinations and no combined listing', () => {
  const { buildPortSplitHtml } = require('../../scripts/lib/portSeoRedirects');
  const { injectAnalyticsHead } = require('../../scripts/lib/analyticsSnippet');
  const slug = 'venice-ravenna-trieste-italy';
  const file = 'ports/' + slug + '/index.html';
  const html = fs.readFileSync(site + '/' + file, 'utf8');
  assert.equal(injectAnalyticsHead(buildPortSplitHtml(slug, process.cwd()), file), fs.readFileSync(file, 'utf8'));
  assert.match(html, /<meta name="robots" content="noindex,follow">/);
  assert.match(html, /<meta name="viewport"/);
  assert.doesNotMatch(html, /application\/ld\+json/);
  for (const city of ['ravenna', 'trieste']) {
    const route = '/ports/' + city + '-italy/';
    assert.ok(html.includes('href="' + route + '"'));
    assert.ok(fs.existsSync(site + route + 'index.html'));
  }
});
