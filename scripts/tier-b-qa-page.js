#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { parse } = require('node-html-parser');

const root = path.join(__dirname, '..');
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

function audit(kind, slug) {
  const rel = `/${kind}/${slug}/index.html`;
  const file = path.join(root, kind, slug, 'index.html');
  const reasons = [];
  if (!fs.existsSync(file)) {
    return { kind, slug, pass: false, reasons: ['missing index.html'] };
  }
  const html = fs.readFileSync(file, 'utf8');
  const doc = parse(html);
  const title = doc.querySelector('title')?.text?.trim() || '';
  const desc = doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() || '';
  const h1 = doc.querySelector('h1')?.text?.trim() || '';
  const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
  const expectedCanonical = `https://seadays.app/${kind}/${slug}/`;
  const words = visibleWordCount(doc);

  if (words < MIN_WORDS) reasons.push(`word count ${words} < ${MIN_WORDS}`);
  if (!title) reasons.push('missing title');
  if (!desc || desc.length < 40) reasons.push('thin or missing meta description');
  if (!h1) reasons.push('missing h1');
  if (title && h1 && title === h1) reasons.push('title equals h1 verbatim');
  if (canonical !== expectedCanonical) reasons.push(`canonical mismatch: ${canonical}`);
  if ((html.match(/<h2[^>]*>/gi) || []).length < 2) reasons.push('fewer than 2 h2 sections');
  if (!hasFaqSection(html)) reasons.push('no FAQ section/schema');
  if (ARTIFACT_RE.test(html)) reasons.push('TODO/NaN artifact in HTML source');

  const mainHtml = html.replace(/<script[\s\S]*?<\/script>/gi, '');
  if (/\bundefined\b/i.test(mainHtml) && !/Todos Santos/i.test(mainHtml)) {
    reasons.push('literal "undefined" in page HTML');
  }

  return { kind, slug, pass: reasons.length === 0, reasons, words, title, h1, rel };
}

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('Usage: tier-b-qa-page.js <ships|ports> <slug> [...]');
  process.exit(2);
}
let kind = args[0];
let slugs = args.slice(1);
if (slugs.length === 0 && args[0].includes('/')) {
  const [k, s] = args[0].split('/');
  kind = k;
  slugs = [s];
}
const results = slugs.map((slug) => audit(kind, slug));
console.log(JSON.stringify(results, null, 2));
process.exit(results.some((r) => !r.pass) ? 1 : 0);