#!/usr/bin/env node
'use strict';

/**
 * Build data/catalog-index-allowlist.json from on-disk catalogue HTML robots meta.
 * Index cohort = meta robots "index, follow" (standard spacing).
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const outFile = path.join(root, 'data/catalog-index-allowlist.json');

const ROBOTS_INDEX_RE = /<meta\s+name=["']robots["']\s+content=["']index,\s*follow["']/i;

function collectIndexedSlugs(dirName) {
  const dir = path.join(root, dirName);
  const slugs = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const htmlPath = path.join(dir, ent.name, 'index.html');
    if (!fs.existsSync(htmlPath)) continue;
    const html = fs.readFileSync(htmlPath, 'utf8');
    if (ROBOTS_INDEX_RE.test(html)) slugs.push(ent.name);
  }
  slugs.sort();
  return slugs;
}

function sitemapLocPaths() {
  const xml = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  return new Set(
    [...xml.matchAll(/<loc>https:\/\/seadays\.app\/([^<]+)<\/loc>/g)].map((m) => {
      const p = m[1].replace(/\/$/, '');
      return `/${p}/`;
    })
  );
}

const ships = collectIndexedSlugs('ships');
const ports = collectIndexedSlugs('ports');
const locs = sitemapLocPaths();
const missingFromSitemap = [];
for (const s of ships) {
  if (!locs.has(`/ships/${s}/`)) missingFromSitemap.push(`ships/${s}`);
}
for (const p of ports) {
  if (!locs.has(`/ports/${p}/`)) missingFromSitemap.push(`ports/${p}`);
}
if (missingFromSitemap.length) {
  console.error('[buildCatalogIndexAllowlist] indexed on disk but not in sitemap.xml:', missingFromSitemap.join(', '));
  process.exit(1);
}

let gitHead = null;
try {
  gitHead = execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8' }).trim();
} catch {
  gitHead = null;
}

const payload = {
  version: 1,
  generatedAt: new Date().toISOString(),
  source: 'on-disk catalogue index.html robots meta (index, follow)',
  gitHeadAtGeneration: gitHead,
  ships,
  ports,
};

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify(payload, null, 2)}\n`);
console.log('[buildCatalogIndexAllowlist] wrote', outFile, `(${ships.length} ships, ${ports.length} ports)`);