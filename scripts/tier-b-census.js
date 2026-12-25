#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { parse } = require('node-html-parser');
const { loadCatalogIndexAllowlist } = require('./lib/catalogRobots');
const { getAliasRedirectTarget, isPortSplitSlug } = require('./lib/portSeoRedirects');
const { isNoindexHtml, isRedirectStubHtml } = require('./lib/sitemapIndexability');

const root = path.join(__dirname, '..');

const EXCLUDE_SLUGS = new Set([
  'index',
]);

function visibleWordCount(rootNode) {
  const body = rootNode.querySelector('body') || rootNode;
  const clone = parse(body.toString());
  for (const tag of ['script', 'style', 'noscript', 'svg']) {
    clone.querySelectorAll(tag).forEach((n) => n.remove());
  }
  const text = clone.text.replace(/\s+/g, ' ').trim();
  return text ? text.split(/\s+/).length : 0;
}

function audit(kind, slug) {
  const file = path.join(root, kind, slug, 'index.html');
  if (!fs.existsSync(file)) return null;
  const html = fs.readFileSync(file, 'utf8');
  if (isRedirectStubHtml(html)) return null;
  if (!isNoindexHtml(html)) return null;
  const doc = parse(html);
  return {
    kind,
    slug,
    words: visibleWordCount(doc),
    file,
  };
}

function listSlugs(kind) {
  const dir = path.join(root, kind);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((slug) => slug && !EXCLUDE_SLUGS.has(slug));
}

const allow = loadCatalogIndexAllowlist();
const rows = [];

for (const slug of listSlugs('ships')) {
  if (allow.ships.has(slug)) continue;
  const row = audit('ships', slug);
  if (row) rows.push(row);
}

for (const slug of listSlugs('ports')) {
  if (allow.ports.has(slug)) continue;
  if (getAliasRedirectTarget(slug)) continue;
  if (isPortSplitSlug(slug)) continue;
  const row = audit('ports', slug);
  if (row) rows.push(row);
}

rows.sort((a, b) => b.words - a.words || a.slug.localeCompare(b.slug));

const out = {
  generatedAt: new Date().toISOString(),
  baselineSitemapLocs: (fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8').match(/<loc>/g) || []).length,
  totalNoindexCatalogue: rows.length,
  ranked: rows.map((r) => ({
    kind: r.kind,
    slug: r.slug,
    words: r.words,
    gapTo800: 800 - r.words,
  })),
};

console.log(JSON.stringify(out, null, 2));