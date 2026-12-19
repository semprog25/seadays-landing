'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parse } = require('node-html-parser');
const { root, sha, read } = require('./inventory');

const pilot = [
  '/ports/miami-fl-united-states/',
  '/ports/port-canaveral-fl-united-states/',
  '/ships/icon-of-the-seas/',
  '/ships/carnival-breeze/',
  '/blog/cruise-packing-list-what-to-bring-and-what-to-leave-home/',
];
const insertion = {
  ports: '<section class="pg-section" id="things-to-do">',
  ships: '<h2>Key facts</h2>',
  blog: '<h2>Why packing for a cruise is different</h2>',
};
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function keys(obj, fields) {
  assert.deepEqual(Object.keys(obj).sort(), fields.split(' ').sort(), 'Unsupported or missing review fields');
}

function prose(value) {
  assert(typeof value === 'string' && value.trim() && !/[<>\[\]{}\x00-\x1f]|https?:|(?:^|\s)#|\b(?:TODO|TBD|NaN|undefined|verify|placeholder|301|noindex|redirect|publish|implement|Codex)\b/i.test(value),
    'Unsupported instructions or markup in draft');
  return value;
}

// No free Markdown rendering, generator invocation, or legacy array normalization.
// Every reviewed block has a source line and primary evidence. Preserve the rest.
function render(row, lines, decision, evidence) {
  keys(decision, 'sourceSHA256 baselineSHA256 heading blocks withheld');
  assert.equal(decision.sourceSHA256, row.source.sha256, 'Source binding changed');
  assert.equal(sha(lines.slice(row.source.first - 1, row.source.last).join('')), row.source.sha256);
  assert.equal(decision.baselineSHA256, row.baseline.sha256, 'Page binding changed');
  assert(Array.isArray(decision.blocks) && decision.blocks.length && prose(decision.withheld));
  const sources = new Map(), used = new Set(), paragraphs = [];
  for (const block of decision.blocks) {
    const quote = Object.hasOwn(block, 'quote');
    keys(block, quote ? 'line sources quote' : 'line sources revision');
    assert(Number.isInteger(block.line) && block.line > row.source.first && block.line <= row.source.last);
    const input = lines[block.line - 1].trim();
    assert(input && !/^(?:#|https?:|[-*] https?:|Last verified|Sources:|\*\*(Author|Canonical|Sources):)/i.test(input));
    if (quote) assert(input.includes(block.quote), 'Excerpt missing from master');
    const copy = prose(quote ? block.quote : block.revision);
    assert(Array.isArray(block.sources) && block.sources.length, 'Missing evidence');
    for (const id of block.sources) {
      assert(Object.hasOwn(evidence, id), 'Unknown source');
      const source = evidence[id];
      keys(source, 'label url sha256 checked findings');
      const url = new URL(source.url);
      assert(url.protocol === 'https:' && !url.username && !url.password &&
        ['www.miamidade.gov', 'www.portcanaveral.com', 'www.royalcaribbean.com', 'www.carnival.com'].includes(url.host));
      assert(/^[a-f0-9]{64}$/.test(source.sha256) && /^\d{4}-\d\d-\d\d$/.test(source.checked) && source.findings.trim());
      sources.set(id, source);
    }
    assert(!paragraphs.includes(copy), 'Duplicate paragraph');
    used.add(block.line);
    paragraphs.push(copy);
  }
  const links = [...sources.values()].map(s =>
    '<a rel="noopener noreferrer" href="' + escape(s.url) + '">' + escape(prose(s.label)) + '</a>');
  const cls = row.kind === 'ports' ? 'pg-section' : 'seo-body';
  const fragment = '<section data-content-draft="review" class="' + cls + '">' +
    '<p><strong>Private preview · Draft for review</strong></p><h2>' + escape(prose(decision.heading)) + '</h2>' +
    paragraphs.map(p => '<p>' + escape(p) + '</p>').join('') +
    '<p class="pg-prose">Sources · ' + links.join(' · ') + '</p></section>';
  // Account for every original line, including notes, source lists and withheld claims.
  const heldLines = [];
  for (let n = row.source.first; n <= row.source.last; n++) if (!used.has(n)) heldLines.push(n);
  row.review = { blocks: decision.blocks.map(b => ({ line: b.line, treatment: b.quote ? 'excerpt' : 'revision',
    sources: b.sources })), heldLines, withheld: decision.withheld, remainder: 'all non-selected material held' };
  row.status = 'preview-only';
  const original = read(row.route.slice(1) + 'index.html');
  assert.equal(sha(original), row.baseline.sha256);
  const marker = insertion[row.kind];
  assert.equal(original.split(marker).length, 2, 'Expected one insertion point');
  assert(!original.includes('data-content-draft'));
  const html = original.replace(marker, () => fragment + marker);
  assert.equal(sha(undo(html, fragment)), row.baseline.sha256, 'Non-editorial change');
  const actual = parse(html).querySelectorAll('main [data-content-draft] p').map(p => p.textContent);
  assert.deepEqual(actual.slice(1, -1), paragraphs, 'Rendered paragraphs lost or reordered');
  return { html, fragment, original };
}

function undo(html, fragment) {
  const parts = html.split(fragment);
  assert.equal(parts.length, 2, 'Missing or repeated draft');
  return parts.join('');
}

function prepare(inventory, plan) {
  keys(plan, 'masterSHA256 baseline deployed sitemapSHA256 productionDelta openPRs blockers evidence pages');
  assert.deepEqual(Object.keys(plan.pages).sort(), [...pilot].sort(), 'Unexpected preview scope');
  const { lines, manifest } = inventory;
  const pages = new Map();
  for (const route of pilot) {
    const row = manifest.records.find(r => r.route === route);
    assert(row && !plan.productionDelta[route] && !plan.openPRs[route], 'Review baseline conflict ' + route);
    const decision = plan.pages[route];
    if (Object.hasOwn(decision, 'hold')) {
      keys(decision, 'hold');
      assert(decision.hold.trim());
      row.issues.push(decision.hold);
      continue;
    }
    const result = render(row, lines, decision, plan.evidence);
    row.previewSHA256 = sha(result.html);
    pages.set(route, result);
  }
  manifest.evidence = plan.evidence;
  manifest.planSHA256 = sha(JSON.stringify(plan));
  return pages;
}

function external(file) {
  const actual = fs.realpathSync(file);
  assert(actual !== root && !actual.startsWith(root + path.sep), 'Keep inputs and output outside the checkout');
  return actual;
}

// Create only a fresh private directory. Never update previously generated pages.
function writePreview(out, pages) {
  const parent = external(path.dirname(path.resolve(out)));
  const dir = path.join(parent, path.basename(path.resolve(out)));
  fs.mkdirSync(dir, { mode: 0o700 });
  for (const [route, page] of pages) {
    const file = path.join(dir, route.slice(1), 'index.html');
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, page.html, { flag: 'wx', mode: 0o600 });
    assert.equal(sha(fs.readFileSync(file)), sha(page.html));
  }
}

function rehearse(parent, pages) {
  const dir = fs.mkdtempSync(path.join(external(parent), 'content-rehearsal-'));
  try {
    const report = [];
    for (const [route, page] of pages) {
      const file = path.join(dir, route.slice(1), 'index.html');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, page.original, { flag: 'wx' });
      const before = sha(fs.readFileSync(file));
      fs.writeFileSync(file, page.html);
      const candidate = fs.readFileSync(file, 'utf8');
      assert.equal(sha(candidate), sha(page.html));
      assert.notEqual(before, sha(candidate));
      fs.writeFileSync(file, undo(candidate, page.fragment));
      const restored = sha(fs.readFileSync(file));
      assert.equal(before, restored, 'Rollback mismatch ' + route);
      report.push({ route, before, preview: sha(candidate), restored });
    }
    return report;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { pilot, render, undo, prepare, external, writePreview, rehearse };
