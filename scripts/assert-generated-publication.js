'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { assertDirectoryCoverage } = require('./lib/blogDirectory');
const { assertFinalBlogRecommendations } = require('./lib/blogRecommendations');
const { extractArticleBodyFromPage, reviewedArticleBodyText } = require('./lib/blogProductionHygiene');
const { loadRecordedOwnerPortPhoto, resolveOwnerApprovedPortPhotoUrl, loadDestinationOwnerCandidatesBySlug } = require('./lib/portsDirectoryImageResolve');
const { createCatalogueEditorialGuard } = require('./lib/generatedCatalogueEditorial');
const { filterSitemapXml, isNoindexHtml, isSitemapEligible } = require('./lib/sitemapIndexability');
const { assertHistoricalPolicyPublicationGate } = require('./lib/bulkPortPublication/historicalPolicyPublicationGate');
const { assertPagesPassengerEditorialPePolicy } = require('./lib/bulkPortPublication/batch03OchoRiosReleaseBinding');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const readJson = file => JSON.parse(read(file));

function assertReviewedBody(page, source, slug) {
  assert.equal(extractArticleBodyFromPage(page)?.body.trim(), source.trim(), 'Reviewed blog body: ' + slug);
}

// Published, uncontaminated overrides can retain their previously reviewed text projection.
function legacyReviewedArticleBodyText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 5000)
    .trim();
}

function assertReviewedArticle(page, source, slug, record) {
  assertReviewedBody(page, source, slug);
  const articles = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(match => JSON.parse(match[1])).filter(data => data['@type'] === 'Article');
  assert.equal(articles.length, 1, 'Article JSON-LD: ' + slug);
  const [article] = articles;
  assert.equal(article.headline, record.title, 'Reviewed headline: ' + slug);
  assert.equal(article.description, record.description, 'Reviewed description: ' + slug);
  assert.equal(article.dateModified, record.dateModified, 'Reviewed modification date: ' + slug);
  assert.ok(
    article.articleBody === reviewedArticleBodyText(source) || article.articleBody === legacyReviewedArticleBodyText(source),
    'Structured article body: ' + slug
  );
}

function assertIndexCard(page, slug, record) {
  const expected = record.indexCard || { title: record.title, excerpt: record.description };
  const cards = [...page.matchAll(/<a\b([^>]*?)>([\s\S]*?)<\/a>/g)].filter(([, attrs]) =>
    attrs.includes('class="article-card"') && attrs.includes('href="https://seadays.app/blog/' + slug + '/"'));
  assert.ok(cards.length, 'Missing blog index card: ' + slug);
  const escape = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  for (const [, , card] of cards) {
    for (const field of ['title', 'excerpt']) {
      const match = card.match(new RegExp('class="article-card-' + field + '">([^<]*)<'));
      assert.equal(match?.[1].trim(), escape(expected[field]), 'Blog index ' + field + ': ' + slug);
    }
  }
}

function assertReading(page, slugs, port) {
  const block = page.match(/<section\b[^>]*\bid="more-reading"[^>]*>([\s\S]*?)<\/section>/);
  assert.ok(block, 'Missing related reading: ' + port);
  const links = [...block[1].matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(links, slugs.map(slug => '/blog/' + slug + '/'), 'Related reading: ' + port);
}

function assertCountryImages(page, countries) {
  const match = page.match(/<script type="application\/json" id="portsDirectoryCountryImages">(.*?)<\/script>/s);
  assert.ok(match, 'Missing country image bindings');
  const actual = JSON.parse(match[1]);
  for (const [country, source] of Object.entries(countries)) {
    assert.equal(actual[country]?.url, source.url, 'Country image: ' + country);
    if (source.sourcePortSlug) assert.equal(actual[country].sourcePortSlug, source.sourcePortSlug, country);
    if (source.attributionRequired) {
      for (const field of ['attributionRequired', 'photographer', 'licenseTerms', 'licenseUrl', 'sourcePageUrl']) {
        assert.equal(actual[country][field], source[field], country + ' ' + field);
      }
    }
  }
}

function assertDirectoryTiles(page) {
  const candidates = loadDestinationOwnerCandidatesBySlug(root);
  const cards = [...page.matchAll(/<a\b[^>]*data-item="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
  assert.ok(cards.length, 'Missing destination cards');
  for (const [, slug, card] of cards) {
    const owner = loadRecordedOwnerPortPhoto(slug, root);
    const expected = owner ? resolveOwnerApprovedPortPhotoUrl(slug, owner, root) : candidates[slug];
    if (expected) {
      const image = card.match(/<img\b[^>]*\bsrc="([^"]+)"/);
      assert.equal(image?.[1], expected, 'Directory tile photo: ' + slug);
    } else if (owner) {
      assert.match(card, /directory-card-media--neutral/, 'Held photo: ' + slug);
    }
  }
}

function assertDisclosure(page, file) {
  assert.doesNotMatch(page, /googletagmanager|__SEADAYS_GOOGLE_CMP|adsbygoogle|fundingchoices|seadays-(?:analytics|download|ads|google-cmp)\.js|gtag\s*\(/i, file);
}

function assertGeneratedPublication() {
  assertFinalBlogRecommendations(root);
  const meta = readJson('data/blog-body-overrides/meta.json');
  const index = read('blog/index.html');
  for (const [slug, record] of Object.entries(meta)) {
    if (!record.finalBody) continue;
    assertIndexCard(index, slug, record);
    assertReviewedArticle(read('blog/' + slug + '/index.html'), read('data/blog-body-overrides/' + slug + '.html'), slug, record);
  }
  for (const [port, slugs] of Object.entries(readJson('data/reviewed-port-reading.json'))) {
    assertReading(read('ports/' + port + '/index.html'), slugs, port);
    for (const slug of slugs) assert.ok(isSitemapEligible(root, 'https://seadays.app/blog/' + slug + '/'), slug);
  }
  const directory = read('ports/index.html');
  assertDirectoryTiles(directory);
  assertCountryImages(directory, readJson('data/ports-directory-country-images.json').countries);
  for (const file of ['privacy.html', 'cookies.html']) assertDisclosure(read(file), file);
  const sitemap = read('sitemap.xml');
  assertDirectoryCoverage(index, sitemap);
  assert.match(sitemap, /<urlset\b[^>]*>[\s\S]*?<url>[\s\S]*?<loc>[^<]+<\/loc>[\s\S]*?<\/url>[\s\S]*?<\/urlset>/);
  assert.deepEqual(filterSitemapXml(root, sitemap).dropped, [], 'Ineligible URL in sitemap');
  delete process.env.SEADAYS_STAGE89_BODO_CANDIDATE;
  delete process.env.SEADAYS_PUBLICATION_BATCH_01_CANDIDATE;
  assertHistoricalPolicyPublicationGate(root);
  assertPagesPassengerEditorialPePolicy(root);
}

// A generator can change robots and remove the same URL in one commit.
// Catalogue retirement must first be reviewed in the source allowlist.
function assertSitemapTransition(before, after, eligible, catalogue = readJson('data/catalog-index-allowlist.json')) {
  const urls = xml => new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]));
  const next = urls(after);
  const protectedUrls = new Set(['ports', 'ships'].flatMap(kind =>
    catalogue[kind].map(slug => 'https://seadays.app/' + kind + '/' + slug + '/')));
  for (const url of urls(before)) {
    if (next.has(url)) continue;
    assert.ok(!protectedUrls.has(url), 'Allowlisted catalogue URL removed from sitemap: ' + url);
    assert.ok(!eligible(url), 'Eligible URL removed from sitemap: ' + url);
  }
}

// The working directory is the Git checkout. Files under root are the exact
// candidate tree exported by ci-safe-push-generated.sh, including after rebase.
function assertChangedOutput(base) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const changed = git('diff', '--name-only', '--no-renames', '-z', base, 'HEAD').split('\0').filter(Boolean);
  for (const file of changed) {
    assert.match(file, /^(?:(?:blog|ports|ships)\/|(?:sitemap\.xml|index\.html)$)/, 'Unexpected generated path: ' + file);
  }
  if (changed.includes('sitemap.xml')) {
    assertSitemapTransition(git('show', base + ':sitemap.xml'), read('sitemap.xml'), url => isSitemapEligible(root, url));
  }
  const existing = new Set(git('ls-tree', '-r', '-z', '--name-only', base, '--', 'blog', 'ports', 'ships').split('\0'));
  const checkEditorial = createCatalogueEditorialGuard(
    readJson('data/public-port-guides.json').byAppPortId,
    readJson('data/public-port-terminals.json').byPortId,
    readJson('data/landing-cruise-content-overrides.json').ships
  );
  for (const file of changed.filter(file => file.endsWith('.html'))) {
    const before = existing.has(file) ? git('show', base + ':' + file) : '';
    const after = fs.existsSync(path.join(root, file)) ? read(file) : '';
    checkEditorial(file, before, after);
    if (isNoindexHtml(before)) assert.ok(isNoindexHtml(after), 'Publication hold: ' + file);
    const slots = page => (page.match(/data-ad-slot="4330928521"/g) || []).length;
    if (slots(before)) assert.equal(slots(after), slots(before), 'Ad placement: ' + file);
  }
}

if (require.main === module) {
  assertGeneratedPublication();
  if (process.argv[2]) assertChangedOutput(process.argv[2]);
  console.log('Generated publication checks passed');
}
module.exports = { assertReviewedArticle, assertReviewedBody, assertIndexCard, assertDirectoryTiles, assertSitemapTransition, assertReading, assertCountryImages, assertDisclosure, assertGeneratedPublication };
