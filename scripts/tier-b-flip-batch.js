#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { readAllowlistFile } = require('./lib/catalogRobots');

const ROOT = path.join(__dirname, '..');

function addPortsToAllowlist(slugs) {
  const file = path.join(ROOT, 'data/catalog-index-allowlist.json');
  const data = readAllowlistFile();
  const ports = new Set((data.ports || []).map((s) => String(s).trim().toLowerCase()));
  for (const slug of slugs) ports.add(String(slug).trim().toLowerCase());
  data.ports = [...ports].sort();
  data.generatedAt = new Date().toISOString();
  data.source = 'tier-b batch flip';
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function baselineSitemapCount() {
  const xml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  return (xml.match(/<loc>/g) || []).length;
}

const slugs = process.argv.slice(2).map((s) => s.trim()).filter(Boolean);
if (!slugs.length) {
  console.error('Usage: tier-b-flip-batch.js <port-slug> [...]');
  process.exit(2);
}

const before = baselineSitemapCount();
addPortsToAllowlist(slugs);

for (const slug of slugs) {
  const html = path.join(ROOT, 'ports', slug, 'index.html');
  if (fs.existsSync(html)) fs.unlinkSync(html);
}

const regenEnv = {
  ...process.env,
  SEADAYS_REGEN_PORT_SLUGS: slugs.join(','),
  VIATOR_AFFILIATE_PID: process.env.VIATOR_AFFILIATE_PID || 'P00314321',
  VIATOR_AFFILIATE_MCID: process.env.VIATOR_AFFILIATE_MCID || '42383',
  VIATOR_AFFILIATE_MEDIUM: process.env.VIATOR_AFFILIATE_MEDIUM || 'link',
};
execFileSync('node', ['scripts/regenerate-port-pages.js'], { cwd: ROOT, stdio: 'inherit', env: regenEnv });
execFileSync('node', ['scripts/generateBlogs.js', '--sitemap-only'], { cwd: ROOT, stdio: 'inherit' });

const after = baselineSitemapCount();
console.log(
  JSON.stringify({
    flipped: slugs,
    sitemapBefore: before,
    sitemapAfter: after,
    added: after - before,
  })
);