'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  addSitemapUrls,
  dropSitemapUrls,
  listPages,
} = require('../../scripts/apply-publish-gate');
const { evaluatePublishGate } = require('../../scripts/lib/publishGate');
const { replaceRobotsMeta } = require('../../scripts/lib/adsenseIndexability');
const {
  hasEligibleRestoreEntry,
  isRestoreApplyEnabled,
  loadOct27AuditClassMap,
} = require('../../scripts/lib/publishGateIndexRestoreManifest');
const {
  buildRestoreContext,
  canRestorePageToIndex,
} = require('../../scripts/lib/publishGateRestoreEligibility');
const {
  STAGE43_HARD_EXCLUDE_HISTORICAL,
} = require('../../scripts/lib/bulkPortPublication/stage43PublishedBaseline');
const {
  assertHistoricalPolicyPublicationGate,
} = require('../../scripts/lib/bulkPortPublication/historicalPolicyPublicationGate');

const root = fs.realpathSync(path.join(__dirname, '../..'));
const reviewSlugs = ['halifax-ns-canada', 'helsinki-finland'];
const noindex = '<meta name="robots" content="noindex, follow">';
const index = '<meta name="robots" content="index, follow">';

assert.equal(process.env.GITHUB_EVENT_NAME, 'pull_request', 'GR-05 is a PR artifact only');
assert.ok(!isRestoreApplyEnabled(), 'Production index restore apply must be disabled');
const site = path.join(root, '_site');
assert.equal(fs.realpathSync(site), site, 'Expected a separate Jekyll output directory');

const manifest = JSON.parse(fs.readFileSync(
  path.join(root, 'qa-evidence/gr-05-index-pilot/restore-manifest.json'), 'utf8',
));
assert.equal(manifest.approvedAt, null);
assert.equal(manifest.approvedBy, null);
assert.deepEqual(manifest.entries.map(({ slug }) => slug).sort(), reviewSlugs);

const ctx = buildRestoreContext(root);
assert.equal(ctx.manifest, null, 'Expected no production restore manifest');
assertHistoricalPolicyPublicationGate(root);
const auditClasses = loadOct27AuditClassMap(root);
const pages = [...listPages(site, 'port'), ...listPages(site, 'ship')];
const issuesByFile = new Map(evaluatePublishGate(pages).map(({ file, issues }) => [file, issues]));
const sitemapFile = path.join(site, 'sitemap.xml');
const sitemap = fs.readFileSync(sitemapFile, 'utf8');
assert.equal(sitemap, fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8'));
const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
assert.equal(urls.length, 169);
assert.equal(new Set(urls).size, 169);

const patches = manifest.entries.map(({ kind, slug, auditClass, lastmod }) => {
  assert.equal(kind, 'port');
  assert.equal(auditClass, 'IMPROVE');
  assert.equal(auditClasses.get(`port:${slug}`), auditClass);
  assert.ok(hasEligibleRestoreEntry(kind, slug, manifest), slug);
  assert.match(lastmod, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(lastmod).toISOString().slice(0, 10), lastmod);
  assert.ok(!STAGE43_HARD_EXCLUDE_HISTORICAL.has(slug), slug);

  const page = pages.find((candidate) => candidate.kind === kind && candidate.slug === slug);
  assert.ok(page, `Missing ${slug}`);
  const guide = Object.values(ctx.guidesById).find(
    ({ researchImport }) => researchImport?.landing_slug === slug,
  );
  assert.ok(guide && guide.researchImport.owner_indexing_authorized !== false, slug);
  assert.equal(page.html, fs.readFileSync(path.join(root, 'ports', slug, 'index.html'), 'utf8'));
  const gateIssues = issuesByFile.get(page.file);
  assert.deepEqual(gateIssues, [], slug);
  assert.ok(canRestorePageToIndex(page, { ...ctx, gateIssues, html: page.html }), slug);

  const url = `https://seadays.app/ports/${slug}/`;
  assert.ok(!urls.includes(url), url);
  assert.ok(page.html.includes(`<link rel="canonical" href="${url}">`), slug);
  assert.equal(page.html.split(noindex).length, 2, slug);
  const html = replaceRobotsMeta(page.html, 'index, follow');
  assert.equal(html, page.html.replace(noindex, index), slug);
  assert.equal(replaceRobotsMeta(html, 'noindex, follow'), page.html, slug);
  return { file: page.file, html, url, lastmod };
});

const reviewSitemap = addSitemapUrls(sitemap, patches);
const added = new Set(patches.map(({ url }) => url));
const reviewUrls = [...reviewSitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
assert.deepEqual(reviewUrls, [...urls, ...added]);
assert.equal(reviewUrls.length, 171);
assert.equal(dropSitemapUrls(reviewSitemap, added), sitemap);

for (const { file, html } of patches) fs.writeFileSync(file, html);
fs.writeFileSync(sitemapFile, reviewSitemap);
console.log('[gr-05] Review artifact only. Two IMPROVE guides, sitemap 169 → 171. Two-URL rollback verified.');
for (const { url, lastmod } of patches) console.log(`[gr-05] ${url} lastmod=${lastmod}`);
