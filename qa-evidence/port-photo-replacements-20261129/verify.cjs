'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const inventory = require('./inventory.json');
const ledger = require('./review-ledger.json');
const relativeManifest = 'data/ports-directory-destination-owner-candidates.json';
const { portHasVerifiedDirectoryPhoto } = require('../../scripts/lib/portsDirectoryIndex');
const { resolveDirectoryImageUrl } = require('../../scripts/lib/portsDirectoryImageResolve');
const { buildPortDetailHtml } = require('../../scripts/lib/seoShipPortPages');

function original(file) {
  return execFileSync('git', ['show', inventory.base + ':' + file], { cwd: root, encoding: 'utf8', maxBuffer: 4_000_000 });
}

function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

function cards(html) {
  const pattern = /<a href="\/ports\/([^"/]+)\/" class="seo-grid-card directory-card[^>]*>[\s\S]*?<\/a>/g;
  const result = new Map();
  for (const [card, slug] of html.matchAll(pattern)) {
    assert(!result.has(slug), 'duplicate directory card ' + slug);
    result.set(slug, card);
  }
  return result;
}

const before = cards(original('ports/index.html'));
const after = cards(read('ports/index.html'));
const oldManifest = JSON.parse(original(relativeManifest)).ports;
const manifest = JSON.parse(read(relativeManifest)).ports;
const changed = new Set();
const sources = new Set();
const hashes = new Set();
const heroPattern = /\n      <figure class="seo-hero seo-hero--destination"[^>]*>[\s\S]*?<\/figure>/g;
assert.deepEqual([...before.keys()], [...after.keys()]);
assert.equal(after.size, inventory.directoryCards);
assert.equal(Object.keys(ledger).length, inventory.researched);

for (const [slug, oldEntry] of Object.entries(oldManifest)) assert.deepEqual(manifest[slug], oldEntry, slug);
for (const [slug, entry] of Object.entries(manifest)) {
  if (oldManifest[slug]) continue;
  assert.equal(entry.verificationStatus, 'VERIFIED_PORT_PHOTO');
  changed.add(slug);
  assert.equal(ledger[slug].status, 'approved replacement', slug);
  assert.equal(entry.visualApproval.authority, 'DELEGATED_CODEX');
  assert.equal(entry.sourcePageUrl, ledger[slug].selectedSource);
  assert(!oldManifest[slug] && before.get(slug).includes('data-verified-photo="0"'), slug);
  const card = after.get(slug);
  assert(card.includes('data-verified-photo="1"') && card.includes('src="' + entry.directoryImageUrl + '"'), slug);
  assert.equal(resolveDirectoryImageUrl({slug}, null, root, {}), entry.directoryImageUrl);
  assert(portHasVerifiedDirectoryPhoto({slug, directoryImageUrl: entry.directoryImageUrl}));
  assert(!sources.has(entry.sourcePageUrl) && !hashes.has(entry.sha256), 'duplicate image for ' + slug);
  sources.add(entry.sourcePageUrl);
  hashes.add(entry.sha256);
  const bytes = fs.readFileSync(path.join(root, entry.directoryImageUrl.substring(1)));
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', slug);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, slug);
  const file = 'ports/' + slug + '/index.html';
  const page = read(file);
  const heroes = [...page.matchAll(heroPattern)];
  assert.equal(heroes.length, 1, slug);
  assert.equal(page.replace(heroPattern, ''), original(file), 'only a hero may change: ' + slug);
  const expectedUrls = [entry.heroImageUrl, entry.sourcePageUrl, entry.licenseUrl];
  const generated = buildPortDetailHtml({slug, name: entry.depictedDestination}, [], [], [], {
    repoRoot: root, appRoot: root, baseUrl: 'https://seadays.app', affiliate: {},
  });
  for (const text of [entry.locationCaption, entry.photographer, entry.creditModifications, entry.licenseTerms]) {
    assert(heroes[0][0].includes(text) && generated.includes(text), slug + ' public credit');
  }
  if (entry.licenseTerms.includes('BY-SA')) assert(entry.creditModifications.includes('Adaptation under the same licence.'));
  for (const url of expectedUrls) {
    assert(heroes[0][0].includes(url.replaceAll('&', '&amp;')), slug + ' saved credit or image');
    assert(generated.includes(url.replaceAll('&', '&amp;')), slug + ' generated credit or image');
  }
}

for (const [slug, card] of after) if (!changed.has(slug)) assert.equal(card, before.get(slug), slug);
for (const slug of [...inventory.intentionalHolds, ...inventory.unresolved]) assert(after.get(slug).includes('data-verified-photo="0"'), slug);
for (const [alias, target] of Object.entries(inventory.sourceAliases)) assert(!after.has(alias) && after.has(target), alias);
assert.equal(changed.size, inventory.restored + inventory.newApprovals);
assert.equal([...after.values()].filter(card => card.includes('data-verified-photo="1"')).length, inventory.displayedInCandidate);
assert.equal(inventory.remainingPlaceholders + inventory.displayedInCandidate, after.size);
console.log('Verified', changed.size, 'assets, directory and hero bindings, credit links, original approved cards, editorial pages, holds and aliases.');
