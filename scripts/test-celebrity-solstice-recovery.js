#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { isShipDetailIndexable } = require('./lib/adsenseIndexability');
const { loadLandingCruiseContentOverrides, applyShipContentOverride } = require('./lib/landingCruiseContentOverrides');
const { buildSeoShipRecords } = require('./lib/seoShipPortPages');
const { classifySlugForRestoreProposal, loadOct27AuditClassMap } = require('./lib/publishGateIndexRestoreManifest');
const { sitemapEligibility } = require('./lib/sitemapIndexability');
const { allShips } = require('./lib/appCruiseDataset');

const ROOT = path.join(__dirname, '..');
const SLUG = 'celebrity-solstice';
const URL = `https://seadays.app/ships/${SLUG}/`;
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const overrideBundle = loadLandingCruiseContentOverrides();
const overrides = overrideBundle.ships[SLUG];
assert.ok(overrides?.editorialOverview?.length >= 5, 'editorial overview required');
assert.ok(String(overrides.description || '').trim().length >= 360, 'Solstice indexability uses long description, not confidence');

const [ship] = buildSeoShipRecords([
  applyShipContentOverride(
    {
      slug: SLUG,
      name: 'Celebrity Solstice',
      cruise_line: 'Celebrity Cruises',
      shipClass: 'Solstice',
      yearBuilt: 2008,
      capacity: 2852,
      tonnage: 121878,
      length: 317,
      beam: 37,
    },
    overrides,
  ),
]);
assert.equal(ship.confidenceScore, undefined, 'confidence must not bypass quality gates');
assert.ok(isShipDetailIndexable(ship), 'ship must pass AdSense indexability gate');

const html = read(`ships/${SLUG}/index.html`);
assert.match(html, /<meta name="robots" content="index, follow">/);
assert.doesNotMatch(html, /ship profile in the SeaDays cruise directory/);
assert.match(html, /<h2>Overview<\/h2>/);
assert.match(html, /March 2026/);
assert.match(html, /121,?878/);
assert.match(html, /Sunset Park/);
assert.doesNotMatch(html, /<dt>Crew<\/dt>/, 'Celebrity official specs omit crew; do not publish unverified count');

assert.ok(html.includes(`<link rel="canonical" href="${URL}">`));
assert.doesNotMatch(html, /lower[- ]berth|complimentary Spa access/i);
assert.match(html, /2,852/);
const faq = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
  .map(m => JSON.parse(m[1])).find(x => x['@type'] === 'FAQPage');
const rendered = [...html.matchAll(/<summary>([^<]+)<\/summary><p>([^<]+)<\/p>/g)]
  .map(m => [m[1], m[2]]);
assert.deepEqual(faq.mainEntity.map(x => [x.name, x.acceptedAnswer.text]), rendered);
for (const { q, a } of overrides.editorialFaq) {
  assert.equal(rendered.filter(([question, answer]) => question === q && answer === a).length, 1, q);
}
assert.ok(html.includes('https://www.celebritycruises.com/cruise-ships/celebrity-solstice/deck-plans'));
const total = (2310 - 2100) * 2;
for (const label of ['$2,310', '$2,100', `$${total} for two`, `$${total / 7} per night`, `$${total / 2} per day`]) {
  assert.ok(html.includes(label), label);
}

const auditClass = classifySlugForRestoreProposal('ship', SLUG, loadOct27AuditClassMap(ROOT));
assert.equal(
  auditClass,
  'UNCLASSIFIED',
  'Oct 2026 dry-run CSV has no celebrity-solstice row (not KEEP_INDEX cohort); index via generator content gate only',
);

assert.ok(sitemapEligibility(ROOT, URL).eligible);

function robotsIsIndex(pageHtml) {
  return /<meta name="robots" content="index, follow">/.test(pageHtml);
}

let checkedShips = 0;
for (const raw of allShips) {
  if (raw.status && raw.status !== 'active') continue;
  const slug = String(raw.slug || '').trim();
  if (!slug || slug === SLUG) continue;
  const base = {
    id: slug,
    slug,
    name: raw.name || slug,
    cruise_line: raw.cruiseLine || 'Major cruise line',
    description: raw.description || '',
    shipClass: raw.shipClass || '',
    capacity: raw.capacity,
    capacityMax: raw.capacityMax,
    capacityBasis: raw.capacityBasis,
    yearBuilt: raw.yearBuilt,
    tonnage: raw.tonnage,
    length: raw.length,
    beam: raw.beam,
  };
  const merged = applyShipContentOverride(base, overrideBundle.ships[slug]);
  assert.equal(merged.confidenceScore, undefined, `${slug}: override confidence must not enter generation record`);
  const [record] = buildSeoShipRecords([merged]);
  const indexable = isShipDetailIndexable(record);
  const pagePath = path.join(ROOT, 'ships', slug, 'index.html');
  if (!fs.existsSync(pagePath)) continue;
  const pageHtml = fs.readFileSync(pagePath, 'utf8');
  assert.equal(
    robotsIsIndex(pageHtml),
    indexable,
    `${slug}: committed robots must match indexability simulation after scoped overrides`,
  );
  checkedShips += 1;
}
const activeCount = allShips.filter((s) => !s.status || s.status === 'active').length;
assert.equal(
  checkedShips,
  activeCount - 1,
  `every other active ship (${activeCount - 1}) must have a page matching indexability simulation`,
);

const dupSentences = new Set();
for (const paragraph of overrides.editorialOverview) {
  for (const sentence of paragraph.split(/(?<=[.!?])\s+/)) {
    const key = sentence.trim();
    assert.ok(key.length > 20, 'sentence too short');
    assert.ok(!dupSentences.has(key), `duplicate sentence: ${key.slice(0, 60)}`);
    dupSentences.add(key);
  }
}

console.log('test-celebrity-solstice-recovery: PASS', { checkedShips });
