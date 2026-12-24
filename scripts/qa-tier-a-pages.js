#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { parse } = require('node-html-parser');

const root = path.join(__dirname, '..');

const TIER_A = [
  { kind: 'ships', slug: 'queen-mary-2' },
  { kind: 'ships', slug: 'wonder-of-the-seas' },
  { kind: 'ships', slug: 'harmony-of-the-seas' },
  { kind: 'ships', slug: 'star-of-the-seas' },
  { kind: 'ships', slug: 'msc-world-europa' },
  { kind: 'ships', slug: 'disney-fantasy' },
  { kind: 'ships', slug: 'disney-wonder' },
  { kind: 'ships', slug: 'disney-magic' },
  { kind: 'ships', slug: 'disney-dream' },
  { kind: 'ports', slug: 'rome-civitavecchia-italy' },
  { kind: 'ports', slug: 'athens-piraeus-greece' },
  { kind: 'ports', slug: 'naples-italy' },
  { kind: 'ports', slug: 'stockholm-sweden' },
  { kind: 'ports', slug: 'oslo-norway' },
  { kind: 'ports', slug: 'kiel-germany' },
  { kind: 'ports', slug: 'palma-de-mallorca-spain' },
];

const MIN_WORDS = 800;
const ARTIFACT_RE = /\b(?:TODO|NaN)\b/i;

function visibleWordCount(rootNode) {
  const body = rootNode.querySelector('body') || rootNode;
  const clone = parse(body.toString());
  for (const tag of ['script', 'style', 'noscript', 'svg']) {
    clone.querySelectorAll(tag).forEach((n) => n.remove());
  }
  const text = clone.text.replace(/\s+/g, ' ').trim();
  return text ? text.split(/\s+/).length : 0;
}

function hasFaqSection(html) {
  return /FAQPage|"@type"\s*:\s*"FAQPage"|class="[^"]*faq/i.test(html);
}

function hasRealSections(html) {
  const h2s = (html.match(/<h2[^>]*>/gi) || []).length;
  return h2s >= 2;
}

function audit(entry) {
  const rel = `/${entry.kind}/${entry.slug}/index.html`;
  const file = path.join(root, entry.kind, entry.slug, 'index.html');
  const reasons = [];
  if (!fs.existsSync(file)) {
    return { ...entry, pass: false, reasons: ['missing index.html'] };
  }
  const html = fs.readFileSync(file, 'utf8');
  const doc = parse(html);
  const title = doc.querySelector('title')?.text?.trim() || '';
  const desc = doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() || '';
  const h1 = doc.querySelector('h1')?.text?.trim() || '';
  const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
  const expectedCanonical = `https://seadays.app/${entry.kind}/${entry.slug}/`;
  const words = visibleWordCount(doc);

  if (words < MIN_WORDS) reasons.push(`word count ${words} < ${MIN_WORDS}`);
  if (!title) reasons.push('missing title');
  if (!desc || desc.length < 40) reasons.push('thin or missing meta description');
  if (!h1) reasons.push('missing h1');
  if (title && h1 && title === h1) reasons.push('title equals h1 verbatim');
  if (canonical !== expectedCanonical) reasons.push(`canonical mismatch: ${canonical}`);
  if (!hasRealSections(html)) reasons.push('fewer than 2 h2 sections');
  if (!hasFaqSection(html)) reasons.push('no FAQ section/schema');
  if (ARTIFACT_RE.test(html)) reasons.push('TODO/NaN artifact in HTML source');

  const mainHtml = html.replace(/<script[\s\S]*?<\/script>/gi, '');
  if (/\bundefined\b/i.test(mainHtml) && !/Todos Santos/i.test(mainHtml)) {
    reasons.push('literal "undefined" in page HTML');
  }

  return { ...entry, pass: reasons.length === 0, reasons, words, title, h1 };
}

const results = TIER_A.map(audit);
console.log(JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.pass);
process.exit(failed.length ? 1 : 0);