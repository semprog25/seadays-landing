#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { evaluatePublishGate } = require('./lib/publishGate');
const { replaceRobotsMeta } = require('./lib/adsenseIndexability');
const { isPortSeoRedirectSlug } = require('./lib/portSeoRedirects');
const {
  isRestoreApplyEnabled,
  loadOct27AuditClassMap,
  restoreEntryLastmod,
} = require('./lib/publishGateIndexRestoreManifest');
const { isNoindexHtml } = require('./lib/sitemapIndexability');
const { buildRestoreContext, mayRestorePageToIndex } = require('./lib/publishGateRestoreEligibility');
const { assertHistoricalPolicyPublicationGate } = require('./lib/bulkPortPublication/historicalPolicyPublicationGate');

const BASE = 'https://seadays.app';

function listPages(repoRoot, kind) {
  const dir = path.join(repoRoot, kind === 'ship' ? 'ships' : 'ports');
  const pages = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const file = path.join(dir, ent.name, 'index.html');
    if (!fs.existsSync(file)) continue;
    pages.push({
      file,
      slug: ent.name,
      kind,
      html: fs.readFileSync(file, 'utf8'),
    });
  }
  return pages;
}

function isNoindex(html) {
  return /<meta\s+name=["']robots["']\s+content=["'][^"']*noindex/i.test(String(html || '').slice(0, 4000));
}

function dropSitemapUrls(xml, urls) {
  if (!urls.size) return xml;
  return xml.replace(/[ \t]*<url>[\s\S]*?<\/url>\r?\n?/g, (block) => {
    const loc = block.match(/<loc>([^<]+)<\/loc>/);
    if (loc && urls.has(loc[1])) return '';
    return block;
  });
}

function addSitemapUrls(xml, urls) {
  if (!urls.length) return xml;
  const present = new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
  const lines = [];
  for (const { url, lastmod = '2026-10-17' } of urls) {
    if (present.has(url)) continue;
    lines.push(
      `  <url><loc>${url}</loc><lastmod>${lastmod}</lastmod><changefreq>monthly</changefreq><priority>0.65</priority></url>`
    );
  }
  if (!lines.length) return xml;
  return xml.replace('</urlset>', `${lines.join('\n')}\n</urlset>`);
}

function pageUrl({ kind, slug }) {
  return `${BASE}/${kind === 'ship' ? 'ships' : 'ports'}/${slug}/`;
}

function restoreApprovedPages(repoRoot, ctx, pages, byFile) {
  assert.ok(ctx.manifest?.entries.length, 'Explicit apply requires a signed, nonempty restore manifest');
  const pagesByKey = new Map(pages.map((page) => [`${page.kind}:${page.slug}`, page]));
  const auditClasses = loadOct27AuditClassMap(repoRoot);
  const seen = new Set();

  // Validate the entire manifest before touching any outputs.
  const restores = ctx.manifest.entries.map((entry) => {
    const key = `${entry?.kind}:${entry?.slug}`;
    assert.ok(!seen.has(key), `Duplicate restore entry ${key}`);
    seen.add(key);
    const page = pagesByKey.get(key);
    assert.ok(page && auditClasses.get(key) === entry.auditClass, `Invalid restore entry ${key}`);
    const gateIssues = byFile.get(page.file)?.issues || ['missing'];
    const eligible = mayRestorePageToIndex(page, { ...ctx, gateIssues, html: page.html });
    assert.ok(eligible, `Ineligible restore entry ${key}${gateIssues.length ? `: ${gateIssues.join(', ')}` : ''}`);

    const url = pageUrl(page);
    const [head] = page.html.split(/<\/head>/i, 1);
    const canonicals = [...head.matchAll(/<link rel="canonical" href="([^"]+)">/gi)];
    assert.deepEqual(canonicals.map((match) => match[1]), [url], `Expected self-canonical for ${key}`);
    const robots = [...head.matchAll(/<meta name="robots" content="([^"]+)">/gi)];
    assert.equal(robots.length, 1, `Expected one robots directive for ${key}`);
    assert.match(robots[0][1], /^(noindex|index),\s*follow$/i, `Unexpected robots directive for ${key}`);
    const html = replaceRobotsMeta(page.html, 'index, follow');
    assert.ok(!isNoindexHtml(html), `Conflicting noindex for ${key}`);

    const lastmod = restoreEntryLastmod(entry);
    assert.ok(entry.lastmod === undefined || lastmod, `Invalid lastmod for ${key}`);
    return { page, html, url, lastmod: lastmod || undefined };
  });

  const sitemapPath = path.join(repoRoot, 'sitemap.xml');
  const before = fs.readFileSync(sitemapPath, 'utf8');
  assert.match(before, /<\/urlset>\s*$/, 'Missing sitemap URL set');
  const existingUrls = [...before.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.equal(new Set(existingUrls).size, existingUrls.length, 'Duplicate URL in existing sitemap');
  const after = addSitemapUrls(before, restores);
  const expectedUrls = new Set([...existingUrls, ...restores.map(({ url }) => url)]);
  const actualUrls = [...after.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.equal(actualUrls.length, expectedUrls.size, 'Unexpected restore sitemap count');
  assert.deepEqual(new Set(actualUrls), expectedUrls, 'Unexpected restore sitemap URLs');

  for (const { page, html } of restores) {
    if (html !== page.html) fs.writeFileSync(page.file, html, 'utf8');
  }
  if (after !== before) fs.writeFileSync(sitemapPath, after, 'utf8');
  console.log(`[publish-gate] approved restore entries=${restores.length} sitemap=${actualUrls.length}`);
  for (const { url } of restores) console.log(`[publish-gate] approved ${url}`);
}

function main() {
  const repoRoot = path.join(__dirname, '..');
  const { isBannerOnlyPortsRegenScope } = require('./lib/portsRegenScope');
  const preserveSitemap = isBannerOnlyPortsRegenScope();
  if (preserveSitemap) {
    console.log('[publish-gate] banner-only ports scope: preserving sitemap.xml');
  }
  assertHistoricalPolicyPublicationGate(repoRoot);
  const ctx = buildRestoreContext(repoRoot);
  const pages = [...listPages(repoRoot, 'port'), ...listPages(repoRoot, 'ship')];
  const results = evaluatePublishGate(pages);
  const byFile = new Map(results.map((row) => [row.file, row]));
  if (isRestoreApplyEnabled()) {
    assert.ok(!preserveSitemap, 'Cannot apply an index restore in banner-only scope');
    return restoreApprovedPages(repoRoot, ctx, pages, byFile);
  }

  const drop = new Set();
  let downgraded = 0;
  let failing = 0;

  for (const page of pages) {
    const row = byFile.get(page.file);
    const gateIssues = row ? row.issues : ['missing'];
    const fail = gateIssues.length > 0;
    if (fail) failing += 1;
    let html = page.html;
    const refresh = /http-equiv=["']refresh/i.test(html.slice(0, 2500));
    if (fail && !isNoindex(html)) {
      html = replaceRobotsMeta(html, 'noindex, follow');
      fs.writeFileSync(page.file, html, 'utf8');
      downgraded += 1;
    }
    if (isNoindex(html) || refresh) {
      drop.add(pageUrl(page));
    }
  }

  if (!preserveSitemap) {
    const sitemapPath = path.join(repoRoot, 'sitemap.xml');
    const before = fs.readFileSync(sitemapPath, 'utf8');
    const after = dropSitemapUrls(before, drop);
    if (after !== before) fs.writeFileSync(sitemapPath, after, 'utf8');
    const locs = (after.match(/<loc>/g) || []).length;
    console.log(
      `[publish-gate] pages=${pages.length} failing=${failing} downgraded=${downgraded} restored=0 sitemap=${locs} droppedCandidates=${drop.size}`
    );
  } else {
    console.log(
      `[publish-gate] pages=${pages.length} failing=${failing} downgraded=${downgraded} restored=0 sitemap=unchanged droppedCandidates=${drop.size}`
    );
  }
}

if (require.main === module) main();

module.exports = { dropSitemapUrls };
